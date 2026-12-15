// backend/src/utils/dmeDocuments.js
// Projet de numérisation (14/12/2026) : les ordonnances et les bulletins
// d'examens SIGNÉS dans le DME sont rangés dans la fiche du patient PHP.
//
// Méthode 1 (ce fichier) : la GED lit les données signées dans le DME (lecture
// seule) et refait le PDF (dmeDocumentsPdf.js) ; source « ged ».
// Méthode 2 (plus tard) : le DME fournira le PDF officiel par une adresse
// protégée ; il remplacera le PDF refait (source « dme »), même ligne, même fiche.
//
// Seuls les patients PHP liés à leur fiche DME (php_patient_dme, « confirmé »)
// reçoivent des documents. Rattrapage de tout l'historique, puis les nouveaux.
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Op } from 'sequelize';
import { PhpDmeDocument, PhpPatientDme, TenantIntegration } from '../models/index.js';
import { dmeIndisponible, ouvrirDmeTenant } from './dmeIndex.js';
import { buildOrdonnancePdf, buildBulletinPdf } from './dmeDocumentsPdf.js';
import { resolveStoredFile } from './storedFiles.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const verifierId = (...ids) => { if (!ids.every((x) => UUID.test(String(x)))) throw httpError(404, 'Document introuvable.'); };
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const morceaux = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const propre = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ── Lecture des données dans le DME ──────────────────────────────────────

/** Âge à une date (« AAAA-MM-JJ… »), « environ » si seule l'année est connue. */
export function ageA(dateNaissance, precision, quand) {
  if (!dateNaissance || !/^\d{4}-\d{2}-\d{2}/.test(dateNaissance) || dateNaissance.startsWith('0000')) return { age: null, environ: false };
  const [ny, nm, nd] = dateNaissance.slice(0, 10).split('-').map(Number);
  const [y, m, d] = (quand || new Date().toISOString()).slice(0, 10).split('-').map(Number);
  let age = y - ny - ((m < nm || (m === nm && d < nd)) ? 1 : 0);
  if (age < 0 || age > 130) return { age: null, environ: false };
  const environ = (precision && !/jour|exact|compl/i.test(precision)) || dateNaissance.slice(5, 10) === '01-01';
  return { age, environ: Boolean(environ) };
}

export const libelleSexe = (s) => {
  const v = propre(s).toUpperCase();
  if (v.startsWith('F')) return 'Féminin';
  if (v.startsWith('M') || v.startsWith('H')) return 'Masculin';
  return propre(s) || null;
};

/** Examens d'un bulletin : tableau JSON, sinon texte séparé par lignes / virgules. */
export function listeExamens(v) {
  if (!v) return [];
  try {
    const j = JSON.parse(v);
    if (Array.isArray(j)) return j.map((x) => propre(typeof x === 'object' && x ? (x.nom || x.libelle || x.examen || '') : x)).filter(Boolean);
  } catch { /* texte libre */ }
  return String(v).split(/\r?\n|;|,(?![^(]*\))/).map(propre).filter(Boolean);
}

/**
 * Noms des utilisateurs du DME (médecins, infirmiers), si la GED a le droit de
 * lire la table `users`. Seules des colonnes de nom / titre sont lues (jamais
 * les mots de passe). Sans droit : Map vide.
 */
