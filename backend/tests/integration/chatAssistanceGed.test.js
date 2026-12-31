// Assistance › questions sur les documents de la GED : calculées par la GED avec
// les droits de la personne, sans passer par l'IA (adresse injoignable exprès).
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { BrouillardJour, BrouillardMois } from '../../src/models/BrouillardCaisse.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');

const NOM_SERVICE = `Radio${Date.now()}`; // nom unique dans toute la base
let f; let autre; let root; let admin; let direction; let dga; let agent; let voisin; let signataire; let sec;
const as = (u, x = f) => authHeaders(x.tenant, u);
const regler = (x, u, access) => request(app).put('/api/integrations/assistant').set(as(u, x)).send({ enabled: true, config: { url: 'http://127.0.0.1:9', model: 'petit', access } });
const conv = new Map();
async function demander(u, content, x = f) {
  if (!conv.has(u.id)) conv.set(u.id, { id: (await request(app).post('/api/chat/assistant').set(as(u, x))).body.data.id, n: 1 });
  const c = conv.get(u.id);
  await request(app).post(`/api/chat/conversations/${c.id}/messages`).set(as(u, x)).send(typeof content === 'string' ? { content } : content);
  c.n += 1;
  for (let i = 0; i < 100; i += 1) {
    const r = (await request(app).get(`/api/chat/conversations/${c.id}/messages`).set(as(u, x))).body.data.filter((m) => m.is_assistant);
    if (r.length >= c.n) return r[c.n - 1].content;
    await new Promise((ok) => setTimeout(ok, 40));
  }
  throw new Error('pas de réponse');
}

before(async () => {
  f = makeFactory(await createTenant());
  autre = makeFactory(await createTenant());
  [root, admin, direction, dga, agent, voisin, signataire] = await Promise.all([
    f.user({ role: 'superadmin' }), f.user({ role: 'admin' }), f.user({ role: 'director' }), f.user({ role: 'validator' }), f.user(), f.user(), f.user({ role: 'validator', firstName: 'Paul', lastName: 'Signeur' })]);
  await f.poste('dga', [dga]);
  sec = await f.service(NOM_SERVICE);
  await f.member(agent, sec);

  const pc = { category: 'Pièce de caisse', status: 'approved' };
  const d1 = await f.document(agent, { ...pc, title: 'Pièce de caisse - ÉLOÏSE NGÔ', metadata: { numero: 'PC-2026-1774', concerne: 'Achat papier' } });
  await f.validator(d1, signataire, { status: 'approved', validatedAt: new Date('2026-11-10T10:00:00Z') });
  const d2 = await f.document(voisin, { ...pc, title: 'Pièce de caisse - secret voisin' });
  await f.validator(d2, signataire, { status: 'approved', validatedAt: new Date('2026-10-10T10:00:00Z') });
  await f.document(agent, { status: 'rejected', category: 'Factures', title: 'Facture 100% [test]|x' });
  const d3 = await f.document(agent, { status: 'pending_validation', category: 'Factures', title: 'Facture GLOBAL' });
  await f.validator(d3, signataire, { assignedAt: new Date(Date.now() - 9 * 86_400_000) });
  const d4 = await f.document(voisin, { status: 'pending_validation', category: 'RH', title: 'Note du voisin' });
  await f.validator(d4, admin, { assignedAt: new Date() });
  const ailleurs = await autre.user();
  await autre.document(ailleurs, { ...pc, title: 'Autre établissement' });
  assert.equal((await regler(f, root, 'tous')).status, 200);
});
after(async () => { await f.dropPostes(); await sequelize.close(); });

test('compter : le superadmin voit tout son établissement, l\'agent ses documents', async () => {
  const q = 'combien de document sont valider sur la GED depuis sa mise en service';
  assert.match(await demander(root, q), /^2 documents validés\.[\s\S]*Pièce de caisse : 2[\s\S]*depuis le premier document/);
  assert.match(await demander(agent, q), /^1 document validé\.[\s\S]*droit de voir/);
  assert.match(await demander(voisin, 'Combien de factures ?'), /^Aucun document trouvé/);
  // Date de validation, et suite de question
  assert.match(await demander(root, 'Combien de documents validés en novembre 2026 ?'), /^1 document validé[\s\S]*validés du 01\/11\/2026 au 30\/11\/2026/);
  assert.match(await demander(root, 'et en octobre 2026 ?'), /^1 document validé[\s\S]*01\/10\/2026/);
  assert.match(await demander(root, 'et en septembre 2026 ?'), /^Aucun document validé/);
  assert.match(await demander(signataire, 'combien de documents j\'ai signés en novembre 2026'), /^1 document\.[\s\S]*signés par vous/);
  for (const d of ['type', 'mois', 'état', 'service']) assert.match(await demander(root, `Combien de documents par ${d} ?`), /^5 documents\.\n•/, d);
  assert.match(await demander(root, `Combien de documents pour ${NOM_SERVICE} ?`), /^3 documents\.[\s\S]*service Radio/);
});

