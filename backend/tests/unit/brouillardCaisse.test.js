// Brouillard de caisse : calculs, recettes Sage, lecture du classeur Excel, PDF
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { calculer, rapprocherRecettesSage, lireClasseur, parseMontant, joursDuMois, jourSemaine } from '../../src/utils/brouillardCaisse.js';
import { buildBrouillardPdf } from '../../src/utils/brouillardCaissePdf.js';

const L = (date, type, montant, extra = {}) => ({ date, type, montant, libelle: 'x', origine: 'manuel', ...extra });

test('montants et calendrier', () => {
  assert.equal(parseMontant('12 500'), 12500);
  assert.equal(parseMontant('0'), null);
  assert.equal(parseMontant('0', { allowZero: true }), 0);
  assert.equal(parseMontant('12,5'), null);
  assert.equal(parseMontant(-3), null);
  assert.equal(joursDuMois(2026, 2).length, 28);
  assert.equal(jourSemaine('2026-08-03'), 0); // lundi
  assert.equal(jourSemaine('2026-08-02'), 6); // dimanche
});

test('soldes par jour, report, semaines du lundi au dimanche', () => {
  const b = calculer({ annee: 2026, mois: 8, soldeOuverture: 1000 }, [
    L('2026-08-03', 'depense', 200, { ordre: 2 }),
    L('2026-08-03', 'recette', 5000, { origine: 'sage', ordre: 0 }),
    L('2026-08-04', 'depense', 300),
  ]);
  const j3 = b.jours[2];
  assert.equal(j3.report, 1000);
  assert.deepEqual(j3.lignes.map((l) => l.solde), [6000, 5800]); // recette Sage d'abord
  assert.equal(b.jours[3].report, 5800);
  assert.equal(b.totaux.soldeFinal, 5500);
  assert.equal(b.totaux.recettes, 5000);
  assert.equal(b.semaines[0].du, '2026-08-01');
  assert.equal(b.semaines[0].au, '2026-08-02');
  assert.equal(b.semaines[1].recettes[0], 5000);
  assert.equal(b.semaines[1].depenses[1], 300);
  assert.equal(b.semaines.at(-1).au, '2026-08-31');
});

test('recettes Sage : création, mise à jour, retrait, jours repris d’Excel intouchés', () => {
  const existantes = [
    { id: 'a', date: '2026-08-03', type: 'recette', origine: 'sage', montant: 100 },
    { id: 'b', date: '2026-08-04', type: 'recette', origine: 'sage', montant: 50 },
    { id: 'c', date: '2026-08-06', type: 'recette', origine: 'import', libelle: 'Recette du 6', montant: 70 },
  ];
  const sage = new Map([['2026-08-03', { total: 120 }], ['2026-08-05', { total: 80 }], ['2026-08-06', { total: 75 }]]);
  const r = rapprocherRecettesSage(existantes, sage);
  assert.deepEqual(r.aCreer, [{ date: '2026-08-05', montant: 80, libelle: 'Recette du 5' }]);
  assert.deepEqual(r.aModifier, [{ id: 'a', montant: 120 }]);
  assert.deepEqual(r.aSupprimer, ['b']);
});

// Folio au format du classeur ; `decal` décale les colonnes d'un cran (certains onglets)
function folio(jour, ops, { decal = 0, report = 0 } = {}) {
  const c = (i) => i - decal;
  const row = (vals) => { const r = []; for (const [k, v] of Object.entries(vals)) r[Number(k)] = v; return r; };
  const rows = [
    row({ 0: 'Hôpital' }), [], [], [],
    row({ [c(7)]: 'Exercice :', [c(8)]: 2026 }),
    row({ 2: 'BROUILLARD DE CAISSE', [c(7)]: 'Mois de :', [c(8)]: 'AOÛT' }),
    row({ [c(7)]: 'Folio N° :', [c(8)]: jour }),
    row({ [c(7)]: 'Caissier :', [c(8)]: 'Caisse test' }), [], [],
    row({ 0: 'N°', 2: 'LIBELLES DES OPERATIONS', [c(5)]: 'CODE', [c(6)]: 'RECETTES', [c(7)]: 'DEPENSES', [c(8)]: 'SOLDE' }),
    row({ 0: 'PIECE', [c(5)]: 'COMPTA' }), [],
    row({ [c(6)]: 0, [c(7)]: 0 }),
    row({ 0: 'D', 2: `Report du ${jour - 1}`, [c(8)]: report }),
  ];
  let r = 0, d = 0;
  for (const [lib, rec, dep, col = 2] of ops) { rows.push(row({ [col]: lib, [c(6)]: rec || null, [c(7)]: dep || null })); r += rec || 0; d += dep || 0; }
  rows.push(row({ [c(6)]: r, [c(7)]: d })); // totaux sans libellé
  rows.push(row({ 1: String(jour), 2: 'TOTAUX CUMULES', [c(8)]: 0 }));
  rows.push(row({ 4: 'MEMO', [c(6)]: r }));
  rows.push(row({ 1: 'VISA COMPTABLE', 6: 'VISA DIRECTEUR' }));
  rows.push(row({ 2: 'après le visa', [c(7)]: 999 }));
  return { name: String(jour), rows };
}

