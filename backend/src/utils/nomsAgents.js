// backend/src/utils/nomsAgents.js — retrouver la fiche d'un agent à partir d'un nom saisi à la main
// (demandes de permission, titres des documents RH).

// Les noms sont saisis à la main et souvent abrégés : « NYEMB Elise » pour la
// fiche « MAGNE Epse NYEMB Elise », « BIKEK Elvis » pour « BIKEK BIKEK Elvis ».
// Titres et « épouse » ignorés ; règle détaillée sur rattacheur().
const MOTS_IGNORES = new Set(['dr', 'pr', 'mme', 'm', 'mr', 'mlle', 'melle', 'epse', 'ep', 'epouse', 'vve', 'veuve', 'sr', 'soeur', 'abbe', 'de', 'du', 'la', 'le']);
export const motsDuNom = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter((m) => m.length >= 2 && !MOTS_IGNORES.has(m));

// Une lettre d'écart (faute de frappe) sur les mots d'au moins 5 lettres
function proche(a, b) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let ecarts = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    ecarts += 1;
    if (ecarts > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; }
  }
  return ecarts + (a.length - i) + (b.length - j) <= 1;
}
const contient = (mots, m) => mots.has(m) || [...mots].some((x) => proche(x, m));

/**
 * Mots d'un nom saisi : obligatoires, et facultatifs (ceux qui suivent « Epse » :
 * le nom de l'époux, souvent absent de la fiche).
 */
function motsSaisis(nom) {
  const bruts = String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/);
  const i = bruts.findIndex((m) => ['epse', 'ep', 'epouse'].includes(m));
  const avant = i < 0 ? bruts : bruts.slice(0, i);
  const apres = i < 0 ? [] : bruts.slice(i + 1);
  const propres = (l) => [...new Set(l.filter((m) => m.length >= 2 && !MOTS_IGNORES.has(m)))];
  return { obligatoires: propres(avant), facultatifs: propres(apres) };
}

/**
 * Retourne une fonction nomSaisi → id de l'agent, ou null.
 * Rattaché si chaque mot saisi (hors nom d'époux après « Epse ») se retrouve
 * dans le nom complet de l'agent, à une lettre près pour les mots longs, avec
 * au moins 2 mots en commun dont un de son nom de famille. Un seul agent
 * possible, sinon rien : un autre prénom n'est jamais toléré.
 */
export function rattacheur(employees) {
  const index = employees.map((e) => ({
    id: e.id,
    mots: new Set(motsDuNom(`${e.last_name ?? e.lastName ?? ''} ${e.first_name ?? e.firstName ?? ''}`)),
    nom: new Set(motsDuNom(e.last_name ?? e.lastName)),
  })).filter((e) => e.nom.size);
  return (nomsPrenoms) => {
    const { obligatoires, facultatifs } = motsSaisis(nomsPrenoms);
    const cands = index.filter((e) => {
      if (!obligatoires.every((m) => contient(e.mots, m))) return false;
      const trouves = [...obligatoires, ...facultatifs.filter((m) => contient(e.mots, m))];
      return trouves.length >= 2 && trouves.some((m) => contient(e.nom, m));
    });
    return cands.length === 1 ? cands[0].id : null;
  };
}
