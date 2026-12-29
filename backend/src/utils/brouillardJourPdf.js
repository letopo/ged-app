// backend/src/utils/brouillardJourPdf.js
// Feuille du jour que la comptable tenait sous Excel et faisait viser par le DG :
// « BROUILLARD DE CAISSE » ou « PAYEMENT OM ». Présentation reprise de son
// classeur (29/12/2026, à sa demande) : A4 paysage, mêmes colonnes et mêmes
// bandes grises, solde final en vert, MEMO NADINE, VISA COMPTABLE à gauche et
// VISA DIRECTEUR à droite. Dans la GED, seul le Directeur signe.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { MOIS, JOURNAUX } from './brouillardCaisse.js';

const W = 841.89, H = 595.28;
const NOIR = rgb(0, 0, 0);
const DISCRET = rgb(0.45, 0.45, 0.45);
const GRIS = rgb(0.753, 0.753, 0.753);
const FIN = rgb(0.62, 0.62, 0.62);
const VERT = rgb(0, 1, 0);

export const TITRES_PDF = { caisse: 'BROUILLARD DE CAISSE', om: 'PAYEMENT OM' };
const MEMO = 'MEMO NADINE'; // libellé du classeur
const fmtNum = (n) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 0 }).replace(/[\u00a0\u202f]/g, ' ').replace('\u2212', '-');
const fmtTotal = (n) => (Number(n) ? fmtNum(n) : '-');
const fmtDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fmtStamp = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');
const majuscules = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/** Titre du document de la GED : « Brouillard de caisse du 23/12/2026 ». */
export const jourTitre = (journal, date) => `${JOURNAUX[journal]} du ${fmtDate(date)}`;

// Bords des colonnes du classeur : N° pièce, date, libellés, code, recettes, dépenses, solde
const X = [39, 82, 141, 442, 484, 604, 705, 816];
const [PIECE, DATE, LIBELLE, CODE, RECETTE, DEPENSE, SOLDE] = [0, 1, 2, 3, 4, 5, 6];
const HAUT_TABLE = H - 132, H_TETE = 34, H_LIGNE = 11.6;
const LIGNES_MINI = 16;     // grille du classeur, même un jour calme
const LIGNES_DERNIERE = 20; // place gardée sous le tableau pour les totaux et les visas
const LIGNES_PLEINE = 33;

/** Répartit les lignes par page : la dernière garde la place des totaux et des visas. */
export function repartirLignes(nb) {
  const pages = [];
  let reste = nb;
  while (reste > LIGNES_DERNIERE) {
    const n = Math.min(LIGNES_PLEINE, reste - 1); // au moins une ligne avec les totaux
    pages.push(n); reste -= n;
  }
  pages.push(reste);
  return pages;
}

/**
 * @param {{ annee, mois, caissierNom }} m
 * @param {'caisse'|'om'} journal
 * @param {{ date, report, recettes, depenses, solde, lignes }} jour  (un jour de calculer())
 * @returns {Promise<{ buffer, signatureZones, signaturePage, pageCount }>}
 */
