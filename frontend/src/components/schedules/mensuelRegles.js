// frontend/src/components/schedules/mensuelRegles.js
// Règles communes à la saisie, à l'affichage et au PDF des programmes mensuels
// (contenu : voir backend/src/utils/programmeMensuel.js).
import scheduleService from '../../services/scheduleService';
import { texteAbsence } from './rotationRegles';

export const COLONNES = 31;
export const MODELES = {
  majors: { titre: 'PROGRAMME DES MAJORS', fichier: 'programme-majors', legende: ["J = 07h 30' - 16 h 30'", 'R = Repos'] },
};
export const modeleDe = (schedule) => MODELES[schedule.scheduleType] || MODELES.majors;
export const SIGNATAIRES = { dds: 'La Directrice des Soins', dg: 'Vu le Directeur Général' };
export const titreMensuel = (schedule) => `${modeleDe(schedule).titre} : ${scheduleService.getMonthName(schedule.month).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')} ${schedule.year}`;

/** Les 31 colonnes : jours du mois, puis premiers jours du mois suivant. */
export const colonnesMensuel = (annee, mois) => Array.from({ length: COLONNES }, (_, i) => {
  const d = new Date(Date.UTC(annee, mois - 1, i + 1));
  const dow = d.getUTCDay();
  return { index: i, jour: d.getUTCDate(), date: d.toISOString().slice(0, 10), lettre: ['D', 'L', 'M', 'M', 'J', 'V', 'S'][dow], weekEnd: dow === 0 || dow === 6 };
});
export const joursOuvres = (colonnes) => colonnes.map((c) => (c.weekEnd ? 'R' : 'J'));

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
  return out.map((c) => (c.conge ? { ...c, texte: c.nb < 4 ? c.conge.type : texteAbsence(c.conge) } : { ...c, texte: c.code }));
};
