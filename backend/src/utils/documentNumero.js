// backend/src/utils/documentNumero.js
// Numéros des pièces de caisse (PC-2026-1657) et des ordres de mission (OM-…),
// sans doublon (09/12/2026). Le numéro est réservé dans document_counters par
// une seule requête (INSERT … ON CONFLICT DO UPDATE verrouille la ligne) : deux
// formulaires ouverts en même temps reçoivent deux numéros différents. Un
// formulaire abandonné laisse un trou dans la suite, jamais un doublon.
// Le compteur repart toujours au-dessus du plus grand numéro déjà enregistré.
import sequelize from '../config/database.js';

export const NUMERO_PREFIXES = {
  'Ordre de mission': 'OM',
  'Pièce de caisse': 'PC',
};
// Champ des métadonnées qui porte le numéro (l'OM l'enregistre dans numero_ordre)
export const NUMERO_CHAMPS = {
  'Ordre de mission': 'numero_ordre',
  'Pièce de caisse': 'numero',
};

/** Année à Douala (UTC+1) : une pièce faite le 31/12 à 23 h 30 reste sur l'année qui finit. */
export const anneeDouala = (now = new Date()) => new Date(now.getTime() + 3600 * 1000).getUTCFullYear();

export const formatNumero = (prefix, year, n) => `${prefix}-${year}-${String(n).padStart(3, '0')}`;

/** « PC-2026-1657 » → { prefix: 'PC', year: 2026, n: 1657 } ; null si autre chose. */
export function parseNumero(value) {
  const m = /^\s*([A-Za-z]{2,6})-(\d{4})-(\d{1,6})\s*$/.exec(String(value ?? ''));
  return m ? { prefix: m[1].toUpperCase(), year: Number(m[2]), n: Number(m[3]) } : null;
}

/** Réserve le numéro suivant ; null si la catégorie n'est pas numérotée. */
export async function nextNumero(tenantId, category, now = new Date()) {
  const prefix = NUMERO_PREFIXES[category];
  if (!prefix || !tenantId) return null;
  const year = anneeDouala(now);
  const [rows] = await sequelize.query(`
    WITH seed AS (
      SELECT COALESCE(MAX(substring(metadata->>:champ FROM '([0-9]+)$')::int), 0) AS n
      FROM documents
      WHERE tenant_id = :tenantId AND category = :category AND metadata->>:champ ~ :pattern
    )
    INSERT INTO document_counters (tenant_id, prefix, year, last_value, created_at, updated_at)
    SELECT :tenantId, :prefix, :year, seed.n + 1, NOW(), NOW() FROM seed
    ON CONFLICT (tenant_id, prefix, year) DO UPDATE
      SET last_value = GREATEST(document_counters.last_value + 1, EXCLUDED.last_value), updated_at = NOW()
    RETURNING last_value`, {
    replacements: { tenantId, category, prefix, year, champ: NUMERO_CHAMPS[category], pattern: `^${prefix}-${year}-[0-9]+$` },
  });
  return formatNumero(prefix, year, rows[0].last_value);
}
