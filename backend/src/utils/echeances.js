// backend/src/utils/echeances.js — Module RH, étape 4 (24/12/2026) : contrats et échéances
//
// Les dates à surveiller pour chaque agent en poste :
//  - fin de contrat (hors CDI), fin de période d'essai, expiration de la CNI : dans la fiche ;
//  - visite médicale : dernier « Certificat d'aptitude » signé dans la GED (rattaché
//    à l'agent par le nom saisi) + périodicité réglable ; aucun certificat = à programmer ;
//  - départ à la retraite : date de naissance + âge de la retraite (si la date est connue).
// Un récapitulatif part chaque lundi à 7 h aux titulaires du poste RH.
import { QueryTypes } from 'sequelize';
import sequelize, { tenantNamespace } from '../config/database.js';
import { Tenant } from '../models/index.js';
import { aujourdhui, naissanceConnue, duree } from './dossierPersonnel.js';
import { rattacheur } from './nomsAgents.js';
import { isModuleActive } from './tenantModules.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';

export const TYPES_ECHEANCE = {
  contrat: 'Fin de contrat',
  essai: 'Fin de période d’essai',
  cni: 'Expiration de la CNI',
  visite: 'Visite médicale',
  retraite: 'Départ à la retraite',
};

export const ECHEANCES_DEFAUT = {
  visiteMois: 12, // visite médicale annuelle
  ageRetraite: 60,
  alerteJours: 30, // « proche » quand l'échéance tombe dans ce délai
  recapHebdo: true, // récapitulatif du lundi au RH
};

const TZ = 'Africa/Douala';
const jour = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const estDate = (s) => /^\d{4}-\d{2}-\d{2}/.test(String(s || '')) && !Number.isNaN(jour(s).getTime());
export const ajouterMois = (date, mois) => {
  const d = jour(date);
  const j = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + mois);
  const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(j, dernier));
  return iso(d);
};
const fr = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const joursAvant = (date, ref = aujourdhui()) => Math.round((jour(date) - jour(ref)) / 86400000);

/* ── Réglages ──────────────────────────────────────────────────────────── */
export async function getReglesEcheances(tenantId) {
  const [row] = await sequelize.query('SELECT echeances FROM rh_parametres WHERE tenant_id = :t', { replacements: { t: tenantId }, type: QueryTypes.SELECT });
  return { ...ECHEANCES_DEFAUT, ...(row?.echeances || {}) };
}

