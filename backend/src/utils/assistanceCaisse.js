// backend/src/utils/assistanceCaisse.js — « Le brouillard de caisse a-t-il déjà
// été fait ? » (31/12/2026). Lit l'état de chaque jour dans la GED : folio de la
// caissière, puis brouillard, payements OM et liste des règlements de la comptable.
// Lecture seule. Mêmes droits que Finances › Brouillard de caisse : sans eux, on
// ne montre que les documents que la personne peut déjà voir (assistanceRecherches).
import { Op } from 'sequelize';
import { Document } from '../models/index.js';
import { BrouillardJour, CaisseFolio } from '../models/BrouillardCaisse.js';
import { FEUILLES_JOUR } from './brouillardCaisse.js';
import { isModuleActive } from './tenantModules.js';

const JOURS_MONTRES = 7;
const iso = (date) => new Date(date.getTime() + 3_600_000).toISOString().slice(0, 10); // heure du Cameroun
const fr = (j) => j.split('-').reverse().join('/');
const heure = (d) => { const x = new Date(new Date(d).getTime() + 3_600_000).toISOString(); return `${fr(x.slice(0, 10))} à ${x.slice(11, 16).replace(':', 'h')}`; };
const lien = (d) => `[[doc:${d.id}|${String(d.title || 'Document').replace(/[[\]|]/g, ' ').trim()}]]`;
const etatDocument = (d) => ({ approved: 'signé', rejected: 'refusé, à refaire', draft: 'pas signé à temps, remis en brouillon' }[d.status] || 'envoyé, en attente de signature');

/** Réponse sur l'état de la caisse, ou null si la personne n'a pas accès au module. */
export async function etatCaisse(question, user, tenantId, maintenant = new Date()) {
  const { droitsBrouillard } = await import('../controllers/brouillardCaisseController.js');
  if (!(await isModuleActive(tenantId, 'sage')) || !(await droitsBrouillard(user)).lire) return null;
  const p = question.periode;
  const aujourdhui = iso(maintenant);
  const date = p ? { ...(p.du ? { [Op.gte]: iso(p.du) } : {}), [Op.lt]: iso(p.au) } : { [Op.lte]: aujourdhui };
  const lire = (modele, attributes) => modele.findAll({ where: { tenantId, date }, attributes, order: [['date', 'DESC']], limit: 400 });
  const jours = await lire(BrouillardJour, ['date', 'journal', 'documentId', 'envoyeAt', 'envoyeParNom']);
  const folios = await lire(CaisseFolio, ['date', 'documentId', 'envoyeParNom']);
  const ids = [...jours, ...folios].map((x) => x.documentId).filter(Boolean);
  const docs = new Map((await Document.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'title', 'status'] })).map((d) => [d.id, d]));

  const seulJour = p?.du && +p.au - +p.du <= 86_400_000 ? iso(p.du) : null;
  const dates = [...new Set([...jours, ...folios].map((x) => x.date).concat(seulJour || (p ? [] : aujourdhui)))].sort().reverse();
  if (!dates.length) return `Aucun folio ni brouillard de caisse dans la GED ${p.libelle}.`;

  const feuille = (d, journal) => { const j = jours.find((x) => x.date === d && x.journal === journal); const doc = j && docs.get(j.documentId); return doc ? { ...j.get(), doc } : null; };
  const lignes = dates.slice(0, seulJour ? 1 : JOURS_MONTRES).map((d) => {
    const folio = folios.find((x) => x.date === d);
    const docFolio = folio && docs.get(folio.documentId);
    const autres = ['om', 'regl'].map((j) => [FEUILLES_JOUR[j], feuille(d, j)]).filter(([, f]) => f).map(([nom, f]) => `${nom} : ${etatDocument(f.doc)}`);
    const b = feuille(d, 'caisse');
    return `• ${fr(d)}${d === aujourdhui ? ' (aujourd’hui)' : ''} — folio de la caissière : ${docFolio ? etatDocument(docFolio) : folio ? 'commencé, pas envoyé' : 'pas commencé'} ; brouillard : ${b ? `${lien(b.doc)}, ${etatDocument(b.doc)}` : 'pas envoyé en signature'}${autres.length ? ` ; ${autres.join(' ; ')}` : ''}`;
  });

  const envoyes = dates.map((d) => feuille(d, 'caisse')).filter(Boolean);
  const [dernier] = envoyes;
  const quand = (f) => `${f.envoyeParNom ? ` par ${f.envoyeParNom}` : ''}${f.envoyeAt ? ` le ${heure(f.envoyeAt)}` : ''}`;
  let tete;
  if (seulJour) tete = dernier ? `Oui : le brouillard de caisse du ${fr(seulJour)} a été envoyé${quand(dernier)}. État : ${etatDocument(dernier.doc)}.` : `Non : le brouillard de caisse du ${fr(seulJour)} n’a pas été envoyé en signature.`;
  else if (p) tete = `Brouillards de caisse envoyés ${p.libelle} : ${envoyes.length}, dont ${envoyes.filter((f) => f.doc.status === 'approved').length} signé(s).`;
  else {
    const duJour = dernier?.date === aujourdhui;
    tete = duJour ? `Oui : le brouillard de caisse d’aujourd’hui a été envoyé${quand(dernier)}. État : ${etatDocument(dernier.doc)}.`
      : `Le brouillard de caisse d’aujourd’hui (${fr(aujourdhui)}) n’est pas encore envoyé.${dernier ? ` Le dernier envoyé est celui du ${fr(dernier.date)}${quand(dernier).replace(/^( par [^]*?)? le /, '$1, le ')} : ${etatDocument(dernier.doc)}.` : ' Aucun n’a encore été envoyé en signature jour par jour.'}`;
  }
  return `${tete}\n\n${seulJour ? 'Détail' : dates.length > JOURS_MONTRES ? `Les ${JOURS_MONTRES} derniers jours` : 'Jour par jour'} :\n${lignes.join('\n')}\n\nLu dans Finances › Brouillard de caisse ; un brouillard tenu hors de la GED n’y apparaît pas.`;
}
