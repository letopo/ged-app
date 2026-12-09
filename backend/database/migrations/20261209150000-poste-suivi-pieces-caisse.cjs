'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// « Suivi des pièces de caisse » (09/12/2026) : poste dédié, à attribuer dans
// Administration › Postes & Fonctions. Seuls ses titulaires (et le superadmin)
// voient la page, les fiches GED et Sage et le PDF des pièces de caisse.
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'suivi_pieces_caisse', 'Suivi des pièces de caisse',
             'Pièces de caisse de la GED face au journal de caisse de Sage : consultation des fiches et des PDF, rattachement des écritures',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'suivi_pieces_caisse')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'suivi_pieces_caisse')`);
    await queryInterface.bulkDelete('postes', { code: 'suivi_pieces_caisse' });
  },
};
