// backend/src/utils/espaceRH.js — Module RH, étape 1 (24/12/2026)
// L'Espace RH : la page d'accueil du RH (poste « rh »), de la saisie du
// personnel (poste « employes_saisie ») et des administrateurs.
//  - demandes RH en cours, avec l'échéance de l'étape en attente ;
//  - demandes expirées faute de réponse (30 derniers jours), à relancer ;
//  - effectif par service ;
//  - rappels chaque matin aux validateurs dont une demande RH va expirer.
import { QueryTypes } from 'sequelize';
import sequelize, { tenantNamespace } from '../config/database.js';
import { Tenant } from '../models/index.js';
import { getTenantSettings } from './tenantSettings.js';
import { userHasPoste } from './posteResolver.js';
import { isModuleActive } from './tenantModules.js';
import { sendPushNotification } from '../services/pushNotificationService.js';
import { sendNotificationEmail } from './mailer.js';

/** Documents qui passent par le RH. */
export const CATEGORIES_DEMANDES_RH = [
  'Demande de permission',
  'Demande de permutation',
  "Demande d'explication",
  'Attestation de départ en congé annuel',
  'Bon de prise en charge',
  "Certificat d'aptitude",
];

const JOURS_RAPPEL = 2; // rappel à partir de 2 jours avant l'échéance
const HEURE_RAPPEL = 7;
const TZ = 'Africa/Douala';
export const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const heureDouala = () => Number(new Date().toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }));
const debutDuMois = () => `${aujourdhui().slice(0, 7)}-01`;

/** Qui peut ouvrir l'Espace RH, et quelles parties. */
export async function accesRH(user) {
  const admin = ['admin', 'superadmin'].includes(user?.role);
  const rh = admin || await userHasPoste(user.id, 'rh');
  const saisie = rh || await userHasPoste(user.id, 'employes_saisie');
  return { admin, rh, saisie, acces: saisie };
}

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const nom = (prenom, nomFamille) => [nomFamille, prenom].filter(Boolean).join(' ') || null;

/** Demandes RH dont une étape attend une réponse. */
async function demandesEnCours(t, userId) {
  const rows = await q(`
    SELECT w.id AS workflow_id, w.step, w.deadline_at, COALESCE(w.assigned_at, w.created_at) AS depuis,
           w.validator_id, w.is_substituted, ps.name AS service_pool,
           d.id AS document_id, d.title, d.category, d.created_at AS cree_le,
           cu.first_name AS dem_prenom, cu.last_name AS dem_nom,
           vu.first_name AS val_prenom, vu.last_name AS val_nom,
           (SELECT COUNT(*) FROM workflows x WHERE x.document_id = d.id AND x.status <> 'expired') AS etapes
      FROM workflows w
      JOIN documents d ON d.id = w.document_id
      LEFT JOIN users cu ON cu.id = d.user_id
      LEFT JOIN users vu ON vu.id = w.validator_id
      LEFT JOIN services ps ON ps.id = w.pool_service_id
     WHERE w.tenant_id = :t AND w.status = 'pending' AND d.category IN (:cats)
     ORDER BY w.deadline_at ASC NULLS LAST
     LIMIT 300`, { t, cats: CATEGORIES_DEMANDES_RH });
  const maintenant = Date.now();
  return rows.map((r) => ({
    workflowId: r.workflow_id,
    documentId: r.document_id,
    titre: r.title,
    categorie: r.category,
    demandeur: nom(r.dem_prenom, r.dem_nom),
    validateur: nom(r.val_prenom, r.val_nom) || (r.service_pool ? `Service ${r.service_pool}` : null),
    pourMoi: r.validator_id === userId,
    remplacant: !!r.is_substituted,
    etape: r.step,
    etapes: Number(r.etapes) || r.step,
    creeLe: r.cree_le,
    depuis: r.depuis,
    echeance: r.deadline_at,
    joursRestants: r.deadline_at ? Math.ceil((new Date(r.deadline_at).getTime() - maintenant) / 86400000) : null,
  }));
}

