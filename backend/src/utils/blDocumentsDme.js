// backend/src/utils/blDocumentsDme.js
// Documents signés du DME (ordonnances, bulletins d'examens) associés à chaque
// BL PHP de Sage (14/12/2026) : affichés sous chaque BL (BL PHP en attente) et
// ajoutés en annexe de la liasse de la facture (Factures PHP (Sage), circuit de
// signature).
//
// Patient : fiche(s) du DME portant le compte tiers Sage du BL, départagées
// par le nom (même règle que le Rapprochement DME : utils/dmeMatch.js).
// Document ↔ BL : selon le service du BL (DO_Ref) et la date de création du
// document. Mesuré en prod le 14/12 sur 1 302 BL : l'ordonnance d'un BL de
// pharmacie est créée le jour du BL (79 %) ou la veille (12 %) ; le bulletin
// d'un BL de laboratoire le jour même ou 1 à 3 jours avant.
import { PhpDmeDocument } from '../models/index.js';
import { matchBl, normCompte } from './dmeMatch.js';
import { lireOrdonnance, lireBulletin, listeExamens } from './dmeDocuments.js';
import { buildOrdonnancePdf, buildBulletinPdf } from './dmeDocumentsPdf.js';
import { resolveStoredFile } from './storedFiles.js';
import { dmeIndisponible, ouvrirDmeTenant } from './dmeIndex.js';
import fs from 'fs/promises';

/** Catégorie d'un BL d'après son service Sage (DO_Ref : PHCIE, PHARMA SAU, LABO, RAD…). */
export function categorieBl(service) {
  const s = String(service || '').toUpperCase();
  if (/PHARM|PHCIE/.test(s)) return 'pharmacie';
  if (/LABO|ANALYS|BIOLOG/.test(s)) return 'laboratoire';
  if (/\bRAD|IMAG|ECHO|SCAN/.test(s)) return 'imagerie';
  return null;
}

// Documents retenus par catégorie de BL : [jours avant le BL, jours après]
const REGLES = {
  pharmacie: { type: 'ordonnance', avant: 2, apres: 0 },
  laboratoire: { type: 'bulletin', sousType: 'laboratoire', avant: 3, apres: 0 },
  imagerie: { type: 'bulletin', sousType: 'imagerie', avant: 3, apres: 0 },
};

const decale = (iso, jours) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + jours); return d.toISOString().slice(0, 10); };
const cle = (d) => `${d.type}:${d.dmeId}`;

/** Le document va-t-il avec ce BL ? */
export function documentDuBl(bl, doc) {
  const r = REGLES[categorieBl(bl.service)];
  if (!r || doc.type !== r.type || (r.sousType && doc.sousType !== r.sousType)) return false;
  const jour = String(doc.date || '').slice(0, 10);
  return jour >= decale(bl.date, -r.avant) && jour <= decale(bl.date, r.apres);
}

/** Répartit les documents entre les BL ; un document peut servir à plusieurs BL. */
export function repartir(bls, docs) {
  const parBl = {};
  const utilises = new Map();
  for (const b of bls) {
    parBl[b.piece] = docs.filter((d) => documentDuBl(b, d)).map(cle);
    for (const k of parBl[b.piece]) utilises.set(k, true);
  }
  return { parBl, retenus: docs.filter((d) => utilises.has(cle(d))) };
}

/** Fiche DME du patient d'après le compte tiers et le nom Sage. */
export async function patientDuCompte(conn, compte, nomSage) {
  const k = normCompte(compte);
  if (!k) return { statut: 'absent', patient: null };
  const [rows] = await conn.query(
    `SELECT id, dossier_numero, nom, prenom, date_naissance, sexe, type_client, circuit, matricule_agent, numero_compte_sage, actif
       FROM patients WHERE UPPER(REPLACE(numero_compte_sage, ' ', '')) = ?`, [k],
  );
  const [m] = matchBl([{ compte, nomSage }], new Map([[k, rows]]));
  return { statut: m.statut, patient: ['trouve', 'trouve_nom'].includes(m.statut) ? m.patient : null };
}

