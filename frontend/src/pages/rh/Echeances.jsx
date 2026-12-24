// frontend/src/pages/rh/Echeances.jsx — Module RH, étape 4 (24/12/2026) : contrats et échéances
// Toutes les dates à surveiller (fins de contrat et d'essai, CNI, visites médicales,
// retraites), avec les actions directes. Réservé au RH et aux administrateurs.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Loader, CalendarClock, Search, Send, ChevronDown } from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { input, btn, label, th, td, small, fmtDate } from '../../components/commandes/styles';
import { COULEUR_RH, errMsg, pageStyle, Carte, Chip, FilAriane } from './rhUi';
import { RenouvelerContrat, DecisionEssai } from './EcheanceModals';

const TYPES = {
  contrat: { libelle: 'Fin de contrat', couleur: '#2563EB' },
  essai: { libelle: 'Fin de période d’essai', couleur: '#7C3AED' },
  cni: { libelle: 'CNI', couleur: '#64748B' },
  visite: { libelle: 'Visite médicale', couleur: '#DC2626' },
  retraite: { libelle: 'Retraite', couleur: '#0D9488' },
};
const HORIZONS = [30, 60, 90, 180, 365];

const quand = (j) => (j < 0 ? `dépassée de ${-j} j` : j === 0 ? 'aujourd’hui' : `dans ${j} j`);
const couleurStatut = (s) => (s === 'depassee' ? 'var(--danger)' : s === 'proche' ? 'var(--warning)' : 'var(--fg-muted)');

function Pliable({ titre, nombre, children }) {
  const [ouvert, setOuvert] = useState(false);
  if (!nombre) return null;
  return (
    <Carte>
      <button type="button" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}
        style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 14, fontWeight: 700, color: 'var(--fg)', textAlign: 'left', minHeight: 30 }}>
        <ChevronDown size={16} style={{ transform: ouvert ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} /> {titre} · {nombre}
      </button>
      {ouvert && children}
    </Carte>
  );
}

function Liste({ data, onAction }) {
  const [type, setType] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [q, setQ] = useState('');
  const echeances = useMemo(() => {
    const m = q.trim().toLowerCase();
    return (data.echeances || []).filter((e) => (!type || e.type === type) && (!serviceId || e.agent.serviceId === serviceId)
      && (!m || `${e.agent.nom} ${e.agent.prenom} ${e.agent.matricule || ''}`.toLowerCase().includes(m)));
  }, [data, type, serviceId, q]);
  const services = useMemo(() => {
    const m = new Map();
    for (const e of data.echeances || []) if (e.agent.serviceId) m.set(e.agent.serviceId, e.agent.service);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  return (
    <Carte>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--fg-subtle)' }} />
          <input style={{ ...input, height: 38, paddingLeft: 30 }} placeholder="Nom, matricule…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un agent" />
        </div>
        <select style={{ ...input, height: 38, width: 210 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type d’échéance">
          <option value="">Toutes les échéances</option>
          {Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.libelle}</option>)}
        </select>
        <select style={{ ...input, height: 38, width: 210 }} value={serviceId} onChange={(e) => setServiceId(e.target.value)} aria-label="Service">
          <option value="">Tous les services</option>
          {services.map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}
        </select>
        <span style={{ ...small, marginLeft: 'auto' }}>{echeances.length} échéance{echeances.length > 1 ? 's' : ''}</span>
      </div>
      <div style={{ overflowX: 'auto', margin: '0 -4px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead><tr><th style={th}>Échéance</th><th style={th}>Agent</th><th style={th}>Date</th><th style={th}>Quand</th><th style={th}>Détail</th><th style={th}><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {echeances.map((e) => (
              <tr key={e.id}>
                <td style={td}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: TYPES[e.type].couleur }} />{TYPES[e.type].libelle}</span></td>
                <td style={td}><Link to={`/rh/personnel/${e.agent.id}`} style={{ color: 'var(--fg)', fontWeight: 600, textDecoration: 'none' }}>{e.agent.nom} {e.agent.prenom}</Link><div style={small}>{e.agent.service || '—'}</div></td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(e.date)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 700, color: couleurStatut(e.statut) }}>{quand(e.joursRestants)}</td>
                <td style={{ ...td, maxWidth: 260 }}>{e.type === 'visite' && e.documentId ? <Link to={`/documents/${e.documentId}`} style={{ color: 'var(--brand)' }}>{e.detail}</Link> : (e.detail || '—')}</td>
                <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {e.type === 'contrat' && <button type="button" style={{ ...btn(false), height: 30 }} onClick={() => onAction('contrat', e)}>Renouveler</button>}
                  {e.type === 'essai' && <button type="button" style={{ ...btn(false), height: 30 }} onClick={() => onAction('essai', e)}>Décider</button>}
                  {['cni', 'retraite', 'visite'].includes(e.type) && <Link to={`/rh/personnel/${e.agent.id}`} style={{ ...btn(false), height: 30, textDecoration: 'none' }}>Fiche</Link>}
                </td>
              </tr>
            ))}
            {!echeances.length && <tr><td colSpan={6} style={{ ...td, textAlign: 'center' }}><span style={small}>Aucune échéance sur cette période.</span></td></tr>}
          </tbody>
        </table>
      </div>
      <div style={small}>Visite médicale : date du dernier certificat d’aptitude signé dans la GED + {data.regles.visiteMois} mois. Retraite : à {data.regles.ageRetraite} ans, seulement pour les agents dont la vraie date de naissance est renseignée.</div>
    </Carte>
  );
}

