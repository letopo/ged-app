// backend/src/utils/programmeMensuel.js
// Programme mensuel d'une équipe de journée, au format papier (« PROGRAMME DES
// MAJORS »), gardé dans schedules.content.mensuel : une ligne par personne, J du
// lundi au vendredi, R le samedi et le dimanche, jours modifiables, et des congés
// (du … au …) qui couvrent les jours d'une seule case.
// Comme sur le papier, le tableau a toujours 31 colonnes : un mois plus court est
// complété par les premiers jours du mois suivant.
import { Op } from 'sequelize';
import { Schedule, ServiceMember, User } from '../models/index.js';

export const COLONNES = 31;
/** Types de planning qui utilisent ce format ; `fonction` : personnes proposées au premier programme. */
export const PROGRAMMES_MENSUELS = { majors: { fonction: 'Major' } };
export const estProgrammeMensuel = (type) => Object.hasOwn(PROGRAMMES_MENSUELS, type);

const CODES = ['J', 'R'];
const MAX_LIGNES = 60;
const MAX_CONGES = 4;
const texte = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleMois = (annee, mois) => `${annee}-${String(mois).padStart(2, '0')}`;
const dateIso = (v) => {
  const s = String(v ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
};

/** J du lundi au vendredi, R le week-end. */
export const joursOuvres = (annee, mois) => Array.from({ length: COLONNES }, (_, i) => (
  [0, 6].includes(new Date(Date.UTC(annee, mois - 1, i + 1)).getUTCDay()) ? 'R' : 'J'));

function normaliserConge(c) {
  const du = dateIso(c?.du); const au = dateIso(c?.au);
  if (!du && !au) return null;
  if (du && au && au < du) return null;
  return { type: c?.type === 'CM' ? 'CM' : 'CA', du, au };
}

/** Programme reçu du navigateur → programme propre pour ce mois (null si illisible). */
export function normaliserMensuel(mensuel, annee, mois) {
  if (!mensuel || typeof mensuel !== 'object' || !Array.isArray(mensuel.lignes)) return null;
  return {
    version: 1,
    mois: cleMois(annee, mois),
    lignes: mensuel.lignes.slice(0, MAX_LIGNES).map((l) => ({
      nom: texte(l?.nom, 60),
      jours: Array.from({ length: COLONNES }, (_, i) => (CODES.includes(l?.jours?.[i]) ? l.jours[i] : '')),
      conges: (Array.isArray(l?.conges) ? l.conges : []).map(normaliserConge).filter(Boolean).slice(0, MAX_CONGES),
    })).filter((l) => l.nom),
  };
}

/** Nouveau mois : mêmes personnes, congés pas encore terminés, semaine normale. */
export function reprendreMensuel(precedent, annee, mois) {
  if (!Array.isArray(precedent?.lignes)) return null;
  const premier = `${cleMois(annee, mois)}-01`;
  return normaliserMensuel({
    lignes: precedent.lignes.map((l) => ({
      nom: l.nom,
      jours: joursOuvres(annee, mois),
      conges: (l.conges || []).filter((c) => !c.au || c.au >= premier),
    })),
  }, annee, mois);
}

export async function mensuelACopier({ type, annee, mois, transaction } = {}) {
  const avant = annee * 100 + mois;
  const candidats = (await Schedule.findAll({
    where: { scheduleType: type, isActive: true, content: { [Op.ne]: null } },
    order: [['year', 'DESC'], ['month', 'DESC'], ['createdAt', 'DESC']],
    transaction,
  })).filter((s) => s.content?.mensuel?.lignes?.length);
  const precedent = candidats.find((s) => s.year * 100 + s.month < avant) || candidats.find((s) => s.year * 100 + s.month !== avant);
  if (precedent) return reprendreMensuel(precedent.content.mensuel, annee, mois);

  // Premier programme : les personnes qui ont cette fonction dans les services
  const membres = await ServiceMember.findAll({
    where: { fonction: PROGRAMMES_MENSUELS[type].fonction, isActive: true },
    include: [{ model: User, as: 'user', attributes: ['lastName'], where: { isActive: true } }],
    transaction,
  });
  const noms = new Map(membres.map((m) => [m.userId, texte(m.user.lastName, 60).toUpperCase()]));
  return normaliserMensuel({
    lignes: [...noms.values()].sort((a, b) => a.localeCompare(b)).map((nom) => ({ nom, jours: joursOuvres(annee, mois) })),
  }, annee, mois);
}
