// backend/src/utils/salleControleActivite.js — « Salle de contrôle », étape 2 :
// maintenance (équipements, pièces, demandes de travaux) et achats.
//
// Les règles sont celles des pages concernées, pour afficher les mêmes nombres :
//   - demandes de travaux : dernière étape « service » (utils/dtTableauDeBord.js) ;
//   - pièces de rechange : à commander quand le stock atteint le minimum (GMAO) ;
//   - commandes : réception et retard d'après les quantités (utils/commandesFournisseurs.js).
// Demandes et commandes sont recalculées à la fin de chaque période. L'état des
// équipements et le stock n'ont pas d'historique : seule leur valeur du jour sort.
// Aucun nom de personne ne sort d'ici.
import sequelize from '../config/database.js';
import { PRIORITES } from './dtPriorite.js';

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });
/** Premier et dernier jour d'une période, à Douala (UTC+1). */
export const joursPeriode = (p) => ({
  ja: new Date(p.debut.getTime() + 3600_000).toISOString().slice(0, 10), j: new Date(p.fin.getTime() + 3600_000 - 1).toISOString().slice(0, 10),
});
const enJson = (periodes) => JSON.stringify(periodes.map((p, i) => ({ i, a: p.debut, t: p.fin, ...joursPeriode(p) })));
const P = `p AS MATERIALIZED (
    SELECT (x->>'i')::int AS i, (x->>'a')::timestamptz AS a, (x->>'t')::timestamptz AS t, (x->>'ja')::date AS ja, (x->>'j')::date AS j
      FROM jsonb_array_elements(CAST(:periodes AS jsonb)) x
  )`;
const SEUIL = `(CASE prio ${Object.entries(PRIORITES).map(([k, r]) => `WHEN '${k}' THEN ${Number(r.retardApresJours)}`).join(' ')} ELSE ${Number(PRIORITES.normale.retardApresJours)} END)`;

export async function calculerMaintenance(tenantId, periodes) {
  const t = tenantId;
  const [equipements, pieces, travaux] = await Promise.all([
    q(`SELECT COALESCE(NULLIF(TRIM(service), ''), 'Sans service') AS service, COUNT(*)::int AS total,
              COALESCE(JSON_AGG(JSON_BUILD_OBJECT('nom', nom, 'statut', statut) ORDER BY statut, nom) FILTER (WHERE statut <> 'actif'), '[]') AS arret
         FROM equipements WHERE tenant_id = :t GROUP BY 1 ORDER BY 2 DESC, 1`, { t }),
    q(`SELECT designation AS nom, quantite_stock AS stock, quantite_min AS min, unite FROM gmao_pieces_rechange
        WHERE tenant_id = :t ORDER BY quantite_stock - quantite_min, designation`, { t }),
    q(`WITH ${P}, s AS (
         SELECT w.document_id, w.status, w.pris_en_charge_at, w.created_at, w.step, COALESCE(w.assigned_at, w.created_at) AS deb,
                d.metadata->>'type' AS type, d.metadata->>'priorite' AS prio,
                (w.status = 'expired' AND w.comment LIKE 'Délai%') AS expire,
                CASE WHEN w.status IN ('pending', 'en_pause') THEN 'infinity'::timestamptz
                     WHEN w.status = 'expired' AND w.comment LIKE 'Délai%' THEN COALESCE(w.deadline_at, w.updated_at)
                     ELSE COALESCE(w.validated_at, w.updated_at) END AS fin
           FROM workflows w JOIN documents d ON d.id = w.document_id
          WHERE d.tenant_id = :t AND d.category = 'Demande de travaux' AND w.pool_service_id IS NOT NULL AND w.status <> 'queued'
       ), e AS (
         SELECT DISTINCT ON (p.i, s.document_id) p.i, p.a, p.t, s.*, EXTRACT(EPOCH FROM p.t - s.deb) / 86400 > ${SEUIL} AS vieux
           FROM p JOIN s ON s.deb <= p.t
          ORDER BY p.i, s.document_id, s.created_at DESC, s.step DESC
       )
       SELECT i, COALESCE(type, 'Autre') AS type,
              (COUNT(*) FILTER (WHERE deb >= a))::int AS recues,
              (COUNT(*) FILTER (WHERE status = 'approved' AND fin > a AND fin <= t))::int AS terminees,
              (COUNT(*) FILTER (WHERE expire AND fin > a AND fin <= t))::int AS expirees,
              (COUNT(*) FILTER (WHERE fin > t))::int AS ouvertes,
              (COUNT(*) FILTER (WHERE fin > t AND vieux))::int AS retard,
              (COUNT(*) FILTER (WHERE status = 'en_pause'))::int AS pause,
              (COUNT(*) FILTER (WHERE status = 'pending' AND pris_en_charge_at IS NOT NULL))::int AS prises,
              (COUNT(*) FILTER (WHERE status = 'en_pause' AND vieux))::int AS "pauseRetard"
         FROM e GROUP BY 1, 2 ORDER BY 1, 2`, { t, periodes: enJson(periodes) }),
  ]);
  const derniere = periodes.length - 1;
  return {
    equipements, pieces,
    // « en pause » et « prise » : connus pour aujourd'hui seulement
    travaux: travaux.map(({ pause, prises, pauseRetard, ...r }) => (r.i === derniere ? { ...r, pause, prises, pauseRetard } : r)),
    seuils: Object.fromEntries(Object.entries(PRIORITES).map(([k, r]) => [k, r.retardApresJours])),
  };
}

