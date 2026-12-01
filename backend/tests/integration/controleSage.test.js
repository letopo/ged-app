// Contrôle Sage : poste dédié seulement. Le DG, les administrateurs et les
// postes finances / ccg sont refusés par le serveur ; le superadmin passe.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');

const URLS = [
  '/api/sage-controle/vue', '/api/sage-controle/pieces?sens=vente&nature=bl&from=2026-01-01&to=2026-12-31',
  '/api/sage-controle/pieces/vente/FA0001', '/api/sage-controle/ecritures/4112800', '/api/sage-controle/a-classer',
];
let f, controle, superadmin, refuses;
const as = (user) => authHeaders(f.tenant, user);

before(async () => {
  f = makeFactory(await createTenant());
  controle = await f.user();
  superadmin = await f.user({ role: 'superadmin' });
  const [dg, ccg, finances, agent] = [await f.user({ role: 'director' }), await f.user(), await f.user(), await f.user()];
  await f.poste('controle_sage', [controle]);
  await f.poste('dg', [dg]);
  await f.poste('ccg', [ccg]);
  await f.poste('finances', [finances]);
  refuses = [await f.user({ role: 'admin' }), dg, ccg, finances, agent];
});
after(async () => {
  await f.dropPostes();
  await sequelize.close();
});

test('sans le poste : admin, DG, CCG, Finances et agent sont refusés partout', async () => {
  for (const u of refuses) {
    for (const url of URLS) assert.equal((await request(app).get(url).set(as(u))).status, 403, `${u.role} ${url}`);
    const w = await request(app).put('/api/sage-controle/comptes').set(as(u)).send({ comptes: [] });
    assert.equal(w.status, 403);
  }
  assert.equal((await request(app).get(URLS[0]).set({ Host: f.tenant.domain })).status, 401);
});

test('poste Contrôle Sage et superadmin : autorisés (ici Sage n’est pas réglé)', async () => {
  for (const u of [controle, superadmin]) {
    const r = await request(app).get(URLS[0]).set(as(u));
    assert.equal(r.status, 400);
    assert.match(r.body.message, /Connexion Sage non réglée/);
  }
  // Le poste n'ouvre pas les pages PHP
  assert.equal((await request(app).get('/api/sage-bl/summary').set(as(controle))).status, 403);
});

test('paramètres invalides refusés avant toute lecture de Sage', async () => {
  for (const url of [
    '/api/sage-controle/pieces?sens=paie&nature=bl&from=2026-01-01&to=2026-12-31',
    '/api/sage-controle/pieces?sens=__proto__&nature=bl&from=2026-01-01&to=2026-12-31',
    '/api/sage-controle/pieces?sens=vente&nature=bl&rubrique=paie&from=2026-01-01&to=2026-12-31',
    '/api/sage-controle/pieces?sens=vente&nature=commande&from=2026-01-01&to=2026-12-31',
    '/api/sage-controle/pieces?sens=vente&nature=bl&from=2026-12-31&to=2026-01-01',
  ]) {
    const r = await request(app).get(url).set(as(controle));
    assert.equal(r.status, 400, url);
    assert.match(r.body.message, /invalide/, url);
  }
});

test('comptes suivis : enregistrés dans la GED, ajout impossible sans vérification dans Sage', async () => {
  const ok = await request(app).put('/api/sage-controle/comptes').set(as(controle)).send({ comptes: [{ code: '4129100', categorie: 'assurance' }] });
  assert.equal(ok.status, 200, ok.body?.message);
  assert.deepEqual(ok.body.comptes, [{ code: '4129100', categorie: 'assurance' }]);
  const ajout = await request(app).put('/api/sage-controle/comptes').set(as(controle)).send({ comptes: [{ code: '4112800', categorie: 'assurance' }] });
  assert.equal(ajout.status, 400);
});
