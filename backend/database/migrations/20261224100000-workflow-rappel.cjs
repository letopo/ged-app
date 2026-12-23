'use strict';

// Espace RH, étape 1 (24/12/2026) : rappels avant expiration des demandes RH.
// workflows.rappel_le = jour du dernier rappel envoyé au validateur, pour
// n'envoyer qu'un rappel par jour et par étape.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('workflows');
    if (!cols.rappel_le) await queryInterface.addColumn('workflows', 'rappel_le', { type: Sequelize.DATEONLY, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('workflows', 'rappel_le');
  },
};
