// Rotation du personnel paramédical au format du modèle papier (nov. 2026).
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { rotationParDefaut, normaliserRotation, reprendreRotation, joursDuRythme } from '../../src/utils/rotationParamedicale.js';

const { default: app } = await import('../../src/server.js');
const { Schedule } = await import('../../src/models/index.js');

let f; let admin; let agent;
const as = (u = admin) => authHeaders(f.tenant, u);
const creer = (month, year = 2026) => request(app).post('/api/schedules').set(as()).send({
  title: `Paramédical ${month}/${year}`, scheduleType: 'paramedical_pharmacy', month, year,
  startDate: `${year}-${String(month).padStart(2, '0')}-01`, endDate: `${year}-${String(month).padStart(2, '0')}-28`,
});

before(async () => {
  f = makeFactory(await createTenant());
  admin = await f.user({ role: 'admin' });
  agent = await f.user({ role: 'user' });
});
after(async () => { await sequelize.close(); });

test('roulement de novembre 2026 : identique au planning papier', () => {
  const r = Object.fromEntries(rotationParDefaut(2026, 11).roulement.map((l) => [l.nom, l.jours.join('')]));
  assert.equal(r.A, 'NRRRJJJRRRNNNRRRJJJRRRNNNRRRJJ');
  assert.equal(r.B, 'JRRRNNNRRRJJJRRRNNNRRRJJJRRRNN');
  assert.equal(r.C, 'RJJJRRRNNNRRRJJJRRRNNNRRRJJJRR');
  assert.equal(r.D, 'RNNNRRRJJJRRRNNNRRRJJJRRRNNNRR');
});

test('mois suivant : rythme continu, congés finis retirés, retouches non reprises', () => {
  const nov = rotationParDefaut(2026, 11);
  nov.files[0].cases[0] = [
    { nom: 'UN', absence: { type: 'CA', du: '2026-10-10', au: '2026-11-25' }, remplacant: 'DEUX' },
    { nom: 'TROIS', absence: { type: 'CA', du: '2026-11-10', au: '2027-01-02' }, remplacant: 'SP' },
    { nom: 'QUATRE', absence: { type: 'CA', du: '2026-10-08', au: null }, remplacant: 'SP' },
  ];
  nov.roulement[0].jours[29] = 'CA';
  const dec = reprendreRotation(nov, 2026, 12);
  assert.deepEqual(dec.files[0].cases[0][0], { nom: 'UN', absence: null, remplacant: '' });
  assert.equal(dec.files[0].cases[0][1].remplacant, 'SP');
  assert.equal(dec.files[0].cases[0][2].absence.type, 'CA');
  // File A : J les 29 et 30/11, donc dernier J le 1er/12, puis 3 repos, 3 nuits
  assert.equal(dec.roulement[0].jours.join('').slice(0, 7), 'JRRRNNN');
  assert.equal(dec.roulement[0].jours.length, 31);
  // Un mois sauté donne le même résultat que deux reprises
  assert.deepEqual(reprendreRotation(nov, 2027, 1).roulement, reprendreRotation(dec, 2027, 1).roulement);
});

test('contenu reçu : nettoyé, dates et codes inconnus ignorés', () => {
  assert.equal(normaliserRotation({ files: 'x' }, 2026, 11), null);
  const r = normaliserRotation({
    colonnes: [{ groupe: 'IDE', service: 'SAU' }],
    files: [{ nom: 'A', cases: [[{ nom: ' X ', absence: { type: 'CA', du: '2026-02-31', au: 'z' } }, { nom: '' }], [{ nom: 'hors colonnes' }]] }],
    roulement: [{ nom: 'A', rythme: 'ZZ', jours: ['J', 'Z'] }],
  }, 2026, 11);
  assert.deepEqual(r.files[0].cases, [[{ nom: 'X', absence: { type: 'CA', du: null, au: null }, remplacant: '' }]]);
  assert.equal(r.roulement[0].rythme, '');
  assert.deepEqual(r.roulement[0].jours.slice(0, 2), ['J', '']);
  assert.equal(r.roulement[0].jours.length, 30);
  assert.deepEqual(joursDuRythme('JR', 1, 3), ['R', 'J', 'R']);
});

test('créer, enregistrer, reprendre le mois suivant, soumettre', async () => {
  const nov = await creer(11);
  assert.equal(nov.status, 201, JSON.stringify(nov.body));
  const { rotation } = nov.body.content;
  assert.equal(rotation.colonnes.length, 14);
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 400, 'planning vide');
  rotation.files[0].cases[0] = [{ nom: 'AGENT UN' }];
  rotation.roulement.push({ nom: 'AGENT DEUX', rythme: 'JJJJJRR', decalage: 4, jours: joursDuRythme('JJJJJRR', 4, 30) });
  assert.equal((await request(app).put(`/api/schedules/${nov.body.id}/rotation`).set(as(agent)).send({ rotation })).status, 403);
  const put = await request(app).put(`/api/schedules/${nov.body.id}/rotation`).set(as()).send({ rotation });
  assert.equal(put.status, 200, JSON.stringify(put.body));

  const dec = await creer(12);
  assert.equal(dec.body.content.rotation.files[0].cases[0][0].nom, 'AGENT UN');
  assert.equal(dec.body.content.rotation.roulement.length, 5);

  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 200);
  assert.equal((await request(app).put(`/api/schedules/${nov.body.id}/rotation`).set(as()).send({ rotation })).status, 409);
});

test('ancien brouillon vide : le tableau est proposé à l’ouverture', async () => {
  const cree = await creer(2, 2027);
  await Schedule.update({ content: null }, { where: { id: cree.body.id }, hooks: false });
  const lu = await request(app).get(`/api/schedules/${cree.body.id}`).set(as());
  assert.equal(lu.body.content.rotation.mois, '2027-02');
  assert.equal(lu.body.content.rotation.files[0].cases[0][0].nom, 'AGENT UN');
});
