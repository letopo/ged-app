// Contrôle Sage : calculs et contrôles de saisie (sans connexion à Sage)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPTES_CCG, CATEGORIES, normAnnee, normComptes, toCompta, groupFactures, adapterComptes, codesDeRubrique, isRubrique, SUGGESTIONS } from '../../src/utils/sageControle.js';

test('liste de la CCG : codes payeurs uniques, collectifs remplacés par leur payeur', () => {
  const codes = COMPTES_CCG.map((c) => c.code);
  assert.equal(new Set(codes).size, COMPTES_CCG.length);
  for (const c of ['4112150', 'PH17500', 'PH15000']) assert.ok(codes.includes(c), c);
  for (const c of ['4121100', '4217500', '4215000']) assert.ok(!codes.includes(c), c);
  assert.ok(COMPTES_CCG.every((c) => CATEGORIES.includes(c.categorie)));
});

test('année ramenée entre 2022 et l’année en cours', () => {
  assert.equal(normAnnee('2024', 2026), 2024);
  for (const v of ['2021', '2027', 'abc', undefined, '2024.5']) assert.equal(normAnnee(v, 2026), 2026);
});

test('comptes saisis : nettoyés, sans doublon, refusés si invalides', () => {
  assert.deepEqual(normComptes([{ code: ' ph17500 ', categorie: 'hsjm.frais.famille' }, { code: 'PH17500', categorie: 'hsjm.frais.personnel' }]), [{ code: 'PH17500', categorie: 'hsjm.frais.personnel' }]);
  assert.throws(() => normComptes([{ code: "1' OR 1=1", categorie: 'assurance' }]), /invalide/);
  assert.throws(() => normComptes([{ code: '4112800', categorie: 'autre' }]), /invalide/);
  assert.throws(() => normComptes('x'), /invalide/);
});

test('compta : solde = report + facturé − règlements + OD, dans le sens du client ou du fournisseur', () => {
  // Montants Sage en débit − crédit
  const client = toCompta({ report: 100, facture: 500, tresorerie: -350, od: -20, solde: 230 }, 1);
  assert.equal(client.reglements, 350);
  assert.equal(client.report + client.facture - client.reglements + client.od, client.solde);
  const fourn = toCompta({ report: -100, facture: -500, tresorerie: 350, od: -80, solde: -330 }, -1);
  assert.deepEqual([fourn.report, fourn.facture, fourn.reglements, fourn.od, fourn.solde], [100, 500, 350, 80, 330]);
  assert.equal(fourn.report + fourn.facture - fourn.reglements + fourn.od, fourn.solde);
  assert.equal(toCompta(null, -1).solde, 0);
});

test('factures par mois : année précédente à part, non comptabilisées comptées', () => {
  const r = groupFactures([
    { code: '4112800 ', annee: 2026, mois: 1, compta: 1, nb: 2, ttc: 100 },
    { code: '4112800', annee: 2026, mois: 11, compta: 0, nb: 1, ttc: 40 },
    { code: '4112800', annee: 2025, mois: 1, compta: 1, nb: 9, ttc: 70 },
  ], 2026)['4112800'];
  assert.deepEqual([r.nb, r.montant, r.nonCompta.nb, r.nonCompta.montant], [3, 140, 1, 40]);
  assert.deepEqual([r.mois[0], r.mois[10], r.moisPrec[0]], [100, 40, 70]);
});

test('arborescence : un groupe contient ses sous-rubriques, « tout » exclut les payants comptant', () => {
  assert.deepEqual(codesDeRubrique(COMPTES_CCG, 'php').sort(), ['4122000', '4123000', '4124000', '4125000', '4127000', '4128000']);
  assert.deepEqual(codesDeRubrique(COMPTES_CCG, 'hsjm').sort(), ['4126000', 'PH15000', 'PH17500']);
  assert.deepEqual(codesDeRubrique(COMPTES_CCG, 'hsjm.frais').sort(), ['PH15000', 'PH17500']);
  for (const c of ['4129100', '4119359', '4112700', '4119374']) assert.ok(codesDeRubrique(COMPTES_CCG, 'assurance').includes(c), c);
  const tout = codesDeRubrique(COMPTES_CCG, 'tout');
  assert.equal(tout.length + codesDeRubrique(COMPTES_CCG, 'comptant').length, COMPTES_CCG.length);
  assert.ok(!tout.includes('4199999'));
});

test('rubriques : groupes et sous-groupes acceptés, le reste refusé', () => {
  for (const r of ['tout', 'php', 'hsjm.frais', 'hsjm.frais.famille', 'assurance']) assert.ok(isRubrique(r), r);
  for (const r of ['', 'ph', 'hsjm.', 'visite', '__proto__']) assert.ok(!isRubrique(r), r);
});

test('liste enregistrée avec les anciennes catégories : chaque compte retrouve une rubrique', () => {
  assert.deepEqual(adapterComptes([
    { code: '4128000', categorie: 'entreprise' }, { code: '4126000', categorie: 'visite' }, { code: 'PH15000', categorie: 'personnel' },
    { code: '4111800', categorie: 'php' }, { code: '9999999', categorie: 'visite' }, { code: '4127000', categorie: 'php.mutuelle' },
  ]).map((c) => c.categorie), ['entreprise', 'hsjm.visite', 'hsjm.frais.famille', 'php.mutuelle', 'php.visite', 'php.mutuelle']);
  assert.ok(Object.values(SUGGESTIONS).every((k) => CATEGORIES.includes(k)));
  assert.ok(Object.keys(SUGGESTIONS).every((code) => !COMPTES_CCG.some((c) => c.code === code)));
});
