// backend/src/controllers/commandesFournisseursController.js — Suivi des commandes
// fournisseurs (23/12/2026). Chaque service a son propre suivi ; tous ses membres
// y travaillent en même temps :
//  - chaque modification prévient en direct les autres (socket « commandes:changed ») ;
//  - l'en-tête d'une commande porte une version : modifier une version dépassée
//    renvoie 409 avec la commande à jour (pas d'écrasement silencieux) ;
//  - tout changement est inscrit dans l'historique de la commande.
import { Op } from 'sequelize';
import { Service, User } from '../models/index.js';
import {
  CfFournisseur, CfAccesService, CfCommande, CfLigne, CfReception, CfFacture, CfCaisse, CfHistorique, CfDocument,
} from '../models/CommandesFournisseurs.js';
import Document from '../models/Document.js';
import { hasDocumentReadAccess, readableWhere } from '../utils/documentVisibility.js';
import sequelize from '../config/database.js';
import { TenantIntegration } from '../models/index.js';
import { openSagePool } from '../utils/sageFactureSync.js';
import { SAGE_DEFAULTS } from '../utils/integrations.js';
import { decryptSecret } from '../utils/secretBox.js';
import { ecrituresTiers, chercherFournisseursSage, rapprocher, motsCommande, STATUTS_SAGE } from '../utils/commandesSage.js';
import {
  LISTES, droitsCommandes, exigerService, destinatairesService, calculerCommande, statutDapresReceptions,
  prochainNumero, tableauDeBord, httpError, today, alertesCommandes,
} from '../utils/commandesFournisseurs.js';
import { exporterClasseur } from '../utils/commandesFournisseursExport.js';
import { getIO } from '../utils/socketManager.js';
import { personName } from '../utils/documentChatEvents.js';
import { suiteCommandePourDT, rattacherDTBloquee } from '../utils/dtCommandes.js';
import { bonsAReprendre, brancherBonsCommande, creerOuLier, lierBon } from '../utils/bonsCommandeSuivi.js';

brancherBonsCommande(); // bon de commande signé → commande du suivi

const repondre = (res, err) => {
  if (!err.status) console.error('❌ Suivi des commandes :', err);
  res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Erreur serveur.', ...(err.extra || {}) });
};
const txt = (v, max = 2000) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const nombre = (v) => { if (v === '' || v == null) return null; const x = Number(String(v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) ? x : null; };
const dansListe = (v, liste, defaut = null) => (liste.includes(v) ? v : (txt(v, 60) || defaut));
const fmt = (v) => (v == null || v === '' ? '—' : String(v));

// Les n° des bons de commande de la GED sont tirés au hasard (BC-2026-9497) :
// ils ne doivent pas faire sauter la numérotation suivie (BC-2026-014).
const numerosDuSuivi = (commandes) => commandes.filter((c) => !c.bonCommandeId).map((c) => c.numero);

const INCLUDE_DETAIL = [
  { model: CfFournisseur, as: 'fournisseur', attributes: ['id', 'nom', 'contact', 'telephone', 'email', 'sageCtNum'] },
  { model: CfLigne, as: 'lignes' },
  { model: CfReception, as: 'receptions' },
  { model: CfFacture, as: 'factures' },
  { model: CfCaisse, as: 'caisse' },
  { model: CfDocument, as: 'documents', attributes: ['id', 'role'] },
];

/** Commande JSON + calculs ; articles triés par n°. */
function versJson(c) {
  const j = c.toJSON();
  j.lignes = (j.lignes || []).sort((a, b) => a.numero - b.numero);
  j.receptions = (j.receptions || []).sort((a, b) => String(a.dateReception || '').localeCompare(String(b.dateReception || '')));
  j.factures = (j.factures || []).sort((a, b) => String(a.dateFacture || '').localeCompare(String(b.dateFacture || '')));
  j.caisse = (j.caisse || []).sort((a, b) => String(a.dateRemise || '').localeCompare(String(b.dateRemise || '')));
  j.calc = calculerCommande(j);
  j.calc.nbDocuments = (j.documents || []).length;
  j.calc.rolesDocuments = [...new Set((j.documents || []).map((d) => d.role))];
  delete j.documents; // le détail (avec les droits de lecture) vient de documentsDeCommande
  return j;
}

async function chargerCommande(id) {
  const c = await CfCommande.findByPk(id, { include: INCLUDE_DETAIL });
  if (!c) throw httpError(404, 'Commande introuvable.');
  return c;
}

/** Prévient en direct tous ceux qui voient le suivi de ce service. */
async function signaler(req, serviceId, commandeId, quoi) {
  const io = getIO();
  if (!io) return;
  const ids = await destinatairesService(serviceId).catch(() => []);
  const evt = { serviceId, commandeId, quoi, par: req.user.id, parNom: personName(req.user), at: new Date().toISOString() };
  for (const id of ids) io.to(`user:${id}`).emit('commandes:changed', evt);
}

async function noter(req, commandeId, action, details = null) {
  await CfHistorique.create({ commandeId, userId: req.user.id, userName: personName(req.user), action: action.slice(0, 200), details, createdAt: new Date() });
}

/** Après un changement d'un élément : version +1, statut d'après les réceptions. */
async function apresChangement(req, commande, { dejaVersionnee = false } = {}) {
  const fraiche = await chargerCommande(commande.id);
  const calc = calculerCommande(fraiche.toJSON());
  const statut = statutDapresReceptions(fraiche.statut, calc);
  const maj = { version: dejaVersionnee ? fraiche.version : fraiche.version + 1, updatedBy: req.user.id };
  if (statut !== fraiche.statut) {
    maj.statut = statut;
    await noter(req, fraiche.id, `Statut : ${fraiche.statut} → ${statut} (d’après les réceptions)`);
  }
  await fraiche.update(maj);
  // Demandes de travaux qui attendaient cette commande : reprise à la réception
  const reprises = await suiteCommandePourDT(fraiche, req.user);
  if (reprises) await noter(req, fraiche.id, `${reprises} demande(s) de travaux reprise(s) à la réception`);
  await signaler(req, fraiche.serviceId, fraiche.id, 'modifiee');
  return versJson(await chargerCommande(fraiche.id));
}

// ── Droits et listes ─────────────────────────────────────────────────────────
export const getDroits = async (req, res) => {
  try {
    const d = await droitsCommandes(req.user);
    res.json({ success: true, ...d, listes: LISTES });
  } catch (err) { repondre(res, err); }
};

// ── Liste + tableau de bord d'un service ─────────────────────────────────────
export const getCommandes = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId);
    const rows = await CfCommande.findAll({
      where: { serviceId: service.id },
      include: [...INCLUDE_DETAIL, { model: User, as: 'modifiePar', attributes: ['id', 'firstName', 'lastName'] }],
      order: [['dateCommande', 'DESC'], ['numero', 'DESC']],
    });
    const commandes = rows.map(versJson);
    const du = date(req.query.du); const au = date(req.query.au);
    const acces = await CfAccesService.findOne({ where: { serviceId: service.id } });
    res.json({
      success: true, service, commandes,
      tableau: tableauDeBord(commandes, { du, au }),
      alertes: alertesCommandes(commandes),
      tvaDefaut: acces?.tvaDefaut ?? 0,
      prochainNumero: prochainNumero(numerosDuSuivi(commandes), new Date().getFullYear()),
    });
  } catch (err) { repondre(res, err); }
};

