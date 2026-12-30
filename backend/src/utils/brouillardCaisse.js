// backend/src/utils/brouillardCaisse.js
// Brouillard de caisse mensuel (15/12/2026), fonctions pures + lecture Sage.
// Reprend le classeur Excel « BROUILLARD DE CAISSE <MOIS> » :
//  - un folio par jour : « Report du <veille> », « Recette du <jour> » (= total
//    du journal Sage CAI1 « Caisse principale » du jour, vérifié sur août 2026),
//    puis les opérations (recettes : retours en caisse… ; dépenses : missions,
//    remboursements, achats…), solde courant ;
//  - l'onglet « C » : centralisation journalière (recettes, dépenses, solde) et
//    état des recettes / dépenses par jour de la semaine et par semaine.
import sql from 'mssql';
import { jourChome } from './caissePermanence.js';

export const MOIS = ['JANVIER', 'FÉVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOÛT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DÉCEMBRE'];
export const JOURS_COURTS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
export const JOURNAL_RECETTES = 'CAI1';
export const COMPTE_CAISSE = '5711000';

const pad = (n) => String(n).padStart(2, '0');
export const nbJours = (annee, mois) => new Date(Date.UTC(annee, mois, 0)).getUTCDate();
export const isoJour = (annee, mois, j) => `${annee}-${pad(mois)}-${pad(j)}`;
export const joursDuMois = (annee, mois) => Array.from({ length: nbJours(annee, mois) }, (_, i) => isoJour(annee, mois, i + 1));
/** 0 = lundi … 6 = dimanche */
export const jourSemaine = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
export const moisPrecedent = (annee, mois) => (mois === 1 ? { annee: annee - 1, mois: 12 } : { annee, mois: mois - 1 });
export const libelleMois = (annee, mois) => `${MOIS[mois - 1]} ${annee}`;

/** Montant entier de FCFA (« 12 500 », « 12500,00 ») ; null si invalide. */
export function parseMontant(v, { allowZero = false } = {}) {
  if (typeof v === 'number') return Number.isFinite(v) && Number.isInteger(Math.round(v)) && (v > 0 || (allowZero && v === 0)) ? Math.round(v) : null;
  const s = String(v ?? '').replace(/[\s  ]/g, '').replace(/,00$/, '').replace(/\.00$/, '');
  if (!/^\d{1,13}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 || (allowZero && n === 0) ? n : null;
}

/** Ordre d'affichage d'un jour : recettes Sage d'abord, puis l'ordre de saisie. */
const rang = (l) => (l.origine === 'sage' || (l.origine === 'folio' && /^recette du/i.test(String(l.libelle || ''))) ? 0 : 1);
export const trierLignes = (lignes) => [...lignes].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : rang(a) - rang(b) || (a.ordre || 0) - (b.ordre || 0)));

/**
 * Brouillard calculé : jours (report, recettes, dépenses, solde, lignes avec solde
 * courant), totaux du mois et état par semaine (semaines du lundi au dimanche).
 * @param {{ annee, mois, soldeOuverture }} m
 * @param {Array<{ date, type, montant, origine?, ordre? }>} lignes
 */
export function calculer(m, lignes) {
  const parJour = new Map();
  for (const l of trierLignes(lignes)) {
    if (!parJour.has(l.date)) parJour.set(l.date, []);
    parJour.get(l.date).push(l);
  }
  let solde = Number(m.soldeOuverture) || 0;
  let recettes = 0, depenses = 0;
  const jours = joursDuMois(m.annee, m.mois).map((date) => {
    const report = solde;
    let r = 0, d = 0;
    const ls = (parJour.get(date) || []).map((l) => {
      const mt = Number(l.montant) || 0;
      if (l.type === 'recette') { r += mt; solde += mt; } else { d += mt; solde -= mt; }
      return { ...l, montant: mt, solde };
    });
    recettes += r; depenses += d;
    return { date, jourSemaine: jourSemaine(date), chome: jourChome(date), report, recettes: r, depenses: d, solde, lignes: ls };
  });
  // Semaines du lundi au dimanche (la 1re commence le 1er du mois)
  const semaines = [];
  for (const j of jours) {
    if (!semaines.length || j.jourSemaine === 0) semaines.push({ numero: semaines.length + 1, du: j.date, au: j.date, recettes: Array(7).fill(0), depenses: Array(7).fill(0) });
    const s = semaines[semaines.length - 1];
    s.au = j.date;
    s.recettes[j.jourSemaine] += j.recettes;
    s.depenses[j.jourSemaine] += j.depenses;
  }
  for (const s of semaines) {
    s.totalRecettes = s.recettes.reduce((a, b) => a + b, 0);
    s.totalDepenses = s.depenses.reduce((a, b) => a + b, 0);
  }
  const joursAvecRecette = jours.filter((j) => j.recettes > 0).length;
  return {
    jours, semaines,
    totaux: {
      soldeOuverture: Number(m.soldeOuverture) || 0, recettes, depenses, soldeFinal: solde,
      moyenneRecettes: joursAvecRecette ? Math.round(recettes / joursAvecRecette) : 0,
      joursAvecRecette,
    },
  };
}

