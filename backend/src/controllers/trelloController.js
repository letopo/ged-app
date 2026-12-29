// backend/src/controllers/trelloController.js - VERSION FINALE (Auto-Create + Sync)

import { 
  TrelloBoard, TrelloList, TrelloCard, TrelloComment, 
  TrelloAttachment, TrelloActivityLog, User, Document,
  Service, ServiceMember, Workflow
} from '../models/index.js';
import { actionPourGlissement, etatDepuisCircuit } from '../utils/dtSuiviTechnique.js';
import { isPoolMember } from '../utils/workflowPool.js';
import { ORDRE_CARTES, PAS, ordreApres, statutDeListe } from '../utils/kanbanPositions.js';
import { carteAccessible, colonneAccessible, colonneFixe, etiquettesDuTableau, fondDuTableau } from '../utils/kanbanTableau.js';
import { getIO } from '../utils/socketManager.js';
import { Op } from 'sequelize';
import sequelize from '../config/database.js';
import fs from 'fs/promises'; // ✅ NOUVEAU : pour supprimer les fichiers
import path from 'path';      // ✅ NOUVEAU


// ==========================================
// HELPER: Enregistrer une activité
// ==========================================
const logActivity = async (userId, cardId, actionType, actionData, transaction) => {
  await TrelloActivityLog.create({
    userId,
    cardId,
    actionType,
    actionData
  }, { transaction });
};

// ==========================================
// 1. Récupérer un tableau (AVEC AUTO-CRÉATION)
// ==========================================
export const getBoardByService = async (req, res) => {
  try {
    const { serviceType } = req.params; // ex: 'MG', 'Biomedical', 'Informatique'

    // 1. Tenter de récupérer le tableau existant
    let board = await TrelloBoard.findOne({
      where: { serviceType },
      include: [
        {
          model: TrelloList,
          as: 'lists',
          where: { isArchived: false },
          required: false,
          include: [
            {
              model: TrelloCard,
              as: 'cards',
              where: { isArchived: false },
              required: false,
              include: [
                { model: User, as: 'assignee', attributes: ['id', 'firstName', 'lastName'] },
                { model: Document, as: 'workRequest', attributes: ['id', 'title', 'category', 'status', 'filePath', 'fileType', 'metadata', 'createdAt'] },
                { model: TrelloAttachment, as: 'attachments' },
                { model: TrelloComment, as: 'comments', include: [{ model: User, as: 'author', attributes: ['id', 'firstName', 'lastName'] }] }
              ]
            }
          ]
        }
      ],
      order: [
        [{ model: TrelloList, as: 'lists' }, 'position', 'ASC'],
        ...ORDRE_CARTES.map((o) => [{ model: TrelloList, as: 'lists' }, { model: TrelloCard, as: 'cards' }, ...o])
      ]
    });

    // 2. SI LE TABLEAU N'EXISTE PAS => ON LE CRÉE
    if (!board) {
      console.log(`⚠️ Tableau ${serviceType} introuvable. Création automatique...`);
      
      const newBoard = await TrelloBoard.create({
        name: serviceType === 'MG' ? 'Moyens Généraux' : serviceType,
        serviceType: serviceType,
        description: `Tableau de suivi pour ${serviceType}`,
        settings: {}
      });

      const defaultLists = [
        { name: '📝 À faire', position: 0, color: '#E8E8E8' },
        { name: '🚧 En cours', position: 1, color: '#FEF3C7' },
        { name: '⏸️ Bloqué', position: 2, color: '#FEE2E2' },
        { name: '✅ Terminé', position: 3, color: '#D1FAE5' }
      ];

      for (const list of defaultLists) {
        await TrelloList.create({
          boardId: newBoard.id,
          name: list.name,
          position: list.position,
          color: list.color
        });
      }

      console.log('✅ Tableau et colonnes créés avec succès !');
      return getBoardByService(req, res);
    }

    const donnees = board.toJSON();
    res.json({ success: true, data: {
      ...donnees,
      lists: donnees.lists.map((l) => ({ ...l, fixe: colonneFixe(l) })),
      etiquettes: etiquettesDuTableau(board.settings),
      fond: fondDuTableau(board),
    } });
  } catch (error) {
    console.error('❌ Erreur getBoard:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
};

// ==========================================
// 2. Créer une nouvelle carte
// ==========================================
export const createCard = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { listId, title, description, priority, assignedTo, dueDate, linkedWorkRequestId } = req.body;
    const userId = req.user.id;
    if (!String(title || '').trim() || !await colonneAccessible(listId, { transaction: t })) {
      await t.rollback();
      return res.status(400).json({ success: false, message: 'Titre ou liste invalide.' });
    }

    const maxPos = await TrelloCard.max('position', { where: { listId }, transaction: t });
    const position = (maxPos || 0) + 1000; 

    const card = await TrelloCard.create({
      listId,
      title,
      description,
      priority,
      assignedTo,
      dueDate,
      linkedWorkRequestId,
      createdBy: userId,
      position,
      status: statutDeListe((await TrelloList.findByPk(listId, { transaction: t })).name) || 'todo'
    }, { transaction: t });

    await logActivity(userId, card.id, 'card_created', { title }, t);
    await t.commit();

    const fullCard = await TrelloCard.findByPk(card.id, {
      include: [
        { model: User, as: 'assignee', attributes: ['id', 'firstName', 'lastName'] },
        { model: Document, as: 'workRequest', attributes: ['id', 'title', 'filePath', 'fileType', 'metadata', 'category', 'status'] }
      ]
    });

    const io = getIO();
    if (io) io.emit('trello_card_created', { cardId: card.id });

    res.status(201).json({ success: true, data: fullCard });
  } catch (error) {
    await t.rollback();
    console.error('❌ Erreur createCard:', error);
    res.status(500).json({ success: false, message: 'Erreur création carte.' });
  }
};

