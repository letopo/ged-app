'use strict';

// Demandes de travaux Biomédical ↔ GMAO (01/01/2027).
// 1) equipements.emplacement : où se trouve l'appareil (salle 2, lit 4…).
// 2) interventions.document_id : demande de travaux d'où vient l'intervention.
//    Une demande donne au plus une intervention par équipement (index unique) ;
//    la fiche de vie garde l'intervention si la demande est supprimée.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const eq = await queryInterface.describeTable('equipements');
    if (!eq.emplacement) {
      await queryInterface.addColumn('equipements', 'emplacement', { type: Sequelize.STRING(150), allowNull: true });
    }
    const iv = await queryInterface.describeTable('interventions');
    if (!iv.document_id) {
      await queryInterface.addColumn('interventions', 'document_id', {
        type: Sequelize.UUID, allowNull: true,
        references: { model: 'documents', key: 'id' }, onDelete: 'SET NULL', onUpdate: 'CASCADE',
      });
      await queryInterface.addIndex('interventions', ['document_id', 'equipement_id'], { unique: true, name: 'interventions_document_equipement' });
    }
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('interventions', 'document_id');
    await queryInterface.removeColumn('equipements', 'emplacement');
  },
};
