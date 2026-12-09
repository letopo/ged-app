'use strict';

// Demandes de travaux adressées à un service (09/12/2026) : l'étape « service »
// (Biomédical, MG, Informatique) arrive à tous les membres actifs du service, et
// le premier qui la prend devient son validateur. pool_service_id garde le
// service visé ; NULL pour une étape d'une personne précise (tout l'existant).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('workflows');
    if (!cols.pool_service_id) {
      await queryInterface.addColumn('workflows', 'pool_service_id', {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'services', key: 'id' }, onDelete: 'SET NULL', onUpdate: 'CASCADE',
      });
      await queryInterface.addIndex('workflows', ['pool_service_id', 'status'], { name: 'workflows_pool_service_status' });
    }
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('workflows');
    if (cols.pool_service_id) {
      await queryInterface.removeIndex('workflows', 'workflows_pool_service_status').catch(() => {});
      await queryInterface.removeColumn('workflows', 'pool_service_id');
    }
  },
};
