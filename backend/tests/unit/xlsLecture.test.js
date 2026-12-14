// Lecteur .xls maison (BIFF8 dans un conteneur OLE) : classeur fabriqué ici, sans donnée réelle
import test from 'node:test';
import assert from 'node:assert/strict';
import { estXls, lireXls } from '../../src/utils/xlsLecture.js';
import { lireClasseur } from '../../src/utils/brouillardCaisse.js';

const rec = (type, data) => { const h = Buffer.alloc(4); h.writeUInt16LE(type, 0); h.writeUInt16LE(data.length, 2); return Buffer.concat([h, data]); };
const u16 = (...v) => { const b = Buffer.alloc(2 * v.length); v.forEach((x, i) => b.writeUInt16LE(x, 2 * i)); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v, 0); return b; };
const f64 = (v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v, 0); return b; };
const bof = (dt) => rec(0x0809, Buffer.concat([u16(0x0600, dt), Buffer.alloc(12)]));
const eof = () => rec(0x000a, Buffer.alloc(0));
const str16 = (s, large = false) => Buffer.concat([u16(s.length), Buffer.from([large ? 1 : 0]), Buffer.from(s, large ? 'utf16le' : 'latin1')]);
const rkInt = (n) => ((n << 2) | 0x02) >>> 0;

/** Classeur BIFF8 : un onglet « 3 » au format du brouillard (cellules : [ligne, colonne, valeur]). */
function classeur(feuilles, { coupure = null } = {}) {
  const textes = [];
  const idx = (s) => { let i = textes.indexOf(s); if (i < 0) { textes.push(s); i = textes.length - 1; } return i; };
  const corps = feuilles.map(({ cellules }) => Buffer.concat([bof(0x10), ...cellules.map(([r, c, v]) => {
    if (typeof v === 'string') return rec(0x00fd, Buffer.concat([u16(r, c, 0), u32(idx(v))]));
    if (Number.isInteger(v) && Math.abs(v) < 2 ** 29 && v % 3 === 0) return rec(0x027e, Buffer.concat([u16(r, c, 0), u32(rkInt(v))]));
    if (v && typeof v === 'object' && 'formuleTexte' in v) {
      const res = Buffer.from([0, 0, 0, 0, 0, 0, 0xff, 0xff]);
      return Buffer.concat([rec(0x0006, Buffer.concat([u16(r, c, 0), res, Buffer.alloc(6)])), rec(0x0207, str16(v.formuleTexte))]);
    }
    if (v && typeof v === 'object' && 'formule' in v) return rec(0x0006, Buffer.concat([u16(r, c, 0), f64(v.formule), Buffer.alloc(6)]));
    return rec(0x0203, Buffer.concat([u16(r, c, 0), f64(v)]));
  }), eof()]));
  // SST, avec au besoin une chaîne coupée en deux dans un CONTINUE (2e partie en UTF-16)
  const sstParts = [Buffer.concat([u32(textes.length), u32(textes.length)])];
  let suite = null;
  for (const s of textes) {
    if (coupure && s === coupure) {
      const m = Math.floor(s.length / 2);
      sstParts.push(Buffer.concat([u16(s.length), Buffer.from([0]), Buffer.from(s.slice(0, m), 'latin1')]));
      suite = Buffer.concat([Buffer.from([1]), Buffer.from(s.slice(m), 'utf16le')]);
    } else if (suite) {
      suite = Buffer.concat([suite, str16(s)]);
    } else sstParts.push(str16(s));
  }
  const sst = Buffer.concat([rec(0x00fc, Buffer.concat(sstParts)), ...(suite ? [rec(0x003c, suite)] : [])]);
  const boundsheets = feuilles.map(({ nom }) => rec(0x0085, Buffer.concat([u32(0), Buffer.from([0, 0, nom.length, 0]), Buffer.from(nom, 'latin1')])));
  const globals = Buffer.concat([bof(0x05), ...boundsheets, sst, eof()]);
  let pos = globals.length;
  for (let i = 0; i < feuilles.length; i += 1) { boundsheets[i].writeUInt32LE(pos, 4); pos += corps[i].length; }
  const wb = Buffer.concat([bof(0x05), ...boundsheets, sst, eof(), ...corps]);

  // Conteneur OLE : secteurs de 512 o. ; 0 = FAT, 1 = répertoire, puis le flux Workbook (≥ 4096 o.)
  const flux = Buffer.concat([wb, Buffer.alloc(Math.max(0, 4096 - wb.length))]);
  const nWb = Math.ceil(flux.length / 512);
  const fat = Buffer.alloc(512, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0); fat.writeUInt32LE(0xfffffffe, 4);
  for (let k = 0; k < nWb; k += 1) fat.writeUInt32LE(k === nWb - 1 ? 0xfffffffe : 3 + k, 4 * (2 + k));
  const entree = (nom, type, depart, taille) => {
    const e = Buffer.alloc(128);
    e.write(nom, 0, 'utf16le'); e.writeUInt16LE((nom.length + 1) * 2, 0x40); e[0x42] = type;
    e.writeUInt32LE(0xffffffff, 0x44); e.writeUInt32LE(0xffffffff, 0x48); e.writeUInt32LE(0xffffffff, 0x4c);
    e.writeUInt32LE(depart, 0x74); e.writeUInt32LE(taille, 0x78);
    return e;
  };
  const dir = Buffer.concat([entree('Root Entry', 5, 0xfffffffe, 0), entree('Workbook', 2, 2, flux.length), Buffer.alloc(256)]);
  const tete = Buffer.alloc(512);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(tete);
  tete.writeUInt16LE(0x3e, 0x18); tete.writeUInt16LE(3, 0x1a); tete.writeUInt16LE(0xfffe, 0x1c);
  tete.writeUInt16LE(9, 0x1e); tete.writeUInt16LE(6, 0x20); tete.writeUInt32LE(1, 0x2c); tete.writeUInt32LE(1, 0x30);
  tete.writeUInt32LE(4096, 0x38); tete.writeUInt32LE(0xfffffffe, 0x3c); tete.writeUInt32LE(0xfffffffe, 0x44);
  tete.fill(0xff, 0x4c); tete.writeUInt32LE(0, 0x4c);
  return Buffer.concat([tete, fat, dir, flux, Buffer.alloc(nWb * 512 - flux.length)]);
}

