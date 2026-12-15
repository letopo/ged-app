'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// Folio de caisse journalier (15/12/2026) : la caissière prépare chaque jour son
// folio (recettes par rubrique lues dans Sage Gescom, journaux CAI1 + OM ;
// dépenses et recettes manuelles ; payements OM ; versement net), le DG le signe,
// puis le folio signé alimente le brouillard mensuel de la comptable
// (brouillard_caisse_lignes.folio_id).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await queryInterface.showAllTables();
    if (!tables.includes('caisse_folios')) {
      await queryInterface.createTable('caisse_folios', {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
        tenant_id: { type: Sequelize.UUID, allowNull: false },
        date: { type: Sequelize.DATEONLY, allowNull: false },
        statut: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'ouvert' },       // ouvert | envoye
        rubriques: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },             // [{ code, libelle, montant, n }] lus dans Sage
        om_caution: { type: Sequelize.DECIMAL(14, 0), allowNull: false, defaultValue: 0 },
        om_clients: { type: Sequelize.DECIMAL(14, 0), allowNull: false, defaultValue: 0 },
        om_manuel: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },        // OM saisis à la main (plus repris de Sage)
        om_sage: { type: Sequelize.JSONB, allowNull: true },                                  // { caution, clients } lus dans Sage
        sage_lu_at: { type: Sequelize.DATE, allowNull: true },
        caissier_nom: { type: Sequelize.STRING(150), allowNull: true },
        document_id: { type: Sequelize.UUID, allowNull: true },
        envoye_at: { type: Sequelize.DATE, allowNull: true },
        envoye_par_nom: { type: Sequelize.STRING(150), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('caisse_folios', ['tenant_id', 'date'], { unique: true });
    }
    if (!tables.includes('caisse_folio_lignes')) {
      await queryInterface.createTable('caisse_folio_lignes', {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
        tenant_id: { type: Sequelize.UUID, allowNull: false },
        folio_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'caisse_folios', key: 'id' }, onDelete: 'CASCADE' },
        type: { type: Sequelize.STRING(8), allowNull: false },                                // recette | depense
        libelle: { type: Sequelize.STRING(200), allowNull: false },
        piece: { type: Sequelize.STRING(40), allowNull: true },
        montant: { type: Sequelize.DECIMAL(14, 0), allowNull: false },
        document_id: { type: Sequelize.UUID, allowNull: true },                               // pièce de caisse GED reprise
        ordre: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        saisi_par_nom: { type: Sequelize.STRING(150), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('caisse_folio_lignes', ['folio_id']);
      await queryInterface.addIndex('caisse_folio_lignes', ['tenant_id', 'document_id']);
    }
    const cols = await queryInterface.describeTable('brouillard_caisse_lignes');
    if (!cols.folio_id) {
      await queryInterface.addColumn('brouillard_caisse_lignes', 'folio_id', { type: Sequelize.UUID, allowNull: true });
      await queryInterface.addIndex('brouillard_caisse_lignes', ['folio_id']);
    }
    // Poste « Folio de caisse » : la caissière
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'caisse_folio', 'Folio de caisse',
             'Préparer le folio de caisse du jour (recettes lues dans Sage, dépenses, payements OM) et l''envoyer au DG pour signature',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'caisse_folio')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'caisse_folio')`);
    await queryInterface.bulkDelete('postes', { code: 'caisse_folio' });
    await queryInterface.removeColumn('brouillard_caisse_lignes', 'folio_id');
    await queryInterface.dropTable('caisse_folio_lignes');
    await queryInterface.dropTable('caisse_folios');
  },
};
