// backend/src/utils/dtTableauDeBord.js
// Tableau de bord des demandes de travaux d'un service technique (25/12/2026) :
// ce qui est ouvert, les délais, les retards selon la priorité, les motifs de
// blocage, le travail par technicien, les rapports et confirmations.
// Lecture seule. On regarde, pour chaque demande, sa dernière étape « service ».
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { ServiceMember, Service } from '../models/index.js';
import { getUserPosteCodes } from './posteResolver.js';
import { PRIORITES, prioriteDe } from './dtPriorite.js';
import { MOTIFS_BLOCAGE } from './dtSuiviTechnique.js';
import { RESULTATS } from './dtIntervention.js';

export const SERVICES_TECHNIQUES = {
  Biomedical: ['biomedical'],
  MG: ['mg', 'moyens generaux'],
  Informatique: ['informatique'],
};
const sansAccents = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Qui voit le tableau : admin, poste « kanban », direction, ou membre du service. */
export async function peutVoirTableau(user, serviceType) {
  if (['admin', 'superadmin', 'director'].includes(user.role)) return true;
  const postes = user.postes || await getUserPosteCodes(user.id).catch(() => []);
  if (postes.includes('kanban')) return true;
  const noms = SERVICES_TECHNIQUES[serviceType] || [];
  const membre = await ServiceMember.findAll({
    where: { userId: user.id, isActive: true },
    include: [{ model: Service, as: 'service', attributes: ['name'] }],
  }).catch(() => []);
  return membre.some((m) => noms.includes(sansAccents(m.service?.name)));
}

const JOUR = 86400000;
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const moyenne = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const arrondi = (x, d = 1) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);
const mois = (d) => new Date(d).toISOString().slice(0, 7);
// Motif d'une demande bloquée ; pour les pauses d'avant les motifs, déduit du commentaire
const motifBlocage = (r) => {
  const m = r.metadata?.blocage?.motif;
  if (m) return MOTIFS_BLOCAGE[m] || 'Motif non précisé';
  if (/fiche de suivi/i.test(r.comment || '')) return MOTIFS_BLOCAGE.fiche;
  if (/demande de besoin/i.test(r.comment || '')) return MOTIFS_BLOCAGE.besoin;
  return 'Motif non précisé';
};

/**
 * Calcul pur (testable) à partir des lignes : une par demande, avec sa
 * dernière étape « service ».
 * @param rows [{ documentId, title, status, assignedAt, createdAt, prisEnChargeAt, validatedAt, validatorId, validateur, metadata }]
 */