/**
 * Jours dont le folio manque pour clôturer le mois. La caisse principale est fermée
 * les samedis, dimanches et jours fériés (les recettes sont comptées le jour ouvré
 * suivant) : ces jours restent vides et ne bloquent pas, sauf folio envoyé non signé.
 * @param {Record<string, { etat: string }>} folios
 */
export function foliosManquants(annee, mois, folios, debut, fin) {
  return joursDuMois(annee, mois).filter((d) => {
    if (d < debut || d > fin) return false;
    const etat = folios[d]?.etat;
    if (etat === 'signe') return false;
    return !jourChome(d) || etat === 'en_signature' || etat === 'refuse';
  });
}

// ── Sage : recette du jour = total du journal CAI1 sur le compte caisse ─────

const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;';

/** Map « AAAA-MM-JJ » → total encaissé (journal des recettes, débit du compte caisse). */
export async function recettesSage(pool, annee, mois, { journal = JOURNAL_RECETTES, compte = COMPTE_CAISSE } = {}) {
  const r = await pool.request()
    .input('j', sql.VarChar(6), journal).input('c', sql.VarChar(13), compte).input('m', sql.Date, isoJour(annee, mois, 1))
    .query(`${LECTURE}
      SELECT e.EC_Jour AS jour, SUM(e.EC_Montant) AS total, COUNT(*) AS n
      FROM F_ECRITUREC e
      WHERE e.JO_Num = @j AND e.CG_Num = @c AND e.JM_Date = @m AND e.EC_Sens = 0
      GROUP BY e.EC_Jour`);
  const out = new Map();
  for (const x of r.recordset) {
    const j = Number(x.jour);
    if (j >= 1 && j <= nbJours(annee, mois)) out.set(isoJour(annee, mois, j), { total: Math.round(Number(x.total) || 0), n: Number(x.n) || 0 });
  }
  return out;
}

/**
 * Lignes « sage » à écrire pour le mois : une « Recette du JJ » par jour encaissé.
 * Renvoie { aCreer, aModifier, aSupprimer } face aux lignes « sage » déjà là.
 * Un jour dont la recette vient du classeur Excel importé (« Recette du … »)
 * n'est pas touché : le brouillard déjà tenu fait foi.
 */
// (importée d'Excel, ou corrigée à la main par la comptable : elle fait foi aussi)
export const estRecetteDuJour = (l) => l.type === 'recette' && ['import', 'manuel'].includes(l.origine) && /^recette du/i.test(String(l.libelle || '').trim());
export function rapprocherRecettesSage(existantes, recettes) {
  const bloques = new Set(existantes.filter(estRecetteDuJour).map((l) => l.date));
  // Jour repris d'un folio signé par le DG : la recette du folio fait foi
  const folios = new Set(existantes.filter((l) => l.origine === 'folio').map((l) => l.date));
  const parDate = new Map(existantes.filter((l) => l.origine === 'sage').map((l) => [l.date, l]));
  const aCreer = [], aModifier = [], aSupprimer = [];
  for (const [date, { total }] of recettes) {
    const ex = parDate.get(date);
    if (!total || bloques.has(date) || folios.has(date)) continue;
    if (!ex) aCreer.push({ date, montant: total, libelle: `Recette du ${Number(date.slice(8))}` });
    else if (Number(ex.montant) !== total) aModifier.push({ id: ex.id, montant: total });
  }
  for (const [date, ex] of parDate) if (!recettes.get(date)?.total || folios.has(date)) aSupprimer.push(ex.id);
  return { aCreer, aModifier, aSupprimer };
}

// ── Import du classeur Excel ────────────────────────────────────────────────

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const MOIS_NORM = MOIS.map(norm);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : (v == null || v === '' ? 0 : (parseMontant(v, { allowZero: true }) ?? 0)));
const cellTxt = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());

