// backend/src/controllers/caissePermanenceController.js
// Finances › Caisse pharmacie › onglet « Caisse de permanence » (11/11/2026) :
// remplace le classeur « CAISSE HSJM.xlsx ». Une séance par service (jour
// 7 h-16 h 30, nuit 16 h 30-7 h) : ouverture avec passation (montant reçu
// compté), mouvements (cautions, autres recettes, sorties ; espèces ou Orange
// Money), clôture avec comptage des espèces et écart.
// Lecture : accès Caisse pharmacie ; saisie : personnel du service Pharmacie,
// poste « Caisse pharmacie », superadmin. Suppression d'une séance : administrateurs.
// 12/11/2026 : une séance clôturée part en signature (PDF) Caissière pharmacie → Caissière.
// 13/11/2026 : séance envoyée en signature = espèces versées (la suivante démarre à 0) ;
// en semaine, la précédente doit être envoyée avant d'ouvrir ; le week-end les espèces
// peuvent se cumuler ; la caisse peut aussi être arrêtée avec la DG (circuit → DG).
// 07/12/2026 : la DG peut laisser une partie des espèces en caisse (remboursements) :
// ce reste devient le solde d'ouverture de la séance suivante (resteDg).
// 07/12/2026 (suite) : même chose à l'envoi vers la Caissière. Le week-end, la séance est
// souvent signée alors que l'argent reste à la pharmacie : par défaut, tout reste en caisse.
// 21/12/2026 : la caisse appartient au service Pharmacie, pas à celle qui l'a ouverte :
// tout le personnel autorisé peut saisir, clôturer et envoyer la séance ouverte, et le
// PDF envoyé en signature est visible par tout le service (visibilité « service »).
// 26/12/2026 : les jours fériés cumulent comme un dimanche ; les autres jours de fête,
// la pharmacie peut « garder en caisse » une séance clôturée (motif) au lieu de l'envoyer.
import fs from 'fs/promises';
import path from 'path';
import { Op } from 'sequelize';
import { CaisseSeance, CaisseMouvement, AuditLog, Document, User, Workflow } from '../models/index.js';
import { isPharmacieStaff, pharmacieVisibility } from '../utils/pieceDeCaisseChain.js';
import { getUserPosteCodes, getPosteHoldersForAssignment } from '../utils/posteResolver.js';
import { createCircuitSignedBySender } from '../utils/autoSignFirstStep.js';
import { buildCaissePermanencePdf, permanenceSignatureLabels, seanceTitre } from '../utils/caissePermanencePdf.js';
import { canAccessCaissePharmacie, CAISSE_CATEGORY, CAISSE_POSTE } from './caissePharmacieController.js';
import {
  TYPES, MODES, LIBELLES, periodeAt, cumulAutorise, cumulAutomatique, ferieDeFin, seanceKey, nextSeance, seancesSautees,
  totauxSeance, soldesCourants, totalBilletage, parseMontant,
} from '../utils/caissePermanence.js';

const fullName = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || u.username;
const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const clean = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, n) : null; };
const httpError = (status, message) => Object.assign(new Error(message), { status });

export async function canWritePermanence(user) {
  if (!user) return false;
  if (user.role === 'superadmin') return true;
  if ((await getUserPosteCodes(user.id)).includes(CAISSE_POSTE)) return true;
  return isPharmacieStaff(user.id);
}

/** Supprimer une séance (séances de test, erreurs) : administrateurs et superadmin. */
export const canDeleteSeance = (user) => ['admin', 'superadmin'].includes(user?.role);

