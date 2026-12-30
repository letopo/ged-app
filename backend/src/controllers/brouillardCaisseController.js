// backend/src/controllers/brouillardCaisseController.js
// Finances › Brouillard de caisse (15/12/2026) : remplace le classeur Excel
// mensuel « BROUILLARD DE CAISSE » (un onglet par jour + récapitulatif « C »).
//  - Recette du jour : lue dans Sage (journal CAI1 « Caisse principale », débit du
//    compte caisse), actualisée tant que le mois est ouvert ;
//  - dépenses (et autres recettes, « retour en caisse ») : saisies par la caissière
//    ou reprises en un clic des pièces de caisse de la GED (n° PC gardé) ;
//  - fin de mois : PDF (récapitulatif + folios) envoyé en signature au Directeur, avec les folios journaliers signés ;
//  - import d'un classeur Excel déjà tenu (.xls ou .xlsx) pour reprendre l'historique ;
//  - brouillard journalier (24/12/2026) : deux journaux, « Brouillard de caisse » et
//    « Payement OM », préremplis par le folio signé de la caissière, corrigés par la
//    comptable d'après son papier, puis envoyés chaque jour en signature au DG ;
//  - liste des règlements clients du jour (30/12/2026), lue dans la Gestion commerciale
//    de Sage et envoyée au DG comme les deux feuilles.
// Lecture : poste « Brouillard de caisse », comptable, DG, administrateurs.
// Tenue : poste « Brouillard de caisse » et superadmin.
import fs from 'fs/promises';
import path from 'path';
import ExcelJS from 'exceljs';
import { Op } from 'sequelize';
import { PDFDocument } from 'pdf-lib';
import { BrouillardMois, BrouillardLigne, BrouillardJour, CaisseFolio, CaisseFolioLigne, Document, AuditLog, TenantIntegration, Workflow } from '../models/index.js';
import { calculerFolio, lignesBrouillardDuFolio, lignesOmDuFolio, JOURNAL_OM } from '../utils/caisseFolio.js';
import { getUserPosteCodes, getPosteHoldersForAssignment } from '../utils/posteResolver.js';
import { createWorkflowForDocument } from '../utils/workflowEngine.js';
import { decryptSecret } from '../utils/secretBox.js';
import { SAGE_DEFAULTS } from '../utils/integrations.js';
import { openSagePool } from '../utils/sageFactureSync.js';
import { montantPc, datePc } from '../utils/pieceCaisseSage.js';
import { estXls, lireXls } from '../utils/xlsLecture.js';
import {
  calculer, recettesSage, rapprocherRecettesSage, lireClasseur, feuillesExcelJs, parseMontant, moisPrecedent,
  nbJours, isoJour, libelleMois, JOURNAL_RECETTES, COMPTE_CAISSE,
  JOURNAUX, journalValide, FEUILLES_JOUR, feuilleValide, etatEnvoi, jourBloquePar,
  estRecetteDuJour, foliosManquants,
} from '../utils/brouillardCaisse.js';
import { buildJourPdf, jourTitre } from '../utils/brouillardJourPdf.js';
import { reglementsDuJour, reglementsParJour, grouperReglements, buildReglementsPdf, reglementsTitre } from '../utils/reglementsClients.js';
import { buildBrouillardPdf, brouillardSignatureLabels, brouillardTitre } from '../utils/brouillardCaissePdf.js';

export const BROUILLARD_POSTE = 'brouillard_caisse';
export const BROUILLARD_CATEGORY = 'Brouillard de caisse';
const PC_CATEGORY = 'Pièce de caisse';
const SAGE_FRAICHEUR_MS = 10 * 60 * 1000;

const fullName = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || u.username;
const clean = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, n) : null; };
const httpError = (status, message) => Object.assign(new Error(message), { status });
const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const today = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10); // Douala
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function droitsBrouillard(user) {
  // Le module se voit et s'utilise avec le poste « Brouillard de caisse » ;
  // le superadmin a tout, et lui seul peut supprimer un brouillard.
  // (Comptable et Directeur signent via le circuit, sans ouvrir le module.)
  if (!user) return { lire: false, ecrire: false, supprimer: false };
  if (user.role === 'superadmin') return { lire: true, ecrire: true, supprimer: true };
  const postes = await getUserPosteCodes(user.id);
  const ecrire = postes.includes(BROUILLARD_POSTE);
  return { lire: ecrire, ecrire, supprimer: false };
}

const guard = (fn, { write = false } = {}) => async (req, res) => {
  try {
    const droits = await droitsBrouillard(req.user);
    if (!droits.lire) return res.status(403).json({ success: false, message: 'Réservé aux titulaires du poste « Brouillard de caisse ».' });
    if (write && !droits.ecrire) return res.status(403).json({ success: false, message: 'Seule la caissière (poste « Brouillard de caisse ») tient le brouillard.' });
    req.droitsBrouillard = droits;
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Brouillard de caisse :', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Erreur serveur.' });
  }
};

const audit = (req, action, moisId, details) => AuditLog.create({
  userId: req.user.id, userEmail: req.user.email, userName: fullName(req.user), action, resource: 'brouillard_caisse',
  resourceId: moisId, details, tenantId: req.tenantId,
}).catch(() => {});

function anneeMois(q) {
  const t = today();
  const annee = Number(q.annee) || Number(t.slice(0, 4));
  const mois = Number(q.mois) || Number(t.slice(5, 7));
  if (!Number.isInteger(annee) || annee < 2000 || annee > 2100 || !Number.isInteger(mois) || mois < 1 || mois > 12) throw httpError(400, 'Mois invalide.');
  return { annee, mois };
}

const ligneJson = (l) => ({
  id: l.id, date: l.date, journal: l.journal || 'caisse', type: l.type, origine: l.origine, libelle: l.libelle, piece: l.piece, codeCompta: l.codeCompta,
  montant: Number(l.montant), documentId: l.documentId, ordre: l.ordre, saisiParNom: l.saisiParNom, createdAt: l.createdAt,
});

async function chargerMois(req, id) {
  if (!UUID.test(String(id || ''))) throw httpError(404, 'Brouillard introuvable.');
  const m = await BrouillardMois.findOne({ where: { id, tenantId: req.tenantId } });
  if (!m) throw httpError(404, 'Brouillard introuvable.');
  return m;
}
const lignesDu = (tenantId, moisId, journal = 'caisse') => BrouillardLigne.findAll({ where: { tenantId, moisId, journal }, order: [['date', 'ASC'], ['ordre', 'ASC'], ['createdAt', 'ASC']] });
/** Calcul d'un journal du mois (soldes du jour, totaux). */
const calculJournal = async (tenantId, m, journal) => calculer(
  { annee: m.annee, mois: m.mois, soldeOuverture: journal === 'om' ? m.soldeOuvertureOm : m.soldeOuverture },
  (await lignesDu(tenantId, m.id, journal)).map(ligneJson),
);

