'use strict';

// Heure d'arrêt de la caisse (22/12/2026). Après l'arrêt, la pharmacie de nuit
// encaisse encore (cautions, restes à payer) : ces règlements restent datés du
// jour dans Sage, puis sont redatés au lendemain. Le folio ne compte donc que les
// règlements du jour saisis AVANT l'arrêt ; ceux d'après sont gardés pour contrôle.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('caisse_folios');
    if (!cols.arret_at) await queryInterface.addColumn('caisse_folios', 'arret_at', { type: Sequelize.DATE, allowNull: true });
    if (!cols.sage_apres_arret) await queryInterface.addColumn('caisse_folios', 'sage_apres_arret', { type: Sequelize.JSONB, allowNull: true });
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('caisse_folios');
    if (cols.arret_at) await queryInterface.removeColumn('caisse_folios', 'arret_at');
    if (cols.sage_apres_arret) await queryInterface.removeColumn('caisse_folios', 'sage_apres_arret');
  },
};
