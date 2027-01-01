// backend/src/server.js - VERSION AVEC SOCKET.IO

// En premier : journal masqué (remplace console.*, voir utils/journal.js)
import './utils/journal.js';

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import os from 'os';
import sequelize from './config/database.js';
import { Op } from 'sequelize';

// Import des modèles avec associations
import './models/index.js';
import { Service, Motif } from './models/index.js';
import authMiddlewareObject from './middleware/auth.js';
import { requirePhpRead } from './utils/phpAccess.js';

// ✅ NOUVEAU : Import Socket.IO Manager
import { initializeSocket } from './utils/socketManager.js';

// Import des routes existantes
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import documentRoutes from './routes/documents.js';
import workflowRoutes from './routes/workflow.js';
import notificationRoutes from './routes/notifications.js';
import calendarRoutes from './routes/calendar.js';
import healthRouter from './routes/health.js';
import systemRouter from './routes/system.js'; // État des sauvegardes et du serveur
import journalSystemeRouter from './routes/journalSysteme.js';
import salleControleRouter from './routes/salleControle.js';
import { demarrerJournalSysteme, noterRefus } from './utils/journalSysteme.js';
import mailSettingsRouter from './routes/mailSettings.js'; // Paramètres › Messagerie (SMTP par tenant)
import tenantSettingsRouter from './routes/tenantSettings.js'; // Paramètres › Délais et session
import integrationsRouter from './routes/integrations.js'; // Paramètres › IA · OCR et › Intégrations (Sage)
import categoryAccessRouter from './routes/categoryAccess.js'; // Paramètres › Confidentialité
import listsRoutes from './routes/lists.js';
import holidaysRoutes from './routes/holidays.js';
import employeeRoutes from './routes/employees.js';
import { createDefaultAdmin } from './seeders/createDefaultAdmin.js';
import pushRoutes from './routes/push.js';
import ticketRoutes from './routes/tickets.js';
import positionRoutes from './routes/positions.js'; // ✅ AJOUTER
import schedulesRoutes from './routes/schedules.js';
import departmentsRoutes from './routes/departments.js';
import shiftTypesRoutes from './routes/shiftTypes.js';
import trelloRoutes from './routes/trello.js'; // ✅ AJOUTER CECI
import licenseRoutes from './routes/license.js';
import invoiceRoutes from './routes/invoices.js'; 
import demandeAchatRoutes from './routes/demandeAchat.js';
import gmaoRoutes from './routes/gmao.js'; // ✅ GMAO
// ── MODULE PHP ────────────────────────────────────────────────────────────────
import phpReferenceRoutes from './routes/phpReference.js';
import phpPatientsRoutes from './routes/phpPatients.js';
import phpConsultationsRoutes from './routes/phpConsultations.js';
import phpStatsRoutes from './routes/phpStats.js';
import phpRendezVousRoutes from './routes/phpRendezVous.js';
import phpFacturesRoutes from './routes/phpFactures.js'; // ✅ Module factures PHP
import phpImportRoutes from './routes/phpImport.js';
import phpPharmacieRoutes from './routes/phpPharmacie.js';
import sageFacturesRoutes from './routes/sageFactures.js'; // ✅ Import auto factures PHP depuis Sage
import sageBlRoutes from './routes/sageBl.js'; // ✅ BL PHP en attente de facturation (lecture Sage)
import sageControleRoutes from './routes/sageControle.js'; // Contrôle Sage : consultation Gescom + Compta
import brouillardCaisseRoutes from './routes/brouillardCaisse.js'; // Brouillard de caisse mensuel (recettes Sage CAI1 + dépenses)
import caisseFolioRoutes from './routes/caisseFolio.js'; // Folio de caisse journalier (caissière → DG)
import ventesOptiqueRoutes from './routes/ventesOptique.js'; // Ventes d'optique (lunettes) lues dans Sage
import commandesFournisseursRoutes from './routes/commandesFournisseurs.js'; // Suivi des commandes fournisseurs (par service)
import espaceRHRoutes from './routes/espaceRH.js'; // Module RH : Espace RH
import sageBonsCommandeRoutes from './routes/sageBonsCommande.js'; // Bons de commande fournisseurs (lecture Sage → signature)
import remboursementsRoutes from './routes/remboursements.js'; // Demandes de remboursement des patients (factures négatives Sage)
import caissePharmacieRoutes from './routes/caissePharmacie.js'; // État de la caisse de vente pharmacie (lecture Sage)
import pieceCaisseSageRoutes from './routes/pieceCaisseSage.js'; // Suivi des pièces de caisse GED ↔ journal de caisse Sage
import comptaRoutes from './routes/compta.js';           // ✅ Module Comptabilité
import blocRoutes from './routes/bloc.js';               // ✅ Programme opératoire de la semaine
import templatePermissionRoutes from './routes/templatePermissionRoutes.js';
import notificationPreferenceRoutes from './routes/notificationPreferenceRoutes.js';
import auditLogRoutes from './routes/auditLogRoutes.js';
import workflowTemplateRoutes from './routes/workflowTemplateRoutes.js';
import verificationRoutes from './routes/verificationRoutes.js';
import signaturePublicRoutes from './routes/signaturePublic.js';
import vehicleRoutes from './routes/vehicles.js';
import { startVehicleAlertsScheduler } from './utils/vehicleAlerts.js';
import { startCommandesAlertesScheduler } from './utils/commandesAlertes.js';
import { startRappelsRHScheduler } from './utils/espaceRH.js';
import { startRelancesDTScheduler } from './utils/dtRelances.js';
import { startAssistanceMemoireScheduler } from './utils/assistance.js';
import { startRelancesPCScheduler } from './utils/pieceCaisseRelances.js';
import { rattraperCartesDT } from './utils/dtSuiviTechnique.js';
import { startRecapEcheancesScheduler } from './utils/echeances.js';
import { startServerHealthScheduler } from './utils/serverHealth.js';
import onlyofficeRoutes from './routes/onlyoffice.js';
import formRoutes from './routes/forms.js'; // ✅ Form Builder
import postesRoutes from './routes/postes.js'; // ✅ Postes organisationnels
import missionMealRoutes from './routes/missionMeal.js'; // ✅ Indemnités de repas de mission
import chatRoutes from './routes/chat.js';     // ✅ Module Discussion
import releaseNoteRoutes from './routes/releaseNotes.js'; // ✅ Nouveautés rédigées depuis l'application
import tenantBrandingRoutes from './routes/tenantBrandingRoutes.js'; // ✅ Branding tenant
import { startPHPAutoCloseScheduler, cloturerConsultationsPassees } from './utils/phpAutoClose.js';
import { startSageFactureSync } from './utils/sageFactureSync.js';
import { startDmeDocumentsSync } from './utils/dmeDocuments.js';
import { startWorkflowExpireScheduler, expireOverdueWorkflows } from './utils/workflowAutoExpire.js';
import { resolveTenant } from './middleware/tenant.js';
import { requireFileAccess } from './utils/fileAccess.js';
import superAdminRoutes from './routes/superAdmin.js';
import tenantModulesRouter from './routes/tenantModules.js'; // Paramètres › Modules
import { requireModule } from './middleware/requireModule.js'; // Modules activables par tenant
import { Tenant as TenantModel } from './models/index.js';
import { globalLimiter } from './middleware/rateLimiter.js';


