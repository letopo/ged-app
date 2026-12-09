// backend/src/utils/documentVisibility.js
// Logique centralisée : qui peut voir quel document (évite la duplication qui existait
// auparavant dans getDocuments / getDocument / searchDocuments / getArchivedDocuments).

import { Op } from 'sequelize';
import { getPosteHolders } from './posteResolver.js';
import { ServiceMember, Workflow, DocumentTransmission, Document, User } from '../models/index.js';
import { canReadDocumentCategory, buildCategoryRestrictionWhere as categoryWhere } from './categoryAccess.js';

// Documents générés par le RH : visibles uniquement par l'admin
export const canViewHRDocuments = (user) => ['admin', 'superadmin'].includes(user.role);

// Retourne les userId des titulaires du poste RH (documents générés par les RH,
// masqués aux directeurs — voir buildDocumentAccessWhere)
export const getHRUserIds = async () => (await getPosteHolders('rh')).map(u => u.id);

export const isAdminOrDirector = (user) =>
  ['admin', 'superadmin'].includes(user.role) || user.role === 'director';

// Confidentialité par catégorie (plafond appliqué en plus des autres droits) :
// règles réglées par tenant dans Paramètres › Confidentialité (utils/categoryAccess.js).
export { buildCategoryRestrictionWhere } from './categoryAccess.js';

// Services actifs de l'utilisateur
async function activeServiceIds(userId) {
  const rows = await ServiceMember.findAll({ where: { userId, isActive: true }, attributes: ['serviceId'] });
  return rows.map(r => r.serviceId);
}

// Étapes de circuit qui concernent l'utilisateur : les siennes, et celles adressées
// à un de ses services (demandes de travaux envoyées au service, 09/12/2026)
function circuitWhere(userId, serviceIds) {
  return serviceIds.length
    ? { [Op.or]: [{ validatorId: userId }, { poolServiceId: { [Op.in]: serviceIds } }] }
    : { validatorId: userId };
}

// Documents où l'utilisateur figure dans le circuit de validation ou qu'on lui a transmis
async function getInvolvedDocumentIds(userId) {
  const serviceIds = await activeServiceIds(userId);
  const [validatorRows, receivedRows] = await Promise.all([
    Workflow.findAll({ where: circuitWhere(userId, serviceIds), attributes: ['documentId'] }),
    DocumentTransmission.findAll({ where: { toUserId: userId }, attributes: ['documentId'] }),
  ]);
  return [...new Set([...validatorRows, ...receivedRows].map(r => r.documentId))];
}

export async function isInvolvedInDocument(documentId, userId) {
  const serviceIds = await activeServiceIds(userId);
  const [asValidator, asRecipient] = await Promise.all([
    Workflow.findOne({ where: { documentId, ...circuitWhere(userId, serviceIds) }, attributes: ['id'] }),
    DocumentTransmission.findOne({ where: { documentId, toUserId: userId }, attributes: ['id'] }),
  ]);
  return Boolean(asValidator || asRecipient);
}

// ── Documents du super-admin (03/12/2026) ────────────────────────────────────
// Un document émis par un super-admin, et tout document qui en découle (pièce de
// caisse, document lié… via linkedDocumentId, à n'importe quelle profondeur), n'est
// visible que par : son auteur, les personnes de son circuit de validation, celles
// à qui on l'a transmis, et les super-admins. Les admins et le DG n'ont plus leur
// accès général à ces documents. Les statistiques (comptages) ne sont pas filtrées.
const MAX_PROFONDEUR = 20;

async function getSuperadminIds() {
  return (await User.findAll({ where: { role: 'superadmin' }, attributes: ['id'] })).map(u => u.id);
}

// Tous les documents protégés : ceux des super-admins, puis leurs descendants
export async function getProtectedDocumentIds() {
  const superIds = await getSuperadminIds();
  if (!superIds.length) return [];
  const ids = new Set();
  let frontier = (await Document.findAll({ where: { userId: { [Op.in]: superIds } }, attributes: ['id'] })).map(d => d.id);
  for (let depth = 0; frontier.length && depth < MAX_PROFONDEUR; depth++) {
    frontier.forEach(id => ids.add(id));
    const enfants = await Document.findAll({ where: { linkedDocumentId: { [Op.in]: frontier } }, attributes: ['id'] });
    frontier = enfants.map(d => d.id).filter(id => !ids.has(id));
  }
  return [...ids];
}

// Ce document (ou un de ses ancêtres) a-t-il été émis par un super-admin ?
export async function isProtectedDocument(document) {
  const superIds = await getSuperadminIds();
  if (!superIds.length || !document) return false;
  // Document chargé sans ses liens (attributs partiels) : on le relit
  let doc = document.userId === undefined || document.linkedDocumentId === undefined
    ? await Document.findByPk(document.id, { attributes: ['id', 'userId', 'linkedDocumentId'] })
    : document;
  const vus = new Set();
  for (let depth = 0; doc && depth < MAX_PROFONDEUR; depth++) {
    if (superIds.includes(doc.userId)) return true;
    if (!doc.linkedDocumentId || vus.has(doc.linkedDocumentId)) return false;
    vus.add(doc.id);
    doc = await Document.findByPk(doc.linkedDocumentId, { attributes: ['id', 'userId', 'linkedDocumentId'] });
  }
  return false;
}

// Accès à un document protégé : super-admin, auteur, circuit ou destinataire.
// Vrai aussi pour tout document non protégé (les autres règles s'appliquent alors).
export async function canSeeProtectedDocument(document, user) {
  if (user.role === 'superadmin' || document.userId === user.id) return true;
  if (!(await isProtectedDocument(document))) return true;
  return isInvolvedInDocument(document.id, user.id);
}

