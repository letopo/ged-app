'use strict';

// Relevé de caisse (22/12/2026) : récapitulatif des rubriques du folio (haut du
// folio + TOTAL), envoyé au DG en même temps que le folio, dans un document à part.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('caisse_folios');
    if (!cols.releve_document_id) {
      await queryInterface.addColumn('caisse_folios', 'releve_document_id', { type: Sequelize.UUID, allowNull: true });
    }
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('caisse_folios');
    if (cols.releve_document_id) await queryInterface.removeColumn('caisse_folios', 'releve_document_id');
  },
};
