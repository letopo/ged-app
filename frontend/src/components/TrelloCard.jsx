// frontend/src/components/TrelloCard.jsx
// Une carte du Suivi technique, vue de face.
import React from 'react';
import { createPortal } from 'react-dom';
import { Draggable } from '@hello-pangea/dnd';
import { AlignLeft, CheckSquare, Clock, MessageSquare, Paperclip, Pencil, Wrench, Flag, PauseCircle } from 'lucide-react';
import { avancement, etatEcheance, etiquettesDe, titreCarte } from '../utils/kanban';
import { MOTIFS_COURTS, urlPiece, estImage } from './kanban/textes';
import { Etiquette, Membre } from './kanban/Base';

const PRIORITE = { urgent: 'Urgente', high: 'Haute' };

function Face({ card, etiquettes, libelles, onLibelles }) {
  const { titre, detail } = titreCarte(card);
  const ets = etiquettesDe(card, etiquettes);
  const ech = etatEcheance(card);
  const { faits, total } = avancement(card);
  const photo = (card.attachments || []).find(estImage);
  const blocage = card.status === 'blocked' && card.workRequest?.metadata?.blocage;
  const nbCom = card.comments?.length || 0;
  const nbPj = card.attachments?.length || 0;
  return (
    <>
      {photo && <img className="kb-couverture" src={urlPiece(photo)} alt="" loading="lazy" draggable={false} />}
      <div className="kb-carte-corps">
        {ets.length > 0 && (
          <button type="button" className={`kb-etiquettes${libelles ? ' ouvertes' : ''}`} onClick={(e) => { e.stopPropagation(); onLibelles(); }}
            aria-label={`Étiquettes : ${ets.map((e) => e.nom || e.couleur).join(', ')}`}>
            {ets.map((e) => <Etiquette key={e.id} etiquette={e} />)}
          </button>
        )}
        <p className="kb-titre">{titre}</p>
        {detail && <p className="kb-detail">{detail}</p>}
        <div className="kb-pied">
          <div className="kb-badges">
            {PRIORITE[card.priority] && <span className={`kb-badge p-${card.priority}`} title="Priorité"><Flag size={12} />{PRIORITE[card.priority]}</span>}
            {blocage && <span className="kb-badge bloque" title="Motif de l’attente"><PauseCircle size={12} />{MOTIFS_COURTS[blocage.motif] || 'En attente'}</span>}
            {ech && <span className={`kb-badge e-${ech.etat}`} title={ech.texte ? `Échéance : ${ech.texte.toLowerCase()}` : 'Échéance'}><Clock size={12} />{ech.date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>}
            {card.workRequest && <span className="kb-badge" title="Demande de travaux"><Wrench size={13} /></span>}
            {card.description && !detail && <span className="kb-badge" title="Cette carte a une description"><AlignLeft size={13} /></span>}
            {nbCom > 0 && <span className="kb-badge" title="Commentaires"><MessageSquare size={13} />{nbCom}</span>}
            {nbPj > 0 && <span className="kb-badge" title="Pièces jointes"><Paperclip size={13} />{nbPj}</span>}
            {total > 0 && <span className={`kb-badge${faits === total ? ' e-fait' : ''}`} title="Éléments de checklist"><CheckSquare size={13} />{faits}/{total}</span>}
          </div>
          {card.assignee && <Membre user={card.assignee} />}
        </div>
      </div>
    </>
  );
}

const TrelloCard = ({ card, index, etiquettes, libelles, onLibelles, onClick, onMenu }) => (
  <Draggable draggableId={card.id} index={index}>
    {(provided, snapshot) => {
      const style = provided.draggableProps.style;
      const penche = snapshot.isDragging && !snapshot.isDropAnimating && style?.transform;
      const carte = (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => onClick(card)}
          onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onClick(card); }}
          onContextMenu={(e) => { e.preventDefault(); onMenu(card, e.currentTarget); }}
          className={`kb-v kb-carte${snapshot.isDragging ? ' glisse' : ''}`}
          // « position: fixed » de la bibliothèque pendant le glissement : ne jamais la remplacer
          style={{ ...style, transform: penche ? `${style.transform} rotate(3deg)` : style?.transform }}
        >
          <Face card={card} etiquettes={etiquettes} libelles={libelles} onLibelles={onLibelles} />
          <button type="button" className="kb-crayon" aria-label="Actions de la carte" onClick={(e) => { e.stopPropagation(); onMenu(card, e.currentTarget); }}>
            <Pencil size={14} />
          </button>
        </div>
      );
      // Sortie du cadre défilant et de ses animations pendant le glissement
      return snapshot.isDragging ? createPortal(carte, document.body) : carte;
    }}
  </Draggable>
);

export default TrelloCard;
