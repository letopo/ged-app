'use strict';

// Caisse pharmacie (21/12/2026) : les caisses appartiennent au service Pharmacie, pas à la
// caissière qui les a envoyées. Les PDF déjà envoyés en signature (caisse de permanence et
// état de caisse Sage) passent en visibilité « service », rattachés au service Pharmacie.
// down : retour en « personnel » des seuls documents touchés ici (marqués dans metadata).
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      UPDATE documents d
      SET visibility = 'service',
          service_id = s.id,
          metadata = COALESCE(d.metadata, '{}'::jsonb) || '{"visibiliteServiceAuto": true}'::jsonb
      FROM (
        SELECT DISTINCT ON (tenant_id) id, tenant_id
        FROM services
        WHERE name ILIKE 'pharmacie%'
        ORDER BY tenant_id, created_at ASC
      ) s
      WHERE s.tenant_id = d.tenant_id
        AND d.category = 'Caisse pharmacie'
        AND d.metadata->>'sourceType' IN ('caisse_permanence', 'caisse_pharmacie')
        AND (d.visibility IS DISTINCT FROM 'service' OR d.service_id IS NULL)
    `);
  },
  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      UPDATE documents
      SET visibility = 'personal', service_id = NULL, metadata = metadata - 'visibiliteServiceAuto'
      WHERE metadata->>'visibiliteServiceAuto' = 'true'
    `);
  },
};
