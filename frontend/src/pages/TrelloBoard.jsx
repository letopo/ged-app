// frontend/src/pages/TrelloBoard.jsx
// Suivi technique : un tableau par service (listes, cartes, filtres, menu).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DragDropContext } from '@hello-pangea/dnd';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Archive, BarChart3, CreditCard, FileText, Filter, HeartPulse, LayoutGrid, Lock, Monitor, MoreHorizontal,
  MoveRight, Plus, UserMinus, UserPlus, Wrench, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { trelloAPI, getSocket } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import TrelloList from '../components/TrelloList';
import TrelloCardModal from '../components/TrelloCardModal';
import { useConfirm } from '../components/ConfirmModal';
import ActionGlissement from '../components/dt/ActionGlissement';
import TableauDeBordDT from '../components/dt/TableauDeBordDT';
import { Bulle, Ligne, Membre } from '../components/kanban/Base';
import BulleFiltres from '../components/kanban/BulleFiltres';
import MenuTableau from '../components/kanban/MenuTableau';
import { FONDS, SANS_FILTRE, correspond, deplacerCarte, estFinie, nbFiltres, nomComplet } from '../utils/kanban';
import '../styles/kanban.css';

const SERVICES = [
  { id: 'MG',          label: 'Moyens Généraux', icon: Wrench },
  { id: 'Biomedical',  label: 'Biomédical',       icon: HeartPulse },
  { id: 'Informatique',label: 'Informatique',      icon: Monitor },
];

// Préférences d'affichage propres à cet appareil
const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } };
const garder = (cle, v) => { try { localStorage.setItem(cle, JSON.stringify(v)); } catch { /* stockage plein ou refusé */ } };

const TrelloBoard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { serviceType = 'MG' } = useParams();

  const hasAccess = () => {
    if (!user) return false;
    const allowedEmails = [
      'hsjm.directeurdusoutien@gmail.com', 'hsjm.pharma@gmail.com',
      'hopitalcameroun@ordredemaltefrance.org', 'aureleyankeu@gmail.com',
      'hsjm.moyengeneraux@gmail.com', 'hsjm.celluleinformatique2@gmail.com',
      'hsjm.cellulebiomedicale@gmail.com',
    ];
    if (allowedEmails.includes(user.email)) return true;
    const userService = user.Service?.name || user.service || '';
    return ['MG', 'Moyens Généraux', 'Informatique', 'Biomédical', 'Biomedical']
      .some(s => userService.includes(s));
  };

  if (!hasAccess()) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', background: 'var(--surface-2)',
      }}>
        <div className="ged-card" style={{ padding: '32px 28px', textAlign: 'center', maxWidth: 360 }}>
          <div style={{
            width: 52, height: 52, borderRadius: '50%',
            background: 'var(--danger-soft)', margin: '0 auto 16px',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Lock size={22} color="var(--danger)" />
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--fg)', marginBottom: 8 }}>Accès Restreint</div>
          <div style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 20 }}>
            Vous n'avez pas les droits pour accéder à ce tableau.
          </div>
          <button
            onClick={() => navigate('/dashboard')}
            style={{
              width: '100%', height: 36, borderRadius: 'var(--radius-2)',
              border: 'none', background: 'var(--brand)', color: '#fff',
              fontSize: 13, fontWeight: 500, cursor: 'pointer',
            }}
          >
            Retour au tableau de bord
          </button>
        </div>
      </div>
    );
  }

  // Un tableau neuf par service : filtres, menus et carte ouverte ne passent pas de l'un à l'autre
  return <Tableau key={serviceType} serviceType={serviceType} user={user} />;
};

