// backend/src/utils/workflowPool.js
// Étapes adressées à un service (09/12/2026). Une demande de travaux envoyée au
// Biomédical, au MG ou à l'Informatique n'allait qu'à la personne qui porte
// l'adresse du service (ex. hsjm.cellulebiomedicale@gmail.com). Maintenant
// l'étape garde le service visé (Workflow.poolServiceId) : tous ses membres
// actifs la voient et sont prévenus, et le premier qui la prend devient son
// validateur (une seule étape, donc un seul cadre de signature pour le service).
import { Op } from 'sequelize';
import { ServiceMember, User, Workflow, Service } from '../models/index.js';
import { notifyValidator } from './workflowEngine.js';

/** Services actifs de l'utilisateur. */
export async function myServiceIds(userId) {
  const rows = await ServiceMember.findAll({ where: { userId, isActive: true }, attributes: ['serviceId'] });
  return rows.map((r) => r.serviceId);
}

/** Membres actifs (comptes actifs) d'un service. */
export async function poolMembers(serviceId) {
  if (!serviceId) return [];
  const rows = await ServiceMember.findAll({
    where: { serviceId, isActive: true },
    include: [{ model: User, as: 'user', where: { isActive: true }, attributes: ['id', 'firstName', 'lastName', 'email'] }],
  });
  const vus = new Set();
  return rows.map((r) => r.user).filter((u) => u && !vus.has(u.id) && vus.add(u.id));
}

/** L'utilisateur est-il membre actif de ce service ? */
export async function isPoolMember(userId, serviceId) {
  if (!serviceId) return false;
  return !!(await ServiceMember.findOne({ where: { userId, serviceId, isActive: true }, attributes: ['id'] }));
}

/**
 * Prévient la ou les personnes d'une étape qui devient active : tous les membres
 * du service pour une étape « service », sinon son validateur.
 */
export async function notifyStep(task, document, isFirst = false) {
  if (task.poolServiceId) {
    const members = await poolMembers(task.poolServiceId);
    if (members.length) {
      for (const m of members) await notifyValidator(m, document, isFirst);
      return;
    }
  }
  const validator = await User.findByPk(task.validatorId);
  if (validator) await notifyValidator(validator, document, isFirst);
}

/**
 * Étapes de service en attente que l'utilisateur peut prendre (membre du service,
 * pas déjà son validateur). Pour « Mes tâches ».
 */
export async function takeablePoolTasks(userId, include = []) {
  const serviceIds = await myServiceIds(userId);
  if (!serviceIds.length) return [];
  return Workflow.findAll({
    where: { poolServiceId: { [Op.in]: serviceIds }, status: 'pending', validatorId: { [Op.ne]: userId } },
    include: [
      ...include,
      { model: User, as: 'validator', attributes: ['id', 'firstName', 'lastName'] },
      { model: Service, as: 'poolService', attributes: ['id', 'name'] },
    ],
    order: [['assignedAt', 'ASC']],
  });
}
