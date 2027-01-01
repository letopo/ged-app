// Assistance : comprendre une question sur les documents de la GED, sans IA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserQuestion, comprendreConversation, lirePeriode, normaliser } from '../../src/utils/assistanceQuestions.js';

const maintenant = new Date('2026-12-30T09:00:00Z'); // mercredi
const ctx = {
  types: ['Pièce de caisse', 'Autre', 'Demande de travaux', 'Demande de permission', 'Ordre de mission', 'RH', 'Factures', 'Bon de commande', 'Bon de commande interne', 'Demande de besoin'],
  services: ['SAU', 'Pharmacie', 'Biomédical', 'MG', 'Informatique', 'Bloc Opératoire', 'Direction'],
  maintenant,
};
const a = (q) => analyserQuestion(q, ctx);
const garde = (o, attendu) => assert.deepEqual(Object.fromEntries(Object.keys(attendu).map((k) => [k, o[k]])), attendu);

test('la question posée par l\'hôpital', () => {
  garde(a('combien de document sont valider sur la GED depuis sa mise en service'), { outil: 'compter', etat: 'valide', type: null, service: null, periode: null, mots: [] });
});

test('compter : état, type, service, détail', () => {
  garde(a('Combien de pièces de caisse ont été validées en novembre ?'), { outil: 'compter', etat: 'valide', type: 'Pièce de caisse', mots: [] });
  garde(a('nombre de demandes de travaux rejetées de la pharmacie'), { outil: 'compter', etat: 'rejete', type: 'Demande de travaux', service: 'Pharmacie', mots: [] });
  garde(a('Combien de bons de commande internes cette année ?'), { type: 'Bon de commande interne', outil: 'compter' });
  garde(a('Combien de documents par service ?'), { outil: 'compter', detail: 'service', service: null });
  garde(a('Combien y a-t-il de documents dans la GED ?'), { outil: 'compter', mots: [] });
  garde(a('Combien de documents ai-je signés ?'), { outil: 'compter' });
  garde(a('combien de documents j\'ai signés ce mois'), { outil: 'compter', moi: 'valideur' });
});

test('en attente : durée, personne', () => {
  garde(a('Quels documents attendent une signature depuis plus de 7 jours ?'), { outil: 'en_attente', seuilJours: 7, periode: null, mots: [] });
  garde(a('documents en attente depuis 2 semaines'), { outil: 'en_attente', seuilJours: 14, periode: null });
  garde(a('Quels documents sont en attente chez le DG ?'), { outil: 'en_attente', mots: ['dg'] });
  garde(a('Qu\'est-ce que je dois signer ?'), { outil: 'en_attente', moi: 'signataire', mots: [] });
  garde(a('combien de factures ne sont pas encore signées'), { outil: 'en_attente', type: 'Factures' });
});

test('retrouver : les mots inconnus deviennent les mots cherchés', () => {
  garde(a('Trouve la pièce de caisse de TCHANI Henri'), { outil: 'chercher', type: 'Pièce de caisse', mots: ['tchani', 'henri'] });
  garde(a('où est le document PC-2026-1774 ?'), { outil: 'chercher', mots: ['pc-2026-1774'] });
  garde(a('Est-ce que la facture GLOBAL SOFT est validée ?'), { outil: 'chercher', type: 'Factures', etat: null, mots: ['global', 'soft'] });
});

test('ce qui n\'est pas une question sur la GED', () => {
  for (const q of ['Bonjour', 'Quel est le total ?', 'Résume ce document', 'Rédige une lettre pour demander le montant des travaux', 'Combien de malades avons-nous reçus ?']) {
    assert.ok([null, 'document'].includes(a(q).outil), q);
  }
  assert.equal(a('Combien de malades avons-nous reçus ?').chiffre, true);
  assert.equal(a('quel est le montant des pièces de caisse de novembre').outil, 'montant');
  assert.equal(a('combien de factures dans Sage').outil, 'ailleurs');
});

