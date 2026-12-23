// frontend/src/pages/rh/Personnel.jsx — Module RH, étape 2 (24/12/2026)
// La liste du personnel. RH et saisie : recherche, filtres, ouverture des fiches.
// Coordonnateur des soins : nom, service, fonction et type de chaque agent, en lecture.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Loader, Search, Users, UserPlus, Download, AlertTriangle } from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { input, btn, th, td, small } from '../../components/commandes/styles';
import { COULEUR_RH, errMsg, pageStyle, Carte, FilAriane, anciennete } from './rhUi';

export default function Personnel() {
  const navigate = useNavigate();
  const [donnees, setDonnees] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [q, setQ] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [type, setType] = useState('');
  const [inactifs, setInactifs] = useState(false);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const { data } = await espaceRHAPI.personnel({ serviceId: serviceId || undefined, type: type || undefined, inactifs: inactifs ? '1' : undefined });
      setDonnees(data);
    } catch (e) { toast.error(errMsg(e)); } finally { setChargement(false); }
  }, [serviceId, type, inactifs]);
  useEffect(() => { charger(); }, [charger]);

  const droits = donnees?.droits || {};
  const agents = useMemo(() => {
    const mots = q.trim().toLowerCase();
    const liste = donnees?.agents || [];
    if (!mots) return liste;
    return liste.filter((a) => [a.nom, a.prenom, a.matricule, a.fonction, a.service, a.typeAgent].some((v) => String(v || '').toLowerCase().includes(mots)));
  }, [donnees, q]);

  const parType = useMemo(() => {
    const m = new Map();
    for (const a of donnees?.agents || []) m.set(a.typeAgent || 'Non renseigné', (m.get(a.typeAgent || 'Non renseigné') || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [donnees]);

  return (
    <div className="animate-pageFade" style={pageStyle}>
      {droits.fiche && <FilAriane etapes={[{ label: 'Espace RH', to: '/rh' }, { label: 'Personnel' }]} />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: COULEUR_RH, color: '#fff', flexShrink: 0 }}><Users size={21} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Personnel</h1>
          <div style={small}>{droits.fiche ? 'Tous les agents de l’établissement. Cliquez sur un agent pour ouvrir sa fiche.' : 'Les agents de l’établissement et leur type (employé, stagiaire, interne…).'}</div>
        </div>
        {droits.fiche && <Link to="/employees" style={{ ...btn(false), height: 38, textDecoration: 'none' }}><UserPlus size={15} /> Ajouter un agent</Link>}
        {droits.complet && <Link to="/employees" style={{ ...btn(false), height: 38, textDecoration: 'none' }}><Download size={15} /> Import / export</Link>}
      </div>

      {donnees && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {parType.map(([t, n]) => (
            <button key={t} type="button" onClick={() => setType(type === t || t === 'Non renseigné' && type === 'non_renseigne' ? '' : (t === 'Non renseigné' ? 'non_renseigne' : t))}
              style={{ ...btn(false), height: 34, fontSize: 12.5, borderColor: (type === t || (t === 'Non renseigné' && type === 'non_renseigne')) ? COULEUR_RH : 'var(--border)', color: t === 'Non renseigné' ? 'var(--warning)' : 'var(--fg)' }}>
              {t} <strong>{n}</strong>
            </button>
          ))}
        </div>
      )}

      <Carte>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--fg-subtle)' }} />
            <input style={{ ...input, height: 38, paddingLeft: 30 }} placeholder={droits.fiche ? 'Nom, matricule, fonction…' : 'Nom, fonction, service…'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un agent" />
          </div>
          <select style={{ ...input, height: 38, width: 210 }} value={serviceId} onChange={(e) => setServiceId(e.target.value)} aria-label="Service">
            <option value="">Tous les services</option>
            {(donnees?.services || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select style={{ ...input, height: 38, width: 230 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type d’agent">
            <option value="">Tous les types</option>
            {(donnees?.types || []).map((t) => <option key={t} value={t}>{t}</option>)}
            <option value="non_renseigne">Type non renseigné</option>
          </select>
          {droits.fiche && (
            <label style={{ ...small, fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={inactifs} onChange={(e) => setInactifs(e.target.checked)} /> Inclure les agents partis
            </label>
          )}
          <span style={{ ...small, marginLeft: 'auto' }}>{chargement ? <Loader size={13} className="animate-spin" /> : `${agents.length} agent${agents.length > 1 ? 's' : ''}`}</span>
        </div>

        {!donnees && chargement ? <div style={{ padding: 30, textAlign: 'center' }}><Loader className="animate-spin" /></div> : (
          <div style={{ overflowX: 'auto', margin: '0 -4px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
              <thead>
                <tr>
                  <th style={th}>Agent</th>
                  <th style={th}>Service</th>
                  <th style={th}>Fonction</th>
                  <th style={th}>Type</th>
                  {droits.complet && <th style={th}>Contrat</th>}
                  {droits.complet && <th style={th}>Ancienneté</th>}
                </tr>
              </thead>
              <tbody>
                {agents.map((a) => (
                  <tr key={a.id} onClick={droits.fiche ? () => navigate(`/rh/personnel/${a.id}`) : undefined} style={{ cursor: droits.fiche ? 'pointer' : 'default', opacity: a.isActive ? 1 : 0.6 }}>
                    <td style={td}>
                      {droits.fiche ? <Link to={`/rh/personnel/${a.id}`} onClick={(e) => e.stopPropagation()} style={{ fontWeight: 600, color: 'var(--fg)', textDecoration: 'none' }}>{a.nom} {a.prenom}</Link> : <strong>{a.nom} {a.prenom}</strong>}
                      <div style={small}>
                        {a.matricule}{!a.isActive && ' · parti'}
                        {a.alertes > 0 && <span style={{ color: 'var(--danger)', marginLeft: 6, display: 'inline-flex', alignItems: 'center', gap: 3 }}><AlertTriangle size={11} /> {a.alertes} alerte{a.alertes > 1 ? 's' : ''}</span>}
                      </div>
                    </td>
                    <td style={td}>{a.service || '—'}</td>
                    <td style={td}>{a.fonction || <span style={small}>—</span>}</td>
                    <td style={td}>{a.typeAgent || <span style={{ ...small, color: 'var(--warning)' }}>Non renseigné</span>}</td>
                    {droits.complet && <td style={td}>{a.contratType || <span style={small}>—</span>}</td>}
                    {droits.complet && <td style={{ ...td, whiteSpace: 'nowrap' }}>{anciennete(a.anciennete) || <span style={small}>—</span>}</td>}
                  </tr>
                ))}
                {!agents.length && <tr><td style={{ ...td, textAlign: 'center' }} colSpan={6}><span style={small}>Aucun agent ne correspond.</span></td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Carte>
    </div>
  );
}
