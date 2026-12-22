// backend/src/routes/ventesOptique.js — Finances › Ventes d'optique (lecture Sage)
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getEtat, getExcel } from '../controllers/ventesOptiqueController.js';

const router = express.Router();
router.get('/', protect, getEtat);
router.get('/excel', protect, getExcel);
export default router;
