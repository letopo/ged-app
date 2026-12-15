// backend/src/utils/brouillardCaissePdf.js
// PDF du brouillard de caisse mensuel (15/12/2026), dans l'ordre du classeur :
//  1. « Brouillard de caisse mensuel » (onglet C) : centralisation journalière
//     (recettes, dépenses, solde), totaux, état des recettes et des dépenses par
//     jour de la semaine et par semaine, cadres VISA COMPTABLE / VISA DIRECTEUR ;
//  2. les folios des jours qui ont des opérations : report, recette du jour,
//     opérations avec solde courant, totaux du jour.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { montantEnLettres } from './montantEnLettres.js';
import { JOURS_COURTS, libelleMois } from './brouillardCaisse.js';

const W = 595.28, H = 841.89, M = 34;
const INK = rgb(0.11, 0.13, 0.17);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.88);
const BRAND = rgb(0.106, 0.227, 0.42);
const SOFT = rgb(0.95, 0.96, 0.98);
const RED = rgb(0.72, 0.15, 0.15);
const GREEN = rgb(0.1, 0.45, 0.25);
const BLANC = rgb(1, 1, 1);

export const brouillardSignatureLabels = () => ['Visa Directeur'];
export const brouillardTitre = (m) => `Brouillard de caisse ${libelleMois(m.annee, m.mois).toLowerCase()}`;

const fmtNum = (n) => (n == null ? '' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 0 }).replace(/[  ]/g, ' '));
const fmtJour = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtCourt = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fmtStamp = (d) => new Date(d).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');
const ORIGINES = { sage: 'Sage', pc: 'PC GED', import: 'Excel', folio: 'Folio signé', manuel: '' };

/**
 * @param {{ annee, mois, caissierNom, statut }} m
 * @param {ReturnType<import('./brouillardCaisse.js').calculer>} b
 * @returns {Promise<{ buffer, signatureZones, signaturePage, pageCount }>}
 */