// ==========================================
// 3. Déplacer une carte
// ==========================================
// Corps : { newListId, avantId } — la carte est posée devant `avantId` (null = fin).
// Les positions de la colonne sont renumérotées : beaucoup de cartes partageaient
// la même, et la carte déposée réapparaissait ailleurs au rechargement.
export const moveCard = async (req, res) => {
  const t = await sequelize.transaction();
  const refus = async (code, body) => { await t.rollback(); return res.status(code).json({ success: false, ...body }); };
  try {
    const { cardId } = req.params;
    const { newListId, avantId = null } = req.body;
    const userId = req.user.id;

    const card = (await carteAccessible(cardId, { transaction: t }))?.card;
    if (!card) return await refus(404, { message: 'Carte introuvable.' });
    const oldListId = card.listId;
    const [oldList, newList] = await Promise.all([oldListId, newListId].map((id) => TrelloList.findByPk(id, { transaction: t })));
    if (!newList || newList.boardId !== oldList?.boardId) return await refus(400, { message: 'Colonne introuvable sur ce tableau.' });

    // La carte d'une demande de travaux suit son circuit (utils/dtSuiviTechnique.js) :
    // elle ne bouge pas ici. On indique l'action à faire sur la demande ; l'écran la
    // confirme et l'appelle, puis la carte suit toute seule.
    if (oldListId !== newListId && card.linkedWorkRequestId) {
      const etapes = await Workflow.findAll({ where: { documentId: card.linkedWorkRequestId }, transaction: t });
      const calcul = etatDepuisCircuit(etapes);
      if (calcul) {
        const membre = await isPoolMember(userId, calcul.etape.poolServiceId);
        const { action, message } = actionPourGlissement(calcul, statutDeListe(newList.name), { userId, membre });
        return await refus(409, {
          code: 'DT_SUIT_CIRCUIT', documentId: card.linkedWorkRequestId,
          message: message || 'Cette carte suit sa demande de travaux.',
          ...(action ? { action: { type: action, taskId: calcul.etape.id, serviceId: calcul.etape.poolServiceId } } : {}),
        });
      }
    }

    // Deux dépôts en même temps dans la colonne : l'un après l'autre
    await TrelloList.findByPk(newListId, { transaction: t, lock: t.LOCK.UPDATE });
    const cartes = await TrelloCard.findAll({ where: { listId: newListId }, order: ORDRE_CARTES, transaction: t });
    const parId = new Map(cartes.map((c) => [c.id, c]));
    parId.set(card.id, card);
    const ordre = ordreApres(cartes.map((c) => c.id), card.id, avantId);
    const changement = { listId: newListId };
    if (oldListId !== newListId) {
      const statut = statutDeListe(newList.name);
      if (statut) Object.assign(changement, { status: statut, completedAt: statut === 'completed' ? new Date() : null });
    }
    for (const [i, id] of ordre.entries()) {
      const c = parId.get(id);
      const position = (i + 1) * PAS;
      if (id === card.id) await c.update({ ...changement, position }, { transaction: t });
      else if (c.position !== position) await c.update({ position }, { transaction: t, silent: true });
    }

    if (oldListId !== newListId) await logActivity(userId, card.id, 'card_moved', { fromList: oldListId, toList: newListId }, t);
    await t.commit();

    getIO()?.emit('trello_card_moved', { cardId, oldListId, newListId, newPosition: card.position, updatedAt: new Date() });
    res.json({ success: true, data: card });
  } catch (error) {
    if (!t.finished) await t.rollback();
    console.error('❌ Erreur moveCard:', error);
    res.status(500).json({ success: false, message: 'Erreur déplacement carte.' });
  }
};

