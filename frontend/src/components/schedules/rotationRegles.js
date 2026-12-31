// frontend/src/components/schedules/rotationRegles.js
// Règles communes à la saisie, à l'affichage et au PDF de la rotation du
// personnel paramédical (contenu : voir backend/src/utils/rotationParamedicale.js).

export const RYTHMES = [
  { code: 'RRRJJJRRRNNN', label: '3 jours, 3 repos, 3 nuits, 3 repos' },
  { code: 'NNNRRRJJJRRR', label: '3 nuits, 3 repos, 3 jours, 3 repos' },
  { code: 'RRRNNN', label: '3 nuits, 3 repos' },
  { code: 'JJJJJRR', label: '5 jours, 2 repos' },
];
export const HORAIRES = {
  J: 'Journée : 7 heures - 17 heures 30',
  N: 'Nuit : 17 heures 00 - 7 heures 30',
  P: 'Lundi à vendredi : 7 h 30 - 16 h 30',
  R: 'Repos',
};
export const ENTETE = ['HOPITAL ST-JEAN DE MALTE', 'ORDRE DE MALTE', 'BP 56 NJOMBE'];
export const PAUSE = '(1 heure de pause par jour)';
export const SIGNATAIRES = { dds: 'La Directrice des soins', dg: 'Vu, le Directeur Général' };

const modulo = (n, m) => ((n % m) + m) % m;
export const joursDuRythme = (rythme, decalage, n) => Array.from({ length: n }, (_, i) => (rythme ? rythme[modulo(decalage + i, rythme.length)] : ''));

/** « CA DU 10/10 - 25/11/26 » ; sans date de fin : « CA DU 08/10 - » */
export const texteAbsence = (a) => {
  if (!a?.type) return '';
  const jm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  if (!a.du && !a.au) return a.type;
  if (!a.du) return `${a.type} JUSQU'AU ${jm(a.au)}/${a.au.slice(2, 4)}`;
  return `${a.type} DU ${jm(a.du)} - ${a.au ? `${jm(a.au)}/${a.au.slice(2, 4)}` : ''}`.trim();
};

/** Une personne → lignes de texte de sa case ; grisée si absente et non remplacée (SP). */
export const lignesPersonne = (p) => [
  { texte: p.nom, taille: 1 },
  ...(p.absence ? [{ texte: texteAbsence(p.absence), taille: 0.62 }] : []),
  ...(p.absence && p.remplacant ? [{ texte: p.remplacant, taille: 1 }] : []),
];
export const estGrisee = (p) => !!p.absence && /^SP$/i.test(p.remplacant || '');

/** En-têtes fusionnés : colonnes voisines du même groupe. */
export const groupesColonnes = (colonnes) => {
  const out = [];
  colonnes.forEach((c, i) => {
    const der = out[out.length - 1];
    if (der && der.groupe === c.groupe && c.groupe && c.service && der.services) der.nb += 1;
    else out.push({ groupe: c.groupe, debut: i, nb: 1, services: !!c.service });
  });
  return out;
};

export const titreRotation = (schedule, nomMois) => [
  'ROTATION DU PERSONNEL PARAMEDICAL - SERVICES HOSPITALIERS',
  `ET PHARMACIE DU MOIS ${nomMois.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')} ${schedule.year}`,
  `ROT/PARMED-PHCIE/${String(schedule.month).padStart(2, '0')}-${String(schedule.year).slice(-2)}`,
];
