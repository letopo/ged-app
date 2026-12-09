// backend/src/utils/pieceCaisseSage.js
// Suivi des pièces de caisse (09/12/2026) : chaque pièce de caisse de la GED
// (PC-2026-1657) est retrouvée parmi les sorties du journal « CAISSE DEPENSE »
// de Sage (CAIDEP, compte 5711000), en LECTURE SEULE dans Sage.
//
// Ce que montre l'étude du 09/12 :
//  - le n° de pièce Sage (EC_Piece) suit sa propre série ; « Référence »
//    (EC_RefPiece) contient le nom court du bénéficiaire ;
//  - « N° de référence » (EC_Reference, 17 caractères) est presque vide : la
//    comptable y tape désormais le n° GED à la saisie → lien exact ;
//  - pour les pièces saisies avant, même montant à ± 7 jours retrouve 87 % des
//    pièces ; un montant rond (missions) correspond souvent à plusieurs
//    écritures, d'où une proposition à confirmer, jamais un lien automatique.
import sql from 'mssql';
import { parseNumero } from './documentNumero.js';

export const JOURNAL_CAISSE_DEPENSE = 'CAIDEP';
export const COMPTE_CAISSE = '5711000';
export const FENETRE_JOURS = 7;
const MAX_PROPOSITIONS = 3;

const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;\n';
const DAY = 86_400_000;

// Stricte : « 2026-02-31 » est refusée (Date.parse la ferait glisser au 3 mars)
export const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))
  && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0, 10) === v;
export const addDays = (iso, n) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const ecartJours = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);

// ── Sage ─────────────────────────────────────────────────────────────────────

/**
 * Sorties de caisse (crédit du compte caisse) du journal, entre deux dates
 * incluses, avec les comptes de contrepartie de la même pièce.
 * JM_Date est le 1er du mois de l'écriture et EC_Jour le jour.
 */
export async function fetchSortiesCaisse(pool, from, to, { journal = JOURNAL_CAISSE_DEPENSE, compte = COMPTE_CAISSE } = {}) {
  const debutMois = `${from.slice(0, 7)}-01`;
  const req = () => pool.request()
    .input('j', sql.VarChar(6), journal).input('c', sql.VarChar(13), compte)
    .input('m', sql.Date, debutMois).input('from', sql.Date, from).input('to', sql.Date, to);
  const filtre = `e.JO_Num = @j AND e.JM_Date >= @m AND e.JM_Date <= @to
        AND DATEADD(day, e.EC_Jour - 1, e.JM_Date) BETWEEN @from AND @to`;
  const lignes = await req().query(`${LECTURE}
    SELECT e.EC_No, CONVERT(varchar(10), DATEADD(day, e.EC_Jour - 1, e.JM_Date), 23) AS jour,
           CONVERT(varchar(10), e.JM_Date, 23) AS mois, RTRIM(e.EC_Piece) AS piece,
           RTRIM(ISNULL(e.EC_RefPiece, '')) AS refPiece, RTRIM(ISNULL(e.EC_Reference, '')) AS reference,
           RTRIM(ISNULL(e.EC_Intitule, '')) AS libelle, e.EC_Montant
    FROM F_ECRITUREC e
    WHERE ${filtre} AND e.CG_Num = @c AND e.EC_Sens = 1
    ORDER BY e.JM_Date, e.EC_Jour, e.EC_No`);
  const contreparties = await req().query(`${LECTURE}
    SELECT CONVERT(varchar(10), e.JM_Date, 23) AS mois, RTRIM(e.EC_Piece) AS piece, RTRIM(e.CG_Num) AS compte,
           RTRIM(ISNULL(g.CG_Intitule, '')) AS intitule, RTRIM(ISNULL(e.CT_Num, '')) AS tiers
    FROM F_ECRITUREC e LEFT JOIN F_COMPTEG g ON g.CG_Num = e.CG_Num
    WHERE ${filtre} AND e.CG_Num <> @c`);
  const parPiece = new Map();
  for (const c of contreparties.recordset) {
    const k = `${c.mois}|${c.piece}`;
    if (!parPiece.has(k)) parPiece.set(k, []);
    const list = parPiece.get(k);
    if (!list.some((x) => x.compte === c.compte)) list.push({ compte: c.compte, intitule: c.intitule, tiers: c.tiers || null });
  }
  return lignes.recordset.map((l) => toSortie(l, parPiece.get(`${l.mois}|${l.piece}`) || []));
}

