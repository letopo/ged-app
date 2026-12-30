'use strict';

// Plannings dont le PDF a déjà toutes ses signatures mais restés « En attente » :
// le planning ne suivait pas encore les signatures du document. On les passe à
// « Validé », avec les signataires et les dates du PDF (étape N → validation N).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TEMP TABLE plannings_signes ON COMMIT DROP AS
      SELECT DISTINCT ON (s.id) s.id AS schedule_id, d.id AS document_id
      FROM schedules s
      JOIN documents d ON d.metadata->>'scheduleId' = s.id::text AND d.tenant_id = s.tenant_id
      WHERE s.is_active AND s.status::text LIKE 'pending%' AND d.status::text = 'approved'
        AND NOT EXISTS (SELECT 1 FROM workflows w WHERE w.document_id = d.id AND w.status::text <> 'approved')
        AND (SELECT array_agg(w.step ORDER BY w.step) FROM workflows w WHERE w.document_id = d.id)
          = (SELECT array_agg(v.validation_order ORDER BY v.validation_order) FROM schedule_validations v WHERE v.schedule_id = s.id)
      ORDER BY s.id, d.created_at DESC;

      UPDATE schedule_validations v
      SET status = 'approved', validator_user_id = w.validator_id, validated_at = w.validated_at, updated_at = now()
      FROM plannings_signes p JOIN workflows w ON w.document_id = p.document_id
      WHERE v.schedule_id = p.schedule_id AND w.step = v.validation_order AND v.status::text = 'pending';

      UPDATE schedules s
      SET status = 'approved', published_at = f.validated_at, published_by_user_id = f.validator_id, updated_at = now()
      FROM (
        SELECT DISTINCT ON (p.schedule_id) p.schedule_id, w.validated_at, w.validator_id
        FROM plannings_signes p JOIN workflows w ON w.document_id = p.document_id
        ORDER BY p.schedule_id, w.step DESC
      ) f
      WHERE s.id = f.schedule_id;
    `);
  },
  // Les signatures sont réelles : rien à défaire
  async down() {},
};
