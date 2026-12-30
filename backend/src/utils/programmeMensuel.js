// backend/src/utils/programmeMensuel.js
// Programme mensuel d'une équipe de journée, au format papier (« PROGRAMME DES
// MAJORS »), gardé dans schedules.content.mensuel : une ligne par personne, J du
// lundi au vendredi, R le samedi et le dimanche, jours modifiables, et des congés
// (du … au …) qui couvrent les jours d'une seule case.
// Comme sur le papier, le tableau a toujours 31 colonnes : un mois plus court est
// complété par les premiers jours du mois suivant.
// Les Agents des Services Hospitaliers (« ROT/ASH ») ont en plus une colonne
// Services et un rythme par ligne : W = samedi, dimanche ou jour férié travaillé
// (case grisée) ; l'alternance sur deux semaines se poursuit d'un mois à l'autre.
import { Op } from 'sequelize';
import { Schedule, ServiceMember, User } from '../models/index.js';

export const COLONNES = 31;
const ligneAsh = (service, nom = '', rythme = 'equipe') => ({ service, nom, rythme });
/** Types de planning qui utilisent ce format ; premier programme : personnes d'une `fonction`, ou lignes du `modele`. */
export const PROGRAMMES_MENSUELS = {
  majors: { codes: ['J', 'R'], fonction: 'Major' },
  hospital_services_agents: {
    codes: ['J', 'W', 'J°', 'P', 'R'],
    services: true,
    modele: [
      ligneAsh('LABORATOIRE', 'ST/ST'), ligneAsh('PEDIATRIE', 'ST/ST/ST'), ligneAsh('MEDECINE', 'ST/ST'),
      ligneAsh('MATERNITE', 'ST/ST'), ligneAsh('CHIRURGIE', 'ST'), ligneAsh('BLOC OP'), ligneAsh('BLOC OP', 'ST'),
      ligneAsh('PHCIE / CS EXT / RX', 'ST'), ligneAsh('DIR / PMI', 'ST'), ligneAsh('S.A.U.', 'ST/ST'),
      ligneAsh('KINE / COULOIR', 'ST/ST/ST/ST'), ligneAsh('TOILETTES EXT', '', 'alterneA'),
      ligneAsh("SALLE NMP / SALLE D'ATTENTE PHP / INTERNAT", '', 'alterneB'),
    ],
  },
};
export const estProgrammeMensuel = (type) => Object.hasOwn(PROGRAMMES_MENSUELS, type);

const RYTHMES = ['equipe', 'alterneA', 'alterneB'];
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

/**
 * Jours d'un rythme ASH : « equipe » = J en semaine, week-end travaillé ;
 * « alterneA / B » = une semaine P + week-end travaillé, une semaine J° + repos.
 */
export const joursRythme = (rythme, annee, mois) => Array.from({ length: COLONNES }, (_, i) => {
  const jour = Date.UTC(annee, mois - 1, i + 1) / 86400000;
  const weekEnd = [0, 6].includes(new Date(jour * 86400000).getUTCDay());
  if (!RYTHMES.includes(rythme) || rythme === 'equipe') return weekEnd ? 'W' : 'J';
  const impaire = Math.floor((jour - 4) / 7) % 2 === 1; // semaines comptées depuis le lundi 05/01/1970
  if (impaire === (rythme === 'alterneA')) return weekEnd ? 'W' : 'P';
  return weekEnd ? 'R' : 'J°';
});
const joursParDefaut = (type, ligne, annee, mois) => (
  PROGRAMMES_MENSUELS[type].services ? joursRythme(ligne.rythme, annee, mois) : joursOuvres(annee, mois));

function normaliserConge(c) {
  const du = dateIso(c?.du); const au = dateIso(c?.au);
  if (!du && !au) return null;
  if (du && au && au < du) return null;
  return { type: c?.type === 'CM' ? 'CM' : 'CA', du, au };
}

/** Programme reçu du navigateur → programme propre pour ce mois (null si illisible). */
export function normaliserMensuel(mensuel, annee, mois, type = 'majors') {
  if (!mensuel || typeof mensuel !== 'object' || !Array.isArray(mensuel.lignes)) return null;
  const { codes, services } = PROGRAMMES_MENSUELS[type];
  return {
    version: 1,
    mois: cleMois(annee, mois),
    lignes: mensuel.lignes.slice(0, MAX_LIGNES).map((l) => ({
      ...(services ? { service: texte(l?.service, 60), rythme: RYTHMES.includes(l?.rythme) ? l.rythme : 'equipe' } : {}),
      nom: texte(l?.nom, 60),
      jours: Array.from({ length: COLONNES }, (_, i) => (codes.includes(l?.jours?.[i]) ? l.jours[i] : '')),
      conges: (Array.isArray(l?.conges) ? l.conges : []).map(normaliserConge).filter(Boolean).slice(0, MAX_CONGES),
    })).filter((l) => l.nom || l.service),
  };
}

/** Nouveau mois : mêmes personnes, congés pas encore terminés, semaine normale. */
export function reprendreMensuel(precedent, annee, mois, type = 'majors') {
  if (!Array.isArray(precedent?.lignes)) return null;
  const premier = `${cleMois(annee, mois)}-01`;
  return normaliserMensuel({
    lignes: precedent.lignes.map((l) => ({
      ...l,
      jours: joursParDefaut(type, l, annee, mois),
      conges: (l.conges || []).filter((c) => !c.au || c.au >= premier),
    })),
  }, annee, mois, type);
}

export async function mensuelACopier({ type, annee, mois, transaction } = {}) {
  const avant = annee * 100 + mois;
  const candidats = (await Schedule.findAll({
    where: { scheduleType: type, isActive: true, content: { [Op.ne]: null } },
    order: [['year', 'DESC'], ['month', 'DESC'], ['createdAt', 'DESC']],
    transaction,
  })).filter((s) => s.content?.mensuel?.lignes?.length);
  const precedent = candidats.find((s) => s.year * 100 + s.month < avant) || candidats.find((s) => s.year * 100 + s.month !== avant);
  if (precedent) return reprendreMensuel(precedent.content.mensuel, annee, mois, type);

  const { modele } = PROGRAMMES_MENSUELS[type];
  if (modele) return normaliserMensuel({ lignes: modele.map((l) => ({ ...l, jours: joursParDefaut(type, l, annee, mois) })) }, annee, mois, type);

  // Premier programme : les personnes qui ont cette fonction dans les services
  const membres = await ServiceMember.findAll({
    where: { fonction: PROGRAMMES_MENSUELS[type].fonction, isActive: true },
    include: [{ model: User, as: 'user', attributes: ['lastName'], where: { isActive: true } }],
    transaction,
  });
  const noms = new Map(membres.map((m) => [m.userId, texte(m.user.lastName, 60).toUpperCase()]));
  return normaliserMensuel({
    lignes: [...noms.values()].sort((a, b) => a.localeCompare(b)).map((nom) => ({ nom, jours: joursOuvres(annee, mois) })),
  }, annee, mois, type);
}
