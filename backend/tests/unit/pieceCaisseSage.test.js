// Suivi des pièces de caisse : numéros, lecture des champs et rapprochement GED ↔ Sage (sans connexion)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumero, formatNumero, anneeDouala } from '../../src/utils/documentNumero.js';
import {
  cleNumero, cleReference, montantPc, datePc, natureSortie, rapprocher, resume, motsNom, pieceSage,
} from '../../src/utils/pieceCaisseSage.js';

const sortie = (ecNo, date, montant, extra = {}) => ({
  ecNo, date, montant, piece: String(1900 + ecNo), refPiece: '', reference: '', libelle: '', contreparties: [], ...extra,
});
const pc = (id, numero, date, montant, extra = {}) => ({ id, numero, date, montant, beneficiaire: '', ...extra });

test('numéros GED : format, lecture, année de Douala', () => {
  assert.equal(formatNumero('PC', 2026, 7), 'PC-2026-007');
  assert.equal(formatNumero('PC', 2026, 1657), 'PC-2026-1657');
  assert.deepEqual(parseNumero(' pc-2026-1657 '), { prefix: 'PC', year: 2026, n: 1657 });
  assert.equal(parseNumero('PC_2026_1657'), null);
  assert.equal(anneeDouala(new Date('2026-12-31T23:30:00Z')), 2027);
  assert.equal(anneeDouala(new Date('2026-12-31T22:30:00Z')), 2026);
});

test('« N° de référence » Sage : n° GED reconnu sous plusieurs formes, un nom ignoré', () => {
  for (const ref of ['PC-2026-1657', 'pc 2026/1657', 'PC1657', '1657', 'P.C. 1657', 'PC-2026-01657']) {
    assert.equal(cleReference(ref, '2026-12-05'), '2026-1657', ref);
  }
  assert.equal(cleReference('PC-2025-12', '2026-01-03'), '2025-12');
  for (const ref of ['TANG CLOVIS', 'DG', '²', '', null]) assert.equal(cleReference(ref, '2026-12-05'), null, String(ref));
  assert.equal(cleNumero('PC-2026-007'), '2026-7');
  assert.equal(cleNumero('OM-2026-007'), null);
});

test('montant et date d’une pièce GED', () => {
  assert.equal(montantPc({ lines: [{ sorties: '31 200' }, { sorties: 5000, entrees: '1000' }, { sorties: '' }] }), 35200);
  assert.equal(montantPc({}), 0);
  assert.equal(datePc({ date: '8/12/2026' }), '2026-12-08');
  assert.equal(datePc({ date: '31/02/2026' }, '2026-03-01T10:00:00Z'), '2026-03-01');
  assert.equal(datePc({}, '2026-11-30T23:30:00Z'), '2026-12-01');
});

test('nature d’une sortie Sage selon ses contreparties', () => {
  assert.equal(natureSortie({ contreparties: [{ compte: '4121000' }] }), 'remboursement');
  assert.equal(natureSortie({ contreparties: [{ compte: '5850000' }] }), 'banque');
  assert.equal(natureSortie({ contreparties: [{ compte: '4211000' }] }), 'personnel');
  assert.equal(natureSortie({ contreparties: [{ compte: '6383400' }, { compte: '6468200' }] }), 'autre');
});

test('lien exact par le n° GED tapé dans Sage, écart de montant signalé', () => {
  const r = rapprocher(
    [pc('a', 'PC-2026-1657', '2026-12-08', 31200), pc('b', 'PC-2026-1656', '2026-12-08', 98000)],
    [sortie(1, '2026-12-09', 31200, { reference: 'PC-2026-1657' }), sortie(2, '2026-12-10', 90000, { reference: '1656' })],
  );
  const [a, b] = r.pcs;
  assert.equal(a.etat, 'lie'); assert.equal(a.mode, 'reference'); assert.equal(a.sage.ecNo, 1); assert.equal(a.ecart, 0);
  assert.equal(b.etat, 'lie'); assert.equal(b.ecart, 8000);
  assert.equal(r.sortiesSansPc.length, 0);
  assert.equal(resume(r).ecarts, 1);
});

test('numéro en double dans la GED : jamais de lien automatique, proposition aux deux pièces', () => {
  const r = rapprocher(
    [pc('a', 'PC-2026-1358', '2026-10-29', 2291000), pc('b', 'PC-2026-1358', '2026-10-29', 3067000)],
    [sortie(1, '2026-10-30', 2291000, { reference: 'PC-2026-1358' })],
  );
  assert.ok(r.pcs.every((p) => p.numeroEnDouble && p.etat === 'a_confirmer'));
  assert.ok(r.pcs.every((p) => p.propositions[0].parReference));
});

test('propositions : même montant à ± 7 jours, même nom puis date la plus proche', () => {
  const r = rapprocher(
    [pc('a', 'PC-2026-1500', '2026-11-20', 2500, { beneficiaire: 'MOUNCHILI Paul' })],
    [
      sortie(1, '2026-11-21', 2500, { refPiece: 'YANNICK' }),
      sortie(2, '2026-11-26', 2500, { refPiece: 'MOUNCHILI' }),
      sortie(3, '2026-11-20', 2600),
      sortie(4, '2026-11-30', 2500),
    ],
  );
  const [a] = r.pcs;
  assert.equal(a.etat, 'a_confirmer');
  assert.deepEqual(a.propositions.map((p) => p.ecNo), [2, 1]);
  assert.equal(a.propositions[0].memeNom, true);
  // Premier choix retiré des « sorties sans pièce », les autres y restent
  assert.deepEqual(r.sortiesSansPc.map((s) => s.ecNo), [1, 3, 4]);
});