/** Une sortie Sage, telle que la page l'affiche. */
export function toSortie(l, contreparties = []) {
  const sortie = {
    ecNo: Number(l.EC_No), date: l.jour, piece: String(l.piece || ''),
    refPiece: String(l.refPiece || ''), reference: String(l.reference || ''),
    libelle: String(l.libelle || ''), montant: Number(l.EC_Montant) || 0, contreparties,
  };
  sortie.nature = natureSortie(sortie);
  return sortie;
}

/**
 * Nature d'une sortie, pour ranger celles qui n'ont pas de pièce GED :
 * remboursement à un patient (compte client 41…), approvisionnement de banque
 * (virement de fonds 585…), personnel (42…), autre.
 */
export function natureSortie(s) {
  const comptes = (s.contreparties || []).map((c) => c.compte);
  if (comptes.some((c) => c.startsWith('41'))) return 'remboursement';
  if (comptes.some((c) => c.startsWith('585') || c.startsWith('52'))) return 'banque';
  if (comptes.some((c) => c.startsWith('42'))) return 'personnel';
  return 'autre';
}

const SANS_DATE = '1900-01-01';
const jourIso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/**
 * Détail d'une pièce du journal de caisse, à partir d'une de ses écritures
 * (EC_No) : toutes les lignes de la pièce (même journal, même mois, même n°),
 * avec l'intitulé des comptes et des tiers. null si l'écriture n'est pas dans
 * ce journal.
 */
export async function fetchPieceSage(pool, ecNo, { journal = JOURNAL_CAISSE_DEPENSE } = {}) {
  const r = await pool.request()
    .input('ec', sql.Int, ecNo).input('j', sql.VarChar(6), journal)
    .query(`${LECTURE}
      SELECT e.EC_No, RTRIM(e.JO_Num) AS journal, RTRIM(ISNULL(jo.JO_Intitule, '')) AS journalIntitule,
             CONVERT(varchar(10), DATEADD(day, e.EC_Jour - 1, e.JM_Date), 23) AS jour, e.EC_Date, e.EC_Echeance,
             RTRIM(e.EC_Piece) AS piece, RTRIM(ISNULL(e.EC_RefPiece, '')) AS refPiece, RTRIM(ISNULL(e.EC_Reference, '')) AS reference,
             RTRIM(e.CG_Num) AS compte, RTRIM(ISNULL(g.CG_Intitule, '')) AS compteIntitule,
             RTRIM(ISNULL(e.CT_Num, '')) AS tiers, RTRIM(ISNULL(t.CT_Intitule, '')) AS tiersIntitule,
             RTRIM(ISNULL(e.EC_Intitule, '')) AS libelle, e.EC_Sens, e.EC_Montant, RTRIM(ISNULL(e.EC_Lettrage, '')) AS lettrage,
             RTRIM(ISNULL(e.cbCreateur, '')) AS createur, e.cbCreation, e.cbModification
      FROM F_ECRITUREC x
      JOIN F_ECRITUREC e ON e.JO_Num = x.JO_Num AND e.JM_Date = x.JM_Date AND e.EC_Piece = x.EC_Piece
      LEFT JOIN F_JOURNAUX jo ON jo.JO_Num = e.JO_Num
      LEFT JOIN F_COMPTEG g ON g.CG_Num = e.CG_Num
      LEFT JOIN F_COMPTET t ON t.CT_Num = e.CT_Num
      WHERE x.EC_No = @ec AND x.JO_Num = @j
      ORDER BY e.EC_Sens, e.EC_No`);
  return pieceSage(r.recordset);
}

/** Met en forme les lignes Sage d'une pièce (débit / crédit, dates de saisie). */
export function pieceSage(rows) {
  if (!rows?.length) return null;
  const premier = rows[0];
  const lignes = rows.map((l) => {
    const montant = Number(l.EC_Montant) || 0;
    const echeance = jourIso(l.EC_Echeance);
    return {
      ecNo: Number(l.EC_No), compte: l.compte, compteIntitule: l.compteIntitule,
      tiers: l.tiers || null, tiersIntitule: l.tiersIntitule || null, libelle: l.libelle,
      debit: Number(l.EC_Sens) === 0 ? montant : 0, credit: Number(l.EC_Sens) === 1 ? montant : 0,
      echeance: echeance && echeance > SANS_DATE ? echeance : null, lettrage: l.lettrage || null,
    };
  });
  const dates = (k) => rows.map((l) => l[k]).filter(Boolean).map((d) => new Date(d).getTime());
  const creation = dates('cbCreation');
  const modification = dates('cbModification');
  const total = (k) => Math.round(lignes.reduce((a, l) => a + l[k], 0) * 100) / 100;
  return {
    journal: premier.journal, journalIntitule: premier.journalIntitule, piece: premier.piece, date: premier.jour,
    dateSaisie: jourIso(premier.EC_Date), refPiece: premier.refPiece, reference: premier.reference,
    createur: premier.createur || null,
    creeLe: creation.length ? new Date(Math.min(...creation)).toISOString() : null,
    modifieLe: modification.length ? new Date(Math.max(...modification)).toISOString() : null,
    lignes, totalDebit: total('debit'), totalCredit: total('credit'),
  };
}

