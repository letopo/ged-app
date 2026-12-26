// frontend/src/components/chat/CarteDocument.jsx
// Carte de suivi d'un document créé depuis la Discussion, hors demande de travaux
// (26/12/2026 : demande de permission, ordre de mission). État en direct (socket
// « chat:carte_updated ») : en attente de validation, validée, refusée, expirée ;
// résumé (permission : périodes, jours, type, intérim ; ordre de mission : n°,
// type, objet, missionnaires, conducteur, dates, véhicule, frais) et étapes.
// Qui ne peut pas lire le document voit seulement sa catégorie et son état.
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarDays, Car, ExternalLink } from 'lucide-react';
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
const ICONES = { 'Ordre de mission': Car };
const moment = (m) => (m ? `${jjmm(m.date)}${m.heure ? ` ${m.heure}` : ''}` : '');

// Résumé d'un ordre de mission
function ResumeOM({ r }) {
  const { t } = useTranslation();
  const depart = moment(r.depart);
  const retour = moment(r.retour);
  return (
    <>
      {(r.numero || r.type) && <div style={{ color: 'var(--fg-muted)' }}>{[r.numero, r.type && t(r.type), r.service].filter(Boolean).join(' · ')}</div>}
      {r.objet && <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{r.objet}</div>}
      {r.missionnaires?.length > 0 && <div>{t('Missionnaire(s)')} : {r.missionnaires.join(', ')}</div>}
      {(depart || retour) && <div>{depart}{retour && retour !== depart ? ` → ${retour}` : ''}</div>}
      {(r.conducteur || r.vehicule) && <div style={{ color: 'var(--fg-muted)' }}>{[r.conducteur, r.vehicule].filter(Boolean).join(' · ')}</div>}
      {r.frais && <div style={{ color: 'var(--fg-muted)' }}>{t('Avec frais de mission')}</div>}
    </>
  );
}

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
  const Icone = ICONES[data?.categorie] || CalendarDays;
  const entete = (texte, couleur) => (
    <span style={{ display: 'flex', gap: 6, alignItems: 'center', color: couleur }}><Icone size={14} /> {texte}</span>
  );
  if (erreur) return <div style={cadre}>{entete(t('Document'))}<span style={{ color: 'var(--fg-muted)' }}>{t('Suivi indisponible.')}</span></div>;
  if (!data) return <div style={cadre}>{entete(t('Chargement…'), 'var(--fg-muted)')}</div>;

  const couleur = COULEURS[data.etat] || 'var(--fg-muted)';
  const r = data.resume || {};
  const periodes = (r.periodes || []).map((p) => (p.du === p.au ? jjmm(p.du) : `${t('du')} ${jjmm(p.du)} ${t('au')} ${jjmm(p.au)}`)).join(', ');
  return (
    <div style={cadre}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Icone size={14} color={couleur} />
        <strong style={{ flex: 1, minWidth: 0 }}>{t(data.categorie)}</strong>
        <span style={{ padding: '1px 8px', borderRadius: 999, fontSize: 11.5, fontWeight: 700, color: couleur, border: `1px solid ${couleur}`, whiteSpace: 'nowrap' }}>{t(data.libelleEtat)}</span>
      </div>
      {data.accessible ? (
        <>
          {data.categorie === 'Ordre de mission' ? <ResumeOM r={r} /> : (<>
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
          </>)}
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
            <ExternalLink size={12} /> {data.categorie === 'Ordre de mission' ? t('Ouvrir l’ordre de mission') : t('Ouvrir la demande')}
          </Link>
        </>
      ) : (
        <div style={{ color: 'var(--fg-muted)' }}>{t('Le détail est réservé aux personnes qui ont accès à la demande.')}</div>
      )}
    </div>
  );
}
