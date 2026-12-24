// backend/src/routes/espaceRH.js — Module RH : Espace RH et dossier du personnel
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getEspace } from '../controllers/espaceRHController.js';
import { listePersonnel, getFiche, modifierFiche } from '../controllers/dossierPersonnelController.js';
import {
  listeAbsences, listeSoldes, lireRegles, modifierRegles, compterJours, creerAbsence, modifierAbsence, supprimerAbsence,
} from '../controllers/absencesController.js';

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
export default router;
