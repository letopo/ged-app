// backend/src/utils/sageControle.js
// « Contrôle Sage » (CCG et Contrôle interne, 01/12/2026) : Gescom + Compta.
// LECTURE SEULE dans Sage, sans verrou (READ UNCOMMITTED).
//  - Ventes : classées par PAYEUR (F_DOCENTETE.CT_NumPayeur), pas par le compte
//    collectif du patient : les patients assurés sont souvent en 4121000, avec
//    les payants comptant.
//  - Solde d'un tiers sur un exercice = report (journal AN) + mouvements de
//    l'année. Ne jamais additionner plusieurs exercices : l'AN les reprend déjà.
//  - Pas de reste dû par facture ni de balance âgée : le lettrage est presque
//    absent dans Sage, des factures payées sortiraient en impayés.
import sql from 'mssql';

export const PREMIERE_ANNEE = 2022;
export const PAGE_SIZE = 100;
/** Export Excel complet : au-delà, on demande de réduire la période (≈ 68 500 BL PHP par an). */
export const EXPORT_MAX = 150000;
const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;\n';
const JOURNAL_AN = 'AN';

// Rubriques de l'arborescence demandée par la CCG (01/12/2026) :
// groupe[.sous-groupe].rubrique. Les groupes sans rubrique (assurance,
// entreprise, comptant) montrent directement leurs comptes.
export const CATEGORIES = [
  'php.mutuelle', 'php.visite', 'php.famille', 'php.sc', 'php.medicaments', 'php.tisserins',
  'hsjm.visite', 'hsjm.frais.personnel', 'hsjm.frais.famille',
  'assurance', 'entreprise', 'comptant',
];

// Comptes donnés par la CCG, en codes PAYEURS Sage. Trois codes de sa liste sont
// des comptes collectifs : 4121100 → payeur 4112150 (WTW), 4217500 → PH17500,
// 4215000 → PH15000. Les Tisserins sont gérés par la PHP. « ONG / Diocèse de
// Nkongsamba » = deux comptes. Modifiable dans l'onglet « Comptes suivis ».
export const COMPTES_CCG = [
  ['4127000', 'php.mutuelle'], ['4125000', 'php.visite'], ['4122000', 'php.famille'],
  ['4123000', 'php.sc'], ['4124000', 'php.medicaments'], ['4128000', 'php.tisserins'],
  ['4126000', 'hsjm.visite'], ['PH17500', 'hsjm.frais.personnel'], ['PH15000', 'hsjm.frais.famille'],
  ['4129100', 'assurance'], ['4119359', 'assurance'], ['4112150', 'assurance'], ['4112800', 'assurance'],
  ['4112700', 'assurance'], ['4119374', 'assurance'],
  ['4129000', 'entreprise'], ['4129200', 'entreprise'],
  ['4199999', 'comptant'], ['4199994', 'comptant'], ['4199992', 'comptant'], ['4199998', 'comptant'],
  ['4199997', 'comptant'], ['4199993', 'comptant'], ['4199996', 'comptant'], ['4199990', 'comptant'],
].map(([code, categorie]) => ({ code, categorie }));

// Anciens comptes encore utilisés dans Sage : rubrique proposée (d'après leur
// intitulé) dans « Payeurs à classer », jamais ajoutée sans l'accord de la CCG.
// 4111370 (« Cl. VISITE SYSTEMATIQUE ») : PHP ou HSJM ? Pas de proposition.
export const SUGGESTIONS = {
  4111800: 'php.mutuelle', 4111300: 'php.famille', 4111360: 'php.medicaments', 4111350: 'php.sc',
  4111900: 'php.tisserins', 4111380: 'hsjm.visite',
};

const ANCIENNES = { php: 'php.mutuelle', visite: 'php.visite', personnel: 'hsjm.frais.personnel' };

/** Liste enregistrée avant l'arborescence (catégories à plat) → rubriques actuelles. */
export function adapterComptes(list) {
  return list.map(({ code, categorie }) => {
    const defaut = COMPTES_CCG.find((c) => c.code === code)?.categorie || SUGGESTIONS[code];
    return { code, categorie: CATEGORIES.includes(categorie) ? categorie : defaut || ANCIENNES[categorie] || 'entreprise' };
  });
}

