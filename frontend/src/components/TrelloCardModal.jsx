// frontend/src/components/TrelloCardModal.jsx
// Fiche d'une carte du Suivi technique. Tout ce qui s'affiche vient de la carte :
// membres, étiquettes, dates, checklists, pièces jointes, commentaires, historique.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AlignLeft, Archive, CheckSquare, ChevronDown, Clock, ExternalLink, FileText, Flag, Link2, MessageSquare, Paperclip, Plus, Tag, Trash2, User, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { trelloAPI } from '../services/api';
import { timeAgo } from '../utils/dateUtils';
import { estFinie, etatEcheance, dateLimite, etiquettesDe, nomComplet } from '../utils/kanban';
import { useConfirm } from './ConfirmModal';
import { Bulle, Etiquette, Ligne, Membre } from './kanban/Base';
import BulleEtiquettes from './kanban/BulleEtiquettes';
import { PRIORITES } from './kanban/BulleFiltres';
import { estImage, phraseActivite, poids, urlPiece } from './kanban/textes';

const nouvelId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const deux = (n) => String(n).padStart(2, '0');
const jourLocal = (d) => (d ? `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}` : '');
const heureLocale = (d) => (d ? `${deux(d.getHours())}:${deux(d.getMinutes())}` : '17:00');
const quand = (d) => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const Bloc = ({ Icone, titre, actions, children }) => (
  <section className="kb-bloc">
    <header><Icone size={18} /><h3>{titre}</h3>{actions}</header>
    <div className="kb-bloc-corps">{children}</div>
  </section>
);

function BulleDates({ ancre, card, onEnregistrer, onFermer }) {
  const limite = dateLimite(card);
  const [debut, setDebut] = useState(/^\d{4}-\d\d-\d\d$/.test(card.dates?.startDate || '') ? card.dates.startDate : '');
  const [jour, setJour] = useState(jourLocal(limite));
  const [heure, setHeure] = useState(heureLocale(limite));
  const valider = (e) => {
    e.preventDefault();
    if (debut && jour && debut > jour) { toast.error('La date de début est après l’échéance.'); return; }
    onEnregistrer({ dates: { startDate: debut || null }, dueDate: jour ? new Date(`${jour}T${heure || '17:00'}`).toISOString() : null });
  };
  return (
    <Bulle ancre={ancre} titre="Dates" onFermer={onFermer}>
      <form onSubmit={valider}>
        <label className="kb-label" htmlFor="kb-debut">Date de début</label>
        <input id="kb-debut" type="date" className="kb-champ" value={debut} onChange={(e) => setDebut(e.target.value)} />
        <label className="kb-label" htmlFor="kb-limite">Échéance</label>
        <div className="kb-rang" style={{ flexWrap: 'nowrap' }}>
          <input id="kb-limite" type="date" className="kb-champ" value={jour} onChange={(e) => setJour(e.target.value)} />
          <input type="time" aria-label="Heure de l’échéance" className="kb-champ" style={{ width: 110 }} value={heure} onChange={(e) => setHeure(e.target.value)} />
        </div>
        <button className="kb-btn plein large" style={{ marginTop: 14 }}>Enregistrer</button>
        <button type="button" className="kb-btn large" style={{ marginTop: 6 }} onClick={() => onEnregistrer({ dates: {}, dueDate: null })}>Effacer</button>
      </form>
    </Bulle>
  );
}

function BulleChecklist({ ancre, onAjouter, onFermer }) {
  const [titre, setTitre] = useState('Checklist');
  return (
    <Bulle ancre={ancre} titre="Ajouter une checklist" onFermer={onFermer}>
      <form onSubmit={(e) => { e.preventDefault(); onAjouter(titre.trim() || 'Checklist'); }}>
        <label className="kb-label" htmlFor="kb-cl">Titre</label>
        <input id="kb-cl" className="kb-champ" autoFocus maxLength={100} value={titre} onFocus={(e) => e.target.select()} onChange={(e) => setTitre(e.target.value)} />
        <button className="kb-btn plein" style={{ marginTop: 12 }}>Ajouter</button>
      </form>
    </Bulle>
  );
}