const brouillard = [
  [4, 7, 'Exercice :'], [4, 8, 2026], [5, 7, 'Mois de :'], [5, 8, 'AOÛT'], [7, 7, 'Caissier :'], [7, 8, 'Caisse test'],
  [10, 0, 'N°'], [10, 2, 'LIBELLES DES OPERATIONS'], [10, 5, 'CODE'], [10, 6, 'RECETTES'], [10, 7, 'DEPENSES'], [10, 8, 'SOLDE'],
  [11, 0, 'PIECE'], [14, 0, 'D'], [14, 2, 'Report du 2'], [14, 8, 1000],
  [15, 0, 'D'], [15, 2, { formuleTexte: 'Recette du 3' }], [15, 6, 4002.5], [15, 8, { formule: 5002.5 }],
  [16, 2, 'Agent A (mission longue de plusieurs jours)'], [16, 7, 300],
  [18, 6, { formule: 4002.5 }], [18, 7, 300],
  [19, 2, 'TOTAUX CUMULES'],
];

test('lecteur .xls : onglets, textes partagés (coupés en CONTINUE), RK, NUMBER, formules', () => {
  const buf = classeur([{ nom: '3', cellules: brouillard }, { nom: 'C', cellules: [[0, 0, 'Récap'], [1, 1, -12]] }], { coupure: 'Agent A (mission longue de plusieurs jours)' });
  assert.ok(estXls(buf));
  const f = lireXls(buf);
  assert.deepEqual(f.map((x) => x.name), ['3', 'C']);
  const r = f[0].rows;
  assert.equal(r[5][8], 'AOÛT');
  assert.equal(r[4][8], 2026);          // RK entier
  assert.equal(r[15][6], 4002.5);       // NUMBER
  assert.equal(r[15][2], 'Recette du 3'); // FORMULA + STRING
  assert.equal(r[15][8], 5002.5);       // FORMULA numérique
  assert.equal(r[16][2], 'Agent A (mission longue de plusieurs jours)');
  assert.equal(f[1].rows[1][1], -12);
  assert.equal(f[1].rows[0][0], 'Récap');
  const lu = lireClasseur(f);
  assert.equal(lu.soldeOuverture, 1000);
  assert.deepEqual(lu.lignes.map((l) => [l.type, l.libelle, l.montant]), [
    ['recette', 'Recette du 3', 4003], ['depense', 'Agent A (mission longue de plusieurs jours)', 300],
  ]);
});

test('lecteur .xls : fichiers refusés proprement', () => {
  assert.equal(estXls(Buffer.from('PK\u0003\u0004 pas un xls')), false);
  assert.throws(() => lireXls(Buffer.alloc(600)), /pas un classeur Excel \.xls/);
});
