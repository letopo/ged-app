// backend/src/utils/assistanceRecherches.js — ce qu'« Assistance » sait chercher
// dans la GED (30/12/2026) : compter, lister les attentes, retrouver un document.
//
// Lecture seule. Chaque requête passe par readableWhere (mêmes droits et même
// confidentialité que les listes de la GED) : personne n'obtient, même par un
// comptage, une information sur des documents qu'il ne peut pas voir. Les
// chiffres sont calculés ici et mis en phrase ici : l'IA n'y touche pas.
import { Op, QueryTypes } from 'sequelize';
import { sequelize, Document, Workflow, User, Service, ServiceMember, Poste, UserPoste } from '../models/index.js';
import { readableWhere } from './documentVisibility.js';
import { normaliser, dateFr } from './assistanceQuestions.js';
import { etatCaisse } from './assistanceCaisse.js';

const ACCENTS = ['àâäáãçéèêëíìîïñóòôöõúùûüýÿ’', "aaaaaceeeeiiiinooooouuuuyy'"];
const MAX_LISTE = 8;
const nombre = (n) => Number(n).toLocaleString('fr-FR').replace(/\u202f/g, ' ');
const pluriel = (n, un, des) => `${nombre(n)} ${n > 1 ? des : un}`;
const LIBELLES = { expire: 'délai de signature dépassé', approved: 'validés', draft: 'brouillons', rejected: 'rejetés', in_progress: 'en cours de signature', pending_validation: 'en attente de la première signature', en_attente_dependance: 'en pause (attendent un autre document)' };
const LIBELLE_UN = { approved: 'validé', draft: 'brouillon', rejected: 'rejeté', in_progress: 'en cours de signature', pending_validation: 'en attente de signature', en_attente_dependance: 'en pause' };
const STATUTS = { valide: ['approved'], rejete: ['rejected'], brouillon: ['draft'], en_attente: ['pending_validation', 'in_progress', 'en_attente_dependance'] };

// Délai de signature dépassé : la GED remet le document en brouillon. À ne pas
// confondre avec un vrai brouillon, jamais envoyé.
const EXPIRE = `("Document"."status" = 'draft' AND EXISTS (SELECT 1 FROM workflows x WHERE x.document_id = "Document"."id" AND x.status = 'expired'))`;
const filtreEtat = (etat) => {
  if (etat === 'expire') return sequelize.literal(EXPIRE);
  const statut = { status: { [Op.in]: STATUTS[etat] } };
  return etat === 'brouillon' ? { [Op.and]: [statut, sequelize.literal(`NOT ${EXPIRE}`)] } : statut;
};

export const lienDocument = (d) => `[[doc:${d.id}|${String(d.title || 'Document').replace(/[[\]|]/g, ' ').trim()}]]`;

/** Types de documents et services connus de l'établissement. */
export async function vocabulaire(tenantId) {
  const [types, services] = await Promise.all([
    sequelize.query('SELECT DISTINCT category AS nom FROM documents WHERE tenant_id = :tenantId AND category IS NOT NULL', { replacements: { tenantId }, type: QueryTypes.SELECT }),
    Service.findAll({ where: { tenantId }, attributes: ['id', 'name'] }),
  ]);
  return { types: types.map((t) => t.nom), services: services.map((s) => s.name), servicesParNom: new Map(services.map((s) => [s.name, s.id])) };
}

// ── Critères ─────────────────────────────────────────────────────────────────
const sansAccent = (sql) => `translate(lower(${sql}), '${ACCENTS[0]}', '${ACCENTS[1].replace(/'/g, "''")}')`;
const CHAMPS = ['nom', 'concerne', 'numero', 'numero_ordre', 'objet', 'objet_mission', 'motif', 'service', 'service_demandeur', 'nom_missionnaire', 'nom_conducteur', 'nom_employe', 'noms_prenoms', 'nomDemandeur', 'demandeur', 'demandeur_noms_prenoms', 'beneficiaire', 'fournisseur'];
const TEXTE = sansAccent(`concat_ws(' ', "Document"."title", "Document"."original_name", ${CHAMPS.map((c) => `"Document"."metadata"->>'${c}'`).join(', ')}, "Document"."extracted_text",
  (SELECT concat_ws(' ', a.first_name, a.last_name) FROM users a WHERE a.id = "Document"."user_id"))`);
