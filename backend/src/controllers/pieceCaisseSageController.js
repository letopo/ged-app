// backend/src/controllers/pieceCaisseSageController.js
// Finances › Suivi des pièces de caisse (09/12/2026) : les pièces de caisse de la
// GED face aux sorties du journal « CAISSE DEPENSE » de Sage, pour que la
// comptable voie ce qui est comptabilisé, ce qui manque et les écarts.
// Sage en LECTURE SEULE. Seul le lien confirmé à la main est enregistré, dans la
// GED (Document.metadata.sageCaisse).
// Accès : comptables (poste « comptable »), administrateurs.
import { Op } from 'sequelize';
import { TenantIntegration, Document, AuditLog } from '../models/index.js';
import { decryptSecret } from '../utils/secretBox.js';
import { SAGE_DEFAULTS } from '../utils/integrations.js';
import { openSagePool } from '../utils/sageFactureSync.js';
import { getUserPosteCodes } from '../utils/posteResolver.js';
import {
  JOURNAL_CAISSE_DEPENSE, COMPTE_CAISSE, FENETRE_JOURS, fetchSortiesCaisse, rapprocher, resume,
  montantPc, datePc, isoDate, addDays,
} from '../utils/pieceCaisseSage.js';

const CATEGORY = 'Pièce de caisse';
const MAX_JOURS = 92;
const today = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10); // Douala
const fullName = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;

export async function canAccessSuiviPc(user) {
  if (!user) return false;
  if (['superadmin', 'admin'].includes(user.role)) return true;
  return (await getUserPosteCodes(user.id)).includes('comptable');
}

const guard = (fn) => async (req, res) => {
  try {
    if (!(await canAccessSuiviPc(req.user))) {
      return res.status(403).json({ success: false, message: 'Réservé à la comptabilité et aux administrateurs.' });
    }
    await fn(req, res);
  } catch (err) {
    // Refus attendus (période, doublon…) : pas d'erreur dans le journal du serveur
    if (!err.status || err.status >= 500) console.error('Suivi des pièces de caisse :', err);
    res.status(err.status || 502).json({ success: false, message: err.message || 'Sage injoignable.' });
  }
};

const httpError = (status, message) => Object.assign(new Error(message), { status });

function period(q) {
  const t = today();
  const from = isoDate(q.from) ? q.from : `${t.slice(0, 7)}-01`;
  const to = isoDate(q.to) ? q.to : t;
  if (from > to) throw httpError(400, 'La date de début est après la date de fin.');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_JOURS) throw httpError(400, 'Période limitée à 3 mois.');
  return { from, to };
}

async function withSage(tenantId, fn) {
  const row = await TenantIntegration.findOne({ where: { tenantId, kind: 'sage' } });
  if (!row) throw httpError(400, 'Connexion Sage non réglée (Paramètres › Intégrations).');
  const config = { ...SAGE_DEFAULTS, ...row.config };
  const opts = {
    journal: String(config.caisseDepenseJournal || JOURNAL_CAISSE_DEPENSE).trim(),
    compte: String(config.caisseDepenseCompte || COMPTE_CAISSE).trim(),
  };
  const pool = await openSagePool(config, decryptSecret(row.secretEncrypted));
  try { return await fn(pool, opts); } finally { await pool.close().catch(() => {}); }
}

/** Pièces de caisse de la GED dont la date tombe dans la période (rejetées exclues). */
async function loadPcs(tenantId, from, to) {
  // La date de la pièce est saisie dans le formulaire : on élargit la recherche
  // sur la date de création, puis on filtre sur la date de la pièce.
  const docs = await Document.findAll({
    where: {
      tenantId, category: CATEGORY, status: { [Op.ne]: 'rejected' },
      createdAt: { [Op.between]: [new Date(`${addDays(from, -60)}T00:00:00Z`), new Date(`${addDays(to, 60)}T23:59:59Z`)] },
    },
    attributes: ['id', 'title', 'status', 'archived', 'metadata', 'createdAt'],
    order: [['createdAt', 'ASC']],
  });
  let ignores = 0;
  const pcs = [];
  for (const d of docs) {
    const md = d.metadata || {};
    const montant = montantPc(md);
    // Relevés de caisse scannés rangés en « Pièce de caisse » : ni lignes ni numéro
    if (!montant && !md.numero) { ignores += 1; continue; }
    const date = datePc(md, d.createdAt);
    if (!date || date < from || date > to) continue;
    pcs.push({
      id: d.id, numero: md.numero || null, date, montant,
      beneficiaire: String(md.nom || '').trim(), objet: String(md.concerne || '').trim(),
      statut: d.status, paye: md.paye === true, lien: md.sageCaisse || null,
    });
  }
  return { pcs, ignores };
}