// Configuration
dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Faire confiance au proxy nginx pour obtenir la vraie IP client (X-Forwarded-For)
app.set('trust proxy', 1);

// ✅ NOUVEAU : Créer serveur HTTP pour Socket.IO
const httpServer = createServer(app);

// ============================================
// MIDDLEWARE CORS
// ============================================
// Détecte dynamiquement toutes les IPs réseau de la machine hôte
// → plus besoin d'ajouter chaque IP manuellement quand le réseau change
const getLocalNetworkOrigins = () => {
  const origins = new Set();
  const ifaces = os.networkInterfaces();
  for (const iface of Object.values(ifaces)) {
    for (const addr of iface) {
      if (addr.family === 'IPv4') {
        origins.add(`http://${addr.address}`);
        origins.add(`https://${addr.address}`);
        origins.add(`http://${addr.address}:80`);
        origins.add(`http://${addr.address}:3000`);
        origins.add(`http://${addr.address}:5173`);
      }
    }
  }
  return origins;
};

// Origines fixes (domaines, localhost, outils)
const fixedOrigins = new Set([
  'http://localhost',
  'https://localhost',
  'http://localhost:80',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'https://localhost:5173',
  'http://localhost:8080',
  'https://localhost:8080',
  'https://ged.hsjm.net',
  'http://ged.hsjm.net',
  'https://ged.hsjmcam.net',
  'http://ged.hsjmcam.net',
  'null', // blob: URLs envoient Origin: null
  process.env.CORS_ORIGIN,
  process.env.ONLYOFFICE_URL,
].filter(Boolean));

app.use(cors({
  origin: (origin, callback) => {
    // Pas d'origin = requête same-origin, Electron, Postman, curl → toujours OK
    if (!origin) return callback(null, true);

    // Vérifier les origines fixes
    if (fixedOrigins.has(origin)) return callback(null, true);

    // Vérifier dynamiquement les IPs réseau actuelles de la machine
    if (getLocalNetworkOrigins().has(origin)) return callback(null, true);

    // Autoriser tous les sous-domaines *.hsjmcam.net
    try {
      const host = new URL(origin).hostname;
      if (/^[a-z0-9-]+\.hsjmcam\.net$/.test(host)) return callback(null, true);
    } catch (_) {}

    // Autoriser n'importe quelle IP privée (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
    try {
      const host = new URL(origin).hostname;
      const isPrivateIP = (
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host) ||
        host === '127.0.0.1'
      );
      if (isPrivateIP) return callback(null, true);
    } catch (_) {}

    callback(new Error(`CORS: origine non autorisée → ${origin}`));
  },
  credentials: true
}));

// ============================================
// MIDDLEWARES EXPRESS & LOGGING
// ============================================
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// ============================================
// GESTION DES FICHIERS STATIQUES
// Les uploads doivent être accessibles par OnlyOffice (Origin: localhost:8080)
// → on ajoute CORS: * explicitement avant le middleware global
// ============================================
// Fichiers déposés : jamais interprétés comme une page de l'application.
// PDF et images s'affichent ; tout autre type (HTML, SVG, ancien dépôt…) est
// servi en téléchargement, dans un bac à sable sans script.
const INLINE_UPLOAD_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
function setUploadHeaders(res, filePath) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!INLINE_UPLOAD_EXT.has(path.extname(filePath).toLowerCase())) {
    res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  }
}
app.use('/api/uploads', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  // Miniatures (uploads/.thumbs) : seulement via /api/documents/:id/thumbnail (contrôle d'accès)
  // Pièces jointes de la discussion (uploads/.chat) : seulement via /api/chat/messages/:id/attachment
  if (/^\/\.(thumbs|chat)(\/|$)/i.test(decodeURIComponent(req.path))) return res.sendStatus(404);
  next();
}, requireFileAccess('uploads'), express.static(path.join(__dirname, '../uploads'), { dotfiles: 'deny', setHeaders: setUploadHeaders }));