// Export Excel du suivi (mêmes onglets que le classeur : se réimporte tel quel)
export const exporterExcel = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId);
    const du = date(req.query.du); const au = date(req.query.au);
    const rows = await CfCommande.findAll({ where: { serviceId: service.id }, include: INCLUDE_DETAIL, order: [['dateCommande', 'ASC'], ['numero', 'ASC']] });
    const toutes = rows.map(versJson);
    const commandes = toutes.filter((c) => (!du || (c.dateCommande && c.dateCommande >= du)) && (!au || (c.dateCommande && c.dateCommande <= au)));
    const fournisseurs = (await CfFournisseur.findAll({ order: [['nom', 'ASC']] })).map((f) => f.toJSON());
    const buffer = await exporterClasseur({
      service, commandes, tableau: tableauDeBord(toutes, { du, au }), fournisseurs, du, au, auteur: personName(req.user),
    });
    const nom = `Suivi commandes ${service.name} ${today()}.xlsx`.replace(/[^\w .-]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nom}"; filename*=UTF-8''${encodeURIComponent(`Suivi commandes ${service.name} ${today()}.xlsx`)}`);
    res.send(Buffer.from(buffer));
  } catch (err) { repondre(res, err); }
};

export const getCommande = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    const { service } = await exigerService(req.user, c.serviceId);
    const [historique, documents] = await Promise.all([
      CfHistorique.findAll({ where: { commandeId: c.id }, order: [['createdAt', 'DESC']], limit: 200 }),
      documentsDeCommande(c.id, req.user),
    ]);
    res.json({ success: true, service, commande: versJson(c), historique, documents });
  } catch (err) { repondre(res, err); }
};

