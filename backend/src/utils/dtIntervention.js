// backend/src/utils/dtIntervention.js
// Demandes de travaux : rapport d'intervention et confirmation du service
// demandeur (25/12/2026).
//
// 1. Le technicien ne peut valider l'étape de son service qu'avec un rapport
//    d'intervention (travaux réalisés, résultat, pièces, durée), gardé dans
//    metadata.intervention (et l'historique dans metadata.interventions).
// 2. L'auteur de la demande (ou le chef de service qui l'a signée) confirme
//    ensuite que le travail est fait : « Oui, ça fonctionne » ou « Non ».
//    - Oui → metadata.confirmation.statut = 'confirmee'.
//    - Non → 'refusee' : la carte du Suivi technique revient dans « En cours »
//      et le service doit envoyer un nouveau rapport (sans re-signer le PDF).
//    - Sans réponse : rappel au bout de 3 jours, confirmée d'office à 7 jours.
// Tout se passe dans les métadonnées : le circuit de signature n'est pas touché.
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { Document, Workflow, User, TrelloCard, TrelloComment } from '../models/index.js';
import { postDocumentEvent } from './documentChatEvents.js';
import { majCarteDT } from './dtSuiviTechnique.js';
import { enregistrerInterventions } from './dtEquipement.js';
import { currentCycleSteps } from './workflowEngine.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';

export const RESULTATS = {
  repare: 'Réparé, remis en service',
  partiel: 'Réparé partiellement',
  non_reparable: 'Non réparable',
  sans_panne: 'Aucune panne constatée',
};
export const JOURS_RAPPEL_CONFIRMATION = 3;
export const JOURS_CONFIRMATION_AUTO = 7;

const txt = (v, max) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Lit et vérifie le rapport envoyé par l'écran.
 * Retourne { rapport } ou { erreur }.
 */
export function lireRapport(body) {
  const b = body || {};
  const travaux = txt(b.travaux, 2000);
  if (!travaux || travaux.length < 5) return { erreur: 'Décrivez les travaux réalisés (rapport d’intervention).' };
  if (!RESULTATS[b.resultat]) return { erreur: 'Choisissez le résultat de l’intervention.' };
  let dureeMinutes = null;
  if (b.dureeMinutes !== undefined && b.dureeMinutes !== null && b.dureeMinutes !== '') {
    const n = Math.round(Number(b.dureeMinutes));
    if (!Number.isFinite(n) || n < 0 || n > 60 * 24 * 60) return { erreur: 'Durée de l’intervention invalide.' };
    dureeMinutes = n;
  }
  return {
    rapport: {
      travaux,
      resultat: b.resultat,
      pieces: txt(b.pieces, 1000),
      dureeMinutes,
      equipement: txt(b.equipement, 200),
      numeroSerie: txt(b.numeroSerie, 100),
    },
  };
}

export function dureeLisible(min) {
  if (min === null || min === undefined) return null;
  const h = Math.floor(min / 60); const m = min % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
}

/** Résumé du rapport sur quelques lignes (discussion du document, carte, e-mail). */
export function texteRapport(r) {
  if (!r) return '';
  return [
    `Résultat : ${RESULTATS[r.resultat] || r.resultat}`,
    `Travaux : ${r.travaux}`,
    r.pieces ? `Pièces : ${r.pieces}` : null,
    r.dureeMinutes !== null && r.dureeMinutes !== undefined ? `Durée : ${dureeLisible(r.dureeMinutes)}` : null,
    r.equipement ? `Équipement : ${r.equipement}${r.numeroSerie ? ` (N/S ${r.numeroSerie})` : ''}` : null,
  ].filter(Boolean).join('\n');
}

const nom = (u) => (u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() : '');

/** Le rapport est-il exigé pour cette validation ? (étape « service » d'une demande de travaux) */
export const rapportExige = (document, task, effectiveStatus, validationType) =>
  document?.category === 'Demande de travaux' && !!task?.poolServiceId
  && effectiveStatus === 'approved' && validationType !== 'pause';

