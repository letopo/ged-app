// backend/src/utils/dossierPersonnel.js — Module RH, étape 2 (24/12/2026)
// Le dossier du personnel : qui voit quoi, ce qui se calcule (âge, ancienneté,
// alertes, pièces du dossier) et l'historique des changements.
//
// Droits décidés avec l'utilisateur (23/12/2026) :
//  - RH (poste rh), administrateurs et super-admin : tout ;
//  - saisie du personnel (poste employes_saisie) : identité et poste ;
//  - coordonnateur des soins (poste cds) : la liste du personnel et le type de
//    chaque agent, sans ouvrir les fiches.
import { QueryTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { userHasPoste } from './posteResolver.js';
import { rattacheur, motsDuNom } from './nomsAgents.js';

export const TYPES_AGENT = [
  'Employé', 'Stagiaire de perfectionnement', 'Stagiaire académique',
  'Interne M4', 'Interne M5', 'Interne M6', 'Vacataire', 'Prestataire',
];
export const TYPES_CONTRAT = ['CDI', 'CDD', 'Stage', 'Vacation', 'Prestation'];

/** Rubriques de la fiche et leurs champs (attributs du modèle Employee). */
export const RUBRIQUES = {
  identite: [
    'firstName', 'lastName', 'gender', 'birthDate', 'birthPlace', 'nationalite', 'maritalStatus', 'childrenCount',
    'cniNumero', 'cniExpiration', 'telephone', 'telephone2', 'email', 'adresse',
    'urgenceNom', 'urgenceLien', 'urgenceTelephone',
  ],
  poste: [
    'matricule', 'serviceId', 'fonction', 'typeAgent', 'categorie', 'classement', 'responsable', 'rythmeTravail',
    'dateEntree', 'diplome', 'diplomeAnnee', 'ecole', 'ordreNumero',
  ],
  contrat: [
    'contratType', 'contratDebut', 'contratFin', 'periodeEssaiFin', 'tempsTravail', 'cnpsNumero', 'modePaiement', 'banque',
  ],
};
/** Listes rangées dans `dossier`, par rubrique. */
export const LISTES = { identite: ['enfants'], poste: ['formations', 'parcours'], contrat: ['contrats'], pieces: ['pieces'] };

/** Pièces du dossier administratif (liste provisoire, à valider avec le RH). */
export const PIECES = [
  { code: 'cni', libelle: 'CNI en cours de validité' },
  { code: 'acte_naissance', libelle: 'Acte de naissance' },
  { code: 'photo', libelle: 'Photo d’identité' },
  { code: 'cv', libelle: 'Curriculum vitae' },
  { code: 'diplome', libelle: 'Copie des diplômes' },
  { code: 'casier', libelle: 'Extrait de casier judiciaire' },
  { code: 'certificat_medical', libelle: 'Certificat médical d’embauche' },
  { code: 'contrat', libelle: 'Contrat de travail signé' },
  { code: 'cnps', libelle: 'Attestation d’immatriculation CNPS' },
  { code: 'acte_mariage', libelle: 'Acte de mariage', si: (e) => e.maritalStatus === 'Marié(e)' },
  { code: 'actes_enfants', libelle: 'Actes de naissance des enfants', si: (e) => Number(e.childrenCount) > 0 },
];

/** Ce que l'utilisateur peut faire dans le dossier du personnel. */
export async function droitsPersonnel(user) {
  const admin = ['admin', 'superadmin'].includes(user?.role);
  const rh = admin || await userHasPoste(user.id, 'rh');
  const saisie = !rh && await userHasPoste(user.id, 'employes_saisie');
  const cds = !rh && !saisie && await userHasPoste(user.id, 'cds');
  const rubriques = rh ? ['identite', 'poste', 'contrat', 'pieces'] : saisie ? ['identite', 'poste'] : [];
  return {
    liste: rh || saisie || cds,
    fiche: rh || saisie,
    complet: rh, // contrat et paie, pièces, documents, absences, historique, compte GED, désactivation
    rubriques, // rubriques que l'utilisateur voit ET peut modifier
  };
}

const TZ = 'Africa/Douala';
export const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

/** Années et mois pleins entre deux dates 'AAAA-MM-JJ'. */
export function duree(depuis, jusqua = aujourdhui()) {
  if (!depuis) return null;
  const [a1, m1, j1] = String(depuis).slice(0, 10).split('-').map(Number);
  const [a2, m2, j2] = String(jusqua).slice(0, 10).split('-').map(Number);
  let mois = (a2 - a1) * 12 + (m2 - m1) - (j2 < j1 ? 1 : 0);
  if (mois < 0) mois = 0;
  return { ans: Math.floor(mois / 12), mois: mois % 12 };
}
const joursAvant = (date) => (date ? Math.round((new Date(`${String(date).slice(0, 10)}T00:00:00Z`) - new Date(`${aujourdhui()}T00:00:00Z`)) / 86400000) : null);

/** Pièces attendues pour cet agent, avec leur état. */
export function piecesDuDossier(e) {
  const fournies = e.dossier?.pieces || {};
  return PIECES.filter((p) => !p.si || p.si(e)).map((p) => ({ code: p.code, libelle: p.libelle, fournie: !!fournies[p.code] }));
}

// L'import de 10/2026 a rempli la date de naissance (obligatoire) avec la date
// du jour : une date à moins de 15 ans n'est pas une vraie date de naissance.
export const naissanceConnue = (e) => (duree(e.birthDate)?.ans ?? 0) >= 15;

/** Points d'attention de la fiche. */
export function alertesAgent(e) {
  const out = [];
  if (!naissanceConnue(e)) out.push({ niveau: 'info', cle: 'naissance', texte: 'Date de naissance à renseigner (celle enregistrée est la date de l’import).' });
  const cni = joursAvant(e.cniExpiration);
  if (cni != null && cni < 0) out.push({ niveau: 'danger', cle: 'cni', texte: 'CNI expirée : demander la copie de la nouvelle carte.' });
  else if (cni != null && cni <= 30) out.push({ niveau: 'attention', cle: 'cni', texte: `CNI à renouveler : elle expire dans ${cni} jour(s).` });
  const fin = joursAvant(e.contratFin);
  if (fin != null && fin < 0 && e.contratType !== 'CDI') out.push({ niveau: 'danger', cle: 'contrat', texte: `Contrat ${e.contratType || ''} terminé depuis ${-fin} jour(s) : à renouveler ou à clore.`.replace('  ', ' ') });
  else if (fin != null && fin <= 30 && e.contratType !== 'CDI') out.push({ niveau: 'attention', cle: 'contrat', texte: `Fin de contrat dans ${fin} jour(s).` });
  const essai = joursAvant(e.periodeEssaiFin);
  if (essai != null && essai >= 0 && essai <= 15) out.push({ niveau: 'attention', cle: 'essai', texte: `Fin de la période d’essai dans ${essai} jour(s) : décision à prendre.` });
  const manquantes = piecesDuDossier(e).filter((p) => !p.fournie);
  if (manquantes.length) out.push({ niveau: 'info', cle: 'pieces', texte: `${manquantes.length} pièce(s) manquante(s) au dossier : ${manquantes.map((p) => p.libelle).join(', ')}.` });
  return out;
}

/** Fiche telle que l'utilisateur a le droit de la voir. */
export function ficheVisible(employee, droits) {
  const e = typeof employee.toJSON === 'function' ? employee.toJSON() : employee;
  const out = {
    id: e.id, firstName: e.firstName, lastName: e.lastName, isActive: e.isActive, userId: e.userId,
    service: e.service ? { id: e.service.id, name: e.service.name } : null,
    age: naissanceConnue(e) ? duree(e.birthDate).ans : null,
    anciennete: duree(e.dateEntree),
  };
  for (const r of droits.rubriques) {
    for (const champ of RUBRIQUES[r] || []) out[champ] = e[champ] ?? null;
    for (const liste of LISTES[r] || []) out[liste] = e.dossier?.[liste] ?? (liste === 'pieces' ? {} : []);
  }
  if (droits.complet) {
    out.piecesDossier = piecesDuDossier(e);
    out.alertes = alertesAgent(e);
  }
  return out;
}

const vide = (v) => v === '' || v === undefined ? null : v;
const nettoyerListe = (nom, v) => {
  if (nom === 'pieces') return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(PIECES.map((p) => [p.code, !!v[p.code]])) : {};
  if (!Array.isArray(v)) return [];
  return v.slice(0, 50).filter((x) => x && typeof x === 'object')
    .map((x) => Object.fromEntries(Object.entries(x).filter(([, val]) => ['string', 'number', 'boolean'].includes(typeof val)).map(([k, val]) => [k, typeof val === 'string' ? val.slice(0, 300) : val])));
};

/**
 * Changements demandés que l'utilisateur a le droit de faire.
 * Retourne { champs, dossier, modifies } ; modifies = libellés des champs changés.
 */
export function changementsAutorises(employee, body, droits) {
  const champs = {};
  const dossier = { ...(employee.dossier || {}) };
  const modifies = [];
  for (const r of droits.rubriques) {
    for (const champ of RUBRIQUES[r] || []) {
      if (!(champ in body)) continue;
      let v = vide(body[champ]);
      if (typeof v === 'string') v = v.trim().slice(0, 300) || null;
      if (champ === 'childrenCount' || champ === 'diplomeAnnee') v = v == null ? (champ === 'childrenCount' ? 0 : null) : Number(v) || 0;
      const avant = employee[champ] ?? null;
      if (String(avant ?? '') !== String(v ?? '')) { champs[champ] = v; modifies.push(champ); }
    }
    for (const liste of LISTES[r] || []) {
      if (!(liste in body)) continue;
      const v = nettoyerListe(liste, body[liste]);
      if (JSON.stringify(dossier[liste] ?? (liste === 'pieces' ? {} : [])) !== JSON.stringify(v)) { dossier[liste] = v; modifies.push(liste); }
    }
  }
  return { champs, dossier, modifies };
}

export async function noterHistorique({ tenantId, employeeId, userId, action, details }) {
  await sequelize.query(
    `INSERT INTO employee_historique (id, tenant_id, employee_id, user_id, action, details, created_at, updated_at)
     VALUES (gen_random_uuid(), :tenantId, :employeeId, :userId, :action, :details, NOW(), NOW())`,
    { replacements: { tenantId, employeeId, userId: userId || null, action, details: details ? JSON.stringify(details) : null } },
  );
}

export async function historique(tenantId, employeeId) {
  const rows = await sequelize.query(
    `SELECT h.action, h.details, h.created_at, u.first_name, u.last_name
       FROM employee_historique h LEFT JOIN users u ON u.id = h.user_id
      WHERE h.tenant_id = :t AND h.employee_id = :e ORDER BY h.created_at DESC LIMIT 200`,
    { replacements: { t: tenantId, e: employeeId }, type: QueryTypes.SELECT },
  );
  return rows.map((r) => ({ action: r.action, details: r.details, date: r.created_at, par: [r.last_name, r.first_name].filter(Boolean).join(' ') || null }));
}

/**
 * Documents RH qui concernent l'agent. Les titres portent son nom
 * (« Demande de permission - NOM Prénom »), même quand un major ou le
 * secrétariat les a créés avec son propre compte, et souvent abrégé
 * (« NYEMB Elise » pour « MAGNE Epse NYEMB Elise ») : on garde les documents
 * dont le nom du titre désigne cet agent et lui seul (utils/nomsAgents.js).
 */
export async function documentsAgent(tenantId, employee) {
  const mots = motsDuNom(employee.lastName);
  if (!mots.length) return [];
  const rows = await sequelize.query(
    `SELECT d.id, d.title, d.category, d.status, d.created_at
       FROM documents d
      WHERE d.tenant_id = :t
        AND d.category IN ('Demande de permission', 'Demande de permutation', 'Attestation de départ en congé annuel',
                           'Bon de prise en charge', 'Certificat d''aptitude', 'Demande d''explication', 'RH')
        AND lower(d.title) LIKE ANY (ARRAY[:motifs])
      ORDER BY d.created_at DESC LIMIT 1000`,
    { replacements: { t: tenantId, motifs: mots.map((m) => `%${m}%`) }, type: QueryTypes.SELECT },
  );
  if (!rows.length) return [];
  const employees = await sequelize.query('SELECT id, last_name, first_name FROM employees WHERE tenant_id = :t',
    { replacements: { t: tenantId }, type: QueryTypes.SELECT });
  const qui = rattacheur(employees);
  // Le nom est après le premier « - » du titre (« Demande de permission - NOM Prénom »)
  const nomDuTitre = (titre) => (titre.includes(' - ') ? titre.slice(titre.indexOf(' - ') + 3) : titre);
  return rows.filter((r) => qui(nomDuTitre(r.title)) === employee.id).slice(0, 100)
    .map((r) => ({ id: r.id, titre: r.title, categorie: r.category, statut: r.status, date: r.created_at }));
}
