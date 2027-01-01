// Demandes de travaux Biomédical ↔ équipements de la GMAO : choix, correction,
// intervention créée dans la fiche de vie.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Document, Equipement, Intervention } from '../../src/models/index.js';
import { metadataAvecEquipements, enregistrerInterventions } from '../../src/utils/dtEquipement.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');
let f, autre, demandeur, technicien, biomed, moniteur, bistouri, etranger;

before(async () => {
  f = makeFactory(await createTenant());
  autre = makeFactory(await createTenant());
  demandeur = await f.user();
  technicien = await f.user();
  biomed = await f.service();
  await f.member(technicien, biomed);
  const eq = (fab, attrs) => fab.run(() => Equipement.create({ tenantId: fab.tenant.id, service: 'Bloc', ...attrs }));
  moniteur = await eq(f, { nom: 'Moniteur', marque: 'Philips', numero_serie: 'SN1', emplacement: 'Salle 2', notes: 'interne', fournisseur: 'X' });
  bistouri = await eq(f, { nom: 'Bistouri' });
  etranger = await eq(autre, { nom: 'Ailleurs' });
});
after(() => sequelize.close());

const h = (u) => authHeaders(f.tenant, u);
const interventions = (documentId) => f.run(() => Intervention.findAll({ where: { document_id: documentId }, order: [['id', 'ASC']] }));
const lire = (id) => f.run(() => Document.findByPk(id));
const demande = async (metadata = {}) => {
  const doc = await f.document(demandeur, {
    category: 'Demande de travaux', status: 'in_progress',
    metadata: { type: 'Biomedical', motif: 'Écran noir', demandeur: 'A B', service: 'Bloc', priorite: 'urgente', ...metadata },
  });
  const etape = await f.validator(doc, technicien, { poolServiceId: biomed.id });
  return { doc, etape };
};
const attendre = async (fn) => {
  for (let i = 0; i < 50; i++) { const r = await fn(); if (r) return r; await new Promise((ok) => setTimeout(ok, 100)); }
  return null;
};

test('la liste est ouverte à tout compte connecté, sans les données internes de la GMAO', async () => {
  const r = await request(app).get('/api/workflows/dt/equipements').set(h(demandeur));
  assert.equal(r.status, 200);
  assert.equal(r.body.actif, true);
  assert.deepEqual(r.body.equipements.map((e) => e.nom), ['Bistouri', 'Moniteur']);
  assert.deepEqual(Object.keys(r.body.equipements[0]).sort(), ['emplacement', 'id', 'marque', 'modele', 'nom', 'numeroSerie', 'service', 'statut']);
  assert.equal((await request(app).get('/api/workflows/dt/equipements').set('Host', f.tenant.domain)).status, 401);
  assert.equal((await request(app).get('/api/gmao/equipements').set(h(demandeur))).status, 403);
});

test('à l’envoi : équipements relus en base, faux et d’un autre hôpital écartés', async () => {
  const m = (meta) => f.run(() => metadataAvecEquipements(f.tenant.id, meta));
  const a = await m({ type: 'Biomedical', equipements: [{ id: moniteur.id, nom: 'Faux nom' }, { id: etranger.id }, { id: 'x' }, null, { id: moniteur.id }] });
  assert.deepEqual(a.equipements, [{ id: moniteur.id, nom: 'Moniteur', marque: 'Philips', modele: null, numeroSerie: 'SN1', emplacement: 'Salle 2', service: 'Bloc' }]);
  assert.deepEqual(await m({ type: 'Biomedical', equipements: [], equipementHorsListe: { nom: ' Pousse-seringue ' } }), { type: 'Biomedical', equipementHorsListe: { nom: 'Pousse-seringue' } });
  assert.deepEqual(await m({ type: 'MG', equipements: [{ id: moniteur.id }] }), { type: 'MG' });
});

test('le service corrige l’équipement ; le demandeur ne le peut pas', async () => {
  const { doc } = await demande({ equipementHorsListe: { nom: null } });
  const put = (u, body) => request(app).put(`/api/workflows/dt/${doc.id}/equipements`).set(h(u)).send(body);
  assert.equal((await put(demandeur, { equipements: [{ id: moniteur.id }] })).status, 403);
  assert.equal((await put(technicien, { equipements: [{ id: etranger.id }] })).status, 400);
  const r = await put(technicien, { equipements: [{ id: moniteur.id }] });
  assert.equal(r.status, 200);
  const d = await lire(doc.id);
  assert.equal(d.metadata.equipements[0].nom, 'Moniteur');
  assert.equal(d.metadata.equipementHorsListe, undefined);
  assert.equal(d.metadata.motif, 'Écran noir');
});

