'use strict';

const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

// Brouillard de caisse (15/12/2026) : remplace le classeur Excel mensuel
// « BROUILLARD DE CAISSE » (un onglet par jour + récapitulatif « C »).
// Un mois = une ligne de brouillard_caisse_mois ; les opérations du jour sont
// dans brouillard_caisse_lignes (recette du jour lue dans Sage, dépenses saisies
// ou reprises des pièces de caisse de la GED, lignes importées d'Excel).
// Le mois clôturé part en signature au Directeur (avec les folios journaliers signés, 20261215110000).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await queryInterface.showAllTables();
    if (!tables.includes('brouillard_caisse_mois')) {
      await queryInterface.createTable('brouillard_caisse_mois', {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
        tenant_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'tenants', key: 'id' }, onDelete: 'CASCADE' },
        annee: { type: Sequelize.INTEGER, allowNull: false },
        mois: { type: Sequelize.INTEGER, allowNull: false },                          // 1-12
        solde_ouverture: { type: Sequelize.DECIMAL(14, 0), allowNull: false, defaultValue: 0 },
        caissier_nom: { type: Sequelize.STRING(150), allowNull: true },
        statut: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'ouvert' }, // ouvert | cloture
        document_id: { type: Sequelize.UUID, allowNull: true },                      // brouillard envoyé en signature
        sage_lu_at: { type: Sequelize.DATE, allowNull: true },
        importe_de: { type: Sequelize.STRING(200), allowNull: true },                  // nom du fichier Excel repris
        cloture_at: { type: Sequelize.DATE, allowNull: true },
        cloture_par_nom: { type: Sequelize.STRING(150), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('brouillard_caisse_mois', ['tenant_id', 'annee', 'mois'], { unique: true });
    }
    if (!tables.includes('brouillard_caisse_lignes')) {
      await queryInterface.createTable('brouillard_caisse_lignes', {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
        tenant_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'tenants', key: 'id' }, onDelete: 'CASCADE' },
        mois_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'brouillard_caisse_mois', key: 'id' }, onDelete: 'CASCADE' },
        date: { type: Sequelize.DATEONLY, allowNull: false },
        type: { type: Sequelize.STRING(8), allowNull: false },                        // recette | depense
        origine: { type: Sequelize.STRING(8), allowNull: false, defaultValue: 'manuel' }, // sage | manuel | pc | import
        libelle: { type: Sequelize.STRING(200), allowNull: false },
        piece: { type: Sequelize.STRING(40), allowNull: true },                       // N° de pièce
        code_compta: { type: Sequelize.STRING(20), allowNull: true },
        montant: { type: Sequelize.DECIMAL(14, 0), allowNull: false },
        document_id: { type: Sequelize.UUID, allowNull: true },                       // pièce de caisse de la GED reprise
        ordre: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        saisi_par_nom: { type: Sequelize.STRING(150), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('brouillard_caisse_lignes', ['mois_id', 'date']);
      await queryInterface.addIndex('brouillard_caisse_lignes', ['tenant_id', 'document_id']);
    }
    // Poste « Brouillard de caisse » : tenue du brouillard (la caissière)
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), 'brouillard_caisse', 'Brouillard de caisse',
             'Voir et utiliser le brouillard de caisse mensuel (recettes lues dans Sage, dépenses du jour, import Excel, envoi en signature au Directeur avec les folios signés)',
             t.id, NOW(), NOW()
      FROM tenants t WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes WHERE code = 'brouillard_caisse')`,
    { replacements: { id: HSJM_TENANT_ID } });
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code = 'brouillard_caisse')`);
    await queryInterface.bulkDelete('postes', { code: 'brouillard_caisse' });
    await queryInterface.dropTable('brouillard_caisse_lignes');
    await queryInterface.dropTable('brouillard_caisse_mois');
  },
};