// GET /api/sage-pieces-caisse?from&to
export const getSuivi = guard(async (req, res) => {
  const { from, to } = period(req.query);
  const { pcs, ignores } = await loadPcs(req.tenantId, from, to);
  const { sorties, journal } = await withSage(req.tenantId, async (pool, opts) => ({
    sorties: await fetchSortiesCaisse(pool, addDays(from, -FENETRE_JOURS), addDays(to, FENETRE_JOURS), opts),
    journal: opts.journal,
  }));
  const r = rapprocher(pcs, sorties);
  const sortiesSansPc = r.sortiesSansPc.filter((s) => s.date >= from && s.date <= to);
  const derniereSaisie = sorties.reduce((m, s) => (s.date > m ? s.date : m), '');
  res.json({
    success: true,
    data: {
      from, to, journal, fenetre: FENETRE_JOURS, derniereSaisie: derniereSaisie || null, ignores,
      pcs: r.pcs.map(({ lien, cle, ...p }) => p),
      sortiesSansPc,
      resume: resume({ pcs: r.pcs, sortiesSansPc }),
    },
  });
});

async function loadPc(req) {
  const doc = await Document.findOne({ where: { id: req.params.documentId, tenantId: req.tenantId, category: CATEGORY } });
  if (!doc) throw httpError(404, 'Pièce de caisse introuvable.');
  return doc;
}

const audit = (req, action, details) => AuditLog.create({
  userId: req.user.id, userEmail: req.user.email, userName: fullName(req.user), action,
  resource: 'piece_de_caisse_sage', resourceId: details.documentId, details, tenantId: req.tenantId,
}).catch(() => {});

const MAX_LOT = 300;
// Une écriture Sage est cherchée à ± 45 jours de la date de la pièce
const MARGE_LIEN = 45;

/**
 * Enregistre des liens pièce GED → écriture Sage confirmés par la comptable.
 * Chaque écriture doit exister dans le journal de caisse autour de la date de la
 * pièce et ne pas être déjà rattachée à une autre pièce. Rend { faits, refus }.
 */
