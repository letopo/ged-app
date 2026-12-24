// Absences et congés (module RH, étape 3) :
//  - calculs : jours ouvrables, droit annuel (prorata, ancienneté), rattachement par le nom ;
//  - API réservée au RH et aux admins ; saisie, chevauchement, historique ;
//  - soldes : congés annuels déduits, permissions GED comptées à part.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Employee } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { joursEntre, droitAnnuel, rattacheur, REGLES_DEFAUT } from '../../src/utils/absences.js';

const { default: app } = await import('../../src/server.js');

let f, rh, saisie, service, agent, autre;
const uid = () => Math.random().toString(36).slice(2, 8);

before(async () => {
  f = makeFactory(await createTenant());
  rh = await f.user({ lastName: 'RH' });
  saisie = await f.user({ lastName: 'Saisie' });
  await f.poste('rh', [rh]);
  await f.poste('employes_saisie', [saisie]);
  service = await f.service(`Maternité ${uid()}`);
  const base = { serviceId: service.id, isActive: true, birthDate: '1985-01-01', birthPlace: 'Njombé', gender: 'F', childrenCount: 0, maritalStatus: 'Célibataire' };
  agent = await f.run(() => Employee.create({ ...base, firstName: 'Élise', lastName: 'NYEMB', matricule: `M-${uid()}`, dateEntree: '2015-03-01' }));
  autre = await f.run(() => Employee.create({ ...base, firstName: 'Paul', lastName: 'NYEMB ESSAKA', matricule: `M-${uid()}` }));
});
after(async () => {
  await f.dropPostes();
  await sequelize.close();
});

const as = (user) => authHeaders(f.tenant, user);

test('calculs : jours, droit annuel, rattachement par le nom', () => {
  // du lundi 1er au dimanche 7 décembre 2025
  assert.equal(joursEntre('2025-12-01', '2025-12-07', 'ouvrables'), 6);
  assert.equal(joursEntre('2025-12-01', '2025-12-07', 'ouvres'), 5);
  assert.equal(joursEntre('2025-12-01', '2025-12-07', 'calendaires'), 7);
  assert.equal(joursEntre('2025-12-07', '2025-12-01'), 0);

  const r = REGLES_DEFAUT;
  assert.deepEqual(droitAnnuel('2015-03-01', r, 2026), { droit: 22, bonus: 4 }, '11 ans au 31/12 : 2 tranches de 5 ans');
  assert.equal(droitAnnuel('2026-07-01', r, 2026).droit, 9, 'entré le 1er juillet : 6 mois sur 12');
  assert.equal(droitAnnuel('2027-01-01', r, 2026).droit, 0);
  assert.equal(droitAnnuel(null, r, 2026).ancienneteInconnue, true);

  const trouver = rattacheur([
    { id: 'a', last_name: 'NYEMB', first_name: 'Élise' },
    { id: 'b', last_name: 'NYEMB ESSAKA', first_name: 'Paul' },
    { id: 'c', last_name: 'MBA', first_name: 'Jean' },
    { id: 'd', last_name: 'MBA', first_name: 'Jean Pierre' },
  ]);
  assert.equal(trouver('NYEMB Elise'), 'a', 'accents ignorés');
  assert.equal(trouver('Dr nyemb essaka paul'), 'b');
  assert.equal(trouver('MBA Jean'), null, 'homonymes : pas de devinette');
  assert.equal(trouver('INCONNU Marc'), null);

  // Noms abrégés sur les demandes
  const trouver2 = rattacheur([
    { id: 'e', last_name: 'MAGNE Epse NYEMB', first_name: 'ELISE' },
    { id: 'f', last_name: 'BIKEK BIKEK', first_name: 'ELVIS' },
    { id: 'g', last_name: 'BAKALA', first_name: 'CHARLES' },
  ]);
  assert.equal(trouver2('Mme NYEMB Elise'), 'e');
  assert.equal(trouver2('BIKEK Elvis'), 'f');
  assert.equal(trouver2('BAKALA Maeva'), null, 'autre prénom : pas cet agent');
  assert.equal(trouver2('BAKALA'), null, 'un seul mot : trop peu');
  const trouver3 = rattacheur([
    { id: 'h', last_name: 'NSEKE MOUNDJONGUE', first_name: 'HUGUETTE' },
    { id: 'i', last_name: 'EBONDJI Epse NSEKE', first_name: 'EMMA' },
    { id: 'j', last_name: 'NOUBIBOU', first_name: 'OTENCE' },
  ]);
  assert.equal(trouver3('NSEKE MOUDJONGUE HUGUETTE'), 'h', 'une lettre d’écart');
  assert.equal(trouver3('NOUBIBOU OTENCE EPSE SIMENI'), 'j', 'nom d’épouse en plus');
  assert.equal(trouver3('NOUBIBOU SIMENI'), null, 'un mot inconnu hors nom d’époux');
  assert.equal(trouver3('NOUBIBOU OTENCE CLAIRE'), null, 'un prénom en plus n’est pas toléré');
  assert.equal(trouver3('NSEKE Emma'), 'i');
});