// ── En-tête ──────────────────────────────────────────────────────────────────
const CHAMPS_ENTETE = {
  numero: ['N° commande', (v) => txt(v, 40)],
  refProforma: ['N° proforma', (v) => txt(v, 80)],
  dateCommande: ['Date de commande', date],
  fournisseurId: ['Fournisseur', (v) => txt(v, 40)],
  categorie: ['Catégorie', (v) => dansListe(v, LISTES.categories)],
  objet: ['Objet', (v) => txt(v)],
  tvaPct: ['TVA %', (v) => Math.max(0, Math.min(100, nombre(v) ?? 0))],
  modeLivraison: ['Mode de livraison', (v) => dansListe(v, LISTES.modesLivraison)],
  datePrevue: ['Date prévue', date],
  statut: ['Statut', (v) => (LISTES.statuts.includes(v) ? v : undefined)],
  priorite: ['Priorité', (v) => (LISTES.priorites.includes(v) ? v : undefined)],
  commentaires: ['Commentaires', (v) => txt(v)],
};
function lireEntete(body) {
  const out = {};
  for (const [k, [, conv]] of Object.entries(CHAMPS_ENTETE)) {
    if (body[k] === undefined) continue;
    const v = conv(body[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
async function verifierFournisseur(id) {
  if (!id) return;
  if (!(await CfFournisseur.findByPk(id, { attributes: ['id'] }))) throw httpError(400, 'Fournisseur introuvable.');
}

export const creerCommande = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId, { ecriture: true });
    const champs = lireEntete(req.body);
    await verifierFournisseur(champs.fournisseurId);
    if (!champs.numero) {
      const numeros = await CfCommande.findAll({ where: { serviceId: service.id }, attributes: ['numero', 'bonCommandeId'] });
      champs.numero = prochainNumero(numerosDuSuivi(numeros), new Date().getFullYear());
    }
    if (await CfCommande.findOne({ where: { serviceId: service.id, numero: champs.numero }, attributes: ['id'] })) {
      throw httpError(409, `Le n° ${champs.numero} existe déjà dans ce suivi.`);
    }
    if (champs.tvaPct == null) champs.tvaPct = (await CfAccesService.findOne({ where: { serviceId: service.id } }))?.tvaDefaut ?? 0;
    const c = await CfCommande.create({ ...champs, dateCommande: champs.dateCommande || today(), serviceId: service.id, createdBy: req.user.id, updatedBy: req.user.id });
    await noter(req, c.id, `Commande ${c.numero} créée`);
    await signaler(req, service.id, c.id, 'creee');
    res.status(201).json({ success: true, commande: versJson(await chargerCommande(c.id)) });
  } catch (err) { repondre(res, err); }
};

export const modifierCommande = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId, { ecriture: true });
    const version = Number(req.body.version);
    if (version && version !== c.version) {
      throw Object.assign(httpError(409, `${(await c.getModifiePar().then((u) => (u ? personName(u) : null)).catch(() => null)) || 'Un collègue'} vient de modifier cette commande. Vos changements n’ont pas été enregistrés : vérifiez la version à jour.`),
        { extra: { commande: versJson(c) } });
    }
    const champs = lireEntete(req.body);
    await verifierFournisseur(champs.fournisseurId);
    if (champs.numero && champs.numero !== c.numero
      && await CfCommande.findOne({ where: { serviceId: c.serviceId, numero: champs.numero, id: { [Op.ne]: c.id } }, attributes: ['id'] })) {
      throw httpError(409, `Le n° ${champs.numero} existe déjà dans ce suivi.`);
    }
    const changes = [];
    for (const [k, v] of Object.entries(champs)) {
      const avant = c[k] instanceof Date ? c[k].toISOString().slice(0, 10) : c[k];
      if (String(avant ?? '') !== String(v ?? '')) changes.push({ champ: CHAMPS_ENTETE[k][0], avant: avant ?? null, apres: v ?? null });
    }
    if (!changes.length) return res.json({ success: true, commande: versJson(c) });
    const [n] = await CfCommande.update({ ...champs, version: c.version + 1, updatedBy: req.user.id }, { where: { id: c.id, version: c.version } });
    if (!n) throw httpError(409, 'Un collègue vient de modifier cette commande : rechargez-la.');
    const fournisseurs = changes.some((x) => x.champ === 'Fournisseur')
      ? Object.fromEntries((await CfFournisseur.findAll({ where: { id: changes.filter((x) => x.champ === 'Fournisseur').flatMap((x) => [x.avant, x.apres]).filter(Boolean) } })).map((f) => [f.id, f.nom]))
      : {};
    const lisible = (x) => (x.champ === 'Fournisseur' ? { ...x, avant: fournisseurs[x.avant] || null, apres: fournisseurs[x.apres] || null } : x);
    await noter(req, c.id, changes.length === 1 ? `${changes[0].champ} modifié` : `${changes.length} champs modifiés`, { changes: changes.map(lisible) });
    res.json({ success: true, commande: await apresChangement(req, c, { dejaVersionnee: true }) });
  } catch (err) { repondre(res, err); }
};

export const supprimerCommande = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId, { ecriture: true });
    await c.destroy();
    await signaler(req, c.serviceId, c.id, 'supprimee');
    res.json({ success: true, message: `Commande ${c.numero} supprimée.` });
  } catch (err) { repondre(res, err); }
};