function Tableau({ serviceType, user }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { confirm, ConfirmModalRenderer } = useConfirm();
  const [vue, setVue] = useState('tableau'); // 'tableau' | 'stats'
  const [boardData, setBoardData] = useState(null);
  const [error, setError] = useState(null);
  const [membres, setMembres] = useState([]);
  const [filtre, setFiltre] = useState(SANS_FILTRE);
  const [ancreFiltre, setAncreFiltre] = useState(null);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const [menuCarte, setMenuCarte] = useState(null); // { id, ancre, vue }
  const [libelles, setLibelles] = useState(() => lire('kb-libelles', true));
  const [reduites, setReduites] = useState(() => lire('kb-reduites', []));
  const [nouvelleListe, setNouvelleListe] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [actionDT, setActionDT] = useState(null); // demande glissée vers une autre colonne : à confirmer
  const boutonFiltre = useRef(null);
  // Pas de rechargement pendant un glissement ou son enregistrement : la carte sauterait
  const enGlisse = useRef(false);
  const envoisEnCours = useRef(0);
  const aRecharger = useRef(false);

  const fetchBoard = useCallback(async (isBackground = false) => {
    try {
      const response = await trelloAPI.getBoard(serviceType);
      // Arrivé pendant un glissement : affiché à la fin
      if (isBackground && (enGlisse.current || envoisEnCours.current)) { aRecharger.current = true; return; }
      setBoardData(response.data.data);
    } catch { if (!isBackground) setError('Impossible de charger le tableau.'); }
  }, [serviceType]);

  useEffect(() => {
    fetchBoard();
    trelloAPI.getAssignees(serviceType).then((r) => setMembres(r.data.data || [])).catch(() => {});
    const socket = getSocket();
    if (!socket) return undefined;
    // Plusieurs signaux arrivent souvent ensemble : un seul rechargement
    let attente = null;
    const refresh = () => {
      if (enGlisse.current || envoisEnCours.current) { aRecharger.current = true; return; }
      clearTimeout(attente);
      attente = setTimeout(() => fetchBoard(true), 250);
    };
    const signaux = ['trello_card_moved', 'trello_card_created', 'trello_card_updated', 'trello_comment_added', 'trello_attachment_added', 'trello_refresh_needed'];
    signaux.forEach((s) => socket.on(s, refresh));
    return () => { clearTimeout(attente); signaux.forEach((s) => socket.off(s, refresh)); };
  }, [serviceType, fetchBoard]);

  const etiquettes = boardData?.etiquettes || [];
  const lists = useMemo(() => (boardData?.lists || []).map((l) => ({ ...l, cards: l.cards || [] })), [boardData]);
  const actifs = nbFiltres(filtre);
  const visibles = useMemo(() => (actifs ? lists.map((l) => ({ ...l, cards: l.cards.filter((c) => correspond(c, filtre, etiquettes)) })) : lists), [lists, filtre, actifs, etiquettes]);
  const trouver = (id) => {
    for (const l of lists) { const c = id && l.cards.find((x) => x.id === id); if (c) return { ...c, listName: l.name }; }
    return null;
  };

  // La carte ouverte est dans l'adresse : le lien peut être envoyé à un collègue
  const carteOuverte = trouver(params.get('carte'));
  const ouvrir = (id) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('carte', id); else n.delete('carte'); return n; }, { replace: true });

  const basculerMembre = (id) => setFiltre((f) => ({ ...f, membres: f.membres.includes(id) ? f.membres.filter((x) => x !== id) : [...f.membres, id] }));
  useEffect(() => {
    if (vue !== 'tableau') return undefined;
    const touche = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || enGlisse.current) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]') || document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); setAncreFiltre(boutonFiltre.current); }
      if (k === 'q') basculerMembre(user.id);
      if (k === 'x') setFiltre(SANS_FILTRE);
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [vue, user.id]);

  /** Appel au serveur avec message d'erreur ; true si c'est fait. */
  const faire = async (appel, succes) => {
    try {
      const r = await appel();
      if (succes) toast.success(typeof succes === 'function' ? succes(r.data) : succes);
      fetchBoard(true);
      return true;
    } catch (e) { toast.error(e.response?.data?.message || 'L’enregistrement a échoué.'); return false; }
  };

  const envoyerDeplacement = async (cardId, newListId, { lists: apres, avantId }) => {
    const avant = boardData;
    setBoardData({ ...boardData, lists: apres });
    envoisEnCours.current += 1;
    try {
      await trelloAPI.moveCard(cardId, { newListId, avantId });
    } catch (err) {
      setBoardData(avant);
      const { message, code, documentId, action } = err.response?.data || {};
      if (action) setActionDT({ action, titre: trouver(cardId)?.title });
      else if (code === 'DT_SUIT_CIRCUIT') {
        toast((x) => (
          <span style={{ fontSize: 13 }}>
            {message}{' '}
            <button type="button" onClick={() => { toast.dismiss(x.id); navigate(`/documents/${documentId}`); }}
              style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand)', fontWeight: 600, cursor: 'pointer' }}>
              Ouvrir la demande
            </button>
          </span>
        ), { duration: 8000 });
      } else toast.error(message || 'La carte n’a pas pu être déplacée.');
      aRecharger.current = true;
    } finally {
      envoisEnCours.current -= 1;
      if (!enGlisse.current && !envoisEnCours.current && aRecharger.current) { aRecharger.current = false; fetchBoard(true); }
    }
  };

  const onDragEnd = (result) => {
    enGlisse.current = false;
    const { destination, source, draggableId } = result;
    const immobile = !destination || (destination.droppableId === source.droppableId && destination.index === source.index);
    const deplacement = immobile ? null : deplacerCarte(lists, visibles, result);
    if (deplacement) { envoyerDeplacement(draggableId, destination.droppableId, deplacement); return; }
    // Une mise à jour est arrivée pendant le glissement : on l'affiche maintenant
    if (aRecharger.current) { aRecharger.current = false; fetchBoard(true); }
  };

  /** Depuis le menu ou la fiche (pratique au téléphone) : en haut de la liste choisie. */
  const deplacerVers = (card, listId) => {
    const d = deplacerCarte(lists, lists, { draggableId: card.id, source: { droppableId: card.listId }, destination: { droppableId: listId, index: 0 } });
    if (d && listId !== card.listId) envoyerDeplacement(card.id, listId, d);
  };

  const archiverCarte = async (card) => {
    if (!await faire(() => trelloAPI.updateCard(card.id, { isArchived: true }))) return;
    ouvrir(null);
    toast((x) => (
      <span style={{ fontSize: 13 }}>Carte archivée.{' '}
        <button type="button" onClick={() => { toast.dismiss(x.id); faire(() => trelloAPI.updateCard(card.id, { isArchived: false })); }}
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand)', fontWeight: 600, cursor: 'pointer' }}>Annuler</button>
      </span>
    ), { duration: 6000 });
  };

  const actionListe = async (list, action, valeur) => {
    const i = lists.findIndex((l) => l.id === list.id);
    if (action === 'renommer') return faire(() => trelloAPI.modifierListe(list.id, { name: valeur }));
    if (action === 'gauche') return faire(() => trelloAPI.modifierListe(list.id, { index: i - 1 }));
    if (action === 'droite') return faire(() => trelloAPI.modifierListe(list.id, { index: i + 1 }));
    if (action === 'trier') return faire(() => trelloAPI.trierListe(list.id, valeur));
    if (action === 'archiver') {
      if (!await confirm({ title: `Archiver « ${list.name} » ?`, message: 'La liste et ses cartes quittent le tableau. Vous pourrez la restaurer depuis Menu › Éléments archivés.', confirmLabel: 'Archiver', variant: 'warning' })) return false;
      return faire(() => trelloAPI.modifierListe(list.id, { isArchived: true }), 'Liste archivée.');
    }
    const enCours = lists[i].cards.filter((c) => c.linkedWorkRequestId && !estFinie(c)).length;
    if (!await confirm({
      title: 'Archiver les cartes de cette liste ?', confirmLabel: 'Archiver', variant: 'warning',
      message: `Toutes les cartes de « ${list.name} » quittent le tableau, même celles que vos filtres cachent.${enCours ? ` Les demandes de travaux non terminées (${enCours}) restent en place.` : ''} Vous pourrez les restaurer depuis Menu › Éléments archivés.`,
    })) return false;
    return faire(() => trelloAPI.archiverCartes(list.id), ({ data }) => `${data.archivees} carte${data.archivees > 1 ? 's' : ''} archivée${data.archivees > 1 ? 's' : ''}.${data.gardees ? ` ${data.gardees} demande${data.gardees > 1 ? 's' : ''} non terminée${data.gardees > 1 ? 's' : ''} gardée${data.gardees > 1 ? 's' : ''}.` : ''}`);
  };

  const importer = async () => {
    if (!await confirm({ title: 'Importer les anciennes demandes ?', message: 'Les demandes de travaux qui n’ont pas encore de carte sont ajoutées dans « À faire ».', confirmLabel: 'Importer', variant: 'info' })) return;
    setSyncing(true);
    await faire(() => trelloAPI.syncLegacyDocs(), (d) => d.message);
    setSyncing(false);
  };

  const reduire = (id) => setReduites((r) => { const n = r.includes(id) ? r.filter((x) => x !== id) : [...r, id]; garder('kb-reduites', n); return n; });
  const changerLibelles = useCallback(() => setLibelles((v) => { garder('kb-libelles', !v); return !v; }), []);

  const fond = FONDS[boardData?.fond] || 'var(--surface-3)';
  const carteMenu = menuCarte && trouver(menuCarte.id);
  const moi = membres.find((m) => m.id === user.id);
  // Membres du service, puis ceux qui ont une carte sans en faire partie
  const tousMembres = [...membres];
  for (const c of lists.flatMap((l) => l.cards)) if (c.assignee && !tousMembres.some((m) => m.id === c.assignee.id)) tousMembres.push(c.assignee);

  return (
    <div className="kb-page kb-v" style={{ background: vue === 'stats' ? 'var(--surface-2)' : fond }}>
      <div className="kb-header" style={vue === 'stats' ? { background: fond } : undefined}>
        <nav className="kb-tabs" aria-label="Tableaux">
          {SERVICES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-current={serviceType === id ? 'page' : undefined} onClick={() => navigate(`/kanban/${id}`)}><Icon size={15} />{label}</button>
          ))}
        </nav>
        <div className="kb-outils">
          {vue === 'tableau' && <>
            <div className="kb-membres">
              {tousMembres.slice(0, 6).map((m) => (
                <button key={m.id} type="button" aria-pressed={filtre.membres.includes(m.id)} aria-label={`Cartes de ${nomComplet(m)}`} onClick={() => basculerMembre(m.id)}><Membre user={m} taille={30} /></button>
              ))}
              {tousMembres.length > 6 && <button type="button" className="plus" onClick={() => setAncreFiltre(boutonFiltre.current)} aria-label="Autres membres">+{tousMembres.length - 6}</button>}
            </div>
            <span className={`kb-groupe${actifs ? ' actif' : ''}`}>
              <button type="button" ref={boutonFiltre} className="kb-verre" onClick={() => setAncreFiltre(ancreFiltre ? null : boutonFiltre.current)}><Filter size={15} />Filtres{actifs > 0 && <b>{actifs}</b>}</button>
              {actifs > 0 && <button type="button" className="kb-verre" aria-label="Effacer les filtres" onClick={() => setFiltre(SANS_FILTRE)}><X size={15} /></button>}
            </span>
          </>}
          <button type="button" className="kb-verre" onClick={() => { setVue(vue === 'stats' ? 'tableau' : 'stats'); setMenuOuvert(false); }}>
            {vue === 'stats' ? <LayoutGrid size={15} /> : <BarChart3 size={15} />}<span className="kb-mot">{vue === 'stats' ? 'Tableau' : 'Statistiques'}</span>
          </button>
          {vue === 'tableau' && <button type="button" className="kb-verre" aria-label="Menu du tableau" aria-expanded={menuOuvert} onClick={() => setMenuOuvert(!menuOuvert)}><MoreHorizontal size={17} /></button>}
        </div>
      </div>

      {/* Le menu s'ouvre sous la barre : ses boutons restent accessibles */}
      <div className="kb-corps">
      {vue === 'stats' && <div style={{ flex: 1, overflowY: 'auto' }}><TableauDeBordDT serviceType={serviceType} /></div>}

      {vue === 'tableau' && (error ? <p className="kb-erreur"><AlertTriangle size={18} /> {error}</p> : (
        <DragDropContext onDragStart={() => { enGlisse.current = true; }} onDragEnd={onDragEnd}>
          <div className="kb-board">
            {!boardData && [0, 1, 2, 3].map((i) => <div key={i} className="kb-list kb-attente" style={{ height: 320 - i * 50 }} />)}
            {visibles.map((list, i) => (
              <TrelloList key={list.id} list={list} total={lists[i].cards.length} fixe={list.fixe}
                premiere={i === 0} derniere={i === visibles.length - 1}
                reduite={reduites.includes(list.id)} onReduire={() => reduire(list.id)}
                onAjouter={(listId, title) => faire(() => trelloAPI.createCard({ listId, title, priority: 'medium', description: '' }))}
                onAction={actionListe}
                carteProps={{ etiquettes, libelles, onLibelles: changerLibelles, onClick: (c) => ouvrir(c.id), onMenu: (c, ancre) => setMenuCarte({ id: c.id, ancre, vue: 'menu' }) }} />
            ))}
            {boardData && (nouvelleListe === null
              ? <button type="button" className="kb-verre kb-nouvelle" onClick={() => setNouvelleListe('')}><Plus size={16} />Ajouter une autre liste</button>
              : (
                <form className="kb-list kb-form-liste" onSubmit={async (e) => { e.preventDefault(); if (nouvelleListe.trim() && await faire(() => trelloAPI.creerListe(serviceType, nouvelleListe.trim()))) setNouvelleListe(null); }}>
                  <input className="kb-champ" autoFocus maxLength={60} placeholder="Nom de la liste…" aria-label="Nom de la liste" value={nouvelleListe} onChange={(e) => setNouvelleListe(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNouvelleListe(null); }} />
                  <div className="kb-rang"><button className="kb-btn plein">Ajouter la liste</button><button type="button" className="kb-ico" aria-label="Annuler" onClick={() => setNouvelleListe(null)}><X size={18} /></button></div>
                </form>
              ))}
          </div>
        </DragDropContext>
      ))}

      {menuOuvert && boardData && (
        <MenuTableau serviceType={serviceType} fond={boardData.fond} etiquettes={etiquettes}
          onRegler={(data) => faire(() => trelloAPI.reglerTableau(serviceType, data))}
          onImporter={['admin', 'superadmin', 'director', 'validator'].includes(user?.role) ? importer : null} importEnCours={syncing}
          onChange={() => fetchBoard(true)} onFermer={() => setMenuOuvert(false)} />
      )}
      </div>
      {ancreFiltre && <BulleFiltres ancre={ancreFiltre} filtre={filtre} onChange={setFiltre} membres={tousMembres} etiquettes={etiquettes} moi={user} onFermer={() => setAncreFiltre(null)} />}

      {carteMenu && menuCarte.vue === 'menu' && (
        <Bulle ancre={menuCarte.ancre} titre="Actions de la carte" largeur={280} onFermer={() => setMenuCarte(null)}>
          <Ligne Icone={CreditCard} onClick={() => { setMenuCarte(null); ouvrir(carteMenu.id); }}>Ouvrir la carte</Ligne>
          {carteMenu.linkedWorkRequestId && <Ligne Icone={FileText} onClick={() => navigate(`/documents/${carteMenu.linkedWorkRequestId}`)}>Ouvrir la demande de travaux</Ligne>}
          <Ligne Icone={MoveRight} onClick={() => setMenuCarte({ ...menuCarte, vue: 'deplacer' })}>Déplacer vers…</Ligne>
          {!carteMenu.linkedWorkRequestId && moi && (carteMenu.assignedTo === user.id
            ? <Ligne Icone={UserMinus} onClick={() => { setMenuCarte(null); faire(() => trelloAPI.updateCard(carteMenu.id, { assignedTo: null })); }}>Me retirer de la carte</Ligne>
            : <Ligne Icone={UserPlus} onClick={() => { setMenuCarte(null); faire(() => trelloAPI.updateCard(carteMenu.id, { assignedTo: user.id })); }}>Me l’attribuer</Ligne>)}
          {(!carteMenu.linkedWorkRequestId || estFinie(carteMenu)) && <Ligne Icone={Archive} onClick={() => { setMenuCarte(null); archiverCarte(carteMenu); }}>Archiver</Ligne>}
        </Bulle>
      )}
      {carteMenu && menuCarte.vue === 'deplacer' && (
        <Bulle ancre={menuCarte.ancre} titre="Déplacer vers" largeur={280} onRetour={() => setMenuCarte({ ...menuCarte, vue: 'menu' })} onFermer={() => setMenuCarte(null)}>
          {lists.map((l) => <Ligne key={l.id} disabled={l.id === carteMenu.listId} actif={l.id === carteMenu.listId} onClick={() => { setMenuCarte(null); deplacerVers(carteMenu, l.id); }}>{l.name}</Ligne>)}
        </Bulle>
      )}

      {carteOuverte && (
        <TrelloCardModal key={carteOuverte.id} card={carteOuverte} lists={lists} membres={membres} connus={tousMembres} etiquettes={etiquettes} user={user}
          onEtiquettes={(liste) => faire(() => trelloAPI.reglerTableau(serviceType, { etiquettes: liste }))}
          onDeplacer={(listId) => deplacerVers(carteOuverte, listId)} onArchiver={() => archiverCarte(carteOuverte)}
          onUpdate={() => fetchBoard(true)} onClose={() => ouvrir(null)} />
      )}
      {actionDT && (
        <ActionGlissement {...actionDT} user={user} onFermer={() => setActionDT(null)}
          onFini={() => { setActionDT(null); setTimeout(() => fetchBoard(true), 700); /* la carte est replacée juste après la réponse */ }} />
      )}
      {ConfirmModalRenderer}
    </div>
  );
}

export default TrelloBoard;