async function utilisateursDme(conn, ids) {
  const out = new Map();
  const liste = [...new Set(ids.filter((x) => Number.isInteger(x) && x > 0))];
  if (!liste.length) return out;
  let cols;
  try { [cols] = await conn.query('SHOW COLUMNS FROM users'); } catch { return out; }
  const noms = new Set(cols.map((c) => c.Field));
  const pris = ['nom', 'prenom', 'name', 'first_name', 'last_name', 'nom_complet', 'titre', 'fonction', 'role', 'specialite', 'onmc', 'numero_onmc', 'num_onmc'].filter((c) => noms.has(c));
  if (!noms.has('id') || !pris.length) return out;
  try {
    const [rows] = await conn.query(`SELECT id, ${pris.map((c) => `\`${c}\``).join(', ')} FROM users WHERE id IN (?)`, [liste]);
    for (const r of rows) {
      const nom = propre(r.nom_complet || r.name || [r.prenom || r.first_name, r.nom || r.last_name].filter(Boolean).join(' '));
      out.set(r.id, { nom: nom || null, titre: propre(r.titre || r.fonction || r.specialite || '') || null, onmc: propre(r.onmc || r.numero_onmc || r.num_onmc || '') || null });
    }
  } catch { /* droit refusé : noms absents */ }
  return out;
}

async function patientDme(conn, id) {
  const [[p]] = await conn.query(
    'SELECT id, dossier_numero, nom, prenom, date_naissance, date_naissance_precision, sexe, profession FROM patients WHERE id = ?', [id],
  );
  return p || null;
}

/** « Hospitalisé · Service : X » si une hospitalisation couvre la date, sinon le service de la consultation. */
async function contexteSoins(conn, patientId, quand, consultationId) {
  const [[h]] = await conn.query(
    `SELECT s.nom_service FROM hospitalisations h LEFT JOIN services s ON s.id = h.service_id
      WHERE h.patient_id = ? AND h.date_admission <= ? AND (h.date_sortie_effective IS NULL OR h.date_sortie_effective >= ?)
      ORDER BY h.date_admission DESC LIMIT 1`, [patientId, quand, quand.slice(0, 10)],
  );
  if (h) return { hospitalise: true, service: h.nom_service || null };
  if (consultationId) {
    const [[c]] = await conn.query('SELECT s.nom_service FROM consultations c LEFT JOIN services s ON s.id = c.service_id WHERE c.id = ?', [consultationId]);
    if (c?.nom_service) return { hospitalise: false, service: c.nom_service };
  }
  return { hospitalise: false, service: null };
}

/** Données d'une ordonnance signée, prêtes pour le PDF. */
export async function lireOrdonnance(conn, id) {
  const [[o]] = await conn.query(
    `SELECT id, patient_id, consultation_id, medecin_id, infirmier_prescripteur_id, signe_par, statut, type_ordonnance,
            date_creation, signed_at, signature_hash, sceau_donnees
       FROM ordonnances_pharmacie WHERE id = ?`, [id],
  );
  if (!o || !o.signed_at) return null;
  // Lignes d'origine (sans les remplacements faits ensuite par la pharmacie)
  const [lignes] = await conn.query(
    `SELECT nom_medicament, quantite, unite, posologie, duree FROM ordonnance_medicaments
      WHERE ordonnance_id = ? AND remplace_ligne_id IS NULL ORDER BY id`, [id],
  );
  let sceau = null;
  try { sceau = o.sceau_donnees ? JSON.parse(o.sceau_donnees) : null; } catch { sceau = null; }
  const p = await patientDme(conn, o.patient_id);
  const ctx = await contexteSoins(conn, o.patient_id, o.date_creation, o.consultation_id);
  const users = await utilisateursDme(conn, [o.signe_par, o.medecin_id, o.infirmier_prescripteur_id]);
  const med = users.get(o.signe_par || o.medecin_id) || {};
  const sm = sceau?.medecin || {};
  const { age, environ } = ageA(p?.date_naissance, p?.date_naissance_precision, o.date_creation);
  return {
    dmeId: o.id,
    dmePatientId: o.patient_id,
    statut: o.statut,
    numero: o.id,
    dateCreation: o.date_creation,
    signeLe: o.signed_at,
    signatureHash: o.signature_hash || null,
    typeOrdonnance: o.type_ordonnance || 'NORMALE',
    patient: { nom: propre(p?.nom).toUpperCase(), prenom: propre(p?.prenom), dossier: p?.dossier_numero || null, age, ageEnviron: environ, sexe: libelleSexe(p?.sexe) },
    contexte: [ctx.hospitalise && 'Hospitalisé', ctx.service && `Service : ${ctx.service}`].filter(Boolean).join(' · ') || null,
    // Le sceau, posé à la signature, donne exactement ce que le médecin a signé
    // (la pharmacie annule ou remplace parfois des lignes ensuite). Sans sceau
    // (ordonnances plus anciennes) : les lignes d'origine.
    lignes: (sceau?.lignes?.length
      ? sceau.lignes.map((l) => ({ nom: propre(l.medicament), quantite: l.quantite, unite: propre(l.unite), posologie: propre(l.posologie), duree: propre(l.duree) }))
      : lignes.map((l) => ({ nom: propre(l.nom_medicament), quantite: l.quantite, unite: propre(l.unite), posologie: propre(l.posologie), duree: propre(l.duree) }))),
    medecin: { nom: med.nom || propre(sm.nom) || null, titre: propre(sm.specialite) || med.titre || null, onmc: med.onmc || propre(sm.onmc) || null },
    infirmier: o.infirmier_prescripteur_id ? { nom: users.get(o.infirmier_prescripteur_id)?.nom || null } : null,
  };
}

/** Données d'un bulletin d'examens, signé ou non, prêtes pour le PDF. */
export async function lireBulletin(conn, id) {
  const [[b]] = await conn.query(
    `SELECT id, patient_id, medecin_id, signe_par, type, profession, service, chambre, lit, renseignements, resultats, examens,
            date_creation, date_signature, signe, signature_data, statut
       FROM bulletins_examens WHERE id = ?`, [id],
  );
  if (!b) return null;
  const signe = Number(b.signe) === 1;
  const p = await patientDme(conn, b.patient_id);
  const signataireId = b.signe_par || b.medecin_id;
  const users = await utilisateursDme(conn, [signataireId]);
  const { age, environ } = ageA(p?.date_naissance, p?.date_naissance_precision, b.date_signature || b.date_creation);
  return {
    dmeId: b.id,
    dmePatientId: b.patient_id,
    numero: b.id,
    type: b.type === 'imagerie' ? 'imagerie' : 'laboratoire',
    dateCreation: b.date_creation,
    // Bulletin pas encore signé par le médecin : gardé quand même, marqué « non signé »
    signe,
    statut: b.statut || null,
    signeLe: signe ? (b.date_signature || b.date_creation) : null,
    patient: { nom: propre(p?.nom).toUpperCase(), prenom: propre(p?.prenom), age, ageEnviron: environ, sexe: libelleSexe(p?.sexe), profession: propre(b.profession || p?.profession) || null },
    service: propre(b.service) || null,
    chambre: propre(b.chambre) || null,
    lit: propre(b.lit) || null,
    examens: listeExamens(b.examens),
    renseignements: b.renseignements || '',
    resultats: b.resultats || '',
    signataire: users.get(signataireId) || null,
    // Les images enregistrées sur le disque du DME (signature_path, cachet_path)
    // ne sont pas lisibles par la base : seule l'image gardée dans la base sert.
    signatureImage: signe && b.signature_data && b.signature_data.startsWith('data:image') ? b.signature_data : null,
  };
}

// ── Titres ───────────────────────────────────────────────────────────────

export function titreOrdonnance(o) {
  const n = o.lignes.length;
  return `Ordonnance N° ${String(o.numero).padStart(6, '0')} · ${n} produit${n > 1 ? 's' : ''}${o.typeOrdonnance === 'PAR_ORDRE' ? ' · par ordre' : ''}`.slice(0, 200);
}
export function titreBulletin(b) {
  const ex = b.examens.slice(0, 4).join(', ') + (b.examens.length > 4 ? '…' : '');
  const suffixe = b.signe === false ? ' · non signé' : '';
  return `Bulletin d'examens (${b.type})${ex ? ` · ${ex}` : ''}`.slice(0, 200 - suffixe.length) + suffixe;
}

