// backend/src/routes/espaceRH.js — Module RH : Espace RH et dossier du personnel
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getEspace } from '../controllers/espaceRHController.js';
import { listePersonnel, getFiche, modifierFiche } from '../controllers/dossierPersonnelController.js';
import {
  listeAbsences, listeSoldes, lireRegles, modifierRegles, compterJours, creerAbsence, modifierAbsence, supprimerAbsence,
} from '../controllers/absencesController.js';
import {
  getEcheances, lireReglesEcheances, modifierReglesEcheances, renouvelerContrat, decisionEssai, recapMaintenant,
} from '../controllers/echeancesController.js';

const router = express.Router();
router.get('/espace', protect, getEspace);
router.get('/personnel', protect, listePersonnel);
router.get('/personnel/:id', protect, getFiche);
router.put('/personnel/:id', protect, modifierFiche);
router.get('/absences', protect, listeAbsences);
router.get('/absences/jours', protect, compterJours);
router.post('/absences', protect, creerAbsence);
router.put('/absences/:id', protect, modifierAbsence);
router.delete('/absences/:id', protect, supprimerAbsence);
router.get('/conges', protect, listeSoldes);
router.get('/conges/regles', protect, lireRegles);
router.put('/conges/regles', protect, modifierRegles);
router.get('/echeances', protect, getEcheances);
router.get('/echeances/regles', protect, lireReglesEcheances);
router.put('/echeances/regles', protect, modifierReglesEcheances);
router.post('/echeances/recap', protect, recapMaintenant);
router.post('/echeances/contrat/:id', protect, renouvelerContrat);
router.post('/echeances/essai/:id', protect, decisionEssai);
export default router;
