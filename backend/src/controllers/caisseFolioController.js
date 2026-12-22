// backend/src/controllers/caisseFolioController.js
// Finances › Folio de caisse (15/12/2026) : le folio du jour de la caissière.
// Recettes par rubrique lues dans Sage Gescom (CAI1 + OM), recettes manuelles et
// dépenses (ou pièces de caisse de la GED), payements OM, versement net ; envoyé
// au DG pour signature ; une fois signé, il alimente le brouillard de la comptable
// (brouillardCaisseController.synchroniserFolios).
import fs from 'fs/promises';
import path from 'path';
import { Op } from 'sequelize';
import { CaisseFolio, CaisseFolioLigne, Document, AuditLog, Workflow } from '../models/index.js';
import { getUserPosteCodes } from '../utils/posteResolver.js';
import { createWorkflowForDocument } from '../utils/workflowEngine.js';
import { classerReglements, reglementsSageDuJour, calculerFolio, rubriquesEnAttente, resumeReglements, instantLocal, heureLocale } from '../utils/caisseFolio.js';
import { buildFolioPdf, folioTitre } from '../utils/caisseFolioPdf.js';
import { buildRelevePdf, releveTitre, rubriquesReleve } from '../utils/caisseRelevePdf.js';
import { parseMontant, nbJours, isoJour } from '../utils/brouillardCaisse.js';
import { withSage, pieceCaisse, piecesCaisseDuJour, circuit, BROUILLARD_POSTE } from './brouillardCaisseController.js';

export const FOLIO_POSTE = 'caisse_folio';
export const FOLIO_CATEGORY = 'Folio de caisse';
const SAGE_FRAICHEUR_MS = 5 * 60 * 1000;

const fullName = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || u.username;
const clean = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, n) : null; };
const httpError = (status, message) => Object.assign(new Error(message), { status });
const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const today = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10); // Douala
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fmtDate = (iso) => iso.split('-').reverse().join('/');

/** Caissière (poste « Folio de caisse ») : prépare et envoie ; comptable (poste « Brouillard de caisse ») : consulte. */
export async function droitsFolio(user) {
  if (!user) return { lire: false, ecrire: false, supprimer: false };
  const postes = await getUserPosteCodes(user.id);
  // caissiere : titulaire du poste « Folio de caisse » ; c'est son nom qui figure sur le folio
  const caissiere = postes.includes(FOLIO_POSTE);
  if (user.role === 'superadmin') return { lire: true, ecrire: true, supprimer: true, caissiere };
  return { lire: caissiere || postes.includes(BROUILLARD_POSTE), ecrire: caissiere, supprimer: false, caissiere };
}

const guard = (fn, { write = false } = {}) => async (req, res) => {
  try {
    const droits = await droitsFolio(req.user);
    if (!droits.lire) return res.status(403).json({ success: false, message: 'Réservé aux titulaires des postes « Folio de caisse » et « Brouillard de caisse ».' });
    if (write && !droits.ecrire) return res.status(403).json({ success: false, message: 'Seule la caissière (poste « Folio de caisse ») prépare le folio.' });
    req.droitsFolio = droits;
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Folio de caisse :', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Erreur serveur.' });
  }
};

const audit = (req, action, folioId, details) => AuditLog.create({
  userId: req.user.id, userEmail: req.user.email, userName: fullName(req.user), action, resource: 'caisse_folio',
  resourceId: folioId, details, tenantId: req.tenantId,
}).catch(() => {});

const ligneJson = (l) => ({ id: l.id, type: l.type, libelle: l.libelle, piece: l.piece, montant: Number(l.montant), documentId: l.documentId, ordre: l.ordre, saisiParNom: l.saisiParNom });
const lignesDu = (tenantId, folioId) => CaisseFolioLigne.findAll({ where: { tenantId, folioId }, order: [['ordre', 'ASC'], ['createdAt', 'ASC']] });

