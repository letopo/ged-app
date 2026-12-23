'use strict';

// Journal système (23/12/2026) : avertissements et erreurs du serveur, déjà
// masqués (utils/journal.js), consultables par le super-admin dans la GED au
// lieu de `docker logs`. Un même message répété dans l'heure = une ligne avec
// un compteur. Conservation 90 jours (purge quotidienne).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await queryInterface.showAllTables();
    if (tables.includes('journal_systeme')) return;
    await queryInterface.createTable('journal_systeme', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
      niveau: { type: Sequelize.STRING(10), allowNull: false },
      message: { type: Sequelize.TEXT, allowNull: false },
      signature: { type: Sequelize.STRING(64), allowNull: false },
      occurrences: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      dernier_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    });
    await queryInterface.addIndex('journal_systeme', ['created_at']);
    await queryInterface.addIndex('journal_systeme', ['signature', 'dernier_at']);
    await queryInterface.addIndex('audit_logs', ['action', 'created_at'], { name: 'audit_logs_action_created_at' });
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('audit_logs', 'audit_logs_action_created_at').catch(() => {});
    await queryInterface.dropTable('journal_systeme');
  },
};