/** Demandes RH remises en brouillon par l'expiration (30 derniers jours), pas encore refaites. */
async function demandesExpirees(t) {
  const rows = await q(`
    SELECT DISTINCT ON (d.id) d.id AS document_id, d.title, d.category, w.updated_at AS expire_le,
           cu.first_name AS dem_prenom, cu.last_name AS dem_nom,
           vu.first_name AS val_prenom, vu.last_name AS val_nom
      FROM workflows w
      JOIN documents d ON d.id = w.document_id
      LEFT JOIN users cu ON cu.id = d.user_id
      LEFT JOIN users vu ON vu.id = w.validator_id
     WHERE w.tenant_id = :t AND w.status = 'expired' AND w.comment LIKE 'Délai%'
       AND w.updated_at >= NOW() - INTERVAL '30 days'
       AND d.category IN (:cats) AND d.status = 'draft'
     ORDER BY d.id, w.updated_at DESC`, { t, cats: CATEGORIES_DEMANDES_RH });
  return rows
    .map((r) => ({
      documentId: r.document_id, titre: r.title, categorie: r.category, expireLe: r.expire_le,
      demandeur: nom(r.dem_prenom, r.dem_nom), bloqueeChez: nom(r.val_prenom, r.val_nom),
    }))
    .sort((a, b) => new Date(b.expireLe) - new Date(a.expireLe));
}

/** Demandes RH créées ce mois-ci, par état. */
async function chiffresDuMois(t) {
  const [r] = await q(`
    SELECT COUNT(*) AS creees,
           COUNT(*) FILTER (WHERE d.status = 'approved') AS signees,
           COUNT(*) FILTER (WHERE d.status = 'rejected') AS refusees,
           COUNT(*) FILTER (WHERE d.status = 'draft' AND EXISTS (
             SELECT 1 FROM workflows w WHERE w.document_id = d.id AND w.status = 'expired' AND w.comment LIKE 'Délai%'
           )) AS expirees
      FROM documents d
     WHERE d.tenant_id = :t AND d.category IN (:cats) AND d.created_at >= :debut`,
  { t, cats: CATEGORIES_DEMANDES_RH, debut: debutDuMois() });
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v) || 0]));
}

/** Effectif actif, par service. */
async function effectif(t) {
  const parService = await q(`
    SELECT COALESCE(s.name, 'Sans service') AS service, COUNT(*) AS n
      FROM employees e LEFT JOIN services s ON s.id = e.service_id
     WHERE e.tenant_id = :t AND e.is_active
     GROUP BY 1 ORDER BY 2 DESC, 1`, { t });
  const [tot] = await q(`
    SELECT COUNT(*) FILTER (WHERE is_active) AS actifs,
           COUNT(*) FILTER (WHERE is_active AND user_id IS NULL) AS sans_compte,
           COUNT(*) FILTER (WHERE is_active AND (categorie IS NULL OR categorie = '')) AS sans_categorie,
           COUNT(*) FILTER (WHERE is_active AND created_at >= :debut) AS ajoutes_ce_mois
      FROM employees WHERE tenant_id = :t`, { t, debut: debutDuMois() });
  return {
    actifs: Number(tot.actifs) || 0,
    sansCompte: Number(tot.sans_compte) || 0,
    sansCategorie: Number(tot.sans_categorie) || 0,
    ajoutesCeMois: Number(tot.ajoutes_ce_mois) || 0,
    parService: parService.map((r) => ({ service: r.service, n: Number(r.n) })),
  };
}

/** Titulaires du poste RH sans remplaçant : leurs demandes expirent pendant leurs absences. */
async function rhSansRemplacant(t) {
  return q(`
    SELECT u.id, u.first_name, u.last_name, u.is_absent
      FROM postes p JOIN user_postes up ON up.poste_id = p.id JOIN users u ON u.id = up.user_id
     WHERE p.tenant_id = :t AND p.code = 'rh' AND u.is_active AND u.substitute_id IS NULL`, { t })
    .then((rows) => rows.map((r) => ({ id: r.id, nom: nom(r.first_name, r.last_name), absent: !!r.is_absent })));
}

