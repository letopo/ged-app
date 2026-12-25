// backend/src/utils/dtCommandes.js
// Demandes de travaux ↔ Suivi des commandes fournisseurs (25/12/2026).
//
// Une demande de travaux bloquée « en attente de pièce / d'achat / de
// prestataire » peut être rattachée à une commande du suivi de son service :
//   - à la mise en attente (choix de la commande dans le formulaire), ou
//   - depuis la fiche de la commande (onglet Documents → lier la demande).
// Le lien est un document de la commande (cf_documents, rôle « Demande de
// travaux ») et metadata.blocage.commandeId sur la demande.
// Quand la commande passe « Reçue », chaque demande qui l'attendait reprend
// toute seule (carte du Suivi technique → « En cours ») et son technicien est
// prévenu. Si la commande est « Annulée », il est prévenu, la demande reste
// bloquée. Rien de tout cela ne fait échouer l'action d'origine.
import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import { Document, Workflow, User } from '../models/index.js';
import { CfCommande, CfDocument, CfHistorique, CfFournisseur } from '../models/CommandesFournisseurs.js';
import { exigerService } from './commandesFournisseurs.js';
import { isModuleActive } from './tenantModules.js';
import { postDocumentEvent } from './documentChatEvents.js';
import { reprendreEtapeDT, majCarteDT } from './dtSuiviTechnique.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';
import { currentCycleSteps } from './workflowEngine.js';

export const ROLE_DT = 'Demande de travaux';
// Motifs de blocage qui peuvent attendre une commande
export const MOTIFS_COMMANDE = ['piece', 'achat', 'prestataire'];
// Statuts d'une commande encore attendue
const STATUTS_FERMES = ['Reçue', 'Annulée'];

/**
 * Commande choisie à la mise en attente : elle doit être une commande ouverte
 * du suivi du service qui traite la demande, et l'utilisateur doit y avoir
 * accès. Retourne { id, numero } ou lève une erreur lisible (status 400/403).
 */
export async function commandePourBlocage(user, tenantId, serviceId, commandeId) {
  if (!commandeId) return null;
  const erreur = (message, status = 400) => Object.assign(new Error(message), { status });
  if (!(await isModuleActive(tenantId, 'commandes'))) throw erreur('Le suivi des commandes n’est pas activé.');
  const c = await CfCommande.findByPk(String(commandeId).slice(0, 40), { attributes: ['id', 'numero', 'serviceId', 'statut'] });
  if (!c || c.serviceId !== serviceId) throw erreur('Commande introuvable dans le suivi de ce service.');
  if (STATUTS_FERMES.includes(c.statut)) throw erreur(`La commande ${c.numero} est déjà « ${c.statut} ».`);
  await exigerService(user, serviceId); // 403 si pas d'accès au suivi du service
  return { id: c.id, numero: c.numero };
}

/** Ajoute la demande aux documents de la commande (si elle n'y est pas) + une ligne d'historique. */
export async function lierDTACommande(commandeId, document, user) {
  try {
    const deja = await CfDocument.findOne({ where: { commandeId, documentId: document.id }, attributes: ['id'] });
    if (!deja) await CfDocument.create({ commandeId, documentId: document.id, role: ROLE_DT, ajoutePar: user.id });
    await CfHistorique.create({
      commandeId, userId: user.id, userName: `${user.firstName || ''} ${user.lastName || ''}`.trim(),
      action: `Demande de travaux en attente de cette commande : ${String(document.title || '').slice(0, 120)}`,
      details: { documentId: document.id }, createdAt: new Date(),
    });
  } catch (e) {
    console.warn('[DT ↔ commande] lien non enregistré :', e.message);
  }
}

/** Étape du service (la dernière étape « service » du cycle) de la demande. */
async function etapeService(documentId) {
  const etapes = await Workflow.findAll({ where: { documentId } });
  return [...currentCycleSteps(etapes)].reverse().find((s) => s.poolServiceId) || null;
}

/**
 * Demande liée depuis la fiche de la commande : si elle est bloquée pour un
 * motif « commande » sans commande précise, elle attend désormais celle-ci.
 */
