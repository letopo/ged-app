// backend/src/utils/planningSigne.js
// Un planning se valide en signant son PDF (circuit du document) : le planning
// suit alors le document. Chaque étape signée valide le rôle correspondant ;
// quand tous les rôles ont signé, le planning passe à « Validé ».
//
// Le lien vient de document.metadata.scheduleId, écrit par le navigateur : une
// étape ne compte donc que si son signataire a bien la fonction attendue (ou s'il
// remplace la personne qui l'a).
import { Document, Schedule, ScheduleChangeLog, ScheduleValidation, Workflow } from '../models/index.js';
import sequelize from '../config/database.js';
import { STATUT_PAR_ROLE, estCoordonnateurLabo } from '../controllers/scheduleController.js';
import { getPosteHolders } from './posteResolver.js';
import { currentCycleSteps } from './workflowEngine.js';

const POSTES_PAR_ROLE = { dds: ['dds'], medical_chief: ['medecin_chef'], dg: ['dg', 'dga'] };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function aLeRole(etape, role) {
  const personnes = [etape.validatorId, etape.isSubstituted ? etape.originalValidatorId : null].filter(Boolean);
  if (role === 'lab_coordinator') {
    for (const id of personnes) if (await estCoordonnateurLabo(id)) return true;
    return false;
  }
  for (const code of POSTES_PAR_ROLE[role] || []) {
    const titulaires = await getPosteHolders(code);
    if (titulaires.some((u) => personnes.includes(u.id) || (u.substituteId && u.substituteId === etape.validatorId))) return true;
  }
  return false;
}

/**
 * Reporte sur le planning les signatures déjà posées sur son PDF.
 * Sans effet si le document n'est pas un planning ou si le planning n'attend rien.
 * @returns {Promise<string|null>} nouveau statut du planning, ou null si rien n'a changé
 */
export async function suivreSignaturesPlanning(documentId) {
  const document = await Document.findByPk(documentId);
  const scheduleId = document?.metadata?.scheduleId;
  if (!UUID.test(String(scheduleId || '')) || document.status === 'rejected') return null;
  const etapes = currentCycleSteps(await Workflow.findAll({ where: { documentId }, order: [['step', 'ASC']] }))
    .filter((w) => w.status === 'approved');
  if (!etapes.length) return null;

  return sequelize.transaction(async (transaction) => {
    // Verrou : deux étapes signées en même temps ne se marchent pas dessus
    const schedule = await Schedule.findOne({ where: { id: scheduleId, isActive: true }, lock: transaction.LOCK.UPDATE, transaction });
    if (!schedule || !String(schedule.status).startsWith('pending_')) return null;
    const validations = await ScheduleValidation.findAll({ where: { scheduleId }, order: [['validationOrder', 'ASC']], transaction });

    let derniere = null;
    const prises = new Set();
    for (const v of validations) {
      if (v.status === 'approved') continue;
      let etape = null;
      for (const e of etapes) if (!prises.has(e.id) && await aLeRole(e, v.validatorRole)) { etape = e; break; }
      if (!etape) break; // dans l'ordre : on s'arrête au premier rôle qui n'a pas signé
      prises.add(etape.id);
      await v.update({ status: 'approved', validatorUserId: etape.validatorId, validatedAt: etape.validatedAt || new Date() }, { transaction });
      derniere = etape;
    }
    if (!derniere) return null;

    const suivante = validations.find((v) => v.status !== 'approved');
    const statut = suivante ? STATUT_PAR_ROLE[suivante.validatorRole] : 'approved';
    const ancien = schedule.status;
    await schedule.update({
      status: statut,
      ...(suivante ? {} : { publishedAt: derniere.validatedAt || new Date(), publishedByUserId: derniere.validatorId }),
    }, { transaction });
    await ScheduleChangeLog.logChange({
      scheduleId,
      userId: derniere.validatorId,
      changeType: suivante ? 'validation' : 'publish',
      oldValue: { status: ancien },
      newValue: { status: statut },
      description: suivante
        ? `PDF signé, en attente de ${ScheduleValidation.getRoleLabel(suivante.validatorRole)}`
        : 'PDF signé par tous les signataires : planning validé',
    }, transaction);
    return statut;
  });
}
