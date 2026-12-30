// Pièce de caisse déjà signée : elle n'expire plus, elle est relancée. Et filtre
// « Signé par » / « En validation » de la page Documents.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Document, Workflow } from '../../src/models/index.js';
import { expireOverdueWorkflows } from '../../src/utils/workflowAutoExpire.js';
import { runRelancesPC } from '../../src/utils/pieceCaisseRelances.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
const hier = new Date(Date.now() - 86400000);
let f; let dg; let compta; let auteur; let admin;
before(async () => {
  f = makeFactory(await createTenant());
  dg = await f.user({ role: 'director' }); compta = await f.user({ role: 'validator' });
  auteur = await f.user(); admin = await f.user({ role: 'superadmin' });
});
after(() => sequelize.close());

async function piece({ category = 'Pièce de caisse', premiere = 'approved' } = {}) {
  const doc = await f.document(auteur, { category, status: premiere === 'approved' ? 'in_progress' : 'pending_validation' });
  const e1 = await f.validator(doc, dg, { status: premiere, ...(premiere === 'pending' ? { deadlineAt: hier } : { validatedAt: hier }) });
  const e2 = await f.validator(doc, compta, { step: 2, status: premiere === 'approved' ? 'pending' : 'queued', assignedAt: hier, deadlineAt: premiere === 'approved' ? hier : null });
  return { doc, e1, e2 };
}
const statuts = async ({ doc, e2 }) => [(await f.run(() => Document.findByPk(doc.id))).status, (await f.run(() => Workflow.findByPk(e2.id))).status];

test('seule la pièce de caisse déjà signée reste en validation', async () => {
  const signee = await piece();
  const jamaisSignee = await piece({ premiere: 'pending' });
  const autre = await piece({ category: 'Ordre de mission' });
  await expireOverdueWorkflows();
  assert.deepEqual(await statuts(signee), ['in_progress', 'pending']);
  assert.deepEqual(await statuts(jamaisSignee), ['draft', 'expired']);
  assert.deepEqual(await statuts(autre), ['draft', 'expired']);
});

test('une ancienne signature d’un circuit expiré ne compte pas', async () => {
  const p = await piece();
  await sequelize.query("UPDATE workflows SET created_at = NOW() - INTERVAL '20 days', status = CASE WHEN step = 1 THEN 'approved' ELSE 'expired' END WHERE document_id = :d", { replacements: { d: p.doc.id } });
  const nouvelle = await f.validator(p.doc, dg, { deadlineAt: hier });
  await expireOverdueWorkflows();
  assert.equal((await f.run(() => Workflow.findByPk(nouvelle.id))).status, 'expired');
});

test('relance : une fois, puis pas avant 2 jours', async () => {
  const p = await piece();
  assert.ok(await runRelancesPC({ forcer: true }) >= 1);
  const [[r]] = await sequelize.query('SELECT rappel_le FROM workflows WHERE id = :i', { replacements: { i: p.e2.id } });
  assert.ok(r.rappel_le);
  assert.equal(await runRelancesPC({ forcer: true }), 0);
  await sequelize.query("UPDATE workflows SET rappel_le = rappel_le - 2 WHERE id = :i", { replacements: { i: p.e2.id } });
  assert.equal(await runRelancesPC({ forcer: true }), 1);
});

test('la comptable peut encore signer après le délai', async () => {
  const p = await piece();
  const r = await request(app).put(`/api/workflows/${p.e2.id}/validate`).set(authHeaders(f.tenant, compta)).send({ status: 'approved', validationType: 'approve', comment: 'x' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('Documents : filtres « Signé par » et « En validation »', async () => {
  const lister = async (u, q) => { const r = await request(app).get(`/api/documents?page=1&limit=100&${q}`).set(authHeaders(f.tenant, u)); return { s: r.status, ids: (r.body.data || []).map((d) => d.id) }; };
  const signe = await f.document(auteur, { status: 'draft' });
  await f.validator(signe, compta, { status: 'approved' });
  const attend = await f.document(auteur, { status: 'in_progress' });
  await f.validator(attend, compta);
  const par = await lister(admin, `signedBy=${compta.id}`);
  assert.ok(par.ids.includes(signe.id)); assert.ok(!par.ids.includes(attend.id));
  assert.ok((await lister(admin, 'status=pending_validation')).ids.includes(attend.id));
  assert.equal((await lister(admin, "signedBy=x' OR 1=1")).s, 400);
  // Le filtre n'ouvre aucun droit : un tiers ne voit pas les documents des autres
  const tiers = await f.user();
  assert.deepEqual((await lister(tiers, `signedBy=${compta.id}`)).ids, []);
  const s = await request(app).get('/api/documents/signataires').set(authHeaders(f.tenant, admin));
  assert.ok(s.body.data.some((x) => x.id === compta.id)); assert.ok(!s.body.data.some((x) => x.id === auteur.id));
});
