// backend/src/utils/salleControle.js — chiffres de la « Salle de contrôle » (/salle-de-controle).
//
// Les documents et leurs signatures (maintenance et achats : salleControleActivite.js ;
// personnel et caisse : salleControleGestion.js).
// Tout est recalculé depuis les tables documents et workflows : l'historique est
// donc exact pour les mois passés, sans relevé à conserver.
//
// Une période = un mois terminé, ou les 30 derniers jours (la dernière, toujours
// remplie même le 1er du mois). À la fin d'une période, un document est :
//   - en attente : une étape attend sa signature (créé pendant la période ou avant) ;
//     en retard à partir de `lateDays` jours (Paramètres › Délais et session) ;
//   - expiré : son délai de signature est tombé pendant la période, sans renvoi ;
//   - sinon, s'il a été créé pendant la période : signé, ou autre (brouillon,
//     rejeté, en pause).
// Seuls des nombres sortent d'ici : ni titre de document, ni nom de personne.
import sequelize from '../config/database.js';
import { getTenantSettings } from './tenantSettings.js';
import { calculerAchats, calculerMaintenance } from './salleControleActivite.js';
import { calculerCaisse, calculerPersonnel } from './salleControleGestion.js';

const MOIS_MAX = 23;
const DECALAGE_DOUALA = 3600_000; // UTC+1 toute l'année
const JOUR = 86400_000;
const TTL_MS = 60_000;

// Postes qui désignent un signataire, du plus haut au plus proche. Les autres
// codes (kanban, finances, caisse_folio…) sont des droits d'accès, pas des fonctions.
const POSTES_SIGNATAIRES = [
  'dg', 'dga', 'medecin_chef', 'dds', 'ds', 'comptable', 'rh', 'medecin_travail', 'achat', 'facturation',
  'cds', 'chef_de_pole', 'chef_pole_ro_sau', 'chef_securite_logistique', 'gmao',
];

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });

/** Mois terminés depuis le premier document (23 au plus), puis les 30 derniers jours. */
export function construirePeriodes(premier, maintenant = new Date()) {
  const local = (d) => new Date(d.getTime() + DECALAGE_DOUALA);
  const debutMois = (a, m) => new Date(Date.UTC(a, m, 1) - DECALAGE_DOUALA);
  const ici = local(maintenant);
  const rang = ici.getUTCFullYear() * 12 + ici.getUTCMonth();
  let r = rang;
  if (premier) {
    const p = local(new Date(premier));
    r = Math.max(p.getUTCFullYear() * 12 + p.getUTCMonth(), rang - MOIS_MAX);
  }
  const periodes = [];
  for (; r < rang; r++) {
    const a = Math.floor(r / 12), m = r % 12;
    periodes.push({ cle: `${a}-${String(m + 1).padStart(2, '0')}`, debut: debutMois(a, m), fin: debutMois(a, m + 1) });
  }
  periodes.push({ cle: '30j', debut: new Date(maintenant.getTime() - 30 * JOUR), fin: maintenant });
  return periodes;
}

const CTE = `
  WITH p AS MATERIALIZED ( -- dates converties une seule fois
    SELECT (x->>'i')::int AS i, (x->>'a')::timestamptz AS a, (x->>'t')::timestamptz AS t
      FROM jsonb_array_elements(CAST(:periodes AS jsonb)) x
  ), s AS (
    SELECT w.document_id, w.validator_id, w.assigned_at AS deb,
           (w.status = 'expired' AND w.comment LIKE 'Délai%') AS expire,
           CASE WHEN w.status = 'pending' THEN 'infinity'::timestamptz
                WHEN w.status = 'expired' AND w.comment LIKE 'Délai%' THEN COALESCE(w.deadline_at, w.updated_at)
                ELSE COALESCE(w.validated_at, w.updated_at) END AS fin,
           -- étape suivante du même document : après une expiration, c'est un renvoi en signature
           LEAD(w.assigned_at) OVER (PARTITION BY w.document_id ORDER BY w.assigned_at) AS suivante
      FROM workflows w
     WHERE w.tenant_id = :t AND w.assigned_at IS NOT NULL AND w.status <> 'queued'
  ), bloque AS (
    SELECT DISTINCT ON (p.i, s.document_id) p.i, s.document_id, s.validator_id, s.fin > p.t AS attente,
           EXTRACT(EPOCH FROM LEAST(s.fin, p.t) - s.deb) / 86400 AS jours
      FROM p JOIN s ON s.deb <= p.t AND (s.fin > p.t OR (s.expire AND s.fin > p.a))
     WHERE s.fin > p.t
        OR s.suivante IS NULL OR s.suivante <= s.fin OR s.suivante > p.t
     ORDER BY p.i, s.document_id, (s.fin > p.t) DESC, s.deb DESC
  )`;