const guard = (fn, { write = false } = {}) => async (req, res) => {
  try {
    if (!(await canAccessCaissePharmacie(req.user, req.tenantId))) {
      return res.status(403).json({ success: false, message: 'Réservé au personnel de la pharmacie, aux caissières et à la comptabilité.' });
    }
    if (write && !(await canWritePermanence(req.user))) {
      return res.status(403).json({ success: false, message: 'Seul le personnel de la pharmacie peut tenir la caisse de permanence.' });
    }
    await fn(req, res);
  } catch (err) {
    if (!err.status) console.error('Caisse de permanence :', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Erreur serveur.' });
  }
};

const audit = (req, action, details) => AuditLog.create({
  userId: req.user.id, userEmail: req.user.email, userName: fullName(req.user), action, resource: 'caisse_permanence',
  resourceId: details.seanceId, details, tenantId: req.tenantId,
}).catch(() => {});

function mouvementJson(m, solde) {
  return {
    id: m.id, type: m.type, mode: m.mode, libelle: m.libelle, patientNom: m.patientNom, montant: Number(m.montant),
    heure: m.createdAt, saisiParNom: m.saisiParNom, annule: m.annule, motifAnnulation: m.motifAnnulation,
    annuleParNom: m.annuleParNom, annuleAt: m.annuleAt, solde,
  };
}

function seanceJson(s, mouvements = null) {
  const out = {
    id: s.id, date: s.date, periode: s.periode, statut: s.statut, caissiereId: s.caissiereId, caissiereNom: s.caissiereNom,
    soldeOuverture: Number(s.soldeOuverture), resteDg: Number(s.resteDg) || 0, montantRecu: s.montantRecu == null ? null : Number(s.montantRecu),
    ecartReception: s.ecartReception == null ? null : Number(s.ecartReception), noteOuverture: s.noteOuverture,
    especesComptees: s.especesComptees == null ? null : Number(s.especesComptees), billetage: s.billetage,
    soldeTheorique: s.soldeTheorique == null ? null : Number(s.soldeTheorique),
    ecartCloture: s.ecartCloture == null ? null : Number(s.ecartCloture), noteCloture: s.noteCloture,
    ouverteAt: s.createdAt, clotureeAt: s.clotureeAt,
    gardeEnCaisse: !!s.gardeEnCaisse, motifGarde: s.motifGarde || null, ferie: ferieDeFin(s),
  };
  if (mouvements) {
    const ordered = [...mouvements].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const soldes = soldesCourants(s.soldeOuverture, ordered);
    out.mouvements = ordered.map((m, i) => mouvementJson(m, soldes[i]));
    out.totaux = totauxSeance(s.soldeOuverture, ordered);
  }
  return out;
}

const lastSeance = (tenantId, where = {}) => CaisseSeance.findOne({
  where: { tenantId, ...where }, order: [['date', 'DESC'], ['periode', 'DESC']], // « nuit » > « jour »
});

async function loadSeance(req, id) {
  const s = await CaisseSeance.findOne({ where: { id, tenantId: req.tenantId }, include: [{ model: CaisseMouvement, as: 'mouvements' }] });
  if (!s) throw httpError(404, 'Séance introuvable.');
  return s;
}

// Toute personne qui peut tenir la caisse de permanence (service Pharmacie, poste, superadmin)
// travaille sur la séance ouverte, quelle que soit la caissière qui l'a ouverte.
const canEditSeance = (req) => canWritePermanence(req.user);

// Document de signature d'une séance (le plus récent non refusé)
const seanceDocument = (tenantId, seanceId) => Document.findOne({
  where: { tenantId, category: CAISSE_CATEGORY, metadata: { sourceType: 'caisse_permanence', seanceId }, status: { [Op.ne]: 'rejected' } },
  attributes: ['id', 'title', 'status', 'metadata', 'createdAt'], order: [['createdAt', 'DESC']],
});

const DESTINATAIRES = {
  caissier: { label: 'Caissière', error: 'Aucune caissière active (rôle « caissier »).' },
  dg: { label: 'Directeur Général', error: 'Aucun titulaire actif du poste « DG ».' },
};

/**
 * Circuit : la personne de la pharmacie qui envoie la séance (21/12/2026 : c'est elle
 * qui signe, aussitôt, puisque la caisse est celle du service), puis la personne
 * qui reçoit les espèces : la Caissière (par défaut) ou la DG (caisse arrêtée avec
 * la DG, surtout le week-end). Choix du titulaire si plusieurs.
 */
async function resolveCircuit(seance, sender, selections = {}) {
  const destinataire = selections.destinataire === 'dg' ? 'dg' : 'caissier';
  const first = sender;
  const steps = [{ key: 'pharmacie', label: 'Caissière pharmacie', holders: [{ id: first.id, name: fullName(first) }], chosenId: first.id, needsSelection: false }];
  const users = destinataire === 'dg'
    ? await getPosteHoldersForAssignment('dg')
    : await User.findAll({ where: { role: 'caissier', isActive: true, isAbsent: false }, attributes: ['id', 'firstName', 'lastName', 'email'] });
  const holders = users.filter((u) => u.id !== first.id).map((u) => ({ id: u.id, name: fullName(u) }));
  const { label, error } = DESTINATAIRES[destinataire];
  if (!holders.length) return { destinataire, error };
  const chosenId = holders.length === 1 ? holders[0].id : (holders.some((h) => h.id === selections[destinataire]) ? selections[destinataire] : null);
  steps.push({ key: destinataire, label, holders, chosenId, needsSelection: !chosenId });
  return { destinataire, steps };
}

/**
 * Solde que la séance suivante doit recevoir (13/11/2026). Une séance clôturée
 * et envoyée en signature (document non refusé) a vu ses espèces versées à la
 * Caissière : la suivante démarre à 0, même si les signatures ne sont pas finies.
 * Sinon, les espèces comptées passent de main en main.
 * 07/12/2026 : caisse arrêtée avec la DG qui laisse un reste en caisse → la suivante
 * démarre avec ce reste (resteDg), reporté pendant le cumul du week-end.
 */
async function passation(tenantId, derniere) {
  if (!derniere) return { solde: null, versee: false, resteDg: 0 };
  const doc = derniere.statut === 'cloturee' ? await seanceDocument(tenantId, derniere.id) : null;
  const especes = Number(derniere.especesComptees) || 0;
  if (doc) {
    const reste = Number(doc.metadata?.resteEnCaisse) || 0;
    return {
      solde: reste, versee: true,
      // « dont … laissés par la DG » : seulement pour un reste de la DG (ou déjà venu d'elle)
      resteDg: doc.metadata?.versementA === 'dg' ? reste : Math.min(Number(derniere.resteDg) || 0, reste),
      versementA: doc.metadata?.versementA || 'caissier', especesVersees: especes - reste,
    };
  }
  return { solde: especes, versee: false, resteDg: Math.min(Number(derniere.resteDg) || 0, especes) };
}

async function signatureInfo(req, s) {
  if (s.statut !== 'cloturee') return { document: null, circuit: null, circuitDg: null, canSubmit: false, cumulee: false, canGarder: false };
  const document = await seanceDocument(req.tenantId, s.id);
  // Espèces déjà reprises par la séance suivante (cumul du week-end) : rien à verser
  const cumulee = !document && !!(await CaisseSeance.findOne({ where: { tenantId: req.tenantId, precedenteId: s.id }, attributes: ['id'] }));
  const canSubmit = !document && !cumulee && (await canEditSeance(req));
  return {
    document, cumulee, canSubmit,
    // Jour de fête en semaine : garder les espèces à la pharmacie (pas de cumul automatique)
    cumulAuto: cumulAutomatique(s),
    canGarder: canSubmit && !cumulAutomatique(s),
    // Montant proposé « laissé en caisse » : le week-end, l'argent reste à la pharmacie jusqu'au lundi
    resteParDefaut: canSubmit && cumulAutorise(s) ? Number(s.especesComptees) || 0 : 0,
    circuit: canSubmit ? await resolveCircuit(s, req.user) : null,
    circuitDg: canSubmit ? await resolveCircuit(s, req.user, { destinataire: 'dg' }) : null,
  };
}

/** En semaine, la séance précédente doit être envoyée en signature avant d'ouvrir la suivante. */
const aTransmettre = (derniere, pass) => !!derniere && !pass.versee && !cumulAutorise(derniere);

// GET /api/caisse-pharmacie/permanence — séance ouverte, ou ce qu'il faut pour en ouvrir une
export const getEtat = guard(async (req, res) => {
  const canWrite = await canWritePermanence(req.user);
  const ouverte = await CaisseSeance.findOne({ where: { tenantId: req.tenantId, statut: 'ouverte' }, include: [{ model: CaisseMouvement, as: 'mouvements' }] });
  const derniere = await lastSeance(req.tenantId, { statut: 'cloturee' });
  const courante = periodeAt();
  let proposition = null;
  if (!ouverte) {
    const suite = derniere ? nextSeance(derniere) : courante;
    // On propose la séance en cours si elle est après la dernière, sinon la suivante
    const choix = derniere && seanceKey(courante) <= seanceKey(derniere) ? suite : courante;
    const pass = await passation(req.tenantId, derniere);
    proposition = {
      ...choix,
      premiere: !derniere,
      soldeOuverture: pass.solde,
      resteDg: pass.resteDg,
      versee: pass.versee,
      versementA: pass.versementA || null,
      especesVersees: pass.versee ? pass.especesVersees : null,
      sautees: derniere ? seancesSautees(derniere, choix) : 0,
      precedente: derniere ? { id: derniere.id, date: derniere.date, periode: derniere.periode, caissiereNom: derniere.caissiereNom } : null,
      aTransmettre: aTransmettre(derniere, pass),
      cumul: !!derniere && !pass.versee && !aTransmettre(derniere, pass),
      // Pourquoi les espèces se cumulent : 'garde' (motif de la pharmacie), 'ferie' ou 'weekend'
      motifCumul: !derniere || pass.versee ? null
        : derniere.gardeEnCaisse && !cumulAutomatique(derniere) ? 'garde' : ferieDeFin(derniere) ? 'ferie' : 'weekend',
      ferie: derniere ? ferieDeFin(derniere) : null,
      motifGarde: derniere?.motifGarde || null,
    };
  }
  res.json({
    success: true, canWrite, canDelete: canDeleteSeance(req.user), me: req.user.id, courante, libelles: LIBELLES,
    ouverte: ouverte ? seanceJson(ouverte, ouverte.mouvements) : null,
    derniere: derniere ? seanceJson(derniere) : null,
    proposition,
  });
});

// POST /api/caisse-pharmacie/permanence/seances { date, periode, montantRecu, soldeInitial?, note? }
export const ouvrirSeance = guard(async (req, res) => {
  const { date, periode } = req.body || {};
  if (!isoDate(date) || !['jour', 'nuit'].includes(periode)) throw httpError(400, 'Date ou service invalide.');
  if (seanceKey({ date, periode }) > seanceKey(periodeAt())) throw httpError(400, 'Impossible d’ouvrir une séance future.');
  if (await CaisseSeance.findOne({ where: { tenantId: req.tenantId, statut: 'ouverte' } })) {
    throw httpError(409, 'Une séance est déjà ouverte : elle doit être clôturée avant d’en ouvrir une autre.');
  }
  const derniere = await lastSeance(req.tenantId);
  let soldeOuverture;
  let resteDg = 0;
  if (derniere) {
    if (seanceKey({ date, periode }) <= seanceKey(derniere)) throw httpError(400, 'Cette séance est antérieure ou égale à la dernière séance enregistrée.');
    const pass = await passation(req.tenantId, derniere);
    if (aTransmettre(derniere, pass)) {
      throw httpError(409, `Transmettez d’abord la séance précédente (${derniere.caissiereNom || 'caissière'}, ${new Date(`${derniere.date}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' })} ${derniere.periode}) : clôturez-la et envoyez-la en signature à la Caissière ou à la DG.`);
    }
    soldeOuverture = pass.solde;
    resteDg = pass.resteDg;
  } else {
    soldeOuverture = parseMontant(req.body.soldeInitial, { allowZero: true });
    if (soldeOuverture == null) throw httpError(400, 'Première séance : saisissez le solde de départ (espèces en caisse).');
  }
  const montantRecu = parseMontant(req.body.montantRecu, { allowZero: true });
  if (montantRecu == null) throw httpError(400, 'Saisissez le montant reçu, compté à la prise de service.');
  const ecart = montantRecu - soldeOuverture;
  const note = clean(req.body.note, 500);
  if (ecart !== 0 && !note) throw httpError(400, `Le montant reçu diffère de ${ecart.toLocaleString('fr-FR')} FCFA du solde transmis : expliquez l’écart.`);

  const s = await CaisseSeance.create({
    tenantId: req.tenantId, date, periode, statut: 'ouverte', caissiereId: req.user.id, caissiereNom: fullName(req.user),
    precedenteId: derniere?.id || null, soldeOuverture, resteDg, montantRecu, ecartReception: ecart, noteOuverture: note,
  });
  audit(req, 'CAISSE_PERMANENCE_OUVERTURE', { seanceId: s.id, date, periode, soldeOuverture, resteDg, montantRecu });
  res.status(201).json({ success: true, seance: seanceJson(s, []) });
}, { write: true });

// POST /api/caisse-pharmacie/permanence/seances/:id/mouvements
export const ajouterMouvement = guard(async (req, res) => {
  const s = await loadSeance(req, req.params.id);
  if (s.statut !== 'ouverte') throw httpError(400, 'Séance clôturée : aucun mouvement ne peut être ajouté.');
  if (!(await canEditSeance(req))) throw httpError(403, 'Seul le personnel de la pharmacie peut saisir dans cette séance.');
  const { type } = req.body || {};
  if (!TYPES.includes(type)) throw httpError(400, 'Type de mouvement invalide.');
  const mode = type === 'sortie' ? 'especes' : (MODES.includes(req.body.mode) ? req.body.mode : 'especes');
  const montant = parseMontant(req.body.montant);
  if (montant == null) throw httpError(400, 'Montant invalide (nombre entier de FCFA).');
  const libelle = clean(req.body.libelle, 120) || LIBELLES[type][0];
  const patientNom = clean(req.body.patientNom, 150);
  if (type === 'caution' && !patientNom) throw httpError(400, 'Indiquez le nom du patient pour une caution.');
  if (type === 'sortie') {
    const t = totauxSeance(s.soldeOuverture, s.mouvements);
    if (montant > t.especesTheoriques) throw httpError(400, `Sortie impossible : il n’y a que ${t.especesTheoriques.toLocaleString('fr-FR')} FCFA d’espèces en caisse.`);
  }
  await CaisseMouvement.create({
    tenantId: req.tenantId, seanceId: s.id, type, mode, libelle, patientNom, montant,
    saisiPar: req.user.id, saisiParNom: fullName(req.user),
  });
  const fresh = await loadSeance(req, s.id);
  res.status(201).json({ success: true, seance: seanceJson(fresh, fresh.mouvements) });
}, { write: true });

// POST /api/caisse-pharmacie/permanence/mouvements/:id/annuler { motif }
export const annulerMouvement = guard(async (req, res) => {
  const m = await CaisseMouvement.findOne({ where: { id: req.params.id, tenantId: req.tenantId } });
  if (!m) throw httpError(404, 'Mouvement introuvable.');
  const s = await loadSeance(req, m.seanceId);
  if (s.statut !== 'ouverte') throw httpError(400, 'Séance clôturée : le mouvement ne peut plus être annulé.');
  if (!(await canEditSeance(req))) throw httpError(403, 'Seul le personnel de la pharmacie peut annuler un mouvement.');
  if (m.annule) throw httpError(400, 'Mouvement déjà annulé.');
  const motif = clean(req.body?.motif, 300);
  if (!motif) throw httpError(400, 'Indiquez le motif de l’annulation.');
  await m.update({ annule: true, motifAnnulation: motif, annuleParNom: fullName(req.user), annuleAt: new Date() });
  audit(req, 'CAISSE_PERMANENCE_ANNULATION', { seanceId: s.id, mouvementId: m.id, montant: Number(m.montant), motif });
  const fresh = await loadSeance(req, s.id);
  res.json({ success: true, seance: seanceJson(fresh, fresh.mouvements) });
}, { write: true });

// POST /api/caisse-pharmacie/permanence/seances/:id/cloturer { especesComptees, billetage?, note? }
export const cloturerSeance = guard(async (req, res) => {
  const s = await loadSeance(req, req.params.id);
  if (s.statut !== 'ouverte') throw httpError(400, 'Séance déjà clôturée.');
  if (!(await canEditSeance(req))) throw httpError(403, 'Seul le personnel de la pharmacie peut clôturer la séance.');
  let especes = parseMontant(req.body?.especesComptees, { allowZero: true });
  const billetage = req.body?.billetage && typeof req.body.billetage === 'object' ? req.body.billetage : null;
  if (billetage) {
    const total = totalBilletage(billetage);
    if (Number.isNaN(total)) throw httpError(400, 'Billetage invalide.');
    if (especes == null) especes = total;
    else if (total !== especes) throw httpError(400, `Le billetage (${total.toLocaleString('fr-FR')} FCFA) ne correspond pas aux espèces comptées.`);
  }
  if (especes == null) throw httpError(400, 'Saisissez les espèces comptées dans la caisse.');
  const t = totauxSeance(s.soldeOuverture, s.mouvements);
  const ecart = especes - t.especesTheoriques;
  const note = clean(req.body?.note, 500);
  if (ecart !== 0 && !note) throw httpError(400, `Écart de ${ecart.toLocaleString('fr-FR')} FCFA avec le solde attendu : expliquez-le avant de clôturer.`);
  await s.update({ statut: 'cloturee', especesComptees: especes, billetage, soldeTheorique: t.especesTheoriques, ecartCloture: ecart, noteCloture: note, clotureeAt: new Date() });
  audit(req, 'CAISSE_PERMANENCE_CLOTURE', { seanceId: s.id, especes, theorique: t.especesTheoriques, ecart });
  const fresh = await loadSeance(req, s.id);
  res.json({ success: true, seance: seanceJson(fresh, fresh.mouvements) });
}, { write: true });

// GET /api/caisse-pharmacie/permanence/seances?from=&to= — historique avec totaux
export const listSeances = guard(async (req, res) => {
  const to = isoDate(req.query.to) ? req.query.to : periodeAt().date;
  const from = isoDate(req.query.from) ? req.query.from : to;
  if (from > to || (Date.parse(to) - Date.parse(from)) / 86_400_000 > 92) throw httpError(400, 'Période invalide (3 mois au plus).');
  const rows = await CaisseSeance.findAll({
    where: { tenantId: req.tenantId, date: { [Op.between]: [from, to] } },
    include: [{ model: CaisseMouvement, as: 'mouvements' }],
    order: [['date', 'DESC'], ['periode', 'DESC']],
  });
  const docs = rows.length ? await Document.findAll({
    where: { tenantId: req.tenantId, category: CAISSE_CATEGORY, metadata: { sourceType: 'caisse_permanence', seanceId: { [Op.in]: rows.map((r) => r.id) } }, status: { [Op.ne]: 'rejected' } },
    attributes: ['id', 'status', 'metadata'],
  }) : [];
  const docBySeance = new Map(docs.map((d) => [d.metadata?.seanceId, { id: d.id, status: d.status, versementA: d.metadata?.versementA || 'caissier' }]));
  const suivantes = rows.length ? await CaisseSeance.findAll({ where: { tenantId: req.tenantId, precedenteId: { [Op.in]: rows.map((r) => r.id) } }, attributes: ['precedenteId'] }) : [];
  const reprises = new Set(suivantes.map((x) => x.precedenteId));
  const seances = rows.map((s) => {
    const j = seanceJson(s, s.mouvements); delete j.mouvements;
    j.document = docBySeance.get(s.id) || null;
    j.cumulee = !j.document && reprises.has(s.id);
    return j;
  });
  const sum = (k) => seances.reduce((a, s) => a + (s.totaux?.[k] || 0), 0);
  res.json({
    success: true, from, to, seances,
    totaux: {
      seances: seances.length, cautions: sum('cautions'), recettes: sum('recettes'), sorties: sum('sorties'), orangeMoney: sum('orangeMoney'),
      ecarts: seances.reduce((a, s) => a + (s.ecartCloture || 0), 0),
    },
  });
});

// GET /api/caisse-pharmacie/permanence/seances/:id — détail d'une séance
export const getSeance = guard(async (req, res) => {
  const s = await loadSeance(req, req.params.id);
  res.json({
    success: true, seance: seanceJson(s, s.mouvements), canEdit: s.statut === 'ouverte' && (await canEditSeance(req)),
    canDelete: canDeleteSeance(req.user), ...(await signatureInfo(req, s)),
  });
});

// GET /api/caisse-pharmacie/permanence/seances/:id/pdf — aperçu de la fiche (rien n'est créé)
export const getSeancePdf = guard(async (req, res) => {
  const s = await loadSeance(req, req.params.id);
  const doc = s.statut === 'cloturee' ? await seanceDocument(req.tenantId, s.id) : null;
  const m = doc?.metadata;
  const versement = m ? { a: m.versementA || 'caissier', verse: m.montantVerse ?? (Number(s.especesComptees) || 0), reste: Number(m.resteEnCaisse) || 0 } : null;
  const { buffer } = await buildCaissePermanencePdf(
    seanceJson(s, s.mouvements),
    permanenceSignatureLabels(m?.envoyePar || s.caissiereNom, versement?.a === 'dg' ? DESTINATAIRES.dg.label : DESTINATAIRES.caissier.label),
    versement,
  );
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="caisse-permanence-${s.date}-${s.periode}.pdf"`);
  res.send(buffer);
});

// POST /api/caisse-pharmacie/permanence/seances/:id/soumettre { selections: { caissier | dg, destinataire }, resteEnCaisse? }
export const soumettreSeance = guard(async (req, res) => {
  const s = await loadSeance(req, req.params.id);
  if (s.statut !== 'cloturee') throw httpError(400, 'Clôturez la séance avant de l’envoyer en signature.');
  if (!(await canEditSeance(req))) throw httpError(403, 'Seul le personnel de la pharmacie peut envoyer la séance en signature.');
  const existing = await seanceDocument(req.tenantId, s.id);
  if (existing) return res.status(409).json({ success: false, message: 'Cette séance est déjà en signature.', documentId: existing.id });
  if (await CaisseSeance.findOne({ where: { tenantId: req.tenantId, precedenteId: s.id }, attributes: ['id'] })) {
    throw httpError(409, 'Les espèces de cette séance ont été reprises par la séance suivante (cumul) : c’est la dernière séance du cumul qui est versée.');
  }
  const circuit = await resolveCircuit(s, req.user, req.body?.selections || {});
  if (circuit.error) throw httpError(400, circuit.error);
  const missing = circuit.steps.find((st) => st.needsSelection);
  if (missing) return res.status(400).json({ success: false, message: `Choisissez le titulaire pour « ${missing.label} ».`, circuit });

  // Montant laissé en caisse (DG qui laisse de quoi rembourser, week-end où l'argent reste
  // à la pharmacie) : il devient le solde d'ouverture de la séance suivante
  const especes = Number(s.especesComptees) || 0;
  const v = req.body?.resteEnCaisse;
  const resteEnCaisse = v == null || String(v).trim() === '' ? 0 : parseMontant(v, { allowZero: true });
  if (resteEnCaisse == null) throw httpError(400, 'Montant laissé en caisse invalide (nombre entier de FCFA).');
  if (resteEnCaisse > especes) throw httpError(400, `Le montant laissé en caisse ne peut pas dépasser les espèces comptées (${especes.toLocaleString('fr-FR')} FCFA).`);
  const versement = { a: circuit.destinataire, verse: especes - resteEnCaisse, reste: resteEnCaisse };

  const json = seanceJson(s, s.mouvements);
  const pdf = await buildCaissePermanencePdf(json, permanenceSignatureLabels(circuit.steps[0].holders[0].name, circuit.steps[1].label), versement);
  const fileName = `caisse-permanence-${s.date}-${s.periode}-${Date.now()}.pdf`;
  await fs.writeFile(path.resolve(process.cwd(), 'uploads', fileName), pdf.buffer);
  const title = seanceTitre(json);
  const document = await Document.create({
    title, fileName, originalName: fileName, filePath: `uploads/${fileName}`, fileSize: pdf.buffer.length, fileType: 'application/pdf',
    userId: req.user.id, category: CAISSE_CATEGORY, status: 'pending_validation',
    ...(await pharmacieVisibility(req.tenantId)), // visible par tout le service Pharmacie
    metadata: {
      sourceType: 'caisse_permanence', seanceId: s.id, seanceDate: s.date, seancePeriode: s.periode,
      especesComptees: json.especesComptees, ecartCloture: json.ecartCloture, totalEntrees: json.totaux.totalEntrees,
      signatureZones: pdf.signatureZones, signaturePage: pdf.signaturePage,
      zonesParEtape: true, // Caissière pharmacie → cadre 1, Caissière (ou DG) → cadre 2
      versementA: circuit.destinataire,
      montantVerse: versement.verse, resteEnCaisse,
      envoyePar: fullName(req.user),
    },
    tenantId: req.tenantId,
  });
  let auto;
  try {
    // 21/12/2026 : celle qui envoie signe et cachette aussitôt, le document part chez la Caissière / la DG
    auto = await createCircuitSignedBySender(req, document, circuit.steps.map((st) => st.chosenId));
  } catch (err) {
    await document.destroy({ force: true }).catch(() => {});
    await fs.unlink(path.resolve(process.cwd(), 'uploads', fileName)).catch(() => {});
    throw httpError(400, err.message);
  }
  await AuditLog.log(req, 'UPLOAD', 'document', document.id, { title, caissePermanence: true, seanceId: s.id });
  audit(req, 'CAISSE_PERMANENCE_SIGNATURE', { seanceId: s.id, documentId: document.id, versementA: circuit.destinataire, montantVerse: versement.verse, resteEnCaisse });
  res.status(201).json({
    success: true, documentId: document.id, autoSigned: auto.signed, warning: auto.signed ? null : auto.message || null,
    message: auto.signed
      ? `Séance signée et envoyée à ${circuit.steps[1].holders.find((h) => h.id === circuit.steps[1].chosenId)?.name}.`
      : `Séance envoyée en signature : ${circuit.steps.map((st) => st.holders.find((h) => h.id === st.chosenId)?.name).join(' → ')}.`,
  });
}, { write: true });

// POST /api/caisse-pharmacie/permanence/seances/:id/garder { garder, motif }
// Jour de fête en semaine (24/12, 31/12…) : la Caissière principale est absente, les
// espèces restent à la pharmacie et passent à la séance suivante (cumul), sans envoi
// en signature. C'est la dernière séance du cumul qui sera versée. Réversible tant
// que la séance suivante n'est pas ouverte.
export const garderEnCaisse = guard(async (req, res) => {
  const s = await loadSeance(req, req.params.id);
  if (s.statut !== 'cloturee') throw httpError(400, 'Clôturez la séance avant de la garder en caisse.');
  if (!(await canEditSeance(req))) throw httpError(403, 'Seul le personnel de la pharmacie peut garder la séance en caisse.');
  if (await seanceDocument(req.tenantId, s.id)) throw httpError(409, 'Cette séance est déjà envoyée en signature.');
  if (await CaisseSeance.findOne({ where: { tenantId: req.tenantId, precedenteId: s.id }, attributes: ['id'] })) {
    throw httpError(409, 'Les espèces de cette séance ont déjà été reprises par la séance suivante.');
  }
  const garder = req.body?.garder !== false;
  const motif = clean(req.body?.motif, 300);
  if (garder && (!motif || motif.length < 3)) throw httpError(400, 'Indiquez le motif (ex. « Noël, Caissière principale absente »).');
  await s.update({ gardeEnCaisse: garder, motifGarde: garder ? motif : null });
  audit(req, garder ? 'CAISSE_PERMANENCE_GARDE' : 'CAISSE_PERMANENCE_GARDE_ANNULEE', { seanceId: s.id, motif, especes: Number(s.especesComptees) || 0 });
  res.json({ success: true, message: garder ? 'Espèces gardées en caisse : elles passent à la séance suivante.' : 'La séance est de nouveau à envoyer en signature.' });
}, { write: true });

// DELETE /api/caisse-pharmacie/permanence/seances/:id { motif } — administrateurs
export const supprimerSeance = guard(async (req, res) => {
  if (!canDeleteSeance(req.user)) throw httpError(403, 'Seuls les administrateurs peuvent supprimer une séance.');
  const s = await loadSeance(req, req.params.id);
  const motif = clean(req.body?.motif, 300);
  if (!motif) throw httpError(400, 'Indiquez le motif de la suppression.');
  const doc = await seanceDocument(req.tenantId, s.id);
  if (doc && doc.status === 'approved') {
    throw httpError(409, 'Cette séance a déjà été signée : son document ne peut pas être effacé. Supprimez d’abord le document signé si c’était un test.');
  }
  // Instantané complet dans le journal, pour pouvoir retrouver ce qui a été supprimé
  const snapshot = seanceJson(s, s.mouvements);
  if (doc) {
    // Le document en cours de signature est arrêté (refusé), comme un rejet dans le circuit
    const full = await Document.findByPk(doc.id);
    await full.update({ status: 'rejected', metadata: { ...(full.metadata || {}), seanceSupprimee: true, motifSuppression: motif } });
    await Workflow.update({ status: 'rejected' }, { where: { documentId: doc.id, status: { [Op.in]: ['pending', 'queued'] } } });
  }
  await CaisseSeance.update({ precedenteId: null }, { where: { tenantId: req.tenantId, precedenteId: s.id } });
  await CaisseMouvement.destroy({ where: { tenantId: req.tenantId, seanceId: s.id } });
  await s.destroy();
  await AuditLog.create({
    userId: req.user.id, userEmail: req.user.email, userName: fullName(req.user), action: 'CAISSE_PERMANENCE_SUPPRESSION', resource: 'caisse_permanence',
    resourceId: s.id, details: { motif, documentAnnule: doc?.id || null, seance: snapshot }, tenantId: req.tenantId,
  }).catch(() => {});
  res.json({ success: true, message: 'Séance supprimée.' });
});

// GET /api/caisse-pharmacie/permanence/recherche?q= — retrouver une caution par nom de patient
export const rechercher = guard(async (req, res) => {
  const q = clean(req.query.q, 60);
  if (!q || q.length < 2) return res.json({ success: true, resultats: [] });
  const rows = await CaisseMouvement.findAll({
    where: { tenantId: req.tenantId, patientNom: { [Op.iLike]: `%${q}%` } },
    include: [{ model: CaisseSeance, as: 'seance', attributes: ['id', 'date', 'periode', 'caissiereNom'] }],
    order: [['createdAt', 'DESC']], limit: 50,
  });
  res.json({ success: true, resultats: rows.map((m) => ({ ...mouvementJson(m), seance: m.seance && { id: m.seance.id, date: m.seance.date, periode: m.seance.periode, caissiereNom: m.seance.caissiereNom } })) });
});
