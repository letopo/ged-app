// backend/src/utils/commandesSage.js — Suivi des commandes fournisseurs, étape 3
// (23/12/2026) : une facture du suivi est-elle payée en comptabilité ? Lecture
// SEULE du compte du fournisseur dans Sage (F_ECRITUREC, CT_Num = compte tiers).
//
// Ce que montre le compte de DNI-TECH (4013206) en 2026 :
//  - la facture est passée au journal OD, au crédit, SANS son n° (EC_RefPiece =
//    nom court du fournisseur, EC_Reference vide) : on la retrouve au montant ;
//  - le montant passé est souvent NET de la retenue IR 5,5 % (660 000 → 623 700) ;
//  - le paiement (chèque SGBC1/BK2, caisse CAIDEP) est au débit, et presque
//    toujours lettré avec la facture (même EC_Lettrage) → paiement certain ;
//  - quelques paiements ne sont pas lettrés (chèque BK2 du 01/10) : même montant,
//    après la facture → « payée (à confirmer) ».
import sql from 'mssql';

export const TAUX_IR = 0.055;
const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;\n';
const DAY = 86_400_000;
const TOLERANCE = 1; // F CFA d'arrondi
const AVANT_FACTURE = 45; // jours : la facture comptable peut précéder la date du suivi
const APRES_FACTURE = 150;

export const STATUTS_SAGE = {
  paye: 'Payée',
  aConfirmer: 'Payée (à confirmer)',
  // Prudents : un chèque groupé non lettré n'est pas rattachable à une facture
  nonPaye: 'Paiement non retrouvé',
  absente: 'Facture non retrouvée',
};

const jours = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const proche = (a, b) => Math.abs(Number(a) - Number(b)) <= TOLERANCE;
const net = (ttc) => Math.round(ttc * (1 - TAUX_IR));
export const normaliser = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const MOTS_VIDES = new Set(['ACHAT', 'FACTURE', 'COMMANDE', 'SOLUTION', 'SOLUTIONS', 'ARTICLES', 'AVEC', 'POUR', 'DANS']);
/** Mots significatifs (5 lettres et plus) de l'objet et des articles d'une commande. */
export function motsCommande(objet, designations = []) {
  const mots = normaliser([objet, ...designations].join(' ')).split(/[^A-Z0-9]+/).filter((m) => m.length >= 5 && !/^\d+$/.test(m) && !MOTS_VIDES.has(m));
  return [...new Set(mots)].slice(0, 12);
}

/** Écritures du compte tiers depuis une date (incluse). */
export async function ecrituresTiers(pool, ctNum, depuis) {
  const r = await pool.request()
    .input('t', sql.VarChar(17), ctNum)
    .input('m', sql.Date, `${String(depuis).slice(0, 7)}-01`)
    .query(`${LECTURE}
      SELECT e.EC_No, CONVERT(varchar(10), DATEADD(day, e.EC_Jour - 1, e.JM_Date), 23) AS jour,
             RTRIM(e.JO_Num) AS journal, RTRIM(e.EC_Piece) AS piece, RTRIM(ISNULL(e.EC_Intitule, '')) AS libelle,
             e.EC_Sens AS sens, e.EC_Montant AS montant, e.EC_Lettre AS lettre, RTRIM(ISNULL(e.EC_Lettrage, '')) AS lettrage
      FROM F_ECRITUREC e
      WHERE e.CT_Num = @t AND e.JM_Date >= @m
      ORDER BY e.JM_Date, e.EC_Jour, e.EC_No`);
  return r.recordset.map((x) => ({
    ecNo: Number(x.EC_No), date: x.jour, journal: x.journal, piece: x.piece, libelle: x.libelle,
    sens: x.sens ? 'C' : 'D', montant: Number(x.montant) || 0,
    lettrage: x.lettre && x.lettrage ? x.lettrage : null,
  })).filter((e) => e.date >= depuis);
}

/** Comptes fournisseurs (CT_Type = 1) dont le nom ou le n° contient le texte. */
export async function chercherFournisseursSage(pool, q) {
  const r = await pool.request().input('q', sql.VarChar(80), `%${String(q).trim()}%`).query(`${LECTURE}
    SELECT TOP 20 RTRIM(CT_Num) AS ctNum, RTRIM(CT_Intitule) AS intitule, RTRIM(ISNULL(CG_NumPrinc, '')) AS compte
    FROM F_COMPTET WHERE CT_Type = 1 AND (CT_Intitule LIKE @q OR CT_Num LIKE @q) ORDER BY CT_Intitule`);
  return r.recordset;
}

/** Mode de paiement du suivi d'après le journal et le libellé Sage. */
export function modeDepuisSage(e) {
  const lib = String(e.libelle || '').toUpperCase();
  if (/^CAI/.test(String(e.journal || '').toUpperCase())) return 'Espèces (caisse)';
  if (/\bCHQ\b|CH[EÈ]QUE/.test(lib)) return 'Chèque';
  if (/\bVIR/.test(lib)) return 'Virement bancaire';
  return 'Virement bancaire';
}
/** « CHQ N° 367184131/ DNI… » → « CHQ N° 367184131 » ; sinon journal + n° de pièce. */
export function refDepuisSage(e) {
  const m = String(e.libelle || '').match(/CHQ\s*N?°?\s*\d+/i);
  return m ? m[0].replace(/\s+/g, ' ').trim() : `${e.journal} ${e.piece}`.trim();
}
const resume = (e) => e && ({ date: e.date, journal: e.journal, piece: e.piece, libelle: e.libelle, montant: e.montant, lettrage: e.lettrage });

