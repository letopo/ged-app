// Contrats et échéances (module RH, étape 4) :
//  - fin de contrat, période d'essai, CNI, visite médicale (dernier certificat
//    d'aptitude + périodicité), retraite (date de naissance connue seulement) ;
//  - renouvellement de contrat (ancien contrat archivé), décision d'essai ;
//  - récapitulatif au RH, une fois par jour au plus ; accès RH seulement.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Employee } from '../../src/models/index.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';
import { ajouterMois, texteRecap } from '../../src/utils/echeances.js';
import { aujourdhui } from '../../src/utils/dossierPersonnel.js';

const { default: app } = await import('../../src/server.js');

let f, rh, saisie, service, cdd, essai, ancien;
const uid = () => Math.random().toString(36).slice(2, 8);
const dans = (jours) => { const d = new Date(`${aujourdhui()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + jours); return d.toISOString().slice(0, 10); };

before(async () => {
  f = makeFactory(await createTenant());
  rh = await f.user({ lastName: 'RH' });
  saisie = await f.user({ lastName: 'Saisie' });
  await f.poste('rh', [rh]);
  await f.poste('employes_saisie', [saisie]);
  service = await f.service(`Urgences ${uid()}`);
  const base = { serviceId: service.id, isActive: true, birthPlace: 'Njombé', gender: 'M', childrenCount: 0, maritalStatus: 'Célibataire' };
  cdd = await f.run(() => Employee.create({ ...base, firstName: 'Alain', lastName: 'TCHOUA', matricule: `M-${uid()}`, birthDate: aujourdhui(), contratType: 'CDD', contratDebut: dans(-340), contratFin: dans(20), cniExpiration: dans(-3) }));
  essai = await f.run(() => Employee.create({ ...base, firstName: 'Brice', lastName: 'MOUKOKO', matricule: `M-${uid()}`, birthDate: aujourdhui(), contratType: 'CDI', periodeEssaiFin: dans(5) }));
  ancien = await f.run(() => Employee.create({ ...base, firstName: 'Pierre', lastName: 'EKANI', matricule: `M-${uid()}`, birthDate: ajouterMois(dans(40), -60 * 12), contratType: 'CDI' }));
  // Dernière visite de TCHOUA il y a 11 mois et demi : la suivante tombe dans ~15 jours
  await f.document(rh, {
    category: "Certificat d'aptitude", status: 'approved', title: "Certificat d'aptitude - TCHOUA Alain",
    metadata: { nom_employe: 'TCHOUA ALAIN', date_certificat: ajouterMois(dans(15), -12), declaration: 'Apte' },
  });
});
after(async () => {
  await f.dropPostes();
  await sequelize.close();
});

const as = (user) => authHeaders(f.tenant, user);

test('ajouterMois : fin de mois respectée', () => {
  assert.equal(ajouterMois('2026-01-31', 1), '2026-02-28');
  assert.equal(ajouterMois('2024-02-29', 12), '2025-02-28');
  assert.equal(ajouterMois('1966-03-10', 720), '2026-03-10');
});

test('échéances : contrat, essai, CNI, visite, retraite ; réservé au RH', async () => {
  assert.equal((await request(app).get('/api/rh/echeances').set(as(saisie))).status, 403);
  const r = await request(app).get('/api/rh/echeances?horizon=60').set(as(rh));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const de = (e, type) => r.body.echeances.find((x) => x.employeeId === e.id && x.type === type);

  assert.equal(de(cdd, 'contrat').joursRestants, 20);
  assert.equal(de(cdd, 'contrat').statut, 'proche');
  assert.equal(de(cdd, 'cni').statut, 'depassee');
  assert.equal(de(cdd, 'visite').date, dans(15));
  assert.ok(de(cdd, 'visite').documentId);
  assert.equal(de(essai, 'essai').joursRestants, 5);
  assert.equal(de(essai, 'contrat'), undefined, 'pas de fin de contrat pour un CDI');
  assert.equal(de(ancien, 'retraite').joursRestants, 40);
  assert.equal(de(cdd, 'retraite'), undefined, 'date de naissance factice : pas de retraite');
  assert.ok(r.body.sansVisite.some((x) => x.id === essai.id));
  assert.ok(!r.body.sansVisite.some((x) => x.id === cdd.id));
});

test('renouveler un contrat : l’ancien passe dans les contrats précédents', async () => {
  const bad = await request(app).post(`/api/rh/echeances/contrat/${cdd.id}`).set(as(rh)).send({ contratType: 'CDD', contratDebut: dans(21) });
  assert.equal(bad.status, 400, 'fin obligatoire pour un CDD');
  const ok = await request(app).post(`/api/rh/echeances/contrat/${cdd.id}`).set(as(rh)).send({ contratType: 'CDD', contratDebut: dans(21), contratFin: dans(385), note: 'Avenant n°3' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const e = await f.run(() => Employee.findByPk(cdd.id));
  assert.equal(e.contratFin, dans(385));
  assert.equal(e.dossier.contrats.length, 1);
  assert.equal(e.dossier.contrats[0].au, dans(20));
  assert.match(e.dossier.contrats[0].note, /Avenant n°3/);
  const fiche = await request(app).get(`/api/rh/personnel/${cdd.id}`).set(as(rh));
  assert.ok(fiche.body.historique.some((h) => h.action === 'contrat_renouvele'));
  assert.ok(fiche.body.echeances.liste.some((x) => x.type === 'visite'));
});

test('période d’essai : prolonger puis confirmer', async () => {
  const court = await request(app).post(`/api/rh/echeances/essai/${essai.id}`).set(as(rh)).send({ decision: 'prolonge', nouvelleFin: dans(2) });
  assert.equal(court.status, 400);
  assert.equal((await request(app).post(`/api/rh/echeances/essai/${essai.id}`).set(as(rh)).send({ decision: 'prolonge', nouvelleFin: dans(35) })).status, 200);
  assert.equal((await f.run(() => Employee.findByPk(essai.id))).periodeEssaiFin, dans(35));
  assert.equal((await request(app).post(`/api/rh/echeances/essai/${essai.id}`).set(as(rh)).send({ decision: 'confirme' })).status, 200);
  const e = await f.run(() => Employee.findByPk(essai.id));
  assert.equal(e.periodeEssaiFin, null);
  assert.equal(e.dossier.essai.confirmeLe, aujourdhui());
  assert.equal((await request(app).post(`/api/rh/echeances/essai/${essai.id}`).set(as(rh)).send({ decision: 'confirme' })).status, 400);
});

test('récapitulatif : texte, envoi au poste RH', async () => {
  const msg = texteRecap([
    { statut: 'depassee', libelle: 'Expiration de la CNI', joursRestants: -3, date: dans(-3), agent: { nom: 'TCHOUA', prenom: 'Alain', service: 'Urgences' } },
    { statut: 'a_venir', libelle: 'Visite médicale', joursRestants: 50, date: dans(50), agent: { nom: 'X', prenom: 'Y' } },
  ], 30);
  assert.match(msg.titre, /1 dépassée/);
  assert.match(msg.corps, /dépassée de 3 j/);
  assert.doesNotMatch(msg.corps, /Visite médicale/);
  assert.equal(texteRecap([], 30), null);

  const r = await request(app).post('/api/rh/echeances/recap').set(as(rh));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.destinataires, 1);
});

test('réglages : bornés, appliqués (visite tous les 6 mois)', async () => {
  assert.equal((await request(app).put('/api/rh/echeances/regles').set(as(rh)).send({ visiteMois: 0, ageRetraite: 60, alerteJours: 30 })).status, 400);
  assert.equal((await request(app).put('/api/rh/echeances/regles').set(as(rh)).send({ visiteMois: 6, ageRetraite: 60, alerteJours: 30, recapHebdo: true })).status, 200);
  const r = await request(app).get('/api/rh/echeances?horizon=60').set(as(rh));
  const v = r.body.echeances.find((x) => x.employeeId === cdd.id && x.type === 'visite');
  assert.equal(v.statut, 'depassee', 'visite il y a ~11 mois, périodicité 6 mois');
});
