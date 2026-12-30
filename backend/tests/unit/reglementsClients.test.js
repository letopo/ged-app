// Liste des règlements clients du jour : ordre et totaux de Sage, PDF
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { grouperReglements, buildReglementsPdf, reglementsDuJour, reglementsTitre } from '../../src/utils/reglementsClients.js';
import { instantLocal } from '../../src/utils/caisseFolio.js';
import { feuilleValide, journalValide } from '../../src/utils/brouillardCaisse.js';

const R = (numero, payeur, montant, extra = {}) => ({ numero, payeur, nom: `Patient ${payeur}`, journal: 'CAI1', libelle: 'RAP', reference: '', mode: 'ESPECE', montant, saisi: '2026-12-29 10:00:00', ...extra });

test('groupe par payeur dans l’ordre des comptes, puis des règlements', () => {
  const g = grouperReglements([R(5, '4199999', 3000), R(2, '4711999', -1000), R(3, '4199999', 6000), R(4, '4178', 500, { journal: 'OM' }), R(9, '4178', 1)]);
  assert.deepEqual(g.groupes.map((x) => [x.payeur, x.total]), [['4178', 501], ['4199999', 9000], ['4711999', -1000]]);
  assert.deepEqual(g.groupes[1].lignes.map((l) => l.montant), [6000, 3000]);
  assert.equal(g.total, 8501); assert.equal(g.n, 5); assert.equal(g.attente, 1);
  assert.deepEqual(g.parJournal, [{ journal: 'CAI1', montant: 8001 }, { journal: 'OM', montant: 500 }]);
});

test('les règlements saisis après l’arrêt restent dans la liste et sont signalés', async () => {
  const lignes = [R(1, '41', 100), R(2, '42', 200, { saisi: '2026-12-29 17:37:00' })];
  const requete = { input() { return requete; }, query: async () => ({ recordset: lignes }) };
  const out = await reglementsDuJour({ request: () => requete }, '2026-12-29', { arret: instantLocal('2026-12-29', '16:21') });
  assert.equal(out.reglements.length, 2);
  assert.deepEqual(out.apres.map((x) => x.numero), [2]);
});

test('PDF : une à plusieurs pages, visa sur la dernière page, toujours dans la page', async () => {
  for (const n of [1, 18, 19, 20, 21, 22, 23, 24, 25, 40, 41, 42, 43, 44, 45, 46, 47, 48, 180]) {
    const g = grouperReglements(Array.from({ length: n }, (_, i) => R(i, '4199999', 1000, { libelle: 'Acompte 418999997946 BL00000824746 très long' })));
    const out = await buildReglementsPdf('2026-12-29', g, { etabliPar: 'Agent Test' });
    const pdf = await PDFDocument.load(out.buffer);
    assert.equal(out.signaturePage, pdf.getPageCount() - 1, `${n} règlements`);
    const [z] = out.signatureZones;
    assert.ok(z.y > 100 && z.x > 0 && z.x + z.width < 595, `zone de ${n} règlements : ${z.y}`);
  }
});

test('« regl » est une feuille du jour, pas un journal où l’on saisit des lignes', () => {
  assert.equal(feuilleValide('regl'), 'regl');
  assert.equal(journalValide('regl'), null);
  assert.equal(reglementsTitre('2026-12-29'), 'Liste des règlements du 29/12/2026');
});
