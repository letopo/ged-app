// backend/src/utils/dtEquipement.js
// Demandes de travaux Biomédical ↔ équipements de la GMAO (01/01/2027).
//
// 1. Le demandeur choisit le ou les équipements en panne, ou « Pas dans la liste »
//    (une urgence n'est jamais bloquée par une liste incomplète).
//    → metadata.equipements [{ id, nom, marque, modele, numeroSerie, emplacement, service }]
//      ou metadata.equipementHorsListe { nom }.
// 2. Le service qui traite la demande peut corriger ce choix.
// 3. Le rapport d'intervention crée l'intervention dans la fiche de vie de chaque
//    équipement : une seule ligne par demande et par équipement, recalculée à
//    partir de tous les rapports (un nouveau rapport après contestation la complète).
import { Equipement, Intervention, Document } from '../models/index.js';
import sequelize from '../config/database.js';
import { isModuleActive } from './tenantModules.js';

export const CATEGORIE_DT = 'Demande de travaux';
const TYPE_BIOMEDICAL = 'Biomedical';
const MAX_EQUIPEMENTS = 10;
const PRIORITES = { urgente: 'urgent', normale: 'normal', programmable: 'faible' };
const RESULTATS = {
  repare: 'Réparé, remis en service', partiel: 'Réparé partiellement',
  non_reparable: 'Non réparable', sans_panne: 'Aucune panne constatée',
};
const CHAMPS = ['id', 'nom', 'marque', 'modele', 'numero_serie', 'emplacement', 'service', 'statut'];

const txt = (v, max) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

const forme = (e) => ({
  id: e.id, nom: e.nom, marque: txt(e.marque, 255), modele: txt(e.modele, 255),
  numeroSerie: txt(e.numero_serie, 255), emplacement: txt(e.emplacement, 150), service: txt(e.service, 255),
});

export const estDTBiomedical = (category, metadata) => category === CATEGORIE_DT && metadata?.type === TYPE_BIOMEDICAL;

/** Liste pour choisir l'équipement : identité de l'appareil seulement, ouverte à tout compte connecté. */
export async function listeEquipements(tenantId) {
  if (!(await isModuleActive(tenantId, 'gmao'))) return { actif: false, equipements: [] };
  const lignes = await Equipement.findAll({ where: { tenantId }, attributes: CHAMPS, order: [['nom', 'ASC'], ['id', 'ASC']] });
  return { actif: true, equipements: lignes.map((e) => ({ ...forme(e), statut: e.statut })) };
}

/** Équipements demandés par l'écran, relus dans la base (jamais les textes envoyés par le navigateur). */
async function lireEquipements(tenantId, demandes) {
  const ids = [...new Set((Array.isArray(demandes) ? demandes : [])
    .map((e) => Number(typeof e === 'object' && e ? e.id : e))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 2147483647))].slice(0, MAX_EQUIPEMENTS);
  if (!ids.length) return [];
  const lignes = await Equipement.findAll({ where: { tenantId, id: ids }, attributes: CHAMPS });
  return ids.map((id) => lignes.find((e) => e.id === id)).filter(Boolean).map(forme);
}

/** Métadonnées d'une demande à son envoi : équipements vérifiés, ou retirés s'ils n'ont rien à y faire. */
export async function metadataAvecEquipements(tenantId, metadata, { equipements, equipementHorsListe } = metadata || {}) {
  const { equipements: _e, equipementHorsListe: _h, ...reste } = metadata || {};
  if (!estDTBiomedical(CATEGORIE_DT, metadata) || !(await isModuleActive(tenantId, 'gmao'))) return reste;
  const choisis = await lireEquipements(tenantId, equipements);
  if (choisis.length) return { ...reste, equipements: choisis };
  if (equipementHorsListe) return { ...reste, equipementHorsListe: { nom: txt(equipementHorsListe.nom, 200) } };
  return reste;
}

/** « Moniteur — Philips MX450 — N/S 123 — Salle 2 » */
export const texteEquipement = (e) => [
  e.nom, [e.marque, e.modele].filter(Boolean).join(' '), e.numeroSerie ? `N/S ${e.numeroSerie}` : null, e.emplacement,
].filter(Boolean).join(' — ');