export const RUBRIQUE_TOUT = 'tout';
/** Codes d'une rubrique et de ses sous-rubriques ; « tout » = tous les groupes sauf les payants comptant. */
export function codesDeRubrique(comptes, rubrique) {
  return comptes
    .filter(({ categorie: k }) => (rubrique === RUBRIQUE_TOUT ? k !== 'comptant' : k === rubrique || k.startsWith(`${rubrique}.`)))
    .map((c) => c.code);
}
/** Rubrique ou groupe existant (ex. « php », « hsjm.frais », « assurance »). */
export const isRubrique = (r) => r === RUBRIQUE_TOUT || (!!r && CATEGORIES.some((k) => k === r || k.startsWith(`${r}.`)));

// Types de pièces Sage proposés à l'écran, par domaine (0 ventes, 1 achats)
export const NATURES = {
  vente: { domaine: 0, types: { bl: [3], facture: [6, 7] } },
  achat: { domaine: 1, types: { commande: [12], reception: [13], facture: [16, 17] } },
};

const str = (v) => String(v ?? '').trim();
const num = (v) => Number(v) || 0;
const iso = (d) => (d && new Date(d).getUTCFullYear() > 1900 ? new Date(d).toISOString().slice(0, 10) : null);

export const isCode = (v) => /^[A-Z0-9._-]{1,17}$/.test(v);
export const isPiece = (v) => /^[A-Z0-9._/-]{1,13}$/.test(v);
export const normCode = (v) => str(v).toUpperCase();

/** Année demandée, ramenée entre 2022 et l'année en cours. */
export function normAnnee(v, courante = new Date().getFullYear()) {
  const n = Number(v);
  return Number.isInteger(n) && n >= PREMIERE_ANNEE && n <= courante ? n : courante;
}

/** Liste saisie → comptes valides et sans doublon ; lève une erreur si une ligne est fausse. */
export function normComptes(list) {
  if (!Array.isArray(list) || list.length > 200) throw Object.assign(new Error('Liste de comptes invalide (200 au plus).'), { status: 400 });
  const out = new Map();
  for (const c of list) {
    const code = normCode(c?.code);
    if (!isCode(code) || !CATEGORIES.includes(c?.categorie)) {
      throw Object.assign(new Error(`Compte ou catégorie invalide : ${code || '(vide)'}.`), { status: 400 });
    }
    out.set(code, { code, categorie: c.categorie });
  }
  return [...out.values()];
}

// IN (@c0, @c1…) : en VarChar, comme les colonnes Sage (sinon les index ne servent pas)
function inCodes(req, codes, prefix = 'c') {
  codes.forEach((c, i) => req.input(`${prefix}${i}`, sql.VarChar(17), c));
  return codes.map((_, i) => `@${prefix}${i}`).join(', ');
}
const bornes = (req, annee) => req
  .input('du', sql.Date, `${annee}-01-01`).input('au', sql.Date, `${annee + 1}-01-01`);

/** Fiches tiers de Sage : code → { nom, type } (type 0 client, 1 fournisseur). */
export async function fetchTiers(pool, codes) {
  if (!codes.length) return {};
  const req = pool.request();
  const r = await req.query(`${LECTURE}SELECT CT_Num, CT_Intitule, CT_Type, CG_NumPrinc FROM F_COMPTET WHERE CT_Num IN (${inCodes(req, codes)})`);
  return Object.fromEntries(r.recordset.map((x) => [normCode(x.CT_Num), { nom: str(x.CT_Intitule), type: Number(x.CT_Type), collectif: str(x.CG_NumPrinc) }]));
}