/** Soldes de fin du mois précédent (s'il est dans la GED), pour proposer les reports. */
async function soldeMoisPrecedent(tenantId, annee, mois) {
  const p = moisPrecedent(annee, mois);
  const prec = await BrouillardMois.findOne({ where: { tenantId, annee: p.annee, mois: p.mois } });
  if (!prec) return null;
  return { caisse: (await calculJournal(tenantId, prec, 'caisse')).totaux.soldeFinal, om: (await calculJournal(tenantId, prec, 'om')).totaux.soldeFinal };
}

/** Envois du jour au DG : { caisse: { date: { etat, documentId } }, om: {…}, regl: {…} }. */
async function envoisDuMois(tenantId, m) {
  const jours = await BrouillardJour.findAll({ where: { tenantId, moisId: m.id, documentId: { [Op.ne]: null } } });
  const docs = new Map((await Document.findAll({ where: { tenantId, id: jours.map((j) => j.documentId) }, attributes: ['id', 'status'] })).map((d) => [d.id, d]));
  const out = { caisse: {}, om: {}, regl: {} };
  for (const j of jours) {
    const d = docs.get(j.documentId);
    if (d) out[j.journal][j.date] = { etat: etatEnvoi(d.status), documentId: d.id, envoyeAt: j.envoyeAt, envoyeParNom: j.envoyeParNom };
  }
  return out;
}

/** Refuse la modification d'un jour envoyé au DG (ou dont un jour suivant l'est). */
async function exigerJourModifiable(tenantId, m, journal, date) {
  const bloque = jourBloquePar((await envoisDuMois(tenantId, m))[journal], date);
  if (!bloque) return;
  const jj = (d) => d.split('-').reverse().join('/');
  throw httpError(409, bloque === date
    ? `La feuille « ${JOURNAUX[journal]} » du ${jj(date)} est chez le DG ou signée : elle ne se modifie plus.`
    : `La feuille « ${JOURNAUX[journal]} » du ${jj(bloque)} est chez le DG ou signée : les jours d'avant (son report) ne se modifient plus.`);
}

// ── Sage ────────────────────────────────────────────────────────────────────

export async function withSage(tenantId, fn) {
  const row = await TenantIntegration.findOne({ where: { tenantId, kind: 'sage' } });
  if (!row) throw httpError(400, 'Connexion Sage non réglée (Paramètres › Intégrations).');
  const config = { ...SAGE_DEFAULTS, ...row.config };
  const opts = {
    journal: String(config.caisseRecetteJournal || JOURNAL_RECETTES).trim(),
    compte: String(config.caisseDepenseCompte || COMPTE_CAISSE).trim(),
    journalOm: String(config.caisseOmJournal || JOURNAL_OM).trim(),
  };
  const pool = await openSagePool(config, decryptSecret(row.secretEncrypted));
  try { return await fn(pool, opts); } finally { await pool.close().catch(() => {}); }
}

/** Met à jour les « Recette du JJ » lues dans Sage. → { lu, crees, modifiees, supprimees } */
async function actualiserRecettes(tenantId, m) {
  const recettes = await withSage(tenantId, (pool, opts) => recettesSage(pool, m.annee, m.mois, opts));
  const existantes = (await lignesDu(tenantId, m.id)).map(ligneJson);
  const { aCreer, aModifier, aSupprimer } = rapprocherRecettesSage(existantes, recettes);
  for (const c of aCreer) {
    await BrouillardLigne.create({ tenantId, moisId: m.id, date: c.date, type: 'recette', origine: 'sage', libelle: c.libelle, montant: c.montant, ordre: 0, saisiParNom: 'Sage (journal CAI1)' });
  }
  for (const u of aModifier) await BrouillardLigne.update({ montant: u.montant }, { where: { id: u.id, tenantId } });
  if (aSupprimer.length) await BrouillardLigne.destroy({ where: { id: aSupprimer, tenantId } });
  await m.update({ sageLuAt: new Date() });
  return { crees: aCreer.length, modifiees: aModifier.length, supprimees: aSupprimer.length };
}

// ── Folios journaliers signés → brouillard ─────────────────────────────────

const docEtat = (status) => (status === 'approved' ? 'signe' : status === 'rejected' ? 'refuse' : 'en_signature');

/** Folios du mois → { date: { id, etat, documentId } } (etat : ouvert, en_signature, signe, refuse). */
export async function foliosDuMois(tenantId, annee, mois) {
  const du = isoJour(annee, mois, 1), au = isoJour(annee, mois, nbJours(annee, mois));
  const folios = await CaisseFolio.findAll({ where: { tenantId, date: { [Op.between]: [du, au] } }, attributes: ['id', 'date', 'statut', 'documentId'] });
  const docs = new Map((await Document.findAll({ where: { tenantId, id: folios.map((f) => f.documentId).filter(Boolean) }, attributes: ['id', 'status', 'filePath'] })).map((d) => [d.id, d]));
  const out = {};
  for (const f of folios) {
    const d = f.documentId ? docs.get(f.documentId) : null;
    out[f.date] = { id: f.id, etat: f.statut === 'envoye' && d ? docEtat(d.status) : 'ouvert', documentId: f.documentId || null, filePath: d?.filePath || null };
  }
  return out;
}

/** 1er folio envoyé au DG par la GED (avant : folios papier, même si un folio a été ouvert). */
const debutFolios = async (tenantId) => (await CaisseFolio.min('date', { where: { tenantId, statut: 'envoye' } })) || null;

/**
 * Reprend dans le brouillard (mois ouvert) chaque folio signé par le DG :
 *  - journal « caisse » : « Recette du JJ » (rubriques Sage − OM), recettes manuelles, dépenses ;
 *  - journal « om » : « PAIEMENT OM CAUTION » (cautions + clients OM du folio).
 * Un folio n'est repris qu'une fois par journal (brouillard_caisse_jours.folio_id) :
 * la comptable corrige ou supprime ensuite les lignes d'après son papier, sans
 * qu'elles reviennent. La lecture de la compta Sage (CAI1) ne touche plus ces jours.
 */