/** Tout ce qu'affiche l'Espace RH, selon les droits de l'utilisateur. */
export async function donneesEspaceRH(tenantId, user, droits) {
  const out = { droits, effectif: await effectif(tenantId) };
  if (droits.rh) {
    const [enCours, expirees, mois, sansRemplacant] = await Promise.all([
      demandesEnCours(tenantId, user.id), demandesExpirees(tenantId), chiffresDuMois(tenantId), rhSansRemplacant(tenantId),
    ]);
    const { workflowDeadlineDays } = await getTenantSettings(tenantId);
    Object.assign(out, { enCours, expirees, mois, sansRemplacant, delaiJours: workflowDeadlineDays });
  }
  return out;
}

// ── Rappels avant expiration ────────────────────────────────────────────────

/** Étapes RH en attente qui expirent dans moins de JOURS_RAPPEL jours et n'ont pas eu leur rappel du jour. */
export async function etapesARappeler(tenantId) {
  return q(`
    SELECT w.id, w.deadline_at, w.validator_id, d.title, d.category,
           cu.first_name AS dem_prenom, cu.last_name AS dem_nom, vu.email
      FROM workflows w
      JOIN documents d ON d.id = w.document_id
      JOIN users vu ON vu.id = w.validator_id AND vu.is_active
      LEFT JOIN users cu ON cu.id = d.user_id
     WHERE w.tenant_id = :t AND w.status = 'pending' AND d.category IN (:cats)
       AND w.deadline_at IS NOT NULL AND w.deadline_at <= NOW() + (:jours || ' days')::interval
       AND (w.rappel_le IS NULL OR w.rappel_le < :jour)`,
  { t: tenantId, cats: CATEGORIES_DEMANDES_RH, jours: String(JOURS_RAPPEL), jour: aujourdhui() });
}

const dateFr = (d) => new Date(d).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });

async function rappelerTenant(tenantId) {
  const etapes = await etapesARappeler(tenantId);
  for (const e of etapes) {
    const demandeur = nom(e.dem_prenom, e.dem_nom);
    const titre = `⏰ À signer avant ${dateFr(e.deadline_at)} : ${e.category}${demandeur ? ` de ${demandeur}` : ''}`;
    const corps = `La demande « ${e.title} » attend votre réponse.\n`
      + `Sans réponse d'ici ${dateFr(e.deadline_at)}, elle sera annulée et ${demandeur || 'le demandeur'} devra la refaire.\n\n`
      + 'Ouvrez « Mes tâches » dans la GED pour la traiter.';
    sendPushNotification(e.validator_id, {
      type: 'rh_rappel', title: titre, body: `« ${e.title} »`, icon: '/favicon.ico', badge: '/favicon.ico',
      tag: `rh-rappel-${e.id}`, data: { url: '/my-tasks', timestamp: Date.now() },
    }).catch(() => {});
    if (e.email) sendNotificationEmail(e.email, titre, corps, 'default', '/my-tasks', { tenantId }).catch(() => {});
    await sequelize.query('UPDATE workflows SET rappel_le = :jour WHERE id = :id', { replacements: { jour: aujourdhui(), id: e.id } });
  }
  return etapes.length;
}

/** Un tour : chaque établissement qui a le module Personnel, à partir de 7 h. */
export async function runRappelsRH({ forcer = false } = {}) {
  if (!forcer && heureDouala() < HEURE_RAPPEL) return 0;
  let total = 0;
  try {
    const tenants = await Tenant.findAll({ where: { isActive: true }, attributes: ['id'] });
    for (const t of tenants) {
      if (!(await isModuleActive(t.id, 'personnel'))) continue;
      const n = await tenantNamespace.runPromise(async () => {
        tenantNamespace.set('tenantId', t.id);
        return rappelerTenant(t.id);
      }).catch((e) => { console.warn('[Espace RH] rappels :', e.message); return 0; });
      if (n) console.info(`[Espace RH] ${n} rappel(s) envoyé(s) avant expiration`);
      total += n;
    }
  } catch (err) {
    console.warn('[Espace RH] rappels :', err.message);
  }
  return total;
}

export function startRappelsRHScheduler() {
  setTimeout(() => runRappelsRH(), 3 * 60 * 1000);
  setInterval(() => runRappelsRH(), 30 * 60 * 1000);
  console.info('[Espace RH] ⏰ Rappels avant expiration (7 h, heure de Douala)');
}
