// Scènes de la Salle de contrôle : transforme les chiffres de
// /api/salle-controle en volumes, étiquettes, titre et tableau. Aucune 3D ici
// (cf. moteur.js) ; le tableau 2D affiche exactement les mêmes nombres.
import { hasard } from './moteur';
import { AMBRE, boite, GRIS, grille, mf, n0, n1, paquets, pl, ROUGE, socle } from './outils';
import { achats, alertesMaintenance, maintenance, MODES_ACHATS, MODES_GMAO, preparerActivite, retardsAchats } from './scenesActivite';
import { alertesCaisse, alertesPersonnel, caisse, MODES_CAISSE, MODES_RH, personnel, preparerGestion } from './scenesGestion';

export const DOMAINES = [
  { cle: 'docs', nom: 'Documents', couleur: '#7cc4ff', ciel: ['#25669c', '#0d2340'] },
  { cle: 'rh', nom: 'Personnel', couleur: '#f09ad6', ciel: ['#84487f', '#2a1534'] },
  { cle: 'gmao', nom: 'GMAO', couleur: '#3fdcc4', ciel: ['#1b7274', '#0a2633'] },
  { cle: 'achats', nom: 'Achats', couleur: '#a8df68', ciel: ['#4f7340', '#142a26'] },
  { cle: 'caisse', nom: 'Caisse', couleur: '#a79bff', ciel: ['#5448a3', '#1a1740'] },
];
export const SYNTHESE = { cle: 'syn', nom: 'Synthèse', couleur: '#8fb8ff', ciel: ['#2f5f9e', '#122447'] };
export const MODES = { syn: [], docs: ['Tous les documents', 'En attente', 'Délai dépassé', 'Où ça bloque'], rh: MODES_RH, gmao: MODES_GMAO, achats: MODES_ACHATS, caisse: MODES_CAISSE };
export const SATELLITES = DOMAINES.map((d, i) => {
  const t = (i / DOMAINES.length) * 6.2832 + 1.5708;
  return { cle: d.cle, couleur: d.couleur, actif: true, x: Math.cos(t) * 8.4, z: Math.sin(t) * 7.4 };
});

const BLEU = DOMAINES[0].couleur;
const FEUILLES_MAX = 46, TYPES_MAX = 8;
export function nomPeriode(p) {
  if (p.cle === '30j') return '30 derniers jours';
  const [a, m] = p.cle.split('-').map(Number);
  return new Date(a, m - 1, 15).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
}

/** Regroupe la réponse du serveur par période : types de documents et postes signataires. */
export function preparer(data) {
  const totaux = new Map();
  for (const c of data.crees) if (c.type !== 'Autre') totaux.set(c.type, (totaux.get(c.type) || 0) + c.crees);
  // Mêmes piles, au même endroit, quel que soit le mois
  const types = [...totaux].sort((a, b) => b[1] - a[1]).slice(0, TYPES_MAX - 1).map(([t]) => t);
  const AUTRES = 'Autres types';
  const vide = (nom) => ({ nom, crees: 0, signes: 0, autres: 0, attente: 0, retard: 0, expires: 0, jours: 0 });
  const periodes = data.periodes.map((p) => ({ ...p, nom: nomPeriode(p), types: [...types, AUTRES].map(vide), postes: new Map(), total: vide('') }));
  const ranger = (r, ...cibles) => { for (const c of cibles) for (const k of ['crees', 'signes', 'autres', 'attente', 'retard', 'expires', 'jours']) c[k] += r[k] || 0; };
  for (const r of [...data.crees, ...data.bloques]) {
    const p = periodes[r.i], t = types.indexOf(r.type);
    const cibles = [p.total, p.types[t < 0 ? types.length : t]];
    if (r.poste) {
      if (!p.postes.has(r.poste)) p.postes.set(r.poste, vide(r.poste));
      cibles.push(p.postes.get(r.poste));
    }
    ranger(r, ...cibles);
  }
  const pile = (t) => t.signes + t.autres + t.attente + t.expires;
  let maxPile = 1, maxPoste = 1;
  for (const p of periodes) {
    p.postes = [...p.postes.values()].sort((a, b) => b.attente + b.expires - a.attente - a.expires);
    for (const t of p.types) maxPile = Math.max(maxPile, pile(t));
    for (const s of p.postes) maxPoste = Math.max(maxPoste, s.attente + s.expires);
  }
  return { ...preparerActivite(data), ...preparerGestion(data), periodes, lateDays: data.lateDays, parFeuille: Math.ceil(maxPile / FEUILLES_MAX), parBloc: Math.ceil(maxPoste / FEUILLES_MAX) };
}