export async function synchroniserFolios(tenantId, m) {
  if (m.statut !== 'ouvert') return 0;
  const folios = await foliosDuMois(tenantId, m.annee, m.mois);
  const signes = new Map(Object.entries(folios).filter(([, f]) => f.etat === 'signe').map(([date, f]) => [f.id, date]));
  // Lignes d'un folio qui n'est plus signé (supprimé par le superadmin) : retirées, le folio sera repris de nouveau
  const existantes = await BrouillardLigne.findAll({ where: { tenantId, moisId: m.id, origine: 'folio' }, attributes: ['id', 'folioId', 'journal'] });
  const orphelines = existantes.filter((l) => !signes.has(l.folioId));
  if (orphelines.length) {
    await BrouillardLigne.destroy({ where: { id: orphelines.map((l) => l.id), tenantId } });
    await BrouillardJour.update({ folioId: null }, { where: { tenantId, moisId: m.id, folioId: [...new Set(orphelines.map((l) => l.folioId))] } });
  }
  const marques = new Map((await BrouillardJour.findAll({ where: { tenantId, moisId: m.id } })).map((j) => [`${j.date}|${j.journal}`, j]));
  // Lignes reprises avant les marques (brouillard tenu avant le 24/12/2026) : déjà reprises
  const avecLignes = new Set(existantes.filter((l) => signes.has(l.folioId)).map((l) => `${l.folioId}|${l.journal || 'caisse'}`));
  // Jours déjà repris du classeur Excel ou saisis à la main : le folio ne s'y ajoute pas en double
  const dejaTenus = new Set((await BrouillardLigne.findAll({ where: { tenantId, moisId: m.id, journal: 'caisse', type: 'recette', origine: ['import', 'manuel'] } }))
    .filter(estRecetteDuJour).map((l) => l.date));
  let n = 0;
  for (const [folioId, date] of signes) {
    const aFaire = ['caisse', 'om'].filter((jr) => marques.get(`${date}|${jr}`)?.folioId !== folioId);
    if (!aFaire.length) continue;
    const f = await CaisseFolio.findOne({ where: { id: folioId, tenantId } });
    const lignes = await CaisseFolioLigne.findAll({ where: { tenantId, folioId } });
    const calc = calculerFolio(f, lignes.map((l) => ({ type: l.type, libelle: l.libelle, piece: l.piece, montant: Number(l.montant), documentId: l.documentId, ordre: l.ordre })));
    for (const journal of aFaire) {
      if (!avecLignes.has(`${folioId}|${journal}`) && !(journal === 'caisse' && dejaTenus.has(date))) {
        let nouvelles;
        if (journal === 'caisse') {
          await BrouillardLigne.destroy({ where: { tenantId, moisId: m.id, journal: 'caisse', date, origine: 'sage' } });
          // Une pièce de caisse déjà saisie à la main dans le brouillard n'est pas reprise deux fois
          const pcs = (await BrouillardLigne.findAll({ where: { tenantId, documentId: { [Op.ne]: null } }, attributes: ['documentId'] })).map((l) => l.documentId);
          nouvelles = lignesBrouillardDuFolio(date, calc).map((l) => ({ ...l, documentId: l.documentId && !pcs.includes(l.documentId) ? l.documentId : null }));
        } else {
          nouvelles = lignesOmDuFolio(date, calc);
        }
        for (const l of nouvelles) {
          await BrouillardLigne.create({ ...l, journal, tenantId, moisId: m.id, date, origine: 'folio', folioId, saisiParNom: `Folio signé (${f.caissierNom || 'caisse'})` });
        }
      }
      const marque = marques.get(`${date}|${journal}`);
      if (marque) await marque.update({ folioId });
      else marques.set(`${date}|${journal}`, await BrouillardJour.create({ tenantId, moisId: m.id, date, journal, folioId }));
    }
    n += 1;
  }
  return n;
}

// ── Réponse « mois » ────────────────────────────────────────────────────────

async function documentDu(tenantId, m) {
  if (!m.documentId) return null;
  const d = await Document.findOne({ where: { id: m.documentId, tenantId }, attributes: ['id', 'title', 'status', 'createdAt'] });
  return d ? { id: d.id, title: d.title, status: d.status, createdAt: d.createdAt } : null;
}

async function moisJson(req, m, extra = {}) {
  const calcul = await calculJournal(req.tenantId, m, 'caisse');
  const om = await calculJournal(req.tenantId, m, 'om');
  const document = await documentDu(req.tenantId, m);
  const folios = Object.fromEntries(Object.entries(await foliosDuMois(req.tenantId, m.annee, m.mois)).map(([d, f]) => [d, { id: f.id, etat: f.etat, documentId: f.documentId }]));
  return {
    success: true, existe: true, droits: req.droitsBrouillard, folios, debutFolios: await debutFolios(req.tenantId),
    envois: await envoisDuMois(req.tenantId, m), om: { jours: om.jours, totaux: om.totaux },
    mois: {
      id: m.id, annee: m.annee, mois: m.mois, libelle: libelleMois(m.annee, m.mois), soldeOuverture: Number(m.soldeOuverture), soldeOuvertureOm: Number(m.soldeOuvertureOm),
      caissierNom: m.caissierNom, statut: m.statut, sageLuAt: m.sageLuAt, importeDe: m.importeDe, clotureAt: m.clotureAt, clotureParNom: m.clotureParNom,
    },
    ...calcul, document, ...extra,
  };
}

// GET /api/brouillard-caisse?annee=&mois=&sage=1
export const getMois = guard(async (req, res) => {
  const { annee, mois } = anneeMois(req.query);
  const m = await BrouillardMois.findOne({ where: { tenantId: req.tenantId, annee, mois } });
  if (!m) {
    return res.json({
      success: true, existe: false, droits: req.droitsBrouillard, annee, mois, libelle: libelleMois(annee, mois),
      ...(await (async () => { const p = await soldeMoisPrecedent(req.tenantId, annee, mois); return { soldePropose: p?.caisse ?? null, soldeProposeOm: p?.om ?? null }; })()),
    });
  }
  await synchroniserFolios(req.tenantId, m);
  // Recettes Sage actualisées à l'ouverture de la page (au plus toutes les 10 min)
  let sage = null;
  const force = req.query.sage === '1';
  // (un mois repris d'Excel garde ses recettes, sauf demande expresse)
  if (m.statut === 'ouvert' && (force || (!m.importeDe && (!m.sageLuAt || Date.now() - new Date(m.sageLuAt).getTime() > SAGE_FRAICHEUR_MS)))) {
    try { sage = { ok: true, ...(await actualiserRecettes(req.tenantId, m)) }; } catch (err) { sage = { ok: false, message: err.message || 'Sage injoignable.' }; }
  }
  res.json(await moisJson(req, m, { sage }));
});

// GET /api/brouillard-caisse/liste — mois tenus dans la GED
export const listeMois = guard(async (req, res) => {
  const rows = await BrouillardMois.findAll({ where: { tenantId: req.tenantId }, order: [['annee', 'DESC'], ['mois', 'DESC']], limit: 36 });
  const out = [];
  for (const m of rows) {
    const t = (await calculJournal(req.tenantId, m, 'caisse')).totaux;
    out.push({ id: m.id, annee: m.annee, mois: m.mois, libelle: libelleMois(m.annee, m.mois), statut: m.statut, importeDe: m.importeDe, ...t });
  }
  res.json({ success: true, mois: out });
});

