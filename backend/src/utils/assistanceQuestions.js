// backend/src/utils/assistanceQuestions.js — comprendre une question posée à
// « Assistance » sur les documents de la GED (30/12/2026).
//
// Règles fixes, sans IA : type de document, état, période, service et mots
// cherchés sont reconnus dans la phrase. Ce qui n'est pas reconnu devient un mot
// cherché, et la réponse rappelle toujours les critères : rien n'est ignoré en
// silence. Une question que ces règles ne reconnaissent pas part vers l'IA.

const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const RE_MOIS = MOIS.join('|');
const DECALAGE_H = 1; // heure du Cameroun (UTC+1, sans heure d'été)

/** Minuscules, sans accents ni ponctuation ; garde « 12/11/2026 » et « pc-2026-118 ». */
export const normaliser = (texte) => String(texte || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe')
  .replace(/[^a-z0-9/-]+/g, ' ').replace(/-(?!\d)|(?<![a-z0-9])[-/]|\/(?!\d)/g, ' ')
  .replace(/\s+/g, ' ').trim();

// ── Dates ────────────────────────────────────────────────────────────────────
const jour = (y, m, d) => new Date(Date.UTC(y, m, d, -DECALAGE_H));
const local = (date) => { const x = new Date(date.getTime() + DECALAGE_H * 3_600_000); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), x.getUTCDay()]; };
export const dateFr = (date) => { const [y, m, d] = local(date); return `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`; };
const UN_JOUR = 86_400_000;

const DATE = `(?:\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|(?:1er|\\d{1,2}) (?:${RE_MOIS})(?: \\d{4})?)`;
function lireDate(s, maintenant) {
  const [annee] = local(maintenant);
  let m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  let d; let mo; let y;
  if (m) { d = +m[1]; mo = +m[2] - 1; y = m[3] ? +m[3] : null; } else {
    m = s.match(new RegExp(`^(1er|\\d{1,2}) (${RE_MOIS})(?: (\\d{4}))?$`));
    if (!m) return null;
    d = m[1] === '1er' ? 1 : +m[1]; mo = MOIS.indexOf(m[2]); y = m[3] ? +m[3] : null;
  }
  if (y !== null && y < 100) y += 2000;
  const sansAnnee = y === null;
  if (sansAnnee) y = annee;
  let r = jour(y, mo, d);
  if (sansAnnee && r > maintenant) { y -= 1; r = jour(y, mo, d); }
  const [ry, rm, rd] = local(r);
  return ry === y && rm === mo && rd === d ? r : null; // 31/02 refusé
}

