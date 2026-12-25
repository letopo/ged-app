// backend/src/utils/caisseFolio.js
// Folio de caisse journalier de la caissière (15/12/2026), fonctions pures + lecture Sage.
// Reprend le folio papier « CAISSE DU JJ MM AAAA » :
//  - recettes par rubrique = règlements clients de Sage Gescom du jour
//    (F_CREGLEMENT, journaux CAI1 « caisse » + OM « Orange Money » additionnés) :
//      acompte (RG_Impute = 1 ou libellé « Acompte … »)        → CAUTION
//      payeur « client comptant » 41999xx / 4711999            → sa rubrique (LABO, PHARMA…)
//      libellé « RAP », « AV RAP », « AVRAP », « AV/RAP »      → RESTE A PAYER
//      autre                                                     → AUTRES (à vérifier)
//    (vérifié au franc près sur les folios du 10 et du 11/12/2026) ;
//  - recettes manuelles (retour en caisse…) et dépenses (souvent des pièces de caisse) ;
//  - TOTAUX CUMULES (le folio part de 0 : la caisse est versée chaque jour),
//    PAYEMENT OM CAUTION / CLIENTS COMPTANT (= journal OM du jour), versements
//    déjà faits ailleurs (ex. la pharmacie qui verse au Directeur le week-end),
//    VERSEMENT NET.
import sql from 'mssql';

export const JOURNAL_CAISSE = 'CAI1';
export const JOURNAL_OM = 'OM';

/** Rubriques « client comptant » : compte payeur → libellé du folio, dans l'ordre du folio. */
export const COMPTES_RUBRIQUES = [
  ['4199992', 'GASTRO'],
  ['4199994', 'CARDIO'],
  ['4199993', 'ORL'],
  ['4199997', 'OPHTALMO'],
  ['4199996', 'PHARMA'],
  ['4199998', 'LABO'],
  ['4199999', 'CLIENT COMPTANT'],
];
const PASS = ['4711999', 'PASS'];
const ORDRE_FIN = ['CLIENT COMPTANT', 'CAUTION', 'RESTE A PAYER', 'PASS', 'AUTRES'];
const PHARMA_LABO = ['PHARMA', 'LABO'];

const estAcompte = (r) => Number(r.impute) === 1 || /^acompte/i.test(String(r.libelle || '').trim());
const estRap = (r) => /^(AV\s*\/?\s*)?RAP\b/i.test(String(r.libelle || '').trim());
const estClientComptant = (compte) => /^41999\d+$/.test(String(compte || '').trim());

/** Libellé de rubrique pour un compte « client comptant » inconnu : « CLIENT COMPTANT NEURO » → « NEURO ». */
const libelleCompte = (compte, intitule) => {
  const connu = COMPTES_RUBRIQUES.find(([c]) => c === compte);
  if (connu) return connu[1];
  const s = String(intitule || '').toUpperCase().replace(/^CLIENTS?\s+COMPTANT\s*/, '').trim();
  return s || `COMPTANT ${compte}`;
};

/** Rubrique d'un règlement → { code, libelle }. */
export function rubriqueDe(r) {
  const compte = String(r.payeur || '').trim();
  if (estAcompte(r)) return { code: 'CAUTION', libelle: 'CAUTION' };
  if (compte === PASS[0]) return { code: 'PASS', libelle: 'PASS' };
  if (estClientComptant(compte)) { const l = libelleCompte(compte, r.intitule); return { code: l, libelle: l }; }
  if (estRap(r)) return { code: 'RESTE A PAYER', libelle: 'RESTE A PAYER' };
  return { code: 'AUTRES', libelle: 'AUTRES' };
}

// Montant d'attente : la pharmacie et le labo créent leur règlement groupé du jour
// dans Sage à 1 FCFA, puis y mettent le vrai total en fin de journée (constaté le 16/12/2026).
export const MONTANT_ATTENTE = 1;

/** Rubriques dont un règlement Sage est encore au montant d'attente (1 FCFA). */
export const rubriquesEnAttente = (rubriques) => (rubriques || []).filter((r) => Number(r.attente) > 0).map((r) => r.libelle);