async function chargerFolio(req, id) {
  if (!UUID.test(String(id || ''))) throw httpError(404, 'Folio introuvable.');
  const f = await CaisseFolio.findOne({ where: { id, tenantId: req.tenantId } });
  if (!f) throw httpError(404, 'Folio introuvable.');
  await marquerCaissiere(req, f);
  return f;
}

/**
 * Le nom de la caissière sur le folio et le relevé est celui de la titulaire du poste
 * « Folio de caisse » qui travaille dessus (ouverture, lignes, relecture de Sage) ;
 * à l'envoi, c'est celui de la personne qui envoie au DG. Un administrateur qui
 * consulte ou dépanne ne remplace pas ce nom.
 */
async function marquerCaissiere(req, f) {
  const nom = fullName(req.user);
  if (req.droitsFolio?.caissiere && f.statut === 'ouvert' && nom && f.caissierNom !== nom) await f.update({ caissierNom: nom });
}

const etatDoc = (d) => (d.status === 'approved' ? 'signe' : d.status === 'rejected' ? 'refuse' : 'en_signature');

/**
 * État du folio : celui de son document, et du relevé de caisse envoyé avec lui.
 * Le folio n'est « signé » que lorsque les deux le sont ; un refus de l'un ou de
 * l'autre le rend « refusé » (la caissière le rouvre et renvoie les deux).
 */
async function etatDe(tenantId, f) {
  if (f.statut !== 'envoye' || !f.documentId) return { etat: 'ouvert', document: null, releve: null };
  const d = await Document.findOne({ where: { id: f.documentId, tenantId }, attributes: ['id', 'title', 'status'] });
  if (!d) return { etat: 'ouvert', document: null, releve: null };
  const r = f.releveDocumentId ? await Document.findOne({ where: { id: f.releveDocumentId, tenantId }, attributes: ['id', 'title', 'status'] }) : null;
  const etats = [etatDoc(d), ...(r ? [etatDoc(r)] : [])];
  const etat = etats.includes('refuse') ? 'refuse' : etats.every((e) => e === 'signe') ? 'signe' : 'en_signature';
  return {
    etat,
    document: { id: d.id, title: d.title, status: d.status, etat: etatDoc(d) },
    releve: r ? { id: r.id, title: r.title, status: r.status, etat: etatDoc(r) } : null,
  };
}

async function folioJson(req, f, extra = {}) {
  const lignes = (await lignesDu(req.tenantId, f.id)).map(ligneJson);
  const calc = calculerFolio(f, lignes);
  const { etat, document, releve } = await etatDe(req.tenantId, f);
  return {
    success: true, existe: true, droits: req.droitsFolio, date: f.date,
    folio: {
      id: f.id, date: f.date, statut: f.statut, etat, caissierNom: f.caissierNom, sageLuAt: f.sageLuAt,
      omCaution: Number(f.omCaution), omClients: Number(f.omClients), omManuel: f.omManuel, omSage: f.omSage,
      versements: f.versements || [], envoyeAt: f.envoyeAt, envoyeParNom: f.envoyeParNom,
      arretAt: f.arretAt, sageApresArret: f.sageApresArret,
    },
    ...calc, releve: rubriquesReleve(calc), releveDocument: releve, enAttente: rubriquesEnAttente(f.rubriques), document, ...extra,
  };
}

/**
 * Relit les rubriques du jour dans Sage ; les OM suivent Sage tant qu'ils n'ont pas été saisis à la main.
 * Caisse arrêtée (arretAt) : seuls les règlements saisis avant l'arrêt comptent ; ceux d'après
 * (pharmacie de nuit) sont notés dans sageApresArret.apres, ils seront redatés au lendemain dans Sage.
 * sageApresArret.veille : règlements saisis après l'arrêt du folio précédent et toujours datés de
 * ce jour-là dans Sage (pas encore redatés : ils manqueraient aux deux folios).
 */
