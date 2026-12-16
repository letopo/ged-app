// Folio de caisse journalier : rubriques Sage, OM, versement net, reprise dans le brouillard, PDF
// (montants du folio papier du 10/12/2026 ; comptes patients et libellés fictifs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { classerReglements, calculerFolio, lignesBrouillardDuFolio, rubriqueDe, rubriquesEnAttente } from '../../src/utils/caisseFolio.js';
import { buildFolioPdf } from '../../src/utils/caisseFolioPdf.js';
import { rapprocherRecettesSage } from '../../src/utils/brouillardCaisse.js';

const R = (journal, payeur, libelle, montant, impute = 0, intitule = '') => ({ journal, payeur, libelle, montant, impute, intitule });

// Règlements Sage du 10/12 regroupés (mêmes totaux par rubrique que le folio papier)
const REGLEMENTS = [
  R('CAI1', '4199992', 'RE F PATIENT A', 20000),
  R('CAI1', '4199994', 'RE F PATIENT B', 224000),
  R('CAI1', '4199996', 'RE F PHARMA', 77007),
  R('CAI1', '4199998', 'RE F LABO', 432680),
  R('CAI1', '4199999', 'RE F PATIENT C', 321950),
  R('CAI1', '4711999', 'RECU PATIENT D', 1000), R('CAI1', '4711999', 'RECU PATIENT E', -3000),
  R('CAI1', '417800000000001', 'Acompte 417800000000001', 600000, 1),
  R('CAI1', '417800000000002', 'Acompte 417800000000002', 18009, 0),
  R('CAI1', '417800000000003', 'RAP', 900000),
  R('CAI1', '417800000000004', 'AV RAP', 50000), R('CAI1', '417800000000005', 'AV/RAP', 41889),
  R('OM', '417800000000006', 'RAP', 81380), R('OM', '417800000000007', 'RAP', 10710),
];

test('rubriques : classement des règlements Sage', () => {
  assert.equal(rubriqueDe(R('CAI1', '41999911', 'RE F X', 1, 0, 'CLIENT COMPTANT NEUROLOGIE')).libelle, 'NEUROLOGIE');
  assert.equal(rubriqueDe(R('CAI1', '417800000000009', 'AVRAP', 1)).libelle, 'RESTE A PAYER');
  assert.equal(rubriqueDe(R('CAI1', '417800000000009', 'RE F RAPHAEL', 1)).libelle, 'AUTRES');
  const c = classerReglements(REGLEMENTS);
  assert.deepEqual(c.rubriques.map((r) => [r.libelle, r.montant]), [
    ['GASTRO', 20000], ['CARDIO', 224000], ['PHARMA', 77007], ['LABO', 432680], ['CLIENT COMPTANT', 321950],
    ['CAUTION', 618009], ['RESTE A PAYER', 1083979], ['PASS', -2000],
  ]);
  assert.deepEqual(c.om, { caution: 92090, clients: 0 });
  assert.equal(c.total, 2775625);
  assert.equal(c.autres, 0);
});

test('folio du 10/12 : totaux cumulés, OM et versement net comme sur le papier', () => {
  const c = classerReglements(REGLEMENTS);
  const f = { rubriques: c.rubriques, omCaution: c.om.caution, omClients: c.om.clients };
  const dep = [75950, 55000, 50000, 50000, 45000, 42000, 35000, 30600, 30000, 28500, 26700, 15000, 15000, 10500, 10500, 65950];
  const lignes = [
    { type: 'recette', libelle: 'AGENT (retour/achat)', montant: 3000, ordre: 1 },
    ...dep.map((montant, i) => ({ type: 'depense', libelle: `BENEFICIAIRE ${i + 1} (mission)`, montant, ordre: i + 2 })),
  ];
  const calc = calculerFolio(f, lignes);
  assert.equal(calc.totaux.recettes, 2778625);
  assert.equal(calc.totaux.depenses, 585700);
  assert.equal(calc.totaux.solde, 2192925);
  assert.equal(calc.totaux.om, 92090);
  assert.equal(calc.totaux.versementRecettes, 2686535);
  assert.equal(calc.totaux.versementNet, 2100835);
  assert.equal(calc.lignes.at(-1).solde, 2192925);
  // Brouillard de la comptable : « Recette du 10 » = espèces CAI1 (rubriques − OM), puis les opérations
  const b = lignesBrouillardDuFolio('2026-12-10', calc);
  assert.deepEqual(b[0], { type: 'recette', libelle: 'Recette du 10', montant: 2683535, ordre: 0, documentId: null, piece: null });
  assert.equal(b.length, 1 + 1 + dep.length);
  assert.equal(b.filter((l) => l.type === 'depense').reduce((s, l) => s + l.montant, 0), 585700);
});

