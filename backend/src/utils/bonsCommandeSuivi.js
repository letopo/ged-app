// backend/src/utils/bonsCommandeSuivi.js
// Bons de commande de la GED → Suivi des commandes fournisseurs (31/12/2026).
//
// Quand un « Bon de commande » reçoit sa dernière signature, sa commande est
// créée toute seule dans le suivi du service : fournisseur, articles, montants,
// TVA, avec le PDF signé lié. Les bons signés avant (ou d'un service activé plus
// tard) se reprennent depuis la page (« Bons de commande signés »).
//
// Pièges des vrais bons :
//  - le n° est tiré au hasard et parfois réutilisé pour une autre commande ;
//  - une commande est souvent déjà dans le suivi sous un autre numéro ;
//  - un même fournisseur s'écrit de plusieurs façons (« ETS NSP », « Ets NSP SERVICES ») ;
//  - un bon fusionné avec ses pièces jointes est un second document, même contenu.
import { Op } from 'sequelize';
import sequelize, { tenantNamespace } from '../config/database.js';
import { Document, Service, ServiceMember, User } from '../models/index.js';
import { CfAccesService, CfCommande, CfDocument, CfFournisseur, CfHistorique, CfLigne } from '../models/CommandesFournisseurs.js';
import { destinatairesService, today } from './commandesFournisseurs.js';
import { isModuleActive } from './tenantModules.js';
import { getIO } from './socketManager.js';

export const CATEGORIE_BC = 'Bon de commande';
const ROLE_BC = 'Bon de commande';
const arrondi = (v) => Math.round(v * 100) / 100;
const txt = (v, max = 2000) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const nombre = (v) => { const x = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const jour = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : null);

/** Contenu d'un bon de commande de la GED, ou null s'il n'a pas de lignes (scan, proforma…). */
export function lireBonCommande(doc) {
  const m = doc?.metadata || {};
  const lignes = (Array.isArray(m.lines) ? m.lines : []).filter((l) => txt(l?.designation)).map((l, i) => {
    const quantite = nombre(l.quantite);
    // Remise du formulaire : un montant sur la ligne → prix unitaire net
    const net = quantite ? (quantite * nombre(l.prixUnitaire) - nombre(l.remise)) / quantite : nombre(l.prixUnitaire);
    return { numero: i + 1, designation: txt(l.designation), modele: txt(l.ref, 150), unite: txt(l.unite, 30) || 'U', quantite, prixUnitaireHt: arrondi(net), brut: quantite * nombre(l.prixUnitaire) };
  });
  if (!lignes.length) return null;
  const montantBrut = arrondi(lignes.reduce((s, l) => s + l.brut, 0)); // avant remise
  for (const l of lignes) delete l.brut;
  return {
    numero: txt(m.numeroCommande, 40),
    date: jour(m.date) || jour(doc.createdAt?.toISOString?.()),
    fournisseur: { nom: txt(m.fournisseur?.name, 150), telephone: txt(m.fournisseur?.phone, 60), adresse: txt(m.fournisseur?.address, 300) },
    objet: txt(m.objet) || lignes[0].designation,
    tvaPct: Math.max(0, Math.min(100, nombre(m.tvaRate))),
    modeLivraison: txt(m.modeTransport, 60),
    datePrevue: jour(m.livraison?.datePrevue),
    serviceDemandeur: txt(m.serviceDemandeur, 120),
    conditionPaiement: txt(m.conditionPaiement, 200),
    lignes, montantBrut,
    montantHt: arrondi(lignes.reduce((s, l) => s + l.quantite * l.prixUnitaireHt, 0)),
  };
}