/** Cherche une période ; renvoie { periode, reste } (reste = phrase sans la période). */
export function lirePeriode(q, maintenant = new Date()) {
  const [y, m, d, js] = local(maintenant);
  const auj = jour(y, m, d);
  const demain = jour(y, m, d + 1);
  const lundi = jour(y, m, d - ((js + 6) % 7));
  const entre = (du, au) => ({ du, au, libelle: au - du <= UN_JOUR ? `le ${dateFr(du)}` : `du ${dateFr(du)} au ${dateFr(new Date(au - UN_JOUR))}` });
  const inconnue = { inconnue: true };
  const regles = [
    [/\bdepuis (?:sa |la |le |son )?(?:mise en (?:service|place|route)|debut|commencement|lancement|creation|toujours|ouverture)(?: de la ged)?\b/, () => null],
    [new RegExp(`\\b(?:du|entre le) (${DATE}|\\d{1,2}) (?:au|et le) (${DATE})\\b`), (a) => {
      const fin = lireDate(a[2], maintenant);
      if (!fin) return inconnue;
      const [fy, fm] = local(fin);
      const debut = /^\d{1,2}$/.test(a[1]) ? jour(fy, fm, +a[1]) : lireDate(a[1], maintenant);
      return debut && debut <= fin ? entre(debut, new Date(+fin + UN_JOUR)) : inconnue;
    }],
    [new RegExp(`\\b(depuis|a partir du|apres)(?: le)? (${DATE})\\b`), (a) => { const x = lireDate(a[2], maintenant); return x ? entre(x, demain) : inconnue; }],
    [new RegExp(`\\b(?:avant|jusqu au)(?: le)? (${DATE})\\b`), (a) => { const x = lireDate(a[1], maintenant); return x ? { du: null, au: x, libelle: `avant le ${dateFr(x)}` } : inconnue; }],
    [new RegExp(`\\b(?:le |du |au )?(${DATE})\\b`), (a) => { const x = lireDate(a[1], maintenant); return x ? entre(x, new Date(+x + UN_JOUR)) : inconnue; }],
    [new RegExp(`\\b(depuis )?(?:le mois de |en |au mois de |de |d |du mois de |pour )?\\b(${RE_MOIS})(?: (\\d{4}))?\\b`), (a) => {
      const mo = MOIS.indexOf(a[2]);
      const an = a[3] ? +a[3] : (mo > m ? y - 1 : y);
      return entre(jour(an, mo, 1), a[1] ? demain : jour(an, mo + 1, 1));
    }],
    [/\b(?:avant hier)\b/, () => entre(jour(y, m, d - 2), jour(y, m, d - 1))],
    [/\b(?:aujourd hui|ce jour)\b/, () => entre(auj, demain)],
    [/\b(?:d )?hier\b/, () => entre(jour(y, m, d - 1), auj)],
    [/\b(?:de |la )*semaine (?:derniere|passee|precedente)\b/, () => entre(new Date(lundi - 7 * UN_JOUR), lundi)],
    [/\b(?:de )?cette semaine\b/, () => entre(lundi, demain)],
    [/\b(?:du |le )?mois (?:dernier|passe|precedent)\b/, () => entre(jour(y, m - 1, 1), jour(y, m, 1))],
    [/\b(?:de )?ce mois(?: ci)?\b/, () => entre(jour(y, m, 1), demain)],
    [/\b(?:de )?l ?(?:an|annee) (?:dernier|derniere|passe|passee)\b|\bannee (?:derniere|passee)\b/, () => entre(jour(y - 1, 0, 1), jour(y, 0, 1))],
    [/\b(?:de )?cette annee\b/, () => entre(jour(y, 0, 1), demain)],
    [/\b(?:depuis|ces|les|des|sur les)?(?: les)? ?(\d{1,3}) (?:derniers? |dernieres? )?(jours?|semaines?|mois)(?: derniers?| dernieres?)?\b/, (a) => {
      const n = +a[1];
      return entre(a[2] === 'mois' ? jour(y, m - n, d) : jour(y, m, d - n * (a[2].startsWith('sem') ? 7 : 1)), demain);
    }],
    [/\b(?:depuis|en|de|annee|l annee) (20\d\d)\b/, (a) => entre(jour(+a[1], 0, 1), a[0].startsWith('depuis') ? demain : jour(+a[1] + 1, 0, 1))],
    // Reconnu mais pas calculé : on demande des dates plutôt que d'ignorer
    [/\b(?:trimestres?|semestres?|quinzaines?|ce matin|cet apres midi|ce soir|la veille)\b/, () => inconnue],
  ];
  for (const [re, calcul] of regles) {
    const a = q.match(re);
    if (a) return { periode: calcul(a), reste: q.replace(re, ' ').replace(/\s+/g, ' ').trim(), trouvee: true };
  }
  return { periode: null, reste: q, trouvee: false };
}

// ── Types de documents et services ───────────────────────────────────────────
const racine = (mot) => (mot.length > 3 ? mot.replace(/(?:s|x)$/, '') : mot);
const ALIAS_TYPES = {
  'piece de caisse': ['pc', 'pieces caisse'], 'ordre de mission': ['om', 'missions', 'mission'], 'demande de travaux': ['dt', 'travaux'],
  'demande de permission': ['permission', 'permissions'], 'demande de permutation': ['permutation', 'permutations'],
  factures: ['facture'], proforma: ['devis'], 'demande de besoin': ['besoins'],
};
const ALIAS_SERVICES = { mg: ['moyens generaux'], sau: ['urgences'], informatique: ['cellule informatique'] };
const PETITS = '(?: (?:de|du|des|d|la|le|les|l))*';

// Expression qui reconnaît un nom au singulier ou au pluriel (« pièces de caisse »)
const motif = (nom) => {
  const mots = normaliser(nom).split(' ').filter((x) => !['de', 'du', 'des', 'd', 'la', 'le', 'l'].includes(x)).map((x) => `${racine(x)}(?:s|x)?`);
  return mots.length ? new RegExp(`(?<![a-z0-9-])${mots.join(`${PETITS} `)}(?![a-z0-9-])`) : null;
};