const comme = (mot) => sequelize.escape(`%${mot.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
const contient = (mots) => mots.map((m) => sequelize.literal(`${TEXTE} LIKE ${comme(m)}`));

// Date de validation (ou de rejet) : dernière signature du circuit ; sans circuit, date de création
const DATE_DECISION = `COALESCE((SELECT MAX(COALESCE(w.validated_at, w.updated_at)) FROM workflows w WHERE w.document_id = "Document"."id" AND w.status IN ('approved', 'rejected')), "Document"."created_at")`;
const parDecision = (a) => ['valide', 'rejete'].includes(a.etat);

async function conditions(a, user, voc) {
  const c = [];
  const dits = [];
  if (a.type) { c.push({ category: a.type }); dits.push(`type « ${a.type} »`); }
  if (a.service) {
    const id = voc.servicesParNom.get(a.service);
    const membres = (await ServiceMember.findAll({ where: { serviceId: id, isActive: true }, attributes: ['userId'] })).map((m) => m.userId);
    c.push({ [Op.or]: [{ serviceId: id }, { userId: { [Op.in]: membres } }] });
    dits.push(`service ${a.service} (documents rattachés au service ou émis par ses membres)`);
  }
  if (a.moi === 'emetteur') { c.push({ userId: user.id }); dits.push('émis par vous'); }
  if (a.moi === 'valideur') {
    // Vos propres signatures, à la date où vous les avez faites
    const statut = a.etat === 'rejete' ? 'rejected' : 'approved';
    const date = 'COALESCE(v.validated_at, v.updated_at)';
    const bornes = [a.periode?.du && `AND ${date} >= ${sequelize.escape(a.periode.du.toISOString())}`, a.periode && `AND ${date} < ${sequelize.escape(a.periode.au.toISOString())}`].filter(Boolean).join(' ');
    c.push(sequelize.literal(`"Document"."id" IN (SELECT v.document_id FROM workflows v WHERE v.validator_id = ${sequelize.escape(user.id)} AND v.status = '${statut}' ${bornes})`));
    dits.push(`${statut === 'rejected' ? 'rejetés' : 'signés'} par vous${a.periode ? ` ${a.periode.libelle}` : ''}`);
  } else if (a.periode) {
    const { du, au, libelle } = a.periode;
    if (parDecision(a) && a.outil === 'compter') {
      const bornes = [du && `${DATE_DECISION} >= ${sequelize.escape(du.toISOString())}`, `${DATE_DECISION} < ${sequelize.escape(au.toISOString())}`].filter(Boolean);
      c.push(sequelize.literal(`(${bornes.join(' AND ')})`));
      dits.push(`${a.etat === 'valide' ? 'validés' : 'rejetés'} ${libelle}`);
    } else {
      c.push({ createdAt: { ...(du ? { [Op.gte]: du } : {}), [Op.lt]: au } });
      dits.push(`créés ${libelle}`);
    }
  }
  return { c, dits };
}

const criteres = (dits) => (dits.length ? `\n\nCritères : ${dits.join(' ; ')}.` : '');
const portee = (user) => (user.role === 'superadmin' ? '' : '\nJe ne compte que les documents que vous avez le droit de voir.');

// ── Compter ──────────────────────────────────────────────────────────────────
async function compter(a, user, voc) {
  const { c, dits } = await conditions(a, user, voc);
  if (a.mots.length) { c.push(...contient(a.mots)); dits.push(`contenant ${a.mots.map((m) => `« ${m} »`).join(' et ')} dans le titre, le contenu saisi ou le nom de l’auteur`); }
  if (a.etat && a.moi !== 'valideur') c.push(filtreEtat(a.etat));
  const where = await readableWhere(user, { [Op.and]: c });
  const total = await Document.count({ where });
  const quoi = a.etat && a.moi !== 'valideur' ? { valide: ['document validé', 'documents validés'], rejete: ['document rejeté', 'documents rejetés'], brouillon: ['brouillon', 'brouillons'], expire: ['document au délai de signature dépassé', 'documents au délai de signature dépassé'], en_attente: ['document en attente', 'documents en attente'] }[a.etat] : ['document', 'documents'];
  let texte = `${pluriel(total, quoi[0], quoi[1])}.`;
  if (!total) return `Aucun ${quoi[0]} trouvé.${criteres(dits)}${portee(user)}`;

  const grouper = async (expr) => (await Document.findAll({ where, attributes: [[sequelize.literal(expr), 'cle'], [sequelize.literal('COUNT(*)'), 'n']], group: [sequelize.literal(expr)], raw: true, order: [] }))
    .map((x) => [x.cle, Number(x.n)]);
  const detail = a.detail || (a.etat ? (a.type ? null : 'type') : 'etat');
  if (detail === 'etat') {
    texte += `\n${(await grouper(`CASE WHEN ${EXPIRE} THEN 'expire' ELSE "Document"."status" END`)).sort((x, y) => y[1] - x[1]).map(([k, n]) => `• ${LIBELLES[k] || k} : ${nombre(n)}`).join('\n')}`;
  } else if (detail === 'type') {
    const l = (await grouper('"Document"."category"')).sort((x, y) => y[1] - x[1]);
    const max = a.detail ? 30 : 5;
    const suite = l.slice(max).reduce((x, y) => x + y[1], 0);
    texte += `\n${a.detail ? '' : 'Les plus nombreux :\n'}${l.slice(0, max).map(([k, n]) => `• ${k || 'Sans type'} : ${nombre(n)}`).join('\n')}${suite ? `\n• Autres types : ${nombre(suite)}` : ''}`;
  } else if (detail === 'mois') {
    const date = parDecision(a) ? DATE_DECISION : '"Document"."created_at"';
    const l = (await grouper(`to_char((${date}) AT TIME ZONE 'Africa/Douala', 'YYYY-MM')`)).sort((x, y) => (x[0] < y[0] ? -1 : 1));
    texte += `\n${l.slice(-24).map(([k, n]) => `• ${k.slice(5)}/${k.slice(0, 4)} : ${nombre(n)}`).join('\n')}${l.length > 24 ? '\n(24 derniers mois)' : ''}`;
  } else if (detail === 'service') {
    const l = (await grouper('(SELECT s.name FROM services s WHERE s.id = "Document"."service_id")')).sort((x, y) => y[1] - x[1]);
    texte += `\n${l.map(([k, n]) => `• ${k || 'Sans service (documents personnels)'} : ${nombre(n)}`).join('\n')}`;
  }
  if (!a.periode) {
    const [b] = await Document.findAll({ where, attributes: [[sequelize.literal('MIN("Document"."created_at")'), 'debut']], raw: true });
    if (b?.debut) dits.push(`depuis le premier document, créé le ${dateFr(new Date(b.debut))}`);
  }
  return texte + criteres(dits) + portee(user);
}

// ── En attente de signature ──────────────────────────────────────────────────
// « chez le DG » : titulaires d'un poste cité par son code ou son nom
async function titulaires(mots, tenantId) {
  const postes = await Poste.findAll({ where: { tenantId }, attributes: ['id', 'code', 'label'] });
  const p = postes.find((x) => mots.includes(normaliser(x.code))) 
    // Le libellé le plus long d'abord : « directeur général adjoint » avant « directeur général »
    || postes.sort((x, y) => y.label.length - x.label.length).find((x) => { const l = normaliser(x.label).split(' ').filter((m) => m.length > 2); return l.length && l.every((m) => mots.includes(m)); });
  if (!p) return null;
  const pris = new Set([normaliser(p.code), ...normaliser(p.label).split(' ')]);
  return { label: p.label, ids: (await UserPoste.findAll({ where: { posteId: p.id }, attributes: ['userId'] })).map((x) => x.userId), reste: mots.filter((m) => !pris.has(m)) };
}

async function enAttente(a, user, voc, tenantId) {
  const { c, dits } = await conditions({ ...a, etat: 'en_attente' }, user, voc);
  let { mots } = a;
  const poste = mots.length ? await titulaires(mots, tenantId) : null;
  if (poste) { mots = poste.reste; dits.push(`à signer par : ${poste.label}`); }
  const etapes = await Workflow.findAll({
    where: { status: 'pending', ...(poste ? { validatorId: { [Op.in]: poste.ids } } : {}) },
    attributes: ['documentId', 'validatorId', 'assignedAt', 'createdAt', 'poolServiceId', 'prisEnChargeAt'],
    include: [{ model: User, as: 'validator', attributes: ['id', 'firstName', 'lastName'] }, { model: Service, as: 'poolService', attributes: ['name'] }],
  });
  const lisibles = new Map((await Document.findAll({
    where: await readableWhere(user, { [Op.and]: [{ id: { [Op.in]: etapes.map((e) => e.documentId) }, status: { [Op.in]: ['pending_validation', 'in_progress'] } }, ...c] }),
    attributes: ['id', 'title', 'category'],
  })).map((d) => [d.id, d]));
  const parTexte = mots.length ? new Set((await Document.findAll({ where: { [Op.and]: [{ id: { [Op.in]: [...lisibles.keys()] } }, ...contient(mots)] }, attributes: ['id'] })).map((d) => d.id)) : null;
  if (mots.length) dits.push(`contenant ou attendus par ${mots.map((m) => `« ${m} »`).join(' et ')}`);
  if (a.seuilJours) dits.push(`depuis plus de ${pluriel(a.seuilJours, 'jour', 'jours')}`);
  if (a.moi === 'signataire') dits.push('à signer par vous');

  const lignes = etapes.filter((e) => lisibles.has(e.documentId)).map((e) => {
    const chez = e.poolServiceId && !e.prisEnChargeAt ? `Service ${e.poolService?.name || ''}`.trim() : `${e.validator?.firstName || ''} ${e.validator?.lastName || ''}`.trim() || 'Inconnu';
    return { doc: lisibles.get(e.documentId), chez, validatorId: e.validatorId, jours: Math.floor((Date.now() - new Date(e.assignedAt || e.createdAt)) / 86_400_000) };
  }).filter((l) => (!a.seuilJours || l.jours >= a.seuilJours) && (a.moi !== 'signataire' || l.validatorId === user.id)
    && (!mots.length || parTexte.has(l.doc.id) || mots.every((m) => normaliser(l.chez).includes(m)))).sort((x, y) => y.jours - x.jours);

  // Les délais dépassés ne sont plus « en attente » : les signaler évite une fausse bonne nouvelle
  const expires = poste || mots.length || a.moi === 'signataire' || a.seuilJours ? 0
    : await Document.count({ where: await readableWhere(user, { [Op.and]: [...c, sequelize.literal(EXPIRE)] }) });
  const note = expires ? `\n\nÀ part : ${pluriel(expires, 'document dont le délai de signature est dépassé', 'documents dont le délai de signature est dépassé')}, remis en brouillon par la GED.` : '';
  const total = new Set(lignes.map((l) => l.doc.id)).size;
  if (!total) return `Aucun document en attente de signature.${note}${criteres(dits)}${portee(user)}`;
  const age = (j) => (j < 1 ? 'aujourd’hui' : pluriel(j, 'jour', 'jours'));
  const chez = new Map();
  for (const l of lignes) { const g = chez.get(l.chez) || { n: 0, max: 0 }; g.n += 1; g.max = Math.max(g.max, l.jours); chez.set(l.chez, g); }
  const groupes = [...chez].sort((x, y) => y[1].n - x[1].n);
  let texte = `${pluriel(total, 'document attend', 'documents attendent')} une signature.`;
  if (groupes.length > 1) texte += `\n\nChez qui :\n${groupes.slice(0, 10).map(([k, g]) => `• ${k} : ${nombre(g.n)} (le plus ancien : ${age(g.max)})`).join('\n')}${groupes.length > 10 ? `\n• et ${pluriel(groupes.length - 10, 'autre personne', 'autres personnes')}` : ''}`;
  texte += `\n\n${lignes.length > MAX_LISTE ? 'Les plus anciens' : 'La liste'} :\n${lignes.slice(0, MAX_LISTE).map((l) => `• ${lienDocument(l.doc)} — ${l.chez}, ${age(l.jours)}`).join('\n')}${note}`;
  return texte + criteres(dits) + portee(user);
}

// ── Retrouver ────────────────────────────────────────────────────────────────
async function chercher(question, user, voc, tenantId) {
  let a = question;
  const { c, dits } = await conditions(a, user, voc);
  // « envoyé par la comptable » : l'auteur occupe ce poste
  const poste = a.par && a.mots.length ? await titulaires(a.mots, tenantId) : null;
  if (poste) { a = { ...a, mots: poste.reste }; c.push({ userId: { [Op.in]: poste.ids } }); dits.push(`émis par : ${poste.label}`); }
  if (a.mots.length) { c.push(...contient(a.mots)); dits.push(`contenant ${a.mots.map((m) => `« ${m} »`).join(' et ')}`); }
  if (a.etat && a.moi !== 'valideur') { c.push(filtreEtat(a.etat)); dits.push({ expire: 'délai de signature dépassé', valide: 'validés', rejete: 'rejetés', brouillon: 'brouillons', en_attente: 'en attente' }[a.etat]); }
  if (!c.length) return 'Donnez-moi un nom, un numéro, un type de document ou une période, et je cherche dans la GED.';
  const { count, rows } = await Document.findAndCountAll({
    where: await readableWhere(user, { [Op.and]: c }), attributes: ['id', 'title', 'category', 'status', 'createdAt', [sequelize.literal(EXPIRE), 'expire']], order: [['createdAt', 'DESC']], limit: MAX_LISTE,
  });
  if (!count) return `Je n’ai rien trouvé.${criteres(dits)}\nJe cherche dans les titres, les formulaires et les noms des auteurs ; la plupart des documents scannés n’ont pas de texte à fouiller.${portee(user)}`;
  return `${pluriel(count, 'document trouvé', 'documents trouvés')}${count > MAX_LISTE ? `, voici les ${MAX_LISTE} plus récents` : ''} :\n`
    + rows.map((d) => `• ${lienDocument(d)} — ${d.get('expire') ? 'délai de signature dépassé' : LIBELLE_UN[d.status] || d.status}, ${dateFr(d.createdAt)}`).join('\n')
    + criteres(dits);
}

export const CE_QUE_JE_SAIS = 'Je peux compter les documents de la GED, lister ceux qui attendent une signature et retrouver un document. Par exemple :\n'
  + '• « Combien de documents ont été validés en novembre ? »\n• « Quels documents attendent une signature depuis plus de 7 jours ? »\n• « Trouve la pièce de caisse de … »\n• « Le brouillard de caisse d’hier a-t-il été fait ? »';

/** Exécute une question analysée ; renvoie le texte de la réponse. */
export async function repondreAvecGed(question, user, voc, tenantId) {
  let a = question;
  if (a.outil === 'montant') return 'Je ne sais pas encore additionner des montants : je peux compter, retrouver des documents et lister ceux qui attendent une signature. Pour le montant d’un document précis, partagez-le ici avec 📎 puis posez votre question.';
  if (a.outil === 'ailleurs') return 'Je n’ai pas encore accès à Sage ni au dossier médical (DME). Je peux répondre sur les documents de la GED.';
  if (a.periode?.inconnue) return 'Je n’ai pas compris la période. Donnez-moi des dates, par exemple « du 01/10/2026 au 31/12/2026 » ou « en novembre 2026 ».';
  if (a.outil !== 'en_attente' && a.seuilJours) {
    if (a.periode) return 'Donnez-moi une seule période, par exemple « avant le 01/12/2026 ».';
    const au = new Date(Date.now() - a.seuilJours * 86_400_000);
    a = { ...a, periode: { du: null, au, libelle: `il y a plus de ${pluriel(a.seuilJours, 'jour', 'jours')}` } };
  }
  if (a.outil === 'caisse') return await etatCaisse(a, user, tenantId) || chercher({ ...a, outil: 'chercher', type: a.type || 'Brouillard de caisse', etat: null, mots: [] }, user, voc, tenantId);
  if (a.outil === 'en_attente') return enAttente(a, user, voc, tenantId);
  if (a.outil === 'chercher') return chercher(a, user, voc, tenantId);
  return compter(a, user, voc);
}
