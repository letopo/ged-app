// frontend/src/components/schedules/signaturesPdf.js
// Signatures des plannings : chaque signature et son cachet tombent SOUS
// l'appellation de la personne (« La Directrice des Soins », « Vu, le Directeur
// Général »…), centrés dessous, sans toucher le tableau ni la légende.
// Le cadre a la taille d'un vrai cachet (58 mm de large, 26 mm de haut au plus),
// apposé en taille réelle au milieu du cadre par la GED (workflowController).

export const LARGEUR_SIGNATURE = 180;
export const HAUTEUR_SIGNATURE = 74;
const BAS_DE_PAGE = 18; // la mention « P.O. » d'un remplaçant s'écrit sous le cachet
const SOUS_LIBELLE = 7; // du milieu du libellé au haut du cadre
const QR = 78; // coin bas droit : QR de vérification ajouté à la fin du circuit

/** Place à garder sous le milieu des libellés, jusqu'au bord de la page */
export const PLACE_SIGNATURES = SOUS_LIBELLE + HAUTEUR_SIGNATURE + BAS_DE_PAGE;

/** Rôles à faire signer, dans l'ordre du circuit de validation */
export const rolesSignature = (schedule, defaut) => (schedule.validations?.length
  ? [...schedule.validations].sort((a, b) => a.validationOrder - b.validationOrder).map((v) => v.validatorRole)
  : defaut);

/**
 * Écrit les libellés (milieu à `y`) et rend les cadres placés dessous.
 * Premier signataire à gauche (`xGauche`), dernier à droite ; une seule
 * signature : à droite, ou au milieu de la page avec `seulAuMilieu`.
 * `hauteur` : cadre plus haut pour un cachet plus haut (laboratoire).
 * @returns {object[]} zones en points pdf-lib (origine en bas)
 */
export function poserSignatures(pdf, { libelles, y, xGauche, seulAuMilieu = false, police = 'helvetica', taille = 9.5, hauteur: voulue = HAUTEUR_SIGNATURE }) {
  const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
  const xDroite = W - QR - LARGEUR_SIGNATURE;
  const haut = y + SOUS_LIBELLE;
  const hauteur = Math.max(30, Math.min(voulue, H - BAS_DE_PAGE - haut));
  return libelles.map((libelle, k) => {
    const x = libelles.length > 1
      ? xGauche + k * ((xDroite - xGauche) / (libelles.length - 1))
      : seulAuMilieu ? (W - LARGEUR_SIGNATURE) / 2 : xDroite;
    pdf.setFont(police, 'bold'); pdf.setFontSize(taille);
    pdf.text(libelle, x + LARGEUR_SIGNATURE / 2, y, { align: 'center', baseline: 'middle' });
    return { index: k + 1, x, y: H - (haut + hauteur), width: LARGEUR_SIGNATURE, height: hauteur };
  });
}