export function texteEquipements(metadata) {
  if (metadata?.equipements?.length) return metadata.equipements.map(texteEquipement).join('\n');
  if (metadata?.equipementHorsListe) return metadata.equipementHorsListe.nom || null;
  return null;
}

/** Le service corrige l'équipement. Retourne les nouvelles métadonnées. */
export async function corrigerEquipements(document, choix) {
  if (!estDTBiomedical(document.category, document.metadata)) {
    throw Object.assign(new Error('Seules les demandes Biomédical sont reliées aux équipements.'), { status: 400 });
  }
  const metadata = await metadataAvecEquipements(document.tenantId, document.metadata, choix || {});
  if (!metadata.equipements && !metadata.equipementHorsListe) {
    throw Object.assign(new Error('Choisissez un équipement, ou « Pas dans la liste ».'), { status: 400 });
  }
  await document.update({ metadata });
  // Rapport déjà envoyé : la fiche de vie suit la correction
  if (metadata.intervention) await enregistrerInterventions(document.id);
  return metadata;
}

// Jour civil de l'hôpital (le serveur est en UTC)
const jour = (d) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));

/** Contenu de l'intervention, à partir de tous les rapports de la demande. */
export function interventionDepuisDT(document, nbEquipements = 1) {
  const m = document.metadata || {};
  const rapports = m.interventions?.length ? m.interventions : [m.intervention];
  const dernier = rapports[rapports.length - 1];
  const plusieurs = rapports.length > 1;
  const joindre = (champ) => rapports.filter((r) => r[champ])
    .map((r) => (plusieurs ? `${new Date(r.le).toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala' })} : ${r[champ]}` : r[champ])).join('\n') || null;
  const minutes = rapports.reduce((s, r) => s + (r.dureeMinutes || 0), 0);
  return {
    type: 'corrective', statut: 'terminee', priorite: PRIORITES[m.priorite] || 'normal',
    date_planifiee: jour(document.createdAt || dernier.le), date_realisation: jour(dernier.le),
    technicien_id: dernier.par || null,
    description: txt(m.motif, 2000) || document.title,
    actions_effectuees: joindre('travaux'), pieces_remplacees: joindre('pieces'),
    duree_reelle: minutes ? Math.round(minutes / 0.6) / 100 : null, // en heures, comme dans la GMAO
    observations: [
      `Résultat : ${RESULTATS[dernier.resultat] || dernier.resultat}`,
      nbEquipements > 1 ? `Intervention commune à ${nbEquipements} équipements (durée totale).` : null,
    ].filter(Boolean).join('\n'),
    signale_par: txt([m.demandeur, m.service].filter(Boolean).join(' — '), 255),
  };
}

/** Crée ou met à jour les interventions de la demande dans les fiches de vie. Retourne leur nombre. */
export async function enregistrerInterventions(documentId) {
  return sequelize.transaction(async (transaction) => {
    // Verrou : deux enregistrements simultanés de la même demande passent l'un après l'autre
    const document = await Document.findByPk(documentId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!document?.metadata?.intervention || !estDTBiomedical(document.category, document.metadata)) return 0;
    const { tenantId } = document;
    if (!(await isModuleActive(tenantId, 'gmao'))) return 0;
    const ids = (document.metadata.equipements || []).map((e) => e.id);
    const presents = ids.length ? await Equipement.findAll({ where: { tenantId, id: ids }, attributes: ['id'], transaction }) : [];
    const lignes = await Intervention.findAll({ where: { tenantId, document_id: documentId }, order: [['id', 'ASC']], transaction });
    const libres = lignes.filter((l) => !presents.some((e) => e.id === l.equipement_id));
    const valeurs = interventionDepuisDT(document, presents.length);
    for (const { id } of presents) {
      // Équipement corrigé : la ligne de l'ancien passe au nouveau
      const ligne = lignes.find((l) => l.equipement_id === id) || libres.shift();
      if (ligne) await ligne.update({ ...valeurs, equipement_id: id }, { transaction });
      else await Intervention.create({ ...valeurs, equipement_id: id, document_id: documentId, tenantId }, { transaction });
    }
    for (const ligne of libres) await ligne.destroy({ transaction });
    return presents.length;
  });
}
