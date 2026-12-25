// backend/src/utils/dtRelances.js
// Demandes de travaux : relances au lieu de l'expiration (25/12/2026).
//
// Une demande de travaux n'expire plus (cf. workflowAutoExpire.js). À la place,
// chaque matin à partir de 7 h (heure de Douala) :
//   - une étape en attente depuis 2 jours ou plus est relancée, puis tous les
//     2 jours : à son validateur, ou à tout le service si personne ne l'a prise ;
//   - à partir de 7 jours, l'auteur de la demande est aussi prévenu ;
//   - une demande en attente (bloquée) dont la date de reprise prévue est passée
//     est rappelée à la personne qui la traite.
// workflows.rappel_le garde le jour de la dernière relance.
import { QueryTypes } from 'sequelize';
import sequelize, { tenantNamespace } from '../config/database.js';
import { Tenant } from '../models/index.js';
import { isModuleActive } from './tenantModules.js';
import { poolMembers } from './workflowPool.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';
import { MOTIFS_BLOCAGE } from './dtSuiviTechnique.js';
import { suivreConfirmations } from './dtIntervention.js';
import { reglesPriorite, PRIORITES } from './dtPriorite.js';

const HEURE_RELANCE = 7;
const TZ = 'Africa/Douala';
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const heureDouala = () => Number(new Date().toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }));
const nom = (p, n) => `${p || ''} ${n || ''}`.trim();
const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

/** Nombre de jours entiers écoulés depuis une date. */
export const joursDepuis = (date, maintenant = new Date()) => Math.floor((maintenant - new Date(date)) / 86400000);

/**
 * Faut-il relancer aujourd'hui ? Selon la priorité (utils/dtPriorite.js) :
 * normale = attente ≥ 2 jours puis tous les 2 jours ; urgente = ≥ 4 h puis
 * chaque jour ; programmable = ≥ 7 jours puis chaque semaine.
 */
export function aRelancer({ assignedAt, rappelLe }, jour = aujourdhui(), maintenant = new Date(), regles = PRIORITES.normale) {
  if (!assignedAt || (maintenant - new Date(assignedAt)) / 3600000 < regles.premiereRelanceHeures) return false;
  if (!rappelLe) return true;
  const ecart = Math.round((Date.parse(`${jour}T00:00:00Z`) - Date.parse(`${String(rappelLe).slice(0, 10)}T00:00:00Z`)) / 86400000);
  return ecart >= regles.intervalleJours;
}

