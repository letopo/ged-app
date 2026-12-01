// backend/src/routes/sageControle.js — Contrôle Sage (CCG, Contrôle interne) : consultation Gescom + Compta
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getVue, getPieces, getPiece, getEcritures, getAClasser, updateComptes } from '../controllers/sageControleController.js';

const router = express.Router();
router.get('/vue', protect, getVue);
router.get('/pieces', protect, getPieces);
router.get('/pieces/:sens/:piece', protect, getPiece);
router.get('/ecritures/:code', protect, getEcritures);
router.get('/a-classer', protect, getAClasser);
router.put('/comptes', protect, updateComptes);
export default router;