test('lien confirmé à la main : prioritaire, même si l’écriture est hors période', () => {
  const r = rapprocher(
    [
      pc('a', 'PC-2026-1', '2026-11-02', 5000, { lien: { ecNo: 2, piece: '1902', montant: 5000 } }),
      pc('b', 'PC-2026-2', '2026-11-02', 7000, { lien: { ecNo: 99, piece: '1700', montant: 7000, date: '2026-09-30' } }),
      pc('c', 'PC-2026-3', '2026-11-02', 5000),
    ],
    [sortie(1, '2026-11-02', 5000), sortie(2, '2026-11-03', 5000, { reference: 'PC-2026-3' })],
  );
  const [a, b, c] = r.pcs;
  assert.equal(a.mode, 'confirme'); assert.equal(a.sage.ecNo, 2);
  assert.equal(b.mode, 'confirme'); assert.equal(b.sage.horsPeriode, true);
  // La référence de l'écriture 2 n'écrase pas le lien confirmé : c se voit proposer l'écriture 1
  assert.equal(c.etat, 'a_confirmer'); assert.equal(c.propositions[0].ecNo, 1);
});

test('pièce sans numéro ni correspondance : absente de Sage', () => {
  const r = rapprocher([pc('a', null, '2026-11-02', 4000)], [sortie(1, '2026-11-20', 4000)]);
  assert.equal(r.pcs[0].etat, 'absent');
  assert.equal(r.pcs[0].sansNumero, true);
  assert.equal(resume(r).absents, 1);
  assert.deepEqual([...motsNom('Éloïse DE  Ndé')], ['ELOISE', 'NDE']);
});

test('propositions sûres : même nom, seul candidat à ce nom, premier choix d’aucune autre pièce', () => {
  const r = rapprocher(
    [
      pc('a', 'PC-2026-1', '2026-11-02', 4000, { beneficiaire: 'TCHANI' }),
      pc('b', 'PC-2026-2', '2026-11-02', 2500, { beneficiaire: 'ANDRE' }),
      pc('c', 'PC-2026-3', '2026-11-02', 2500, { beneficiaire: 'ANDRE' }),
      pc('d', 'PC-2026-4', '2026-11-02', 9000, { beneficiaire: 'LISA' }),
    ],
    [
      sortie(1, '2026-11-03', 4000, { refPiece: 'TCHANI' }),
      sortie(2, '2026-11-03', 2500, { refPiece: 'ANDRE' }),
      sortie(3, '2026-11-03', 9000, { refPiece: 'PERNOD' }),
    ],
  );
  assert.deepEqual(r.pcs.map((p) => p.sure), [true, false, false, false]);
  assert.equal(resume(r).sures, 1);
});

test('pièce Sage : débit / crédit, dates de saisie, échéance vide ignorée', () => {
  const base = { journal: 'CAIDEP', journalIntitule: 'CAISSE DEPENSE', jour: '2026-11-30', EC_Date: new Date('2026-12-07T00:00:00Z'), piece: '1929', refPiece: 'RODRIGUE', reference: '', tiers: '', tiersIntitule: '', libelle: 'MISSION DU 18/11/ RODRIGUE', lettrage: '', createur: 'ERP1', EC_Echeance: new Date('1753-01-01T00:00:00Z') };
  const p = pieceSage([
    { ...base, EC_No: 1, compte: '6383400', compteIntitule: 'MISSIONS', EC_Sens: 0, EC_Montant: 3000, cbCreation: new Date('2026-12-07T17:52:54Z'), cbModification: new Date('2026-12-07T17:52:54Z') },
    { ...base, EC_No: 2, compte: '6468200', compteIntitule: 'PEAGE', EC_Sens: 0, EC_Montant: 1000, cbCreation: new Date('2026-12-07T17:53:10Z'), cbModification: new Date('2026-12-07T17:53:17Z') },
    { ...base, EC_No: 3, compte: '5711000', compteIntitule: 'CAISSE', EC_Sens: 1, EC_Montant: 4000, cbCreation: new Date('2026-12-07T17:53:22Z'), cbModification: new Date('2026-12-07T17:53:22Z') },
  ]);
  assert.equal(p.piece, '1929'); assert.equal(p.date, '2026-11-30'); assert.equal(p.dateSaisie, '2026-12-07');
  assert.equal(p.totalDebit, 4000); assert.equal(p.totalCredit, 4000);
  assert.deepEqual(p.lignes.map((l) => [l.compte, l.debit, l.credit]), [['6383400', 3000, 0], ['6468200', 1000, 0], ['5711000', 0, 4000]]);
  assert.equal(p.lignes[0].echeance, null); assert.equal(p.lignes[0].tiers, null);
  assert.equal(p.creeLe, '2026-12-07T17:52:54.000Z'); assert.equal(p.modifieLe, '2026-12-07T17:53:22.000Z');
  assert.equal(pieceSage([]), null);
});
