// backend/src/utils/brouillardJourPdf.js
// Feuille du jour (24/12/2026) que la comptable tenait sous Excel et faisait viser
// par le DG : « BROUILLARD DE CAISSE » ou « PAYEMENT OM », Folio N° = jour du mois.
// Report de la veille, opérations avec solde courant, totaux du folio, totaux
// cumulés du mois, mémo du jour ; une seule signature : le Directeur.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { montantEnLettres } from './montantEnLettres.js';
import { MOIS, JOURNAUX } from './brouillardCaisse.js';

const W = 595.28, H = 841.89, M = 36;
const INK = rgb(0.11, 0.13, 0.17);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.88);
const BRAND = rgb(0.106, 0.227, 0.42);
const SOFT = rgb(0.95, 0.96, 0.98);
const RED = rgb(0.72, 0.15, 0.15);
const BLANC = rgb(1, 1, 1);

export const TITRES_PDF = { caisse: 'BROUILLARD DE CAISSE', om: 'PAYEMENT OM' };
const fmtNum = (n) => (n == null ? '' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 0 }).replace(/[  ]/g, ' '));
const fmtDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fmtJour = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtStamp = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');

/** Titre du document de la GED : « Brouillard de caisse du 23/12/2026 ». */
export const jourTitre = (journal, date) => `${JOURNAUX[journal]} du ${fmtDate(date)}`;

/**
 * @param {{ annee, mois, caissierNom }} m
 * @param {'caisse'|'om'} journal
 * @param {{ date, report, recettes, depenses, solde, lignes }} jour  (un jour de calculer())
 * @param {{ recettes, depenses }} cumul  cumul du mois jusqu'au jour (cumulAu)
 * @returns {Promise<{ buffer, signatureZones, signaturePage, pageCount }>}
 */
