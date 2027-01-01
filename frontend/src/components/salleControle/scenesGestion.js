// Scènes « Personnel » et « Caisse » de la Salle de contrôle (étape 3). Même
// contrat que scenes.js ; `actuel: true` = chiffres sans historique.
import { AMBRE, boite, GRIS, grille, mf, n0, paquets, pion, pl, ROUGE, socle, somme } from './outils';
import { hasard } from './moteur';

export const MODES_RH = ['Par service', 'Absents', 'Échéances'];
export const MODES_CAISSE = ['Recettes et dépenses', 'Solde', 'Espèces et Orange Money', 'Recettes par rubrique'];
const ROSE = '#f09ad6', ROSE_CLAIR = '#fbe3f4', SOCLE_RH = '#7d3f78';
const VIOLET = '#a79bff', IVOIRE = '#e8e3ff', ORANGE = '#ff9d5c', SOCLE_CAISSE = '#3d3577';
const SERVICES_MAX = 12, PIONS_MAX = 210, RUBRIQUES_MAX = 8, MOIS_VUS = 12;
const ECHEANCES = { contrat: 'Fin de contrat', essai: 'Fin de période d’essai', cni: 'CNI expirée', visite: 'Visite médicale', retraite: 'Départ à la retraite' };
const RUBRIQUES = {
  CAUTION: 'Cautions', 'RESTE A PAYER': 'Reste à payer', 'CLIENT COMPTANT': 'Clients comptant', LABO: 'Laboratoire', PHARMA: 'Pharmacie', CARDIO: 'Cardiologie',
  ORL: 'ORL', OPHTALMO: 'Ophtalmologie', GASTRO: 'Gastro-entérologie', PASS: 'Pass gardes-malades', AUTRES: 'Autres recettes',
};
const nomRubrique = (l) => RUBRIQUES[l] || l.charAt(0) + l.slice(1).toLowerCase();
const MOINS = '\u2212', signe = (x) => `${x < 0 ? MOINS : '+'}${mf(Math.abs(x))}`;
const montant = (x) => `${x < 0 ? MOINS : ''}${mf(Math.abs(x))} FCFA`;
const surPeriode = (p) => (p.cle === '30j' ? 'sur les 30 derniers jours' : `en ${p.nom}`);

export function preparerGestion({ periodes, rh, caisse }) {
  let services = rh.services.map((s) => ({ ...s, nom: s.service, membres: [s.service] }));
  if (services.length > SERVICES_MAX) {
    const reste = services.slice(SERVICES_MAX - 1), types = {};
    for (const s of reste) for (const [k, v] of Object.entries(s.types)) { types[k] ??= { depassees: 0, proches: 0 }; types[k].depassees += v.depassees; types[k].proches += v.proches; }
    const autres = { nom: 'Autres services', membres: reste.map((s) => s.service), types };
    for (const k of ['total', 'depassees', 'proches', 'aVenir', 'sansVisite']) autres[k] = somme(reste, k);
    services = [...services.slice(0, SERVICES_MAX - 1), autres];
  }
  const effectif = somme(services, 'total');
  const absences = periodes.map((_, i) => services.map((s) => {
    const A = rh.absences.filter((a) => a.i === i && s.membres.includes(a.service));
    return { absents: somme(A, 'absents'), jour: somme(A, 'jour') };
  }));
  const totaux = new Map();
  for (const c of caisse) for (const r of c.rubriques) totaux.set(r.libelle, (totaux.get(r.libelle) || 0) + r.montant);
  // Mêmes rubriques au même endroit et même échelle, quel que soit le mois
  const noms = [...totaux].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const tete = noms.length > RUBRIQUES_MAX ? noms.slice(0, RUBRIQUES_MAX - 1) : noms;
  const mois = caisse.map((c) => {
    const rub = tete.map((n) => ({ nom: nomRubrique(n), montant: c.rubriques.find((r) => r.libelle === n)?.montant || 0 }));
    if (tete.length < noms.length) rub.push({ nom: 'Autres rubriques', montant: somme(c.rubriques.filter((r) => !tete.includes(r.libelle)), 'montant') });
    return { ...c, rub, totalRub: somme(c.rubriques, 'montant'), total: c.recettes + c.om, tenu: c.solde !== null };
  });
  return {
    rh: { ...rh, services, effectif, absences, parPion: Math.max(1, Math.ceil(effectif / PIONS_MAX)), absents: absences.map((A) => somme(A, 'absents')) },
    caisse: mois,
    maxMois: Math.max(1, ...mois.map((m) => Math.max(m.total, m.depenses))),
    maxSolde: Math.max(1, ...mois.map((m) => Math.abs(m.solde || 0))),
    maxRubrique: Math.max(1, ...mois.flatMap((m) => m.rub.map((r) => r.montant))),
  };
}

