// backend/src/utils/autoSignFirstStep.js
// Signature automatique de la 1re étape d'un circuit par la personne qui envoie
// le document (21/12/2026, caisse pharmacie : les caissières oubliaient d'aller
// dans « Mes tâches » signer ce qu'elles venaient d'envoyer).
//
// On rejoue la validation « Signer et cacheter » du circuit (workflowController
// .validateTask) : même rendu dans le cadre de l'étape, même passage à l'étape
// suivante (notifiée), même journal et même historique. Rien n'est dupliqué.
import { User, Workflow } from '../models/index.js';
import { validateTask } from '../controllers/workflowController.js';
import { createWorkflowForDocument } from './workflowEngine.js';
import { notifyStep } from './workflowPool.js';

function validationTypeFor(user) {
  if (user?.signaturePath && user?.stampPath) return 'approve_sign_stamp';
  if (user?.signaturePath) return 'signature';
  if (user?.stampPath) return 'stamp';
  return null;
}

/**
 * Signe (signature + cachet du profil) l'étape 1 du document si elle revient à
 * l'utilisateur qui envoie. Ne lève jamais : en cas d'échec, l'étape reste en
 * attente dans « Mes tâches », comme avant.
 * @returns {Promise<{ signed: boolean, reason?: string, message?: string }>}
 */
export async function autoSignFirstStep(req, document) {
  try {
    const task = await Workflow.findOne({ where: { documentId: document.id, step: 1, status: 'pending' } });
    if (!task || task.validatorId !== req.user.id) return { signed: false, reason: 'not_sender' };
    const user = await User.findByPk(req.user.id, { attributes: ['id', 'signaturePath', 'stampPath'] });
    const validationType = validationTypeFor(user);
    if (!validationType) {
      return { signed: false, reason: 'no_signature', message: 'Aucune signature ni cachet dans votre profil : signez le document dans « Mes tâches ».' };
    }

    // Requête « interne » : mêmes droits et même journal que l'utilisateur, autre cible
    const innerReq = Object.create(req);
    innerReq.params = { taskId: task.id };
    innerReq.body = { status: 'approved', validationType, comment: 'Signé à l’envoi' };
    let statusCode = 200;
    let payload = null;
    const innerRes = {
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; },
    };
    await validateTask(innerReq, innerRes);
    if (statusCode >= 400 || !payload?.success) {
      return { signed: false, reason: 'validation_failed', message: `Signature automatique impossible${payload?.message ? ` (${payload.message.replace(/ ?(puis recommencez\.|Rien n'a été validé\.)/g, '').trim()})` : ''} : signez le document dans « Mes tâches ».` };
    }
    return { signed: true };
  } catch (err) {
    console.error('Signature automatique à l’envoi :', err);
    return { signed: false, reason: 'error', message: 'Signature automatique impossible : signez le document dans « Mes tâches ».' };
  }
}

/**
 * Crée le circuit puis, si la 1re étape revient à celle qui envoie, la signe aussitôt :
 * le document part directement chez le signataire suivant. Sans signature possible,
 * l'étape 1 reste dans « Mes tâches » et son titulaire est prévenu comme avant.
 * Les erreurs de création du circuit sont propagées (l'appelant annule le document).
 */
export async function createCircuitSignedBySender(req, document, validatorIds) {
  const senderFirst = validatorIds[0] === req.user.id;
  const workflows = await createWorkflowForDocument(document, validatorIds, req.tenantId, { notifyFirst: !senderFirst });
  if (!senderFirst) return { signed: false, reason: 'not_sender' };
  const result = await autoSignFirstStep(req, document);
  if (!result.signed) {
    notifyStep(workflows[0], document, true).catch((e) => console.warn('⚠️ Notification étape 1 :', e.message));
  }
  return result;
}
