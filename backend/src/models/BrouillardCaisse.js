// backend/src/models/BrouillardCaisse.js — brouillard de caisse mensuel
// (migration 20261215100000 ; règles : utils/brouillardCaisse.js).
import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

export const BrouillardMois = sequelize.define('BrouillardMois', {
  id:             { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenantId:       { type: DataTypes.UUID, allowNull: false },
  annee:          { type: DataTypes.INTEGER, allowNull: false },
  mois:           { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1, max: 12 } },
  soldeOuverture: { type: DataTypes.DECIMAL(14, 0), allowNull: false, defaultValue: 0 },
  soldeOuvertureOm: { type: DataTypes.DECIMAL(14, 0), allowNull: false, defaultValue: 0 }, // report OM au 1er (migration 20261224100000)
  caissierNom:    { type: DataTypes.STRING(150), allowNull: true },
  statut:         { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'ouvert', validate: { isIn: [['ouvert', 'cloture']] } },
  documentId:     { type: DataTypes.UUID, allowNull: true },
  sageLuAt:       { type: DataTypes.DATE, allowNull: true },
  importeDe:      { type: DataTypes.STRING(200), allowNull: true },
  clotureAt:      { type: DataTypes.DATE, allowNull: true },
  clotureParNom:  { type: DataTypes.STRING(150), allowNull: true },
}, { tableName: 'brouillard_caisse_mois', timestamps: true, underscored: true });

export const BrouillardLigne = sequelize.define('BrouillardLigne', {
  id:          { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenantId:    { type: DataTypes.UUID, allowNull: false },
  moisId:      { type: DataTypes.UUID, allowNull: false },
  date:        { type: DataTypes.DATEONLY, allowNull: false },
  // 'caisse' : brouillard de caisse ; 'om' : payement OM (migration 20261224100000)
  journal:     { type: DataTypes.STRING(6), allowNull: false, defaultValue: 'caisse', validate: { isIn: [['caisse', 'om']] } },
  type:        { type: DataTypes.STRING(8), allowNull: false, validate: { isIn: [['recette', 'depense']] } },
  origine:     { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'manuel', validate: { isIn: [['sage', 'manuel', 'pc', 'import', 'folio']] } },
  libelle:     { type: DataTypes.STRING(200), allowNull: false },
  piece:       { type: DataTypes.STRING(40), allowNull: true },
  codeCompta:  { type: DataTypes.STRING(20), allowNull: true },
  montant:     { type: DataTypes.DECIMAL(14, 0), allowNull: false },
  documentId:  { type: DataTypes.UUID, allowNull: true },
  ordre:       { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  saisiParNom: { type: DataTypes.STRING(150), allowNull: true },
  folioId:     { type: DataTypes.UUID, allowNull: true }, // ligne reprise d'un folio journalier signé
}, { tableName: 'brouillard_caisse_lignes', timestamps: true, underscored: true });

// Un jour d'un journal (migration 20261224100000) : folio de la caissière repris,
// PDF du jour envoyé en signature au DG.
export const BrouillardJour = sequelize.define('BrouillardJour', {
  id:           { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenantId:     { type: DataTypes.UUID, allowNull: false },
  moisId:       { type: DataTypes.UUID, allowNull: false },
  date:         { type: DataTypes.DATEONLY, allowNull: false },
  // 'regl' : liste des règlements clients du jour (30/12/2026), lue dans Sage, sans lignes saisies
  journal:      { type: DataTypes.STRING(6), allowNull: false, validate: { isIn: [['caisse', 'om', 'regl']] } },
  folioId:      { type: DataTypes.UUID, allowNull: true },
  documentId:   { type: DataTypes.UUID, allowNull: true },
  envoyeAt:     { type: DataTypes.DATE, allowNull: true },
  envoyeParNom: { type: DataTypes.STRING(150), allowNull: true },
}, { tableName: 'brouillard_caisse_jours', timestamps: true, underscored: true });

BrouillardMois.hasMany(BrouillardLigne, { as: 'lignes', foreignKey: 'moisId' });
BrouillardLigne.belongsTo(BrouillardMois, { as: 'moisRef', foreignKey: 'moisId' });

// Folio de caisse journalier de la caissière (migration 20261215110000 ;
// règles : utils/caisseFolio.js) — signé par le DG, puis repris dans le brouillard.
export const CaisseFolio = sequelize.define('CaisseFolio', {
  id:           { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenantId:     { type: DataTypes.UUID, allowNull: false },
  date:         { type: DataTypes.DATEONLY, allowNull: false },
  statut:       { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'ouvert', validate: { isIn: [['ouvert', 'envoye']] } },
  rubriques:    { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  omCaution:    { type: DataTypes.DECIMAL(14, 0), allowNull: false, defaultValue: 0 },
  omClients:    { type: DataTypes.DECIMAL(14, 0), allowNull: false, defaultValue: 0 },
  omManuel:     { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  omSage:       { type: DataTypes.JSONB, allowNull: true },
  versements:   { type: DataTypes.JSONB, allowNull: false, defaultValue: [] }, // [{ libelle, montant }] déduits du versement net (migration 20261215120000)
  sageLuAt:     { type: DataTypes.DATE, allowNull: true },
  caissierNom:  { type: DataTypes.STRING(150), allowNull: true },
  documentId:   { type: DataTypes.UUID, allowNull: true },
  releveDocumentId: { type: DataTypes.UUID, allowNull: true }, // relevé de caisse envoyé avec le folio (migration 20261222100000)
  // Heure d'arrêt de la caisse : seuls les règlements du jour saisis avant comptent (migration 20261222130000)
  arretAt:        { type: DataTypes.DATE, allowNull: true },
  // Règlements du jour saisis après l'arrêt (à redater au lendemain dans Sage) et ceux de la veille pas encore redatés
  sageApresArret: { type: DataTypes.JSONB, allowNull: true },
  envoyeAt:     { type: DataTypes.DATE, allowNull: true },
  envoyeParNom: { type: DataTypes.STRING(150), allowNull: true },
}, { tableName: 'caisse_folios', timestamps: true, underscored: true });

export const CaisseFolioLigne = sequelize.define('CaisseFolioLigne', {
  id:          { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenantId:    { type: DataTypes.UUID, allowNull: false },
  folioId:     { type: DataTypes.UUID, allowNull: false },
  type:        { type: DataTypes.STRING(8), allowNull: false, validate: { isIn: [['recette', 'depense']] } },
  libelle:     { type: DataTypes.STRING(200), allowNull: false },
  piece:       { type: DataTypes.STRING(40), allowNull: true },
  montant:     { type: DataTypes.DECIMAL(14, 0), allowNull: false },
  documentId:  { type: DataTypes.UUID, allowNull: true },
  ordre:       { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  saisiParNom: { type: DataTypes.STRING(150), allowNull: true },
}, { tableName: 'caisse_folio_lignes', timestamps: true, underscored: true });

CaisseFolio.hasMany(CaisseFolioLigne, { as: 'lignes', foreignKey: 'folioId' });
CaisseFolioLigne.belongsTo(CaisseFolio, { as: 'folio', foreignKey: 'folioId' });