/** Nom de la liste présent dans la phrase : le premier cité, le plus long à égalité. */
export function reconnaitre(q, noms, alias = {}) {
  let meilleur = null;
  for (const nom of noms) {
    const cle = normaliser(nom);
    // « Autre » est un vrai type de la GED, mais aussi un mot courant
    const formes = cle === 'autre' ? ['type autre', 'classe autre', 'categorie autre'] : [cle, ...(alias[cle] || [])];
    for (const f of formes) {
      const a = motif(f)?.exec(q);
      if (!a) continue;
      const mieux = !meilleur || a[0].length > meilleur.longueur && a.index <= meilleur.index + meilleur.longueur && a.index + a[0].length > meilleur.index || a.index + a[0].length <= meilleur.index;
      if (mieux) meilleur = { nom, index: a.index, longueur: a[0].length };
    }
  }
  if (!meilleur) return { nom: null, reste: q };
  return { nom: meilleur.nom, reste: `${q.slice(0, meilleur.index)} ${q.slice(meilleur.index + meilleur.longueur)}`.replace(/\s+/g, ' ').trim() };
}

// ── État et intention ────────────────────────────────────────────────────────
const ETATS = [
  ['en_attente', /\b(?:en attente|attend(?:ent)?|en cours|en retard|bloquee?s?|(?:pas|non|jamais)(?: encore)?(?: ete)? (?:validee?s?|signee?s?|approuvee?s?|traitee?s?)|(?:a|doit|dois|doivent|devons|reste a|restent a|faut)(?: je| nous| on)? (?:signer|valider|approuver))\b/],
  ['expire', /\b(?:expiree?s?|hors delai|delais? (?:depassee?s?|expiree?s?))\b/],
  ['rejete', /\b(?:rejetee?s?|refusee?s?|rejets?|refus)\b/],
  ['brouillon', /\bbrouillons?\b/],
  ['valide', /\b(?:validee?s?|approuvee?s?|signee?s?)\b/],
];
const RE_MONTANT = /\b(?:montants?|sommes?|depensee?s?|depenses?|coute|couts?|fcfa|francs|recettes?|solde|additionn\w*)\b/;
const RE_REDIGER = /\b(?:redige\w*|ecri(?:s|re|vez)|corrige\w*|reformule\w*|tradui\w*|explique\w*)\b/;
const RE_COMPTER = /\b(?:combien (?:de|d|y|a|avons|on|il|sont)|nombre(?: total)? (?:de|d)|compter?|statistiques?|repartition)\b/;
const RE_CHERCHER = /\b(?:cherche[rz]?|recherche[rz]?|(?:re)?trouve[rz]?|ou (?:est|sont|se trouve|en est|en sont)|montre[rz]?|affiche[rz]?|liste[rz]?|donne[rz]?|derniere?s?|quels?|quelles?|est ce que|est (?:il|elle))\b/;
const RE_CE_DOCUMENT = /\b(?:ce|cette|cet) (?:document|facture|piece|courrier|contrat|devis|proforma|lettre|note|bon|fichier|pdf|rapport|ordre|demande|certificat|attestation|page|texte)\b|\b(?:du|le|dans le) document (?:partage|ci dessus|joint)\b/;
// « … a-t-il déjà été fait ? » : chercher le document et montrer son état
const RE_FAIT = /\b(?:a|ont|est|sont|ete|etaient|deja)\b.*\b(?:fait|effectue|envoye|transmi|soumi|etabli|depose|termine|fini|prepare|remi|valide|signe|approuve)(?:r|e|s|es|se|ses|t|te|tes)?\b/;
const RE_EXPLIQUER = /^(?:et )?(?:comment|pourquoi|a quoi|c est quoi|qu est ce)\b/;
const RE_CAISSE = /\b(?:brouillards?|folios?)(?: (?:de|du|des|la))* caisses?\b|\bfolios?\b/;
const RE_AILLEURS = /\b(?:dans|sur|selon|avec) (?:le )?(sage|dme)\b|\bdossiers? (?:medical|medicaux)\b/;

const VIDES = new Set(('a ai as au aux avec avez avoir avons bonjour bonsoir ca ce ceci cela ces cet cette chaque chez combien comme comment compte compter concernant contenant crees cree creee '
  + 'd dans de deja depuis des detail detaille dis dit document documents doivent dois doit donc donne donner donnes donnez dont du elle elles en encore ensemble est et etat etats ete etre existe existent '
  + 'fait faire faut fichier fichiers ged hopital hsjm il ils j jamais je jour jusqu l la le les leur liste lister listes lui m ma me merci mes moi mon monsieur madame mme mr montre montrer moment n ne nom nombre nos notre nous '
  + 'on ont ou par parle parmi pas pendant personne personnes peux peut plait plus pour pourquoi que quel quelle quelles quels qu qui repartition s sa sais savoir se selon ses si sont statistique statistiques statut statuts stp sur svp '
  + 'ya systeme t te tous tout toute toutes total tu un une veux vers voici voir vos votre vous voudrais y service services type types categorie categories dernier derniere derniers dernieres recent recents recente recentes '
  + 'effectue effectuee effectues effectuees effectuer transmis transmise transmises soumis soumise soumises etabli etablie etablis etablies termine terminee termines terminees fini finie finis finies prepare preparee prepares preparees remis remise pret prete '
  + 'signature signatures signer valider validation approuver reste restent actuellement maintenant cherche chercher recherche rechercher trouve trouver retrouve retrouver affiche afficher sujet propos nommee nomme appelle '
  + 'numero ancien anciens ancienne anciennes longtemps mois semaine annee emis emise emises envoye envoyes envoyee envoyees depose deposes deposee deposees enregistre enregistres produit produits ouvre ouvrir bloque attend attendent').split(' '));

