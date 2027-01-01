// Scènes « GMAO » et « Achats » de la Salle de contrôle (étape 2). Même contrat
// que scenes.js ; `actuel: true` = chiffres sans historique, sans barre du temps.
import { AMBRE, boite, grille, mf, n0, paquets, pl, ROUGE, socle, somme } from './outils';

export const MODES_GMAO = ['Tous les équipements', 'En réparation', 'Hors service', 'Pièces à commander', 'Demandes de travaux'];
export const MODES_ACHATS = ['Montant des achats', 'Livraisons en retard', 'Par étape'];
const TURQUOISE = '#3fdcc4', VERT = '#a8df68', IVOIRE = '#f3ffe2';
const SERVICES_MAX = 12, CUBES_MAX = 63, PIECES_MAX = 10, FOURNISSEURS_MAX = 8, COMMANDES_MAX = 96;
const TRAVAUX = { Biomedical: 'Biomédical', MG: 'Moyens généraux', Informatique: 'Informatique', Autre: 'Autres demandes' };
const ETAPES = ['À commander', 'Commandées', 'Reçues en partie', 'Reçues'];
const compter = (liste, f) => liste.reduce((n, x) => n + (f(x) ? 1 : 0), 0);

export function preparerActivite({ periodes, gmao, achats: lignes }) {
  const ajouter = (e) => ({ nom: e.service, total: e.total, arret: e.arret, rep: compter(e.arret, (x) => x.statut === 'en_reparation'), hs: compter(e.arret, (x) => x.statut === 'hors_service') });
  let services = gmao.equipements.map(ajouter);
  if (services.length > SERVICES_MAX) {
    const reste = services.slice(SERVICES_MAX - 1);
    services = [...services.slice(0, SERVICES_MAX - 1), { nom: 'Autres services', total: somme(reste, 'total'), rep: somme(reste, 'rep'), hs: somme(reste, 'hs'), arret: reste.flatMap((s) => s.arret) }];
  }
  const nbEquipements = somme(services, 'total');
  const travaux = periodes.map((_, i) => gmao.travaux.filter((t) => t.i === i));
  // Mêmes services et même échelle, quel que soit le mois
  const types = Object.keys(TRAVAUX).filter((k) => gmao.travaux.some((t) => (TRAVAUX[t.type] ? t.type : 'Autre') === k));
  const maxTravaux = Math.max(1, ...gmao.travaux.map((t) => t.terminees + t.ouvertes + t.expirees));

  const totaux = new Map();
  for (const l of lignes) totaux.set(l.fournisseur, Math.max(totaux.get(l.fournisseur) || 0, l.montant12));
  const noms = [...totaux].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const tete = noms.length > FOURNISSEURS_MAX ? noms.slice(0, FOURNISSEURS_MAX - 1) : noms;
  const colonnes = tete.length < noms.length ? [...tete, 'Autres fournisseurs'] : tete;
  const parPeriode = periodes.map((_, i) => {
    const L = lignes.filter((l) => l.i === i);
    const four = colonnes.map((nom) => {
      const F = L.filter((l) => (tete.includes(l.fournisseur) ? l.fournisseur === nom : nom === 'Autres fournisseurs'));
      return { nom, montant: somme(F, 'montant12'), nb: somme(F, 'nb12'), retard: somme(F, 'retard'), enCours: somme(F.filter((l) => l.etape < 3), 'nb'), sansDate: somme(F, 'sansDate') };
    });
    const etapes = ETAPES.map((nom, e) => { const E = L.filter((l) => l.etape === e); return { nom, nb: somme(E, 'nb'), montant: somme(E, 'montant'), retard: somme(E, 'retard') }; });
    return { four, etapes, montant: somme(four, 'montant'), nb: somme(four, 'nb'), retard: somme(four, 'retard'), enCours: somme(four, 'enCours'), sansDate: somme(four, 'sansDate'), montantPeriode: somme(L, 'montantPeriode') };
  });
  return {
    services, nbEquipements, pieces: gmao.pieces, seuils: gmao.seuils, travaux, types,
    parCube: Math.max(1, Math.ceil(nbEquipements / 700), Math.ceil(Math.max(0, ...services.map((s) => s.total)) / CUBES_MAX)),
    parDemande: Math.ceil(maxTravaux / COMMANDES_MAX),
    travauxRecus: travaux.map((T) => somme(T, 'recues')),
    achats: parPeriode,
    maxAchat: Math.max(1, ...parPeriode.flatMap((p) => p.four.map((f) => f.montant))),
    parCommande: Math.ceil(Math.max(1, ...parPeriode.flatMap((p) => p.etapes.map((e) => e.nb))) / COMMANDES_MAX),
  };
}

