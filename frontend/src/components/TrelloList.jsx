// frontend/src/components/TrelloList.jsx
// Une liste (colonne) du Suivi technique.
import React, { useEffect, useRef, useState } from 'react';
import { Droppable } from '@hello-pangea/dnd';
import { Archive, ArrowLeft, ArrowRight, ArrowUpDown, ChevronsLeftRight, ChevronsRightLeft, MoreHorizontal, Pencil, Plus, X } from 'lucide-react';
import TrelloCard from './TrelloCard';
import { Bulle, Ligne } from './kanban/Base';

const TRIS = [
  ['recentes', 'Les plus récentes d’abord'], ['anciennes', 'Les plus anciennes d’abord'],
  ['echeance', 'Par échéance'], ['priorite', 'Par priorité'], ['titre', 'Par ordre alphabétique'],
];

function NouvelleCarte({ onAjouter, onFermer }) {
  const [titre, setTitre] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const ajouter = async () => {
    if (!titre.trim() || envoi) return;
    setEnvoi(true);
    if (await onAjouter(titre.trim())) setTitre('');
    setEnvoi(false);
    ref.current?.focus();
  };
  return (
    <div className="kb-ajout">
      <textarea ref={ref} rows={2} maxLength={255} value={titre} aria-label="Titre de la carte" placeholder="Saisissez un titre…"
        onChange={(e) => setTitre(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ajouter(); }
          if (e.key === 'Escape') { e.stopPropagation(); onFermer(); }
        }} />
      <div className="kb-rang">
        <button type="button" className="kb-btn plein" disabled={envoi} onClick={ajouter}>Ajouter une carte</button>
        <button type="button" className="kb-ico" aria-label="Annuler" onClick={onFermer}><X size={18} /></button>
      </div>
    </div>
  );
}

export default function TrelloList({ list, total, reduite, onReduire, premiere, derniere, fixe, carteProps, onAjouter, onAction }) {
  const [ajout, setAjout] = useState(false);
  const [menu, setMenu] = useState(null); // { ancre, vue }
  const [renomme, setRenomme] = useState(null);
  const cards = list.cards;
  const compte = cards.length === total ? total : `${cards.length} / ${total}`;
  const agir = (action, valeur) => { setMenu(null); onAction(list, action, valeur); };
  const finRenommer = () => {
    const nom = renomme?.trim();
    setRenomme(null);
    if (nom && nom !== list.name) onAction(list, 'renommer', nom);
  };

  if (reduite) {
    return (
      <button type="button" className="kb-list kb-reduite" onClick={onReduire} title="Agrandir la liste">
        <ChevronsLeftRight size={16} /><span className="nom">{list.name}</span><span>{compte}</span>
      </button>
    );
  }
  return (
    <section className="kb-list" aria-label={list.name}>
      <header className="kb-liste-tete">
        {renomme !== null ? (
          <input className="kb-champ" autoFocus maxLength={60} value={renomme} aria-label="Nom de la liste" onChange={(e) => setRenomme(e.target.value)} onBlur={finRenommer}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setRenomme(null); } }} />
        ) : <h2 onDoubleClick={() => { if (!fixe) setRenomme(list.name); }}>{list.name}</h2>}
        <span className="kb-compte" title="Nombre de cartes">{compte}</span>
        <button type="button" className="kb-ico" onClick={onReduire} aria-label="Réduire la liste" title="Réduire la liste"><ChevronsRightLeft size={15} /></button>
        <button type="button" className="kb-ico" aria-label="Actions de la liste" onClick={(e) => setMenu(menu ? null : { ancre: e.currentTarget, vue: 'menu' })}><MoreHorizontal size={16} /></button>
      </header>

      <Droppable droppableId={list.id}>
        {(provided, snapshot) => (
          <div {...provided.droppableProps} ref={provided.innerRef} className={`kb-cartes${snapshot.isDraggingOver ? ' survol' : ''}`}>
            {cards.map((card, index) => <TrelloCard key={card.id} card={card} index={index} {...carteProps} />)}
            {provided.placeholder}
            {ajout && <NouvelleCarte onAjouter={(t) => onAjouter(list.id, t)} onFermer={() => setAjout(false)} />}
          </div>
        )}
      </Droppable>
      {!ajout && <button type="button" className="kb-ajouter" onClick={() => setAjout(true)}><Plus size={16} /> Ajouter une carte</button>}

      {menu?.vue === 'menu' && (
        <Bulle ancre={menu.ancre} titre="Actions de la liste" onFermer={() => setMenu(null)}>
          <Ligne Icone={Plus} onClick={() => { setMenu(null); setAjout(true); }}>Ajouter une carte</Ligne>
          <Ligne Icone={ArrowUpDown} onClick={() => setMenu({ ...menu, vue: 'tri' })}>Trier les cartes…</Ligne>
          {!premiere && <Ligne Icone={ArrowLeft} onClick={() => agir('gauche')}>Déplacer la liste à gauche</Ligne>}
          {!derniere && <Ligne Icone={ArrowRight} onClick={() => agir('droite')}>Déplacer la liste à droite</Ligne>}
          {!fixe && <Ligne Icone={Pencil} onClick={() => { setMenu(null); setRenomme(list.name); }}>Renommer la liste</Ligne>}
          <hr />
          <Ligne Icone={Archive} onClick={() => agir('archiverCartes')}>Archiver les cartes de la liste</Ligne>
          {!fixe && <Ligne Icone={Archive} danger onClick={() => agir('archiver')}>Archiver la liste</Ligne>}
        </Bulle>
      )}
      {menu?.vue === 'tri' && (
        <Bulle ancre={menu.ancre} titre="Trier la liste" onRetour={() => setMenu({ ...menu, vue: 'menu' })} onFermer={() => setMenu(null)}>
          {TRIS.map(([cle, nom]) => <Ligne key={cle} onClick={() => agir('trier', cle)}>{nom}</Ligne>)}
        </Bulle>
      )}
    </section>
  );
}
