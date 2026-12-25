'use strict';

// Brouillard de caisse journalier (24/12/2026). La comptable tenait chaque jour,
// sous Excel, deux feuilles signées par le DG : « BROUILLARD DE CAISSE » et
// « PAYEMENT OM ». La GED les tient maintenant :
//  - brouillard_caisse_lignes.journal : 'caisse' (brouillard) ou 'om' (payement OM) ;
//  - brouillard_caisse_mois.solde_ouverture_om : report OM au 1er du mois ;
//  - brouillard_caisse_jours : un jour d'un journal (folio du jour repris, PDF
//    envoyé en signature au DG).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const lignes = await queryInterface.describeTable('brouillard_caisse_lignes');
    if (!lignes.journal) await queryInterface.addColumn('brouillard_caisse_lignes', 'journal', { type: Sequelize.STRING(6), allowNull: false, defaultValue: 'caisse' });
    const mois = await queryInterface.describeTable('brouillard_caisse_mois');
    if (!mois.solde_ouverture_om) await queryInterface.addColumn('brouillard_caisse_mois', 'solde_ouverture_om', { type: Sequelize.DECIMAL(14, 0), allowNull: false, defaultValue: 0 });

    const tables = await queryInterface.showAllTables();
    if (!tables.includes('brouillard_caisse_jours')) {
      await queryInterface.createTable('brouillard_caisse_jours', {
        id: { type: Sequelize.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
        tenant_id: { type: Sequelize.UUID, allowNull: false },
        mois_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'brouillard_caisse_mois', key: 'id' }, onDelete: 'CASCADE' },
        date: { type: Sequelize.DATEONLY, allowNull: false },
        journal: { type: Sequelize.STRING(6), allowNull: false },
        folio_id: { type: Sequelize.UUID, allowNull: true }, // folio de la caissière déjà repris ce jour-là
        document_id: { type: Sequelize.UUID, allowNull: true }, // PDF du jour envoyé au DG
        envoye_at: { type: Sequelize.DATE, allowNull: true },
        envoye_par_nom: { type: Sequelize.STRING(150), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      });
      await queryInterface.addIndex('brouillard_caisse_jours', ['mois_id', 'date', 'journal'], { unique: true, name: 'brouillard_caisse_jours_unique' });
    }
    await queryInterface.sequelize.query('CREATE INDEX IF NOT EXISTS brouillard_caisse_lignes_mois_journal ON brouillard_caisse_lignes (mois_id, journal, date)');
  },
  down: async (queryInterface) => {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS brouillard_caisse_lignes_mois_journal');
    await queryInterface.dropTable('brouillard_caisse_jours').catch(() => {});
    const lignes = await queryInterface.describeTable('brouillard_caisse_lignes');
    if (lignes.journal) await queryInterface.removeColumn('brouillard_caisse_lignes', 'journal');
    const mois = await queryInterface.describeTable('brouillard_caisse_mois');
    if (mois.solde_ouverture_om) await queryInterface.removeColumn('brouillard_caisse_mois', 'solde_ouverture_om');
  },
};
