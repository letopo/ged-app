'use strict';

// Numéros de documents sans doublon (09/12/2026). Avant, le numéro d'une pièce de
// caisse ou d'un ordre de mission valait « nombre de documents de l'année + 1 »,
// calculé à l'ouverture du formulaire : deux formulaires ouverts en même temps, ou
// une suppression, redonnaient le même numéro (PC-2026-1358 et PC-2026-1095 en
// double en prod). Le compteur est maintenant réservé dans cette table, une ligne
// par tenant, préfixe et année.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await queryInterface.showAllTables();
    if (tables.includes('document_counters')) return;
    await queryInterface.createTable('document_counters', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      tenant_id: { type: Sequelize.UUID, allowNull: false },
      prefix: { type: Sequelize.STRING(10), allowNull: false },
      year: { type: Sequelize.INTEGER, allowNull: false },
      last_value: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('document_counters', ['tenant_id', 'prefix', 'year'], {
      unique: true, name: 'document_counters_tenant_prefix_year',
    });
  },
  down: async (queryInterface) => {
    const tables = await queryInterface.showAllTables();
    if (tables.includes('document_counters')) await queryInterface.dropTable('document_counters');
  },
};
