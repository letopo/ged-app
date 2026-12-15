// backend/src/utils/xlsLecture.js
// Lecture des anciens classeurs Excel .xls (Excel 97-2003, format BIFF8 dans un
// conteneur OLE « Compound File »), sans dépendance : valeurs des cellules
// seulement (textes, nombres, résultat enregistré des formules, booléens).
// Pas de mise en forme, pas de dates converties (nombres de série Excel).
// Sert à l'import du brouillard de caisse (15/12/2026).

const SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const FIN = 0xfffffffe;
const LIBRE = 0xffffffff;
const erreur = (m) => Object.assign(new Error(m), { status: 400 });

export const estXls = (buf) => Buffer.isBuffer(buf) && buf.length >= 512 && buf.subarray(0, 8).equals(SIGNATURE);

// ── Conteneur OLE (Compound File Binary) ────────────────────────────────────

function lireCfb(buf) {
  if (!estXls(buf)) throw erreur('Ce fichier n’est pas un classeur Excel .xls.');
  const tailleSecteur = 1 << buf.readUInt16LE(0x1e);
  const tailleMini = 1 << buf.readUInt16LE(0x20);
  const nbFat = buf.readUInt32LE(0x2c);
  const premierDir = buf.readUInt32LE(0x30);
  const seuilMini = buf.readUInt32LE(0x38);
  const premierMiniFat = buf.readUInt32LE(0x3c);
  let difatSecteur = buf.readUInt32LE(0x44);
  const nbDifat = buf.readUInt32LE(0x48);
  if (tailleSecteur !== 512 && tailleSecteur !== 4096) throw erreur('Classeur .xls illisible (taille de secteur inattendue).');
  const secteur = (n) => {
    const debut = (n + 1) * tailleSecteur;
    if (debut >= buf.length) throw erreur('Classeur .xls tronqué.');
    return buf.subarray(debut, Math.min(debut + tailleSecteur, buf.length));
  };

  // Secteurs de la FAT : 109 dans l'en-tête, la suite dans la chaîne DIFAT
  const fatSecteurs = [];
  for (let i = 0; i < 109 && fatSecteurs.length < nbFat; i += 1) fatSecteurs.push(buf.readUInt32LE(0x4c + i * 4));
  for (let k = 0; k < nbDifat && difatSecteur !== FIN && difatSecteur !== LIBRE; k += 1) {
    const s = secteur(difatSecteur);
    const n = tailleSecteur / 4 - 1;
    for (let i = 0; i < n && fatSecteurs.length < nbFat; i += 1) fatSecteurs.push(s.readUInt32LE(i * 4));
    difatSecteur = s.readUInt32LE(n * 4);
  }
  const fat = [];
  for (const fs of fatSecteurs) { const s = secteur(fs); for (let i = 0; i + 4 <= s.length; i += 4) fat.push(s.readUInt32LE(i)); }

  const chaine = (depart, table, max) => {
    const out = [];
    for (let n = depart; n !== FIN && n !== LIBRE && n < table.length; n = table[n]) {
      out.push(n);
      if (out.length > max) throw erreur('Classeur .xls corrompu (chaîne de secteurs en boucle).');
    }
    return out;
  };
  const flux = (depart, taille) => {
    const parts = chaine(depart, fat, fat.length).map(secteur);
    const b = Buffer.concat(parts);
    return taille == null ? b : b.subarray(0, taille);
  };

  // Répertoire : entrées de 128 octets
  const dir = flux(premierDir);
  const entrees = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const lg = dir.readUInt16LE(o + 0x40);
    const type = dir[o + 0x42];
    if (!type) continue;
    entrees.push({
      nom: dir.toString('utf16le', o, o + Math.max(0, lg - 2)), type,
      depart: dir.readUInt32LE(o + 0x74), taille: dir.readUInt32LE(o + 0x78),
    });
  }
  const racine = entrees.find((e) => e.type === 5);

  return (nom) => {
    const e = entrees.find((x) => x.type === 2 && x.nom.toLowerCase() === nom.toLowerCase());
    if (!e) return null;
    if (e.taille >= seuilMini || !racine) return flux(e.depart, e.taille);
    // Petit flux : dans le « mini-stream » de la racine
    const miniStream = flux(racine.depart, racine.taille);
    const miniFat = [];
    if (premierMiniFat !== FIN) {
      const mf = flux(premierMiniFat);
      for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mf.readUInt32LE(i));
    }
    const parts = chaine(e.depart, miniFat, miniFat.length).map((n) => miniStream.subarray(n * tailleMini, (n + 1) * tailleMini));
    return Buffer.concat(parts).subarray(0, e.taille);
  };
}

