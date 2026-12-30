// Rotation du laboratoire, modèle papier de nov. 2026 : signée par le Coordonnateur des Laboratoires.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { joursRythme } from '../../src/utils/programmeMensuel.js';

const { default: app } = await import('../../src/server.js');
const { Service, ServiceMember } = await import('../../src/models/index.js');

const TYPE = 'laboratory';
let f; let admin; let chefLabo; let chefAutre; let majorLabo;
const as = (u = admin) => authHeaders(f.tenant, u);
const creer = (month, scheduleType = TYPE) => request(app).post('/api/schedules').set(as()).send({
  title: `Labo ${month}/2026`, scheduleType, month, year: 2026, startDate: `2026-${month}-01`, endDate: `2026-${month}-28`,
});
const ligne = (nom, rythme = 'semaine', depart, conges = []) => ({ nom, rythme, depart, conges, jours: joursRythme(rythme, 2026, 11, TYPE, depart) });
const enregistrer = (id, lignes) => request(app).put(`/api/schedules/${id}/mensuel`).set(as()).send({ mensuel: { lignes } });
const valider = (id, u) => request(app).post(`/api/schedules/${id}/validate`).set(as(u)).send({ action: 'approve' });

before(async () => {
  f = makeFactory(await createTenant());
  admin = await f.user({ role: 'admin' });
  chefLabo = await f.user({ role: 'validator' });
  majorLabo = await f.user({ role: 'validator' });
  chefAutre = await f.user({ role: 'validator' });
  // services.name est unique dans toute la base : les autres tests en créent aussi
  const service = (name) => Service.create({ name: `${name} ${Date.now()}`, tenantId: f.tenant.id }, { hooks: false });
  const labo = await service('Laboratoire'); const autre = await service('Pédiatrie');
  await ServiceMember.create({ serviceId: labo.id, userId: chefLabo.id, fonction: 'Chef de Service' });
  await ServiceMember.create({ serviceId: labo.id, userId: majorLabo.id, fonction: 'Major' });
  await ServiceMember.create({ serviceId: autre.id, userId: chefAutre.id, fonction: 'Chef de Service' });
});
after(async () => { await sequelize.close(); });

test('novembre 2026 : cycles du planning papier', () => {
  const lire = (r, d) => joursRythme(r, 2026, 11, TYPE, d).join('');
  assert.equal(lire('joursNuits', '2026-11-05'), 'NRRRJJJRRRNNNRRRJJJRRRNNNRRRJJ');
  assert.equal(lire('joursNuits', '2026-11-11'), 'JRRRNNNRRRJJJRRRNNNRRRJJJRRRNN');
  assert.equal(lire('joursNuits', '2026-11-08'), 'RNNNRRRJJJRRRNNNRRRJJJRRRNNNRR');
});

test('lignes vides et congés en toutes lettres : gardés, et repris le mois suivant', async () => {
  const nov = await creer(11);
  assert.equal(nov.status, 201, JSON.stringify(nov.body));
  assert.deepEqual(nov.body.validations.map((v) => v.validatorRole), ['lab_coordinator']);
  const vide = { separation: true, nom: 'x' };
  assert.equal((await enregistrer(nov.body.id, [vide])).status, 200);
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 400, 'aucun nom');
  const put = await enregistrer(nov.body.id, [ligne('UN', 'joursNuits', '2026-11-05'), vide, ligne('DEUX', 'semaine', null, [{ type: 'MAL', du: '2026-11-20', au: '2026-12-20' }])]);
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.schedule.content.mensuel.lignes[1], { separation: true, nom: '', jours: [], conges: [] });
  const dec = (await creer(12)).body.content.mensuel.lignes;
  assert.deepEqual(dec.map((l) => [l.nom, !!l.separation, l.conges[0]?.type]), [['UN', false, undefined], ['', true, undefined], ['DEUX', false, 'MAL']]);
});

test('validation : le Chef de Service du Laboratoire, personne d’autre', async () => {
  const s = (await creer(10)).body;
  await enregistrer(s.id, [ligne('UN')]);
  const soumis = await request(app).post(`/api/schedules/${s.id}/submit`).set(as());
  assert.equal(soumis.status, 200, JSON.stringify(soumis.body));
  assert.equal(soumis.body.schedule.status, 'pending_lab');
  for (const u of [chefAutre, majorLabo, admin]) assert.equal((await valider(s.id, u)).status, 403);
  const ok = await valider(s.id, chefLabo);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.schedule.status, 'approved');
});

test('le Coordonnateur des Laboratoires ne valide pas les autres plannings', async () => {
  const s = (await creer(11, 'paramedical_services')).body;
  await enregistrer(s.id, [ligne('UN')]);
  await request(app).post(`/api/schedules/${s.id}/submit`).set(as());
  assert.equal((await valider(s.id, chefLabo)).status, 403);
});