const aTraiter = (t) => t.retard + t.expires;
const quand = (p) => (p.cle === '30j' ? 'Sur les 30 derniers jours' : `À la fin de ${p.nom}`);
const unite = (par, objet) => (par > 1 ? `${objet} représente environ ${par} documents.` : `${objet} représente un document.`);

function documents(d, p, mode) {
  const it = [], lab = [], T = p.total, seuil = pl(d.lateDays, 'jour');
  const base = { couleur: BLEU, cam: [0.55, 0.5, 26], it, lab };
  if (mode === 3) {
    const tete = p.postes.slice(0, p.postes.length > 8 ? 7 : 8);
    const reste = p.postes.slice(tete.length);
    const groupes = reste.length ? [...tete, reste.reduce((s, x) => { for (const k of ['attente', 'retard', 'expires', 'jours']) s[k] += x[k]; return s; }, { nom: 'Autres signataires', attente: 0, retard: 0, expires: 0, jours: 0 })] : tete;
    groupes.forEach((s, i) => {
      const n = s.attente + s.expires, [x, z] = grille(i, groupes.length, 4, 5, 5.4);
      const info = {
        titre: s.nom, lien: '/workflow-dashboard', lienNom: 'Ouvrir le suivi des circuits',
        lignes: [['En attente de signature', n0(s.attente)], [`Dont depuis ${seuil} ou plus`, n0(s.retard)], ['Délai expiré sans signature', n0(s.expires)], ['Attente moyenne', `${n1(n ? s.jours / n : 0)} jours`]],
        note: unite(d.parBloc, 'Un volume'),
      };
      it.push(socle(x, 0, z, 1.7, 0.12, '#31507c', info));
      let j = 0;
      for (const [q, c] of [[s.attente - s.retard, AMBRE], [aTraiter(s), ROUGE]]) {
        for (let k = paquets(q, d.parBloc); k > 0; k--, j++) it.push(boite(x + ((j % 2) - 0.5) * 1.15, 0.14 + (j >> 2) * 0.36, z + (((j % 4) >> 1) - 0.5) * 1.15, 1, 0.3, 1, c, info));
      }
      lab.push({ p: [x, 0.9 + Math.ceil(j / 4) * 0.36, z], n: s.nom, v: n0(n), c: aTraiter(s) ? ROUGE : AMBRE, cible: { info }, w: n });
    });
    const premier = p.postes[0];
    return {
      ...base,
      titre: premier ? `${premier.nom} : ${pl(premier.attente + premier.expires, 'document bloqué', 'documents bloqués')}` : 'Aucun document bloqué',
      texte: `${quand(p)}, ${n0(T.attente)} en attente de signature et ${n0(T.expires)} dont le délai a expiré. Jaune : en attente. Rouge : ${seuil} ou plus, ou délai expiré.`,
      entetes: ['Signataire', 'En attente', 'En retard', 'Expirés', 'Attente moy. (j)'],
      lignes: p.postes.map((s) => [s.nom, n0(s.attente), n0(s.retard), n0(s.expires), n1(s.jours / (s.attente + s.expires || 1))]),
    };
  }
  p.types.forEach((t, i) => {
    const [x, z] = grille(i, p.types.length, 4, 4.6, 5.6);
    const info = {
      titre: t.nom, lien: '/archives', lienNom: 'Ouvrir les archives',
      lignes: [['Créés', n0(t.crees)], ['Signés', n0(t.signes)], ['En attente de signature', n0(t.attente)], [`Dont depuis ${seuil} ou plus`, n0(t.retard)], ['Délai expiré sans signature', n0(t.expires)], ['Brouillons, rejetés, en pause', n0(t.autres)]],
      note: unite(d.parFeuille, 'Une feuille'),
    };
    const r = hasard(i * 50 + 1);
    let j = 0;
    const poser = (n, col, allume) => {
      for (let q = paquets(n, d.parFeuille); q > 0; q--, j++) it.push(boite(x + (r() - 0.5) * 0.16, j * 0.11, z + (r() - 0.5) * 0.16, 2.05, 0.085, 2.75, col, info, allume ? 1 : 0.16));
    };
    poser(t.signes, BLEU, mode === 0);
    poser(t.autres, GRIS, mode === 0);
    poser(t.attente - t.retard, AMBRE, mode < 2);
    poser(t.expires, ROUGE, mode !== 1);
    poser(t.retard, ROUGE, true);
    const v = [t.signes + t.autres + t.attente + t.expires, t.attente, aTraiter(t)][mode];
    lab.push({ p: [x, j * 0.11 + 0.7, z], n: t.nom, v: n0(v), c: [BLEU, AMBRE, ROUGE][mode], cible: { info }, w: v });
  });
  const titre = [
    `${pl(T.crees, 'document créé', 'documents créés')}, dont ${pl(T.signes, 'signé')}`,
    `${pl(T.attente, 'document')} en attente de signature`,
    `${pl(aTraiter(T), 'document')} au délai dépassé`,
  ][mode];
  return {
    ...base, titre,
    texte: mode === 2
      ? `${quand(p)}, ${n0(T.retard)} en attente depuis ${seuil} ou plus, et ${n0(T.expires)} dont le circuit a expiré sans signature.`
      : `${quand(p)}. Chaque pile est un type de document. Bleu : signé. Jaune : en attente. Rouge : en retard ou délai expiré. Gris : brouillon ou rejeté. Les documents plus anciens encore bloqués sont aussi dans les piles.`,
    entetes: ['Type', 'Créés', 'Signés', 'En attente', 'En retard', 'Expirés'],
    lignes: p.types.map((t) => [t.nom, n0(t.crees), n0(t.signes), n0(t.attente), n0(t.retard), n0(t.expires)]),
  };
}

