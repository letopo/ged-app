// Ordonnances et bulletins d'examens signés du DME : lecture, titres, PDF refaits par la GED
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { ageA, libelleSexe, listeExamens, lireOrdonnance, lireBulletin, titreOrdonnance, titreBulletin } from '../../src/utils/dmeDocuments.js';
import { buildOrdonnancePdf, buildBulletinPdf, safe, fmtDate } from '../../src/utils/dmeDocumentsPdf.js';

// PNG 1×1 transparent
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** Fausse connexion MySQL : chaque requête est reconnue par un morceau de son texte. */
function fauxDme(tables) {
  return {
    async query(sql) {
      if (sql.includes('FROM ordonnances_pharmacie')) return [tables.ordonnances];
      if (sql.includes('FROM ordonnance_medicaments')) return [tables.lignes];
      if (sql.includes('FROM bulletins_examens')) return [tables.bulletins];
      if (sql.includes('FROM patients')) return [[{ id: 7, dossier_numero: 'D-7', nom: 'test', prenom: 'Patient', date_naissance: '1990-06-15', date_naissance_precision: 'JOUR', sexe: 'F', profession: null }]];
      if (sql.includes('FROM hospitalisations')) return [tables.hosp || []];
      if (sql.includes('FROM consultations')) return [[{ nom_service: 'Consultation Ext.' }]];
      if (sql.startsWith('SHOW COLUMNS FROM users')) { const e = new Error('refusé'); e.code = 'ER_TABLEACCESS_DENIED_ERROR'; throw e; }
      throw new Error(`requête inattendue : ${sql}`);
    },
  };
}

test('âge à la date du document, « environ » si seule l\'année est connue', () => {
  assert.deepEqual(ageA('1990-06-15', 'JOUR', '2026-06-14 10:00:00'), { age: 35, environ: false });
  assert.deepEqual(ageA('1990-06-15', 'JOUR', '2026-06-15'), { age: 36, environ: false });
  assert.deepEqual(ageA('1984-01-01', null, '2026-12-14'), { age: 42, environ: true });
  assert.deepEqual(ageA('1984-03-02', 'ANNEE', '2026-12-14'), { age: 42, environ: true });
  assert.deepEqual(ageA(null, null, '2026-12-14'), { age: null, environ: false });
  assert.deepEqual(ageA('0000-00-00', null, '2026-12-14'), { age: null, environ: false });
});

test('sexe et liste des examens', () => {
  assert.equal(libelleSexe('F'), 'Féminin');
  assert.equal(libelleSexe('masculin'), 'Masculin');
  assert.equal(libelleSexe(''), null);
  assert.deepEqual(listeExamens('["NFS","CRP","Goutte \\u00e9paisse (GE)"]'), ['NFS', 'CRP', 'Goutte épaisse (GE)']);
  assert.deepEqual(listeExamens('NFS, CRP\nIonogramme (Na, K)'), ['NFS', 'CRP', 'Ionogramme (Na, K)']);
  assert.deepEqual(listeExamens(null), []);
});

test('ordonnance : les lignes signées viennent du sceau, pas des remplacements de la pharmacie', async () => {
  const sceau = { medecin: { nom: 'Médecin Test', specialite: 'Pédiatrie', onmc: '1234/5' }, lignes: [
    { medicament: 'Paracétamol 500mg', quantite: '2', unite: 'boîte(s)', posologie: '1 cp x 3/j', duree: '5 jours' },
    { medicament: 'Amoxicilline', quantite: '1', unite: 'boîte(s)', posologie: '', duree: '' },
  ] };
  const conn = fauxDme({
    ordonnances: [{ id: 35836, patient_id: 7, consultation_id: 3, medecin_id: 9, infirmier_prescripteur_id: null, signe_par: 9, statut: 'SIGNEE',
      type_ordonnance: 'NORMALE', date_creation: '2026-12-14 15:03:53', signed_at: '2026-12-14 15:03:57', signature_hash: 'abc', sceau_donnees: JSON.stringify(sceau) }],
    lignes: [{ nom_medicament: 'Paracétamol 500mg', quantite: 2 }, { nom_medicament: 'Amoxicilline', quantite: 1 }, { nom_medicament: 'Ajout après signature', quantite: 1 }],
    hosp: [{ nom_service: 'Maternité' }],
  });
  const o = await lireOrdonnance(conn, 35836);
  assert.deepEqual(o.lignes.map((l) => l.nom), ['Paracétamol 500mg', 'Amoxicilline']);
  assert.equal(o.medecin.nom, 'Médecin Test');
  assert.equal(o.medecin.onmc, '1234/5');
  assert.equal(o.contexte, 'Hospitalisé · Service : Maternité');
  assert.equal(o.patient.nom, 'TEST');
  assert.equal(o.patient.sexe, 'Féminin');
  assert.equal(titreOrdonnance(o), 'Ordonnance N° 035836 · 2 produits');
});