// POST /api/brouillard-caisse { annee, mois, soldeOuverture, caissierNom }
export const creerMois = guard(async (req, res) => {
  const { annee, mois } = anneeMois(req.body || {});
  if (await BrouillardMois.findOne({ where: { tenantId: req.tenantId, annee, mois } })) throw httpError(409, `Le brouillard de ${libelleMois(annee, mois).toLowerCase()} existe déjà.`);
  const solde = parseMontant(req.body?.soldeOuverture ?? 0, { allowZero: true });
  if (solde == null) throw httpError(400, 'Solde d’ouverture invalide (nombre entier de FCFA).');
  const soldeOm = parseMontant(req.body?.soldeOuvertureOm ?? 0, { allowZero: true });
  if (soldeOm == null) throw httpError(400, 'Report OM invalide (nombre entier de FCFA).');
  const m = await BrouillardMois.create({
    tenantId: req.tenantId, annee, mois, soldeOuverture: solde, soldeOuvertureOm: soldeOm, caissierNom: clean(req.body?.caissierNom, 150) || fullName(req.user),
  });
  audit(req, 'BROUILLARD_CREATION', m.id, { annee, mois, soldeOuverture: solde, soldeOuvertureOm: soldeOm });
  await synchroniserFolios(req.tenantId, m);
  let sage = null;
  try { sage = { ok: true, ...(await actualiserRecettes(req.tenantId, m)) }; } catch (err) { sage = { ok: false, message: err.message || 'Sage injoignable.' }; }
  res.status(201).json(await moisJson(req, m, { sage }));
}, { write: true });

const exigerOuvert = (m) => { if (m.statut !== 'ouvert') throw httpError(409, 'Ce brouillard est clôturé (envoyé en signature) : il ne peut plus être modifié.'); };

// PUT /api/brouillard-caisse/:id { soldeOuverture?, caissierNom? }
export const majMois = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  exigerOuvert(m);
  const patch = {};
  if (req.body?.soldeOuverture !== undefined) {
    const s = parseMontant(req.body.soldeOuverture, { allowZero: true });
    if (s == null) throw httpError(400, 'Solde d’ouverture invalide (nombre entier de FCFA).');
    patch.soldeOuverture = s;
  }
  if (req.body?.soldeOuvertureOm !== undefined) {
    const s = parseMontant(req.body.soldeOuvertureOm, { allowZero: true });
    if (s == null) throw httpError(400, 'Report OM invalide (nombre entier de FCFA).');
    patch.soldeOuvertureOm = s;
  }
  // Le report du 1er est le report de tous les jours : bloqué dès qu'un jour est chez le DG
  for (const [cle, journal] of [['soldeOuverture', 'caisse'], ['soldeOuvertureOm', 'om']]) {
    if (patch[cle] !== undefined && Number(patch[cle]) !== Number(m[cle])) await exigerJourModifiable(req.tenantId, m, journal, isoJour(m.annee, m.mois, 1));
  }
  if (req.body?.caissierNom !== undefined) patch.caissierNom = clean(req.body.caissierNom, 150);
  await m.update(patch);
  audit(req, 'BROUILLARD_MODIFICATION', m.id, patch);
  res.json(await moisJson(req, m));
}, { write: true });

// ── Lignes ──────────────────────────────────────────────────────────────────

/** Pièce de caisse de la GED reprise sur une ligne : contrôle et valeurs par défaut. */
export async function pieceCaisse(req, documentId, ligneId = null) {
  if (!UUID.test(String(documentId))) throw httpError(400, 'Pièce de caisse introuvable.');
  const d = await Document.findOne({ where: { id: documentId, tenantId: req.tenantId, category: PC_CATEGORY }, attributes: ['id', 'status', 'metadata', 'createdAt'] });
  if (!d) throw httpError(400, 'Pièce de caisse introuvable.');
  if (d.status === 'rejected') throw httpError(400, 'Cette pièce de caisse a été rejetée.');
  const deja = await BrouillardLigne.findOne({ where: { tenantId: req.tenantId, documentId, ...(ligneId ? { id: { [Op.ne]: ligneId } } : {}) }, include: [{ model: BrouillardMois, as: 'moisRef', attributes: ['annee', 'mois'] }] });
  if (deja) throw httpError(409, `Cette pièce de caisse est déjà dans le brouillard (${deja.date.split('-').reverse().join('/')}).`);
  const dejaFolio = await CaisseFolioLigne.findOne({ where: { tenantId: req.tenantId, documentId, ...(ligneId ? { id: { [Op.ne]: ligneId } } : {}) }, include: [{ model: CaisseFolio, as: 'folio', attributes: ['date'] }] });
  if (dejaFolio) throw httpError(409, `Cette pièce de caisse est déjà sur le folio du ${dejaFolio.folio.date.split('-').reverse().join('/')}.`);
  const md = d.metadata || {};
  return {
    montant: montantPc(md), numero: md.numero || null,
    libelle: (() => {
      const nom = String(md.nom || '').trim(), objet = String(md.concerne || '').trim();
      return nom && objet ? `${nom} (${objet})` : (nom || objet || 'Pièce de caisse');
    })(),
  };
}

async function valeursLigne(req, m, body, ligne = null) {
  const date = body.date ?? ligne?.date;
  if (!isoDate(date) || !date.startsWith(`${m.annee}-${String(m.mois).padStart(2, '0')}-`) || Number(date.slice(8)) > nbJours(m.annee, m.mois)) {
    throw httpError(400, `La date doit être un jour de ${libelleMois(m.annee, m.mois).toLowerCase()}.`);
  }
  const type = body.type ?? ligne?.type;
  if (!['recette', 'depense'].includes(type)) throw httpError(400, 'Type invalide (recette ou dépense).');
  const journal = journalValide(body.journal ?? ligne?.journal ?? 'caisse');
  if (!journal) throw httpError(400, 'Journal invalide (caisse ou om).');
  if (ligne && journal !== (ligne.journal || 'caisse')) throw httpError(400, 'Une ligne ne change pas de journal : supprimez-la et saisissez-la dans l’autre.');
  // Jour (et ancien jour, si la ligne change de date) encore modifiable ?
  await exigerJourModifiable(req.tenantId, m, journal, date);
  if (ligne && ligne.date !== date) await exigerJourModifiable(req.tenantId, m, journal, ligne.date);
  const v = { date, type, journal };
  let pc = null;
  if (body.documentId !== undefined && body.documentId !== (ligne?.documentId || null)) {
    if (body.documentId) { pc = await pieceCaisse(req, body.documentId, ligne?.id); v.documentId = body.documentId; v.origine = 'pc'; } else { v.documentId = null; if (ligne?.origine === 'pc') v.origine = 'manuel'; }
  }
  const libelle = clean(body.libelle ?? ligne?.libelle ?? pc?.libelle, 200);
  if (!libelle) throw httpError(400, 'Indiquez le libellé de l’opération.');
  const montant = parseMontant(body.montant ?? ligne?.montant ?? pc?.montant);
  if (montant == null) throw httpError(400, 'Montant invalide (nombre entier de FCFA, plus grand que 0).');
  Object.assign(v, { libelle, montant, piece: clean(body.piece !== undefined ? body.piece : (ligne?.piece ?? pc?.numero), 40), codeCompta: clean(body.codeCompta !== undefined ? body.codeCompta : ligne?.codeCompta, 20) });
  return v;
}

