// Bon de commande signé → commande du suivi, et reprise des bons déjà signés.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Document, Service, ServiceMember, TenantModule } from '../../src/models/index.js';
import { CfAccesService, CfCommande, CfDocument, CfFournisseur, CfLigne } from '../../src/models/CommandesFournisseurs.js';
import { invalidateTenantModules } from '../../src/utils/tenantModules.js';
import { cleFournisseur, commandeRessemblante, lireBonCommande, trouverFournisseur } from '../../src/utils/bonsCommandeSuivi.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');

let f; let agent; let collegue; let etranger; let dg; let sv;
before(async () => {
  f = makeFactory(await createTenant());
  [agent, collegue, etranger, dg] = [await f.user({ role: 'validator' }), await f.user({ role: 'validator' }), await f.user({ role: 'validator' }), await f.user({ role: 'director' })];
  await f.run(async () => {
    sv = await Service.create({ name: `Technique ${Date.now()}` });
    for (const u of [agent, collegue]) await ServiceMember.create({ serviceId: sv.id, userId: u.id, fonction: 'Major', isActive: true });
    await CfAccesService.create({ serviceId: sv.id, tvaDefaut: 0 });
    await TenantModule.findOrCreate({ where: { tenantId: f.tenant.id, moduleKey: 'commandes' }, defaults: { tenantId: f.tenant.id, moduleKey: 'commandes', enabled: true, granted: true } });
  });
  invalidateTenantModules(f.tenant.id);
});
after(async () => { await sequelize.close(); });

