// Liste des règlements : droits et erreurs claires quand Sage n'est pas réglé
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { BrouillardMois, BrouillardJour } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
let f; let admin; let tiers; let m;
before(async () => {
  f = makeFactory(await createTenant());
  admin = await f.user({ role: 'superadmin' }); tiers = await f.user();
  m = await f.run(() => BrouillardMois.create({ tenantId: f.tenant.id, annee: 2026, mois: 11, soldeOuverture: 0 }));
});
after(() => sequelize.close());
const get = (u, q = '') => request(app).get(`/api/brouillard-caisse/${m.id}/reglements${q}`).set(authHeaders(f.tenant, u));

test('réservé au poste Brouillard de caisse', async () => { assert.equal((await get(tiers)).status, 403); });
test('date hors du mois refusée, Sage non réglé signalé', async () => {
  assert.equal((await get(admin, '?date=2026-12-01')).status, 400);
  const r = await get(admin, '?date=2026-11-03');
  assert.equal(r.status, 400); assert.match(r.body.message, /Sage non réglée/);
});
test('une ligne ne se saisit pas dans la liste des règlements', async () => {
  const r = await request(app).post(`/api/brouillard-caisse/${m.id}/lignes`).set(authHeaders(f.tenant, admin)).send({ journal: 'regl', date: '2026-11-03', type: 'recette', libelle: 'x', montant: 10 });
  assert.equal(r.status, 400);
});
test('l’envoi du jour apparaît dans le mois', async () => {
  const doc = await f.document(admin, { status: 'pending_validation' });
  await f.run(() => BrouillardJour.create({ tenantId: f.tenant.id, moisId: m.id, date: '2026-11-03', journal: 'regl', documentId: doc.id }));
  const r = await request(app).get('/api/brouillard-caisse?annee=2026&mois=11').set(authHeaders(f.tenant, admin));
  assert.equal(r.body.envois.regl['2026-11-03'].etat, 'en_signature');
});
