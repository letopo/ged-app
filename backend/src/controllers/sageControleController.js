// backend/src/controllers/sageControleController.js
// « Contrôle Sage » : consultation Gescom + Compta pour la CCG et le Contrôle
// interne. Accès : poste « Contrôle Sage » SEULEMENT. Le DG et les
// administrateurs n'y ont pas accès sans ce poste ; seul le superadmin garde un
// accès technique. Aucune écriture dans Sage.
import { TenantIntegration, TenantSettings, AuditLog } from '../models/index.js';
import { decryptSecret } from '../utils/secretBox.js';
import { SAGE_DEFAULTS } from '../utils/integrations.js';
import { openSagePool } from '../utils/sageFactureSync.js';
import { getUserPosteCodes } from '../utils/posteResolver.js';
import {
  COMPTES_CCG, NATURES, PAGE_SIZE, EXPORT_MAX, PREMIERE_ANNEE, normAnnee, normCode, normComptes, isCode, isPiece,
  adapterComptes, codesDeRubrique, isRubrique,
  fetchTiers, fetchVue, fetchAClasser, fetchPieces, fetchPiece, fetchEcritures,
} from '../utils/sageControle.js';

export const CONTROLE_SAGE_POSTE = 'controle_sage';
const CACHE_MS = 5 * 60_000;
const cache = new Map(); // `${tenantId}:${annee}` → { at, data }
const httpError = (status, message) => Object.assign(new Error(message), { status });
const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const pageOf = (v) => Math.min(10_000, Math.max(1, Number.parseInt(v, 10) || 1));

export async function canAccessControleSage(user) {
  if (!user) return false;
  if (user.role === 'superadmin') return true;
  return (await getUserPosteCodes(user.id)).includes(CONTROLE_SAGE_POSTE);
}

const guard = (fn) => async (req, res) => {
  try {
    if (!(await canAccessControleSage(req.user))) {
      throw httpError(403, 'Réservé au poste « Contrôle Sage » (Admin › Postes & Fonctions).');
    }
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Contrôle Sage :', err);
    res.status(err.status || 502).json({ success: false, message: err.message || 'Sage injoignable.' });
  }
};

async function withSage(tenantId, fn, { requestTimeout } = {}) {
  const row = await TenantIntegration.findOne({ where: { tenantId, kind: 'sage' } });
  if (!row) throw httpError(400, 'Connexion Sage non réglée (Paramètres › Intégrations).');
  const pool = await openSagePool({ ...SAGE_DEFAULTS, ...row.config }, decryptSecret(row.secretEncrypted), { requestTimeout });
  try { return await fn(pool); } finally { await pool.close().catch(() => {}); }
}

async function comptesSuivis(tenantId) {
  const row = await TenantSettings.findOne({ where: { tenantId }, attributes: ['sageControleComptes'] });
  return Array.isArray(row?.sageControleComptes) ? adapterComptes(row.sageControleComptes) : COMPTES_CCG;
}

// Fiche consultable : un payeur suivi, ou un fournisseur. Jamais un autre compte
// (patients non suivis, comptes du personnel…).
async function tiersAutorise(pool, tenantId, codeInput) {
  const code = normCode(codeInput);
  if (!isCode(code)) throw httpError(400, 'Compte invalide.');
  const fiche = (await fetchTiers(pool, [code]))[code];
  const suivi = (await comptesSuivis(tenantId)).some((c) => c.code === code);
  if (!fiche || !((fiche.type === 0 && suivi) || fiche.type === 1)) throw httpError(404, 'Ce compte ne fait pas partie des comptes suivis.');
  return { code, ...fiche };
}

// GET /api/sage-controle/vue?annee=&refresh=1
export const getVue = guard(async (req, res) => {
  const annee = normAnnee(req.query.annee);
  const key = `${req.tenantId}:${annee}`;
  let hit = cache.get(key);
  if (!hit || req.query.refresh === '1' || Date.now() - hit.at > CACHE_MS) {
    const comptes = await comptesSuivis(req.tenantId);
    hit = { at: Date.now(), data: await withSage(req.tenantId, (pool) => fetchVue(pool, comptes, annee)) };
    cache.set(key, hit);
  }
  res.json({ success: true, ...hit.data, premiereAnnee: PREMIERE_ANNEE, generatedAt: new Date(hit.at).toISOString() });
});