function Reglages() {
  const [f, setF] = useState(null);
  const [enCours, setEnCours] = useState(false);
  useEffect(() => { espaceRHAPI.reglesEcheances().then(({ data }) => setF(data.regles)).catch((e) => toast.error(errMsg(e))); }, []);
  if (!f) return <div style={{ padding: 30, textAlign: 'center' }}><Loader className="animate-spin" /></div>;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const enregistrer = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try { const { data } = await espaceRHAPI.modifierReglesEcheances(f); setF(data.regles); toast.success('Réglages enregistrés.'); } catch (err) { toast.error(errMsg(err)); } finally { setEnCours(false); }
  };
  const recap = async () => {
    setEnCours(true);
    try { const { data } = await espaceRHAPI.envoyerRecap(); toast.success(data.message); } catch (err) { toast.error(errMsg(err)); } finally { setEnCours(false); }
  };
  return (
    <form onSubmit={enregistrer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 16, alignItems: 'start' }}>
      <Carte titre="Calcul des échéances">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
          <label htmlFor="g-visite" style={label}>Visite médicale tous les (mois)
            <input id="g-visite" type="number" min="1" max="60" required style={{ ...input, height: 38 }} value={f.visiteMois} onChange={(e) => set('visiteMois', Number(e.target.value))} />
          </label>
          <label htmlFor="g-retraite" style={label}>Âge de la retraite
            <input id="g-retraite" type="number" min="50" max="75" required style={{ ...input, height: 38 }} value={f.ageRetraite} onChange={(e) => set('ageRetraite', Number(e.target.value))} />
          </label>
          <label htmlFor="g-alerte" style={label}>Alerter (jours avant)
            <input id="g-alerte" type="number" min="7" max="180" required style={{ ...input, height: 38 }} value={f.alerteJours} onChange={(e) => set('alerteJours', Number(e.target.value))} />
          </label>
        </div>
        <button type="submit" style={{ ...btn(true, enCours), height: 38, background: COULEUR_RH, alignSelf: 'flex-start' }} disabled={enCours}>{enCours && <Loader size={14} className="animate-spin" />} Enregistrer</button>
      </Carte>
      <Carte titre="Récapitulatif du lundi">
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, cursor: 'pointer', minHeight: 32 }}>
          <input type="checkbox" checked={!!f.recapHebdo} onChange={(e) => set('recapHebdo', e.target.checked)} style={{ width: 18, height: 18 }} />
          Chaque lundi à 7 h, envoyer au poste RH (e-mail et notification) les échéances dépassées et celles des {f.alerteJours} prochains jours
        </label>
        <div style={small}>Enregistrez pour appliquer le changement. Rien n’est envoyé s’il n’y a aucune échéance proche.</div>
        <button type="button" style={{ ...btn(false, enCours), height: 38, alignSelf: 'flex-start' }} onClick={recap} disabled={enCours}><Send size={14} /> Envoyer le récapitulatif maintenant</button>
      </Carte>
    </form>
  );
}

