'use strict';

// Projet de numérisation (14/12/2026) : ordonnances et bulletins d'examens
// SIGNÉS dans le DME, rangés dans la fiche du patient PHP.
// Méthode 1 : la GED refait le PDF à partir des données du DME (source « ged »).
// Méthode 2 (plus tard) : PDF officiel fourni par le DME (source « dme »), qui
// remplacera le PDF refait sans changer le reste.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const tables = await queryInterface.showAllTables();
    if (tables.includes('php_dme_documents')) return;
    await queryInterface.createTable('php_dme_documents', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      tenant_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'tenants', key: 'id' }, onDelete: 'CASCADE' },
      patient_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'php_patients', key: 'id' }, onDelete: 'CASCADE' },
      dme_patient_id: { type: Sequelize.INTEGER, allowNull: false },
      type: { type: Sequelize.STRING(12), allowNull: false },                 // ordonnance | bulletin
      dme_id: { type: Sequelize.INTEGER, allowNull: false },                  // ordonnances_pharmacie.id | bulletins_examens.id
      titre: { type: Sequelize.STRING(200), allowNull: false },
      sous_type: { type: Sequelize.STRING(40), allowNull: true },             // NORMALE / PAR_ORDRE / laboratoire / imagerie
      date_document: { type: Sequelize.STRING(19), allowNull: true },         // heure locale du DME « AAAA-MM-JJ HH:MM:SS »
      signe_le: { type: Sequelize.STRING(19), allowNull: true },
      signataire: { type: Sequelize.STRING(150), allowNull: true },
      signature_hash: { type: Sequelize.STRING(128), allowNull: true },
      etat: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'valide' }, // valide | annule (annulé ensuite dans le DME)
      source: { type: Sequelize.STRING(5), allowNull: false, defaultValue: 'ged' },   // ged (refait) | dme (PDF officiel)
      file_path: { type: Sequelize.STRING(300), allowNull: false },
      file_size: { type: Sequelize.INTEGER, allowNull: true },
      sha256: { type: Sequelize.STRING(64), allowNull: true },
      empreinte_donnees: { type: Sequelize.STRING(64), allowNull: true },     // pour refaire le PDF si les données signées changent
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('php_dme_documents', ['tenant_id', 'type', 'dme_id'], { unique: true });
    await queryInterface.addIndex('php_dme_documents', ['patient_id', 'date_document']);
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('php_dme_documents');
  },
};