// sens : 1 pour un client (solde = débit − crédit), −1 pour un fournisseur (crédit − débit)
const COMPTA_SELECT = `
  E.CT_Num,
  SUM(CASE WHEN E.JO_Num = '${JOURNAL_AN}' THEN M.m ELSE 0 END) AS report,
  SUM(CASE WHEN E.JO_Num <> '${JOURNAL_AN}' AND J.JO_Type IN (0, 1) THEN M.m ELSE 0 END) AS facture,
  SUM(CASE WHEN E.JO_Num <> '${JOURNAL_AN}' AND J.JO_Type = 2 THEN M.m ELSE 0 END) AS tresorerie,
  SUM(CASE WHEN E.JO_Num <> '${JOURNAL_AN}' AND J.JO_Type NOT IN (0, 1, 2) THEN M.m ELSE 0 END) AS od,
  SUM(M.m) AS solde,
  MAX(CASE WHEN E.JO_Num <> '${JOURNAL_AN}' AND J.JO_Type = 2 THEN DATEADD(day, CASE WHEN E.EC_Jour > 0 THEN E.EC_Jour - 1 ELSE 0 END, E.JM_Date) END) AS dernierReglement,
  SUM(CASE WHEN J.JO_Type IN (0, 1) THEN 1 ELSE 0 END) AS ecrituresFacture,
  SUM(CASE WHEN J.JO_Type IN (0, 1) AND E.EC_Lettre = 1 THEN 1 ELSE 0 END) AS lettrees
  FROM F_ECRITUREC E
  JOIN F_JOURNAUX J ON J.JO_Num = E.JO_Num AND J.JO_Type <> 4
  CROSS APPLY (SELECT CASE WHEN E.EC_Sens = 0 THEN E.EC_Montant ELSE -E.EC_Montant END AS m) M`;

/** Ligne de compta → montants dans le sens naturel du tiers (règlements en positif). */
export function toCompta(x, sens) {
  const s = (v) => sens * num(v) || 0;
  return {
    report: s(x?.report), facture: s(x?.facture), reglements: -s(x?.tresorerie) || 0, od: s(x?.od), solde: s(x?.solde),
    dernierReglement: iso(x?.dernierReglement), ecrituresFacture: num(x?.ecrituresFacture), lettrees: num(x?.lettrees),
  };
}

async function comptaClients(pool, codes, annee) {
  if (!codes.length) return {};
  const req = bornes(pool.request(), annee);
  const r = await req.query(`${LECTURE}SELECT ${COMPTA_SELECT}
    WHERE E.JM_Date >= @du AND E.JM_Date < @au AND E.CT_Num IN (${inCodes(req, codes)}) GROUP BY E.CT_Num`);
  return Object.fromEntries(r.recordset.map((x) => [normCode(x.CT_Num), toCompta(x, 1)]));
}

async function comptaFournisseurs(pool, annee) {
  const r = await bornes(pool.request(), annee).query(`${LECTURE}SELECT ${COMPTA_SELECT}
    JOIN F_COMPTET T ON T.CT_Num = E.CT_Num AND T.CT_Type = 1
    WHERE E.JM_Date >= @du AND E.JM_Date < @au GROUP BY E.CT_Num`);
  return Object.fromEntries(r.recordset.map((x) => [normCode(x.CT_Num), toCompta(x, -1)]));
}

/** Factures Gescom (année et année précédente) : code → montants par mois. */
export function groupFactures(rows, annee) {
  const out = {};
  for (const x of rows) {
    const f = (out[normCode(x.code)] ??= { nb: 0, montant: 0, nonCompta: { nb: 0, montant: 0 }, mois: Array(12).fill(0), moisPrec: Array(12).fill(0) });
    const m = num(x.mois) - 1;
    if (Number(x.annee) !== annee) { f.moisPrec[m] += num(x.ttc); continue; }
    f.mois[m] += num(x.ttc); f.nb += num(x.nb); f.montant += num(x.ttc);
    if (x.compta === 0) { f.nonCompta.nb += num(x.nb); f.nonCompta.montant += num(x.ttc); }
  }
  return out;
}

