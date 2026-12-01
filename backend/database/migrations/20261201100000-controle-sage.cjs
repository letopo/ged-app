'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// « Contrôle Sage » (CCG, Contrôle interne) :
// - poste dédié, à attribuer dans Administration › Postes & Fonctions ;
// - comptes payeurs suivis et leur catégorie (NULL = liste de la CCG, dans le code).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('tenant_settings');
    if (!cols.sage_controle_comptes) {
      await queryInterface.addColumn('tenant_settings', 'sage_controle_comptes', { type: Sequelize.JSONB, allowNull: true });
    }
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'controle_sage', 'Contrôle Sage',
             'Consultation de la Gescom et de la Compta Sage (CCG, Contrôle interne) : clients, assurances, visites systématiques, fournisseurs',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'controle_sage')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('tenant_settings', 'sage_controle_comptes');
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'controle_sage')`);
    await queryInterface.bulkDelete('postes', { code: 'controle_sage' });
  },
};
