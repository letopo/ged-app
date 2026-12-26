// frontend/src/components/dt/circuitDT.js
// Circuit d'une demande de travaux (26/12/2026), commun à la page « Nouvelle DT »
// et à la création depuis la Discussion :
//   Major du service → Chef de Service (au besoin) → service technique
//   (Biomédical, Moyens Généraux ou Informatique) [→ SécuLog → Directeur du Soutien pour MG].
// - Le Major vise la demande. S'il est lui-même le demandeur, sa signature de
//   demandeur suffit : pas d'étape Major.
// - Le Chef de Service est facultatif quand le service a un Major (case à cocher) ;
//   sans Major, il vise la demande comme avant.
// - L'étape du service technique va à tous ses membres : le premier qui la prend la traite.
// Cadres du PDF (metadata.cadresParEtape) : 1 Demandeur (signé à la création),
// 2 Visa du service (dernier visa : Chef s'il est ajouté, sinon Major),
// 3 Validation finale (dernière étape). Les autres étapes valident sans signer le PDF.

// Comptes de secours (service non configuré) et étapes fixes des Moyens Généraux
const EMAILS = {
  directeurSoutien: ['hsjm.directeurdusoutien@gmail.com', 'hsjm.directeursoutien@gmail.com'],
  secuLog: ['hsjm.chefseculog@gmail.com', 'hsjm.securitelogistique@gmail.com'],
  mg: ['hsjm.moyengeneraux@gmail.com'],
  biomedical: ['hsjm.cellulebiomedicale@gmail.com'],
};

export const TYPES_DT = {
  MG: { label: 'Moyens Généraux', aide: 'Plomberie, électricité, bâtiment...', services: ['MG', 'Moyens Généraux'], secours: EMAILS.mg },
  Biomedical: { label: 'Biomédical', aide: 'Équipements médicaux', services: ['Biomédical', 'Biomedical'], secours: EMAILS.biomedical },
  Informatique: { label: 'Informatique', aide: 'Matériel, réseau, logiciels...', services: ['Informatique'], secours: [] },
};

export const PRIORITES_DT = [
  ['urgente', '🚨', 'Urgente', 'Soins ou sécurité en jeu : à traiter dans la journée', 'var(--danger)'],
  ['normale', '🔧', 'Normale', 'À traiter dans la semaine', 'var(--brand)'],
  ['programmable', '📅', 'Programmable', 'Peut attendre une intervention planifiée', 'var(--fg-muted)'],
];

const ORDRE = { major: 1, chef: 1.5, service: 2, secuLog: 3, directeurSoutien: 999 };

const actifs = (svc) => (svc?.members || []).filter((m) => m.isActive !== false && m.user);
const nom = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim();

/** Major et Chef de Service actifs d'un service (premier trouvé de chaque). */
export function encadrementDuService(service) {
  const membres = actifs(service);
  return {
    major: membres.find((m) => m.fonction === 'Major') || null,
    chef: membres.find((m) => m.fonction === 'Chef de Service') || null,
  };
}

/**
 * Étapes possibles du circuit et sélection par défaut.
 * @param services      services avec leurs membres (listsAPI.getServicesWithMembers)
 * @param serviceId     service demandeur
 * @param type          'MG' | 'Biomedical' | 'Informatique'
 * @param validateursFixes  validateurs du système (workflowAPI.getValidators), pour MG et les secours
 * @param demandeurId   utilisateur qui crée la demande
 * @param t             traduction
 * @returns {{ candidats, parDefaut, chefOptionnel, chefId, sansVisa }}
 */