const attente = (date) => {
  const h = Math.floor((Date.now() - new Date(date)) / 3600000);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} jours`;
};

async function prevenir(user, titre, corps, tenantId, tag) {
  sendPushNotification(user.id, {
    type: 'dt_relance', title: titre, body: corps.split('\n')[0], icon: '/favicon.ico', badge: '/favicon.ico',
    tag, data: { url: '/my-tasks', timestamp: Date.now() },
  }).catch(() => {});
  if (user.email) sendNotificationEmail(user.email, titre, corps, 'default', '/my-tasks', { tenantId }).catch(() => {});
}

async function relancerTenant(tenantId) {
  const jour = aujourdhui();
  const etapes = await q(`
    SELECT w.id, w.status, w.validator_id, w.pool_service_id, w.pris_en_charge_at, w.assigned_at, w.rappel_le,
           d.id AS document_id, d.title, d.metadata, d.user_id,
           vu.first_name AS v_prenom, vu.last_name AS v_nom, vu.email AS v_email,
           au.first_name AS a_prenom, au.last_name AS a_nom, au.email AS a_email, au.is_active AS a_actif,
           s.name AS service
      FROM workflows w
      JOIN documents d ON d.id = w.document_id
      JOIN users vu ON vu.id = w.validator_id
      LEFT JOIN users au ON au.id = d.user_id
      LEFT JOIN services s ON s.id = w.pool_service_id
     WHERE w.tenant_id = :t AND d.category = 'Demande de travaux'
       AND (w.status = 'pending' OR (w.status = 'en_pause' AND d.metadata->'blocage'->>'reprisePrevue' <= :jour))`,
  { t: tenantId, jour });

  let n = 0;
  for (const e of etapes) {
    const enPause = e.status === 'en_pause';
    // Bloquée : rappel dès la date de reprise prévue (filtrée en SQL), puis tous les 2 jours
    const regles = reglesPriorite(e.metadata);
    const pret = enPause
      ? aRelancer({ assignedAt: new Date(0), rappelLe: e.rappel_le }, jour)
      : aRelancer({ assignedAt: e.assigned_at, rappelLe: e.rappel_le }, jour, new Date(), regles);
    if (!pret) continue;

    const jours = joursDepuis(e.assigned_at);
    const validateur = { id: e.validator_id, email: e.v_email };
    const nonPrise = e.pool_service_id && !e.pris_en_charge_at;
    const destinataires = nonPrise ? await poolMembers(e.pool_service_id) : [validateur];
    const demandeur = e.metadata?.demandeur || nom(e.a_prenom, e.a_nom);

    if (enPause) {
      const b = e.metadata?.blocage || {};
      const titre = `⏰ Demande en attente à reprendre : ${e.title}`;
      const corps = `La date de reprise prévue (${new Date(`${b.reprisePrevue}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}) est passée.\n`
        + `Motif de l'attente : ${MOTIFS_BLOCAGE[b.motif] || b.motif || 'non précisé'}${b.precision ? ` — ${b.precision}` : ''}.\n\n`
        + 'Ouvrez « Mes tâches » : reprenez la demande, ou remettez-la en attente avec une nouvelle date.';
      for (const u of destinataires) await prevenir(u, titre, corps, tenantId, `dt-reprise-${e.id}`);
    } else {
      const ou = nonPrise ? `au service ${e.service || ''}`.trim() : `chez ${nom(e.v_prenom, e.v_nom) || 'le validateur'}`;
      const urgent = e.metadata?.priorite === 'urgente';
      const titre = `${urgent ? '🚨 URGENT — ' : '⏰ '}Demande de travaux en attente depuis ${attente(e.assigned_at)} : ${e.title}`;
      const corps = `La demande${urgent ? ' URGENTE' : ''} « ${e.title} »${demandeur ? ` de ${demandeur}` : ''} attend ${ou} depuis ${attente(e.assigned_at)}.\n`
        + (nonPrise ? 'Personne du service ne l’a encore prise : cliquez « Je la prends » dans « Mes tâches ».\n' : 'Ouvrez « Mes tâches » pour la traiter, ou mettez-la en attente avec son motif.\n');
      for (const u of destinataires) await prevenir(u, titre, corps, tenantId, `dt-relance-${e.id}`);
      // À partir de 7 jours, l'auteur de la demande sait où elle en est
      if (jours >= regles.auteurApresJours && e.user_id && e.a_actif !== false && !destinataires.some(u => u.id === e.user_id)) {
        await prevenir({ id: e.user_id, email: e.a_email },
          `ℹ️ Votre demande de travaux attend depuis ${jours} jours`,
          `Votre demande « ${e.title} » attend ${ou} depuis ${jours} jours. Une relance vient de lui être envoyée.`,
          tenantId, `dt-auteur-${e.id}`);
      }
    }
    await sequelize.query('UPDATE workflows SET rappel_le = :jour WHERE id = :id', { replacements: { jour, id: e.id } });
    n++;
  }
  return n;
}

/** Un tour : chaque établissement qui a le module Demandes de travaux, à partir de 7 h. */
export async function runRelancesDT({ forcer = false } = {}) {
  if (!forcer && heureDouala() < HEURE_RELANCE) return 0;
  let total = 0;
  try {
    const tenants = await Tenant.findAll({ where: { isActive: true }, attributes: ['id'] });
    for (const t of tenants) {
      if (!(await isModuleActive(t.id, 'travaux'))) continue;
      const n = await tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', t.id);
        // Confirmation des travaux : rappel à 3 jours, acceptée d'office à 7
        const c = await suivreConfirmations(t.id).catch((e) => { console.warn('[Demandes de travaux] confirmations :', e.message); return 0; });
        return (await relancerTenant(t.id)) + c;
      }).catch((e) => { console.warn('[Demandes de travaux] relances :', e.message); return 0; });
      if (n) console.info(`[Demandes de travaux] ${n} relance(s) envoyée(s)`);
      total += n;
    }
  } catch (err) {
    console.warn('[Demandes de travaux] relances :', err.message);
  }
  return total;
}

export function startRelancesDTScheduler() {
  setTimeout(() => runRelancesDT(), 4 * 60 * 1000);
  setInterval(() => runRelancesDT(), 30 * 60 * 1000);
  console.info('[Demandes de travaux] ⏰ Relances (7 h, heure de Douala) au lieu de l’expiration');
}