export default function Echeances() {
  const [params, setParams] = useSearchParams();
  const onglet = params.get('onglet') === 'reglages' ? 'reglages' : 'liste';
  const [horizon, setHorizon] = useState(90);
  const [data, setData] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [action, setAction] = useState(null);

  const charger = useCallback(async () => {
    setChargement(true);
    try { const { data: d } = await espaceRHAPI.echeances({ horizon }); setData(d); } catch (e) { toast.error(errMsg(e)); } finally { setChargement(false); }
  }, [horizon]);
  useEffect(() => { charger(); }, [charger]);

  const n = (s) => (data?.echeances || []).filter((e) => e.statut === s).length;
  const tuiles = data ? [
    { l: 'Dépassées', v: n('depassee'), c: 'var(--danger)' },
    { l: `Dans les ${data.regles.alerteJours} jours`, v: n('proche'), c: 'var(--warning)' },
    { l: 'Sans visite médicale enregistrée', v: data.sansVisite.length, c: 'var(--fg)' },
    { l: 'Contrats sans date de fin', v: data.contratsSansFin.length, c: 'var(--fg)' },
  ] : [];

  return (
    <div className="animate-pageFade" style={pageStyle}>
      <FilAriane etapes={[{ label: 'Espace RH', to: '/rh' }, { label: 'Contrats et échéances' }]} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: COULEUR_RH, color: '#fff', flexShrink: 0 }}><CalendarClock size={21} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Contrats et échéances</h1>
          <div style={small}>Fins de contrat et de période d’essai, CNI, visites médicales, départs à la retraite.</div>
        </div>
        {onglet === 'liste' && (
          <label style={{ ...label, flexDirection: 'row', alignItems: 'center', gap: 6 }}>Jusqu’à
            <select style={{ ...input, height: 38, width: 120 }} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
              {HORIZONS.map((h) => <option key={h} value={h}>{h} jours</option>)}
            </select>
          </label>
        )}
        {chargement && <Loader size={16} className="animate-spin" />}
      </div>

      <div role="tablist" aria-label="Contrats et échéances" style={{ display: 'flex', gap: 2, borderBottom: '1px solid var(--border)' }}>
        {[['liste', 'Échéances'], ['reglages', 'Réglages']].map(([id, l]) => (
          <button key={id} type="button" role="tab" aria-selected={onglet === id} onClick={() => setParams(id === 'liste' ? {} : { onglet: id })}
            style={{ padding: '11px 14px', minHeight: 44, fontSize: 13.5, fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', marginBottom: -1,
              color: onglet === id ? COULEUR_RH : 'var(--fg-muted)', borderBottom: `2px solid ${onglet === id ? COULEUR_RH : 'transparent'}` }}>{l}</button>
        ))}
      </div>

      {onglet === 'reglages' ? <Reglages /> : !data ? <div style={{ padding: 40, textAlign: 'center' }}><Loader className="animate-spin" /></div> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            {tuiles.map((t) => (
              <div key={t.l} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-3)', background: 'var(--surface)', padding: '14px 16px' }}>
                <div style={small}>{t.l}</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: t.v ? t.c : 'var(--fg-muted)' }}>{t.v}</div>
              </div>
            ))}
          </div>
          <Liste data={data} onAction={(type, e) => setAction({ type, e })} />
          <Pliable titre="Agents sans visite médicale enregistrée" nombre={data.sansVisite.length}>
            <div style={{ ...small, fontSize: 12.5 }}>Aucun certificat d’aptitude signé dans la GED n’est rattaché à leur nom (ou le nom saisi sur le certificat ne permet pas de les retrouver).</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {data.sansVisite.map((a) => <Link key={a.id} to={`/rh/personnel/${a.id}`} style={{ textDecoration: 'none' }}><Chip>{a.nom} {a.prenom}{a.service ? ` · ${a.service}` : ''}</Chip></Link>)}
            </div>
          </Pliable>
          <Pliable titre="Contrats à durée déterminée sans date de fin" nombre={data.contratsSansFin.length}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {data.contratsSansFin.map((a) => <Link key={a.id} to={`/rh/personnel/${a.id}`} style={{ textDecoration: 'none' }}><Chip ton="attention">{a.nom} {a.prenom} · {a.contratType}</Chip></Link>)}
            </div>
          </Pliable>
        </>
      )}

      {action?.type === 'contrat' && (
        <RenouvelerContrat contrats={data?.contrats} agent={{ id: action.e.agent.id, nom: `${action.e.agent.nom} ${action.e.agent.prenom}`, contratType: action.e.contratType, contratFin: action.e.date }}
          onClose={() => setAction(null)} onSaved={() => { setAction(null); charger(); }} />
      )}
      {action?.type === 'essai' && (
        <DecisionEssai agent={{ id: action.e.agent.id, nom: `${action.e.agent.nom} ${action.e.agent.prenom}`, periodeEssaiFin: action.e.date }}
          onClose={() => setAction(null)} onSaved={() => { setAction(null); charger(); }} />
      )}
    </div>
  );
}