async function lireSage(tenantId, f) {
  const precedent = await CaisseFolio.findOne({
    where: { tenantId, date: { [Op.lt]: f.date, [Op.gte]: decalerJour(f.date, -4) }, arretAt: { [Op.ne]: null } },
    order: [['date', 'DESC']],
  });
  const r = await withSage(tenantId, async (pool, opts) => {
    const jour = await reglementsSageDuJour(pool, f.date, { journal: opts.journal, journalOm: opts.journalOm, arret: f.arretAt });
    const veille = precedent
      ? (await reglementsSageDuJour(pool, precedent.date, { journal: opts.journal, journalOm: opts.journalOm, arret: precedent.arretAt })).apres
      : [];
    return { jour, veille, opts };
  });
  const c = classerReglements(r.jour.reglements, { journalOm: r.opts.journalOm });
  const sageApresArret = {
    arret: f.arretAt ? heureLocale(f.arretAt) : null,
    apres: resumeReglements(r.jour.apres, { journalOm: r.opts.journalOm }),
    veille: precedent ? { date: precedent.date, ...resumeReglements(r.veille, { journalOm: r.opts.journalOm }) } : null,
  };
  const patch = { rubriques: c.rubriques, omSage: c.om, sageLuAt: new Date(), sageApresArret };
  if (!f.omManuel) Object.assign(patch, { omCaution: c.om.caution, omClients: c.om.clients });
  await f.update(patch);
  return { total: c.total, reglements: r.jour.reglements.length, autres: c.autres, apresArret: sageApresArret.apres.n };
}

const decalerJour = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const exigerOuvert = (f) => { if (f.statut !== 'ouvert') throw httpError(409, 'Ce folio est envoyé au DG : il ne peut plus être modifié.'); };

// GET /api/caisse-folio?date=AAAA-MM-JJ&sage=1 — le folio du jour (créé à la 1re ouverture par la caissière)
export const getFolio = guard(async (req, res) => {
  const date = isoDate(req.query.date) ? req.query.date : today();
  if (date > today()) throw httpError(400, 'Ce jour n’est pas encore arrivé.');
  let f = await CaisseFolio.findOne({ where: { tenantId: req.tenantId, date } });
  if (!f) {
    if (!req.droitsFolio.ecrire) return res.json({ success: true, existe: false, droits: req.droitsFolio, date });
    f = await CaisseFolio.create({ tenantId: req.tenantId, date, caissierNom: req.droitsFolio.caissiere ? fullName(req.user) : null });
    audit(req, 'FOLIO_CREATION', f.id, { date });
  }
  await marquerCaissiere(req, f);
  let sage = null;
  const force = req.query.sage === '1';
  if (f.statut === 'ouvert' && req.droitsFolio.ecrire && (force || !f.sageLuAt || Date.now() - new Date(f.sageLuAt).getTime() > SAGE_FRAICHEUR_MS)) {
    try { sage = { ok: true, ...(await lireSage(req.tenantId, f)) }; } catch (err) { sage = { ok: false, message: err.message || 'Sage injoignable.' }; }
  }
  res.json(await folioJson(req, f, { sage }));
});

// GET /api/caisse-folio/mois?annee=&mois= — état des folios du mois (pour le calendrier)
export const moisFolios = guard(async (req, res) => {
  const t = today();
  const annee = Number(req.query.annee) || Number(t.slice(0, 4));
  const mois = Number(req.query.mois) || Number(t.slice(5, 7));
  if (!Number.isInteger(annee) || annee < 2000 || annee > 2100 || !Number.isInteger(mois) || mois < 1 || mois > 12) throw httpError(400, 'Mois invalide.');
  const folios = await CaisseFolio.findAll({ where: { tenantId: req.tenantId, date: { [Op.between]: [isoJour(annee, mois, 1), isoJour(annee, mois, nbJours(annee, mois))] } } });
  const jours = {};
  for (const f of folios) {
    const lignes = (await lignesDu(req.tenantId, f.id)).map(ligneJson);
    const { totaux } = calculerFolio(f, lignes);
    jours[f.date] = { id: f.id, etat: (await etatDe(req.tenantId, f)).etat, versementNet: totaux.versementNet, recettes: totaux.recettes, depenses: totaux.depenses };
  }
  res.json({ success: true, annee, mois, aujourdhui: t, jours });
});

