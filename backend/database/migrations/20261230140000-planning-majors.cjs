'use strict';

// Nouveau type de planning : programme des majors
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TYPE "enum_schedules_schedule_type" ADD VALUE IF NOT EXISTS 'majors';`);
  },
  // PostgreSQL ne retire pas une valeur d'ENUM sans recréer le type : on la laisse
  async down() {},
};
