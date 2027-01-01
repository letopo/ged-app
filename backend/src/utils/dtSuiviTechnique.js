// backend/src/utils/dtSuiviTechnique.js
// Demandes de travaux ↔ Suivi technique (Kanban), 25/12/2026.
//
// La carte d'une demande suit tout seule l'étape du service technique :
//   la demande arrive au service (pas encore prise)  → « À faire »
//   un membre clique « Je la prends » / la reprend     → « En cours »
//   il la met en attente (motif obligatoire)           → « Bloqué »
//   il valide son étape (travail terminé) ou la rejette → « Terminé »
// L'état est recalculé à partir du circuit à chaque événement
// (synchroniserCarteDT) : une seule règle, appelée partout, jamais bloquante.
import { texteEquipements } from './dtEquipement.js';
import { signalerCartesDT } from './dtDiscussion.js';
import { Op } from 'sequelize';
import sequelize, { tenantNamespace } from '../config/database.js';
import { Document, Workflow, User, Tenant, TrelloBoard, TrelloList, TrelloCard, TrelloComment } from '../models/index.js';
import { currentCycleSteps } from './workflowEngine.js';
import { getIO } from './socketManager.js';
import { computeDeadline } from './workflowAutoExpire.js';
import { reglesPriorite } from './dtPriorite.js';

// Type de la demande (metadata.type) → tableau du Suivi technique tenu automatiquement
export const TABLEAUX_AUTO = {
  Biomedical: 'Biomedical',
  MG: 'MG',
  Informatique: 'Informatique',
};

// Motifs de mise en attente d'une demande de travaux (un seul choix, obligatoire)
export const MOTIFS_BLOCAGE = {
  piece: 'En attente de pièce détachée',
  achat: 'En attente de devis ou d’achat',
  prestataire: 'En attente d’un prestataire extérieur',
  service: 'En attente du service demandeur',
  reforme: 'Appareil à réformer (décision de la direction)',
  fiche: 'Fiche de suivi d’équipement en cours',
  besoin: 'Demande de besoin en cours',
  autre: 'Autre',
};

export const ETATS = {
  a_faire: { liste: 'À faire', statut: 'todo' },
  en_cours: { liste: 'En cours', statut: 'in_progress' },
  bloque: { liste: 'Bloqué', statut: 'blocked' },
  termine: { liste: 'Terminé', statut: 'completed' },
};

export const tableauPourDT = (document) =>
  document?.category === 'Demande de travaux' ? (TABLEAUX_AUTO[document.metadata?.type] || null) : null;

/**
 * État de la carte d'après l'étape du service technique (la dernière étape
 * « service » du cycle en cours). null = la demande n'est pas encore arrivée
 * au service, ou ce cas ne déplace rien (étape expirée).
 */
export function etatDepuisCircuit(etapes) {
  const service = [...currentCycleSteps(etapes)].reverse().find(s => s.poolServiceId);
  if (!service) return null;
  switch (service.status) {
    case 'pending': return { etat: service.prisEnChargeAt ? 'en_cours' : 'a_faire', etape: service };
    case 'en_pause': return { etat: 'bloque', etape: service };
    case 'approved': return { etat: 'termine', etape: service };
    case 'rejected': return { etat: 'termine', etape: service, rejetee: true };
    default: return null; // queued (pas encore arrivée), expired
  }
}

/**
 * Carte d'une demande glissée vers une autre colonne : l'action à faire sur la
 * demande, ou la raison pour laquelle elle ne bouge pas.
 * @param calcul   résultat de etatDepuisCircuit
 * @param cible    statut de la colonne d'arrivée (todo, in_progress, blocked, completed)
 * @param qui      { userId, membre } : membre = fait partie du service qui traite
 * @returns {{ action?: 'prendre'|'reprendre'|'bloquer'|'terminer', message?: string }}
 */