/** Échéances dépassées : connues pour aujourd'hui seulement. */
export const alertesPersonnel = (d, i) => (i === d.periodes.length - 1 ? d.rh.services.reduce((n, s) => n + somme(Object.values(s.types), 'depassees'), 0) : 0);
export const alertesCaisse = (d, i) => d.caisse[i].manquants;

const LIENS_RH = [{ lien: '/rh/personnel', lienNom: 'Ouvrir le personnel' }, { lien: '/rh/absences', lienNom: 'Ouvrir les absences' }, { lien: '/rh/echeances', lienNom: 'Ouvrir les échéances' }];

export function personnel(d, i, mode) {
  const { services, effectif, parPion, alerteJours, sansFiche, contratsSansFin } = d.rh;
  const it = [], lab = [], p = d.periodes[i], A = d.rh.absences[i], der = d.rh.absences[d.periodes.length - 1];
  const jourDit = p.cle === '30j' ? 'aujourd’hui' : 'le dernier jour';
  const base = { couleur: ROSE, cam: [0.5, 0.6, services.length > 8 ? 34 : 25], it, lab, actuel: mode !== 1 };
  services.forEach((s, k) => {
    const [x, z] = grille(k, services.length, 4, 5.8, 6), a = (mode === 1 ? A : der)[k], R = Math.min(2.6, 0.75 + Math.sqrt(s.total) * 0.36);
    const taux = s.total ? a.absents / s.total : 0, h = mode === 1 ? 0.2 + Math.min(1, taux) * 6 : 0.22;
    const info = {
      titre: s.nom,
      lignes: [
        ['Effectif', n0(s.total)],
        ...(mode === 1 ? [[`Absents au moins un jour`, n0(a.absents)], [`Dont ${jourDit}`, n0(a.jour)]] : []),
        ...(mode === 0 ? [['Absents aujourd’hui', n0(a.jour)]] : []),
        ...(mode === 2 ? [
          ...Object.entries(s.types).map(([t, v]) => [ECHEANCES[t] || t, [v.depassees && pl(v.depassees, 'dépassée'), v.proches && pl(v.proches, 'proche')].filter(Boolean).join(', ')]),
          ['Sans certificat d’aptitude', n0(s.sansVisite)],
        ] : []),
      ],
      note: `${parPion > 1 ? `Une silhouette représente environ ${parPion} personnes.` : 'Une silhouette représente une personne.'} Aucun nom ni motif n’est affiché ici.`,
      ...LIENS_RH[mode],
    };
    it.push(socle(x, 0, z, R, h, SOCLE_RH, info));
    const nb = paquets(s.total, parPion), teintes = [];
    const ajouter = (n, c) => { for (let q = paquets(n, parPion); q > 0; q--) teintes.push(c); };
    if (mode === 2) { ajouter(s.depassees, ROUGE); ajouter(s.proches, AMBRE); } else { ajouter(a.jour, ORANGE); if (mode === 1) ajouter(a.absents - a.jour, AMBRE); }
    // Les silhouettes signalées sont réparties dans le groupe, toujours aux mêmes places
    const r = hasard(k * 7 + 3), ordre = Array.from({ length: nb }, (_, q) => [r(), q]).sort((u, v) => u[0] - v[0]).map(([, q]) => q);
    const place = new Map(ordre.map((q, n) => [q, teintes[n]]));
    for (let q = 0; q < nb; q++) {
      const ray = nb === 1 ? 0 : Math.sqrt((q + 0.5) / nb) * (R - 0.35), t = q * 2.39996, c = place.get(q);
      it.push(pion(x + Math.cos(t) * ray, h, z + Math.sin(t) * ray, c || (mode === 0 && q % 3 === 0 ? ROSE : ROSE_CLAIR), info, mode === 0 || c ? 1 : 0.3));
    }
    const v = [s.total, a.absents, s.depassees + s.proches][mode];
    lab.push({ p: [x, h + 1.6, z], n: s.nom, v: n0(v), c: mode === 0 ? ROSE : !v ? GRIS : mode === 1 ? AMBRE : s.depassees ? ROUGE : AMBRE, cible: { info }, w: v });
  });
  if (mode === 1) {
    const abs = somme(A, 'absents'), jour = somme(A, 'jour'), sans = sansFiche[i];
    return {
      ...base,
      titre: abs ? `${pl(abs, 'personne absente', 'personnes absentes')} ${surPeriode(p)}` : `Aucune absence connue ${surPeriode(p)}`,
      texte: `Dont ${n0(jour)} ${jourDit}. Jaune : absente au moins un jour. Orange : ${jourDit}. Plus le socle est haut, plus la part d’absents est forte. D’après le registre du RH et les permissions signées.${sans ? ` ${pl(sans, 'permission signée concerne', 'permissions signées concernent')} une personne sans fiche du personnel (stagiaire, interne…) : non comptée.` : ''}`,
      entetes: ['Service', 'Effectif actuel', 'Absents sur la période', p.cle === '30j' ? 'Absents aujourd’hui' : 'Absents le dernier jour'],
      lignes: services.map((s, k) => [s.nom, n0(s.total), n0(A[k].absents), n0(A[k].jour)]),
    };
  }
  if (mode === 2) {
    const dep = somme(services, 'depassees'), pro = somme(services, 'proches'), sans = somme(services, 'sansVisite');
    return {
      ...base,
      titre: dep || pro ? `${pl(dep + pro, 'personne')} avec une échéance ${dep && pro ? 'dépassée ou proche' : dep ? 'dépassée' : 'proche'}` : `Aucune échéance dans les ${pl(alerteJours, 'jour')}`,
      texte: `Contrats, essais, CNI, visites médicales et retraites. Rouge : dépassée. Jaune : dans les ${pl(alerteJours, 'jour')}. Seules les dates enregistrées sont vues : ${pl(sans, 'personne n’a', 'personnes n’ont')} pas de certificat d’aptitude dans la GED${contratsSansFin ? `, et ${pl(contratsSansFin, 'contrat n’a', 'contrats n’ont')} pas de date de fin` : ''}.`,
      entetes: ['Service', 'Dépassée', 'Proche', 'Sans certificat d’aptitude'],
      lignes: services.map((s) => [s.nom, n0(s.depassees), n0(s.proches), n0(s.sansVisite)]),
    };
  }
  const jour = somme(der, 'jour');
  return {
    ...base,
    titre: effectif ? `${pl(effectif, 'personne')} dans ${pl(d.rh.services.reduce((n, s) => n + s.membres.length, 0), 'service')}` : 'Aucun agent enregistré',
    texte: `Chaque silhouette est une personne en poste, d’après les fiches du personnel. Orange : absente aujourd’hui (${n0(jour)}).`,
    entetes: ['Service', 'Effectif', 'Absents aujourd’hui'],
    lignes: services.map((s, k) => [s.nom, n0(s.total), n0(der[k].jour)]),
  };
}

