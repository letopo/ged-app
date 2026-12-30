// Plannings : chaque signature tombe sous l'appellation de la personne, dans un
// cadre assez grand pour un vrai cachet, sans toucher le QR (coin bas droit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLACE_SIGNATURES, poserSignatures, rolesSignature } from '../../../frontend/src/components/schedules/signaturesPdf.js';

const W = 841.89; const H = 595.28;
const CACHET = { largeur: 58 * 72 / 25.4, hauteur: 26 * 72 / 25.4 };
const fauxPdf = () => {
  const textes = [];
  return {
    textes,
    internal: { pageSize: { getWidth: () => W, getHeight: () => H } },
    setFont() {}, setFontSize() {},
    text: (libelle, x, y) => textes.push({ libelle, x, y }),
  };
};

for (const libelles of [['Vu, le Directeur Général'], ['La Directrice des Soins', 'Vu, le Directeur Général'], ['DDS', 'Directeur Médical', 'DG']]) {
  test(`${libelles.length} signature(s) : centrées sous leur libellé, taille d'un cachet`, () => {
    const pdf = fauxPdf(); const y = H - PLACE_SIGNATURES;
    const zones = poserSignatures(pdf, { libelles, y, xGauche: 24 });
    assert.deepEqual(pdf.textes.map((t) => t.libelle), libelles);
    zones.forEach((z, i) => {
      assert.equal(z.index, i + 1);
      assert.ok(Math.abs(z.x + z.width / 2 - pdf.textes[i].x) < 0.01);
      assert.ok(z.y + z.height < H - y, 'le cadre est sous le libellé');
      assert.ok(z.width >= CACHET.largeur && z.height >= CACHET.hauteur);
      assert.ok(z.y > 0 && z.x + z.width <= W - 70, 'dans la page, hors du QR');
      if (i) assert.ok(z.x >= zones[i - 1].x + zones[i - 1].width);
    });
  });
}

test('les rôles suivent l’ordre du circuit', () => {
  const validations = [{ validatorRole: 'dg', validationOrder: 2 }, { validatorRole: 'dds', validationOrder: 1 }];
  assert.deepEqual(rolesSignature({ validations }, ['dg']), ['dds', 'dg']);
  assert.deepEqual(rolesSignature({}, ['dg']), ['dg']);
});
