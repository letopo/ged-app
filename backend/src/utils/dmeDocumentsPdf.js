// backend/src/utils/dmeDocumentsPdf.js
// PDF des ordonnances et des bulletins d'examens SIGNÉS dans le DME, refaits
// par la GED à partir des données du DME (14/12/2026, projet de numérisation).
// La mise en page suit l'impression du DME (SimCare+). Ces PDF seront remplacés
// par les PDF officiels du DME quand celui-ci saura les fournir.
import fs from 'fs/promises';
import path from 'path';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const W = 595.28, H = 841.89, M = 48;
const INK = rgb(0.11, 0.12, 0.16);
const MUTED = rgb(0.42, 0.45, 0.52);
const LINE = rgb(0.8, 0.82, 0.88);
const BLEU = rgb(0.16, 0.27, 0.64);
const BLEU_VIF = rgb(0.2, 0.42, 0.86);
const BLEU_SOFT = rgb(0.94, 0.95, 0.99);
const TEAL = rgb(0.27, 0.56, 0.66);
const VERT = rgb(0.09, 0.45, 0.27);
const ORANGE = rgb(0.55, 0.33, 0.05);
const JAUNE_SOFT = rgb(0.99, 0.97, 0.8);

const HOPITAL = 'HÔPITAL SAINT-JEAN DE MALTE';
const ADRESSE = 'B.P. 56 Njombé — Cameroun · Tél. (237) 697 09 29 92';

/** Texte encodable par les polices standard (WinAnsi). */
export const safe = (s) => String(s ?? '').normalize('NFC')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/[^\x20-\x7e\xa0-\xffŒœ–—…€]/g, '');

