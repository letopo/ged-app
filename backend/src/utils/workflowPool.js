// backend/src/utils/workflowPool.js
// Étapes adressées à un service (09/12/2026). Une demande de travaux envoyée au
// Biomédical, au MG ou à l'Informatique n'allait qu'à la personne qui porte
// l'adresse du service (ex. hsjm.cellulebiomedicale@gmail.com). Maintenant
// l'étape garde le service visé (Workflow.poolServiceId) : tous ses membres
// actifs la voient et sont prévenus, et le premier qui la prend devient son
// validateur (une seule étape, donc un seul cadre de signature pour le service).
import { Op } from 'sequelize';
import { ServiceMember, User, Workflow, Service, Document } from '../models/index.js';
import { notifyValidator } from './workflowEngine.js';
import { sendPushNotification } from '../services/pushNotificationService.js';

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
      // Demande de travaux urgente : alerte en plus, bien visible (25/12/2026)
      if (document?.category === 'Demande de travaux' && document.metadata?.priorite === 'urgente') {
        for (const m of members) {
          sendPushNotification(m.id, {
            type: 'dt_urgente', title: `🚨 Demande de travaux URGENTE : ${document.metadata?.service || document.title}`,
            body: String(document.metadata?.motif || document.title || '').slice(0, 140),
            icon: '/favicon.ico', badge: '/favicon.ico', tag: `dt-urgente-${document.id}`, requireInteraction: true,
            data: { url: '/my-tasks', timestamp: Date.now() },
          }).catch(() => {});
        }
      }
      return;
    }
  }
  const validator = await User.findByPk(task.validatorId);
  if (validator) await notifyValidator(validator, document, isFirst);
}

/** Date du jour (Afrique/Douala) au format AAAA-MM-JJ. */
function aujourdhui() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala' }).format(new Date());
}

/**
 * La personne est-elle indisponible aujourd'hui ? Absente (statut « Absent »)
 * ou en permission (demande de permission approuvée qui couvre la date du jour).
 * Renvoie le motif, ou null si elle est là.
 */
export async function motifIndisponible(user) {
  if (!user) return null;
  if (user.isAbsent) return 'absent';
  const jour = aujourdhui();
  const permissions = await Document.findAll({
    where: { userId: user.id, category: 'Demande de permission', status: 'approved' },
    attributes: ['metadata'],
    order: [['createdAt', 'DESC']],
    limit: 30,
  });
  for (const p of permissions) {
    const m = p.metadata || {};
    const periodes = Array.isArray(m.periods) && m.periods.length
      ? m.periods.map((x) => ({ debut: x?.startDate, fin: x?.endDate }))
      : [{ debut: m.date_debut, fin: m.date_fin }];
    if (periodes.some(({ debut, fin }) => debut && String(debut).slice(0, 10) <= jour && jour <= String(fin || debut).slice(0, 10))) {
      return 'permission';
    }
  }
  return null;
}

/**
 * Étapes de service en attente vues par un membre du service, pour « Mes tâches »
 * (23/12/2026) :
 *  - pas encore prises (prisEnChargeAt NULL), y compris celles qui me sont
 *    proposées par défaut → bouton « Je la prends » ;
 *  - prises par un collègue → « En cours chez X », sans bouton, sauf si X est
 *    absent ou en permission (alors « Reprendre »).
 */
export async function takeablePoolTasks(userId, include = []) {
  const serviceIds = await myServiceIds(userId);
  if (!serviceIds.length) return [];
  const taches = await Workflow.findAll({
    where: {
      poolServiceId: { [Op.in]: serviceIds },
      status: 'pending',
      [Op.or]: [{ prisEnChargeAt: null }, { validatorId: { [Op.ne]: userId } }],
    },
    include: [
      ...include,
      { model: User, as: 'validator', attributes: ['id', 'firstName', 'lastName', 'isAbsent'] },
      { model: Service, as: 'poolService', attributes: ['id', 'name'] },
    ],
    order: [['assignedAt', 'ASC']],
  });
  const motifs = new Map();
  const resultat = [];
  for (const t of taches) {
    const json = t.toJSON();
    if (!t.prisEnChargeAt) {
      resultat.push({ ...json, aPrendre: true });
      continue;
    }
    const v = t.validator;
    if (v && !motifs.has(v.id)) motifs.set(v.id, await motifIndisponible(v));
    const motif = v ? motifs.get(v.id) : 'absent';
    resultat.push({
      ...json,
      aPrendre: !!motif,
      priseParCollegue: {
        nom: v ? `${v.firstName} ${v.lastName}` : '—',
        depuis: t.prisEnChargeAt,
        indisponible: motif, // null | 'absent' | 'permission'
      },
    });
  }
  return resultat;
}
