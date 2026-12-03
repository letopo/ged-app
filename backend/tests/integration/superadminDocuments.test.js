// Documents émis par le super-admin (03/12/2026) : visibles seulement par
// l'auteur, le circuit de validation, les destinataires d'une transmission et les
// super-admins. Les admins et le DG n'ont plus leur accès général, y compris aux
// documents qui en découlent (pièce de caisse créée par le comptable, etc.).
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import request from 'supertest';
import sequelize from '../../src/config/database.js';
import { Document } from '../../src/models/index.js';
import { hasDocumentReadAccess, buildDocumentAccessWhere, hasAdminRightsOn } from '../../src/utils/documentVisibility.js';
import { createTenant, makeFactory, authHeaders } from '../helpers/fixtures.js';

const { default: app } = await import('../../src/server.js');

let f;
let u;
let d;

before(async () => {
  f = makeFactory(await createTenant());
  const [superadmin, autreSuperadmin, comptable, dg, caissiere, destinataire, admin, adminDansCircuit, director, agent] = await Promise.all([
    f.user({ role: 'superadmin' }), f.user({ role: 'superadmin' }), f.user(), f.user({ role: 'director' }), f.user(), f.user(),
    f.user({ role: 'admin' }), f.user({ role: 'admin' }), f.user({ role: 'director' }), f.user(),
  ]);
  u = { superadmin, autreSuperadmin, comptable, dg, caissiere, destinataire, admin, adminDansCircuit, director, agent };
  const source = await f.document(superadmin, { title: 'Demande du super-admin', status: 'approved' });
  // Pièce de caisse créée par le comptable à partir du document du super-admin
  const piece = await f.document(comptable, { category: 'Pièce de caisse', linkedDocumentId: source.id, status: 'approved' });
  // Document qui découle de la pièce (2e niveau)
  const annexe = await f.document(caissiere, { linkedDocumentId: piece.id });
  const ordinaire = await f.document(agent);
  d = { source, piece, annexe, ordinaire };
  await f.validator(source, dg);
  await f.validator(source, comptable, { step: 2 });
  await f.validator(piece, caissiere);
  await f.validator(piece, adminDansCircuit, { step: 2 });
  await f.transmit(source, superadmin, destinataire);
});
after(() => sequelize.close());

const EXPECTED = {
  superadmin: ['source', 'piece', 'annexe', 'ordinaire'],
  autreSuperadmin: ['source', 'piece', 'annexe', 'ordinaire'],
  comptable: ['source', 'piece'], // circuit du document + auteur de la pièce
  dg: ['source', 'ordinaire'], // DG : tout sauf le super-admin, hors son circuit
  caissiere: ['piece', 'annexe'],
  destinataire: ['source'],
  admin: ['ordinaire'], // hors circuit : ne voit plus rien du super-admin
  adminDansCircuit: ['piece', 'ordinaire'],
  director: ['ordinaire'],
  agent: ['ordinaire'],
};

for (const [who, expected] of Object.entries(EXPECTED)) {
  test(`${who} : lit exactement ${expected.join(', ')}`, async () => {
    const user = u[who];
    await f.run(async () => {
      for (const [name, doc] of Object.entries(d)) {
        assert.equal(await hasDocumentReadAccess(doc, user), expected.includes(name), `hasDocumentReadAccess(${name})`);
      }
      const where = await buildDocumentAccessWhere(user);
      const ids = Object.values(d).map((x) => x.id);
      const rows = await Document.findAll({ where: where ? { [Op.and]: [{ id: ids }, where] } : { id: ids }, attributes: ['id'] });
      const listed = Object.entries(d).filter(([, doc]) => rows.some((r) => r.id === doc.id)).map(([name]) => name).sort();
      assert.deepEqual(listed, [...expected].sort(), 'buildDocumentAccessWhere');
    });
  });
}

test('document chargé sans ses liens : la protection tient quand même', async () => {
  await f.run(async () => {
    const partiel = await Document.findByPk(d.piece.id, { attributes: ['id', 'title'] });
    assert.equal(await hasDocumentReadAccess(partiel, u.admin), false);
    assert.equal(await hasDocumentReadAccess(partiel, u.caissiere), true);
  });
});

test('droits d’admin : réservés aux super-admins sur les documents du super-admin', async () => {
  await f.run(async () => {
    assert.equal(await hasAdminRightsOn(d.source, u.admin), false);
    assert.equal(await hasAdminRightsOn(d.piece, u.admin), false);
    assert.equal(await hasAdminRightsOn(d.ordinaire, u.admin), true);
    assert.equal(await hasAdminRightsOn(d.piece, u.adminDansCircuit), false); // lit et valide, mais ne supprime pas
    assert.equal(await hasAdminRightsOn(d.source, u.autreSuperadmin), true);
    assert.equal(await hasAdminRightsOn(d.source, u.agent), false);
  });
});

test('HTTP : un admin hors circuit ne peut ni ouvrir, ni lister, ni archiver, ni supprimer', async () => {
  const as = authHeaders(f.tenant, u.admin);
  for (const doc of [d.source, d.piece]) {
    const r = await request(app).get(`/api/documents/${doc.id}`).set(as);
    assert.ok([403, 404].includes(r.status), `GET ${doc.title} → ${r.status}`);
    const w = await request(app).get(`/api/workflows/document/${doc.id}`).set(as);
    assert.ok([403, 404].includes(w.status), `circuit → ${w.status}`);
  }
  const list = await request(app).get('/api/documents').set(as);
  assert.equal(list.status, 200);
  const ids = JSON.stringify(list.body);
  assert.ok(!ids.includes(d.source.id) && !ids.includes(d.piece.id) && !ids.includes(d.annexe.id), 'liste');
  assert.ok(ids.includes(d.ordinaire.id), 'les autres documents restent listés');
  assert.equal((await request(app).patch(`/api/documents/${d.source.id}/archive`).set(as)).status, 403);
  assert.equal((await request(app).delete(`/api/documents/${d.piece.id}`).set(as)).status, 403);
  await f.run(async () => assert.ok(await Document.findByPk(d.piece.id), 'la pièce existe toujours'));
});

test('HTTP : le super-admin et le circuit ouvrent toujours le document', async () => {
  for (const [user, doc] of [[u.superadmin, d.piece], [u.dg, d.source], [u.caissiere, d.piece]]) {
    const r = await request(app).get(`/api/documents/${doc.id}`).set(authHeaders(f.tenant, user));
    assert.equal(r.status, 200, `${doc.title}`);
  }
});
