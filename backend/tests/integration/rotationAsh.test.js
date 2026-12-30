// Rotation des agents des services hospitaliers (ROT/ASH) au format du modèle papier (nov. 2026).
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { joursRythme, normaliserMensuel } from '../../src/utils/programmeMensuel.js';

const { default: app } = await import('../../src/server.js');

const TYPE = 'hospital_services_agents';
let f; let admin;
const as = () => authHeaders(f.tenant, admin);
const creer = (month, year = 2026) => request(app).post('/api/schedules').set(as()).send({
  title: `ASH ${month}/${year}`, scheduleType: TYPE, month, year,
  startDate: `${year}-${String(month).padStart(2, '0')}-01`, endDate: `${year}-${String(month).padStart(2, '0')}-28`,
});

before(async () => { f = makeFactory(await createTenant()); admin = await f.user({ role: 'admin' }); });
after(async () => { await sequelize.close(); });

test('novembre 2026 : les trois rythmes du planning papier', () => {
  const lire = (r) => joursRythme(r, 2026, 11).join('').replaceAll('J°', 'j');
  assert.equal(lire('equipe'), 'WJJJJJWWJJJJJWWJJJJJWWJJJJJWWJJ');
  assert.equal(lire('alterneA'), 'RPPPPPWWjjjjjRRPPPPPWWjjjjjRRPP');
  assert.equal(lire('alterneB'), 'WjjjjjRRPPPPPWWjjjjjRRPPPPPWWjj');
});

test('l’alternance continue d’un mois à l’autre (1er décembre = dernière colonne de novembre)', () => {
  for (const r of ['alterneA', 'alterneB']) assert.equal(joursRythme(r, 2026, 12)[0], joursRythme(r, 2026, 11)[30]);
});

test('contenu nettoyé : service sans nom gardé, code et rythme inconnus écartés', () => {
  const { lignes } = normaliserMensuel({ lignes: [{ service: 'BLOC', nom: '', rythme: 'x', jours: ['J°', 'ZZ'] }, { service: ' ', nom: '' }] }, 2026, 11, TYPE);
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].rythme, 'equipe');
  assert.deepEqual(lignes[0].jours.slice(0, 2), ['J°', '']);
});

test('créer (lignes du modèle), enregistrer, reprendre, soumettre', async () => {
  const nov = await creer(11);
  assert.equal(nov.status, 201, JSON.stringify(nov.body));
  const { mensuel } = nov.body.content;
  assert.equal(mensuel.lignes.length, 13);
  assert.equal(mensuel.lignes.filter((l) => l.service === 'BLOC OP').length, 2);
  assert.deepEqual(nov.body.validations.map((v) => v.validatorRole).sort(), ['dds', 'dg']);
  mensuel.lignes[11].nom = 'AGENT A';
  mensuel.lignes[11].jours[1] = 'W'; // jour férié travaillé
  const put = await request(app).put(`/api/schedules/${nov.body.id}/mensuel`).set(as()).send({ mensuel });
  assert.equal(put.status, 200);
  assert.equal(put.body.schedule.content.mensuel.lignes[11].jours[1], 'W');
  const dec = (await creer(12)).body;
  const l = dec.content.mensuel.lignes[11];
  assert.deepEqual([l.service, l.nom, l.rythme], ['TOILETTES EXT', 'AGENT A', 'alterneA']);
  assert.deepEqual(l.jours, joursRythme('alterneA', 2026, 12));
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 200);
  // Des services sans aucun nom : pas de soumission
  assert.equal((await request(app).put(`/api/schedules/${dec.id}/mensuel`).set(as()).send({ mensuel: { lignes: [{ service: 'BLOC', nom: '' }] } })).status, 200);
  assert.equal((await request(app).post(`/api/schedules/${dec.id}/submit`).set(as())).status, 400);
});
