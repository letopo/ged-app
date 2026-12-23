// frontend/src/config/accessDefinitions.js
// Source de vérité unique pour les droits d'accès.
// Ce fichier reflète fidèlement ce qui est codé dans App.jsx / AppShell / auth.js.
// Modifier ici ne change PAS le comportement réel — c'est le tableau de bord de lecture.
// Pour modifier un vrai droit, changer App.jsx + AppShell + le middleware backend.

// ── Rôles système ─────────────────────────────────────────────────────────────
export const ROLES = [
  { id: 'superadmin',           label: 'Super Administrateur', color: '#b91c1c', description: 'Accès total + gestion des tenants (super-admin)' },
  { id: 'admin',                label: 'Administrateur',   color: '#ef4444', description: 'Accès total à toutes les fonctionnalités' },
  { id: 'user',                 label: 'Utilisateur',       color: '#6b7280', description: 'Accès GED standard — ses propres documents' },
  { id: 'validator',            label: 'Validateur',        color: '#3b82f6', description: 'Peut valider les documents dans les workflows' },
  { id: 'director',             label: 'Directeur',         color: '#8b5cf6', description: 'Vue globale + validation + gestion' },
  { id: 'caissier',             label: 'Caissier',          color: '#f59e0b', description: 'Gestion exclusive de la caisse' },
  { id: 'agent_accueil_php',    label: 'Point Focal PHP',   color: '#10b981', description: 'Module PHP clinique (patients, consultations)' },
  { id: 'agent_accueil_normal', label: 'Agent Accueil',     color: '#14b8a6', description: 'Enregistrement patients à l\'accueil normal' },
  { id: 'gardien',              label: 'Gardien',           color: '#84cc16', description: 'Portail de gestion des entrées/sorties' },
  { id: 'chef_de_service',      label: 'Chef de Service',   color: '#f97316', description: 'Gestion de son propre service' },
  { id: 'dds',                  label: 'Dir. des Soins',    color: '#ec4899', description: 'Direction des soins infirmiers' },
  { id: 'medical_chief',        label: 'Médecin Chef',      color: '#06b6d4', description: 'Direction médicale' },
  { id: 'achat',                label: 'Resp. Achat',       color: '#a78bfa', description: 'Demandes et gestion des achats' },
];

// ── Postes organisationnels (miroir statique du DB) ────────────────────────────
// Ces postes peuvent être assignés à n'importe quel utilisateur indépendamment de son rôle.
export const POSTES_STATIC = [
  { code: 'comptable',     label: 'Comptable',            color: '#0ea5e9', description: 'Accès au module comptabilité + signature PC' },
  { code: 'rh',            label: 'Responsable RH',       color: '#f472b6', description: 'Gestion des employés + docs RH confidentiels' },
  { code: 'gmao',          label: 'Responsable GMAO',     color: '#f97316', description: 'Accès au module de maintenance des équipements' },
  { code: 'kanban',        label: 'Suivi Technique',      color: '#8b5cf6', description: 'Accès au tableau de suivi MG/Informatique/Biomédical' },
  { code: 'php',           label: 'Module PHP',           color: '#dc2626', description: 'Utilisation complète du module PHP (patients, consultations, import Excel)' },
  { code: 'php_lecture',   label: 'Module PHP — consultation', color: '#f87171', description: 'Consultation seule du module PHP : listes, statistiques, exports' },
  { code: 'finances',      label: 'Finances',             color: '#059669', description: 'Accès aux pages Factures PHP (Sage) et BL PHP en attente (sans signer les pièces de caisse)' },
  { code: 'planning',      label: 'Rédacteur des plannings', color: '#0d9488', description: 'Création et saisie des plannings (validation par la direction)' },
  { code: 'employes_saisie', label: 'Saisie du personnel', color: '#db2777', description: 'Ajouter et modifier les fiches employés (sans désactivation ni import/export)' },
  { code: 'caisse_pharmacie', label: 'Caisse pharmacie', color: '#16a34a', description: 'Accès au module Caisse pharmacie (état de caisse Sage) et tenue de la caisse de permanence' },
  { code: 'bons_commande', label: 'Bons de commande', color: '#ca8a04', description: 'Envoyer en signature les bons de commande fournisseurs préparés dans Sage (BCF / BLF)' },
  { code: 'controle_sage', label: 'Contrôle Sage', color: '#4f46e5', description: 'Consultation de la Gescom et de la Compta Sage (CCG, Contrôle interne) — les administrateurs et le DG n\'y ont pas accès sans ce poste' },
  { code: 'ventes_optique', label: 'Ventes d\'optique', color: '#2a5ba8', description: 'État des ventes de lunettes lu dans Sage (facturé / en BL, PHP / personnel, par mois) — le DG et le poste Contrôle Sage y ont aussi accès' },
  { code: 'bloc_saisie',   label: 'Saisie du programme opératoire', color: '#0f766e', description: 'Ajoute les interventions de son service au programme opératoire de la semaine' },
  { code: 'bloc_responsable', label: 'Responsable du programme opératoire', color: '#115e59', description: 'Clôt le programme opératoire et l\'envoie au Médecin Chef puis au DG' },
  { code: 'dg',            label: 'Dir. Général',         color: '#7c3aed', description: 'Validation en dernier recours des workflows' },
  { code: 'dga',           label: 'Dir. Général Adjoint', color: '#6d28d9', description: 'Signe les bons de commande à la place du DG' },
  { code: 'dds',           label: 'Dir. des Soins (F)',   color: '#d946ef', description: 'Validation circuit soins' },
  { code: 'ds',            label: 'Dir. des Services',    color: '#0891b2', description: 'Validation circuit services' },
  { code: 'medecin_chef',  label: 'Médecin Chef (F)',     color: '#059669', description: 'Validation circuit médical' },
];