async function facturesParMois(pool, { domaine, types, annee, codes }) {
  if (codes && !codes.length) return {};
  const req = pool.request().input('dom', sql.Int, domaine)
    .input('du', sql.Date, `${annee - 1}-01-01`).input('au', sql.Date, `${annee + 1}-01-01`);
  const filtre = codes ? `AND E.CT_NumPayeur IN (${inCodes(req, codes)})` : '';
  const r = await req.query(`${LECTURE}
    SELECT E.CT_NumPayeur AS code, YEAR(E.DO_Date) AS annee, MONTH(E.DO_Date) AS mois,
           CASE WHEN E.DO_Type IN (7, 17) THEN 1 ELSE 0 END AS compta, COUNT(*) AS nb, SUM(E.DO_TotalTTC) AS ttc
    FROM F_DOCENTETE E
    WHERE E.DO_Domaine = @dom AND E.DO_Type IN (${types.join(', ')}) AND E.DO_Date >= @du AND E.DO_Date < @au ${filtre}
    GROUP BY E.CT_NumPayeur, YEAR(E.DO_Date), MONTH(E.DO_Date), CASE WHEN E.DO_Type IN (7, 17) THEN 1 ELSE 0 END`);
  return groupFactures(r.recordset, annee);
}

// Pièces encore ouvertes (BL non facturés, commandes, réceptions), toutes dates
async function piecesOuvertes(pool, { domaine, type, codes }) {
  if (codes && !codes.length) return {};
  const req = pool.request().input('dom', sql.Int, domaine).input('type', sql.Int, type);
  const filtre = codes ? `AND E.CT_NumPayeur IN (${inCodes(req, codes)})` : '';
  const r = await req.query(`${LECTURE}
    SELECT E.CT_NumPayeur AS code, COUNT(*) AS nb, SUM(E.DO_TotalTTC) AS ttc, MIN(E.DO_Date) AS ancien,
           SUM(CASE WHEN E.DO_Date < DATEADD(day, -30, CAST(GETDATE() AS date)) THEN 1 ELSE 0 END) AS nb30,
           SUM(CASE WHEN E.DO_Date < DATEADD(day, -30, CAST(GETDATE() AS date)) THEN E.DO_TotalTTC ELSE 0 END) AS ttc30
    FROM F_DOCENTETE E WHERE E.DO_Domaine = @dom AND E.DO_Type = @type ${filtre} GROUP BY E.CT_NumPayeur`);
  return Object.fromEntries(r.recordset.map((x) => [normCode(x.code), {
    nb: num(x.nb), montant: num(x.ttc), plusAncien: iso(x.ancien), nb30: num(x.nb30), montant30: num(x.ttc30),
  }]));
}

const SANS_FACTURE = () => ({ nb: 0, montant: 0, nonCompta: { nb: 0, montant: 0 }, mois: Array(12).fill(0), moisPrec: Array(12).fill(0) });
const SANS_PIECE = () => ({ nb: 0, montant: 0, plusAncien: null, nb30: 0, montant30: 0 });

/** Tout ce qu'il faut pour la vue d'ensemble, les clients et les fournisseurs. */
export async function fetchVue(pool, comptes, annee) {
  const codes = comptes.map((c) => c.code);
  // L'une après l'autre : ne pas charger le serveur Sage, utilisé par toute l'équipe
  const fiches = await fetchTiers(pool, codes);
  const cFact = await facturesParMois(pool, { domaine: 0, types: [6, 7], annee, codes });
  const cBl = await piecesOuvertes(pool, { domaine: 0, type: 3, codes });
  const cCompta = await comptaClients(pool, codes, annee);
  const fFact = await facturesParMois(pool, { domaine: 1, types: [16, 17], annee });
  const fCmd = await piecesOuvertes(pool, { domaine: 1, type: 12 });
  const fRec = await piecesOuvertes(pool, { domaine: 1, type: 13 });
  const fCompta = await comptaFournisseurs(pool, annee);
  const an = await bornes(pool.request(), annee).query(`${LECTURE}
    SELECT TOP 1 1 AS x FROM F_ECRITUREC WHERE JM_Date >= @du AND JM_Date < @au AND JO_Num = '${JOURNAL_AN}'`);

  const clients = comptes.map(({ code, categorie }) => ({
    code, categorie, nom: fiches[code]?.nom || null, introuvable: !fiches[code],
    factures: cFact[code] || SANS_FACTURE(), bl: cBl[code] || SANS_PIECE(), compta: cCompta[code] || toCompta(null, 1),
  }));
  const codesF = [...new Set([fFact, fCmd, fRec, fCompta].flatMap(Object.keys))].filter(Boolean);
  const nomsF = {};
  for (let i = 0; i < codesF.length; i += 500) Object.assign(nomsF, await fetchTiers(pool, codesF.slice(i, i + 500)));
  const fournisseurs = codesF.filter((c) => nomsF[c]?.type === 1).map((code) => ({
    code, nom: nomsF[code].nom, collectif: nomsF[code].collectif,
    factures: fFact[code] || SANS_FACTURE(), commandes: fCmd[code] || SANS_PIECE(), receptions: fRec[code] || SANS_PIECE(),
    compta: fCompta[code] || toCompta(null, -1),
  }));
  return { annee, clients, fournisseurs, reportsPresents: an.recordset.length > 0 };
}