function Checklist({ liste, onChange, onSupprimer }) {
  const [ajout, setAjout] = useState(null);
  const [cacher, setCacher] = useState(false);
  const items = liste.items || [];
  const faits = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((faits / items.length) * 100) : 0;
  const ajouter = (e) => {
    e.preventDefault();
    if (!ajout.trim()) return;
    onChange({ ...liste, items: [...items, { id: nouvelId(), text: ajout.trim(), done: false }] });
    setAjout('');
  };
  return (
    <Bloc Icone={CheckSquare} titre={liste.title} actions={<>
      {faits > 0 && <button type="button" className="kb-btn" onClick={() => setCacher(!cacher)}>{cacher ? `Afficher les faits (${faits})` : 'Masquer les faits'}</button>}
      <button type="button" className="kb-btn" onClick={onSupprimer}>Supprimer</button></>}>
      <div className="kb-progres"><span>{pct} %</span><div><i className={pct === 100 ? 'fini' : ''} style={{ width: `${pct}%` }} /></div></div>
      {items.filter((i) => !cacher || !i.done).map((i) => (
        <div key={i.id} className={`kb-item${i.done ? ' fait' : ''}`}>
          <label><input type="checkbox" checked={!!i.done} onChange={() => onChange({ ...liste, items: items.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)) })} /><span>{i.text}</span></label>
          <button type="button" className="kb-ico" aria-label={`Supprimer « ${i.text} »`} onClick={() => onChange({ ...liste, items: items.filter((x) => x.id !== i.id) })}><Trash2 size={14} /></button>
        </div>
      ))}
      {ajout === null ? <button type="button" className="kb-btn" style={{ marginTop: 6 }} onClick={() => setAjout('')}>Ajouter un élément</button> : (
        <form onSubmit={ajouter} style={{ marginTop: 6 }}>
          <input className="kb-champ" autoFocus maxLength={300} placeholder="Ajouter un élément" aria-label="Nouvel élément" value={ajout} onChange={(e) => setAjout(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAjout(null); } }} />
          <div className="kb-rang" style={{ marginTop: 6 }}><button className="kb-btn plein">Ajouter</button><button type="button" className="kb-btn" onClick={() => setAjout(null)}>Annuler</button></div>
        </form>
      )}
    </Bloc>
  );
}

function SaisieCommentaire({ depart = '', onEnregistrer, onAnnuler }) {
  const [texte, setTexte] = useState(depart);
  const [ouvert, setOuvert] = useState(!!onAnnuler);
  const [envoi, setEnvoi] = useState(false);
  const valider = async () => {
    if (!texte.trim() || envoi) return;
    setEnvoi(true);
    if (await onEnregistrer(texte.trim()) && !onAnnuler) { setTexte(''); setOuvert(false); }
    setEnvoi(false);
  };
  return (
    <div className="kb-saisie">
      <textarea className="kb-champ" rows={ouvert ? 3 : 1} autoFocus={!!onAnnuler} placeholder="Écrivez un commentaire…" aria-label="Commentaire" value={texte}
        onFocus={() => setOuvert(true)} onChange={(e) => setTexte(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) valider(); }} />
      {ouvert && <div className="kb-rang">
        <button type="button" className="kb-btn plein" disabled={!texte.trim() || envoi} onClick={valider}>Enregistrer</button>
        <button type="button" className="kb-btn" onClick={() => { setTexte(depart); setOuvert(false); onAnnuler?.(); }}>Annuler</button>
      </div>}
    </div>
  );
}

/**
 * @param card     carte du tableau, rafraîchie en direct
 * @param membres  membres du service (attribuables) ; connus : + ceux qui ont déjà une carte
 */
