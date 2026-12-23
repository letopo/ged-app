'use strict';

// Demandes adressées à un service (Biomédical, MG, Informatique) — 23/12/2026.
// pris_en_charge_at : moment où un membre du service a pris la demande. Tant
// qu'il est NULL, la demande est « à prendre » pour tout le service (même pour
// le membre proposé par défaut) ; ensuite les collègues voient « en cours chez
// X » et ne peuvent la reprendre que si X est absent ou en permission.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('workflows');
    if (!cols.pris_en_charge_at) {
      await queryInterface.addColumn('workflows', 'pris_en_charge_at', { type: Sequelize.DATE, allowNull: true });
    }
    // Demandes déjà prises avec « Je la prends » : date de la prise.
    await queryInterface.sequelize.query(`
      UPDATE workflows w SET pris_en_charge_at = a.prise
      FROM (SELECT resource_id, MAX(created_at) AS prise FROM audit_logs
            WHERE action = 'PRISE_EN_CHARGE' AND resource = 'workflow' GROUP BY resource_id) a
      WHERE w.pool_service_id IS NOT NULL AND w.pris_en_charge_at IS NULL AND a.resource_id = w.id::text
    `);
    // Demandes déjà mises en pause (fiche de suivi / demande de besoin en cours) :
    // quelqu'un s'en occupe déjà, c'est son validateur actuel.
    await queryInterface.sequelize.query(`
      UPDATE workflows SET pris_en_charge_at = updated_at
      WHERE pool_service_id IS NOT NULL AND pris_en_charge_at IS NULL AND status = 'en_pause'
    `);
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('workflows');
    if (cols.pris_en_charge_at) await queryInterface.removeColumn('workflows', 'pris_en_charge_at');
  },
};
