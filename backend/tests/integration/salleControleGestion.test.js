// Salle de contrôle, étape 3 : personnel et caisse. Mêmes nombres que les pages
// concernées, exacts dans le passé, limités à l'établissement, sans aucun nom.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { default: sequelize } = await import('../../src/config/database.js');
const { Employee } = await import('../../src/models/index.js');
const { BrouillardMois, BrouillardLigne, CaisseFolio } = await import('../../src/models/BrouillardCaisse.js');
const { calculer } = await import('../../src/utils/brouillardCaisse.js');
const { construirePeriodes } = await import('../../src/utils/salleControle.js');
const { calculerCaisse, calculerPersonnel } = await import('../../src/utils/salleControleGestion.js');
const { createTenant, makeFactory } = await import('../helpers/fixtures.js');

const maintenant = new Date('2026-12-15T12:00:00Z'); // un mardi
const periodes = construirePeriodes('2026-10-05T09:00:00Z', maintenant); // octobre, novembre, 30 jours
let f, rh, caisse, moisNov, lignesNov, serviceA;
const dansJours = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

before(async () => {
  f = makeFactory(await createTenant());
  const autre = makeFactory(await createTenant());
  const auteur = await f.user();
  serviceA = await f.service();
  const ailleurs = await autre.service();
  const agent = (fab, service, lastName, firstName, attrs = {}) => fab.run(() => Employee.create({
    firstName, lastName, birthDate: '2026-10-01', birthPlace: 'Douala', gender: 'F', matricule: `${fab.tenant.id.slice(0, 8)}-${lastName}`, maritalStatus: 'Célibataire', serviceId: service.id, ...attrs,
  }));
  const a = await agent(f, serviceA, 'NOMSECRET', 'Alice', { contratType: 'CDD', contratFin: dansJours(-10), cniExpiration: dansJours(5) });
  const b = await agent(f, serviceA, 'DISCRETE', 'Berthe', { cniExpiration: dansJours(20) });
  const parti = await agent(f, serviceA, 'PARTIE', 'Carole', { isActive: false });
  await agent(autre, ailleurs, 'AILLEURS', 'Diane');
  const absence = (e, du, au) => sequelize.query(
    `INSERT INTO employee_absences (id, tenant_id, employee_id, type, date_debut, date_fin, jours, decompte, note, created_at, updated_at)
     VALUES (gen_random_uuid(), :t, :e, 'maladie', :du, :au, 1, false, 'motifsecret', NOW(), NOW())`, { replacements: { t: f.tenant.id, e: e.id, du, au } });
  await absence(a, '2026-10-28', '2026-11-03'); // à cheval sur deux mois
  await absence(a, '2026-11-10', '2026-11-11'); // deux absences, une seule personne
  await absence(b, '2026-12-14', '2026-12-18'); // absente aujourd'hui
  await absence(parti, '2026-11-10', '2026-11-11');
  const permission = (nom, status) => f.document(auteur, { category: 'Demande de permission', status, metadata: { noms_prenoms: nom, date_debut: '2026-11-20', date_fin: '2026-11-20' } });
  await permission('DISCRETE Berthe', 'approved');
  await permission('STAGIAIRE Inconnue', 'approved');
  await permission('NOMSECRET Alice', 'pending_validation'); // pas encore accordée

  await f.run(async () => {
    const mois = (m, soldeOuverture, statut = 'ouvert', soldeOuvertureOm = 0) => BrouillardMois.create({ annee: 2026, mois: m, soldeOuverture, soldeOuvertureOm, statut, tenantId: f.tenant.id });
    const ligne = (m, date, type, montant, journal = 'caisse') => BrouillardLigne.create({ moisId: m.id, date, type, montant, journal, libelle: 'libellesecret', tenantId: f.tenant.id });
    const oct = await mois(10, 1000, 'cloture');
    await ligne(oct, '2026-10-06', 'recette', 500);
    moisNov = await mois(11, 1500, 'ouvert', 40);
    await ligne(moisNov, '2026-11-03', 'recette', 900);
    await ligne(moisNov, '2026-11-20', 'depense', 2000);
    await ligne(moisNov, '2026-11-20', 'recette', 300, 'om');
    lignesNov = (await BrouillardLigne.findAll({ where: { moisId: moisNov.id, journal: 'caisse' } })).map((l) => l.toJSON());
    const folio = (date, attrs) => CaisseFolio.create({ date, tenantId: f.tenant.id, ...attrs });
    await folio('2026-10-30', { statut: 'envoye', envoyeAt: new Date('2026-10-30T16:00:00Z'), rubriques: [{ libelle: 'CAUTION', montant: 700 }, { libelle: 'PASS', montant: -100 }] });
    await folio('2026-12-10', { statut: 'ouvert', rubriques: [{ libelle: 'LABO', montant: 50 }] });
    // Tout novembre et décembre envoyés, sauf les 10 et 14 décembre ; le 11 part trop tard (le 16)
    for (let d = new Date('2026-11-02T00:00:00Z'); d < new Date('2026-12-14T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
      const date = d.toISOString().slice(0, 10);
      if (date !== '2026-12-10') await folio(date, { statut: 'envoye', envoyeAt: new Date(date === '2026-12-11' ? '2026-12-16T09:00:00Z' : `${date}T16:00:00Z`) });
    }
  });
  await autre.run(async () => {
    const m = await BrouillardMois.create({ annee: 2026, mois: 11, soldeOuverture: 9999, tenantId: autre.tenant.id });
    await BrouillardLigne.create({ moisId: m.id, date: '2026-11-03', type: 'recette', montant: 777, libelle: 'x', tenantId: autre.tenant.id });
  });
  [rh, caisse] = await f.run(() => Promise.all([calculerPersonnel(f.tenant.id, periodes), calculerCaisse(f.tenant.id, periodes)]));
});
after(async () => { await sequelize.close(); });

test('effectif : agents en poste de l’établissement seulement', () => {
  assert.deepEqual(rh.services.map((s) => [s.service, s.total]), [[serviceA.name, 2]]);
});

test('absences : une personne compte une fois par période, demandes non signées exclues', () => {
  assert.deepEqual(rh.absences.map(({ i, absents, jour }) => [i, absents, jour]), [[0, 1, 1], [1, 2, 0], [2, 1, 1]]);
  assert.deepEqual(rh.sansFiche, [0, 1, 1]);
});

test('échéances : chaque agent à sa plus pressante', () => {
  const [s] = rh.services;
  assert.deepEqual([s.depassees, s.proches, s.sansVisite], [1, 1, 2]);
  assert.deepEqual(s.types, { contrat: { depassees: 1, proches: 0 }, cni: { depassees: 0, proches: 2 } });
});

test('caisse : mêmes totaux et même solde que le Brouillard de caisse', () => {
  const t = calculer(moisNov, lignesNov).totaux, nov = caisse[1];
  assert.deepEqual([nov.recettes, nov.depenses, nov.solde], [t.recettes, t.depenses, t.soldeFinal]);
  assert.deepEqual([nov.solde, nov.om, nov.soldeOm, nov.soldeAu], [400, 300, 340, '2026-11-30']);
  assert.deepEqual([caisse[0].recettes, caisse[0].solde], [500, 1500]);
  // 30 derniers jours (15 novembre au 15 décembre) : lignes de la période, solde du dernier mois tenu
  assert.deepEqual([caisse[2].recettes, caisse[2].depenses, caisse[2].solde, caisse[2].soldeAu], [0, 2000, 400, '2026-11-30']);
});

test('caisse : rubriques des folios et journées sans folio envoyé', () => {
  assert.deepEqual(caisse[0].rubriques, [{ libelle: 'CAUTION', montant: 700 }, { libelle: 'PASS', montant: -100 }]);
  assert.deepEqual([caisse[0].manquants, caisse[1].manquants], [0, 0]);
  assert.equal(caisse[2].manquants, 3); // 10, 11 (parti après) et 14 décembre
  assert.equal(caisse[2].folios, 1);
});

test('confidentialité : ni nom, ni motif, ni libellé de caisse', () => {
  const texte = JSON.stringify([rh, caisse]).toLowerCase();
  for (const mot of ['nomsecret', 'discrete', 'alice', 'berthe', 'inconnue', 'motifsecret', 'maladie', 'libellesecret', 'ailleurs']) assert.ok(!texte.includes(mot), mot);
});
