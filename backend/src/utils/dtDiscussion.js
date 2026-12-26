// backend/src/utils/dtDiscussion.js
// Demande de travaux créée depuis la Discussion (26/12/2026).
//  - La demande est créée comme depuis la page « Nouvelle DT » (même PDF, même
//    circuit), puis un message « carte » (chat_messages.carte = 'dt') la montre
//    dans la conversation d'origine ET dans le fil de discussion du document.
//  - La carte affiche l'état en direct : en attente de visa, à faire, en cours,
//    bloquée (motif), terminée, refusée. À chaque changement (majCarteDT), les
//    conversations qui la montrent reçoivent « chat:dt_updated ».
//  - Qui ne peut pas lire la demande voit seulement son type, sa priorité et
//    son état (pas le titre, le service, le motif ni les noms).
import { QueryTypes } from 'sequelize';
import { sequelize, Document, Workflow, User, Service } from '../models/index.js';
import Conversation from '../models/Conversation.js';
import ChatMessage from '../models/ChatMessage.js';
import ChatMember from '../models/ChatMember.js';
import { hasDocumentReadAccess } from './documentVisibility.js';
import { getIO } from './socketManager.js';
import { currentCycleSteps } from './workflowEngine.js';
import { etatDepuisCircuit, texteBlocage } from './dtSuiviTechnique.js';
import { prioriteDe } from './dtPriorite.js';

export const CATEGORIE_DT = 'Demande de travaux';
export const CARTE_DT = 'dt';

export const LIBELLES_ETAT = {
  validation: 'En attente de visa',
  a_faire: 'À faire',
  en_cours: 'En cours',
  bloque: 'Bloquée',
  termine: 'Terminée',
  rejetee: 'Refusée',
  expiree: 'Expirée',
};

/**
 * État de la carte (fonction pure) d'après le document et les étapes du cycle en cours.
 * Avant l'étape du service technique : « validation » (visa du Major ou du Chef).
 */
export function etatCarte(document, etapes) {
  const steps = currentCycleSteps(etapes || []);
  if (document?.status === 'rejected' || steps.some((s) => s.status === 'rejected')) return 'rejetee';
  const e = etatDepuisCircuit(steps);
  if (e) return e.rejetee ? 'rejetee' : e.etat;
  if (document?.status === 'approved') return 'termine';
  if (steps.length && steps.every((s) => ['approved', 'expired'].includes(s.status)) && steps.some((s) => s.status === 'expired')) return 'expiree';
  return 'validation';
}

/** Étape qui attend quelqu'un (la première en attente ou en pause), sinon null. */
export function etapeEnAttente(etapes) {
  return currentCycleSteps(etapes || []).find((s) => ['pending', 'en_pause'].includes(s.status)) || null;
}

const nomComplet = (u) => (u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() : null);

/** La personne voit-elle une carte de cette demande dans l'une de ses conversations ? */
async function voitUneCarte(documentId, userId) {
  const [row] = await sequelize.query(`
    SELECT 1 FROM chat_messages m
    JOIN chat_conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = :userId
    WHERE m.attachment_document_id = :documentId AND m.carte = :carte AND NOT m.is_deleted
    LIMIT 1`, { replacements: { documentId, userId, carte: CARTE_DT }, type: QueryTypes.SELECT });
  return !!row;
}

/**
 * Données de la carte pour un utilisateur, ou null s'il ne peut ni lire la demande
 * ni la voir dans l'une de ses conversations.
 */
