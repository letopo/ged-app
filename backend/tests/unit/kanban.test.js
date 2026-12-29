// Suivi technique : glisser-déposer des cartes (ordre et colonnes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ordreApres, statutDeListe } from '../../src/utils/kanbanPositions.js';
import { deplacerCarte } from '../../../frontend/src/utils/kanban.js';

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
