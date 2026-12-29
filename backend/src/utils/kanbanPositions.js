// Suivi technique : ordre des cartes d'une colonne après un glisser-déposer.
export const PAS = 1000;

/** Ordre d'affichage : position, puis la plus récente d'abord (stable à égalité). */
export const ORDRE_CARTES = [['position', 'ASC'], ['createdAt', 'DESC'], ['id', 'ASC']];

/**
 * Ids de la colonne dans leur nouvel ordre : `carteId` posée devant `avantId`
 * (null ou carte disparue entre-temps = fin de colonne).
 */
export function ordreApres(ids, carteId, avantId) {
  const autres = ids.filter((id) => id !== carteId);
  const i = avantId ? autres.indexOf(avantId) : -1;
  return i < 0 ? [...autres, carteId] : [...autres.slice(0, i), carteId, ...autres.slice(i)];
}

/** Statut d'une carte libre d'après le nom de sa colonne (null = colonne personnalisée). */
export function statutDeListe(nom) {
  const n = String(nom || '').normalize('NFC').toLowerCase();
  if (n.includes('à faire')) return 'todo';
  if (n.includes('en cours')) return 'in_progress';
  if (n.includes('bloqué')) return 'blocked';
  if (n.includes('terminé')) return 'completed';
  return null;
}
