// backend/src/utils/commandesAlertes.js — Suivi des commandes fournisseurs,
// étape 4 (23/12/2026). Chaque matin (à partir de 7 h, heure de Douala), les
// membres de chaque service qui utilise le suivi reçoivent UN récapitulatif
// (notification + e-mail) s'il y a de NOUVELLES alertes : livraison en retard,
// facture échue ou bientôt due, avance de caisse à justifier, reliquat à rendre,
// paiement trouvé dans Sage à reporter. Une alerte déjà signalée ne l'est plus.
import { tenantNamespace } from '../config/database.js';
import { Tenant, Service, ServiceMember, User } from '../models/index.js';
import { CfAccesService, CfCommande, CfFournisseur, CfLigne, CfReception, CfFacture, CfCaisse } from '../models/CommandesFournisseurs.js';
import { calculerCommande, alertesCommandes, today } from './commandesFournisseurs.js';
import { isModuleActive } from './tenantModules.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';

const HEURE = 7;
const URL = '/commandes-fournisseurs';
const heureDouala = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Africa/Douala', hour: '2-digit', hour12: false }));

/** Commandes d'un service avec leurs calculs (comme la page). */
export async function commandesCalculees(serviceId) {
  const rows = await CfCommande.findAll({
    where: { serviceId },
    include: [
      { model: CfFournisseur, as: 'fournisseur', attributes: ['id', 'nom'] },
      { model: CfLigne, as: 'lignes' }, { model: CfReception, as: 'receptions' },
      { model: CfFacture, as: 'factures' }, { model: CfCaisse, as: 'caisse' },
    ],
  });
  return rows.map((r) => { const j = r.toJSON(); j.calc = calculerCommande(j); return j; });
}

async function prevenir(acces, { forcer = false } = {}) {
  const service = await Service.findByPk(acces.serviceId, { attributes: ['id', 'name'] });
  if (!service) return 0;
  const alertes = alertesCommandes(await commandesCalculees(service.id));
  const deja = acces.alertes?.envoyees || {};
  const nouvelles = alertes.filter((a) => forcer || !deja[a.cle]);
  const jour = today();
  // On garde seulement les alertes encore actives : une alerte résolue puis revenue sera de nouveau signalée
  const envoyees = Object.fromEntries(alertes.map((a) => [a.cle, deja[a.cle] || jour]));
  await acces.update({ alertes: { envoyees, dernierEnvoi: jour } });
  if (!nouvelles.length) return 0;

  const membres = await ServiceMember.findAll({ where: { serviceId: service.id, isActive: true }, attributes: ['userId'] });
  const users = await User.findAll({ where: { id: membres.map((m) => m.userId), isActive: true }, attributes: ['id', 'email'] });
  const titre = `📦 Suivi des commandes (${service.name}) : ${nouvelles.length} point${nouvelles.length > 1 ? 's' : ''} à voir`;
  const lignes = nouvelles.slice(0, 8).map((a) => `• ${a.numero}${a.fournisseur ? ` (${a.fournisseur})` : ''} — ${a.texte}`);
  if (nouvelles.length > 8) lignes.push(`… et ${nouvelles.length - 8} autre(s) dans la GED.`);
  const corps = lignes.join('\n');
  for (const u of users) {
    sendPushNotification(u.id, {
      type: 'commandes_alerte', title: titre, body: lignes.slice(0, 3).join('\n'), icon: '/favicon.ico', badge: '/favicon.ico',
      tag: `commandes-${service.id}-${jour}`, data: { url: URL, timestamp: Date.now() },
    }).catch(() => {});
    if (u.email) sendNotificationEmail(u.email, titre, corps, 'default', URL, { tenantId: acces.tenantId }).catch(() => {});
  }
  return nouvelles.length;
}

/** Un tour : chaque service activé, une fois par jour, à partir de 7 h. */
export async function runCommandesAlertes({ forcer = false } = {}) {
  if (!forcer && heureDouala() < HEURE) return;
  try {
    const tenants = await Tenant.findAll({ where: { isActive: true }, attributes: ['id'] });
    for (const t of tenants) {
      if (!(await isModuleActive(t.id, 'commandes'))) continue;
      await tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', t.id);
        const acces = await CfAccesService.findAll();
        for (const a of acces) {
          if (!forcer && a.alertes?.dernierEnvoi === today()) continue;
          const n = await prevenir(a, { forcer }).catch((e) => { console.warn('[Suivi des commandes] alertes :', e.message); return 0; });
          if (n) console.log(`[Suivi des commandes] ${n} alerte(s) envoyée(s) au service ${a.serviceId}`);
        }
      });
    }
  } catch (err) {
    console.warn('[Suivi des commandes] alertes :', err.message);
  }
}

export function startCommandesAlertesScheduler() {
  setTimeout(() => runCommandesAlertes(), 2 * 60 * 1000);
  setInterval(() => runCommandesAlertes(), 30 * 60 * 1000);
  console.log('[Suivi des commandes] ⏰ Alertes du matin (7 h, heure de Douala)');
}
