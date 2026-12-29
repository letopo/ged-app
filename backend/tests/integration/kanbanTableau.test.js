// Suivi technique : étiquettes, listes, archives, fiche d'une carte, commentaires.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { TrelloBoard, TrelloList, TrelloCard, Document, Workflow } from '../../src/models/index.js';
import { synchroniserCarteDT } from '../../src/utils/dtSuiviTechnique.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
let f, user, autre, board, faire, fini;
const T = 'Biomedical';
const appel = (m, url, body, qui = user) => request(app)[m](`/api/trello${url}`).set(authHeaders(f.tenant, qui)).send(body);
const carte = (attrs) => f.run(() => TrelloCard.create({ listId: faire.id, title: 'x', createdBy: user.id, ...attrs }));
const relire = (c) => f.run(() => TrelloCard.findByPk(c.id));
const affichees = async () => (await appel('get', `/board/${T}`)).body.data;

before(async () => {
  f = makeFactory(await createTenant());
  user = await f.user({}); autre = await f.user({});
  await f.run(async () => {
    board = await TrelloBoard.create({ name: 'B', serviceType: T, settings: { default_labels: ['Pièces', 'Urgent'] } });
    faire = await TrelloList.create({ boardId: board.id, name: '📝 À faire', position: 0 });
    fini = await TrelloList.create({ boardId: board.id, name: '✅ Terminé', position: 1 });
  });
});
after(() => sequelize.close());

test('étiquettes et fond : défaut du service, puis réglage contrôlé', async () => {
  let b = await affichees();
  assert.deepEqual(b.etiquettes.map((e) => e.nom), ['Pièces', 'Urgent']);
  assert.equal(b.fond, 'foret');
  assert.ok(b.lists.every((l) => l.fixe));
  assert.equal((await appel('put', `/board/${T}`, { fond: 'url(x)' })).status, 400);
  assert.equal((await appel('put', `/board/${T}`, { etiquettes: [{ id: 'e_1', nom: 'a', couleur: 'fluo' }] })).status, 400);
  assert.equal((await appel('put', `/board/${T}`, { fond: 'rose', etiquettes: [{ id: 'e_1', nom: 'Panne', couleur: 'red' }] })).status, 200);
  b = await affichees();
  assert.equal(b.fond, 'rose');
  assert.deepEqual(b.etiquettes, [{ id: 'e_1', nom: 'Panne', couleur: 'red' }]);
});

test('listes : ajout, ordre, archivage ; celles du circuit sont protégées', async () => {
  assert.equal((await appel('post', `/board/${T}/lists`, { name: 'En cours bis' })).status, 400);
  const l = (await appel('post', `/board/${T}/lists`, { name: 'Idées' })).body.data;
  assert.equal((await appel('put', `/lists/${l.id}`, { index: 0 })).status, 200);
  assert.deepEqual((await affichees()).lists.map((x) => x.id), [l.id, faire.id, fini.id]);
  assert.equal((await appel('put', `/lists/${faire.id}`, { isArchived: true })).status, 409);
  assert.equal((await appel('put', `/lists/${faire.id}`, { name: 'Autre' })).status, 409);
  assert.equal((await appel('put', `/lists/${l.id}`, { isArchived: true })).status, 200);
  assert.equal((await affichees()).lists.length, 2);
  assert.equal((await appel('get', `/board/${T}/archives`)).body.data.listes[0].id, l.id);
});

test('fiche : champs enregistrés et historisés, champs interdits ignorés', async () => {
  const c = await carte({});
  const r = await appel('put', `/cards/${c.id}`, {
    title: 'Neuf', priority: 'urgent', dueDate: '2027-01-05T16:00:00.000Z', labels: ['e_1'], assignedTo: autre.id,
    checklists: [{ id: '1', title: 'L', items: [] }], listId: fini.id, createdBy: autre.id, status: 'completed',
  });
  assert.equal(r.status, 200, r.body.message);
  const x = await relire(c);
  assert.deepEqual([x.title, x.priority, x.labels, x.assignedTo, x.checklists.length], ['Neuf', 'urgent', ['e_1'], autre.id, 1]);
  assert.deepEqual([x.listId, x.createdBy, x.status], [faire.id, user.id, 'todo']);
  assert.equal((await appel('put', `/cards/${c.id}`, { dueDate: 'demain' })).status, 400);
  assert.equal((await appel('put', `/cards/${c.id}`, { dueDate: null })).status, 200);
  assert.equal((await relire(c)).dueDate, null);
  const h = (await appel('get', `/cards/${c.id}/activity`)).body.data;
  assert.deepEqual(h.activites.map((a) => a.actionType).sort(), ['card_assigned', 'card_updated', 'due_date_set', 'due_date_set', 'priority_changed']);
});

