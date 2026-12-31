// Reprendre un planning soumis : possible tant que personne n'a signé, ou s'il a été
// refusé ; l'ancien PDF sort du circuit et ne compte plus.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Document, Schedule, ScheduleValidation, Workflow } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { suivreSignaturesPlanning } from '../../src/utils/planningSigne.js';

const { default: app } = await import('../../src/server.js');

let f; let cds; let dds; let dg; let agent; let jour = 1;
before(async () => {
  f = makeFactory(await createTenant());
  [cds, dds, dg, agent] = [await f.user({ role: 'validator' }), await f.user(), await f.user(), await f.user()];
  await f.poste('planning', [cds]); await f.poste('dds', [dds]); await f.poste('dg', [dg]);
});
after(async () => { await f.dropPostes(); await sequelize.close(); });

async function soumis({ status = 'pending_dds', pdf = true, docStatus = 'pending_validation' } = {}) {
  const d = `2028-05-${String(jour++).padStart(2, '0')}`;
  const s = await f.run(() => Schedule.create({ title: `P ${d}`, scheduleType: 'weekend', month: 5, year: 2028, startDate: d, endDate: d, createdByUserId: cds.id, status, content: { entete: {}, services: [{ nom: 'S.A.U.', lignes: [] }] } }));
  for (const [i, r] of ['dds', 'dg'].entries()) await f.run(() => ScheduleValidation.create({ scheduleId: s.id, validatorRole: r, validationOrder: i + 1 }));
  if (!pdf) return { s };
  const doc = await f.document(cds, { title: 'PDF', status: docStatus, metadata: { scheduleId: s.id, signaturePage: 1 } });
  return { s, doc, taches: [await f.validator(doc, dds, { step: 1, status: 'pending' }), await f.validator(doc, dg, { step: 2, status: 'queued' })] };
}
const reprendre = (u, s) => request(app).post(`/api/schedules/${s.id}/reprendre`).set(authHeaders(f.tenant, u));
const statut = async (s) => (await f.run(() => Schedule.findByPk(s.id))).status;

test('personne n’a signé : brouillon, PDF retiré du circuit, modifiable de nouveau', async () => {
  const { s, doc, taches } = await soumis();
  const enregistrer = () => request(app).put(`/api/schedules/${s.id}/programme`).set(authHeaders(f.tenant, cds)).send({ content: { services: [{ nom: 'S.A.U.', lignes: [[{ texte: 'DUPONT', span: 1 }]] }] } });
  assert.equal((await enregistrer()).status, 409);
  const r = await reprendre(cds, s);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.retires, await statut(s)], [1, 'draft']);
  const d = await f.run(() => Document.findByPk(doc.id));
  assert.deepEqual([d.status, d.title, d.metadata], ['draft', 'PDF (retiré)', { signaturePage: 1, scheduleIdRetire: s.id }]);
  assert.deepEqual((await Workflow.findAll({ where: { documentId: doc.id } })).map((w) => w.status), ['expired', 'expired']);
  assert.equal((await enregistrer()).status, 200);
  assert.equal((await request(app).post(`/api/schedules/${s.id}/submit`).set(authHeaders(f.tenant, cds))).status, 200);
  // Une ancienne version signée après coup ne valide pas la nouvelle
  await Workflow.update({ status: 'approved' }, { where: { id: taches[0].id } });
  await f.run(() => suivreSignaturesPlanning(doc.id));
  assert.equal(await statut(s), 'pending_dds');
});

test('PDF supprimé par la personne : le planning bloqué se reprend quand même', async () => {
  const { s } = await soumis({ pdf: false });
  assert.equal((await reprendre(cds, s)).status, 200);
  assert.equal(await statut(s), 'draft');
});

test('déjà signé : refus avec le nom, rien ne change', async () => {
  const { s, doc, taches } = await soumis();
  await Workflow.update({ status: 'approved' }, { where: { id: taches[0].id } });
  const r = await reprendre(cds, s);
  assert.equal(r.status, 409);
  assert.match(r.body.message, /Déjà signé par/);
  assert.equal(await statut(s), 'pending_dds');
  assert.equal((await f.run(() => Document.findByPk(doc.id))).title, 'PDF');
  const valide = await soumis({ status: 'approved' });
  assert.equal((await reprendre(cds, valide.s)).status, 409);
});

test('PDF refusé par la DDS : repris, le document refusé reste tel quel', async () => {
  const { s, doc, taches } = await soumis({ docStatus: 'rejected' });
  await Workflow.update({ status: 'rejected' }, { where: { id: taches[0].id } });
  assert.equal((await reprendre(cds, s)).status, 200);
  const d = await f.run(() => Document.findByPk(doc.id));
  assert.deepEqual([d.status, d.title, d.metadata.scheduleId], ['rejected', 'PDF', undefined]);
});

test('un agent sans le poste planning, ou un autre établissement : refusé', async () => {
  const { s } = await soumis();
  assert.equal((await reprendre(agent, s)).status, 403);
  const autre = makeFactory(await createTenant());
  const admin = await autre.user({ role: 'admin' });
  assert.equal((await request(app).post(`/api/schedules/${s.id}/reprendre`).set(authHeaders(autre.tenant, admin))).status, 404);
  assert.equal(await statut(s), 'pending_dds');
});