export function calculerTableau(rows, { depuis, maintenant = new Date() } = {}) {
  const t0 = depuis ? new Date(depuis).getTime() : 0;
  const now = maintenant.getTime();
  const arrivee = (r) => new Date(r.assignedAt || r.createdAt).getTime();
  const dansPeriode = (d) => d && new Date(d).getTime() >= t0;

  const ouvertes = rows.filter((r) => r.status === 'pending' || r.status === 'en_pause');
  const etatDe = (r) => (r.status === 'en_pause' ? 'bloque' : r.prisEnChargeAt ? 'en_cours' : 'a_faire');
  const conf = (r) => r.metadata?.confirmation?.statut || null;

  const enCours = {
    aFaire: ouvertes.filter((r) => etatDe(r) === 'a_faire').length,
    enCours: ouvertes.filter((r) => etatDe(r) === 'en_cours').length,
    bloquees: ouvertes.filter((r) => etatDe(r) === 'bloque').length,
    aConfirmer: rows.filter((r) => r.status === 'approved' && conf(r) === 'attendue').length,
    contestees: rows.filter((r) => r.status === 'approved' && conf(r) === 'refusee').length,
  };

  // Retards : âge depuis l'arrivée au service, au-delà du seuil de la priorité
  const retards = ouvertes
    .map((r) => {
      const p = prioriteDe(r.metadata);
      const jours = (now - arrivee(r)) / JOUR;
      return { r, p, jours };
    })
    .filter(({ p, jours }) => jours > PRIORITES[p].retardApresJours)
    .sort((a, b) => b.jours - a.jours)
    .map(({ r, p, jours }) => ({
      documentId: r.documentId, title: r.title, service: r.metadata?.service || null, motif: r.metadata?.motif || null,
      priorite: p, etat: etatDe(r), chez: etatDe(r) === 'a_faire' ? null : r.validateur, depuisJours: Math.floor(jours),
      blocage: r.status === 'en_pause' ? motifBlocage(r) : null,
    }));

  const parPriorite = Object.fromEntries(Object.keys(PRIORITES).map((p) => [p, { ouvertes: 0, retard: 0 }]));
  for (const r of ouvertes) parPriorite[prioriteDe(r.metadata)].ouvertes++;
  for (const x of retards) parPriorite[x.priorite].retard++;

  const blocages = {};
  for (const r of ouvertes.filter((x) => x.status === 'en_pause')) {
    const k = motifBlocage(r);
    blocages[k] = (blocages[k] || 0) + 1;
  }

  // Période
  const recues = rows.filter((r) => r.status !== 'queued' && arrivee(r) >= t0);
  const terminees = rows.filter((r) => r.status === 'approved' && dansPeriode(r.validatedAt));
  const rejetees = rows.filter((r) => r.status === 'rejected' && dansPeriode(r.validatedAt)).length;
  const priseH = terminees.concat(ouvertes)
    .filter((r) => r.prisEnChargeAt && dansPeriode(r.prisEnChargeAt))
    .map((r) => Math.max(0, (new Date(r.prisEnChargeAt) - arrivee(r)) / 3600000));
  const traitementJ = terminees.map((r) => Math.max(0, (new Date(r.validatedAt) - arrivee(r)) / JOUR));

  const techniciens = new Map();
  const tech = (id, nom) => {
    if (!techniciens.has(id)) techniciens.set(id, { id, nom: nom || '—', enCours: 0, bloquees: 0, terminees: 0, minutes: 0, contestees: 0 });
    return techniciens.get(id);
  };
  for (const r of ouvertes) if (r.prisEnChargeAt && r.validatorId) tech(r.validatorId, r.validateur)[r.status === 'en_pause' ? 'bloquees' : 'enCours']++;
  for (const r of terminees) {
    if (!r.validatorId) continue;
    const x = tech(r.validatorId, r.validateur);
    x.terminees++;
    for (const i of r.metadata?.interventions || []) if (i.par === r.validatorId && dansPeriode(i.le)) x.minutes += i.dureeMinutes || 0;
    x.contestees += (r.metadata?.confirmations || []).filter((c) => c.statut === 'refusee' && dansPeriode(c.le)).length;
  }

  const resultats = Object.fromEntries(Object.keys(RESULTATS).map((k) => [k, 0]));
  let sansRapport = 0;
  for (const r of terminees) {
    const res = r.metadata?.intervention?.resultat;
    if (res && res in resultats) resultats[res]++; else sansRapport++;
  }
  const confirmations = { confirmees: 0, auto: 0, contestees: 0 };
  for (const r of rows) {
    for (const c of r.metadata?.confirmations || []) {
      if (!dansPeriode(c.le)) continue;
      if (c.statut === 'refusee') confirmations.contestees++;
      else if (c.auto) confirmations.auto++;
      else confirmations.confirmees++;
    }
  }

  const demandeurs = {};
  for (const r of recues) {
    const k = r.metadata?.service || 'Non précisé';
    demandeurs[k] = (demandeurs[k] || 0) + 1;
  }

  // 12 derniers mois : reçues / terminées
  const debut = new Date(maintenant); debut.setUTCMonth(debut.getUTCMonth() - 11, 1);
  const parMois = [];
  for (let d = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth(), 1)); d <= maintenant; d.setUTCMonth(d.getUTCMonth() + 1)) {
    parMois.push({ mois: d.toISOString().slice(0, 7), recues: 0, terminees: 0 });
  }
  const idx = Object.fromEntries(parMois.map((m, i) => [m.mois, i]));
  for (const r of rows) {
    if (r.status !== 'queued') { const i = idx[mois(arrivee(r))]; if (i !== undefined) parMois[i].recues++; }
    if (r.status === 'approved' && r.validatedAt) { const i = idx[mois(r.validatedAt)]; if (i !== undefined) parMois[i].terminees++; }
  }

  return {
    enCours,
    periode: {
      recues: recues.length, terminees: terminees.length, rejetees,
      priseEnChargeHeures: { mediane: arrondi(median(priseH)), moyenne: arrondi(moyenne(priseH)) },
      traitementJours: { mediane: arrondi(median(traitementJ)), moyenne: arrondi(moyenne(traitementJ)) },
      resultats, sansRapport, confirmations,
    },
    parPriorite,
    retards: retards.slice(0, 50),
    totalRetards: retards.length,
    blocages: Object.entries(blocages).map(([motif, n]) => ({ motif, n })).sort((a, b) => b.n - a.n),
    techniciens: [...techniciens.values()].sort((a, b) => b.terminees - a.terminees || b.enCours - a.enCours),
    demandeurs: Object.entries(demandeurs).map(([service, n]) => ({ service, n })).sort((a, b) => b.n - a.n).slice(0, 10),
    parMois,
  };
}

/** Lignes de la base : la dernière étape « service » de chaque demande du type. */
export async function lignesTableau(tenantId, serviceType) {
  const rows = await sequelize.query(`
    SELECT DISTINCT ON (w.document_id)
           w.document_id AS "documentId", d.title, w.status, w.assigned_at AS "assignedAt", w.created_at AS "createdAt",
           w.pris_en_charge_at AS "prisEnChargeAt", w.comment, w.validated_at AS "validatedAt", w.validator_id AS "validatorId",
           NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), '') AS validateur, d.metadata
      FROM workflows w
      JOIN documents d ON d.id = w.document_id
      LEFT JOIN users u ON u.id = w.validator_id
     WHERE d.tenant_id = :t AND d.category = 'Demande de travaux' AND d.metadata->>'type' = :type
       AND w.pool_service_id IS NOT NULL
     ORDER BY w.document_id, w.created_at DESC, w.step DESC`,
  { replacements: { t: tenantId, type: serviceType }, type: QueryTypes.SELECT });
  return rows;
}
