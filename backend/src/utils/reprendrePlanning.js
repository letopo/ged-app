// backend/src/utils/reprendrePlanning.js
// Reprendre un planning déjà soumis pour le corriger, tant que personne n'a signé
// (ou s'il a été refusé). Le PDF envoyé est retiré du circuit et détaché du
// planning : l'ancienne version ne peut plus être signée à la place de la nouvelle.
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { Document, Schedule, ScheduleChangeLog, ScheduleValidation, User, Workflow } from '../models/index.js';
import { currentCycleSteps } from './workflowEngine.js';

const refus = (message, code = 409) => Object.assign(new Error(message), { code });

/** @returns {Promise<{schedule: Schedule, retires: number}>} */
export async function reprendrePlanning(scheduleId, user, trace = {}) {
  return sequelize.transaction(async (transaction) => {
    // Même verrou que suivreSignaturesPlanning : une signature posée au même moment passe avant ou après
    const schedule = await Schedule.findOne({ where: { id: scheduleId, isActive: true }, lock: transaction.LOCK.UPDATE, transaction });
    if (!schedule) throw refus('Planning non trouvé', 404);
    if (schedule.status === 'draft') throw refus('Ce planning est déjà en brouillon : vous pouvez le modifier.');
    if (!schedule.status.startsWith('pending_') && schedule.status !== 'rejected') throw refus('Planning déjà validé : il ne peut plus être modifié.');

    const ids = (await sequelize.query(
      'SELECT id FROM documents WHERE tenant_id = :t AND metadata->>\'scheduleId\' = :id',
      { replacements: { t: schedule.tenantId, id: schedule.id }, type: QueryTypes.SELECT, transaction },
    )).map((d) => d.id);
    const documents = await Document.findAll({ where: { id: ids }, transaction });
    const etapes = await Workflow.findAll({ where: { documentId: ids }, lock: transaction.LOCK.UPDATE, transaction });
    const refuse = schedule.status === 'rejected' || documents.some((d) => d.status === 'rejected');

    if (!refuse) {
      const signee = documents.flatMap((d) => currentCycleSteps(etapes.filter((e) => e.documentId === d.id))).find((e) => e.status === 'approved')
        || await ScheduleValidation.findOne({ where: { scheduleId, status: 'approved' }, transaction });
      if (signee) {
        const qui = await User.findByPk(signee.validatorId || signee.validatorUserId, { attributes: ['firstName', 'lastName'], transaction });
        throw refus(`Déjà signé${qui ? ` par ${qui.firstName} ${qui.lastName}` : ''} : demandez aux signataires de le refuser pour pouvoir le corriger.`);
      }
      if (documents.some((d) => d.status === 'approved')) throw refus('Le PDF de ce planning est déjà validé : il ne peut plus être modifié.');
    }

    for (const d of documents) {
      const { scheduleId: ancien, ...metadata } = d.metadata || {};
      await Workflow.update(
        { status: 'expired', comment: 'Planning repris pour correction : une nouvelle version sera envoyée' },
        { where: { documentId: d.id, status: ['pending', 'queued'] }, transaction },
      );
      await d.update({
        metadata: { ...metadata, scheduleIdRetire: ancien },
        ...(d.status === 'rejected' ? {} : { status: 'draft', title: `${d.title} (retiré)`.slice(0, 255) }),
      }, { transaction });
    }

    const ancienStatut = schedule.status;
    await ScheduleValidation.update(
      { status: 'pending', validatorUserId: null, validatedAt: null, rejectionReason: null, comments: null },
      { where: { scheduleId }, transaction },
    );
    await schedule.update({ status: 'draft' }, { transaction });
    await ScheduleChangeLog.logChange({
      scheduleId,
      userId: user.id,
      changeType: 'status_change',
      oldValue: { status: ancienStatut },
      newValue: { status: 'draft' },
      description: `Planning repris pour correction${documents.length ? `, ${documents.length} PDF retiré(s) du circuit` : ''}`,
      ...trace,
    }, transaction);
    return { schedule, retires: documents.length };
  });
}