test('commentaires : modifiés et supprimés par leur auteur seulement', async () => {
  const c = await carte({});
  const id = (await appel('post', `/cards/${c.id}/comments`, { content: 'Bonjour' })).body.data.id;
  assert.equal((await appel('put', `/comments/${id}`, { content: 'Non' }, autre)).status, 403);
  const r = await appel('put', `/comments/${id}`, { content: 'Bonsoir' });
  assert.deepEqual([r.status, r.body.data.content, r.body.data.isEdited], [200, 'Bonsoir', true]);
  assert.equal((await appel('delete', `/comments/${id}`, undefined, autre)).status, 403);
  assert.equal((await appel('delete', `/comments/${id}`)).status, 200);
});

test('demande de travaux : archivée seulement une fois terminée, et elle le reste', async () => {
  const { doc, etape } = await f.run(async () => {
    const service = await f.service();
    const d = await Document.create({ title: 'DT', fileName: 'd.pdf', originalName: 'd.pdf', filePath: 'uploads/d.pdf', fileSize: 1, fileType: 'application/pdf', userId: user.id, category: 'Demande de travaux', status: 'in_progress', metadata: { type: T } });
    return { doc: d, etape: await Workflow.create({ documentId: d.id, validatorId: user.id, step: 1, status: 'pending', poolServiceId: service.id }) };
  });
  await f.run(() => synchroniserCarteDT(doc.id));
  const c = await f.run(() => TrelloCard.findOne({ where: { linkedWorkRequestId: doc.id } }));
  assert.equal((await appel('put', `/cards/${c.id}`, { isArchived: true })).status, 409);
  assert.equal((await appel('put', `/cards/${c.id}`, { assignedTo: autre.id })).status, 409);
  const r = (await appel('post', `/lists/${faire.id}/archiver-cartes`)).body.data;
  assert.equal(r.gardees, 1);
  assert.ok(r.archivees >= 2);
  await f.run(async () => { await etape.update({ status: 'approved' }); await synchroniserCarteDT(doc.id); });
  assert.equal((await relire(c)).listId, fini.id);
  assert.equal((await appel('put', `/cards/${c.id}`, { isArchived: true })).status, 200);
  await f.run(() => synchroniserCarteDT(doc.id)); // rattrapage de la nuit
  assert.equal((await relire(c)).isArchived, true);
  assert.equal((await appel('get', `/board/${T}/archives`)).body.data.cartes[0].id, c.id);
  assert.equal((await appel('put', `/cards/${c.id}`, { isArchived: false })).status, 200);
});

test('tri d’une liste ; un autre établissement n’accède à rien', async () => {
  const l = await f.run(() => TrelloList.create({ boardId: board.id, name: 'Tri', position: 9 }));
  const [b, a, u] = [await carte({ listId: l.id, title: 'b' }), await carte({ listId: l.id, title: 'a' }), await carte({ listId: l.id, title: 'c', priority: 'urgent' })];
  const ordre = async () => (await affichees()).lists.find((x) => x.id === l.id).cards.map((x) => x.id);
  await appel('put', `/lists/${l.id}/trier`, { par: 'titre' });
  assert.deepEqual(await ordre(), [a.id, b.id, u.id]);
  await appel('put', `/lists/${l.id}/trier`, { par: 'priorite' });
  assert.equal((await ordre())[0], u.id);
  assert.equal((await appel('put', `/lists/${l.id}/trier`, { par: 'constructor' })).status, 400);

  const g = makeFactory(await createTenant());
  const etranger = await g.user({});
  const la = (m, url, body) => request(app)[m](`/api/trello${url}`).set(authHeaders(g.tenant, etranger)).send(body);
  assert.equal((await la('put', `/cards/${a.id}`, { title: 'piraté' })).status, 404);
  assert.equal((await la('put', `/lists/${l.id}`, { name: 'piraté' })).status, 404);
  assert.equal((await la('post', `/cards/${a.id}/comments`, { content: 'x' })).status, 404);
  assert.equal((await la('get', `/cards/${a.id}/activity`)).status, 404);
});