// ==========================================
// 4. Mettre à jour une carte (seuls les champs ci-dessous)
// ==========================================
const PRIORITES = ['low', 'medium', 'high', 'urgent'];
const enDate = (v) => (v === null || v === '' ? null : new Date(v));
const LECTURE = {
  title: (v) => (String(v || '').trim() ? String(v).trim().slice(0, 255) : undefined),
  description: (v) => String(v ?? '').slice(0, 20000),
  priority: (v) => (PRIORITES.includes(v) ? v : undefined),
  dueDate: (v) => (Number.isNaN(enDate(v)?.getTime()) ? undefined : enDate(v)),
  dates: (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : undefined),
  labels: (v) => (Array.isArray(v) && v.length <= 40 ? v : undefined),
  checklists: (v) => (Array.isArray(v) && v.length <= 50 ? v : undefined),
  assignedTo: (v) => v || null,
  isArchived: (v) => (typeof v === 'boolean' ? v : undefined),
};

export const updateCard = async (req, res) => {
  const t = await sequelize.transaction();
  const refus = async (code, message) => { await t.rollback(); return res.status(code).json({ success: false, message }); };
  try {
    const userId = req.user.id;
    const acces = await carteAccessible(req.params.cardId, { transaction: t });
    if (!acces) return await refus(404, 'Carte introuvable.');
    const { card, list } = acces;

    const maj = {};
    for (const [champ, lire] of Object.entries(LECTURE)) {
      if (req.body[champ] === undefined) continue;
      const v = lire(req.body[champ]);
      if (v === undefined) return await refus(400, 'Valeur invalide.');
      maj[champ] = v;
    }

    // Demande de travaux : le membre et la fin du travail viennent de son circuit
    if (card.linkedWorkRequestId) {
      if ('assignedTo' in maj && maj.assignedTo !== card.assignedTo) {
        return await refus(409, 'Le membre d’une demande de travaux est la personne qui la prend : glissez la carte dans « En cours ».');
      }
      if (maj.isArchived && !['completed', 'cancelled'].includes(card.status)) {
        return await refus(409, 'Cette demande de travaux n’est pas terminée : sa carte reste sur le tableau.');
      }
    }
    if (maj.assignedTo && !await User.findByPk(maj.assignedTo, { attributes: ['id'], transaction: t })) return await refus(400, 'Membre introuvable.');
    if (maj.isArchived === false && list.isArchived) return await refus(409, `La liste « ${list.name} » est archivée : restaurez-la d’abord.`);

    // Historique : une ligne par changement réel
    const log = (type, data = {}) => logActivity(userId, card.id, type, data, t);
    const temps = (d) => (d ? new Date(d).getTime() : null);
    if ('dueDate' in maj && temps(maj.dueDate) !== temps(card.dueDate)) {
      if (card.dueDate) maj.dateHistory = [...(card.dateHistory || []), { previousDate: card.dueDate, changedAt: new Date(), changedBy: userId }];
      await log('due_date_set', { date: maj.dueDate });
    }
    if (maj.priority && maj.priority !== card.priority) await log('priority_changed', { old: card.priority, new: maj.priority });
    if ('assignedTo' in maj && maj.assignedTo !== card.assignedTo) await log(maj.assignedTo ? 'card_assigned' : 'card_unassigned', { userId: maj.assignedTo || card.assignedTo });
    if ('isArchived' in maj && maj.isArchived !== card.isArchived) await log('card_archived', maj.isArchived ? {} : { restauree: true });
    if (maj.title && maj.title !== card.title) await log('card_updated', { champ: 'title', ancien: card.title });
    if ('description' in maj && maj.description !== (card.description || '')) await log('card_updated', { champ: 'description' });

    await card.update(maj, { transaction: t });
    await t.commit();
    getIO()?.emit('trello_card_updated', { cardId: card.id });
    res.json({ success: true, data: card });
  } catch (error) {
    if (!t.finished) await t.rollback();
    console.error('❌ Erreur updateCard:', error);
    res.status(500).json({ success: false, message: 'Erreur mise à jour.' });
  }
};

