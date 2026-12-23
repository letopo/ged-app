// frontend/src/utils/espaceRH.js — Module RH : qui arrive sur l'Espace RH
const ADMINS = ['admin', 'superadmin'];

/** Peut ouvrir l'Espace RH : poste rh, saisie du personnel, administrateurs. */
export const accesEspaceRH = (user) =>
  !!user && (ADMINS.includes(user.role) || (user.postes || []).some((p) => ['rh', 'employes_saisie'].includes(p)));

/** Titulaire du poste RH (hors administrateurs) : il arrive sur l'Espace RH à la connexion. */
export const arriveSurEspaceRH = (user) => !!user && !ADMINS.includes(user.role) && (user.postes || []).includes('rh');

// Une seule redirection par session : l'Accueil de la GED reste ouvrable ensuite par le menu
const CLE = 'ged-espace-rh-ouvert';
export const espaceRHDejaOuvert = () => { try { return sessionStorage.getItem(CLE) === '1'; } catch { return true; } };
export const noterEspaceRHOuvert = () => { try { sessionStorage.setItem(CLE, '1'); } catch { /* stockage indisponible */ } };
