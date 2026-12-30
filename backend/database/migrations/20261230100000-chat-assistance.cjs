'use strict';

// Discussion (30/12/2026) : conversation « Assistance » avec l'IA de l'hôpital.
//  - chat_conversations.is_assistant : une seule par personne (created_by) ;
//  - chat_messages.is_assistant : réponse de l'IA (sans auteur).
// Tables créées au démarrage du serveur sur une installation neuve (server.js
// ajoute aussi les colonnes).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      DO $$ BEGIN
        IF to_regclass('public.chat_messages') IS NOT NULL THEN
          ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS is_assistant BOOLEAN NOT NULL DEFAULT false;
          ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS is_assistant BOOLEAN NOT NULL DEFAULT false;
          CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_conv_assistant ON chat_conversations(tenant_id, created_by) WHERE is_assistant;
        END IF;
      END $$;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      DROP INDEX IF EXISTS idx_chat_conv_assistant;
      ALTER TABLE IF EXISTS chat_messages DROP COLUMN IF EXISTS is_assistant;
      ALTER TABLE IF EXISTS chat_conversations DROP COLUMN IF EXISTS is_assistant;
    `);
  },
};