// POST /api/caisse-folio/:id/sage — relire Sage
export const actualiserSage = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  exigerOuvert(f);
  let sage;
  try { sage = { ok: true, ...(await lireSage(req.tenantId, f)) }; } catch (err) { throw httpError(502, err.message || 'Sage injoignable.'); }
  res.json(await folioJson(req, f, { sage }));
}, { write: true });

// PUT /api/caisse-folio/:id { omCaution?, omClients?, omSage?: true (reprendre Sage), versements?: [{ libelle, montant }], caissierNom? }
export const majFolio = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  exigerOuvert(f);
  const b = req.body || {};
  const patch = {};
  if (b.omSage === true) {
    Object.assign(patch, { omManuel: false, omCaution: f.omSage?.caution || 0, omClients: f.omSage?.clients || 0 });
  } else {
    for (const k of ['omCaution', 'omClients']) {
      if (b[k] === undefined) continue;
      const v = parseMontant(b[k] === '' ? 0 : b[k], { allowZero: true });
      if (v == null) throw httpError(400, 'Montant OM invalide (nombre entier de FCFA).');
      patch[k] = v;
      patch.omManuel = true;
    }
  }
  if (b.versements !== undefined) {
    if (!Array.isArray(b.versements) || b.versements.length > 20) throw httpError(400, 'Versements invalides.');
    patch.versements = b.versements.map((v) => {
      const libelle = clean(v?.libelle, 120);
      const montant = parseMontant(v?.montant);
      if (!libelle) throw httpError(400, 'Indiquez le libellé du versement (ex. Versement pharmacie au DG).');
      if (montant == null) throw httpError(400, 'Montant du versement invalide (nombre entier de FCFA).');
      return { libelle, montant };
    });
  }
  if (b.caissierNom !== undefined) patch.caissierNom = clean(b.caissierNom, 150);
  await f.update(patch);
  audit(req, 'FOLIO_MODIFICATION', f.id, patch);
  res.json(await folioJson(req, f));
}, { write: true });

async function valeursLigne(req, body, ligne = null) {
  const type = body.type ?? ligne?.type;
  if (!['recette', 'depense'].includes(type)) throw httpError(400, 'Type invalide (recette ou dépense).');
  const v = { type };
  let pc = null;
  if (body.documentId !== undefined && body.documentId !== (ligne?.documentId || null)) {
    if (body.documentId) { pc = await pieceCaisse(req, body.documentId); v.documentId = body.documentId; } else v.documentId = null;
  }
  const libelle = clean(body.libelle ?? ligne?.libelle ?? pc?.libelle, 200);
  if (!libelle) throw httpError(400, 'Indiquez le libellé (ex. NOM (mission)).');
  const montant = parseMontant(body.montant ?? ligne?.montant ?? pc?.montant);
  if (montant == null) throw httpError(400, 'Montant invalide (nombre entier de FCFA, plus grand que 0).');
  Object.assign(v, { libelle, montant, piece: clean(body.piece !== undefined ? body.piece : (ligne?.piece ?? pc?.numero), 40) });
  return v;
}

// POST /api/caisse-folio/:id/lignes { type, libelle, piece, montant, documentId? }
export const ajouterLigne = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  exigerOuvert(f);
  const v = await valeursLigne(req, req.body || {});
  const ordre = (await CaisseFolioLigne.max('ordre', { where: { tenantId: req.tenantId, folioId: f.id } })) || 0;
  const l = await CaisseFolioLigne.create({ ...v, tenantId: req.tenantId, folioId: f.id, ordre: ordre + 1, saisiParNom: fullName(req.user) });
  audit(req, 'FOLIO_LIGNE', f.id, { ajout: ligneJson(l) });
  res.status(201).json(await folioJson(req, f));
}, { write: true });