/** Métadonnées à écrire avec la validation : rapport + confirmation attendue. */
export function metadataAvecRapport(metadata, rapport, technicien) {
  const now = new Date().toISOString();
  // Équipement choisi dans la GMAO : le rapport reprend son nom et son n° de série
  const choisis = metadata?.equipements || [];
  const identite = choisis.length
    ? { equipement: txt(choisis.map((e) => e.nom).join(', '), 200), numeroSerie: txt(choisis.map((e) => e.numeroSerie).filter(Boolean).join(', '), 100) }
    : {};
  const intervention = { ...rapport, ...identite, par: technicien.id, parNom: nom(technicien), le: now };
  return {
    ...(metadata || {}),
    intervention,
    interventions: [...(metadata?.interventions || []), intervention],
    confirmation: { statut: 'attendue', demandeeLe: now },
  };
}

/** Qui confirme : l'auteur de la demande et le chef de service qui l'a signée (1re étape). */
export async function confirmateurs(document) {
  const ids = new Set();
  if (document.userId) ids.add(document.userId);
  const etapes = currentCycleSteps(await Workflow.findAll({ where: { documentId: document.id } }));
  const premiere = etapes.find((s) => s.step === 1 && !s.poolServiceId && s.status === 'approved');
  if (premiere?.validatorId) ids.add(premiere.validatorId);
  ids.delete(document.metadata?.intervention?.par);
  return [...ids];
}

export async function peutConfirmer(document, userId) {
  return (await confirmateurs(document)).includes(userId);
}

async function prevenir(userIds, titre, corps, tenantId, tag) {
  for (const id of userIds) {
    sendPushNotification(id, {
      type: 'dt_confirmation', title: titre, body: corps.split('\n')[0], icon: '/favicon.ico', badge: '/favicon.ico',
      tag, data: { url: '/my-tasks', timestamp: Date.now() },
    }).catch(() => {});
    const u = await User.findByPk(id, { attributes: ['email', 'isActive'] }).catch(() => null);
    if (u?.email && u.isActive !== false) sendNotificationEmail(u.email, titre, corps, 'default', '/my-tasks', { tenantId }).catch(() => {});
  }
}

async function commenterCarte(documentId, userId, texte) {
  const carte = await TrelloCard.findOne({ where: { linkedWorkRequestId: documentId }, attributes: ['id'] }).catch(() => null);
  if (carte) await TrelloComment.create({ cardId: carte.id, userId, content: texte }).catch(() => {});
}

/** Après la validation avec rapport : discussion, carte, demande de confirmation. */
export async function apresRapport(documentId, technicien, { nouveau = false } = {}) {
  // Fiche de vie de l'équipement dans la GMAO (ne bloque jamais la suite)
  await enregistrerInterventions(documentId).catch((e) => console.error('[DT] fiche de vie de l’équipement :', e.message));
  try {
    const document = await Document.findByPk(documentId);
    const r = document?.metadata?.intervention;
    if (!r) return;
    const resume = texteRapport(r);
    postDocumentEvent(document.id, `🧾 ${nouveau ? 'Nouveau rapport' : 'Rapport'} d’intervention de ${nom(technicien)}\n${resume}`);
    await commenterCarte(document.id, technicien.id, `🧾 Rapport d’intervention\n${resume}`);
    const qui = await confirmateurs(document);
    await prevenir(qui, `🔧 Travaux terminés : confirmez « ${document.title} »`,
      `${nom(technicien)} a terminé l’intervention demandée.\n${resume}\n\n`
      + 'Ouvrez « Mes tâches » et confirmez que tout fonctionne, ou signalez que le problème persiste.\n'
      + `Sans réponse sous ${JOURS_CONFIRMATION_AUTO} jours, les travaux seront considérés comme acceptés.`,
      document.tenantId, `dt-confirmation-${document.id}`);
  } catch (e) {
    console.warn('[DT] rapport d’intervention :', e.message);
  }
}

