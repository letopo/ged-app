// Demandes de travaux : copie pour information (Biomédical → chef de la Pharmacie)
import test from 'node:test';
import assert from 'node:assert/strict';
import { servicesEnCopie } from '../../src/utils/dtCopieInformation.js';

const dt = (type) => ({ category: 'Demande de travaux', metadata: { type } });

test('seules les demandes Biomédical sont mises en copie à la Pharmacie', () => {
  assert.deepEqual(servicesEnCopie(dt('Biomedical')), ['Pharmacie']);
  assert.deepEqual(servicesEnCopie(dt('MG')), []);
  assert.deepEqual(servicesEnCopie(dt('Informatique')), []);
  assert.deepEqual(servicesEnCopie({ category: 'Demande d’achat', metadata: { type: 'Biomedical' } }), []);
  assert.deepEqual(servicesEnCopie({ category: 'Demande de travaux' }), []);
  assert.deepEqual(servicesEnCopie(null), []);
});
