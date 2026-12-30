// backend/src/routes/documents.js - VERSION CORRIGÉE

import express from 'express';
import { protect } from '../middleware/auth.js';
import { requireModule } from '../middleware/requireModule.js';
import upload, { fixUploadEncoding } from '../middleware/upload.js';
import {
  uploadDocument,
  getDocuments,
  getDocument,
  updateDocument,
  deleteDocument,
  downloadDocument,
  searchDocuments,
  addPageToDocument,
  getValidatedDemandesTravaux,
  archiveDocument,
  unarchiveDocument,
  getArchivedDocuments,
  searchArchivedContent,
  getPieceDeCaisseHistory,
  getRecentDecisions,
  getDocumentChain,
  getDocumentThumbnail,
  getVisibilityContext,
} from '../controllers/documentController.js';
import {
  signDocumentManually, getManualSignature,
  createSignatureRequest, getSignatureRequestStatus, sendSignatureRequest, cancelSignatureRequest, listSignatureKiosks,
} from '../controllers/manualSignatureController.js';
import { getEtatModification, modifierPieceDeCaisse } from '../controllers/pieceDeCaisseEditionController.js';
import {
  listRecipients,
  transmitDocument,
  listReceived,
  markTransmissionRead,
  listDocumentTransmissions,
} from '../controllers/documentTransmissionController.js';
import { Document, User, Workflow, Service } from '../models/index.js';
import { Op } from 'sequelize'; // ✅ AJOUT IMPORTANT
import { readableWhere } from '../utils/documentVisibility.js';
import { createBonPriseEnCharge } from '../controllers/bonPriseEnChargeController.js';
import { NUMERO_PREFIXES, nextNumero } from '../utils/documentNumero.js';

const router = express.Router();

// ✅ NOUVELLE ROUTE : Récupérer les Demandes de Travaux validées
router.get('/demandes-travaux/validees', protect, requireModule('travaux'), getValidatedDemandesTravaux); 

// ✅ NOUVELLE ROUTE : Récupérer les Ordres de Mission validés (accessible à tous les validateurs)
// ⚠️ CHANGÉ : authenticateToken → protect
router.get('/ordres-mission/valides', protect, async (req, res) => {
  try {
    console.log('📋 Requête pour récupérer les Ordres de Mission validés');
    console.log('👤 Utilisateur:', req.user.email, '- Rôle:', req.user.role);

    const documents = await Document.findAll({
      where: await readableWhere(req.user, {
        category: 'Ordre de mission',
        status: {
          [Op.in]: ['pending_validation', 'in_progress', 'approved']
        }
      }),
      include: [
        { 
          model: User, 
          as: 'uploadedBy', 
          attributes: ['id', 'firstName', 'lastName', 'email'] 
        },
        {
          model: Workflow,
          as: 'workflows',
          include: [
            { 
              model: User, 
              as: 'validator', 
              attributes: ['id', 'firstName', 'lastName', 'email'] 
            }
          ]
        }
      ],
      order: [['createdAt', 'DESC']]
    });

    console.log(`✅ ${documents.length} Ordres de Mission trouvés`);
    documents.forEach(doc => {
      console.log(`   - ${doc.title} | Status: ${doc.status} | Créé par: ${doc.uploadedBy?.firstName} ${doc.uploadedBy?.lastName}`);
    });

    res.json({ 
      success: true, 
      data: documents 
    });
  } catch (error) {
    console.error('❌ Erreur récupération OM validés:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur lors de la récupération des Ordres de Mission' 
    });
  }
});

/**
 * @route   GET /api/documents/valides-pour-pc
 * @desc    Récupérer tous les documents validés pour créer une Pièce de Caisse
 * @access  Private (Comptable uniquement)
 */
router.get(
  '/valides-pour-pc',
  protect,
  async (req, res) => {
    try {
      console.log('📋 Requête pour récupérer les documents validés pour PC');
      console.log('👤 Utilisateur:', req.user.email, '- Rôle:', req.user.role);

      // ✅ MODIFIÉ : Récupérer les documents où le comptable a une tâche (pending OU approved)
      const documents = await Document.findAll({
        include: [
          {
            model: User,
            as: 'uploadedBy',
            attributes: ['id', 'firstName', 'lastName', 'email']
          },
          {
            model: Workflow,
            as: 'workflows',
            where: {
              validatorId: req.user.id,
              status: ['pending', 'approved'] // ✅ Inclure pending ET approved
            },
            required: true
          }
        ],
        order: [['createdAt', 'DESC']]
      });

      // Filtrer pour ne garder que les documents en PDF
      const pdfDocuments = documents.filter(doc => doc.fileType === 'application/pdf');

      console.log(`✅ ${pdfDocuments.length} documents trouvés (PDF uniquement)`);
      pdfDocuments.forEach(doc => {
        const workflow = doc.workflows[0];
        console.log(`   - ${doc.title} | Category: ${doc.category} | Workflow: ${workflow?.status || 'N/A'} | Créé par: ${doc.uploadedBy?.firstName || 'Inconnu'} ${doc.uploadedBy?.lastName || ''}`);
      });

      res.json({
        success: true,
        data: pdfDocuments
      });

    } catch (error) {
      console.error('❌ Erreur lors de la récupération des documents validés:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur lors de la récupération des documents validés.'
      });
    }
  }
);