// ── Éléments d'une commande : articles, réceptions, factures, caisse ────────
const ELEMENTS = {
  lignes: {
    model: CfLigne, nom: 'Article',
    lire: (b) => ({
      numero: Number.isInteger(Number(b.numero)) && Number(b.numero) > 0 ? Number(b.numero) : undefined,
      designation: txt(b.designation), modele: txt(b.modele, 150), unite: dansListe(b.unite, LISTES.unites, 'U'),
      quantite: nombre(b.quantite) ?? 0, prixUnitaireHt: nombre(b.prixUnitaireHt) ?? 0, commentaires: txt(b.commentaires),
    }),
    valider: (v) => { if (!v.designation) throw httpError(400, 'La désignation de l’article est obligatoire.'); },
    libelle: (v) => `article ${v.numero ?? ''} « ${String(v.designation || '').slice(0, 60)} »`,
  },
  receptions: {
    model: CfReception, nom: 'Réception',
    lire: (b) => ({
      ligneId: txt(b.ligneId, 40), numeroBl: txt(b.numeroBl, 80), dateReception: date(b.dateReception) || today(),
      quantite: nombre(b.quantite) ?? 0, conformite: dansListe(b.conformite, LISTES.conformites, 'Conforme'),
      receptionnePar: txt(b.receptionnePar, 120), precisions: txt(b.precisions),
    }),
    valider: (v) => { if (!(v.quantite > 0)) throw httpError(400, 'Indiquez la quantité reçue.'); },
    libelle: (v) => `réception de ${fmt(v.quantite)}${v.numeroBl ? ` (BL ${v.numeroBl})` : ''} le ${fmt(v.dateReception)}`,
  },
  factures: {
    model: CfFacture, nom: 'Facture',
    lire: (b) => ({
      numero: txt(b.numero, 80), dateFacture: date(b.dateFacture), montantTtc: nombre(b.montantTtc), dateEcheance: date(b.dateEcheance),
      montantPaye: nombre(b.montantPaye), retenue: nombre(b.retenue), datePaiement: date(b.datePaiement),
      modePaiement: dansListe(b.modePaiement, LISTES.modesPaiement), refPaiement: txt(b.refPaiement, 120), commentaires: txt(b.commentaires),
    }),
    valider: (v) => { if (!(v.montantTtc > 0)) throw httpError(400, 'Indiquez le montant de la facture.'); },
    libelle: (v) => `facture ${v.numero || ''} de ${fmt(v.montantTtc)} F`,
  },
  caisse: {
    model: CfCaisse, nom: 'Avance de caisse',
    lire: (b) => ({
      numeroPc: txt(b.numeroPc, 60), dateRemise: date(b.dateRemise), beneficiaire: txt(b.beneficiaire, 150),
      montantAvance: nombre(b.montantAvance), montantJustifie: nombre(b.montantJustifie), dateRestitution: date(b.dateRestitution),
      montantRendu: nombre(b.montantRendu), justificatif: txt(b.justificatif, 150), commentaires: txt(b.commentaires),
    }),
    valider: (v) => { if (!(v.montantAvance > 0)) throw httpError(400, 'Indiquez le montant avancé.'); },
    libelle: (v) => `avance de caisse ${v.numeroPc || ''} de ${fmt(v.montantAvance)} F`,
  },
};

function element(req) {
  const e = ELEMENTS[req.params.type];
  if (!e) throw httpError(404, 'Élément inconnu.');
  return e;
}

export const ajouterElement = async (req, res) => {
  try {
    const e = element(req);
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId, { ecriture: true });
    const v = e.lire(req.body);
    e.valider(v);
    if (req.params.type === 'lignes' && !v.numero) v.numero = Math.max(0, ...c.lignes.map((l) => l.numero)) + 1;
    if (req.params.type === 'receptions' && v.ligneId && !c.lignes.some((l) => l.id === v.ligneId)) throw httpError(400, 'Article introuvable dans cette commande.');
    await e.model.create({ ...v, commandeId: c.id });
    await noter(req, c.id, `${e.nom} ajouté(e) : ${e.libelle(v)}`.replace('Article ajouté(e) : article', 'Article ajouté :'));
    res.status(201).json({ success: true, commande: await apresChangement(req, c) });
  } catch (err) { repondre(res, err); }
};

export const modifierElement = async (req, res) => {
  try {
    const e = element(req);
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId, { ecriture: true });
    const ligne = await e.model.findOne({ where: { id: req.params.elementId, commandeId: c.id } });
    if (!ligne) throw httpError(404, `${e.nom} introuvable (peut-être supprimé(e) par un collègue).`);
    // Un collègue a modifié cet élément depuis que je l'ai ouvert
    if (req.body.updatedAt && new Date(req.body.updatedAt).getTime() !== new Date(ligne.updatedAt).getTime()) {
      throw Object.assign(httpError(409, 'Un collègue vient de modifier cette ligne : vos changements n’ont pas été enregistrés.'), { extra: { commande: versJson(c) } });
    }
    const v = e.lire({ ...ligne.toJSON(), ...req.body });
    e.valider(v);
    await ligne.update(v);
    await noter(req, c.id, `${e.nom} modifié(e) : ${e.libelle(v)}`);
    res.json({ success: true, commande: await apresChangement(req, c) });
  } catch (err) { repondre(res, err); }
};

export const supprimerElement = async (req, res) => {
  try {
    const e = element(req);
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId, { ecriture: true });
    const ligne = await e.model.findOne({ where: { id: req.params.elementId, commandeId: c.id } });
    if (!ligne) return res.json({ success: true, commande: versJson(c) });
    await ligne.destroy();
    await noter(req, c.id, `${e.nom} supprimé(e) : ${e.libelle(ligne.toJSON())}`);
    res.json({ success: true, commande: await apresChangement(req, c) });
  } catch (err) { repondre(res, err); }
};

// ── Fournisseurs (communs à l'établissement) ─────────────────────────────────
const lireFournisseur = (b) => ({
  nom: txt(b.nom, 150), contact: txt(b.contact, 120), telephone: txt(b.telephone, 60), email: txt(b.email, 150),
  delaiMoyen: nombre(b.delaiMoyen) == null ? null : Math.round(nombre(b.delaiMoyen)), notes: txt(b.notes), sageCtNum: txt(b.sageCtNum, 20),
});

async function exigerUnAcces(user, { ecriture = false } = {}) {
  const d = await droitsCommandes(user);
  if (!d.acces) throw httpError(403, 'Accès réservé au suivi des commandes.');
  if (ecriture && !d.admin && !d.services.some((s) => s.ecriture)) throw httpError(403, 'Consultation seulement.');
  return d;
}