async function enregistrerLiens(req, demandes) {
  const ids = [...new Set(demandes.map((d) => d.documentId))];
  const docs = await Document.findAll({ where: { id: ids, tenantId: req.tenantId, category: CATEGORY } });
  const parId = new Map(docs.map((d) => [d.id, d]));
  const ecNos = demandes.map((d) => d.ecNo);
  const dejaLies = await Document.findAll({
    where: { tenantId: req.tenantId, category: CATEGORY, 'metadata.sageCaisse.ecNo': { [Op.in]: ecNos.map(String) } },
    attributes: ['id', 'metadata'],
  });
  const lienDe = new Map(dejaLies.map((d) => [Number(d.metadata.sageCaisse.ecNo), d]));

  const dates = docs.map((d) => datePc(d.metadata || {}, d.createdAt)).filter(Boolean).sort();
  const sorties = dates.length
    ? await withSage(req.tenantId, (pool, opts) => fetchSortiesCaisse(pool, addDays(dates[0], -MARGE_LIEN), addDays(dates[dates.length - 1], MARGE_LIEN), opts))
    : [];
  const sortieDe = new Map(sorties.map((s) => [s.ecNo, s]));

  const faits = [];
  const refus = [];
  const prises = new Set();
  for (const { documentId, ecNo } of demandes) {
    const doc = parId.get(documentId);
    if (!doc) { refus.push({ documentId, ecNo, raison: 'Pièce de caisse introuvable.' }); continue; }
    const md = doc.metadata || {};
    const autre = lienDe.get(ecNo);
    if ((autre && autre.id !== doc.id) || prises.has(ecNo)) {
      refus.push({ documentId, ecNo, raison: `Écriture déjà rattachée à ${autre?.metadata?.numero || 'une autre pièce de caisse'}.` });
      continue;
    }
    const sortie = sortieDe.get(ecNo);
    const date = datePc(md, doc.createdAt);
    if (!sortie || Math.abs(Date.parse(sortie.date) - Date.parse(date)) > MARGE_LIEN * 86_400_000) {
      refus.push({ documentId, ecNo, raison: 'Écriture introuvable dans le journal de caisse de Sage autour de la date de la pièce.' });
      continue;
    }
    const sageCaisse = {
      ecNo, piece: sortie.piece, date: sortie.date, montant: sortie.montant, libelle: sortie.libelle,
      refPiece: sortie.refPiece, reference: sortie.reference,
      mode: 'confirme', par: req.user.id, parNom: fullName(req.user), le: new Date().toISOString(),
    };
    await doc.update({ metadata: { ...md, sageCaisse } });
    prises.add(ecNo);
    await audit(req, 'PIECE_CAISSE_SAGE_LIEN', { documentId: doc.id, numero: md.numero || null, ecNo, piece: sortie.piece });
    faits.push({ documentId, numero: md.numero || null, sageCaisse });
  }
  return { faits, refus };
}

const demande = (documentId, ecNo) => {
  const n = Number(ecNo);
  if (typeof documentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(documentId) || !Number.isInteger(n) || n <= 0) {
    throw httpError(400, 'Pièce ou écriture Sage invalide.');
  }
  return { documentId, ecNo: n };
};

// POST /api/sage-pieces-caisse/:documentId/lien { ecNo }
export const confirmerLien = guard(async (req, res) => {
  const { faits, refus } = await enregistrerLiens(req, [demande(req.params.documentId, req.body?.ecNo)]);
  if (refus.length) throw httpError(refus[0].raison.startsWith('Écriture déjà') ? 409 : 404, refus[0].raison);
  const { numero, sageCaisse } = faits[0];
  res.json({ success: true, data: sageCaisse, message: `${numero || 'Pièce'} rattachée à la pièce Sage n° ${sageCaisse.piece}.` });
});

// POST /api/sage-pieces-caisse/liens { liens: [{ documentId, ecNo }] } — propositions sûres confirmées en lot
export const confirmerLiens = guard(async (req, res) => {
  const liste = Array.isArray(req.body?.liens) ? req.body.liens : [];
  if (!liste.length) throw httpError(400, 'Aucun lien à confirmer.');
  if (liste.length > MAX_LOT) throw httpError(400, `${MAX_LOT} liens au plus à la fois.`);
  const { faits, refus } = await enregistrerLiens(req, liste.map((l) => demande(l?.documentId, l?.ecNo)));
  res.json({
    success: true, data: { faits: faits.length, refus },
    message: `${faits.length} pièce${faits.length > 1 ? 's' : ''} rattachée${faits.length > 1 ? 's' : ''} à Sage${refus.length ? `, ${refus.length} refusée${refus.length > 1 ? 's' : ''}` : ''}.`,
  });
});

// DELETE /api/sage-pieces-caisse/:documentId/lien
export const supprimerLien = guard(async (req, res) => {
  const doc = await loadPc(req);
  const { sageCaisse, ...reste } = doc.metadata || {};
  if (!sageCaisse) throw httpError(404, 'Aucun lien confirmé sur cette pièce.');
  await doc.update({ metadata: reste });
  await audit(req, 'PIECE_CAISSE_SAGE_LIEN_RETIRE', { documentId: doc.id, numero: reste.numero || null, ecNo: sageCaisse.ecNo, piece: sageCaisse.piece });
  res.json({ success: true, message: 'Lien retiré.' });
});
