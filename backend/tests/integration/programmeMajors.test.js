// Programme des majors au format du modèle papier (nov. 2026).
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { joursOuvres, normaliserMensuel, reprendreMensuel } from '../../src/utils/programmeMensuel.js';

const { default: app } = await import('../../src/server.js');
const { Service, ServiceMember } = await import('../../src/models/index.js');

let f; let admin; let agent;
const as = (u = admin) => authHeaders(f.tenant, u);
const creer = (month, year = 2026) => request(app).post('/api/schedules').set(as()).send({
  title: `Majors ${month}/${year}`, scheduleType: 'majors', month, year,
  startDate: `${year}-${String(month).padStart(2, '0')}-01`, endDate: `${year}-${String(month).padStart(2, '0')}-28`,
});

before(async () => {
  f = makeFactory(await createTenant());
  admin = await f.user({ role: 'admin' });
  agent = await f.user({ role: 'user' });
  const major = await f.user({ role: 'user', lastName: 'Zmajor' });
  const service = await Service.create({ name: `Majors ${Date.now()}`, tenantId: f.tenant.id }, { hooks: false });
  await ServiceMember.create({ serviceId: service.id, userId: major.id, fonction: 'Major' });
  // Major d'un autre établissement : ne doit jamais être proposé
  const autre = makeFactory(await createTenant());
  const major2 = await autre.user({ role: 'user', lastName: 'Ailleurs' });
  const service2 = await Service.create({ name: `Majors autre ${Date.now()}`, tenantId: autre.tenant.id }, { hooks: false });
  await ServiceMember.create({ serviceId: service2.id, userId: major2.id, fonction: 'Major' });
});
after(async () => { await sequelize.close(); });

test('novembre 2026 : 31 colonnes comme le papier (le 1er décembre en dernier)', () => {
  assert.equal(joursOuvres(2026, 11).join(''), 'RJJJJJRRJJJJJRRJJJJJRRJJJJJRRJJ');
});

test('mois suivant : congés en cours gardés, congés finis et retouches retirés', () => {
  const nov = normaliserMensuel({ lignes: [{ nom: 'UN', jours: Array(31).fill('R'), conges: [
    { type: 'CA', du: '2026-10-12', au: '2026-11-28' }, { type: 'CA', du: '2026-11-30', au: '2026-12-17' }, { type: 'CM', du: '2026-12-20', au: '2026-12-10' }] }] }, 2026, 11);
  assert.equal(nov.lignes[0].conges.length, 2, 'dates inversées refusées');
  const dec = reprendreMensuel(nov, 2026, 12);
  assert.deepEqual(dec.lignes[0].conges, [{ type: 'CA', du: '2026-11-30', au: '2026-12-17' }]);
  assert.deepEqual(dec.lignes[0].jours, joursOuvres(2026, 12));
});

test('créer (majors proposés), enregistrer, reprendre, soumettre', async () => {
  const nov = await creer(11);
  assert.equal(nov.status, 201, JSON.stringify(nov.body));
  const { mensuel } = nov.body.content;
  assert.deepEqual(mensuel.lignes.map((l) => l.nom), ['ZMAJOR']);
  assert.deepEqual(nov.body.validations.map((v) => v.validatorRole).sort(), ['dds', 'dg']);
  mensuel.lignes.push({ nom: 'AJOUT', jours: joursOuvres(2026, 11), conges: [{ type: 'CA', du: '2026-11-09', au: '2026-12-31' }] });
  assert.equal((await request(app).put(`/api/schedules/${nov.body.id}/mensuel`).set(as(agent)).send({ mensuel })).status, 403);
  assert.equal((await request(app).put(`/api/schedules/${nov.body.id}/mensuel`).set(as()).send({ mensuel })).status, 200);
  const dec = await creer(12);
  assert.deepEqual(dec.body.content.mensuel.lignes.map((l) => [l.nom, l.conges.length]), [['ZMAJOR', 0], ['AJOUT', 1]]);
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 200);
  assert.equal((await request(app).put(`/api/schedules/${nov.body.id}/mensuel`).set(as()).send({ mensuel })).status, 409);
  // Programme sans personne : pas de soumission
  assert.equal((await request(app).put(`/api/schedules/${dec.body.id}/mensuel`).set(as()).send({ mensuel: { lignes: [] } })).status, 200);
  assert.equal((await request(app).post(`/api/schedules/${dec.body.id}/submit`).set(as())).status, 400);
});
