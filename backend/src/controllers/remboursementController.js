// backend/src/controllers/remboursementController.js
// Demandes de remboursement des patients (09/12/2026). Avant : la secrétaire
// imprimait la facture « en négatif » et la portait à la comptable. Maintenant :
// elle cherche le patient, choisit la facture négative lue dans Sage (montant non
// modifiable), indique à qui remettre l'argent, et la GED envoie la demande à la
// comptable. Depuis « Mes tâches », la comptable crée la pièce de caisse déjà
// remplie ; la demande est jointe en tête de la pièce (justificatif) et suit le
// circuit habituel DG → Comptable → Caissière.
// Accès : poste « Demandes de remboursement » (secrétaires), poste Comptable,
// administrateurs.
import fs from 'fs/promises';
import path from 'path';
import { Op } from 'sequelize';
import { TenantIntegration, Document, AuditLog } from '../models/index.js';
import { decryptSecret } from '../utils/secretBox.js';
import { SAGE_DEFAULTS } from '../utils/integrations.js';
import { openSagePool } from '../utils/sageFactureSync.js';
import { loadSageFacture } from '../utils/sageFactureData.js';
import { getPosteHoldersForAssignment, getUserPosteCodes } from '../utils/posteResolver.js';
import { createWorkflowForDocument } from '../utils/workflowEngine.js';
import { JOURNAL_CAISSE_DEPENSE } from '../utils/pieceCaisseSage.js';
import {
  REMBOURSEMENT_CATEGORY, REMBOURSEMENT_POSTE, listFacturesNegatives, montantARembourser, dejaVerse, normPiece, isPiece,
} from '../utils/sageRemboursement.js';
import { buildRemboursementPdf, remboursementTitre } from '../utils/remboursementPdf.js';

const fullName = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
const httpError = (status, message) => Object.assign(new Error(message), { status });
const texte = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Ce que l'utilisateur peut faire : demander (secrétaires), voir toutes les demandes (comptable). */
export async function droitsRemboursement(user) {
  if (!user) return { demander: false, toutVoir: false };
  if (['superadmin', 'admin'].includes(user.role)) return { demander: true, toutVoir: true };
  const postes = await getUserPosteCodes(user.id);
  return { demander: postes.includes(REMBOURSEMENT_POSTE), toutVoir: postes.includes('comptable') };
}

const guard = (fn, { demander = false } = {}) => async (req, res) => {
  try {
    const droits = await droitsRemboursement(req.user);
    if (demander ? !droits.demander : !(droits.demander || droits.toutVoir)) {
      return res.status(403).json({ success: false, message: 'Réservé au poste « Demandes de remboursement » (Admin › Postes & Fonctions).' });
    }
    req.droitsRemboursement = droits;
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Remboursements :', err);
    res.status(err.status || 502).json({ success: false, message: err.status ? err.message : (err.message || 'Sage injoignable.') });
  }
};

async function withSage(tenantId, fn) {
  const row = await TenantIntegration.findOne({ where: { tenantId, kind: 'sage' } });
  if (!row) throw httpError(400, 'Connexion Sage non réglée (Paramètres › Intégrations).');
  const pool = await openSagePool({ ...SAGE_DEFAULTS, ...row.config }, decryptSecret(row.secretEncrypted));
  try { return await fn(pool, row.config || {}); } finally { await pool.close().catch(() => {}); }
}

/** Facture négative lue dans Sage, avec le montant à rendre ; erreur claire sinon. */
async function lireFacture(tenantId, pieceInput) {
  const piece = normPiece(pieceInput);
  if (!isPiece(piece)) throw httpError(400, 'Numéro de facture invalide (ex. FA00000327165).');
  const f = await withSage(tenantId, (pool) => loadSageFacture(pool, piece));
  if (!f) throw httpError(404, `La facture ${piece} n’existe pas dans Sage.`);
  const montant = montantARembourser(f.netAPayer);
  if (!montant) throw httpError(400, `La facture ${piece} n’est pas négative dans Sage (net à payer ${Math.round(f.netAPayer).toLocaleString('fr-FR')} FCFA) : rien à rembourser.`);
  return { f, montant };
}

const demandesDe = (tenantId, pieces) => Document.findAll({
  where: { tenantId, category: REMBOURSEMENT_CATEGORY, metadata: { sourceType: 'sage_remboursement', piece: { [Op.in]: pieces } }, status: { [Op.ne]: 'rejected' } },
  attributes: ['id', 'status', 'metadata', 'createdAt'],
});

async function comptables() {
  return (await getPosteHoldersForAssignment('comptable')).map((u) => ({ id: u.id, name: fullName(u) }));
}

// GET /api/remboursements/factures?q= — factures négatives (90 derniers jours, ou recherche)
export const listFactures = guard(async (req, res) => {
  const factures = await withSage(req.tenantId, (pool, config) =>
    listFacturesNegatives(pool, { q: req.query.q, journal: String(config.caisseDepenseJournal || JOURNAL_CAISSE_DEPENSE).trim() }));
  const docs = factures.length ? await demandesDe(req.tenantId, factures.map((f) => f.piece)) : [];
  const parPiece = new Map(docs.map((d) => [d.metadata?.piece, { id: d.id, status: d.status, demandeur: d.metadata?.demandeur, date: d.createdAt }]));
  res.json({ success: true, factures: factures.map((f) => ({ ...f, demande: parPiece.get(f.piece) || null })) });
}, { demander: true });

