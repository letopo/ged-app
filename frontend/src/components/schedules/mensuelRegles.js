// frontend/src/components/schedules/mensuelRegles.js
// Règles communes à la saisie, à l'affichage et au PDF des programmes mensuels
// (contenu : voir backend/src/utils/programmeMensuel.js).
import scheduleService from '../../services/scheduleService';
import { texteAbsence } from './rotationRegles';

export const COLONNES = 31;
export const MODELES = {
  majors: {
    titres: (mois, annee) => [`PROGRAMME DES MAJORS : ${mois} ${annee}`],
    fichier: 'programme-majors',
    codes: ['J', 'R'],
    gris: 'R',
    legende: [['J', "07h 30' - 16 h 30'"], ['R', 'Repos']],
    signataires: { dds: 'La Directrice des Soins', dg: 'Vu le Directeur Général' },
  },
  hospital_services_agents: {
    services: true,
    entete: ['HOPITAL SAINT-JEAN DE MALTE', 'ORDRE DE MALTE', 'BP 56 NJOMBE'],
    titres: (mois, annee, numero) => [
      `ROTATION DU PERSONNEL MOIS ${/^[AO]/.test(mois) ? "D'" : 'DE '}${mois} ${annee}`,
      'AGENTS DES SERVICES HOSPITALIERS',
      `ROT/ASH/${String(numero).padStart(2, '0')}-${String(annee).slice(-2)}`,
    ],
    fichier: 'rotation-ash',
    codes: ['J', 'W', 'J°', 'P', 'R'],
    gris: 'W',
    legende: [
      ['J', "de lundi à vendredi 06 h 30' - 15 h 30'"],
      ['W', '06 h 30 - 12 h (samedi, dimanche et jour férié) en équipe de travail'],
      ['J°', 'de lundi à vendredi 7 h 30 - 16 h 30'],
      ['P', 'de lundi à vendredi 7 h 30 - 15 h 30'],
      ['R', 'Repos'],
    ],
    signataires: { dds: 'La directrice des soins', dg: 'Vu le Directeur général' },
  },
};
export const modeleDe = (schedule) => MODELES[schedule.scheduleType] || MODELES.majors;
export const titresMensuel = (schedule) => modeleDe(schedule).titres(
  scheduleService.getMonthName(schedule.month).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), schedule.year, schedule.month);

/** Les 31 colonnes : jours du mois, puis premiers jours du mois suivant. */
export const colonnesMensuel = (annee, mois) => Array.from({ length: COLONNES }, (_, i) => {
  const d = new Date(Date.UTC(annee, mois - 1, i + 1));
  const dow = d.getUTCDay();
  return { index: i, jour: d.getUTCDate(), date: d.toISOString().slice(0, 10), lettre: ['D', 'L', 'M', 'M', 'J', 'V', 'S'][dow], weekEnd: dow === 0 || dow === 6 };
});
export const joursOuvres = (colonnes) => colonnes.map((c) => (c.weekEnd ? 'R' : 'J'));

/** Rythmes ASH, identiques à joursRythme du serveur : l'alternance se poursuit d'un mois à l'autre. */
const semaineP = (rythme, date) => (Math.floor((Date.parse(date) / 86400000 - 4) / 7) % 2 === 1) === (rythme === 'alterneA');
export const joursRythme = (rythme, colonnes) => colonnes.map((c) => {
  if (rythme !== 'alterneA' && rythme !== 'alterneB') return c.weekEnd ? 'W' : 'J';
  if (semaineP(rythme, c.date)) return c.weekEnd ? 'W' : 'P';
  return c.weekEnd ? 'R' : 'J°';
});
/** Choix proposés, l'alternance étant décrite par la première semaine complète du mois. */
export const choixRythmes = (colonnes) => {
  const lundi = colonnes.find((c) => c.lettre === 'L');
  return [['equipe', 'J + week-end en équipe'], ...['alterneA', 'alterneB'].map((r) => [r, `Alterné : ${semaineP(r, lundi.date) ? 'P' : 'J°'} la semaine du ${lundi.jour}`])];
};

/** Lignes voisines du même service : nombre de lignes de la case, 0 si elle est déjà ouverte au-dessus. */
export const fusionServices = (lignes) => lignes.map((l, i) => {
  if (l.service && lignes[i - 1]?.service === l.service) return 0;
  let n = 1;
  while (l.service && lignes[i + n]?.service === l.service) n += 1;
  return n;
});

const congeDuJour = (ligne, date) => (ligne.conges || []).find((c) => (c.du || c.au) && (!c.du || date >= c.du) && (!c.au || date <= c.au));

/** Une ligne → cases à afficher : un jour, ou un congé qui couvre plusieurs colonnes. */
export const casesLigne = (ligne, colonnes) => {
  const out = [];
  for (const col of colonnes) {
    const conge = congeDuJour(ligne, col.date);
    const der = out[out.length - 1];
    if (conge && der?.conge === conge) { der.nb += 1; continue; }
    out.push({ index: col.index, nb: 1, conge, code: conge ? null : ligne.jours[col.index] || '' });
  }
  // Trop peu de place pour les dates : « CA » seul, comme sur le papier
  return out.map((c) => (c.conge ? { ...c, texte: c.nb < 4 ? c.conge.type : texteAbsence(c.conge) } : { ...c, texte: c.code === 'W' ? '' : c.code }));
};
