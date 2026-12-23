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
  CfFournisseur, CfAccesService, CfCommande, CfLigne, CfReception, CfFacture, CfCaisse, CfHistorique,
} from '../models/CommandesFournisseurs.js';
import {
  LISTES, droitsCommandes, exigerService, destinatairesService, calculerCommande, statutDapresReceptions,
  prochainNumero, tableauDeBord, httpError, today,
} from '../utils/commandesFournisseurs.js';
import { getIO } from '../utils/socketManager.js';
import { personName } from '../utils/documentChatEvents.js';

const repondre = (res, err) => {
  if (!err.status) console.error('❌ Suivi des commandes :', err);
  res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Erreur serveur.', ...(err.extra || {}) });
};
const txt = (v, max = 2000) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const nombre = (v) => { if (v === '' || v == null) return null; const x = Number(String(v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) ? x : null; };
const dansListe = (v, liste, defaut = null) => (liste.includes(v) ? v : (txt(v, 60) || defaut));
const fmt = (v) => (v == null || v === '' ? '—' : String(v));

const INCLUDE_DETAIL = [
  { model: CfFournisseur, as: 'fournisseur', attributes: ['id', 'nom', 'contact', 'telephone', 'email', 'sageCtNum'] },
  { model: CfLigne, as: 'lignes' },
  { model: CfReception, as: 'receptions' },
  { model: CfFacture, as: 'factures' },
  { model: CfCaisse, as: 'caisse' },
];

/** Commande JSON + calculs ; articles triés par n°. */
function versJson(c) {
  const j = c.toJSON();
  j.lignes = (j.lignes || []).sort((a, b) => a.numero - b.numero);
  j.receptions = (j.receptions || []).sort((a, b) => String(a.dateReception || '').localeCompare(String(b.dateReception || '')));
  j.factures = (j.factures || []).sort((a, b) => String(a.dateFacture || '').localeCompare(String(b.dateFacture || '')));
  j.caisse = (j.caisse || []).sort((a, b) => String(a.dateRemise || '').localeCompare(String(b.dateRemise || '')));
  j.calc = calculerCommande(j);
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
      tvaDefaut: acces?.tvaDefaut ?? 0,
      prochainNumero: prochainNumero(commandes.map((c) => c.numero), new Date().getFullYear()),
    });
  } catch (err) { repondre(res, err); }
};

export const getCommande = async (req, res) => {
  try {
    const c = await chargerCommande(req.params.id);
    const { service } = await exigerService(req.user, c.serviceId);
    const historique = await CfHistorique.findAll({ where: { commandeId: c.id }, order: [['createdAt', 'DESC']], limit: 200 });
    res.json({ success: true, service, commande: versJson(c), historique });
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
      const numeros = (await CfCommande.findAll({ where: { serviceId: service.id }, attributes: ['numero'] })).map((c) => c.numero);
      champs.numero = prochainNumero(numeros, new Date().getFullYear());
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
