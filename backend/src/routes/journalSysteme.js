// backend/src/routes/journalSysteme.js — page « Journal système » (super-admin)
import express from 'express';
import { protect, authorize } from '../middleware/auth.js';
import { getResume, getErreurs, getSecurite } from '../controllers/journalSystemeController.js';

const router = express.Router();
router.use(protect, authorize('superadmin'));
// Seul le vrai super-admin : authorize('superadmin') n'accepte que ce rôle
router.get('/resume', getResume);
router.get('/erreurs', getErreurs);
router.get('/securite', getSecurite);

export default router;