/** Commandes des 12 mois qui finissent avec la période, plus les anciennes encore en cours. */
export function calculerAchats(tenantId, periodes) {
  return q(`WITH ${P}, c AS (
      SELECT c.id, COALESCE(NULLIF(TRIM(f.nom), ''), 'Fournisseur non précisé') AS fournisseur, c.statut, c.date_prevue,
             COALESCE(c.date_commande, (c.created_at AT TIME ZONE 'Africa/Douala')::date) AS jour, l.qte, l.ht * (1 + c.tva_pct / 100) AS montant
        FROM cf_commandes c LEFT JOIN cf_fournisseurs f ON f.id = c.fournisseur_id
        CROSS JOIN LATERAL (SELECT COALESCE(SUM(quantite), 0) AS qte, COALESCE(SUM(quantite * prix_unitaire_ht), 0) AS ht FROM cf_lignes WHERE commande_id = c.id) l
       WHERE c.tenant_id = :t AND c.statut <> 'Annulée'
    ), e AS (
      SELECT p.i, p.j, p.ja, c.*, c.jour > p.j - INTERVAL '12 months' AS recente,
             CASE WHEN (c.qte > 0 AND r.recu >= c.qte) OR (c.qte = 0 AND c.statut = 'Reçue') THEN 3
                  WHEN r.recu > 0 THEN 2
                  WHEN c.statut IN ('Devis demandé', 'À commander') THEN 0 ELSE 1 END AS etape
        FROM p JOIN c ON c.jour <= p.j
        CROSS JOIN LATERAL (SELECT COALESCE(SUM(quantite), 0) AS recu FROM cf_receptions
                             WHERE commande_id = c.id AND COALESCE(date_reception, (created_at AT TIME ZONE 'Africa/Douala')::date) <= p.j) r
    )
    SELECT i, fournisseur, etape, COUNT(*)::int AS nb, COALESCE(SUM(montant), 0)::float AS montant,
           (COUNT(*) FILTER (WHERE recente))::int AS "nb12", COALESCE(SUM(montant) FILTER (WHERE recente), 0)::float AS "montant12",
           COALESCE(SUM(montant) FILTER (WHERE jour >= ja), 0)::float AS "montantPeriode",
           (COUNT(*) FILTER (WHERE etape < 3 AND date_prevue < j))::int AS retard,
           (COUNT(*) FILTER (WHERE etape < 3 AND date_prevue IS NULL))::int AS "sansDate"
      FROM e WHERE recente OR etape < 3
     GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, { t: tenantId, periodes: enJson(periodes) });
}
