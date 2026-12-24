// frontend/src/pages/rh/Absences.jsx — Module RH, étape 3 (24/12/2026) : absences et congés
// Trois onglets : calendrier du mois, soldes de congés de l'année, règles de calcul.
// Réservé au RH et aux administrateurs.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Loader, CalendarDays, ChevronLeft, ChevronRight, Plus, Download, AlertTriangle, Search } from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { input, btn, iconBtn, label, th, td, small, fmtDate, todayIso } from '../../components/commandes/styles';
import { COULEUR_RH, errMsg, pageStyle, Carte, FilAriane } from './rhUi';
import AbsenceModal from './AbsenceModal';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const COMPTAGES = { ouvrables: 'Jours ouvrables (lundi au samedi)', ouvres: 'Jours ouvrés (lundi au vendredi)', calendaires: 'Jours calendaires (tous les jours)' };
const pad = (n) => String(n).padStart(2, '0');
const nbJoursMois = (a, m) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
const jourSemaine = (a, m, j) => new Date(Date.UTC(a, m, j)).getUTCDay();
const fmtJ = (n) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));

function BandeauRegles({ regles, onVoir }) {
  if (!regles || regles.confirmees) return null;
  return (
    <div role="note" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', border: '1px solid color-mix(in srgb, var(--warning) 35%, var(--border))', background: 'color-mix(in srgb, var(--warning) 6%, var(--surface))', borderRadius: 'var(--radius-3)', padding: '11px 14px', fontSize: 13.5 }}>
      <AlertTriangle size={16} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 2 }} />
      <span style={{ flex: 1 }}>
        Règles de calcul <strong>provisoires</strong> : {fmtJ(regles.joursBase)} jours par an + {fmtJ(regles.bonusJours)} jours par tranche de {regles.bonusAnnees} ans d’ancienneté, en {regles.comptage}. Les soldes changeront quand le RH les aura confirmées.
      </span>
      <button type="button" onClick={onVoir} style={{ ...btn(false), height: 30 }}>Voir les règles</button>
    </div>
  );
}

