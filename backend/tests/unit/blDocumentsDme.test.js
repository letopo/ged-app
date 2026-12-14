// Documents signés du DME associés aux BL PHP (affichage par BL, annexe de la liasse)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { categorieBl, documentDuBl, repartir } from '../../src/utils/blDocumentsDme.js';
import { buildFacturePhpPdf } from '../../src/utils/facturePhpPdfBuilder.js';
import { buildOrdonnancePdf } from '../../src/utils/dmeDocumentsPdf.js';

const ord = (id, date) => ({ type: 'ordonnance', dmeId: id, sousType: 'NORMALE', date: `${date} 10:00:00` });
const bul = (id, date, sousType = 'laboratoire') => ({ type: 'bulletin', dmeId: id, sousType, date: `${date} 09:00:00` });

test('catégorie du BL d\'après le service Sage', () => {
  for (const s of ['PHCIE', 'PHARMA', 'PHARMA SAU', 'PHARMA XGIE']) assert.equal(categorieBl(s), 'pharmacie');
  assert.equal(categorieBl('LABO'), 'laboratoire');
  assert.equal(categorieBl('RAD'), 'imagerie');
  for (const s of ['MED EXT', 'SAU', 'PED', 'OPHTA', 'CHIR EXT', 'G/O', '', null]) assert.equal(categorieBl(s), null);
});

test('fenêtre de dates : ordonnance J-2 à J, bulletin J-3 à J, du bon type', () => {
  const pharma = { piece: 'BL1', date: '2026-12-10', service: 'PHCIE' };
  assert.equal(documentDuBl(pharma, ord(1, '2026-12-10')), true);
  assert.equal(documentDuBl(pharma, ord(1, '2026-12-08')), true);
  assert.equal(documentDuBl(pharma, ord(1, '2026-12-07')), false);
  assert.equal(documentDuBl(pharma, ord(1, '2026-12-11')), false);
  assert.equal(documentDuBl(pharma, bul(2, '2026-12-10')), false);
  const labo = { piece: 'BL2', date: '2026-12-10', service: 'LABO' };
  assert.equal(documentDuBl(labo, bul(2, '2026-12-07')), true);
  assert.equal(documentDuBl(labo, bul(2, '2026-12-10', 'imagerie')), false);
  assert.equal(documentDuBl({ piece: 'BL3', date: '2026-12-10', service: 'RAD' }, bul(3, '2026-12-09', 'imagerie')), true);
  assert.equal(documentDuBl({ piece: 'BL4', date: '2026-12-10', service: 'MED EXT' }, ord(1, '2026-12-10')), false);
});

test('répartition : un document peut aller avec deux BL, les autres sont écartés', () => {
  const bls = [{ piece: 'A', date: '2026-12-10', service: 'PHCIE' }, { piece: 'B', date: '2026-12-11', service: 'PHARMA' }, { piece: 'C', date: '2026-12-11', service: 'LABO' }];
  const docs = [ord(1, '2026-12-10'), ord(2, '2026-12-01'), bul(3, '2026-12-11')];
  const { parBl, retenus } = repartir(bls, docs);
  assert.deepEqual(parBl, { A: ['ordonnance:1'], B: ['ordonnance:1'], C: ['bulletin:3'] });
  assert.deepEqual(retenus.map((d) => d.dmeId), [1, 3]);
});

test('liasse : les documents du DME viennent après les bordereaux, la page de signature ne bouge pas', async () => {
  const facture = {
    piece: 'FA0001', comptabilisee: false, dateFacture: '2026-12-11', totalHT: 1000, totalTTC: 1000, acompte: 0, netAPayer: 1000,
    patient: { compteTiers: '4170000TEST', nom: 'PATIENT TEST', type: 'Employé PHP' },
    lignes: [{ dateBl: '2026-12-10', pieceBl: 'BL1', service: 'PHCIE', designation: 'Paracétamol', quantite: 1, prixUnitaire: 1000, montantHT: 1000, montantTTC: 1000 }],
    bl: [{ piece: 'BL1', date: '2026-12-10', service: 'PHCIE', lignes: [{ designation: 'Paracétamol', quantite: 1, prixUnitaire: 1000, montantHT: 1000, montantTTC: 1000 }], total: 1000 }],
  };
  const sans = await buildFacturePhpPdf(facture);
  const doc = await buildOrdonnancePdf({ numero: 1, dateCreation: '2026-12-10 10:00:00', signeLe: '2026-12-10 10:01:00', typeOrdonnance: 'NORMALE',
    patient: { nom: 'PATIENT', prenom: 'Test' }, lignes: [{ nom: 'Paracétamol', quantite: 1, unite: 'boîte(s)' }], medecin: { nom: 'Médecin Test' } });
  const avec = await buildFacturePhpPdf(facture, { annexeDme: { documents: [{ titre: 'Ordonnance N° 000001 · 1 produit', date: '2026-12-10 10:00:00', bls: ['BL1'], buffer: doc }] } });
  assert.equal(avec.signaturePage, sans.signaturePage);
  assert.equal(avec.pageCount, sans.pageCount + 2); // page de sommaire + ordonnance
  assert.equal((await PDFDocument.load(avec.buffer)).getPageCount(), avec.pageCount);
  const vide = await buildFacturePhpPdf(facture, { annexeDme: { documents: [] } });
  assert.equal(vide.pageCount, sans.pageCount);
});
