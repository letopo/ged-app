// backend/src/routes/remboursements.js — demandes de remboursement des patients (factures négatives Sage)
import express from 'express';
import { protect } from '../middleware/auth.js';
import { listFactures, getFacture, getFacturePdf, envoyer, listDemandes } from '../controllers/remboursementController.js';

const router = express.Router();
router.get('/factures', protect, listFactures);
router.get('/factures/:piece', protect, getFacture);
router.get('/factures/:piece/pdf', protect, getFacturePdf);
router.post('/factures/:piece', protect, envoyer);
router.get('/demandes', protect, listDemandes);
export default router;
