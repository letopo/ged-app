// Salle de contrôle (/salle-de-controle) : réservée au super-administrateur,
// chiffres exacts par période (y compris dans le passé), limités à
// l'établissement, et sans nom de personne ni titre de document.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const { default: sequelize } = await import('../../src/config/database.js');
const { calculerDocuments, construirePeriodes } = await import('../../src/utils/salleControle.js');
const { createTenant, makeFactory, authHeaders } = await import('../helpers/fixtures.js');
const { default: app } = await import('../../src/server.js');

const J = 86400_000;
const maintenant = new Date('2026-12-15T12:00:00Z');
const le = (s) => new Date(`${s}T09:00:00Z`);
const DELAI = 'Délai de validation dépassé — expiration automatique';
let f, autre, superadmin, admin, agent, chef, r;

// Document créé à une date, avec ses étapes de signature
async function doc(fab, qui, category, date, status, etapes = []) {
  const d = await fab.document(qui, { category, status });
  await sequelize.query('UPDATE documents SET created_at = :c WHERE id = :id', { replacements: { c: le(date), id: d.id } });
  for (const [i, e] of etapes.entries()) await fab.validator(d, chef, { step: i + 1, ...e });
  return d;
}
const somme = (liste, cle, champ) => liste.filter((x) => r.periodes[x.i].cle === cle).reduce((s, x) => s + x[champ], 0);

before(async () => {
  f = makeFactory(await createTenant());
  autre = makeFactory(await createTenant());
  superadmin = await f.user({ role: 'superadmin' });
  admin = await f.user({ role: 'admin' });
  agent = await f.user();
  chef = await f.user({ firstName: 'Prénomsecret', lastName: 'Nomsecret' });
  await f.poste('kanban', [chef]); // droit d'accès : ne doit pas servir de titre
  await f.poste('comptable', [chef]);
  await f.settings({ lateDays: 2 });

  // Signé en octobre
  await doc(f, agent, 'Factures', '2026-10-05', 'approved', [{ status: 'approved', assignedAt: le('2026-10-05'), validatedAt: le('2026-10-06') }]);
  // Créé en octobre, signé seulement en novembre : en attente ET en retard fin octobre
  await doc(f, agent, 'Factures', '2026-10-20', 'approved', [{ status: 'approved', assignedAt: le('2026-10-20'), validatedAt: le('2026-11-03') }]);
  // Expiré en novembre, jamais renvoyé ; l'étape annulée derrière ne compte pas
  await doc(f, agent, 'Pièce de caisse', '2026-11-10', 'draft', [
    { status: 'expired', comment: DELAI, assignedAt: le('2026-11-10'), deadlineAt: le('2026-11-17') },
    { status: 'expired', comment: "Annulé suite à l'expiration d'une étape précédente" }]);
  // Expiré puis renvoyé et signé dans le même mois : signé
  await doc(f, agent, 'Pièce de caisse', '2026-11-02', 'approved', [
    { status: 'expired', comment: DELAI, assignedAt: le('2026-11-02'), deadlineAt: le('2026-11-09') },
    { status: 'approved', assignedAt: le('2026-11-12'), validatedAt: le('2026-11-13') }]);
  // Aujourd'hui : une attente récente, une ancienne (créée il y a plus de 30 jours), un brouillon
  await doc(f, agent, 'Factures', '2026-12-15', 'pending_validation', [{ status: 'pending', assignedAt: le('2026-12-15') }, { status: 'queued' }]);
  await doc(f, agent, 'Demande de travaux', '2026-11-05', 'pending_validation', [{ status: 'pending', assignedAt: le('2026-11-05') }]);
  await doc(f, agent, null, '2026-12-10', 'draft');
  // Autre établissement : jamais compté
  const voisin = await autre.user();
  await doc(autre, voisin, 'Factures', '2026-12-12', 'approved');

  r = await f.run(() => calculerDocuments(f.tenant.id, maintenant));
});
after(async () => { await f.dropPostes(); await sequelize.close(); });

test('accès : super-administrateur seul', async () => {
  for (const u of [admin, agent]) {
    assert.equal((await request(app).get('/api/salle-controle/documents').set(authHeaders(f.tenant, u))).status, 403);
  }
  assert.equal((await request(app).get('/api/salle-controle/documents').set('Host', f.tenant.domain)).status, 401);
  const ok = await request(app).get('/api/salle-controle/documents').set(authHeaders(f.tenant, superadmin));
  assert.equal(ok.status, 200);
  assert.ok(ok.body.periodes.length >= 1);
});

test('périodes : mois terminés depuis le premier document, puis 30 derniers jours', () => {
  assert.deepEqual(r.periodes.map((p) => p.cle), ['2026-10', '2026-11', '30j']);
  // Douala = UTC+1 : le 31 décembre à 23 h 30 UTC, janvier a commencé
  const nouvelAn = construirePeriodes(le('2024-01-10'), new Date('2026-12-31T23:30:00Z'));
  assert.equal(nouvelAn.at(-2).cle, '2026-12');
  assert.equal(nouvelAn.length, 24);
  assert.deepEqual(construirePeriodes(null, maintenant).map((p) => p.cle), ['30j']);
});

test('mois passés : situation telle qu’elle était à la fin du mois', () => {
  assert.equal(somme(r.crees, '2026-10', 'crees'), 2);
  assert.equal(somme(r.crees, '2026-10', 'signes'), 1);
  assert.equal(somme(r.bloques, '2026-10', 'attente'), 1);
  assert.equal(somme(r.bloques, '2026-10', 'retard'), 1);

  assert.equal(somme(r.crees, '2026-11', 'crees'), 3);
  assert.equal(somme(r.crees, '2026-11', 'signes'), 1); // expiré, renvoyé puis signé
  assert.equal(somme(r.bloques, '2026-11', 'expires'), 1);
  assert.equal(somme(r.bloques, '2026-11', 'attente'), 1); // la demande de travaux
});

test('30 derniers jours : les attentes plus anciennes restent visibles', () => {
  assert.equal(somme(r.crees, '30j', 'crees'), 2);
  assert.equal(somme(r.crees, '30j', 'autres'), 1);
  assert.equal(somme(r.bloques, '30j', 'attente'), 2);
  assert.equal(somme(r.bloques, '30j', 'retard'), 1);
  assert.equal(somme(r.bloques, '30j', 'expires'), 1); // le 17/11, dans les 30 jours
  assert.ok(r.crees.some((c) => c.type === 'Autre')); // sans catégorie
  assert.ok(maintenant - le('2026-11-17') < 30 * J);
});

test('confidentialité : titre du poste seulement, aucun nom', () => {
  assert.deepEqual([...new Set(r.bloques.map((b) => b.poste))], ['comptable']);
  const texte = JSON.stringify(r);
  for (const mot of ['Nomsecret', 'Prénomsecret', 'signataire', chef.id]) assert.ok(!texte.includes(mot), mot);
});