export const getFournisseurs = async (req, res) => {
  try {
    await exigerUnAcces(req.user);
    const rows = await CfFournisseur.findAll({ order: [['nom', 'ASC']] });
    res.json({ success: true, fournisseurs: rows });
  } catch (err) { repondre(res, err); }
};

export const enregistrerFournisseur = async (req, res) => {
  try {
    await exigerUnAcces(req.user, { ecriture: true });
    const v = lireFournisseur(req.body);
    if (!v.nom) throw httpError(400, 'Le nom du fournisseur est obligatoire.');
    let f;
    if (req.params.id) {
      f = await CfFournisseur.findByPk(req.params.id);
      if (!f) throw httpError(404, 'Fournisseur introuvable.');
      await f.update({ ...v, actif: req.body.actif === undefined ? f.actif : !!req.body.actif });
    } else {
      const meme = await CfFournisseur.findOne({ where: { nom: { [Op.iLike]: v.nom } } });
      if (meme) throw httpError(409, `« ${meme.nom} » existe déjà dans la liste des fournisseurs.`);
      f = await CfFournisseur.create(v);
    }
    res.json({ success: true, fournisseur: f });
  } catch (err) { repondre(res, err); }
};

// ── Services activés (administrateurs) ───────────────────────────────────────
const exigerAdmin = (user) => { if (!['admin', 'superadmin'].includes(user.role)) throw httpError(403, 'Réservé aux administrateurs.'); };

export const getAcces = async (req, res) => {
  try {
    exigerAdmin(req.user);
    const [services, actives] = await Promise.all([
      Service.findAll({ attributes: ['id', 'name'], order: [['name', 'ASC']] }),
      CfAccesService.findAll(),
    ]);
    const parService = Object.fromEntries(actives.map((a) => [a.serviceId, a]));
    res.json({ success: true, services: services.map((s) => ({ id: s.id, name: s.name, active: !!parService[s.id], tvaDefaut: parService[s.id]?.tvaDefaut ?? 0 })) });
  } catch (err) { repondre(res, err); }
};

export const setAcces = async (req, res) => {
  try {
    exigerAdmin(req.user);
    const service = await Service.findByPk(req.params.serviceId, { attributes: ['id', 'name'] });
    if (!service) throw httpError(404, 'Service introuvable.');
    const existant = await CfAccesService.findOne({ where: { serviceId: service.id } });
    if (req.body.active === false) {
      if (existant) await existant.destroy();
    } else {
      const tvaDefaut = Math.max(0, Math.min(100, nombre(req.body.tvaDefaut) ?? existant?.tvaDefaut ?? 0));
      if (existant) await existant.update({ tvaDefaut });
      else await CfAccesService.create({ serviceId: service.id, tvaDefaut, activePar: req.user.id });
    }
    const { AuditLog } = await import('../models/index.js');
    AuditLog.log(req, 'SUIVI_COMMANDES_ACCES', 'service', service.id, { service: service.name, active: req.body.active !== false });
    res.json({ success: true, message: req.body.active === false ? `Suivi des commandes désactivé pour ${service.name}.` : `Suivi des commandes activé pour ${service.name}.` });
  } catch (err) { repondre(res, err); }
};

// ── Import d'un classeur Excel (modèle de l'Informatique) ────────────────────
// ?apercu=1 : rien n'est écrit, on renvoie ce qui serait importé.
export const importerExcel = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId, { ecriture: true });
    if (!req.file?.buffer) throw httpError(400, 'Choisissez le fichier Excel (.xlsx) à importer.');
    const { importerClasseur } = await import('../utils/commandesFournisseursImport.js');
    const ecrire = !['1', 'true'].includes(String(req.query.apercu || ''));
    // multer fait perdre le contexte de la requête (établissement) : on le rétablit
    const { tenantNamespace } = await import('../config/database.js');
    const rapport = await tenantNamespace.runPromise(async () => {
      tenantNamespace.set('tenantId', req.tenantId);
      return importerClasseur(req.file.buffer, { serviceId: service.id, userId: req.user.id, userName: personName(req.user), ecrire });
    });
    if (ecrire && rapport.commandes) {
      const { AuditLog } = await import('../models/index.js');
      AuditLog.log(req, 'SUIVI_COMMANDES_IMPORT', 'service', service.id, { service: service.name, commandes: rapport.commandes, fichier: req.file.originalname });
      await signaler(req, service.id, null, 'import');
    }
    res.json({ success: true, apercu: !ecrire, rapport });
  } catch (err) { repondre(res, err.message?.includes('zip') ? httpError(400, 'Fichier illisible : choisissez un classeur Excel .xlsx.') : err); }
};

// ── Documents de la GED liés (étape 2) ───────────────────────────────────────
// Le lien ne donne AUCUN droit : un document que l'utilisateur ne peut pas lire
// apparaît « réservé », sans titre ni catégorie.
const ROLES_DOCUMENT = LISTES.rolesDocuments;
const ROLE_PAR_CATEGORIE = { 'Proforma': 'Proforma', 'Factures': 'Facture', 'Facture': 'Facture', 'Bon de commande': 'Bon de commande', 'Bon de commande interne': 'Bon de commande', 'Bon de livraison': 'Bon de livraison', 'Pièce de caisse': 'Pièce de caisse', 'Demande de travaux': 'Demande de travaux' };
const ATTRS_DOC = { exclude: ['extractedText'] };

