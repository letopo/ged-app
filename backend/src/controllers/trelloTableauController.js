// Suivi technique : réglages du tableau, colonnes, archives et historique d'une carte.
import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import { TrelloBoard, TrelloList, TrelloCard, TrelloActivityLog, Document, User } from '../models/index.js';
import { getIO } from '../utils/socketManager.js';
import { PAS, statutDeListe } from '../utils/kanbanPositions.js';
import {
  FONDS, TRIS, carteAccessible, colonneAccessible, colonneFixe, etiquettesDuTableau, fondDuTableau, nettoyerEtiquettes,
} from '../utils/kanbanTableau.js';

const refus = (res, code, message) => res.status(code).json({ success: false, message });
const rafraichir = () => getIO()?.emit('trello_refresh_needed');
const route = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    console.error('Suivi technique :', e.message);
    if (!res.headersSent) refus(res, 500, 'Erreur serveur.');
  }
};
const tableau = (req) => TrelloBoard.findOne({ where: { serviceType: req.params.serviceType } });

// Une carte de demande de travaux reste visible tant que la demande n'est pas traitée
const FINIE = ['completed', 'cancelled'];
const archivable = (c) => !c.linkedWorkRequestId || FINIE.includes(c.status);

function nomDeColonne(res, brut) {
  const nom = String(brut || '').trim();
  if (!nom || nom.length > 60) { refus(res, 400, 'Donnez un nom à la liste (60 caractères au plus).'); return null; }
  if (statutDeListe(nom)) { refus(res, 400, 'Ce nom est réservé aux listes du circuit (À faire, En cours, Bloqué, Terminé).'); return null; }
  return nom;
}

export const reglerTableau = route(async (req, res) => {
  const board = await tableau(req);
  if (!board) return refus(res, 404, 'Tableau introuvable.');
  const settings = { ...(board.settings || {}) };
  if (req.body.fond !== undefined) {
    if (!FONDS.includes(req.body.fond)) return refus(res, 400, 'Fond inconnu.');
    settings.fond = req.body.fond;
  }
  if (req.body.etiquettes !== undefined) {
    const etiquettes = nettoyerEtiquettes(req.body.etiquettes);
    if (!etiquettes) return refus(res, 400, 'Étiquettes invalides.');
    settings.etiquettes = etiquettes;
  }
  await board.update({ settings });
  rafraichir();
  res.json({ success: true, data: { fond: fondDuTableau(board), etiquettes: etiquettesDuTableau(settings) } });
});

export const creerListe = route(async (req, res) => {
  const board = await tableau(req);
  if (!board) return refus(res, 404, 'Tableau introuvable.');
  const name = nomDeColonne(res, req.body.name);
  if (!name) return;
  const max = await TrelloList.max('position', { where: { boardId: board.id } });
  const list = await TrelloList.create({ boardId: board.id, name, position: (Number.isFinite(max) ? max : -1) + 1 });
  rafraichir();
  res.status(201).json({ success: true, data: list });
});

/** Corps : { name } ou { isArchived } ou { index } (place parmi les colonnes affichées). */
export const modifierListe = route(async (req, res) => {
  const acces = await colonneAccessible(req.params.listId);
  if (!acces) return refus(res, 404, 'Liste introuvable.');
  const { list } = acces;
  const { name, isArchived, index } = req.body;
  if ((name !== undefined || isArchived === true) && colonneFixe(list)) {
    return refus(res, 409, 'Cette liste suit le circuit des demandes de travaux : elle ne peut être ni renommée ni archivée.');
  }
  if (name !== undefined) {
    const nom = nomDeColonne(res, name);
    if (!nom) return;
    await list.update({ name: nom });
  }
  if (typeof isArchived === 'boolean') await list.update({ isArchived });
  if (Number.isInteger(index)) {
    await sequelize.transaction(async (transaction) => {
      const listes = await TrelloList.findAll({ where: { boardId: list.boardId, isArchived: false }, order: [['position', 'ASC'], ['createdAt', 'ASC']], transaction, lock: true });
      const autres = listes.filter((l) => l.id !== list.id);
      autres.splice(Math.max(0, Math.min(index, autres.length)), 0, listes.find((l) => l.id === list.id) || list);
      for (const [i, l] of autres.entries()) if (l.position !== i) await l.update({ position: i }, { transaction });
    });
  }
  rafraichir();
  res.json({ success: true, data: list });
});