export async function buildBrouillardPdf(m, b, { labels = brouillardSignatureLabels(), genereLe = new Date(), joursFolioSigne = new Set() } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(brouillardTitre(m));
  pdf.setProducer('GED — brouillard de caisse');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page; let y; const pages = [];
  const text = (s, x, yy, { size = 9, b = false, color = INK, align = 'left', maxW } = {}) => {
    const fnt = b ? bold : font;
    let str = safe(s);
    if (maxW) while (str.length > 1 && fnt.widthOfTextAtSize(str, size) > maxW) str = `${str.slice(0, -2)}…`;
    const w = fnt.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font: fnt, color });
    return w;
  };
  const box = (x, yy, w, h, { fill, border = LINE, bw = 0.8 } = {}) => page.drawRectangle({ x, y: yy, width: w, height: h, color: fill, borderColor: border, borderWidth: bw });
  const hline = (yy, color = LINE, th = 0.6) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: th, color });
  const BAS = M + 24;

  const entete = (titre, sousTitre) => {
    page = pdf.addPage([W, H]); pages.push(page); y = H - M;
    text('HÔPITAL SAINT JEAN DE MALTE', M, y - 12, { size: 12, b: true, color: BRAND });
    text('B.P. 56 Njombé', M, y - 25, { size: 8.5, color: MUTED });
    text(`Exercice ${m.annee}  ·  Mois de ${libelleMois(m.annee, m.mois).split(' ')[0]}`, W - M, y - 12, { size: 9.5, b: true, align: 'right' });
    text(`Caissier : ${m.caissierNom || '—'}`, W - M, y - 25, { size: 8.5, color: MUTED, align: 'right' });
    y -= 48;
    text(titre, M, y, { size: 17, b: true });
    if (sousTitre) text(sousTitre, M, y - 16, { size: 9.5, color: MUTED });
    y -= sousTitre ? 30 : 14;
    hline(y, BRAND, 1.2); y -= 8;
  };

  // Tableau générique : colonnes { t, w, right }, largeur libre sur la colonne w = 0
  const tableau = (cols) => {
    const libre = W - 2 * M - cols.reduce((s, c) => s + c.w, 0);
    const cs = cols.map((c) => ({ ...c, w: c.w || libre }));
    const xs = cs.reduce((acc, c, i) => { acc.push(i ? acc[i - 1] + cs[i - 1].w : M); return acc; }, []);
    const tete = () => {
      box(M, y - 15, W - 2 * M, 15, { fill: BRAND, border: BRAND });
      cs.forEach((c, i) => text(c.t, c.right ? xs[i] + c.w - 4 : xs[i] + 4, y - 10.5, { size: 7.5, b: true, color: BLANC, align: c.right ? 'right' : 'left' }));
      y -= 15;
    };
    const ligne = (vals, { b = false, fill, color, h = 13 } = {}) => {
      if (fill) box(M, y - h, W - 2 * M, h, { fill, border: fill, bw: 0 });
      cs.forEach((c, i) => {
        const v = vals[i];
        if (v == null || v === '') return;
        const col = typeof v === 'object' ? v.color : color;
        const s = typeof v === 'object' ? v.s : v;
        text(s, c.right ? xs[i] + c.w - 4 : xs[i] + 4, y - h + 3.8, { size: 8, b, color: col || INK, align: c.right ? 'right' : 'left', maxW: c.w - 6 });
      });
      y -= h;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: LINE });
    };
    return { tete, ligne };
  };

  // ── 1. Récapitulatif du mois ───────────────────────────────────────────────
  const t = b.totaux;
  const titreRecap = 'Brouillard de caisse mensuel';
  const sousRecap = `Centralisation journalière de la caisse  ·  ${libelleMois(m.annee, m.mois)}${m.statut === 'cloture' ? '' : '  ·  PROVISOIRE (mois non clôturé)'}`;
  entete(titreRecap, sousRecap);
  const recap = tableau([
    { t: 'N°', w: 26 }, { t: 'Date', w: 76 }, { t: 'Libellé des opérations', w: 0 },
    { t: 'Recettes', w: 82, right: true }, { t: 'Dépenses', w: 82, right: true }, { t: 'Solde', w: 88, right: true },
  ]);
  recap.tete();
  recap.ligne(['', '', `Report au 1er ${libelleMois(m.annee, m.mois).toLowerCase()}`, '', '', fmtNum(t.soldeOuverture)], { b: true, fill: SOFT });
  for (const j of b.jours) {
    if (y - 13 < BAS + 20) { entete(`${titreRecap} (suite)`, sousRecap); recap.tete(); }
    const vide = !j.recettes && !j.depenses;
    recap.ligne([
      String(Number(j.date.slice(8))), `${JOURS_COURTS[j.jourSemaine]} ${fmtCourt(j.date)}`,
      vide ? { s: 'Aucune opération', color: MUTED } : 'Centralisation journalière de la caisse',
      j.recettes ? fmtNum(j.recettes) : '', j.depenses ? { s: fmtNum(j.depenses), color: RED } : '',
      { s: fmtNum(j.solde), color: j.solde < 0 ? RED : INK },
    ], { h: 12.5 });
  }
  recap.ligne(['', '', 'TOTAUX DU MOIS', fmtNum(t.recettes), { s: fmtNum(t.depenses), color: RED }, { s: fmtNum(t.soldeFinal), color: t.soldeFinal < 0 ? RED : GREEN }], { b: true, fill: SOFT, h: 15 });
  y -= 10;
  text(`Solde de caisse au ${libelleMois(m.annee, m.mois).toLowerCase()} (fin de mois) :`, M, y, { size: 8.5, color: MUTED });
  text(`${t.soldeFinal < 0 ? 'moins ' : ''}${montantEnLettres(Math.abs(t.soldeFinal))} (${fmtNum(t.soldeFinal)} FCFA)`, M, y - 13, { size: 9.5, b: true, maxW: W - 2 * M });
  y -= 30;

  // État par jour de la semaine et par semaine (recettes puis dépenses)
  const etat = (titre, cle, couleur) => {
    if (y - (b.semaines.length + 3) * 12.5 - 30 < BAS) entete(`${titreRecap} (suite)`, sousRecap);
    text(titre, M, y - 4, { size: 9, b: true, color: BRAND });
    y -= 10;
    const tab = tableau([{ t: '', w: 0 }, ...JOURS_COURTS.map((jr) => ({ t: jr, w: 52, right: true })), { t: 'Total', w: 66, right: true }]);
    tab.tete();
    for (const s of b.semaines) {
      tab.ligne([`Sem. ${s.numero} (${fmtCourt(s.du)}-${fmtCourt(s.au)})`, ...s[cle].map((v) => (v ? fmtNum(v) : '')), { s: fmtNum(s[cle === 'recettes' ? 'totalRecettes' : 'totalDepenses']), color: couleur }], { h: 12 });
    }
    // Moyenne par jour de la semaine (jours qui ont eu un mouvement)
    const moy = JOURS_COURTS.map((_, k) => {
      const vals = b.jours.filter((j) => j.jourSemaine === k && j[cle] > 0).map((j) => j[cle]);
      return vals.length ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : 0;
    });
    tab.ligne(['Moyenne', ...moy.map((v) => (v ? fmtNum(v) : '')), ''], { b: true, fill: SOFT, h: 12 });
    y -= 12;
  };
  etat('État des recettes par jour et par semaine', 'recettes', GREEN);
  etat('État des dépenses par jour et par semaine', 'depenses', RED);

  // Cadres de signature
  if (y - 120 < BAS) entete(`${titreRecap} (suite)`, sousRecap);
  const n = labels.length, gap = 24;
  const zw = Math.min(220, (W - 2 * M - gap * (n - 1)) / n), zh = 92;
  const startX = (W - (n * zw + (n - 1) * gap)) / 2;
  const signaturePage = pages.length - 1;
  const signatureZones = labels.map((label, i) => {
    const x = startX + i * (zw + gap);
    text(label.toUpperCase(), x + zw / 2, y - 10, { size: 8.5, b: true, align: 'center', maxW: zw - 4 });
    box(x, y - 16 - zh, zw, zh);
    return { index: i + 1, label, x, y: y - 16 - zh, width: zw, height: zh };
  });
  y -= 16 + zh + 10;

  // ── 2. Folios des jours ────────────────────────────────────────────────────
  // (les jours qui ont un folio signé par le DG sont joints tels quels à la fin)
  const avecOps = b.jours.filter((j) => j.lignes.length && !joursFolioSigne.has(j.date));
  if (avecOps.length) {
    entete('Folios journaliers', `Opérations de caisse jour par jour  ·  ${libelleMois(m.annee, m.mois)}`);
    const folio = tableau([
      { t: 'N° pièce', w: 56 }, { t: 'Libellé des opérations', w: 0 }, { t: 'Code', w: 46 },
      { t: 'Recettes', w: 74, right: true }, { t: 'Dépenses', w: 74, right: true }, { t: 'Solde', w: 80, right: true },
    ]);
    for (const j of avecOps) {
      if (y - 15 - 13 * Math.min(4, j.lignes.length + 2) - 30 < BAS) entete('Folios journaliers (suite)', `Opérations de caisse jour par jour  ·  ${libelleMois(m.annee, m.mois)}`);
      y -= 6;
      text(`Folio N° ${Number(j.date.slice(8))}  ·  ${fmtJour(j.date)}`, M, y - 6, { size: 9.5, b: true, color: BRAND });
      y -= 12;
      folio.tete();
      folio.ligne(['D', `Report du ${Number(j.date.slice(8)) === 1 ? 'mois précédent' : Number(j.date.slice(8)) - 1}`, '', '', '', fmtNum(j.report)], { fill: SOFT });
      for (const l of j.lignes) {
        if (y - 13 < BAS + 16) { entete('Folios journaliers (suite)', `${fmtJour(j.date)} (suite)`); folio.tete(); }
        const orig = ORIGINES[l.origine];
        folio.ligne([
          l.piece || (l.origine === 'sage' ? 'D' : ''), `${l.libelle}${orig && l.origine !== 'import' ? `  [${orig}]` : ''}`, l.codeCompta || '',
          l.type === 'recette' ? fmtNum(l.montant) : '', l.type === 'depense' ? { s: fmtNum(l.montant), color: RED } : '',
          { s: fmtNum(l.solde), color: l.solde < 0 ? RED : INK },
        ]);
      }
      folio.ligne(['', `Totaux du ${Number(j.date.slice(8))}`, '', fmtNum(j.recettes), { s: fmtNum(j.depenses), color: RED }, fmtNum(j.solde)], { b: true, fill: SOFT });
      y -= 8;
    }
  }

  // Pied de page
  const stamp = fmtStamp(genereLe);
  pages.forEach((pg, i) => {
    page = pg;
    page.drawLine({ start: { x: M, y: M + 12 }, end: { x: W - M, y: M + 12 }, thickness: 0.5, color: LINE });
    text(`${brouillardTitre(m)}  ·  généré par la GED le ${stamp}`, M, M + 2, { size: 7.5, color: MUTED });
    text(`Page ${i + 1} / ${pages.length}`, W - M, M + 2, { size: 7.5, color: MUTED, align: 'right' });
  });
  const bytes = await pdf.save({ useObjectStreams: false });
  return { buffer: Buffer.from(bytes), signatureZones, signaturePage, pageCount: pages.length };
}
