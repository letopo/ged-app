// backend/src/routes/salleControle.js — « Salle de contrôle » (tableau de bord 3D)
import express from 'express';
import { protect, authorize } from '../middleware/auth.js';
import { lireChiffres } from '../utils/salleControle.js';

const router = express.Router();
// Super-administrateur seul pour l'instant : authorize('superadmin') n'accepte que ce rôle
router.use(protect, authorize('superadmin'));

router.get('/chiffres', async (req, res) => {
  try {
    res.json({ success: true, ...(await lireChiffres(req.tenantId)) });
  } catch (err) {
    console.error('Salle de contrôle :', err.message);
    res.status(500).json({ success: false, message: 'Impossible de calculer les chiffres.' });
  }
});

export default router;
