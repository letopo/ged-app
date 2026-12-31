// Rotation du personnel paramédical, services hospitaliers (ROT/PARMED), modèle papier de nov. 2026.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { joursRythme } from '../../src/utils/programmeMensuel.js';

const { default: app } = await import('../../src/server.js');
const { Schedule } = await import('../../src/models/index.js');

const TYPE = 'paramedical_services';
let f; let admin;
const as = () => authHeaders(f.tenant, admin);
const creer = (month, scheduleType = TYPE) => request(app).post('/api/schedules').set(as()).send({
  title: `Parmed ${month}/2026`, scheduleType, month, year: 2026, startDate: `2026-${month}-01`, endDate: `2026-${month}-28`,
});

before(async () => { f = makeFactory(await createTenant()); admin = await f.user({ role: 'admin' }); });
after(async () => { await sequelize.close(); });

test('novembre 2026 : semaine, jours et nuits, nuits — comme le papier, 31e colonne vide', () => {
  const lire = (r, depart) => joursRythme(r, 2026, 11, TYPE, depart).join('');
  assert.equal(lire('semaine'), 'RPPPPPRRPPPPPRRPPPPPRRPPPPPRRP');
  assert.equal(lire('joursNuits', '2026-11-02'), 'RJJJRRRNNNRRRJJJRRRNNNRRRJJJRR');
  assert.equal(lire('nuits', '2026-11-02'), 'RNNNRRRNNNRRRNNNRRRNNNRRRNNNRR');
  assert.equal(lire('joursNuits', '2026-11-11').slice(3), 'RNNNRRRJJJRRRNNNRRRJJJRRRNN');
});

test('3 nuits, 3 repos, 3 jours, 3 repos : part des nuits, continue le mois suivant', async () => {
  for (const type of [TYPE, 'laboratory']) {
    const nov = joursRythme('nuitsJours', 2026, 11, type, '2026-11-01').join('');
    assert.equal(nov, 'NNNRRRJJJRRRNNNRRRJJJRRRNNNRRR');
    const jours = joursRythme('nuitsJours', 2026, 11, type, '2026-11-01');
    const cree = await creer(11, type);
    const put = await request(app).put(`/api/schedules/${cree.body.id}/mensuel`).set(as()).send({ mensuel: { lignes: [{ nom: 'NUITS', rythme: 'nuitsJours', depart: '2026-11-01', jours, conges: [] }] } });
    assert.equal(put.body.schedule.content.mensuel.lignes[0].rythme, 'nuitsJours');
    const suite = (await creer(12, type)).body;
    assert.equal(suite.content.mensuel.lignes[0].jours.join('').slice(0, 9), 'JJJRRRNNN');
    await Schedule.destroy({ where: { id: [cree.body.id, suite.id] } });
  }
});

test('créer (vide), enregistrer, reprendre : le cycle continue, congés en cours gardés', async () => {
  const nov = await creer(11);
  assert.equal(nov.status, 201, JSON.stringify(nov.body));
  assert.deepEqual(nov.body.content.mensuel.lignes, []);
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 400);
  const jours = [...joursRythme('joursNuits', 2026, 11, TYPE, '2026-11-02')];
  jours[13] = 'S'; jours[30] = 'P'; // 31e colonne : hors du mois, écartée
  const put = await request(app).put(`/api/schedules/${nov.body.id}/mensuel`).set(as()).send({ mensuel: { lignes: [
    { nom: 'UN', rythme: 'joursNuits', depart: '2026-11-02', jours, conges: [] },
    { nom: 'DEUX', rythme: 'semaine', depart: '2026-11-02', jours, conges: [{ type: 'CM', du: '2026-07-27', au: '2026-11-06' }, { type: 'CA', du: '2026-11-09', au: '2026-12-03' }] },
  ] } });
  assert.equal(put.status, 200);
  const { lignes } = put.body.schedule.content.mensuel;
  assert.deepEqual([lignes[0].jours[13], lignes[0].jours[30], lignes[0].depart, lignes[1].depart], ['S', '', '2026-11-02', undefined]);
  const dec = (await creer(12)).body.content.mensuel.lignes;
  assert.equal(dec[0].jours.join(''), 'RNNNRRRJJJRRRNNNRRRJJJRRRNNNRRR'); // 29-30/11 et 01/12 : trois repos, puis les nuits
  assert.deepEqual(dec[1].conges, [{ type: 'CA', du: '2026-11-09', au: '2026-12-03' }]);
  assert.equal((await request(app).post(`/api/schedules/${nov.body.id}/submit`).set(as())).status, 200);
});

test('anciens brouillons vides : chaque type propose son propre modèle', async () => {
  const lire = async (type, month) => {
    const s = (await creer(month, type)).body;
    await Schedule.update({ content: null }, { where: { id: s.id }, hooks: false });
    return (await request(app).get(`/api/schedules/${s.id}`).set(as())).body.content;
  };
  assert.deepEqual(Object.keys(await lire(TYPE, 10)), ['mensuel']);
  assert.deepEqual(Object.keys(await lire('paramedical_pharmacy', 10)), ['rotation']);
});