test('ordonnance sans sceau : lignes d\'origine ; non signée : rien', async () => {
  const base = { id: 12, patient_id: 7, consultation_id: 3, medecin_id: 9, infirmier_prescripteur_id: 4, signe_par: 9, statut: 'TERMINEE',
    type_ordonnance: 'PAR_ORDRE', date_creation: '2026-10-02 08:00:00', signed_at: '2026-10-02 09:00:00', signature_hash: null, sceau_donnees: null };
  const o = await lireOrdonnance(fauxDme({ ordonnances: [base], lignes: [{ nom_medicament: 'Seringue 5cc', quantite: 3, unite: 'boîte(s)' }] }), 12);
  assert.deepEqual(o.lignes.map((l) => l.nom), ['Seringue 5cc']);
  assert.equal(o.contexte, 'Service : Consultation Ext.');
  assert.deepEqual(o.infirmier, { nom: null });
  assert.match(titreOrdonnance(o), /par ordre$/);
  assert.equal(await lireOrdonnance(fauxDme({ ordonnances: [{ ...base, signed_at: null }], lignes: [] }), 12), null);
});

test('bulletin : examens, signature gardée dans la base, non signé : gardé et marqué', async () => {
  const b = { id: 5, patient_id: 7, medecin_id: 9, signe_par: null, type: 'laboratoire', profession: '', service: 'Urgences', chambre: '', lit: '',
    renseignements: 'Fièvre', resultats: '', examens: '["NFS","CRP","GE","Widal","ECBU"]', date_creation: '2026-12-14 09:00:00',
    date_signature: '2026-12-14 09:05:00', signe: 1, signature_data: PNG, statut: 'SIGNE' };
  const d = await lireBulletin(fauxDme({ bulletins: [b] }), 5);
  assert.deepEqual(d.examens, ['NFS', 'CRP', 'GE', 'Widal', 'ECBU']);
  assert.equal(d.signatureImage, PNG);
  assert.equal(d.signataire, null);
  assert.equal(titreBulletin(d), "Bulletin d'examens (laboratoire) · NFS, CRP, GE, Widal…");
  assert.equal(d.signe, true);
  const ns = await lireBulletin(fauxDme({ bulletins: [{ ...b, signe: 0, date_signature: null, statut: 'BROUILLON' }] }), 5);
  assert.equal(ns.signe, false);
  assert.equal(ns.signeLe, null);
  assert.equal(ns.signatureImage, null); // image éventuelle ignorée tant que ce n'est pas signé
  assert.match(titreBulletin(ns), / · non signé$/);
  assert.equal(await lireBulletin(fauxDme({ bulletins: [] }), 5), null);
});

test('PDF de l\'ordonnance : une page, plusieurs pages si la liste est longue', async () => {
  const o = {
    numero: 35847, dateCreation: '2026-12-14 15:30:00', signeLe: '2026-12-14 15:30:10', signatureHash: 'f'.repeat(64), typeOrdonnance: 'PAR_ORDRE',
    patient: { nom: 'TEST', prenom: 'Éléonore', dossier: 'D-1', age: 42, ageEnviron: true, sexe: 'Féminin' }, contexte: 'Hospitalisé · Service : Urgences',
    lignes: [{ nom: 'Oméprazole 40mg', quantite: 2, unite: 'boîte(s)', posologie: '1 gélule le soir', duree: '14 jours' }],
    medecin: { nom: 'Médecin Test', titre: 'Médecin', onmc: null }, infirmier: { nom: 'Infirmier Test' }, genereLe: new Date(2026, 11, 14),
  };
  const court = await PDFDocument.load(await buildOrdonnancePdf(o));
  assert.equal(court.getPageCount(), 1);
  assert.match(court.getTitle(), /035847/);
  const long = await PDFDocument.load(await buildOrdonnancePdf({ ...o, lignes: Array.from({ length: 30 }, (_, i) => ({ nom: `Produit ${i}`, quantite: 1, unite: 'ND', posologie: 'x'.repeat(i * 8) })) }));
  assert.ok(long.getPageCount() >= 3);
});

test('PDF du bulletin : une page, avec ou sans image de signature', async () => {
  const b = {
    numero: 9, type: 'imagerie', dateCreation: '2026-12-14 09:00:00', signeLe: '2026-12-14 09:05:00',
    patient: { nom: 'TEST', prenom: 'Patient', age: 3, ageEnviron: false, sexe: 'Masculin', profession: null },
    service: 'Pédiatrie', chambre: '12', lit: 'B', examens: ['Radiographie — Genou droit'], renseignements: 'Chute\nDouleur', resultats: 'R'.repeat(3000),
    signataire: null, signatureImage: PNG, genereLe: new Date(),
  };
  assert.equal((await PDFDocument.load(await buildBulletinPdf(b))).getPageCount(), 1);
  assert.equal((await PDFDocument.load(await buildBulletinPdf({ ...b, signatureImage: 'pas une image', examens: Array(20).fill('NFS') }))).getPageCount(), 1);
  assert.equal((await PDFDocument.load(await buildBulletinPdf({ ...b, signe: false, statut: 'BROUILLON', signeLe: null, signatureImage: null }))).getPageCount(), 1);
});

test('texte encodable et dates', () => {
  assert.equal(safe('Œdème ’test’ → ok 😀'), "Œdème 'test'  ok ");
  assert.equal(fmtDate('2026-12-14 15:03:57', true), '14/12/2026 à 15:03');
  assert.equal(fmtDate(null), '');
});
