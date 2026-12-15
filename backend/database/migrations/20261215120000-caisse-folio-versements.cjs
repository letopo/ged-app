'use strict';

// Folio de caisse (15/12/2026) : versements déduits du versement net, comme les
// payements OM (ex. la pharmacie qui verse sa recette au Directeur le week-end).
// [{ libelle, montant }]
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('caisse_folios');
    if (!cols.versements) {
      await queryInterface.addColumn('caisse_folios', 'versements', { type: Sequelize.JSONB, allowNull: false, defaultValue: [] });
    }
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('caisse_folios');
    if (cols.versements) await queryInterface.removeColumn('caisse_folios', 'versements');
  },
};
