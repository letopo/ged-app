// backend/src/controllers/absencesController.js — Module RH, étape 3 : absences et congés
// Réservé au RH et aux administrateurs (les motifs d'absence, maladie comprise,
// sont des données personnelles).
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { droitsPersonnel, noterHistorique } from '../utils/dossierPersonnel.js';
import {
  TYPES_ABSENCE, TYPE_PERMISSION_GED, REGLES_DEFAUT, getRegles, saveRegles, absencesPeriode, soldesConges,
  validerAbsence, chevauchement, joursEntre, libelleType, anneeCourante,
} from '../utils/absences.js';

const estDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

async function reserveRH(req, res) {
  const droits = await droitsPersonnel(req.user);
  if (!droits.complet) {
    res.status(403).json({ success: false, message: 'Absences et congés : réservé au RH et aux administrateurs.' });
    return null;
  }
  return droits;
}
const echec = (res, err, quoi) => {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message });
  console.error(`[Absences] ${quoi} :`, err.message);
  return res.status(500).json({ success: false, message: `Impossible de ${quoi}.` });
};

// GET /api/rh/absences?du=&au=&serviceId=
export const listeAbsences = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const { du, au, serviceId } = req.query;
    if (!estDate(du) || !estDate(au) || au < du) return res.status(400).json({ success: false, message: 'Période invalide.' });
    const absences = await absencesPeriode(req.tenantId, { du, au, serviceId: serviceId || undefined });
    const regles = await getRegles(req.tenantId);
    res.json({ success: true, absences, regles, types: [...TYPES_ABSENCE, TYPE_PERMISSION_GED] });
  } catch (err) { echec(res, err, 'charger les absences'); }
};

// GET /api/rh/conges?annee=&serviceId=
export const listeSoldes = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const annee = Number(req.query.annee) || anneeCourante();
    const out = await soldesConges(req.tenantId, annee, { serviceId: req.query.serviceId || undefined });
    res.json({ success: true, annee, ...out });
  } catch (err) { echec(res, err, 'calculer les soldes de congés'); }
};

// GET /api/rh/conges/regles — PUT /api/rh/conges/regles
export const lireRegles = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    res.json({ success: true, regles: await getRegles(req.tenantId), defaut: REGLES_DEFAUT });
  } catch (err) { echec(res, err, 'lire les règles de congés'); }
};
export const modifierRegles = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    res.json({ success: true, regles: await saveRegles(req.tenantId, req.body || {}, req.user.id) });
  } catch (err) { echec(res, err, 'enregistrer les règles de congés'); }
};

// GET /api/rh/absences/jours?du=&au= — calcul du nombre de jours selon les règles
export const compterJours = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const { comptage } = await getRegles(req.tenantId);
    res.json({ success: true, jours: joursEntre(req.query.du, req.query.au, comptage), comptage });
  } catch (err) { echec(res, err, 'compter les jours'); }
};

const agentDuTenant = async (tenantId, id) => {
  const [e] = await sequelize.query('SELECT id FROM employees WHERE tenant_id = :t AND id = :id', { replacements: { t: tenantId, id }, type: QueryTypes.SELECT });
  return e || null;
};
const absenceDuTenant = async (tenantId, id) => {
  const [a] = await sequelize.query('SELECT * FROM employee_absences WHERE tenant_id = :t AND id = :id', { replacements: { t: tenantId, id }, type: QueryTypes.SELECT });
  return a || null;
};
const resume = (a) => `${libelleType(a.type)} du ${a.dateDebut} au ${a.dateFin} (${a.jours} j)`;

// POST /api/rh/absences
export const creerAbsence = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const { employeeId } = req.body || {};
    if (!employeeId || !(await agentDuTenant(req.tenantId, employeeId))) return res.status(400).json({ success: false, message: 'Agent introuvable.' });
    const a = validerAbsence(req.body, await getRegles(req.tenantId));
    const deja = await chevauchement(req.tenantId, employeeId, a);
    if (deja) return res.status(409).json({ success: false, message: `Cet agent a déjà une absence enregistrée sur cette période (${libelleType(deja.type)} du ${deja.date_debut} au ${deja.date_fin}).` });
    const [[row]] = await sequelize.query(
      `INSERT INTO employee_absences (id, tenant_id, employee_id, type, date_debut, date_fin, jours, decompte, exercice, note, created_by, created_at, updated_at)
       VALUES (gen_random_uuid(), :t, :e, :type, :debut, :fin, :jours, :decompte, :exercice, :note, :u, NOW(), NOW()) RETURNING id`,
      { replacements: { t: req.tenantId, e: employeeId, type: a.type, debut: a.dateDebut, fin: a.dateFin, jours: a.jours, decompte: a.decompte, exercice: a.exercice, note: a.note, u: req.user.id } },
    );
    await noterHistorique({ tenantId: req.tenantId, employeeId, userId: req.user.id, action: 'absence_ajoutee', details: { texte: resume(a) } });
    res.status(201).json({ success: true, id: row.id, message: 'Absence enregistrée.' });
  } catch (err) { echec(res, err, 'enregistrer l’absence'); }
};

// PUT /api/rh/absences/:id
export const modifierAbsence = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const avant = await absenceDuTenant(req.tenantId, req.params.id);
    if (!avant) return res.status(404).json({ success: false, message: 'Absence introuvable.' });
    const a = validerAbsence(req.body, await getRegles(req.tenantId));
    const deja = await chevauchement(req.tenantId, avant.employee_id, a, avant.id);
    if (deja) return res.status(409).json({ success: false, message: `Chevauche une autre absence (${libelleType(deja.type)} du ${deja.date_debut} au ${deja.date_fin}).` });
    await sequelize.query(
      `UPDATE employee_absences SET type = :type, date_debut = :debut, date_fin = :fin, jours = :jours, decompte = :decompte,
              exercice = :exercice, note = :note, updated_at = NOW() WHERE tenant_id = :t AND id = :id`,
      { replacements: { t: req.tenantId, id: avant.id, type: a.type, debut: a.dateDebut, fin: a.dateFin, jours: a.jours, decompte: a.decompte, exercice: a.exercice, note: a.note } },
    );
    await noterHistorique({ tenantId: req.tenantId, employeeId: avant.employee_id, userId: req.user.id, action: 'absence_modifiee', details: { texte: resume(a) } });
    res.json({ success: true, message: 'Absence modifiée.' });
  } catch (err) { echec(res, err, 'modifier l’absence'); }
};

// DELETE /api/rh/absences/:id
export const supprimerAbsence = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const avant = await absenceDuTenant(req.tenantId, req.params.id);
    if (!avant) return res.status(404).json({ success: false, message: 'Absence introuvable.' });
    await sequelize.query('DELETE FROM employee_absences WHERE tenant_id = :t AND id = :id', { replacements: { t: req.tenantId, id: avant.id } });
    await noterHistorique({
      tenantId: req.tenantId, employeeId: avant.employee_id, userId: req.user.id, action: 'absence_supprimee',
      details: { texte: resume({ type: avant.type, dateDebut: avant.date_debut, dateFin: avant.date_fin, jours: Number(avant.jours) }) },
    });
    res.json({ success: true, message: 'Absence supprimée.' });
  } catch (err) { echec(res, err, 'supprimer l’absence'); }
};