/** Réponse du service demandeur. ok = true : ça fonctionne. */
export async function enregistrerConfirmation(document, user, { ok, commentaire, auto = false } = {}) {
  const c = document.metadata?.confirmation;
  if (c?.statut !== 'attendue') {
    throw Object.assign(new Error('Aucune confirmation n’est attendue pour cette demande.'), { status: 409 });
  }
  const remarque = txt(commentaire, 1000);
  if (!ok && !remarque) throw Object.assign(new Error('Expliquez ce qui ne fonctionne toujours pas.'), { status: 400 });
  const now = new Date().toISOString();
  const confirmation = {
    ...c, statut: ok ? 'confirmee' : 'refusee', le: now,
    par: user?.id || null, parNom: auto ? 'Confirmation automatique' : nom(user), commentaire: remarque, auto,
  };
  const historique = [...(document.metadata?.confirmations || []), confirmation];
  await document.update({ metadata: { ...document.metadata, confirmation, confirmations: historique } });

  const technicienId = document.metadata?.intervention?.par;
  if (ok) {
    const texte = auto
      ? `✅ Travaux considérés comme acceptés (pas de réponse sous ${JOURS_CONFIRMATION_AUTO} jours).`
      : `✅ ${nom(user)} confirme que tout fonctionne${remarque ? ` : « ${remarque} »` : '.'}`;
    postDocumentEvent(document.id, texte);
    await commenterCarte(document.id, user?.id || technicienId, texte);
    if (technicienId && !auto) {
      await prevenir([technicienId], `✅ Travaux confirmés : ${document.title}`, texte, document.tenantId, `dt-confirmee-${document.id}`);
    }
  } else {
    const texte = `❌ ${nom(user)} signale que le problème persiste : « ${remarque} »`;
    postDocumentEvent(document.id, texte);
    await commenterCarte(document.id, user.id, texte);
    if (technicienId) {
      await prevenir([technicienId], `❌ Travaux à reprendre : ${document.title}`,
        `${texte}\n\nOuvrez « Mes tâches » : la demande est dans « Travaux à reprendre ». Envoyez un nouveau rapport une fois l’intervention faite.`,
        document.tenantId, `dt-refusee-${document.id}`);
    }
  }
  majCarteDT(document.id, { auteurId: user?.id || technicienId });
  return confirmation;
}

/** Nouveau rapport après un refus : la confirmation est redemandée. */
export async function nouveauRapport(document, technicien, rapport) {
  if (document.metadata?.confirmation?.statut !== 'refusee') {
    throw Object.assign(new Error('Cette demande n’attend pas de nouveau rapport.'), { status: 409 });
  }
  await document.update({ metadata: metadataAvecRapport(document.metadata, rapport, technicien) });
  majCarteDT(document.id, { auteurId: technicien.id });
  await apresRapport(document.id, technicien, { nouveau: true });
}

/** Membre actif d'un service d'une étape « service » de la demande ? */
export async function membreDuServiceDeLaDT(documentId, userId) {
  const [r] = await sequelize.query(`
    SELECT 1 FROM workflows w
      JOIN service_members sm ON sm.service_id = w.pool_service_id AND sm.user_id = :u AND sm.is_active
     WHERE w.document_id = :d LIMIT 1`, { replacements: { d: documentId, u: userId }, type: QueryTypes.SELECT });
  return !!r;
}