async function chargerLigne(req) {
  if (!UUID.test(String(req.params.ligneId || ''))) throw httpError(404, 'Ligne introuvable.');
  const l = await CaisseFolioLigne.findOne({ where: { id: req.params.ligneId, tenantId: req.tenantId } });
  if (!l) throw httpError(404, 'Ligne introuvable.');
  const f = await chargerFolio(req, l.folioId);
  exigerOuvert(f);
  return { l, f };
}

// PUT /api/caisse-folio/lignes/:ligneId
export const modifierLigne = guard(async (req, res) => {
  const { l, f } = await chargerLigne(req);
  const avant = ligneJson(l);
  await l.update(await valeursLigne(req, req.body || {}, l));
  audit(req, 'FOLIO_LIGNE', f.id, { modification: { avant, apres: ligneJson(l) } });
  res.json(await folioJson(req, f));
}, { write: true });

// DELETE /api/caisse-folio/lignes/:ligneId
export const supprimerLigne = guard(async (req, res) => {
  const { l, f } = await chargerLigne(req);
  const avant = ligneJson(l);
  await l.destroy();
  audit(req, 'FOLIO_LIGNE', f.id, { suppression: avant });
  res.json(await folioJson(req, f));
}, { write: true });

// GET /api/caisse-folio/:id/pieces-caisse — PC de la GED du jour (et des 7 jours avant)
export const piecesCaisse = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  res.json({ success: true, folioId: f.id, ...(await piecesCaisseDuJour(req, f.date)) });
});

const arretTexte = (f) => (f.arretAt ? heureLocale(f.arretAt).slice(11, 16).replace(':', ' h ') : null);
const pdfDuFolio = async (req, f) => buildFolioPdf({ date: f.date, caissierNom: f.caissierNom, statut: f.statut, arret: arretTexte(f) }, calculerFolio(f, (await lignesDu(req.tenantId, f.id)).map(ligneJson)));
const pdfDuReleve = async (req, f) => buildRelevePdf({ date: f.date, caissierNom: f.caissierNom, statut: f.statut, arret: arretTexte(f) }, rubriquesReleve(calculerFolio(f, (await lignesDu(req.tenantId, f.id)).map(ligneJson))));

/** Le PDF enregistré (document envoyé au DG, signé ou non), s'il existe. */
async function pdfEnregistre(req, documentId) {
  if (!documentId) return null;
  const d = await Document.findOne({ where: { id: documentId, tenantId: req.tenantId }, attributes: ['filePath'] });
  return d?.filePath ? fs.readFile(path.resolve(process.cwd(), d.filePath)).catch(() => null) : null;
}

/** Arrête le circuit d'un document du folio (folio ou relevé) encore en signature. */
async function arreterDocument(req, documentId, marque) {
  const doc = documentId ? await Document.findOne({ where: { id: documentId, tenantId: req.tenantId } }) : null;
  if (doc && !['approved', 'rejected'].includes(doc.status)) {
    await doc.update({ status: 'rejected', metadata: { ...(doc.metadata || {}), [marque]: true } });
    await Workflow.update({ status: 'rejected' }, { where: { documentId: doc.id, status: { [Op.in]: ['pending', 'queued'] } } });
  }
  return doc;
}

// GET /api/caisse-folio/:id/pdf — aperçu, ou le document signé s'il existe
export const getPdf = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  let buffer = f.statut === 'envoye' ? await pdfEnregistre(req, f.documentId) : null;
  if (!buffer) buffer = (await pdfDuFolio(req, f)).buffer;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="folio-caisse-${f.date}.pdf"`);
  res.send(buffer);
});

// GET /api/caisse-folio/:id/releve/pdf — relevé de caisse : aperçu, ou le document signé s'il existe
export const getRelevePdf = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  let buffer = f.statut === 'envoye' ? await pdfEnregistre(req, f.releveDocumentId) : null;
  if (!buffer) buffer = (await pdfDuReleve(req, f)).buffer;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="releve-caisse-${f.date}.pdf"`);
  res.send(buffer);
});

// GET /api/caisse-folio/circuit — le DG (choix si plusieurs titulaires)
export const getCircuit = guard(async (req, res) => {
  res.json({ success: true, ...(await circuit()) });
}, { write: true });

