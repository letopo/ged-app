// Demandes de travaux ↔ Suivi technique, et relances au lieu de l'expiration
import test from 'node:test';
import assert from 'node:assert/strict';
import { actionPourGlissement, etatDepuisCircuit, texteBlocage, tableauPourDT } from '../../src/utils/dtSuiviTechnique.js';
import { aRelancer } from '../../src/utils/dtRelances.js';

const t0 = '2026-12-20T08:00:00Z';
const chef = (status) => ({ step: 1, status, poolServiceId: null, createdAt: t0 });
const service = (status, extra = {}) => ({ step: 2, status, poolServiceId: 'svc', validatorId: 'u1', createdAt: t0, ...extra });

test('les demandes de travaux des trois services ont une carte automatique', () => {
  assert.equal(tableauPourDT({ category: 'Demande de travaux', metadata: { type: 'Biomedical' } }), 'Biomedical');
  assert.equal(tableauPourDT({ category: 'Demande de travaux', metadata: { type: 'MG' } }), 'MG');
  assert.equal(tableauPourDT({ category: 'Demande de travaux', metadata: { type: 'Informatique' } }), 'Informatique');
  assert.equal(tableauPourDT({ category: 'Demande de travaux', metadata: {} }), null);
  assert.equal(tableauPourDT({ category: 'Demande d’achat', metadata: { type: 'Biomedical' } }), null);
});

test('la colonne suit l’étape du service', () => {
  assert.equal(etatDepuisCircuit([chef('pending'), service('queued')]), null); // pas encore arrivée
  assert.equal(etatDepuisCircuit([chef('approved'), service('pending')]).etat, 'a_faire');
  assert.equal(etatDepuisCircuit([chef('approved'), service('pending', { prisEnChargeAt: t0 })]).etat, 'en_cours');
  assert.equal(etatDepuisCircuit([chef('approved'), service('en_pause')]).etat, 'bloque');
  assert.equal(etatDepuisCircuit([chef('approved'), service('approved')]).etat, 'termine');
  const rejet = etatDepuisCircuit([chef('approved'), service('rejected')]);
  assert.equal(rejet.etat, 'termine');
  assert.equal(rejet.rejetee, true);
  assert.equal(etatDepuisCircuit([chef('approved'), service('expired')]), null);
});

test('seul le dernier cycle du circuit compte (demande renvoyée)', () => {
  const ancien = { ...service('expired'), createdAt: '2026-11-01T08:00:00Z' };
  const ancienChef = { ...chef('approved'), createdAt: '2026-11-01T08:00:00Z' };
  assert.equal(etatDepuisCircuit([ancienChef, ancien, chef('approved'), service('pending')]).etat, 'a_faire');
});

test('texte du motif de blocage', () => {
  assert.equal(texteBlocage({ motif: 'piece', precision: 'carte mère', reprisePrevue: '2027-01-05' }),
    'En attente de pièce détachée — carte mère (reprise prévue le 05/01/2027)');
  assert.equal(texteBlocage({ motif: 'autre', precision: 'local fermé' }), 'Autre — local fermé');
  assert.equal(texteBlocage({ motif: 'achat', commandeId: 'x', commandeNumero: 'BC-2026-004' }),
    'En attente de devis ou d’achat — commande BC-2026-004');
  assert.equal(texteBlocage(null), null);
});

test('relance après 2 jours, puis tous les 2 jours', () => {
  const now = new Date('2026-12-25T08:00:00Z');
  assert.equal(aRelancer({ assignedAt: '2026-12-24T08:00:00Z', rappelLe: null }, '2026-12-25', now), false);
  assert.equal(aRelancer({ assignedAt: '2026-12-23T07:00:00Z', rappelLe: null }, '2026-12-25', now), true);
  assert.equal(aRelancer({ assignedAt: '2026-12-10T07:00:00Z', rappelLe: '2026-12-24' }, '2026-12-25', now), false);
  assert.equal(aRelancer({ assignedAt: '2026-12-10T07:00:00Z', rappelLe: '2026-12-23' }, '2026-12-25', now), true);
  assert.equal(aRelancer({ assignedAt: null, rappelLe: null }, '2026-12-25', now), false);
});

test('glisser la carte d’une demande : action selon l’état, la colonne et la personne', () => {
  const moi = { userId: 'u1', membre: true }, collegue = { userId: 'u2', membre: true }, autre = { userId: 'x', membre: false };
  const c = (s) => etatDepuisCircuit([chef('approved'), s]);
  const aFaire = c(service('pending')), enCours = c(service('pending', { prisEnChargeAt: t0 })), bloque = c(service('en_pause')), fini = c(service('approved'));
  assert.equal(actionPourGlissement(aFaire, 'in_progress', collegue).action, 'prendre');
  assert.equal(actionPourGlissement(bloque, 'in_progress', collegue).action, 'reprendre');
  assert.equal(actionPourGlissement(enCours, 'blocked', moi).action, 'bloquer');
  assert.equal(actionPourGlissement(enCours, 'completed', moi).action, 'terminer');
  for (const [etat, cible, qui] of [
    [aFaire, 'in_progress', autre], [aFaire, 'blocked', moi], [aFaire, 'completed', moi], [bloque, 'completed', moi],
    [enCours, 'blocked', collegue], [enCours, 'completed', collegue], [enCours, 'todo', moi], [fini, 'in_progress', moi], [enCours, null, moi],
  ]) {
    const r = actionPourGlissement(etat, cible, qui);
    assert.equal(r.action, undefined); assert.ok(r.message);
  }
});
