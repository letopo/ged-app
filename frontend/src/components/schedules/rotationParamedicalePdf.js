// frontend/src/components/schedules/rotationParamedicalePdf.js
// « ROTATION DU PERSONNEL PARAMEDICAL - SERVICES HOSPITALIERS ET PHARMACIE » au
// format du planning papier (A4 paysage) : files × services, roulement du mois
// (repos grisés), légende, puis Directrice des soins (gauche) et DG (droite).
import jsPDF from 'jspdf';
import scheduleService from '../../services/scheduleService';
import { ENTETE, HORAIRES, PAUSE, SIGNATAIRES, estGrisee, groupesColonnes, lignesPersonne, titreRotation } from './rotationRegles';

const W = 841.89; const H = 595.28; const M = 24;
const GRIS = [196, 196, 196];

/** @returns {{ blob: Blob, signatureZones: object[] }} zones en points pdf-lib (origine en bas) */
export function construireRotationPdf(schedule, rotation) {
  const pdf = new jsPDF({ orientation: 'l', unit: 'pt', format: 'a4' });
  const jours = scheduleService.joursDuMois(schedule.year, schedule.month);
  const { colonnes, files, roulement } = rotation;
  pdf.setLineWidth(0.6);

  const texte = (s, x, y, { taille = 8, style = 'normal', align = 'left' } = {}) => {
    pdf.setFont('helvetica', style); pdf.setFontSize(taille);
    pdf.text(String(s ?? ''), x, y, { align, baseline: 'middle' });
  };
  // Une ligne centrée ; la taille baisse jusqu'à tenir dans la largeur
  const centre = (s, x, y, w, { taille = 8, style = 'normal' } = {}) => {
    if (!s) return;
    pdf.setFont('helvetica', style);
    let t = taille; pdf.setFontSize(t);
    while (t > 4.5 && pdf.getTextWidth(s) > w - 3) { t -= 0.25; pdf.setFontSize(t); }
    pdf.text(s, x + w / 2, y, { align: 'center', baseline: 'middle' });
  };
  const rect = (x, y, w, h, gris) => { if (gris) { pdf.setFillColor(...GRIS); pdf.rect(x, y, w, h, 'FD'); } else pdf.rect(x, y, w, h); };

  // En-tête
  ENTETE.forEach((l, i) => texte(l, M + 6, M + 4 + i * 11, { taille: 8 }));
  titreRotation(schedule, scheduleService.getMonthName(schedule.month))
    .forEach((l, i) => texte(l, W / 2, M + 4 + i * 11, { taille: 9, style: 'bold', align: 'center' }));

  // Place : signatures et légende en bas, roulement au-dessus, files dans le reste
  const top = M + 36; const hTete = 13; const colFile = 40;
  const hSignature = 74; const hLegende = 38;
  const hJour = Math.max(8, Math.min(14, 190 / (roulement.length + 2)));
  const hRoulement = (roulement.length + 2) * hJour;
  const colW = (W - 2 * M - colFile) / (colonnes.length || 1);
  const xCol = (i) => M + colFile + i * colW;
  const dispo = H - M - hSignature - hLegende - hRoulement - 8 - (top + 2 * hTete);
  const besoinCase = (c) => c.reduce((n, p) => n + lignesPersonne(p).length, 0);
  const besoins = files.map((f) => Math.max(3, ...f.cases.map(besoinCase)));
  const pas = Math.max(5, Math.min(10.5, (dispo - files.length * 5) / (besoins.reduce((a, b) => a + b, 0) || 1)));
  const taille = Math.min(8, pas * 0.84);
  const libre = Math.max(0, dispo - besoins.reduce((a, b) => a + b * pas + 5, 0)) / (files.length || 1);
  const hauteurs = besoins.map((b) => b * pas + 5 + Math.min(libre, 22));

  // En-têtes FILE | groupes | services
  rect(M, top, colFile, 2 * hTete);
  centre('FILE', M, top + hTete, colFile, { taille: 8, style: 'bold' });
  for (const g of groupesColonnes(colonnes)) {
    const x = xCol(g.debut); const w = g.nb * colW;
    rect(x, top, w, g.services ? hTete : 2 * hTete);
    if (g.services) { centre(g.groupe, x, top + hTete / 2, w, { style: 'bold' }); continue; }
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(7.5);
    const mots = pdf.splitTextToSize(g.groupe || ' ', w - 4).slice(0, 2);
    mots.forEach((l, i) => centre(l, x, top + hTete + (i - (mots.length - 1) / 2) * 9, w, { taille: 7.5, style: 'bold' }));
  }
  colonnes.forEach((c, i) => {
    if (!c.service) return;
    rect(xCol(i), top + hTete, colW, hTete);
    centre(c.service, xCol(i), top + hTete * 1.5, colW, { style: 'bold' });
  });

  // Files : 1re personne en haut de la case, la dernière en bas, les autres à la suite
  let y = top + 2 * hTete;
  files.forEach((f, fi) => {
    const h = hauteurs[fi];
    rect(M, y, colFile, h);
    centre(f.nom, M, y + h / 2, colFile, { taille: 9, style: 'bold' });
    f.cases.forEach((c, ci) => {
      const x = xCol(ci);
      let yp = y + 2.5;
      c.forEach((p, k) => {
        const lignes = lignesPersonne(p);
        const hp = lignes.length * pas;
        if (k > 0 && k === c.length - 1) yp = y + h - 2.5 - hp;
        if (estGrisee(p)) { pdf.setFillColor(...GRIS); pdf.rect(x, yp - 1, colW, hp + 1, 'F'); }
        lignes.forEach((l, i) => centre(l.texte, x, yp + (i + 0.5) * pas, colW, { taille: taille * l.taille }));
        yp += hp;
      });
      pdf.rect(x, y, colW, h);
    });
    y += h;
  });
  pdf.setLineWidth(1.4); pdf.rect(M, top, W - 2 * M, y - top); pdf.setLineWidth(0.6);

  // Roulement du mois
  y += 8;
  const yRoulement = y;
  const colNom = 74; const colJ = (W - 2 * M - colNom) / jours.length;
  const tJour = Math.min(8, hJour * 0.62);
  const ligneRoulement = (nom, valeurs, { gras = false, gris }) => {
    rect(M, y, colNom, hJour, gras);
    pdf.setFont('helvetica', gras ? 'bold' : 'normal');
    let t = tJour; pdf.setFontSize(t);
    while (t > 4.5 && pdf.getTextWidth(nom) > colNom - 5) { t -= 0.25; pdf.setFontSize(t); }
    pdf.text(nom, M + 3, y + hJour / 2, { baseline: 'middle' });
    valeurs.forEach((v, i) => {
      rect(M + colNom + i * colJ, y, colJ, hJour, gris(v));
      centre(String(v || ''), M + colNom + i * colJ, y + hJour / 2, colJ, { taille: tJour, style: gras ? 'bold' : 'normal' });
    });
    y += hJour;
  };
  ligneRoulement('Dates', jours.map((j) => j.lettre), { gras: true, gris: () => true });
  ligneRoulement('Noms', jours.map((j) => j.jour), { gras: true, gris: () => true });
  roulement.forEach((l) => ligneRoulement(l.nom, jours.map((j) => l.jours[j.jour - 1]), { gris: (v) => v === 'R' }));
  pdf.setLineWidth(1.4); pdf.rect(M, yRoulement, W - 2 * M, y - yRoulement); pdf.setLineWidth(0.6);

  // Légende
  const yl = y + 9;
  const legende = (code, s, x, yy) => { texte(code, x, yy); texte(s, x + 18, yy, { style: 'italic' }); };
  texte('Horaire', M + 66, yl); legende('J :', HORAIRES.J, M + 98, yl); legende('N :', HORAIRES.N, M + 98, yl + 10);
  texte('Permanents :', W / 2 + 4, yl); pdf.line(W / 2 + 4, yl + 4, W / 2 + 50, yl + 4);
  legende('P :', HORAIRES.P, W / 2 + 70, yl); legende('R :', HORAIRES.R, W - M - 130, yl);
  texte(PAUSE, W / 2, yl + 20, { align: 'center' });

  // Signatures sous les libellés ; le coin bas droit reste libre pour le QR de vérification
  const yLabel = yl + 31;
  const largeur = 180; const hauteur = Math.min(62, H - 10 - (yLabel + 6));
  const roles = (schedule.validations?.length
    ? [...schedule.validations].sort((a, b) => a.validationOrder - b.validationOrder).map((v) => v.validatorRole)
    : schedule.validationWorkflow?.roles || ['dds', 'dg']);
  const xDroite = W - M - 70 - largeur;
  const signatureZones = roles.map((role, k) => {
    const x = roles.length === 1 ? xDroite : M + k * ((xDroite - M) / (roles.length - 1));
    texte(SIGNATAIRES[role] || role, x, yLabel, { taille: 9, style: 'bold' });
    return { index: k + 1, x, y: H - (yLabel + 6 + hauteur), width: largeur, height: hauteur };
  });

  return { blob: pdf.output('blob'), signatureZones };
}
