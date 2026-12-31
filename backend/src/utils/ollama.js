// backend/src/utils/ollama.js — IA installée sur un serveur de l'hôpital (Ollama).
// Rien ne sort du réseau local. Adresse et modèle : Paramètres › IA · OCR ›
// Assistance (superadmin). Le module http de Node est utilisé plutôt que fetch :
// fetch abandonne au bout de 5 minutes sans réponse, or un long document lu sans
// carte graphique peut en demander davantage.
import http from 'http';
import https from 'https';

export const DELAI_REPONSE_MS = 10 * 60_000;
const EN_PERMANENCE = -1; // Ollama : ne jamais sortir le modèle de la mémoire

/** Adresse « http://serveur:port » normalisée, ou null si elle n'est pas valable. */
export function adresseOllama(valeur) {
  let u;
  try { u = new URL(String(valeur || '').trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== '/') return null;
  return u.origin;
}

const erreur = (message, code) => Object.assign(new Error(message), { code });

function appel(base, chemin, { corps, delai, surLigne } = {}) {
  const origine = adresseOllama(base);
  if (!origine) return Promise.reject(erreur('Adresse du serveur d’IA invalide.', 'IA_REGLAGE'));
  const url = new URL(chemin, origine);
  const donnees = corps ? JSON.stringify(corps) : null;
  return new Promise((resolve, reject) => {
    let expire = false;
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: donnees ? 'POST' : 'GET',
      headers: donnees ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(donnees) } : {},
    }, (res) => {
      let reste = '';
      let brut = '';
      const ok = res.statusCode === 200;
      res.setEncoding('utf8');
      res.on('data', (bloc) => {
        if (!ok || !surLigne) { if (brut.length < 2_000_000) brut += bloc; return; }
        reste += bloc;
        const lignes = reste.split('\n');
        reste = lignes.pop();
        for (const l of lignes) if (l.trim()) surLigne(l);
      });
      res.on('end', () => {
        fin();
        if (!ok) {
          let detail = '';
          try { detail = JSON.parse(brut).error || ''; } catch { /* réponse non JSON */ }
          return reject(erreur(detail || `Le serveur d’IA a répondu ${res.statusCode}.`, res.statusCode === 404 ? 'IA_MODELE' : 'IA_ERREUR'));
        }
        if (reste.trim()) surLigne(reste);
        resolve(brut);
      });
      res.on('error', echec);
    });
    const minuteur = setTimeout(() => { expire = true; req.destroy(); }, delai);
    const fin = () => clearTimeout(minuteur);
    const echec = (e) => {
      fin();
      reject(expire ? erreur('Délai dépassé.', 'IA_DELAI') : erreur(`Serveur d’IA injoignable (${e.code || e.message}).`, 'IA_INJOIGNABLE'));
    };
    req.on('error', echec);
    req.end(donnees);
  });
}

/** Noms des modèles installés sur le serveur d'IA. */
export async function modelesOllama(url) {
  const brut = await appel(url, '/api/tags', { delai: 10_000 });
  try { return (JSON.parse(brut).models || []).map((m) => String(m.name)); }
  catch { throw erreur('Ce serveur ne répond pas comme un serveur Ollama.', 'IA_ERREUR'); }
}

/** « ged-test » et « ged-test:latest » désignent le même modèle. */
export const modeleInstalle = (liste, modele) => liste.includes(modele) || liste.includes(`${modele}:latest`);

/** Charge le modèle et l'y laisse (sans effet s'il y est déjà), ou le libère. Le premier chargement prend plusieurs minutes. */
export const garderModele = ({ url, model }, garder = true) => appel(url, '/api/generate', {
  delai: 35 * 60_000, corps: { model, stream: false, keep_alive: garder ? EN_PERMANENCE : 0 },
});

/** Pose une question ; renvoie { texte, complet }. */
export async function demanderOllama({ url, model, messages }, { delai = DELAI_REPONSE_MS } = {}) {
  let texte = '';
  let complet = false;
  let probleme = null;
  await appel(url, '/api/chat', {
    delai,
    corps: { model, messages, stream: true, keep_alive: EN_PERMANENCE, options: { temperature: 0, num_ctx: 8192, num_predict: 800 } },
    surLigne: (ligne) => {
      let o;
      try { o = JSON.parse(ligne); } catch { return; }
      if (o.error) probleme = String(o.error);
      if (o.message?.content) texte += o.message.content;
      if (o.done) complet = o.done_reason !== 'length';
    },
  });
  if (probleme) throw erreur(probleme, 'IA_ERREUR');
  // Certains modèles écrivent leur raisonnement avant la réponse
  texte = texte.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  if (!texte) throw erreur('Réponse vide.', 'IA_ERREUR');
  return { texte, complet };
}
