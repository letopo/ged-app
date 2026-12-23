// Dossier du personnel (module RH, étape 2) :
//  - RH et admins : toute la fiche ; saisie du personnel : identité et poste ;
//    coordonnateur des soins (cds) : la liste et le type des agents, pas les fiches ;
//  - modifications limitées aux rubriques autorisées, historique, matricule unique ;
//  - aucune donnée de contrat/paie ne sort par les anciennes routes /api/employees.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Employee } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');

let f, rh, saisie, cds, someone, service, agent, autre;
const uid = () => Math.random().toString(36).slice(2, 8);

before(async () => {
  f = makeFactory(await createTenant());
  rh = await f.user({ lastName: 'RH' });
  saisie = await f.user({ lastName: 'Saisie' });
  cds = await f.user({ lastName: 'CDS' });
  someone = await f.user();
  await f.poste('rh', [rh]);
  await f.poste('employes_saisie', [saisie]);
  await f.poste('cds', [cds]);
  service = await f.service(`Gynéco ${uid()}`);
  const base = { serviceId: service.id, isActive: true, birthDate: '1989-06-14', birthPlace: 'Édéa', gender: 'F', childrenCount: 0, maritalStatus: 'Célibataire' };
  agent = await f.run(() => Employee.create({
    ...base, firstName: 'Marie', lastName: 'NGO BELLA', matricule: `M-${uid()}`, typeAgent: 'Employé', fonction: 'Infirmière',
    cniExpiration: '2020-01-01', cnpsNumero: 'CNPS-123', banque: 'Banque X', dateEntree: '2019-09-02',
  }));
  autre = await f.run(() => Employee.create({ ...base, firstName: 'Paul', lastName: 'ESSOMBA', matricule: `M-${uid()}`, typeAgent: 'Interne M6' }));
});
after(async () => {
  await f.dropPostes();
  await sequelize.close();
});

const as = (user) => authHeaders(f.tenant, user);
const get = (user, url) => request(app).get(url).set(as(user));
const put = (user, body, id = agent.id) => request(app).put(`/api/rh/personnel/${id}`).set(as(user)).send(body);

test('liste : refusée aux autres ; le CDS voit nom, service, fonction et type, sans matricule', async () => {
  assert.equal((await get(someone, '/api/rh/personnel')).status, 403);
  const r = await get(cds, '/api/rh/personnel');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body.agents.find((x) => x.id === agent.id);
  assert.equal(a.typeAgent, 'Employé');
  assert.equal(a.service, service.name);
  assert.equal(a.matricule, undefined);
  assert.equal(a.anciennete, undefined);
  const filtre = await get(cds, '/api/rh/personnel?type=Interne%20M6');
  assert.deepEqual(filtre.body.agents.map((x) => x.id), [autre.id]);
});

test('fiche : refusée au CDS ; la saisie ne voit ni contrat ni paie ; le RH voit tout, avec les alertes', async () => {
  assert.equal((await get(cds, `/api/rh/personnel/${agent.id}`)).status, 403);

  const s = await get(saisie, `/api/rh/personnel/${agent.id}`);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.fiche.fonction, 'Infirmière');
  assert.equal(s.body.fiche.cnpsNumero, undefined);
  assert.equal(s.body.fiche.banque, undefined);
  assert.equal(s.body.historique, undefined);

  const r = await get(rh, `/api/rh/personnel/${agent.id}`);
  assert.equal(r.body.fiche.cnpsNumero, 'CNPS-123');
  assert.ok(r.body.fiche.alertes.some((x) => x.cle === 'cni' && x.niveau === 'danger'));
  assert.ok(r.body.fiche.anciennete.ans >= 7);
  assert.ok(r.body.fiche.piecesDossier.length >= 9);
});

test('modification : rubriques autorisées seulement, historique, matricule unique', async () => {
  assert.equal((await put(cds, { telephone: '600' })).status, 403);

  const ignore = await put(saisie, { cnpsNumero: 'PIRATE', banque: 'PIRATE' });
  assert.equal(ignore.status, 200);
  assert.equal(ignore.body.modifies.length, 0);
  const rien = await put(saisie, { formations: [], parcours: [], fonction: 'Infirmière' });
  assert.deepEqual(rien.body.modifies, [], 'listes vides et valeurs inchangées : aucun changement');
  const ok = await put(saisie, { telephone: '699 00 00 00', enfants: [{ prenom: 'Léa', dateNaissance: '2015-03-01' }] });
  assert.deepEqual(ok.body.modifies.sort(), ['enfants', 'telephone']);

  const r = await put(rh, { contratType: 'CDD', contratFin: '2027-01-10', pieces: { cni: true, contrat: true, inconnue: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.fiche.contratType, 'CDD');
  assert.deepEqual(Object.keys(r.body.fiche.pieces).filter((k) => r.body.fiche.pieces[k]).sort(), ['cni', 'contrat']);

  const fresh = await f.run(() => Employee.findByPk(agent.id));
  assert.equal(fresh.cnpsNumero, 'CNPS-123', 'la saisie n’a rien changé au contrat');
  assert.equal(fresh.telephone, '699 00 00 00');

  const conflit = await put(rh, { matricule: autre.matricule });
  assert.equal(conflit.status, 409);

  const h = await get(rh, `/api/rh/personnel/${agent.id}`);
  assert.equal(h.body.historique.length, 2);
  assert.ok(h.body.historique.some((x) => x.details.champs.includes('contratType')));
});

test('documents : ceux à son nom, même créés par un autre compte ; pas ceux d’un autre agent', async () => {
  const pourElle = await f.document(saisie, { category: 'Demande de permission', status: 'approved', title: 'Demande de permission - NGO BELLA Marie' });
  const pourUnAutre = await f.document(rh, { category: 'Demande de permission', status: 'approved', title: 'Demande de permission - NGO BELLA Jeanne' });
  const horsRH = await f.document(rh, { category: 'Pièce de caisse', status: 'approved', title: 'PC NGO BELLA Marie' });
  const r = await get(rh, `/api/rh/personnel/${agent.id}`);
  const ids = r.body.documents.map((d) => d.id);
  assert.ok(ids.includes(pourElle.id));
  assert.ok(!ids.includes(pourUnAutre.id), 'homonyme de nom de famille');
  assert.ok(!ids.includes(horsRH.id), 'pas les documents hors RH');
});

test('anciennes routes : rien du contrat ni du dossier hors RH', async () => {
  const all = await get(someone, '/api/employees/all');
  assert.equal(all.status, 200);
  const a = all.body.find((x) => x.id === agent.id);
  assert.equal(a.lastName, 'NGO BELLA');
  for (const champ of ['cnpsNumero', 'banque', 'birthDate', 'cniExpiration', 'dossier', 'telephone']) assert.equal(a[champ], undefined, champ);

  const s = await get(saisie, `/api/employees/${agent.id}`);
  assert.equal(s.status, 200);
  const e = s.body.data || s.body;
  assert.equal(e.cnpsNumero, undefined);
  assert.equal(e.dossier, undefined);
});
