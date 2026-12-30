// frontend/src/components/schedules/programmeMensuelPdf.js
// « PROGRAMME DES MAJORS : NOVEMBRE 2026 » au format du planning papier (A4
// paysage) : logo, 31 colonnes, repos grisés, congés en une seule case, légende,
// puis Directrice des Soins (gauche) et Directeur Général (droite).
import jsPDF from 'jspdf';
import logoUrl from '../../assets/logo-ordre-malte.png';
import { SIGNATAIRES, casesLigne, colonnesMensuel, modeleDe, titreMensuel } from './mensuelRegles';

const W = 841.89; const H = 595.28; const M = 40;
const GRIS = [184, 184, 184];

const chargerImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

/** @returns {Promise<{ blob: Blob, signatureZones: object[] }>} zones en points pdf-lib (origine en bas) */
export async function construireMensuelPdf(schedule, mensuel) {
  const pdf = new jsPDF({ orientation: 'l', unit: 'pt', format: 'a4' });
  const colonnes = colonnesMensuel(schedule.year, schedule.month);
  pdf.setLineWidth(0.6);
  const police = (taille, gras) => { pdf.setFont('helvetica', gras ? 'bold' : 'normal'); pdf.setFontSize(taille); };
  const ajuster = (s, w, taille, gras) => { let t = taille; police(t, gras); while (t > 4.5 && pdf.getTextWidth(s) > w) { t -= 0.25; pdf.setFontSize(t); } };
  const centre = (s, x, y, w, taille, gras) => { if (!s) return; ajuster(s, w - 2, taille, gras); pdf.text(s, x + w / 2, y, { align: 'center', baseline: 'middle' }); };
  const gauche = (s, x, y, w, taille, gras) => { ajuster(s, w, taille, gras); pdf.text(s, x, y, { baseline: 'middle' }); };

  try {
    const img = await chargerImage(logoUrl);
    const h = 34;
    pdf.addImage(img, 'PNG', M, 26, h * (img.naturalWidth / img.naturalHeight), h);
  } catch { gauche('ORDRE DE MALTE - HOPITAL SAINT JEAN DE MALTE', M, 40, 300, 9, true); }
  centre(titreMensuel(schedule), 0, 76, W, 12, true);

  const top = 98; const hTete = 13; const colNom = 74;
  const colJ = (W - 2 * M - colNom) / colonnes.length;
  const xJ = (i) => M + colNom + i * colJ;
  const { legende } = modeleDe(schedule);
  const bas = legende.length * 11 + 106; // légende + signatures
  const hLigne = Math.max(8, Math.min(17, (H - 14 - bas - top - 2 * hTete) / (mensuel.lignes.length || 1)));
  const taille = Math.min(8.5, hLigne * 0.62);

  let y = top;
  for (const [titre, cle] of [['JOURS', 'lettre'], ['DATES', 'jour']]) {
    pdf.rect(M, y, colNom, hTete); gauche(titre, M + 3, y + hTete / 2, colNom - 5, 8.5, true);
    for (const c of colonnes) { pdf.rect(xJ(c.index), y, colJ, hTete); centre(String(c[cle]), xJ(c.index), y + hTete / 2, colJ, 8, true); }
    y += hTete;
  }
  for (const l of mensuel.lignes) {
    pdf.rect(M, y, colNom, hLigne); gauche(l.nom, M + 3, y + hLigne / 2, colNom - 5, taille);
    for (const c of casesLigne(l, colonnes)) {
      const w = c.nb * colJ;
      if (c.code === 'R') { pdf.setFillColor(...GRIS); pdf.rect(xJ(c.index), y, w, hLigne, 'FD'); } else pdf.rect(xJ(c.index), y, w, hLigne);
      centre(c.texte, xJ(c.index), y + hLigne / 2, w, taille);
    }
    y += hLigne;
  }

  y += 9;
  for (const x of legende) { gauche(x, M + colNom, y, 300, 8); y += 11; }

  // Signatures sous les libellés ; le coin bas droit reste libre pour le QR de vérification
  const roles = (schedule.validations?.length
    ? [...schedule.validations].sort((a, b) => a.validationOrder - b.validationOrder).map((v) => v.validatorRole)
    : schedule.validationWorkflow?.roles || ['dds', 'dg']);
  const yLabel = y + 12;
  const largeur = 180; const hauteur = Math.min(72, H - 12 - (yLabel + 8));
  const xGauche = M + colNom; const xDroite = W - M - 60 - largeur;
  const signatureZones = roles.map((role, k) => {
    const x = roles.length === 1 ? xDroite : xGauche + k * ((xDroite - xGauche) / (roles.length - 1));
    gauche(SIGNATAIRES[role] || role, x, yLabel, largeur, 9.5, true);
    return { index: k + 1, x, y: H - (yLabel + 8 + hauteur), width: largeur, height: hauteur };
  });
  return { blob: pdf.output('blob'), signatureZones };
}