test('le rapport validé crée l’intervention ; un nouveau rapport la complète sans doublon', async () => {
  const { doc, etape } = await demande({ equipements: [{ id: moniteur.id, nom: 'Moniteur', numeroSerie: 'SN1' }] });
  const r = await request(app).put(`/api/workflows/${etape.id}/validate`).set(h(technicien))
    .send({ status: 'approved', intervention: { travaux: 'Carte changée', resultat: 'repare', pieces: 'Carte', dureeMinutes: 90 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [iv] = await attendre(async () => { const l = await interventions(doc.id); return l.length && l; });
  assert.equal(iv.equipement_id, moniteur.id);
  assert.equal(iv.type, 'corrective'); assert.equal(iv.statut, 'terminee'); assert.equal(iv.priorite, 'urgent');
  assert.equal(iv.description, 'Écran noir'); assert.equal(iv.actions_effectuees, 'Carte changée');
  assert.equal(iv.pieces_remplacees, 'Carte'); assert.equal(iv.duree_reelle, 1.5);
  assert.equal(iv.technicien_id, technicien.id); assert.equal(iv.signale_par, 'A B — Bloc');
  let d = await lire(doc.id);
  assert.equal(d.metadata.intervention.numeroSerie, 'SN1');

  await f.run(() => d.update({ metadata: { ...d.metadata, confirmation: { statut: 'refusee' } } }));
  const n = await request(app).post(`/api/workflows/dt/${doc.id}/rapport`).set(h(technicien))
    .send({ intervention: { travaux: 'Alimentation changée', resultat: 'repare', dureeMinutes: 30 } });
  assert.equal(n.status, 200, JSON.stringify(n.body));
  const apres = await interventions(doc.id);
  assert.equal(apres.length, 1);
  assert.equal(apres[0].id, iv.id);
  assert.match(apres[0].actions_effectuees, /Carte changée[\s\S]*Alimentation changée/);
  assert.equal(apres[0].duree_reelle, 2);

  // Correction après coup : la ligne passe au bon équipement
  await request(app).put(`/api/workflows/dt/${doc.id}/equipements`).set(h(technicien)).send({ equipements: [{ id: bistouri.id }] });
  const corrige = await interventions(doc.id);
  assert.deepEqual(corrige.map((x) => [x.id, x.equipement_id]), [[iv.id, bistouri.id]]);

  // Demande supprimée : la fiche de vie garde l'intervention
  await sequelize.query('DELETE FROM documents WHERE id = :id', { replacements: { id: doc.id } });
  assert.equal((await f.run(() => Intervention.findByPk(iv.id))).document_id, null);
});

test('deux équipements : deux fiches de vie, même en double appel ; hors liste : aucune', async () => {
  const intervention = { travaux: 'Réglage', resultat: 'repare', dureeMinutes: 20, le: new Date().toISOString(), par: technicien.id };
  const { doc } = await demande({ equipements: [{ id: moniteur.id }, { id: bistouri.id }], intervention, interventions: [intervention] });
  await Promise.all([1, 2, 3].map(() => f.run(() => enregistrerInterventions(doc.id))));
  const l = await interventions(doc.id);
  assert.equal(l.length, 2);
  assert.match(l[0].observations, /commune à 2 équipements/);
  assert.equal(l[0].duree_reelle, 0.33);
  const { doc: sans } = await demande({ equipementHorsListe: { nom: 'Lampe' }, intervention, interventions: [intervention] });
  assert.equal(await f.run(() => enregistrerInterventions(sans.id)), 0);
});

test('module GMAO coupé : rien à choisir, rien d’enregistré', async () => {
  const g = makeFactory(await createTenant({ modules: ['travaux'] }));
  const u = await g.user();
  const r = await request(app).get('/api/workflows/dt/equipements').set(authHeaders(g.tenant, u));
  assert.deepEqual({ actif: r.body.actif, equipements: r.body.equipements }, { actif: false, equipements: [] });
  assert.deepEqual(await g.run(() => metadataAvecEquipements(g.tenant.id, { type: 'Biomedical', equipementHorsListe: {} })), { type: 'Biomedical' });
});
