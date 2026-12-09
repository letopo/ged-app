// Contrôle Sage : calculs et contrôles de saisie (sans connexion à Sage)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPTES_CCG, CATEGORIES, normAnnee, normComptes, toCompta, groupFactures, adapterComptes, codesDeRubrique, isRubrique, SUGGESTIONS, accepteParBL, toPiece, fetchPieces, EXPORT_MAX, PAGE_SIZE } from '../../src/utils/sageControle.js';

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

test('un BL par ligne : seulement pour les factures de vente, montant du BL et ligne « sans BL »', () => {
  assert.equal(accepteParBL('vente', 'facture'), true);
  for (const [sens, nature] of [['vente', 'bl'], ['achat', 'facture'], ['achat', 'commande']]) assert.equal(accepteParBL(sens, nature), false);
  const base = { DO_Type: 7, DO_Piece: 'FA0001 ', DO_Date: new Date('2026-11-30'), DO_Ref: 'PEDIATRIE', DO_Tiers: 'P001', nomTiers: 'Employé', CT_NumPayeur: 'ph17500', nomPayeur: 'Personnel' };
  const bl = toPiece({ ...base, pieceBL: 'BL0042 ', dateBL: new Date('2026-11-12'), montant: 1500 });
  assert.deepEqual([bl.piece, bl.pieceBL, bl.dateBL, bl.montant, bl.comptabilisee, bl.payeur.code], ['FA0001', 'BL0042', '2026-11-12', 1500, true, 'PH17500']);
  const sansBL = toPiece({ ...base, pieceBL: '', dateBL: new Date('1753-01-01'), montant: 200 });
  assert.equal(sansBL.pieceBL, null);
  assert.equal(sansBL.dateBL, null);
  // Liste par facture : montant de l'en-tête, pas de champs BL
  const fa = toPiece({ ...base, DO_TotalTTC: 1700 });
  assert.equal(fa.montant, 1700);
  assert.equal('pieceBL' in fa, false);
});

// Faux pool Sage : garde la requête SQL et renvoie les lignes données
const fauxPool = (lignes) => {
  const vu = {};
  const req = { input: () => req, query: async (q) => { vu.sql = q; return { recordset: lignes }; } };
  return { vu, pool: { request: () => req } };
};
const ligne = (i) => ({ DO_Type: 7, DO_Piece: `FA${i}`, DO_Date: new Date('2026-11-30'), DO_Tiers: 'P1', CT_NumPayeur: 'PH17500', pieceBL: `BL${i}`, dateBL: new Date('2026-11-12'), montant: 100 });
const params = { sens: 'vente', nature: 'facture', codes: ['PH17500'], from: '2026-01-01', to: '2026-12-31', parBL: true };

test('export complet : toutes les lignes sans pagination, total calculé', async () => {
  const { vu, pool } = fauxPool(Array.from({ length: PAGE_SIZE * 3 }, (_, i) => ligne(i)));
  const r = await fetchPieces(pool, { ...params, tout: true });
  assert.equal(r.pieces.length, PAGE_SIZE * 3);
  assert.equal(r.total, PAGE_SIZE * 3);
  assert.equal(r.montant, PAGE_SIZE * 3 * 100);
  assert.equal(r.parBL, true);
  assert.doesNotMatch(vu.sql, /OFFSET|OVER \(\)/);
  assert.match(vu.sql, /TOP \(@max\)/);
});

test('export complet : au-delà du plafond, rien n’est renvoyé', async () => {
  const { pool } = fauxPool(Array.from({ length: EXPORT_MAX + 1 }, () => ligne(1)));
  const r = await fetchPieces(pool, { ...params, tout: true });
  assert.equal(r.trop, true);
  assert.equal(r.pieces.length, 0);
});

test('liste à l’écran : toujours paginée', async () => {
  const { vu, pool } = fauxPool([{ ...ligne(1), total: 250, somme: 25000 }]);
  const r = await fetchPieces(pool, params);
  assert.match(vu.sql, /OFFSET @skip ROWS FETCH NEXT @take ROWS ONLY/);
  assert.equal(r.total, 250);
});
