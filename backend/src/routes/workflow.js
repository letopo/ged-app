// backend/src/routes/workflow.js - VERSION COMPLÈTE
import express from 'express';
import {
  createWorkflow,
  getSignerTitles,
  getMyTasks,
  validateTask,
  getDocumentWorkflow,
  getValidators,
  bulkValidateTask,
  reassignTask,
  prendreTache, reprendreApresBlocage, getConfirmationsDT, confirmerTravauxDT, nouveauRapportDT,
  getEquipementsDT, corrigerEquipementsDT,
  getWorkflowComments,
  addWorkflowComment,
  relancerValidation,
  getOrdreMissionPreview,
  getPieceDeCaisseChainPreview,
  getPosteChainPreview,
} from '../controllers/workflowController.js';
import { protect, authorize } from '../middleware/auth.js';
import { getFlowStats } from '../controllers/workflowFlowController.js';

const router = express.Router();

// Routes pour les workflows
router.post('/', protect, createWorkflow);
// Titres possibles des signataires (fenêtre « Soumettre »)
router.get('/signer-titles', protect, getSignerTitles);
router.get('/flow-stats', protect, getFlowStats);
router.get('/my-tasks', protect, getMyTasks);
router.put('/:taskId/validate', protect, validateTask);
router.post('/:taskId/prendre', protect, prendreTache);
router.post('/:taskId/reprise', protect, reprendreApresBlocage);
// Demandes de travaux : confirmation des travaux par le service demandeur
router.get('/dt/confirmations', protect, getConfirmationsDT);
router.post('/dt/:documentId/confirmation', protect, confirmerTravauxDT);
router.post('/dt/:documentId/rapport', protect, nouveauRapportDT);
// Demandes Biomédical : équipement en panne (GMAO)
router.get('/dt/equipements', protect, getEquipementsDT);
router.put('/dt/:documentId/equipements', protect, corrigerEquipementsDT);
router.get('/document/:documentId', protect, getDocumentWorkflow);
router.get('/document/:documentId/ordre-mission-preview', protect, getOrdreMissionPreview);
router.get('/document/:documentId/piece-de-caisse-preview', protect, getPieceDeCaisseChainPreview);
router.get('/document/:documentId/poste-chain-preview', protect, getPosteChainPreview);
router.get('/validators', protect, getValidators);

// ✅ NOUVEAU : Route pour validation en masse (directeur et admin uniquement)
router.post('/bulk-validate', protect, authorize('director', 'admin'), bulkValidateTask);

// Réaffectation d'une tâche (admin uniquement)
router.put('/:taskId/reassign', protect, authorize('admin'), reassignTask);

// Discussion sur document rejeté
router.get('/document/:documentId/comments', protect, getWorkflowComments);
router.post('/document/:documentId/comments', protect, addWorkflowComment);

// Relancer la validation
router.post('/document/:documentId/relancer', protect, relancerValidation);

export default router;