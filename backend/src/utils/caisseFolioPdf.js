// backend/src/utils/caisseFolioPdf.js
// PDF du folio de caisse journalier (15/12/2026), sur le modèle papier
// « CAISSE DU JJ MM AAAA » (A4 paysage) : DATE | NUMEROS | LIBELLE | RECETTES |
// DEPENSES | SOLDE, rubriques Sage, recettes manuelles, dépenses, TOTAUX CUMULES,
// VERSEMENT, PAYEMENT OM CAUTION, PAYEMENT OM CLIENTS COMPTANT, versements saisis, VERSEMENT NET ;
// cadre de signature du DG en bas à gauche (là où se pose le cachet).
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { montantEnLettres } from './montantEnLettres.js';

const W = 841.89, H = 595.28, M = 30;
const INK = rgb(0.11, 0.13, 0.17);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.55, 0.57, 0.6);
const BRAND = rgb(0.106, 0.227, 0.42);
const RED = rgb(0.72, 0.15, 0.15);

export const folioSignatureLabels = () => ['Directeur Général'];
export const fmtDateFolio = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const folioTitre = (date) => `Folio de caisse du ${fmtDateFolio(date)}`;

const fmtNum = (n) => (n == null ? '' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 0 }).replace(/[\u00a0\u202f]/g, ' '));
const fmtStamp = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');

/**
 * @param {{ date, caissierNom, statut, arret? }} f  arret = « HH h MM », heure d'arrêt de la caisse
 * @param {ReturnType<import('./caisseFolio.js').calculerFolio>} c
 * @returns {Promise<{ buffer, signatureZones, signaturePage, pageCount }>}
 */