const LIEN_CAISSE = { lien: '/brouillard-caisse', lienNom: 'Ouvrir le brouillard de caisse' };
const courtMois = (p) => (p.cle === '30j' ? '30 jours' : p.nom.split(' ')[0]);
const jourFr = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, '1er ');

function rubriques(d, i, base) {
  const { it, lab } = base, c = d.caisse[i], p = d.periodes[i], tri = [...c.rub].filter((r) => r.montant).sort((a, b) => b.montant - a.montant);
  const part = (x) => `${Math.round((x / (c.totalRub || 1)) * 100)}\u00a0%`;
  c.rub.forEach((r, k) => {
    const [x, z] = grille(k, c.rub.length, 4, 5, 5.6), h = Math.max(0.05, (Math.max(0, r.montant) / d.maxRubrique) * 5.5);
    const info = { titre: r.nom, lignes: [['Encaissé', montant(r.montant)], ['Part du total', part(r.montant)]], lien: '/folio-caisse', lienNom: 'Ouvrir les folios de caisse' };
    it.push(socle(x, 0, z, 1.7, 0.1, SOCLE_CAISSE, info), boite(x, 0.1, z, 1.7, h, 1.7, VIOLET, info));
    lab.push({ p: [x, h + 0.9, z], n: r.nom, v: montant(r.montant).replace(' FCFA', ''), c: VIOLET, cible: { info }, w: r.montant });
  });
  const retard = c.manquants ? ` ${pl(c.manquants, 'journée de caisse n’a', 'journées de caisse n’ont')} pas encore de folio envoyé au DG.` : '';
  return {
    ...base,
    titre: tri.length ? `${mf(c.totalRub)} FCFA encaissés, ${part(tri[0].montant)} en ${tri[0].nom.toLowerCase()}` : `Aucun folio de caisse ${surPeriode(p)}`,
    texte: `${tri.length ? `${pl(c.folios, 'journée')} de caisse ${surPeriode(p)}, d’après les folios de la caissière, Orange Money compris.` : 'Cette vue se remplit avec les folios de la caissière.'}${retard}`,
    entetes: ['Rubrique', 'Encaissé (FCFA)', 'Part'],
    lignes: tri.map((r) => [r.nom, n0(r.montant), part(r.montant)]),
  };
}