export async function buildJourPdf(m, journal, jour, cumul, { etabliPar = null, genereLe = new Date(), provisoire = false } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(jourTitre(journal, jour.date));
  pdf.setProducer('GED — brouillard de caisse journalier');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = [];
  let page, y;
  const text = (s, x, yy, { size = 9, b = false, color = INK, align = 'left', maxW } = {}) => {
    const fnt = b ? bold : font;
    let str = safe(s);
    if (maxW) while (str.length > 1 && fnt.widthOfTextAtSize(str, size) > maxW) str = `${str.slice(0, -2)}…`;
    const w = fnt.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font: fnt, color });
  };
  const box = (x, yy, w, h, { fill, border = LINE, bw = 0.8 } = {}) => page.drawRectangle({ x, y: yy, width: w, height: h, color: fill, borderColor: border, borderWidth: bw });
  const n = Number(jour.date.slice(8));
  const BAS = M + 24;

  // Colonnes : N° pièce, libellé, (code compta pour la caisse), recettes, dépenses, solde
  const cols = [
    { t: 'N° pièce', w: 54 }, { t: 'Libellés des opérations', w: 0 },
    ...(journal === 'caisse' ? [{ t: 'Code', w: 46 }] : []),
    { t: 'Recettes', w: 78, right: true }, { t: 'Dépenses', w: 78, right: true }, { t: 'Solde', w: 86, right: true },
  ];
  const libre = W - 2 * M - cols.reduce((s, c) => s + c.w, 0);
  const cs = cols.map((c) => ({ ...c, w: c.w || libre }));
  const xs = cs.reduce((acc, c, i) => { acc.push(i ? acc[i - 1] + cs[i - 1].w : M); return acc; }, []);
  const tete = () => {
    box(M, y - 16, W - 2 * M, 16, { fill: BRAND, border: BRAND });
    cs.forEach((c, i) => text(c.t, c.right ? xs[i] + c.w - 4 : xs[i] + 4, y - 11, { size: 7.5, b: true, color: BLANC, align: c.right ? 'right' : 'left' }));
    y -= 16;
  };
  const ligne = (vals, { b = false, fill, h = 14 } = {}) => {
    if (fill) box(M, y - h, W - 2 * M, h, { fill, border: fill, bw: 0 });
    cs.forEach((c, i) => {
      const v = vals[i];
      if (v == null || v === '') return;
      const s = typeof v === 'object' ? v.s : v;
      text(s, c.right ? xs[i] + c.w - 4 : xs[i] + 4, y - h + 4.2, { size: 8.5, b, color: (typeof v === 'object' && v.color) || INK, align: c.right ? 'right' : 'left', maxW: c.w - 6 });
    });
    y -= h;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: LINE });
  };
  const rangee = ({ piece = '', libelle = '', code = '', recette = '', depense = '', solde = '' }) => (journal === 'caisse'
    ? [piece, libelle, code, recette, depense, solde] : [piece, libelle, recette, depense, solde]);

  const entete = (suite) => {
    page = pdf.addPage([W, H]); pages.push(page); y = H - M;
    text('HÔPITAL SAINT JEAN DE MALTE', M, y - 12, { size: 12, b: true, color: BRAND });
    text('B.P. 56 Njombé', M, y - 25, { size: 8.5, color: MUTED });
    text(`Exercice ${m.annee}`, M, y - 37, { size: 8.5, color: MUTED });
    const infos = [['Exercice', String(m.annee)], ['Mois de', MOIS[m.mois - 1]], ['Folio N°', String(n)], ['Caissier', m.caissierNom || '—']];
    infos.forEach(([k, v], i) => {
      text(`${k} :`, W - M - 120, y - 12 - i * 12, { size: 8.5, color: MUTED });
      text(v, W - M, y - 12 - i * 12, { size: 8.5, b: true, align: 'right', maxW: 110 });
    });
    y -= 68;
    text(TITRES_PDF[journal] + (suite ? ' (suite)' : ''), W / 2, y, { size: 16, b: true, align: 'center' });
    text(fmtJour(jour.date) + (provisoire ? '  ·  APERÇU (pas encore envoyé au DG)' : ''), W / 2, y - 15, { size: 9, color: MUTED, align: 'center' });
    y -= 28;
    tete();
  };

  entete(false);
  ligne(rangee({ piece: 'D', libelle: n === 1 ? 'Report du mois précédent' : `Report du ${String(n - 1).padStart(2, '0')}`, solde: fmtNum(jour.report) }), { fill: SOFT, b: true });
  for (const l of jour.lignes) {
    if (y - 14 < BAS + 150) entete(true);
    ligne(rangee({
      piece: l.piece || (/^recette du/i.test(l.libelle || '') ? 'D' : ''), libelle: l.libelle, code: l.codeCompta || '',
      recette: l.type === 'recette' ? fmtNum(l.montant) : '', depense: l.type === 'depense' ? { s: fmtNum(l.montant), color: RED } : '',
      solde: { s: fmtNum(l.solde), color: l.solde < 0 ? RED : INK },
    }));
  }
  if (!jour.lignes.length) ligne(rangee({ libelle: { s: 'Aucune opération ce jour', color: MUTED }, solde: fmtNum(jour.solde) }));
  if (y - 150 < BAS) entete(true);
  ligne(rangee({ libelle: 'TOTAUX FOLIO', recette: fmtNum(jour.recettes), depense: { s: fmtNum(jour.depenses), color: RED }, solde: fmtNum(jour.solde) }), { b: true, fill: SOFT, h: 16 });
  ligne(rangee({ piece: String(n), libelle: 'TOTAUX CUMULÉS', recette: fmtNum(cumul.recettes), depense: { s: fmtNum(cumul.depenses), color: RED }, solde: fmtNum(jour.solde) }), { b: true, fill: SOFT, h: 16 });
  y -= 10;
  const net = jour.recettes - jour.depenses;
  text(`Mémo du jour : recettes ${fmtNum(jour.recettes)}  −  dépenses ${fmtNum(jour.depenses)}  =  ${fmtNum(net)} FCFA`, M, y, { size: 8.5, color: MUTED });
  y -= 13;
  text(`Solde au soir du ${fmtDate(jour.date)} : ${jour.solde < 0 ? 'moins ' : ''}${montantEnLettres(Math.abs(jour.solde))} (${fmtNum(jour.solde)} FCFA)`, M, y, { size: 9, b: true, maxW: W - 2 * M });
  y -= 22;

  // Visa : le Directeur seul ; la comptable qui a établi la feuille est nommée
  if (etabliPar) text(`Établi par : ${etabliPar}`, M, y - 10, { size: 8.5, color: MUTED });
  const zw = 220, zh = 88, zx = W - M - zw;
  text('VISA DIRECTEUR', zx + zw / 2, y - 10, { size: 8.5, b: true, align: 'center' });
  box(zx, y - 16 - zh, zw, zh);
  const signatureZones = [{ index: 1, label: 'Visa Directeur', x: zx, y: y - 16 - zh, width: zw, height: zh }];
  const signaturePage = pages.length - 1;

  const stamp = fmtStamp(genereLe);
  pages.forEach((pg, i) => {
    page = pg;
    page.drawLine({ start: { x: M, y: M + 12 }, end: { x: W - M, y: M + 12 }, thickness: 0.5, color: LINE });
    text(`${jourTitre(journal, jour.date)}  ·  généré par la GED le ${stamp}`, M, M + 2, { size: 7.5, color: MUTED });
    text(`Page ${i + 1} / ${pages.length}`, W - M, M + 2, { size: 7.5, color: MUTED, align: 'right' });
  });
  const bytes = await pdf.save({ useObjectStreams: false });
  return { buffer: Buffer.from(bytes), signatureZones, signaturePage, pageCount: pages.length };
}