// ==========================================
// 5. Commentaires (modifiés et supprimés par leur auteur seulement)
// ==========================================
const AUTEUR = { model: User, as: 'author', attributes: ['id', 'firstName', 'lastName'] };
const erreurCommentaire = (res, error) => {
  console.error('❌ Erreur commentaire:', error.message);
  res.status(500).json({ success: false, message: 'Le commentaire n’a pas pu être enregistré.' });
};
const refusCommentaire = (res, code, message) => res.status(code).json({ success: false, message });

export const addComment = async (req, res) => {
  try {
    const content = String(req.body.content || '').trim();
    if (!content) return refusCommentaire(res, 400, 'Le commentaire est vide.');
    const acces = await carteAccessible(req.params.cardId);
    if (!acces) return refusCommentaire(res, 404, 'Carte introuvable.');
    const comment = await TrelloComment.create({ cardId: acces.card.id, userId: req.user.id, content });
    getIO()?.emit('trello_comment_added', { cardId: acces.card.id });
    res.status(201).json({ success: true, data: await TrelloComment.findByPk(comment.id, { include: [AUTEUR] }) });
  } catch (error) { erreurCommentaire(res, error); }
};

async function monCommentaire(req, res) {
  const comment = await TrelloComment.findByPk(req.params.commentId);
  if (!comment || !await carteAccessible(comment.cardId)) { refusCommentaire(res, 404, 'Commentaire introuvable.'); return null; }
  if (comment.userId !== req.user.id) { refusCommentaire(res, 403, 'Seul l’auteur peut changer ce commentaire.'); return null; }
  return comment;
}

export const updateComment = async (req, res) => {
  try {
    const content = String(req.body.content || '').trim();
    if (!content) return refusCommentaire(res, 400, 'Le commentaire est vide.');
    const comment = await monCommentaire(req, res);
    if (!comment) return;
    await comment.update({ content, isEdited: true });
    getIO()?.emit('trello_refresh_needed');
    res.json({ success: true, data: await TrelloComment.findByPk(comment.id, { include: [AUTEUR] }) });
  } catch (error) { erreurCommentaire(res, error); }
};

export const deleteComment = async (req, res) => {
  try {
    const comment = await monCommentaire(req, res);
    if (!comment) return;
    await comment.destroy();
    getIO()?.emit('trello_refresh_needed');
    res.json({ success: true });
  } catch (error) { erreurCommentaire(res, error); }
};