export function caisse(d, i, mode) {
  const it = [], lab = [], c = d.caisse[i], p = d.periodes[i];
  const base = { couleur: VIOLET, cam: [0.28, 0.42, 23], it, lab };
  if (mode === 3) return rubriques(d, i, { ...base, cam: [0.5, 0.52, 24] });
  const debut = Math.max(0, i - MOIS_VUS + 1), L = d.caisse.slice(debut, i + 1), u = 5.5 / d.maxMois, us = 5 / d.maxSolde;
  L.forEach((m, k) => {
    const q = debut + k, per = d.periodes[q], t = k - (L.length - 1) / 2, x = t * 1.72, z = (t / 6) ** 2 * -2.5, ici = q === i, a = ici ? 1 : 0.72, perte = m.depenses > m.recettes;
    const info = {
      titre: per.nom.charAt(0).toUpperCase() + per.nom.slice(1), ...LIEN_CAISSE,
      lignes: m.tenu ? [['Recettes en espèces', montant(m.recettes)], ['Dépenses', montant(m.depenses)], ['Écart', `${signe(m.recettes - m.depenses)} FCFA`], ['Solde de la caisse', montant(m.solde)], ['Orange Money reçu', montant(m.om)], ['Solde Orange Money', montant(m.soldeOm)]] : [['Brouillard', 'non tenu dans la GED']],
      ...(m.tenu ? { note: `Solde au ${jourFr(m.soldeAu)}.` } : {}),
    };
    it.push(boite(x, 0, z, 1.56, 0.06, 1.5, SOCLE_CAISSE, info, ici ? 1 : 0.5));
    if (!m.tenu) { if (ici) lab.push({ p: [x, 0.8, z], n: courtMois(per), v: 'non tenu', c: IVOIRE, cible: { info }, w: 9 }); return; }
    let h;
    if (mode === 0) {
      it.push(boite(x - 0.36, 0.06, z, 0.66, Math.max(0.03, m.recettes * u), 1.3, VIOLET, info, a), boite(x + 0.36, 0.06, z, 0.66, Math.max(0.03, m.depenses * u), 1.3, perte ? ROUGE : IVOIRE, info, a));
      h = Math.max(m.recettes, m.depenses) * u;
    } else if (mode === 1) {
      h = Math.max(0.05, Math.abs(m.solde) * us);
      it.push(boite(x, 0.06, z, 1.25, h, 1.25, m.solde < 0 ? ROUGE : VIOLET, info, a));
    } else {
      it.push(boite(x, 0.06, z, 1.25, Math.max(0.03, m.recettes * u), 1.25, VIOLET, info, a));
      if (m.om) it.push(boite(x, 0.12 + m.recettes * u, z, 1.25, Math.max(0.03, m.om * u), 1.25, ORANGE, info, a));
      h = m.total * u;
    }
    lab.push({
      p: [x, h + 0.8, z], n: courtMois(per), v: mode === 1 ? montant(m.solde).replace(' FCFA', '') : mode === 2 ? (m.om ? `${Math.round((m.om / m.total) * 100)}\u00a0% OM` : mf(m.recettes)) : signe(m.recettes - m.depenses),
      c: (mode === 0 && perte) || (mode === 1 && m.solde < 0) ? ROUGE : mode === 2 && m.om ? ORANGE : VIOLET, cible: { info }, w: ici ? 9 : 1,
    });
  });
  const tenus = L.filter((m) => m.tenu), pertes = tenus.filter((m) => m.depenses > m.recettes).length, rien = `Aucun brouillard de caisse ${surPeriode(p)}`, e = c.recettes - c.depenses;
  return {
    ...base,
    titre: !c.tenu ? rien : [
      `${mf(c.recettes)} FCFA encaissés, ${mf(c.depenses)} dépensés`,
      `Solde de ${montant(c.solde)} au ${jourFr(c.soldeAu || p.fin)}`,
      c.om ? `Orange Money : ${Math.round((c.om / (c.total || 1)) * 100)}\u00a0% des recettes` : `Aucune recette Orange Money ${surPeriode(p)}`,
    ][mode],
    texte: `${[
      `${c.tenu ? `Écart : ${signe(e)} FCFA. ` : ''}L’étiquette donne l’écart. Violet : recettes en espèces. Blanc : dépenses, en rouge quand elles dépassent les recettes${pertes ? ` (${pl(pertes, 'période')} sur ${n0(tenus.length)})` : ''}.`,
      'Solde de la caisse à la fin de chaque période, report compris. Rouge : solde négatif.',
      'Violet : espèces. Orange : Orange Money, compté à part dans le brouillard.',
    ][mode]} D’après le Brouillard de caisse${tenus.length < L.length ? `\u00a0; les socles vides n’ont pas de brouillard dans la GED` : ''}.`,
    entetes: ['Période', 'Recettes', 'Dépenses', 'Orange Money', 'Solde'],
    lignes: L.map((m, k) => [d.periodes[debut + k].nom, ...(m.tenu ? [n0(m.recettes), n0(m.depenses), n0(m.om), n0(m.solde)] : ['non tenu', '', '', ''])]).reverse(),
  };
}
