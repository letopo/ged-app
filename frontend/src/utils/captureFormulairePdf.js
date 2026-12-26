// frontend/src/utils/captureFormulairePdf.js
// Capture d'un modèle HTML en PDF A4 (html2canvas → jsPDF), avec la position des
// cadres de signature [data-sig-zone]. Sorti de pages/CreateFromTemplate.jsx le
// 26/12/2026 pour que la Discussion (ordre de mission…) produise exactement le
// même PDF et les mêmes zones que la page « Créer un document ».
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

/**
 * Mesure la position réelle des cadres de signature dans le DOM (en points PDF,
 * origine en bas à gauche), APRÈS masquage des éléments not-printable : le
 * layout correspond alors exactement à ce que html2canvas va capturer.
 * Renvoie null s'il n'y a aucun cadre.
 */
export function mesurerZonesSignature(container) {
  const sigZoneEls = container?.querySelectorAll('[data-sig-zone]');
  if (!sigZoneEls || sigZoneEls.length === 0) return null;
  const containerRect = container.getBoundingClientRect();
  // Facteur de conversion px → pt (A4 = 595.28 × 841.89 pt)
  const scaleX = 595.28 / container.offsetWidth;
  const scaleY = 841.89 / container.offsetHeight;

  return Array.from(sigZoneEls).map((el) => {
    const rect = el.getBoundingClientRect();
    const topPx = rect.top - containerRect.top;
    const leftPx = rect.left - containerRect.left;
    const wPx = el.offsetWidth;
    const hPx = el.offsetHeight;
    // Emplacement du titre du signataire (rempli par le serveur à la soumission)
    const labelEl = container.querySelector(`[data-sig-label="${el.dataset.sigZone}"]`);
    let label = null;
    if (labelEl) {
      const lr = labelEl.getBoundingClientRect();
      const lTop = lr.top - containerRect.top;
      label = {
        x: (lr.left - containerRect.left) * scaleX,
        y: 841.89 - (lTop + labelEl.offsetHeight) * scaleY,
        width: labelEl.offsetWidth * scaleX,
        height: labelEl.offsetHeight * scaleY,
      };
    }
    return {
      index: parseInt(el.dataset.sigZone, 10),
      x: leftPx * scaleX,
      // pdf-lib : Y = 0 en bas de page → convertir depuis le haut
      y: 841.89 - (topPx + hPx) * scaleY,
      width: wPx * scaleX,
      height: hPx * scaleY,
      ...(label ? { label } : {}),
    };
  }).sort((a, b) => a.index - b.index);
}

/**
 * Capture `container` en PDF A4.
 * @param {HTMLElement} container
 * @param {{ paysage?: boolean, onEtape?: (etape: 'capture'|'compression') => void }} options
 * @returns {Promise<{ blob: Blob, signatureZones: Array|null }>}
 */
export async function capturerFormulaireEnPdf(container, { paysage = false, onEtape } = {}) {
  const notPrintable = container.querySelectorAll('.not-printable');
  const printOnly = container.querySelectorAll('.print-only');
  notPrintable.forEach((el) => { el.style.display = 'none'; });
  printOnly.forEach((el) => { el.style.display = 'block'; });
  try {
    const signatureZones = mesurerZonesSignature(container);

    // scale: 2 = qualité A4 suffisante (300 DPI effectif) sans exploser la mémoire
    // scale: 3 produisait un canvas de ~55 MB bloquant le thread 5-8s sur tablette
    onEtape?.('capture');
    // Laisser le navigateur afficher le message avant de bloquer le thread
    await new Promise((r) => setTimeout(r, 50));
    const canvas = await html2canvas(container, {
      scale: 2,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: paysage ? 1697 : 1200,
      windowHeight: paysage ? 1200 : 1697,
      imageTimeout: 0,
      // Le titre du signataire n'est pas écrit dans le PDF : seule la place est réservée
      onclone: (doc) => doc.querySelectorAll('[data-sig-label-hint]').forEach((el) => { el.style.visibility = 'hidden'; }),
    });

    onEtape?.('compression');
    await new Promise((r) => setTimeout(r, 30));
    // JPEG au lieu de PNG : 5-10× plus léger, imperceptible sur A4 imprimé
    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    const pdfGenerator = new jsPDF({ orientation: paysage ? 'landscape' : 'portrait', unit: 'pt', format: 'a4', compress: true });
    const pdfWidth = pdfGenerator.internal.pageSize.getWidth();
    const pdfHeight = pdfGenerator.internal.pageSize.getHeight();
    pdfGenerator.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, '', 'FAST');
    return { blob: pdfGenerator.output('blob'), signatureZones };
  } finally {
    notPrintable.forEach((el) => { el.style.display = 'block'; });
    printOnly.forEach((el) => { el.style.display = 'none'; });
  }
}
