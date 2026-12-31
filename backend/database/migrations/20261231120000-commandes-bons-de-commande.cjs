'use strict';

// Suivi des commandes (31/12/2026).
// 1) cf_commandes.bon_commande_id : bon de commande de la GED dont la commande a
//    été reprise. Unique : un bon signé ne crée jamais deux commandes.
// 2) Le module « commandes » (créé le 23/12, après la migration des modules)
//    dépendait encore de la licence : à son échéance (31/12/2026), le menu a
//    disparu pour tout le monde. Les établissements qui avaient reçu les autres
//    modules hors licence le reçoivent aussi ; un réglage déjà fait est respecté.
const { randomUUID } = require('crypto');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('cf_commandes');
    if (!cols.bon_commande_id) {
      await queryInterface.addColumn('cf_commandes', 'bon_commande_id', { type: Sequelize.UUID, allowNull: true });
      await queryInterface.addIndex('cf_commandes', ['bon_commande_id'], { unique: true, name: 'cf_commandes_bon_commande' });
    }
    const [tenants] = await queryInterface.sequelize.query(
      "SELECT tenant_id FROM tenant_modules WHERE module_key = 'achats' AND granted = true",
    );
    for (const t of tenants) {
      await queryInterface.sequelize.query(
        `INSERT INTO tenant_modules (id, tenant_id, module_key, enabled, granted, created_at, updated_at)
         VALUES (:id, :tenantId, 'commandes', true, true, NOW(), NOW())
         ON CONFLICT (tenant_id, module_key) DO NOTHING`,
        { replacements: { id: randomUUID(), tenantId: t.tenant_id } },
      );
    }
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('cf_commandes', 'bon_commande_id');
  },
};