// ==========================================
// 6. Ajouter une pièce jointe
// ==========================================
export const addAttachment = async (req, res) => {
  try {
    const { cardId } = req.params;
    const userId = req.user.id;
    if (!req.file) return res.status(400).json({ message: 'Aucun fichier fourni' });
    if (!await carteAccessible(cardId)) return res.status(404).json({ success: false, message: 'Carte introuvable.' });

    const attachment = await TrelloAttachment.create({
      cardId,
      uploadedBy: userId,
      fileName: req.file.originalname,
      filePath: req.file.path.replace(/\\/g, "/"),
      fileType: req.file.mimetype,
      fileSize: req.file.size,
      attachmentType: req.body.attachmentType || 'other'
    });

    await logActivity(userId, cardId, 'attachment_added', { fichier: req.file.originalname });

    const fullAttachment = await TrelloAttachment.findByPk(attachment.id, {
        include: [{ model: User, as: 'uploader', attributes: ['id', 'firstName', 'lastName'] }]
    });

    const io = getIO();
    if (io) io.emit('trello_attachment_added', { cardId });

    res.status(201).json({ success: true, data: fullAttachment });
  } catch (error) {
    console.error('❌ Erreur addAttachment:', error);
    res.status(500).json({ success: false, message: 'Erreur upload.' });
  }
};

// ==========================================
// 7. SYNCHRONISATION RÉTROACTIVE DES DTs
// ==========================================
export const syncOldDocuments = async (req, res) => {
  try {
    console.log('🔄 Démarrage de la synchronisation des DTs...');
    
    // Récupérer les DTs validées ou en cours
    const documents = await Document.findAll({
      where: {
        category: 'Demande de travaux',
        status: { [Op.in]: ['approved', 'in_progress', 'pending_validation'] }
      }
    });

    let createdCount = 0;

    for (const doc of documents) {
      // Vérifier si une carte existe déjà pour cette DT
      const existingCard = await TrelloCard.findOne({
        where: { linkedWorkRequestId: doc.id }
      });

      if (!existingCard) {
        // Déterminer le type de service depuis les métadonnées
        let serviceType = 'MG';
        if (doc.metadata && doc.metadata.type) {
          if (doc.metadata.type === 'Biomedical') serviceType = 'Biomedical';
          else if (doc.metadata.type === 'Informatique') serviceType = 'Informatique';
        }

        // Trouver ou créer le tableau correspondant
        let board = await TrelloBoard.findOne({ where: { serviceType } });
        if (!board) {
            // Logique de création de board simplifiée ici si nécessaire, 
            // mais getBoardByService devrait être appelé avant idéalement.
            // On skip si le board n'existe pas encore pour éviter les erreurs
            continue; 
        }
        
        if (board) {
          // Trouver la liste "À faire"
          const todoList = await TrelloList.findOne({
            where: { boardId: board.id, name: '📝 À faire' }
          }) || await TrelloList.findOne({ where: { boardId: board.id }, order: [['position', 'ASC']] });

          if (todoList) {
            await TrelloCard.create({
              listId: todoList.id,
              title: doc.title || `DT #${doc.id.slice(0, 8)}`,
              description: `
                **Importé depuis l'historique**
                Demandeur: ${doc.metadata?.demandeur || 'Inconnu'}
                Service: ${doc.metadata?.service || 'Non spécifié'}
                Motif: ${doc.metadata?.motif || 'Non spécifié'}
              `,
              priority: 'medium',
              linkedWorkRequestId: doc.id,
              createdBy: doc.uploadedBy || req.user.id,
              position: 65535,
              status: 'todo',
              dueDate: null
            });
            createdCount++;
          }
        }
      }
    }

    const io = getIO();
    if (io) io.emit('trello_refresh_needed');

    res.json({ 
      success: true, 
      message: `${createdCount} anciennes demandes ont été synchronisées.`,
      count: createdCount 
    });

  } catch (error) {
    console.error('❌ Erreur synchronisation:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de la synchronisation.' });
  }
};

