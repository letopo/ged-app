// backend/src/routes/espaceRH.js — Module RH : l'Espace RH
import express from 'express';
import { protect } from '../middleware/auth.js';
import { getEspace } from '../controllers/espaceRHController.js';

const router = express.Router();
router.get('/espace', protect, getEspace);
export default router;