/**
 * Analyse une question. ctx : { types, services, maintenant }.
 * outil : compter | en_attente | chercher | caisse | montant | ailleurs | document | null (inconnu).
 */
export function analyserQuestion(question, { types = [], services = [], maintenant = new Date() } = {}) {
  let q = normaliser(question)
    // « sont valider », « ont été rejeter » : fautes courantes, sauf « à / doit / faut valider »
    .replace(/\b(est|sont|ete|etaient|deja|documents?|nous|j ai) (valid|approuv|sign|rejet|refus)er\b/g, '$1 $2e')
    .replace(/\bcomp?tables?\b/g, 'comptable');
  const r = { outil: null, etat: null, type: null, service: null, periode: null, periodeCitee: false, seuilJours: null, mots: [], moi: null, fort: false, chiffre: false, detail: null, par: /\bpar (?:la |le |l )/.test(q), suite: /^et\b/.test(q) };
  const entiere = q;
  if (RE_CE_DOCUMENT.test(q) || RE_REDIGER.test(q)) return { ...r, outil: 'document' };
  const ailleurs = q.match(RE_AILLEURS);
  if (ailleurs) return { ...r, outil: 'ailleurs' };
  const compter = RE_COMPTER.test(q);
  const chercher = RE_CHERCHER.test(q);
  const verifier = /(?<!qu )\best ce que\b|\best (?:il|elle)\b/.test(q); // « est-elle validée ? » : montrer l'état, ne pas filtrer dessus
  const montant = RE_MONTANT.test(q);

  const seuil = q.match(/\b(?:depuis )?(?:plus de|plus d|au moins) (\d{1,3}) (jours?|semaines?|mois)\b/);
  if (seuil) { r.seuilJours = +seuil[1] * (seuil[2].startsWith('sem') ? 7 : seuil[2] === 'mois' ? 30 : 1); q = q.replace(seuil[0], ' '); }
  else if (/\b(?:en attente|attend(?:ent)?|bloquee?s?|en retard)\b/.test(q)) {
    // « en attente depuis 10 jours » : durée d'attente, pas date de création
    const duree = q.match(/\bdepuis (\d{1,3}) (jours?|semaines?|mois)\b/);
    if (duree) { r.seuilJours = +duree[1] * (duree[2].startsWith('sem') ? 7 : duree[2] === 'mois' ? 30 : 1); q = q.replace(duree[0], ' '); }
  }
  const p = lirePeriode(q, maintenant);
  r.periode = p.periode; r.periodeCitee = p.trouvee; q = p.reste;

  // Avant de retirer l'état : « que j'ai signés », « que je dois signer », « mes … »
  if (/\b(?:j ai|ai je) (?:deja )?(?:valide|approuve|signe|rejete|refuse)/.test(q)) r.moi = 'valideur';
  else if (/\b(?:je dois|dois je|ma signature|chez moi|j ai a)\b/.test(q)) r.moi = 'signataire';
  else if (/\b(?:mes|j ai|mon)\b/.test(q)) r.moi = 'emetteur';

  const detail = q.match(/\b(?:par|chaque|selon le|selon la) (types?|categories?|services?|mois|etats?|statuts?)\b/);
  if (detail) { r.detail = { t: 'type', c: 'type', m: 'mois', e: 'etat' }[detail[1][0]] || (detail[1].startsWith('se') ? 'service' : 'etat'); q = q.replace(detail[0], ' '); }

  for (const [etat, re] of ETATS) {
    const a = q.match(re);
    if (a) { r.etat = etat; q = q.replace(re, ' '); break; }
  }
  q = q.replace(/\s+/g, ' ').trim();
  const t = reconnaitre(q, types, ALIAS_TYPES); r.type = t.nom; q = t.reste;
  const s = reconnaitre(q, services, ALIAS_SERVICES); r.service = s.nom; q = s.reste;

  r.mots = [...new Set(q.split(' ').filter((x) => x.length > 1 && !VIDES.has(x)))].slice(0, 8);
  // « combien de malades… », « combien de pages… » : on ne compte pas des documents
  const sujet = normaliser(question).match(/\b(?:combien|nombre(?: total)?) (?:y a t il |avons nous |on a |il y a )?(?:de |d )([a-z0-9-]+)/)?.[1];
  const autreSujet = Boolean(sujet && r.mots.includes(sujet) && !r.etat);
  const surGed = r.type || r.etat || /\b(?:documents?|ged)\b/.test(q);
  if (montant) r.outil = 'montant';
  else if (r.etat === 'en_attente') r.outil = 'en_attente';
  else if (compter && surGed && !autreSujet) r.outil = 'compter';
  else if (chercher && surGed) r.outil = 'chercher';
  else if (r.detail && r.etat) r.outil = 'compter';
  if (verifier && r.mots.length && r.outil && r.outil !== 'montant') { r.outil = 'chercher'; r.etat = null; }
  if (!r.outil && r.type && RE_FAIT.test(entiere) && !RE_EXPLIQUER.test(entiere)) { r.outil = 'chercher'; r.etat = null; }
  // Brouillard et folio de caisse : état du jour, pas une simple liste de documents
  if (RE_CAISSE.test(entiere) && !compter && !montant && !RE_EXPLIQUER.test(entiere) && !/\b(?:(?:re)?(?:cherche|trouve)[rz]?|liste[rz]?|montre[rz]?|affiche[rz]?|qui)\b/.test(entiere)
    && (RE_FAIT.test(entiere) || verifier || r.etat || /\b(?:ou en (?:est|sont)|etat|point|pret|quand|dernier|hier|aujourd hui)\b/.test(entiere))) r.outil = 'caisse';
  r.chiffre = compter && !r.outil;
  // Un document est partagé : ces questions portent quand même sur toute la GED
  r.fort = Boolean(r.outil) && r.outil !== 'montant' && (r.outil !== 'chercher'
    || /\b(?:documents|ged|cherche[rz]?|(?:re)?trouve[rz]?|liste[rz]?|montre[rz]?|affiche[rz]?)\b/.test(normaliser(question)));
  // « Et en novembre ? », « Pour la pharmacie ? » : suite de la question précédente
  r.suite = r.suite || (!r.outil && !r.mots.length && Boolean(r.periodeCitee || r.type || r.service));
  return r;
}

