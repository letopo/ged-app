'use strict';

// Suivi des commandes fournisseurs, étape 4 (23/12/2026) : alertes du matin.
// cf_acces_services.alertes = { envoyees: { cle: date }, dernierEnvoi: 'AAAA-MM-JJ' }
// pour ne prévenir qu'une fois de chaque nouvelle alerte.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('cf_acces_services');
    if (!cols.alertes) await queryInterface.addColumn('cf_acces_services', 'alertes', { type: Sequelize.JSONB, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('cf_acces_services', 'alertes');
  },
};
