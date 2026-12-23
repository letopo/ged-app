// backend/src/utils/commandesFournisseursImport.js — import d'un classeur sur le
// modèle « Suivi_commandes_fournisseurs » (Informatique, 23/12/2026) dans le
// suivi d'un service. Les colonnes sont retrouvées par leur titre (ligne 4), pas
// par leur position : une colonne ajoutée ou déplacée ne casse pas l'import.
// Une commande dont le n° existe déjà dans le suivi est laissée de côté.
import ExcelJS from 'exceljs';
import { Op } from 'sequelize';
import {
  CfFournisseur, CfCommande, CfLigne, CfReception, CfFacture, CfCaisse, CfHistorique,
} from '../models/CommandesFournisseurs.js';
import { LISTES, calculerCommande, statutDapresReceptions } from './commandesFournisseurs.js';

const valeur = (v) => {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.result !== undefined) return v.result instanceof Date ? v.result : v.result;
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.text) return v.text;
    if (v.formula || v.sharedFormula) return null;
  }
  return v;
};
const texte = (v) => { const x = valeur(v); if (x == null) return null; const s = (x instanceof Date ? x.toISOString().slice(0, 10) : String(x)).replace(/\s+/g, ' ').trim(); return s || null; };
const nombre = (v) => { const x = valeur(v); if (x == null || x === '') return null; const n = Number(String(x).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const jour = (v) => {
  const x = valeur(v);
  if (x == null || x === '') return null;
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  const s = String(x).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
};
const cle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

/** Lignes d'un onglet sous forme d'objets { titre normalisé: cellule }, à partir de la ligne de titres. */
function lignesOnglet(ws, titreAttendu) {
  if (!ws) return [];
  let entete = null; let debut = 0;
  for (let i = 1; i <= Math.min(ws.rowCount, 12); i++) {
    const vals = ws.getRow(i).values.map(texte);
    if (vals.some((v) => v && cle(v).startsWith(titreAttendu))) { entete = vals.map(cle); debut = i + 1; break; }
  }
  if (!entete) return [];
  const out = [];
  for (let i = debut; i <= ws.rowCount; i++) {
    const row = ws.getRow(i);
    const o = { _ligne: i };
    let plein = false;
    entete.forEach((t, j) => { if (t) { o[t] = row.getCell(j).value; if (texte(row.getCell(j).value) != null && !(row.getCell(j).formula || row.getCell(j).value?.formula || row.getCell(j).value?.sharedFormula)) plein = true; } });
    if (plein) out.push(o);
  }
  return out;
}
const champ = (o, ...noms) => { for (const n of noms) { const k = Object.keys(o).find((x) => x.startsWith(cle(n))); if (k && o[k] != null) return o[k]; } return null; };
const proche = (v, liste) => { const t = texte(v); if (!t) return null; return liste.find((x) => cle(x) === cle(t)) || t; };

/** Analyse le classeur ; `ecrire` false = simple aperçu. */
export async function importerClasseur(buffer, { serviceId, userId, userName, ecrire = false }) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = (nom) => wb.worksheets.find((w) => cle(w.name) === cle(nom));
  const rapport = { fournisseursCrees: [], commandes: 0, articles: 0, receptions: 0, factures: 0, caisse: 0, ignorees: [], avertissements: [] };

  // Fournisseurs : bloc « MES FOURNISSEURS » de l'onglet Paramètres
  const pWs = ws('Paramètres');
  const fournisseursFichier = [];
  if (pWs) {
    for (let i = 1; i <= pWs.rowCount; i++) {
      const vals = pWs.getRow(i).values.map(texte);
      const col = vals.findIndex((v) => v && cle(v) === 'fournisseur');
      if (col > 0) {
        for (let j = i + 1; j <= pWs.rowCount; j++) {
          const r = pWs.getRow(j).values.map(texte);
          if (!r[col]) break;
          fournisseursFichier.push({ nom: r[col], contact: r[col + 1], telephone: r[col + 2], email: r[col + 3], delaiMoyen: nombre(r[col + 4]), notes: r[col + 5] });
        }
        break;
      }
    }
  }
  const commandesFichier = lignesOnglet(ws('Suivi des commandes'), 'n commande');
  const lignesFichier = lignesOnglet(ws('Lignes de commande'), 'ref ligne');
  const receptionsFichier = lignesOnglet(ws('Réceptions'), 'n bl');
  const facturesFichier = lignesOnglet(ws('Factures'), 'n facture');
  const caisseFichier = lignesOnglet(ws('Caisse'), 'n piece de caisse');
  if (!commandesFichier.length) throw Object.assign(new Error('Onglet « Suivi des commandes » introuvable ou vide : ce fichier ne suit pas le modèle.'), { status: 400 });

  // Fournisseurs existants (communs à l'établissement), par nom
  const existants = await CfFournisseur.findAll();
  const parNom = new Map(existants.map((f) => [cle(f.nom), f]));
  const fournisseurDe = async (nom) => {
    const n = texte(nom);
    if (!n) return null;
    let f = parNom.get(cle(n));
    if (!f) {
      const info = fournisseursFichier.find((x) => cle(x.nom) === cle(n)) || { nom: n };
      rapport.fournisseursCrees.push(n);
      f = ecrire ? await CfFournisseur.create(info) : { id: `nouveau:${n}`, nom: n };
      parNom.set(cle(n), f);
    }
    return f;
  };
  for (const f of fournisseursFichier) await fournisseurDe(f.nom);

  const dejaLa = new Set((await CfCommande.findAll({ where: { serviceId }, attributes: ['numero'] })).map((c) => c.numero));
  for (const o of commandesFichier) {
    const numero = texte(champ(o, 'n commande'));
    if (!numero || numero.length > 40 || numero.split(' ').length > 3) continue; // ligne de note sous le tableau
    if (dejaLa.has(numero)) { rapport.ignorees.push(`${numero} (déjà dans le suivi)`); continue; }
    dejaLa.add(numero);
    const fournisseur = await fournisseurDe(champ(o, 'fournisseur'));
    const entete = {
      serviceId, numero,
      refProforma: texte(champ(o, 'n proforma')),
      dateCommande: jour(champ(o, 'date commande')),
      fournisseurId: fournisseur && !String(fournisseur.id).startsWith('nouveau:') ? fournisseur.id : null,
      categorie: proche(champ(o, 'categorie'), LISTES.categories),
      objet: texte(champ(o, 'objet')),
      tvaPct: nombre(champ(o, 'tva')) ? (nombre(champ(o, 'tva')) <= 1 ? nombre(champ(o, 'tva')) * 100 : nombre(champ(o, 'tva'))) : 0,
      modeLivraison: proche(champ(o, 'mode de livraison'), LISTES.modesLivraison),
      datePrevue: jour(champ(o, 'date prevue')),
      statut: LISTES.statuts.includes(texte(champ(o, 'statut'))) ? texte(champ(o, 'statut')) : 'Commande envoyée',
      priorite: LISTES.priorites.includes(texte(champ(o, 'priorite'))) ? texte(champ(o, 'priorite')) : 'Normale',
      commentaires: texte(champ(o, 'commentaires')),
      createdBy: userId, updatedBy: userId,
    };
    const articles = lignesFichier.filter((l) => texte(champ(l, 'n commande')) === numero);
    const receptions = receptionsFichier.filter((l) => texte(champ(l, 'n commande')) === numero);
    const factures = facturesFichier.filter((l) => texte(champ(l, 'n commande')) === numero);
    const avances = caisseFichier.filter((l) => texte(champ(l, 'n commande')) === numero);
    rapport.commandes += 1; rapport.articles += articles.length; rapport.receptions += receptions.length;
    rapport.factures += factures.length; rapport.caisse += avances.length;
    if (!articles.length) rapport.avertissements.push(`${numero} : aucun article dans l’onglet « Lignes de commande ».`);
    if (!ecrire) continue;

    if (fournisseur && !entete.fournisseurId) entete.fournisseurId = parNom.get(cle(fournisseur.nom))?.id || null;
    const c = await CfCommande.create(entete);
    const parNumeroArticle = new Map();
    for (const l of articles) {
      const num = Math.round(nombre(champ(l, 'n article')) || parNumeroArticle.size + 1);
      const ligne = await CfLigne.create({
        commandeId: c.id, numero: num,
        designation: texte(champ(l, 'designation')) || '—',
        modele: texte(champ(l, 'modele')),
        unite: proche(champ(l, 'unite'), LISTES.unites) || 'U',
        quantite: nombre(champ(l, 'qte commandee')) || 0,
        prixUnitaireHt: nombre(champ(l, 'p u ht')) || 0,
        commentaires: texte(champ(l, 'commentaires')),
      });
      parNumeroArticle.set(num, ligne.id);
    }
    for (const r of receptions) {
      const num = nombre(champ(r, 'n article'));
      await CfReception.create({
        commandeId: c.id, ligneId: num ? parNumeroArticle.get(Math.round(num)) || null : null,
        numeroBl: texte(champ(r, 'n bl')), dateReception: jour(champ(r, 'date de reception')),
        quantite: nombre(champ(r, 'qte recue')) || 0, conformite: proche(champ(r, 'conformite'), LISTES.conformites),
        receptionnePar: texte(champ(r, 'receptionne par')), precisions: texte(champ(r, 'precisions')),
      });
    }
    for (const f of factures) {
      const ttc = nombre(champ(f, 'montant facture'));
      const paye = nombre(champ(f, 'montant paye'));
      const commentaire = texte(champ(f, 'commentaires'));
      // « Retenue IR (5,5 %) » : l'écart entre facturé et payé est la retenue, pas une dette
      const retenue = commentaire && /retenue/i.test(commentaire) && ttc && paye && paye < ttc ? Math.round((ttc - paye) * 100) / 100 : null;
      await CfFacture.create({
        commandeId: c.id, numero: texte(champ(f, 'n facture')), dateFacture: jour(champ(f, 'date facture')),
        montantTtc: ttc, dateEcheance: jour(champ(f, 'date d echeance')), montantPaye: paye, retenue,
        modePaiement: proche(champ(f, 'mode de paiement'), LISTES.modesPaiement),
        refPaiement: texte(champ(f, 'ref paiement')), commentaires: commentaire,
      });
    }
    for (const p of avances) {
      await CfCaisse.create({
        commandeId: c.id, numeroPc: texte(champ(p, 'n piece de caisse')), dateRemise: jour(champ(p, 'date de remise')),
        beneficiaire: texte(champ(p, 'beneficiaire')), montantAvance: nombre(champ(p, 'montant avance')),
        montantJustifie: nombre(champ(p, 'montant justifie')), dateRestitution: jour(champ(p, 'date de restitution')),
        montantRendu: nombre(champ(p, 'montant rendu')), justificatif: texte(champ(p, 'justificatif')), commentaires: texte(champ(p, 'commentaires')),
      });
    }
    // Statut vide ou « en cours » dans le fichier : déduit des réceptions
    const complete = await CfCommande.findByPk(c.id, { include: [{ model: CfLigne, as: 'lignes' }, { model: CfReception, as: 'receptions' }] });
    const statut = statutDapresReceptions(complete.statut, calculerCommande(complete.toJSON()));
    if (statut !== complete.statut) await complete.update({ statut });
    await CfHistorique.create({ commandeId: c.id, userId, userName, action: 'Commande importée du classeur Excel', details: { ligne: o._ligne }, createdAt: new Date() });
  }
  void Op;
  return rapport;
}
