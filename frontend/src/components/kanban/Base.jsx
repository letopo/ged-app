// Éléments partagés du Suivi technique : bulle ancrée à un bouton, pastille d'un
// membre, étiquette, cases à cocher de choix.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, X } from 'lucide-react';
import { COULEURS, initiales, nomComplet, teinte } from '../../utils/kanban';

/** @param {{ ancre: HTMLElement, titre: string, onFermer: () => void, onRetour?: () => void, largeur?: number }} props */
export function Bulle({ ancre, titre, onFermer, onRetour, largeur = 304, children }) {
  const ref = useRef(null);
  const [place, setPlace] = useState(null);
  const fermer = useRef(onFermer);
  fermer.current = onFermer;

  useLayoutEffect(() => {
    const poser = () => {
      const h = ref.current?.offsetHeight || 0;
      const L = Math.min(largeur, window.innerWidth - 16);
      const r = ancre?.isConnected ? ancre.getBoundingClientRect() : { left: window.innerWidth / 2 - L / 2, bottom: 80, top: 80 };
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - 8 - h);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - L - 8));
      setPlace((p) => (p && p.top === top && p.left === left && p.width === L ? p : { top, left, width: L }));
    };
    poser();
    const obs = new ResizeObserver(poser);
    if (ref.current) obs.observe(ref.current);
    window.addEventListener('resize', poser);
    return () => { obs.disconnect(); window.removeEventListener('resize', poser); };
  }, [ancre, largeur]);

  useEffect(() => {
    const dehors = (e) => { if (!ref.current?.contains(e.target) && !ancre?.contains(e.target)) fermer.current(); };
    // Échap ferme la bulle seulement, pas la carte ouverte derrière
    const echap = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fermer.current(); } };
    document.addEventListener('mousedown', dehors);
    window.addEventListener('keydown', echap, true);
    return () => { document.removeEventListener('mousedown', dehors); window.removeEventListener('keydown', echap, true); };
  }, [ancre]);

  return createPortal(
    <div ref={ref} className="kb-v kb-bulle" role="dialog" aria-label={titre}
      style={{ ...(place || { top: 0, left: 0, width: largeur, visibility: 'hidden' }) }}>
      <div className="kb-bulle-tete">
        {onRetour ? <button type="button" className="kb-ico" onClick={onRetour} aria-label="Retour"><ChevronLeft size={16} /></button> : <span style={{ width: 32 }} />}
        <span>{titre}</span>
        <button type="button" className="kb-ico" onClick={onFermer} aria-label="Fermer"><X size={16} /></button>
      </div>
      <div className="kb-bulle-corps">{children}</div>
    </div>, document.body);
}

/** Bouton d'une liste d'actions. */
export const Ligne = ({ Icone, danger, actif, children, ...props }) => (
  <button type="button" className={`kb-ligne${danger ? ' danger' : ''}`} {...props}>
    {Icone && <Icone size={16} />}<span>{children}</span>{actif && <Check size={16} />}
  </button>
);

export const Membre = ({ user, taille = 28 }) => (
  <span className="kb-membre" title={nomComplet(user)} style={{ width: taille, height: taille, fontSize: Math.round(taille * 0.4), background: teinte(user) }}>
    {initiales(user)}
  </span>
);

export const Etiquette = ({ etiquette, className = '', ...props }) => (
  <span className={`kb-etiquette ${className}`} title={etiquette.nom || COULEURS[etiquette.couleur]?.nom} style={{ background: COULEURS[etiquette.couleur]?.fond }} {...props}>
    {etiquette.nom}
  </span>
);

export const Choix = ({ coche, onChange, children }) => (
  <label className="kb-choix"><input type="checkbox" checked={coche} onChange={onChange} />{children}</label>
);