// POST /api/brouillard-caisse/:id/lignes { date, type, libelle, piece, codeCompta, montant, documentId? }
export const ajouterLigne = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  exigerOuvert(m);
  const v = await valeursLigne(req, m, req.body || {});
  const ordre = (await BrouillardLigne.max('ordre', { where: { tenantId: req.tenantId, moisId: m.id, journal: v.journal, date: v.date } })) || 0;
  const l = await BrouillardLigne.create({ origine: 'manuel', ...v, tenantId: req.tenantId, moisId: m.id, ordre: ordre + 1, saisiParNom: fullName(req.user) });
  audit(req, 'BROUILLARD_LIGNE', m.id, { ajout: ligneJson(l) });
  res.status(201).json(await moisJson(req, m));
}, { write: true });

async function chargerLigne(req) {
  if (!UUID.test(String(req.params.ligneId || ''))) throw httpError(404, 'Ligne introuvable.');
  const l = await BrouillardLigne.findOne({ where: { id: req.params.ligneId, tenantId: req.tenantId } });
  if (!l) throw httpError(404, 'Ligne introuvable.');
  const m = await chargerMois(req, l.moisId);
  exigerOuvert(m);
  await exigerJourModifiable(req.tenantId, m, l.journal || 'caisse', l.date);
  return { l, m };
}

// PUT /api/brouillard-caisse/lignes/:ligneId
export const modifierLigne = guard(async (req, res) => {
  const { l, m } = await chargerLigne(req);
  const avant = ligneJson(l);
  const v = await valeursLigne(req, m, req.body || {}, l);
  // Ligne lue dans Sage ou reprise du folio, corrigée d'après le papier : elle devient
  // une ligne de la comptable (Sage ne la réécrit plus, le folio ne la reprend plus).
  if (['sage', 'folio'].includes(l.origine) && !v.origine) {
    const change = ['date', 'type', 'libelle', 'montant', 'piece', 'codeCompta'].some((k) => String(v[k] ?? '') !== String(l[k] ?? ''));
    if (change) Object.assign(v, { origine: 'manuel', saisiParNom: `${l.saisiParNom || l.origine} · corrigé par ${fullName(req.user)}` });
  }
  await l.update(v);
  audit(req, 'BROUILLARD_LIGNE', m.id, { modification: { avant, apres: ligneJson(l) } });
  res.json(await moisJson(req, m));
}, { write: true });

// DELETE /api/brouillard-caisse/lignes/:ligneId
export const supprimerLigne = guard(async (req, res) => {
  const { l, m } = await chargerLigne(req);
  if (l.origine === 'sage') throw httpError(400, 'Cette recette est relue dans Sage à chaque actualisation : corrigez son montant plutôt que de la supprimer.');
  const avant = ligneJson(l);
  await l.destroy();
  audit(req, 'BROUILLARD_LIGNE', m.id, { suppression: avant });
  res.json(await moisJson(req, m));
}, { write: true });

// GET /api/brouillard-caisse/:id/pieces-caisse?date= — PC de la GED de ce jour (et des 7 jours avant)
export const piecesCaisse = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  const date = isoDate(req.query.date) ? req.query.date : today();
  res.json({ success: true, moisId: m.id, ...(await piecesCaisseDuJour(req, date)) });
});

/** PC de la GED datées du jour et des 7 jours avant, avec la ligne qui les a déjà reprises. */
export async function piecesCaisseDuJour(req, date) {
  const from = new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const docs = await Document.findAll({
    where: {
      tenantId: req.tenantId, category: PC_CATEGORY, status: { [Op.ne]: 'rejected' },
      createdAt: { [Op.between]: [new Date(`${from}T00:00:00Z`).getTime() - 30 * 86_400_000, new Date(`${date}T23:59:59Z`).getTime() + 30 * 86_400_000].map((t) => new Date(t)) },
    },
    attributes: ['id', 'title', 'status', 'metadata', 'createdAt'], order: [['createdAt', 'ASC']],
  });
  const ids = docs.map((d) => d.id);
  const reprises = new Map((await BrouillardLigne.findAll({ where: { tenantId: req.tenantId, documentId: ids }, attributes: ['documentId', 'date'] })).map((l) => [l.documentId, l.date]));
  for (const l of await CaisseFolioLigne.findAll({ where: { tenantId: req.tenantId, documentId: ids }, attributes: ['documentId'], include: [{ model: CaisseFolio, as: 'folio', attributes: ['date'] }] })) {
    if (!reprises.has(l.documentId)) reprises.set(l.documentId, l.folio?.date || null);
  }
  const pcs = [];
  for (const d of docs) {
    const md = d.metadata || {};
    const montant = montantPc(md);
    if (!montant) continue;
    const dpc = datePc(md, d.createdAt);
    if (!dpc || dpc < from || dpc > date) continue;
    pcs.push({
      id: d.id, numero: md.numero || null, date: dpc, montant, beneficiaire: String(md.nom || '').trim(), objet: String(md.concerne || '').trim(),
      statut: d.status, paye: md.paye === true, repriseLe: reprises.get(d.id) || null,
    });
  }
  pcs.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  return { date, from, pieces: pcs };
}

// POST /api/brouillard-caisse/:id/sage — relire les recettes dans Sage
export const actualiserSage = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  exigerOuvert(m);
  let sage;
  try { sage = { ok: true, ...(await actualiserRecettes(req.tenantId, m)) }; } catch (err) { throw httpError(502, err.message || 'Sage injoignable.'); }
  res.json(await moisJson(req, m, { sage }));
}, { write: true });

// ── PDF et signature ────────────────────────────────────────────────────────

