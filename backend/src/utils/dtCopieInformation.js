// backend/src/utils/dtCopieInformation.js
// Demandes de travaux : copie pour information, sans signature (25/12/2026).
// Le chef de service de la Pharmacie n'a pas à viser les demandes de travaux
// Biomédical (il ne signe que les achats Biomédical), mais il doit les voir :
// à la soumission, la demande lui est transmise (onglet « Reçus » + notification).
import { Op } from 'sequelize';
import { Service, ServiceMember, User, Workflow } from '../models/index.js';
import { transmitToRecipients } from '../controllers/documentTransmissionController.js';

// Type de la demande (metadata.type) → services dont le chef reçoit une copie
export const DT_COPIE_INFORMATION = {
  Biomedical: ['Pharmacie'],
};

export const MESSAGE_COPIE = 'Pour information : aucune signature n’est demandée.';

/** Services à mettre en copie pour ce document (vide si aucun). */
export function servicesEnCopie(document) {
  if (document?.category !== 'Demande de travaux') return [];
  return DT_COPIE_INFORMATION[document.metadata?.type] || [];
}

async function chefsDesServices(noms, tenantId) {
  const services = await Service.findAll({ where: { name: { [Op.in]: noms }, tenantId }, attributes: ['id'] });
  if (!services.length) return [];
  const membres = await ServiceMember.findAll({
    where: { serviceId: { [Op.in]: services.map(s => s.id) }, fonction: 'Chef de Service', isActive: true },
    include: [{ model: User, as: 'user', attributes: ['id', 'firstName', 'lastName', 'email', 'isActive'] }],
  });
  return membres.map(m => m.user).filter(u => u && u.isActive !== false);
}

/**
 * Transmet la demande aux chefs des services en copie, sauf à ceux qui sont
 * déjà dans son circuit et à l'auteur. Ne bloque jamais la soumission.
 */
export async function transmettreCopieInformation(document, senderId) {
  const noms = servicesEnCopie(document);
  if (!noms.length) return 0;
  try {
    const chefs = await chefsDesServices(noms, document.tenantId);
    const circuit = new Set((await Workflow.findAll({ where: { documentId: document.id }, attributes: ['validatorId'] })).map(w => w.validatorId));
    const destinataires = chefs.filter(u => !circuit.has(u.id) && u.id !== document.userId);
    if (destinataires.length) await transmitToRecipients(document, senderId, destinataires, MESSAGE_COPIE);
    return destinataires.length;
  } catch (e) {
    console.error('⚠️ Copie pour information non transmise :', e.message);
    return 0;
  }
}
