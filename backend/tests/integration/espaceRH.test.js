// Espace RH (module RH, étape 1) :
//  - accès : poste rh et administrateurs (tout), saisie du personnel (effectif seulement), refus pour les autres ;
//  - demandes RH en cours avec échéance, expirées à relancer, effectif ;
//  - rappels avant expiration : une fois par jour, seulement près de l'échéance.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Employee } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { etapesARappeler, runRappelsRH } from '../../src/utils/espaceRH.js';

const { default: app } = await import('../../src/server.js');

let f, rh, saisie, admin, someone, agent, service;
const jours = (n) => new Date(Date.now() + n * 86400000);

before(async () => {
  f = makeFactory(await createTenant());
  rh = await f.user({ firstName: 'Agent', lastName: 'RH' });
  saisie = await f.user({ firstName: 'Agent', lastName: 'Saisie' });
  admin = await f.user({ role: 'admin' });
  someone = await f.user();
  agent = await f.user({ firstName: 'Jeanne', lastName: 'MBOUA' });
  await f.poste('rh', [rh]);
  await f.poste('employes_saisie', [saisie]);
  service = await f.service(`Labo RH ${Date.now()}`); // noms de service uniques dans toute la base
  await f.run(() => Employee.create({
    firstName: 'Jeanne', lastName: 'MBOUA', matricule: `M-${Date.now()}`, serviceId: service.id, isActive: true,
    birthDate: '1990-01-01', birthPlace: 'Douala', gender: 'F', childrenCount: 0, maritalStatus: 'Célibataire',
  }));
});
after(async () => {
  await f.dropPostes();
  await sequelize.close();
});

const as = (user) => authHeaders(f.tenant, user);
const espace = (user) => request(app).get('/api/rh/espace').set(as(user));

test('accès : refusé hors RH, effectif seul pour la saisie, tout pour le RH et les admins', async () => {
  assert.equal((await espace(someone)).status, 403);

  const s = await espace(saisie);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.droits.rh, false);
  assert.equal(s.body.enCours, undefined);
  assert.equal(s.body.effectif.actifs, 1);
  assert.deepEqual(s.body.effectif.parService, [{ service: service.name, n: 1 }]);

  for (const u of [rh, admin]) {
    const r = await espace(u);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.droits.rh, true);
    assert.ok(Array.isArray(r.body.enCours));
  }
});

test('demandes en cours (avec échéance) et expirées à relancer', async () => {
  const enCours = await f.document(agent, { category: 'Demande de permission', status: 'pending', title: 'Permission MBOUA' });
  await f.validator(enCours, rh, { deadlineAt: jours(1) });
  const autre = await f.document(agent, { category: 'Pièce de caisse', status: 'pending' });
  await f.validator(autre, rh, { deadlineAt: jours(1) });
  const expiree = await f.document(agent, { category: 'Demande de permutation', status: 'draft', title: 'Permutation MBOUA' });
  await f.validator(expiree, rh, { status: 'expired', comment: 'Délai de validation dépassé — expiration automatique' });

  const r = await espace(rh);
  const ligne = r.body.enCours.find((d) => d.documentId === enCours.id);
  assert.ok(ligne, 'la demande de permission est listée');
  assert.equal(ligne.pourMoi, true);
  assert.equal(ligne.demandeur, 'MBOUA Jeanne');
  assert.equal(ligne.joursRestants, 1);
  assert.ok(!r.body.enCours.some((d) => d.documentId === autre.id), 'pas les pièces de caisse');
  assert.ok(r.body.expirees.some((d) => d.documentId === expiree.id));
  assert.equal(r.body.mois.creees, 2);
  assert.ok(r.body.sansRemplacant.some((u) => u.id === rh.id), 'RH sans remplaçant signalé');
});

test('rappels : seulement près de l’échéance, une fois par jour', async () => {
  const proche = await f.document(agent, { category: "Demande d'explication", status: 'pending' });
  const wProche = await f.validator(proche, rh, { deadlineAt: jours(1.5) });
  const loin = await f.document(agent, { category: "Demande d'explication", status: 'pending' });
  const wLoin = await f.validator(loin, rh, { deadlineAt: jours(5) });

  const ids = (await f.run(() => etapesARappeler(f.tenant.id))).map((e) => e.id);
  assert.ok(ids.includes(wProche.id));
  assert.ok(!ids.includes(wLoin.id));

  await runRappelsRH({ forcer: true });
  const apres = (await f.run(() => etapesARappeler(f.tenant.id))).map((e) => e.id);
  assert.ok(!apres.includes(wProche.id), 'pas de 2e rappel le même jour');
});
