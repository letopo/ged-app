'use strict';

// Module RH, étape 3 (24/12/2026) : absences et congés.
//  - employee_absences : le registre tenu par le RH (congé annuel, maladie,
//    maternité, formation…). Les permissions signées dans la GED n'y sont pas
//    recopiées : elles sont lues dans les documents.
//  - rh_parametres : réglages RH de l'établissement (règles de calcul des congés).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await queryInterface.showAllTables();
    if (!tables.includes('employee_absences')) {
      await queryInterface.createTable('employee_absences', {
        id: { type: Sequelize.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
        tenant_id: { type: Sequelize.UUID, allowNull: false },
        employee_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'employees', key: 'id' }, onDelete: 'CASCADE' },
        type: { type: Sequelize.STRING(40), allowNull: false },
        date_debut: { type: Sequelize.DATEONLY, allowNull: false },
        date_fin: { type: Sequelize.DATEONLY, allowNull: false },
        jours: { type: Sequelize.DECIMAL(5, 1), allowNull: false },
        // Déduit du droit au congé annuel de l'exercice
        decompte: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        exercice: { type: Sequelize.INTEGER, allowNull: true },
        note: { type: Sequelize.STRING(500), allowNull: true },
        created_by: { type: Sequelize.UUID, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      });
      await queryInterface.addIndex('employee_absences', ['tenant_id', 'date_debut']);
      await queryInterface.addIndex('employee_absences', ['employee_id']);
    }
    if (!tables.includes('rh_parametres')) {
      await queryInterface.createTable('rh_parametres', {
        tenant_id: { type: Sequelize.UUID, primaryKey: true },
        conges: { type: Sequelize.JSONB, allowNull: true },
        updated_by: { type: Sequelize.UUID, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      });
    }
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('rh_parametres');
    await queryInterface.dropTable('employee_absences');
  },
};