/** Colonnes d'un folio d'après son en-tête (elles varient d'un onglet à l'autre). */
function colonnes(rows) {
  for (let r = 0; r < Math.min(rows.length, 20); r += 1) {
    const row = Array.from(rows[r] || [], norm);
    const recettes = row.indexOf('RECETTES'), depenses = row.indexOf('DEPENSES');
    if (recettes < 0 || depenses < 0) continue;
    const libelle = row.findIndex((v) => v.startsWith('LIBELLE'));
    const code = row.indexOf('CODE');
    const solde = row.indexOf('SOLDE');
    const piece = row.findIndex((v) => v === 'N°' || v === 'NO' || v === 'N');
    return { ligne: r + 1 < rows.length && /PIECE/.test(Array.from(rows[r + 1] || [], norm).join(' ')) ? r + 1 : r, recettes, depenses, libelle: libelle >= 0 ? libelle : 2, code: code >= 0 ? code : null, piece: piece >= 0 ? piece : 0, solde: solde >= 0 ? solde : depenses + 1 };
  }
  return null;
}

/**
 * Lit un classeur « brouillard de caisse » déjà réduit en tableaux de valeurs.
 * @param {Array<{ name: string, rows: any[][] }>} feuilles  (rows[r][c], 0-indexé : A = 0)
 * Les onglets des jours à venir (après `aujourdhui`) sont ignorés : le classeur est
 * recopié d'un mois à l'autre et ils contiennent encore les chiffres du mois d'avant.
 * @returns {{ annee, mois, caissier, soldeOuverture, lignes: [{ date, type, libelle, piece, codeCompta, montant, origine }], jours: number, avertissements: string[] }}
 */
export function lireClasseur(feuilles, { aujourdhui = null } = {}) {
  const avertissements = [];
  const jours = feuilles.filter((f) => /^\d{1,2}$/.test(String(f.name).trim()) && Number(f.name) >= 1 && Number(f.name) <= 31)
    .sort((a, b) => Number(a.name) - Number(b.name));
  if (!jours.length) throw Object.assign(new Error('Aucun onglet de jour (1, 2, 3…) dans ce fichier : est-ce bien un brouillard de caisse ?'), { status: 400 });

  // En-tête : « Exercice : 2026 », « Mois de : AOUT », « Caissier : … » (colonnes H / I)
  let annee = null, mois = null, caissier = null;
  const entete = (rows) => {
    for (const row of rows.slice(0, 12)) {
      for (let c = 0; c < (row?.length || 0); c += 1) {
        const k = norm(row[c]);
        const v = row[c + 1];
        if (k.startsWith('EXERCICE') && annee == null && Number(v) > 2000) annee = Number(v);
        if (k.startsWith('MOIS DE') && mois == null) { const i = MOIS_NORM.indexOf(norm(v)); if (i >= 0) mois = i + 1; }
        if (k.startsWith('CAISSI') && caissier == null && cellTxt(v)) caissier = cellTxt(v);
      }
    }
  };
  entete(jours[0].rows);
  const c = feuilles.find((f) => norm(f.name) === 'C');
  if ((annee == null || mois == null) && c) entete(c.rows);
  if (annee == null || mois == null) throw Object.assign(new Error('Année ou mois introuvable dans l’en-tête (« Exercice : » / « Mois de : »).'), { status: 400 });

  // Solde d'ouverture : « Report du … » de l'onglet C, sinon celui du premier jour
  const reportDe = (rows) => {
    const col = colonnes(rows);
    if (!col) return null;
    for (const row of rows) {
      for (let k = col.libelle; k < (col.code ?? col.recettes); k += 1) if (/^REPORT DU/.test(norm(row?.[k]))) return num(row[col.solde]);
    }
    return null;
  };
  // (l'onglet C peut dater du mois d'avant : la feuille du 1er jour fait foi)
  const reportC = c ? reportDe(c.rows) : null;
  const report1 = reportDe(jours[0].rows);
  const soldeOuverture = report1 || reportC || 0;
  if (report1 && reportC && report1 !== reportC) avertissements.push(`Report d’ouverture : ${report1} sur l’onglet ${jours[0].name}, ${reportC} sur l’onglet C. Celui de l’onglet ${jours[0].name} est retenu.`);

  const lignes = [];
  const max = nbJours(annee, mois);
  const futurs = [];
  for (const f of jours) {
    const j = Number(f.name);
    if (j > max) { avertissements.push(`Onglet ${f.name} ignoré : ${libelleMois(annee, mois)} n’a que ${max} jours.`); continue; }
    const date = isoJour(annee, mois, j);
    if (aujourdhui && date > aujourdhui) { futurs.push(j); continue; }
    const col = colonnes(f.rows);
    if (!col) { avertissements.push(`Onglet ${f.name} ignoré : en-tête « RECETTES / DEPENSES » introuvable.`); continue; }
    let rec0 = 0, dep0 = 0;
    for (let r = col.ligne + 1; r < f.rows.length; r += 1) {
      const row = f.rows[r] || [];
      if (Array.from(row, norm).some((v) => /^(TOTAUX|VISA (COMPTABLE|DIRECTEUR)|MEMO)/.test(v))) break;
      // Le libellé est en C, parfois en D ou E (cellules fusionnées)
      let lib = '';
      for (let k = col.libelle; k < (col.code ?? col.recettes) && !lib; k += 1) lib = cellTxt(row[k]);
      const nlib = norm(lib);
      if (/^REPORT DU/.test(nlib)) continue;
      const rec = num(row[col.recettes]), dep = num(row[col.depenses]);
      if (!rec && !dep) continue;
      // Ligne de totaux du folio (sans libellé) : ignorée ; signalée si elle ne tombe pas juste
      if (!lib) {
        if (rec !== rec0 || dep !== dep0) avertissements.push(`Jour ${j} : montant sans libellé ignoré (${rec ? `recette ${rec}` : `dépense ${dep}`}).`);
        continue;
      }
      if (rec < 0 || dep < 0) { avertissements.push(`Jour ${j} : montant négatif ignoré (« ${lib} »).`); continue; }
      const piece = cellTxt(row[col.piece]);
      const commun = {
        date, piece: norm(piece) === 'D' ? null : (piece.slice(0, 40) || null),
        codeCompta: col.code != null ? (cellTxt(row[col.code]).slice(0, 20) || null) : null, origine: 'import',
      };
      const recetteDuJour = /^RECETTE DU/.test(nlib);
      if (rec) lignes.push({ ...commun, type: 'recette', libelle: (recetteDuJour ? `Recette du ${j}` : lib).slice(0, 200), montant: rec });
      if (dep) lignes.push({ ...commun, type: 'depense', libelle: lib.slice(0, 200), montant: dep });
      rec0 += rec; dep0 += dep;
    }
  }
  if (futurs.length) avertissements.push(`Onglets ${futurs[0]} à ${futurs[futurs.length - 1]} ignorés : ces jours ne sont pas encore arrivés.`);
  return { annee, mois, caissier, soldeOuverture, lignes, jours: jours.length, avertissements };
}

