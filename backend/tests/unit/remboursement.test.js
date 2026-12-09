// Remboursements patients : calculs et PDF (sans connexion à Sage)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montantARembourser, dejaVerse, normRecherche, normPiece, isPiece, toFactureNegative } from '../../src/utils/sageRemboursement.js';
import { buildRemboursementPdf, remboursementTitre } from '../../src/utils/remboursementPdf.js';

test('montant à rembourser : opposé du net à payer négatif, 0 sinon', () => {
  assert.equal(montantARembourser(-485), 485);
  assert.equal(montantARembourser(-1234.6), 1235);
  for (const v of [0, 150, null, undefined, 'abc']) assert.equal(montantARembourser(v), 0);
});

test('déjà versé = total − net à payer (le champ « réglé » de Sage est vide)', () => {
  assert.equal(dejaVerse(24515, -485), 25000);
  assert.equal(dejaVerse(10000, 10000), 0);
});

test('recherche et numéro de facture nettoyés', () => {
  assert.equal(normRecherche('  NGUEMA   Paul '), 'NGUEMA Paul');
  assert.equal(normRecherche('a'), '');
  assert.equal(normPiece(' fa 0000 0327165 '), 'FA00000327165');
  assert.ok(isPiece('FA00000327165'));
  for (const v of ["FA1' OR 1=1", 'FA', 'X'.repeat(14)]) assert.ok(!isPiece(v), v);
});

test('facture négative lue dans Sage : montant, déjà versé, caisse Sage', () => {
  const f = toFactureNegative({ DO_Piece: 'FA0001 ', DO_Type: 7, DO_Date: new Date('2026-12-09'), DO_Ref: 'PHARMA', DO_Tiers: '4178 ', nomPatient: 'Patient', DO_TotalTTC: 24515, DO_NetAPayer: -485, CT_NumPayeur: '4178', caisseMois: new Date('2026-12-01'), caisseJour: 11, caissePiece: '2001' });
  assert.deepEqual([f.piece, f.montant, f.avance, f.comptabilisee, f.payeur, f.caisseSage], ['FA0001', 485, 25000, true, null, { date: '2026-12-11', piece: '2001' }]);
  const sansCaisse = toFactureNegative({ DO_Piece: 'FA2', DO_Type: 6, DO_TotalTTC: 0, DO_NetAPayer: -1000, DO_Tiers: 'P1', CT_NumPayeur: '4112150', nomPayeur: 'Assurance' });
  assert.equal(sansCaisse.caisseSage, null);
  assert.deepEqual(sansCaisse.payeur, { code: '4112150', nom: 'Assurance' });
});

test('PDF de la demande : produit, plusieurs pages si la facture est longue', async () => {
  const f = { piece: 'FA0001', dateFacture: '2026-12-09', reference: 'PHARMA', totalTTC: 24515, netAPayer: -485, patient: { nom: 'Patient Test', compteTiers: '4178' },
    lignes: Array.from({ length: 80 }, (_, i) => ({ dateBl: '2026-12-07', designation: `Article ${i}`, quantite: 1, prixUnitaire: 100, montantTTC: 100 })) };
  const { buffer, pageCount } = await buildRemboursementPdf(f, { montant: 485, beneficiaire: 'Parent', demandeur: 'Secrétaire' });
  assert.equal(buffer.subarray(0, 4).toString(), '%PDF');
  assert.equal(pageCount, 2);
  assert.match(remboursementTitre(f, 485), /Patient Test · 485 FCFA \(FA0001\)/);
});
