// backend/src/utils/absences.js — Module RH, étape 3 (24/12/2026) : absences et congés
//
// Deux sources :
//  - le registre du RH (table employee_absences) : congé annuel, maladie,
//    maternité, formation… saisis par le RH ;
//  - les permissions de la GED (documents « Demande de permission ») : lues
//    telles quelles, rattachées à l'agent par son nom (le formulaire n'enregistre
//    que « noms_prenoms », en texte libre).
//
// Les règles de calcul du congé annuel sont réglables (rh_parametres.conges).
// Par défaut : Code du travail camerounais, 1,5 jour ouvrable par mois de
// service (18 jours/an) + 2 jours par tranche de 5 ans d'ancienneté. Elles
// restent marquées « à confirmer » tant que le RH ne les a pas validées.
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { aujourdhui } from './dossierPersonnel.js';
import { rattacheur } from './nomsAgents.js';

export { rattacheur };

export const TYPES_ABSENCE = [
  { code: 'conge_annuel', libelle: 'Congé annuel', decompte: true, couleur: '#0D9488' },
  { code: 'maladie', libelle: 'Arrêt maladie', couleur: '#DC2626' },
  { code: 'maternite', libelle: 'Congé de maternité', couleur: '#DB2777' },
  { code: 'formation', libelle: 'Formation ou mission', couleur: '#2563EB' },
  { code: 'permission', libelle: 'Permission (hors GED)', couleur: '#92400E' },
  { code: 'injustifiee', libelle: 'Absence injustifiée', couleur: '#7C3AED' },
  { code: 'autre', libelle: 'Autre absence', couleur: '#64748B' },
];
export const TYPE_PERMISSION_GED = { code: 'permission_ged', libelle: 'Permission (GED)', couleur: '#F59E0B' };
const TYPES = Object.fromEntries(TYPES_ABSENCE.map((t) => [t.code, t]));

export const REGLES_DEFAUT = {
  joursBase: 18, // jours par an pour une année complète de service
  bonusJours: 2, // jours ajoutés…
  bonusAnnees: 5, // …par tranche de N années d'ancienneté
  comptage: 'ouvrables', // ouvrables (lun.–sam.), ouvres (lun.–ven.), calendaires
  confirmees: false, // le RH a validé ces règles
};
const COMPTAGES = ['ouvrables', 'ouvres', 'calendaires'];

/* ── Dates ─────────────────────────────────────────────────────────────── */
const iso = (d) => d.toISOString().slice(0, 10);
const jour = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
const estDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(jour(s).getTime());

/** Nombre de jours d'une période selon le mode de comptage (jours fériés non retirés). */
export function joursEntre(debut, fin, comptage = 'ouvrables') {
  if (!estDate(debut) || !estDate(fin) || fin < debut) return 0;
  let n = 0;
  for (let d = jour(debut); d <= jour(fin); d.setUTCDate(d.getUTCDate() + 1)) {
    const j = d.getUTCDay();
    if (comptage === 'calendaires' || (comptage === 'ouvrables' && j !== 0) || (comptage === 'ouvres' && j !== 0 && j !== 6)) n += 1;
  }
  return n;
}

/* ── Règles ────────────────────────────────────────────────────────────── */
export async function getRegles(tenantId) {
  const [row] = await sequelize.query('SELECT conges FROM rh_parametres WHERE tenant_id = :t', { replacements: { t: tenantId }, type: QueryTypes.SELECT });
  return { ...REGLES_DEFAUT, ...(row?.conges || {}) };
}

