// Rotation Biomédical et Radiologie (ROT/BIOMED-RAD) au format du modèle papier (nov. 2026).
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { joursRythme } from '../../src/utils/programmeMensuel.js';

const { default: app } = await import('../../src/server.js');

const TYPE = 'biomed_radio';
let f; let admin;
const as = () => authHeaders(f.tenant, admin);
const creer = (month) => request(app).post('/api/schedules').set(as()).send({
  title: `Radio ${month}/2026`, scheduleType: TYPE, month, year: 2026, startDate: `2026-${month}-01`, endDate: `2026-${month}-28`,
});

before(async () => { f = makeFactory(await createTenant()); admin = await f.user({ role: 'admin' }); });
after(async () => { await sequelize.close(); });

test('novembre 2026 : rythmes identiques au planning papier', () => {
  const lire = (r) => joursRythme(r, 2026, 11, TYPE).join(' ');
  assert.equal(lire('alterneA'), 'A J J J J° R R R J°/A J°/A J°/A J/A J/A A A J J J J° R R R J°/A J°/A J°/A J/A J/A A A J J');
  assert.equal(lire('alterneB').split(' ').slice(0, 8).join(' '), 'R J°/A J°/A J°/A J/A J/A A A');
  assert.equal(joursRythme('alterneA', 2026, 12, TYPE)[0], joursRythme('alterneA', 2026, 11, TYPE)[30]);
});

test('créer, enregistrer, reprendre avec les congés en cours, soumettre', async () => {
  const nov = await creer(11);
  assert.equal(nov.status, 201, JSON.stringify(nov.body));
  const { mensuel } = nov.body.content;
  assert.deepEqual(mensuel.lignes.map((l) => l.service), ['RADIO', 'RADIO', 'RADIO', 'RADIO']);
  assert.deepEqual(nov.body.validations.map((v) => v.validatorRole).sort(), ['dds', 'dg']);
  // Aucun nom : pas de soumission
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 400);
  mensuel.lignes.forEach((l, i) => { l.nom = `AGENT ${i}`; });
  mensuel.lignes[1].conges = [{ type: 'CA', du: '2026-11-09', au: '2026-12-14' }];
  mensuel.lignes[2].conges = [{ type: 'CA', du: '2026-11-09', au: '2026-11-29' }];
  mensuel.lignes.push({ service: 'BIOMEDICAL', nom: 'AGENT 4', rythme: 'inconnu', jours: ['J/A', 'P'] });
  const put = await request(app).put(`/api/schedules/${nov.body.id}/mensuel`).set(as()).send({ mensuel });
  assert.equal(put.status, 200);
  const biomed = put.body.schedule.content.mensuel.lignes[4];
  assert.deepEqual([biomed.rythme, biomed.jours[0], biomed.jours[1]], ['semaine', 'J/A', '']);
  const dec = (await creer(12)).body.content.mensuel.lignes;
  assert.deepEqual(dec.map((l) => l.conges.length), [0, 1, 0, 0, 0]);
  assert.deepEqual(dec[1].jours, joursRythme('alterneB', 2026, 12, TYPE));
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 200);
});
