'use strict';

// Discussion (26/12/2026) : une demande de travaux créée depuis une conversation
// s'affiche en carte de suivi (état en direct) : chat_messages.carte = 'dt'.
// Table créée au démarrage du serveur sur une installation neuve (server.js
// ajoute aussi la colonne).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      DO $$ BEGIN
        IF to_regclass('public.chat_messages') IS NOT NULL THEN
          ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS carte VARCHAR(20);
          CREATE INDEX IF NOT EXISTS idx_chat_messages_carte_doc ON chat_messages(attachment_document_id) WHERE carte IS NOT NULL;
        END IF;
      END $$;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS idx_chat_messages_carte_doc; ALTER TABLE IF EXISTS chat_messages DROP COLUMN IF EXISTS carte;');
  },
};
