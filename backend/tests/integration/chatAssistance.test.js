// Discussion « Assistance » : conversation privée avec l'IA de l'hôpital. Un faux
// serveur Ollama enregistre ce qu'on lui envoie : seul un document que la
// personne peut lire part vers l'IA, et une seule question à la fois.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { TenantIntegration } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
const { garderIaEnMemoire } = await import('../../src/utils/assistance.js');

let f; let root; let admin; let agent; let ia; let url;
const recus = [];
const charges = [];
let actifs = 0; let maxActifs = 0;

before(async () => {
  ia = http.createServer((req, res) => {
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'petit:latest' }] })); return; }
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (req.url === '/api/generate') { const c = JSON.parse(b); charges.push([c.model, c.keep_alive]); res.end('{"done":true}'); return; }
      recus.push(JSON.parse(b));
      actifs += 1; maxActifs = Math.max(maxActifs, actifs);
      res.write(`${JSON.stringify({ message: { content: '<think>calcul</think>Le total ' } })}\n`);
      setTimeout(() => { actifs -= 1; res.end(`${JSON.stringify({ message: { content: 'est 5 000 F.' } })}\n${JSON.stringify({ done: true, done_reason: 'stop' })}\n`); }, 80);
    });
  });
  await new Promise((r) => ia.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${ia.address().port}`;
  f = makeFactory(await createTenant());
  [root, admin, agent] = await Promise.all([f.user({ role: 'superadmin' }), f.user({ role: 'admin' }), f.user()]);
});
after(async () => { ia.close(); await sequelize.close(); });

const as = (u) => authHeaders(f.tenant, u);
const regler = (u, body) => request(app).put('/api/integrations/assistant').set(as(u)).send(body);
const ouvrir = (u) => request(app).post('/api/chat/assistant').set(as(u));
const envoyer = (u, id, body) => request(app).post(`/api/chat/conversations/${id}/messages`).set(as(u)).send(body);
const messages = async (u, id) => (await request(app).get(`/api/chat/conversations/${id}/messages`).set(as(u))).body.data;
async function reponse(u, id, n) {
  for (let i = 0; i < 100; i += 1) {
    const r = (await messages(u, id)).filter((m) => m.is_assistant);
    if (r.length >= n) return r[n - 1].content;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error('pas de réponse');
}

test('sans réglage : Assistance n\'existe pour personne', async () => {
  assert.equal((await request(app).get('/api/chat/assistant').set(as(root))).body.available, false);
  assert.equal((await ouvrir(root)).status, 403);
});

test('réglage réservé au superadmin, adresse contrôlée, accès par palier', async () => {
  const bon = { enabled: true, config: { url: `${url}/`, model: 'petit', access: 'superadmin' } };
  assert.equal((await regler(agent, bon)).status, 403);
  assert.equal((await regler(admin, bon)).status, 403);
  for (const mauvaise of ['file:///etc/passwd', 'http://a:b@serveur:1', `${url}/api/delete`]) {
    assert.equal((await regler(root, { ...bon, config: { ...bon.config, url: mauvaise } })).status, 400, mauvaise);
  }
  assert.equal((await regler(root, bon)).status, 200);
  await f.run(() => TenantIntegration.update({ adminCanManage: true }, { where: { tenantId: f.tenant.id, kind: 'assistant' } }));
  assert.equal((await regler(admin, bon)).status, 403, 'jamais délégué');

  const essai = (model) => request(app).post('/api/integrations/assistant/test').set(as(root)).send({ config: { url, model } });
  assert.equal((await essai('petit')).status, 200);
  assert.match((await essai('absent')).body.message, /pas installé.*petit:latest/);

  const dispo = async (u) => (await request(app).get('/api/chat/assistant').set(as(u))).body.available;
  assert.deepEqual([await dispo(root), await dispo(admin), await dispo(agent)], [true, false, false]);
  await regler(root, { enabled: true, config: { access: 'tous' } });
  assert.equal(await dispo(agent), true);
});

test('conversation privée, unique, avec réponse de l\'IA comptée non lue', async () => {
  const id = (await ouvrir(agent)).body.data.id;
  assert.equal((await ouvrir(agent)).body.data.id, id);
  assert.equal((await request(app).get(`/api/chat/conversations/${id}/messages`).set(as(admin))).status, 403);
  assert.equal((await request(app).post(`/api/chat/conversations/${id}/members`).set(as(admin)).send({ userId: admin.id })).status, 403);

  const doc = await f.document(agent, { title: 'Facture A', extractedText: 'Facture numéro 12, total 5 000 F, fournisseur ABC' });
  await envoyer(agent, id, { documentId: doc.id });
  assert.match(await reponse(agent, id, 2), /Que voulez-vous savoir/);
  assert.equal(recus.length, 0, 'aucun calcul sans question');

  await request(app).post(`/api/chat/conversations/${id}/read`).set(as(agent));
  await envoyer(agent, id, { content: 'Quel est le total ?' });
  assert.equal(await reponse(agent, id, 3), 'Le total est 5 000 F.');
  assert.equal(recus.at(-1).keep_alive, -1, 'une question ne remet pas de délai de sortie');
  const m = recus.at(-1).messages;
  assert.match(m[0].content, /total 5 000 F, fournisseur ABC/);
  assert.deepEqual(m.at(-1), { role: 'user', content: 'Quel est le total ?' });
  assert.equal((await request(app).get('/api/chat/unread-count').set(as(agent))).body.count, 1);
  const conv = (await request(app).get('/api/chat/conversations').set(as(agent))).body.data.find((c) => c.id === id);
  assert.equal(conv.is_assistant, true);
  assert.equal(conv.unread_count, 1);
});

test('document que la personne ne peut plus lire : rien ne part vers l\'IA', async () => {
  const doc = await f.document(admin, { title: 'Secret', extractedText: 'Contenu très confidentiel de la direction' });
  const t = await f.transmit(doc, admin, agent);
  const id = (await ouvrir(agent)).body.data.id;
  assert.equal((await envoyer(agent, id, { documentId: doc.id })).status, 201);
  await reponse(agent, id, 4);
  await f.run(() => t.destroy());
  const avant = recus.length;
  await envoyer(agent, id, { content: 'Que dit-il ?' });
  assert.match(await reponse(agent, id, 5), /plus accès/);
  assert.equal(recus.length, avant);
});

test('modèle gardé en mémoire ; libéré quand le réglage change ou s’arrête', async () => {
  const passer = async (corps) => { await regler(root, corps); charges.length = 0; await garderIaEnMemoire(); return [...charges]; };
  assert.deepEqual(await passer({ enabled: true, config: { model: 'petit' } }), [['petit', -1]]);
  assert.deepEqual(await passer({ enabled: true, config: { model: 'grand' } }), [['petit', 0], ['grand', -1]]);
  assert.deepEqual(await passer({ enabled: false, config: { model: 'grand' } }), [['grand', 0]]);
  assert.deepEqual(await passer({ enabled: false, config: { model: 'grand' } }), []);
  assert.deepEqual(await passer({ enabled: true, config: { model: 'petit' } }), [['petit', -1]]);
});

test('une seule question à la fois ; serveur coupé : message clair', async () => {
  const gens = await Promise.all([f.user(), f.user(), f.user()]);
  const ids = await Promise.all(gens.map(async (u) => (await ouvrir(u)).body.data.id));
  await Promise.all(gens.map((u, i) => envoyer(u, ids[i], { content: 'Bonjour' })));
  await Promise.all(gens.map((u, i) => reponse(u, ids[i], 2)));
  assert.equal(maxActifs, 1);

  await regler(root, { enabled: true, config: { url: 'http://127.0.0.1:9' } });
  await envoyer(gens[0], ids[0], { content: 'Encore là ?' });
  assert.match(await reponse(gens[0], ids[0], 3), /ne répond pas/);
});