// @route   GET /api/documents/next-numero?category=...
// @desc    Retourne le prochain numéro séquentiel pour une catégorie de document
// @access  Private
router.get('/next-numero', protect, async (req, res) => {
  try {
    const { category } = req.query;
    if (!category) return res.status(400).json({ success: false, message: 'Paramètre category requis.' });

    if (!NUMERO_PREFIXES[category]) return res.status(400).json({ success: false, message: 'Catégorie non supportée.' });
    // Numéro réservé (compteur en base) : plus jamais deux fois le même (09/12/2026)
    const numero = await nextNumero(req.tenantId, category);
    if (!numero) return res.status(400).json({ success: false, message: 'Organisation inconnue.' });
    res.json({ success: true, numero });
  } catch (error) {
    console.error('Erreur génération numéro:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   GET /api/documents/archives
// @desc    Récupérer les documents archivés (groupés par catégorie)
// @access  Private
router.get('/archives', protect, getArchivedDocuments);

// @route   GET /api/documents/archives/content-search?q=
// @desc    Archives dont le texte reconnu (OCR) contient q : [{ id, snippet }]
// @access  Private
router.get('/archives/content-search', protect, requireModule('scanner'), searchArchivedContent);

// @route   GET /api/documents/piece-de-caisse-history
// @desc    Historique des Pièces de caisse payées (rapport caissière), filtrable par date
// @access  Private (caissier/admin)
router.get('/piece-de-caisse-history', protect, getPieceDeCaisseHistory);

// @route   GET /api/documents/recent-decisions?days=7
// @desc    Dates réelles d'approbation finale / de rejet (circuit) des documents visibles
// @access  Private
router.get('/recent-decisions', protect, getRecentDecisions);

// Bon de prise en charge du personnel : bon A5 dessiné par le serveur
router.post('/bon-prise-en-charge', protect, createBonPriseEnCharge);

// Transmission d'un document validé à d'autres utilisateurs (avant les routes /:id)
router.get('/transmission-recipients', protect, listRecipients);
router.get('/transmissions/received', protect, listReceived);
router.post('/transmissions/:tid/read', protect, markTransmissionRead);
router.post('/:id/transmit', protect, transmitDocument);
router.get('/:id/transmissions', protect, listDocumentTransmissions);
// Chaîne documentaire (document d'origine → documents liés)
router.get('/:id/chain', protect, getDocumentChain);

// @route   GET /api/documents/categories
// @desc    Retourne la liste distincte des catégories (léger, sans charger tous les docs)
// @access  Private
// Service de rattachement pour le choix « Personnel / Service » à la création
router.get('/visibility-context', protect, getVisibilityContext);

// Personnes ayant déjà signé un document (filtre « Signé par » de la page Documents)
router.get('/signataires', protect, async (req, res) => {
  try {
    const rows = await Workflow.findAll({
      attributes: ['validatorId'], where: { status: 'approved', validatorId: { [Op.ne]: null } }, group: ['validatorId'], raw: true,
    });
    const users = await User.findAll({
      where: { id: rows.map(r => r.validatorId) }, attributes: ['id', 'firstName', 'lastName'], order: [['lastName', 'ASC'], ['firstName', 'ASC']],
    });
    res.json({ success: true, data: users.map(u => ({ id: u.id, nom: `${u.lastName || ''} ${u.firstName || ''}`.trim() })) });
  } catch (err) {
    console.error('Erreur /signataires:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

router.get('/categories', protect, async (req, res) => {
  try {
    // Via le modèle (et non en SQL brut) : limité à l'établissement courant
    const rows = await Document.findAll({
      attributes: ['category'],
      where: { category: { [Op.ne]: null }, archived: false },
      group: ['category'],
      order: [['category', 'ASC']],
      raw: true,
    });
    res.json({ success: true, data: rows.map(r => r.category) });
  } catch (err) {
    console.error('Erreur /categories:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/statistics
// @desc    Statistiques avancées sur les documents et workflows
// @access  Private (admin only)
router.get('/statistics', protect, requireModule('statistiques'), async (req, res) => {
  try {
    if (!['admin','superadmin'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Accès réservé aux administrateurs' });
    }

    const { period = '12' } = req.query; // nombre de mois
    const monthsAgo = new Date();
    monthsAgo.setMonth(monthsAgo.getMonth() - parseInt(period));

    // 1. Documents par catégorie
    const byCategory = await Document.findAll({
      attributes: [
        'category',
        [Document.sequelize.fn('COUNT', Document.sequelize.col('Document.id')), 'count']
      ],
      where: { archived: { [Op.ne]: true } },
      group: ['category'],
      order: [[Document.sequelize.literal('count'), 'DESC']],
      raw: true,
    });

    // 2. Documents par statut
    const byStatus = await Document.findAll({
      attributes: [
        'status',
        [Document.sequelize.fn('COUNT', Document.sequelize.col('Document.id')), 'count']
      ],
      where: { archived: { [Op.ne]: true } },
      group: ['status'],
      raw: true,
    });

    // 3. Documents par mois (évolution)
    const byMonth = await Document.findAll({
      attributes: [
        [Document.sequelize.fn('DATE_TRUNC', 'month', Document.sequelize.col('Document.created_at')), 'month'],
        [Document.sequelize.fn('COUNT', Document.sequelize.col('Document.id')), 'count']
      ],
      where: {
        createdAt: { [Op.gte]: monthsAgo }
      },
      group: [Document.sequelize.fn('DATE_TRUNC', 'month', Document.sequelize.col('Document.created_at'))],
      order: [[Document.sequelize.literal('month'), 'ASC']],
      raw: true,
    });

    // 4. Top uploaders
    const topUploaders = await Document.findAll({
      attributes: [
        [Document.sequelize.col('Document.user_id'), 'userId'],
        [Document.sequelize.fn('COUNT', Document.sequelize.col('Document.id')), 'count']
      ],
      include: [{
        model: User,
        as: 'uploadedBy',
        attributes: ['firstName', 'lastName', 'email'],
      }],
      group: ['Document.user_id', 'uploadedBy.id', 'uploadedBy.first_name', 'uploadedBy.last_name', 'uploadedBy.email'],
      order: [[Document.sequelize.literal('count'), 'DESC']],
      limit: 10,
      raw: true,
      nest: true,
    });

    // 5. Workflows stats
    const workflowStats = await Workflow.findAll({
      attributes: [
        'status',
        [Workflow.sequelize.fn('COUNT', Workflow.sequelize.col('Workflow.id')), 'count']
      ],
      group: ['status'],
      raw: true,
    });

    // 6. Workflows par mois
    const workflowByMonth = await Workflow.findAll({
      attributes: [
        [Workflow.sequelize.fn('DATE_TRUNC', 'month', Workflow.sequelize.col('Workflow.created_at')), 'month'],
        'status',
        [Workflow.sequelize.fn('COUNT', Workflow.sequelize.col('Workflow.id')), 'count']
      ],
      where: {
        createdAt: { [Op.gte]: monthsAgo }
      },
      group: [
        Workflow.sequelize.fn('DATE_TRUNC', 'month', Workflow.sequelize.col('Workflow.created_at')),
        'status'
      ],
      order: [[Workflow.sequelize.literal('month'), 'ASC']],
      raw: true,
    });

    // 7. Explorer : mesures réelles par dimension, sur les documents créés pendant la
    //    période (archivés compris : ce sont souvent des documents aboutis).
    //    Délai = création → décision finale lue dans le circuit (Workflow.validatedAt) ;
    //    % approuvés = approuvés / (approuvés + rejetés).
    const periodDocs = await Document.findAll({
      where: { createdAt: { [Op.gte]: monthsAgo } },
      attributes: ['id', 'category', 'status', 'createdAt'],
      include: [
        { model: Service, as: 'service', attributes: ['name'] },
        { model: User, as: 'uploadedBy', attributes: ['firstName', 'lastName'] },
        { model: Workflow, as: 'workflows', attributes: ['status', 'validatedAt'], required: false },
      ],
    });
    const explorerAcc = { type: {}, service: {}, auteur: {}, statut: {}, date: {} };
    for (const doc of periodDocs) {
      const decided = ['approved', 'rejected'].includes(doc.status);
      const decisionTimes = (doc.workflows || [])
        .filter(w => w.status === doc.status && w.validatedAt)
        .map(w => new Date(w.validatedAt).getTime());
      const delayDays = decided && decisionTimes.length
        ? (Math.max(...decisionTimes) - new Date(doc.createdAt).getTime()) / 86400000
        : null;
      const author = doc.uploadedBy ? `${doc.uploadedBy.firstName || ''} ${doc.uploadedBy.lastName || ''}`.trim() : '';
      const created = new Date(doc.createdAt);
      const keys = {
        type: doc.category || 'Autres',
        service: doc.service?.name || 'Sans service',
        auteur: author || 'Inconnu',
        statut: doc.status || 'inconnu',
        date: `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`,
      };
      for (const [dim, key] of Object.entries(keys)) {
        const row = (explorerAcc[dim][key] ||= { name: key, count: 0, decided: 0, approved: 0, delaySum: 0, delayCount: 0 });
        row.count++;
        if (decided) { row.decided++; if (doc.status === 'approved') row.approved++; }
        if (delayDays !== null && delayDays >= 0) { row.delaySum += delayDays; row.delayCount++; }
      }
    }
    const explorer = Object.fromEntries(Object.entries(explorerAcc).map(([dim, rows]) => [dim,
      Object.values(rows).map(r => ({
        name: r.name,
        count: r.count,
        decided: r.decided,
        avgDays: r.delayCount ? Math.round((r.delaySum / r.delayCount) * 10) / 10 : null,
        approvalRate: r.decided ? Math.round((r.approved / r.decided) * 100) : null,
      })),
    ]));

    // 8. Totaux
    const totalDocs = await Document.count({ where: { archived: { [Op.ne]: true } } });
    const totalArchived = await Document.count({ where: { archived: true } });
    const totalWorkflows = await Workflow.count();
    const pendingWorkflows = await Workflow.count({ where: { status: 'pending' } });

    res.json({
      success: true,
      data: {
        totals: { documents: totalDocs, archived: totalArchived, workflows: totalWorkflows, pending: pendingWorkflows },
        byCategory,
        byStatus,
        byMonth,
        topUploaders,
        workflowStats,
        workflowByMonth,
        explorer,
      }
    });
  } catch (error) {
    console.error('Erreur statistiques:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Appliquer la protection par token JWT à toutes les routes de ce fichier
router.use(protect);

// @route   POST /api/documents/upload
// @desc    Upload un nouveau document
// @access  Private
router.post('/upload', upload.single('file'), fixUploadEncoding, uploadDocument);

// Signature manuscrite (patient au guichet) : apposition + vérification d'intégrité
// Module « Signature sur tablette » : coupé = plus de nouvelle signature ; la
// vérification d'une signature déjà apposée (GET) reste ouverte.
const signaturePatient = requireModule('signature_patient');
router.post('/:id/manual-signature', signaturePatient, signDocumentManually);
router.get('/:id/manual-signature', getManualSignature);
// Signature sur une tablette du guichet (lien / QR code, ou borne connectée)
router.get('/signature-kiosks', signaturePatient, listSignatureKiosks);
router.post('/:id/signature-requests', signaturePatient, createSignatureRequest);
router.get('/signature-requests/:token', signaturePatient, getSignatureRequestStatus);
router.post('/signature-requests/:token/send', signaturePatient, sendSignatureRequest);
router.delete('/signature-requests/:token', signaturePatient, cancelSignatureRequest);

// ✅ NOUVELLE ROUTE : Ajouter une page (fusionner)
router.post('/:id/add-page', upload.single('file'), fixUploadEncoding, addPageToDocument);

// Pièce de caisse : correction par sa créatrice tant que personne ne l'a validée
router.get('/:id/piece-de-caisse/modification', getEtatModification);
router.put('/:id/piece-de-caisse', upload.single('file'), fixUploadEncoding, modifierPieceDeCaisse);

// @route   GET /api/documents
// @desc    Récupérer tous les documents
// @access  Private
router.get('/', getDocuments);

// @route   GET /api/documents/search
// @desc    Rechercher des documents
// @access  Private
router.get('/search', searchDocuments);

// Routes pour un document spécifique par son ID
router.route('/:id')
  .get(getDocument)
  .put(updateDocument)
  .delete(deleteDocument);

// Miniature de la 1re page (vue Grille)
router.get('/:id/thumbnail', getDocumentThumbnail);

// @route   GET /api/documents/:id/download
// @desc    Télécharger un document
// @access  Private
router.get('/:id/download', downloadDocument);

// @route   PATCH /api/documents/:id/archive
// @desc    Archiver un document
// @access  Private
router.patch('/:id/archive', protect, archiveDocument);

// @route   PATCH /api/documents/:id/unarchive
// @desc    Désarchiver un document
// @access  Private
router.patch('/:id/unarchive', protect, unarchiveDocument);

export default router;