const MOTS_VIDES = new Set(['sa', 'sarl', 'sas', 'sarlu', 'ets', 'etablissement', 'ste', 'societe', 'and', 'et', 'the', 'service']);
/** « Global Soft and Communication » = « Global Soft & Communication Sarl ». */
export function cleFournisseur(nom) {
  const mots = String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter(Boolean).map((m) => (m.length > 3 ? m.replace(/s$/, '') : m));
  const utiles = mots.filter((m) => !MOTS_VIDES.has(m));
  return (utiles.length ? utiles : mots).join(' ');
}
/** Fournisseur connu qui porte ce nom ; à défaut le seul dont le nom le prolonge (« DNI-TECH » → « DNI-TECH Solutions »). */
export function trouverFournisseur(nom, fournisseurs) {
  const cle = cleFournisseur(nom);
  if (!cle) return null;
  const meme = fournisseurs.find((f) => cleFournisseur(f.nom) === cle);
  if (meme) return meme;
  if (!cle.includes(' ')) return null;
  const proches = fournisseurs.filter((f) => { const c = cleFournisseur(f.nom); return c.startsWith(`${cle} `) || (c.includes(' ') && cle.startsWith(`${c} `)); });
  return proches.length === 1 ? proches[0] : null;
}

/** Services qui ont activé le suivi : celui du document, sinon ceux de l'auteur. */
async function servicesPossibles(doc, bon) {
  const actifs = new Set((await CfAccesService.findAll({ attributes: ['serviceId'] })).map((a) => a.serviceId));
  if (doc.serviceId && actifs.has(doc.serviceId)) return [doc.serviceId];
  const membre = await ServiceMember.findAll({ where: { userId: doc.userId, isActive: true }, attributes: ['serviceId'] });
  const ids = [...new Set(membre.map((m) => m.serviceId))].filter((id) => actifs.has(id));
  if (ids.length < 2 || !bon.serviceDemandeur) return ids;
  const services = await Service.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'name'] });
  const cible = cleFournisseur(bon.serviceDemandeur);
  const nommes = services.filter((s) => cible.includes(cleFournisseur(s.name)));
  return nommes.length === 1 ? [nommes[0].id] : ids;
}

/** Commandes du service, avec leur montant HT et la présence d'un bon déjà lié. */
async function commandesDuService(serviceId) {
  const rows = await CfCommande.findAll({
    where: { serviceId },
    include: [{ model: CfLigne, as: 'lignes', attributes: ['quantite', 'prixUnitaireHt'] }, { model: CfFournisseur, as: 'fournisseur', attributes: ['id', 'nom'] }, { model: CfDocument, as: 'documents', attributes: ['role'] }],
  });
  return rows.map((c) => ({
    id: c.id, numero: c.numero, statut: c.statut, dateCommande: c.dateCommande, fournisseurId: c.fournisseurId, fournisseur: c.fournisseur?.nom || null,
    montantHt: arrondi(c.lignes.reduce((s, l) => s + (l.quantite || 0) * (l.prixUnitaireHt || 0), 0)),
    aUnBon: !!c.bonCommandeId || c.documents.some((d) => d.role === ROLE_BC),
  }));
}

/**
 * Commande du suivi qui est déjà celle de ce bon :
 *  - `sure` : même n° et même montant (bon fusionné avec ses pièces) ;
 *  - sinon même montant (remise comprise ou non) et même fournisseur, sans bon lié : la plus proche en date.
 */
export function commandeRessemblante(bon, commandes, fournisseurs) {
  const memeMontant = commandes.filter((c) => c.statut !== 'Annulée' && (Math.abs(c.montantHt - bon.montantHt) < 1 || Math.abs(c.montantHt - bon.montantBrut) < 1));
  const jumelle = bon.numero && memeMontant.find((c) => c.numero === bon.numero || c.numero.startsWith(`${bon.numero}-`));
  const f = trouverFournisseur(bon.fournisseur.nom, fournisseurs);
  if (jumelle && (!bon.fournisseur.nom || !jumelle.fournisseurId || f?.id === jumelle.fournisseurId)) return { ...jumelle, sure: true };
  if (!bon.montantHt) return null;
  const ecart = (c) => Math.abs(Date.parse(c.dateCommande || bon.date) - Date.parse(bon.date));
  const proches = memeMontant
    .filter((c) => !c.aUnBon && (!bon.fournisseur.nom || (f && c.fournisseurId === f.id)) && ecart(c) <= 60 * 86_400_000)
    .sort((a, b) => ecart(a) - ecart(b));
  return proches.length ? { ...proches[0], sure: false } : null;
}