// POST /api/caisse-folio/:id/soumettre { selections: { dg? } }
export const soumettre = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  exigerOuvert(f);
  const c = await circuit(req.body?.selections || {});
  if (c.error) throw httpError(400, c.error);
  const missing = c.steps.find((s) => s.needsSelection);
  if (missing) return res.status(400).json({ success: false, message: `Choisissez le titulaire pour « ${missing.label} ».`, circuit: c });

  // Heure d'arrêt de la caisse (HH:MM, heure locale, le jour du folio) : obligatoire.
  const hhmm = String(req.body?.arret || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) throw httpError(400, 'Indiquez l’heure d’arrêt de la caisse (HH:MM).');
  const arretAt = instantLocal(f.date, hhmm);
  if (arretAt.getTime() > Date.now() + 60_000) throw httpError(400, 'L’heure d’arrêt de la caisse ne peut pas être dans le futur.');
  await f.update({ arretAt });

  // Dernière lecture de Sage avant d'arrêter le folio : seuls les règlements saisis avant l'arrêt comptent.
  try { await lireSage(req.tenantId, f); } catch (err) {
    throw httpError(502, `Sage injoignable : le folio ne peut pas être arrêté à ${hhmm} sans relire Sage (${err.message || 'erreur'}). Réessayez.`);
  }
  const attente = rubriquesEnAttente(f.rubriques);
  if (attente.length) {
    throw httpError(409, `${attente.join(' et ')} : montant d’attente de 1 FCFA dans Sage, le total du jour n’est pas encore saisi. Faites-le saisir dans Sage, puis « Relire Sage » avant d’envoyer au DG.`);
  }
  // Le folio et le relevé portent le nom de la personne qui les envoie au DG
  await f.update({ statut: 'envoye', envoyeAt: new Date(), envoyeParNom: fullName(req.user), caissierNom: fullName(req.user) });
  const calc = calculerFolio(f, (await lignesDu(req.tenantId, f.id)).map(ligneJson));
  const { totaux } = calc;
  const releve = rubriquesReleve(calc);
  const valideurs = c.steps.map((s) => s.chosenId);

  // Deux documents partent ensemble chez le DG : le folio et le relevé de caisse.
  // Si l'un des deux ne peut pas être créé, rien n'est envoyé.
  const crees = [];
  const annuler = async () => {
    for (const { document, fileName } of crees) {
      await Workflow.destroy({ where: { documentId: document.id } }).catch(() => {});
      await document.destroy({ force: true }).catch(() => {});
      await fs.unlink(path.resolve(process.cwd(), 'uploads', fileName)).catch(() => {});
    }
    await f.update({ statut: 'ouvert', envoyeAt: null, envoyeParNom: null, documentId: null, releveDocumentId: null });
  };
  const creer = async (prefixe, title, pdf, metadata) => {
    const fileName = `${prefixe}-${f.date}-${Date.now()}.pdf`;
    await fs.writeFile(path.resolve(process.cwd(), 'uploads', fileName), pdf.buffer);
    const document = await Document.create({
      title, fileName, originalName: fileName, filePath: `uploads/${fileName}`, fileSize: pdf.buffer.length, fileType: 'application/pdf',
      userId: req.user.id, category: FOLIO_CATEGORY, status: 'pending_validation',
      metadata: {
        ...metadata, folioId: f.id, date: f.date,
        signatureZones: pdf.signatureZones, signaturePage: pdf.signaturePage, zonesParEtape: true,
        envoyePar: fullName(req.user),
      },
      tenantId: req.tenantId,
    });
    crees.push({ document, fileName });
    await createWorkflowForDocument(document, valideurs, req.tenantId);
    return document;
  };
  let document, releveDoc;
  try {
    document = await creer('folio-caisse', folioTitre(f.date), await pdfDuFolio(req, f), {
      sourceType: 'caisse_folio', totalRecettes: totaux.recettes, totalDepenses: totaux.depenses, versementNet: totaux.versementNet,
    });
    releveDoc = await creer('releve-caisse', releveTitre(f.date), await pdfDuReleve(req, f), {
      sourceType: 'caisse_releve', totalReleve: releve.total,
    });
  } catch (err) {
    await annuler();
    if (err.status) throw err;
    console.error('Folio de caisse (envoi) :', err);
    throw httpError(400, err.message || 'Envoi impossible.');
  }
  await f.update({ documentId: document.id, releveDocumentId: releveDoc.id });
  await AuditLog.log(req, 'UPLOAD', 'document', document.id, { title: document.title, folioCaisse: true, folioId: f.id });
  await AuditLog.log(req, 'UPLOAD', 'document', releveDoc.id, { title: releveDoc.title, releveCaisse: true, folioId: f.id });
  audit(req, 'FOLIO_SIGNATURE', f.id, { documentId: document.id, releveDocumentId: releveDoc.id, ...totaux, totalReleve: releve.total });
  res.status(201).json(await folioJson(req, f, {
    message: `Folio et relevé de caisse du ${fmtDate(f.date)} envoyés au DG : ${c.steps.map((s) => s.holders.find((h) => h.id === s.chosenId)?.name).join(' → ')}.`,
  }));
}, { write: true });

