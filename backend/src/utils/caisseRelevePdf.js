// backend/src/utils/caisseRelevePdf.js
// Relevé de caisse du jour (22/12/2026), sur le modèle papier « RELEVE DE CAISSE
// DU JJ MM AAAA » (A4 portrait) : les rubriques du haut du folio (PHARMA, LABO,
// CLIENT COMPTANT, CAUTION, RESTE A PAYER…) et leur TOTAL ; cadre de signature
// du DG en bas à gauche, là où se pose le cachet.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { montantEnLettres } from './montantEnLettres.js';
import { fmtDateFolio } from './caisseFolioPdf.js';

const W = 595.28, H = 841.89, M = 40;
const INK = rgb(0.11, 0.13, 0.17);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.55, 0.57, 0.6);
const BRAND = rgb(0.106, 0.227, 0.42);

export const releveTitre = (date) => `Relevé de caisse du ${fmtDateFolio(date)}`;

const fmtNum = (n) => Number(n || 0).toLocaleString('fr-FR', { maximumFractionDigits: 0 }).replace(/[  ]/g, ' ');
const fmtStamp = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');

/** Les rubriques du relevé : celles du haut du folio (lues dans Sage), dans le même ordre. */
export function rubriquesReleve(calc) {
  const rubriques = (calc?.lignes || []).filter((l) => l.origine === 'sage').map((l) => ({ libelle: l.libelle, montant: l.montant }));
  return { rubriques, total: rubriques.reduce((s, r) => s + r.montant, 0) };
}

/**
 * @param {{ date, caissierNom, statut, arret? }} f  arret = « HH h MM », heure d'arrêt de la caisse
 * @param {{ rubriques: {libelle, montant}[], total: number }} r
 * @returns {Promise<{ buffer, signatureZones, signaturePage, pageCount }>}
 */
export async function buildRelevePdf(f, r, { label = 'Directeur Général', genereLe = new Date() } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(releveTitre(f.date));
  pdf.setProducer('GED — relevé de caisse');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([W, H]);
  const text = (s, x, y, { size = 11, b = false, color = INK, align = 'left', maxW } = {}) => {
    const fnt = b ? bold : font;
    let str = safe(s);
    if (maxW) while (str.length > 1 && fnt.widthOfTextAtSize(str, size) > maxW) str = `${str.slice(0, -2)}…`;
    const w = fnt.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y, size, font: fnt, color });
  };

  // En-tête
  text('HSJM', W / 2, H - M - 26, { size: 26, b: true, color: BRAND, align: 'center' });
  text('Hôpital Saint Jean de Malte  ·  B.P. 56 Njombé', W / 2, H - M - 40, { size: 8, color: MUTED, align: 'center' });
  text(`RELEVE DU ${fmtDateFolio(f.date)}`, W / 2, H - 150, { size: 15, b: true, align: 'center' });

  // Rubriques
  const XL = 170, XR = W - 90;
  let y = H - 230;
  const pas = r.rubriques.length > 9 ? 26 : 40;
  if (!r.rubriques.length) { text('Aucune recette lue dans Sage pour ce jour', XL, y, { color: MUTED }); y -= pas; }
  for (const l of r.rubriques) {
    text(l.libelle, XL, y, { maxW: XR - XL - 110 });
    text(fmtNum(l.montant), XR, y, { align: 'right' });
    y -= pas;
  }
  y -= 30;
  page.drawLine({ start: { x: XL, y: y + 22 }, end: { x: XR, y: y + 22 }, thickness: 0.8, color: LINE });
  text('TOTAL', XL, y, { b: true, size: 12 });
  text(fmtNum(r.total), XR, y, { b: true, size: 12, align: 'right' });
  // Montant en lettres, sur plusieurs lignes si besoin
  const mots = `Arrêté le présent relevé à la somme de : ${montantEnLettres(r.total)}`.split(' ');
  let ligne = '', yl = y - 24;
  for (const m of mots) {
    const essai = ligne ? `${ligne} ${m}` : m;
    if (ligne && font.widthOfTextAtSize(safe(essai), 8.5) > XR - XL) { text(ligne, XL, yl, { size: 8.5, color: MUTED }); yl -= 12; ligne = m; } else ligne = essai;
  }
  if (ligne) text(ligne, XL, yl, { size: 8.5, color: MUTED });

  // Cadre de signature du DG (bas à gauche, comme le cachet sur le papier)
  const zw = 230, zh = 110, zx = M, zy = M + 60;
  text(`Caissier(ère) : ${f.caissierNom || '—'}`, XR, zy + zh + 6, { size: 9, color: MUTED, align: 'right', maxW: 220 });
  if (f.arret) text(`Caisse arrêtée à ${f.arret}`, XR, zy + zh - 8, { size: 9, color: MUTED, align: 'right', maxW: 220 });
  text(label.toUpperCase(), zx + zw / 2, zy + zh + 6, { size: 9.5, b: true, align: 'center', maxW: zw });
  page.drawRectangle({ x: zx, y: zy, width: zw, height: zh, borderColor: LINE, borderWidth: 0.8 });
  const signatureZones = [{ index: 1, label, x: zx, y: zy, width: zw, height: zh }];

  text(`${releveTitre(f.date)}${f.statut === 'envoye' ? '' : '  ·  PROVISOIRE'}  ·  généré par la GED le ${fmtStamp(genereLe)}`, M, M - 18, { size: 7, color: MUTED });
  const bytes = await pdf.save({ useObjectStreams: false });
  return { buffer: Buffer.from(bytes), signatureZones, signaturePage: 0, pageCount: 1 };
}
