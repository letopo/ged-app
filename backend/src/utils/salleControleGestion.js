// backend/src/utils/salleControleGestion.js — « Salle de contrôle », étape 3 :
// personnel et caisse.
//
// Les règles sont celles des pages concernées, pour afficher les mêmes nombres :
//   - absences : registre du RH et permissions signées (utils/absences.js) ;
//   - échéances : contrats, visites médicales… (utils/echeances.js) ;
//   - caisse : lignes et reports du Brouillard de caisse, rubriques des folios.
// Absences et caisse sont datées : le passé est exact. L'effectif et les
// échéances n'ont pas d'historique : seule leur valeur du jour sort.
// Ni nom de personne, ni motif d'absence, ni libellé de dépense ne sort d'ici.
import sequelize from '../config/database.js';
import { absencesPeriode } from './absences.js';
import { isoJour, nbJours } from './brouillardCaisse.js';
import { jourChome } from './caissePermanence.js';
import { listeEcheances } from './echeances.js';
import { joursPeriode } from './salleControleActivite.js';

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });
const SANS_SERVICE = 'Sans service';
const HORIZON_JOURS = 90; // comme la page Contrats et échéances

export async function calculerPersonnel(tenantId, periodes) {
  const P = periodes.map(joursPeriode);
  const [agents, absences, { echeances, sansVisite, contratsSansFin, regles }] = await Promise.all([
    q(`SELECT e.id, COALESCE(NULLIF(TRIM(s.name), ''), :sans) AS service
         FROM employees e LEFT JOIN services s ON s.id = e.service_id
        WHERE e.tenant_id = :t AND e.is_active`, { t: tenantId, sans: SANS_SERVICE }),
    absencesPeriode(tenantId, { du: P[0].ja, au: P[P.length - 1].j }),
    listeEcheances(tenantId, { horizon: HORIZON_JOURS }),
  ]);
  const serviceDe = new Map(agents.map((a) => [a.id, a.service]));
  const services = new Map();
  const ligne = (nom) => {
    if (!services.has(nom)) services.set(nom, { service: nom, total: 0, depassees: 0, proches: 0, aVenir: 0, sansVisite: 0, types: {} });
    return services.get(nom);
  };
  for (const a of agents) ligne(a.service).total += 1;

  // Un agent compte une fois, à son échéance la plus pressante
  const RANG = { depassee: 'depassees', proche: 'proches', a_venir: 'aVenir' };
  const vus = new Set();
  for (const e of echeances) { // triées par date : la plus ancienne d'abord
    const s = ligne(serviceDe.get(e.employeeId) || SANS_SERVICE);
    if (e.statut !== 'a_venir') {
      s.types[e.type] ??= { depassees: 0, proches: 0 };
      s.types[e.type][RANG[e.statut]] += 1;
    }
    if (!vus.has(e.employeeId)) { vus.add(e.employeeId); s[RANG[e.statut]] += 1; }
  }
  for (const a of sansVisite) ligne(serviceDe.get(a.id) || SANS_SERVICE).sansVisite += 1;

  // Absences validées seulement ; un agent absent deux fois compte une fois
  const valides = absences.filter((a) => !a.enAttente);
  const lignes = [], sansFiche = [];
  P.forEach(({ ja, j }, i) => {
    const parService = new Map(), inconnus = new Set();
    for (const a of valides) {
      if (a.dateDebut > j || a.dateFin < ja) continue;
      if (!a.agent) { inconnus.add(a.documentId || a.id); continue; }
      const service = serviceDe.get(a.agent.id);
      if (!service) continue; // agent qui n'est plus en poste
      if (!parService.has(service)) parService.set(service, { absents: new Set(), jour: new Set() });
      const s = parService.get(service);
      s.absents.add(a.agent.id);
      if (a.dateFin >= j) s.jour.add(a.agent.id); // absent le dernier jour de la période
    }
    for (const [service, s] of parService) lignes.push({ i, service, absents: s.absents.size, jour: s.jour.size });
    sansFiche.push(inconnus.size);
  });
  return {
    services: [...services.values()].sort((a, b) => b.total - a.total || a.service.localeCompare(b.service, 'fr')),
    absences: lignes, sansFiche, alerteJours: regles.alerteJours, contratsSansFin: contratsSansFin.length,
  };
}