const aCommander = (p) => p.stock <= p.min; // même règle que la page GMAO
export const retardsAchats = (d, i) => d.achats[i].retard;
/** Travaux en pause seulement : ceux qui attendent une signature sont déjà comptés dans Documents. */
export function alertesMaintenance(d, i) {
  if (i !== d.travaux.length - 1) return { connu: false, total: 0, horsService: 0, pieces: 0, travaux: 0 };
  const a = { horsService: somme(d.services, 'hs'), pieces: compter(d.pieces, aCommander), travaux: somme(d.travaux[i], 'pauseRetard') };
  return { connu: true, ...a, total: a.horsService + a.pieces + a.travaux };
}

const LIEN_GMAO = { lien: '/gmao', lienNom: 'Ouvrir la GMAO' };
const fin = (p) => (p.cle === '30j' ? 'aujourd’hui' : `fin ${p.nom}`);

function demandes(d, i, base) {
  const { it, lab } = base, p = d.periodes[i], der = i === d.periodes.length - 1, s = d.seuils;
  const rows = d.types.map((cle) => {
    const T = d.travaux[i].filter((t) => (TRAVAUX[t.type] ? t.type : 'Autre') === cle), r = { cle, nom: TRAVAUX[cle] };
    for (const k of ['recues', 'terminees', 'expirees', 'ouvertes', 'retard', 'pause', 'prises']) r[k] = somme(T, k);
    return r;
  });
  rows.forEach((r, k) => {
    const x = (k - (rows.length - 1) / 2) * 7;
    const info = {
      titre: r.nom,
      lignes: [
        ['Ouvertes', n0(r.ouvertes)], ['Dont en retard', n0(r.retard)],
        ...(der ? [['À prendre', n0(r.ouvertes - r.pause - r.prises)], ['En cours', n0(r.prises)], ['En pause', n0(r.pause)]] : []),
        ['Reçues sur la période', n0(r.recues)], ['Terminées', n0(r.terminees)], ['Délai expiré sans réponse', n0(r.expirees)],
      ],
      note: d.parDemande > 1 ? `Un cube représente environ ${d.parDemande} demandes.` : 'Un cube représente une demande de travaux.',
      ...(r.cle === 'Autre' ? {} : { lien: `/kanban/${r.cle}`, lienNom: 'Ouvrir le suivi technique' }),
    };
    it.push(boite(x, 0, 0, 5, 0.1, 5, '#1c5a5c', info));
    let j = 0;
    for (const [n, c] of [[r.terminees, TURQUOISE], [r.ouvertes - r.retard, AMBRE], [r.retard + r.expirees, ROUGE]]) {
      for (let q = paquets(n, d.parDemande); q > 0; q--, j++) it.push(boite(x + ((j % 4) - 1.5) * 1.16, 0.12 + (j >> 4) * 0.9, (((j >> 2) % 4) - 1.5) * 1.16, 1.02, 0.8, 1.02, c, info));
    }
    lab.push({ p: [x, Math.ceil(j / 16) * 0.9 + 0.9, 0], n: r.nom, v: pl(r.ouvertes, 'ouverte'), c: r.retard ? ROUGE : r.ouvertes ? AMBRE : TURQUOISE, cible: { info }, w: r.ouvertes });
  });
  const o = somme(rows, 'ouvertes'), r = somme(rows, 'retard');
  return {
    ...base, actuel: false, cam: [0.5, 0.48, 24],
    titre: o ? `${pl(o, 'demande de travaux ouverte', 'demandes de travaux ouvertes')}, ${r === o ? (o > 1 ? 'toutes en retard' : 'en retard') : `dont ${n0(r)} en retard`}` : 'Aucune demande de travaux ouverte',
    texte: `Situation ${fin(p)}. Turquoise : terminée sur la période. Jaune : ouverte. Rouge : en retard (plus de ${pl(s.normale, 'jour')}, ${n0(s.urgente)} si urgente, ${n0(s.programmable)} si programmable) ou délai expiré sans réponse.`,
    entetes: ['Service', 'Ouvertes', 'En retard', 'Reçues', 'Terminées', 'Expirées'],
    lignes: rows.map((x) => [x.nom, n0(x.ouvertes), n0(x.retard), n0(x.recues), n0(x.terminees), n0(x.expirees)]),
  };
}