async function pdfDuMois(req, m) {
  const calcul = await calculJournal(req.tenantId, m, 'caisse');
  const signes = Object.entries(await foliosDuMois(req.tenantId, m.annee, m.mois)).filter(([, f]) => f.etat === 'signe' && f.filePath).sort(([a], [b]) => (a < b ? -1 : 1));
  const out = await buildBrouillardPdf({ annee: m.annee, mois: m.mois, caissierNom: m.caissierNom, statut: m.statut }, calcul, { joursFolioSigne: new Set(signes.map(([d]) => d)) });
  if (!signes.length) return out;
  // Folios signés par le DG joints tels quels (avec leur signature)
  const pdf = await PDFDocument.load(out.buffer);
  for (const [, f] of signes) {
    try {
      const src = await PDFDocument.load(await fs.readFile(path.resolve(process.cwd(), f.filePath)), { ignoreEncryption: true });
      for (const pg of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(pg);
    } catch (err) { console.error('Brouillard : folio signé illisible', f.filePath, err.message); }
  }
  const buffer = Buffer.from(await pdf.save({ useObjectStreams: false }));
  return { ...out, buffer, pageCount: pdf.getPageCount() };
}

// GET /api/brouillard-caisse/:id/pdf — aperçu (ou document signé s'il existe)
export const getPdf = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  const { buffer } = await pdfDuMois(req, m);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="brouillard-caisse-${m.annee}-${String(m.mois).padStart(2, '0')}.pdf"`);
  res.send(buffer);
});

/** Circuit : le Directeur seul (titulaires du poste ; choix si plusieurs). */
export async function circuit(selections = {}) {
  const steps = [];
  for (const [key, label, poste] of [['dg', 'Directeur', 'dg']]) {
    const holders = (await getPosteHoldersForAssignment(poste)).map((u) => ({ id: u.id, name: fullName(u) }));
    if (!holders.length) return { error: `Aucun titulaire du poste « ${label} » : attribuez-le dans Administration › Postes.` };
    const chosenId = holders.length === 1 ? holders[0].id : (holders.some((h) => h.id === selections[key]) ? selections[key] : null);
    steps.push({ key, label, holders, chosenId, needsSelection: !chosenId });
  }
  return { steps };
}

// GET /api/brouillard-caisse/:id/circuit
export const getCircuit = guard(async (req, res) => {
  await chargerMois(req, req.params.id);
  res.json({ success: true, ...(await circuit()) });
}, { write: true });

// POST /api/brouillard-caisse/:id/soumettre { selections: { comptable?, dg? } }
export const soumettre = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  exigerOuvert(m);
  const dernierJour = isoJour(m.annee, m.mois, nbJours(m.annee, m.mois));
  if (today() <= dernierJour && !req.body?.avantFinDuMois) {
    throw httpError(400, `Le mois n’est pas terminé (dernier jour : ${dernierJour.split('-').reverse().join('/')}). Confirmez pour clôturer quand même.`);
  }
  // Tous les folios du mois doivent être signés par le DG (depuis que la caisse les tient dans la GED)
  await synchroniserFolios(req.tenantId, m);
  const debut = await debutFolios(req.tenantId);
  if (debut) {
    const folios = await foliosDuMois(req.tenantId, m.annee, m.mois);
    const fin = [dernierJour, today()].sort()[0];
    const manquants = foliosManquants(m.annee, m.mois, folios, debut, fin);
    if (manquants.length) {
      const liste = manquants.map((d) => Number(d.slice(8))).join(', ');
      throw httpError(409, `Folios pas encore signés par le DG : ${manquants.length > 1 ? 'jours' : 'jour'} ${liste}. Le brouillard du mois part quand tous les folios sont signés.`);
    }
  }
  const c = await circuit(req.body?.selections || {});
  if (c.error) throw httpError(400, c.error);
  const missing = c.steps.find((s) => s.needsSelection);
  if (missing) return res.status(400).json({ success: false, message: `Choisissez le titulaire pour « ${missing.label} ».`, circuit: c });

  // Dernière lecture de Sage avant d'arrêter le mois (sans bloquer si Sage ne répond pas)
  if (!m.importeDe) await actualiserRecettes(req.tenantId, m).catch(() => {});
  await m.update({ statut: 'cloture', clotureAt: new Date(), clotureParNom: fullName(req.user) });
  let pdf;
  try { pdf = await pdfDuMois(req, m); } catch (err) { await m.update({ statut: 'ouvert', clotureAt: null, clotureParNom: null }); throw err; }
  const fileName = `brouillard-caisse-${m.annee}-${String(m.mois).padStart(2, '0')}-${Date.now()}.pdf`;
  await fs.writeFile(path.resolve(process.cwd(), 'uploads', fileName), pdf.buffer);
  const title = brouillardTitre(m);
  const calcul = await calculJournal(req.tenantId, m, 'caisse');
  const document = await Document.create({
    title, fileName, originalName: fileName, filePath: `uploads/${fileName}`, fileSize: pdf.buffer.length, fileType: 'application/pdf',
    userId: req.user.id, category: BROUILLARD_CATEGORY, status: 'pending_validation',
    metadata: {
      sourceType: 'brouillard_caisse', brouillardId: m.id, annee: m.annee, mois: m.mois,
      totalRecettes: calcul.totaux.recettes, totalDepenses: calcul.totaux.depenses, soldeFinal: calcul.totaux.soldeFinal,
      signatureZones: pdf.signatureZones, signaturePage: pdf.signaturePage, zonesParEtape: true,
      envoyePar: fullName(req.user),
    },
    tenantId: req.tenantId,
  });
  try {
    await createWorkflowForDocument(document, c.steps.map((s) => s.chosenId), req.tenantId);
  } catch (err) {
    await document.destroy({ force: true }).catch(() => {});
    await fs.unlink(path.resolve(process.cwd(), 'uploads', fileName)).catch(() => {});
    await m.update({ statut: 'ouvert', clotureAt: null, clotureParNom: null });
    throw httpError(400, err.message);
  }
  await m.update({ documentId: document.id });
  await AuditLog.log(req, 'UPLOAD', 'document', document.id, { title, brouillardCaisse: true, moisId: m.id });
  audit(req, 'BROUILLARD_SIGNATURE', m.id, { documentId: document.id, ...calcul.totaux });
  res.status(201).json(await moisJson(req, m, {
    message: `Brouillard envoyé en signature : ${c.steps.map((s) => s.holders.find((h) => h.id === s.chosenId)?.name).join(' → ')}.`,
  }));
}, { write: true });

// POST /api/brouillard-caisse/:id/rouvrir — brouillard dont la signature a été refusée (ou arrêtée)
export const rouvrir = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  if (m.statut !== 'cloture') throw httpError(400, 'Ce brouillard est déjà ouvert.');
  const doc = m.documentId ? await Document.findOne({ where: { id: m.documentId, tenantId: req.tenantId } }) : null;
  if (doc && doc.status === 'approved') throw httpError(409, 'Ce brouillard a été signé : il ne peut plus être rouvert.');
  if (doc && doc.status !== 'rejected') {
    // Arrêt du circuit en cours (comme un refus), pour corriger puis renvoyer
    if (!['admin', 'superadmin'].includes(req.user.role)) throw httpError(403, 'Le brouillard est en cours de signature : seul un administrateur peut l’arrêter pour le rouvrir.');
    await doc.update({ status: 'rejected', metadata: { ...(doc.metadata || {}), brouillardRouvert: true } });
    await Workflow.update({ status: 'rejected' }, { where: { documentId: doc.id, status: { [Op.in]: ['pending', 'queued'] } } });
  }
  await m.update({ statut: 'ouvert', documentId: null, clotureAt: null, clotureParNom: null });
  audit(req, 'BROUILLARD_REOUVERTURE', m.id, { documentId: doc?.id || null });
  res.json(await moisJson(req, m));
}, { write: true });

// DELETE /api/brouillard-caisse/:id — superadmin seulement : le mois et toutes ses lignes.
// Un circuit de signature en cours est arrêté ; le document déjà créé reste dans la GED.
export const supprimerMois = guard(async (req, res) => {
  if (!req.droitsBrouillard.supprimer) throw httpError(403, 'Seul le superadmin peut supprimer un brouillard de caisse.');
  const m = await chargerMois(req, req.params.id);
  const doc = m.documentId ? await Document.findOne({ where: { id: m.documentId, tenantId: req.tenantId } }) : null;
  if (doc && !['approved', 'rejected'].includes(doc.status)) {
    await doc.update({ status: 'rejected', metadata: { ...(doc.metadata || {}), brouillardSupprime: true } });
    await Workflow.update({ status: 'rejected' }, { where: { documentId: doc.id, status: { [Op.in]: ['pending', 'queued'] } } });
  }
  const nbLignes = await BrouillardLigne.destroy({ where: { tenantId: req.tenantId, moisId: m.id } });
  await BrouillardJour.destroy({ where: { tenantId: req.tenantId, moisId: m.id } });
  const info = { annee: m.annee, mois: m.mois, statut: m.statut, lignes: nbLignes, documentId: doc?.id || null };
  await m.destroy();
  audit(req, 'BROUILLARD_SUPPRESSION', m.id, info);
  res.json({ success: true, message: `Brouillard de ${libelleMois(info.annee, info.mois).toLowerCase()} supprimé (${nbLignes} ligne(s)).` });
});

// ── Feuille du jour (brouillard de caisse / payement OM) ────────────────────

function jourDemande(m, q) {
  const journal = feuilleValide(q.journal || 'caisse');
  if (!journal) throw httpError(400, 'Journal invalide (caisse, om ou regl).');
  const date = q.date;
  if (!isoDate(date) || !date.startsWith(`${m.annee}-${String(m.mois).padStart(2, '0')}-`) || Number(date.slice(8)) > nbJours(m.annee, m.mois)) {
    throw httpError(400, `La date doit être un jour de ${libelleMois(m.annee, m.mois).toLowerCase()}.`);
  }
  return { journal, date };
}

const NOM_FICHIER = { caisse: 'brouillard-caisse', om: 'payement-om', regl: 'liste-reglements' };

/** Règlements clients du jour ; signale ceux saisis après l'arrêt de la caisse (absents du folio). */
async function listeReglements(tenantId, date) {
  const folio = await CaisseFolio.findOne({ where: { tenantId, date }, attributes: ['arretAt'] });
  const arret = folio?.arretAt || null;
  const { reglements, apres } = await withSage(tenantId, (pool) => reglementsDuJour(pool, date, { arret }))
    .catch((err) => { throw err.status ? err : httpError(502, `Sage ne répond pas : ${err.message}`); });
  return { ...grouperReglements(reglements), arretAt: arret, apresArret: { n: apres.length, montant: grouperReglements(apres).total } };
}

// GET /api/brouillard-caisse/:id/reglements?date= — règlements du jour, ou total de chaque jour du mois sans date
export const getReglements = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  if (!req.query.date) {
    const jours = await withSage(req.tenantId, (pool) => reglementsParJour(pool, isoJour(m.annee, m.mois, 1), isoJour(m.annee, m.mois, nbJours(m.annee, m.mois))))
      .catch((err) => { throw err.status ? err : httpError(502, `Sage ne répond pas : ${err.message}`); });
    return res.json({ success: true, jours });
  }
  const { date } = jourDemande(m, { date: req.query.date, journal: 'regl' });
  return res.json({ success: true, date, ...(await listeReglements(req.tenantId, date)) });
});

/** Liste des règlements du jour en PDF, avec les métadonnées gardées sur le document. */
async function pdfReglements(req, date, opts = {}) {
  const liste = await listeReglements(req.tenantId, date);
  if (!liste.n) throw httpError(400, `Aucun règlement client dans Sage le ${date.split('-').reverse().join('/')}.`);
  const out = await buildReglementsPdf(date, liste, { etabliPar: fullName(req.user), ...opts });
  return { ...out, resume: { total: liste.total, nbReglements: liste.n, parJournal: liste.parJournal, arretAt: liste.arretAt } };
}

async function pdfDuJour(req, m, journal, date, opts = {}) {
  const calcul = await calculJournal(req.tenantId, m, journal);
  const jour = calcul.jours.find((j) => j.date === date);
  const out = await buildJourPdf({ annee: m.annee, mois: m.mois, caissierNom: m.caissierNom }, journal, jour, { etabliPar: fullName(req.user), ...opts });
  return { ...out, resume: { folio: Number(date.slice(8)), report: jour.report, recettes: jour.recettes, depenses: jour.depenses, solde: jour.solde } };
}

// GET /api/brouillard-caisse/:id/jour/pdf?date=&journal= — aperçu de la feuille du jour
export const getJourPdf = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  const { journal, date } = jourDemande(m, req.query);
  const envoi = (await envoisDuMois(req.tenantId, m))[journal][date];
  const opts = { provisoire: !envoi || envoi.etat === 'refuse' };
  const { buffer } = journal === 'regl' ? await pdfReglements(req, date, opts) : await pdfDuJour(req, m, journal, date, opts);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${NOM_FICHIER[journal]}-${date}.pdf"`);
  res.send(buffer);
});