const rangRubrique = (libelle) => {
  const fin = ORDRE_FIN.indexOf(libelle);
  if (fin >= 0) return 100 + fin;
  const pl = PHARMA_LABO.indexOf(libelle);
  if (pl >= 0) return 50 + pl;
  const k = COMPTES_RUBRIQUES.findIndex(([, l]) => l === libelle);
  return k >= 0 ? k : 40; // spécialités inconnues : avant PHARMA / LABO
};

/**
 * Règlements Sage du jour → rubriques du folio + suggestion OM.
 * @param {Array<{ journal, payeur, intitule?, libelle, impute, montant }>} reglements
 * @returns {{ rubriques: Array<{code, libelle, montant, n, attente}>, om: { caution, clients }, total, autres: number }}
 */
export function classerReglements(reglements, { journalOm = JOURNAL_OM } = {}) {
  const parCode = new Map();
  const om = { caution: 0, clients: 0 };
  let total = 0;
  for (const r of reglements) {
    const montant = Math.round(Number(r.montant) || 0);
    if (!montant) continue;
    const rub = rubriqueDe(r);
    const cur = parCode.get(rub.code) || { ...rub, montant: 0, n: 0, attente: 0 };
    cur.montant += montant; cur.n += 1;
    if (montant === MONTANT_ATTENTE) cur.attente += 1;
    parCode.set(rub.code, cur);
    total += montant;
    if (String(r.journal || '').trim().toUpperCase() === journalOm.toUpperCase()) {
      if (estClientComptant(r.payeur) && !estAcompte(r)) om.clients += montant; else om.caution += montant;
    }
  }
  const rubriques = [...parCode.values()].filter((x) => x.montant !== 0 || x.n)
    .sort((a, b) => rangRubrique(a.libelle) - rangRubrique(b.libelle) || a.libelle.localeCompare(b.libelle));
  return { rubriques, om, total, autres: parCode.get('AUTRES')?.montant || 0 };
}

const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;';

// Heure de Douala (UTC+1, sans heure d'été) : Sage enregistre l'heure locale du poste.
const DECALAGE_MS = 3600 * 1000;
/** Instant → « AAAA-MM-JJ HH:MM:SS » à l'heure locale, pour comparer à cbCreation. */
export const heureLocale = (d) => new Date(new Date(d).getTime() + DECALAGE_MS).toISOString().slice(0, 19).replace('T', ' ');
/** « AAAA-MM-JJ » + « HH:MM » (heure locale) → instant. */
export const instantLocal = (date, hhmm) => new Date(Date.parse(`${date}T${hhmm}:00Z`) - DECALAGE_MS);

/**
 * Règlements clients d'un jour dans Sage Gescom (journaux caisse + OM).
 * Avec `arret` (instant) : la caisse est arrêtée à cette heure ; les règlements
 * du jour saisis après (pharmacie de nuit) sont rendus à part, dans `apres`,
 * car ils seront redatés au lendemain dans Sage. Ceux de la veille au soir déjà
 * redatés au jour ont été saisis avant l'arrêt : ils comptent normalement.
 * → { reglements, apres }
 */
export async function reglementsSageDuJour(pool, date, { journal = JOURNAL_CAISSE, journalOm = JOURNAL_OM, arret = null } = {}) {
  const r = await pool.request()
    .input('d', sql.Date, date).input('j', sql.VarChar(6), journal).input('o', sql.VarChar(6), journalOm)
    .query(`${LECTURE}
      SELECT r.JO_Num AS journal, r.CT_NumPayeur AS payeur, t.CT_Intitule AS intitule, r.RG_Libelle AS libelle,
             r.RG_Impute AS impute, r.RG_Montant AS montant, CONVERT(varchar(19), r.cbCreation, 120) AS saisi
      FROM F_CREGLEMENT r LEFT JOIN F_COMPTET t ON t.CT_Num = r.CT_NumPayeur
      WHERE r.RG_Date = @d AND r.JO_Num IN (@j, @o)`);
  if (!arret) return { reglements: r.recordset, apres: [] };
  const limite = heureLocale(arret);
  const apres = r.recordset.filter((x) => x.saisi && x.saisi > limite);
  return { reglements: r.recordset.filter((x) => !(x.saisi && x.saisi > limite)), apres };
}