// POST /api/caisse-folio/:id/rouvrir — folio refusé par le DG (ou arrêté par un administrateur)
export const rouvrir = guard(async (req, res) => {
  const f = await chargerFolio(req, req.params.id);
  if (f.statut !== 'envoye') throw httpError(400, 'Ce folio est déjà ouvert.');
  const { etat } = await etatDe(req.tenantId, f);
  if (etat === 'signe') throw httpError(409, 'Ce folio et son relevé sont signés par le DG : ils ne peuvent plus être rouverts.');
  // Refus du DG (folio ou relevé) : la caissière rouvre ; sinon l'envoi est encore en signature : administrateur seulement
  if (etat !== 'refuse' && !['admin', 'superadmin'].includes(req.user.role)) {
    throw httpError(403, 'Le folio est en cours de signature : seul un administrateur peut l’arrêter pour le rouvrir.');
  }
  // Le folio et le relevé repartent ensemble : on arrête celui des deux qui serait encore en signature (ou déjà signé)
  const docs = [];
  for (const id of [f.documentId, f.releveDocumentId]) {
    const doc = id ? await Document.findOne({ where: { id, tenantId: req.tenantId } }) : null;
    if (!doc) continue;
    if (doc.status !== 'rejected') {
      await doc.update({ status: 'rejected', metadata: { ...(doc.metadata || {}), folioRouvert: true } });
      await Workflow.update({ status: 'rejected' }, { where: { documentId: doc.id, status: { [Op.in]: ['pending', 'queued'] } } });
    }
    docs.push(doc.id);
  }
  await f.update({ statut: 'ouvert', documentId: null, releveDocumentId: null, envoyeAt: null, envoyeParNom: null });
  audit(req, 'FOLIO_REOUVERTURE', f.id, { documents: docs });
  res.json(await folioJson(req, f));
}, { write: true });

// DELETE /api/caisse-folio/:id — superadmin seulement (circuit en cours arrêté ; le document reste dans la GED)
export const supprimerFolio = guard(async (req, res) => {
  if (!req.droitsFolio.supprimer) throw httpError(403, 'Seul le superadmin peut supprimer un folio de caisse.');
  const f = await chargerFolio(req, req.params.id);
  const doc = await arreterDocument(req, f.documentId, 'folioSupprime');
  const rel = await arreterDocument(req, f.releveDocumentId, 'folioSupprime');
  const n = await CaisseFolioLigne.destroy({ where: { tenantId: req.tenantId, folioId: f.id } });
  const info = { date: f.date, statut: f.statut, lignes: n, documentId: doc?.id || null, releveDocumentId: rel?.id || null };
  await f.destroy();
  audit(req, 'FOLIO_SUPPRESSION', f.id, info);
  res.json({ success: true, message: `Folio du ${fmtDate(info.date)} supprimé.` });
});
