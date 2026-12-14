// backend/src/models/PhpDmeDocument.js — ordonnances et bulletins d'examens
// signés dans le DME, rangés dans la fiche du patient PHP
// (migration 20261214100000 ; logique : utils/dmeDocuments.js).
import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const PhpDmeDocument = sequelize.define('PhpDmeDocument', {
  id:               { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  tenantId:         { type: DataTypes.UUID, allowNull: false },
  patientId:        { type: DataTypes.UUID, allowNull: false },
  dmePatientId:     { type: DataTypes.INTEGER, allowNull: false },
  type:             { type: DataTypes.STRING(12), allowNull: false, validate: { isIn: [['ordonnance', 'bulletin']] } },
  dmeId:            { type: DataTypes.INTEGER, allowNull: false },
  titre:            { type: DataTypes.STRING(200), allowNull: false },
  sousType:         { type: DataTypes.STRING(40), allowNull: true },
  dateDocument:     { type: DataTypes.STRING(19), allowNull: true },
  signeLe:          { type: DataTypes.STRING(19), allowNull: true },
  signataire:       { type: DataTypes.STRING(150), allowNull: true },
  signatureHash:    { type: DataTypes.STRING(128), allowNull: true },
  etat:             { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'valide', validate: { isIn: [['valide', 'annule']] } },
  source:           { type: DataTypes.STRING(5), allowNull: false, defaultValue: 'ged', validate: { isIn: [['ged', 'dme']] } },
  filePath:         { type: DataTypes.STRING(300), allowNull: false },
  fileSize:         { type: DataTypes.INTEGER, allowNull: true },
  sha256:           { type: DataTypes.STRING(64), allowNull: true },
  empreinteDonnees: { type: DataTypes.STRING(64), allowNull: true },
}, {
  tableName: 'php_dme_documents',
  timestamps: true,
  underscored: true,
});

export default PhpDmeDocument;
