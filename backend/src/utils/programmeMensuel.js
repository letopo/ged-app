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
// Biomédical et radiologie (« ROT/BIOMED-RAD ») : `service` est le titre du tableau (RADIO…).
// Paramédical, services hospitaliers (« ROT/PARMED ») : P en semaine, ou un cycle de
// jours et de nuits compté depuis sa date de départ (`depart`) ; pas de jours du mois suivant.
// Laboratoire : mêmes rythmes, et des lignes vides (`separation`) entre les groupes.
import { Op } from 'sequelize';
import { Schedule, ServiceMember, User } from '../models/index.js';
import { tenantNamespace } from '../config/database.js';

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
  paramedical_services: { codes: ['P', 'J', 'N', 'S', 'R'], modele: [], moisSeul: true },
  laboratory: { codes: ['P', 'J', 'N', 'S', 'R'], modele: [], moisSeul: true, separations: true, absences: ['CA', 'CM', 'MAL'] },
  biomed_radio: {
    codes: ['J', 'J°', 'J/A', 'J°/A', 'A', 'R'],
    services: true,
    modele: ['alterneA', 'alterneB', 'alterneB', 'alterneA'].map((rythme) => ({ service: 'RADIO', nom: '', rythme })),
  },
};
export const estProgrammeMensuel = (type) => Object.hasOwn(PROGRAMMES_MENSUELS, type);

const EQUIPE = ['J', 'J', 'J', 'J', 'J', 'W', 'W'];
const SEMAINE = ['J', 'J', 'J', 'J', 'J', 'R', 'R'];
const SEMAINE_P = ['P', 'P', 'P', 'P', 'P', 'R', 'R'];
const JOURS_NUITS = { semaine: [SEMAINE_P, SEMAINE_P], joursNuits: 'JJJRRRNNNRRR', nuitsJours: 'NNNRRRJJJRRR', nuits: 'NNNRRR' };
const REPOS_V = ['J', 'J', 'J', 'J°', 'R', 'R', 'R'];
const ASTREINTE = ['J°/A', 'J°/A', 'J°/A', 'J/A', 'J/A', 'A', 'A'];
/**
 * Rythmes par type ; le premier est celui par défaut. [semaine impaire, semaine paire] du
 * lundi au dimanche, ou un cycle (une lettre par jour) qui commence à la date `depart` de la ligne.
 */
const RYTHMES = {
  hospital_services_agents: {
    equipe: [EQUIPE, EQUIPE],
    alterneA: [['P', 'P', 'P', 'P', 'P', 'W', 'W'], ['J°', 'J°', 'J°', 'J°', 'J°', 'R', 'R']],
    alterneB: [['J°', 'J°', 'J°', 'J°', 'J°', 'R', 'R'], ['P', 'P', 'P', 'P', 'P', 'W', 'W']],
  },
  paramedical_services: JOURS_NUITS,
  laboratory: JOURS_NUITS,
  biomed_radio: {
    semaine: [SEMAINE, SEMAINE],
    alterneA: [REPOS_V, ASTREINTE],
    alterneB: [ASTREINTE, REPOS_V],
  },
};
const rythmeValide = (type, rythme) => (Object.hasOwn(RYTHMES[type], rythme) ? rythme : Object.keys(RYTHMES[type])[0]);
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

/** Jours d'un rythme : les semaines sont comptées depuis le lundi 05/01/1970, l'alternance suit donc d'un mois à l'autre. */
export const joursRythme = (rythme, annee, mois, type = 'hospital_services_agents', depart = null) => {
  const semaines = RYTHMES[type][rythmeValide(type, rythme)];
  const nb = PROGRAMMES_MENSUELS[type].moisSeul ? new Date(Date.UTC(annee, mois, 0)).getUTCDate() : COLONNES;
  return Array.from({ length: COLONNES }, (_, i) => {
    if (i >= nb) return '';
    const n = Date.UTC(annee, mois - 1, i + 1) / 86400000 - 4;
    if (typeof semaines === 'string') {
      const place = n + 4 - Date.parse(dateIso(depart) || `${cleMois(annee, mois)}-01`) / 86400000;
      return semaines[((place % semaines.length) + semaines.length) % semaines.length];
    }
    return semaines[Math.floor(n / 7) % 2 === 1 ? 0 : 1][n % 7];
  });
};
const joursParDefaut = (type, ligne, annee, mois) => (
  RYTHMES[type] ? joursRythme(ligne.rythme, annee, mois, type, ligne.depart) : joursOuvres(annee, mois));

function normaliserConge(c, types = ['CA', 'CM']) {
  const du = dateIso(c?.du); const au = dateIso(c?.au);
  if (!du && !au) return null;
  if (du && au && au < du) return null;
  return { type: types.includes(c?.type) ? c.type : 'CA', du, au };
}

function normaliserRythme(type, l, annee, mois) {
  const rythme = rythmeValide(type, String(l?.rythme));
  if (typeof RYTHMES[type][rythme] !== 'string') return { rythme };
  return { rythme, depart: dateIso(l?.depart) || `${cleMois(annee, mois)}-01` };
}

/** Programme reçu du navigateur → programme propre pour ce mois (null si illisible). */
export function normaliserMensuel(mensuel, annee, mois, type = 'majors') {
  if (!mensuel || typeof mensuel !== 'object' || !Array.isArray(mensuel.lignes)) return null;
  const { codes, services, moisSeul, separations, absences } = PROGRAMMES_MENSUELS[type];
  const nb = moisSeul ? new Date(Date.UTC(annee, mois, 0)).getUTCDate() : COLONNES;
  return {
    version: 1,
    mois: cleMois(annee, mois),
    lignes: mensuel.lignes.slice(0, MAX_LIGNES).map((l) => (separations && l?.separation === true ? { separation: true, nom: '', jours: [], conges: [] } : {
      ...(services ? { service: texte(l?.service, 60) } : {}),
      ...(RYTHMES[type] ? normaliserRythme(type, l, annee, mois) : {}),
      nom: texte(l?.nom, 60),
      jours: Array.from({ length: COLONNES }, (_, i) => (i < nb && codes.includes(l?.jours?.[i]) ? l.jours[i] : '')),
      conges: (Array.isArray(l?.conges) ? l.conges : []).map((c) => normaliserConge(c, absences)).filter(Boolean).slice(0, MAX_CONGES),
    })).filter((l) => l.nom || l.service || l.separation),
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

  // Premier programme : les personnes qui ont cette fonction dans les services.
  // service_members n'a pas de tenant_id et le filtre global ne couvre pas les include : à préciser ici.
  const tenantId = tenantNamespace.get('tenantId');
  const membres = await ServiceMember.findAll({
    where: { fonction: PROGRAMMES_MENSUELS[type].fonction, isActive: true },
    include: [{ model: User, as: 'user', attributes: ['lastName'], where: { isActive: true, ...(tenantId ? { tenantId } : {}) } }],
    transaction,
  });
  const noms = new Map(membres.map((m) => [m.userId, texte(m.user.lastName, 60).toUpperCase()]));
  return normaliserMensuel({
    lignes: [...noms.values()].sort((a, b) => a.localeCompare(b)).map((nom) => ({ nom, jours: joursOuvres(annee, mois) })),
  }, annee, mois, type);
}