function synthese(d, i) {
  const p = d.periodes[i], T = p.total, G = alertesMaintenance(d, i), R = retardsAchats(d, i), H = alertesPersonnel(d, i), C = alertesCaisse(d, i), K = d.caisse[i];
  const points = aTraiter(T) + G.total + R + H + C, simple = T.attente - T.retard, somme = points + simple;
  const info = {
    titre: pl(points, 'point à traiter', 'points à traiter'),
    choix: [
      { nom: 'Délai de signature expiré', n: T.expires, aller: 'docs', mode: 2 },
      { nom: 'Signatures en retard', n: T.retard, aller: 'docs', mode: 2 },
      { nom: 'Travaux en pause, en retard', n: G.travaux, aller: 'gmao', mode: 4 },
      { nom: 'Équipements hors service', n: G.horsService, aller: 'gmao', mode: 2 },
      { nom: 'Pièces à commander', n: G.pieces, aller: 'gmao', mode: 3 },
      { nom: 'Livraisons en retard', n: R, aller: 'achats', mode: 1 },
      { nom: 'Échéances du personnel dépassées', n: H, aller: 'rh', mode: 2 },
      { nom: 'Journées de caisse sans folio envoyé', n: C, aller: 'caisse', mode: 3 },
    ].filter((c) => c.n).map((c) => ({ ...c, valeur: n0(c.n) })).concat({ nom: 'Voir qui bloque les signatures', valeur: '', aller: 'docs', mode: 3 }),
    note: `Une ligne ouvre la scène concernée, déjà filtrée.${G.connu ? '' : ' Maintenance et personnel : points connus pour la période la plus récente seulement.'}`,
  };
  const vues = { docs: documents(d, p, 0), gmao: maintenance(d, i, 0), achats: achats(d, i, 0), rh: personnel(d, i, 0), caisse: caisse(d, i, 0) };
  const chiffres = { docs: n0(T.crees), gmao: `${n0(d.nbEquipements)} équip.`, achats: `${mf(d.achats[i].montant)} F`, rh: `${n0(d.rh.effectif)} pers.`, caisse: K.tenu ? `${mf(K.recettes)} F` : K.totalRub ? `${mf(K.totalRub)} F` : 'non tenue' };
  return {
    couleur: SYNTHESE.couleur, cam: [0.3, 0.5, 25], it: [], info,
    sphere: somme ? [[points / somme, ROUGE], [1, AMBRE]] : [[1, SYNTHESE.couleur]],
    nuages: SATELLITES.map((s) => ({ x: s.x, z: s.z, it: vues[s.cle].it })),
    lab: [
      ...DOMAINES.map((dom, k) => ({
        p: [SATELLITES[k].x, 3.1, SATELLITES[k].z], n: dom.nom, v: chiffres[dom.cle],
        c: dom.couleur, cible: { aller: dom.cle }, w: 5,
      })),
      { p: [0, 5.6, 0], n: 'À traiter', v: n0(points), c: points ? ROUGE : SYNTHESE.couleur, cible: { info }, w: 1e9 },
    ],
    titre: points ? `${pl(points, 'point à traiter', 'points à traiter')} dans la GED` : 'Rien à traiter dans la GED',
    texte: `${quand(p)} : ${[
      aTraiter(T) && pl(aTraiter(T), 'signature en retard ou expirée', 'signatures en retard ou expirées'),
      G.total && pl(G.total, 'point de maintenance', 'points de maintenance'),
      R && pl(R, 'livraison en retard', 'livraisons en retard'),
      H && pl(H, 'échéance du personnel dépassée', 'échéances du personnel dépassées'),
      C && pl(C, 'journée de caisse sans folio', 'journées de caisse sans folio'),
    ].filter(Boolean).join(', ') || 'aucun retard connu'}. Sphère en rouge : à traiter. En jaune : signature en attente, dans les temps.`,
    entetes: ['Domaine et mesure', 'Nombre'],
    lignes: [
      ['Documents créés', n0(T.crees)], ['Documents signés', n0(T.signes)], ['En attente de signature', n0(T.attente)], ['Dont en retard', n0(T.retard)], ['Délai expiré sans signature', n0(T.expires)],
      ['Équipements (aujourd’hui)', n0(d.nbEquipements)],
      ...(G.connu ? [['Équipements hors service', n0(G.horsService)], ['Pièces à commander', n0(G.pieces)], ['Travaux en pause, en retard', n0(G.travaux)]] : []),
      ['Achats sur 12 mois (FCFA)', n0(d.achats[i].montant)], ['Livraisons en retard', n0(R)],
      ['Personnel en poste (aujourd’hui)', n0(d.rh.effectif)], ['Personnes absentes sur la période', n0(d.rh.absents[i])], ...(G.connu ? [['Échéances du personnel dépassées', n0(H)]] : []),
      ...(K.tenu ? [['Recettes de caisse en espèces (FCFA)', n0(K.recettes)], ['Dépenses de caisse (FCFA)', n0(K.depenses)], ['Solde de la caisse (FCFA)', n0(K.solde)]] : []),
      ['Journées de caisse sans folio envoyé', n0(C)],
    ],
  };
}

export function composer(d, scene, i, mode) {
  if (scene === 'syn') return synthese(d, i);
  if (scene === 'gmao') return maintenance(d, i, mode);
  if (scene === 'achats') return achats(d, i, mode);
  if (scene === 'rh') return personnel(d, i, mode);
  if (scene === 'caisse') return caisse(d, i, mode);
  return documents(d, d.periodes[i], mode);
}
export const alertes = (d, i) => ({ docs: aTraiter(d.periodes[i].total), gmao: alertesMaintenance(d, i).total, achats: retardsAchats(d, i), rh: alertesPersonnel(d, i), caisse: alertesCaisse(d, i) });
/** Hauteurs de la barre du temps : ce que compte la scène affichée, période par période. */
export const barres = (d, scene) => ({ gmao: d.travauxRecus, achats: d.achats.map((a) => a.montantPeriode), rh: d.rh.absents, caisse: d.caisse.map((c) => c.total || c.totalRub) }[scene] || d.periodes.map((p) => p.total.crees));
