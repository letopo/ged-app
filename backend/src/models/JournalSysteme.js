// backend/src/models/JournalSysteme.js — avertissements et erreurs du serveur
// (déjà masqués), pour la page « Journal système » du super-admin.
// Pas de tenantId : ce sont des erreurs de la plateforme.
import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const JournalSysteme = sequelize.define('JournalSysteme', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  niveau: { type: DataTypes.STRING(10), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: false },
  signature: { type: DataTypes.STRING(64), allowNull: false },
  occurrences: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  dernierAt: { type: DataTypes.DATE, allowNull: false, field: 'dernier_at' },
}, {
  tableName: 'journal_systeme',
  timestamps: true,
  updatedAt: false,
  underscored: true,
});

export default JournalSysteme;