// ── GED ──────────────────────────────────────────────────────────────────────

const nombre = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(String(v ?? '').replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/** Montant d'une pièce de caisse : sorties − entrées de ses lignes. */
export function montantPc(metadata) {
  const lines = Array.isArray(metadata?.lines) ? metadata.lines : [];
  return lines.reduce((acc, l) => acc + nombre(l?.sorties) - nombre(l?.entrees), 0);
}

/** Date de la pièce (jj/mm/aaaa du formulaire), sinon date de création. */
export function datePc(metadata, createdAt) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(String(metadata?.date || ''));
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (isoDate(iso)) return iso;
  }
  return createdAt ? new Date(new Date(createdAt).getTime() + 3600 * 1000).toISOString().slice(0, 10) : null;
}

/** Clé de rapprochement d'un numéro GED : « 2026-1657 ». */
export function cleNumero(numero) {
  const p = parseNumero(numero);
  return p && p.prefix === 'PC' ? `${p.year}-${p.n}` : null;
}

/**
 * N° GED tapé dans « N° de référence » de Sage : « PC-2026-1657 », « PC1657 »,
 * « pc 2026/1657 », « 1657 »… L'année manquante est celle de l'écriture.
 * Un nom (« TANG CLOVIS ») ne donne rien.
 */
export function cleReference(reference, dateEcriture) {
  const m = /^\s*(?:P\.?\s*C\.?)?\s*[-_/. ]*(?:(20\d{2})\s*[-_/. ]+)?0*(\d{1,6})\s*$/i.exec(String(reference || ''));
  if (!m) return null;
  const year = m[1] ? Number(m[1]) : Number(String(dateEcriture || '').slice(0, 4));
  const n = Number(m[2]);
  return year && n ? `${year}-${n}` : null;
}

const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Mots d'au moins 3 lettres, pour comparer un bénéficiaire à « Référence » et au libellé Sage. */
export function motsNom(s) {
  return new Set((sansAccents(s).toUpperCase().match(/[A-Z]{3,}/g) || []));
}
const memeNom = (pc, s) => {
  const nom = motsNom(pc.beneficiaire);
  if (!nom.size) return false;
  const sage = new Set([...motsNom(s.refPiece), ...motsNom(s.libelle), ...motsNom(s.reference)]);
  for (const w of nom) if (sage.has(w)) return true;
  return false;
};

// ── Rapprochement ────────────────────────────────────────────────────────────

/**
 * pcs : [{ id, numero, date, montant, beneficiaire, lien? }] où lien est le
 *       rapprochement confirmé à la main ({ ecNo, … } enregistré dans la GED).
 * sorties : sorties Sage (toSortie), sur la période élargie de la fenêtre.
 * Rend chaque pièce avec son état :
 *  - « lie » : n° GED tapé dans Sage (mode « reference ») ou confirmé (« confirme ») ;
 *  - « a_confirmer » : écritures de même montant à ± fenetre jours (propositions) ;
 *  - « absent » : rien dans Sage pour l'instant.
 * et les sorties Sage sans pièce GED (ni liées, ni proposées en premier choix).
 */
