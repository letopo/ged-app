// backend/src/utils/remboursementPdf.js
// PDF « Demande de remboursement » (09/12/2026) : remplace la facture négative
// imprimée que les secrétaires portaient à la comptable. Il reprend la facture
// Sage (lignes, total, avance versée, net à payer négatif), le montant à rendre
// (chiffres et lettres), la personne qui encaisse et la secrétaire qui demande.
// Il sert ensuite de pièce justificative en tête de la pièce de caisse.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { montantEnLettres } from './montantEnLettres.js';

const W = 595.28, H = 841.89, M = 36;
const INK = rgb(0.11, 0.13, 0.17);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.88);
const BRAND = rgb(0.106, 0.227, 0.42);
const SOFT = rgb(0.95, 0.96, 0.98);
const ROUGE = rgb(0.7, 0.13, 0.13);

const fmtDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');
// Séparateur des milliers écrit à la main : celui de toLocaleString n'est pas encodable par la police standard
const fmtNum = (n) => { const v = Math.round(Number(n) || 0); return `${v < 0 ? '-' : ''}${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`; };
const safe = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff’…–—]/g, '');

export const remboursementTitre = (f, montant) =>
  `Demande de remboursement · ${f.patient?.nom || f.patient?.compteTiers || ''} · ${fmtNum(montant)} FCFA (${f.piece})`;

/**
 * @param {object} f  facture chargée par loadSageFacture()
 * @param {{ montant: number, beneficiaire: string, motif?: string, demandeur: string, service?: string, date?: Date }} d
 */
