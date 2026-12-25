// backend/src/utils/dtPriorite.js
// Priorité d'une demande de travaux (25/12/2026), choisie à la création
// (metadata.priorite). Elle règle les relances, le retard au tableau de bord
// et la priorité de la carte du Suivi technique.
export const PRIORITES = {
  urgente: {
    libelle: 'Urgente', carte: 'urgent',
    premiereRelanceHeures: 4, intervalleJours: 1, auteurApresJours: 2, retardApresJours: 1,
  },
  normale: {
    libelle: 'Normale', carte: 'medium',
    premiereRelanceHeures: 48, intervalleJours: 2, auteurApresJours: 7, retardApresJours: 7,
  },
  programmable: {
    libelle: 'Programmable', carte: 'low',
    premiereRelanceHeures: 7 * 24, intervalleJours: 7, auteurApresJours: 30, retardApresJours: 30,
  },
};

/** Code de priorité d'une demande (normale par défaut, et pour les anciennes). */
export const prioriteDe = (metadata) => (PRIORITES[metadata?.priorite] ? metadata.priorite : 'normale');
export const reglesPriorite = (metadata) => PRIORITES[prioriteDe(metadata)];
