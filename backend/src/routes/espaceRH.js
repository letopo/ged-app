// backend/src/routes/espaceRH.js — Module RH : Espace RH et dossier du personnel
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getEspace } from '../controllers/espaceRHController.js';
import { listePersonnel, getFiche, modifierFiche } from '../controllers/dossierPersonnelController.js';

const router = express.Router();
router.get('/espace', protect, getEspace);
router.get('/personnel', protect, listePersonnel);
router.get('/personnel/:id', protect, getFiche);
router.put('/personnel/:id', protect, modifierFiche);
export default router;
