'use strict';

// Suivi des commandes fournisseurs, étape 3 (23/12/2026) : résultat de la
// vérification d'une facture dans la comptabilité Sage (lecture seule).
//  - sage_statut : « Payée », « Payée (à confirmer) », « Paiement non retrouvé »,
//    « Facture non retrouvée » ;
//  - sage_details : écritures retrouvées (facture, paiements), pour l'affichage.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('cf_factures');
    const add = async (nom, def) => { if (!cols[nom]) await queryInterface.addColumn('cf_factures', nom, def); };
    await add('sage_statut', { type: Sequelize.STRING(40), allowNull: true });
    await add('sage_verifie_le', { type: Sequelize.DATE, allowNull: true });
    await add('sage_details', { type: Sequelize.JSONB, allowNull: true });
  },
  down: async (queryInterface) => {
    for (const c of ['sage_statut', 'sage_verifie_le', 'sage_details']) await queryInterface.removeColumn('cf_factures', c);
  },
};