function pieces(d, base) {
  const { it, lab } = base, vues = d.pieces.slice(0, PIECES_MAX), bas = compter(d.pieces, aCommander);
  const par = Math.max(1, Math.ceil(Math.max(0, ...vues.map((p) => Math.max(p.stock, p.min))) / 12));
  vues.forEach((p, i) => {
    const [x, z] = grille(i, vues.length, 5, 3.7, 5), ko = aCommander(p), h = paquets(Math.max(p.stock, p.min), par), plein = paquets(Math.max(0, p.stock), par);
    const info = {
      titre: p.nom, lignes: [['En stock', `${n0(p.stock)} ${p.unite || ''}`], ['Stock minimum', n0(p.min)], ['À commander', ko ? 'oui' : 'non']],
      note: `Les cubes éteints montrent ce qui manque pour atteindre le minimum.${par > 1 ? ` Un cube représente environ ${par} unités.` : ''}`, ...LIEN_GMAO,
    };
    it.push(boite(x, 0, z, 1.9, 0.06, 1.9, '#1c5a5c', info));
    for (let j = 0; j < h; j++) it.push(boite(x, 0.08 + j * 0.72, z, 1.5, 0.64, 1.5, j < plein ? (ko ? ROUGE : TURQUOISE) : '#33435f', info, j < plein ? 1 : 0.45));
    lab.push({ p: [x, h * 0.72 + 0.7, z], n: p.nom, v: `${n0(p.stock)} / ${n0(p.min)}`, c: ko ? ROUGE : TURQUOISE, cible: { info }, w: ko ? 9 : 1 });
  });
  return {
    ...base,
    titre: !d.pieces.length ? 'Aucune pièce de rechange enregistrée' : bas ? pl(bas, 'pièce de rechange à commander', 'pièces de rechange à commander') : 'Aucune pièce à commander',
    texte: d.pieces.length ? `Hauteur : quantité en stock, comparée au minimum. Rouge : minimum atteint, à commander.${d.pieces.length > PIECES_MAX ? ` Les ${PIECES_MAX} pièces les plus basses sur ${n0(d.pieces.length)}.` : ''}` : 'Le stock se remplit dans la GMAO, onglet des pièces de rechange. Cette vue s’allumera toute seule.',
    entetes: ['Pièce', 'En stock', 'Minimum'],
    lignes: d.pieces.map((p) => [p.nom, n0(p.stock), n0(p.min)]),
  };
}

