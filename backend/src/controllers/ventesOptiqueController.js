// backend/src/controllers/ventesOptiqueController.js
// Finances › Ventes d'optique : état des ventes de lunettes lu dans Sage, sur une
// période choisie (facturé / en BL, PHP / personnel / autres, récap par mois).
// Accès : superadmin, DG, poste « Contrôle Sage » et poste « Ventes d'optique ».
// Lecture seule.
import ExcelJS from 'exceljs';
import { getUserPosteCodes } from '../utils/posteResolver.js';
import { withSage } from './brouillardCaisseController.js';
import { fetchLignes, agreger, GROUPES } from '../utils/ventesOptique.js';

export const POSTES_VENTES_OPTIQUE = ['dg', 'controle_sage', 'ventes_optique'];
const CACHE_MS = 5 * 60_000;
const cache = new Map(); // `${tenantId}:${du}:${au}` → { at, lignes }
const httpError = (status, message) => Object.assign(new Error(message), { status });
const isIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const aujourdhui = () => new Date().toISOString().slice(0, 10);

export async function canAccessVentesOptique(user) {
  if (!user) return false;
  if (user.role === 'superadmin') return true;
  const postes = await getUserPosteCodes(user.id);
  return postes.some((p) => POSTES_VENTES_OPTIQUE.includes(p));
}

const guard = (fn) => async (req, res) => {
  try {
    if (!(await canAccessVentesOptique(req.user))) throw httpError(403, 'Réservé au DG et aux postes « Contrôle Sage » ou « Ventes d’optique ».');
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Ventes d’optique :', err);
    res.status(err.status || 502).json({ success: false, message: err.message || 'Sage injoignable.' });
  }
};

/** Période demandée : du 1er janvier de l'année en cours à aujourd'hui par défaut. */
function periode(q) {
  const au = isIso(q.au) ? q.au : aujourdhui();
  const du = isIso(q.du) ? q.du : `${au.slice(0, 4)}-01-01`;
  if (du > au) throw httpError(400, 'La date de début est après la date de fin.');
  if (du < '2015-01-01') throw httpError(400, 'Période trop ancienne.');
  return { du, au };
}

async function lignesDe(req) {
  const { du, au } = periode(req.query);
  const key = `${req.tenantId}:${du}:${au}`;
  let hit = cache.get(key);
  if (!hit || req.query.refresh === '1' || Date.now() - hit.at > CACHE_MS) {
    hit = { at: Date.now(), lignes: await withSage(req.tenantId, (pool) => fetchLignes(pool, du, au)) };
    cache.set(key, hit);
    if (cache.size > 50) cache.delete(cache.keys().next().value);
  }
  return { du, au, at: hit.at, lignes: hit.lignes };
}

// GET /api/ventes-optique?du=&au=&refresh=1
export const getEtat = guard(async (req, res) => {
  const { du, au, at, lignes } = await lignesDe(req);
  res.json({ success: true, du, au, generatedAt: new Date(at).toISOString(), ...agreger(lignes, { aujourdhui: new Date(`${au}T00:00:00Z`) }) });
});

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const fr = (iso) => iso.split('-').reverse().join('/');
const BLEU = 'FF1B3A6B';
const entete = (row) => row.eachCell((c) => {
  c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
  c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
});
const totalRow = (row) => row.eachCell((c) => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } }; });

