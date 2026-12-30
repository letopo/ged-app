'use strict';

// Nouveau type de planning : rotation du laboratoire, validée par le Coordonnateur des Laboratoires
module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`ALTER TYPE "enum_schedules_schedule_type" ADD VALUE IF NOT EXISTS 'laboratory';`);
    await q(`ALTER TYPE "enum_schedules_status" ADD VALUE IF NOT EXISTS 'pending_lab';`);
    await q(`ALTER TYPE "enum_schedule_validations_validator_role" ADD VALUE IF NOT EXISTS 'lab_coordinator';`);
  },
  // PostgreSQL ne retire pas une valeur d'ENUM sans recréer le type : on les laisse
  async down() {},
};
