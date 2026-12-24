// frontend/src/pages/rh/rhUi.jsx — éléments communs des pages du module RH
import React from 'react';
import { Link } from 'react-router-dom';
import { carte } from '../../components/commandes/styles';

export const COULEUR_RH = '#0D9488';
export const errMsg = (e) => e?.response?.data?.message || e?.response?.data?.error || 'Erreur serveur.';

/** Conteneur de page : marges latérales et largeur maximale (la zone principale n'en a pas). */
export const pageStyle = { display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1240, width: '100%', margin: '0 auto', padding: '20px clamp(14px, 3vw, 32px) 48px', boxSizing: 'border-box' };

export function Chip({ children, ton }) {
  const c = ton === 'ok' ? 'var(--success, #0F766E)' : ton === 'danger' ? 'var(--danger)' : ton === 'attention' ? 'var(--warning)' : ton === 'rh' ? COULEUR_RH : null;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 999, whiteSpace: 'nowrap',
      border: `1px solid ${c || 'var(--border)'}`, color: c || 'var(--fg-muted)', background: 'var(--surface)' }}>
      {children}
    </span>
  );
}

export function Carte({ titre, droite, children, style }) {
  return (
    <section style={{ ...carte, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, ...style }}>
      {(titre || droite) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {titre && <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, flex: 1, minWidth: 160 }}>{titre}</h2>}
          {droite}
        </div>
      )}
      {children}
    </section>
  );
}

export function FilAriane({ etapes }) {
  return (
    <nav aria-label="Fil d’Ariane" style={{ fontSize: 13, color: 'var(--fg-muted)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {etapes.map((e, i) => (
        <React.Fragment key={e.label}>
          {i > 0 && <span aria-hidden="true">›</span>}
          {e.to ? <Link to={e.to} style={{ color: 'var(--brand)' }}>{e.label}</Link> : <span style={{ color: 'var(--fg)', fontWeight: 600 }}>{e.label}</span>}
        </React.Fragment>
      ))}
    </nav>
  );
}

export const anciennete = (a) => {
  if (!a) return null;
  const p = [];
  if (a.ans) p.push(`${a.ans} an${a.ans > 1 ? 's' : ''}`);
  if (a.mois) p.push(`${a.mois} mois`);
  return p.join(' ') || 'moins d’un mois';
};

export const initiales = (prenom, nom) => `${(prenom || '').trim()[0] || ''}${(nom || '').trim()[0] || ''}`.toUpperCase() || '?';

/** Fenêtre modale simple (formulaire) : Échap ou clic à côté pour fermer. */
export function Fenetre({ titre, onClose, onSubmit, children, pied, largeur = 480 }) {
  React.useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <form role="dialog" aria-modal="true" aria-label={titre} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
        style={{ background: 'var(--surface)', color: 'var(--fg)', borderRadius: 'var(--radius-3)', width: `min(${largeur}px, 100%)`, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 18px', borderBottom: '1px solid var(--border)' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, flex: 1 }}>{titre}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)', padding: 6, fontSize: 18, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>{children}</div>
        <div style={{ display: 'flex', gap: 8, padding: '14px 18px', borderTop: '1px solid var(--border)', justifyContent: 'flex-end', flexWrap: 'wrap' }}>{pied}</div>
      </form>
    </div>
  );
}
