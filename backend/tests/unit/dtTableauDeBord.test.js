// Demandes de travaux : priorités (relances) et tableau de bord du service
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculerTableau } from '../../src/utils/dtTableauDeBord.js';
import { aRelancer } from '../../src/utils/dtRelances.js';
import { PRIORITES, prioriteDe } from '../../src/utils/dtPriorite.js';

const now = new Date('2026-12-25T10:00:00Z');
const ilYa = (j) => new Date(now.getTime() - j * 86400000).toISOString();

test('priorité par défaut et relances selon la priorité', () => {
  assert.equal(prioriteDe({}), 'normale');
  assert.equal(prioriteDe({ priorite: 'nimporte' }), 'normale');
  assert.equal(prioriteDe({ priorite: 'urgente' }), 'urgente');
  const jour = '2026-12-25';
  // urgente : dès 4 h, puis chaque jour
  assert.equal(aRelancer({ assignedAt: ilYa(3 / 24), rappelLe: null }, jour, now, PRIORITES.urgente), false);
  assert.equal(aRelancer({ assignedAt: ilYa(5 / 24), rappelLe: null }, jour, now, PRIORITES.urgente), true);
  assert.equal(aRelancer({ assignedAt: ilYa(3), rappelLe: '2026-12-24' }, jour, now, PRIORITES.urgente), true);
  assert.equal(aRelancer({ assignedAt: ilYa(3), rappelLe: '2026-12-25' }, jour, now, PRIORITES.urgente), false);
  // programmable : dès 7 jours, puis chaque semaine
  assert.equal(aRelancer({ assignedAt: ilYa(5), rappelLe: null }, jour, now, PRIORITES.programmable), false);
  assert.equal(aRelancer({ assignedAt: ilYa(8), rappelLe: null }, jour, now, PRIORITES.programmable), true);
  assert.equal(aRelancer({ assignedAt: ilYa(20), rappelLe: '2026-12-20' }, jour, now, PRIORITES.programmable), false);
});

test('tableau de bord : état du jour, retards selon la priorité, période', () => {
  const rows = [
    { documentId: 'a', status: 'pending', assignedAt: ilYa(2), metadata: { priorite: 'urgente', service: 'Bloc' } },           // à faire, en retard (urgente > 1 j)
    { documentId: 'b', status: 'pending', assignedAt: ilYa(2), prisEnChargeAt: ilYa(1.5), validatorId: 't1', validateur: 'Tech 1', metadata: { service: 'Bloc' } }, // en cours, pas en retard
    { documentId: 'c', status: 'en_pause', assignedAt: ilYa(10), prisEnChargeAt: ilYa(9), validatorId: 't1', validateur: 'Tech 1', metadata: { blocage: { motif: 'piece' } } }, // bloquée, en retard
    { documentId: 'd', status: 'approved', assignedAt: ilYa(6), prisEnChargeAt: ilYa(5.5), validatedAt: ilYa(4), validatorId: 't2', validateur: 'Tech 2',
      metadata: { service: 'Urgences', intervention: { resultat: 'repare' }, interventions: [{ par: 't2', le: ilYa(4), dureeMinutes: 90 }],
        confirmation: { statut: 'attendue' } } },
    { documentId: 'e', status: 'approved', assignedAt: ilYa(100), validatedAt: ilYa(90), validatorId: 't2', validateur: 'Tech 2', metadata: {} }, // hors période
    { documentId: 'f', status: 'queued', assignedAt: null, createdAt: ilYa(1), metadata: {} }, // pas encore arrivée
  ];
  const r = calculerTableau(rows, { depuis: ilYa(30), maintenant: now });
  assert.deepEqual(r.enCours, { aFaire: 1, enCours: 1, bloquees: 1, aConfirmer: 1, contestees: 0 });
  assert.deepEqual(r.retards.map((x) => x.documentId), ['c', 'a']);
  assert.equal(r.parPriorite.urgente.retard, 1);
  assert.equal(r.parPriorite.normale.ouvertes, 2);
  assert.deepEqual(r.blocages, [{ motif: 'En attente de pièce détachée', n: 1 }]);
  assert.equal(r.periode.recues, 4);
  assert.equal(r.periode.terminees, 1);
  assert.equal(r.periode.resultats.repare, 1);
  assert.equal(r.periode.traitementJours.mediane, 2);
  const t2 = r.techniciens.find((x) => x.id === 't2');
  assert.equal(t2.terminees, 1);
  assert.equal(t2.minutes, 90);
  assert.equal(r.techniciens.find((x) => x.id === 't1').bloquees, 1);
  assert.deepEqual(r.demandeurs[0], { service: 'Bloc', n: 2 });
  assert.equal(r.parMois.length, 12);
});