// GET /api/remboursements/factures/:piece — la facture détaillée, la demande déjà faite, les comptables
export const getFacture = guard(async (req, res) => {
  const { f, montant } = await lireFacture(req.tenantId, req.params.piece);
  const [deja] = await demandesDe(req.tenantId, [f.piece]);
  res.json({ success: true, facture: { ...f, montant }, demande: deja ? { id: deja.id, status: deja.status, demandeur: deja.metadata?.demandeur } : null, comptables: await comptables() });
}, { demander: true });

const donneesDemande = (req, f) => ({
  beneficiaire: texte(req.body?.beneficiaire ?? req.query.beneficiaire, 80) || f.patient.nom || f.patient.compteTiers,
  motif: texte(req.body?.motif ?? req.query.motif, 160),
  demandeur: fullName(req.user),
});

// GET /api/remboursements/factures/:piece/pdf?beneficiaire=&motif= — aperçu, rien n'est créé
export const getFacturePdf = guard(async (req, res) => {
  const { f, montant } = await lireFacture(req.tenantId, req.params.piece);
  const { buffer } = await buildRemboursementPdf(f, { montant, ...donneesDemande(req, f) });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="remboursement-${f.piece}.pdf"`);
  res.send(buffer);
}, { demander: true });

// POST /api/remboursements/factures/:piece { beneficiaire, motif, comptableId }
export const envoyer = guard(async (req, res) => {
  const { f, montant } = await lireFacture(req.tenantId, req.params.piece);
  const [deja] = await demandesDe(req.tenantId, [f.piece]);
  if (deja) return res.status(409).json({ success: false, message: `Un remboursement a déjà été demandé pour la facture ${f.piece} (par ${deja.metadata?.demandeur || 'une collègue'}).`, documentId: deja.id });
  const liste = await comptables();
  if (!liste.length) throw httpError(400, 'Aucun titulaire pour le poste « Comptable » (Admin › Postes & Fonctions).');
  const comptable = liste.length === 1 ? liste[0] : liste.find((c) => c.id === req.body?.comptableId);
  if (!comptable) return res.status(400).json({ success: false, message: 'Choisissez la comptable qui recevra la demande.', comptables: liste });

  const d = donneesDemande(req, f);
  const pdf = await buildRemboursementPdf(f, { montant, ...d });
  const fileName = `REMB-${f.piece}-${Date.now()}.pdf`;
  await fs.writeFile(path.resolve(process.cwd(), 'uploads', fileName), pdf.buffer);
  const title = remboursementTitre(f, montant);
  const document = await Document.create({
    title, fileName, originalName: `remboursement-${f.piece}.pdf`, filePath: `uploads/${fileName}`, fileSize: pdf.buffer.length, fileType: 'application/pdf',
    userId: req.user.id, category: REMBOURSEMENT_CATEGORY, status: 'pending_validation',
    metadata: {
      sourceType: 'sage_remboursement', piece: f.piece, dateFacture: f.dateFacture, service: f.reference,
      compteTiers: f.patient.compteTiers, patient: f.patient.nom, dateEntree: f.patient.dateEntree, dateSortie: f.patient.dateSortie,
      totalTTC: f.totalTTC, avance: dejaVerse(f.totalTTC, f.netAPayer), netAPayer: f.netAPayer, montant,
      beneficiaire: d.beneficiaire, motif: d.motif || null, demandeur: d.demandeur,
    },
    tenantId: req.tenantId,
  });
  try {
    await createWorkflowForDocument(document, [comptable.id], req.tenantId);
  } catch (err) {
    await document.destroy({ force: true }).catch(() => {});
    await fs.unlink(path.resolve(process.cwd(), 'uploads', fileName)).catch(() => {});
    throw httpError(400, err.message);
  }
  await AuditLog.log(req, 'UPLOAD', 'document', document.id, { title, remboursementFacture: f.piece, montant });
  res.status(201).json({ success: true, documentId: document.id, message: `Demande envoyée à ${comptable.name} : ${montant.toLocaleString('fr-FR')} FCFA à rembourser (facture ${f.piece}).` });
}, { demander: true });

// GET /api/remboursements/demandes — mes demandes (secrétaire) ou toutes (comptable, admins), avec leur pièce de caisse
export const listDemandes = guard(async (req, res) => {
  const where = { tenantId: req.tenantId, category: REMBOURSEMENT_CATEGORY };
  if (!req.droitsRemboursement.toutVoir) where.userId = req.user.id;
  const demandes = await Document.findAll({ where, attributes: ['id', 'title', 'status', 'metadata', 'createdAt'], order: [['createdAt', 'DESC']], limit: 300 });
  const pcs = demandes.length ? await Document.findAll({
    where: { tenantId: req.tenantId, category: 'Pièce de caisse', status: { [Op.ne]: 'rejected' }, metadata: { linkedDocumentId: { [Op.in]: demandes.map((d) => d.id) } } },
    attributes: ['id', 'status', 'archived', 'metadata'],
  }) : [];
  const pcDe = new Map(pcs.map((p) => [p.metadata?.linkedDocumentId, { id: p.id, status: p.status, numero: p.metadata?.numero || null, payee: !!(p.metadata?.paye || p.archived) }]));
  res.json({
    success: true, toutVoir: req.droitsRemboursement.toutVoir,
    demandes: demandes.map((d) => ({
      id: d.id, status: d.status, date: d.createdAt, piece: d.metadata?.piece, patient: d.metadata?.patient, compteTiers: d.metadata?.compteTiers,
      montant: d.metadata?.montant, beneficiaire: d.metadata?.beneficiaire, demandeur: d.metadata?.demandeur, pieceDeCaisse: pcDe.get(d.id) || null,
    })),
  });
});
