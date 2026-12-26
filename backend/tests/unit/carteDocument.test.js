// Carte de suivi « doc » (demande de permission créée depuis la Discussion, 26/12/2026)
import test from 'node:test';
import assert from 'node:assert/strict';
import { etatDocument, resumePermission, resumeOrdreMission } from '../../src/utils/carteDocument.js';

const t0 = new Date('2026-12-26T08:00:00Z');
const etape = (step, status) => ({ id: `w${step}`, step, status, createdAt: t0 });

test('état de la carte d’après le circuit', () => {
  const doc = { status: 'pending' };
  assert.equal(etatDocument(doc, []), 'brouillon');
  assert.equal(etatDocument(doc, [etape(1, 'pending'), etape(2, 'queued')]), 'validation');
  assert.equal(etatDocument(doc, [etape(1, 'approved'), etape(2, 'en_pause')]), 'validation');
  assert.equal(etatDocument({ status: 'approved' }, [etape(1, 'approved'), etape(2, 'approved')]), 'validee');
  assert.equal(etatDocument(doc, [etape(1, 'approved'), etape(2, 'rejected')]), 'rejetee');
  assert.equal(etatDocument({ status: 'rejected' }, [etape(1, 'approved')]), 'rejetee');
  assert.equal(etatDocument(doc, [etape(1, 'approved'), etape(2, 'expired')]), 'expiree');
});

test('résumé d’une demande de permission', () => {
  const r = resumePermission({
    noms_prenoms: 'NOM Prénom', service: 'Urgences', totalDays: 4, motif: 'Exceptionnel',
    motif_exceptionnel: 'mariage du travailleur (5 jours)',
    periods: [{ startDate: '2027-01-04', endDate: '2027-01-05' }, { startDate: '2027-01-11', endDate: '' }, { startDate: '2027-01-14', endDate: '2027-01-15' }],
    interim: { name: 'Collègue' },
  });
  assert.deepEqual(r.periodes, [{ du: '2027-01-04', au: '2027-01-05' }, { du: '2027-01-14', au: '2027-01-15' }]);
  assert.equal(r.jours, 4);
  assert.equal(r.type, 'Permission exceptionnelle');
  assert.equal(r.evenement, 'mariage du travailleur (5 jours)');
  assert.equal(r.interim, 'Collègue');
  // Anciennes demandes : seulement date_debut / date_fin
  const ancien = resumePermission({ motif: 'Personnel', date_debut: '2026-12-01', date_fin: '2026-12-02' });
  assert.deepEqual(ancien.periodes, [{ du: '2026-12-01', au: '2026-12-02' }]);
  assert.equal(ancien.type, 'Personnel');
  assert.equal(ancien.evenement, null);
});

test('résumé d’un ordre de mission', () => {
  const r = resumeOrdreMission({
    numero_ordre: 'OM-2026-0042', type_mission: 'administratif', objet_mission: 'Réunion à Douala',
    service_demandeur: 'Direction', missionnaires: [{ nom: 'A' }, { nom: ' ' }, { nom: 'B' }],
    nom_conducteur: 'C', date_depart: '2027-01-04', heure_depart: '07:00', date_retour: '2027-01-04',
    immat_vehicule: 'LT 123 AB', frais_mission: true,
  }, 'Administratif');
  assert.equal(r.type, 'Administratif');
  assert.deepEqual(r.missionnaires, ['A', 'B']);
  assert.deepEqual(r.depart, { date: '2027-01-04', heure: '07:00' });
  assert.deepEqual(r.retour, { date: '2027-01-04', heure: null });
  assert.equal(r.vehicule, 'LT 123 AB');
  assert.equal(r.frais, true);
  // Anciens OM : noms dans un seul champ ; ambulance du parc : son libellé
  const ancien = resumeOrdreMission({ nom_missionnaire: 'X, Y', vehicule_label: 'Ambulance 1', immat_vehicule: 'IT 1' });
  assert.deepEqual(ancien.missionnaires, ['X', 'Y']);
  assert.equal(ancien.vehicule, 'Ambulance 1');
  assert.equal(ancien.frais, false);
});