/** Listes de « Mes tâches » : demandes à confirmer, et travaux à reprendre. */
export async function listesConfirmation(user, tenantId) {
  const champs = `d.id, d.title, d.metadata, d.created_at AS "createdAt", d.user_id AS "userId"`;
  const aConfirmer = await sequelize.query(`
    SELECT ${champs} FROM documents d
     WHERE d.tenant_id = :t AND d.category = 'Demande de travaux'
       AND d.metadata->'confirmation'->>'statut' = 'attendue'
       AND COALESCE(d.metadata->'intervention'->>'par', '') <> :u
       AND (d.user_id = :u OR EXISTS (
             SELECT 1 FROM workflows w WHERE w.document_id = d.id AND w.step = 1
                AND w.pool_service_id IS NULL AND w.validator_id = :u AND w.status = 'approved'))
     ORDER BY d.metadata->'confirmation'->>'demandeeLe' ASC LIMIT 50`,
  { replacements: { t: tenantId, u: user.id }, type: QueryTypes.SELECT });
  const aReprendre = await sequelize.query(`
    SELECT ${champs} FROM documents d
     WHERE d.tenant_id = :t AND d.category = 'Demande de travaux'
       AND d.metadata->'confirmation'->>'statut' = 'refusee'
       AND (d.metadata->'intervention'->>'par' = :u OR EXISTS (
             SELECT 1 FROM workflows w
               JOIN service_members sm ON sm.service_id = w.pool_service_id AND sm.user_id = :u AND sm.is_active
              WHERE w.document_id = d.id))
     ORDER BY d.metadata->'confirmation'->>'le' ASC LIMIT 50`,
  { replacements: { t: tenantId, u: user.id }, type: QueryTypes.SELECT });
  const forme = (d) => ({
    documentId: d.id, title: d.title, createdAt: d.createdAt,
    service: d.metadata?.service || null, demandeur: d.metadata?.demandeur || null, motif: d.metadata?.motif || null,
    type: d.metadata?.type || null, equipements: d.metadata?.equipements || null, equipementHorsListe: d.metadata?.equipementHorsListe || null,
    intervention: d.metadata?.intervention || null, confirmation: d.metadata?.confirmation || null,
  });
  return { aConfirmer: aConfirmer.map(forme), aReprendre: aReprendre.map(forme) };
}

/**
 * Tour du matin (appelé par les relances des demandes de travaux) :
 * rappel au bout de 3 jours, confirmation d'office au bout de 7.
 */
export async function suivreConfirmations(tenantId) {
  const docs = await sequelize.query(`
    SELECT id FROM documents
     WHERE tenant_id = :t AND category = 'Demande de travaux'
       AND metadata->'confirmation'->>'statut' = 'attendue'
       AND (metadata->'confirmation'->>'demandeeLe')::timestamptz < NOW() - (:j || ' days')::interval`,
  { replacements: { t: tenantId, j: String(JOURS_RAPPEL_CONFIRMATION) }, type: QueryTypes.SELECT });
  let n = 0;
  for (const { id } of docs) {
    const document = await Document.findByPk(id);
    const c = document?.metadata?.confirmation;
    if (!c) continue;
    const jours = (Date.now() - Date.parse(c.demandeeLe)) / 86400000;
    if (jours >= JOURS_CONFIRMATION_AUTO) {
      await enregistrerConfirmation(document, null, { ok: true, auto: true }).catch(() => {});
      n++;
    } else if (!c.rappelLe) {
      await document.update({ metadata: { ...document.metadata, confirmation: { ...c, rappelLe: new Date().toISOString() } } });
      await prevenir(await confirmateurs(document), `⏰ Confirmez les travaux : ${document.title}`,
        `Les travaux de la demande « ${document.title} » sont terminés depuis ${Math.floor(jours)} jours.\n`
        + 'Ouvrez « Mes tâches » pour confirmer que tout fonctionne, ou signaler un problème.\n'
        + `Sans réponse, ils seront considérés comme acceptés au bout de ${JOURS_CONFIRMATION_AUTO} jours.`,
        document.tenantId, `dt-confirmation-${document.id}`);
      n++;
    }
  }
  return n;
}
