// backend/src/utils/carteDocument.js
// Cartes de suivi des documents créés depuis la Discussion (26/12/2026).
//  - Demande de travaux : carte « dt » (utils/dtDiscussion.js, état du Suivi technique).
//  - Demande de permission et ordre de mission : carte « doc », générique : en
//    attente de validation, validée, refusée ou expirée, avec les étapes du
//    circuit et un résumé (permission : périodes, jours, type, intérim ; ordre
//    de mission : n°, type, objet, missionnaires, conducteur, dates, véhicule).
//  - Chaque changement de circuit passe par postDocumentEvent
//    (utils/documentChatEvents.js), qui appelle signalerCartes : les conversations
//    qui montrent une carte du document reçoivent « chat:carte_updated ».
//  - Qui ne peut pas lire le document voit seulement sa catégorie et son état.
import { QueryTypes } from 'sequelize';
import { sequelize, Document, Workflow, User, Service, OrdreMissionType } from '../models/index.js';
import Conversation from '../models/Conversation.js';
import ChatMessage from '../models/ChatMessage.js';
import ChatMember from '../models/ChatMember.js';
import { hasDocumentReadAccess } from './documentVisibility.js';
import { getIO } from './socketManager.js';
import { currentCycleSteps } from './workflowEngine.js';

export const CARTE_DOC = 'doc';
export const CATEGORIE_PERMISSION = 'Demande de permission';
export const CATEGORIE_OM = 'Ordre de mission';
/** Catégories qui peuvent être postées en carte « doc » (créées depuis la Discussion). */
export const CATEGORIES_CARTE_DOC = [CATEGORIE_PERMISSION, CATEGORIE_OM];

export const LIBELLES_ETAT_DOC = {
  brouillon: 'Non envoyée',
  validation: 'En attente de validation',
  validee: 'Validée',
  rejetee: 'Refusée',
  expiree: 'Expirée',
};

/** État d'un document à circuit (fonction pure). */
export function etatDocument(document, etapes) {
  const steps = currentCycleSteps(etapes || []);
  if (document?.status === 'rejected' || steps.some((s) => s.status === 'rejected')) return 'rejetee';
  if (document?.status === 'approved') return 'validee';
  if (!steps.length) return 'brouillon';
  if (steps.every((s) => s.status === 'approved')) return 'validee';
  if (steps.every((s) => ['approved', 'expired'].includes(s.status))) return 'expiree';
  return 'validation';
}

const LIBELLES_PERMISSION = { Exceptionnel: 'Permission exceptionnelle' };

/** Résumé d'une demande de permission d'après ses métadonnées (fonction pure). */
export function resumePermission(meta = {}) {
  const periodes = (Array.isArray(meta.periods) ? meta.periods : [])
    .filter((p) => p?.startDate && p?.endDate)
    .map((p) => ({ du: p.startDate, au: p.endDate }));
  if (!periodes.length && meta.date_debut && meta.date_fin) periodes.push({ du: meta.date_debut, au: meta.date_fin });
  const type = meta.motif ? (LIBELLES_PERMISSION[meta.motif] || meta.motif) : null;
  return {
    demandeur: meta.noms_prenoms || null,
    service: meta.service || null,
    periodes,
    jours: Number(meta.totalDays) || null,
    type,
    evenement: meta.motif === 'Exceptionnel' ? meta.motif_exceptionnel || null : null,
    interim: meta.interim?.name || null,
  };
}

