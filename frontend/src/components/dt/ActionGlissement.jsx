// frontend/src/components/dt/ActionGlissement.jsx
// Suivi technique : la carte d'une demande de travaux a été glissée dans une autre
// colonne. On confirme, puis on fait l'action correspondante sur la demande ; la
// carte change de colonne quand la demande a vraiment avancé.
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { workflowAPI } from '../../services/api';
import FormulaireBlocage from './FormulaireBlocage';

const TEXTES = {
  prendre:   { titre: 'Prendre cette demande ?', texte: 'Elle passe « En cours » à votre nom. Vos collègues du service le voient.', bouton: 'Je la prends' },
  reprendre: { titre: 'Reprendre cette demande ?', texte: 'Le blocage est levé : elle repasse « En cours » à votre nom.', bouton: 'Reprendre' },
  terminer:  { titre: 'Travail terminé ?', texte: 'Pour terminer la demande, remplissez le rapport d’intervention et validez votre étape.', bouton: 'Remplir le rapport' },
  bloquer:   { titre: 'Mettre la demande en attente' },
};

/** @param {{ action: { type, taskId, serviceId }, titre: string, user, onFermer, onFini }} props */
export default function ActionGlissement({ action, titre, user, onFermer, onFini }) {
  const navigate = useNavigate();
  const [envoi, setEnvoi] = useState(false);
  const tx = TEXTES[action.type];

  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape' && !envoi) onFermer(); };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [envoi, onFermer]);

  const confirmer = async () => {
    if (action.type === 'terminer') { navigate(`/my-tasks?tache=${action.taskId}`); return; }
    setEnvoi(true);
    try {
      const { data } = await (action.type === 'prendre' ? workflowAPI.prendreTache : workflowAPI.reprendreTache)(action.taskId);
      toast.success(data?.message || 'C’est fait.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'L’action n’a pas pu être faite.');
    }
    onFini();
  };

  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget && !envoi) onFermer(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(15,27,45,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label={tx.titre} className="ged-card" style={{ width: '100%', maxWidth: 440, maxHeight: '90vh', overflowY: 'auto', padding: 18, background: 'var(--surface)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ flex: 1, fontSize: 16, fontWeight: 700, color: 'var(--fg)' }}>{tx.titre}</div>
          <button type="button" aria-label="Fermer" onClick={onFermer} disabled={envoi} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)', display: 'flex', padding: 2 }}><X size={16} /></button>
        </div>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)', margin: '4px 0 12px' }}>{titre}</div>
        {action.type === 'bloquer' ? (
          <FormulaireBlocage taskId={action.taskId} serviceId={action.serviceId} user={user} onAnnuler={onFermer} onFini={onFini} />
        ) : (
          <>
            <p style={{ fontSize: 13.5, color: 'var(--fg)', margin: '0 0 16px' }}>{tx.texte}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={onFermer} disabled={envoi} style={{ height: 34, padding: '0 14px', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'transparent', color: 'var(--fg)', fontSize: 13, cursor: 'pointer' }}>Annuler</button>
              <button type="button" autoFocus onClick={confirmer} disabled={envoi} style={{ height: 34, padding: '0 14px', borderRadius: 'var(--radius-2)', border: 'none', background: 'var(--brand)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {envoi ? <Loader size={14} className="animate-spin" /> : tx.bouton}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
