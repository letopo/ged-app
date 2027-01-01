// Salle de contrôle, étape 2 : maintenance et achats. Mêmes nombres que les
// pages concernées, exacts dans le passé, limités à l'établissement.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { default: sequelize } = await import('../../src/config/database.js');
const { Equipement, PieceRechange } = await import('../../src/models/index.js');
const { CfCommande, CfFournisseur, CfLigne, CfReception } = await import('../../src/models/CommandesFournisseurs.js');
const { calculerChiffres } = await import('../../src/utils/salleControle.js');
const { calculerTableau, lignesTableau } = await import('../../src/utils/dtTableauDeBord.js');
const { calculerCommande } = await import('../../src/utils/commandesFournisseurs.js');
const { createTenant, makeFactory } = await import('../helpers/fixtures.js');

const maintenant = new Date('2026-12-15T12:00:00Z');
const le = (s) => new Date(`${s}T09:00:00Z`);
let f, r, service;
const de = (liste, cle) => liste.filter((x) => r.periodes[x.i].cle === cle);
const total = (liste, champ) => liste.reduce((s, x) => s + x[champ], 0);

async function travaux(fab, qui, date, etape, metadata = {}) {
  const d = await fab.document(qui, { category: 'Demande de travaux', status: 'pending_validation', metadata: { type: 'Biomedical', ...metadata } });
  await sequelize.query('UPDATE documents SET created_at = :c WHERE id = :id', { replacements: { c: le(date), id: d.id } });
  await fab.validator(d, qui, { step: 1, poolServiceId: service.id, assignedAt: le(date), ...etape });
}
async function commande(fab, attrs, quantite, receptions = []) {
  return fab.run(async () => {
    const c = await CfCommande.create({ serviceId: service.id, tvaPct: 0, statut: 'Commande envoyée', ...attrs });
    const l = await CfLigne.create({ commandeId: c.id, numero: 1, designation: 'Article', quantite, prixUnitaireHt: 1000 });
    for (const [dateReception, q] of receptions) await CfReception.create({ commandeId: c.id, ligneId: l.id, dateReception, quantite: q });
  });
}

before(async () => {
  f = makeFactory(await createTenant());
  const autre = makeFactory(await createTenant());
  const agent = await f.user({ firstName: 'Prénomsecret', lastName: 'Nomsecret' });
  service = await f.service();

  await travaux(f, agent, '2026-10-05', { status: 'approved', validatedAt: le('2026-11-10') }); // ouverte et en retard fin octobre
  await travaux(f, agent, '2026-10-28', { status: 'en_pause', validatedAt: le('2026-10-29') }); // en pause depuis
  await travaux(f, agent, '2026-12-13', { status: 'pending' }, { priorite: 'urgente' }); // en retard après 1 jour
  await travaux(f, agent, '2026-12-13', { status: 'pending', prisEnChargeAt: le('2026-12-14') }); // dans les temps
  await travaux(f, agent, '2026-11-20', { status: 'expired', comment: 'Délai de validation dépassé — expiration automatique', deadlineAt: le('2026-11-27') });

  await f.run(async () => {
    await Equipement.bulkCreate([
      { nom: 'Échographe', service: 'Bloc', statut: 'actif', tenantId: f.tenant.id }, { nom: 'Scialytique', service: 'Bloc', statut: 'hors_service', tenantId: f.tenant.id },
      { nom: 'Pompe', service: ' ', statut: 'en_reparation', tenantId: f.tenant.id }]);
    await PieceRechange.create({ reference: `R${f.tenant.id}`, designation: 'Filtre', quantite_stock: 1, quantite_min: 4 });
  });

  const four = await f.run(() => CfFournisseur.create({ nom: 'Fournisseur A' }));
  await commande(f, { numero: 'A', fournisseurId: four.id, dateCommande: '2026-10-10', datePrevue: '2026-10-20' }, 10, [['2026-10-25', 4], ['2026-11-05', 6]]);
  await commande(f, { numero: 'B', fournisseurId: four.id, dateCommande: '2026-11-12', datePrevue: '2026-12-01' }, 5);
  await commande(f, { numero: 'C', dateCommande: '2026-12-10' }, 2);
  await commande(f, { numero: 'D', dateCommande: '2026-12-10', statut: 'Annulée' }, 50);
  await commande(f, { numero: 'E', dateCommande: '2024-01-10' }, 3); // ancienne, jamais reçue
  await commande(autre, { numero: 'Z', dateCommande: '2026-12-10' }, 7);

  r = await f.run(() => calculerChiffres(f.tenant.id, maintenant));
});
after(async () => { await sequelize.close(); });

test('demandes de travaux : mêmes nombres que le tableau du service, et passé exact', async () => {
  const page = await f.run(async () => calculerTableau(await lignesTableau(f.tenant.id, 'Biomedical'), { depuis: new Date(maintenant - 30 * 86400_000), maintenant }));
  const [x] = de(r.gmao.travaux, '30j');
  assert.equal(x.ouvertes, page.enCours.aFaire + page.enCours.enCours + page.enCours.bloquees);
  assert.deepEqual([x.retard, x.recues, x.terminees], [page.totalRetards, page.periode.recues, page.periode.terminees]);
  assert.deepEqual([x.ouvertes, x.retard, x.pause, x.prises, x.pauseRetard, x.expirees], [3, 2, 1, 1, 1, 1]);
  const [oct] = de(r.gmao.travaux, '2026-10');
  assert.deepEqual([oct.recues, oct.ouvertes, oct.retard, oct.terminees], [2, 2, 1, 0]);
  assert.ok(!('pause' in oct)); // pas d'historique des pauses
  assert.equal(de(r.gmao.travaux, '2026-11')[0].terminees, 1);
});

test('équipements et pièces : état du jour', () => {
  assert.deepEqual(r.gmao.equipements, [
    { service: 'Bloc', total: 2, arret: [{ nom: 'Scialytique', statut: 'hors_service' }] },
    { service: 'Sans service', total: 1, arret: [{ nom: 'Pompe', statut: 'en_reparation' }] }]);
  assert.deepEqual(r.gmao.pieces.map((p) => [p.nom, p.stock, p.min]), [['Filtre', 1, 4]]);
});

test('achats : étape et retard à la fin de chaque période', () => {
  const oct = de(r.achats, '2026-10'), A = oct.find((x) => x.fournisseur === 'Fournisseur A');
  assert.deepEqual([A.etape, A.retard, A.montant12], [2, 1, 10000]); // reçue en partie, en retard
  const nov = de(r.achats, '2026-11').filter((x) => x.fournisseur === 'Fournisseur A');
  assert.deepEqual(nov.map((x) => [x.etape, x.nb, x.retard]), [[1, 1, 0], [3, 1, 0]]); // B commandée, A reçue
  const now = de(r.achats, '30j');
  assert.equal(total(now, 'retard'), 1); // B
  assert.equal(calculerCommande({ datePrevue: '2026-12-01', lignes: [{ id: 1, quantite: 5 }] }).retardLivraison > 0, true);
  assert.equal(total(now, 'montant12'), 17000); // A + B + C : ni annulée, ni autre établissement, ni de 2024
  assert.equal(total(now, 'montantPeriode'), 2000); // C seule
  assert.equal(total(now, 'sansDate'), 2); // C et l'ancienne, toujours en cours
  assert.equal(total(now, 'nb'), 4);
});

test('confidentialité : aucun nom de personne', () => {
  for (const mot of ['Nomsecret', 'Prénomsecret']) assert.ok(!JSON.stringify(r).includes(mot));
});
