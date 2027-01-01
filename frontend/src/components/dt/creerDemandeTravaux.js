// frontend/src/components/dt/creerDemandeTravaux.js
// Création d'une demande de travaux (26/12/2026), commune à la page « Nouvelle DT »
// et à la Discussion : PDF du formulaire (DemandeTravaux, capturé à l'écran),
// envoi dans la GED, puis circuit de validation.
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import { listsAPI, documentsAPI, workflowAPI } from '../../services/api';
import { cadresParEtape, servicePools } from './circuitDT';

/** PDF A4 du formulaire affiché dans `element` (les champs de saisie sont masqués). */
export async function pdfDuFormulaire(element) {
  const caches = [...element.querySelectorAll('.not-printable')];
  const avant = caches.map((el) => el.style.display);
  caches.forEach((el) => { el.style.display = 'none'; });
  try {
    const canvas = await html2canvas(element, { scale: 2 });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
    return pdf.output('blob');
  } finally {
    caches.forEach((el, i) => { el.style.display = avant[i]; });
  }
}

/**
 * Crée le motif personnalisé au besoin. Renvoie le texte du motif.
 * @param motifId  id d'un motif de la liste, ou 'autre'
 */
export async function motifFinal({ motifId, motifText, customMotif, type }) {
  if (motifId !== 'autre') return motifText;
  const r = await listsAPI.createMotif({ name: customMotif.trim(), type });
  return r.data.data.name;
}

/**
 * Envoie le PDF dans la GED et lance le circuit.
 * @param element   conteneur du formulaire DemandeTravaux déjà rendu avec les bonnes valeurs
 * @param infos     { service, type, motif, demandeur, priorite, equipement } — equipement : choixPourEnvoi()
 *                   (ChoixEquipements.jsx), demandes Biomédical seulement
 * @param etapes    étapes retenues, dans l'ordre (etapesChoisies)
 * @param origine   'page' | 'discussion'
 * @returns id du document créé
 */
export async function creerDemandeTravaux({ element, infos, etapes, visibility, origine = 'page' }) {
  if (!etapes.length) throw new Error('Aucun validateur dans le circuit.');
  const blob = await pdfDuFormulaire(element);
  const data = new FormData();
  data.append('file', blob, `Demande_Travaux_${String(infos.service || '').replace(/\s/g, '_')}_${Date.now()}.pdf`);
  data.append('title', `Demande de travaux - ${infos.service}`);
  data.append('category', 'Demande de travaux');
  if (visibility) data.append('visibility', visibility);
  data.append('metadata', JSON.stringify({
    service: infos.service,
    type: infos.type,
    motif: infos.motif,
    demandeur: infos.demandeur,
    priorite: infos.priorite,
    ...(infos.equipement || {}),
    cadresParEtape: cadresParEtape(etapes),
    origine,
  }));
  const upload = await documentsAPI.upload(data);
  const documentId = upload.data.data.id;
  await workflowAPI.submitWorkflow({
    documentId,
    validatorIds: etapes.map((v) => v.id),
    servicePools: servicePools(etapes),
  });
  return documentId;
}