export function rapprocher(pcs, sorties, { fenetre = FENETRE_JOURS } = {}) {
  const parEcNo = new Map(sorties.map((s) => [s.ecNo, s]));
  const utilisees = new Set();
  const comptes = new Map();
  for (const pc of pcs) {
    const k = cleNumero(pc.numero);
    if (k) comptes.set(k, (comptes.get(k) || 0) + 1);
  }
  const res = pcs.map((pc) => {
    const cle = cleNumero(pc.numero);
    return {
      ...pc, cle, etat: 'absent', mode: null, sage: null, ecart: 0, propositions: [], sure: false,
      sansNumero: !cle, numeroEnDouble: !!cle && comptes.get(cle) > 1,
    };
  });
  const lier = (r, s, mode) => {
    r.etat = 'lie'; r.mode = mode; r.sage = s; r.propositions = [];
    r.ecart = Math.round((r.montant - (Number(s.montant) || 0)) * 100) / 100;
    if (parEcNo.has(s.ecNo)) utilisees.add(s.ecNo);
  };

  // 1. Liens confirmés à la main : ils l'emportent sur tout le reste.
  for (const r of res) {
    if (!r.lien?.ecNo) continue;
    lier(r, parEcNo.get(Number(r.lien.ecNo)) || { ...r.lien, horsPeriode: true }, 'confirme');
  }

  // 2. N° GED tapé dans « N° de référence » de Sage.
  const parCle = new Map();
  for (const r of res) {
    if (r.etat === 'lie' || !r.cle) continue;
    if (!parCle.has(r.cle)) parCle.set(r.cle, []);
    parCle.get(r.cle).push(r);
  }
  for (const s of sorties) {
    if (utilisees.has(s.ecNo)) continue;
    const cle = cleReference(s.reference, s.date);
    if (!cle) continue;
    s.cleGed = cle;
    const cibles = (parCle.get(cle) || []).filter((r) => r.etat !== 'lie');
    if (cibles.length === 1 && !cibles[0].numeroEnDouble) lier(cibles[0], s, 'reference');
    else for (const r of cibles) r.propositions.push({ ...s, ecartJours: ecartJours(s.date, r.date), parReference: true });
  }

  // 3. Propositions : même montant, à ± fenetre jours ; même nom d'abord, puis date la plus proche.
  const libres = sorties.filter((s) => !utilisees.has(s.ecNo));
  for (const r of res) {
    if (r.etat === 'lie') continue;
    if (!r.propositions.length && r.montant && r.date) {
      r.propositions = libres
        .filter((s) => s.montant === r.montant && Math.abs(ecartJours(s.date, r.date)) <= fenetre)
        .map((s) => ({ ...s, ecartJours: ecartJours(s.date, r.date), memeNom: memeNom(r, s) }))
        .sort((a, b) => (b.memeNom - a.memeNom) || (Math.abs(a.ecartJours) - Math.abs(b.ecartJours)) || (a.ecNo - b.ecNo))
        .slice(0, MAX_PROPOSITIONS);
    }
    if (r.propositions.length) r.etat = 'a_confirmer';
  }

  // Proposition « sûre » (confirmable en lot) : premier choix au même nom, seul
  // candidat à ce nom, et premier choix d'aucune autre pièce.
  const choix = new Map();
  for (const r of res) {
    if (r.etat === 'a_confirmer') choix.set(r.propositions[0].ecNo, (choix.get(r.propositions[0].ecNo) || 0) + 1);
  }
  for (const r of res) {
    const [p0, p1] = r.propositions;
    r.sure = r.etat === 'a_confirmer' && !r.numeroEnDouble && !!p0.memeNom && !p1?.memeNom && choix.get(p0.ecNo) === 1;
  }

  // Sorties sans pièce GED : ni liées, ni premier choix d'une proposition.
  const premiersChoix = new Set(choix.keys());
  const sortiesSansPc = sorties.filter((s) => !utilisees.has(s.ecNo) && !premiersChoix.has(s.ecNo));
  return { pcs: res, sortiesSansPc };
}

/** Totaux affichés en tête de page. */
export function resume({ pcs, sortiesSansPc }) {
  const somme = (list, f) => list.reduce((a, x) => a + (Number(f(x)) || 0), 0);
  const par = (etat) => pcs.filter((p) => p.etat === etat);
  return {
    lies: par('lie').length, aConfirmer: par('a_confirmer').length, absents: par('absent').length,
    sures: pcs.filter((p) => p.sure).length,
    ecarts: pcs.filter((p) => p.etat === 'lie' && p.ecart !== 0).length,
    enDouble: pcs.filter((p) => p.numeroEnDouble).length,
    sansNumero: pcs.filter((p) => p.sansNumero).length,
    montantGed: somme(pcs, (p) => p.montant),
    sortiesSansPc: sortiesSansPc.length, montantSortiesSansPc: somme(sortiesSansPc, (s) => s.montant),
  };
}