// Les droits d'admin (modifier, supprimer, archiver, relancer…) ne s'appliquent
// pas aux documents du super-admin : seuls les super-admins les gardent. Un admin
// du circuit peut lire et valider, pas supprimer ni modifier. L'auteur garde ses
// droits d'auteur (vérifiés à part par l'appelant).
export async function hasAdminRightsOn(document, user, roles = ['admin', 'superadmin']) {
  if (!roles.includes(user.role)) return false;
  if (user.role === 'superadmin') return true;
  return !(await isProtectedDocument(document));
}

// Fragment qui retire des listes les documents protégés où l'utilisateur n'intervient pas
async function buildProtectedWhere(user) {
  if (user.role === 'superadmin') return null;
  const protectedIds = await getProtectedDocumentIds();
  if (!protectedIds.length) return null;
  const involvedIds = await getInvolvedDocumentIds(user.id);
  const permis = [{ id: { [Op.notIn]: protectedIds } }, { userId: user.id }];
  if (involvedIds.length) permis.push({ id: { [Op.in]: involvedIds } });
  return { [Op.or]: permis };
}

// Fragment Sequelize (à combiner via Op.and avec le reste du where, jamais un 2e Op.or
// directement sur le même objet) qui filtre les documents qu'un utilisateur peut lister.
// Retourne `null` si aucune restriction n'est nécessaire (admin/superadmin sans exclusion HR).
export async function buildDocumentAccessWhere(user) {
  const [base, protege] = await Promise.all([buildBaseAccessWhere(user), buildProtectedWhere(user)]);
  if (!protege) return base;
  return base ? { [Op.and]: [base, protege] } : protege;
}

async function buildBaseAccessWhere(user) {
  if (isAdminOrDirector(user)) {
    if (canViewHRDocuments(user)) return null;
    const hrUserIds = await getHRUserIds();
    if (!hrUserIds.length) return null;
    // Un document RH reste visible quand on m'a demandé de le valider ou qu'on me l'a transmis
    const involvedDocIds = await getInvolvedDocumentIds(user.id);
    const notHR = { userId: { [Op.notIn]: hrUserIds } };
    return involvedDocIds.length ? { [Op.or]: [notHR, { id: { [Op.in]: involvedDocIds } }] } : notHR;
  }

  const memberships = await ServiceMember.findAll({
    where: { userId: user.id, isActive: true },
    attributes: ['serviceId'],
  });
  const myServiceIds = memberships.map(m => m.serviceId);

  const validatorRows = await Workflow.findAll({
    where: circuitWhere(user.id, myServiceIds),
    attributes: ['documentId'],
  });
  const myValidatorDocIds = validatorRows.map(w => w.documentId);

  // Documents qu'on m'a transmis (cf. documentTransmissionController)
  const receivedRows = await DocumentTransmission.findAll({
    where: { toUserId: user.id },
    attributes: ['documentId'],
  });
  const myReceivedDocIds = receivedRows.map(r => r.documentId);

  const orConditions = [{ userId: user.id }];
  if (myServiceIds.length) {
    orConditions.push({ visibility: 'service', serviceId: { [Op.in]: myServiceIds } });
  }
  if (myValidatorDocIds.length) {
    orConditions.push({ id: { [Op.in]: myValidatorDocIds } });
  }
  if (myReceivedDocIds.length) {
    orConditions.push({ id: { [Op.in]: myReceivedDocIds } });
  }
  return { [Op.or]: orConditions };
}

// `where` restreint aux documents que l'utilisateur peut lister (droits + plafond par catégorie).
export async function readableWhere(user, where = {}) {
  const conditions = [where, await buildDocumentAccessWhere(user), await categoryWhere(user)].filter(Boolean);
  return { [Op.and]: conditions };
}

// Vérifie l'accès à UN document déjà chargé (getDocument, downloadDocument, ...).
export async function hasDocumentReadAccess(document, user) {
  if (!(await canSeeProtectedDocument(document, user))) return false;
  if (isAdminOrDirector(user)) {
    const hrUserIds = await getHRUserIds();
    if (hrUserIds.includes(document.userId) && !canViewHRDocuments(user) && document.userId !== user.id
        && !(await isInvolvedInDocument(document.id, user.id))) {
      return false;
    }
  } else {
    let hasAccess = document.userId === user.id;
    if (!hasAccess && document.visibility === 'service' && document.serviceId) {
      const membership = await ServiceMember.findOne({
        where: { userId: user.id, serviceId: document.serviceId, isActive: true },
      });
      hasAccess = !!membership;
    }
    if (!hasAccess) {
      const validatorRow = await Workflow.findOne({
        where: { documentId: document.id, ...circuitWhere(user.id, await activeServiceIds(user.id)) },
      });
      hasAccess = !!validatorRow;
    }
    if (!hasAccess) {
      const received = await DocumentTransmission.findOne({
        where: { documentId: document.id, toUserId: user.id },
      });
      hasAccess = !!received;
    }
    if (!hasAccess) return false;
  }

  return canReadDocumentCategory(document, user);
}

// Résout à quel service rattacher un nouveau document "service" au moment de l'upload :
// priorité au service où l'utilisateur est Chef de Service, sinon son service actif le plus ancien.
// Retourne `null` si l'utilisateur n'a aucun ServiceMember actif.
export async function resolveUploaderServiceId(userId) {
  const memberships = await ServiceMember.findAll({
    where: { userId, isActive: true },
    order: [['createdAt', 'ASC']],
  });
  if (!memberships.length) return null;
  const asChef = memberships.find(m => m.fonction === 'Chef de Service');
  return (asChef || memberships[0]).serviceId;
}
