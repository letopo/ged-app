// backend/src/models/CommandesFournisseurs.js — Suivi des commandes fournisseurs
// (23/12/2026). Tables cf_* : voir la migration 20261223160000. Chaque table a un
// tenantId (le hook CLS de config/database.js le remplit et filtre dessus).
import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';
import User from './User.js';
import Service from './Service.js';
import Document from './Document.js';

const { UUID, UUIDV4, STRING, TEXT, DATEONLY, INTEGER, DECIMAL, BOOLEAN, JSONB, DATE } = DataTypes;
const id = { type: UUID, defaultValue: UUIDV4, primaryKey: true };
const tenantId = { type: UUID, allowNull: false, field: 'tenant_id' };
const commandeId = { type: UUID, allowNull: false, field: 'commande_id' };
const opts = (tableName, extra = {}) => ({ tableName, timestamps: true, underscored: true, ...extra });
// DECIMAL revient en texte depuis PostgreSQL : on le rend en nombre.
const nombre = (field, precision = [16, 2], allowNull = true) => ({
  type: DECIMAL(...precision), allowNull, field,
  get() { const v = this.getDataValue(field.replace(/_([a-z])/g, (_, c) => c.toUpperCase())); return v == null ? null : Number(v); },
});

export const CfFournisseur = sequelize.define('CfFournisseur', {
  id, tenantId,
  nom: { type: STRING(150), allowNull: false },
  contact: STRING(120), telephone: STRING(60), email: STRING(150),
  delaiMoyen: { type: INTEGER, field: 'delai_moyen' },
  notes: TEXT,
  sageCtNum: { type: STRING(20), field: 'sage_ct_num' },
  actif: { type: BOOLEAN, allowNull: false, defaultValue: true },
}, opts('cf_fournisseurs'));

export const CfAccesService = sequelize.define('CfAccesService', {
  id, tenantId,
  serviceId: { type: UUID, allowNull: false, field: 'service_id' },
  tvaDefaut: nombre('tva_defaut', [5, 2], false),
  activePar: { type: UUID, field: 'active_par' },
  alertes: JSONB, // étape 4 : alertes déjà envoyées (migration 20261223210000)
}, opts('cf_acces_services'));

export const CfCommande = sequelize.define('CfCommande', {
  id, tenantId,
  serviceId: { type: UUID, allowNull: false, field: 'service_id' },
  numero: { type: STRING(40), allowNull: false },
  refProforma: { type: STRING(80), field: 'ref_proforma' },
  dateCommande: { type: DATEONLY, field: 'date_commande' },
  fournisseurId: { type: UUID, field: 'fournisseur_id' },
  categorie: STRING(60),
  objet: TEXT,
  tvaPct: nombre('tva_pct', [5, 2], false),
  modeLivraison: { type: STRING(60), field: 'mode_livraison' },
  datePrevue: { type: DATEONLY, field: 'date_prevue' },
  statut: { type: STRING(40), allowNull: false, defaultValue: 'À commander' },
  priorite: { type: STRING(20), allowNull: false, defaultValue: 'Normale' },
  commentaires: TEXT,
  version: { type: INTEGER, allowNull: false, defaultValue: 1 },
  // Bon de commande de la GED d'où vient la commande (utils/bonsCommandeSuivi.js)
  bonCommandeId: { type: UUID, field: 'bon_commande_id' },
  createdBy: { type: UUID, field: 'created_by' },
  updatedBy: { type: UUID, field: 'updated_by' },
}, opts('cf_commandes'));

export const CfLigne = sequelize.define('CfLigne', {
  id, tenantId, commandeId,
  numero: { type: INTEGER, allowNull: false },
  designation: { type: TEXT, allowNull: false },
  modele: STRING(150), unite: STRING(30),
  quantite: nombre('quantite', [14, 3], false),
  prixUnitaireHt: nombre('prix_unitaire_ht', [16, 2], false),
  commentaires: TEXT,
}, opts('cf_lignes'));

