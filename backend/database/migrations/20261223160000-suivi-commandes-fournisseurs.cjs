'use strict';

// Suivi des commandes fournisseurs (23/12/2026) — repris du classeur Excel du
// service Informatique (Suivi_commandes_fournisseurs_v2.xlsx) :
//  - une commande (bon de commande interne) appartient à UN service : seuls les
//    membres de ce service la voient ;
//  - articles, réceptions (partielles, article par article), factures, avances
//    de caisse, historique ;
//  - fournisseurs communs à tout l'établissement (compte Sage pour plus tard) ;
//  - accès : service entier (cf_acces_services) ou poste « suivi_commandes ».
const HSJM_TENANT_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const { UUID, UUIDV4, STRING, TEXT, DATEONLY, DATE, INTEGER, DECIMAL, BOOLEAN, JSONB } = Sequelize;
    const id = { type: UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') };
    const tenant = { type: UUID, allowNull: false, references: { model: 'tenants', key: 'id' }, onDelete: 'CASCADE' };
    const horodatage = {
      created_at: { type: DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      updated_at: { type: DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
    };
    const commande = { type: UUID, allowNull: false, references: { model: 'cf_commandes', key: 'id' }, onDelete: 'CASCADE' };
    const montant = { type: DECIMAL(16, 2), allowNull: true };
    const user = { type: UUID, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' };
    const tables = await queryInterface.showAllTables();
    const existe = (t) => tables.includes(t);

    if (!existe('cf_fournisseurs')) {
      await queryInterface.createTable('cf_fournisseurs', {
        id, tenant_id: tenant,
        nom: { type: STRING(150), allowNull: false },
        contact: STRING(120), telephone: STRING(60), email: STRING(150),
        delai_moyen: INTEGER, notes: TEXT,
        sage_ct_num: STRING(20),
        actif: { type: BOOLEAN, allowNull: false, defaultValue: true },
        ...horodatage,
      });
      await queryInterface.addIndex('cf_fournisseurs', ['tenant_id', 'nom'], { name: 'cf_fournisseurs_tenant_nom' });
    }

    if (!existe('cf_acces_services')) {
      await queryInterface.createTable('cf_acces_services', {
        id, tenant_id: tenant,
        service_id: { type: UUID, allowNull: false, references: { model: 'services', key: 'id' }, onDelete: 'CASCADE' },
        tva_defaut: { type: DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        active_par: user,
        ...horodatage,
      });
      await queryInterface.addIndex('cf_acces_services', ['service_id'], { unique: true, name: 'cf_acces_services_service' });
    }

    if (!existe('cf_commandes')) {
      await queryInterface.createTable('cf_commandes', {
        id, tenant_id: tenant,
        service_id: { type: UUID, allowNull: false, references: { model: 'services', key: 'id' }, onDelete: 'CASCADE' },
        numero: { type: STRING(40), allowNull: false },
        ref_proforma: STRING(80),
        date_commande: DATEONLY,
        fournisseur_id: { type: UUID, allowNull: true, references: { model: 'cf_fournisseurs', key: 'id' }, onDelete: 'SET NULL' },
        categorie: STRING(60),
        objet: TEXT,
        tva_pct: { type: DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        mode_livraison: STRING(60),
        date_prevue: DATEONLY,
        statut: { type: STRING(40), allowNull: false, defaultValue: 'À commander' },
        priorite: { type: STRING(20), allowNull: false, defaultValue: 'Normale' },
        commentaires: TEXT,
        version: { type: INTEGER, allowNull: false, defaultValue: 1 },
        created_by: user, updated_by: user,
        ...horodatage,
      });
      await queryInterface.addIndex('cf_commandes', ['service_id', 'numero'], { unique: true, name: 'cf_commandes_service_numero' });
      await queryInterface.addIndex('cf_commandes', ['service_id', 'date_commande'], { name: 'cf_commandes_service_date' });
    }

    if (!existe('cf_lignes')) {
      await queryInterface.createTable('cf_lignes', {
        id, tenant_id: tenant, commande_id: commande,
        numero: { type: INTEGER, allowNull: false },
        designation: { type: TEXT, allowNull: false },
        modele: STRING(150), unite: STRING(30),
        quantite: { type: DECIMAL(14, 3), allowNull: false, defaultValue: 0 },
        prix_unitaire_ht: { type: DECIMAL(16, 2), allowNull: false, defaultValue: 0 },
        commentaires: TEXT,
        ...horodatage,
      });
      await queryInterface.addIndex('cf_lignes', ['commande_id', 'numero'], { name: 'cf_lignes_commande' });
    }

    if (!existe('cf_receptions')) {
      await queryInterface.createTable('cf_receptions', {
        id, tenant_id: tenant, commande_id: commande,
        ligne_id: { type: UUID, allowNull: true, references: { model: 'cf_lignes', key: 'id' }, onDelete: 'CASCADE' },
        numero_bl: STRING(80),
        date_reception: DATEONLY,
        quantite: { type: DECIMAL(14, 3), allowNull: false, defaultValue: 0 },
        conformite: STRING(40),
        receptionne_par: STRING(120),
        precisions: TEXT,
        ...horodatage,
      });
      await queryInterface.addIndex('cf_receptions', ['commande_id'], { name: 'cf_receptions_commande' });
    }

    if (!existe('cf_factures')) {
      await queryInterface.createTable('cf_factures', {
        id, tenant_id: tenant, commande_id: commande,
        numero: STRING(80),
        date_facture: DATEONLY,
        montant_ttc: montant,
        date_echeance: DATEONLY,
        montant_paye: montant,
        retenue: montant, // retenue à la source (IR 5,5 %…) : ni payée ni due
        date_paiement: DATEONLY,
        mode_paiement: STRING(40),
        ref_paiement: STRING(120),
        commentaires: TEXT,
        ...horodatage,
      });
      await queryInterface.addIndex('cf_factures', ['commande_id'], { name: 'cf_factures_commande' });
    }

    if (!existe('cf_caisse')) {
      await queryInterface.createTable('cf_caisse', {
        id, tenant_id: tenant, commande_id: commande,
        numero_pc: STRING(60),
        date_remise: DATEONLY,
        beneficiaire: STRING(150),
        montant_avance: montant,
        montant_justifie: montant,
        date_restitution: DATEONLY,
        montant_rendu: montant,
        justificatif: STRING(150),
        commentaires: TEXT,
        ...horodatage,
      });
      await queryInterface.addIndex('cf_caisse', ['commande_id'], { name: 'cf_caisse_commande' });
    }

    if (!existe('cf_historique')) {
      await queryInterface.createTable('cf_historique', {
        id, tenant_id: tenant, commande_id: commande,
        user_id: user,
        user_name: STRING(150),
        action: { type: STRING(200), allowNull: false },
        details: JSONB,
        created_at: { type: DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      });
      await queryInterface.addIndex('cf_historique', ['commande_id', 'created_at'], { name: 'cf_historique_commande' });
    }

    // Postes : accès individuel, et lecture de tous les services (Direction, comptable…)
    await queryInterface.sequelize.query(`
      INSERT INTO postes (id, code, label, description, tenant_id, created_at, updated_at)
      SELECT gen_random_uuid(), v.code, v.label, v.description, t.id, NOW(), NOW()
      FROM tenants t, (VALUES
        ('suivi_commandes', 'Suivi des commandes fournisseurs',
         'Suivi des commandes de son service : commandes, articles, réceptions, factures, caisse (comme les membres d''un service activé)'),
        ('suivi_commandes_lecture', 'Suivi des commandes (lecture, tous services)',
         'Consultation, sans modification, du suivi des commandes de tous les services')
      ) AS v(code, label, description)
      WHERE t.id = :id AND NOT EXISTS (SELECT 1 FROM postes p WHERE p.code = v.code)`,
    { replacements: { id: HSJM_TENANT_ID } });
    void UUIDV4; void JSONB;
  },

  down: async (queryInterface) => {
    for (const t of ['cf_historique', 'cf_caisse', 'cf_factures', 'cf_receptions', 'cf_lignes', 'cf_commandes', 'cf_acces_services', 'cf_fournisseurs']) {
      await queryInterface.dropTable(t).catch(() => {});
    }
    await queryInterface.sequelize.query(`DELETE FROM user_postes WHERE poste_id IN (SELECT id FROM postes WHERE code IN ('suivi_commandes', 'suivi_commandes_lecture'))`);
    await queryInterface.bulkDelete('postes', { code: ['suivi_commandes', 'suivi_commandes_lecture'] });
  },
};