export async function saveRegles(tenantId, body, userId) {
  const n = (v, min, max) => {
    const x = Number(v);
    if (!Number.isFinite(x) || x < min || x > max) throw Object.assign(new Error(`Valeur hors limites (${min} à ${max}).`), { status: 400 });
    return Math.round(x * 2) / 2;
  };
  const regles = {
    joursBase: n(body.joursBase, 0, 60),
    bonusJours: n(body.bonusJours, 0, 30),
    bonusAnnees: Math.max(1, Math.round(n(body.bonusAnnees, 1, 40))),
    comptage: COMPTAGES.includes(body.comptage) ? body.comptage : REGLES_DEFAUT.comptage,
    confirmees: !!body.confirmees,
  };
  await sequelize.query(
    `INSERT INTO rh_parametres (tenant_id, conges, updated_by, created_at, updated_at) VALUES (:t, :c, :u, NOW(), NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET conges = EXCLUDED.conges, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    { replacements: { t: tenantId, c: JSON.stringify(regles), u: userId || null } },
  );
  return regles;
}

/**
 * Droit au congé annuel d'un agent pour un exercice (année civile) :
 * prorata des mois de service si l'agent est entré dans l'année,
 * + bonus d'ancienneté calculé au 31 décembre de l'exercice.
 */
export function droitAnnuel(dateEntree, regles, annee) {
  if (!estDate(dateEntree)) return { droit: regles.joursBase, bonus: 0, ancienneteInconnue: true };
  const [a, m, j] = dateEntree.split('-').map(Number);
  if (a > annee) return { droit: 0, bonus: 0 };
  let base = regles.joursBase;
  if (a === annee) {
    const mois = 12 - m + (j <= 15 ? 1 : 0); // mois entamé avant le 15 = compté
    base = Math.round((regles.joursBase * mois / 12) * 2) / 2;
  }
  const ans = annee - a; // années pleines au 31 décembre de l'exercice
  const bonus = regles.bonusAnnees > 0 ? regles.bonusJours * Math.floor(ans / regles.bonusAnnees) : 0;
  return { droit: base + bonus, bonus };
}

// Rattachement d'un nom saisi à une fiche : voir utils/nomsAgents.js

/** Permissions GED (signées ou en cours) qui touchent la période [du, au]. */
async function permissionsGED(tenantId, du, au) {
  const rows = await sequelize.query(
    `SELECT d.id, d.status, d.metadata->>'noms_prenoms' AS nom, d.metadata->>'motif' AS motif,
            d.metadata->'periods' AS periods, d.metadata->>'date_debut' AS debut, d.metadata->>'date_fin' AS fin,
            d.metadata->>'totalDays' AS total
       FROM documents d
      WHERE d.tenant_id = :t AND d.category = 'Demande de permission' AND d.status NOT IN ('draft', 'rejected')
        AND d.metadata->>'date_debut' <= :au AND COALESCE(NULLIF(d.metadata->>'date_fin', ''), d.metadata->>'date_debut') >= :du`,
    { replacements: { t: tenantId, du, au }, type: QueryTypes.SELECT },
  );
  const out = [];
  for (const r of rows) {
    const periodes = Array.isArray(r.periods) && r.periods.length
      ? r.periods.map((p) => ({ debut: p.startDate, fin: p.endDate || p.startDate }))
      : [{ debut: r.debut, fin: r.fin || r.debut }];
    for (const p of periodes) {
      if (!estDate(p.debut) || !estDate(p.fin) || p.fin < du || p.debut > au) continue;
      out.push({
        id: `ged-${r.id}-${p.debut}`, documentId: r.id, source: 'ged', type: TYPE_PERMISSION_GED.code,
        nomSaisi: r.nom, motif: r.motif || null, dateDebut: p.debut, dateFin: p.fin,
        jours: periodes.length === 1 && Number(r.total) > 0 ? Number(r.total) : joursEntre(p.debut, p.fin, 'calendaires'),
        enAttente: r.status !== 'approved', decompte: false,
      });
    }
  }
  return out;
}

const employesActifs = (tenantId, serviceId) => sequelize.query(
  `SELECT e.id, e.first_name, e.last_name, e.matricule, e.date_entree, e.type_agent, e.fonction, e.service_id, e.is_active, s.name AS service
     FROM employees e LEFT JOIN services s ON s.id = e.service_id
    WHERE e.tenant_id = :t ${serviceId ? 'AND e.service_id = :s' : ''}
    ORDER BY e.last_name, e.first_name`,
  { replacements: { t: tenantId, s: serviceId || null }, type: QueryTypes.SELECT },
);

const versAbsence = (r) => ({
  id: r.id, source: 'rh', employeeId: r.employee_id, type: r.type, dateDebut: r.date_debut, dateFin: r.date_fin,
  jours: Number(r.jours), decompte: r.decompte, exercice: r.exercice, note: r.note,
  creePar: [r.cree_nom, r.cree_prenom].filter(Boolean).join(' ') || null,
});

/** Absences (registre RH + permissions GED) qui touchent [du, au]. */
export async function absencesPeriode(tenantId, { du, au, serviceId, employeeId } = {}) {
  const employees = await employesActifs(tenantId, null);
  const rh = await sequelize.query(
    `SELECT a.*, u.last_name AS cree_nom, u.first_name AS cree_prenom
       FROM employee_absences a LEFT JOIN users u ON u.id = a.created_by
      WHERE a.tenant_id = :t AND a.date_debut <= :au AND a.date_fin >= :du ${employeeId ? 'AND a.employee_id = :e' : ''}
      ORDER BY a.date_debut`,
    { replacements: { t: tenantId, du, au, e: employeeId || null }, type: QueryTypes.SELECT },
  );
  const rattacher = rattacheur(employees);
  const ged = (await permissionsGED(tenantId, du, au)).map((p) => ({ ...p, employeeId: rattacher(p.nomSaisi) }));
  const parId = new Map(employees.map((e) => [e.id, e]));
  return [...rh.map(versAbsence), ...ged]
    .filter((a) => !employeeId || a.employeeId === employeeId)
    .map((a) => {
      const e = parId.get(a.employeeId);
      return { ...a, agent: e ? { id: e.id, nom: e.last_name, prenom: e.first_name, service: e.service, serviceId: e.service_id } : null };
    })
    .filter((a) => !serviceId || a.agent?.serviceId === serviceId)
    .sort((a, b) => (a.dateDebut < b.dateDebut ? -1 : a.dateDebut > b.dateDebut ? 1 : 0));
}

/** Soldes de congé annuel de l'exercice, agent par agent. */
export async function soldesConges(tenantId, annee, { serviceId, employeeId } = {}) {
  const regles = await getRegles(tenantId);
  let employees = (await employesActifs(tenantId, serviceId)).filter((e) => e.is_active);
  if (employeeId) employees = employees.filter((e) => e.id === employeeId);
  const pris = await sequelize.query(
    `SELECT employee_id, SUM(jours) AS jours FROM employee_absences
      WHERE tenant_id = :t AND decompte AND exercice = :a GROUP BY employee_id`,
    { replacements: { t: tenantId, a: annee }, type: QueryTypes.SELECT },
  );
  const prisPar = new Map(pris.map((p) => [p.employee_id, Number(p.jours)]));
  const tous = await employesActifs(tenantId, null);
  const rattacher = rattacheur(tous);
  const perms = await permissionsGED(tenantId, `${annee}-01-01`, `${annee}-12-31`);
  const permPar = new Map();
  for (const p of perms) {
    if (p.enAttente) continue;
    const id = rattacher(p.nomSaisi);
    if (id) permPar.set(id, (permPar.get(id) || 0) + p.jours);
  }
  return {
    regles,
    agents: employees.map((e) => {
      const d = droitAnnuel(e.date_entree, regles, annee);
      const p = prisPar.get(e.id) || 0;
      return {
        id: e.id, nom: e.last_name, prenom: e.first_name, matricule: e.matricule, service: e.service, serviceId: e.service_id,
        typeAgent: e.type_agent, dateEntree: e.date_entree, droit: d.droit, bonus: d.bonus, ancienneteInconnue: !!d.ancienneteInconnue,
        pris: p, reste: Math.round((d.droit - p) * 10) / 10, permissions: permPar.get(e.id) || 0,
      };
    }),
  };
}

/* ── Registre RH : saisie ──────────────────────────────────────────────── */
export function validerAbsence(body, regles) {
  const type = TYPES[body.type];
  if (!type) throw Object.assign(new Error('Type d’absence inconnu.'), { status: 400 });
  if (!estDate(body.dateDebut) || !estDate(body.dateFin)) throw Object.assign(new Error('Dates de début et de fin obligatoires.'), { status: 400 });
  if (body.dateFin < body.dateDebut) throw Object.assign(new Error('La date de fin est avant la date de début.'), { status: 400 });
  const calcule = joursEntre(body.dateDebut, body.dateFin, regles.comptage);
  const jours = body.jours === '' || body.jours == null ? calcule : Math.round(Number(body.jours) * 2) / 2;
  if (!Number.isFinite(jours) || jours < 0 || jours > 400) throw Object.assign(new Error('Nombre de jours invalide.'), { status: 400 });
  const exercice = type.decompte ? (Number(body.exercice) || Number(body.dateDebut.slice(0, 4))) : null;
  return {
    type: type.code, dateDebut: body.dateDebut, dateFin: body.dateFin, jours, decompte: !!type.decompte, exercice,
    note: String(body.note || '').trim().slice(0, 500) || null,
  };
}

export async function chevauchement(tenantId, employeeId, a, exclureId) {
  const [r] = await sequelize.query(
    `SELECT id, type, date_debut, date_fin FROM employee_absences
      WHERE tenant_id = :t AND employee_id = :e AND date_debut <= :fin AND date_fin >= :debut ${exclureId ? 'AND id <> :x' : ''} LIMIT 1`,
    { replacements: { t: tenantId, e: employeeId, debut: a.dateDebut, fin: a.dateFin, x: exclureId || null }, type: QueryTypes.SELECT },
  );
  return r || null;
}

export const libelleType = (code) => (TYPES[code] || TYPE_PERMISSION_GED).libelle;
export const anneeCourante = () => Number(aujourdhui().slice(0, 4));
export { iso };