test('classeur Excel : colonnes décalées, libellé en E, totaux sans libellé, « frais visa »', () => {
  const lu = lireClasseur([
    folio(3, [['Recette du 3', 4000, 0], ['Agent A (frais visa)', 0, 500], ['Agent B (mission)', 0, 300, 4]], { report: 1000 }),
    folio(4, [['Recette du 04', 2000, 0], ['Retour en caisse', 100, 0], ['Agent C (achat)', 0, 700]], { decal: 1 }),
    { name: 'pv caisse', rows: [] },
  ]);
  assert.equal(lu.annee, 2026);
  assert.equal(lu.mois, 8);
  assert.equal(lu.caissier, 'Caisse test');
  assert.equal(lu.soldeOuverture, 1000);
  assert.deepEqual(lu.avertissements, []);
  assert.deepEqual(lu.lignes.map((l) => [l.date, l.type, l.libelle, l.montant]), [
    ['2026-08-03', 'recette', 'Recette du 3', 4000],
    ['2026-08-03', 'depense', 'Agent A (frais visa)', 500],
    ['2026-08-03', 'depense', 'Agent B (mission)', 300],
    ['2026-08-04', 'recette', 'Recette du 4', 2000],
    ['2026-08-04', 'recette', 'Retour en caisse', 100],
    ['2026-08-04', 'depense', 'Agent C (achat)', 700],
  ]);
  assert.throws(() => lireClasseur([{ name: 'Feuil1', rows: [] }]), /onglet de jour/);
});

test('PDF du mois : récapitulatif, folios, cadres de signature', async () => {
  const lignes = [];
  for (let j = 1; j <= 31; j += 1) {
    const d = `2026-08-${String(j).padStart(2, '0')}`;
    lignes.push(L(d, 'recette', 2000000 + j, { origine: 'sage', libelle: `Recette du ${j}` }));
    for (let k = 0; k < 6; k += 1) lignes.push(L(d, 'depense', 1000 * (k + 1), { libelle: `Agent ${k} (mission)`, piece: `PC-2026-${j}${k}` }));
  }
  const m = { annee: 2026, mois: 8, caissierNom: 'Caisse test', statut: 'cloture' };
  const r = await buildBrouillardPdf(m, calculer({ ...m, soldeOuverture: 500 }, lignes));
  const doc = await PDFDocument.load(r.buffer);
  assert.equal(doc.getPageCount(), r.pageCount);
  assert.ok(r.pageCount >= 5);
  assert.equal(r.signatureZones.length, 1); // Directeur seul (15/12)
  assert.ok(r.signaturePage < r.pageCount);
  assert.ok(r.signatureZones.every((z) => z.y > 40));
});

// ── Brouillard journalier (24/12/2026) ─────────────────────────────────────
import { jourBloquePar, etatEnvoi, journalValide, foliosManquants } from '../../src/utils/brouillardCaisse.js';
import { buildJourPdf, jourTitre, repartirLignes } from '../../src/utils/brouillardJourPdf.js';
import { lignesOmDuFolio } from '../../src/utils/caisseFolio.js';

test('journalier : solde du jour, journaux', () => {
  const b = calculer({ annee: 2026, mois: 12, soldeOuverture: 30869813 - 1457025 }, [
    L('2026-12-22', 'recette', 1457025, { libelle: 'Recette du 22' }),
    L('2026-12-23', 'recette', 1457025, { libelle: 'Recette du 23' }),
    L('2026-12-23', 'depense', 6680000, { libelle: "prime fin d'année" }),
    L('2026-12-24', 'depense', 5),
  ]);
  assert.equal(b.jours[22].solde, 30869813 + 1457025 - 6680000);
  assert.equal(journalValide('om'), 'om');
  assert.equal(journalValide('autre'), null);
  assert.equal(journalValide('toString'), null);
});

test('journalier : un jour envoyé au DG bloque ce jour et ceux d’avant', () => {
  const envois = { '2026-12-20': { etat: 'signe' }, '2026-12-23': { etat: 'en_signature' }, '2026-12-24': { etat: 'refuse' } };
  assert.equal(jourBloquePar(envois, '2026-12-23'), '2026-12-23');
  assert.equal(jourBloquePar(envois, '2026-12-21'), '2026-12-23');
  assert.equal(jourBloquePar(envois, '2026-12-19'), '2026-12-20');
  assert.equal(jourBloquePar(envois, '2026-12-24'), null); // refusé : se corrige et repart
  assert.equal(jourBloquePar({}, '2026-12-01'), null);
  assert.equal(etatEnvoi('approved'), 'signe');
  assert.equal(etatEnvoi('pending_validation'), 'en_signature');
  assert.equal(etatEnvoi('rejected'), 'refuse');
});