function versDocJson(lien, doc, accessible) {
  const auteur = lien.ajouteParUser ? personName(lien.ajouteParUser) : null;
  const base = { lienId: lien.id, documentId: lien.documentId, role: lien.role, caisseId: lien.caisseId, ajoutePar: auteur, ajouteLe: lien.createdAt, accessible };
  if (!doc) return { ...base, accessible: false, supprime: true };
  if (!accessible) return base;
  return {
    ...base, title: doc.title, category: doc.category, status: doc.status, fileType: doc.fileType,
    originalName: doc.originalName, createdAt: doc.createdAt, numero: doc.metadata?.numero || null,
  };
}

async function documentsDeCommande(commandeId, user) {
  const liens = await CfDocument.findAll({
    where: { commandeId },
    include: [{ model: Document, as: 'document', attributes: ATTRS_DOC }, { model: User, as: 'ajouteParUser', attributes: ['id', 'firstName', 'lastName'] }],
    order: [['createdAt', 'ASC']],
  });
  const out = [];
  for (const l of liens) {
    const ok = l.document ? await hasDocumentReadAccess(l.document, user).catch(() => false) : false;
    out.push(versDocJson(l, l.document, ok));
  }
  return out;
}

// « 09/12/2026 » ou « 2026-12-09 » → « 2026-12-09 »
const dateDoc = (v) => {
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};
const totalPc = (meta) => (Array.isArray(meta?.lines) ? meta.lines.reduce((t, l) => t + (nombre(l.sorties) || 0), 0) : 0);

/** Pièce de caisse de la GED → ligne de l'onglet Caisse (créée si absente). */
async function rattacherPieceDeCaisse(commande, doc) {
  const numero = txt(doc.metadata?.numero, 60);
  if (numero) {
    const existante = commande.caisse.find((k) => String(k.numeroPc || '').trim().toUpperCase() === numero.toUpperCase());
    if (existante) return { caisse: existante, creee: false };
  }
  const montant = totalPc(doc.metadata);
  if (!(montant > 0)) return { caisse: null, creee: false };
  const caisse = await CfCaisse.create({
    commandeId: commande.id, numeroPc: numero, dateRemise: dateDoc(doc.metadata?.date) || dateDoc(doc.createdAt?.toISOString?.()),
    beneficiaire: txt(doc.metadata?.nom, 150), montantAvance: montant, justificatif: 'Pièce de caisse de la GED',
    commentaires: txt(doc.metadata?.concerne),
  });
  return { caisse, creee: true };
}

export const lierDocument = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    const { service } = await exigerService(req.user, c.serviceId, { ecriture: true });
    const doc = await Document.findByPk(txt(req.body.documentId, 40), { attributes: ATTRS_DOC });
    // On ne lie que ce qu'on peut soi-même lire (sinon on apprendrait son existence)
    if (!doc || !(await hasDocumentReadAccess(doc, req.user))) throw httpError(404, 'Document introuvable ou non accessible.');
    if (await CfDocument.findOne({ where: { commandeId: c.id, documentId: doc.id }, attributes: ['id'] })) throw httpError(409, 'Ce document est déjà lié à la commande.');
    const role = ROLES_DOCUMENT.includes(req.body.role) ? req.body.role : (ROLE_PAR_CATEGORIE[doc.category] || 'Autre');

    // Fichier qu'on vient de déposer depuis la fiche : il appartient au suivi du
    // service (visible par les collègues), pas seulement à celui qui l'a scanné.
    if (req.body.depose && doc.userId === req.user.id && Date.now() - new Date(doc.createdAt).getTime() < 60 * 60 * 1000
      && (doc.visibility !== 'service' || doc.serviceId !== service.id)) {
      await doc.update({ visibility: 'service', serviceId: service.id });
    }

    let caisseId = null; let caisseCreee = false;
    if (role === 'Pièce de caisse' && doc.category === 'Pièce de caisse') {
      const r = await rattacherPieceDeCaisse(c, doc);
      caisseId = r.caisse?.id || null; caisseCreee = r.creee;
    }
    await CfDocument.create({ commandeId: c.id, documentId: doc.id, role, caisseId, ajoutePar: req.user.id });
    if (role === 'Demande de travaux' && await rattacherDTBloquee(c, doc)) {
      await noter(req, c.id, `La demande de travaux attend maintenant cette commande : ${String(doc.title || '').slice(0, 120)}`);
    }
    await noter(req, c.id, `Document lié (${role}) : ${String(doc.title || '').slice(0, 120)}`, { documentId: doc.id });
    if (caisseCreee) await noter(req, c.id, `Avance de caisse ajoutée depuis la pièce de caisse ${doc.metadata?.numero || ''}`.trim());
    const commande = await apresChangement(req, c);
    res.status(201).json({ success: true, commande, documents: await documentsDeCommande(c.id, req.user), caisseCreee });
  } catch (err) { repondre(res, err); }
};

export const retirerDocument = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId, { ecriture: true });
    const lien = await CfDocument.findOne({ where: { id: req.params.lienId, commandeId: c.id }, include: [{ model: Document, as: 'document', attributes: ['id', 'title'] }] });
    if (lien) {
      await lien.destroy();
      await noter(req, c.id, `Document retiré (${lien.role}) : ${String(lien.document?.title || 'document').slice(0, 120)}`, { documentId: lien.documentId });
    }
    const commande = lien ? await apresChangement(req, c) : versJson(c);
    res.json({ success: true, commande, documents: await documentsDeCommande(c.id, req.user) });
  } catch (err) { repondre(res, err); }
};