/** Ordonnances SIGNÉES et bulletins (signés ou non) du patient créés entre deux dates (incluses). */
export async function documentsSignesPeriode(conn, dmePatientId, from, to) {
  const [ords] = await conn.query(
    `SELECT o.id, o.date_creation, o.signed_at, o.type_ordonnance, JSON_LENGTH(o.sceau_donnees, '$.lignes') AS n_sceau,
            (SELECT COUNT(*) FROM ordonnance_medicaments m WHERE m.ordonnance_id = o.id AND m.remplace_ligne_id IS NULL) AS n_lignes
       FROM ordonnances_pharmacie o
      WHERE o.patient_id = ? AND o.signed_at IS NOT NULL AND o.statut <> 'ANNULEE'
        AND o.date_creation >= ? AND o.date_creation < ? + INTERVAL 1 DAY
      ORDER BY o.date_creation`, [dmePatientId, from, to],
  );
  const [buls] = await conn.query(
    `SELECT id, type, examens, date_creation, IF(signe = 1, COALESCE(date_signature, date_creation), NULL) AS signe_le
       FROM bulletins_examens
      WHERE patient_id = ? AND date_creation >= ? AND date_creation < ? + INTERVAL 1 DAY
      ORDER BY date_creation`, [dmePatientId, from, to],
  );
  return [
    ...ords.map((o) => {
      const n = Number(o.n_sceau ?? o.n_lignes) || 0;
      return { type: 'ordonnance', dmeId: o.id, sousType: o.type_ordonnance || 'NORMALE', date: o.date_creation, signeLe: o.signed_at,
        titre: `Ordonnance N° ${String(o.id).padStart(6, '0')} · ${n} produit${n > 1 ? 's' : ''}` };
    }),
    ...buls.map((b) => {
      const ex = listeExamens(b.examens);
      return { type: 'bulletin', dmeId: b.id, sousType: b.type === 'imagerie' ? 'imagerie' : 'laboratoire', date: b.date_creation, signeLe: b.signe_le,
        titre: `Bulletin d'examens (${b.type === 'imagerie' ? 'imagerie' : 'laboratoire'})${ex.length ? ` · ${ex.slice(0, 3).join(', ')}${ex.length > 3 ? '…' : ''}` : ''}${b.signe_le ? '' : ' · non signé'}` };
    }),
  ];
}

/**
 * Documents du DME pour les BL d'un même patient (compte tiers).
 * bls : [{ piece, date: 'AAAA-MM-JJ', service }]
 * → { statut, patient, parBl: { piece: [clé] }, documents: [doc] }
 */
export async function documentsPourBls(conn, { compte, nomSage, bls }) {
  const { statut, patient } = await patientDuCompte(conn, compte, nomSage);
  const vides = Object.fromEntries(bls.map((b) => [b.piece, []]));
  const utiles = bls.filter((b) => REGLES[categorieBl(b.service)] && /^\d{4}-\d{2}-\d{2}$/.test(b.date || ''));
  if (!patient || !utiles.length) return { statut, patient, parBl: vides, documents: [] };
  const dates = utiles.map((b) => b.date).sort();
  const docs = await documentsSignesPeriode(conn, patient.id, decale(dates[0], -3), dates[dates.length - 1]);
  const { parBl, retenus } = repartir(bls, docs);
  return { statut, patient, parBl: { ...vides, ...parBl }, documents: retenus.map((d) => ({ ...d, cle: cle(d) })) };
}

/**
 * PDF d'un document : celui déjà rangé dans une fiche PHP s'il existe (copie
 * refaite ou, plus tard, PDF officiel du DME), sinon fabriqué à la volée.
 */
export async function pdfDuDocument(conn, tenantId, type, dmeId) {
  const range = await PhpDmeDocument.findOne({ where: { tenantId, type, dmeId } });
  // Bulletin rangé non signé : il a pu changer (ou être signé) depuis, on le refait
  const perime = range && range.source !== 'dme' && type === 'bulletin' && !range.signeLe;
  if (range && !perime) {
    const buf = await fs.readFile(resolveStoredFile(range.filePath)).catch(() => null);
    if (buf) return buf;
  }
  if (type === 'ordonnance') {
    const d = await lireOrdonnance(conn, dmeId);
    return d && d.statut !== 'ANNULEE' ? buildOrdonnancePdf({ ...d, genereLe: new Date() }) : null;
  }
  const d = await lireBulletin(conn, dmeId);
  return d ? buildBulletinPdf({ ...d, genereLe: new Date() }) : null;
}

/**
 * Annexe « documents du DME » pour la liasse d'une facture chargée par
 * loadSageFacture() : { statut, patient, documents: [{ titre, bls, buffer }] }.
 * Ne lève jamais d'erreur (la liasse passe avant) : en cas d'échec → { erreur }.
 */
export async function annexeDmeFacture(conn, tenantId, facture) {
  try {
    const bls = (facture.bl || []).map((b) => ({ piece: b.piece, date: b.date, service: b.service }));
    const r = await documentsPourBls(conn, { compte: facture.patient?.compteTiers, nomSage: facture.patient?.nom, bls });
    const documents = [];
    for (const d of r.documents) {
      const buffer = await pdfDuDocument(conn, tenantId, d.type, d.dmeId);
      if (buffer) documents.push({ titre: d.titre, date: d.date, bls: bls.filter((b) => r.parBl[b.piece]?.includes(d.cle)).map((b) => b.piece), buffer });
    }
    return { statut: r.statut, patient: r.patient, documents };
  } catch (err) {
    console.error(`[Liasse ${facture?.piece}] documents du DME :`, err.message);
    return { erreur: err.message, documents: [] };
  }
}

/** Annexe DME de la liasse si le DME est branché pour ce tenant ; sinon null (sans erreur). */
export async function annexeDmeSiDisponible(tenantId, facture) {
  try {
    if (await dmeIndisponible(tenantId)) return null;
    const conn = await ouvrirDmeTenant(tenantId);
    try { return await annexeDmeFacture(conn, tenantId, facture); } finally { await conn.end().catch(() => {}); }
  } catch (err) {
    console.error(`[Liasse ${facture?.piece}] DME injoignable :`, err.message);
    return null;
  }
}
