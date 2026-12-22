'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// « Ventes d'optique » (22/12/2026) : poste dédié, à attribuer dans
// Administration › Postes & Fonctions (service d'optique, facturation…).
// Le DG et le poste « Contrôle Sage » voient la page sans ce poste.
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'ventes_optique', 'Ventes d''optique',
             'État des ventes de lunettes lu dans Sage : facturé et encore en BL, PHP, personnel et autres payeurs, par mois, export Excel',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'ventes_optique')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'ventes_optique')`);
    await queryInterface.bulkDelete('postes', { code: 'ventes_optique' });
  },
};