// ── Catégories de modules ─────────────────────────────────────────────────────
export const CATEGORIES = ['GED', 'Applications', 'Gestion', 'Administration'];

// ── Définition complète des modules ──────────────────────────────────────────
// roles  : liste des IDs de rôle qui ont accès
// postes : liste des codes de poste qui ont accès
// note   : { type: 'email'|'service', text } si accès fragile (email hardcodé dans le code)
export const MODULES = [
  // ── GED ─────────────────────────────────────────────────────────────────────
  {
    id: 'ged_view', category: 'GED', label: 'Documents — Voir',
    path: '/documents', description: 'Voir ses propres documents (admin/directeur voient tout)',
    roles: ['superadmin','admin','user','validator','director','caissier','agent_accueil_php','agent_accueil_normal','gardien','chef_de_service','dds','medical_chief','achat'],
    postes: [],
  },
  {
    id: 'ged_upload', category: 'GED', label: 'Documents — Uploader',
    path: '/upload', description: 'Importer des documents dans la GED',
    roles: ['superadmin','admin','user','validator','director','caissier','agent_accueil_php','agent_accueil_normal','chef_de_service','dds','medical_chief','achat'],
    postes: [],
  },
  {
    id: 'ged_archives', category: 'GED', label: 'Archives',
    path: '/archives', description: 'Consulter les documents archivés',
    roles: ['superadmin','admin','user','validator','director','caissier','agent_accueil_php','agent_accueil_normal','gardien','chef_de_service','dds','medical_chief','achat'],
    postes: [],
  },
  {
    id: 'ged_validate', category: 'GED', label: 'Workflow — Valider',
    path: '/my-tasks', description: 'Valider/rejeter des documents dans les circuits',
    roles: ['superadmin','admin','validator','director','dds','medical_chief','chef_de_service'],
    postes: ['comptable','rh','dg','dds','ds','medecin_chef'],
  },
  {
    id: 'ged_categories_rh', category: 'GED', label: 'Docs RH confidentiels',
    path: '/documents', description: 'Voir les documents de catégorie RH (attestations congé…)',
    roles: ['superadmin','admin'],
    postes: ['rh'],
  },
  {
    id: 'compta_docs_view', category: 'GED', label: 'Docs Comptabilité confidentiels',
    path: '/documents', description: 'Voir les documents de catégorie «Pièce comptable» dans la GED',
    roles: ['superadmin','admin'],
    postes: ['comptable'],
  },
  // ── Applications ─────────────────────────────────────────────────────────────
  {
    id: 'caisse', category: 'Applications', label: 'Caisse',
    path: '/caisse', description: 'Module de gestion de la caisse (recettes, reçus)',
    roles: ['superadmin','admin','caissier'],
    postes: [],
  },
  {
    id: 'comptabilite', category: 'Applications', label: 'Comptabilité',
    path: '/compta', description: 'Pièces de caisse scannées + extraction IA',
    roles: ['superadmin','admin'],
    postes: ['comptable'],
  },
  {
    id: 'php_module', category: 'Applications', label: 'PHP — Clinique',
    path: '/php', description: 'Gestion clinique : patients, consultations, hospitalisations',
    roles: ['superadmin','admin','agent_accueil_php'],
    postes: ['php','php_lecture'],
  },
  {
    id: 'php_factures', category: 'Applications', label: 'PHP — Factures prestataires',
    path: '/php/factures', description: 'Factures prestataires avec OCR + extraction IA',
    roles: ['superadmin','admin','agent_accueil_php'],
    postes: ['php','php_lecture'],
  },
  {
    id: 'sage_factures_php', category: 'Applications', label: 'PHP — Factures Sage',
    path: '/sage-factures-php', description: 'Supervision des factures patient PHP importées depuis Sage + export fichier de paiement',
    roles: ['superadmin','admin'],
    postes: ['finances','facturation','dg','ccg'],
  },
  {
    id: 'caisse_pharmacie', category: 'Applications', label: 'Caisse pharmacie',
    path: '/caisse-pharmacie', description: 'État de caisse Sage de la pharmacie et caisse de permanence (jour / nuit), envoyés en signature (service Pharmacie, caissières, comptables aussi)',
    roles: ['superadmin','admin','caissier'],
    postes: ['caisse_pharmacie','comptable','finances'],
  },
  {
    id: 'bons_commande', category: 'Applications', label: 'Bons de commande (Sage)',
    path: '/bons-commande', description: 'Bons de commande fournisseurs préparés dans Sage, envoyés en signature Émetteur → DG ou DGA → Comptable',
    roles: ['superadmin','admin'],
    postes: ['bons_commande'],
  },
  {
    id: 'remboursement_patient', category: 'Applications', label: 'Remboursements patients',
    path: '/remboursements', description: 'Factures négatives des patients lues dans Sage, envoyées à la comptable pour la pièce de caisse',
    roles: ['superadmin','admin'],
    postes: ['remboursement_patient', 'comptable'],
  },
  {
    id: 'suivi_commandes', category: 'Applications', label: 'Suivi des commandes fournisseurs',
    path: '/commandes-fournisseurs', description: 'Commandes, articles, réceptions, factures et avances de caisse de son service ; activé par service (onglet Accès de la page) ou par poste individuel',
    roles: ['superadmin'],
    postes: ['suivi_commandes', 'suivi_commandes_lecture'],
  },
  {
    id: 'suivi_pieces_caisse', category: 'Applications', label: 'Suivi des pièces de caisse',
    path: '/suivi-pieces-caisse', description: 'Pièces de caisse de la GED retrouvées dans le journal de caisse de Sage (lecture seule) : fiches GED et Sage, PDF, liens à confirmer',
    roles: ['superadmin'],
    postes: ['suivi_pieces_caisse'],
  },
  {
    id: 'caisse_folio', category: 'Applications', label: 'Folio de caisse',
    path: '/folio-caisse', description: 'Folio de caisse du jour (caissière) : recettes par rubrique lues dans Sage, dépenses, payements OM, versement net ; signé par le DG puis repris dans le brouillard de la comptable',
    roles: ['superadmin'],
    postes: ['caisse_folio', 'brouillard_caisse'],
  },
  {
    id: 'brouillard_caisse', category: 'Applications', label: 'Brouillard de caisse',
    path: '/brouillard-caisse', description: 'Brouillard de caisse mensuel : recette du jour lue dans Sage (CAI1), dépenses saisies ou reprises des pièces de caisse, envoyé en signature au Directeur avec les folios signés',
    roles: ['superadmin'],
    postes: ['brouillard_caisse'],
  },
  {
    id: 'controle_sage', category: 'Applications', label: 'Contrôle Sage',
    path: '/controle-sage', description: 'Clients, assurances, visites systématiques et fournisseurs : Gescom et Compta Sage en consultation',
    roles: ['superadmin'],
    postes: ['controle_sage'],
  },
  {
    id: 'ventes_optique', category: 'Applications', label: 'Ventes d\'optique',
    path: '/ventes-optique', description: 'Ventes de lunettes lues dans Sage sur une période : facturé et encore en BL, PHP, personnel et autres payeurs, récapitulatif par mois, export Excel',
    roles: ['superadmin'],
    postes: ['dg', 'controle_sage', 'ventes_optique'],
  },
  {
    id: 'sage_bl_php', category: 'Applications', label: 'PHP — BL en attente',
    path: '/sage-bl-php', description: 'Bons de livraison PHP en attente de facturation (lecture directe de Sage), relevés',
    roles: ['superadmin'],
    postes: ['finances','facturation','dg','ccg'],
  },
  {
    id: 'portail', category: 'Applications', label: 'Portail Gardien',
    path: '/portail', description: 'Gestion des entrées/sorties du site',
    roles: ['superadmin','admin','gardien'],
    postes: [],
  },
  {
    id: 'accueil', category: 'Applications', label: 'Accueil Patients',
    path: '/accueil', description: 'Enregistrement et prise en charge à l\'accueil',
    roles: ['superadmin','admin','agent_accueil_php','agent_accueil_normal'],
    postes: [],
  },
  {
    id: 'demandes_achat', category: 'Applications', label: 'Demandes d\'Achat',
    path: '/demandes-achat', description: 'Créer et suivre les demandes d\'achat',
    roles: ['superadmin','admin','achat','user','validator','director','chef_de_service','dds','medical_chief'],
    postes: [],
  },
  // ── Gestion ──────────────────────────────────────────────────────────────────
  {
    id: 'employees_rh', category: 'Gestion', label: 'Employés (RH)',
    path: '/employees', description: 'Fiches employés, import/export CSV (poste « Saisie du personnel » : ajout et modification seulement)',
    roles: ['superadmin','admin'],
    postes: ['rh','employes_saisie'],
  },
  {
    id: 'plannings', category: 'Gestion', label: 'Plannings',
    path: '/schedules', description: 'Gestion des plannings de travail et gardes',
    roles: ['superadmin','admin','director','dds','medical_chief'],
    postes: ['planning','rh'],
  },
  {
    id: 'bloc', category: 'Gestion', label: 'Programme opératoire',
    path: '/bloc-operatoire', description: 'Programme opératoire de la semaine, rempli par tous les services',
    roles: ['superadmin','admin','director','dds','medical_chief'],
    postes: ['bloc_saisie','bloc_responsable'],
  },
  {
    id: 'gmao', category: 'Gestion', label: 'GMAO — Maintenance',
    path: '/gmao', description: 'Gestion de la maintenance des équipements biomédicaux',
    roles: ['superadmin','admin'],
    postes: ['gmao'],
  },
  {
    id: 'kanban', category: 'Gestion', label: 'Suivi Technique (Kanban)',
    path: '/kanban/MG', description: 'Tickets techniques — services MG, Informatique, Biomédical',
    roles: ['superadmin','admin'],
    postes: ['kanban'],
  },
  {
    id: 'facturation', category: 'Gestion', label: 'Facturation',
    path: '/invoices', description: 'Dossiers de facturation et suivi',
    roles: ['superadmin','admin','director','dds','medical_chief'],
    postes: [],
  },
  // ── Administration ────────────────────────────────────────────────────────────
  {
    id: 'admin_users', category: 'Administration', label: 'Admin — Utilisateurs',
    path: '/user-management', description: 'Créer, modifier, désactiver des comptes',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_droits', category: 'Administration', label: 'Admin — Droits d\'accès',
    path: '/admin/droits-acces', description: 'Matrice d\'accès et gestion des droits (cette page)',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_postes', category: 'Administration', label: 'Admin — Postes & Fonctions',
    path: '/postes', description: 'Assigner les titulaires aux postes organisationnels',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_services', category: 'Administration', label: 'Admin — Services',
    path: '/services', description: 'Structure organisationnelle de l\'hôpital',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_audit', category: 'Administration', label: 'Admin — Journal d\'audit',
    path: '/audit-log', description: 'Historique de toutes les actions utilisateurs',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_stats', category: 'Administration', label: 'Admin — Statistiques',
    path: '/statistiques', description: 'Tableaux de bord et indicateurs',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_workflow_tpl', category: 'Administration', label: 'Admin — Modèles Workflow',
    path: '/workflow-templates', description: 'Circuits de validation paramétrables',
    roles: ['superadmin','admin'], postes: [],
  },
  {
    id: 'admin_forms', category: 'Administration', label: 'Admin — Formulaires',
    path: '/forms', description: 'Créateur de formulaires personnalisés',
    roles: ['superadmin','admin'], postes: [],
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Vérifie si un rôle ou poste donne accès à un module. */
export const hasAccess = (module, id, type = 'role') =>
  type === 'role' ? module.roles.includes(id) : module.postes.includes(id);

/** Calcule tous les modules accessibles pour un utilisateur donné. */
export const getUserModules = (userRole, userPostes = []) =>
  MODULES.filter(m =>
    m.roles.includes(userRole) || userPostes.some(p => m.postes.includes(p))
  );

/** Retourne le label d'un rôle. */
export const getRoleInfo = (roleId) =>
  ROLES.find(r => r.id === roleId) || { id: roleId, label: roleId, color: '#9ca3af' };
