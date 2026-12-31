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
  paramedical_services: {
    rythmes: true,
    moisSeul: true, // les colonnes après la fin du mois restent vides
    compact: true, // une trentaine de noms : en-tête et légende resserrés
    tetes: ['MOIS', 'Noms'],
    entete: ['HOPITAL ST-JEAN DE MALTE', 'ORDRE DE MALTE', 'BP 56 NJOMBE'],
    titres: (mois, annee, numero) => [
      'ROTATION DU PERSONNEL PARAMEDICAL - SERVICES HOSPITALIERS',
      `DU MOIS ${/^[AO]/.test(mois) ? "D'" : 'DE '}${mois} ${annee}`,
      `ROT/PARMED/${String(numero).padStart(2, '0')}-${String(annee).slice(-2)}`,
    ],
    fichier: 'rotation-paramedical',
    codes: ['P', 'J', 'N', 'S', 'R'],
    gris: 'R',
    legende: [['P', 'Lundi à vendredi : 7 h 30 - 16 h 30'], ['S', 'Samedi : 7 h 30 - 16 h 30'], ['J', '7 h - 17 h 30'], ['N', '17 h - 7 h 30'], ['R', 'Repos']],
    note: '(1 heure de pause par jour)',
    signataires: { dds: 'La Directrice des soins', dg: 'Vu, le Directeur Général' },
  },
  laboratory: {
    rythmes: true,
    moisSeul: true,
    separations: true, // lignes vides entre les groupes
    grisWeekEnd: true, // samedis et dimanches grisés, quel que soit le code
    congeGris: true,
    tetes: ['DATE', 'NOMS'],
    adresse: ['Hôpital Saint Jean de Malte', 'B.P : 56 Njombé-Cameroun', 'Tél : 697092992/233211022'],
    titres: (mois, annee) => [`ROTATION MOIS ${/^[AO]/.test(mois) ? "D'" : 'DE '}${mois} ${annee} : SERVICE LABORATOIRE`],
    fichier: 'rotation-laboratoire',
    codes: ['P', 'J', 'N', 'S', 'R'],
    conges: { CA: 'CONGE ANNUEL', CM: 'CONGE DE MATERNITE', MAL: 'CONGE MALADIE' },
    legende: [
      ['P', 'Lundi à Vendredi : 07 h 30 min - 16 h 30 min'],
      ['S', 'Samedi : 07 h 30 min - 16 h 30 min'],
      ['J', 'Journée : 07 h 00 min - 17 h 30 min'],
      ['N', 'Nuit : 17 h 00 min - 07 h 30 min'],
      ['R', 'Repos'],
    ],
    signataires: { lab_coordinator: 'Le Coordonnateur des Laboratoires' },
    hauteurSignature: 88, // son cachet est plus haut que les autres
  },
  biomed_radio: {
    services: true,
    sections: true, // un tableau par service, son nom au-dessus
    entete: ['HOPITAL ST-JEAN DE MALTE', 'ORDRE DE MALTE', 'BP 56 NJOMBE'],
    titres: (mois, annee, numero) => [
      'ROTATION DU PERSONNEL',
      `MOIS ${/^[AO]/.test(mois) ? "D'" : 'DE '}${mois} ${annee}`,
      `ROT/BIOMED-RAD/${String(numero).padStart(2, '0')}-${String(annee).slice(-2)}`,
    ],
    fichier: 'rotation-biomed-radio',
    codes: ['J', 'J°', 'J/A', 'J°/A', 'A', 'R'],
    gris: 'R',
    legende: [
      ['J', '07 h 30 - 16 h 30'],
      ['J°', '09 h 00 - 15 h 00'],
      ['A', 'Astreinte à domicile lundi - vendredi : 16 h 30 - 07 h 30'],
      ['J°/A', 'samedi, dimanche & jours fériés : 07 h 30 à 07 h 30'],
      ['R', 'Repos'],
    ],
    note: '(1 heure de pause / j entre 12 H - 14 H)',
    signataires: { dds: 'La Directrice des soins', dg: 'Vu, le Directeur Général' },
  },
};
export const tetesDe = (modele) => modele.tetes || (modele.services ? ['Dates', 'Noms'] : ['JOURS', 'DATES']);
export const modeleDe = (schedule) => MODELES[schedule.scheduleType] || MODELES.majors;
export const titresMensuel = (schedule) => modeleDe(schedule).titres(
  scheduleService.getMonthName(schedule.month).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), schedule.year, schedule.month);

/** Les 31 colonnes : jours du mois, puis premiers jours du mois suivant (sans date si `moisSeul`). */
export const colonnesMensuel = (annee, mois, moisSeul = false) => Array.from({ length: COLONNES }, (_, i) => {
  const d = new Date(Date.UTC(annee, mois - 1, i + 1));
  const dow = d.getUTCDay();
  if (moisSeul && d.getUTCMonth() !== mois - 1) return { index: i, jour: '', date: d.toISOString().slice(0, 10), lettre: '', weekEnd: false, hors: true };
  return { index: i, jour: d.getUTCDate(), date: d.toISOString().slice(0, 10), lettre: ['D', 'L', 'M', 'M', 'J', 'V', 'S'][dow], weekEnd: dow === 0 || dow === 6 };
});
export const joursOuvres = (colonnes) => colonnes.map((c) => (c.weekEnd ? 'R' : 'J'));