test('en attente : chez qui, depuis quand, selon les droits', async () => {
  const tout = await demander(root, 'Quels documents attendent une signature ?');
  assert.match(tout, /^2 documents attendent[\s\S]*Paul Signeur : 1 \(le plus ancien : 9 jours\)[\s\S]*Facture GLOBAL\]\] — Paul Signeur, 9 jours/);
  const mien = await demander(agent, 'Quels documents attendent une signature ?');
  assert.match(mien, /^1 document attend /);
  assert.doesNotMatch(mien, /voisin/);
  assert.match(await demander(root, 'documents en attente depuis plus de 5 jours'), /^1 document attend /);
  assert.match(await demander(root, 'documents en attente chez Signeur'), /^1 document attend /);
  assert.match(await demander(signataire, 'Que dois-je signer ?'), /^1 document attend [\s\S]*à signer par vous/);
  assert.match(await demander(root, 'documents en attente chez le DGA'), /^Aucun document[\s\S]*à signer par : dga/);
});

test('délai dépassé : compté à part des brouillons', async () => {
  const d = await f.document(agent, { title: 'Courrier oublié', category: 'RH' });
  await f.validator(d, signataire, { status: 'expired' });
  await f.document(agent, { title: 'Vrai brouillon', category: 'RH' });
  assert.match(await demander(root, 'combien de brouillons dans la GED'), /^1 brouillon\./);
  assert.match(await demander(root, 'combien de documents au délai dépassé'), /^1 document au délai/);
  assert.match(await demander(root, 'Combien de documents par état ?'), /délai de signature dépassé : 1[\s\S]*brouillons : 1|brouillons : 1[\s\S]*délai de signature dépassé : 1/);
  assert.match(await demander(root, 'Quels documents attendent une signature ?'), /À part : 1 document dont le délai/);
  assert.match(await demander(agent, 'trouve Courrier oublié dans les documents'), /délai de signature dépassé, /);
});

test('retrouver : accents, numéro saisi, lien ; rien sur le document d\'un autre', async () => {
  assert.match(await demander(agent, 'trouve la pièce de caisse de Eloise Ngo'), /^1 document trouvé[\s\S]*\[\[doc:[0-9a-f-]{36}\|Pièce de caisse - ÉLOÏSE NGÔ\]\] — validé/);
  assert.match(await demander(agent, 'où est le document PC-2026-1774 ?'), /^1 document trouvé/);
  assert.match(await demander(agent, 'trouve la pièce de caisse secret'), /^Je n’ai rien trouvé/);
  assert.match(await demander(agent, 'cherche la facture 100'), /\|Facture 100%  test  x\]\]/);
});

test('brouillard de caisse : état réel pour qui a le module, sinon ses documents visibles', async () => {
  const jourIso = (n) => new Date(Date.now() + 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);
  const fr = (n) => jourIso(n).split('-').reverse().join('/');
  const q = 'et le brouillard de caisse a deja ete effectuer par la comtable?';
  assert.match(await demander(root, q), /pas encore envoyé\. Aucun n’a encore/);
  await f.run(async () => {
    const m = await BrouillardMois.create({ tenantId: f.tenant.id, annee: 2026, mois: 12 });
    const d = await f.document(voisin, { title: 'Brouillard B1', category: 'Brouillard de caisse', status: 'approved' });
    await BrouillardJour.create({ tenantId: f.tenant.id, moisId: m.id, date: jourIso(1), journal: 'caisse', documentId: d.id, envoyeAt: new Date(), envoyeParNom: 'Anne Essai' });
    await BrouillardJour.create({ tenantId: f.tenant.id, moisId: m.id, date: jourIso(2), journal: 'caisse' }); // folio repris, rien d'envoyé
  });
  const r = await demander(root, q);
  assert.ok(r.includes(`n’est pas encore envoyé. Le dernier envoyé est celui du ${fr(1)} par Anne Essai, le `), r);
  assert.ok(r.includes(`• ${fr(2)} — folio de la caissière : pas commencé ; brouillard : pas envoyé en signature`), r);
  assert.match(await demander(root, 'et hier ?'), /^Oui : le brouillard[\s\S]*par Anne Essai[\s\S]*signé/);
  assert.match(await demander(root, 'le brouillard de caisse du 02/01/2026 est-il fait ?'), /^Non : /);
  // Sans le poste : rien de plus que ses propres documents
  assert.match(await demander(agent, q), /^Je n’ai rien trouvé/);
  assert.match(await demander(voisin, q), /^1 document trouvé[\s\S]*Brouillard B1/);
});

test('hors de portée : dit qu\'elle n\'a pas l\'information, sans appeler l\'IA', async () => {
  assert.match(await demander(agent, 'Combien de malades avons-nous reçus ?'), /pas accès à cette information[\s\S]*Combien de documents/);
  assert.match(await demander(agent, 'Quel est le montant des pièces de caisse ?'), /additionner/);
  assert.match(await demander(agent, 'combien de factures dans Sage ?'), /pas encore accès à Sage/);
  assert.match(await demander(agent, 'Combien de documents validés au dernier trimestre ?'), /pas compris la période/);
  assert.match(await demander(agent, 'Bonjour'), /serveur d’IA ne répond pas/);
});

test('accès « direction » : admin, rôle directeur, poste DGA ; pas les autres', async () => {
  await regler(f, root, 'direction');
  const dispo = async (u) => (await request(app).get('/api/chat/assistant').set(as(u))).body.available;
  assert.deepEqual(await Promise.all([admin, direction, dga, agent, signataire].map(dispo)), [true, true, true, false, false]);
  await regler(f, root, 'admins');
  assert.deepEqual(await Promise.all([admin, direction, dga].map(dispo)), [true, false, false]);
});