const bon = (numero, nom, prix, extra = {}) => ({
  numeroCommande: numero, date: '2026-12-31', objet: 'Achat', tvaRate: 19.25, conditionPaiement: 'Virement', serviceDemandeur: '',
  fournisseur: { name: nom, phone: '600', address: 'Douala' }, livraison: { datePrevue: '2027-01-10' },
  lines: [{ ref: 'A1', designation: 'Onduleur', quantite: 2, unite: 'U', prixUnitaire: String(prix), remise: 1000 }, { designation: '', quantite: 1, prixUnitaire: 0 }], ...extra,
});
const doc = (auteur, metadata, extra = {}) => f.document(auteur, { category: 'Bon de commande', title: 'BC', status: 'pending_validation', metadata, ...extra });
const commandes = () => f.run(() => CfCommande.findAll({ where: { serviceId: sv.id }, order: [['createdAt', 'ASC']] }));
const liens = (d) => f.run(() => CfDocument.findAll({ where: { documentId: d.id } }));
const url = () => `/api/commandes-fournisseurs/services/${sv.id}/bons-commande`;
const lister = (u) => request(app).get(url()).set(authHeaders(f.tenant, u));
const reprendre = (u, choix) => request(app).post(url()).set(authHeaders(f.tenant, u)).send({ choix });
async function attendre(cond) { for (let i = 0; i < 60; i += 1) { if (await cond()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; }
const signer = async (d) => {
  const t = await f.validator(d, dg, { step: 1, status: 'pending' });
  const r = await request(app).put(`/api/workflows/${t.id}/validate`).set(authHeaders(f.tenant, dg)).send({ status: 'approved', validationType: 'simple' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
};

test('noms de fournisseurs : les vraies variantes se rejoignent, pas les autres', () => {
  assert.equal(cleFournisseur('Global Soft and Communication'), cleFournisseur('Global Soft & Communication Sarl'));
  assert.equal(cleFournisseur('ETS NSP '), cleFournisseur('Ets NSP SERVICES'));
  const connus = [{ nom: 'DNI-TECH Solutions' }, { nom: 'RV Service' }];
  assert.equal(trouverFournisseur('DNI TECH SOLUTIONS SA', connus), connus[0]);
  assert.equal(trouverFournisseur('DNI-TECH', connus), connus[0]);
  assert.equal(trouverFournisseur('Metal Construction', connus), null);
  assert.equal(trouverFournisseur('', connus), null);
});

test('commande saisie sans la remise du bon : reconnue quand même', () => {
  const b = lireBonCommande({ metadata: bon('BC-2026-9', 'Maison Alpha', 80000) });
  assert.deepEqual([b.montantHt, b.montantBrut], [159000, 160000]);
  const c = { id: 'c', numero: 'BC-2026-007', statut: 'Reçue', dateCommande: '2026-12-20', fournisseurId: 'f', montantHt: 160000, aUnBon: false };
  const connus = [{ id: 'f', nom: 'Maison Alpha Sarl' }];
  assert.equal(commandeRessemblante(b, [c], connus).id, 'c');
  assert.equal(commandeRessemblante(b, [{ ...c, montantHt: 150000 }], connus), null);
  assert.equal(commandeRessemblante(b, [{ ...c, dateCommande: '2026-01-02' }], connus), null);
});

test('dernière signature : la commande est créée avec fournisseur, articles et PDF lié', async () => {
  const d = await doc(agent, bon('BC-2026-5576', 'Global Soft and Communication', 80000));
  await signer(d);
  assert.ok(await attendre(async () => (await liens(d)).length === 1), 'commande non créée');
  const [c] = await commandes();
  assert.deepEqual([c.numero, c.bonCommandeId, c.statut, c.tvaPct, c.datePrevue, c.createdBy], ['BC-2026-5576', d.id, 'À commander', 19.25, '2027-01-10', agent.id]);
  const l = await f.run(() => CfLigne.findAll({ where: { commandeId: c.id } }));
  assert.deepEqual(l.map((x) => [x.designation, x.quantite, x.prixUnitaireHt]), [['Onduleur', 2, 79500]]);
  assert.equal((await f.run(() => CfFournisseur.findByPk(c.fournisseurId))).nom, 'Global Soft and Communication');
  // Le n° au hasard de la GED ne décale pas la numérotation du suivi
  const liste = await request(app).get(`/api/commandes-fournisseurs/services/${sv.id}/commandes`).set(authHeaders(f.tenant, collegue));
  assert.match(liste.body.prochainNumero, /-001$/);
});

test('même n° : un autre achat a sa commande, le même bon fusionné est seulement lié', async () => {
  const avant = (await commandes()).length;
  const autre = await doc(agent, bon('BC-2026-5576', 'RV Service', 5000));
  await autre.update({ status: 'approved' });
  assert.ok(await attendre(async () => (await liens(autre)).length === 1));
  const fusion = await doc(agent, bon('BC-2026-5576', 'Global Soft & Communication Sarl', 80000));
  await fusion.update({ status: 'approved' });
  assert.ok(await attendre(async () => (await liens(fusion)).length === 1));
  const c = await commandes();
  assert.equal(c.length, avant + 1);
  assert.equal(c.at(-1).numero, 'BC-2026-5576-2');
  assert.equal((await liens(fusion))[0].commandeId, c[0].id);
});

test('refusé, scan sans lignes ou service inconnu : rien n’est créé', async () => {
  const avant = (await commandes()).length;
  await (await doc(agent, bon('BC-2026-1', 'X Y', 10))).update({ status: 'rejected' });
  await (await doc(agent, {})).update({ status: 'approved' });
  await (await doc(etranger, bon('BC-2026-2', 'X Y', 10))).update({ status: 'approved' });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await commandes()).length, avant);
});

test('bons déjà signés : proposés à qui peut les lire, liés, ajoutés ou écartés', async () => {
  const saisie = await f.run(async () => {
    const four = await CfFournisseur.create({ nom: 'Papeterie Centrale' });
    const c = await CfCommande.create({ serviceId: sv.id, numero: 'BC-2026-007', dateCommande: '2026-12-20', fournisseurId: four.id, statut: 'Reçue', tvaPct: 0 });
    await CfLigne.create({ commandeId: c.id, numero: 1, designation: 'Rouleaux', quantite: 1, prixUnitaireHt: 59000 });
    return c;
  });
  const [a, b, x] = [await doc(agent, bon('BC-2026-3000', 'PAPETERIE CENTRALE SARL', 30000), { status: 'approved' }),
    await doc(agent, bon('BC-2026-3001', 'Autre Maison', 7000), { status: 'approved' }), await doc(agent, bon('BC-2026-3002', 'Autre Maison', 9000), { status: 'approved' })];
  assert.equal((await lister(etranger)).status, 403);
  assert.deepEqual((await lister(collegue)).body.bons, []); // documents personnels d'un collègue : rien n'est dévoilé
  const { bons } = (await lister(agent)).body;
  const de = (d) => bons.find((k) => k.documentId === d.id);
  assert.equal(de(a).semblable.numero, 'BC-2026-007');
  assert.equal(de(b).semblable, null);
  assert.equal(de(b).montantTtc, Math.round(13000 * 1.1925));
  const refus = await reprendre(collegue, [{ documentId: b.id, action: 'creer' }]);
  assert.deepEqual([refus.body.creees, refus.body.passees], [0, 1]);
  const r = await reprendre(agent, [{ documentId: a.id, action: 'lier', commandeId: saisie.id }, { documentId: b.id, action: 'creer' }, { documentId: x.id, action: 'ignorer' }]);
  assert.deepEqual([r.status, r.body.liees, r.body.creees, r.body.ignorees], [200, 1, 1, 1], JSON.stringify(r.body));
  assert.equal((await liens(a))[0].commandeId, saisie.id);
  assert.deepEqual((await lister(agent)).body.bons, []);
  assert.equal((await f.run(() => Document.findByPk(x.id))).status, 'approved');
});