// POST /api/brouillard-caisse/:id/jour/soumettre { date, journal, selections? } — feuille du jour au DG
export const soumettreJour = guard(async (req, res) => {
  const m = await chargerMois(req, req.params.id);
  const { journal, date } = jourDemande(m, req.body || {});
  // La liste des règlements vient de Sage : elle peut partir même une fois le mois clôturé
  if (journal !== 'regl') exigerOuvert(m);
  if (date > today()) throw httpError(400, 'Ce jour n’est pas encore arrivé.');
  if (journal !== 'regl') await synchroniserFolios(req.tenantId, m);
  const envoi = (await envoisDuMois(req.tenantId, m))[journal][date];
  if (envoi && envoi.etat !== 'refuse') throw httpError(409, `La feuille « ${FEUILLES_JOUR[journal]} » du ${date.split('-').reverse().join('/')} est déjà ${envoi.etat === 'signe' ? 'signée' : 'chez le DG'}.`);
  const c = await circuit(req.body?.selections || {});
  if (c.error) throw httpError(400, c.error);
  const missing = c.steps.find((st) => st.needsSelection);
  if (missing) return res.status(400).json({ success: false, message: `Choisissez le titulaire pour « ${missing.label} ».`, circuit: c });

  const pdf = journal === 'regl' ? await pdfReglements(req, date) : await pdfDuJour(req, m, journal, date);
  const fileName = `${NOM_FICHIER[journal]}-${date}-${Date.now()}.pdf`;
  await fs.writeFile(path.resolve(process.cwd(), 'uploads', fileName), pdf.buffer);
  const title = journal === 'regl' ? reglementsTitre(date) : jourTitre(journal, date);
  const document = await Document.create({
    title, fileName, originalName: fileName, filePath: `uploads/${fileName}`, fileSize: pdf.buffer.length, fileType: 'application/pdf',
    userId: req.user.id, category: BROUILLARD_CATEGORY, status: 'pending_validation',
    metadata: {
      sourceType: 'brouillard_caisse_jour', brouillardId: m.id, journal, date, ...pdf.resume,
      signatureZones: pdf.signatureZones, signaturePage: pdf.signaturePage, zonesParEtape: true,
      envoyePar: fullName(req.user),
    },
    tenantId: req.tenantId,
  });
  try {
    await createWorkflowForDocument(document, c.steps.map((st) => st.chosenId), req.tenantId);
  } catch (err) {
    await document.destroy({ force: true }).catch(() => {});
    await fs.unlink(path.resolve(process.cwd(), 'uploads', fileName)).catch(() => {});
    throw httpError(400, err.message);
  }
  const [jr] = await BrouillardJour.findOrCreate({ where: { tenantId: req.tenantId, moisId: m.id, date, journal }, defaults: { tenantId: req.tenantId, moisId: m.id, date, journal } });
  await jr.update({ documentId: document.id, envoyeAt: new Date(), envoyeParNom: fullName(req.user) });
  await AuditLog.log(req, 'UPLOAD', 'document', document.id, { title, brouillardCaisseJour: true, moisId: m.id, journal, date });
  audit(req, 'BROUILLARD_JOUR_SIGNATURE', m.id, { documentId: document.id, journal, date, ...pdf.resume });
  res.status(201).json(await moisJson(req, m, {
    message: `${title} envoyé en signature : ${c.steps.map((st) => st.holders.find((h) => h.id === st.chosenId)?.name).join(' → ')}.`,
  }));
}, { write: true });