/** Classeur : récapitulatif (mois × payeur, facturé / en BL), catégories, BL en attente, détail. */
export async function classeur(etat, lignes, { du, au }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GED-APP';
  const F = '#,##0';
  const s = wb.addWorksheet('Récapitulatif', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  s.addRow(['HÔPITAL SAINT JEAN DE MALTE — Service d’optique']).font = { bold: true, size: 12 };
  s.addRow([`ÉTAT DES VENTES DE LUNETTES DU ${fr(du)} AU ${fr(au)}`]).font = { bold: true, size: 14, color: { argb: BLEU } };
  s.addRow(['Source : Sage Gestion commerciale, montants en FCFA TTC. « Facturé » = BL transformé en facture ; « En BL » = pas encore facturé.']).font = { italic: true, size: 9 };
  s.addRow([]);
  const blocs = [...GROUPES.map((g) => (g === 'Autres' ? 'Autres payeurs' : g)), 'TOTAL'];
  const sousTitres = ['', ...blocs.flatMap(() => ['Facturé', 'En BL', 'Total'])];
  const tableau = (titre, lignesT, totalT) => {
    const r1 = s.addRow([titre, ...blocs.flatMap((b) => [b, '', ''])]);
    const r2 = s.addRow(sousTitres);
    blocs.forEach((_, i) => s.mergeCells(r1.number, 2 + i * 3, r1.number, 4 + i * 3));
    s.mergeCells(r1.number, 1, r2.number, 1);
    entete(r1); entete(r2);
    const valeurs = (o) => {
      let f = 0, b = 0;
      const v = GROUPES.flatMap((g) => { f += o[g].FA; b += o[g].BL; return [o[g].FA, o[g].BL, o[g].FA + o[g].BL]; });
      return [...v, f, b, f + b];
    };
    for (const [lib, o] of lignesT) s.addRow([lib, ...valeurs(o)]);
    totalRow(s.addRow(['TOTAL', ...valeurs(totalT)]));
    s.addRow([]);
  };
  tableau('Mois', etat.mois.map((m) => [`${MOIS[Number(m.mois.slice(5)) - 1]} ${m.mois.slice(0, 4)}`, m]), etat.parGroupe);
  tableau('Catégorie', etat.categories.map((c) => [`${c.categorie} (${c.qte})`, c]), etat.parGroupe);
  const rb = s.addRow(['BL non facturés', 'Nombre', 'Montant', 'dont PHP']); entete(rb);
  for (const a of etat.blEnAttente.ages) s.addRow([a.libelle, a.nombre, a.montant, a.php]);
  totalRow(s.addRow(['TOTAL', etat.blEnAttente.nombre, etat.total.BL, etat.blEnAttente.ages.reduce((x, a) => x + a.php, 0)]));
  s.addRow([]);
  s.addRow(['PHP : payeurs PHP / Mutuelle, Visite systématique, Famille PHP. Personnel HSJM : payeurs « Personnel » (PH17500) et « Avances frais médicaux du personnel » (PH15000).']).font = { italic: true, size: 9 };
  if (etat.autres.length) s.addRow([`Autres payeurs : ${etat.autres.map((a) => `${a.payeur} ${a.montant.toLocaleString('fr-FR')}`).join(' ; ')}`]).font = { italic: true, size: 9 };
  s.columns = [{ width: 26 }, ...Array(12).fill({ width: 13 })];
  for (let c = 2; c <= 13; c++) s.getColumn(c).numFmt = F;

  const a = wb.addWorksheet('Par article');
  entete(a.addRow(['Référence', 'Article', 'Catégorie', 'Quantité', 'Montant']));
  for (const x of etat.articles) a.addRow([x.ref, x.article, x.categorie, x.qte, x.montant]);
  a.columns = [{ width: 12 }, { width: 52 }, { width: 20 }, { width: 10 }, { width: 14 }];
  a.getColumn(5).numFmt = F;

  const d = wb.addWorksheet('Détail des ventes');
  entete(d.addRow(['Date', 'N° pièce', 'État', 'Payeur', 'Groupe', 'Code patient', 'Patient', 'Article', 'Catégorie', 'Qté', 'Prix unitaire', 'Montant']));
  for (const l of lignes) {
    d.addRow([new Date(`${l.date}T00:00:00Z`), l.piece, l.etat === 'BL' ? 'En BL' : 'Facturé', l.payeurNom || l.payeur, l.groupe, l.client, l.patient, l.article, l.categorie, l.qte, l.pu, l.montant]);
  }
  d.columns = [{ width: 11 }, { width: 15 }, { width: 9 }, { width: 28 }, { width: 15 }, { width: 14 }, { width: 32 }, { width: 45 }, { width: 18 }, { width: 6 }, { width: 12 }, { width: 12 }];
  d.getColumn(1).numFmt = 'dd/mm/yyyy';
  d.getColumn(11).numFmt = F;
  d.getColumn(12).numFmt = F;
  d.autoFilter = 'A1:L1';
  d.views = [{ state: 'frozen', ySplit: 1 }];
  return wb.xlsx.writeBuffer();
}

// GET /api/ventes-optique/excel?du=&au=
export const getExcel = guard(async (req, res) => {
  const { du, au, lignes } = await lignesDe(req);
  const etat = agreger(lignes, { aujourdhui: new Date(`${au}T00:00:00Z`) });
  const buffer = await classeur(etat, lignes, { du, au });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="ventes-lunettes-${du}-au-${au}.xlsx"`);
  res.send(Buffer.from(buffer));
});
