// backend/src/routes/caisseFolio.js — Finances › Folio de caisse journalier (15/12/2026)
import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  getFolio, moisFolios, actualiserSage, majFolio, ajouterLigne, modifierLigne, supprimerLigne, piecesCaisse,
  getPdf, getRelevePdf, getCircuit, soumettre, rouvrir, supprimerFolio,
} from '../controllers/caisseFolioController.js';

const router = express.Router();
router.get('/', protect, getFolio);
router.get('/mois', protect, moisFolios);
router.get('/circuit', protect, getCircuit);
router.put('/lignes/:ligneId', protect, modifierLigne);
router.delete('/lignes/:ligneId', protect, supprimerLigne);
router.put('/:id', protect, majFolio);
router.delete('/:id', protect, supprimerFolio);
router.post('/:id/sage', protect, actualiserSage);
router.post('/:id/lignes', protect, ajouterLigne);
router.get('/:id/pieces-caisse', protect, piecesCaisse);
router.get('/:id/pdf', protect, getPdf);
router.get('/:id/releve/pdf', protect, getRelevePdf);
router.post('/:id/soumettre', protect, soumettre);
router.post('/:id/rouvrir', protect, rouvrir);
export default router;