/** « Et en novembre ? » : complète la question précédente avec ce qui change. */
export function completer(precedente, suite) {
  if (suite.outil === 'montant' || suite.outil === 'ailleurs') return suite;
  if (suite.outil === 'caisse' && precedente.outil !== 'caisse') return suite; // nouveau sujet
  return {
    ...precedente,
    etat: suite.etat || precedente.etat,
    type: suite.type || precedente.type,
    service: suite.service || precedente.service,
    periode: suite.periodeCitee ? suite.periode : precedente.periode,
    periodeCitee: suite.periodeCitee || precedente.periodeCitee,
    seuilJours: suite.seuilJours ?? precedente.seuilJours,
    detail: suite.detail || precedente.detail,
    mots: suite.mots.length ? suite.mots : precedente.mots,
    moi: suite.moi || precedente.moi,
    outil: suite.outil && suite.outil !== 'chercher' ? suite.outil : suite.etat === 'en_attente' ? 'en_attente' : precedente.outil === 'en_attente' && suite.etat ? 'compter' : precedente.outil,
  };
}

/**
 * Question sur la GED contenue dans le dernier message, suites comprises, ou null.
 * messages : [{ texte, document }] de la personne, du plus ancien au plus récent.
 */
export function comprendreConversation(messages, ctx) {
  let precedente = null;
  let derniere = null;
  for (const m of messages) {
    if (m.document) precedente = null; // un document vient d'être partagé : on change de sujet
    const a = analyserQuestion(m.texte, ctx);
    const utile = a.etat || a.type || a.service || a.periodeCitee || a.detail || a.seuilJours || a.mots.length;
    derniere = precedente && a.suite && utile && a.outil !== 'document' ? { ...completer(precedente, a), fort: true, chiffre: false } : a;
    precedente = ['compter', 'en_attente', 'chercher', 'caisse'].includes(derniere.outil) ? derniere : null;
  }
  return derniere;
}
