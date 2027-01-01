// frontend/src/components/chat/CarteDT.jsx
// Carte de suivi d'une demande de travaux dans la Discussion (26/12/2026) : état
// en direct (socket « chat:carte_updated »), étapes du circuit, motif de blocage.
// Qui ne peut pas lire la demande voit seulement son type, sa priorité et son état.
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Wrench, Check, Clock, Pause, X, Circle, ExternalLink } from 'lucide-react';
import { getSocket } from '../../services/api';
import chatService from '../../services/chatService';

const COULEURS = {
  validation: 'var(--fg-muted)',
  a_faire: 'var(--brand)',
  en_cours: 'var(--warning)',
  bloque: 'var(--danger)',
  termine: 'var(--success)',
  rejetee: 'var(--danger)',
  expiree: 'var(--fg-muted)',
};
const TYPES = { MG: 'Moyens Généraux', Biomedical: 'Biomédical', Informatique: 'Informatique' };
const PRIORITES = { urgente: '🚨 Urgente', normale: '🔧 Normale', programmable: '📅 Programmable' };
const RESULTATS = { repare: 'Réparé', partiel: 'Réparation partielle', non_reparable: 'Non réparable', sans_panne: 'Aucune panne constatée' };

export function IconeEtape({ statut }) {
  const p = { size: 13, style: { flexShrink: 0 } };
  if (statut === 'approved') return <Check {...p} color="var(--success)" />;
  if (statut === 'pending') return <Clock {...p} color="var(--brand)" />;
  if (statut === 'en_pause') return <Pause {...p} color="var(--danger)" />;
  if (statut === 'rejected') return <X {...p} color="var(--danger)" />;
  return <Circle {...p} color="var(--fg-subtle, var(--fg-muted))" />;
}

export default function CarteDT({ documentId }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [erreur, setErreur] = useState(false);

  const charger = useCallback(() => {
    chatService.getSuiviDT(documentId).then((d) => { setData(d); setErreur(!d); }).catch(() => setErreur(true));
  }, [documentId]);

  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    const onMaj = (p) => { if (p?.documentId === documentId) charger(); };
    socket.on('chat:carte_updated', onMaj);
    return () => socket.off('chat:carte_updated', onMaj);
  }, [documentId, charger]);

  const cadre = {
    width: 'min(340px, 72vw)', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface)',
    padding: 10, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: 'var(--fg)',
  };
  if (erreur) return <div style={cadre}><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Wrench size={14} /> {t('Demande de travaux')}</span><span style={{ color: 'var(--fg-muted)' }}>{t('Suivi indisponible.')}</span></div>;
  if (!data) return <div style={cadre}><span style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--fg-muted)' }}><Wrench size={14} /> {t('Demande de travaux…')}</span></div>;

  const couleur = COULEURS[data.etat] || 'var(--fg-muted)';
  return (
    <div style={cadre}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Wrench size={14} color={couleur} />
        <strong style={{ flex: 1, minWidth: 0 }}>{t('Demande de travaux')}{data.type ? ` · ${t(TYPES[data.type] || data.type)}` : ''}</strong>
        <span style={{ padding: '1px 8px', borderRadius: 999, fontSize: 11.5, fontWeight: 700, color: couleur, border: `1px solid ${couleur}`, whiteSpace: 'nowrap' }}>{t(data.libelleEtat)}</span>
      </div>
      <div style={{ color: data.priorite === 'urgente' ? 'var(--danger)' : 'var(--fg-muted)', fontWeight: data.priorite === 'urgente' ? 700 : 400 }}>
        {t(PRIORITES[data.priorite] || PRIORITES.normale)}{data.service ? ` · ${data.service}` : ''}
      </div>
      {data.accessible ? (
        <>
          {data.motif && <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{data.motif}</div>}
          {data.equipements && <div style={{ color: 'var(--fg-muted)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>🩺 {data.equipements}</div>}
          {data.blocage && <div style={{ color: 'var(--danger)' }}>⏸ {data.blocage}</div>}
          {data.etat === 'termine' && data.resultat && (
            <div style={{ color: 'var(--success)' }}>
              {t(RESULTATS[data.resultat] || data.resultat)}
              {data.confirmation === 'attendue' && <span style={{ color: 'var(--fg-muted)' }}> · {t('confirmation du service attendue')}</span>}
              {data.confirmation === 'refusee' && <span style={{ color: 'var(--danger)' }}> · {t('travaux contestés')}</span>}
              {['confirmee', 'auto'].includes(data.confirmation) && <span> · {t('confirmé par le service')}</span>}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
            {(data.etapes || []).map((e) => (
              <div key={e.step} style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: e.enAttente ? 700 : 400, color: e.statut === 'queued' ? 'var(--fg-muted)' : 'var(--fg)' }}>
                <IconeEtape statut={e.statut} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {e.service ? `${e.service}${e.nom ? ` · ${e.nom}` : ''}` : e.nom}
                </span>
              </div>
            ))}
          </div>
          <Link to={`/documents/${data.documentId}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>
            <ExternalLink size={12} /> {t('Ouvrir la demande')}
          </Link>
        </>
      ) : (
        <div style={{ color: 'var(--fg-muted)' }}>{t('Le détail est réservé aux personnes qui ont accès à la demande.')}</div>
      )}
    </div>
  );
}
