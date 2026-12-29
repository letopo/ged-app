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

// ── Affichage d'une carte ───────────────────────────────────────────────────
export const COULEURS = {
  green:  { fond: '#4bce97', nom: 'Vert' },   yellow: { fond: '#f5cd47', nom: 'Jaune' },
  orange: { fond: '#fea362', nom: 'Orange' }, red:    { fond: '#f87168', nom: 'Rouge' },
  purple: { fond: '#9f8fef', nom: 'Violet' }, blue:   { fond: '#579dff', nom: 'Bleu' },
  sky:    { fond: '#6cc3e0', nom: 'Ciel' },   lime:   { fond: '#94c748', nom: 'Citron vert' },
  pink:   { fond: '#e774bb', nom: 'Rose' },   grey:   { fond: '#a5adba', nom: 'Gris' },
};
export const FONDS = {
  ocean:   'linear-gradient(135deg, #0c66e4 0%, #09326c 100%)',
  foret:   'linear-gradient(135deg, #1f845a 0%, #164b35 100%)',
  violet:  'linear-gradient(135deg, #6e5dc6 0%, #352c63 100%)',
  marine:  'linear-gradient(135deg, #1b3a6b 0%, #0f2340 100%)',
  coucher: 'linear-gradient(135deg, #c25100 0%, #943d73 100%)',
  rose:    'linear-gradient(135deg, #943d73 0%, #50253f 100%)',
  ardoise: 'linear-gradient(135deg, #596773 0%, #2c3e5d 100%)',
  lagon:   'linear-gradient(135deg, #206a83 0%, #164555 100%)',
};

// Anciennes étiquettes : la couleur était enregistrée sur la carte
const ANCIENNES = {
  '#61bd4f': 'green', '#f2d600': 'yellow', '#ff9f1a': 'orange', '#eb5a46': 'red', '#c377e0': 'purple',
  '#0079bf': 'blue', '#00c2e0': 'sky', '#51e898': 'lime', '#ff78cb': 'pink', '#344563': 'grey',
};
/** Étiquettes d'une carte, d'après celles du tableau. */
export function etiquettesDe(card, etiquettes = []) {
  return (card.labels || []).map((l) => {
    if (typeof l !== 'string') return l?.color ? { id: l.color, nom: '', couleur: ANCIENNES[String(l.color).toLowerCase()] || 'grey' } : null;
    return etiquettes.find((e) => e.id === l) || (l.startsWith('e_') ? null : { id: l, nom: l, couleur: 'grey' });
  }).filter(Boolean);
}

/** Demande de travaux : le service en titre et le motif dessous (tous les titres se ressemblent). */
export function titreCarte(card) {
  const m = card.workRequest?.metadata;
  const service = String(card.title || '').match(/^Demande de travaux\s*[-–—:]\s*(.+)$/i)?.[1];
  return { titre: (card.workRequest && service) || card.title, detail: card.workRequest ? String(m?.motif || '').trim() : '' };
}

export const estFinie = (card) => ['completed', 'cancelled'].includes(card.status);

/** Échéance réelle. L'ancien import y mettait la date de création de la demande : ignorée. */
export function dateLimite(card) {
  if (!card.dueDate) return null;
  const d = new Date(card.dueDate);
  if (card.workRequest?.createdAt && d.getTime() === new Date(card.workRequest.createdAt).getTime()) return null;
  return d;
}
export function etatEcheance(card, maintenant = new Date()) {
  const date = dateLimite(card);
  if (!date) return null;
  const reste = date - maintenant;
  if (estFinie(card)) return { date, etat: 'fait', texte: 'Terminé' };
  if (reste < 0) return { date, etat: 'retard', texte: 'En retard' };
  if (reste < 36 * 3600e3) return { date, etat: 'proche', texte: 'Bientôt' };
  return { date, etat: 'avenir', texte: '' };
}

export function avancement(card) {
  const items = (card.checklists || []).flatMap((c) => c.items || []);
  return { faits: items.filter((i) => i.done).length, total: items.length };
}

// ── Filtres du tableau ──────────────────────────────────────────────────────
export const SANS_FILTRE = { texte: '', membres: [], echeances: [], etiquettes: [], priorites: [] };
export const nbFiltres = (f) => (f.texte.trim() ? 1 : 0) + f.membres.length + f.echeances.length + f.etiquettes.length + f.priorites.length;
const simple = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Entre rubriques : toutes ; dans une rubrique : au moins une. */
export function correspond(card, f, etiquettes = [], maintenant = new Date()) {
  if (f.texte.trim()) {
    const m = card.workRequest?.metadata || {};
    const dans = simple([card.title, card.description, m.motif, m.demandeur, m.service,
      card.assignee && `${card.assignee.firstName} ${card.assignee.lastName}`,
      ...etiquettesDe(card, etiquettes).map((e) => e.nom)].join(' '));
    if (!simple(f.texte).split(/\s+/).filter(Boolean).every((mot) => dans.includes(mot))) return false;
  }
  if (f.membres.length && !f.membres.includes(card.assignedTo || 'aucun')) return false;
  if (f.priorites.length && !f.priorites.includes(card.priority)) return false;
  if (f.etiquettes.length) {
    const ids = etiquettesDe(card, etiquettes).map((e) => e.id);
    if (!f.etiquettes.some((id) => (id === 'aucune' ? !ids.length : ids.includes(id)))) return false;
  }
  if (f.echeances.length) {
    const e = etatEcheance(card, maintenant);
    const ok = f.echeances.some((x) => {
      if (x === 'sans') return !e;
      if (x === 'retard') return e?.etat === 'retard';
      return !!e && e.etat !== 'fait' && e.date >= maintenant && e.date - maintenant < 7 * 86400e3; // semaine
    });
    if (!ok) return false;
  }
  return true;
}

// ── Membres ─────────────────────────────────────────────────────────────────
export const nomComplet = (u) => `${u?.firstName || ''} ${u?.lastName || ''}`.trim() || 'Compte supprimé';
export const initiales = (u) => `${u?.firstName?.[0] || ''}${u?.lastName?.[0] || ''}`.toUpperCase() || '?';
const TEINTES = ['#0c66e4', '#1f845a', '#6e5dc6', '#ae2e24', '#206a83', '#943d73', '#a54800', '#4c6b1f'];
export const teinte = (u) => TEINTES[[...String(u?.id || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % TEINTES.length];