/** Documents lisibles par l'utilisateur qui semblent liés : n° de proforma,
 *  n° de commande, n° de facture ou de BL dans le titre, n° de pièce de caisse. */
export const suggestionsDocuments = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId);
    const termes = [c.refProforma, c.numero, ...c.factures.map((f) => f.numero), ...c.receptions.map((r) => r.numeroBl)]
      .map((t) => String(t || '').trim()).filter((t) => t.length >= 4);
    const numerosPc = c.caisse.map((k) => String(k.numeroPc || '').trim()).filter(Boolean);
    const ou = [
      ...[...new Set(termes)].map((t) => ({ title: { [Op.iLike]: `%${t.replace(/[%_\\]/g, (x) => `\\${x}`)}%` } })),
      ...(numerosPc.length ? [sequelize.where(sequelize.json('metadata.numero'), { [Op.in]: numerosPc })] : []),
    ];
    if (!ou.length) return res.json({ success: true, suggestions: [] });
    const deja = (await CfDocument.findAll({ where: { commandeId: c.id }, attributes: ['documentId'] })).map((d) => d.documentId);
    const where = await readableWhere(req.user, { [Op.or]: ou, ...(deja.length ? { id: { [Op.notIn]: deja } } : {}) });
    const docs = await Document.findAll({ where, attributes: ['id', 'title', 'category', 'status', 'createdAt', 'metadata'], order: [['createdAt', 'DESC']], limit: 10 });
    res.json({
      success: true,
      suggestions: docs.map((d) => ({ documentId: d.id, title: d.title, category: d.category, status: d.status, createdAt: d.createdAt, numero: d.metadata?.numero || null, role: ROLE_PAR_CATEGORIE[d.category] || 'Autre' })),
    });
  } catch (err) { repondre(res, err); }
};

// ── Bons de commande signés dans la GED, pas encore suivis ───────────────────
// Seulement ceux que la personne peut lire : le contenu n'est jamais dévoilé.
async function bonsLisibles(serviceId, user) {
  const out = [];
  for (const b of await bonsAReprendre(serviceId)) if (await hasDocumentReadAccess(b.doc, user).catch(() => false)) out.push(b);
  return out;
}

export const getBonsCommande = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId, { ecriture: true });
    const bons = await bonsLisibles(service.id, req.user);
    res.json({
      success: true,
      bons: bons.map(({ doc, bon, semblable }) => ({
        documentId: doc.id, title: doc.title, numero: bon.numero, date: bon.date, fournisseur: bon.fournisseur.nom, objet: bon.objet,
        nbArticles: bon.lignes.length, montantTtc: Math.round(bon.montantHt * (1 + bon.tvaPct / 100)),
        semblable: semblable && { id: semblable.id, numero: semblable.numero, fournisseur: semblable.fournisseur, dateCommande: semblable.dateCommande },
      })),
    });
  } catch (err) { repondre(res, err); }
};

/** { choix: [{ documentId, action: 'creer' | 'lier' | 'ignorer', commandeId? }] } */
export const reprendreBonsCommande = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId, { ecriture: true });
    const choix = Array.isArray(req.body.choix) ? req.body.choix.slice(0, 200) : [];
    if (!choix.length) throw httpError(400, 'Choisissez au moins un bon de commande.');
    const dispo = new Map((await bonsLisibles(service.id, req.user)).map((b) => [b.doc.id, b]));
    const fait = { creees: 0, liees: 0, ignorees: 0, passees: 0 };
    for (const { documentId, action, commandeId } of choix) {
      const b = dispo.get(documentId);
      if (!b) { fait.passees += 1; continue; } // déjà repris par un collègue
      dispo.delete(documentId);
      if (action === 'ignorer') {
        await b.doc.update({ metadata: { ...b.doc.metadata, horsSuiviCommandes: true } });
        fait.ignorees += 1;
      } else if (action === 'lier') {
        const c = await CfCommande.findOne({ where: { id: txt(commandeId, 40), serviceId: service.id }, attributes: ['id'] });
        if (!c) throw httpError(404, 'Commande introuvable dans ce suivi.');
        await lierBon(b.doc, c.id, req.user);
        fait.liees += 1;
      } else if (action === 'creer') {
        try { fait[await creerOuLier(b.doc, b.bon, service.id, req.user)] += 1; } catch (e) {
          if (e.name !== 'SequelizeUniqueConstraintError') throw e;
          fait.passees += 1; // créée au même moment par un collègue
        }
      }
    }
    if (fait.creees || fait.liees) await signaler(req, service.id, null, 'creee');
    res.json({ success: true, ...fait });
  } catch (err) { repondre(res, err); }
};