export const archiverCartes = route(async (req, res) => {
  const acces = await colonneAccessible(req.params.listId);
  if (!acces) return refus(res, 404, 'Liste introuvable.');
  const cartes = await TrelloCard.findAll({ where: { listId: acces.list.id, isArchived: false } });
  const ids = cartes.filter(archivable).map((c) => c.id);
  if (ids.length) {
    await sequelize.transaction(async (transaction) => {
      await TrelloCard.update({ isArchived: true }, { where: { id: { [Op.in]: ids } }, transaction });
      await TrelloActivityLog.bulkCreate(ids.map((cardId) => ({ cardId, userId: req.user.id, actionType: 'card_archived', actionData: {} })), { transaction });
    });
    rafraichir();
  }
  res.json({ success: true, data: { archivees: ids.length, gardees: cartes.length - ids.length } });
});

export const trierListe = route(async (req, res) => {
  const tri = Object.hasOwn(TRIS, req.body.par) ? TRIS[req.body.par] : null;
  if (!tri) return refus(res, 400, 'Tri inconnu.');
  const acces = await colonneAccessible(req.params.listId);
  if (!acces) return refus(res, 404, 'Liste introuvable.');
  await sequelize.transaction(async (transaction) => {
    await TrelloList.findByPk(acces.list.id, { transaction, lock: transaction.LOCK.UPDATE });
    const cartes = await TrelloCard.findAll({
      where: { listId: acces.list.id, isArchived: false },
      include: [{ model: Document, as: 'workRequest', attributes: ['id', 'createdAt'] }], transaction,
    });
    for (const [i, c] of cartes.sort(tri).entries()) {
      if (c.position !== (i + 1) * PAS) await c.update({ position: (i + 1) * PAS }, { transaction, silent: true });
    }
  });
  rafraichir();
  res.json({ success: true });
});

export const listerArchives = route(async (req, res) => {
  const board = await tableau(req);
  if (!board) return refus(res, 404, 'Tableau introuvable.');
  const listes = await TrelloList.findAll({ where: { boardId: board.id }, order: [['position', 'ASC']] });
  const cartes = await TrelloCard.findAll({
    where: { listId: { [Op.in]: listes.map((l) => l.id) }, isArchived: true },
    include: [{ model: Document, as: 'workRequest', attributes: ['id', 'title', 'metadata'] }],
    order: [['updatedAt', 'DESC']], limit: 300,
  });
  const noms = new Map(listes.map((l) => [l.id, l.name]));
  res.json({ success: true, data: {
    cartes: cartes.map((c) => ({ ...c.toJSON(), listName: noms.get(c.listId) })),
    listes: listes.filter((l) => l.isArchived),
  } });
});

export const historiqueCarte = route(async (req, res) => {
  const acces = await carteAccessible(req.params.cardId);
  if (!acces) return refus(res, 404, 'Carte introuvable.');
  const activites = await TrelloActivityLog.findAll({
    where: { cardId: acces.card.id },
    include: [{ model: User, as: 'user', attributes: ['id', 'firstName', 'lastName'] }],
    order: [['createdAt', 'DESC']], limit: 100,
  });
  // Anciens déplacements : seuls les identifiants des colonnes étaient gardés
  const listes = await TrelloList.findAll({ where: { boardId: acces.board.id }, attributes: ['id', 'name'] });
  const noms = new Map(listes.map((l) => [l.id, l.name]));
  const data = activites.map((a) => {
    const j = a.toJSON();
    if (j.actionType === 'card_moved') j.actionData = { de: noms.get(j.actionData?.fromList), vers: noms.get(j.actionData?.toList) };
    return j;
  });
  res.json({ success: true, data: { activites: data, createur: await User.findByPk(acces.card.createdBy, { attributes: ['id', 'firstName', 'lastName'] }) } });
});