/** Résumé d'un ordre de mission d'après ses métadonnées (fonction pure). */
export function resumeOrdreMission(meta = {}, libelleType = null) {
  const missionnaires = (Array.isArray(meta.missionnaires) && meta.missionnaires.some((m) => m?.nom?.trim())
    ? meta.missionnaires.map((m) => m?.nom?.trim())
    : String(meta.nom_missionnaire || '').split(',').map((n) => n.trim())).filter(Boolean);
  return {
    numero: meta.numero_ordre || null,
    type: libelleType || meta.type_mission || null,
    objet: meta.objet_mission || null,
    service: meta.service_demandeur || null,
    missionnaires,
    conducteur: meta.nom_conducteur || null,
    depart: meta.date_depart ? { date: meta.date_depart, heure: meta.heure_depart || null } : null,
    retour: meta.date_retour ? { date: meta.date_retour, heure: meta.heure_retour || null } : null,
    vehicule: meta.vehicule_label || meta.immat_vehicule || null,
    frais: meta.frais_mission === true,
  };
}

const RESUMES = {
  [CATEGORIE_PERMISSION]: async (meta) => resumePermission(meta),
  [CATEGORIE_OM]: async (meta) => {
    const type = meta.type_mission ? await OrdreMissionType.findOne({ where: { code: meta.type_mission }, attributes: ['label'] }) : null;
    return resumeOrdreMission(meta, type?.label || null);
  },
};

const nomComplet = (u) => (u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() : null);

/** La personne voit-elle une carte de ce document dans l'une de ses conversations ? */
export async function voitUneCarte(documentId, userId) {
  const [row] = await sequelize.query(`
    SELECT 1 FROM chat_messages m
    JOIN chat_conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = :userId
    WHERE m.attachment_document_id = :documentId AND m.carte IS NOT NULL AND NOT m.is_deleted
    LIMIT 1`, { replacements: { documentId, userId }, type: QueryTypes.SELECT });
  return !!row;
}

/**
 * Données de la carte « doc » pour un utilisateur, ou null s'il ne peut ni lire
 * le document ni le voir dans l'une de ses conversations.
 */
export async function suiviDocument(documentId, user) {
  const doc = await Document.findByPk(documentId, { attributes: { exclude: ['extractedText'] } });
  if (!doc || !CATEGORIES_CARTE_DOC.includes(doc.category)) return null;
  const accessible = await hasDocumentReadAccess(doc, user);
  if (!accessible && !(await voitUneCarte(doc.id, user.id))) return null;

  const etapes = currentCycleSteps(await Workflow.findAll({
    where: { documentId: doc.id },
    include: [{ model: User, as: 'validator', attributes: ['id', 'firstName', 'lastName'] }],
    order: [['step', 'ASC']],
  }));
  const etat = etatDocument(doc, etapes);
  const base = {
    documentId: doc.id, accessible, categorie: doc.category,
    etat, libelleEtat: LIBELLES_ETAT_DOC[etat] || etat, creeLe: doc.createdAt,
  };
  if (!accessible) return base;

  const poolIds = [...new Set(etapes.map((s) => s.poolServiceId).filter(Boolean))];
  const services = poolIds.length ? await Service.findAll({ where: { id: poolIds }, attributes: ['id', 'name'] }) : [];
  const nomService = new Map(services.map((s) => [s.id, s.name]));
  const attente = etapes.find((s) => ['pending', 'en_pause'].includes(s.status));
  return {
    ...base,
    titre: doc.title,
    resume: RESUMES[doc.category] ? await RESUMES[doc.category](doc.metadata || {}) : null,
    etapes: etapes.map((s) => ({
      step: s.step,
      statut: s.status,
      service: s.poolServiceId ? nomService.get(s.poolServiceId) || 'Service' : null,
      nom: s.poolServiceId && !s.prisEnChargeAt && s.status !== 'approved' ? null : nomComplet(s.validator),
      date: s.validatedAt || null,
      enAttente: attente?.id === s.id,
    })),
  };
}

/**
 * Validateurs du dernier circuit qu'a choisi la personne pour cette catégorie
 * (dans l'ordre des étapes, titulaires d'origine si un remplaçant a validé),
 * pour préremplir le circuit d'une nouvelle demande. Comptes actifs seulement.
 */