export async function buildRemboursementPdf(f, d) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(remboursementTitre(f, d.montant));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page; let y;
  const text = (s, x, yy, { size = 9, b = false, color = INK, align = 'left', maxW } = {}) => {
    const fnt = b ? bold : font;
    let v = safe(s);
    if (maxW) while (v.length > 1 && fnt.widthOfTextAtSize(v, size) > maxW) v = `${v.slice(0, -2)}…`;
    const w = fnt.widthOfTextAtSize(v, size);
    page.drawText(v, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font: fnt, color });
  };
  const rule = (yy) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.6, color: LINE });
  const champ = (label, valeur, x, yy, w) => { text(label, x, yy, { size: 7.5, color: MUTED }); text(valeur || '—', x, yy - 12, { size: 9.5, b: true, maxW: w }); };
  const quand = d.date || new Date();
  const jour = quand.toISOString().slice(0, 10);

  const nouvellePage = (suite) => {
    page = pdf.addPage([W, H]); y = H - M;
    text('HOPITAL SAINT JEAN DE MALTE', M, y - 4, { size: 10, b: true, color: BRAND });
    text('B.P. 56 Njombé', M, y - 16, { size: 8, color: MUTED });
    text(`Le ${fmtDate(jour)}`, W - M, y - 4, { size: 9, align: 'right' });
    y -= 46;
    text(suite ? 'DEMANDE DE REMBOURSEMENT (suite)' : 'DEMANDE DE REMBOURSEMENT', W / 2, y, { size: 16, b: true, align: 'center' });
    y -= 14;
    text(`Facture Sage ${f.piece}${f.comptabilisee ? ' (comptabilisée)' : ''}`, W / 2, y, { size: 9, color: MUTED, align: 'center' });
    y -= 22;
  };
  nouvellePage(false);

  // Patient et facture
  const p = f.patient || {};
  const cw = (W - 2 * M) / 3;
  champ('Patient', p.nom, M, y, cw * 2 - 8);
  champ('N° de compte Sage', p.compteTiers, M + 2 * cw, y, cw - 8);
  y -= 32;
  champ('Date de la facture', fmtDate(f.dateFacture), M, y, cw - 8);
  champ('Service', f.reference, M + cw, y, cw - 8);
  champ('Hospitalisation', p.dateEntree ? `${fmtDate(p.dateEntree)}${p.dateSortie ? ` au ${fmtDate(p.dateSortie)}` : ''}` : '—', M + 2 * cw, y, cw - 8);
  y -= 30;
  rule(y); y -= 16;

  // Lignes de la facture
  const cols = { date: M, des: M + 58, qte: 392, pu: 462, mt: W - M };
  const entete = () => {
    page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 15, color: SOFT });
    text('Date BL', cols.date + 2, y, { size: 7.5, b: true });
    text('Désignation', cols.des, y, { size: 7.5, b: true });
    text('Qté', cols.qte, y, { size: 7.5, b: true, align: 'right' });
    text('P.U.', cols.pu, y, { size: 7.5, b: true, align: 'right' });
    text('Montant', cols.mt - 2, y, { size: 7.5, b: true, align: 'right' });
    y -= 16;
  };
  entete();
  const lignes = (f.lignes || []).filter((l) => l.designation || l.quantite || l.montantTTC);
  for (const l of lignes) {
    if (y < M + 40) { nouvellePage(true); entete(); }
    text(l.dateBl ? fmtDate(l.dateBl).slice(0, 5) : '', cols.date + 2, y, { size: 8, color: MUTED });
    text(l.designation, cols.des, y, { size: 8, maxW: cols.qte - cols.des - 40 });
    if (l.quantite || l.prixUnitaire) {
      text(fmtNum(l.quantite), cols.qte, y, { size: 8, align: 'right' });
      text(fmtNum(l.prixUnitaire), cols.pu, y, { size: 8, align: 'right' });
      text(fmtNum(l.montantTTC || l.montantHT), cols.mt - 2, y, { size: 8, align: 'right' });
    }
    y -= 12;
  }
  if (!lignes.length) { text('Aucune ligne dans Sage.', cols.des, y, { size: 8, color: MUTED }); y -= 12; }

  // Totaux + montant à rendre + bénéficiaire + demandeur : bloc insécable
  if (y < M + 230) nouvellePage(true);
  y -= 6; rule(y); y -= 16;
  const total = (label, v, { b = false, color = INK } = {}) => {
    text(label, 400, y, { size: 9, b, color, align: 'right' });
    text(`${fmtNum(v)} FCFA`, W - M - 2, y, { size: 9, b, color, align: 'right' });
    y -= 14;
  };
  total('Total de la facture', f.totalTTC);
  total('Déjà versé par le patient', Math.round((Number(f.totalTTC) || 0) - (Number(f.netAPayer) || 0)));
  total('Net à payer', f.netAPayer, { color: ROUGE });
  y -= 6;
  page.drawRectangle({ x: M, y: y - 34, width: W - 2 * M, height: 44, color: SOFT, borderColor: BRAND, borderWidth: 0.8 });
  text('MONTANT À REMBOURSER', M + 10, y - 6, { size: 9, b: true, color: BRAND });
  text(`${fmtNum(d.montant)} FCFA`, W - M - 10, y - 8, { size: 15, b: true, color: BRAND, align: 'right' });
  text(montantEnLettres(d.montant), M + 10, y - 24, { size: 8.5, maxW: W - 2 * M - 20 });
  y -= 56;

  champ('À remettre à', d.beneficiaire, M, y, (W - 2 * M) / 2 - 8);
  champ('Motif', d.motif || 'Trop-perçu sur la facture (avance supérieure aux soins)', M + (W - 2 * M) / 2, y, (W - 2 * M) / 2);
  y -= 34;
  champ('Demandé par', `${d.demandeur}${d.service ? ` · ${d.service}` : ''}`, M, y, W - 2 * M);
  y -= 34;
  text('Envoyé à la comptabilité par la GED pour établir la pièce de caisse. Montant lu dans Sage, non modifiable.', M, y, { size: 7.5, color: MUTED, maxW: W - 2 * M });

  const pages = pdf.getPages();
  pages.forEach((pg, i) => { page = pg; text(`${i + 1} / ${pages.length}`, W - M, 22, { size: 7.5, color: MUTED, align: 'right' }); });
  return { buffer: Buffer.from(await pdf.save()), pageCount: pages.length };
}
