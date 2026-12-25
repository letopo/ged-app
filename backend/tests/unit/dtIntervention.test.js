// Demandes de travaux : rapport d'intervention et confirmation
import test from 'node:test';
import assert from 'node:assert/strict';
import { lireRapport, texteRapport, metadataAvecRapport, rapportExige, dureeLisible } from '../../src/utils/dtIntervention.js';

test('le rapport exige les travaux et le résultat', () => {
  assert.match(lireRapport({}).erreur, /travaux/);
  assert.match(lireRapport({ travaux: 'ok' }).erreur, /travaux/);
  assert.match(lireRapport({ travaux: 'Changement du fusible' }).erreur, /résultat/);
  assert.match(lireRapport({ travaux: 'Changement du fusible', resultat: 'magique' }).erreur, /résultat/);
  assert.match(lireRapport({ travaux: 'Changement du fusible', resultat: 'repare', dureeMinutes: -3 }).erreur, /Durée/);
  const { rapport } = lireRapport({ travaux: '  Changement du fusible  ', resultat: 'repare', dureeMinutes: '90', pieces: '', equipement: 'Moniteur' });
  assert.deepEqual(rapport, { travaux: 'Changement du fusible', resultat: 'repare', pieces: null, dureeMinutes: 90, equipement: 'Moniteur', numeroSerie: null });
});

test('le rapport n’est exigé qu’à l’étape du service d’une demande de travaux', () => {
  const dt = { category: 'Demande de travaux' };
  assert.equal(rapportExige(dt, { poolServiceId: 's' }, 'approved', 'signature'), true);
  assert.equal(rapportExige(dt, { poolServiceId: 's' }, 'approved', 'pause'), false);
  assert.equal(rapportExige(dt, { poolServiceId: 's' }, 'rejected', null), false);
  assert.equal(rapportExige(dt, { poolServiceId: null }, 'approved', 'signature'), false);
  assert.equal(rapportExige({ category: 'Ordre de mission' }, { poolServiceId: 's' }, 'approved', null), false);
});

test('métadonnées : rapport, historique et confirmation attendue', () => {
  const m = metadataAvecRapport({ service: 'Bloc', interventions: [{ travaux: 'avant' }] },
    { travaux: 'Réglage', resultat: 'partiel', dureeMinutes: 45 }, { id: 'u1', firstName: 'A', lastName: 'B' });
  assert.equal(m.service, 'Bloc');
  assert.equal(m.intervention.par, 'u1');
  assert.equal(m.intervention.parNom, 'A B');
  assert.equal(m.interventions.length, 2);
  assert.equal(m.confirmation.statut, 'attendue');
});

test('texte du rapport et durée', () => {
  assert.equal(dureeLisible(45), '45 min');
  assert.equal(dureeLisible(90), '1 h 30');
  assert.equal(dureeLisible(120), '2 h');
  assert.equal(texteRapport({ travaux: 'Réglage', resultat: 'sans_panne', dureeMinutes: 30 }),
    'Résultat : Aucune panne constatée\nTravaux : Réglage\nDurée : 30 min');
});
