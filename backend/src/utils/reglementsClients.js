// backend/src/utils/reglementsClients.js
// « Liste des règlements » clients du jour (30/12/2026). La comptable l'imprimait
// dans la Gestion commerciale (Gestion des règlements › Saisie des règlements
// clients › Imprimer), l'enregistrait en PDF puis l'importait dans la GED pour la
// signature du DG. La GED la lit maintenant elle-même dans Sage (F_CREGLEMENT) et
// reprend la même présentation : règlements groupés par payeur, total par payeur,
// reports de page et total général.
import sql from 'mssql';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { heureLocale, MONTANT_ATTENTE } from './caisseFolio.js';

const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;';
const propre = (s) => String(s ?? '').trim();

/**
 * Règlements clients que Sage date de ce jour, tous journaux : la liste même que la
 * comptable imprimait. Avec `arret` (caisse arrêtée, cf. caisseFolio.js), `apres` =
 * ceux saisis après l'arrêt : ils sont dans la liste, mais pas dans le folio.
 */
export async function reglementsDuJour(pool, date, { arret = null } = {}) {
  const r = await pool.request().input('d', sql.Date, date).query(`${LECTURE}
    SELECT r.RG_No AS numero, r.JO_Num AS journal, r.CT_NumPayeur AS payeur, t.CT_Intitule AS nom, r.RG_Libelle AS libelle,
           r.RG_Reference AS reference, p.R_Intitule AS mode, r.RG_Montant AS montant, CONVERT(varchar(19), r.cbCreation, 120) AS saisi
      FROM F_CREGLEMENT r
      LEFT JOIN F_COMPTET t ON t.CT_Num = r.CT_NumPayeur
      LEFT JOIN P_REGLEMENT p ON p.cbIndice = r.N_Reglement
     WHERE r.RG_Date = @d AND r.RG_Type = 0`);
  const limite = arret ? heureLocale(arret) : null;
  const tard = (x) => Boolean(limite && x.saisi && x.saisi > limite);
  return { reglements: r.recordset, apres: r.recordset.filter(tard) };
}

/** Nombre et total des règlements de chaque jour du mois → { 'AAAA-MM-JJ': { n, montant } }. */
export async function reglementsParJour(pool, du, au) {
  const r = await pool.request().input('du', sql.Date, du).input('au', sql.Date, au).query(`${LECTURE}
    SELECT CONVERT(varchar(10), RG_Date, 23) AS date, COUNT(*) AS n, SUM(RG_Montant) AS montant
      FROM F_CREGLEMENT WHERE RG_Date >= @du AND RG_Date <= @au AND RG_Type = 0
     GROUP BY CONVERT(varchar(10), RG_Date, 23)`);
  return Object.fromEntries(r.recordset.map((x) => [x.date, { n: Number(x.n), montant: Math.round(Number(x.montant) || 0) }]));
}

/** Groupe par payeur (ordre des comptes, puis des règlements) et totalise. */
export function grouperReglements(reglements) {
  const parPayeur = new Map();
  const journaux = new Map();
  let total = 0; let attente = 0;
  const tries = [...reglements].sort((a, b) => {
    const x = propre(a.payeur), y = propre(b.payeur);
    return x < y ? -1 : x > y ? 1 : Number(a.numero) - Number(b.numero);
  });
  for (const r of tries) {
    const payeur = propre(r.payeur);
    const montant = Math.round(Number(r.montant) || 0);
    const g = parPayeur.get(payeur) || { payeur, nom: propre(r.nom), total: 0, lignes: [] };
    const mode = propre(r.mode);
    g.lignes.push({ journal: propre(r.journal), libelle: propre(r.libelle), reference: propre(r.reference), mode, montant });
    g.total += montant;
    parPayeur.set(payeur, g);
    // Total par journal : c'est lui qui se compare au brouillard (CAI1) et au payement OM
    const j = propre(r.journal) || '—';
    journaux.set(j, (journaux.get(j) || 0) + montant);
    total += montant;
    if (montant === MONTANT_ATTENTE) attente += 1;
  }
  return {
    groupes: [...parPayeur.values()], total, n: tries.length, attente,
    parJournal: [...journaux.entries()].map(([journal, montant]) => ({ journal, montant })).sort((a, b) => a.journal.localeCompare(b.journal)),
  };
}

// ── PDF ─────────────────────────────────────────────────────────────────────
const W = 595.28, H = 841.89;
const NOIR = rgb(0, 0, 0);
const DISCRET = rgb(0.45, 0.45, 0.45);
const G = 23, D = 563; // marges de la liste Sage
const COL = { journal: 64, libelle: 106, nom: 130, reference: 262, mode: 369 };
const HAUT = H - 156, BAS = 62, PAS = 12.2;
const ZONE = { width: 220, height: 92 };

const fmt = (n) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 0 }).replace(/[\u00a0\u202f]/g, ' ').replace('\u2212', '-');
const jjmmaa = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');

export const reglementsTitre = (date) => `Liste des règlements du ${date.split('-').reverse().join('/')}`;

/**
 * @param {string} date  AAAA-MM-JJ
 * @param {ReturnType<typeof grouperReglements>} liste
 * @returns {Promise<{ buffer, signatureZones, signaturePage, pageCount }>}
 */