export async function buildJourPdf(m, journal, jour, { etabliPar = null, genereLe = new Date(), provisoire = false } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(jourTitre(journal, jour.date));
  pdf.setProducer('GED — brouillard de caisse journalier');
  const romain = await pdf.embedFont(StandardFonts.TimesRoman);
  const italique = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  let page, y;
  const text = (s, x, yy, { size = 10, font = romain, color = NOIR, align = 'left', maxW } = {}) => {
    let str = safe(s);
    if (maxW) while (str.length > 1 && font.widthOfTextAtSize(str, size) > maxW) str = `${str.slice(0, -2)}…`;
    const w = font.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font, color });
  };
  const trait = (x1, y1, x2, y2, thickness = 0.8, color = NOIR) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color });
  const cadre = (x, yy, w, h, { fill, bw = 0.8 } = {}) => page.drawRectangle({ x, y: yy, width: w, height: h, color: fill, borderColor: NOIR, borderWidth: bw });
  const fond = (c1, c2, yy, h, color) => page.drawRectangle({ x: X[c1], y: yy, width: X[c2 + 1] - X[c1], height: h, color });
  const milieu = (c) => (X[c] + X[c + 1]) / 2;
  const montant = (s, c, yy, o = {}) => text(s, X[c + 1] - 17, yy, { align: 'right', ...o });
  const n = Number(jour.date.slice(8));

  // Lignes du tableau, dans l'ordre du classeur
  const lignes = [
    { date: fmtDate(jour.date), recette: '-', depense: '-' },
    { piece: 'D', libelle: n === 1 ? 'Report du mois précédent' : `Report du ${String(n - 1).padStart(2, '0')}`, solde: fmtNum(jour.report), it: true, report: true },
    ...jour.lignes.map((l) => {
      const recetteDuJour = /^recette du/i.test(l.libelle || '');
      return {
        piece: l.piece || (recetteDuJour ? 'D' : ''), libelle: l.libelle, code: l.codeCompta || '', it: recetteDuJour,
        recette: l.type === 'recette' ? fmtNum(l.montant) : '', depense: l.type === 'depense' ? fmtNum(l.montant) : '', solde: fmtNum(l.solde),
      };
    }),
  ];
  while (lignes.length < LIGNES_MINI) lignes.push({});
  const parPage = repartirLignes(lignes.length);

  const entete = () => {
    page = pdf.addPage([W, H]);
    const cx = 426;
    text('Hôpital Saint Jean De Malte', cx, H - 48, { font: italique, align: 'center' });
    text('BP 56 NJOMBE', cx, H - 60, { font: italique, align: 'center' });
    text(`EXERCICE ${m.annee}`, cx, H - 72, { font: italique, align: 'center' });
    [['Exercice :', String(m.annee)], ['Mois de :', majuscules(MOIS[m.mois - 1])], ['Folio N° :', String(n)], ['Caissier :', m.caissierNom || 'DG']].forEach(([k, v], i) => {
      const yy = HAUT_TABLE + (3 - i) * 11.5;
      cadre(X[DEPENSE], yy, X[SOLDE] - X[DEPENSE], 11.5); cadre(X[SOLDE], yy, X[7] - X[SOLDE], 11.5);
      text(k, milieu(DEPENSE), yy + 2.6, { font: italique, align: 'center' });
      text(v, milieu(SOLDE), yy + 2.6, { font: italique, align: 'center', maxW: X[7] - X[SOLDE] - 6 });
    });
    cadre(X[LIBELLE], HAUT_TABLE, X[CODE] - X[LIBELLE], 34.5, { fill: GRIS, bw: 1.6 });
    text(TITRES_PDF[journal], milieu(LIBELLE), HAUT_TABLE + 13.5, { size: 11, font: italique, align: 'center' });
    // En-têtes des colonnes
    const bas = HAUT_TABLE - H_TETE;
    const titre = (c, l1, l2, size = 10) => {
      if (l2) { text(l1, milieu(c), bas + 20, { size, font: italique, align: 'center' }); text(l2, milieu(c), bas + 9, { size, font: italique, align: 'center' }); }
      else text(l1, milieu(c), bas + 13, { size, font: italique, align: 'center' });
    };
    titre(PIECE, 'N°', 'PIECE'); titre(DATE, 'DATE'); titre(LIBELLE, 'LIBELLES DES OPERATIONS'); titre(CODE, 'CODE', 'COMPTA', 8.5);
    titre(RECETTE, 'RECETTES'); titre(DEPENSE, 'DEPENSES'); titre(SOLDE, 'SOLDE');
    y = bas;
  };

  let index = 0;
  parPage.forEach((nb) => {
    entete();
    const haut = y;
    for (const l of lignes.slice(index, index + nb)) {
      const bas = y - H_LIGNE, yy = bas + 2.8;
      if (l.report) fond(CODE, DEPENSE, bas, H_LIGNE, GRIS);
      const font = l.it ? italique : romain;
      if (l.piece) text(l.piece, X[1] - 3, yy, { font, align: 'right', maxW: X[1] - X[0] - 5 });
      if (l.date) text(l.date, milieu(DATE), yy, { align: 'center' });
      if (l.libelle) text(l.libelle, X[LIBELLE] + 3, yy, { font, maxW: X[CODE] - X[LIBELLE] - 6 });
      if (l.code) text(l.code, milieu(CODE), yy, { size: 9, align: 'center', maxW: X[RECETTE] - X[CODE] - 4 });
      if (l.recette) montant(l.recette, RECETTE, yy);
      if (l.depense) montant(l.depense, DEPENSE, yy);
      if (l.solde) montant(l.solde, SOLDE, yy);
      y = bas;
      trait(X[0], y, X[7], y, 0.4, FIN);
    }
    index += nb;
    for (let c = 1; c < 7; c += 1) trait(X[c], HAUT_TABLE, X[c], y);
    trait(X[0], haut, X[7], haut, 2);
    cadre(X[0], y, X[7] - X[0], HAUT_TABLE - y, { bw: 1.6 });
  });

  // Totaux du folio (bande grise), totaux cumulés (solde en vert), bande grise
  const basLignes = y;
  const hTotal = 15.5;
  fond(LIBELLE, SOLDE, y - hTotal, hTotal, GRIS);
  text('TOTAUX FOLIO', X[LIBELLE] + 3, y - hTotal + 4.4, { font: italique });
  montant(fmtTotal(jour.recettes), RECETTE, y - hTotal + 4.4, { size: 10.5 });
  montant(fmtTotal(jour.depenses), DEPENSE, y - hTotal + 4.4, { size: 10.5 });
  y -= hTotal;
  trait(X[LIBELLE], y, X[7], y);
  fond(SOLDE, SOLDE, y - hTotal, hTotal, VERT);
  text(String(n), X[DATE] + 3, y - hTotal + 4.4);
  text('TOTAUX CUMULES', X[LIBELLE] + 3, y - hTotal + 4.4, { font: italique });
  montant(fmtNum(jour.solde), SOLDE, y - hTotal + 4.4, { size: 10.5 });
  trait(X[DATE], y, X[DATE], y - hTotal);
  y -= hTotal;
  trait(X[DATE], y, X[7], y, 1.6);
  for (const c of [RECETTE, DEPENSE, SOLDE]) trait(X[c], basLignes, X[c], y);
  fond(LIBELLE, SOLDE, y - hTotal, hTotal, GRIS);
  y -= hTotal;
  trait(X[LIBELLE], y + hTotal, X[7], y + hTotal, 1.6);
  cadre(X[LIBELLE], y, X[7] - X[LIBELLE], basLignes - y, { bw: 1.6 });

  // Mémo : recettes, dépenses et différence du jour
  y -= 10;
  const net = jour.recettes - jour.depenses;
  text(MEMO, 213, y, { size: 9, font: sans });
  montant(fmtTotal(jour.recettes), RECETTE, y, { size: 9, font: sans });
  montant(fmtTotal(jour.depenses), DEPENSE, y, { size: 9, font: sans });
  if (net < 0) text('-', X[SOLDE] + 2, y, { size: 9, font: sans });
  montant(fmtTotal(Math.abs(net)), SOLDE, y, { size: 9, font: sans });

  // Visas : la comptable qui a établi la feuille est nommée, le Directeur signe
  y -= 20;
  text('VISA COMPTABLE', 128, y, { font: italique, align: 'center' });
  if (etabliPar) text(etabliPar, 128, y - 13, { size: 9, align: 'center', maxW: 176 });
  text('VISA DIRECTEUR', 529, y, { font: italique, align: 'center' });
  const zw = 220, zh = 88;
  const signatureZones = [{ index: 1, label: 'Visa Directeur', x: 529 - zw / 2, y: y - 6 - zh, width: zw, height: zh }];

  const pages = pdf.getPages();
  const stamp = fmtStamp(genereLe);
  pages.forEach((pg, i) => {
    page = pg;
    const suite = pages.length > 1 ? `  ·  page ${i + 1} / ${pages.length}` : '';
    text(`${jourTitre(journal, jour.date)}  ·  GED, ${stamp}${suite}${provisoire ? '  ·  APERÇU (pas encore envoyé au DG)' : ''}`, X[0], 16, { size: 7, font: sans, color: DISCRET });
  });
  const bytes = await pdf.save({ useObjectStreams: false });
  return { buffer: Buffer.from(bytes), signatureZones, signaturePage: pages.length - 1, pageCount: pages.length };
}
