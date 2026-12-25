// backend/src/routes/trello.js

import express from 'express';
import { protect } from '../middleware/auth.js';
import { 
  getBoardByService, 
  createCard, 
  moveCard, 
  updateCard, 
  addComment, 
  addAttachment,
  syncOldDocuments, // ✅ Importez la nouvelle fonction
  deleteAttachment, // ✅ Importer la fonction
  getAssignees // ✅ Importer
} from '../controllers/trelloController.js';
import upload from '../utils/fileUpload.js'; // Assurez-vous que ce fichier existe ou utilisez multer direct
import { fixUploadEncoding } from '../middleware/upload.js';
import { getTableauDeBordDT } from '../controllers/dtTableauDeBordController.js';

const router = express.Router();

// Licence : vérifiée par le module « trello » (requireModule dans server.js)
router.use(protect);

// Récupérer le tableau (Board)
// GET /api/trello/board/MG
router.get('/board/:serviceType', protect, getBoardByService);
// Tableau de bord des demandes de travaux du service (lecture seule)
router.get('/tableau-de-bord/:serviceType', protect, getTableauDeBordDT);

// Cartes (Tâches)
router.post('/cards', protect, createCard);
router.put('/cards/:cardId/move', protect, moveCard); // Route spécifique Drag & Drop
router.put('/cards/:cardId', protect, updateCard);    // Mise à jour générale

// Commentaires
router.post('/cards/:cardId/comments', protect, addComment);

// Pièces jointes (Upload)
router.post('/cards/:cardId/attachments', protect, upload.single('file'), fixUploadEncoding, addAttachment);

// Route de synchronisation (Admin seulement de préférence)
router.post('/sync', protect, syncOldDocuments);

// Supprimer une pièce jointe
router.delete('/cards/:cardId/attachments/:attachmentId', protect, deleteAttachment);

// Récupérer les membres assignables pour un service
router.get('/assignees/:serviceType', protect, getAssignees);

export default router;