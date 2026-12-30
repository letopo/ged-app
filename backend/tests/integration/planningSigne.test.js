// Un planning suit les signatures de son PDF : en attente de la personne
// suivante, puis « Validé » ; seul le bon signataire compte.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Schedule, ScheduleValidation, ServiceMember, Service, User } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
const migration = createRequire(import.meta.url)('../../database/migrations/20261230170000-plannings-deja-signes.cjs');

let f; let dds; let adjoint; let medical; let dg; let intrus; let chefLabo;
let jour = 1;
before(async () => {
  f = makeFactory(await createTenant());
  adjoint = await f.user({ lastName: 'Adjoint' });
  dds = await f.user({ lastName: 'Dds', substituteId: adjoint.id });
  medical = await f.user(); intrus = await f.user(); chefLabo = await f.user();
  dg = await f.user({ role: 'director' });
  await f.poste('dds', [dds]); await f.poste('medecin_chef', [medical]); await f.poste('dg', [dg]);
  const labo = await Service.create({ name: `Laboratoire ${Date.now()}`, tenantId: f.tenant.id }, { hooks: false });
  await f.run(() => ServiceMember.create({ userId: chefLabo.id, serviceId: labo.id, fonction: 'Chef de Service', isActive: true }));
});
after(async () => { await f.dropPostes(); await sequelize.close(); });

const STATUT = { dds: 'pending_dds', medical_chief: 'pending_medical', dg: 'pending_dg', lab_coordinator: 'pending_lab' };
async function planning(scheduleType, roles, signataires, { etapes = {}, status } = {}) {
  const d = `2027-05-${String(jour++).padStart(2, '0')}`;
  const s = await f.run(() => Schedule.create({ title: `P ${d}`, scheduleType, month: 5, year: 2027, startDate: d, endDate: d, createdByUserId: intrus.id, status: status || STATUT[roles[0]] }));
  for (const [i, r] of roles.entries()) await f.run(() => ScheduleValidation.create({ scheduleId: s.id, validatorRole: r, validationOrder: i + 1 }));
  const doc = await f.document(intrus, { status: 'pending_approval', metadata: { scheduleId: s.id } });
  const taches = [];
  for (const [i, u] of signataires.entries()) taches.push(await f.validator(doc, u, { step: i + 1, status: i ? 'queued' : 'pending', ...(etapes[i] || {}) }));
  return { s, doc, taches };
}
const signer = async (u, tache, status = 'approved') => {
  const r = await request(app).put(`/api/workflows/${tache.id}/validate`).set(authHeaders(f.tenant, u)).send({ status, validationType: 'approve', comment: 'x' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const etat = async (s) => {
  const x = await f.run(() => Schedule.findByPk(s.id));
  const v = await ScheduleValidation.findAll({ where: { scheduleId: s.id }, order: [['validationOrder', 'ASC']] });
  return { statut: x.status, publiePar: x.publishedByUserId, par: v.map((y) => y.validatorUserId) };
};

test('week-end : le statut avance à chaque signature, puis « Validé »', async () => {
  const { s, taches } = await planning('weekend', ['dds', 'medical_chief', 'dg'], [dds, medical, dg]);
  await signer(dds, taches[0]); assert.equal((await etat(s)).statut, 'pending_medical');
  await signer(medical, taches[1]); assert.equal((await etat(s)).statut, 'pending_dg');
  await signer(dg, taches[2]);
  assert.deepEqual(await etat(s), { statut: 'approved', publiePar: dg.id, par: [dds.id, medical.id, dg.id] });
});

test('le n-1 de la DDS et le Coordonnateur des Laboratoires comptent aussi', async () => {
  const a = await planning('majors', ['dds', 'dg'], [adjoint, dg], { etapes: { 0: { isSubstituted: true, originalValidatorId: dds.id } } });
  await signer(adjoint, a.taches[0]); await signer(dg, a.taches[1]);
  assert.deepEqual(await etat(a.s), { statut: 'approved', publiePar: dg.id, par: [adjoint.id, dg.id] });
  const b = await planning('laboratory', ['lab_coordinator'], [chefLabo]);
  await signer(chefLabo, b.taches[0]); assert.equal((await etat(b.s)).statut, 'approved');
});

test('validation groupée du DG', async () => {
  const { s, taches } = await planning('general_services', ['dg'], [dg]);
  const r = await request(app).post('/api/workflows/bulk-validate').set(authHeaders(f.tenant, dg)).send({ taskIds: [taches[0].id], action: 'approve', applySignature: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await etat(s)).statut, 'approved');
});

test('une personne sans la fonction, un rejet ou un brouillon ne valident rien', async () => {
  const a = await planning('majors', ['dds', 'dg'], [intrus, intrus]);
  await signer(intrus, a.taches[0]); await signer(intrus, a.taches[1]);
  assert.equal((await etat(a.s)).statut, 'pending_dds');
  const b = await planning('majors', ['dds', 'dg'], [dds, dg]);
  await signer(dds, b.taches[0], 'rejected'); assert.equal((await etat(b.s)).statut, 'pending_dds');
  const c = await planning('majors', ['dds', 'dg'], [dds, dg], { status: 'draft' });
  await signer(dds, c.taches[0]); assert.equal((await etat(c.s)).statut, 'draft');
});

test('un planning d’un autre établissement n’est jamais touché', async () => {
  const g = makeFactory(await createTenant()); const autre = await g.user();
  const s = await g.run(() => Schedule.create({ title: 'Autre', scheduleType: 'general_services', month: 6, year: 2027, startDate: '2027-06-01', endDate: '2027-06-30', createdByUserId: autre.id, status: 'pending_dg' }));
  await g.run(() => ScheduleValidation.create({ scheduleId: s.id, validatorRole: 'dg', validationOrder: 1 }));
  const doc = await f.document(intrus, { status: 'pending_approval', metadata: { scheduleId: s.id } });
  await signer(dg, await f.validator(doc, dg));
  assert.equal((await g.run(() => Schedule.findByPk(s.id))).status, 'pending_dg');
});

test('rattrapage : seuls les plannings entièrement signés passent à « Validé »', async () => {
  const quand = new Date('2026-12-04T10:00:00Z'); const fait = { status: 'approved', validatedAt: quand };
  const a = await planning('weekend', ['dds', 'medical_chief', 'dg'], [dds, medical, dg], { etapes: { 0: fait, 1: fait, 2: fait } });
  await f.run(() => a.doc.update({ status: 'approved' }));
  const b = await planning('weekend', ['dds', 'medical_chief', 'dg'], [dds, medical, dg], { etapes: { 0: fait } });
  for (let i = 0; i < 2; i++) await migration.up({ sequelize });
  assert.deepEqual(await etat(a.s), { statut: 'approved', publiePar: dg.id, par: [dds.id, medical.id, dg.id] });
  assert.equal((await etat(b.s)).statut, 'pending_dds');
  assert.ok(await User.findByPk(dg.id));
});