export async function buildFolioPdf(f, c, { labels = folioSignatureLabels(), genereLe = new Date() } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(folioTitre(f.date));
  pdf.setProducer('GED — folio de caisse');
  const font = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBoldOblique);
  const pages = [];
  let page; let y;
  const text = (s, x, yy, { size = 8.5, b = false, color = INK, align = 'left', maxW } = {}) => {
    const fnt = b ? bold : font;
    let str = safe(s);
    if (maxW) while (str.length > 1 && fnt.widthOfTextAtSize(str, size) > maxW) str = `${str.slice(0, -2)}…`;
    const w = fnt.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font: fnt, color });
  };
  const line = (x1, y1, x2, y2, th = 0.7, color = INK) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: th, color });

  // Colonnes : marge gauche réservée au cachet / signature du DG
  const X0 = 210;
  const cols = [
    { k: 'date', t: 'DATE', w: 78 }, { k: 'num', t: 'NUMEROS', w: 82 }, { k: 'lib', t: 'LIBELLE', w: 0 },
    { k: 'rec', t: 'RECETTES', w: 72, right: true }, { k: 'dep', t: 'DEPENSES', w: 72, right: true }, { k: 'sol', t: 'SOLDE', w: 80, right: true },
  ];
  const libre = W - M - X0 - cols.reduce((s, x) => s + x.w, 0);
  cols.forEach((x) => { if (!x.w) x.w = libre; });
  const xs = cols.reduce((acc, x, i) => { acc.push(i ? acc[i - 1] + cols[i - 1].w : X0); return acc; }, []);
  const XR = W - M;
  const ROW = 11.5;
  const PIED = 112; // hauteur du bloc des totaux en bas de la dernière page

  let hautTableau;
  const nouvellePage = (suite) => {
    page = pdf.addPage([W, H]); pages.push(page);
    y = H - M;
    text('HSJM', W / 2, y - 26, { size: 30, b: true, color: BRAND, align: 'center' });
    text('Hôpital Saint Jean de Malte  ·  B.P. 56 Njombé', W / 2, y - 39, { size: 8, color: MUTED, align: 'center' });
    text(`Caisse n° : ____ ___${suite ? '   (suite)' : ''}`, XR - 120, y - 39, { size: 8.5 });
    y -= 50;
    hautTableau = y;
    // En-tête du tableau
    line(X0, y, XR, y, 1.4); line(X0, y - 30, XR, y - 30, 1.4);
    cols.forEach((x, i) => text(x.t, xs[i] + 3, y - 10, { size: 9, b: true }));
    text(fmtDateFolio(f.date), xs[0] + x0w(0) - 4, y - 22, { size: 9, align: 'right' });
    y -= 34;
  };
  const x0w = (i) => cols[i].w;
  const fermer = (bas) => {
    // Bordures verticales du tableau
    [X0, ...xs.slice(1), XR].forEach((x) => line(x, hautTableau, x, bas, x === X0 || x === XR ? 1.4 : 0.7));
    line(X0, bas, XR, bas, 1.4);
  };

  nouvellePage(false);
  let sepRubriques = false;
  for (const l of c.lignes) {
    if (y - ROW < M + PIED + 10) { fermer(y - 2); nouvellePage(true); }
    if (l.origine !== 'sage' && !sepRubriques) {
      sepRubriques = true;
      line(xs[2], y + 2, XR, y + 2, 0.7);
    }
    text(l.piece || '', xs[1] + 3, y - 8.5, { size: 8, maxW: cols[1].w - 6 });
    text(l.libelle, xs[2] + 3, y - 8.5, { size: 8.5, maxW: cols[2].w - 6 });
    if (l.type === 'recette') text(fmtNum(l.montant), xs[3] + cols[3].w - 4, y - 8.5, { size: 8.5, align: 'right' });
    else text(fmtNum(l.montant), xs[4] + cols[4].w - 4, y - 8.5, { size: 8.5, align: 'right' });
    text(fmtNum(l.solde), XR - 4, y - 8.5, { size: 8.5, align: 'right', color: l.solde < 0 ? RED : INK });
    y -= ROW + (l.origine === 'sage' ? 3 : 0);
  }
  if (!c.lignes.length) { text('Aucune opération', xs[2] + 3, y - 8.5, { size: 8.5, color: MUTED }); y -= ROW; }

  // Bloc des totaux (TOTAUX CUMULES … VERSEMENT NET)
  const t = c.totaux;
  const yTot = Math.min(y - 8, M + PIED);
  const bloc = [
    ['TOTAUX CUMULES', t.recettes, t.depenses, t.solde, true],
    ['VERSEMENT', null, null, null, true],
    ['PAYEMENT OM CAUTION', t.omCaution || null, null, null, false],
    ['PAYEMENT OM CLIENTS COMPTANT', t.omClients || null, null, null, false],
    ...(t.versements || []).map((v) => [String(v.libelle || 'VERSEMENT').toUpperCase(), v.montant, null, null, false]),
    ['VERSEMENT NET', t.versementRecettes, t.depenses, t.versementNet, true],
  ];
  let yy = yTot;
  bloc.forEach(([lib, r, d, s, b], i) => {
    const h = 14;
    if (i > 0) line(X0, yy, XR, yy, 1);
    const centre = lib === 'TOTAUX CUMULES' || lib === 'VERSEMENT' || lib === 'VERSEMENT NET';
    text(lib, centre ? xs[2] + cols[2].w / 2 : xs[2] + 3, yy - 10, { size: 8.5, b, align: centre ? 'center' : 'left' });
    if (r != null) text(fmtNum(r), xs[3] + cols[3].w - 4, yy - 10, { size: 8.5, b, align: 'right' });
    if (d != null) text(fmtNum(d), xs[4] + cols[4].w - 4, yy - 10, { size: 8.5, b, align: 'right' });
    if (s != null) text(fmtNum(s), XR - 4, yy - 10, { size: 9, b: true, align: 'right', color: s < 0 ? RED : INK });
    yy -= h;
  });
  fermer(yy);
  text(`Versement net : ${t.versementNet < 0 ? 'moins ' : ''}${montantEnLettres(Math.abs(t.versementNet))}`, X0, yy - 12, { size: 8, color: MUTED, maxW: XR - X0 });

  // Cadre de signature du DG (marge gauche, comme le cachet sur le papier)
  const zw = X0 - M - 12, zh = 96;
  const zy = M + 40;
  text(`Caissier(ère) : ${f.caissierNom || '—'}`, M, zy + zh + 34, { size: 8, color: MUTED, maxW: zw });
  if (f.arret) text(`Caisse arrêtée à ${f.arret}`, M, zy + zh + 22, { size: 8, color: MUTED, maxW: zw });
  text((labels[0] || 'Directeur Général').toUpperCase(), M + zw / 2, zy + zh + 6, { size: 8.5, b: true, align: 'center', maxW: zw });
  page.drawRectangle({ x: M, y: zy, width: zw, height: zh, borderColor: LINE, borderWidth: 0.8 });
  const signatureZones = [{ index: 1, label: labels[0] || 'Directeur Général', x: M, y: zy, width: zw, height: zh }];
  const signaturePage = pages.length - 1;

  const stamp = fmtStamp(genereLe);
  pages.forEach((pg, i) => {
    page = pg;
    text(`${folioTitre(f.date)}${f.statut === 'envoye' ? '' : '  ·  PROVISOIRE'}  ·  généré par la GED le ${stamp}`, M, M - 14, { size: 7, color: MUTED });
    text(`Page ${i + 1} / ${pages.length}`, XR, M - 14, { size: 7, color: MUTED, align: 'right' });
  });
  const bytes = await pdf.save({ useObjectStreams: false });
  return { buffer: Buffer.from(bytes), signatureZones, signaturePage, pageCount: pages.length };
}

