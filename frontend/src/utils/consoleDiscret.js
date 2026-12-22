// Console discrète en production.
//
// Les console.log / info / debug sont déjà retirés du code au build (vite.config.js,
// esbuild.pure). Ce module couvre le reste : les librairies et les console.warn /
// console.error de l'application. En production, seul un message court s'affiche :
// jamais les objets reçus du serveur (documents, patients, tâches, montants...).
//
// Pour un diagnostic ponctuel sur un poste : localStorage.setItem('ged-debug', '1')
// puis recharger la page (à retirer ensuite : localStorage.removeItem('ged-debug')).

const LONGUEUR_MAX = 200;

function masquerTexte(texte) {
  return String(texte)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
    .replace(/\b(Bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jeton]')
    .replace(/([?&](token|code|password|key)=)[^&\s]+/gi, '$1***')
    .slice(0, LONGUEUR_MAX);
}

function resumer(valeur) {
  if (valeur == null) return String(valeur);
  if (typeof valeur === 'string') return masquerTexte(valeur);
  if (typeof valeur === 'number' || typeof valeur === 'boolean') return String(valeur);
  // Erreur axios : statut + adresse sans paramètres, jamais la réponse ni la requête
  if (valeur.isAxiosError || (valeur.config && valeur.response !== undefined)) {
    const statut = valeur.response?.status ?? 'réseau';
    const url = String(valeur.config?.url || '').split('?')[0];
    return `HTTP ${statut} ${url}`.trim();
  }
  if (valeur instanceof Error) return masquerTexte(`${valeur.name}: ${valeur.message}`);
  return '[données masquées]';
}

export function installerConsoleDiscrete() {
  if (!import.meta.env.PROD) return;
  let debug = false;
  try { debug = localStorage.getItem('ged-debug') === '1'; } catch { /* stockage indisponible */ }
  if (debug) return;

  const rien = () => {};
  console.log = rien;
  console.info = rien;
  console.debug = rien;
  console.trace = rien;
  console.table = rien;
  console.dir = rien;

  const warn = console.warn.bind(console);
  const error = console.error.bind(console);
  console.warn = (...args) => warn(args.map(resumer).join(' '));
  console.error = (...args) => error(args.map(resumer).join(' '));
}

installerConsoleDiscrete();