/** « AAAA-MM-JJ HH:MM:SS » → « JJ/MM/AAAA » (+ « à HH:MM »). */
export const fmtDate = (s, heure = false) => {
  if (!s) return '';
  const d = `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  return heure && s.length >= 16 ? `${d} à ${s.slice(11, 16)}` : d;
};

let logoBytes = null;
async function logo() {
  if (logoBytes === null) logoBytes = await fs.readFile(path.resolve(process.cwd(), 'assets/ecusson-ordre-malte.png')).catch(() => false);
  return logoBytes || null;
}

/** Image « data:image/png;base64,… » (ou Buffer) intégrée au PDF, ou null. */
async function embedImage(pdf, src) {
  if (!src) return null;
  try {
    let bytes = src;
    let png = true;
    if (typeof src === 'string') {
      const m = /^data:image\/(png|jpe?g);base64,(.+)$/s.exec(src.trim());
      if (!m) return null;
      png = m[1] === 'png';
      bytes = Buffer.from(m[2], 'base64');
    } else {
      png = bytes[0] === 0x89;
    }
    return png ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    return null;
  }
}

/** Logo dans un cadre maxW × maxH, proportions gardées, collé en haut à gauche du cadre. */
function dessinerLogo(page, im, x, yHaut, maxW, maxH) {
  if (!im) return 0;
  const k = Math.min(maxW / im.width, maxH / im.height);
  page.drawImage(im, { x, y: yHaut - im.height * k, width: im.width * k, height: im.height * k });
  return im.width * k;
}

/** Outils de dessin communs à une page. */
function outils(pdf, font, bold) {
  const ctx = { page: null };
  const fnt = (b) => (b ? bold : font);
  const largeur = (s, size, b) => fnt(b).widthOfTextAtSize(safe(s), size);
  const text = (s, x, y, { size = 10, b = false, color = INK, align = 'left', maxW } = {}) => {
    let v = safe(s);
    if (maxW) while (v.length > 1 && fnt(b).widthOfTextAtSize(v, size) > maxW) v = `${v.slice(0, -2)}…`;
    const w = fnt(b).widthOfTextAtSize(v, size);
    ctx.page.drawText(v, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y, size, font: fnt(b), color });
    return w;
  };
  /** Découpe en lignes de largeur maxW (les retours à la ligne sont gardés). */
  const lignes = (s, size, maxW, b = false) => {
    const out = [];
    for (const para of safe(String(s ?? '').replace(/\r/g, '')).split('\n')) {
      let cur = '';
      for (const mot of para.split(/\s+/).filter(Boolean)) {
        const essai = cur ? `${cur} ${mot}` : mot;
        if (fnt(b).widthOfTextAtSize(essai, size) <= maxW) { cur = essai; continue; }
        if (cur) out.push(cur);
        cur = mot;
        while (fnt(b).widthOfTextAtSize(cur, size) > maxW && cur.length > 1) {
          // Mot plus large que la ligne : plus long début qui tient (recherche par moitiés)
          let lo = 1, hi = cur.length - 1;
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (fnt(b).widthOfTextAtSize(cur.slice(0, mid), size) <= maxW) lo = mid; else hi = mid - 1;
          }
          out.push(cur.slice(0, lo)); cur = cur.slice(lo);
        }
      }
      out.push(cur);
    }
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  };
  const rule = (x1, x2, y, { thickness = 0.8, color = LINE, dash } = {}) =>
    ctx.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color, dashArray: dash });
  const box = (x, y, w, h, opts = {}) => ctx.page.drawRectangle({ x, y, width: w, height: h, ...opts });
  return { ctx, text, lignes, rule, box, largeur };
}

/** Mention de bas de page : copie refaite par la GED, pas le PDF officiel du DME. */
function mentionGed(t, genereLe, page, total, source = 'données signées du DME') {
  const quand = genereLe instanceof Date ? genereLe : new Date();
  const d = `${String(quand.getDate()).padStart(2, '0')}/${String(quand.getMonth() + 1).padStart(2, '0')}/${quand.getFullYear()}`;
  t.text(`Copie refaite par la GED à partir des ${source}, le ${d}.${total > 1 ? `  Page ${page}/${total}` : ''}`,
    W / 2, 22, { size: 7, color: MUTED, align: 'center' });
}

/**
 * Ordonnance signée.
 * @param {object} o { numero, dateCreation, signeLe, signatureHash, typeOrdonnance,
 *   patient: { nom, prenom, dossier, age, ageEnviron, sexe }, contexte,
 *   lignes: [{ nom, quantite, unite, posologie, duree }],
 *   medecin: { nom, titre, onmc }, infirmier: { nom } | null, genereLe }
 */
export async function buildOrdonnancePdf(o) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(`Ordonnance N° ${String(o.numero).padStart(6, '0')}`));
  pdf.setProducer('GED — copie refaite depuis le DME');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const img = await logo();
  const logoImg = img ? await pdf.embedPng(img) : null;
  const t = outils(pdf, font, bold);
  const pages = [];
  let y;

  const entete = () => {
    t.ctx.page = pdf.addPage([W, H]); pages.push(t.ctx.page);
    y = H - M;
    const lw = dessinerLogo(t.ctx.page, logoImg, M, y, 56, 62);
    const x = M + (lw ? lw + 14 : 0);
    t.text(`ORDRE DE MALTE — ${HOPITAL}`, x, y - 16, { size: 13, b: true, color: BLEU, maxW: W - M - x });
    t.text(ADRESSE, x, y - 34, { size: 9, color: MUTED });
    t.text('Email : hsjm.communication@gmail.com', x, y - 48, { size: 9, color: MUTED });
    y -= 74;
    t.rule(M, W - M, y, { thickness: 1.2, color: BLEU });
    t.rule(M, W - M, y - 3, { thickness: 0.6, color: BLEU });
    y -= 18;

    // Cartouche patient + n° d'ordonnance
    const h = 62;
    t.box(M, y - h, W - 2 * M, h, { color: BLEU_SOFT, borderColor: rgb(0.78, 0.82, 0.95), borderWidth: 0.8 });
    const p = o.patient || {};
    t.text([p.nom, p.prenom].filter(Boolean).join(' ') || 'Patient', M + 14, y - 20, { size: 14, b: true, maxW: 290 });
    const infos = [p.dossier && `Dossier N° ${p.dossier}`, p.age != null && `${p.ageEnviron ? 'environ ' : ''}${p.age} ans`, p.sexe].filter(Boolean).join('  ·  ');
    t.text(infos, M + 14, y - 36, { size: 9, color: MUTED, maxW: 300 });
    if (o.contexte) t.text(o.contexte, M + 14, y - 50, { size: 9, maxW: 300 });
    t.text(`Ordonnance N° ${String(o.numero).padStart(6, '0')}`, W - M - 14, y - 22, { size: 13, b: true, color: BLEU, align: 'right' });
    t.text(`Le ${fmtDate(o.dateCreation, true)}`, W - M - 14, y - 38, { size: 9, color: MUTED, align: 'right' });
    y -= h + 22;
  };

  entete();
  t.text('PRESCRIPTION MÉDICALE', M, y, { size: 10, b: true, color: MUTED });
  t.rule(M + 140, W - M, y + 3, { color: rgb(0.85, 0.87, 0.95) });
  y -= 16;

  const lignes = o.lignes || [];
  const BAS = 230; // place gardée pour le bloc de signature sur la dernière page
  lignes.forEach((l, i) => {
    const details = [`Qté : ${l.quantite ?? ''} ${l.unite && l.unite !== 'ND' ? l.unite : ''}`.trim(), l.posologie, l.duree && `Durée : ${l.duree}`].filter(Boolean).join('   ·   ');
    const detailLignes = t.lignes(details, 9, W - 2 * M - 70);
    const h = 26 + detailLignes.length * 12;
    if (y - h < 70) { entete(); }
    t.box(M, y - h, W - 2 * M, h, { color: rgb(0.97, 0.98, 1), borderColor: rgb(0.86, 0.88, 0.96), borderWidth: 0.6 });
    t.box(M, y - h, 3, h, { color: BLEU_VIF });
    t.ctx.page.drawCircle({ x: M + 26, y: y - h / 2, size: 10, color: BLEU_VIF });
    t.text(String(i + 1), M + 26, y - h / 2 - 3.5, { size: 10, b: true, color: rgb(1, 1, 1), align: 'center' });
    t.text(l.nom, M + 48, y - 16, { size: 11, b: true, maxW: W - 2 * M - 60 });
    detailLignes.forEach((d, k) => t.text(d, M + 48, y - 30 - k * 12, { size: 9, color: MUTED }));
    y -= h + 6;
  });
  if (!lignes.length) { t.text('Aucun médicament lisible dans le DME pour cette ordonnance.', M, y - 10, { size: 9, color: MUTED }); y -= 24; }
  if (y < BAS) entete();

  // Bloc de signature, aligné à droite
  const bx = W / 2 + 10, bw = W - M - bx;
  let sy = Math.min(y - 14, 250);
  const parOrdre = o.typeOrdonnance === 'PAR_ORDRE';
  const inf = o.infirmier?.nom ? `Inf. ${o.infirmier.nom}` : 'infirmier prescripteur';
  if (parOrdre) {
    t.box(bx, sy - 18, bw, 18, { color: JAUNE_SOFT, borderColor: rgb(0.93, 0.83, 0.4), borderWidth: 0.6 });
    t.text(`P/O — ${inf}`, bx + bw / 2, sy - 12.5, { size: 9, b: true, color: ORANGE, align: 'center', maxW: bw - 10 });
    sy -= 26;
  }
  const sh = 62;
  t.box(bx, sy - sh, bw, sh, { borderColor: VERT, borderWidth: 1, color: rgb(0.95, 0.99, 0.96) });
  t.text('Signée électroniquement dans le DME', bx + bw / 2, sy - 18, { size: 9.5, b: true, color: VERT, align: 'center' });
  t.text(`le ${fmtDate(o.signeLe, true)}`, bx + bw / 2, sy - 32, { size: 9, color: VERT, align: 'center' });
  if (o.signatureHash) {
    t.text('Empreinte de signature :', bx + bw / 2, sy - 45, { size: 6.5, color: MUTED, align: 'center' });
    t.text(o.signatureHash, bx + bw / 2, sy - 54, { size: 5.6, color: MUTED, align: 'center', maxW: bw - 8 });
  }
  sy -= sh + 6;
  t.rule(bx, W - M, sy, { thickness: 1.2, color: INK });
  t.text(o.medecin?.nom ? `Dr ${o.medecin.nom.replace(/^Dr\.?\s+/i, '')}` : 'Médecin', bx + bw / 2, sy - 16, { size: 11, b: true, align: 'center', maxW: bw });
  t.text(o.medecin?.titre || 'Médecin', bx + bw / 2, sy - 29, { size: 9, color: MUTED, align: 'center', maxW: bw });
  if (o.medecin?.onmc) t.text(`N° ONMC : ${o.medecin.onmc}`, bx + bw / 2, sy - 42, { size: 9, align: 'center' });
  if (parOrdre) t.text(`Prescrit par ordre · ${inf}`, bx + bw / 2, sy - 55, { size: 8.5, color: ORANGE, align: 'center', maxW: bw });

  // Pied de page
  pages.forEach((p, i) => {
    t.ctx.page = p;
    t.rule(M, W - M, 50);
    t.text(`Valable 3 mois · ${HOPITAL}`, M, 38, { size: 8, color: MUTED });
    t.text('Document signé', W - M, 38, { size: 8, color: VERT, align: 'right' });
    mentionGed(t, o.genereLe, i + 1, pages.length);
  });
  return Buffer.from(await pdf.save());
}

/**
 * Bulletin d'examens, signé ou non (`signe: false` : marqué « NON SIGNÉ »).
 * @param {object} b { numero, type, dateCreation, signeLe, patient: { nom, prenom, age, ageEnviron, sexe, profession },
 *   service, chambre, lit, examens: [string], renseignements, resultats,
 *   signataire: { nom, titre }, signatureImage, cachetImage, genereLe }
 */
export async function buildBulletinPdf(b) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(`Bulletin d'examens N° ${b.numero}`));
  pdf.setProducer('GED — copie refaite depuis le DME');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const img = await logo();
  const logoImg = img ? await pdf.embedPng(img) : null;
  const signature = await embedImage(pdf, b.signatureImage);
  const cachet = await embedImage(pdf, b.cachetImage);
  const t = outils(pdf, font, bold);
  t.ctx.page = pdf.addPage([W, H]);
  let y = H - M;

  // En-tête centré
  const blocW = 300, bx0 = (W - blocW) / 2 - 20;
  const lw = dessinerLogo(t.ctx.page, logoImg, bx0, y, 56, 62);
  const tx = bx0 + (lw ? lw + 14 : 0);
  t.text('ORDRE DE MALTE', tx, y - 16, { size: 14, b: true, color: rgb(0.25, 0.25, 0.28) });
  t.text(HOPITAL, tx, y - 32, { size: 10.5, b: true });
  t.text('B.P. : 56 NJOMBE — Tél. : (237) 697 09 29 92', tx, y - 48, { size: 9, color: MUTED });
  y -= 76;
  t.rule(M, W - M, y, { thickness: 1.2, color: rgb(0.2, 0.2, 0.22) });
  y -= 34;
  const titre = "BULLETIN D'EXAMENS";
  const tw = t.text(titre, W / 2, y, { size: 17, b: true, align: 'center' });
  t.rule(W / 2 - tw / 2, W / 2 + tw / 2, y - 5, { thickness: 1.2, color: INK });
  y -= 22;
  const sousTitre = b.type === 'imagerie' ? 'IMAGERIE' : 'LABORATOIRE';
  t.text(sousTitre, W / 2, y, { size: 10.5, b: true, color: TEAL, align: 'center' });
  const nonSigne = b.signe === false;
  if (nonSigne) {
    const STATUTS = { BROUILLON: 'brouillon', RESULTATS_RECUS: 'résultats reçus' };
    const msg = `NON SIGNÉ — en attente de signature dans le DME${b.statut ? ` (${STATUTS[b.statut] || String(b.statut).toLowerCase()})` : ''}`;
    const mw = t.largeur(msg, 9, true) + 20;
    t.box(W / 2 - mw / 2, y - 22, mw, 15, { borderColor: ORANGE, borderWidth: 1, color: rgb(1, 0.96, 0.88) });
    t.text(msg, W / 2, y - 18, { size: 9, b: true, color: ORANGE, align: 'center' });
    y -= 18;
  }
  y -= 34;

  // Identité
  const champ = (label, valeur, x, yy, w) => {
    const lw = t.text(label, x, yy, { size: 10 });
    t.rule(x + lw + 4, x + lw + 4 + w, yy - 4, { dash: [1, 1.5], color: MUTED });
    if (valeur) t.text(valeur, x + lw + 8, yy, { size: 10.5, b: true, color: BLEU_VIF, maxW: w - 6 });
  };
  const p = b.patient || {};
  const col2 = W / 2 + 10;
  t.text('Nom et Prénom :', M, y, { size: 10 });
  t.text([p.nom, p.prenom].filter(Boolean).join('  '), M + 4, y - 16, { size: 11, b: true, color: BLEU_VIF, maxW: col2 - M - 20 });
  t.rule(M, col2 - 30, y - 21, { dash: [1, 1.5], color: MUTED });
  champ('Profession : ', p.profession, col2, y, W - M - col2 - 62);
  y -= 46;
  champ('Âge : ', p.age != null ? `${p.ageEnviron ? '~' : ''}${p.age}` : '', M, y, 36);
  t.text('ans', M + 78, y, { size: 10 });
  champ('Sexe : ', p.sexe, M + 112, y, 84);
  champ('Service : ', b.service, col2, y, 96);
  champ('Chambre : ', b.chambre, col2 + 154, y, W - M - col2 - 154 - 52);
  y -= 22;
  champ('Lit : ', b.lit, col2, y, 50);
  y -= 22;

  // Cadre à deux colonnes
  const cadreH = y - 96;
  const xm = W / 2;
  t.box(M, y - cadreH, W - 2 * M, cadreH, { borderColor: INK, borderWidth: 1.4 });
  t.ctx.page.drawLine({ start: { x: xm, y }, end: { x: xm, y: y - cadreH }, thickness: 1.2, color: INK });
  const gx = M + 14, gw = xm - M - 28, dx = xm + 14, dw = W - M - xm - 28;
  const titreCol = (s, cx, yy) => { const w = t.text(s, cx, yy, { size: 10, b: true, align: 'center' }); t.rule(cx - w / 2, cx + w / 2, yy - 2.5, { thickness: 0.8, color: INK }); };
  titreCol('EXAMENS DEMANDÉS', (M + xm) / 2, y - 24);
  titreCol('RÉSULTATS / COMPTE-RENDU', (xm + W - M) / 2, y - 24);

  // Colonne gauche : examens (8 lignes au moins)
  let gy = y - 52;
  const examens = (b.examens || []).filter(Boolean);
  const nLignes = Math.max(8, examens.length);
  const pas = Math.min(26, Math.max(15, (cadreH - 260) / nLignes));
  for (let i = 0; i < nLignes; i += 1) {
    t.text(`${i + 1}.`, gx, gy, { size: 9.5, color: MUTED });
    if (examens[i]) t.text(examens[i], gx + 20, gy, { size: 10, b: true, color: BLEU_VIF, maxW: gw - 22 });
    t.rule(gx + 18, gx + gw, gy - 5, { dash: [1, 1.5], color: MUTED });
    gy -= pas;
  }
  gy -= 6;
  t.text('Renseignements cliniques :', gx, gy, { size: 9.5, b: true });
  gy -= 8;
  const rH = 64;
  t.box(gx, gy - rH, gw, rH, { borderColor: LINE, borderWidth: 0.8 });
  t.lignes(b.renseignements || '', 8.5, gw - 12).slice(0, 6).forEach((l, i) => t.text(l, gx + 6, gy - 12 - i * 10, { size: 8.5 }));
  gy -= rH + 12;

  // Signature & cachet du prescripteur
  const basCadre = y - cadreH;
  t.rule(gx, gx + gw, gy, { color: LINE });
  t.text('Signature & Cachet', gx + gw, gy - 14, { size: 9.5, align: 'right' });
  const zoneH = gy - 20 - (basCadre + 26);
  const dessine = (im, x, yy, maxW, maxH) => {
    if (!im) return;
    const k = Math.min(maxW / im.width, maxH / im.height, 1);
    t.ctx.page.drawImage(im, { x, y: yy, width: im.width * k, height: im.height * k });
  };
  dessine(signature, gx + gw - 150, basCadre + 40, 90, Math.max(20, zoneH - 22));
  dessine(cachet, gx + gw - 62, basCadre + 40, 60, Math.max(20, zoneH - 22));
  if (b.signataire?.nom) t.text(b.signataire.nom, gx + gw - 60, basCadre + 30, { size: 8.5, color: MUTED, align: 'center', maxW: 140 });
  if (b.signataire?.titre) t.text(b.signataire.titre, gx + gw - 60, basCadre + 19, { size: 7.5, color: MUTED, align: 'center', maxW: 140 });
  t.text('Date :', gx, basCadre + 12, { size: 10 });
  t.text(fmtDate(b.signeLe || b.dateCreation), gx + 34, basCadre + 12, { size: 10, b: true, color: BLEU_VIF });
  if (nonSigne) t.text('Non signé dans le DME', gx, basCadre + 40, { size: 8, b: true, color: ORANGE, maxW: gw });
  else if (!signature) t.text(`Signé électroniquement dans le DME le ${fmtDate(b.signeLe, true)}`, gx, basCadre + 40, { size: 8, b: true, color: VERT, maxW: gw });

  // Colonne droite : résultats
  const ry = y - 44;
  const rzH = cadreH - 44 - 60;
  t.box(dx, ry - rzH, dw, rzH, { borderColor: LINE, borderWidth: 0.8, borderDashArray: [2, 2] });
  const res = t.lignes(b.resultats || '', 9, dw - 14);
  if (res.length) res.slice(0, Math.floor((rzH - 12) / 11)).forEach((l, i) => t.text(l, dx + 7, ry - 14 - i * 11, { size: 9 }));
  else t.text('Aucun résultat saisi sur le bulletin.', dx + 7, ry - 14, { size: 8.5, color: MUTED });
  t.text('Signature & Cachet', dx + dw, basCadre + 34, { size: 9.5, align: 'right' });
  t.text('Date :', dx, basCadre + 12, { size: 10 });
  t.text('../../....', dx + 34, basCadre + 12, { size: 10, b: true, color: MUTED });

  t.text(`SimCare+ — Système de Gestion de l'${HOPITAL}`, W / 2, basCadre - 22, { size: 8, color: MUTED, align: 'center' });
  mentionGed(t, b.genereLe, 1, 1, nonSigne ? 'données du DME (bulletin non signé)' : undefined);
  return Buffer.from(await pdf.save());
}