export const CfReception = sequelize.define('CfReception', {
  id, tenantId, commandeId,
  ligneId: { type: UUID, field: 'ligne_id' },
  numeroBl: { type: STRING(80), field: 'numero_bl' },
  dateReception: { type: DATEONLY, field: 'date_reception' },
  quantite: nombre('quantite', [14, 3], false),
  conformite: STRING(40),
  receptionnePar: { type: STRING(120), field: 'receptionne_par' },
  precisions: TEXT,
}, opts('cf_receptions'));

export const CfFacture = sequelize.define('CfFacture', {
  id, tenantId, commandeId,
  numero: STRING(80),
  dateFacture: { type: DATEONLY, field: 'date_facture' },
  montantTtc: nombre('montant_ttc'),
  dateEcheance: { type: DATEONLY, field: 'date_echeance' },
  montantPaye: nombre('montant_paye'),
  retenue: nombre('retenue'),
  datePaiement: { type: DATEONLY, field: 'date_paiement' },
  modePaiement: { type: STRING(40), field: 'mode_paiement' },
  refPaiement: { type: STRING(120), field: 'ref_paiement' },
  commentaires: TEXT,
  // Étape 3 : vérification dans Sage (migration 20261223200000)
  sageStatut: { type: STRING(40), field: 'sage_statut' },
  sageVerifieLe: { type: DATE, field: 'sage_verifie_le' },
  sageDetails: { type: JSONB, field: 'sage_details' },
}, opts('cf_factures'));

export const CfCaisse = sequelize.define('CfCaisse', {
  id, tenantId, commandeId,
  numeroPc: { type: STRING(60), field: 'numero_pc' },
  dateRemise: { type: DATEONLY, field: 'date_remise' },
  beneficiaire: STRING(150),
  montantAvance: nombre('montant_avance'),
  montantJustifie: nombre('montant_justifie'),
  dateRestitution: { type: DATEONLY, field: 'date_restitution' },
  montantRendu: nombre('montant_rendu'),
  justificatif: STRING(150),
  commentaires: TEXT,
}, opts('cf_caisse'));

export const CfHistorique = sequelize.define('CfHistorique', {
  id, tenantId, commandeId,
  userId: { type: UUID, field: 'user_id' },
  userName: { type: STRING(150), field: 'user_name' },
  action: { type: STRING(200), allowNull: false },
  details: JSONB,
  createdAt: { type: DATE, field: 'created_at' },
}, opts('cf_historique', { updatedAt: false }));

// Étape 2 : documents de la GED liés (migration 20261223180000). Le lien ne
// donne aucun droit de lecture sur le document.
export const CfDocument = sequelize.define('CfDocument', {
  id, tenantId, commandeId,
  documentId: { type: UUID, allowNull: false, field: 'document_id' },
  role: { type: STRING(40), allowNull: false, defaultValue: 'Autre' },
  caisseId: { type: UUID, field: 'caisse_id' },
  ajoutePar: { type: UUID, field: 'ajoute_par' },
}, opts('cf_documents'));

CfCommande.belongsTo(CfFournisseur, { as: 'fournisseur', foreignKey: 'fournisseurId' });
CfCommande.belongsTo(Service, { as: 'service', foreignKey: 'serviceId' });
CfCommande.belongsTo(User, { as: 'auteur', foreignKey: 'createdBy' });
CfCommande.belongsTo(User, { as: 'modifiePar', foreignKey: 'updatedBy' });
CfCommande.hasMany(CfLigne, { as: 'lignes', foreignKey: 'commandeId' });
CfCommande.hasMany(CfReception, { as: 'receptions', foreignKey: 'commandeId' });
CfCommande.hasMany(CfFacture, { as: 'factures', foreignKey: 'commandeId' });
CfCommande.hasMany(CfCaisse, { as: 'caisse', foreignKey: 'commandeId' });
CfCommande.hasMany(CfHistorique, { as: 'historique', foreignKey: 'commandeId' });
CfCommande.hasMany(CfDocument, { as: 'documents', foreignKey: 'commandeId' });
CfDocument.belongsTo(Document, { as: 'document', foreignKey: 'documentId' });
CfDocument.belongsTo(User, { as: 'ajouteParUser', foreignKey: 'ajoutePar' });
CfAccesService.belongsTo(Service, { as: 'service', foreignKey: 'serviceId' });