/** Empreinte des données qui figurent sur le document (pour le refaire si elles changent). */
const empreinte = (d) => sha256(Buffer.from(JSON.stringify({ ...d, genereLe: undefined })));

// ── Rangement ────────────────────────────────────────────────────────────

const dossierTenant = (tenantId) => path.join('uploads', 'php-dme', tenantId);
const cheminFichier = (tenantId, type, dmeId) => `${dossierTenant(tenantId).split(path.sep).join('/')}/${type}-${dmeId}.pdf`;

async function ecrireFichier(rel, buf) {
  const abs = resolveStoredFile(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}`;
  await fs.writeFile(tmp, buf);
  await fs.rename(tmp, abs);
}

/**
 * Liste des documents du DME pour ces fiches DME : ordonnances signées,
 * bulletins d'examens signés ou non (un bulletin non signé est refait quand il
 * change : `hash` résume ce qui figure dessus).
 */
async function documentsSignes(conn, dmePatientIds) {
  const out = [];
  for (const ids of morceaux(dmePatientIds, 500)) {
    const [ords] = await conn.query(
      `SELECT id, patient_id, signed_at, signature_hash, statut FROM ordonnances_pharmacie
        WHERE signed_at IS NOT NULL AND patient_id IN (?)`, [ids],
    );
    for (const o of ords) out.push({ type: 'ordonnance', dmeId: o.id, dmePatientId: o.patient_id, signeLe: o.signed_at, hash: o.signature_hash || null, annule: o.statut === 'ANNULEE' });
    const [buls] = await conn.query(
      `SELECT id, patient_id, IF(signe = 1, COALESCE(date_signature, date_creation), NULL) AS signe_le, ${MARQUE_BULLETIN} AS marque
         FROM bulletins_examens WHERE patient_id IN (?)`, [ids],
    );
    for (const b of buls) out.push({ type: 'bulletin', dmeId: b.id, dmePatientId: b.patient_id, signeLe: b.signe_le, hash: b.marque, annule: false });
  }
  return out;
}

/** Résumé des données d'un bulletin (signé ou non) : il change quand le bulletin change. */
const MARQUE_BULLETIN = `MD5(CONCAT_WS('|', signe, statut, date_signature, type, examens, renseignements, resultats,
  profession, service, chambre, lit, LENGTH(signature_data), medecin_id, signe_par))`;

/** Fabrique et enregistre le PDF d'un document ; renvoie la ligne enregistrée. */
async function rangerDocument(conn, tenantId, patientId, doc, existant) {
  const d = doc.type === 'ordonnance' ? await lireOrdonnance(conn, doc.dmeId) : await lireBulletin(conn, doc.dmeId);
  if (!d) return null;
  const emp = empreinte(d);
  const valeurs = {
    tenantId, patientId, dmePatientId: doc.dmePatientId, type: doc.type, dmeId: doc.dmeId,
    titre: doc.type === 'ordonnance' ? titreOrdonnance(d) : titreBulletin(d),
    sousType: doc.type === 'ordonnance' ? d.typeOrdonnance : d.type,
    dateDocument: d.dateCreation,
    signeLe: d.signeLe,
    signataire: (doc.type === 'ordonnance' ? d.medecin?.nom : d.signataire?.nom) || null,
    // Bulletin : pas d'empreinte de signature dans le DME, on garde le résumé de ses données
    signatureHash: doc.type === 'ordonnance' ? d.signatureHash : (doc.hash || null),
    etat: doc.annule ? 'annule' : 'valide',
  };
  if (existant && existant.empreinteDonnees === emp) {
    await existant.update(valeurs);
    return existant;
  }
  const buf = doc.type === 'ordonnance' ? await buildOrdonnancePdf({ ...d, genereLe: new Date() }) : await buildBulletinPdf({ ...d, genereLe: new Date() });
  const filePath = cheminFichier(tenantId, doc.type, doc.dmeId);
  await ecrireFichier(filePath, buf);
  const fichier = { filePath, fileSize: buf.length, sha256: sha256(buf), empreinteDonnees: emp, source: 'ged' };
  if (existant) { await existant.update({ ...valeurs, ...fichier }); return existant; }
  return PhpDmeDocument.create({ ...valeurs, ...fichier });
}

const enCours = new Map(); // tenantId → état de la récupération en cours
const dernier = new Map(); // tenantId → résultat de la dernière récupération

/**
 * Range dans les fiches PHP les documents du DME (ordonnances signées, bulletins signés ou non).
 * - `patientId` : seulement ce patient (bouton de la fiche) ;
 * - `max` : nombre de PDF à fabriquer au plus (le reste attend le passage suivant).
 * → { disponible, raison?, patients, signes, nouveaux, refaits, annules, retires, restants, erreurs, at }
 */
export async function synchroniserDocumentsDme(tenantId, { patientId = null, max = Infinity } = {}) {
  if (patientId) verifierId(patientId);
  const raison = await dmeIndisponible(tenantId);
  if (raison) return { disponible: false, raison };
  if (!patientId && enCours.has(tenantId)) return { disponible: true, dejaEnCours: true, ...enCours.get(tenantId) };
  const etat = { debut: new Date().toISOString(), faits: 0, aFaire: 0 };
  if (!patientId) enCours.set(tenantId, etat);
  try {
    const where = { tenantId, statut: 'confirme', ...(patientId ? { patientId } : {}) };
    const liens = await PhpPatientDme.findAll({ where, attributes: ['patientId', 'dmePatientId'] });
    // Une fiche DME confirmée pour deux patients PHP : on n'y touche pas (à régler à la main)
    const patientsDe = new Map();
    for (const l of liens) patientsDe.set(l.dmePatientId, new Set([...(patientsDe.get(l.dmePatientId) || []), l.patientId]));
    const proprio = new Map([...patientsDe].filter(([, s]) => s.size === 1).map(([k, s]) => [k, [...s][0]]));

    const existants = await PhpDmeDocument.findAll({ where: { tenantId, ...(patientId ? { patientId } : {}) } });
    const parCle = new Map(existants.map((r) => [`${r.type}:${r.dmeId}`, r]));

    const conn = await ouvrirDmeTenant(tenantId);
    let nouveaux = 0, refaits = 0, annules = 0, retires = 0, erreurs = 0, signes = [];
    try {
      signes = await documentsSignes(conn, [...proprio.keys()]);
      const aFaire = [];
      for (const doc of signes) {
        const ex = parCle.get(`${doc.type}:${doc.dmeId}`);
        const pid = proprio.get(doc.dmePatientId);
        if (ex && ex.source === 'dme') { // PDF officiel du DME : on ne le refait pas
          if (ex.patientId !== pid || (ex.etat === 'annule') !== doc.annule) await ex.update({ patientId: pid, dmePatientId: doc.dmePatientId, etat: doc.annule ? 'annule' : 'valide' });
          continue;
        }
        if (!ex || ex.patientId !== pid || ex.signeLe !== doc.signeLe || (ex.signatureHash || null) !== (doc.hash || null)
            || (ex.etat === 'annule') !== doc.annule || !ex.empreinteDonnees) aFaire.push({ doc, ex, pid });
      }
      // Les fiches dont le lien a été retiré (ou rendu ambigu) perdent leurs documents
      const vus = new Set(signes.map((d) => `${d.type}:${d.dmeId}`));
      for (const r of existants) {
        if (vus.has(`${r.type}:${r.dmeId}`)) continue;
        if (r.source === 'dme') continue;
        if (!patientId || r.patientId === patientId) {
          const abs = (() => { try { return resolveStoredFile(r.filePath); } catch { return null; } })();
          if (abs) await fs.unlink(abs).catch(() => {});
          await r.destroy();
          retires += 1;
        }
      }
      etat.aFaire = aFaire.length;
      for (const { doc, ex, pid } of aFaire.slice(0, max)) {
        try {
          const avant = ex?.empreinteDonnees;
          const row = await rangerDocument(conn, tenantId, pid, doc, ex);
          if (row) {
            if (!ex) nouveaux += 1; else if (row.empreinteDonnees !== avant) refaits += 1;
            if (doc.annule) annules += 1;
          }
        } catch (err) {
          erreurs += 1;
          if (erreurs <= 5) console.error(`[Documents DME] ${doc.type} ${doc.dmeId} :`, err.message);
        }
        etat.faits += 1;
      }
      const resultat = {
        disponible: true,
        patients: proprio.size,
        signes: signes.length,
        nouveaux, refaits, annules, retires, erreurs,
        restants: Math.max(0, aFaire.length - max),
        at: new Date().toISOString(),
      };
      if (!patientId) dernier.set(tenantId, resultat);
      return resultat;
    } finally {
      await conn.end().catch(() => {});
    }
  } finally {
    if (!patientId) enCours.delete(tenantId);
  }
}

/** Lance la récupération complète sans attendre (bouton « Récupérer »). */
export function lancerSynchronisation(tenantId) {
  if (enCours.has(tenantId)) return { lance: false, ...etatSynchronisation(tenantId) };
  synchroniserDocumentsDme(tenantId).catch((err) => console.error('[Documents DME]', err.message));
  return { lance: true };
}

export const etatSynchronisation = (tenantId) => ({ enCours: enCours.get(tenantId) || null, dernier: dernier.get(tenantId) || null });

// ── Lecture côté GED ─────────────────────────────────────────────────────

export async function documentsDuPatient(tenantId, patientId) {
  verifierId(patientId);
  const rows = await PhpDmeDocument.findAll({
    where: { tenantId, patientId },
    attributes: { exclude: ['filePath', 'empreinteDonnees', 'tenantId'] },
    order: [['dateDocument', 'DESC'], ['dmeId', 'DESC']],
  });
  return rows.map((r) => r.get({ plain: true }));
}

export async function fichierDocument(tenantId, patientId, id) {
  verifierId(patientId, id);
  const r = await PhpDmeDocument.findOne({ where: { id, tenantId, patientId } });
  if (!r) throw httpError(404, 'Document introuvable.');
  const buf = await fs.readFile(resolveStoredFile(r.filePath)).catch(() => null);
  if (!buf) throw httpError(410, 'Fichier absent du serveur : relancez la récupération des documents du DME.');
  const nom = `${r.type === 'ordonnance' ? 'ordonnance' : 'bulletin-examens'}-${r.dmeId}.pdf`;
  return { buf, nom, titre: r.titre };
}

// ── Passage automatique ─────────────────────────────────────────────────

const derniereFois = new Map();
async function tick() {
  let integrations;
  try {
    integrations = await TenantIntegration.findAll({ where: { kind: 'dme', enabled: { [Op.ne]: false } }, attributes: ['tenantId'] });
  } catch (err) {
    console.warn('[Documents DME] intégrations illisibles :', err.message);
    return;
  }
  const h = new Date().getHours();
  const nuit = h >= 0 && h < 5;
  for (const { tenantId } of integrations) {
    const last = derniereFois.get(tenantId) || 0;
    // La nuit : tout ce qui manque (rattrapage de l'historique). Le jour : toutes les heures, 200 au plus.
    if (Date.now() - last < (nuit ? 3 * 3600_000 : 3600_000)) continue;
    derniereFois.set(tenantId, Date.now());
    synchroniserDocumentsDme(tenantId, { max: nuit ? Infinity : 200 })
      .then((r) => { if (r?.disponible && (r.nouveaux || r.refaits || r.erreurs)) console.log(`[Documents DME] ${r.nouveaux} nouveau(x), ${r.refaits} refait(s), ${r.erreurs} erreur(s), ${r.restants} restant(s)`); })
      .catch((err) => console.error('[Documents DME]', err.message));
  }
}

export function startDmeDocumentsSync() {
  console.log('[Documents DME] ⏰ Ordonnances signées et bulletins du DME rangés dans les fiches PHP (toutes les heures, rattrapage la nuit).');
  setTimeout(tick, 5 * 60_000);
  setInterval(tick, 15 * 60_000);
}
