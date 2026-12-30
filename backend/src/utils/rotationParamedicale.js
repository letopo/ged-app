// backend/src/utils/rotationParamedicale.js
// Rotation du personnel paramédical - services hospitaliers et pharmacie (modèle
// papier de novembre 2026), gardée dans schedules.content.rotation :
//   - en haut, les files (A, B, C, D) × les services : une case contient une ou
//     plusieurs personnes, avec leur absence (CA, CM) et leur remplaçant ;
//   - en bas, le roulement du mois (J, N, R…) de chaque file et des personnes
//     qui ont leur propre rythme.
// Le rythme (ex. 3 repos, 3 jours, 3 repos, 3 nuits) continue d'un mois à l'autre.
import { Op } from 'sequelize';
import { Schedule } from '../models/index.js';

const MAX_COLONNES = 24;
const MAX_FILES = 10;
const MAX_PERSONNES = 6;
const MAX_ROULEMENT = 30;
export const CODES = ['J', 'N', 'R', 'P', 'CA', 'CM'];
export const ABSENCES = ['CA', 'CM'];

const texte = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const nbJours = (annee, mois) => new Date(Date.UTC(annee, mois, 0)).getUTCDate();
const numeroJour = (annee, mois) => Date.UTC(annee, mois - 1, 1) / 86_400_000;
const cleMois = (annee, mois) => `${annee}-${String(mois).padStart(2, '0')}`;
const dateIso = (v) => {
  const s = String(v ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
};
const modulo = (n, m) => ((n % m) + m) % m;

const COLONNES = [
  ['IDE', 'SAU'], ['IDE/IB', 'PED'], ['IDE/IB', 'MED'], ['IDE/IB', 'CHGIE'], ['SF/IAB', 'MTE'],
  ['AS', 'MED'], ['AS', 'PED'], ['AS', 'CHGIE'], ['AS', 'SAU'], ['AS', 'MTE'],
  ['EMPLOYE PHARMACIE', ''], ['BLOC-OP', ''], ['ANESTH', ''], ['LABO', ''],
];
const CYCLE_FILES = 'RRRJJJRRRNNN';
// Place de chaque file dans le cycle le 1er novembre 2026 (planning papier)
const DEPART = { A: 11, B: 5, C: 2, D: 8 };

/** Codes du mois à partir du rythme ; `decalage` = place du 1er du mois dans le rythme. */
export const joursDuRythme = (rythme, decalage, n) => Array.from({ length: n }, (_, i) => (rythme ? rythme[modulo(decalage + i, rythme.length)] : ''));

export function rotationParDefaut(annee, mois) {
  const ecart = numeroJour(annee, mois) - numeroJour(2026, 11);
  return {
    version: 1,
    mois: cleMois(annee, mois),
    colonnes: COLONNES.map(([groupe, service]) => ({ groupe, service })),
    files: Object.keys(DEPART).map((nom) => ({ nom, cases: COLONNES.map(() => []) })),
    roulement: Object.entries(DEPART).map(([nom, depart]) => {
      const decalage = modulo(depart + ecart, CYCLE_FILES.length);
      return { nom, rythme: CYCLE_FILES, decalage, jours: joursDuRythme(CYCLE_FILES, decalage, nbJours(annee, mois)) };
    }),
  };
}

function normaliserPersonne(p) {
  const nom = texte(p?.nom, 60);
  if (!nom) return null;
  const type = ABSENCES.includes(p?.absence?.type) ? p.absence.type : null;
  if (!type) return { nom, absence: null, remplacant: '' };
  return { nom, absence: { type, du: dateIso(p.absence.du), au: dateIso(p.absence.au) }, remplacant: texte(p.remplacant, 60) };
}

/** Rotation reçue du navigateur → rotation propre pour ce mois (null si illisible). */
export function normaliserRotation(rotation, annee, mois) {
  if (!rotation || typeof rotation !== 'object' || !Array.isArray(rotation.colonnes) || !Array.isArray(rotation.files)) return null;
  const colonnes = rotation.colonnes.slice(0, MAX_COLONNES).map((c) => ({ groupe: texte(c?.groupe, 40), service: texte(c?.service, 40) }));
  const n = nbJours(annee, mois);
  return {
    version: 1,
    mois: cleMois(annee, mois),
    colonnes,
    files: rotation.files.slice(0, MAX_FILES).map((f) => ({
      nom: texte(f?.nom, 30),
      cases: colonnes.map((_, i) => (Array.isArray(f?.cases?.[i]) ? f.cases[i] : []).map(normaliserPersonne).filter(Boolean).slice(0, MAX_PERSONNES)),
    })).filter((f) => f.nom),
    roulement: (Array.isArray(rotation.roulement) ? rotation.roulement : []).slice(0, MAX_ROULEMENT).map((l) => {
      const rythme = /^[JNRP]{1,31}$/.test(String(l?.rythme ?? '')) ? l.rythme : '';
      return {
        nom: texte(l?.nom, 60),
        rythme,
        decalage: rythme ? modulo(Math.floor(Number(l?.decalage) || 0), rythme.length) : 0,
        jours: Array.from({ length: n }, (_, i) => (CODES.includes(l?.jours?.[i]) ? l.jours[i] : '')),
      };
    }).filter((l) => l.nom),
  };
}

export const personnesRotation = (rotation) => (rotation?.files || [])
  .reduce((n, f) => n + f.cases.reduce((m, c) => m + c.length, 0), 0);

/**
 * Nouveau mois : mêmes services, files et personnes. Une absence finie avant le
 * 1er du mois disparaît (avec le remplaçant), les autres restent. Le rythme de
 * chaque ligne continue ; les jours changés à la main ne sont pas repris.
 */
export function reprendreRotation(precedente, annee, mois) {
  const [pa, pm] = String(precedente?.mois || '').split('-').map(Number);
  if (!pa || !pm) return null;
  const premier = `${cleMois(annee, mois)}-01`;
  const ecart = numeroJour(annee, mois) - numeroJour(pa, pm);
  const copie = normaliserRotation(precedente, pa, pm);
  if (!copie) return null;
  return normaliserRotation({
    colonnes: copie.colonnes,
    files: copie.files.map((f) => ({
      nom: f.nom,
      cases: f.cases.map((c) => c.map((p) => (p.absence?.au && p.absence.au < premier ? { nom: p.nom } : p))),
    })),
    roulement: copie.roulement.map((l) => {
      const decalage = l.rythme ? modulo(l.decalage + ecart, l.rythme.length) : 0;
      return { ...l, decalage, jours: joursDuRythme(l.rythme, decalage, nbJours(annee, mois)) };
    }),
  }, annee, mois);
}

export async function rotationACopier({ annee, mois, transaction } = {}) {
  const avant = annee * 100 + mois;
  const candidats = (await Schedule.findAll({
    where: { scheduleType: 'paramedical_services', isActive: true, content: { [Op.ne]: null } },
    order: [['year', 'DESC'], ['month', 'DESC'], ['createdAt', 'DESC']],
    transaction,
  })).filter((s) => personnesRotation(s.content?.rotation) > 0);
  const precedent = candidats.find((s) => s.year * 100 + s.month < avant) || candidats.find((s) => s.year * 100 + s.month !== avant);
  return (precedent && reprendreRotation(precedent.content.rotation, annee, mois)) || rotationParDefaut(annee, mois);
}
