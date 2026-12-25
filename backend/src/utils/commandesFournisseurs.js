// backend/src/utils/commandesFournisseurs.js — Suivi des commandes fournisseurs
// (23/12/2026) : listes, accès par service, calculs repris des formules du
// classeur Excel de l'Informatique (Suivi_commandes_fournisseurs_v2.xlsx).
import { Op } from 'sequelize';
import { ServiceMember, Service, User } from '../models/index.js';
import { CfAccesService } from '../models/CommandesFournisseurs.js';
import { getUserPosteCodes, getPosteHolders } from './posteResolver.js';

// ── Listes déroulantes (onglet Paramètres du classeur) ──────────────────────
export const LISTES = {
  categories: ['Informatique / IT', 'Fournitures de bureau', 'Consommables médicaux', 'Médicaments', 'Équipement biomédical',
    'Pièces détachées', 'Maintenance / Travaux', 'Énergie / Carburant', 'Prestations de service', 'Transport', 'Autre'],
  statuts: ['Devis demandé', 'À commander', 'Commande envoyée', 'Confirmée', 'En cours de livraison',
    'Partiellement reçue', 'Reçue', 'Litige', 'Annulée'],
  priorites: ['Urgente', 'Haute', 'Normale', 'Basse'],
  modesLivraison: ['Retrait sur place', 'Livraison fournisseur', 'Transporteur', 'Coursier / Moto', 'Fret aérien', 'Fret maritime'],
  modesPaiement: ['Espèces (caisse)', 'Virement bancaire', 'Chèque', 'Mobile Money (MTN)', 'Mobile Money (Orange)', 'Traite / Effet', 'Compensation'],
  conformites: ['Conforme', 'Quantité manquante', 'Article non conforme', 'Article endommagé', 'En attente de contrôle'],
  unites: ['U', 'Pair', 'Paquet', 'Boîte', 'Carton', 'Lot', 'Jeu', 'Rouleau', 'Mètre', 'Kg', 'Litre', 'Forfait'],
  // Rôle d'un document de la GED lié à une commande (étape 2)
  rolesDocuments: ['Proforma', 'Bon de commande', 'Bon de livraison', 'Facture', 'Pièce de caisse', 'Demande de travaux', 'Garantie / notice', 'Autre'],
};
// Statuts que la GED met à jour toute seule d'après les réceptions
const STATUTS_AUTO = new Set(['Commande envoyée', 'Confirmée', 'En cours de livraison', 'Partiellement reçue', 'Reçue']);

export const httpError = (status, message) => Object.assign(new Error(message), { status });
const n = (v) => Number(v) || 0;
const arrondi = (v) => Math.round(v * 100) / 100;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala' }).format(new Date());
const jours = (de, a) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);

// ── Accès ────────────────────────────────────────────────────────────────────
/**
 * Droits d'un utilisateur sur le module :
 *  - super-admin : tous les services, en modification ;
 *  - poste « suivi_commandes_lecture » : tous les services, en lecture ;
 *  - poste « suivi_commandes » : ses propres services, en modification ;
 *  - membre d'un service activé : ce service, en modification.
 * Renvoie { acces, lectureTout, admin, services: [{ id, name, ecriture }] }.
 */
