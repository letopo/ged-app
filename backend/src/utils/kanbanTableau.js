// Suivi technique : réglages d'un tableau (étiquettes, fond) et accès aux
// colonnes et cartes de l'établissement.
import { TrelloBoard, TrelloList, TrelloCard } from '../models/index.js';
import { statutDeListe } from './kanbanPositions.js';

export const COULEURS = ['green', 'yellow', 'orange', 'red', 'purple', 'blue', 'sky', 'lime', 'pink', 'grey'];
const FOND_DEFAUT = { MG: 'ocean', Biomedical: 'foret', Informatique: 'violet' };
export const FONDS = ['ocean', 'foret', 'violet', 'marine', 'coucher', 'rose', 'ardoise', 'lagon'];

/** Étiquettes du tableau ; à défaut, celles prévues à la création (settings.default_labels). */
export function etiquettesDuTableau(settings) {
  if (Array.isArray(settings?.etiquettes)) return settings.etiquettes;
  const noms = Array.isArray(settings?.default_labels) ? settings.default_labels : [];
  if (!noms.length) return ['green', 'yellow', 'orange', 'red', 'purple', 'blue'].map((c) => ({ id: `e_${c}`, nom: '', couleur: c }));
  const ordre = ['blue', 'green', 'yellow', 'purple', 'orange', 'sky', 'lime', 'pink', 'grey'];
  return noms.map((nom, i) => ({ id: `e_${i}`, nom: String(nom), couleur: /urgent/i.test(nom) ? 'red' : ordre[i % ordre.length] }));
}

export const fondDuTableau = (board) => (FONDS.includes(board.settings?.fond) ? board.settings.fond : FOND_DEFAUT[board.serviceType] || 'ocean');

/** Liste d'étiquettes reçue de l'écran : nettoyée, ou null si elle est invalide. */
export function nettoyerEtiquettes(liste) {
  if (!Array.isArray(liste) || liste.length > 40) return null;
  const vues = new Set();
  const propres = [];
  for (const e of liste) {
    if (!/^e_[\w-]{1,40}$/.test(e?.id || '') || vues.has(e.id) || !COULEURS.includes(e.couleur)) return null;
    vues.add(e.id);
    propres.push({ id: e.id, nom: String(e.nom || '').trim().slice(0, 60), couleur: e.couleur });
  }
  return propres;
}

/** Colonne du circuit des demandes de travaux : ni renommée, ni archivée. */
export const colonneFixe = (list) => statutDeListe(list.name) !== null;

// Les colonnes et les cartes ne portent pas l'établissement : on passe par le tableau.
export async function colonneAccessible(listId, options = {}) {
  const list = listId ? await TrelloList.findByPk(listId, options) : null;
  const board = list && await TrelloBoard.findOne({ where: { id: list.boardId }, transaction: options.transaction });
  return board ? { list, board } : null;
}
export async function carteAccessible(cardId, options = {}) {
  const card = cardId ? await TrelloCard.findByPk(cardId, options) : null;
  const colonne = card && await colonneAccessible(card.listId, { transaction: options.transaction });
  return colonne ? { card, ...colonne } : null;
}

const PRIORITES = ['urgent', 'high', 'medium', 'low'];
const creation = (c) => new Date(c.workRequest?.createdAt || c.createdAt).getTime();
// L'ancien import mettait la date de création de la demande en échéance : ignorée
const limite = (c) => {
  if (!c.dueDate) return Infinity;
  const d = new Date(c.dueDate).getTime();
  return c.workRequest && d === new Date(c.workRequest.createdAt).getTime() ? Infinity : d;
};
export const TRIS = {
  recentes: (a, b) => creation(b) - creation(a),
  anciennes: (a, b) => creation(a) - creation(b),
  echeance: (a, b) => limite(a) - limite(b) || 0,
  priorite: (a, b) => PRIORITES.indexOf(a.priority) - PRIORITES.indexOf(b.priority),
  titre: (a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true }),
};
