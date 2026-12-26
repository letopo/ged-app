// Demande de travaux depuis la Discussion (26/12/2026) : circuit Major → Chef (au
// besoin) → service technique, cadres du PDF, état de la carte de suivi
import test from 'node:test';
import assert from 'node:assert/strict';
import { construireCircuitDT, etapesChoisies, cadresParEtape, servicePools } from '../../../frontend/src/components/dt/circuitDT.js';
import { etatCarte, etapeEnAttente } from '../../src/utils/dtDiscussion.js';

const u = (id) => ({ id, firstName: id, lastName: 'X', email: `${id}@test` });
const membre = (id, fonction) => ({ userId: id, fonction, isActive: true, user: u(id) });
const services = [
  { id: 'urg', name: 'Urgences', members: [membre('major', 'Major'), membre('chef', 'Chef de Service'), membre('inf', 'Infirmier(e)')] },
  { id: 'lab', name: 'Laboratoire', members: [membre('chefLab', 'Chef de Service'), membre('tech', 'Technicien')] },
  { id: 'bio', name: 'Biomédical', members: [membre('b1', 'Technicien'), membre('b2', 'Technicien')] },
  { id: 'mg', name: 'MG', members: [membre('m1', 'Technicien')] },
];
const fixes = [u('seculog'), u('dds')].map((v, i) => ({ ...v, email: ['hsjm.chefseculog@gmail.com', 'hsjm.directeurdusoutien@gmail.com'][i] }));

test('Major puis service technique ; le Chef de Service est facultatif', () => {
  const c = construireCircuitDT({ services, serviceId: 'urg', type: 'Biomedical', demandeurId: 'inf' });
  assert.deepEqual(c.candidats.map((e) => e.role), ['major', 'chef', 'service']);
  assert.deepEqual(c.parDefaut, ['major', 'b1']);
  assert.equal(c.chefOptionnel, true);
  const sans = etapesChoisies(c.candidats, c.parDefaut);
  assert.deepEqual(cadresParEtape(sans), { 1: 2, 2: 3 });
  assert.deepEqual(servicePools(sans), [{ index: 1, serviceId: 'bio' }]);
  const avec = etapesChoisies(c.candidats, [...c.parDefaut, c.chefId]);
  assert.deepEqual(avec.map((e) => e.role), ['major', 'chef', 'service']);
  assert.deepEqual(cadresParEtape(avec), { 2: 2, 3: 3 }); // le Chef vise, le Major valide sans signer
});

test('sans Major, le Chef de Service vise comme avant', () => {
  const c = construireCircuitDT({ services, serviceId: 'lab', type: 'Informatique', demandeurId: 'tech' });
  // Pas de service Informatique configuré ni de compte de secours : seul le Chef
  assert.deepEqual(c.candidats.map((e) => e.role), ['chef']);
  assert.equal(c.chefOptionnel, false);
  assert.deepEqual(c.parDefaut, ['chefLab']);
});

test('le Major demandeur : pas d’étape Major, sa signature de demandeur vaut visa', () => {
  const c = construireCircuitDT({ services, serviceId: 'urg', type: 'Biomedical', demandeurId: 'major' });
  assert.equal(c.majorEstDemandeur, true);
  assert.deepEqual(c.parDefaut, ['b1']);
  assert.deepEqual(cadresParEtape(etapesChoisies(c.candidats, c.parDefaut)), { 1: 3 });
});

test('Moyens Généraux : Major → MG → SécuLog → Directeur du Soutien (validation finale)', () => {
  const c = construireCircuitDT({ services, serviceId: 'urg', type: 'MG', validateursFixes: fixes, demandeurId: 'inf' });
  const e = etapesChoisies(c.candidats, c.parDefaut);
  assert.deepEqual(e.map((x) => x.role), ['major', 'service', 'secuLog', 'directeurSoutien']);
  assert.deepEqual(cadresParEtape(e), { 1: 2, 4: 3 });
});

const t0 = '2026-12-26T08:00:00Z';
const etape = (step, status, extra = {}) => ({ id: `w${step}`, step, status, createdAt: t0, poolServiceId: null, ...extra });

test('état de la carte : visa, à faire, en cours, bloquée, terminée, refusée', () => {
  const doc = { status: 'in_progress' };
  assert.equal(etatCarte(doc, [etape(1, 'pending'), etape(2, 'queued', { poolServiceId: 'bio' })]), 'validation');
  assert.equal(etapeEnAttente([etape(1, 'pending'), etape(2, 'queued', { poolServiceId: 'bio' })]).step, 1);
  assert.equal(etatCarte(doc, [etape(1, 'approved'), etape(2, 'pending', { poolServiceId: 'bio' })]), 'a_faire');
  assert.equal(etatCarte(doc, [etape(1, 'approved'), etape(2, 'pending', { poolServiceId: 'bio', prisEnChargeAt: t0 })]), 'en_cours');
  assert.equal(etatCarte(doc, [etape(1, 'approved'), etape(2, 'en_pause', { poolServiceId: 'bio' })]), 'bloque');
  assert.equal(etatCarte({ status: 'approved' }, [etape(1, 'approved'), etape(2, 'approved', { poolServiceId: 'bio' })]), 'termine');
  assert.equal(etatCarte({ status: 'rejected' }, [etape(1, 'rejected'), etape(2, 'queued', { poolServiceId: 'bio' })]), 'rejetee');
});
