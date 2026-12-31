// backend/src/routes/schedules.js

import express from 'express';
import { protect, authorize } from '../middleware/auth.js';
import { getUserPosteCodes } from '../utils/posteResolver.js';
import {
  createSchedule,
  getSchedules,
  getScheduleById,
  bulkUpsertAssignments,
  submitForValidation,
  validateSchedule,
  getScheduleChangesLog,
  deleteSchedule,
  saveProgrammeWeekend,
  saveMiseEnPage,
  saveTableauMedecins,
  saveRotationParamedicale,
  saveProgrammeMensuel,
  estCoordonnateurLabo,
  reprendreSchedule,
} from '../controllers/scheduleController.js';

const router = express.Router();

// Toutes les routes nécessitent une authentification
router.use(protect);

// Rédaction des plannings : rôles de direction OU titulaires des postes
// « planning » / « rh » (attribués dans Postes & Fonctions).
const PLANNING_ROLES = ['admin', 'superadmin', 'director', 'dds', 'medical_chief'];
const PLANNING_POSTES = ['planning', 'rh'];
const canEditPlannings = async (req, res, next) => {
  if (PLANNING_ROLES.includes(req.user.role)) return next();
  const postes = await getUserPosteCodes(req.user.id);
  if (postes.some(p => PLANNING_POSTES.includes(p))) return next();
  return res.status(403).json({ message: 'Accès aux plannings non autorisé' });
};

// Validation : direction, ou Chef de Service du Laboratoire (planning du laboratoire).
// La fonction exacte demandée par l'étape est vérifiée ensuite par validateSchedule.
const authorizeValidation = authorize('admin', 'director', 'dds', 'medical_chief');
const canValidatePlannings = async (req, res, next) => (
  await estCoordonnateurLabo(req.user.id) ? next() : authorizeValidation(req, res, next));

/**
 * @route   GET /api/schedules
 * @desc    Obtenir tous les plannings (avec filtres optionnels)
 * @query   scheduleType, month, year, status, departmentId
 * @access  Private
 */
router.get('/', getSchedules);

/**
 * @route   GET /api/schedules/:id
 * @desc    Obtenir un planning par ID avec toutes ses affectations
 * @access  Private
 */
router.get('/:id', getScheduleById);

/**
 * @route   GET /api/schedules/:id/changes-log
 * @desc    Obtenir l'historique des modifications d'un planning
 * @access  Private
 */
router.get('/:id/changes-log', getScheduleChangesLog);

/**
 * @route   POST /api/schedules
 * @desc    Créer un nouveau planning
 * @access  Private - Admin/Director
 */
router.post(
  '/',
  canEditPlannings,
  createSchedule
);

/**
 * @route   POST /api/schedules/:scheduleId/assignments
 * @desc    Ajouter/Mettre à jour des affectations en masse
 * @access  Private - Admin/Director
 */
router.post(
  '/:scheduleId/assignments',
  canEditPlannings,
  bulkUpsertAssignments
);

/**
 * @route   PUT /api/schedules/:id/programme
 * @desc    Programme du week-end : enregistrer le tableau
 * @access  Private - rédaction des plannings
 */
router.put(
  '/:id/programme',
  canEditPlannings,
  saveProgrammeWeekend
);

/**
 * @route   PUT /api/schedules/:id/mise-en-page
 * @desc    Planning mensuel : ordre des agents et lignes vides entre équipes
 * @access  Private - rédaction des plannings
 */
router.put(
  '/:id/mise-en-page',
  canEditPlannings,
  saveMiseEnPage
);

/**
 * @route   PUT /api/schedules/:id/tableau
 * @desc    Planning des médecins : enregistrer le tableau
 * @access  Private - rédaction des plannings
 */
router.put(
  '/:id/tableau',
  canEditPlannings,
  saveTableauMedecins
);

/**
 * @route   PUT /api/schedules/:id/rotation
 * @desc    Rotation du personnel paramédical : enregistrer files et roulement
 * @access  Private - rédaction des plannings
 */
router.put(
  '/:id/rotation',
  canEditPlannings,
  saveRotationParamedicale
);

/**
 * @route   PUT /api/schedules/:id/mensuel
 * @desc    Programme mensuel (majors) : enregistrer les lignes et les congés
 * @access  Private - rédaction des plannings
 */
router.put(
  '/:id/mensuel',
  canEditPlannings,
  saveProgrammeMensuel
);

/**
 * @route   POST /api/schedules/:id/submit
 * @desc    Soumettre un planning pour validation
 * @access  Private - Creator
 */
router.post(
  '/:id/submit',
  canEditPlannings,
  submitForValidation
);

/**
 * @route   POST /api/schedules/:id/reprendre
 * @desc    Reprendre un planning soumis que personne n'a encore signé (retour en brouillon)
 * @access  Private - rédaction des plannings
 */
router.post(
  '/:id/reprendre',
  canEditPlannings,
  reprendreSchedule
);

/**
 * @route   POST /api/schedules/:id/validate
 * @desc    Valider ou rejeter un planning
 * @body    { action: 'approve' | 'reject', comments, rejectionReason }
 * @access  Private - DDS/Medical Chief/DG/Coordonnateur des Laboratoires selon workflow
 */
router.post(
  '/:id/validate',
  canValidatePlannings,
  validateSchedule
);

/**
 * @route   DELETE /api/schedules/:id
 * @desc    Supprimer un planning (soft delete)
 * @access  Private - Admin/Director
 */
router.delete(
  '/:id',
  authorize('admin', 'director'),
  deleteSchedule
);

export default router;