export async function droitsCommandes(user) {
  const postes = user.postes || await getUserPosteCodes(user.id);
  const admin = user.role === 'superadmin';
  const lectureTout = admin || postes.includes('suivi_commandes_lecture');
  const posteIndividuel = postes.includes('suivi_commandes');
  const actives = new Set((await CfAccesService.findAll({ attributes: ['serviceId'] })).map((a) => a.serviceId));
  const membre = await ServiceMember.findAll({
    where: { userId: user.id, isActive: true },
    include: [{ model: Service, as: 'service', attributes: ['id', 'name'] }],
  }).catch(() => []);
  const services = new Map();
  for (const m of membre) {
    const s = m.service;
    if (s && (posteIndividuel || actives.has(s.id) || admin)) services.set(s.id, { id: s.id, name: s.name, ecriture: true });
  }
  if (lectureTout) {
    const tous = await Service.findAll({ where: { id: { [Op.in]: [...actives] } }, attributes: ['id', 'name'] });
    for (const s of tous) if (!services.has(s.id)) services.set(s.id, { id: s.id, name: s.name, ecriture: admin });
  }
  const liste = [...services.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { acces: liste.length > 0 || admin || lectureTout || posteIndividuel, lectureTout, admin, services: liste };
}

/** Vérifie l'accès au service ; `ecriture` exige le droit de modifier. */
export async function exigerService(user, serviceId, { ecriture = false } = {}) {
  const d = await droitsCommandes(user);
  const s = d.services.find((x) => x.id === serviceId);
  if (!s) throw httpError(403, 'Vous n’avez pas accès au suivi des commandes de ce service.');
  if (ecriture && !s.ecriture) throw httpError(403, 'Consultation seulement : vous ne pouvez pas modifier ce suivi.');
  return { droits: d, service: s };
}

/** Personnes à prévenir quand le suivi d'un service change (membres, postes, super-admins). */
export async function destinatairesService(serviceId) {
  const ids = new Set();
  const membres = await ServiceMember.findAll({ where: { serviceId, isActive: true }, attributes: ['userId'] });
  membres.forEach((m) => ids.add(m.userId));
  for (const code of ['suivi_commandes_lecture']) {
    (await getPosteHolders(code).catch(() => [])).forEach((u) => ids.add(u.id || u));
  }
  (await User.findAll({ where: { role: 'superadmin', isActive: true }, attributes: ['id'] })).forEach((u) => ids.add(u.id));
  return [...ids];
}

// ── Calculs (formules du classeur) ───────────────────────────────────────────
/**
 * Totaux d'une commande à partir de ses articles, réceptions, factures et
 * avances de caisse (objets JSON).
 */
export function calculerCommande(c) {
  const lignes = c.lignes || [];
  const receptions = c.receptions || [];
  const factures = c.factures || [];
  const caisse = c.caisse || [];
  const recuParLigne = new Map();
  let recuGlobal = 0;
  for (const r of receptions) {
    if (r.ligneId) recuParLigne.set(r.ligneId, (recuParLigne.get(r.ligneId) || 0) + n(r.quantite));
    else recuGlobal += n(r.quantite);
  }
  const qteTotale = lignes.reduce((s, l) => s + n(l.quantite), 0);
  const montantHt = arrondi(lignes.reduce((s, l) => s + n(l.quantite) * n(l.prixUnitaireHt), 0));
  const montantTtc = arrondi(montantHt * (1 + n(c.tvaPct) / 100));
  const lignesCalc = lignes.map((l) => {
    const recu = recuParLigne.get(l.id) || 0;
    return { ...l, montantHt: arrondi(n(l.quantite) * n(l.prixUnitaireHt)), qteRecue: recu, resteARecevoir: Math.max(0, n(l.quantite) - recu), pctRecu: n(l.quantite) ? Math.min(1, recu / n(l.quantite)) : 0 };
  });
  const qteRecue = Math.min(qteTotale || Infinity, lignesCalc.reduce((s, l) => s + l.qteRecue, 0) + recuGlobal);
  const resteARecevoir = Math.max(0, qteTotale - qteRecue);
  const derniereReception = receptions.map((r) => r.dateReception).filter(Boolean).sort().pop() || null;
  const recueEntiere = qteTotale > 0 && resteARecevoir === 0;
  const annulee = c.statut === 'Annulée';
  const ref = today();
  const retardLivraison = !recueEntiere && !annulee && c.datePrevue && c.datePrevue < ref ? jours(c.datePrevue, ref) : 0;

  const montantFacture = arrondi(factures.reduce((s, f) => s + n(f.montantTtc), 0));
  const montantPaye = arrondi(factures.reduce((s, f) => s + n(f.montantPaye), 0));
  const retenues = arrondi(factures.reduce((s, f) => s + n(f.retenue), 0));
  const resteAPayer = Math.max(0, arrondi(montantFacture - montantPaye - retenues));
  const facturesCalc = factures.map((f) => {
    const reste = Math.max(0, arrondi(n(f.montantTtc) - n(f.montantPaye) - n(f.retenue)));
    let statut = 'À payer';
    if (n(f.montantTtc) > 0 && reste === 0) statut = 'Payée';
    else if (n(f.montantPaye) > 0) statut = 'Partiellement payée';
    const enRetard = reste > 0 && f.dateEcheance && f.dateEcheance < ref;
    return { ...f, resteAPayer: reste, statut: enRetard ? 'En retard' : statut, retardJours: enRetard ? jours(f.dateEcheance, ref) : 0 };
  });
  let statutPaiement = 'Non facturé';
  if (montantFacture > 0) statutPaiement = resteAPayer === 0 ? 'Payé' : montantPaye > 0 ? 'Acompte versé' : 'Non payé';
  const caisseCalc = caisse.map((p) => {
    const reliquat = arrondi(n(p.montantAvance) - n(p.montantJustifie));
    const solde = arrondi(reliquat - n(p.montantRendu));
    let statut = 'À justifier';
    if (p.montantJustifie != null) statut = solde === 0 ? 'Soldée' : solde > 0 ? 'Reliquat à rendre' : 'Complément dû';
    return { ...p, reliquat, solde, statut };
  });
  const avanceCaisse = arrondi(caisse.reduce((s, p) => s + n(p.montantAvance), 0));
  return {
    nbArticles: lignes.length, qteTotale, montantHt, montantTtc,
    qteRecue, resteARecevoir, pctRecu: qteTotale ? qteRecue / qteTotale : 0, derniereReception, retardLivraison,
    montantFacture, montantPaye, retenues, resteAPayer, statutPaiement, avanceCaisse,
    ecartFacture: montantFacture ? arrondi(montantFacture - montantTtc) : 0,
    facturesEnRetard: facturesCalc.filter((f) => f.statut === 'En retard').length,
    lignes: lignesCalc, factures: facturesCalc, caisse: caisseCalc,
  };
}

/** Statut proposé d'après les réceptions (seulement pour les statuts « en cours »). */
export function statutDapresReceptions(statut, calc) {
  if (!STATUTS_AUTO.has(statut) || !calc.qteTotale) return statut;
  if (calc.resteARecevoir === 0) return 'Reçue';
  if (calc.qteRecue > 0) return 'Partiellement reçue';
  return statut === 'Reçue' || statut === 'Partiellement reçue' ? 'En cours de livraison' : statut;
}

/** Prochain numéro BC-AAAA-NNN du service. */
export function prochainNumero(numeros, annee) {
  const prefixe = `BC-${annee}-`;
  const max = numeros.filter((x) => x?.startsWith(prefixe)).map((x) => parseInt(x.slice(prefixe.length), 10) || 0).reduce((a, b) => Math.max(a, b), 0);
  return `${prefixe}${String(max + 1).padStart(3, '0')}`;
}

/** Tableau de bord d'un ensemble de commandes calculées, sur une période. */
export function tableauDeBord(commandes, { du, au } = {}) {
  const dans = commandes.filter((c) => (!du || (c.dateCommande && c.dateCommande >= du)) && (!au || (c.dateCommande && c.dateCommande <= au)));
  const somme = (arr, k) => arrondi(arr.reduce((s, x) => s + n(x[k]), 0));
  const parStatut = Object.fromEntries(LISTES.statuts.map((s) => [s, { nb: 0, montant: 0 }]));
  const fournisseurs = new Map();
  const categories = new Map();
  const factStatut = { 'Payée': { nb: 0, montant: 0 }, 'Partiellement payée': { nb: 0, montant: 0 }, 'À payer': { nb: 0, montant: 0 }, 'En retard': { nb: 0, montant: 0 } };
  let nbFactures = 0; let caisseNb = 0; let caisseAvance = 0; let caisseJustifie = 0; let caisseAJustifier = 0; let reliquats = 0;
  for (const c of dans) {
    const k = c.calc;
    if (parStatut[c.statut]) { parStatut[c.statut].nb += 1; parStatut[c.statut].montant += k.montantTtc; }
    const fNom = c.fournisseur?.nom || '—';
    const f = fournisseurs.get(fNom) || { fournisseur: fNom, nb: 0, montant: 0, facture: 0, paye: 0, reste: 0 };
    f.nb += 1; f.montant += k.montantTtc; f.facture += k.montantFacture; f.paye += k.montantPaye; f.reste += k.resteAPayer;
    fournisseurs.set(fNom, f);
    const cat = c.categorie || '—';
    const ca = categories.get(cat) || { categorie: cat, nb: 0, montant: 0 };
    ca.nb += 1; ca.montant += k.montantTtc; categories.set(cat, ca);
    for (const fa of k.factures) {
      nbFactures += 1;
      if (factStatut[fa.statut]) { factStatut[fa.statut].nb += 1; factStatut[fa.statut].montant += n(fa.montantTtc); }
    }
    for (const p of k.caisse) {
      caisseNb += 1; caisseAvance += n(p.montantAvance); caisseJustifie += n(p.montantJustifie);
      if (p.statut === 'À justifier') caisseAJustifier += 1;
      if (p.solde > 0) reliquats += p.solde;
    }
  }
  const calcs = dans.map((c) => c.calc);
  const actives = dans.filter((c) => c.statut !== 'Annulée');
  const recues = actives.filter((c) => c.calc.qteTotale > 0 && c.calc.resteARecevoir === 0).length;
  const montantFacture = somme(calcs, 'montantFacture');
  const montantPaye = somme(calcs, 'montantPaye');
  const retenues = somme(calcs, 'retenues');
  return {
    periode: { du: du || null, au: au || null },
    commandes: {
      nb: dans.length,
      articles: calcs.reduce((s, k) => s + k.nbArticles, 0),
      montantHt: somme(calcs, 'montantHt'), montantTtc: somme(calcs, 'montantTtc'),
      moyenneTtc: dans.length ? arrondi(somme(calcs, 'montantTtc') / dans.length) : 0,
      recues, partielles: actives.filter((c) => c.calc.qteRecue > 0 && c.calc.resteARecevoir > 0).length,
      nonRecues: actives.filter((c) => c.calc.qteTotale > 0 && c.calc.qteRecue === 0).length,
      enRetard: actives.filter((c) => c.calc.retardLivraison > 0).length,
      tauxReception: actives.length ? recues / actives.length : 0,
    },
    parStatut: Object.entries(parStatut).map(([statut, v]) => ({ statut, nb: v.nb, montant: arrondi(v.montant) })),
    factures: {
      nb: nbFactures, montantFacture, montantPaye, retenues,
      resteAPayer: somme(calcs, 'resteAPayer'),
      enRetard: factStatut['En retard'].nb,
      tauxReglement: montantFacture ? (montantPaye + retenues) / montantFacture : 0,
      nonFacturees: actives.filter((c) => c.calc.montantFacture === 0 && c.calc.montantTtc > 0).length,
      parStatut: Object.entries(factStatut).map(([statut, v]) => ({ statut, nb: v.nb, montant: arrondi(v.montant) })),
    },
    caisse: { nb: caisseNb, avance: arrondi(caisseAvance), justifie: arrondi(caisseJustifie), aJustifier: caisseAJustifier, reliquats: arrondi(reliquats) },
    parFournisseur: [...fournisseurs.values()].map((f) => ({ ...f, montant: arrondi(f.montant), facture: arrondi(f.facture), paye: arrondi(f.paye), reste: arrondi(f.reste) })).sort((a, b) => b.montant - a.montant),
    parCategorie: [...categories.values()].map((c) => ({ ...c, montant: arrondi(c.montant) })).sort((a, b) => b.montant - a.montant),
  };
}

// ── Alertes (étape 4) ────────────────────────────────────────────────────────
// Ce qui demande une action, commande par commande. `cle` est stable : elle sert
// à ne notifier qu'une fois chaque nouvelle alerte (cf. utils/commandesAlertes.js).
export const DELAI_JUSTIFICATION = 15; // jours pour justifier une avance de caisse
export const ECHEANCE_PROCHE = 7; // jours avant l'échéance d'une facture

const F = (v) => `${Math.round(Number(v) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} F`;

export function alertesCommandes(commandes) {
  const ref = today();
  const out = [];
  const ajoute = (c, cle, niveau, texte) => out.push({ cle, niveau, commandeId: c.id, numero: c.numero, fournisseur: c.fournisseur?.nom || null, texte });
  for (const c of commandes) {
    if (c.statut === 'Annulée') continue;
    const k = c.calc;
    if (k.retardLivraison > 0) ajoute(c, `livraison:${c.id}`, 'danger', `Livraison en retard de ${k.retardLivraison} j (prévue le ${c.datePrevue.split('-').reverse().join('/')})`);
    else if (c.datePrevue && k.resteARecevoir > 0 && jours(ref, c.datePrevue) >= 0 && jours(ref, c.datePrevue) <= 2) ajoute(c, `livraison-proche:${c.id}`, 'info', `Livraison attendue le ${c.datePrevue.split('-').reverse().join('/')}`);
    for (const f of k.factures) {
      if (f.statut === 'En retard') ajoute(c, `facture-retard:${f.id}`, 'danger', `Facture ${f.numero || ''} échue depuis ${f.retardJours} j : reste ${F(f.resteAPayer)}`.replace('  ', ' '));
      else if (f.resteAPayer > 0 && f.dateEcheance && jours(ref, f.dateEcheance) >= 0 && jours(ref, f.dateEcheance) <= ECHEANCE_PROCHE) ajoute(c, `facture-echeance:${f.id}`, 'attention', `Facture ${f.numero || ''} à payer avant le ${f.dateEcheance.split('-').reverse().join('/')} : ${F(f.resteAPayer)}`.replace('  ', ' '));
      const sg = f.sageDetails;
      if (['Payée', 'Payée (à confirmer)'].includes(f.sageStatut) && sg?.montantPaye && n(f.montantPaye) + 1 < sg.montantPaye) {
        ajoute(c, `sage:${f.id}`, 'info', `Paiement trouvé dans Sage pour la facture ${f.numero || ''} (${F(sg.montantPaye)} le ${String(sg.datePaiement || '').split('-').reverse().join('/')}) : à reporter dans le suivi`.replace('  ', ' '));
      }
    }
    for (const p of k.caisse) {
      if (p.statut === 'À justifier' && p.dateRemise && jours(p.dateRemise, ref) > DELAI_JUSTIFICATION) ajoute(c, `caisse:${p.id}`, 'attention', `Avance de caisse ${p.numeroPc || ''} (${p.beneficiaire || '—'}) à justifier depuis ${jours(p.dateRemise, ref)} j`.replace('  ', ' '));
      if (p.statut === 'Reliquat à rendre') ajoute(c, `reliquat:${p.id}`, 'attention', `Reliquat de ${F(p.solde)} à rendre à la caisse (${p.beneficiaire || p.numeroPc || 'avance'})`);
    }
  }
  const ordre = { danger: 0, attention: 1, info: 2 };
  return out.sort((a, b) => ordre[a.niveau] - ordre[b.niveau] || String(b.numero).localeCompare(String(a.numero)));
}