// ── Import du classeur Excel ────────────────────────────────────────────────

/** Onglets du classeur reçu : .xls (Excel 97-2003, lecteur maison) ou .xlsx (exceljs). */
async function feuillesDuFichier(buffer) {
  if (estXls(buffer)) {
    try { return lireXls(buffer); } catch (err) { throw httpError(400, err.status ? err.message : 'Classeur .xls illisible.'); }
  }
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw httpError(400, 'Fichier illisible : choisissez le classeur Excel du brouillard (.xls ou .xlsx).'); }
  return feuillesExcelJs(wb);
}

// POST /api/brouillard-caisse/import?appliquer=1&remplacer=1 (fichier : champ « file », .xls ou .xlsx)
export const importer = guard(async (req, res) => {
  if (!req.file) throw httpError(400, 'Choisissez le classeur Excel du brouillard (.xls ou .xlsx).');
  const lu = lireClasseur(await feuillesDuFichier(req.file.buffer), { aujourdhui: today() });
  const existant = await BrouillardMois.findOne({ where: { tenantId: req.tenantId, annee: lu.annee, mois: lu.mois } });
  const nbExistantes = existant ? await BrouillardLigne.count({ where: { tenantId: req.tenantId, moisId: existant.id, journal: 'caisse' } }) : 0;
  const recettes = lu.lignes.filter((l) => l.type === 'recette').reduce((a, l) => a + l.montant, 0);
  const depenses = lu.lignes.filter((l) => l.type === 'depense').reduce((a, l) => a + l.montant, 0);
  const apercu = {
    annee: lu.annee, mois: lu.mois, libelle: libelleMois(lu.annee, lu.mois), caissier: lu.caissier, soldeOuverture: lu.soldeOuverture,
    lignes: lu.lignes.length, recettes, depenses, soldeFinal: lu.soldeOuverture + recettes - depenses, jours: lu.jours,
    avertissements: lu.avertissements, existant: existant ? { id: existant.id, statut: existant.statut, lignes: nbExistantes } : null,
  };
  if (req.query.appliquer !== '1') return res.json({ success: true, apercu });

  if (existant && existant.statut !== 'ouvert') throw httpError(409, `Le brouillard de ${apercu.libelle.toLowerCase()} est clôturé : il ne peut pas être remplacé.`);
  if (existant && nbExistantes && req.query.remplacer !== '1') throw httpError(409, `Le brouillard de ${apercu.libelle.toLowerCase()} a déjà ${nbExistantes} ligne(s) : confirmez le remplacement.`);
  const m = existant || await BrouillardMois.create({ tenantId: req.tenantId, annee: lu.annee, mois: lu.mois, soldeOuverture: lu.soldeOuverture });
  if (existant) {
    if (Object.keys((await envoisDuMois(req.tenantId, m)).caisse).length) throw httpError(409, 'Des feuilles du jour de ce mois sont déjà parties chez le DG : le classeur ne peut plus remplacer le brouillard.');
    await BrouillardLigne.destroy({ where: { tenantId: req.tenantId, moisId: m.id, journal: 'caisse' } });
  }
  await m.update({ soldeOuverture: lu.soldeOuverture, caissierNom: lu.caissier || m.caissierNom || fullName(req.user), importeDe: clean(req.file.originalname, 200) || 'classeur Excel', sageLuAt: new Date() });
  const ordres = new Map();
  await BrouillardLigne.bulkCreate(lu.lignes.map((l) => {
    const o = (ordres.get(l.date) || 0) + 1;
    ordres.set(l.date, o);
    return { ...l, tenantId: req.tenantId, moisId: m.id, ordre: o, saisiParNom: 'Import Excel' };
  }));
  audit(req, 'BROUILLARD_IMPORT', m.id, { fichier: req.file.originalname, ...apercu, remplace: !!existant });
  res.status(201).json(await moisJson(req, m, { apercu }));
}, { write: true });