export function actionPourGlissement({ etat, etape }, cible, { userId, membre }) {
  const aMoi = etape.validatorId === userId;
  if (etat === 'termine') return { message: 'Cette demande est déjà traitée par le service : sa carte ne change plus de colonne à la main.' };
  if (!membre && !aMoi) return { message: 'Seuls les membres du service qui traite la demande peuvent la faire avancer.' };
  if (cible === 'in_progress') {
    if (etat === 'a_faire' && membre) return { action: 'prendre' };
    if (etat === 'bloque') return { action: 'reprendre' };
  }
  if (cible === 'blocked' || cible === 'completed') {
    if (etat === 'a_faire') return { message: 'Prenez d’abord la demande : glissez-la dans « En cours ».' };
    if (etat === 'bloque') return { message: 'La demande est en attente : reprenez-la d’abord en la glissant dans « En cours ».' };
    if (!aMoi) return { message: 'Un collègue s’occupe de cette demande : lui seul peut la mettre en attente ou la terminer.' };
    return { action: cible === 'blocked' ? 'bloquer' : 'terminer' };
  }
  if (cible === 'todo') return { message: 'Une demande déjà prise en charge ne revient pas dans « À faire ».' };
  return { message: 'Cette carte suit sa demande de travaux : elle change de colonne quand la demande avance.' };
}