/**
 * Rapproche les factures du suivi (d'UN fournisseur) des écritures de son compte.
 * Chaque écriture ne sert qu'une fois. Les factures sont traitées de la plus
 * ancienne à la plus récente.
 * @param factures [{ id, numero, dateFacture, dateCommande, montantTtc, mots }]
 * @returns Map(id → { statut, facture, paiements, montantPaye, retenue, datePaiement, modePaiement, refPaiement })
 */
export function rapprocher(ecritures, factures) {
  const credits = ecritures.filter((e) => e.sens === 'C' && e.montant > 0);
  const debits = ecritures.filter((e) => e.sens === 'D' && e.montant > 0);
  const pris = new Set();
  const out = new Map();
  const tri = [...factures].sort((a, b) => String(a.dateFacture || a.dateCommande || '').localeCompare(String(b.dateFacture || b.dateCommande || '')));

  for (const f of tri) {
    const ttc = Number(f.montantTtc) || 0;
    const ref = f.dateFacture || f.dateCommande;
    if (!(ttc > 0) || !ref) { out.set(f.id, { statut: STATUTS_SAGE.absente, paiements: [] }); continue; }
    const montants = [ttc, net(ttc)];
    const dansFenetre = (e) => { const d = jours(e.date, ref); return d >= -AVANT_FACTURE && d <= APRES_FACTURE; };

    // 1. La facture dans la comptabilité (crédit, même montant TTC ou net d'IR)
    const facture = credits
      .filter((e) => !pris.has(e.ecNo) && montants.some((m) => proche(e.montant, m)) && dansFenetre(e))
      .sort((a, b) => Math.abs(jours(a.date, ref)) - Math.abs(jours(b.date, ref)))[0] || null;
    if (facture) pris.add(facture.ecNo);

    // 2. Ses paiements : lettrés avec elle (certain), sinon même montant après (à confirmer)
    let paiements = [];
    let certain = false;
    let soldeeParLettrage = false;
    if (facture?.lettrage) {
      // Une même lettre peut regrouper plusieurs factures et plusieurs règlements :
      // on prend le règlement du même montant ; si la facture est seule dans son
      // groupe, tous les règlements du groupe sont les siens.
      const groupe = debits.filter((e) => !pris.has(e.ecNo) && e.lettrage === facture.lettrage);
      const exact = groupe.find((e) => [facture.montant, ...montants].some((m) => proche(e.montant, m)));
      const seule = credits.filter((e) => e.lettrage === facture.lettrage).length === 1;
      if (exact) paiements = [exact];
      else if (seule) paiements = groupe;
      certain = paiements.length > 0;
      // Lettrée = soldée dans Sage, même si le règlement est groupé avec d'autres
      if (!paiements.length) soldeeParLettrage = true;
    }
    if (!paiements.length && !soldeeParLettrage) {
      const attendus = facture ? [facture.montant, ...montants] : montants;
      const depuis = facture?.date || ref;
      const p = debits
        .filter((e) => !pris.has(e.ecNo) && !e.lettrage && attendus.some((m) => proche(e.montant, m)) && jours(e.date, depuis) >= -10 && jours(e.date, depuis) <= APRES_FACTURE)
        .sort((a, b) => jours(a.date, depuis) - jours(b.date, depuis))[0];
      if (p) paiements = [p];
    }
    // Acompte payé directement (caisse) sans facture comptable : même mots que la commande
    let acompte = false;
    if (!paiements.length && !facture && f.mots?.length) {
      const p = debits
        .filter((e) => !pris.has(e.ecNo) && !e.lettrage && e.montant < ttc && jours(e.date, ref) >= -10 && jours(e.date, ref) <= APRES_FACTURE
          && f.mots.some((m) => normaliser(e.libelle).includes(m)))
        .sort((a, b) => jours(a.date, ref) - jours(b.date, ref))[0];
      if (p) { paiements = [p]; acompte = true; }
    }
    paiements.forEach((e) => pris.add(e.ecNo));

    const paye = soldeeParLettrage ? facture.montant : paiements.reduce((t, e) => t + e.montant, 0);
    const dernier = paiements.length ? paiements.reduce((a, b) => (a.date >= b.date ? a : b)) : null;
    // Facture passée nette d'IR (ou payée nette) : la différence est la retenue à la source
    const retenue = (facture && proche(facture.montant, net(ttc))) || (paye && proche(paye, net(ttc))) ? ttc - net(ttc) : null;
    let statut;
    if (soldeeParLettrage) statut = STATUTS_SAGE.paye;
    else if (paiements.length) statut = certain ? STATUTS_SAGE.paye : STATUTS_SAGE.aConfirmer;
    else statut = facture ? STATUTS_SAGE.nonPaye : STATUTS_SAGE.absente;
    out.set(f.id, {
      statut,
      facture: resume(facture),
      paiements: paiements.map(resume),
      montantPaye: paye || null,
      acompte,
      lettrageGroupe: soldeeParLettrage ? facture.lettrage : null,
      retenue,
      datePaiement: dernier?.date || null,
      modePaiement: dernier ? modeDepuisSage(dernier) : null,
      refPaiement: dernier ? refDepuisSage(dernier) : null,
    });
  }
  return out;
}