export default function TrelloCardModal({ card, lists, membres, connus, etiquettes, user, onEtiquettes, onDeplacer, onArchiver, onUpdate, onClose }) {
  const navigate = useNavigate();
  const { confirm, ConfirmModalRenderer } = useConfirm();
  const [c, setC] = useState(card);          // ce qui est affiché (à jour avant la réponse du serveur)
  const [bulle, setBulle] = useState(null);  // { type, ancre }
  const [titre, setTitre] = useState(card.title);
  const [description, setDescription] = useState(null);
  const [edite, setEdite] = useState(null);  // commentaire en cours de modification
  const [historique, setHistorique] = useState(null);
  const [details, setDetails] = useState(false);
  const [depot, setDepot] = useState(false);
  const enAttente = useRef(0);
  const fichier = useRef(null);
  const fond = useRef(null);
  const estDT = !!c.linkedWorkRequestId;

  useEffect(() => { if (!enAttente.current) { setC(card); if (document.activeElement?.id !== 'kb-fiche-titre') setTitre(card.title); } }, [card]);
  useEffect(() => { trelloAPI.historique(card.id).then((r) => setHistorique(r.data.data)).catch(() => setHistorique({ activites: [] })); }, [card.id, card.updatedAt, card.attachments?.length]);

  const fermer = useRef();
  fermer.current = async () => {
    if (description !== null && description !== (c.description || '') && !await confirm({ title: 'Description non enregistrée', message: 'Fermer la carte sans garder vos modifications ?', confirmLabel: 'Fermer sans garder', variant: 'warning' })) return;
    onClose();
  };
  useEffect(() => {
    const echap = (e) => {
      if (e.key !== 'Escape' || document.querySelectorAll('[role="dialog"]').length > 1) return;
      if (e.target.closest?.('input, textarea')) { e.target.blur(); return; }
      fermer.current();
    };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, []);

  const erreur = (e) => toast.error(e.response?.data?.message || 'L’enregistrement a échoué.');
  const enregistrer = async (champs) => {
    const avant = c;
    setC((x) => ({ ...x, ...champs, ...('assignedTo' in champs ? { assignee: membres.find((m) => m.id === champs.assignedTo) || null } : {}) }));
    enAttente.current += 1;
    try { await trelloAPI.updateCard(c.id, champs); return true; } catch (e) { setC(avant); erreur(e); return false; } finally { enAttente.current -= 1; onUpdate(); }
  };
  const appeler = async (appel) => { try { await appel(); onUpdate(); return true; } catch (e) { erreur(e); return false; } };

  const validerTitre = async () => {
    const t = titre.trim();
    if (!t || t === c.title) { setTitre(c.title); return; }
    if (!await enregistrer({ title: t })) setTitre(c.title);
  };
  const basculerEtiquette = (id) => {
    const cle = (l) => (typeof l === 'string' ? l : l?.color);
    const actuelles = c.labels || [];
    enregistrer({ labels: actuelles.some((l) => cle(l) === id) ? actuelles.filter((l) => cle(l) !== id) : [...actuelles, id] });
  };
  const joindre = async (fichiers) => {
    for (const f of fichiers) {
      const fd = new FormData();
      fd.append('file', f);
      await toast.promise(trelloAPI.addAttachment(c.id, fd), { loading: `Envoi de ${f.name}…`, success: 'Fichier joint.', error: (e) => e.response?.data?.message || `${f.name} n’a pas pu être envoyé.` }).catch(() => {});
    }
    onUpdate();
  };
  const supprimerPiece = async (a) => {
    if (await confirm({ title: 'Supprimer la pièce jointe ?', message: `« ${a.fileName} » sera supprimé définitivement.`, confirmLabel: 'Supprimer' })) appeler(() => trelloAPI.deleteAttachment(c.id, a.id));
  };
  const supprimerCommentaire = async (com) => {
    if (await confirm({ title: 'Supprimer le commentaire ?', message: 'La suppression est définitive.', confirmLabel: 'Supprimer' })) appeler(() => trelloAPI.deleteComment(com.id));
  };
  const copierLien = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast.success('Lien copié.'); } catch { toast.error('Copie impossible sur cet appareil.'); }
  };

  const ouvrirBulle = (type) => (e) => setBulle(bulle?.type === type ? null : { type, ancre: e.currentTarget });
  const fermerBulle = () => setBulle(null);
  const ets = etiquettesDe(c, etiquettes);
  const ech = etatEcheance(c);
  const listes = c.checklists || [];
  const pieces = c.attachments || [];
  const priorite = PRIORITES.find(([v]) => v === c.priority)?.[1];
  const nomDe = (id) => (connus.find((m) => m.id === id) ? nomComplet(connus.find((m) => m.id === id)) : 'un membre');
  const debut = /^\d{4}-\d\d-\d\d$/.test(c.dates?.startDate || '') ? new Date(`${c.dates.startDate}T12:00:00`) : null;

  // Commentaires et historique mêlés, du plus récent au plus ancien
  const fil = useMemo(() => {
    const coms = (c.comments || []).map((x) => ({ ...x, com: true }));
    const acts = historique?.activites || [];
    const cree = acts.some((a) => a.actionType === 'card_created') || !historique?.createur ? [] : [{ id: 'creation', actionType: 'card_created', user: historique.createur, createdAt: c.createdAt }];
    return [...coms, ...(details ? [...acts, ...cree] : [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [c.comments, c.createdAt, historique, details]);

  return createPortal(
    <div ref={fond} className="kb-v kb-modal-backdrop" onMouseDown={(e) => { if (e.target === fond.current) fermer.current(); }}
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setDepot(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDepot(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDepot(false); joindre([...e.dataTransfer.files]); }}>
      <div className="kb-modal" role="dialog" aria-modal="true" aria-label={c.title}>
        <header className="kb-modal-tete">
          <label className="kb-choix-liste" title={estDT ? 'La demande avance quand vous changez de liste' : 'Déplacer la carte'}>
            <select value={c.listId} aria-label="Liste de la carte" onChange={(e) => onDeplacer(e.target.value)}>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select><ChevronDown size={14} />
          </label>
          <span style={{ flex: 1 }} />
          <button type="button" className="kb-ico" aria-label="Copier le lien de la carte" title="Copier le lien" onClick={copierLien}><Link2 size={18} /></button>
          {(!estDT || estFinie(c)) && <button type="button" className="kb-ico" aria-label="Archiver la carte" title="Archiver" onClick={onArchiver}><Archive size={18} /></button>}
          <button type="button" className="kb-ico" aria-label="Fermer" onClick={() => fermer.current()}><X size={20} /></button>
        </header>

        <div className="kb-modal-body">
          <div className="kb-modal-main">
            <textarea id="kb-fiche-titre" className="kb-fiche-titre" rows={1} maxLength={255} value={titre} aria-label="Titre de la carte" onChange={(e) => setTitre(e.target.value)} onBlur={validerTitre}
              ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />

            <div className="kb-rang kb-actions">
              <button type="button" className="kb-btn bord" onClick={ouvrirBulle('etiquettes')}><Tag size={15} />Étiquettes</button>
              <button type="button" className="kb-btn bord" onClick={ouvrirBulle('dates')}><Clock size={15} />Dates</button>
              <button type="button" className="kb-btn bord" onClick={ouvrirBulle('checklist')}><CheckSquare size={15} />Checklist</button>
              {!estDT && <button type="button" className="kb-btn bord" onClick={ouvrirBulle('membres')}><User size={15} />Membres</button>}
              <button type="button" className="kb-btn bord" onClick={ouvrirBulle('priorite')}><Flag size={15} />Priorité</button>
              <button type="button" className="kb-btn bord" onClick={() => fichier.current?.click()}><Paperclip size={15} />Pièce jointe</button>
              <input ref={fichier} type="file" multiple hidden onChange={(e) => { joindre([...e.target.files]); e.target.value = ''; }} />
            </div>

            <div className="kb-infos">
              {c.assignee && <div><h4>Membre</h4><span className="kb-rang"><Membre user={c.assignee} taille={32} />{nomComplet(c.assignee)}</span></div>}
              {ets.length > 0 && <div><h4>Étiquettes</h4><span className="kb-rang" style={{ gap: 4 }}>
                {ets.map((e) => <Etiquette key={e.id} etiquette={e} className="moyenne" />)}
                <button type="button" className="kb-ico carre" aria-label="Changer les étiquettes" onClick={ouvrirBulle('etiquettes')}><Plus size={16} /></button></span></div>}
              {c.priority !== 'medium' && <div><h4>Priorité</h4><span className={`kb-badge gros p-${c.priority}`}><Flag size={14} />{priorite}</span></div>}
              {(ech || debut) && <div><h4>{ech ? 'Échéance' : 'Début'}</h4>
                <button type="button" className="kb-btn" onClick={ouvrirBulle('dates')}>
                  {debut && `${debut.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}${ech ? ' – ' : ''}`}{ech && quand(ech.date)}
                  {ech?.texte && <span className={`kb-badge e-${ech.etat}`}>{ech.texte}</span>}
                </button></div>}
            </div>

            {estDT && (
              <div className="kb-lien-dt">
                <FileText size={18} /><span><strong>Demande de travaux</strong><br />La carte avance avec la demande ; le membre est la personne qui la prend.</span>
                <button type="button" className="kb-btn plein" onClick={() => navigate(`/documents/${c.linkedWorkRequestId}`)}>Ouvrir <ExternalLink size={14} /></button>
              </div>
            )}

            <Bloc Icone={AlignLeft} titre="Description" actions={description === null && c.description && <button type="button" className="kb-btn" onClick={() => setDescription(c.description)}>Modifier</button>}>
              {description !== null ? <>
                <textarea className="kb-champ" rows={7} autoFocus value={description} aria-label="Description" onChange={(e) => setDescription(e.target.value)} />
                <div className="kb-rang" style={{ marginTop: 8 }}>
                  <button type="button" className="kb-btn plein" onClick={async () => { if (await enregistrer({ description })) setDescription(null); }}>Enregistrer</button>
                  <button type="button" className="kb-btn" onClick={() => setDescription(null)}>Annuler</button>
                </div>
              </> : c.description ? <p className="kb-description">{c.description}</p>
                : <button type="button" className="kb-zone" onClick={() => setDescription('')}>Ajouter une description plus détaillée…</button>}
            </Bloc>

            {pieces.length > 0 && (
              <Bloc Icone={Paperclip} titre="Pièces jointes" actions={<button type="button" className="kb-btn" onClick={() => fichier.current?.click()}>Ajouter</button>}>
                {pieces.map((a) => (
                  <div key={a.id} className="kb-piece">
                    <a href={urlPiece(a)} target="_blank" rel="noreferrer" className="vignette" aria-label={`Ouvrir ${a.fileName}`}>
                      {estImage(a) ? <img src={urlPiece(a)} alt="" loading="lazy" /> : <span>{(a.fileName.split('.').pop() || '').slice(0, 4)}</span>}
                    </a>
                    <div><a href={urlPiece(a)} target="_blank" rel="noreferrer">{a.fileName}</a><small>Ajouté {timeAgo(a.createdAt)} · {poids(a.fileSize)}</small></div>
                    <button type="button" className="kb-ico" aria-label={`Supprimer ${a.fileName}`} onClick={() => supprimerPiece(a)}><Trash2 size={15} /></button>
                  </div>
                ))}
              </Bloc>
            )}

            {listes.map((cl) => (
              <Checklist key={cl.id} liste={cl} onChange={(n) => enregistrer({ checklists: listes.map((x) => (x.id === cl.id ? n : x)) })}
                onSupprimer={async () => { if (!cl.items?.length || await confirm({ title: `Supprimer « ${cl.title} » ?`, message: 'La checklist et ses éléments sont supprimés définitivement.', confirmLabel: 'Supprimer' })) enregistrer({ checklists: listes.filter((x) => x.id !== cl.id) }); }} />
            ))}
          </div>

          <aside className="kb-modal-side">
            <header><MessageSquare size={18} /><h3>Commentaires et activité</h3>
              <button type="button" className="kb-btn" onClick={() => setDetails(!details)}>{details ? 'Masquer les détails' : 'Afficher les détails'}</button></header>
            <SaisieCommentaire onEnregistrer={(content) => appeler(() => trelloAPI.addComment(c.id, { content }))} />
            {fil.map((x) => (x.com ? (
              <article key={x.id} className="kb-com">
                <Membre user={x.author} taille={32} />
                <div>
                  <p className="qui"><strong>{nomComplet(x.author)}</strong> <time title={quand(x.createdAt)}>{timeAgo(x.createdAt)}{x.isEdited && ' (modifié)'}</time></p>
                  {edite === x.id
                    ? <SaisieCommentaire depart={x.content} onAnnuler={() => setEdite(null)} onEnregistrer={async (content) => { const ok = await appeler(() => trelloAPI.updateComment(x.id, { content })); if (ok) setEdite(null); return ok; }} />
                    : <><p className="texte">{x.content}</p>
                      {x.userId === user.id && <p className="liens"><button type="button" onClick={() => setEdite(x.id)}>Modifier</button> · <button type="button" onClick={() => supprimerCommentaire(x)}>Supprimer</button></p>}</>}
                </div>
              </article>
            ) : (
              <article key={x.id} className="kb-com">
                <Membre user={x.user} taille={32} />
                <div><p className="qui"><strong>{nomComplet(x.user)}</strong> {phraseActivite(x, nomDe)}</p><time title={quand(x.createdAt)}>{timeAgo(x.createdAt)}</time></div>
              </article>
            )))}
            {!fil.length && <p className="kb-vide">Aucun commentaire.</p>}
          </aside>
        </div>
        {depot && <div className="kb-depot">Déposez vos fichiers pour les joindre à la carte</div>}
      </div>

      {bulle?.type === 'etiquettes' && <BulleEtiquettes ancre={bulle.ancre} etiquettes={etiquettes} choisies={ets} onBasculer={basculerEtiquette} onEnregistrer={onEtiquettes} onFermer={fermerBulle} />}
      {bulle?.type === 'dates' && <BulleDates ancre={bulle.ancre} card={c} onFermer={fermerBulle} onEnregistrer={(d) => { fermerBulle(); enregistrer(d); }} />}
      {bulle?.type === 'checklist' && <BulleChecklist ancre={bulle.ancre} onFermer={fermerBulle} onAjouter={(title) => { fermerBulle(); enregistrer({ checklists: [...listes, { id: nouvelId(), title, items: [] }] }); }} />}
      {bulle?.type === 'priorite' && (
        <Bulle ancre={bulle.ancre} titre="Priorité" largeur={240} onFermer={fermerBulle}>
          {PRIORITES.map(([v, l]) => <Ligne key={v} actif={c.priority === v} onClick={() => { fermerBulle(); enregistrer({ priority: v }); }}>{l}</Ligne>)}
        </Bulle>
      )}
      {bulle?.type === 'membres' && (
        <Bulle ancre={bulle.ancre} titre="Membres" onFermer={fermerBulle}>
          {membres.map((m) => (
            <button key={m.id} type="button" className="kb-ligne" aria-pressed={c.assignedTo === m.id} onClick={() => { fermerBulle(); enregistrer({ assignedTo: c.assignedTo === m.id ? null : m.id }); }}>
              <Membre user={m} /><span>{nomComplet(m)}</span>{c.assignedTo === m.id && <X size={14} aria-label="Retirer" />}
            </button>
          ))}
          {!membres.length && <p className="kb-vide">Aucun membre dans ce service.</p>}
        </Bulle>
      )}
      {ConfirmModalRenderer}
    </div>, document.body);
}