/**
 * Payeurs qui règlent pour plusieurs patients mais qui ne sont pas suivis
 * (assurances et entreprises oubliées). Au moins 5 patients : évite de proposer
 * un particulier qui paie pour sa famille.
 */
export async function fetchAClasser(pool, codes) {
  const req = pool.request().input('du', sql.Date, `${PREMIERE_ANNEE}-01-01`);
  const exclus = codes.length ? `AND E.CT_NumPayeur NOT IN (${inCodes(req, codes)})` : '';
  const r = await req.query(`${LECTURE}
    SELECT TOP 50 E.CT_NumPayeur AS code, MAX(P.CT_Intitule) AS nom, COUNT(*) AS factures,
           COUNT(DISTINCT E.DO_Tiers) AS patients, SUM(E.DO_TotalTTC) AS ttc, MAX(E.DO_Date) AS derniere
    FROM F_DOCENTETE E JOIN F_COMPTET P ON P.CT_Num = E.CT_NumPayeur AND P.CT_Type = 0
    WHERE E.DO_Domaine = 0 AND E.DO_Type IN (6, 7) AND E.DO_Date >= @du ${exclus}
    GROUP BY E.CT_NumPayeur HAVING COUNT(DISTINCT E.DO_Tiers) >= 5 ORDER BY SUM(E.DO_TotalTTC) DESC`);
  return r.recordset.map((x) => ({
    code: normCode(x.code), nom: str(x.nom), factures: num(x.factures), patients: num(x.patients), montant: num(x.ttc), derniere: iso(x.derniere),
    suggestion: SUGGESTIONS[normCode(x.code)] || null,
  }));
}

/** Le détail « un BL par ligne » n'existe que pour les factures de vente (une facture regroupe ses BL). */
export const accepteParBL = (sens, nature) => sens === 'vente' && nature === 'facture';

/** Une ligne de la liste : une pièce, ou (parBL) un BL d'une facture avec le montant de ses lignes. */
export function toPiece(x) {
  return {
    type: Number(x.DO_Type), piece: str(x.DO_Piece), date: iso(x.DO_Date), reference: str(x.DO_Ref) || null, montant: num(x.montant ?? x.DO_TotalTTC),
    comptabilisee: [7, 17].includes(Number(x.DO_Type)), tiers: str(x.nomTiers) || str(x.DO_Tiers),
    payeur: { code: normCode(x.CT_NumPayeur), nom: str(x.nomPayeur) },
    ...(x.pieceBL !== undefined && { pieceBL: str(x.pieceBL) || null, dateBL: iso(x.dateBL) }),
  };
}

/**
 * Pièces Gescom d'un ensemble de payeurs (ou de tous les fournisseurs si codes = null).
 * parBL (factures de vente) : une ligne par BL de chaque facture au lieu d'une ligne
 * par facture — demande de la CCG, une facture du personnel regroupe souvent
 * plusieurs dizaines de BL. Les lignes sans BL forment une ligne « sans BL ».
 */