// ==========================================
// 8. Supprimer une pièce jointe
// ==========================================
export const deleteAttachment = async (req, res) => {
  try {
    const { cardId, attachmentId } = req.params;
    
    // 1. Trouver la pièce jointe
    if (!await carteAccessible(cardId)) return res.status(404).json({ message: 'Carte introuvable.' });
    const attachment = await TrelloAttachment.findOne({
      where: { id: attachmentId, cardId }
    });

    if (!attachment) {
      return res.status(404).json({ message: "Pièce jointe introuvable" });
    }

    // 2. Supprimer le fichier physique (si il existe)
    try {
      const fullPath = path.resolve(process.cwd(), attachment.filePath);
      await fs.unlink(fullPath);
    } catch (err) {
      console.warn(`⚠️ Fichier physique introuvable ou déjà supprimé : ${attachment.filePath}`);
    }

    // 3. Supprimer de la BDD
    await attachment.destroy();

    // 4. Notifier via Socket
    const io = getIO();
    if (io) io.emit('trello_attachment_added'); // On réutilise le même event pour rafraîchir

    res.json({ success: true, message: "Pièce jointe supprimée" });

  } catch (error) {
    console.error('❌ Erreur deleteAttachment:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de la suppression.' });
  }
};

// ==========================================
// 9. Récupérer les assignataires (STRICTEMENT les membres du service)
// ==========================================
export const getAssignees = async (req, res) => {
  try {
    const { serviceType } = req.params; // 'MG', 'Biomedical', 'Informatique'
    
    // 1. Définir des mots-clés pour trouver le(s) service(s) correspondant(s)
    let searchTerms = [];
    if (serviceType === 'MG') searchTerms = ['Moyens Généraux', 'MG', 'Technique', 'Maintenance'];
    else if (serviceType === 'Biomedical') searchTerms = ['Biomédical', 'Biomedical', 'Bio'];
    else if (serviceType === 'Informatique') searchTerms = ['Informatique', 'IT', 'SI', 'Numérique'];
    
    // 2. Trouver TOUS les services qui matchent (ex: "Service Info" et "Cellule Info")
    const services = await Service.findAll({
      where: {
        name: { [Op.or]: searchTerms.map(term => ({ [Op.iLike]: `%${term}%` })) }
      }
    });

    if (!services || services.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const serviceIds = services.map(s => s.id);

    // 3. Récupérer UNIQUEMENT les membres liés à ces services
    // On retire la logique qui ajoutait automatiquement tous les Admins/Directeurs
    const members = await ServiceMember.findAll({
      where: { 
        serviceId: { [Op.in]: serviceIds }, 
        isActive: true 
      },
      include: [{
        model: User,
        as: 'user',
        where: { isActive: true }, // On s'assure que l'utilisateur est actif
        attributes: ['id', 'firstName', 'lastName', 'email', 'role']
      }]
    });

    // 4. Extraire les utilisateurs
    const users = members.map(m => m.user).filter(u => u !== null);

    // 5. Dédoublonner (au cas où un user est dans deux sous-services trouvés)
    const uniqueUsers = Array.from(new Map(users.map(item => [item.id, item])).values());

    // 6. Trier par nom
    uniqueUsers.sort((a, b) => a.firstName.localeCompare(b.firstName));

    console.log(`👥 ${uniqueUsers.length} membres stricts trouvés pour ${serviceType}`);

    res.json({ success: true, data: uniqueUsers });

  } catch (error) {
    console.error('❌ Erreur getAssignees:', error);
    res.status(500).json({ success: false, message: 'Erreur récupération membres.' });
  }
};

// ... (Reste de l'export default inchangé)
export default {
    getBoardByService,
    createCard,
    moveCard,
    updateCard,
    addComment,
    updateComment,     // ✅ NOUVEL EXPORT
    deleteComment,     // ✅ NOUVEL EXPORT
    addAttachment,
    syncOldDocuments,
    deleteAttachment,
    getAssignees // ✅ Assurez-vous qu'il est bien exporté
};