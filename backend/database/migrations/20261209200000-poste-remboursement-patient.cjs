'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// « Demandes de remboursement » (09/12/2026) : poste des secrétaires qui envoient
// à la comptable les remboursements dus aux patients (factures négatives de Sage).
// À attribuer dans Administration › Postes & Fonctions.
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'remboursement_patient', 'Demandes de remboursement',
             'Secrétaires : choisir la facture négative d’un patient dans Sage et envoyer la demande de remboursement à la comptable',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'remboursement_patient')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'remboursement_patient')`);
    await queryInterface.bulkDelete('postes', { code: 'remboursement_patient' });
  },
};