export async function dernierCircuit(userId, categorie) {
  const [doc] = await sequelize.query(`
    SELECT d.id FROM documents d
    WHERE d.user_id = :userId AND d.category = :categorie
      AND EXISTS (SELECT 1 FROM workflows w WHERE w.document_id = d.id)
    ORDER BY d.created_at DESC LIMIT 1`,
  { replacements: { userId, categorie }, type: QueryTypes.SELECT });
  if (!doc) return [];
  const etapes = currentCycleSteps(await Workflow.findAll({ where: { documentId: doc.id }, order: [['step', 'ASC']] }));
  const ids = [];
  for (const s of etapes) {
    const id = s.originalValidatorId || s.validatorId;
    if (!s.poolServiceId && id && id !== userId && !ids.includes(id)) ids.push(id);
  }
  if (!ids.length) return [];
  const users = await User.findAll({ where: { id: ids, isActive: true }, attributes: ['id', 'firstName', 'lastName'] });
  const parId = new Map(users.map((u) => [u.id, u]));
  return ids.filter((id) => parId.has(id)).map((id) => {
    const u = parId.get(id);
    return { id: u.id, firstName: u.firstName, lastName: u.lastName };
  });
}

/** Prévient les conversations qui montrent une carte de ce document. Ne lève jamais d'erreur. */
export async function signalerCartes(documentId) {
  try {
    const io = getIO();
    if (!io || !documentId) return;
    const rows = await sequelize.query(`
      SELECT DISTINCT conversation_id FROM chat_messages
      WHERE attachment_document_id = :documentId AND carte IS NOT NULL AND NOT is_deleted`,
    { replacements: { documentId }, type: QueryTypes.SELECT });
    for (const r of rows) io.to(`conv:${r.conversation_id}`).emit('chat:carte_updated', { documentId });
  } catch (err) {
    console.warn('Cartes de suivi (signal) :', err.message);
  }
}

/**
 * Carte aussi dans le fil de discussion du document (créé au besoin), avec un
 * renvoi vers la conversation d'origine. Ne lève jamais d'erreur.
 */
export async function publierCarteDansFilDocument(document, auteur, conversationOrigineId, carte) {
  try {
    const origine = await Conversation.findByPk(conversationOrigineId, { attributes: ['id', 'type', 'name', 'documentId'] });
    if (origine?.type === 'document' && origine.documentId === document.id) return null;
    const nom = (document.title || document.category || 'Document').slice(0, 255);
    let fil = await Conversation.findOne({ where: { type: 'document', documentId: document.id } });
    if (!fil) {
      fil = await Conversation.create({
        type: 'document', name: nom, documentId: document.id,
        createdBy: auteur.id, tenantId: document.tenantId,
      });
    }
    await ChatMember.findOrCreate({
      where: { conversationId: fil.id, userId: auteur.id },
      defaults: { conversationId: fil.id, userId: auteur.id, role: 'member', lastReadAt: new Date(), joinedAt: new Date() },
    });
    const ou = origine?.type === 'direct' ? 'une conversation privée' : `la discussion « ${origine?.name || 'Discussion'} »`;
    const message = await ChatMessage.create({
      conversationId: fil.id, authorId: auteur.id,
      content: `Demande créée depuis ${ou}.`,
      attachmentDocumentId: document.id,
      attachmentName: nom,
      carte,
    });
    await Conversation.update({ lastMessageAt: new Date() }, { where: { id: fil.id } });
    // Sans titre : chaque membre redemande le message (droit de lire le document)
    getIO()?.to(`conv:${fil.id}`).emit('chat:message', {
      id: message.id, conversationId: fil.id, authorId: auteur.id, content: message.content,
      attachmentName: null, attachmentDocumentId: document.id, carte, hasFile: false,
      isDeleted: false, createdAt: message.createdAt, updatedAt: message.updatedAt,
      authorFirstName: auteur.firstName, authorLastName: auteur.lastName, authorUsername: auteur.username, authorRole: auteur.role,
    });
    return message;
  } catch (err) {
    console.error('Carte de suivi dans le fil du document :', err.message);
    return null;
  }
}