const jourSuivant = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

export async function calculerCaisse(tenantId, periodes) {
  const t = tenantId;
  const [mois, lignes, folios, [{ debut }]] = await Promise.all([
    q(`SELECT annee, mois, statut, solde_ouverture::float AS ouverture, solde_ouverture_om::float AS "ouvertureOm"
         FROM brouillard_caisse_mois WHERE tenant_id = :t ORDER BY annee, mois`, { t }),
    q(`SELECT m.annee, m.mois, l.journal, l.date::text AS date,
              COALESCE(SUM(l.montant) FILTER (WHERE l.type = 'recette'), 0)::float AS recettes,
              COALESCE(SUM(l.montant) FILTER (WHERE l.type = 'depense'), 0)::float AS depenses
         FROM brouillard_caisse_lignes l JOIN brouillard_caisse_mois m ON m.id = l.mois_id
        WHERE l.tenant_id = :t GROUP BY 1, 2, 3, 4`, { t }),
    q(`SELECT date::text AS date, rubriques, CASE WHEN statut = 'envoye' THEN COALESCE(envoye_at, updated_at) END AS envoye
         FROM caisse_folios WHERE tenant_id = :t`, { t }),
    // Avant le premier folio envoyé par la GED, les folios étaient sur papier
    q(`SELECT MIN(date)::text AS debut FROM caisse_folios WHERE tenant_id = :t AND statut = 'envoye'`, { t }),
  ]);
  const clotures = new Set(mois.filter((m) => m.statut !== 'ouvert').map((m) => isoJour(m.annee, m.mois, 1).slice(0, 7)));
  const envois = new Map(folios.map((f) => [f.date, f.envoye && new Date(f.envoye)]));

  return periodes.map((p, i) => {
    const { ja, j } = joursPeriode(p);
    const dans = (x) => x.date >= ja && x.date <= j;
    const r = { i, recettes: 0, depenses: 0, om: 0, omDepenses: 0, solde: null, soldeOm: null, soldeAu: null, rubriques: [], folios: 0, manquants: 0 };
    for (const l of lignes.filter(dans)) {
      if (l.journal === 'om') { r.om += l.recettes; r.omDepenses += l.depenses; } else { r.recettes += l.recettes; r.depenses += l.depenses; }
    }
    // Solde : report du mois le plus récent de la période, puis ses lignes jusqu'au dernier jour
    const m = mois.filter((x) => isoJour(x.annee, x.mois, 1) <= j && isoJour(x.annee, x.mois, nbJours(x.annee, x.mois)) >= ja).pop();
    if (m) {
      const L = lignes.filter((l) => l.annee === m.annee && l.mois === m.mois && l.date <= j);
      const solde = (journal, depart) => L.filter((l) => l.journal === journal).reduce((s, l) => s + l.recettes - l.depenses, depart);
      r.solde = solde('caisse', m.ouverture);
      r.soldeOm = solde('om', m.ouvertureOm);
      const finMois = isoJour(m.annee, m.mois, nbJours(m.annee, m.mois));
      r.soldeAu = finMois < j ? finMois : j;
    }
    const rubriques = new Map();
    for (const f of folios.filter(dans)) {
      const recus = (f.rubriques || []).filter((x) => Number(x.montant));
      if (recus.length) r.folios += 1;
      for (const x of recus) rubriques.set(x.libelle, (rubriques.get(x.libelle) || 0) + Number(x.montant));
    }
    r.rubriques = [...rubriques].map(([libelle, montant]) => ({ libelle, montant })).sort((a, b) => b.montant - a.montant);
    // Journées terminées dont le folio n'était pas parti au DG à la fin de la période.
    // La caisse est fermée les week-ends et jours fériés ; un mois clôturé est réglé.
    if (debut) for (let d = debut; d < j; d = jourSuivant(d)) {
      const envoi = envois.get(d);
      if (!jourChome(d) && !clotures.has(d.slice(0, 7)) && !(envoi && envoi <= p.fin)) r.manquants += 1;
    }
    return r;
  });
}
