'use strict';

// Caisse de permanence (26/12/2026) : les jours de fête (24/12, 31/12…), la Caissière
// principale est absente même en semaine. La pharmacie peut « garder en caisse » une
// séance clôturée (motif obligatoire) : les espèces passent à la séance suivante sans
// envoi en signature, comme le week-end. Les jours fériés officiels cumulent d'office.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const cols = await queryInterface.describeTable('caisse_permanence_seances');
    if (!cols.garde_en_caisse) {
      await queryInterface.addColumn('caisse_permanence_seances', 'garde_en_caisse', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    }
    if (!cols.motif_garde) {
      await queryInterface.addColumn('caisse_permanence_seances', 'motif_garde', { type: Sequelize.STRING(300), allowNull: true });
    }
  },
  down: async (queryInterface) => {
    const cols = await queryInterface.describeTable('caisse_permanence_seances');
    if (cols.motif_garde) await queryInterface.removeColumn('caisse_permanence_seances', 'motif_garde');
    if (cols.garde_en_caisse) await queryInterface.removeColumn('caisse_permanence_seances', 'garde_en_caisse');
  },
};