export async function suiviDT(documentId, user) {
  const doc = await Document.findByPk(documentId, { attributes: { exclude: ['extractedText'] } });
  if (!doc || doc.category !== CATEGORIE_DT) return null;
  const accessible = await hasDocumentReadAccess(doc, user);
  if (!accessible && !(await voitUneCarte(doc.id, user.id))) return null;

  const etapes = currentCycleSteps(await Workflow.findAll({
    where: { documentId: doc.id },
    include: [{ model: User, as: 'validator', attributes: ['id', 'firstName', 'lastName'] }],
    order: [['step', 'ASC']],
  }));
  const meta = doc.metadata || {};
  const etat = etatCarte(doc, etapes);
  const base = {
    documentId: doc.id, accessible, etat, libelleEtat: LIBELLES_ETAT[etat] || etat,
    type: meta.type || null, priorite: prioriteDe(meta), creeLe: doc.createdAt,
  };
  if (!accessible) return base;

  const poolIds = [...new Set(etapes.map((s) => s.poolServiceId).filter(Boolean))];
  const services = poolIds.length ? await Service.findAll({ where: { id: poolIds }, attributes: ['id', 'name'] }) : [];
  const nomService = new Map(services.map((s) => [s.id, s.name]));
  const attente = etapeEnAttente(etapes);
  return {
    ...base,
    titre: doc.title,
    service: meta.service || null,
    motif: meta.motif || null,
    demandeur: meta.demandeur || null,
    etapes: etapes.map((s) => ({
      step: s.step,
      statut: s.status,
      service: s.poolServiceId ? nomService.get(s.poolServiceId) || 'Service technique' : null,
      // Étape d'un service : le nom n'apparaît qu'une fois la demande prise en charge
      nom: s.poolServiceId && !s.prisEnChargeAt && s.status !== 'approved' ? null : nomComplet(s.validator),
      date: s.validatedAt || null,
      enAttente: attente?.id === s.id,
    })),
    blocage: etat === 'bloque' ? texteBlocage(meta.blocage) : null,
    confirmation: meta.confirmation?.statut || null,
    resultat: meta.intervention?.resultat || null,
  };
}

/** Prévient les conversations qui montrent une carte de cette demande. */
export async function signalerCartesDT(documentId) {
  const io = getIO();
  if (!io || !documentId) return;
  const rows = await sequelize.query(`
    SELECT DISTINCT conversation_id FROM chat_messages
    WHERE attachment_document_id = :documentId AND carte = :carte AND NOT is_deleted`,
  { replacements: { documentId, carte: CARTE_DT }, type: QueryTypes.SELECT });
  for (const r of rows) io.to(`conv:${r.conversation_id}`).emit('chat:dt_updated', { documentId });
}

/**
 * Carte aussi dans le fil de discussion du document (créé au besoin), avec un
 * renvoi vers la conversation d'origine. Ne lève jamais d'erreur.
 */
export async function publierCarteDansFilDocument(document, auteur, conversationOrigineId) {
  try {
    const origine = await Conversation.findByPk(conversationOrigineId, { attributes: ['id', 'type', 'name', 'documentId'] });
    if (origine?.type === 'document' && origine.documentId === document.id) return null;
    let fil = await Conversation.findOne({ where: { type: 'document', documentId: document.id } });
    if (!fil) {
      fil = await Conversation.create({
        type: 'document', name: document.title || 'Demande de travaux', documentId: document.id,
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
      attachmentName: (document.title || 'Demande de travaux').slice(0, 255),
      carte: CARTE_DT,
    });
    await Conversation.update({ lastMessageAt: new Date() }, { where: { id: fil.id } });
    // Sans titre : chaque membre redemande le message (droit de lire le document)
    getIO()?.to(`conv:${fil.id}`).emit('chat:message', {
      id: message.id, conversationId: fil.id, authorId: auteur.id, content: message.content,
      attachmentName: null, attachmentDocumentId: document.id, carte: CARTE_DT, hasFile: false,
      isDeleted: false, createdAt: message.createdAt, updatedAt: message.updatedAt,
      authorFirstName: auteur.firstName, authorLastName: auteur.lastName, authorUsername: auteur.username, authorRole: auteur.role,
    });
    return message;
  } catch (err) {
    console.error('Carte DT dans le fil du document :', err.message);
    return null;
  }
}
