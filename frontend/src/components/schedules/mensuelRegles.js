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

const EQUIPE = ['J', 'J', 'J', 'J', 'J', 'W', 'W'];
const SEMAINE = ['J', 'J', 'J', 'J', 'J', 'R', 'R'];
const REPOS_V = ['J', 'J', 'J', 'J°', 'R', 'R', 'R'];
const ASTREINTE = ['J°/A', 'J°/A', 'J°/A', 'J/A', 'J/A', 'A', 'A'];
/** Mêmes rythmes que backend/src/utils/programmeMensuel.js : [semaine impaire, semaine paire], du lundi au dimanche. */
const RYTHMES = {
  hospital_services_agents: {
    equipe: [EQUIPE, EQUIPE],
    alterneA: [['P', 'P', 'P', 'P', 'P', 'W', 'W'], ['J°', 'J°', 'J°', 'J°', 'J°', 'R', 'R']],
    alterneB: [['J°', 'J°', 'J°', 'J°', 'J°', 'R', 'R'], ['P', 'P', 'P', 'P', 'P', 'W', 'W']],
  },
  biomed_radio: {
    semaine: [SEMAINE, SEMAINE],
    alterneA: [REPOS_V, ASTREINTE],
    alterneB: [ASTREINTE, REPOS_V],
  },
};
const numeroJour = (date) => Date.parse(date) / 86400000 - 4; // depuis le lundi 05/01/1970
const rythmesDe = (type) => RYTHMES[type] || RYTHMES.hospital_services_agents;
export const joursRythme = (rythme, colonnes, type) => {
  const semaines = rythmesDe(type)[rythme] || Object.values(rythmesDe(type))[0];
  return colonnes.map((c) => { const n = numeroJour(c.date); return semaines[Math.floor(n / 7) % 2 === 1 ? 0 : 1][n % 7]; });
};
/** Choix proposés, l'alternance étant décrite par la première semaine complète du mois. */
export const choixRythmes = (colonnes, type) => {
  const lundi = colonnes.find((c) => c.lettre === 'L');
  const noms = { equipe: 'J + week-end en équipe', semaine: 'J + repos le week-end' };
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