// ── Paiements lus dans Sage (étape 3) ────────────────────────────────────────
// Lecture SEULE du compte du fournisseur (utils/commandesSage.js). Le résultat
// est gardé sur la facture (sage_statut, sage_details) ; « reporter » recopie
// dans le suivi les paiements CERTAINS (lettrés avec la facture dans Sage).
async function avecSage(tenantId, fn) {
  const row = await TenantIntegration.findOne({ where: { tenantId, kind: 'sage' } });
  if (!row) throw httpError(400, 'Connexion Sage non réglée (Paramètres › Intégrations).');
  let pool;
  try {
    pool = await openSagePool({ ...SAGE_DEFAULTS, ...row.config }, decryptSecret(row.secretEncrypted), { requestTimeout: 60000 });
  } catch (e) {
    throw httpError(502, 'Sage ne répond pas (serveur comptable injoignable). Réessayez plus tard.');
  }
  try { return await fn(pool); } finally { await pool.close().catch(() => {}); }
}

const moinsJours = (iso, n) => new Date(Date.parse(iso) - n * 86_400_000).toISOString().slice(0, 10);

async function verifierFactures(req, serviceId, { fournisseurId = null, reporter = false } = {}) {
  const commandes = await CfCommande.findAll({
    where: { serviceId, ...(fournisseurId ? { fournisseurId } : {}) },
    include: [{ model: CfFournisseur, as: 'fournisseur' }, { model: CfFacture, as: 'factures' }, { model: CfLigne, as: 'lignes', attributes: ['designation'] }],
  });
  const parCompte = new Map();
  const sansCompte = new Set();
  for (const c of commandes) {
    if (!c.factures.length) continue;
    const ct = String(c.fournisseur?.sageCtNum || '').trim();
    if (!ct) { sansCompte.add(c.fournisseur?.nom || 'Sans fournisseur'); continue; }
    if (!parCompte.has(ct)) parCompte.set(ct, []);
    for (const f of c.factures) parCompte.get(ct).push({ f, c });
  }
  const resume = Object.fromEntries(Object.values(STATUTS_SAGE).map((x) => [x, 0]));
  const reportees = [];
  const touchees = new Set();
  if (parCompte.size) {
    await avecSage(req.tenantId, async (pool) => {
      for (const [ct, liste] of parCompte) {
        const dates = liste.map(({ f, c }) => f.dateFacture || c.dateCommande).filter(Boolean).sort();
        const ecritures = await ecrituresTiers(pool, ct, moinsJours(dates[0] || today(), 60));
        const res = rapprocher(ecritures, liste.map(({ f, c }) => ({ id: f.id, numero: f.numero, dateFacture: f.dateFacture, dateCommande: c.dateCommande, montantTtc: f.montantTtc, mots: motsCommande(c.objet, c.lignes.map((l) => l.designation)) })));
        for (const { f, c } of liste) {
          const r = res.get(f.id);
          resume[r.statut] = (resume[r.statut] || 0) + 1;
          const maj = { sageStatut: r.statut, sageVerifieLe: new Date(), sageDetails: r };
          if (reporter && r.statut === STATUTS_SAGE.paye && r.montantPaye && (Number(f.montantPaye) || 0) + 1 < r.montantPaye) {
            Object.assign(maj, {
              montantPaye: r.montantPaye, datePaiement: r.datePaiement, modePaiement: r.modePaiement, refPaiement: r.refPaiement,
              ...(r.retenue && !f.retenue ? { retenue: r.retenue } : {}),
            });
            reportees.push({ commande: c.numero, facture: f.numero, montant: r.montantPaye });
            await noter(req, c.id, `Paiement repris de Sage : facture ${f.numero || ''} payée ${r.montantPaye} F le ${r.datePaiement} (${r.refPaiement})`.replace(/\s+/g, ' '));
            touchees.add(c.id);
          }
          await f.update(maj);
        }
      }
    });
  }
  for (const id of touchees) await apresChangement(req, { id });
  if (parCompte.size) await signaler(req, serviceId, null, 'sage');
  return { resume, reportees, sansCompte: [...sansCompte], fournisseursVerifies: parCompte.size };
}

export const verifierSageService = async (req, res) => {
  try {
    const { service } = await exigerService(req.user, req.params.serviceId, { ecriture: !!req.body?.reporter });
    const r = await verifierFactures(req, service.id, { reporter: !!req.body?.reporter });
    res.json({ success: true, ...r });
  } catch (err) { repondre(res, err); }
};

export const verifierSageCommande = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    await exigerService(req.user, c.serviceId);
    if (!c.fournisseurId) throw httpError(400, 'Choisissez d’abord le fournisseur de la commande.');
    if (!c.fournisseur?.sageCtNum) throw httpError(400, `Le fournisseur ${c.fournisseur?.nom || ''} n’a pas de compte Sage : renseignez-le dans l’onglet Fournisseurs.`.replace('  ', ' '));
    // Toutes les factures de ce fournisseur dans le service : une écriture Sage ne sert qu'une fois
    const r = await verifierFactures(req, c.serviceId, { fournisseurId: c.fournisseurId });
    res.json({ success: true, ...r, commande: versJson(await chargerCommande(c.id)) });
  } catch (err) { repondre(res, err); }
};

export const chercherFournisseurSage = async (req, res) => {
  try {
    await exigerUnAcces(req.user);
    const q = txt(req.query.q, 80);
    if (!q || q.length < 2) return res.json({ success: true, comptes: [] });
    const comptes = await avecSage(req.tenantId, (pool) => chercherFournisseursSage(pool, q));
    res.json({ success: true, comptes });
  } catch (err) { repondre(res, err); }
};
