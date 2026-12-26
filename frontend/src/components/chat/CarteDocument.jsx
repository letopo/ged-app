// frontend/src/components/chat/CarteDocument.jsx
// Carte de suivi d'un document créé depuis la Discussion, hors demande de travaux
// (26/12/2026 : demande de permission). État en direct (socket
// « chat:carte_updated ») : en attente de validation, validée, refusée, expirée ;
// résumé (périodes, jours, type, intérim) et étapes du circuit.
// Qui ne peut pas lire le document voit seulement sa catégorie et son état.
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarDays, ExternalLink } from 'lucide-react';
import { getSocket } from '../../services/api';
import chatService from '../../services/chatService';
import { IconeEtape } from './CarteDT';

const COULEURS = {
  brouillon: 'var(--fg-muted)',
  validation: 'var(--brand)',
  validee: 'var(--success)',
  rejetee: 'var(--danger)',
  expiree: 'var(--fg-muted)',
};
const jjmm = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '');

export default function CarteDocument({ documentId }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [erreur, setErreur] = useState(false);

  const charger = useCallback(() => {
    chatService.getSuiviDocument(documentId).then((d) => { setData(d); setErreur(!d); }).catch(() => setErreur(true));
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
  const entete = (texte, couleur) => (
    <span style={{ display: 'flex', gap: 6, alignItems: 'center', color: couleur }}><CalendarDays size={14} /> {texte}</span>
  );
  if (erreur) return <div style={cadre}>{entete(t('Document'))}<span style={{ color: 'var(--fg-muted)' }}>{t('Suivi indisponible.')}</span></div>;
  if (!data) return <div style={cadre}>{entete(t('Chargement…'), 'var(--fg-muted)')}</div>;

  const couleur = COULEURS[data.etat] || 'var(--fg-muted)';
  const r = data.resume || {};
  const periodes = (r.periodes || []).map((p) => (p.du === p.au ? jjmm(p.du) : `${t('du')} ${jjmm(p.du)} ${t('au')} ${jjmm(p.au)}`)).join(', ');
  return (
    <div style={cadre}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <CalendarDays size={14} color={couleur} />
        <strong style={{ flex: 1, minWidth: 0 }}>{t(data.categorie)}</strong>
        <span style={{ padding: '1px 8px', borderRadius: 999, fontSize: 11.5, fontWeight: 700, color: couleur, border: `1px solid ${couleur}`, whiteSpace: 'nowrap' }}>{t(data.libelleEtat)}</span>
      </div>
      {data.accessible ? (
        <>
          {(r.demandeur || r.service) && (
            <div style={{ color: 'var(--fg-muted)' }}>{[r.demandeur, r.service].filter(Boolean).join(' · ')}</div>
          )}
          {(periodes || r.jours) && (
            <div>
              {periodes}
              {r.jours ? <strong>{periodes ? ' · ' : ''}{t('{{count}} j. ouvrable(s)', { count: r.jours })}</strong> : null}
            </div>
          )}
          {r.type && <div>{t(r.type)}{r.evenement ? ` — ${t(r.evenement)}` : ''}</div>}
          {r.interim && <div style={{ color: 'var(--fg-muted)' }}>{t('Intérim')} : {r.interim}</div>}
          {(data.etapes || []).length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
              {data.etapes.map((e) => (
                <div key={e.step} style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: e.enAttente ? 700 : 400, color: e.statut === 'queued' ? 'var(--fg-muted)' : 'var(--fg)' }}>
                  <IconeEtape statut={e.statut} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {e.service ? `${e.service}${e.nom ? ` · ${e.nom}` : ''}` : e.nom}
                  </span>
                </div>
              ))}
            </div>
          )}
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