test('journalier : une « Recette du » corrigée à la main n’est plus réécrite par Sage', () => {
  const r = rapprocherRecettesSage(
    [{ id: 'm', date: '2026-12-23', type: 'recette', origine: 'manuel', libelle: 'Recette du 23', montant: 1457025 }],
    new Map([['2026-12-23', { total: 2932614 }]]),
  );
  assert.deepEqual(r, { aCreer: [], aModifier: [], aSupprimer: [] });
});

test('journalier : ligne OM reprise du folio', () => {
  assert.deepEqual(lignesOmDuFolio('2026-12-23', { totaux: { om: 71962 } }).map((l) => [l.type, l.libelle, l.montant]), [['recette', 'PAIEMENT OM CAUTION', 71962]]);
  assert.deepEqual(lignesOmDuFolio('2026-12-23', { totaux: { om: 0 } }), []);
});

test('journalier : PDF du jour (brouillard et payement OM), visa du Directeur seul', async () => {
  const b = calculer({ annee: 2026, mois: 12, soldeOuverture: 942333 }, [
    L('2026-12-01', 'recette', 0), // ligne à 0 ignorée dans les totaux
    L('2026-12-23', 'recette', 71962, { libelle: 'PAIEMENT OM CAUTION' }),
  ]);
  const jour = b.jours.find((j) => j.date === '2026-12-23');
  for (const journal of ['caisse', 'om']) {
    const out = await buildJourPdf({ annee: 2026, mois: 12, caissierNom: 'DG' }, journal, jour, { etabliPar: 'Comptable' });
    const pdf = await PDFDocument.load(out.buffer);
    assert.equal(pdf.getPageCount(), 1);
    assert.equal(out.signatureZones.length, 1);
    assert.equal(out.signatureZones[0].label, 'Visa Directeur');
    assert.equal(out.signaturePage, 0);
    const { width, height } = pdf.getPage(0).getSize();
    assert.ok(width > height, 'A4 paysage, comme la feuille de la comptable');
    const z = out.signatureZones[0];
    assert.ok(z.y > 30 && z.x > 0 && z.x + z.width < width, 'cadre du visa dans la page');
  }
  // Beaucoup de lignes : plusieurs pages, signature sur la dernière
  const long = calculer({ annee: 2026, mois: 12, soldeOuverture: 0 }, Array.from({ length: 70 }, (_, i) => L('2026-12-05', 'depense', 100 + i, { ordre: i })));
  const j5 = long.jours[4];
  const out = await buildJourPdf({ annee: 2026, mois: 12 }, 'caisse', j5);
  assert.ok(out.pageCount >= 2);
  assert.equal(out.signaturePage, out.pageCount - 1);
  assert.equal(jourTitre('om', '2026-12-23'), 'Payement OM du 23/12/2026');
  assert.equal(jourTitre('caisse', '2026-12-03'), 'Brouillard de caisse du 03/12/2026');
});

test('journalier : lignes réparties, la dernière page garde la place des visas', () => {
  for (let n = 1; n < 150; n += 1) {
    const pages = repartirLignes(n);
    assert.equal(pages.reduce((a, x) => a + x, 0), n);
    assert.ok(pages.at(-1) >= 1 && pages.at(-1) <= 20 && pages.every((x) => x <= 33), `${n} lignes : ${pages}`);
  }
});

test('clôture : week-ends et jours fériés vides ne bloquent pas', () => {
  const folios = { '2026-12-23': { etat: 'signe' }, '2026-12-24': { etat: 'signe' }, '2026-12-25': { etat: 'ouvert' }, '2026-12-28': { etat: 'signe' } };
  // 25 = Noël, 26-27 = week-end ; le 22 est avant le 1er folio envoyé ; le 29 manque
  assert.deepEqual(foliosManquants(2026, 12, folios, '2026-12-23', '2026-12-29'), ['2026-12-29']);
  // un folio de week-end envoyé mais pas signé bloque
  assert.deepEqual(foliosManquants(2026, 12, { ...folios, '2026-12-26': { etat: 'en_signature' } }, '2026-12-23', '2026-12-28'), ['2026-12-26']);
});

test('classeur Excel : jours à venir ignorés, report du 1er onglet retenu', () => {
  const c = { ...folio(3, [], { report: 9999 }), name: 'C' };
  const lu = lireClasseur([
    folio(3, [['Recette du 3', 4000, 0]], { report: 1000 }),
    folio(4, [['Recette du 4', 2000, 0]]),
    folio(5, [['Recette du 5', 7000, 0]]), c,
  ], { aujourdhui: '2026-08-04' });
  assert.deepEqual(lu.lignes.map((l) => l.date), ['2026-08-03', '2026-08-04']);
  assert.equal(lu.soldeOuverture, 1000);
  assert.equal(lu.avertissements.length, 2);
});