app.use('/api/signatures', requireFileAccess('signatures'), express.static(path.join(__dirname, '../signatures'), { dotfiles: 'deny', setHeaders: setUploadHeaders }));

// ============================================
// RATE LIMITING
// ============================================
app.use('/api', globalLimiter);

// ============================================
// MIDDLEWARE MULTI-TENANT
// ============================================
app.use('/api', resolveTenant);
// Accès refusés (403) → journal système du super-admin
app.use('/api', noterRefus);

// ============================================
// ROUTES API EXISTANTES
// ============================================
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/workflows', workflowRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/calendar', requireModule('calendrier'), calendarRoutes);
app.use('/api', healthRouter);
app.use('/api', systemRouter);
app.use('/api/journal-systeme', journalSystemeRouter);
app.use('/api/salle-controle', salleControleRouter);
app.use('/api', mailSettingsRouter);
app.use('/api', tenantSettingsRouter);
app.use('/api', integrationsRouter);
app.use('/api', categoryAccessRouter);
app.use('/api', tenantModulesRouter);
app.use('/api/lists', listsRoutes);
app.use('/api/holidays', requireModule('calendrier'), holidaysRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/tickets/positions', requireModule('affichage'), positionRoutes); // Files d'attente (guichets)
app.use('/api/tickets', requireModule('affichage'), ticketRoutes);
app.use('/api/schedules', requireModule('plannings'), schedulesRoutes);
app.use('/api/departments', requireModule('plannings'), departmentsRoutes);
app.use('/api/shift-types', requireModule('plannings'), shiftTypesRoutes);
app.use('/api/trello', requireModule('trello'), trelloRoutes);
app.use('/api/license', licenseRoutes); // <--- AJOUTER
app.use('/api/invoices', requireModule('factures'), invoiceRoutes); // ✅ NOUVELLE ROUTE POUR LES FACTURES
app.use('/api/demande-achat', requireModule('achats'), demandeAchatRoutes); // ✅ NOUVELLE ROUTE POUR LES DEMANDES D'ACHAT
app.use('/api/gmao', requireModule('gmao'), gmaoRoutes); // ✅ GMAO - Maintenance Préventive
// ── MODULE PHP ────────────────────────────────────────────────────────────────
// Module PHP (données médicales) : connexion + accès au module vérifiés pour toutes les routes
app.use('/api/php', requireModule('php'), authMiddlewareObject.protect, requirePhpRead);
app.use('/api/php/reference', phpReferenceRoutes);
app.use('/api/php/patients', phpPatientsRoutes);
app.use('/api/php/consultations', phpConsultationsRoutes);
app.use('/api/php/stats', phpStatsRoutes);
app.use('/api/php/rendez-vous', phpRendezVousRoutes);
app.use('/api/php/factures', phpFacturesRoutes); // ✅ Factures prestataires (OCR)
app.use('/api/php/import-excel', phpImportRoutes); // Import du classeur Excel du Point Focal
app.use('/api/php/pharmacie', phpPharmacieRoutes); // Registre de pharmacie
app.use('/api/sage-factures', requireModule('sage'), sageFacturesRoutes); // ✅ Import auto factures PHP depuis Sage
app.use('/api/sage-bl', requireModule('sage'), sageBlRoutes); // ✅ BL PHP en attente de facturation (lecture Sage)
app.use('/api/caisse-pharmacie', requireModule('caisse_pharmacie'), caissePharmacieRoutes);
app.use('/api/sage-controle', requireModule('sage'), sageControleRoutes); // Contrôle Sage (CCG, Contrôle interne)
app.use('/api/brouillard-caisse', requireModule('sage'), brouillardCaisseRoutes); // Brouillard de caisse mensuel
app.use('/api/caisse-folio', requireModule('sage'), caisseFolioRoutes); // Folio de caisse journalier
app.use('/api/ventes-optique', requireModule('sage'), ventesOptiqueRoutes); // Ventes d'optique (DG)
app.use('/api/commandes-fournisseurs', requireModule('commandes'), commandesFournisseursRoutes); // Suivi des commandes fournisseurs
app.use('/api/rh', requireModule('personnel'), espaceRHRoutes); // Module RH : Espace RH
app.use('/api/sage-bons-commande', requireModule('sage'), sageBonsCommandeRoutes);
app.use('/api/remboursements', requireModule('sage'), remboursementsRoutes);
app.use('/api/sage-pieces-caisse', requireModule('sage'), pieceCaisseSageRoutes); // Suivi des pièces de caisse (lecture Sage)
app.use('/api/compta',       requireModule('compta'), comptaRoutes);       // ✅ Pièces de caisse comptabilité
app.use('/api/bloc',         requireModule('bloc'), blocRoutes);         // ✅ Programme opératoire de la semaine
app.use('/api/template-permissions', templatePermissionRoutes);
app.use('/api/notification-preferences', notificationPreferenceRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/workflow-templates', workflowTemplateRoutes);
app.use('/api/verify', verificationRoutes);
app.use('/api/vehicles', requireModule('vehicules'), vehicleRoutes); // Parc véhicules (ambulances RO SAU)
app.use('/api/signature-public', requireModule('signature_patient'), signaturePublicRoutes); // Tablette du guichet (jeton, sans connexion)
app.use('/api/forms', requireModule('modeles'), formRoutes); // ✅ Form Builder
app.use('/api/onlyoffice', onlyofficeRoutes);
app.use('/api/postes', postesRoutes); // ✅ Postes organisationnels
app.use('/api/mission-meal-rates', missionMealRoutes); // ✅ Indemnités de repas de mission
app.use('/api/chat',   requireModule('discussion'), chatRoutes);   // ✅ Module Discussion
app.use('/api/release-notes', releaseNoteRoutes); // ✅ Nouveautés
app.use('/api/tenant', tenantBrandingRoutes); // ✅ Branding tenant (logo + couleur)
app.use('/api/super-admin', superAdminRoutes);


// ============================================
// GESTION DES ROUTES NON TROUVÉES ET ERREURS
// ============================================
app.use((req, res, next) => {
  res.status(404).json({ error: 'Route non trouvée', path: req.path });
});

app.use((err, req, res, next) => {
  console.error(`❌ Erreur serveur ${req.method} ${req.path}:`, err);
  res.status(err.status || 500).json({ 
    error: err.message || 'Erreur serveur interne' 
  });
});

// ============================================
// DÉMARRAGE DU SERVEUR
// ============================================
const autoDeleteExpiredTenants = async () => {
  try {
    const expired = await TenantModel.findAll({
      where: { autoDeleteAt: { [Op.lte]: new Date() }, slug: { [Op.ne]: 'hsjm' } }
    });
    for (const tenant of expired) {
      const { User: U } = await import('./models/index.js');
      await U.unscoped().destroy({ where: { tenantId: tenant.id } });
      await tenant.destroy();
      console.log(`🗑️  Tenant auto-supprimé : ${tenant.name} (${tenant.slug})`);
    }
  } catch (err) {
    console.error('❌ Auto-suppression tenant:', err.message);
  }
};

const startTenantAutoDeleteScheduler = () => {
  // Vérification quotidienne à 3h du matin
  const msUntilNext3am = () => {
    const now = new Date();
    const next = new Date(now);
    next.setHours(3, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    return next - now;
  };
  setTimeout(() => {
    autoDeleteExpiredTenants();
    setInterval(autoDeleteExpiredTenants, 24 * 60 * 60 * 1000);
  }, msUntilNext3am());
  console.log('✅ Planificateur auto-suppression tenants activé.');
};

const startServer = async () => {
  try {
    // 1️⃣ Connexion à la base de données
    await sequelize.authenticate();
    console.info('✅ Base de données connectée.');
    demarrerJournalSysteme();
    
    // 2️⃣ ❌ DÉSACTIVER SYNC ALTER - Utiliser uniquement les migrations
    // await sequelize.sync({ alter: true });
    // console.log('✅ Modèles synchronisés avec succès.');

    console.log('✅ Utilisation des migrations pour la structure de la base');

    // 2b. Migration : ajout de la colonne archived si elle n'existe pas
    try {
      await sequelize.query(`
        ALTER TABLE documents
        ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE;
      `);
    } catch (migErr) {
      console.warn('⚠️ Migration archived (ignoré si déjà existante):', migErr.message);
    }

    // 2b-bis. Migration workflows : ajout deadline_at pour l'expiration automatique
    try {
      await sequelize.query(`
        ALTER TABLE workflows
        ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMP WITH TIME ZONE;
      `);
      console.log('✅ Colonne deadline_at vérifiée/ajoutée dans workflows.');
    } catch (migErr) {
      console.warn('⚠️ Migration deadline_at workflows (ignoré si déjà existante):', migErr.message);
    }

    try {
      // Corriger les tâches pending existantes sans deadline : leur donner 7 jours à partir de maintenant
      await sequelize.query(`
        UPDATE workflows
        SET deadline_at = assigned_at + INTERVAL '7 days'
        WHERE status = 'pending'
          AND assigned_at IS NOT NULL
          AND deadline_at IS NULL;
      `);
      console.log('✅ deadline_at calculée pour les tâches pending existantes.');
    } catch (migErr) {
      console.warn('⚠️ Migration backfill deadline_at:', migErr.message);
    }

    // 2c. Migration GMAO : créer les tables equipements et plans_maintenance
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS equipements (
          id SERIAL PRIMARY KEY,
          nom VARCHAR(255) NOT NULL,
          reference VARCHAR(255),
          numero_serie VARCHAR(255),
          service VARCHAR(255),
          type_equipement VARCHAR(255),
          marque VARCHAR(255),
          modele VARCHAR(255),
          date_mise_en_service DATE,
          statut VARCHAR(20) NOT NULL DEFAULT 'actif' CHECK (statut IN ('actif','en_reparation','hors_service')),
          notes TEXT,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table equipements vérifiée/créée.');
    } catch (migErr) {
      console.warn('⚠️ Migration equipements:', migErr.message);
    }

    // 2c-bis. Migration equipements : ajout des colonnes matricule, origine, fournisseur, date_mise_au_rebus
    try {
      await sequelize.query(`ALTER TABLE equipements ADD COLUMN IF NOT EXISTS matricule VARCHAR(255);`);
      await sequelize.query(`ALTER TABLE equipements ADD COLUMN IF NOT EXISTS origine VARCHAR(50) DEFAULT 'achat';`);
      await sequelize.query(`ALTER TABLE equipements ADD COLUMN IF NOT EXISTS fournisseur VARCHAR(255);`);
      await sequelize.query(`ALTER TABLE equipements ADD COLUMN IF NOT EXISTS date_mise_au_rebus DATE;`);
      console.log('✅ Colonnes matricule/origine/fournisseur/date_mise_au_rebus vérifiées/ajoutées dans equipements.');
    } catch (migErr) {
      console.warn('⚠️ Migration colonnes equipements (ignoré si déjà existantes):', migErr.message);
    }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS plans_maintenance (
          id SERIAL PRIMARY KEY,
          equipement_id INTEGER NOT NULL REFERENCES equipements(id) ON DELETE CASCADE,
          mois JSONB NOT NULL DEFAULT '[]'::jsonb,
          jour_du_mois INTEGER NOT NULL,
          duree_estimee FLOAT,
          technicien_id UUID REFERENCES users(id) ON DELETE SET NULL,
          notes TEXT,
          actif BOOLEAN NOT NULL DEFAULT TRUE,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table plans_maintenance vérifiée/créée.');
    } catch (migErr) {
      console.warn('⚠️ Migration plans_maintenance:', migErr.message);
    }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS interventions (
          id SERIAL PRIMARY KEY,
          equipement_id INTEGER NOT NULL REFERENCES equipements(id) ON DELETE CASCADE,
          plan_id INTEGER REFERENCES plans_maintenance(id) ON DELETE SET NULL,
          type VARCHAR(20) NOT NULL DEFAULT 'preventive' CHECK (type IN ('preventive', 'corrective')),
          statut VARCHAR(20) NOT NULL DEFAULT 'planifiee' CHECK (statut IN ('planifiee', 'en_cours', 'terminee', 'reportee')),
          priorite VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priorite IN ('faible', 'normal', 'urgent')),
          date_planifiee DATE NOT NULL,
          date_realisation DATE,
          technicien_id UUID REFERENCES users(id) ON DELETE SET NULL,
          description TEXT,
          actions_effectuees TEXT,
          pieces_remplacees TEXT,
          duree_reelle FLOAT,
          observations TEXT,
          signale_par VARCHAR(255),
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table interventions vérifiée/créée.');
    } catch (migErr) {
      console.warn('⚠️ Migration interventions:', migErr.message);
    }

    // ── MIGRATIONS MODULE PHP ─────────────────────────────────────────────────
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_infirmeries (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(50) NOT NULL UNIQUE,
          nom VARCHAR(255) NOT NULL,
          localisation VARCHAR(255),
          responsable VARCHAR(255),
          telephone VARCHAR(20),
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table php_infirmeries vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_infirmeries:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_secteurs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(100) NOT NULL UNIQUE,
          nom VARCHAR(255) NOT NULL,
          infirmerie_id UUID REFERENCES php_infirmeries(id) ON DELETE SET NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table php_secteurs vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_secteurs:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_patients (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          matricule VARCHAR(100) NOT NULL UNIQUE,
          nom VARCHAR(255) NOT NULL,
          prenom VARCHAR(255),
          genre VARCHAR(1) CHECK (genre IN ('M','F')),
          date_naissance DATE,
          secteur_id UUID REFERENCES php_secteurs(id) ON DELETE SET NULL,
          infirmerie_id UUID REFERENCES php_infirmeries(id) ON DELETE SET NULL,
          telephone VARCHAR(20),
          adresse VARCHAR(500),
          status VARCHAR(20) NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','decede','transfere','inactif')),
          created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
          notes TEXT,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_php_patients_matricule ON php_patients(matricule);
        CREATE INDEX IF NOT EXISTS idx_php_patients_nom ON php_patients(nom);
        CREATE INDEX IF NOT EXISTS idx_php_patients_infirmerie ON php_patients(infirmerie_id);
      `);
      console.log('✅ Table php_patients vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_patients:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_bons_prise_en_charge (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          numero_bon VARCHAR(50) NOT NULL UNIQUE,
          patient_id UUID NOT NULL REFERENCES php_patients(id) ON DELETE CASCADE,
          date_emission DATE NOT NULL DEFAULT CURRENT_DATE,
          heure_emission TIME,
          service_destination VARCHAR(255),
          motif_visite TEXT,
          agent_emetteur_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          status VARCHAR(20) NOT NULL DEFAULT 'emis' CHECK (status IN ('emis','utilise','annule')),
          ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_bons_patient ON php_bons_prise_en_charge(patient_id);
        CREATE INDEX IF NOT EXISTS idx_bons_date ON php_bons_prise_en_charge(date_emission);
        CREATE INDEX IF NOT EXISTS idx_bons_status ON php_bons_prise_en_charge(status);
      `);
      console.log('✅ Table php_bons_prise_en_charge vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_bons_prise_en_charge:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_consultations (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          patient_id UUID NOT NULL REFERENCES php_patients(id) ON DELETE CASCADE,
          bon_prise_en_charge_id UUID REFERENCES php_bons_prise_en_charge(id) ON DELETE SET NULL,
          date_consultation DATE NOT NULL DEFAULT CURRENT_DATE,
          heure_arrivee TIME,
          heure_appel_medecin TIME,
          heure_debut_consultation TIME,
          heure_fin_consultation TIME,
          duree_attente_minutes INTEGER,
          service_name VARCHAR(255),
          medecin_id UUID REFERENCES users(id) ON DELETE SET NULL,
          medecin_nom VARCHAR(255),
          motif TEXT,
          diagnostic TEXT,
          ordonnance TEXT,
          resultat VARCHAR(30) NOT NULL DEFAULT 'en_cours' CHECK (resultat IN ('retour_travail','repos','hospitalisation','operation','transfert','deces','en_cours','non_presente')),
          agent_accueil_id UUID REFERENCES users(id) ON DELETE SET NULL,
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_php_consult_patient ON php_consultations(patient_id);
        CREATE INDEX IF NOT EXISTS idx_php_consult_date ON php_consultations(date_consultation);
        CREATE INDEX IF NOT EXISTS idx_php_consult_resultat ON php_consultations(resultat);
      `);
      console.log('✅ Table php_consultations vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_consultations:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_hospitalisations (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          patient_id UUID NOT NULL REFERENCES php_patients(id) ON DELETE CASCADE,
          consultation_id UUID REFERENCES php_consultations(id) ON DELETE SET NULL,
          service_hospitalisation VARCHAR(255),
          numero_chambre VARCHAR(50),
          date_entree DATE NOT NULL,
          date_sortie DATE,
          duree_sejour INTEGER,
          status VARCHAR(20) NOT NULL DEFAULT 'en_cours' CHECK (status IN ('en_cours','sorti','transfert','deces')),
          medecin_responsable VARCHAR(255),
          diagnostic TEXT,
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_php_hosp_patient ON php_hospitalisations(patient_id);
        CREATE INDEX IF NOT EXISTS idx_php_hosp_date ON php_hospitalisations(date_entree);
      `);
      console.log('✅ Table php_hospitalisations vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_hospitalisations:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_repos (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          patient_id UUID NOT NULL REFERENCES php_patients(id) ON DELETE CASCADE,
          consultation_id UUID REFERENCES php_consultations(id) ON DELETE SET NULL,
          date_debut DATE NOT NULL,
          date_fin DATE NOT NULL,
          duree_jours INTEGER,
          status VARCHAR(20) NOT NULL DEFAULT 'en_cours' CHECK (status IN ('en_cours','termine','prolonge')),
          prolongations JSONB DEFAULT '[]'::jsonb,
          motif TEXT,
          medecin_id UUID REFERENCES users(id) ON DELETE SET NULL,
          medecin_nom VARCHAR(255),
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_php_repos_patient ON php_repos(patient_id);
        CREATE INDEX IF NOT EXISTS idx_php_repos_status ON php_repos(status);
        CREATE INDEX IF NOT EXISTS idx_php_repos_datefin ON php_repos(date_fin);
      `);
      console.log('✅ Table php_repos vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_repos:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_operations (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          patient_id UUID NOT NULL REFERENCES php_patients(id) ON DELETE CASCADE,
          consultation_id UUID REFERENCES php_consultations(id) ON DELETE SET NULL,
          type_operation VARCHAR(255),
          date_operation DATE,
          chirurgien_nom VARCHAR(255),
          anesthesiste_nom VARCHAR(255),
          status VARCHAR(20) NOT NULL DEFAULT 'planifiee' CHECK (status IN ('planifiee','realisee','annulee')),
          diagnostic TEXT,
          compte_rendu TEXT,
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_php_ops_patient ON php_operations(patient_id);
      `);
      console.log('✅ Table php_operations vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_operations:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS php_deces_transferts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          patient_id UUID NOT NULL REFERENCES php_patients(id) ON DELETE CASCADE,
          consultation_id UUID REFERENCES php_consultations(id) ON DELETE SET NULL,
          type VARCHAR(20) NOT NULL CHECK (type IN ('deces','transfert')),
          date DATE NOT NULL,
          motif TEXT,
          destination VARCHAR(500),
          causes_deces TEXT,
          enregistre_par_id UUID REFERENCES users(id) ON DELETE SET NULL,
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table php_deces_transferts vérifiée/créée.');
    } catch (e) { console.warn('⚠️ php_deces_transferts:', e.message); }

    // Seeder automatique des données de référence PHP (si tables vides)
    try {
      const { default: seedPHPData } = await import('./seeders/phpReferenceSeeder.js');
      await seedPHPData();
    } catch (e) { console.warn('⚠️ Seeder PHP:', e.message); }

    // 2z. Migration : créer la table template_permissions
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS template_permissions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          template_name VARCHAR(255) NOT NULL UNIQUE,
          allowed_roles JSONB DEFAULT '[]',
          allowed_user_ids JSONB DEFAULT '[]',
          is_restricted BOOLEAN DEFAULT FALSE,
          description VARCHAR(255),
          default_visibility VARCHAR(255) NOT NULL DEFAULT 'personal',
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table template_permissions vérifiée/créée.');
    } catch (e) { console.warn('⚠️ template_permissions:', e.message); }

    // 2aa. Migration : créer la table notification_preferences
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS notification_preferences (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          email_on_new_task BOOLEAN DEFAULT TRUE,
          email_on_approval BOOLEAN DEFAULT TRUE,
          email_on_rejection BOOLEAN DEFAULT TRUE,
          email_on_comment BOOLEAN DEFAULT TRUE,
          push_enabled BOOLEAN DEFAULT TRUE,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table notification_preferences verifiee/creee.');
    } catch (e) { console.warn('⚠️ notification_preferences:', e.message); }

    // 2ab. Migration : créer la table audit_logs
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID,
          user_email VARCHAR(255),
          user_name VARCHAR(255),
          action VARCHAR(255) NOT NULL,
          resource VARCHAR(255) NOT NULL,
          resource_id VARCHAR(255),
          details JSONB,
          ip_address VARCHAR(100),
          user_agent TEXT,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs(resource);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
      `);
      console.log('✅ Table audit_logs verifiee/creee.');
    } catch (e) { console.warn('⚠️ audit_logs:', e.message); }

    // Table workflow_templates
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS workflow_templates (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL,
          description VARCHAR(500),
          categories JSONB,
          validators JSONB NOT NULL DEFAULT '[]',
          created_by UUID NOT NULL REFERENCES users(id),
          is_active BOOLEAN DEFAULT true,
          tenant_id UUID,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
      `);
      console.log('✅ Table workflow_templates verifiee/creee.');
    } catch (e) { console.warn('⚠️ workflow_templates:', e.message); }

    // Table workflow_comments
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS workflow_comments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id),
          text TEXT NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_workflow_comments_document_id ON workflow_comments(document_id);
      `);
      console.log('✅ Table workflow_comments verifiee/creee.');
    } catch (e) { console.warn('⚠️ workflow_comments:', e.message); }

    // ── Form Builder ──────────────────────────────────────────────────────────
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS forms (
          id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          title         VARCHAR(255) NOT NULL,
          description   TEXT,
          type          VARCHAR(50),
          status        VARCHAR(20) DEFAULT 'draft',
          schema        JSONB NOT NULL DEFAULT '{"version":1,"fields":[],"layout":{"columns":12,"rowHeight":40,"gap":8},"logic":{"conditions":[],"calculations":[]}}',
          settings      JSONB DEFAULT '{}',
          created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
          published_at  TIMESTAMP,
          version       INTEGER DEFAULT 1,
          workflow_template_id UUID REFERENCES workflow_templates(id) ON DELETE SET NULL,
          tenant_id     UUID,
          created_at    TIMESTAMP DEFAULT NOW(),
          updated_at    TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_forms_status     ON forms(status);
        CREATE INDEX IF NOT EXISTS idx_forms_type       ON forms(type);
        CREATE INDEX IF NOT EXISTS idx_forms_created_by ON forms(created_by);
        CREATE INDEX IF NOT EXISTS idx_forms_created_at ON forms(created_at);
      `);
      console.log('✅ Table forms verifiee/creee.');
    } catch (e) { console.warn('⚠️ forms:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS form_permissions (
          id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          form_id     UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
          target_type VARCHAR(20) NOT NULL,
          target_id   VARCHAR(100) NOT NULL,
          can_view    BOOLEAN DEFAULT true,
          can_fill    BOOLEAN DEFAULT true,
          can_edit    BOOLEAN DEFAULT false,
          can_delete  BOOLEAN DEFAULT false,
          created_at  TIMESTAMP DEFAULT NOW(),
          updated_at  TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_form_permissions_form_id ON form_permissions(form_id);
        CREATE INDEX IF NOT EXISTS idx_form_permissions_target  ON form_permissions(target_type, target_id);
      `);
      console.log('✅ Table form_permissions verifiee/creee.');
    } catch (e) { console.warn('⚠️ form_permissions:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS form_responses (
          id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          form_id      UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
          form_version INTEGER DEFAULT 1,
          submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
          data         JSONB NOT NULL DEFAULT '{}',
          status       VARCHAR(20) DEFAULT 'submitted',
          ip_address   VARCHAR(45),
          submitted_at TIMESTAMP DEFAULT NOW(),
          workflow_status       VARCHAR(30),
          workflow_current_step INTEGER,
          workflow_data         JSONB,
          tenant_id    UUID,
          created_at   TIMESTAMP DEFAULT NOW(),
          updated_at   TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_form_responses_form_id      ON form_responses(form_id);
        CREATE INDEX IF NOT EXISTS idx_form_responses_submitted_by ON form_responses(submitted_by);
        CREATE INDEX IF NOT EXISTS idx_form_responses_status       ON form_responses(status);
        CREATE INDEX IF NOT EXISTS idx_form_responses_submitted_at ON form_responses(submitted_at);
        CREATE INDEX IF NOT EXISTS idx_form_responses_workflow_status ON form_responses(workflow_status);
      `);
      console.log('✅ Table form_responses verifiee/creee.');
    } catch (e) { console.warn('⚠️ form_responses:', e.message); }

    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS compta_docs (
          id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          numero_ordre     INTEGER,
          date_reception   DATE,
          libelle          TEXT,
          date_piece       DATE,
          numero_piece     VARCHAR(120),
          numero_comptable VARCHAR(120),
          montant          DECIMAL(18,2),
          devise           VARCHAR(8) NOT NULL DEFAULT 'XAF',
          type_mouvement   VARCHAR(10) NOT NULL DEFAULT 'inconnu',
          document_id      UUID REFERENCES documents(id) ON DELETE SET NULL,
          statut           VARCHAR(20) NOT NULL DEFAULT 'valide',
          extraction       JSONB,
          saisi_par        UUID REFERENCES users(id) ON DELETE SET NULL,
          tenant_id        UUID,
          created_at       TIMESTAMP DEFAULT NOW(),
          updated_at       TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_compta_docs_numero_ordre  ON compta_docs(numero_ordre);
        CREATE INDEX IF NOT EXISTS idx_compta_docs_date_reception ON compta_docs(date_reception);
        CREATE INDEX IF NOT EXISTS idx_compta_docs_saisi_par     ON compta_docs(saisi_par);
      `);
      // Ajouter group_id si absent (pièces multi-lignes)
      await sequelize.query(`
        ALTER TABLE compta_docs ADD COLUMN IF NOT EXISTS group_id UUID;
        ALTER TABLE compta_docs ADD COLUMN IF NOT EXISTS ligne_ordre INTEGER DEFAULT 1;
        CREATE INDEX IF NOT EXISTS idx_compta_docs_group_id ON compta_docs(group_id);
      `);
      console.log('✅ Table compta_docs vérifiée/créée.');
    } catch (e) { console.warn('⚠️ compta_docs:', e.message); }

    // Tables module Discussion (chat)
    try {
      await sequelize.query(`
        CREATE TABLE IF NOT EXISTS chat_conversations (
          id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          type          VARCHAR(20) NOT NULL DEFAULT 'channel' CHECK (type IN ('channel','direct','document')),
          name          VARCHAR(100),
          description   TEXT,
          document_id   UUID,
          created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
          is_archived   BOOLEAN NOT NULL DEFAULT false,
          last_message_at TIMESTAMP WITH TIME ZONE,
          tenant_id     UUID,
          created_at    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS chat_messages (
          id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          author_id       UUID REFERENCES users(id) ON DELETE SET NULL,
          content         TEXT NOT NULL DEFAULT '',
          attachment_path TEXT,
          attachment_name VARCHAR(255),
          is_deleted      BOOLEAN NOT NULL DEFAULT false,
          edited_at       TIMESTAMP WITH TIME ZONE,
          created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_id ON chat_messages(conversation_id, created_at);
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_size INTEGER;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_document_id UUID;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reply_to_id UUID;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS carte VARCHAR(20);
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS is_assistant BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS is_assistant BOOLEAN NOT NULL DEFAULT false;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_conv_assistant ON chat_conversations(tenant_id, created_by) WHERE is_assistant;
        CREATE TABLE IF NOT EXISTS chat_conversation_members (
          id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role            VARCHAR(20) NOT NULL DEFAULT 'member',
          last_read_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          joined_at       TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          UNIQUE(conversation_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_conversation_members(user_id);
        ALTER TABLE chat_conversation_members ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT false;
        CREATE TABLE IF NOT EXISTS chat_reactions (
          id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
          message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          emoji VARCHAR(10) NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(message_id, user_id, emoji)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_reactions_msg ON chat_reactions(message_id);
      `);
      console.log('✅ Tables chat vérifiées/créées.');
    } catch (e) { console.warn('⚠️ chat tables:', e.message); }

    // Canal général : créer si absent
    try {
      await sequelize.query(`
        INSERT INTO chat_conversations (id, type, name, description, created_at, updated_at)
        VALUES (gen_random_uuid(), 'channel', 'général', 'Canal de discussion général', NOW(), NOW())
        ON CONFLICT DO NOTHING;
      `);
    } catch (_) {}

    // Postes système gmao et kanban (migration des accès email hardcodés)
    try {
      // Récupérer tous les tenants actifs pour créer les postes système dans chacun
      const [tenants] = await sequelize.query(`SELECT id FROM tenants WHERE is_active = true`);
      for (const t of tenants) {
        await sequelize.query(`
          INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
          VALUES
            (gen_random_uuid(), 'gmao',   'Responsable GMAO',    'Accès au module de maintenance préventive des équipements', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'kanban', 'Suivi Technique',     'Accès au tableau de suivi technique (MG, Informatique, Biomédical)', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'planning', 'Rédacteur des plannings', 'Création et saisie des plannings de travail et de garde', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'employes_saisie', 'Saisie du personnel', 'Ajouter et modifier les fiches employés (sans désactivation ni import/export)', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'caisse_pharmacie', 'Caisse pharmacie', 'Accès au module Caisse pharmacie (état de caisse Sage) et tenue de la caisse de permanence', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'bons_commande', 'Bons de commande', 'Envoyer en signature les bons de commande fournisseurs préparés dans Sage (BCF / BLF)', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'controle_sage', 'Contrôle Sage', 'Consultation de la Gescom et de la Compta Sage (CCG, Contrôle interne) : clients, assurances, visites systématiques, fournisseurs', :tenantId, NOW(), NOW()),
            (gen_random_uuid(), 'dga', 'Directeur Général Adjoint', 'Signe les bons de commande à la place du DG (au choix de l''émetteur)', :tenantId, NOW(), NOW())
          ON CONFLICT DO NOTHING;
        `, { replacements: { tenantId: t.id } });
      }
      console.log('✅ Postes gmao/kanban/planning/employes_saisie/caisse_pharmacie/bons_commande/controle_sage/dga vérifiés.');
    } catch (e) { console.warn('⚠️ postes gmao/kanban:', e.message); }

    // 3️⃣ Créer l'utilisateur admin par défaut
    console.log('');
    console.log('🔐 Vérification de l\'utilisateur admin par défaut...');
    await createDefaultAdmin();
    console.log('');
    
    // 4️⃣ Initialiser Socket.IO
    initializeSocket(httpServer);
    console.log('');

    // 4b. PHP : clôturer les consultations oubliées d'hier au démarrage, puis planifier
    await cloturerConsultationsPassees();
    startPHPAutoCloseScheduler();

    // 4c. Workflow : expirer les tâches dépassées au démarrage, puis planifier chaque nuit
    await expireOverdueWorkflows();
    startWorkflowExpireScheduler();
    startVehicleAlertsScheduler();
    startCommandesAlertesScheduler();
    startRappelsRHScheduler();
    startRelancesDTScheduler();
    startRelancesPCScheduler();
    startAssistanceMemoireScheduler();
    // Suivi technique : cartes des demandes de travaux ouvertes remises à leur place
    setTimeout(() => rattraperCartesDT().then(n => n && console.info(`[Suivi technique] ${n} carte(s) de demandes de travaux à jour`)), 2 * 60 * 1000);
    startRecapEcheancesScheduler();
    // Disque et sauvegardes : alertes e-mail aux superadministrateurs + mesure quotidienne
    startServerHealthScheduler();

    // 4c-bis. Sage : import automatique périodique des factures PHP (no-op si SAGE_* absent)
    startSageFactureSync();
    startDmeDocumentsSync();

    // 4d. Tenant auto-suppression : vérifier chaque nuit les tenants à supprimer
    startTenantAutoDeleteScheduler();
    console.log('');

    // 5️⃣ Démarrage du serveur HTTP (avec Socket.IO)
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.info(`🚀 Serveur GED démarré (port ${PORT}, ${process.env.NODE_ENV || 'development'}, journal niveau ${process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')})`);
    });
  } catch (error) {
    console.error('❌ Impossible de démarrer le serveur:', error);
    process.exit(1);
  }
};

// Tests (node --test) : l'application est importée sans démarrer le serveur,
// les planificateurs ni les vérifications de démarrage.
if (process.env.NODE_ENV !== 'test') startServer();

export default app;