test('folio : PHARMA / LABO à 1 FCFA dans Sage = total du jour pas encore saisi', () => {
  const c = classerReglements([R('CAI1', '4199996', 'RE F PHARMA', 1), R('CAI1', '4199998', 'RE F LABO', 1), R('CAI1', '4199999', 'RE F PATIENT', 5000)]);
  assert.deepEqual(rubriquesEnAttente(c.rubriques), ['PHARMA', 'LABO']);
  assert.equal(calculerFolio({ rubriques: c.rubriques }, []).lignes.find((l) => l.libelle === 'LABO').attente, 1);
  const ok = classerReglements(REGLEMENTS);
  assert.deepEqual(rubriquesEnAttente(ok.rubriques), []);
});

test('folio : un versement déjà fait (pharmacie au DG) se déduit du versement net, pas de la recette', () => {
  const f = { rubriques: [{ code: 'PHARMA', libelle: 'PHARMA', montant: 300000 }], omCaution: 0, omClients: 10000,
    versements: [{ libelle: 'Versement pharmacie au DG', montant: 250000 }, { libelle: 'vide', montant: 0 }] };
  const calc = calculerFolio(f, [{ type: 'depense', libelle: 'PC', montant: 5000 }]);
  assert.equal(calc.totaux.autresVersements, 250000);
  assert.deepEqual(calc.totaux.versements, [{ libelle: 'Versement pharmacie au DG', montant: 250000 }]);
  assert.equal(calc.totaux.versementRecettes, 40000);
  assert.equal(calc.totaux.versementNet, 35000);
  assert.equal(calc.totaux.recetteCaisse, 290000);
});

test('brouillard : un jour repris d’un folio signé n’est plus lu dans la compta Sage', () => {
  const existantes = [
    { id: 's1', date: '2026-12-10', type: 'recette', origine: 'sage', montant: 100, libelle: 'Recette du 10' },
    { id: 'f1', date: '2026-12-10', type: 'recette', origine: 'folio', montant: 2683535, libelle: 'Recette du 10' },
  ];
  const r = rapprocherRecettesSage(existantes, new Map([['2026-12-10', { total: 999 }], ['2026-12-11', { total: 500 }]]));
  assert.deepEqual(r.aSupprimer, ['s1']);
  assert.deepEqual(r.aCreer.map((x) => x.date), ['2026-12-11']);
  assert.equal(r.aModifier.length, 0);
});

test('PDF du folio : une page paysage, cadre de signature du DG', async () => {
  const c = classerReglements(REGLEMENTS);
  const calc = calculerFolio({ rubriques: c.rubriques, omCaution: 92090, omClients: 0 }, [{ type: 'depense', libelle: 'BENEFICIAIRE (mission)', montant: 5000, ordre: 1 }]);
  const out = await buildFolioPdf({ date: '2026-12-10', caissierNom: 'Caisse', statut: 'ouvert' }, calc);
  const doc = await PDFDocument.load(out.buffer);
  assert.equal(doc.getPageCount(), 1);
  assert.ok(doc.getPage(0).getWidth() > doc.getPage(0).getHeight());
  assert.equal(out.signatureZones.length, 1);
  assert.equal(out.signaturePage, 0);
  // Beaucoup de dépenses : plusieurs pages, signature sur la dernière
  const long = calculerFolio({ rubriques: c.rubriques }, Array.from({ length: 60 }, (_, i) => ({ type: 'depense', libelle: `D${i}`, montant: 100, ordre: i })));
  const out2 = await buildFolioPdf({ date: '2026-12-10', statut: 'ouvert' }, long);
  assert.ok(out2.pageCount > 1);
  assert.equal(out2.signaturePage, out2.pageCount - 1);
});
