// frontend/src/components/schedules/programmeMensuelPdf.js
// « PROGRAMME DES MAJORS : NOVEMBRE 2026 » au format du planning papier (A4
// paysage) : logo, 31 colonnes, repos grisés, congés en une seule case, légende,
// puis Directrice des Soins (gauche) et Directeur Général (droite).
// « ROT/ASH » (agents des services hospitaliers) : en-tête texte, colonne Services.
// « ROT/BIOMED-RAD » : un tableau par service (RADIO…), son nom au-dessus.
// « ROT/PARMED » : une trentaine de noms, en-tête et légende resserrés (`compact`).
// Laboratoire : adresse à droite, week-ends grisés, une seule signature.
import jsPDF from 'jspdf';
import logoUrl from '../../assets/logo-ordre-malte.png';
import { casesLigne, colonnesMensuel, estGrisee, fusionServices, modeleDe, tableauxMensuel, tetesDe, titresMensuel } from './mensuelRegles';

const W = 841.89; const H = 595.28; const M = 40;
const GRIS = { R: [184, 184, 184], W: [140, 140, 140] };

const chargerImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

/** @returns {Promise<{ blob: Blob, signatureZones: object[] }>} zones en points pdf-lib (origine en bas) */
export async function construireMensuelPdf(schedule, mensuel) {
  const pdf = new jsPDF({ orientation: 'l', unit: 'pt', format: 'a4' });
  const modele = modeleDe(schedule);
  const { legende, services, sections, entete, gris, grisWeekEnd, signataires, note, compact, adresse, conges } = modele;
  const tableaux = tableauxMensuel(modele, mensuel.lignes);
  const colonnes = colonnesMensuel(schedule.year, schedule.month, modele.moisSeul);
  pdf.setLineWidth(0.6);
  const police = (taille, gras) => { pdf.setFont('helvetica', gras ? 'bold' : 'normal'); pdf.setFontSize(taille); };
  const ajuster = (s, w, taille, gras) => { let t = taille; police(t, gras); while (t > 4.5 && pdf.getTextWidth(s) > w) { t -= 0.25; pdf.setFontSize(t); } };
  const centre = (s, x, y, w, taille, gras) => { if (!s) return; ajuster(s, w - 2, taille, gras); pdf.text(s, x + w / 2, y, { align: 'center', baseline: 'middle' }); };
  const gauche = (s, x, y, w, taille, gras) => { ajuster(s, w, taille, gras); pdf.text(s, x, y, { baseline: 'middle' }); };

  if (entete) entete.forEach((x, i) => gauche(x, M, 28 + i * 11, 300, 8, true));
  else try {
    const img = await chargerImage(logoUrl);
    const h = 34;
    pdf.addImage(img, 'PNG', M, 26, h * (img.naturalWidth / img.naturalHeight), h);
  } catch { gauche('ORDRE DE MALTE - HOPITAL SAINT JEAN DE MALTE', M, 40, 300, 9, true); }
  (adresse || []).forEach((x, i) => centre(x, W - M - 170, 30 + i * 12, 170, 9, true));
  const titres = titresMensuel(schedule);
  titres.forEach((x, i) => centre(x, 0, (compact ? 28 : titres.length > 1 ? 64 : 76) + i * 14, W, titres.length > 1 ? 10.5 : 12, true));

  const top = compact ? 70 : titres.length > 1 ? 110 : 98; const hTete = 13;
  const colService = services && !sections ? 112 : 0; const colNom = colService + 74;
  const colJ = (W - 2 * M - colNom) / colonnes.length;
  const xJ = (i) => M + colNom + i * colJ;
  const bas = compact ? 108 : (legende.length + (note ? 1 : 0)) * 11 + 106; // légende + signatures
  const hLigne = Math.max(8, Math.min(17, (H - 14 - bas - top - tableaux.length * (2 * hTete + (sections ? 20 : 0))) / (mensuel.lignes.length || 1)));
  const taille = Math.min(8.5, hLigne * 0.62);

  let y = top;
  const tetes = tetesDe(modele);
  for (const tab of tableaux) {
    if (sections) { gauche(tab.titre, M + 1, y + 6, 300, 8.5, true); y += 12; }
    for (const [titre, cle, titreService] of [[tetes[0], 'lettre', ''], [tetes[1], 'jour', 'SERVICES']]) {
      if (colService) { pdf.rect(M, y, colService, hTete); if (titreService) gauche(titreService, M + 3, y + hTete / 2, colService - 5, 8.5, true); }
      pdf.rect(M + colService, y, colNom - colService, hTete); gauche(titre, M + colService + 3, y + hTete / 2, colNom - colService - 5, 8.5, true);
      for (const c of colonnes) { if (grisWeekEnd && c.weekEnd) { pdf.setFillColor(...GRIS.R); pdf.rect(xJ(c.index), y, colJ, hTete, 'FD'); } else pdf.rect(xJ(c.index), y, colJ, hTete); centre(String(c[cle]), xJ(c.index), y + hTete / 2, colJ, 8, true); }
      y += hTete;
    }
    const fusion = fusionServices(tab.lignes);
    for (const [i, l] of tab.lignes.entries()) {
      if (l.separation) { pdf.rect(M, y, W - 2 * M, hLigne); y += hLigne; continue; }
      if (colService && fusion[i]) { const h = fusion[i] * hLigne; pdf.rect(M, y, colService, h); gauche(l.service, M + 3, y + h / 2, colService - 5, taille); }
      pdf.rect(M + colService, y, colNom - colService, hLigne); gauche(l.nom, M + colService + 3, y + hLigne / 2, colNom - colService - 5, taille, colService > 0);
      for (const c of casesLigne(l, colonnes, conges)) {
        const w = c.nb * colJ;
        if (estGrisee(modele, c, colonnes)) { pdf.setFillColor(...(GRIS[gris] || GRIS.R)); pdf.rect(xJ(c.index), y, w, hLigne, 'FD'); } else pdf.rect(xJ(c.index), y, w, hLigne);
        centre(c.texte, xJ(c.index), y + hLigne / 2, w, taille);
      }
      y += hLigne;
    }
    if (sections) y += 8;
  }

  y += 9;
  if (compact) {
    let x = M;
    for (const s of ['Horaire', ...legende.map(([code, sens]) => `${code} = ${sens}`), note]) { gauche(s, x, y, 300, 8); x += pdf.getTextWidth(s) + 28; }
    y += 6;
  } else for (const [code, sens] of legende) {
    if (code === 'W') { pdf.setFillColor(...GRIS.W); pdf.rect(M + colNom, y - 4, 20, 8, 'FD'); } else gauche(code, M + colNom, y, 20, 8);
    gauche(`= ${sens}`, M + colNom + (services ? 26 : 9), y, 400, 8);
    y += 11;
  }
  if (note && !compact) { gauche(note, M + colNom, y, 400, 8); y += 11; }

  // Signatures sous les libellés ; le coin bas droit reste libre pour le QR de vérification
  const roles = (schedule.validations?.length
    ? [...schedule.validations].sort((a, b) => a.validationOrder - b.validationOrder).map((v) => v.validatorRole)
    : Object.keys(signataires));
  const yLabel = y + 12;
  const largeur = 180; const hauteur = Math.min(72, H - 12 - (yLabel + 8));
  const xGauche = services ? M + 20 : M + colNom; const xDroite = W - M - 60 - largeur;
  const signatureZones = roles.map((role, k) => {
    const x = roles.length === 1 ? (W - largeur) / 2 : xGauche + k * ((xDroite - xGauche) / (roles.length - 1));
    gauche(signataires[role] || role, x, yLabel, largeur, 9.5, true);
    return { index: k + 1, x, y: H - (yLabel + 8 + hauteur), width: largeur, height: hauteur };
  });
  return { blob: pdf.output('blob'), signatureZones };
}