async function titresSignataires(tenantId, ids) {
  if (!ids.length) return new Map();
  const [postes, fonctions] = await Promise.all([
    q(`SELECT up.user_id AS id, po.code, po.label FROM user_postes up JOIN postes po ON po.id = up.poste_id
        WHERE po.tenant_id = :t AND up.user_id IN (:ids) AND po.code IN (:codes)`, { t: tenantId, ids, codes: POSTES_SIGNATAIRES }),
    q(`SELECT DISTINCT ON (user_id) user_id AS id, TRIM(fonction) AS label FROM service_members
        WHERE user_id IN (:ids) AND is_active AND TRIM(COALESCE(fonction, '')) <> '' ORDER BY user_id, fonction`, { ids }),
  ]);
  const titres = new Map(fonctions.map((f) => [f.id, f.label]));
  const rang = (c) => POSTES_SIGNATAIRES.indexOf(c);
  for (const p of postes.sort((a, b) => rang(b.code) - rang(a.code))) titres.set(p.id, p.label);
  return titres;
}

export async function calculerDocuments(tenantId, maintenant = new Date()) {
  const [[{ premier }], { lateDays }] = await Promise.all([
    q('SELECT MIN(created_at) AS premier FROM documents WHERE tenant_id = :t', { t: tenantId }),
    getTenantSettings(tenantId),
  ]);
  const periodes = construirePeriodes(premier, maintenant);
  const params = { t: tenantId, late: lateDays, periodes: JSON.stringify(periodes.map((p, i) => ({ i, a: p.debut, t: p.fin }))) };
  const [crees, bloques] = await Promise.all([
    q(`${CTE}
      SELECT p.i, COALESCE(NULLIF(TRIM(d.category), ''), 'Autre') AS type, COUNT(*)::int AS crees,
             (COUNT(*) FILTER (WHERE b.document_id IS NULL AND d.status = 'approved'))::int AS signes,
             (COUNT(*) FILTER (WHERE b.document_id IS NULL AND d.status <> 'approved'))::int AS autres
        FROM p JOIN documents d ON d.created_at >= p.a AND d.created_at < p.t
        LEFT JOIN bloque b ON b.i = p.i AND b.document_id = d.id
       WHERE d.tenant_id = :t
       GROUP BY 1, 2 ORDER BY 1, 2`, params),
    q(`${CTE}
      SELECT b.i, COALESCE(NULLIF(TRIM(d.category), ''), 'Autre') AS type, b.validator_id AS signataire,
             (COUNT(*) FILTER (WHERE b.attente))::int AS attente,
             (COUNT(*) FILTER (WHERE b.attente AND b.jours >= :late))::int AS retard,
             (COUNT(*) FILTER (WHERE NOT b.attente))::int AS expires,
             SUM(GREATEST(b.jours, 0))::float AS jours
        FROM bloque b JOIN documents d ON d.id = b.document_id
       WHERE d.tenant_id = :t
       GROUP BY 1, 2, 3 ORDER BY 1, 2`, params),
  ]);

  const titres = await titresSignataires(tenantId, [...new Set(bloques.map((b) => b.signataire))]);
  // Regroupé par titre : l'identifiant du signataire ne quitte pas le serveur
  const parTitre = new Map();
  for (const { signataire, ...b } of bloques) {
    const poste = titres.get(signataire) || 'Autres signataires';
    const cle = `${b.i}|${b.type}|${poste}`;
    const r = parTitre.get(cle);
    if (!r) parTitre.set(cle, { ...b, poste });
    else for (const k of ['attente', 'retard', 'expires', 'jours']) r[k] += b[k];
  }
  return {
    calculeLe: maintenant, lateDays,
    periodes: periodes.map((p) => ({ cle: p.cle, fin: p.fin })),
    crees,
    bloques: [...parTitre.values()].map((b) => ({ ...b, jours: Math.round(b.jours * 10) / 10 })),
  };
}

/** Tous les domaines, sur les mêmes périodes. */
export async function calculerChiffres(tenantId, maintenant = new Date()) {
  const [{ premier }] = await q('SELECT MIN(created_at) AS premier FROM documents WHERE tenant_id = :t', { t: tenantId });
  const periodes = construirePeriodes(premier, maintenant);
  const [documents, gmao, achats, rh, caisse] = await Promise.all([
    calculerDocuments(tenantId, maintenant), calculerMaintenance(tenantId, periodes), calculerAchats(tenantId, periodes),
    calculerPersonnel(tenantId, periodes), calculerCaisse(tenantId, periodes),
  ]);
  return { ...documents, gmao, achats, rh, caisse };
}

// Un seul calcul par minute et par établissement, même avec plusieurs écrans ouverts
const cache = new Map(); // tenantId -> { at, promesse }
export function lireChiffres(tenantId) {
  const vu = cache.get(tenantId);
  if (vu && Date.now() - vu.at < TTL_MS) return vu.promesse;
  const promesse = calculerChiffres(tenantId);
  cache.set(tenantId, { at: Date.now(), promesse });
  promesse.catch(() => cache.delete(tenantId));
  return promesse;
}
