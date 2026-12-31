// backend/src/routes/commandesFournisseurs.js — Suivi des commandes fournisseurs
import express from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth.js';
import {
  getDroits, getCommandes, getCommande, creerCommande, modifierCommande, supprimerCommande,
  ajouterElement, modifierElement, supprimerElement, getFournisseurs, enregistrerFournisseur,
  getAcces, setAcces, importerExcel, lierDocument, retirerDocument, suggestionsDocuments,
  verifierSageService, verifierSageCommande, chercherFournisseurSage, exporterExcel,
  getBonsCommande, reprendreBonsCommande,
} from '../controllers/commandesFournisseursController.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.use(protect);
router.get('/droits', getDroits);
router.get('/fournisseurs', getFournisseurs);
router.get('/fournisseurs/sage', chercherFournisseurSage); // comptes fournisseurs Sage (lecture)
router.post('/fournisseurs', enregistrerFournisseur);
router.put('/fournisseurs/:id', enregistrerFournisseur);
router.get('/acces', getAcces);
router.put('/acces/:serviceId', setAcces);
router.get('/services/:serviceId/commandes', getCommandes);
router.post('/services/:serviceId/commandes', creerCommande);
router.post('/services/:serviceId/sage/verifier', verifierSageService);
router.get('/services/:serviceId/export', exporterExcel);
router.post('/services/:serviceId/import', upload.single('fichier'), importerExcel);
router.get('/services/:serviceId/bons-commande', getBonsCommande); // bons signés de la GED à reprendre
router.post('/services/:serviceId/bons-commande', reprendreBonsCommande);
router.get('/commandes/:id', getCommande);
router.put('/commandes/:id', modifierCommande);
router.delete('/commandes/:id', supprimerCommande);
// Documents de la GED liés (avant les routes génériques /:type)
router.get('/commandes/:id/documents/suggestions', suggestionsDocuments);
router.post('/commandes/:id/sage/verifier', verifierSageCommande);
router.post('/commandes/:id/documents', lierDocument);
router.delete('/commandes/:id/documents/:lienId', retirerDocument);
router.post('/commandes/:id/:type', ajouterElement);
router.put('/commandes/:id/:type/:elementId', modifierElement);
router.delete('/commandes/:id/:type/:elementId', supprimerElement);
export default router;