export function construireCircuitDT({ services = [], serviceId, type, validateursFixes = [], demandeurId, t = (s, o) => (o ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => o[k]) : s) }) {
  const candidats = [];
  const svc = services.find((s) => s.id === serviceId);
  const { major, chef } = encadrementDuService(svc);
  const majorEstDemandeur = !!major && major.userId === demandeurId;

  if (major && !majorEstDemandeur) {
    candidats.push({ id: major.user.id, firstName: major.user.firstName, lastName: major.user.lastName, email: major.user.email,
      role: 'major', position: t('Major - {{service}}', { service: svc.name }), ordre: ORDRE.major });
  }
  // Le Chef est facultatif dès que le service a un Major
  const chefOptionnel = !!major;
  if (chef && !(major && chef.userId === major.userId)) {
    candidats.push({ id: chef.user.id, firstName: chef.user.firstName, lastName: chef.user.lastName, email: chef.user.email,
      role: 'chef', position: t('Chef de Service - {{service}}', { service: svc.name }), ordre: ORDRE.chef, optionnel: chefOptionnel });
  }

  // Étape du service technique : tous ses membres actifs (le premier qui la prend la traite)
  const def = TYPES_DT[type];
  if (def) {
    const tech = services.find((s) => def.services.includes(s.name));
    const membres = actifs(tech);
    if (!tech || membres.length === 0) {
      validateursFixes.filter((v) => def.secours.includes(v.email))
        .forEach((v) => candidats.push({ ...v, role: 'service', ordre: ORDRE.service }));
    } else {
      const dejaLa = new Set(candidats.map((v) => v.id));
      const libres = membres.filter((m) => !dejaLa.has(m.user.id));
      const parDefaut = (libres.find((m) => m.fonction === 'Chef de Service') || libres[0] || membres[0]).user;
      candidats.push({
        id: parDefaut.id, firstName: t('Service {{service}}', { service: tech.name }), lastName: '', email: parDefaut.email,
        role: 'service', serviceNom: tech.name,
        position: t('Tous les membres : {{noms}}', { noms: membres.map((m) => nom(m.user)).join(', ') }),
        poolServiceId: tech.id, ordre: ORDRE.service,
      });
    }
  }
  if (type === 'MG') {
    validateursFixes.filter((v) => EMAILS.secuLog.includes(v.email))
      .forEach((v) => candidats.push({ ...v, role: 'secuLog', ordre: ORDRE.secuLog }));
    validateursFixes.filter((v) => EMAILS.directeurSoutien.includes(v.email))
      .forEach((v) => candidats.push({ ...v, role: 'directeurSoutien', ordre: ORDRE.directeurSoutien }));
  }

  candidats.sort((a, b) => a.ordre - b.ordre);
  const parDefaut = candidats.filter((c) => !c.optionnel).map((c) => c.id);
  return {
    candidats: candidats.map((c, i) => ({ ...c, displayOrder: i + 1 })),
    parDefaut,
    chefOptionnel: chefOptionnel && candidats.some((c) => c.role === 'chef'),
    chefId: candidats.find((c) => c.role === 'chef')?.id || null,
    // Ni Major (autre que le demandeur) ni Chef : personne ne vise la demande dans le service
    sansVisa: !candidats.some((c) => ['major', 'chef'].includes(c.role)) && !majorEstDemandeur,
    majorEstDemandeur,
  };
}

/** Étapes retenues, dans l'ordre du circuit. */
export const etapesChoisies = (candidats, selection) => candidats
  .filter((c) => selection.includes(c.id))
  .sort((a, b) => a.ordre - b.ordre);

/** Cadre du PDF de chaque étape : { "2": 2, "4": 3 } (étape → cadre). */
export function cadresParEtape(etapes) {
  const cadres = {};
  if (!etapes.length) return cadres;
  let visa = -1;
  etapes.forEach((e, i) => { if (['major', 'chef'].includes(e.role)) visa = i; });
  const derniere = etapes.length - 1;
  if (visa >= 0 && visa !== derniere) cadres[String(visa + 1)] = 2;
  cadres[String(derniere + 1)] = 3;
  return cadres;
}

/** Étapes adressées à tout un service : [{ index, serviceId }]. */
export const servicePools = (etapes) => etapes
  .map((v, index) => (v.poolServiceId ? { index, serviceId: v.poolServiceId } : null))
  .filter(Boolean);