export async function rattacherDTBloquee(commande, document) {
  try {
    if (document?.category !== 'Demande de travaux') return false;
    const b = document.metadata?.blocage;
    if (!b || b.commandeId || !MOTIFS_COMMANDE.includes(b.motif)) return false;
    const etape = await etapeService(document.id);
    if (etape?.status !== 'en_pause') return false;
    await document.update({ metadata: { ...document.metadata, blocage: { ...b, commandeId: commande.id, commandeNumero: commande.numero } } });
    majCarteDT(document.id);
    return true;
  } catch (e) {
    console.warn('[DT ↔ commande] rattachement :', e.message);
    return false;
  }
}

async function prevenir(userId, titre, corps, tenantId) {
  sendPushNotification(userId, {
    type: 'dt_commande', title: titre, body: corps.split('\n')[0], icon: '/favicon.ico', badge: '/favicon.ico',
    tag: `dt-commande-${userId}`, data: { url: '/my-tasks', timestamp: Date.now() },
  }).catch(() => {});
  const u = await User.findByPk(userId, { attributes: ['email', 'isActive'] }).catch(() => null);
  if (u?.email && u.isActive !== false) sendNotificationEmail(u.email, titre, corps, 'default', '/my-tasks', { tenantId }).catch(() => {});
}

/**
 * Après un changement d'une commande : si elle est « Reçue », les demandes qui
 * l'attendaient reprennent ; si elle est « Annulée », leurs techniciens sont
 * prévenus (une seule fois : metadata.blocage.commandeAnnuleeSignalee).
 * Retourne le nombre de demandes reprises.
 */
export async function suiteCommandePourDT(commande, user) {
  if (!STATUTS_FERMES.includes(commande?.statut)) return 0;
  let reprises = 0;
  try {
    const liens = await CfDocument.findAll({ where: { commandeId: commande.id, role: ROLE_DT }, attributes: ['documentId'] });
    if (!liens.length) return 0;
    const docs = await Document.findAll({
      where: {
        id: { [Op.in]: liens.map((l) => l.documentId) },
        [Op.and]: [sequelize.where(sequelize.json('metadata.blocage.commandeId'), commande.id)],
      },
    });
    const fournisseur = commande.fournisseurId
      ? (await CfFournisseur.findByPk(commande.fournisseurId, { attributes: ['nom'] }).catch(() => null))?.nom
      : null;
    const libelle = `${commande.numero}${fournisseur ? ` (${fournisseur})` : ''}`;
    for (const doc of docs) {
      const etape = await etapeService(doc.id);
      if (etape?.status !== 'en_pause') continue;
      if (commande.statut === 'Reçue') {
        await sequelize.transaction((t) => reprendreEtapeDT(etape, doc, {
          commentaire: `▶ Reprise automatique : commande ${commande.numero} reçue`, transaction: t,
        }));
        postDocumentEvent(doc.id, `📦 Commande ${libelle} reçue : la demande reprend automatiquement.`);
        majCarteDT(doc.id, { auteurId: user?.id });
        prevenir(etape.validatorId, `📦 Commande reçue : ${doc.title}`,
          `La commande ${libelle} est reçue.\nLa demande « ${doc.title} » est de nouveau dans vos tâches à traiter.`, doc.tenantId);
        reprises++;
      } else if (!doc.metadata?.blocage?.commandeAnnuleeSignalee) {
        await doc.update({ metadata: { ...doc.metadata, blocage: { ...doc.metadata.blocage, commandeAnnuleeSignalee: true } } });
        postDocumentEvent(doc.id, `⚠️ Commande ${libelle} annulée : la demande reste en attente.`);
        prevenir(etape.validatorId, `⚠️ Commande annulée : ${doc.title}`,
          `La commande ${libelle} a été annulée.\nLa demande « ${doc.title} » reste en attente : liez-la à une autre commande ou reprenez-la.`, doc.tenantId);
      }
    }
  } catch (e) {
    console.warn('[DT ↔ commande] suite de la commande :', e.message);
  }
  return reprises;
}