const EQUIPE = ['J', 'J', 'J', 'J', 'J', 'W', 'W'];
const SEMAINE = ['J', 'J', 'J', 'J', 'J', 'R', 'R'];
const SEMAINE_P = ['P', 'P', 'P', 'P', 'P', 'R', 'R'];
const JOURS_NUITS = { semaine: [SEMAINE_P, SEMAINE_P], joursNuits: 'JJJRRRNNNRRR', nuitsJours: 'NNNRRRJJJRRR', nuits: 'NNNRRR' };
const REPOS_V = ['J', 'J', 'J', 'J°', 'R', 'R', 'R'];
const ASTREINTE = ['J°/A', 'J°/A', 'J°/A', 'J/A', 'J/A', 'A', 'A'];
/** Mêmes rythmes que backend/src/utils/programmeMensuel.js : [semaine impaire, semaine paire], ou cycle depuis `depart`. */
const RYTHMES = {
  hospital_services_agents: {
    equipe: [EQUIPE, EQUIPE],
    alterneA: [['P', 'P', 'P', 'P', 'P', 'W', 'W'], ['J°', 'J°', 'J°', 'J°', 'J°', 'R', 'R']],
    alterneB: [['J°', 'J°', 'J°', 'J°', 'J°', 'R', 'R'], ['P', 'P', 'P', 'P', 'P', 'W', 'W']],
  },
  paramedical_services: JOURS_NUITS,
  laboratory: JOURS_NUITS,
  biomed_radio: {
    semaine: [SEMAINE, SEMAINE],
    alterneA: [REPOS_V, ASTREINTE],
    alterneB: [ASTREINTE, REPOS_V],
  },
};
const numeroJour = (date) => Date.parse(date) / 86400000 - 4; // depuis le lundi 05/01/1970
const rythmesDe = (type) => RYTHMES[type] || RYTHMES.hospital_services_agents;
export const estCycle = (rythme, type) => typeof rythmesDe(type)[rythme] === 'string';
export const joursRythme = (rythme, colonnes, type, depart) => {
  const semaines = rythmesDe(type)[rythme] || Object.values(rythmesDe(type))[0];
  if (typeof semaines === 'string') {
    const debut = numeroJour(depart || colonnes[0].date);
    return colonnes.map((c) => semaines[(((numeroJour(c.date) - debut) % semaines.length) + semaines.length) % semaines.length]);
  }
  return colonnes.map((c) => { const n = numeroJour(c.date); return semaines[Math.floor(n / 7) % 2 === 1 ? 0 : 1][n % 7]; });
};
/** Choix proposés, l'alternance étant décrite par la première semaine complète du mois. */
export const choixRythmes = (colonnes, type) => {
  const lundi = colonnes.find((c) => c.lettre === 'L');
  const noms = { equipe: 'J + week-end en équipe', semaine: `${joursRythme('semaine', [lundi], type)[0]} + repos le week-end`, joursNuits: '3 jours, 3 repos, 3 nuits, 3 repos', nuitsJours: '3 nuits, 3 repos, 3 jours, 3 repos', nuits: '3 nuits, 3 repos' };
  return Object.keys(rythmesDe(type)).map((r) => [r, noms[r] || `Alterné : ${joursRythme(r, [lundi], type)[0]} la semaine du ${lundi.jour}`]);
};

/** Tableaux à dessiner : un seul, ou un par service pour les modèles à sections. */
export const tableauxMensuel = (modele, lignes) => {
  if (!modele.sections) return [{ titre: '', lignes }];
  const out = [];
  for (const l of lignes) {
    const der = out[out.length - 1];
    if (der && (!l.service || der.titre === l.service)) der.lignes.push(l);
    else out.push({ titre: l.service || '', lignes: [l] });
  }
  return out;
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
export const casesLigne = (ligne, colonnes, textes = null) => {
  const out = [];
  for (const col of colonnes) {
    const conge = congeDuJour(ligne, col.date);
    const der = out[out.length - 1];
    if (conge && der?.conge === conge) { der.nb += 1; continue; }
    out.push({ index: col.index, nb: 1, conge, code: conge ? null : ligne.jours[col.index] || '' });
  }
  // Trop peu de place pour les dates : « CA » seul, comme sur le papier
  return out.map((c) => (c.conge ? { ...c, texte: c.nb < 4 ? c.conge.type : textes?.[c.conge.type] || texteAbsence(c.conge) } : { ...c, texte: c.code === 'W' ? '' : c.code }));
};
/** Case grisée : les repos (ou le week-end travaillé des ASH), ou tout le week-end pour le laboratoire. */
export const estGrisee = (modele, c, colonnes) => {
  if (c.conge) return !!modele.congeGris;
  return modele.grisWeekEnd ? colonnes[c.index].weekEnd : !!c.code && c.code === modele.gris;
};