const historique = (commandeId, auteur, action, documentId, transaction) => CfHistorique.create({
  commandeId, userId: auteur?.id || null, userName: auteur ? `${auteur.firstName || ''} ${auteur.lastName || ''}`.trim() || auteur.email : 'GED',
  action: action.slice(0, 200), details: { documentId }, createdAt: new Date(),
}, { transaction });

/** Lie le bon signé à une commande existante. */
export async function lierBon(doc, commandeId, auteur) {
  await sequelize.transaction(async (transaction) => {
    if (await CfDocument.findOne({ where: { commandeId, documentId: doc.id }, attributes: ['id'], transaction })) return;
    await CfDocument.create({ commandeId, documentId: doc.id, role: ROLE_BC, ajoutePar: auteur?.id || null }, { transaction });
    await CfCommande.increment('version', { where: { id: commandeId }, transaction });
    await historique(commandeId, auteur, `Bon de commande signé lié : ${doc.metadata?.numeroCommande || doc.title}`, doc.id, transaction);
  });
}

/** Crée la commande d'un bon signé (avec son fournisseur s'il est nouveau). */
export async function creerDepuisBon(doc, bon, serviceId, auteur) {
  return sequelize.transaction(async (transaction) => {
    // Deux bons signés en même temps : numéros et fournisseurs lus l'un après l'autre
    await sequelize.query('SELECT id FROM cf_acces_services WHERE tenant_id = :t ORDER BY id FOR UPDATE', { replacements: { t: doc.tenantId }, transaction });
    let fournisseur = null;
    if (bon.fournisseur.nom) {
      const connus = await CfFournisseur.findAll({ transaction });
      fournisseur = trouverFournisseur(bon.fournisseur.nom, connus)
        || await CfFournisseur.create({ nom: bon.fournisseur.nom, telephone: bon.fournisseur.telephone, notes: bon.fournisseur.adresse }, { transaction });
    }
    const pris = new Set((await CfCommande.findAll({ where: { serviceId }, attributes: ['numero'], transaction })).map((c) => c.numero));
    const base = (bon.numero || `BC-${bon.date.slice(0, 4)}-GED`).slice(0, 36);
    let numero = base;
    for (let i = 2; pris.has(numero); i += 1) numero = `${base}-${i}`;
    const c = await CfCommande.create({
      serviceId, numero, bonCommandeId: doc.id, dateCommande: bon.date || today(), fournisseurId: fournisseur?.id || null,
      objet: bon.objet, tvaPct: bon.tvaPct, modeLivraison: bon.modeLivraison, datePrevue: bon.datePrevue, statut: 'À commander',
      commentaires: [bon.serviceDemandeur && `Demandé par : ${bon.serviceDemandeur}`, bon.conditionPaiement && `Paiement : ${bon.conditionPaiement}`].filter(Boolean).join('\n') || null,
      createdBy: auteur?.id || null, updatedBy: auteur?.id || null,
    }, { transaction });
    for (const l of bon.lignes) await CfLigne.create({ ...l, commandeId: c.id }, { transaction });
    await CfDocument.create({ commandeId: c.id, documentId: doc.id, role: ROLE_BC, ajoutePar: auteur?.id || null }, { transaction });
    await historique(c.id, auteur, `Commande ${numero} créée depuis le bon de commande signé`, doc.id, transaction);
    return c;
  });
}

/** Reprise choisie à la main : crée la commande, sauf si c'est le double exact d'une commande déjà reprise. */
export async function creerOuLier(doc, bon, serviceId, auteur) {
  const semblable = commandeRessemblante(bon, await commandesDuService(serviceId), await CfFournisseur.findAll());
  if (semblable?.sure) { await lierBon(doc, semblable.id, auteur); return 'liees'; }
  await creerDepuisBon(doc, bon, serviceId, auteur);
  return 'creees';
}

