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
  type:        { type: DataTypes.STRING(8), allowNull: false, validate: { isIn: [['recette', 'depense']] } },
  origine:     { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'manuel', validate: { isIn: [['sage', 'manuel', 'pc', 'import']] } },
  libelle:     { type: DataTypes.STRING(200), allowNull: false },
  piece:       { type: DataTypes.STRING(40), allowNull: true },
  codeCompta:  { type: DataTypes.STRING(20), allowNull: true },
  montant:     { type: DataTypes.DECIMAL(14, 0), allowNull: false },
  documentId:  { type: DataTypes.UUID, allowNull: true },
  ordre:       { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  saisiParNom: { type: DataTypes.STRING(150), allowNull: true },
}, { tableName: 'brouillard_caisse_lignes', timestamps: true, underscored: true });

BrouillardMois.hasMany(BrouillardLigne, { as: 'lignes', foreignKey: 'moisId' });
BrouillardLigne.belongsTo(BrouillardMois, { as: 'moisRef', foreignKey: 'moisId' });
