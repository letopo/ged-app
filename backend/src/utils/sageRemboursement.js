// backend/src/utils/sageRemboursement.js
// Remboursements de patients (09/12/2026), LECTURE SEULE dans Sage.
// Une facture de vente dont le « net à payer » est négatif (l'avance versée
// dépasse le total des soins) est un remboursement dû au patient : c'est la
// facture « en négatif » que les secrétaires imprimaient pour la comptable.
// En 2026 : 457 factures négatives ; 187 des 243 remboursements payés en caisse
// (journal CAIDEP, débit 4121000) ont exactement le montant d'une de ces factures.
import sql from 'mssql';

export const REMBOURSEMENT_CATEGORY = 'Demande de remboursement';
export const REMBOURSEMENT_POSTE = 'remboursement_patient';
export const COMPTE_PATIENTS = '4121000';
/** Sans recherche : les factures négatives des 90 derniers jours. */
export const JOURS_RECENTS = 90;
const LIMITE = 60;

const LECTURE = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;\n';
const str = (v) => String(v ?? '').trim();
const num = (v) => Number(v) || 0;
const iso = (d) => (d && new Date(d).getUTCFullYear() > 1900 ? new Date(d).toISOString().slice(0, 10) : null);

export const normPiece = (v) => str(v).toUpperCase().replace(/\s+/g, '');
export const isPiece = (v) => /^[A-Z0-9-]{3,13}$/.test(v);

/** Montant à rendre au patient : l'opposé du net à payer, arrondi au franc ; 0 si la facture n'est pas négative. */
export const montantARembourser = (netAPayer) => {
  const n = Math.round(num(netAPayer));
  return n < 0 ? -n : 0;
};

/** Déjà versé par le patient (avances, acomptes) : total de la facture − net à payer. */
export const dejaVerse = (totalTTC, netAPayer) => Math.round(num(totalTTC) - num(netAPayer));

/** Recherche saisie par la secrétaire : nom du patient, n° de compte Sage ou n° de facture. */
export function normRecherche(v) {
  const s = str(v).replace(/\s+/g, ' ').slice(0, 60);
  return s.length >= 2 ? s : '';
}

/**
 * Factures de vente à net à payer négatif. Sans recherche : les JOURS_RECENTS
 * derniers jours ; avec recherche : depuis 2022. Pour chacune, le remboursement
 * déjà passé en caisse dans Sage s'il existe (même patient, même montant, après
 * la facture) : indice pour éviter de rembourser deux fois.
 */
export async function listFacturesNegatives(pool, { q = '', journal = 'CAIDEP', today = new Date() } = {}) {
  const req = pool.request().input('max', sql.Int, LIMITE).input('jo', sql.VarChar(6), journal).input('cpt', sql.VarChar(13), COMPTE_PATIENTS);
  const where = ['E.DO_Domaine = 0', 'E.DO_Type IN (6, 7)', 'E.DO_NetAPayer <= -1'];
  const recherche = normRecherche(q);
  if (recherche) {
    req.input('q', sql.VarChar(80), `%${recherche.replace(/[[%_]/g, '[$&]')}%`);
    where.push("E.DO_Date >= '2022-01-01'", '(T.CT_Intitule LIKE @q OR E.DO_Tiers LIKE @q OR E.DO_Piece LIKE @q)');
  } else {
    req.input('depuis', sql.Date, new Date(today.getTime() - JOURS_RECENTS * 86_400_000));
    where.push('E.DO_Date >= @depuis');
  }
  const r = await req.query(`${LECTURE}
    SELECT TOP (@max) E.DO_Piece, E.DO_Type, E.DO_Date, E.DO_Ref, E.DO_Tiers, T.CT_Intitule AS nomPatient,
           E.DO_TotalTTC, E.DO_MontantRegle, E.DO_NetAPayer, P.CT_Intitule AS nomPayeur, E.CT_NumPayeur,
           C.JM_Date AS caisseMois, C.EC_Jour AS caisseJour, C.EC_Piece AS caissePiece
    FROM F_DOCENTETE E
    LEFT JOIN F_COMPTET T ON T.CT_Num = E.DO_Tiers
    LEFT JOIN F_COMPTET P ON P.CT_Num = E.CT_NumPayeur
    OUTER APPLY (
      SELECT TOP 1 X.JM_Date, X.EC_Jour, X.EC_Piece FROM F_ECRITUREC X
      WHERE X.JO_Num = @jo AND X.CG_Num = @cpt AND X.EC_Sens = 0 AND X.CT_Num = E.DO_Tiers
        AND ABS(X.EC_Montant + E.DO_NetAPayer) < 1 AND X.JM_Date >= DATEADD(month, DATEDIFF(month, 0, E.DO_Date), 0)
      ORDER BY X.JM_Date, X.EC_Jour) C
    WHERE ${where.join(' AND ')}
    ORDER BY E.DO_Date DESC, E.DO_Piece DESC`);
  return r.recordset.map(toFactureNegative);
}

export function toFactureNegative(x) {
  const mois = iso(x.caisseMois);
  return {
    piece: str(x.DO_Piece), comptabilisee: Number(x.DO_Type) === 7, date: iso(x.DO_Date), service: str(x.DO_Ref) || null,
    patient: { code: str(x.DO_Tiers), nom: str(x.nomPatient) },
    payeur: str(x.CT_NumPayeur) && str(x.CT_NumPayeur) !== str(x.DO_Tiers) ? { code: str(x.CT_NumPayeur), nom: str(x.nomPayeur) } : null,
    // DO_MontantRegle est vide dans cette base : le déjà versé se déduit du total et du net à payer
    totalTTC: num(x.DO_TotalTTC), avance: dejaVerse(x.DO_TotalTTC, x.DO_NetAPayer), netAPayer: num(x.DO_NetAPayer),
    montant: montantARembourser(x.DO_NetAPayer),
    caisseSage: mois ? { date: `${mois.slice(0, 8)}${String(num(x.caisseJour) || 1).padStart(2, '0')}`, piece: str(x.caissePiece) } : null,
  };
}