// ── Classeur BIFF8 ──────────────────────────────────────────────────────────

function enregistrements(wb) {
  const out = [];
  for (let o = 0; o + 4 <= wb.length;) {
    const type = wb.readUInt16LE(o);
    const lg = wb.readUInt16LE(o + 2);
    out.push({ type, offset: o, data: wb.subarray(o + 4, Math.min(o + 4 + lg, wb.length)) });
    o += 4 + lg;
  }
  return out;
}

/**
 * Lecteur de chaînes sur un enregistrement suivi de ses CONTINUE : quand les
 * caractères d'une chaîne passent dans le CONTINUE suivant, celui-ci commence
 * par un nouvel octet d'options (caractères sur 1 ou 2 octets).
 */
function lecteur(parts) {
  let i = 0, o = 0;
  const cur = () => parts[i];
  const avance = () => { while (i < parts.length && o >= parts[i].length) { i += 1; o = 0; } };
  const u8 = () => { avance(); return cur()[o++]; };
  const u16 = () => { avance(); const v = cur().readUInt16LE(o); o += 2; return v; };
  const u32 = () => { avance(); const v = cur().readUInt32LE(o); o += 4; return v; };
  const saute = (n) => { let r = n; while (r > 0 && i < parts.length) { avance(); if (i >= parts.length) break; const k = Math.min(r, cur().length - o); o += k; r -= k; } };
  const caracteres = (cch, haut) => {
    let s = '', reste = cch, large = haut;
    while (reste > 0) {
      if (i < parts.length && o >= cur().length) { i += 1; o = 0; if (i >= parts.length) break; large = (cur()[o++] & 1) === 1; }
      if (i >= parts.length) break;
      const dispo = Math.floor((cur().length - o) / (large ? 2 : 1));
      const k = Math.min(reste, dispo);
      if (k <= 0) { o = cur().length; continue; }
      s += large ? cur().toString('utf16le', o, o + 2 * k) : cur().toString('latin1', o, o + k);
      o += k * (large ? 2 : 1);
      reste -= k;
    }
    return s;
  };
  /** XLUnicodeRichExtendedString (SST, STRING) ; `cch16 = false` pour une longueur sur 1 octet. */
  const chaineUnicode = (cch16 = true) => {
    const cch = cch16 ? u16() : u8();
    const options = u8();
    const runs = options & 0x08 ? u16() : 0;
    const ext = options & 0x04 ? u32() : 0;
    const s = caracteres(cch, (options & 1) === 1);
    saute(runs * 4 + ext);
    return s;
  };
  return { u8, u16, u32, chaineUnicode, fini: () => { avance(); return i >= parts.length; } };
}

function rk(v) {
  let n;
  if (v & 0x02) n = v >> 2; // entier signé sur 30 bits
  else { const b = Buffer.alloc(8); b.writeUInt32LE(v & 0xfffffffc, 4); n = b.readDoubleLE(0); }
  return v & 0x01 ? n / 100 : n;
}

/**
 * Lit un classeur .xls → [{ name, rows }] (rows[r][c], 0-indexé), dans l'ordre des onglets.
 * Seules les feuilles de calcul sont rendues (pas les graphiques).
 */