export async function fetchPieces(pool, { sens, nature, codes, from, to, q, page = 1, parBL = false, tout = false }) {
  const { domaine, types } = NATURES[sens];
  if (codes && !codes.length) return { pieces: [], total: 0, montant: 0 };
  const detail = parBL && accepteParBL(sens, nature);
  const req = pool.request().input('dom', sql.Int, domaine).input('du', sql.Date, from).input('au', sql.Date, to)
    .input('skip', sql.Int, (page - 1) * PAGE_SIZE).input('take', sql.Int, PAGE_SIZE).input('max', sql.Int, EXPORT_MAX + 1);
  // tout (export complet) : toutes les lignes, sans pagination ni fonctions de fenêtre (plus rapide)
  const fenetre = tout ? '' : ', COUNT(*) OVER () AS total, SUM(montant) OVER () AS somme';
  const limite = tout ? '' : ' OFFSET @skip ROWS FETCH NEXT @take ROWS ONLY';
  const top = tout ? 'TOP (@max) ' : '';
  const where = [`E.DO_Domaine = @dom AND E.DO_Type IN (${types[nature].join(', ')}) AND E.DO_Date >= @du AND E.DO_Date <= @au`];
  if (codes) where.push(`E.CT_NumPayeur IN (${inCodes(req, codes)})`);
  else where.push('P.CT_Type = 1');
  if (str(q)) {
    // [ % _ sont des jokers de LIKE : pris tels quels
    req.input('q', sql.VarChar(80), `%${str(q).slice(0, 60).replace(/[[%_]/g, '[$&]')}%`);
    where.push(`(E.DO_Piece LIKE @q OR E.DO_Ref LIKE @q OR T.CT_Intitule LIKE @q${detail ? ' OR L.DL_PieceBL LIKE @q' : ''})`);
  }
  const r = detail
    ? await req.query(`${LECTURE}
    WITH B AS (
      SELECT E.DO_Type, E.DO_Piece, E.DO_Date, E.DO_Ref, E.DO_Tiers, T.CT_Intitule AS nomTiers, E.CT_NumPayeur, P.CT_Intitule AS nomPayeur,
             ISNULL(L.DL_PieceBL, '') AS pieceBL, MIN(L.DL_DateBL) AS dateBL, SUM(L.DL_MontantTTC) AS montant
      FROM F_DOCENTETE E
      JOIN F_DOCLIGNE L ON L.DO_Domaine = E.DO_Domaine AND L.DO_Type = E.DO_Type AND L.DO_Piece = E.DO_Piece
      LEFT JOIN F_COMPTET T ON T.CT_Num = E.DO_Tiers
      LEFT JOIN F_COMPTET P ON P.CT_Num = E.CT_NumPayeur
      WHERE ${where.join(' AND ')}
      GROUP BY E.DO_Type, E.DO_Piece, E.DO_Date, E.DO_Ref, E.DO_Tiers, T.CT_Intitule, E.CT_NumPayeur, P.CT_Intitule, ISNULL(L.DL_PieceBL, '')
      -- Lignes de commentaire (sans BL, à 0) : pas de ligne « sans BL » vide
      HAVING NOT (ISNULL(L.DL_PieceBL, '') = '' AND SUM(L.DL_MontantTTC) = 0)
    )
    SELECT ${top}*${fenetre} FROM B
    ORDER BY DO_Date DESC, DO_Piece DESC, dateBL, pieceBL${limite}`)
    : await req.query(`${LECTURE}
    SELECT ${top}E.DO_Type, E.DO_Piece, E.DO_Date, E.DO_Ref, E.DO_TotalTTC, E.DO_Tiers, T.CT_Intitule AS nomTiers,
           E.CT_NumPayeur, P.CT_Intitule AS nomPayeur${tout ? '' : ', COUNT(*) OVER () AS total, SUM(E.DO_TotalTTC) OVER () AS somme'}
    FROM F_DOCENTETE E
    LEFT JOIN F_COMPTET T ON T.CT_Num = E.DO_Tiers
    LEFT JOIN F_COMPTET P ON P.CT_Num = E.CT_NumPayeur
    WHERE ${where.join(' AND ')}
    ORDER BY E.DO_Date DESC, E.DO_Piece DESC${limite}`);
  const pieces = r.recordset.map(toPiece);
  if (tout) {
    if (pieces.length > EXPORT_MAX) return { trop: true, total: pieces.length, montant: 0, pieces: [], parBL: detail };
    return { total: pieces.length, montant: pieces.reduce((s, p) => s + p.montant, 0), parBL: detail, pieces };
  }
  return { total: num(r.recordset[0]?.total), montant: num(r.recordset[0]?.somme), parBL: detail, pieces };
}

