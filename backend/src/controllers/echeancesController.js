// backend/src/controllers/echeancesController.js — Module RH, étape 4 : contrats et échéances
// Réservé au RH et aux administrateurs.
import { Employee } from '../models/index.js';
import { droitsPersonnel, noterHistorique, aujourdhui, TYPES_CONTRAT } from '../utils/dossierPersonnel.js';
import { listeEcheances, getReglesEcheances, saveReglesEcheances, envoyerRecap, ECHEANCES_DEFAUT } from '../utils/echeances.js';

const estDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const fr = (d) => (d ? d.split('-').reverse().join('/') : '—');

async function reserveRH(req, res) {
  const droits = await droitsPersonnel(req.user);
  if (!droits.complet) {
    res.status(403).json({ success: false, message: 'Contrats et échéances : réservé au RH et aux administrateurs.' });
    return false;
  }
  return true;
}
const echec = (res, err, quoi) => {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message });
  console.error(`[Échéances RH] ${quoi} :`, err.message);
  return res.status(500).json({ success: false, message: `Impossible de ${quoi}.` });
};
const agent = async (req, res) => {
  const e = await Employee.findByPk(req.params.id);
  if (!e || (e.tenantId && e.tenantId !== req.tenantId)) {
    res.status(404).json({ success: false, message: 'Agent introuvable.' });
    return null;
  }
  return e;
};

// GET /api/rh/echeances?horizon=
export const getEcheances = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const horizon = Math.min(Math.max(Number(req.query.horizon) || 90, 0), 3650);
    res.json({ success: true, horizon, ...(await listeEcheances(req.tenantId, { horizon })), contrats: TYPES_CONTRAT });
  } catch (err) { echec(res, err, 'calculer les échéances'); }
};

// GET / PUT /api/rh/echeances/regles
export const lireReglesEcheances = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    res.json({ success: true, regles: await getReglesEcheances(req.tenantId), defaut: ECHEANCES_DEFAUT });
  } catch (err) { echec(res, err, 'lire les réglages des échéances'); }
};
export const modifierReglesEcheances = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    res.json({ success: true, regles: await saveReglesEcheances(req.tenantId, req.body || {}, req.user.id) });
  } catch (err) { echec(res, err, 'enregistrer les réglages des échéances'); }
};

// POST /api/rh/echeances/contrat/:id — renouveler : l'ancien contrat passe dans « Contrats précédents »
export const renouvelerContrat = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const e = await agent(req, res);
    if (!e) return;
    const { contratType, contratDebut, contratFin } = req.body || {};
    const note = String(req.body?.note || '').trim().slice(0, 300);
    if (!TYPES_CONTRAT.includes(contratType)) return res.status(400).json({ success: false, message: 'Type de contrat inconnu.' });
    if (!estDate(contratDebut)) return res.status(400).json({ success: false, message: 'Date de début du nouveau contrat obligatoire.' });
    if (contratType !== 'CDI' && !estDate(contratFin)) return res.status(400).json({ success: false, message: 'Date de fin obligatoire pour un contrat à durée déterminée.' });
    if (contratFin && contratFin < contratDebut) return res.status(400).json({ success: false, message: 'La fin du contrat est avant son début.' });

    const dossier = { ...(e.dossier || {}) };
    const contrats = Array.isArray(dossier.contrats) ? [...dossier.contrats] : [];
    if (e.contratType || e.contratDebut || e.contratFin) {
      contrats.push({ type: e.contratType || '', du: e.contratDebut || '', au: e.contratFin || '', note: `Remplacé le ${fr(aujourdhui())}${note ? ` — ${note}` : ''}` });
    }
    dossier.contrats = contrats.slice(-50);
    const avant = `${e.contratType || 'sans contrat'}${e.contratFin ? ` jusqu’au ${fr(e.contratFin)}` : ''}`;
    await e.update({ contratType, contratDebut, contratFin: contratType === 'CDI' ? null : contratFin, dossier });
    await noterHistorique({
      tenantId: req.tenantId, employeeId: e.id, userId: req.user.id, action: 'contrat_renouvele',
      details: { texte: `${avant} → ${contratType} du ${fr(contratDebut)}${contratType === 'CDI' ? '' : ` au ${fr(contratFin)}`}` },
    });
    res.json({ success: true, message: contratType === 'CDI' ? 'Passage en CDI enregistré.' : 'Contrat renouvelé.' });
  } catch (err) { echec(res, err, 'renouveler le contrat'); }
};

// POST /api/rh/echeances/essai/:id — { decision: 'confirme' | 'prolonge', nouvelleFin }
export const decisionEssai = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const e = await agent(req, res);
    if (!e) return;
    const { decision, nouvelleFin } = req.body || {};
    if (!e.periodeEssaiFin) return res.status(400).json({ success: false, message: 'Cet agent n’a pas de période d’essai en cours.' });
    const dossier = { ...(e.dossier || {}) };
    if (decision === 'confirme') {
      dossier.essai = { finPrevue: e.periodeEssaiFin, confirmeLe: aujourdhui() };
      await e.update({ periodeEssaiFin: null, dossier });
      await noterHistorique({ tenantId: req.tenantId, employeeId: e.id, userId: req.user.id, action: 'essai_confirme', details: { texte: `Période d’essai (fin prévue le ${fr(e.periodeEssaiFin)}) concluante : agent confirmé` } });
      return res.json({ success: true, message: 'Agent confirmé à son poste.' });
    }
    if (decision === 'prolonge') {
      if (!estDate(nouvelleFin) || nouvelleFin <= e.periodeEssaiFin) return res.status(400).json({ success: false, message: 'La nouvelle fin doit être après la fin actuelle.' });
      const ancienne = e.periodeEssaiFin;
      await e.update({ periodeEssaiFin: nouvelleFin });
      await noterHistorique({ tenantId: req.tenantId, employeeId: e.id, userId: req.user.id, action: 'essai_prolonge', details: { texte: `Période d’essai prolongée du ${fr(ancienne)} au ${fr(nouvelleFin)}` } });
      return res.json({ success: true, message: 'Période d’essai prolongée.' });
    }
    return res.status(400).json({ success: false, message: 'Décision inconnue.' });
  } catch (err) { echec(res, err, 'enregistrer la décision'); }
};

// POST /api/rh/echeances/recap — envoyer le récapitulatif maintenant
export const recapMaintenant = async (req, res) => {
  try {
    if (!(await reserveRH(req, res))) return;
    const n = await envoyerRecap(req.tenantId, { forcer: true });
    res.json({ success: true, destinataires: n, message: n ? `Récapitulatif envoyé à ${n} personne(s) du poste RH.` : 'Rien à envoyer : aucune échéance dépassée ou proche, ou récapitulatif désactivé.' });
  } catch (err) { echec(res, err, 'envoyer le récapitulatif'); }
};
