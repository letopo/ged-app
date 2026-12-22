// backend/src/utils/ventesOptique.js
// État des ventes de lunettes (service d'optique), lu dans Sage Gescom.
// Demande du DG (22/12/2026) : ce qui est facturé et ce qui est encore en BL,
// le total, le récapitulatif par mois, la part de la PHP et celle du personnel.
// Lecture seule : rien n'est écrit dans Sage.
//
// Périmètre : articles de la famille OPHT qui sont des lunettes (montures,
// verres correcteurs, lunettes de soleil, accessoires, montage). Les
// consultations et examens d'ophtalmologie de la même famille sont écartés.
// Ventes = BL (DO_Type 3, pas encore facturés) + factures (6 et 7).
// Le groupe vient du PAYEUR de la pièce (CT_NumPayeur), comme dans Contrôle Sage.

export const FAMILLE_OPTIQUE = 'OPHT';
export const REF_MONTAGE = 'OPHT100';
export const CATEGORIES = ['Verres correcteurs', 'Montures', 'Accessoires', 'Montage', 'Lunettes de soleil'];
export const GROUPES = ['PHP', 'Personnel HSJM', 'Autres'];

// Payeurs PHP : Mutuelle, Visite systématique, Famille, S/C, Médicaments, anciens comptes PHP
const PAYEURS_PHP = ['4127000', '4125000', '4122000', '4123000', '4124000', '4111800', '4111300'];
// Personnel : payeurs « Personnel » et « Avances frais médicaux du personnel », ou comptes à ces collectifs
const PAYEURS_PERSONNEL = ['PH17500', 'PH15000'];
const COLLECTIFS_PERSONNEL = ['4217500', '4215000'];

/** Catégorie d'un article de la famille OPHT, ou null si ce n'est pas une lunette. */
export function categorie(ref, designation) {
  const d = String(designation || '').trim().toUpperCase();
  if (String(ref || '').trim() === REF_MONTAGE) return 'Montage';
  if (/SOLEIL/.test(d)) return 'Lunettes de soleil';
  if (/MONTURE/.test(d)) return 'Montures';
  if (/^VERRES? (SIMPLE|PROGRESSIF)/.test(d)) return 'Verres correcteurs';
  if (/CLEANER|BOITIER/.test(d)) return 'Accessoires';
  return null;
}

export function groupe(payeur, collectif) {
  const p = String(payeur || '').trim();
  if (PAYEURS_PHP.includes(p)) return 'PHP';
  if (PAYEURS_PERSONNEL.includes(p) || COLLECTIFS_PERSONNEL.includes(String(collectif || '').trim())) return 'Personnel HSJM';
  return 'Autres';
}

const iso = (d) => new Date(d).toISOString().slice(0, 10);

/** Lignes de vente d'optique entre deux dates (incluses), lues dans Sage. */
export async function fetchLignes(pool, du, au) {
  const req = pool.request();
  req.input('du', du);
  req.input('au', au);
  req.input('fam', FAMILLE_OPTIQUE);
  const { recordset } = await req.query(`
    SELECT l.DO_Date, l.DO_Type, l.DO_Piece, e.DO_Tiers, ct.CT_Intitule AS patient,
           e.CT_NumPayeur, cp.CT_Intitule AS payeurNom, cp.CG_NumPrinc AS collectif,
           l.AR_Ref, a.AR_Design, l.DL_Qte, l.DL_PrixUnitaire, l.DL_MontantTTC
    FROM F_DOCLIGNE l
    JOIN F_ARTICLE a ON a.AR_Ref = l.AR_Ref
    JOIN F_DOCENTETE e ON e.DO_Domaine = l.DO_Domaine AND e.DO_Type = l.DO_Type AND e.DO_Piece = l.DO_Piece
    LEFT JOIN F_COMPTET ct ON ct.CT_Num = e.DO_Tiers
    LEFT JOIN F_COMPTET cp ON cp.CT_Num = e.CT_NumPayeur
    WHERE l.DO_Domaine = 0 AND l.DO_Type IN (3, 6, 7) AND a.FA_CodeFamille = @fam
      AND l.DO_Date >= @du AND l.DO_Date <= @au
    ORDER BY l.DO_Date, l.DO_Piece`);
  return recordset
    .map((r) => ({
      date: iso(r.DO_Date),
      piece: String(r.DO_Piece || '').trim(),
      etat: r.DO_Type === 3 ? 'BL' : 'FA',
      payeur: String(r.CT_NumPayeur || '').trim(),
      payeurNom: String(r.payeurNom || '').trim(),
      groupe: groupe(r.CT_NumPayeur, r.collectif),
      client: String(r.DO_Tiers || '').trim(),
      patient: String(r.patient || '').trim(),
      ref: String(r.AR_Ref || '').trim(),
      article: String(r.AR_Design || '').trim(),
      categorie: categorie(r.AR_Ref, r.AR_Design),
      qte: Number(r.DL_Qte) || 0,
      pu: Number(r.DL_PrixUnitaire) || 0,
      montant: Math.round(Number(r.DL_MontantTTC) || 0),
    }))
    .filter((l) => l.categorie);
}