/** Une pièce avec ses lignes (et les BL d'origine), ou null. Le payeur sert au contrôle d'accès. */
export async function fetchPiece(pool, { sens, piece }) {
  const { domaine, types } = NATURES[sens];
  const request = () => pool.request().input('p', sql.VarChar(13), piece).input('dom', sql.Int, domaine);
  const e = (await request().query(`${LECTURE}
    SELECT TOP 1 E.DO_Type, E.DO_Piece, E.DO_Date, E.DO_TotalTTC, E.CT_NumPayeur, P.CT_Type
    FROM F_DOCENTETE E LEFT JOIN F_COMPTET P ON P.CT_Num = E.CT_NumPayeur
    WHERE E.cbDO_Piece = CONVERT(varbinary(13), @p) AND E.DO_Domaine = @dom AND E.DO_Type IN (${Object.values(types).flat().join(', ')})`)).recordset[0];
  if (!e) return null;
  const l = await request().input('t', sql.Int, e.DO_Type).query(`${LECTURE}
    SELECT AR_Ref, DL_Design, DL_Qte, DL_PrixUnitaire, DL_MontantTTC, DL_PieceBL, DL_DateBL
    FROM F_DOCLIGNE WHERE cbDO_Piece = CONVERT(varbinary(13), @p) AND DO_Domaine = @dom AND DO_Type = @t ORDER BY DL_Ligne`);
  return {
    piece: str(e.DO_Piece), date: iso(e.DO_Date), montant: num(e.DO_TotalTTC), payeur: normCode(e.CT_NumPayeur), payeurType: Number(e.CT_Type),
    lignes: l.recordset.map((x) => ({
      reference: str(x.AR_Ref), designation: str(x.DL_Design), quantite: num(x.DL_Qte), prixUnitaire: num(x.DL_PrixUnitaire),
      montant: num(x.DL_MontantTTC), pieceBL: str(x.DL_PieceBL) || null, dateBL: iso(x.DL_DateBL),
    })),
  };
}

/** Grand livre d'un tiers sur un exercice, avec solde progressif (reports d'abord). */
export async function fetchEcritures(pool, { code, annee, sens, page = 1 }) {
  const r = await bornes(pool.request(), annee).input('c', sql.VarChar(17), code)
    .input('skip', sql.Int, (page - 1) * PAGE_SIZE).input('take', sql.Int, PAGE_SIZE)
    .query(`${LECTURE}
      WITH L AS (
        SELECT E.EC_No, E.JO_Num, E.CG_Num, E.EC_Piece, E.EC_RefPiece, E.EC_Intitule, E.EC_Sens, E.EC_Montant, E.EC_Lettre, E.EC_Lettrage,
               DATEADD(day, CASE WHEN E.EC_Jour > 0 THEN E.EC_Jour - 1 ELSE 0 END, E.JM_Date) AS jour,
               CASE WHEN E.JO_Num = '${JOURNAL_AN}' THEN 0 ELSE 1 END AS rang
        FROM F_ECRITUREC E JOIN F_JOURNAUX J ON J.JO_Num = E.JO_Num AND J.JO_Type <> 4
        WHERE E.CT_Num = @c AND E.JM_Date >= @du AND E.JM_Date < @au)
      SELECT *, COUNT(*) OVER () AS total,
             SUM(CASE WHEN EC_Sens = 0 THEN EC_Montant ELSE -EC_Montant END) OVER (ORDER BY rang, jour, EC_No ROWS UNBOUNDED PRECEDING) AS cumul
      FROM L ORDER BY rang, jour, EC_No OFFSET @skip ROWS FETCH NEXT @take ROWS ONLY`);
  return {
    total: num(r.recordset[0]?.total),
    ecritures: r.recordset.map((x) => ({
      no: x.EC_No, date: iso(x.jour), journal: str(x.JO_Num), compte: str(x.CG_Num), piece: str(x.EC_RefPiece) || str(x.EC_Piece) || null,
      libelle: str(x.EC_Intitule), debit: x.EC_Sens === 0 ? num(x.EC_Montant) : 0, credit: x.EC_Sens === 1 ? num(x.EC_Montant) : 0,
      lettrage: x.EC_Lettre === 1 ? (str(x.EC_Lettrage) || '✓') : null, solde: sens * num(x.cumul) || 0,
    })),
  };
}
