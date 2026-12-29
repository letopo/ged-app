// Déplacement d'une carte du Suivi technique (glisser-déposer), fonctions pures.

/**
 * Applique un déplacement. `visibles` : colonnes telles qu'affichées (filtre « Mes
 * tâches » compris) ; les index du glisser-déposer se rapportent à elles, pas aux
 * colonnes complètes. Retourne { lists, avantId } : les nouvelles colonnes complètes
 * et la carte devant laquelle la carte est posée (null = fin de colonne).
 */
export function deplacerCarte(lists, visibles, { draggableId, source, destination }) {
  const carte = lists.find(l => l.id === source.droppableId)?.cards.find(c => c.id === draggableId);
  const arrivee = visibles.find(l => l.id === destination.droppableId);
  if (!carte || !arrivee) return null;
  const voisines = arrivee.cards.filter(c => c.id !== draggableId);
  const suivante = voisines[destination.index] || null;
  const precedente = voisines[destination.index - 1] || null;

  let avantId = suivante?.id || null;
  const nouvelles = lists.map(l => {
    let cards = l.cards.filter(c => c.id !== draggableId);
    if (l.id === destination.droppableId) {
      let i = cards.length;
      if (suivante) i = cards.findIndex(c => c.id === suivante.id);
      else if (precedente) i = cards.findIndex(c => c.id === precedente.id) + 1;
      avantId = cards[i]?.id || null;
      cards = [...cards.slice(0, i), { ...carte, listId: l.id }, ...cards.slice(i)];
    }
    return { ...l, cards };
  });
  return { lists: nouvelles, avantId };
}
