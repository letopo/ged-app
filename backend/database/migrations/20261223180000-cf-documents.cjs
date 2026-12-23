'use strict';

// Suivi des commandes fournisseurs, étape 2 (23/12/2026) : documents de la GED
// liés à une commande (proforma, bon de commande, BL, facture, pièce de caisse…).
// Le lien ne donne aucun droit : le document reste lisible seulement par ceux
// qui pouvaient déjà le lire.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const { UUID, STRING, DATE } = Sequelize;
    const tables = await queryInterface.showAllTables();
    if (tables.includes('cf_documents')) return;
    await queryInterface.createTable('cf_documents', {
      id: { type: UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
      tenant_id: { type: UUID, allowNull: false, references: { model: 'tenants', key: 'id' }, onDelete: 'CASCADE' },
      commande_id: { type: UUID, allowNull: false, references: { model: 'cf_commandes', key: 'id' }, onDelete: 'CASCADE' },
      document_id: { type: UUID, allowNull: false, references: { model: 'documents', key: 'id' }, onDelete: 'CASCADE' },
      role: { type: STRING(40), allowNull: false, defaultValue: 'Autre' },
      caisse_id: { type: UUID, allowNull: true, references: { model: 'cf_caisse', key: 'id' }, onDelete: 'SET NULL' },
      ajoute_par: { type: UUID, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      created_at: { type: DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    });
    await queryInterface.addIndex('cf_documents', ['commande_id', 'document_id'], { unique: true, name: 'cf_documents_commande_document' });
    await queryInterface.addIndex('cf_documents', ['document_id'], { name: 'cf_documents_document' });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('cf_documents');
  },
};
