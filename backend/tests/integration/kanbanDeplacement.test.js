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

test('glisser une demande : prendre, bloquer, reprendre, terminer ; la carte suit', async () => {
  const membre = await f.user({}), etranger = await f.user({});
  await f.member(membre, service);
  let bloque, fini, doc, tache;
  await f.run(async () => {
    bloque = await TrelloList.create({ boardId: faire.boardId, name: '⏸️ Bloqué', position: 2 });
    fini = await TrelloList.create({ boardId: faire.boardId, name: '✅ Terminé', position: 3 });
    doc = await Document.create({ title: 'DT 2', fileName: 'dt2.pdf', originalName: 'dt2.pdf', filePath: 'uploads/dt2.pdf', fileSize: 1, fileType: 'application/pdf', userId: user.id, category: 'Demande de travaux', status: 'in_progress', metadata: { type: serviceType } });
    tache = await Workflow.create({ documentId: doc.id, validatorId: membre.id, step: 1, status: 'pending', poolServiceId: service.id });
    await cartes[2].update({ linkedWorkRequestId: doc.id });
  });
  const c = cartes[2];
  const glisser = (qui, l) => request(app).put(`/api/trello/cards/${c.id}/move`).set(authHeaders(f.tenant, qui)).send({ newListId: l.id });
  // La carte est replacée juste après la réponse de l'action
  const attendre = async (l) => {
    for (let i = 0; i < 50; i += 1) {
      if ((await f.run(() => TrelloCard.findByPk(c.id))).listId === l.id) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(`la carte n’est pas arrivée dans « ${l.name} »`);
  };
  const h2 = authHeaders(f.tenant, membre);

  let r = await glisser(etranger, cours);
  assert.equal(r.status, 409); assert.equal(r.body.action, undefined);
  r = await glisser(membre, cours);
  assert.deepEqual(r.body.action, { type: 'prendre', taskId: tache.id, serviceId: service.id });
  assert.equal((await request(app).post(`/api/workflows/${tache.id}/prendre`).set(h2)).status, 200);
  await attendre(cours);

  assert.equal((await glisser(membre, bloque)).body.action.type, 'bloquer');
  r = await request(app).put(`/api/workflows/${tache.id}/validate`).set(h2).send({ status: 'en_pause', validationType: 'pause', comment: 'x', blocage: { motif: 'piece' } });
  assert.equal(r.status, 200, r.body.message);
  await attendre(bloque);

  assert.equal((await glisser(membre, fini)).body.action, undefined, 'bloquée : à reprendre d’abord');
  assert.equal((await glisser(membre, cours)).body.action.type, 'reprendre');
  assert.equal((await request(app).post(`/api/workflows/${tache.id}/reprise`).set(h2)).status, 200);
  await attendre(cours);
  assert.equal((await glisser(membre, fini)).body.action.type, 'terminer');
});
