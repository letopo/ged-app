// backend/src/utils/journal.js
//
// Journal du serveur (ce que montre `docker logs ged-backend`).
//
// Importé en tout premier par server.js : il remplace console.* pour que les
// ~600 appels existants passent par un seul journal, avec des niveaux et un
// masquage automatique des données personnelles.
//
//   console.log   -> debug   (masqué en production)
//   console.info  -> info    (démarrage, événements utiles)
//   console.warn  -> warn
//   console.error -> error
//
// Niveau : LOG_LEVEL (error | warn | info | debug). Par défaut « info » en
// production, « debug » en développement.
//
// Masquage, quel que soit le niveau :
//   - e-mails            jean.dupont@hsjm.cm -> j***@hsjm.cm
//   - jetons JWT/Bearer  -> [jeton]
//   - clés sensibles d'un objet (password, token, secret, otp, signature...) -> ***
//   - objets (req.body, réponses, lignes de base...) : en production, jamais
//     écrits en entier ; seulement « [objet: clé1, clé2...] »
import winston from 'winston';
import util from 'node:util';

const PROD = process.env.NODE_ENV === 'production';
const NIVEAUX = ['error', 'warn', 'info', 'debug'];
const niveau = NIVEAUX.includes(process.env.LOG_LEVEL) ? process.env.LOG_LEVEL : (PROD ? 'info' : 'debug');
const LONGUEUR_MAX = 2000;

const CLES_SENSIBLES = /pass(word|wd)?|mot_?de_?passe|secret|token|jwt|authorization|cookie|totp|private_?key|api_?key/i;
const CLES_EXACTES = /^(otp|code2fa|cle|iban|rib|signature|signature_?data|signature_?image|signatureBase64|cachet)$/i;
const estSensible = (cle) => CLES_SENSIBLES.test(cle) || CLES_EXACTES.test(cle);

export function masquerTexte(texte) {
  return String(texte)
    .replace(/\b(Bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jeton]')
    .replace(/\b([\w.+-])[\w.+-]*@([\w-]+\.[\w.-]+)/g, '$1***@$2')
    .replace(/((?:password|mot_de_passe|token|secret|otp)["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi, '$1***')
    .replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]{20,}/g, '[fichier base64]');
}

function masquerObjet(valeur, profondeur = 0, vus = new WeakSet()) {
  if (valeur == null || typeof valeur !== 'object') {
    return typeof valeur === 'string' ? masquerTexte(valeur) : valeur;
  }
  if (vus.has(valeur)) return '[circulaire]';
  vus.add(valeur);
  if (Buffer.isBuffer(valeur)) return `[fichier ${valeur.length} octets]`;
  if (valeur instanceof Date) return valeur.toISOString();
  if (profondeur > 3) return '[…]';
  if (Array.isArray(valeur)) {
    const liste = valeur.slice(0, 20).map((v) => masquerObjet(v, profondeur + 1, vus));
    if (valeur.length > 20) liste.push(`… ${valeur.length - 20} de plus`);
    return liste;
  }
  const sortie = {};
  for (const [cle, v] of Object.entries(valeur)) {
    sortie[cle] = estSensible(cle) ? '***' : masquerObjet(v, profondeur + 1, vus);
  }
  return sortie;
}

function decrireErreur(err) {
  const base = masquerTexte(`${err.name || 'Error'}: ${err.message}`);
  // Erreurs SQL Sequelize : la requête et ses valeurs restent hors du journal
  const pile = (err.stack || '').split('\n').slice(1, 6).join('\n');
  return pile ? `${base}\n${pile}` : base;
}

function formater(args) {
  return args.map((a) => {
    if (a instanceof Error) return decrireErreur(a);
    if (typeof a === 'string') return masquerTexte(a);
    if (a == null || typeof a !== 'object') return String(a);
    if (PROD) {
      const cles = Array.isArray(a) ? `${a.length} éléments` : Object.keys(a).slice(0, 8).join(', ');
      return `[objet: ${cles}]`;
    }
    return util.inspect(masquerObjet(a), { depth: 4, breakLength: 120 });
  }).join(' ').slice(0, LONGUEUR_MAX);
}

// Abonnés aux avertissements et erreurs (ex. journal système du super-admin)
const abonnes = new Set();
export function surErreur(fn) { abonnes.add(fn); return () => abonnes.delete(fn); }

export const journal = winston.createLogger({
  level: niveau,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.printf(({ timestamp, level, message }) => `${timestamp} ${level.toUpperCase().padEnd(5)} ${message}`),
  ),
  // Écriture directe sur stdout : le transport Console de winston peut se
  // rabattre sur console.log, que ce module remplace (boucle infinie).
  transports: [new winston.transports.Stream({ stream: process.stdout })],
});

function ecrire(lvl, args) {
  const message = formater(args);
  journal.log(lvl, message);
  if (lvl === 'error' || lvl === 'warn') {
    for (const fn of abonnes) { try { fn(lvl, message); } catch { /* jamais bloquant */ } }
  }
}

if (!globalThis.__journalInstalle) {
  globalThis.__journalInstalle = true;
  console.log = (...a) => ecrire('debug', a);
  console.debug = (...a) => ecrire('debug', a);
  console.info = (...a) => ecrire('info', a);
  console.warn = (...a) => ecrire('warn', a);
  console.error = (...a) => ecrire('error', a);
}

export default journal;