async function signaler(serviceId, commandeId, auteur) {
  const io = getIO();
  if (!io) return;
  const evt = { serviceId, commandeId, quoi: 'creee', par: auteur?.id || null, parNom: auteur ? `${auteur.firstName || ''} ${auteur.lastName || ''}`.trim() : 'GED', at: new Date().toISOString() };
  for (const id of await destinatairesService(serviceId).catch(() => [])) io.to(`user:${id}`).emit('commandes:changed', evt);
}

/**
 * Bon qui vient d'être entièrement signé → commande créée (ou liée à celle qui
 * existe déjà). Service inconnu ou ambigu : rien, le bon reste proposé sur la page.
 */
export async function suivreBonSigne(documentId) {
  const doc = await Document.findByPk(documentId, { attributes: { exclude: ['extractedText'] } });
  if (!doc || doc.category !== CATEGORIE_BC || doc.status !== 'approved') return null;
  if (!(await isModuleActive(doc.tenantId, 'commandes'))) return null;
  const bon = lireBonCommande(doc);
  if (!bon || doc.metadata?.horsSuiviCommandes || await CfDocument.findOne({ where: { documentId: doc.id }, attributes: ['id'] })) return null;
  const services = await servicesPossibles(doc, bon);
  if (services.length !== 1) return null;
  const [serviceId] = services;
  const auteur = await User.findByPk(doc.userId, { attributes: ['id', 'firstName', 'lastName', 'email'] });
  const semblable = commandeRessemblante(bon, await commandesDuService(serviceId), await CfFournisseur.findAll());
  // Commande saisie d'avance, pas encore passée : c'est la même. Plus avancée :
  // peut-être un nouvel achat identique → on laisse la personne décider.
  if (semblable && !semblable.sure && !['Devis demandé', 'À commander'].includes(semblable.statut)) return null;
  let commandeId = semblable?.id;
  if (commandeId) await lierBon(doc, commandeId, auteur);
  else commandeId = (await creerDepuisBon(doc, bon, serviceId, auteur)).id;
  await signaler(serviceId, commandeId, auteur);
  return { commandeId, serviceId, liee: !!semblable };
}

/** Bons signés de ce service qui ne sont pas encore dans le suivi (sans contrôle de lecture). */
export async function bonsAReprendre(serviceId) {
  const membres = (await ServiceMember.findAll({ where: { serviceId, isActive: true }, attributes: ['userId'] })).map((m) => m.userId);
  const docs = await Document.findAll({
    where: { category: CATEGORIE_BC, status: 'approved', [Op.or]: [{ serviceId }, { userId: { [Op.in]: membres } }] },
    attributes: { exclude: ['extractedText'] }, order: [['createdAt', 'DESC']],
  });
  if (!docs.length) return [];
  const lies = new Set((await CfDocument.findAll({ where: { documentId: { [Op.in]: docs.map((d) => d.id) } }, attributes: ['documentId'] })).map((l) => l.documentId));
  const [commandes, fournisseurs] = [await commandesDuService(serviceId), await CfFournisseur.findAll()];
  const out = [];
  for (const doc of docs) {
    if (lies.has(doc.id) || doc.metadata?.horsSuiviCommandes) continue;
    const bon = lireBonCommande(doc);
    if (!bon) continue;
    const services = await servicesPossibles(doc, bon);
    if (services.length && !services.includes(serviceId)) continue;
    out.push({ doc, bon, semblable: commandeRessemblante(bon, commandes, fournisseurs) });
  }
  return out;
}

// Toutes les façons de signer (une tâche, en masse, automatique) passent par une
// mise à jour du document : on écoute là, une fois la transaction validée.
// Un échec ne gêne jamais la signature.
let branche = false;
export function brancherBonsCommande() {
  if (branche) return;
  branche = true;
  Document.addHook('afterUpdate', 'bonCommandeVersSuivi', (doc, options) => {
    if (doc.category !== CATEGORIE_BC || doc.status !== 'approved' || !options.fields?.includes('status')) return;
    const { id, tenantId } = doc;
    const lancer = () => {
      setImmediate(() => tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', tenantId);
        await suivreBonSigne(id);
      }).catch((e) => console.warn('[Bon de commande → suivi]', e.message)));
    };
    if (options.transaction) options.transaction.afterCommit(lancer); else lancer();
  });
}
