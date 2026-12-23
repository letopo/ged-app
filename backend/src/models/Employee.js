// src/models/Employee.js

import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Employee = sequelize.define('Employee', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  firstName: {
    type: DataTypes.STRING,
    allowNull: false
  },
  lastName: {
    type: DataTypes.STRING,
    allowNull: false
  },
  birthDate: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  birthPlace: {
    type: DataTypes.STRING,
    allowNull: false
  },
  gender: {
    type: DataTypes.ENUM('M', 'F'),
    allowNull: false
  },
  childrenCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  matricule: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  maritalStatus: {
    type: DataTypes.ENUM('Célibataire', 'Marié(e)', 'Divorcé(e)', 'Veuf(ve)'),
    allowNull: false
  },
  serviceId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'services',
      key: 'id'
    }
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true
  },
  // Lien vers le compte de connexion correspondant (si l'employé en a un),
  // pour fusionner les listes Employee + User (ex: sélection missionnaire sur un OM)
  // sans doublons. Rapproché initialement par nom/prénom, à tenir à jour ensuite.
  userId: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'user_id',
  },
  // Catégorie/grade du personnel — détermine le taux d'indemnité de mission (repas).
  categorie: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  // Dossier du personnel (module RH, étape 2, 24/12/2026) : voir utils/dossierPersonnel.js
  nationalite: { type: DataTypes.STRING, allowNull: true },
  telephone: { type: DataTypes.STRING, allowNull: true },
  telephone2: { type: DataTypes.STRING, allowNull: true },
  email: { type: DataTypes.STRING, allowNull: true },
  adresse: { type: DataTypes.STRING, allowNull: true },
  cniNumero: { type: DataTypes.STRING, allowNull: true },
  cniExpiration: { type: DataTypes.DATEONLY, allowNull: true },
  urgenceNom: { type: DataTypes.STRING, allowNull: true },
  urgenceLien: { type: DataTypes.STRING, allowNull: true },
  urgenceTelephone: { type: DataTypes.STRING, allowNull: true },
  fonction: { type: DataTypes.STRING, allowNull: true },
  typeAgent: { type: DataTypes.STRING, allowNull: true },
  classement: { type: DataTypes.STRING, allowNull: true },
  responsable: { type: DataTypes.STRING, allowNull: true },
  rythmeTravail: { type: DataTypes.STRING, allowNull: true },
  dateEntree: { type: DataTypes.DATEONLY, allowNull: true },
  diplome: { type: DataTypes.STRING, allowNull: true },
  diplomeAnnee: { type: DataTypes.INTEGER, allowNull: true },
  ecole: { type: DataTypes.STRING, allowNull: true },
  ordreNumero: { type: DataTypes.STRING, allowNull: true },
  contratType: { type: DataTypes.STRING, allowNull: true },
  contratDebut: { type: DataTypes.DATEONLY, allowNull: true },
  contratFin: { type: DataTypes.DATEONLY, allowNull: true },
  periodeEssaiFin: { type: DataTypes.DATEONLY, allowNull: true },
  tempsTravail: { type: DataTypes.STRING, allowNull: true },
  cnpsNumero: { type: DataTypes.STRING, allowNull: true },
  modePaiement: { type: DataTypes.STRING, allowNull: true },
  banque: { type: DataTypes.STRING, allowNull: true },
  dossier: { type: DataTypes.JSONB, allowNull: true },
  tenantId: {
    type: DataTypes.UUID,
    allowNull: false
  },
}, {
  tableName: 'employees',
  timestamps: true,
  underscored: true,
  indexes: [
    {
      fields: ['matricule']
    },
    {
      fields: ['service_id']
    },
    {
      fields: ['user_id']
    }
  ]
});

// Définition des associations
Employee.associate = function(models) {
  this.belongsTo(models.Service, { foreignKey: 'serviceId', as: 'service' });
  this.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
};

export default Employee;