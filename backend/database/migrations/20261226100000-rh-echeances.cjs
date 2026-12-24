'use strict';

// Module RH, étape 4 (24/12/2026) : contrats et échéances.
// rh_parametres.echeances : réglages (périodicité de la visite médicale, âge de
// la retraite, fenêtre d'alerte, récapitulatif hebdomadaire) ;
// rh_parametres.recap_le : date du dernier récapitulatif envoyé au RH.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('rh_parametres');
    if (!cols.echeances) await queryInterface.addColumn('rh_parametres', 'echeances', { type: Sequelize.JSONB, allowNull: true });
    if (!cols.recap_le) await queryInterface.addColumn('rh_parametres', 'recap_le', { type: Sequelize.DATEONLY, allowNull: true });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('rh_parametres', 'recap_le');
    await queryInterface.removeColumn('rh_parametres', 'echeances');
  },
};
