// backend/src/utils/pieceCaisseRelances.js
// Pièces de caisse : relances au lieu de l'expiration (30/12/2026).
//
// Une pièce déjà signée par quelqu'un (le DG le plus souvent) ne repasse plus en
// brouillon quand la personne suivante tarde (cf. workflowAutoExpire.js) : elle
// reste « En validation ». À la place, chaque matin à partir de 7 h (Douala),
// chaque personne reçoit UN message groupé pour ses pièces dont le délai est
// dépassé, puis un rappel tous les 2 jours. workflows.rappel_le garde la date.
import { QueryTypes } from 'sequelize';
import sequelize, { tenantNamespace } from '../config/database.js';
import { Tenant } from '../models/index.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';
import { currentCycleSteps } from './workflowEngine.js';

export const PC_CATEGORY = 'Pièce de caisse';
const HEURE_RELANCE = 7;
const INTERVALLE_JOURS = 2;
const TITRES_MAX = 15;
const TZ = 'Africa/Douala';
const jourDouala = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const heureDouala = () => Number(new Date().toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }));

/** Pièce de caisse dont le circuit en cours a déjà une signature : elle n'expire plus. */
export const gardeSesSignatures = (document, steps) => document?.category === PC_CATEGORY
  && currentCycleSteps(steps).some((s) => s.status === 'approved');

/** Regroupe les étapes en retard par personne. */
export function grouperParPersonne(etapes) {
  const par = new Map();
  for (const e of etapes) {
    const g = par.get(e.validator_id) || { id: e.validator_id, prenom: e.first_name, email: e.email, etapes: [] };
    g.etapes.push(e);
    par.set(e.validator_id, g);
  }
  return [...par.values()];
}

async function relancerTenant(tenantId) {
  const jour = jourDouala();
  const limite = jourDouala(new Date(Date.now() - INTERVALLE_JOURS * 86400000));
  const etapes = await sequelize.query(`
    SELECT w.id, w.validator_id, d.title, u.first_name, u.email
      FROM workflows w
      JOIN documents d ON d.id = w.document_id
      JOIN users u ON u.id = w.validator_id
     WHERE w.tenant_id = :t AND d.category = :cat AND w.status = 'pending' AND u.is_active = true
       AND w.deadline_at < NOW() AND (w.rappel_le IS NULL OR w.rappel_le <= :limite)
     ORDER BY w.assigned_at`, { replacements: { t: tenantId, cat: PC_CATEGORY, limite }, type: QueryTypes.SELECT });
  for (const p of grouperParPersonne(etapes)) {
    const n = p.etapes.length;
    const titre = n > 1 ? `⏰ ${n} pièces de caisse attendent votre signature` : '⏰ Une pièce de caisse attend votre signature';
    const reste = n - TITRES_MAX;
    const corps = `Bonjour ${p.prenom || ''},\n\n`
      + `${n > 1 ? 'Ces pièces de caisse sont déjà signées et n’attendent plus que vous' : 'Cette pièce de caisse est déjà signée et n’attend plus que vous'} :\n`
      + p.etapes.slice(0, TITRES_MAX).map((e) => `- ${e.title}`).join('\n')
      + (reste > 0 ? `\n… et ${reste} autre(s).` : '')
      + '\n\nOuvrez « Mes tâches » pour les signer, ou les refuser avec un motif.';
    sendPushNotification(p.id, {
      type: 'pc_relance', title: titre, body: 'Ouvrez « Mes tâches » pour signer ou refuser.', icon: '/favicon.ico', badge: '/favicon.ico',
      tag: `pc-relance-${p.id}`, data: { url: '/my-tasks', timestamp: Date.now() },
    }).catch(() => {});
    if (p.email) sendNotificationEmail(p.email, titre, corps, 'default', '/my-tasks', { tenantId }).catch(() => {});
    await sequelize.query('UPDATE workflows SET rappel_le = :jour WHERE id IN (:ids)', { replacements: { jour, ids: p.etapes.map((e) => e.id) } });
  }
  return etapes.length;
}

/** Un tour de relances, à partir de 7 h. → nombre d'étapes relancées */
export async function runRelancesPC({ forcer = false } = {}) {
  if (!forcer && heureDouala() < HEURE_RELANCE) return 0;
  let total = 0;
  try {
    for (const t of await Tenant.findAll({ where: { isActive: true }, attributes: ['id'] })) {
      total += await tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', t.id);
        return relancerTenant(t.id);
      }).catch((e) => { console.warn('[Pièces de caisse] relances :', e.message); return 0; });
    }
    if (total) console.info(`[Pièces de caisse] ${total} étape(s) en retard relancée(s)`);
  } catch (err) {
    console.warn('[Pièces de caisse] relances :', err.message);
  }
  return total;
}

export function startRelancesPCScheduler() {
  setTimeout(() => runRelancesPC(), 5 * 60 * 1000);
  setInterval(() => runRelancesPC(), 30 * 60 * 1000);
  console.info('[Pièces de caisse] ⏰ Relances (7 h, heure de Douala) au lieu de l’expiration');
}
