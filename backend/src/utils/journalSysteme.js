// backend/src/utils/journalSysteme.js
//
// Page « Journal système » du super-admin :
//  1. les avertissements et erreurs du serveur (utils/journal.js, déjà masqués)
//     sont enregistrés en base par lots, toutes les 10 s ; un même message
//     répété dans l'heure = une ligne avec un compteur ;
//  2. les événements de sécurité (connexions échouées, accès refusés) vont dans
//     audit_logs, avec les connexions réussies déjà enregistrées ;
//  3. purge quotidienne : 90 jours pour les erreurs et les événements de
//     sécurité. Le reste du journal d'audit (signatures, suppressions, droits...)
//     n'est pas purgé : c'est la traçabilité des documents.
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import journal, { surErreur, masquerTexte } from './journal.js';
import JournalSysteme from '../models/JournalSysteme.js';
import AuditLog from '../models/AuditLog.js';
import { clientIp } from './deviceLabel.js';

export const CONSERVATION_JOURS = 90;
export const ACTIONS_SECURITE = ['LOGIN', 'LOGIN_FAILED', 'LOGIN_BLOCKED', 'LOGIN_2FA_FAILED', 'LOGIN_RATE_LIMITED', 'ACCESS_DENIED', 'LOGOUT_DEVICE', 'LOGOUT_OTHER_DEVICES', 'PASSKEY_ADDED', 'PASSKEY_REMOVED', '2FA_RESET_BY_ADMIN', 'ROLE_CHANGED'];

const TAMPON_MAX = 200;
let tampon = [];
let perdus = 0;

// Regroupement : les identifiants, nombres et dates ne distinguent pas deux erreurs
export function signatureDe(niveau, message) {
  const forme = String(message).split('\n')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\d+/g, '<n>')
    .slice(0, 300);
  return crypto.createHash('sha256').update(`${niveau}|${forme}`).digest('hex');
}

function recevoir(niveau, message) {
  if (tampon.length >= TAMPON_MAX) { perdus++; return; }
  tampon.push({ niveau, message: String(message).slice(0, 4000), at: new Date() });
}

// Écrit le tampon. En cas d'échec, on écrit avec `journal` (winston) et jamais
// avec console.* : sinon l'échec repasserait par surErreur et bouclerait.
export async function vider() {
  if (!tampon.length && !perdus) return;
  const lot = tampon; tampon = [];
  if (perdus) { lot.push({ niveau: 'warn', message: `Journal système : ${perdus} messages non enregistrés (trop d'erreurs en même temps).`, at: new Date() }); perdus = 0; }
  const groupes = new Map();
  for (const e of lot) {
    const sig = signatureDe(e.niveau, e.message);
    const g = groupes.get(sig);
    if (g) { g.n++; g.at = e.at; } else groupes.set(sig, { ...e, sig, n: 1 });
  }
  const depuis = new Date(Date.now() - 60 * 60 * 1000);
  for (const g of groupes.values()) {
    try {
      const existant = await JournalSysteme.findOne({ where: { signature: g.sig, dernierAt: { [Op.gte]: depuis } }, order: [['dernierAt', 'DESC']] });
      if (existant) await existant.update({ occurrences: existant.occurrences + g.n, dernierAt: g.at });
      else await JournalSysteme.create({ niveau: g.niveau, message: g.message, signature: g.sig, occurrences: g.n, dernierAt: g.at });
    } catch (err) {
      journal.warn(`Journal système : écriture impossible (${err.message})`);
      return;
    }
  }
}

export async function purger() {
  const limite = new Date(Date.now() - CONSERVATION_JOURS * 24 * 60 * 60 * 1000);
  try {
    const a = await JournalSysteme.destroy({ where: { createdAt: { [Op.lt]: limite } } });
    const b = await AuditLog.destroy({ where: { action: ACTIONS_SECURITE, createdAt: { [Op.lt]: limite } } });
    if (a || b) console.info(`🧹 Journal système : ${a} erreurs et ${b} événements de sécurité de plus de ${CONSERVATION_JOURS} jours supprimés.`);
  } catch (err) {
    journal.warn(`Journal système : purge impossible (${err.message})`);
  }
}

let demarre = false;
export function demarrerJournalSysteme() {
  if (demarre) return;
  demarre = true;
  surErreur(recevoir);
  setInterval(() => { vider(); }, 10 * 1000).unref();
  setTimeout(purger, 60 * 1000).unref();
  setInterval(purger, 24 * 60 * 60 * 1000).unref();
}

// ── Événements de sécurité ───────────────────────────────────────────────────
// trust proxy = 1 (server.js) : req.ip est l'adresse donnée par nginx, pas un en-tête falsifiable
const ipDe = (req) => clientIp(req);

export async function noterSecurite(req, action, { user = null, details = null } = {}) {
  try {
    const tenantId = user?.tenantId || req.tenantId || req.user?.tenantId;
    if (!tenantId) return;
    const u = user || req.user || null;
    await AuditLog.create({
      userId: u?.id || null,
      userEmail: u?.email || null,
      userName: u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() || null : null,
      tenantId,
      action,
      resource: 'securite',
      resourceId: u?.id || null,
      details,
      ipAddress: ipDe(req),
      userAgent: String(req.headers?.['user-agent'] || '').slice(0, 300) || null,
    });
  } catch (err) {
    journal.warn(`Journal système : événement ${action} non enregistré (${err.message})`);
  }
}

// Identifiant tapé à une connexion échouée : jamais en clair (ce peut être un
// mot de passe tapé dans le mauvais champ). Seulement les 2 premiers caractères.
export const identifiantMasque = (s) => {
  const t = String(s || '').trim();
  return t ? `${t.slice(0, 2)}${'•'.repeat(Math.min(6, Math.max(1, t.length - 2)))}` : null;
};

// Accès refusés (403) : un par utilisateur, chemin et 10 minutes, pour ne pas
// remplir le journal quand une page interroge en boucle une route interdite.
const dejaVus = new Map();
export function noterRefus(req, res, next) {
  res.on('finish', () => {
    if (res.statusCode !== 403 || !req.user) return;
    const chemin = (req.originalUrl || req.url || '').split('?')[0]
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
      .replace(/\/\d+(?=\/|$)/g, '/:n');
    const cle = `${req.user.id}|${req.method}|${chemin}`;
    const maintenant = Date.now();
    if (dejaVus.get(cle) > maintenant - 10 * 60 * 1000) return;
    dejaVus.set(cle, maintenant);
    if (dejaVus.size > 5000) dejaVus.clear();
    noterSecurite(req, 'ACCESS_DENIED', { details: { methode: req.method, chemin: masquerTexte(chemin) } });
  });
  next();
}

// Trop de tentatives (limiteur 429) : une ligne par adresse et par 15 minutes
const blocages = new Map();
export function noterBlocage(req, quoi) {
  const ip = ipDe(req) || '?';
  const cle = `${ip}|${quoi}`;
  const maintenant = Date.now();
  if (blocages.get(cle) > maintenant - 15 * 60 * 1000) return;
  blocages.set(cle, maintenant);
  if (blocages.size > 5000) blocages.clear();
  noterSecurite(req, 'LOGIN_RATE_LIMITED', { details: { motif: `trop de tentatives (${quoi}), adresse bloquée 15 minutes` } });
}