export function maintenance(d, i, mode) {
  const it = [], lab = [], large = d.services.length > 8;
  const base = { couleur: TURQUOISE, cam: [0.6, 0.52, large ? 29 : 25], it, lab, actuel: true };
  if (mode === 4) return demandes(d, i, base);
  if (mode === 3) return pieces(d, base);
  d.services.forEach((s, k) => {
    const [x, z] = grille(k, d.services.length, 4, 5, 5.6), ok = s.total - s.rep - s.hs;
    const info = {
      titre: s.nom, lignes: [['Équipements', n0(s.total)], ['En service', n0(ok)], ['En réparation', n0(s.rep)], ['Hors service', n0(s.hs)]], ...LIEN_GMAO,
      note: d.parCube > 1 ? `Un cube représente environ ${d.parCube} équipements.` : 'Un cube représente un équipement.',
    };
    it.push(boite(x, 0, z, 3.5, 0.08, 3.5, '#1c5a5c', info));
    let j = 0;
    const poser = (n, statut, col, allume) => {
      const liste = s.arret.filter((e) => e.statut === statut);
      for (let q = 0; q < paquets(n, d.parCube); q++, j++) {
        const c = j % 9, e = d.parCube === 1 && liste[q];
        const sien = e ? { titre: e.nom, lignes: [['Service', s.nom], ['État', statut === 'hors_service' ? 'Hors service' : 'En réparation']], ...LIEN_GMAO } : info;
        it.push(boite(x + ((c % 3) - 1) * 1.1, 0.1 + Math.floor(j / 9) * 1.06, z + (Math.floor(c / 3) - 1) * 1.1, 0.98, 0.98, 0.98, col, sien, allume ? 1 : 0.16));
      }
    };
    poser(ok, 'actif', TURQUOISE, mode === 0);
    poser(s.rep, 'en_reparation', AMBRE, mode < 2);
    poser(s.hs, 'hors_service', ROUGE, mode !== 1);
    const v = [s.total, s.rep, s.hs][mode];
    lab.push({ p: [x, Math.ceil(j / 9) * 1.06 + 0.7, z], n: s.nom, v: n0(v), c: [TURQUOISE, AMBRE, ROUGE][mode], cible: { info }, w: v });
  });
  const rep = somme(d.services, 'rep'), hs = somme(d.services, 'hs'), n = d.nbEquipements;
  const arret = rep + hs;
  return {
    ...base,
    titre: !n ? 'Aucun équipement enregistré' : [
      `${pl(n, 'équipement')}, ${arret ? `${n0(arret)} à l’arrêt` : 'aucun à l’arrêt'}`,
      rep ? `${pl(rep, 'équipement')} en réparation` : 'Aucun équipement en réparation',
      hs ? `${pl(hs, 'équipement')} hors service` : 'Aucun équipement hors service',
    ][mode],
    texte: 'Chaque cube est un équipement, rangé par service, dans l’état indiqué sur sa fiche GMAO. Jaune : en réparation. Rouge : hors service.',
    entetes: ['Service', 'Équipements', 'En réparation', 'Hors service'],
    lignes: d.services.map((s) => [s.nom, n0(s.total), n0(s.rep), n0(s.hs)]),
  };
}