/** Texte du motif de blocage enregistré sur la demande (metadata.blocage). */
export function texteBlocage(blocage) {
  if (!blocage) return null;
  const motif = MOTIFS_BLOCAGE[blocage.motif] || blocage.motif || 'Motif non précisé';
  const precision = blocage.precision ? ` — ${blocage.precision}` : '';
  const commande = blocage.commandeNumero ? ` — commande ${blocage.commandeNumero}` : '';
  const reprise = blocage.reprisePrevue
    ? ` (reprise prévue le ${new Date(`${blocage.reprisePrevue}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })})`
    : '';
  return `${motif}${precision}${commande}${reprise}`;
}

const nomListe = (l) => String(l.name || '').normalize('NFC');

async function listeDuTableau(boardId, etat) {
  const listes = await TrelloList.findAll({ where: { boardId, isArchived: false }, order: [['position', 'ASC']] });
  const cible = ETATS[etat].liste.normalize('NFC').toLowerCase();
  return listes.find(l => nomListe(l).toLowerCase().includes(cible)) || null;
}

function descriptionCarte(document) {
  const m = document.metadata || {};
  return [
    `Demandeur : ${m.demandeur || '—'}`,
    `Service : ${m.service || '—'}`,
    `Motif : ${m.motif || '—'}`,
    texteEquipements(m) ? `Équipement : ${texteEquipements(m)}` : null,
  ].filter(Boolean).join('\n');
}

/**
 * Place la carte de la demande dans la bonne colonne. Crée la carte si besoin
 * (sauf `creerSiTermine: false` pour une demande déjà terminée).
 * Retourne l'état appliqué, ou null. N'échoue jamais.
 */
export async function synchroniserCarteDT(documentId, { auteurId = null, creerSiTermine = true } = {}) {
  try {
    const document = await Document.findByPk(documentId);
    const serviceType = tableauPourDT(document);
    if (!serviceType) return null;
    const etapes = await Workflow.findAll({ where: { documentId } });
    const calcul = etatDepuisCircuit(etapes);
    if (!calcul) return null;
    const { etape, rejetee } = calcul;
    // Travaux contestés par le service demandeur : la carte revient « En cours »
    const etat = calcul.etat === 'termine' && !rejetee && document.metadata?.confirmation?.statut === 'refusee'
      ? 'en_cours' : calcul.etat;

    const board = await TrelloBoard.findOne({ where: { serviceType, tenantId: document.tenantId } });
    if (!board) return null;
    const liste = await listeDuTableau(board.id, etat);
    if (!liste) return null;

    const statut = rejetee ? 'cancelled' : ETATS[etat].statut;
    const assigne = etat === 'a_faire' ? null : etape.validatorId;
    let carte = await TrelloCard.findOne({ where: { linkedWorkRequestId: documentId } });
    if (!carte && etat === 'termine' && !creerSiTermine) return null;

    const auteur = auteurId || etape.validatorId || document.userId;
    if (!carte) {
      carte = await TrelloCard.create({
        listId: liste.id,
        title: document.title || 'Demande de travaux',
        description: descriptionCarte(document),
        priority: reglesPriorite(document.metadata).carte,
        linkedWorkRequestId: documentId,
        createdBy: auteur,
        assignedTo: assigne,
        position: 0,
        status: statut,
        completedAt: etat === 'termine' ? (etape.validatedAt || new Date()) : null,
        dueDate: null,
      });
      getIO()?.emit('trello_card_created', { cardId: carte.id });
    } else if (carte.listId !== liste.id || carte.status !== statut || (carte.assignedTo || null) !== assigne || (carte.isArchived && etat !== 'termine')) {
      // (une demande terminée dont la carte a été archivée reste archivée)
      await carte.update({
        listId: liste.id,
        status: statut,
        assignedTo: assigne,
        isArchived: false,
        position: 0,
        completedAt: etat === 'termine' ? (carte.completedAt || etape.validatedAt || new Date()) : null,
      });
      getIO()?.emit('trello_card_moved', { cardId: carte.id });
    } else {
      return etat; // déjà à sa place
    }

    // Trace lisible sur la carte : qui, quoi, et le motif d'un blocage
    let texte = null;
    if (etat === 'bloque') texte = `⏸ Bloquée : ${texteBlocage(document.metadata?.blocage) || etape.comment || 'motif non précisé'}`;
    else if (etat === 'termine') texte = rejetee ? `❌ Demande rejetée${etape.comment ? ` : ${etape.comment}` : ''}` : '✅ Travail terminé (étape du service validée).';
    else if (etat === 'en_cours') {
      const qui = await User.findByPk(etape.validatorId, { attributes: ['firstName', 'lastName'] });
      texte = `🔧 En cours${qui ? ` chez ${`${qui.firstName || ''} ${qui.lastName || ''}`.trim()}` : ''}.`;
    }
    if (texte) await TrelloComment.create({ cardId: carte.id, userId: auteur, content: texte }).catch(() => {});
    getIO()?.emit('trello_refresh_needed');
    return etat;
  } catch (e) {
    console.warn('[Suivi technique] carte de la demande non mise à jour :', e.message);
    return null;
  }
}

/** Raccourci « après coup » : ne bloque jamais la réponse HTTP. */
export function majCarteDT(documentId, options) {
  if (!documentId) return;
  // Puis les cartes de la Discussion (demande créée depuis une conversation)
  synchroniserCarteDT(documentId, options).catch(() => {})
    .finally(() => signalerCartesDT(documentId).catch(() => {}));
}

/**
 * Rattrapage : place toutes les demandes ouvertes des types suivis
 * (au démarrage puis chaque nuit). Les demandes terminées ne reçoivent pas de
 * nouvelle carte, mais une carte existante part dans « Terminé ».
 */
export async function rattraperCartesDT() {
  let total = 0;
  const types = Object.keys(TABLEAUX_AUTO);
  try {
    const tenants = await Tenant.findAll({ where: { isActive: true }, attributes: ['id'] });
    for (const t of tenants) {
      total += await tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', t.id);
        const docs = await Document.findAll({
          where: {
            tenantId: t.id,
            category: 'Demande de travaux',
            [Op.and]: [sequelize.where(sequelize.json('metadata.type'), { [Op.in]: types })],
            status: { [Op.in]: ['pending_validation', 'in_progress', 'en_attente_dependance', 'approved', 'rejected'] },
          },
          attributes: ['id'],
        });
        let n = 0;
        for (const d of docs) if (await synchroniserCarteDT(d.id, { creerSiTermine: false })) n++;
        return n;
      }).catch((e) => { console.warn('[Suivi technique] rattrapage :', e.message); return 0; });
    }
  } catch (e) {
    console.warn('[Suivi technique] rattrapage :', e.message);
  }
  return total;
}

/**
 * Reprend une étape de demande de travaux mise en attente : l'étape repasse
 * « à traiter », le blocage en cours est clos (date de fin dans
 * metadata.blocages). `validateurId` : nouvelle personne si un collègue reprend.
 * Utilisé par le bouton « Reprendre » et par la réception d'une commande liée.
 */
export async function reprendreEtapeDT(task, document, { validateurId = null, commentaire, transaction } = {}) {
  const now = new Date();
  const blocages = [...(document.metadata?.blocages || [])];
  if (blocages.length && !blocages[blocages.length - 1].fin) blocages[blocages.length - 1] = { ...blocages[blocages.length - 1], fin: now.toISOString() };
  const change = validateurId && validateurId !== task.validatorId;
  await task.update({
    status: 'pending',
    comment: commentaire,
    validatedAt: null,
    assignedAt: now,
    deadlineAt: await computeDeadline(),
    ...(change ? { validatorId: validateurId, isSubstituted: false, originalValidatorId: null } : {}),
    prisEnChargeAt: change || !task.prisEnChargeAt ? now : task.prisEnChargeAt,
  }, { transaction });
  await document.update({ status: 'in_progress', metadata: { ...(document.metadata || {}), blocage: null, blocages } }, { transaction });
}
