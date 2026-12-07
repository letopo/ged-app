'use strict';

// Caisse de permanence (07/12/2026) : quand la caisse est arrêtée avec la DG, la DG
// peut laisser une partie des espèces en caisse (remboursements). Ce reste devient le
// solde d'ouverture de la séance suivante ; reste_dg garde la part du solde
// d'ouverture qui vient de la DG (reportée de séance en séance pendant le cumul du
// week-end, jusqu'au versement à la Caissière).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('caisse_permanence_seances');
    if (!cols.reste_dg) {
      await queryInterface.addColumn('caisse_permanence_seances', 'reste_dg', {
        type: Sequelize.DECIMAL(14, 0), allowNull: false, defaultValue: 0,
      });
    }
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('caisse_permanence_seances');
    if (cols.reste_dg) await queryInterface.removeColumn('caisse_permanence_seances', 'reste_dg');
  },
};