export function achats(d, i, mode) {
  const it = [], lab = [], A = d.achats[i], p = d.periodes[i];
  const base = { couleur: VERT, cam: [0.35, 0.62, 27], it, lab };
  const LIEN = { lien: '/commandes-fournisseurs', lienNom: 'Ouvrir le suivi des commandes' };
  const sansDate = A.sansDate ? ` ${pl(A.sansDate, 'commande en cours n’a', 'commandes en cours n’ont')} pas de date de livraison prévue : un retard ne peut pas y être vu.` : '';
  if (mode === 2) {
    A.etapes.forEach((e, k) => {
      const x = (k - 1.5) * 5.4, rouge = paquets(e.retard, d.parCommande), total = Math.max(rouge, paquets(e.nb, d.parCommande));
      const info = {
        titre: e.nom, lignes: [['Commandes', n0(e.nb)], ['Montant', `${mf(e.montant)} FCFA`], ...(k < 3 ? [['Livraisons en retard', n0(e.retard)]] : [])],
        note: d.parCommande > 1 ? `Un cube représente environ ${d.parCommande} commandes.` : 'Un cube représente une commande.', ...LIEN,
      };
      it.push(boite(x, 0, 0, 4.5, 0.1, 4.5, '#3f5a35', info));
      for (let j = 0; j < total; j++) it.push(boite(x + ((j % 4) - 1.5) * 1.05, 0.12 + (j >> 4) * 0.8, (((j >> 2) % 4) - 1.5) * 1.05, 0.92, 0.7, 0.92, j < rouge ? ROUGE : [AMBRE, '#d6f2b0', '#d6f2b0', VERT][k], info));
      lab.push({ p: [x, Math.ceil(total / 16) * 0.8 + 0.8, 0], n: e.nom, v: n0(e.nb), c: e.retard ? ROUGE : VERT, cible: { info }, w: e.nb });
    });
    return {
      ...base,
      titre: `${pl(A.enCours, 'commande')} en cours sur ${n0(somme(A.etapes, 'nb'))}`,
      texte: `Le parcours d’une commande, de gauche à droite, ${fin(p)}. Rouge : livraison en retard.${sansDate}`,
      entetes: ['Étape', 'Commandes', 'Montant (FCFA)', 'En retard'],
      lignes: A.etapes.map((e) => [e.nom, n0(e.nb), n0(e.montant), n0(e.retard)]),
    };
  }
  const centre = { titre: 'L’hôpital', lignes: [['Achats sur 12 mois', `${mf(A.montant)} FCFA`], ['Commandes', n0(A.nb)], ['En cours', n0(A.enCours)]], ...LIEN };
  it.push(socle(0, 0, 0, 1.9, 0.3, '#3f5a35', centre), boite(0, 0.3, 0, 0.85, 2.3, 2.3, IVOIRE, centre), boite(0, 0.3, 0, 2.3, 2.3, 0.85, IVOIRE, centre));
  A.four.forEach((f, k) => {
    if (!f.nb && !f.enCours) return; // rien sur ces 12 mois
    const t = (k / A.four.length) * 6.2832 + 0.35, x = Math.cos(t) * 8.6, z = Math.sin(t) * 7.2, h = 0.3 + (f.montant / d.maxAchat) * 5.6, allume = mode === 0 || f.retard > 0;
    const info = {
      titre: f.nom, ...LIEN,
      lignes: [['Achats sur 12 mois', `${mf(f.montant)} FCFA`], ['Part du total', `${Math.round((f.montant / (A.montant || 1)) * 100)}\u00a0%`], ['Commandes en cours', n0(f.enCours)], ['Livraisons en retard', n0(f.retard)]],
    };
    it.push(socle(x, 0, z, 1.5, 0.1, '#3f5a35', info, allume ? 1 : 0.3), boite(x, 0.1, z, 1.5, h, 1.5, mode === 1 && f.retard ? ROUGE : VERT, info, allume ? 1 : 0.16));
    // Commandes en route vers l'hôpital : 5 colis au plus
    const colis = Math.min(5, f.enCours);
    for (let c = 0; c < colis; c++) {
      const u = (c + 1) / (colis + 1);
      it.push(boite(x * (1 - u), h * (1 - u) + 2.4 * u + Math.sin(u * Math.PI) * 2.6, z * (1 - u), 0.4, 0.4, 0.4, c < f.retard ? ROUGE : IVOIRE, info, allume ? 1 : 0.2));
    }
    lab.push({ p: [x, h + 0.9, z], n: f.nom, v: mode === 1 ? n0(f.retard) : mf(f.montant), c: mode === 1 && f.retard ? ROUGE : VERT, cible: { info }, w: mode === 1 ? f.retard : f.montant });
  });
  const tri = [...A.four].filter((f) => f.nb || f.enCours).sort((a, b) => b.montant - a.montant), pire = [...tri].sort((a, b) => b.retard - a.retard)[0];
  return {
    ...base,
    titre: !tri.length ? 'Aucune commande sur 12 mois'
      : mode === 1 ? (A.retard ? `${pl(A.retard, 'livraison')} en retard, d’abord chez ${pire.nom}` : 'Aucune livraison en retard connue')
        : `${mf(A.montant)} FCFA commandés, ${Math.round((tri[0].montant / (A.montant || 1)) * 100)}\u00a0% chez ${tri[0].nom}`,
    texte: `${pl(A.nb, 'commande')} sur les 12 mois jusqu’${p.cle === '30j' ? 'à aujourd’hui' : `à ${fin(p)}`}, d’après le Suivi des commandes. Chaque tour est un fournisseur, les colis sont les commandes en cours.${mode === 1 ? sansDate : ''}`,
    entetes: ['Fournisseur', 'Achats (FCFA)', 'Commandes', 'En cours', 'En retard'],
    lignes: tri.map((f) => [f.nom, n0(f.montant), n0(f.nb), n0(f.enCours), n0(f.retard)]),
  };
}