test('périodes, heure du Cameroun', () => {
  const p = (q) => { const { periode } = lirePeriode(normaliser(q), maintenant); return periode?.du ? [periode.du.toISOString(), periode.au.toISOString()] : periode; };
  const j = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 3_600_000).toISOString();
  assert.deepEqual(p('en novembre'), [j('2026-11-01'), j('2026-12-01')]);
  assert.deepEqual(p('en novembre 2025'), [j('2025-11-01'), j('2025-12-01')]);
  assert.deepEqual(p('depuis octobre'), [j('2026-10-01'), j('2026-12-31')]);
  assert.deepEqual(p('hier'), [j('2026-12-29'), j('2026-12-30')]);
  assert.deepEqual(p('aujourd\'hui'), [j('2026-12-30'), j('2026-12-31')]);
  assert.deepEqual(p('cette semaine'), [j('2026-12-28'), j('2026-12-31')]);
  assert.deepEqual(p('la semaine dernière'), [j('2026-12-21'), j('2026-12-28')]);
  assert.deepEqual(p('le mois dernier'), [j('2026-11-01'), j('2026-12-01')]);
  assert.deepEqual(p('du 5 au 12 novembre'), [j('2026-11-05'), j('2026-11-13')]);
  assert.deepEqual(p('entre le 01/10/2026 et le 31/10/2026'), [j('2026-10-01'), j('2026-11-01')]);
  assert.deepEqual(p('le 24 décembre'), [j('2026-12-24'), j('2026-12-25')]);
  assert.deepEqual(p('en 2025'), [j('2025-01-01'), j('2026-01-01')]);
  assert.equal(p('le 31/02/2026').inconnue, true);
  assert.equal(p('au dernier trimestre').inconnue, true);
});

test('suite de question, et document partagé', () => {
  const c = (...m) => comprendreConversation(m.map((x) => (typeof x === 'string' ? { texte: x } : x)), ctx);
  garde(c('Combien de documents validés en octobre ?', 'Et en novembre ?'), { outil: 'compter', etat: 'valide' });
  assert.match(c('Combien de documents validés en octobre ?', 'Et en novembre ?').periode.libelle, /01\/11\/2026/);
  garde(c('Combien de documents validés ?', 'et pour la pharmacie'), { service: 'Pharmacie', etat: 'valide' });
  garde(c('Combien de documents validés ?', 'et combien sont rejetés ?'), { outil: 'compter', etat: 'rejete' });
  garde(c('Combien de documents validés ?', 'merci'), { outil: null });
  garde(c({ texte: '', document: 'x' }, 'Quel est le numéro de la facture ?'), { fort: false });
  garde(c({ texte: '', document: 'x' }, 'Combien de documents sont en attente ?'), { fort: true, outil: 'en_attente' });
});

test('« déjà fait ? » : état de la caisse, ou document et son état', () => {
  const a = (q) => analyserQuestion(q, { ...ctx, types: [...ctx.types, 'Brouillard de caisse', 'Folio de caisse', 'Ordre de mission'] });
  for (const q of ['et le brouillard de caisse a deja ete effectuer par la comtable?', 'Le brouillard de caisse d\'hier est-il signé ?', 'la caissière a envoyé le folio ?', 'Où en est le brouillard de caisse ?', 'le brouillard de caisse n\'est pas encore validé ?']) assert.equal(a(q).outil, 'caisse', q);
  assert.equal(a('combien de brouillards de caisse validés en décembre ?').outil, 'compter');
  assert.equal(a('trouve le brouillard de caisse du 30/12/2026').outil, 'chercher');
  assert.equal(a('comment est fait le brouillard de caisse ?').outil, null);
  assert.equal(a('comment est établi un ordre de mission ?').outil, null);
  const om = a('L\'ordre de mission de Martin a déjà été envoyé ?');
  assert.deepEqual([om.outil, om.type, om.etat, om.mots], ['chercher', 'Ordre de mission', null, ['martin']]);
  const suite = comprendreConversation([{ texte: 'Combien de documents validés en octobre ?' }, { texte: 'Et le brouillard de caisse a déjà été fait ?' }, { texte: 'et hier ?' }].slice(0, 2), ctx);
  assert.deepEqual([suite.outil, suite.periode], ['caisse', null]);
  const hier = comprendreConversation([{ texte: 'Le brouillard de caisse a déjà été fait ?' }, { texte: 'et hier ?' }], ctx);
  assert.deepEqual([hier.outil, hier.periodeCitee], ['caisse', true]);
});
