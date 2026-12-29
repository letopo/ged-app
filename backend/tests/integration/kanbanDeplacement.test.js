// Suivi technique : déplacement des cartes par l'API.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { TrelloBoard, TrelloList, TrelloCard, Document, Workflow } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
let f, user, service, faire, cours, ailleurs, cartes;
const serviceType = 'Informatique';

before(async () => {
  f = makeFactory(await createTenant());
  user = await f.user({});
  service = await f.service(`Info ${Math.random().toString(36).slice(2, 8)}`);
  await f.run(async () => {
    const b = await TrelloBoard.create({ name: 'T', serviceType });
    faire = await TrelloList.create({ boardId: b.id, name: '📝 À faire', position: 0 });
    cours = await TrelloList.create({ boardId: b.id, name: '🚧 En cours', position: 1 });
    const b2 = await TrelloBoard.create({ name: 'T2', serviceType: 'MG' });
    ailleurs = await TrelloList.create({ boardId: b2.id, name: 'X', position: 0 });
    cartes = [];
    // Toutes à la position 0, comme les cartes créées automatiquement
    for (const title of ['un', 'deux', 'trois', 'quatre']) cartes.push(await TrelloCard.create({ listId: faire.id, title, createdBy: user.id, position: 0 }));
  });
});
after(() => sequelize.close());

const h = () => authHeaders(f.tenant, user);
const colonne = async (l) => {
  const r = await request(app).get(`/api/trello/board/${serviceType}`).set(h());
  return r.body.data.lists.find((x) => x.id === l.id).cards.map((c) => c.title);
};
const deplacer = (c, l, avantId = null) => request(app).put(`/api/trello/cards/${c.id}/move`).set(h()).send({ newListId: l.id, avantId });

test('une carte garde la place où elle est posée, même si toutes avaient la même position', async () => {
  const avant = await colonne(faire);
  const bouge = cartes.find((c) => c.title === avant[0]);
  const cible = cartes.find((c) => c.title === avant[2]);
  assert.equal((await deplacer(bouge, faire, cible.id)).status, 200);
  assert.deepEqual(await colonne(faire), [avant[1], avant[0], avant[2], avant[3]]);
});

test('changer de colonne met le statut à jour ; colonne d’un autre tableau refusée', async () => {
  assert.equal((await deplacer(cartes[0], cours)).status, 200);
  assert.deepEqual(await colonne(cours), ['un']);
  assert.equal((await f.run(() => TrelloCard.findByPk(cartes[0].id))).status, 'in_progress');
  assert.equal((await deplacer(cartes[1], ailleurs)).status, 400);
});

test('carte d’une demande de travaux : la colonne suit le circuit, l’ordre reste libre', async () => {
  const doc = await f.run(async () => {
    const d = await Document.create({ title: 'DT', fileName: 'dt.pdf', originalName: 'dt.pdf', filePath: 'uploads/dt.pdf', fileSize: 1, fileType: 'application/pdf', userId: user.id, category: 'Demande de travaux', status: 'in_progress', metadata: { type: serviceType } });
    await Workflow.create({ documentId: d.id, validatorId: user.id, step: 1, status: 'pending', poolServiceId: service.id });
    await cartes[1].update({ linkedWorkRequestId: d.id });
    return d;
  });
  const r = await deplacer(cartes[1], cours);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'DT_SUIT_CIRCUIT');
  assert.equal(r.body.documentId, doc.id);
  assert.equal((await deplacer(cartes[1], faire)).status, 200);
  assert.equal((await colonne(faire)).at(-1), 'deux');
});
