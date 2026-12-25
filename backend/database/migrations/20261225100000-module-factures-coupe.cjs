'use strict';

// Finances › Factures (dossiers de classement, /invoices) devient un module
// activable (`factures`, cf. src/config/modules.js) et il est COUPÉ pour les
// établissements existants (décision du 25/12/2026 : le module ne sert pas).
// Rien n'est supprimé : dossiers et documents restent en base, les documents
// restent dans Archives. Pour le rallumer : Paramètres › Modules (superadmin).
// `granted` = accordé même hors licence, pour que le rallumage reste possible.
const { randomUUID } = require('crypto');

module.exports = {
  up: async (queryInterface) => {
    const tables = await queryInterface.showAllTables();
    if (!tables.includes('tenant_modules')) return;
    const [tenants] = await queryInterface.sequelize.query('SELECT id FROM tenants');
    for (const t of tenants) {
      await queryInterface.sequelize.query(
        `INSERT INTO tenant_modules (id, tenant_id, module_key, enabled, granted, created_at, updated_at)
         VALUES (:id, :tenantId, 'factures', false, true, NOW(), NOW())
         ON CONFLICT (tenant_id, module_key) DO UPDATE SET enabled = false, granted = true, updated_at = NOW()`,
        { replacements: { id: randomUUID(), tenantId: t.id } },
      );
    }
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query("DELETE FROM tenant_modules WHERE module_key = 'factures'");
  },
};