export async function buildReglementsPdf(date, liste, { societe = 'HOPITAL ST JEAN DE MALTE', etabliPar = null, genereLe = new Date(), provisoire = false } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(reglementsTitre(date));
  pdf.setProducer('GED — liste des règlements clients');
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const gras = await pdf.embedFont(StandardFonts.HelveticaBold);
  const tirage = heureLocale(genereLe);
  let page; let y;
  const text = (s, x, yy, { size = 9, font = normal, color = NOIR, align = 'left', maxW, mini } = {}) => {
    let str = safe(s);
    // Libellé long : écrit plus petit (jusqu'à `mini`) avant d'être coupé
    if (maxW && mini) while (size > mini && font.widthOfTextAtSize(str, size) > maxW) size -= 0.25;
    if (maxW) while (str.length > 1 && font.widthOfTextAtSize(str, size) > maxW) str = `${str.slice(0, -2)}…`;
    const w = font.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font, color });
  };

  const nouvellePage = () => {
    page = pdf.addPage([W, H]);
    text('Liste des règlements', W / 2 - 3, H - 47, { size: 17.5, font: gras, align: 'center' });
    text(societe, G, H - 62, { font: gras });
    text('Tenue de compte : FCFA', 434, H - 62);
    text('Sage 100 Gestion commerciale, lu par la GED', G, H - 86);
    text(`Date de tirage ${jjmmaa(tirage)} à ${tirage.slice(11)}`, 277, H - 86);
    text(`Page : ${pdf.getPageCount()}`, D - 6, H - 86, { align: 'right' });
    const t1 = H - 110, t2 = H - 121;
    text('Date', 31, t1, { font: gras });
    text('Code', 84, t1, { font: gras, align: 'center' }); text('journal', 84, t2, { font: gras, align: 'center' });
    text('Libellé', 179, t1, { font: gras, align: 'center' });
    text('Référence', 316, t1, { font: gras, align: 'center' });
    text('Mode', 429, t1, { font: gras, align: 'center' }); text('règlement', 429, t2, { font: gras, align: 'center' });
    text('Montant', D - 17, t1, { font: gras, align: 'right' });
    y = HAUT;
  };
  let cumul = 0;
  const place = (lignes = 1) => {
    if (y - (lignes - 1) * PAS >= BAS) return;
    text('A reporter', 214, BAS - 18, { font: gras }); text(fmt(cumul), D, BAS - 18, { align: 'right' });
    nouvellePage();
    text('Report', 228, y, { font: gras }); text(fmt(cumul), D, y, { align: 'right' });
    y -= PAS * 2;
  };

  nouvellePage();
  for (const g of liste.groupes) {
    place(2); // le nom du payeur ne reste pas seul en bas de page
    text(g.payeur, G, y); text(g.nom, COL.nom, y, { maxW: 330 });
    y -= PAS;
    for (const l of g.lignes) {
      place();
      text(jjmmaa(date), G, y); text(l.journal, COL.journal, y);
      text(l.libelle, COL.libelle, y, { maxW: COL.reference - COL.libelle - 5, mini: 7 });
      text(l.reference, COL.reference, y, { maxW: COL.mode - COL.reference - 5 });
      text(l.mode, COL.mode, y, { maxW: 110 });
      text(fmt(l.montant), D, y, { align: 'right' });
      cumul += l.montant;
      y -= PAS;
    }
    place();
    text(`Total  ${g.payeur}`, G + 2, y, { font: gras }); text(fmt(g.total), D, y, { font: gras, align: 'right' });
    y -= PAS;
  }

  // Total général et visa du Directeur, toujours ensemble sur la dernière page
  const hauteurFin = PAS * 4 + 14 + ZONE.height;
  if (y - hauteurFin < BAS + 60) { // 60 : place du QR code de vérification
    text('A reporter', 214, BAS - 18, { font: gras }); text(fmt(cumul), D, BAS - 18, { align: 'right' });
    nouvellePage();
    text('Report', 228, y, { font: gras }); text(fmt(cumul), D, y, { align: 'right' });
    y -= PAS;
  }
  y -= PAS;
  text('Total général', G, y, { font: gras }); text(fmt(liste.total), D, y, { font: gras, align: 'right' });
  y -= PAS * 3;
  if (etabliPar) { text('Établie par', 118, y, { align: 'center' }); text(etabliPar, 118, y - 13, { align: 'center', maxW: 180 }); }
  const cx = 453;
  text('Visa Directeur', cx, y, { font: gras, align: 'center' });
  const signatureZones = [{ index: 1, label: 'Visa Directeur', x: cx - ZONE.width / 2, y: y - 8 - ZONE.height, width: ZONE.width, height: ZONE.height }];

  if (provisoire) for (const p of pdf.getPages()) { page = p; text('APERÇU (pas encore envoyé au DG)', G, 16, { size: 7, color: DISCRET }); }
  const bytes = await pdf.save({ useObjectStreams: false });
  return { buffer: Buffer.from(bytes), signatureZones, signaturePage: pdf.getPageCount() - 1, pageCount: pdf.getPageCount() };
}
