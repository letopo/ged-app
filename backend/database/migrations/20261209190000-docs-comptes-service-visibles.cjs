'use strict';

// Anciens documents des comptes de service Biomédical et MG (09/12/2026).
// Jusqu'ici tout passait par le compte qui porte l'adresse du service
// (hsjm.cellulebiomedicale@gmail.com, hsjm.moyengeneraux@gmail.com) ; les autres
// membres du service ne voyaient rien. Décision de l'utilisateur :
//  1. documents ÉMIS par ces comptes → visibles par tout le service
//     (visibility 'service' + service_id), sauf les documents personnels
//     (demandes de permission, de permutation, ordres de mission) ;
//  2. demandes de travaux REÇUES par ces comptes → l'étape du compte devient une
//     étape « service » (pool_service_id, cf. 20261209170000) : visibles par le
//     service, et celles encore en attente peuvent être prises par un autre membre.
// L'Informatique n'est pas concernée. Annulation : restaurer la sauvegarde prise
// au déploiement (down ne fait rien).
const COMPTES = [
  { email: 'hsjm.cellulebiomedicale@gmail.com', service: 'Biomédical' },
  { email: 'hsjm.moyengeneraux@gmail.com', service: 'MG' },
];
const PERSONNELS = ['Demande de permission', 'Demande de permutation', 'Ordre de mission'];

module.exports = {
  up: async (queryInterface) => {
    const sq = queryInterface.sequelize;
    for (const { email, service } of COMPTES) {
      const [[user]] = await sq.query('SELECT id, tenant_id FROM users WHERE email = :email LIMIT 1', { replacements: { email } });
      if (!user) continue;
      const [[svc]] = await sq.query('SELECT id FROM services WHERE name = :service AND tenant_id = :tenant LIMIT 1',
        { replacements: { service, tenant: user.tenant_id } });
      if (!svc) continue;

      const [, emis] = await sq.query(
        `UPDATE documents SET visibility = 'service', service_id = :svc
          WHERE user_id = :user AND category NOT IN (:perso)
            AND (visibility IS DISTINCT FROM 'service' OR service_id IS DISTINCT FROM :svc)`,
        { replacements: { svc: svc.id, user: user.id, perso: PERSONNELS } });

      // L'étape du compte, sauf quand il signe comme Chef de Service d'une DT
      // émise par son propre service (étape 1)
      const [, recus] = await sq.query(
        `UPDATE workflows w SET pool_service_id = :svc
           FROM documents d
          WHERE d.id = w.document_id AND d.category = 'Demande de travaux'
            AND w.validator_id = :user AND w.pool_service_id IS NULL
            AND NOT (w.step = 1 AND d.service_id IS NOT DISTINCT FROM :svc)`,
        { replacements: { svc: svc.id, user: user.id } });

      console.log(`[docs-comptes-service] ${service} : ${emis?.rowCount ?? emis} émis rendus visibles, ${recus?.rowCount ?? recus} étapes DT rattachées au service`);
    }
  },
  down: async () => {},
};
