'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// Module RH, étape 2 (24/12/2026) : le dossier du personnel.
//  - employees : identité complète, poste et carrière, contrat et paie, et
//    `dossier` (JSONB) pour les listes : enfants, formations, parcours,
//    contrats passés, pièces du dossier administratif ;
//  - employee_historique : qui a changé quoi dans une fiche ;
//  - poste « cds » (Coordonnateur des soins) : voit la liste du personnel et
//    le type de chaque agent, sans ouvrir les fiches.
const COLONNES = {
  nationalite: 'STRING', telephone: 'STRING', telephone2: 'STRING', email: 'STRING', adresse: 'STRING',
  cni_numero: 'STRING', cni_expiration: 'DATEONLY',
  urgence_nom: 'STRING', urgence_lien: 'STRING', urgence_telephone: 'STRING',
  fonction: 'STRING', type_agent: 'STRING', classement: 'STRING', responsable: 'STRING', rythme_travail: 'STRING',
  date_entree: 'DATEONLY', diplome: 'STRING', diplome_annee: 'INTEGER', ecole: 'STRING', ordre_numero: 'STRING',
  contrat_type: 'STRING', contrat_debut: 'DATEONLY', contrat_fin: 'DATEONLY', periode_essai_fin: 'DATEONLY', temps_travail: 'STRING',
  cnps_numero: 'STRING', mode_paiement: 'STRING', banque: 'STRING',
  dossier: 'JSONB',
};

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('employees');
    for (const [nom, type] of Object.entries(COLONNES)) {
      if (!cols[nom]) await queryInterface.addColumn('employees', nom, { type: Sequelize[type], allowNull: true });
    }

    const tables = await queryInterface.showAllTables();
    if (!tables.includes('employee_historique')) {
      await queryInterface.createTable('employee_historique', {
        id: { type: Sequelize.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
        tenant_id: { type: Sequelize.UUID, allowNull: false },
        employee_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'employees', key: 'id' }, onDelete: 'CASCADE' },
        user_id: { type: Sequelize.UUID, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
        action: { type: Sequelize.STRING, allowNull: false },
        details: { type: Sequelize.JSONB, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      });
      await queryInterface.addIndex('employee_historique', ['employee_id', 'created_at']);
    }

    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'cds', 'Coordonnateur des soins',
             'Liste du personnel et type de chaque agent (employé, stagiaire, interne…), en lecture',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'cds')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'cds')`);
    await queryInterface.bulkDelete('postes', { code: 'cds' });
    await queryInterface.dropTable('employee_historique');
    for (const nom of Object.keys(COLONNES)) await queryInterface.removeColumn('employees', nom);
  },
};