/** Un classeur exceljs → [{ name, rows }] (valeurs calculées des formules). */
export function feuillesExcelJs(workbook) {
  const valeur = (v) => {
    if (v == null) return null;
    if (typeof v === 'object') {
      if ('result' in v) return v.result ?? null;
      if ('richText' in v) return v.richText.map((t) => t.text).join('');
      if ('text' in v) return v.text;
      if (v instanceof Date) return v;
      return null;
    }
    return v;
  };
  return workbook.worksheets.map((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      const vals = [];
      row.eachCell({ includeEmpty: true }, (cell, cIdx) => { vals[cIdx - 1] = valeur(cell.value); });
      rows[r - 1] = vals;
    });
    for (let i = 0; i < rows.length; i += 1) if (!rows[i]) rows[i] = [];
    return { name: ws.name, rows };
  });
}

// ── Brouillard journalier (24/12/2026) : deux journaux tenus jour par jour ──

export const JOURNAUX = { caisse: 'Brouillard de caisse', om: 'Payement OM' };
// Documents du jour envoyés au DG : les deux journaux tenus à la main, et la liste
// des règlements clients lue dans Sage (utils/reglementsClients.js)
export const FEUILLES_JOUR = { ...JOURNAUX, regl: 'Liste des règlements' };
export const feuilleValide = (j) => (Object.hasOwn(FEUILLES_JOUR, j) ? j : null);
export const journalValide = (j) => (Object.hasOwn(JOURNAUX, j) ? j : null);

/** État d'un envoi au DG d'après le document : en_signature, signe, refuse. */
export const etatEnvoi = (status) => (status === 'approved' ? 'signe' : status === 'rejected' ? 'refuse' : 'en_signature');

/**
 * Un jour ne se modifie plus si lui-même, ou un jour suivant du même journal, est
 * chez le DG ou signé : son solde est le report des jours d'après.
 * @param {Record<string, { etat: string }>} envois  date → envoi du journal
 * @returns {string|null} la date de l'envoi qui bloque
 */
export function jourBloquePar(envois, date) {
  let bloque = null;
  for (const [d, e] of Object.entries(envois || {})) {
    if (d >= date && (e.etat === 'en_signature' || e.etat === 'signe') && (!bloque || d < bloque)) bloque = d;
  }
  return bloque;
}