// GET /api/sage-controle/pieces?sens=&nature=&tiers=|rubrique=&from=&to=&q=&page=&parBL=1&tout=1
// tout=1 : toute la liste d'un coup, pour l'export Excel complet (jusqu'à EXPORT_MAX lignes)
export const getPieces = guard(async (req, res) => {
  const tout = req.query.tout === '1';
  const { sens, nature, from, to, q } = req.query;
  if (!Object.hasOwn(NATURES, String(sens)) || !Object.hasOwn(NATURES[sens].types, String(nature))) throw httpError(400, 'Type de pièce invalide.');
  if (!isoDate(from) || !isoDate(to) || from > to) throw httpError(400, 'Période invalide.');
  if (sens === 'vente' && !req.query.tiers && !isRubrique(String(req.query.rubrique || ''))) throw httpError(400, 'Rubrique invalide.');
  const page = pageOf(req.query.page);
  const data = await withSage(req.tenantId, async (pool) => {
    let codes = null; // achats : tous les fournisseurs
    if (req.query.tiers) {
      const tiers = await tiersAutorise(pool, req.tenantId, req.query.tiers);
      if ((tiers.type === 1) !== (sens === 'achat')) throw httpError(400, 'Ce compte ne correspond pas à ce type de pièce.');
      codes = [tiers.code];
    } else if (sens === 'vente') {
      codes = codesDeRubrique(await comptesSuivis(req.tenantId), String(req.query.rubrique));
    }
    return fetchPieces(pool, { sens, nature, codes, from, to, q, page, parBL: req.query.parBL === '1', tout });
  }, tout ? { requestTimeout: 180000 } : {});
  if (data.trop) throw httpError(413, `Plus de ${EXPORT_MAX.toLocaleString('fr-FR')} lignes : réduisez la période pour l’export.`);
  res.json({ success: true, ...data, page, pageSize: PAGE_SIZE });
});

// GET /api/sage-controle/pieces/:sens/:piece — lignes d'une pièce
export const getPiece = guard(async (req, res) => {
  const { sens } = req.params;
  const piece = normCode(req.params.piece);
  if (!Object.hasOwn(NATURES, sens) || !isPiece(piece)) throw httpError(400, 'Pièce invalide.');
  const data = await withSage(req.tenantId, (pool) => fetchPiece(pool, { sens, piece }));
  const permis = data && (sens === 'achat'
    ? data.payeurType === 1
    : (await comptesSuivis(req.tenantId)).some((c) => c.code === data.payeur));
  if (!permis) throw httpError(404, 'Pièce introuvable dans les comptes suivis.');
  res.json({ success: true, piece: data });
});

// GET /api/sage-controle/ecritures/:code?annee=&page= — grand livre du tiers
export const getEcritures = guard(async (req, res) => {
  const annee = normAnnee(req.query.annee);
  const page = pageOf(req.query.page);
  const data = await withSage(req.tenantId, async (pool) => {
    const tiers = await tiersAutorise(pool, req.tenantId, req.params.code);
    return fetchEcritures(pool, { code: tiers.code, annee, sens: tiers.type === 1 ? -1 : 1, page });
  });
  res.json({ success: true, ...data, page, pageSize: PAGE_SIZE });
});

// GET /api/sage-controle/a-classer — payeurs de plusieurs patients, pas encore suivis
export const getAClasser = guard(async (req, res) => {
  const codes = (await comptesSuivis(req.tenantId)).map((c) => c.code);
  res.json({ success: true, payeurs: await withSage(req.tenantId, (pool) => fetchAClasser(pool, codes)) });
});

// PUT /api/sage-controle/comptes { comptes: [{ code, categorie }] } — enregistré dans la GED, pas dans Sage
export const updateComptes = guard(async (req, res) => {
  const comptes = normComptes(req.body?.comptes);
  const avant = await comptesSuivis(req.tenantId);
  // Un nouveau compte doit être un client de Sage (pas un salarié ni un fournisseur)
  const nouveaux = comptes.map((c) => c.code).filter((code) => !avant.some((a) => a.code === code));
  if (nouveaux.length) {
    const fiches = await withSage(req.tenantId, (pool) => fetchTiers(pool, nouveaux));
    const refuse = nouveaux.filter((code) => fiches[code]?.type !== 0);
    if (refuse.length) throw httpError(400, `Compte client introuvable dans Sage : ${refuse.join(', ')}.`);
  }
  const [row] = await TenantSettings.findOrCreate({ where: { tenantId: req.tenantId }, defaults: { tenantId: req.tenantId } });
  await row.update({ sageControleComptes: comptes, updatedBy: req.user.id });
  for (const key of cache.keys()) if (key.startsWith(`${req.tenantId}:`)) cache.delete(key);
  await AuditLog.log(req, 'TENANT_SETTINGS_UPDATED', 'tenant', req.tenantId, { sageControleComptes: { avant, après: comptes } });
  res.json({ success: true, comptes, message: 'Comptes suivis enregistrés.' });
});