test('accès : RH seulement ; saisie avec chevauchement refusé ; historique', async () => {
  assert.equal((await request(app).get('/api/rh/absences?du=2026-01-01&au=2026-12-31').set(as(saisie))).status, 403);
  assert.equal((await request(app).post('/api/rh/absences').set(as(saisie)).send({})).status, 403);

  const c = await request(app).post('/api/rh/absences').set(as(rh))
    .send({ employeeId: agent.id, type: 'conge_annuel', dateDebut: '2026-08-03', dateFin: '2026-08-15' });
  assert.equal(c.status, 201, JSON.stringify(c.body));

  const doublon = await request(app).post('/api/rh/absences').set(as(rh))
    .send({ employeeId: agent.id, type: 'maladie', dateDebut: '2026-08-10', dateFin: '2026-08-12' });
  assert.equal(doublon.status, 409);

  const invalide = await request(app).post('/api/rh/absences').set(as(rh))
    .send({ employeeId: agent.id, type: 'maladie', dateDebut: '2026-09-10', dateFin: '2026-09-01' });
  assert.equal(invalide.status, 400);

  await request(app).post('/api/rh/absences').set(as(rh))
    .send({ employeeId: agent.id, type: 'maladie', dateDebut: '2026-09-01', dateFin: '2026-09-03', note: 'Certificat reçu' });

  const fiche = await request(app).get(`/api/rh/personnel/${agent.id}`).set(as(rh));
  assert.ok(fiche.body.historique.some((h) => h.action === 'absence_ajoutee'));
});

test('soldes : congé annuel déduit (12 jours ouvrables), maladie non, permission GED comptée à part', async () => {
  await f.document(saisie, {
    category: 'Demande de permission', status: 'approved', title: 'Demande de permission - NYEMB Elise',
    metadata: { noms_prenoms: 'NYEMB Elise', motif: 'Personnel', date_debut: '2026-05-04', date_fin: '2026-05-05', periods: [{ startDate: '2026-05-04', endDate: '2026-05-05' }], totalDays: 2 },
  });
  await f.document(saisie, {
    category: 'Demande de permission', status: 'draft', title: 'Demande de permission - NYEMB Elise',
    metadata: { noms_prenoms: 'NYEMB Elise', date_debut: '2026-06-01', date_fin: '2026-06-01', totalDays: 1 },
  });
  const r = await request(app).get('/api/rh/conges?annee=2026').set(as(rh));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body.agents.find((x) => x.id === agent.id);
  assert.equal(a.droit, 22);
  assert.equal(a.pris, 12, 'du 3 au 15 août : 12 jours ouvrables');
  assert.equal(a.reste, 10);
  assert.equal(a.permissions, 2, 'la permission en brouillon ne compte pas');
  const b = r.body.agents.find((x) => x.id === autre.id);
  assert.equal(b.pris, 0);
  assert.equal(b.permissions, 0, 'NYEMB ESSAKA Paul n’est pas NYEMB Elise');

  const cal = await request(app).get('/api/rh/absences?du=2026-05-01&au=2026-05-31').set(as(rh));
  const perm = cal.body.absences.find((x) => x.source === 'ged');
  assert.equal(perm.agent.id, agent.id);
  assert.equal(perm.jours, 2);
});

test('règles : modifiables par le RH, bornées, appliquées aux soldes', async () => {
  const bad = await request(app).put('/api/rh/conges/regles').set(as(rh)).send({ joursBase: 500, bonusJours: 2, bonusAnnees: 5 });
  assert.equal(bad.status, 400);
  const ok = await request(app).put('/api/rh/conges/regles').set(as(rh)).send({ joursBase: 24, bonusJours: 1, bonusAnnees: 2, comptage: 'calendaires', confirmees: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const r = await request(app).get('/api/rh/conges?annee=2026').set(as(rh));
  assert.equal(r.body.regles.confirmees, true);
  assert.equal(r.body.agents.find((x) => x.id === agent.id).droit, 24 + 5, '11 ans / 2 = 5 tranches');
});
