// backend/src/routes/brouillardCaisse.js — Finances › Brouillard de caisse (15/12/2026)
import express from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth.js';
import {
  getMois, listeMois, creerMois, majMois, ajouterLigne, modifierLigne, supprimerLigne, piecesCaisse,
  actualiserSage, getPdf, getCircuit, soumettre, rouvrir, importer, supprimerMois, getJourPdf, soumettreJour, getReglements,
} from '../controllers/brouillardCaisseController.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /\.(xlsx|xlsm|xls)$/i.test(file.originalname || '')),
});

router.get('/', protect, getMois);
router.get('/liste', protect, listeMois);
router.post('/', protect, creerMois);
router.post('/import', protect, upload.single('file'), importer);
router.put('/lignes/:ligneId', protect, modifierLigne);
router.delete('/lignes/:ligneId', protect, supprimerLigne);
router.put('/:id', protect, majMois);
router.delete('/:id', protect, supprimerMois);
router.post('/:id/lignes', protect, ajouterLigne);
router.get('/:id/pieces-caisse', protect, piecesCaisse);
router.post('/:id/sage', protect, actualiserSage);
router.get('/:id/pdf', protect, getPdf);
router.get('/:id/reglements', protect, getReglements);
router.get('/:id/jour/pdf', protect, getJourPdf);
router.post('/:id/jour/soumettre', protect, soumettreJour);
router.get('/:id/circuit', protect, getCircuit);
router.post('/:id/soumettre', protect, soumettre);
router.post('/:id/rouvrir', protect, rouvrir);
export default router;