/* ── Calendrier du mois ─────────────────────────────────────────────── */
function Calendrier({ services, types, agents, onSaisir, onModifier }) {
  const navigate = useNavigate();
  const today = todayIso();
  const [annee, setAnnee] = useState(Number(today.slice(0, 4)));
  const [mois, setMois] = useState(Number(today.slice(5, 7)) - 1);
  const [serviceId, setServiceId] = useState('');
  const [data, setData] = useState(null);
  const [chargement, setChargement] = useState(true);

  const n = nbJoursMois(annee, mois);
  const du = `${annee}-${pad(mois + 1)}-01`;
  const au = `${annee}-${pad(mois + 1)}-${pad(n)}`;

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const { data: d } = await espaceRHAPI.absences({ du, au, serviceId: serviceId || undefined });
      setData(d);
    } catch (e) { toast.error(errMsg(e)); } finally { setChargement(false); }
  }, [du, au, serviceId]);
  useEffect(() => { charger(); }, [charger]);
  // Rechargé par la page après une saisie
  useEffect(() => {
    const h = () => charger();
    window.addEventListener('rh-absences-maj', h);
    return () => window.removeEventListener('rh-absences-maj', h);
  }, [charger]);

  const couleur = useMemo(() => Object.fromEntries(types.map((t) => [t.code, t.couleur])), [types]);
  const libelle = useMemo(() => Object.fromEntries(types.map((t) => [t.code, t.libelle])), [types]);
  const absences = data?.absences || [];
  const rattachees = absences.filter((a) => a.agent);
  const orphelines = absences.filter((a) => !a.agent);

  // Lignes : un agent par ligne, groupés par service
  const lignes = useMemo(() => {
    const m = new Map();
    for (const a of rattachees) {
      if (!m.has(a.agent.id)) m.set(a.agent.id, { agent: a.agent, absences: [] });
      m.get(a.agent.id).absences.push(a);
    }
    return [...m.values()].sort((x, y) => (x.agent.service || '').localeCompare(y.agent.service || '') || x.agent.nom.localeCompare(y.agent.nom));
  }, [rattachees]);

  const absentsAujourdhui = rattachees.filter((a) => a.dateDebut <= today && a.dateFin >= today);

  const changerMois = (d) => {
    let m = mois + d; let a = annee;
    if (m < 0) { m = 11; a -= 1; } else if (m > 11) { m = 0; a += 1; }
    setMois(m); setAnnee(a);
  };
  const ouvrir = (a) => (a.source === 'ged' ? navigate(`/documents/${a.documentId}`) : onModifier(a));

  return (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={{ ...iconBtn, width: 38, height: 38 }} onClick={() => changerMois(-1)} aria-label="Mois précédent"><ChevronLeft size={17} /></button>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, minWidth: 170, textAlign: 'center', textTransform: 'capitalize' }} aria-live="polite">{MOIS[mois]} {annee}</h2>
        <button type="button" style={{ ...iconBtn, width: 38, height: 38 }} onClick={() => changerMois(1)} aria-label="Mois suivant"><ChevronRight size={17} /></button>
        <button type="button" style={{ ...btn(false), height: 38 }} onClick={() => { setAnnee(Number(today.slice(0, 4))); setMois(Number(today.slice(5, 7)) - 1); }}>Ce mois-ci</button>
        <select style={{ ...input, height: 38, width: 220 }} value={serviceId} onChange={(e) => setServiceId(e.target.value)} aria-label="Service">
          <option value="">Tous les services</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        {chargement && <Loader size={16} className="animate-spin" />}
        <button type="button" style={{ ...btn(true), height: 38, background: COULEUR_RH }} onClick={() => onSaisir()} disabled={!agents.length}><Plus size={15} /> Enregistrer une absence</button>
      </div>

      {du <= today && today <= au && (
        <Carte titre={`Absents aujourd’hui · ${absentsAujourdhui.length}`}>
          {!absentsAujourdhui.length ? <div style={{ ...small, fontSize: 13 }}>Personne n’est noté absent aujourd’hui.</div> : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {absentsAujourdhui.map((a) => (
                <button key={a.id} type="button" onClick={() => ouvrir(a)} title={`${libelle[a.type]} du ${fmtDate(a.dateDebut)} au ${fmtDate(a.dateFin)}`}
                  style={{ ...btn(false), height: 'auto', minHeight: 34, padding: '5px 11px', borderLeft: `4px solid ${couleur[a.type]}`, textAlign: 'left', whiteSpace: 'normal' }}>
                  <span><strong>{a.agent.nom} {a.agent.prenom}</strong><span style={{ ...small, display: 'block' }}>{libelle[a.type]}{a.motif ? ` · ${a.motif}` : ''} · {a.agent.service || '—'} · jusqu’au {fmtDate(a.dateFin)}</span></span>
                </button>
              ))}
            </div>
          )}
        </Carte>
      )}

      <Carte>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12.5 }} aria-label="Légende">
          {types.map((t) => <span key={t.code} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 12, height: 12, borderRadius: 3, background: t.couleur }} />{t.libelle}</span>)}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 12, height: 12, borderRadius: 3, background: 'repeating-linear-gradient(45deg,#F59E0B,#F59E0B 2px,transparent 2px,transparent 4px)', border: '1px solid #F59E0B' }} />Permission en attente de signature</span>
        </div>
        {!data && chargement ? <div style={{ padding: 30, textAlign: 'center' }}><Loader className="animate-spin" /></div> : !lignes.length ? (
          <div style={{ ...small, fontSize: 13, padding: '18px 0' }}>Aucune absence ce mois-ci{serviceId ? ' dans ce service' : ''}.</div>
        ) : (
          <div style={{ overflowX: 'auto', margin: '0 -4px' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 220 + n * 26, tableLayout: 'fixed' }}>
              <caption className="sr-only">Absences de {MOIS[mois]} {annee}, une ligne par agent</caption>
              <colgroup><col style={{ width: 220 }} />{Array.from({ length: n }, (_, i) => <col key={i} />)}</colgroup>
              <thead>
                <tr>
                  <th style={{ ...th, position: 'sticky', left: 0, zIndex: 2 }}>Agent</th>
                  {Array.from({ length: n }, (_, i) => {
                    const js = jourSemaine(annee, mois, i + 1);
                    const auj = `${annee}-${pad(mois + 1)}-${pad(i + 1)}` === today;
                    return (
                      <th key={i} style={{ ...th, padding: '4px 0', textAlign: 'center', fontSize: 10.5, background: auj ? COULEUR_RH : js === 0 ? 'var(--surface-3, #eef0f3)' : th.background, color: auj ? '#fff' : th.color }}>
                        <div>{JOURS[js]}</div><div style={{ fontSize: 11.5, fontWeight: 700 }}>{i + 1}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {lignes.map(({ agent, absences: abs }, idx) => {
                  const nouveauService = idx === 0 || lignes[idx - 1].agent.service !== agent.service;
                  return (
                    <React.Fragment key={agent.id}>
                      {nouveauService && !serviceId && (
                        <tr><td colSpan={n + 1} style={{ ...td, background: 'var(--surface-2, var(--surface))', fontWeight: 700, fontSize: 12, color: 'var(--fg-muted)', position: 'sticky', left: 0 }}>{agent.service || 'Sans service'}</td></tr>
                      )}
                      <tr>
                        <td style={{ ...td, position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <Link to={`/rh/personnel/${agent.id}`} style={{ color: 'var(--fg)', fontWeight: 600, textDecoration: 'none' }} title={`${agent.nom} ${agent.prenom}`}>{agent.nom} {agent.prenom}</Link>
                        </td>
                        {Array.from({ length: n }, (_, i) => {
                          const d = `${annee}-${pad(mois + 1)}-${pad(i + 1)}`;
                          const a = abs.find((x) => x.dateDebut <= d && x.dateFin >= d);
                          const js = jourSemaine(annee, mois, i + 1);
                          if (!a) return <td key={i} style={{ ...td, padding: 0, background: js === 0 ? 'var(--surface-3, #f4f5f7)' : undefined }} />;
                          const c = couleur[a.type];
                          const titre = `${agent.nom} ${agent.prenom} — ${libelle[a.type]}${a.motif ? ` (${a.motif})` : ''}${a.enAttente ? ', en attente de signature' : ''} : du ${fmtDate(a.dateDebut)} au ${fmtDate(a.dateFin)}, ${fmtJ(a.jours)} j`;
                          const debut = d === a.dateDebut || i === 0;
                          const fin = d === a.dateFin || i === n - 1;
                          return (
                            <td key={i} style={{ ...td, padding: `2px ${fin ? 2 : 0}px 2px ${debut ? 2 : 0}px` }}>
                              <button type="button" onClick={() => ouvrir(a)} title={titre} aria-label={debut ? titre : undefined} tabIndex={debut ? 0 : -1}
                                style={{ display: 'block', width: '100%', height: 22, border: a.enAttente ? `1px solid ${c}` : 'none', cursor: 'pointer', padding: 0,
                                  borderRadius: `${debut ? 5 : 0}px ${fin ? 5 : 0}px ${fin ? 5 : 0}px ${debut ? 5 : 0}px`,
                                  background: a.enAttente ? `repeating-linear-gradient(45deg, ${c}, ${c} 2px, transparent 2px, transparent 5px)` : c }} />
                            </td>
                          );
                        })}
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div style={small}>Les permissions viennent des demandes signées ou en cours dans la GED (cliquer ouvre le document). Les autres absences viennent du registre du RH (cliquer pour modifier).</div>
      </Carte>

      {orphelines.length > 0 && (
        <Carte titre={`Permissions non rattachées à une fiche · ${orphelines.length}`}>
          <div style={{ ...small, fontSize: 12.5 }}>Le nom saisi sur la demande ne correspond à aucun agent (ou à plusieurs). Corrigez le nom dans la fiche de l’agent pour qu’elles apparaissent dans le calendrier.</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
              <thead><tr><th style={th}>Nom saisi</th><th style={th}>Motif</th><th style={th}>Période</th><th style={th}>Jours</th></tr></thead>
              <tbody>
                {orphelines.map((a) => (
                  <tr key={a.id}>
                    <td style={td}><Link to={`/documents/${a.documentId}`} style={{ color: 'var(--brand)', fontWeight: 600 }}>{a.nomSaisi || '(sans nom)'}</Link>{a.enAttente && <span style={{ ...small, marginLeft: 6 }}>en attente</span>}</td>
                    <td style={td}>{a.motif || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(a.dateDebut)} → {fmtDate(a.dateFin)}</td>
                    <td style={td}>{fmtJ(a.jours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Carte>
      )}
    </>
  );
}

/* ── Soldes de congés ───────────────────────────────────────────────── */
function Soldes({ services }) {
  const [annee, setAnnee] = useState(Number(todayIso().slice(0, 4)));
  const [serviceId, setServiceId] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [chargement, setChargement] = useState(true);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const { data: d } = await espaceRHAPI.soldes({ annee, serviceId: serviceId || undefined });
      setData(d);
    } catch (e) { toast.error(errMsg(e)); } finally { setChargement(false); }
  }, [annee, serviceId]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    const h = () => charger();
    window.addEventListener('rh-absences-maj', h);
    return () => window.removeEventListener('rh-absences-maj', h);
  }, [charger]);

  const agents = useMemo(() => {
    const m = q.trim().toLowerCase();
    const l = data?.agents || [];
    return m ? l.filter((a) => `${a.nom} ${a.prenom} ${a.matricule || ''} ${a.service || ''}`.toLowerCase().includes(m)) : l;
  }, [data, q]);
  const sansEntree = (data?.agents || []).filter((a) => a.ancienneteInconnue).length;

  const exporter = () => {
    const lignes = [['Nom', 'Prénom', 'Matricule', 'Service', 'Entrée', 'Droit', 'Pris', 'Reste', 'Permissions GED']];
    for (const a of agents) lignes.push([a.nom, a.prenom, a.matricule || '', a.service || '', a.dateEntree || '', a.droit, a.pris, a.reste, a.permissions].map((v) => String(v).replace('.', ',')));
    const csv = `\ufeff${lignes.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const lien = document.createElement('a');
    lien.href = url; lien.download = `soldes-conges-${annee}.csv`; lien.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Carte>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ ...label, flexDirection: 'row', alignItems: 'center', gap: 6 }}>Année
          <select style={{ ...input, height: 38, width: 100 }} value={annee} onChange={(e) => setAnnee(Number(e.target.value))}>
            {[0, 1, 2, 3].map((d) => Number(todayIso().slice(0, 4)) + 1 - d).map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <select style={{ ...input, height: 38, width: 210 }} value={serviceId} onChange={(e) => setServiceId(e.target.value)} aria-label="Service">
          <option value="">Tous les services</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--fg-subtle)' }} />
          <input style={{ ...input, height: 38, paddingLeft: 30 }} placeholder="Nom, matricule…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un agent" />
        </div>
        <span style={{ flex: 1 }} />
        {chargement && <Loader size={15} className="animate-spin" />}
        <button type="button" style={{ ...btn(false), height: 38 }} onClick={exporter} disabled={!agents.length}><Download size={15} /> Exporter (Excel)</button>
      </div>
      {sansEntree > 0 && <div style={{ fontSize: 13, color: 'var(--warning)' }}><AlertTriangle size={13} style={{ verticalAlign: -2 }} /> {sansEntree} agent{sansEntree > 1 ? 's' : ''} sans date d’entrée : droit de base sans ancienneté. Renseignez-la dans la fiche (onglet Poste et carrière).</div>}
      <div style={{ overflowX: 'auto', margin: '0 -4px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
          <thead>
            <tr>
              <th style={th}>Agent</th><th style={th}>Service</th><th style={th}>Entrée</th>
              <th style={{ ...th, textAlign: 'right' }}>Droit {annee}</th><th style={{ ...th, textAlign: 'right' }}>Pris</th><th style={{ ...th, textAlign: 'right' }}>Reste</th>
              <th style={{ ...th, textAlign: 'right' }} title="Permissions signées dans la GED cette année, non déduites du congé annuel">Permissions GED</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.id}>
                <td style={td}><Link to={`/rh/personnel/${a.id}`} style={{ color: 'var(--fg)', fontWeight: 600, textDecoration: 'none' }}>{a.nom} {a.prenom}</Link><div style={small}>{a.matricule}</div></td>
                <td style={td}>{a.service || '—'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{a.dateEntree ? fmtDate(a.dateEntree) : <span style={{ color: 'var(--warning)' }}>à renseigner</span>}</td>
                <td style={{ ...td, textAlign: 'right' }} title={a.bonus ? `dont ${fmtJ(a.bonus)} j d’ancienneté` : undefined}>{fmtJ(a.droit)}{a.bonus ? <span style={small}> (+{fmtJ(a.bonus)})</span> : null}</td>
                <td style={{ ...td, textAlign: 'right' }}>{fmtJ(a.pris)}</td>
                <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: a.reste < 0 ? 'var(--danger)' : a.reste === 0 ? 'var(--fg-muted)' : COULEUR_RH }}>{fmtJ(a.reste)}</td>
                <td style={{ ...td, textAlign: 'right' }}>{a.permissions ? fmtJ(a.permissions) : <span style={small}>—</span>}</td>
              </tr>
            ))}
            {!agents.length && !chargement && <tr><td colSpan={7} style={{ ...td, textAlign: 'center' }}><span style={small}>Aucun agent.</span></td></tr>}
          </tbody>
        </table>
      </div>
      <div style={small}>Droit : jours par an au prorata des mois de service pour un agent entré dans l’année, plus le bonus d’ancienneté au 31 décembre. Pris : congés annuels du registre déduits sur cette année. Les permissions de la GED sont affichées à part, sans être déduites.</div>
    </Carte>
  );
}

/* ── Règles de calcul ───────────────────────────────────────────────── */
function Regles({ onSaved }) {
  const [f, setF] = useState(null);
  const [defaut, setDefaut] = useState(null);
  const [enCours, setEnCours] = useState(false);
  useEffect(() => {
    espaceRHAPI.regles().then(({ data }) => { setF(data.regles); setDefaut(data.defaut); }).catch((e) => toast.error(errMsg(e)));
  }, []);
  if (!f) return <div style={{ padding: 30, textAlign: 'center' }}><Loader className="animate-spin" /></div>;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const enregistrer = async (e) => {
    e.preventDefault();
    setEnCours(true);
    try {
      const { data } = await espaceRHAPI.modifierRegles(f);
      setF(data.regles);
      toast.success('Règles enregistrées. Les soldes sont recalculés.');
      onSaved(data.regles);
    } catch (err) { toast.error(errMsg(err)); } finally { setEnCours(false); }
  };
  const exemple = (ans) => f.joursBase + (f.bonusAnnees > 0 ? f.bonusJours * Math.floor(ans / f.bonusAnnees) : 0);
  return (
    <form onSubmit={enregistrer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 16, alignItems: 'start' }}>
      <Carte titre="Congé annuel">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12 }}>
          <label htmlFor="r-base" style={label}>Jours par année complète
            <input id="r-base" type="number" min="0" max="60" step="0.5" required style={{ ...input, height: 38 }} value={f.joursBase} onChange={(e) => set('joursBase', Number(e.target.value))} />
          </label>
          <label htmlFor="r-bonus" style={label}>Bonus d’ancienneté (jours)
            <input id="r-bonus" type="number" min="0" max="30" step="0.5" required style={{ ...input, height: 38 }} value={f.bonusJours} onChange={(e) => set('bonusJours', Number(e.target.value))} />
          </label>
          <label htmlFor="r-annees" style={label}>Par tranche de (années)
            <input id="r-annees" type="number" min="1" max="40" required style={{ ...input, height: 38 }} value={f.bonusAnnees} onChange={(e) => set('bonusAnnees', Number(e.target.value))} />
          </label>
        </div>
        <label htmlFor="r-comptage" style={label}>Les jours d’absence se comptent en
          <select id="r-comptage" style={{ ...input, height: 38 }} value={f.comptage} onChange={(e) => set('comptage', e.target.value)}>
            {Object.entries(COMPTAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, cursor: 'pointer', minHeight: 32 }}>
          <input type="checkbox" checked={!!f.confirmees} onChange={(e) => set('confirmees', e.target.checked)} style={{ width: 18, height: 18 }} />
          Ces règles sont confirmées par le RH (le bandeau « provisoire » disparaît)
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" style={{ ...btn(true, enCours), height: 38, background: COULEUR_RH }} disabled={enCours}>{enCours && <Loader size={14} className="animate-spin" />} Enregistrer les règles</button>
          {defaut && <button type="button" style={{ ...btn(false), height: 38 }} onClick={() => setF({ ...defaut, confirmees: f.confirmees })}>Revenir aux valeurs par défaut</button>}
        </div>
      </Carte>
      <Carte titre="Ce que ça donne">
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Ancienneté au 31 décembre</th><th style={{ ...th, textAlign: 'right' }}>Droit pour l’année</th></tr></thead>
          <tbody>
            {[1, 5, 10, 15, 20, 25].map((ans) => <tr key={ans}><td style={td}>{ans} an{ans > 1 ? 's' : ''}</td><td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{fmtJ(exemple(ans))} jours</td></tr>)}
          </tbody>
        </table>
        <div style={small}>Un agent entré en cours d’année a droit au prorata des mois de service (mois commencé avant le 15 compté). Valeurs par défaut : Code du travail camerounais, 1,5 jour ouvrable par mois et 2 jours par tranche de 5 ans. Les jours fériés ne sont pas encore retirés automatiquement : corrigez le nombre de jours à la saisie si besoin.</div>
      </Carte>
    </form>
  );
}

/* ── Page ───────────────────────────────────────────────────────────── */
const ONGLETS = [{ id: 'calendrier', label: 'Calendrier' }, { id: 'soldes', label: 'Soldes de congés' }, { id: 'regles', label: 'Règles de calcul' }];

export default function Absences() {
  const [params, setParams] = useSearchParams();
  const onglet = ONGLETS.some((o) => o.id === params.get('onglet')) ? params.get('onglet') : 'calendrier';
  const [base, setBase] = useState(null);
  const [modal, setModal] = useState(null);

  useEffect(() => {
    Promise.all([espaceRHAPI.personnel(), espaceRHAPI.absences({ du: todayIso(), au: todayIso() })])
      .then(([p, a]) => setBase({ agents: p.data.agents, services: p.data.services, types: a.data.types, regles: a.data.regles }))
      .catch((e) => toast.error(errMsg(e)));
  }, []);

  const apresSaisie = () => { setModal(null); window.dispatchEvent(new Event('rh-absences-maj')); };

  return (
    <div className="animate-pageFade" style={pageStyle}>
      <FilAriane etapes={[{ label: 'Espace RH', to: '/rh' }, { label: 'Absences et congés' }]} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: COULEUR_RH, color: '#fff', flexShrink: 0 }}><CalendarDays size={21} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Absences et congés</h1>
          <div style={small}>Qui est absent, quand, et combien de jours de congé il reste à chacun.</div>
        </div>
      </div>

      <BandeauRegles regles={base?.regles} onVoir={() => setParams({ onglet: 'regles' })} />

      <div role="tablist" aria-label="Absences et congés" style={{ display: 'flex', gap: 2, flexWrap: 'wrap', borderBottom: '1px solid var(--border)' }}>
        {ONGLETS.map((o) => (
          <button key={o.id} type="button" role="tab" aria-selected={onglet === o.id} onClick={() => setParams(o.id === 'calendrier' ? {} : { onglet: o.id })}
            style={{ padding: '11px 14px', minHeight: 44, fontSize: 13.5, fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', marginBottom: -1,
              color: onglet === o.id ? COULEUR_RH : 'var(--fg-muted)', borderBottom: `2px solid ${onglet === o.id ? COULEUR_RH : 'transparent'}` }}>
            {o.label}
          </button>
        ))}
      </div>

      {!base ? <div style={{ padding: 40, textAlign: 'center' }}><Loader className="animate-spin" /></div> : (
        <>
          {onglet === 'calendrier' && <Calendrier services={base.services} types={base.types} agents={base.agents} onSaisir={() => setModal({})} onModifier={(a) => setModal({ absence: a })} />}
          {onglet === 'soldes' && <Soldes services={base.services} />}
          {onglet === 'regles' && <Regles onSaved={(regles) => setBase((b) => ({ ...b, regles }))} />}
        </>
      )}

      {modal && base && (
        <AbsenceModal types={base.types} agents={base.agents} absence={modal.absence} onClose={() => setModal(null)} onSaved={apresSaisie} />
      )}
    </div>
  );
}
