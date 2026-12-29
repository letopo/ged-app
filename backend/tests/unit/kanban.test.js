// Suivi technique : glisser-déposer des cartes (ordre et colonnes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ordreApres, statutDeListe } from '../../src/utils/kanbanPositions.js';
import { SANS_FILTRE, avancement, correspond, dateLimite, deplacerCarte, etatEcheance, etiquettesDe, titreCarte } from '../../../frontend/src/utils/kanban.js';

test('ordre de la colonne après un dépôt', () => {
  assert.deepEqual(ordreApres(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(ordreApres(['a', 'b', 'c'], 'a', 'c'), ['b', 'a', 'c']);
  assert.deepEqual(ordreApres(['a', 'b'], 'x', null), ['a', 'b', 'x']);
  assert.deepEqual(ordreApres(['a', 'b'], 'x', 'disparue'), ['a', 'b', 'x']);
  assert.equal(statutDeListe('⏸️ Bloqué'), 'blocked');
  assert.equal(statutDeListe('Divers'), null);
});

const L = (id, cartes) => ({ id, cards: cartes.map((c) => ({ id: c, moi: c.startsWith('m') })) });
const ids = (r) => Object.fromEntries(r.lists.map((l) => [l.id, l.cards.map((c) => c.id)]));
const geste = (draggableId, de, i, vers, j) => ({ draggableId, source: { droppableId: de, index: i }, destination: { droppableId: vers, index: j } });

test('déplacement : même colonne, autre colonne, colonne vide', () => {
  const lists = [L('A', ['a', 'b', 'c']), L('B', ['d']), L('C', [])];
  let r = deplacerCarte(lists, lists, geste('a', 'A', 0, 'A', 2));
  assert.deepEqual(ids(r).A, ['b', 'c', 'a']); assert.equal(r.avantId, null);
  r = deplacerCarte(lists, lists, geste('b', 'A', 1, 'B', 0));
  assert.deepEqual(ids(r), { A: ['a', 'c'], B: ['b', 'd'], C: [] }); assert.equal(r.avantId, 'd');
  r = deplacerCarte(lists, lists, geste('b', 'A', 1, 'C', 0));
  assert.deepEqual(ids(r).C, ['b']);
  assert.deepEqual(ids({ lists }).A, ['a', 'b', 'c'], 'l’état de départ n’est pas modifié');
});

test('déplacement avec le filtre « Mes tâches » : la bonne carte, à la bonne place', () => {
  const lists = [L('A', ['x', 'm1', 'y', 'm2']), L('B', ['z', 'm3', 'w'])];
  const visibles = lists.map((l) => ({ ...l, cards: l.cards.filter((c) => c.moi) }));
  const r = deplacerCarte(lists, visibles, geste('m2', 'A', 1, 'B', 1));
  assert.deepEqual(ids(r), { A: ['x', 'm1', 'y'], B: ['z', 'm3', 'm2', 'w'] });
  assert.equal(r.avantId, 'w');
});

test('étiquettes d’une carte : tableau, ancien format, étiquette supprimée', () => {
  const tableau = [{ id: 'e_0', nom: 'Plomberie', couleur: 'green' }];
  assert.deepEqual(etiquettesDe({ labels: ['e_0', { color: '#EB5A46' }, 'e_disparue', 'Texte'] }, tableau).map((e) => [e.nom, e.couleur]),
    [['Plomberie', 'green'], ['', 'red'], ['Texte', 'grey']]);
  assert.deepEqual(etiquettesDe({ labels: null }, tableau), []);
});

test('échéance : la date de création reprise par l’ancien import n’en est pas une', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  const c = (dueDate, plus = {}) => ({ dueDate, status: 'todo', ...plus });
  assert.equal(dateLimite(c('2026-01-02T08:00:00Z', { workRequest: { createdAt: '2026-01-02T08:00:00.000Z' } })), null);
  assert.equal(etatEcheance(c('2026-12-28T10:00:00Z'), now).etat, 'retard');
  assert.equal(etatEcheance(c('2026-12-28T10:00:00Z', { status: 'completed' }), now).etat, 'fait');
  assert.equal(etatEcheance(c('2026-12-30T10:00:00Z'), now).etat, 'proche');
  assert.equal(etatEcheance(c('2027-01-30T10:00:00Z'), now).etat, 'avenir');
});

test('filtres, titre et avancement', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  const dt = { title: 'Demande de travaux - Pédiatrie', assignedTo: 'u1', priority: 'high', labels: ['e_0'], dueDate: '2027-01-02T10:00:00Z', status: 'todo', workRequest: { metadata: { motif: 'Porte cassée', demandeur: 'X' } } };
  const ets = [{ id: 'e_0', nom: 'Bâtiment', couleur: 'red' }];
  const ok = (f, c = dt) => correspond(c, { ...SANS_FILTRE, ...f }, ets, now);
  assert.deepEqual(titreCarte(dt), { titre: 'Pédiatrie', detail: 'Porte cassée' });
  assert.ok(ok({ texte: 'cassee pediatrie' }) && ok({ texte: 'batiment' }) && !ok({ texte: 'fenêtre' }));
  assert.ok(ok({ membres: ['u1', 'aucun'] }) && !ok({ membres: ['aucun'] }));
  assert.ok(ok({ echeances: ['semaine'] }) && !ok({ echeances: ['retard', 'sans'] }));
  assert.ok(ok({ etiquettes: ['e_0'], priorites: ['high'] }) && !ok({ etiquettes: ['e_0'], priorites: ['low'] }) && !ok({ etiquettes: ['aucune'] }));
  assert.deepEqual(avancement({ checklists: [{ items: [{ done: true }, { done: false }] }, {}] }), { faits: 1, total: 2 });
});