export function lireXls(buffer) {
  const lireFlux = lireCfb(buffer);
  const wb = lireFlux('Workbook') || lireFlux('Book');
  if (!wb) throw erreur('Classeur .xls illisible (flux « Workbook » absent).');
  const recs = enregistrements(wb);
  if (!recs.length || recs[0].type !== 0x0809) throw erreur('Classeur .xls illisible (début de classeur absent).');
  const version = recs[0].data.readUInt16LE(0);
  if (version !== 0x0600) throw erreur('Ce .xls vient d’une très ancienne version d’Excel (avant 97) : enregistrez-le en .xlsx.');
  if (recs.some((r) => r.type === 0x002f)) throw erreur('Ce classeur est protégé par un mot de passe : retirez la protection avant l’import.');

  const parOffset = new Map(recs.map((r, idx) => [r.offset, idx]));
  const avecSuite = (idx) => {
    const parts = [recs[idx].data];
    for (let k = idx + 1; k < recs.length && recs[k].type === 0x003c; k += 1) parts.push(recs[k].data);
    return parts;
  };

  // Globals : onglets (BOUNDSHEET) et table des chaînes partagées (SST)
  const onglets = [];
  let sst = [];
  for (let idx = 1; idx < recs.length && recs[idx].type !== 0x000a; idx += 1) {
    const r = recs[idx];
    if (r.type === 0x0085) {
      const d = r.data;
      const cch = d[6], haut = d[7] & 1;
      onglets.push({ pos: d.readUInt32LE(0), feuille: d[5] === 0, name: haut ? d.toString('utf16le', 8, 8 + 2 * cch) : d.toString('latin1', 8, 8 + cch) });
    } else if (r.type === 0x00fc) {
      const L = lecteur(avecSuite(idx));
      L.u32();
      const n = L.u32();
      sst = [];
      for (let k = 0; k < n && !L.fini(); k += 1) sst.push(L.chaineUnicode());
    }
  }

  return onglets.filter((o) => o.feuille).map(({ pos, name }) => {
    const rows = [];
    const pose = (r, c, v) => { (rows[r] ||= [])[c] = v; };
    let idx = parOffset.get(pos);
    if (idx == null) return { name, rows };
    let formuleEnAttente = null; // résultat texte d'une formule : dans l'enregistrement STRING qui suit
    for (idx += 1; idx < recs.length && recs[idx].type !== 0x000a; idx += 1) {
      const { type, data: d } = recs[idx];
      if (d.length < 6 && type !== 0x0207) continue;
      switch (type) {
        case 0x00fd: pose(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? ''); break; // LABELSST
        case 0x0203: pose(d.readUInt16LE(0), d.readUInt16LE(2), d.readDoubleLE(6)); break;          // NUMBER
        case 0x027e: pose(d.readUInt16LE(0), d.readUInt16LE(2), rk(d.readUInt32LE(6))); break;     // RK
        case 0x00bd: {                                                                             // MULRK
          const r = d.readUInt16LE(0); let c = d.readUInt16LE(2);
          for (let o = 4; o + 6 <= d.length - 2; o += 6, c += 1) pose(r, c, rk(d.readUInt32LE(o + 2)));
          break;
        }
        case 0x0204: {                                                                             // LABEL
          const L = lecteur([d.subarray(6)]);
          pose(d.readUInt16LE(0), d.readUInt16LE(2), L.chaineUnicode());
          break;
        }
        case 0x0205:                                                                               // BOOLERR
          if (d[7] === 0) pose(d.readUInt16LE(0), d.readUInt16LE(2), d[6] === 1);
          break;
        case 0x0006: {                                                                             // FORMULA
          const r = d.readUInt16LE(0), c = d.readUInt16LE(2);
          if (d.readUInt16LE(12) === 0xffff) {
            const t = d[6];
            if (t === 0) formuleEnAttente = { r, c };
            else if (t === 1) pose(r, c, d[8] === 1);
          } else pose(r, c, d.readDoubleLE(6));
          break;
        }
        case 0x0207:                                                                               // STRING
          if (formuleEnAttente) { pose(formuleEnAttente.r, formuleEnAttente.c, lecteur(avecSuite(idx)).chaineUnicode()); formuleEnAttente = null; }
          break;
        default:
      }
    }
    for (let k = 0; k < rows.length; k += 1) if (!rows[k]) rows[k] = [];
    return { name, rows };
  });
}