const vide = () => ({ FA: 0, BL: 0 });
const TRANCHES = [['Moins d’1 mois', 0, 30], ['1 à 3 mois', 30, 90], ['3 à 6 mois', 90, 180], ['Plus de 6 mois', 180, Infinity]];

/** Agrège les lignes : totaux par groupe, par mois, par catégorie, articles, BL en attente. */
export function agreger(lignes, { aujourdhui = new Date() } = {}) {
  const parGroupe = Object.fromEntries(GROUPES.map((g) => [g, vide()]));
  const total = vide();
  const mois = {};
  const cats = Object.fromEntries(CATEGORIES.map((c) => [c, { qte: 0, ...Object.fromEntries(GROUPES.map((g) => [g, vide()])) }]));
  const articles = {};
  const autres = {};
  const pieces = {};
  const patients = new Set();
  let montures = 0;
  for (const l of lignes) {
    parGroupe[l.groupe][l.etat] += l.montant;
    total[l.etat] += l.montant;
    const m = l.date.slice(0, 7);
    mois[m] ??= { mois: m, montures: 0, ...Object.fromEntries(GROUPES.map((g) => [g, vide()])) };
    mois[m][l.groupe][l.etat] += l.montant;
    cats[l.categorie].qte += l.qte;
    cats[l.categorie][l.groupe][l.etat] += l.montant;
    articles[l.ref] ??= { ref: l.ref, article: l.article, categorie: l.categorie, qte: 0, montant: 0 };
    articles[l.ref].qte += l.qte;
    articles[l.ref].montant += l.montant;
    if (l.groupe === 'Autres') autres[l.payeurNom || l.payeur] = (autres[l.payeurNom || l.payeur] || 0) + l.montant;
    if (l.etat === 'BL') {
      pieces[l.piece] ??= { piece: l.piece, date: l.date, groupe: l.groupe, montant: 0 };
      pieces[l.piece].montant += l.montant;
    }
    if (l.categorie === 'Montures') { montures += l.qte; mois[m].montures += l.qte; }
    if (l.client) patients.add(l.client);
  }
  const ref = Date.parse(iso(aujourdhui));
  const ages = TRANCHES.map(([libelle, a, b]) => {
    const ps = Object.values(pieces).filter((p) => { const j = (ref - Date.parse(p.date)) / 864e5; return j >= a && j < b; });
    return { libelle, nombre: ps.length, montant: ps.reduce((s, p) => s + p.montant, 0), php: ps.filter((p) => p.groupe === 'PHP').reduce((s, p) => s + p.montant, 0) };
  });
  return {
    total: { ...total, total: total.FA + total.BL },
    parGroupe,
    mois: Object.values(mois).sort((a, b) => a.mois.localeCompare(b.mois)),
    categories: CATEGORIES.map((c) => ({ categorie: c, ...cats[c] })),
    articles: Object.values(articles).sort((a, b) => b.montant - a.montant),
    autres: Object.entries(autres).map(([payeur, montant]) => ({ payeur, montant })).sort((a, b) => b.montant - a.montant),
    blEnAttente: { nombre: Object.keys(pieces).length, ages },
    montures,
    patients: patients.size,
    lignes: lignes.length,
  };
}
