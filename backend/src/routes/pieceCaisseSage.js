// backend/src/routes/pieceCaisseSage.js — Suivi des pièces de caisse GED ↔ journal de caisse Sage
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getSuivi, confirmerLien, confirmerLiens, supprimerLien, getFicheGed, getPdfGed, getFicheSage } from '../controllers/pieceCaisseSageController.js';

const router = express.Router();
router.get('/', protect, getSuivi);
router.get('/sage/:ecNo', protect, getFicheSage);
router.get('/:documentId', protect, getFicheGed);
router.get('/:documentId/pdf', protect, getPdfGed);
router.post('/liens', protect, confirmerLiens);
router.post('/:documentId/lien', protect, confirmerLien);
router.delete('/:documentId/lien', protect, supprimerLien);
export default router;