/** Résumé de règlements (nombre, montant, par rubrique) pour l'affichage. */
export function resumeReglements(liste, { journalOm = JOURNAL_OM } = {}) {
  if (!liste.length) return { n: 0, montant: 0, rubriques: [] };
  const c = classerReglements(liste, { journalOm });
  return {
    n: liste.length,
    montant: c.total,
    rubriques: c.rubriques.map((x) => ({ libelle: x.libelle, montant: x.montant, n: x.n })),
    premier: liste.map((x) => x.saisi).filter(Boolean).sort()[0] || null,
  };
}

/**
 * Folio calculé, comme sur le papier : lignes avec solde courant (départ à 0),
 * totaux, payements OM, versement net, et « recette caisse du jour » pour le
 * brouillard de la comptable (rubriques − OM).
 * @param {{ rubriques, omCaution, omClients }} f
 * @param {Array<{ type, montant, libelle, ordre? }>} lignes  recettes manuelles et dépenses
 */
export function calculerFolio(f, lignes) {
  let solde = 0;
  const out = [];
  for (const r of f.rubriques || []) {
    const mt = Math.round(Number(r.montant) || 0);
    solde += mt;
    out.push({ origine: 'sage', type: 'recette', libelle: r.libelle, code: r.code, montant: mt, n: r.n, attente: Number(r.attente) || 0, solde });
  }
  const tri = (a, b) => (a.type === b.type ? (a.ordre || 0) - (b.ordre || 0) : a.type === 'recette' ? -1 : 1);
  for (const l of [...lignes].sort(tri)) {
    const mt = Math.round(Number(l.montant) || 0);
    solde += l.type === 'recette' ? mt : -mt;
    out.push({ ...l, origine: l.documentId ? 'pc' : 'manuel', montant: mt, solde });
  }
  const recettesSage = out.filter((l) => l.origine === 'sage').reduce((s, l) => s + l.montant, 0);
  const recettes = out.filter((l) => l.type === 'recette').reduce((s, l) => s + l.montant, 0);
  const depenses = out.filter((l) => l.type === 'depense').reduce((s, l) => s + l.montant, 0);
  const omCaution = Math.round(Number(f.omCaution) || 0);
  const omClients = Math.round(Number(f.omClients) || 0);
  const om = omCaution + omClients;
  const versements = (f.versements || []).map((v) => ({ libelle: String(v.libelle || ''), montant: Math.round(Number(v.montant) || 0) })).filter((v) => v.montant);
  const autresVersements = versements.reduce((s, v) => s + v.montant, 0);
  return {
    lignes: out,
    totaux: {
      recettesSage, recettes, depenses, solde: recettes - depenses,
      omCaution, omClients, om, versements, autresVersements,
      versementRecettes: recettes - om - autresVersements, versementNet: recettes - om - autresVersements - depenses,
      recetteCaisse: recettesSage - om, // « Recette du JJ » du brouillard mensuel
    },
  };
}

/**
 * Lignes du brouillard mensuel tirées d'un folio signé : « Recette du JJ »
 * (rubriques Sage − payements OM), puis les recettes manuelles et les dépenses.
 */
export function lignesBrouillardDuFolio(date, calc) {
  const j = Number(date.slice(8));
  const out = [];
  if (calc.totaux.recetteCaisse) out.push({ type: 'recette', libelle: `Recette du ${j}`, montant: calc.totaux.recetteCaisse, ordre: 0, documentId: null, piece: null });
  let ordre = 1;
  for (const l of calc.lignes) {
    if (l.origine === 'sage') continue;
    out.push({ type: l.type, libelle: l.libelle, montant: l.montant, ordre: ordre++, documentId: l.documentId || null, piece: l.piece || null });
  }
  return out.filter((l) => l.montant > 0);
}

/** Ligne du payement OM reprise d'un folio signé (« PAIEMENT OM CAUTION » = cautions + clients). */
export function lignesOmDuFolio(date, calc) {
  return calc.totaux.om > 0 ? [{ type: 'recette', libelle: 'PAIEMENT OM CAUTION', montant: calc.totaux.om, ordre: 1, documentId: null, piece: null }] : [];
}