export async function saveReglesEcheances(tenantId, body, userId) {
  const entier = (v, min, max) => {
    const x = Math.round(Number(v));
    if (!Number.isFinite(x) || x < min || x > max) throw Object.assign(new Error(`Valeur hors limites (${min} à ${max}).`), { status: 400 });
    return x;
  };
  const r = {
    visiteMois: entier(body.visiteMois, 1, 60),
    ageRetraite: entier(body.ageRetraite, 50, 75),
    alerteJours: entier(body.alerteJours, 7, 180),
    recapHebdo: body.recapHebdo !== false,
  };
  await sequelize.query(
    `INSERT INTO rh_parametres (tenant_id, echeances, updated_by, created_at, updated_at) VALUES (:t, :e, :u, NOW(), NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET echeances = EXCLUDED.echeances, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    { replacements: { t: tenantId, e: JSON.stringify(r), u: userId || null } },
  );
  return r;
}

/* ── Visites médicales : dernier certificat d'aptitude par agent ───────── */
async function dernieresVisites(tenantId, employees) {
  const rows = await sequelize.query(
    `SELECT d.id, d.metadata->>'nom_employe' AS nom, d.metadata->>'date_certificat' AS date, d.metadata->>'declaration' AS decision
       FROM documents d
      WHERE d.tenant_id = :t AND d.category = 'Certificat d''aptitude' AND d.status = 'approved'
        AND d.metadata->>'date_certificat' ~ '^\\d{4}-\\d{2}-\\d{2}'`,
    { replacements: { t: tenantId }, type: QueryTypes.SELECT },
  );
  const qui = rattacheur(employees);
  const parAgent = new Map();
  for (const r of rows) {
    const id = qui(r.nom);
    if (!id) continue;
    const avant = parAgent.get(id);
    if (!avant || r.date > avant.date) parAgent.set(id, { date: r.date.slice(0, 10), documentId: r.id, decision: r.decision || null });
  }
  return parAgent;
}

/* ── Échéances ─────────────────────────────────────────────────────────── */
const statut = (j, alerte) => (j < 0 ? 'depassee' : j <= alerte ? 'proche' : 'a_venir');

/**
 * Toutes les échéances des agents en poste jusqu'à `horizon` jours (dépassées comprises).
 * Retourne { regles, echeances, sansVisite, contratsSansFin }.
 */
export async function listeEcheances(tenantId, { horizon = 90, employeeId } = {}) {
  const regles = await getReglesEcheances(tenantId);
  const employees = await sequelize.query(
    `SELECT e.id, e.first_name, e.last_name, e.matricule, e.service_id, s.name AS service, e.is_active,
            e.contrat_type, e.contrat_debut, e.contrat_fin, e.periode_essai_fin, e.cni_expiration, e.birth_date
       FROM employees e LEFT JOIN services s ON s.id = e.service_id
      WHERE e.tenant_id = :t`,
    { replacements: { t: tenantId }, type: QueryTypes.SELECT },
  );
  const visites = await dernieresVisites(tenantId, employees);
  const actifs = employees.filter((e) => e.is_active && (!employeeId || e.id === employeeId));
  const today = aujourdhui();
  const out = [];
  const sansVisite = [];
  const contratsSansFin = [];
  const ajouter = (e, type, date, detail, extra = {}) => {
    const j = joursAvant(date, today);
    if (j > horizon) return;
    out.push({
      id: `${e.id}-${type}`, employeeId: e.id, type, libelle: TYPES_ECHEANCE[type], date, joursRestants: j, statut: statut(j, regles.alerteJours), detail,
      agent: { id: e.id, nom: e.last_name, prenom: e.first_name, matricule: e.matricule, service: e.service, serviceId: e.service_id },
      ...extra,
    });
  };
  for (const e of actifs) {
    if (e.contrat_type && e.contrat_type !== 'CDI') {
      if (estDate(e.contrat_fin)) ajouter(e, 'contrat', String(e.contrat_fin).slice(0, 10), `${e.contrat_type}${e.contrat_debut ? ` depuis le ${fr(e.contrat_debut)}` : ''}`, { contratType: e.contrat_type });
      else contratsSansFin.push({ id: e.id, nom: e.last_name, prenom: e.first_name, service: e.service, contratType: e.contrat_type });
    }
    if (estDate(e.periode_essai_fin)) ajouter(e, 'essai', String(e.periode_essai_fin).slice(0, 10), null);
    if (estDate(e.cni_expiration)) ajouter(e, 'cni', String(e.cni_expiration).slice(0, 10), null);
    const v = visites.get(e.id);
    if (v) ajouter(e, 'visite', ajouterMois(v.date, regles.visiteMois), `Dernière visite le ${fr(v.date)}${v.decision ? ` : ${v.decision}` : ''}`, { documentId: v.documentId, derniereVisite: v.date });
    else sansVisite.push({ id: e.id, nom: e.last_name, prenom: e.first_name, service: e.service });
    if (naissanceConnue({ birthDate: e.birth_date })) {
      const naissance = String(e.birth_date).slice(0, 10);
      ajouter(e, 'retraite', ajouterMois(naissance, regles.ageRetraite * 12), `Né(e) le ${fr(naissance)}, ${duree(naissance).ans} ans`);
    }
  }
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { regles, echeances: out, sansVisite, contratsSansFin };
}

/* ── Récapitulatif du lundi au RH ──────────────────────────────────────── */
const heureDouala = () => Number(new Date().toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }));
const jourSemaineDouala = () => new Date().toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short' });
const dateFr = (d) => jour(d).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

export function texteRecap(echeances, alerteJours) {
  const urgentes = echeances.filter((e) => e.statut !== 'a_venir');
  if (!urgentes.length) return null;
  const depassees = urgentes.filter((e) => e.statut === 'depassee');
  const titre = `📅 Échéances RH : ${depassees.length ? `${depassees.length} dépassée(s), ` : ''}${urgentes.length - depassees.length} dans les ${alerteJours} jours`;
  const ligne = (e) => `• ${e.libelle} — ${e.agent.nom} ${e.agent.prenom}${e.agent.service ? ` (${e.agent.service})` : ''} : ${dateFr(e.date)}`
    + (e.joursRestants < 0 ? ` (dépassée de ${-e.joursRestants} j)` : e.joursRestants === 0 ? ' (aujourd’hui)' : ` (dans ${e.joursRestants} j)`);
  const corps = [
    ...(depassees.length ? ['Dépassées :', ...depassees.slice(0, 30).map(ligne), ''] : []),
    ...(urgentes.length > depassees.length ? [`Dans les ${alerteJours} prochains jours :`, ...urgentes.filter((e) => e.statut === 'proche').slice(0, 30).map(ligne), ''] : []),
    'Le détail et les actions (renouveler un contrat, confirmer une période d’essai…) sont dans Ressources humaines › Contrats et échéances.',
  ].join('\n');
  return { titre, corps };
}

async function destinatairesRH(tenantId) {
  return sequelize.query(
    `SELECT DISTINCT u.id, u.email FROM users u
       JOIN user_postes up ON up.user_id = u.id JOIN postes p ON p.id = up.poste_id AND p.code = 'rh'
      WHERE u.tenant_id = :t AND u.is_active`,
    { replacements: { t: tenantId }, type: QueryTypes.SELECT },
  );
}

/** Envoie le récapitulatif d'un établissement s'il n'est pas déjà parti aujourd'hui. Retourne le nombre de destinataires. */
export async function envoyerRecap(tenantId, { forcer = false } = {}) {
  const today = aujourdhui();
  const [p] = await sequelize.query('SELECT recap_le FROM rh_parametres WHERE tenant_id = :t', { replacements: { t: tenantId }, type: QueryTypes.SELECT });
  if (!forcer && p?.recap_le && String(p.recap_le).slice(0, 10) >= today) return 0;
  const reglesAvant = await getReglesEcheances(tenantId);
  if (!reglesAvant.recapHebdo) return 0;
  const { regles, echeances } = await listeEcheances(tenantId, { horizon: reglesAvant.alerteJours });
  const msg = texteRecap(echeances, regles.alerteJours);
  await sequelize.query(
    `INSERT INTO rh_parametres (tenant_id, recap_le, created_at, updated_at) VALUES (:t, :d, NOW(), NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET recap_le = EXCLUDED.recap_le`,
    { replacements: { t: tenantId, d: today } },
  );
  if (!msg) return 0;
  const dest = await destinatairesRH(tenantId);
  for (const u of dest) {
    sendPushNotification(u.id, {
      type: 'rh_echeances', title: msg.titre, body: 'Ouvrez Contrats et échéances pour le détail.', icon: '/favicon.ico', badge: '/favicon.ico',
      tag: `rh-echeances-${today}`, data: { url: '/rh/echeances', timestamp: Date.now() },
    }).catch(() => {});
    if (u.email) sendNotificationEmail(u.email, msg.titre, msg.corps, 'default', '/rh/echeances', { tenantId }).catch(() => {});
  }
  return dest.length;
}

/** Un tour : le lundi à partir de 7 h, chaque établissement qui a le module Personnel. */
export async function runRecapEcheances() {
  if (jourSemaineDouala() !== 'Mon' || heureDouala() < 7) return 0;
  let total = 0;
  try {
    const tenants = await Tenant.findAll({ where: { isActive: true }, attributes: ['id'] });
    for (const t of tenants) {
      if (!(await isModuleActive(t.id, 'personnel'))) continue;
      total += await tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', t.id);
        return envoyerRecap(t.id);
      }).catch((e) => { console.warn('[Échéances RH] récapitulatif :', e.message); return 0; });
    }
    if (total) console.info(`[Échéances RH] récapitulatif envoyé à ${total} destinataire(s)`);
  } catch (err) {
    console.warn('[Échéances RH] récapitulatif :', err.message);
  }
  return total;
}

export function startRecapEcheancesScheduler() {
  setTimeout(() => runRecapEcheances(), 4 * 60 * 1000);
  setInterval(() => runRecapEcheances(), 30 * 60 * 1000);
  console.info('[Échéances RH] ⏰ Récapitulatif du lundi (7 h, heure de Douala)');
}
