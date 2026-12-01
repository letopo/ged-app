// frontend/src/pages/ControleSage.jsx
// Finances › Contrôle Sage (01/12/2026) : consultation de la Gescom et de la
// Compta pour la CCG et le Contrôle interne (poste « Contrôle Sage »).
// Rien n'est écrit dans Sage ; seule la liste des comptes suivis est
// enregistrée, dans la GED.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { AlertCircle, Download, Info, Loader, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts';
import { controleSageAPI } from '../services/phpService';
import { exportTablesToExcel } from '../utils/tableToExcel';

const CATEGORIES = { assurance: 'Assurances', entreprise: 'Entreprises', visite: 'Visites systématiques', php: 'PHP', personnel: 'Personnel (RH)', comptant: 'Payants comptant' };
const NATURES = {
  vente: { facture: 'Factures', bl: 'BL non facturés' },
  achat: { facture: 'Factures', commande: 'Bons de commande', reception: 'Bons de réception' },
};
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');
const fmtM = (n) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : fmt(n));
const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR') : '—');
const today = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10); // Douala
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
const errMsg = (e, t) => e.response?.data?.message || t('Impossible de lire Sage.');

const field = { height: 34, padding: '0 10px', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, maxWidth: '100%' };
const btn = { ...field, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', whiteSpace: 'nowrap' };
const th = { padding: '8px 10px', fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', textAlign: 'left', whiteSpace: 'nowrap' };
const td = { padding: '8px 10px', borderBottom: '1px solid var(--border)', fontSize: 13 };
const thR = { ...th, textAlign: 'right' };
const tdR = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const link = { background: 'none', border: 'none', padding: 0, color: 'var(--brand)', fontWeight: 600, cursor: 'pointer', textAlign: 'left', fontSize: 13 };

const Spinner = () => <div style={{ padding: 40, textAlign: 'center' }}><Loader size={20} className="animate-spin" color="var(--fg-muted)" /></div>;
const ErrorBox = ({ children }) => <div className="ged-card" role="alert" style={{ padding: 14, marginBottom: 14, color: 'var(--danger)', display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}><AlertCircle size={16} /> {children}</div>;

// Carte de chiffre, avec l'explication en dessous
function Kpi({ label, value, help, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className="ged-card" data-export-kpi={label}
      style={{ padding: 14, textAlign: 'left', color: 'var(--fg)', cursor: onClick ? 'pointer' : 'default', font: 'inherit' }}>
      <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{label}</div>
      <div data-kpi-value style={{ fontSize: 22, fontWeight: 750, margin: '2px 0' }}>{value}</div>
      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{help}</div>
    </Tag>
  );
}
const Kpis = ({ children }) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 14 }}>{children}</div>;

function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)', marginBottom: 14, overflowX: 'auto' }}>
      {tabs.map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          style={{ padding: '8px 14px', border: 'none', background: 'none', cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 13.5, fontWeight: value === id ? 650 : 500, color: value === id ? 'var(--brand)' : 'var(--fg-muted)', borderBottom: `2px solid ${value === id ? 'var(--brand)' : 'transparent'}` }}>{label}</button>
      ))}
    </div>
  );
}

function Pager({ page, pageSize, total, onChange, t }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', padding: 10, fontSize: 13 }}>
      <button type="button" style={btn} disabled={page <= 1} onClick={() => onChange(page - 1)}>{t('Précédent')}</button>
      <span>{t('Page {{p}} sur {{n}}', { p: page, n: pages })}</span>
      <button type="button" style={btn} disabled={page >= pages} onClick={() => onChange(page + 1)}>{t('Suivant')}</button>
    </div>
  );
}

// Facturé par mois : année choisie en couleur, année précédente en gris
function Mensuel({ lignes, annee, title, t }) {
  const data = MOIS.map((m, i) => ({ mois: t(m), [annee - 1]: sum(lignes, (l) => l.factures.moisPrec[i]), [annee]: sum(lignes, (l) => l.factures.mois[i]) }));
  if (!data.some((d) => d[annee] || d[annee - 1])) return null;
  return (
    <div className="ged-card" style={{ padding: 14, marginBottom: 14 }} data-export-title={t('Par mois')}>
      <strong style={{ fontSize: 14 }}>{title}</strong>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: 0 }} barGap={2}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="mois" tick={{ fontSize: 11, fill: 'var(--fg-muted)' }} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={fmtM} tick={{ fontSize: 11, fill: 'var(--fg-muted)' }} tickLine={false} axisLine={false} width={64} />
          <Tooltip cursor={{ fill: 'var(--surface-2)' }} formatter={(v) => `${fmt(v)} FCFA`} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--fg)' }} itemStyle={{ color: 'var(--fg)' }} />
          <Legend iconType="square" iconSize={10} formatter={(v) => <span style={{ color: 'var(--fg-muted)', fontSize: 12 }}>{v}</span>} />
          <Bar dataKey={String(annee - 1)} fill="var(--fg-subtle)" radius={[4, 4, 0, 0]} maxBarSize={16} />
          <Bar dataKey={String(annee)} fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={16} />
        </BarChart>
      </ResponsiveContainer>
      <details style={{ fontSize: 13, marginTop: 6 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--fg-muted)' }}>{t('Voir les chiffres')}</summary>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('Mois')}</th><th style={thR}>{annee - 1}</th><th style={thR}>{annee}</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.mois}><td style={td}>{d.mois}</td><td style={tdR}>{fmt(d[annee - 1])}</td><td style={tdR}>{fmt(d[annee])}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

// Le calcul du solde, en toutes lettres
function CalculSolde({ compta, fournisseur, t }) {
  const cases = [
    [t('Report des années précédentes'), compta.report], [t('+ Facturé (Compta)'), compta.facture],
    [t('− Règlements'), compta.reglements], [t('± Opérations diverses'), compta.od],
    [fournisseur ? t('= Solde dû au fournisseur') : t('= Solde dû par le client'), compta.solde],
  ];
  return (
    <div className="ged-card" style={{ padding: 14, marginBottom: 14 }}>
      <strong style={{ fontSize: 14 }}>{t('Comment le solde est calculé')}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
        {cases.map(([label, v], i) => (
          <div key={label}><div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{label}</div><div style={{ fontSize: 16, fontWeight: i === 4 ? 800 : 600 }}>{fmt(v)}</div></div>
        ))}
      </div>
      {compta.solde < 0 && <div style={{ fontSize: 12.5, marginTop: 10, color: 'var(--fg-muted)' }}>{fournisseur
        ? t('Solde négatif : plus de paiements que de factures en Compta (avance, ou facture pas encore saisie). À vérifier.')
        : t('Solde négatif : plus de règlements que de factures en Compta (avance, ou règlement sur un autre compte). À vérifier.')}</div>}
    </div>
  );
}

// ── Pièces Gescom (factures, BL, commandes, réceptions) ──────────────────────
function Lignes({ sens, piece, t }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { controleSageAPI.piece(sens, piece).then((r) => setData(r.data.piece)).catch((e) => setError(errMsg(e, t))); }, [sens, piece]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>;
  if (!data) return <Spinner />;
  return (
    <div style={{ overflowX: 'auto' }}>
      {data.lignes.map((l, i) => (
        <div key={i} style={{ display: 'flex', gap: 12, padding: '5px 0', fontSize: 12.5, borderBottom: '1px solid var(--border)' }}>
          <span style={{ flex: 1, minWidth: 180 }}>{l.designation}{l.reference && <span style={{ color: 'var(--fg-muted)' }}> · {l.reference}</span>}{sens === 'vente' && l.pieceBL && <span style={{ color: 'var(--fg-muted)' }}> · {t('BL')} {l.pieceBL}{l.dateBL ? ` (${fmtDate(l.dateBL)})` : ''}</span>}</span>
          <span style={{ whiteSpace: 'nowrap' }}>{l.quantite.toLocaleString('fr-FR')} × {fmt(l.prixUnitaire)}</span>
          <strong style={{ whiteSpace: 'nowrap', minWidth: 80, textAlign: 'right' }}>{fmt(l.montant)}</strong>
        </div>
      ))}
      {!data.lignes.length && <span style={{ fontSize: 13 }}>{t('Aucune ligne dans Sage.')}</span>}
    </div>
  );
}

function Pieces({ sens, natureInitiale = 'facture', tiers, categories = [], annee, t }) {
  const [nature, setNature] = useState(natureInitiale);
  // Les pièces ouvertes (BL, commandes, réceptions) peuvent être anciennes : toutes dates
  const periode = (n) => (n === 'facture' ? { from: `${annee}-01-01`, to: `${annee}-12-31` } : { from: '2000-01-01', to: today() });
  const [dates, setDates] = useState(() => periode(natureInitiale));
  const [saisie, setSaisie] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [state, setState] = useState({ loading: true });
  const cats = categories.join(',');

  useEffect(() => { setDates(periode(nature)); setPage(1); }, [annee]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1); }, [cats]);
  useEffect(() => { const id = setTimeout(() => { setQ(saisie.trim()); setPage(1); }, 400); return () => clearTimeout(id); }, [saisie]);
  useEffect(() => {
    let actif = true;
    setState({ loading: true }); setOpen(null);
    controleSageAPI.pieces({ sens, nature, ...(tiers ? { tiers } : { categories: cats }), ...dates, q, page })
      .then((r) => actif && setState({ data: r.data }))
      .catch((e) => actif && setState({ error: errMsg(e, t) }));
    return () => { actif = false; };
  }, [sens, nature, tiers, cats, dates, q, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, error, loading } = state;
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <select aria-label={t('Type de pièce')} value={nature} onChange={(e) => { setNature(e.target.value); setDates(periode(e.target.value)); setPage(1); }} style={field}>
          {Object.entries(NATURES[sens]).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </select>
        <input type="date" aria-label={t('Du')} value={dates.from} max={dates.to} onChange={(e) => { if (e.target.value) { setDates((d) => ({ ...d, from: e.target.value })); setPage(1); } }} style={field} />
        <input type="date" aria-label={t('Au')} value={dates.to} min={dates.from} onChange={(e) => { if (e.target.value) { setDates((d) => ({ ...d, to: e.target.value })); setPage(1); } }} style={field} />
        <input value={saisie} onChange={(e) => setSaisie(e.target.value)} aria-label={t('Rechercher')} placeholder={sens === 'vente' ? t('N° de pièce, service ou patient…') : t('N° de pièce, référence ou fournisseur…')} style={{ ...field, flex: '1 1 220px' }} />
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && <Spinner />}
      {data && (
        <>
          <div data-export-note style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 8 }}>
            {t('{{n}} pièces, {{m}} FCFA au total.', { n: fmt(data.total), m: fmt(data.montant) })}
            {data.total > data.pageSize && ` ${t('L’export Excel contient la page affichée.')}`}
          </div>
          <div className="ged-card" style={{ overflowX: 'auto' }} data-export-title={t(NATURES[sens][nature])}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{t('Pièce')}</th><th style={th}>{t('Date')}</th>
                <th style={th}>{sens === 'vente' ? t('Patient / client') : t('Fournisseur')}</th>
                {sens === 'vente' && !tiers && <th style={th}>{t('Payeur')}</th>}
                <th style={th}>{sens === 'vente' ? t('Service') : t('Référence')}</th>
                {nature === 'facture' && <th style={th}>{t('En Compta')}</th>}
                <th style={thR}>{t('Montant TTC')}</th>
              </tr></thead>
              <tbody>
                {data.pieces.map((p) => {
                  const key = `${p.type}-${p.piece}`;
                  return (
                    <React.Fragment key={key}>
                      <tr>
                        <td style={td}><button type="button" style={link} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{p.piece}</button></td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(p.date)}</td><td style={td}>{p.tiers}</td>
                        {sens === 'vente' && !tiers && <td style={td}>{p.payeur.nom || p.payeur.code}</td>}
                        <td style={td}>{p.reference || '—'}</td>
                        {nature === 'facture' && <td style={td}>{p.comptabilisee ? t('Oui') : t('Pas encore')}</td>}
                        <td style={tdR}>{fmt(p.montant)}</td>
                      </tr>
                      {open === key && <tr><td colSpan={7} style={{ ...td, background: 'var(--surface-2)' }}><Lignes sens={sens} piece={p.piece} t={t} /></td></tr>}
                    </React.Fragment>
                  );
                })}
                {!data.pieces.length && <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucune pièce sur cette période.')}</td></tr>}
              </tbody>
            </table>
            <Pager page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} t={t} />
          </div>
        </>
      )}
    </>
  );
}

// ── Grand livre d'un compte ──────────────────────────────────────────────────
function Ecritures({ code, annee, t }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({});
  useEffect(() => {
    let actif = true;
    setState({});
    controleSageAPI.ecritures(code, { annee, page })
      .then((r) => actif && setState({ data: r.data }))
      .catch((e) => actif && setState({ error: errMsg(e, t) }));
    return () => { actif = false; };
  }, [code, annee, page]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state.error) return <ErrorBox>{state.error}</ErrorBox>;
  if (!state.data) return <Spinner />;
  const { data } = state;
  return (
    <>
      <div data-export-note style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 8 }}>
        {t('Les reports (journal AN) sont en premier ; le solde avance ligne par ligne.')}
        {data.total > data.pageSize && ` ${t('L’export Excel contient la page affichée.')}`}
      </div>
      <div className="ged-card" style={{ overflowX: 'auto' }} data-export-title={t('Écritures')}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={th}>{t('Date')}</th><th style={th}>{t('Journal')}</th><th style={th}>{t('Compte')}</th><th style={th}>{t('Pièce')}</th><th style={th}>{t('Libellé')}</th>
            <th style={thR}>{t('Débit')}</th><th style={thR}>{t('Crédit')}</th><th style={th}>{t('Lettrage')}</th><th style={thR}>{t('Solde')}</th>
          </tr></thead>
          <tbody>
            {data.ecritures.map((e) => (
              <tr key={e.no}>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(e.date)}</td><td style={td}>{e.journal}</td><td style={td}>{e.compte}</td><td style={td}>{e.piece || '—'}</td><td style={td}>{e.libelle}</td>
                <td style={tdR}>{e.debit ? fmt(e.debit) : ''}</td><td style={tdR}>{e.credit ? fmt(e.credit) : ''}</td><td style={td}>{e.lettrage || '—'}</td><td style={{ ...tdR, fontWeight: 600 }}>{fmt(e.solde)}</td>
              </tr>
            ))}
            {!data.ecritures.length && <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucune écriture cette année.')}</td></tr>}
          </tbody>
        </table>
        <Pager page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} t={t} />
      </div>
    </>
  );
}

// ── Fiche d'un client ou d'un fournisseur ────────────────────────────────────
function Fiche({ tiers, sens, annee, onClose, t }) {
  const [tab, setTab] = useState('resume');
  const f = sens === 'achat';
  return (
    <>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{tiers.nom || tiers.code}</div>
          <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{tiers.code} · {f ? t('Fournisseur') : t(CATEGORIES[tiers.categorie])} · {annee}</div>
        </div>
        <button type="button" style={btn} onClick={onClose}><X size={14} /> {t('Fermer la fiche')}</button>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['resume', t('Résumé')], ['pieces', f ? t('Factures et commandes') : t('Factures et BL')], ['ecritures', t('Écritures comptables')]]} />
      {tab === 'resume' && (
        <>
          <Kpis>
            <Kpi label={t('Facturé (Gescom)')} value={fmt(tiers.factures.montant)} help={t('{{n}} factures, dont {{p}} pas encore en Compta', { n: fmt(tiers.factures.nb), p: fmt(tiers.factures.nonCompta.nb) })} />
            {f ? (
              <>
                <Kpi label={t('Bons de commande ouverts')} value={fmt(tiers.commandes.montant)} help={t('{{n}} bons, toutes dates', { n: fmt(tiers.commandes.nb) })} />
                <Kpi label={t('Réceptions non facturées')} value={fmt(tiers.receptions.montant)} help={t('{{n}} bons, toutes dates', { n: fmt(tiers.receptions.nb) })} />
              </>
            ) : <Kpi label={t('BL non facturés')} value={fmt(tiers.bl.montant)} help={t('{{n}} BL, dont {{p}} de plus de 30 jours', { n: fmt(tiers.bl.nb), p: fmt(tiers.bl.nb30) })} />}
            <Kpi label={f ? t('Solde dû au fournisseur') : t('Solde dû par le client')} value={fmt(tiers.compta.solde)} help={t('Dernier règlement : {{d}}', { d: fmtDate(tiers.compta.dernierReglement) })} />
          </Kpis>
          <CalculSolde compta={tiers.compta} fournisseur={f} t={t} />
          <Mensuel lignes={[tiers]} annee={annee} title={t('Facturé par mois (FCFA)')} t={t} />
        </>
      )}
      {tab === 'pieces' && <Pieces sens={sens} tiers={tiers.code} annee={annee} t={t} />}
      {tab === 'ecritures' && <Ecritures code={tiers.code} annee={annee} t={t} />}
    </>
  );
}

// ── Vue d'ensemble ───────────────────────────────────────────────────────────
// Phrases tirées des chiffres : elles signalent quoi regarder, sans conclure à une erreur
function aRetenir(clients, fournisseurs, t) {
  const out = [];
  const nb30 = sum(clients, (c) => c.bl.nb30);
  if (nb30) {
    const top = [...clients].sort((a, b) => b.bl.montant30 - a.bl.montant30)[0];
    out.push(t('{{n}} BL de plus de 30 jours ne sont pas facturés ({{m}} FCFA). Montant le plus élevé : {{top}}.', { n: fmt(nb30), m: fmt(sum(clients, (c) => c.bl.montant30)), top: top.nom || top.code }));
  }
  const attente = sum(clients, (c) => c.factures.nonCompta.nb);
  if (attente) out.push(t('{{n}} factures clients ({{m}} FCFA) ne sont pas encore en Compta : elles ne sont pas dans les soldes.', { n: fmt(attente), m: fmt(sum(clients, (c) => c.factures.nonCompta.montant)) }));
  const sansReglement = clients.filter((c) => c.compta.solde >= 1 && !c.compta.dernierReglement);
  if (sansReglement.length) out.push(t('Solde dû mais aucun règlement cette année : {{noms}}. Le règlement peut être passé sur un autre compte.', { noms: sansReglement.map((c) => c.nom || c.code).join(', ') }));
  const negC = clients.filter((c) => c.compta.solde <= -1).length;
  const negF = fournisseurs.filter((x) => x.compta.solde <= -1).length;
  if (negC || negF) out.push(t('Soldes négatifs à vérifier (avance, ou facture pas encore saisie) : clients {{c}}, fournisseurs {{f}}.', { c: negC, f: negF }));
  const od = sum(fournisseurs, (x) => Math.abs(x.compta.od));
  if (od >= 1) out.push(t('Fournisseurs : {{m}} FCFA (net par fournisseur) sont en opérations diverses. À rapprocher des factures d’achat de la Gescom.', { m: fmt(od) }));
  const ecr = sum([...clients, ...fournisseurs], (x) => x.compta.ecrituresFacture);
  if (ecr) out.push(t('{{p}} % des écritures de factures sont lettrées. Sans lettrage, Sage ne dit pas quelles factures sont payées : seuls les soldes par compte sont affichés.', { p: ((sum([...clients, ...fournisseurs], (x) => x.compta.lettrees) / ecr) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) }));
  return out;
}

function Vue({ clients, fournisseurs, annee, go, t }) {
  const points = aRetenir(clients, fournisseurs, t);
  const parCat = Object.keys(CATEGORIES).map((k) => [k, clients.filter((c) => c.categorie === k)]).filter(([, l]) => l.length);
  return (
    <>
      <Kpis>
        <Kpi label={t('Facturé aux clients')} value={`${fmtM(sum(clients, (c) => c.factures.montant))} FCFA`} help={t('{{n}} factures en {{a}} (Gescom)', { n: fmt(sum(clients, (c) => c.factures.nb)), a: annee })} onClick={() => go('clients')} />
        <Kpi label={t('BL non facturés')} value={`${fmtM(sum(clients, (c) => c.bl.montant))} FCFA`} help={t('{{n}} BL à ce jour, toutes dates', { n: fmt(sum(clients, (c) => c.bl.nb)) })} onClick={() => go('ventes')} />
        <Kpi label={t('Solde dû par les clients')} value={`${fmtM(sum(clients, (c) => c.compta.solde))} FCFA`} help={t('Solde net en Compta, reports compris')} onClick={() => go('clients')} />
        <Kpi label={t('Solde dû aux fournisseurs')} value={`${fmtM(sum(fournisseurs, (x) => x.compta.solde))} FCFA`} help={t('Solde net en Compta, reports compris')} onClick={() => go('fournisseurs')} />
      </Kpis>
      {points.length > 0 && (
        <div className="ged-card" style={{ padding: 14, marginBottom: 14 }}>
          <strong style={{ fontSize: 14, display: 'flex', gap: 6, alignItems: 'center' }}><Info size={15} /> {t('À retenir')}</strong>
          <ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13.5, lineHeight: 1.7, listStyle: 'disc' }}>{points.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      <Mensuel lignes={clients} annee={annee} title={t('Facturé aux clients par mois (FCFA)')} t={t} />
      <div className="ged-card" style={{ overflowX: 'auto' }} data-export-title={t('Par catégorie')}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{t('Catégorie')}</th><th style={thR}>{t('Facturé')}</th><th style={thR}>{t('BL non facturés')}</th><th style={thR}>{t('Règlements')}</th><th style={thR}>{t('Solde')}</th></tr></thead>
          <tbody>{parCat.map(([k, l]) => (
            <tr key={k}><td style={td}>{t(CATEGORIES[k])}</td><td style={tdR}>{fmt(sum(l, (c) => c.factures.montant))}</td><td style={tdR}>{fmt(sum(l, (c) => c.bl.montant))}</td><td style={tdR}>{fmt(sum(l, (c) => c.compta.reglements))}</td><td style={{ ...tdR, fontWeight: 700 }}>{fmt(sum(l, (c) => c.compta.solde))}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

// ── Listes clients et fournisseurs ───────────────────────────────────────────
function Liste({ sens, lignes, onOpen, t }) {
  const [q, setQ] = useState('');
  const f = sens === 'achat';
  const needle = q.trim().toLowerCase();
  const vues = lignes.filter((l) => !needle || `${l.nom || ''} ${l.code}`.toLowerCase().includes(needle)).sort((a, b) => b.compta.solde - a.compta.solde);
  const cols = [
    [t('Facturé'), (l) => l.factures.montant],
    ...(f ? [[t('Commandes'), (l) => l.commandes.montant], [t('Réceptions'), (l) => l.receptions.montant]] : [[t('BL non facturés'), (l) => l.bl.montant]]),
    [t('Report'), (l) => l.compta.report], [t('Règlements'), (l) => l.compta.reglements], [t('Op. diverses'), (l) => l.compta.od],
    [t('Solde dû'), (l) => l.compta.solde],
  ];
  return (
    <>
      <div style={{ position: 'relative', marginBottom: 12, maxWidth: 360 }}>
        <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--fg-muted)' }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Rechercher')} placeholder={t('Nom ou numéro de compte…')} style={{ ...field, width: '100%', paddingLeft: 30, boxSizing: 'border-box' }} />
      </div>
      <div data-export-note style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 8 }}>
        {t('« Facturé » vient de la Gescom. Le report, les règlements, les opérations diverses et le solde viennent de la Compta. Cliquez sur un nom pour ouvrir sa fiche.')}
      </div>
      <div className="ged-card" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{f ? t('Fournisseur') : t('Client')}</th><th style={th}>{f ? t('Collectif') : t('Catégorie')}</th>{cols.map(([l]) => <th key={l} style={thR}>{l}</th>)}<th style={th}>{t('Dernier règlement')}</th></tr></thead>
          <tbody>
            {vues.map((l) => (
              <tr key={l.code}>
                <td style={td}>{l.introuvable ? <span>{l.code} · {t('introuvable dans Sage')}</span> : <button type="button" style={link} onClick={() => onOpen(l.code)}>{l.nom || l.code}</button>}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{l.code}</div></td>
                <td style={td}>{f ? l.collectif : t(CATEGORIES[l.categorie])}</td>
                {cols.map(([label, get], i) => <td key={label} style={{ ...tdR, fontWeight: i === cols.length - 1 ? 700 : 400 }}>{fmt(get(l))}</td>)}
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(l.compta.dernierReglement)}</td>
              </tr>
            ))}
            {!vues.length && <tr><td colSpan={cols.length + 3} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucun compte à afficher.')}</td></tr>}
          </tbody>
          {vues.length > 0 && <tfoot><tr><td style={{ ...td, fontWeight: 700 }} colSpan={2}>{t('Total')}</td>{cols.map(([label, get]) => <td key={label} style={{ ...tdR, fontWeight: 700 }}>{fmt(sum(vues, get))}</td>)}<td style={td} /></tr></tfoot>}
        </table>
      </div>
    </>
  );
}

// ── Comptes suivis (classement enregistré dans la GED) ───────────────────────
function Comptes({ clients, onSaved, t }) {
  const [payeurs, setPayeurs] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [code, setCode] = useState('');
  const [categorie, setCategorie] = useState('assurance');
  const [choix, setChoix] = useState({});
  const cle = clients.map((c) => c.code).join(',');
  useEffect(() => { setError(null); controleSageAPI.aClasser().then((r) => setPayeurs(r.data.payeurs)).catch((e) => { setPayeurs([]); setError(errMsg(e, t)); }); }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (comptes) => {
    setSaving(true);
    try { const r = await controleSageAPI.saveComptes(comptes); toast.success(r.data.message); await onSaved(); return true; }
    catch (e) { toast.error(errMsg(e, t)); return false; }
    finally { setSaving(false); }
  };
  const actuels = clients.map(({ code: c, categorie: k }) => ({ code: c, categorie: k }));
  const ajouter = (c, k) => save([...actuels.filter((x) => x.code !== c), { code: c, categorie: k }]);
  const options = Object.entries(CATEGORIES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>);

  return (
    <>
      <div style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 12 }}>
        {t('Les ventes sont classées par compte payeur. Ces choix sont enregistrés dans la GED pour toutes les personnes qui ont accès à cette page. Rien ne change dans Sage. Les fournisseurs sont tous affichés automatiquement.')}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="ged-card" style={{ padding: 14, marginBottom: 14 }}>
        <strong style={{ fontSize: 14 }}>{t('Payeurs à classer')}</strong>
        <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', margin: '4px 0 8px' }}>{t('Ces comptes paient pour au moins 5 patients depuis 2022, mais ne sont pas suivis : leurs montants ne sont dans aucun total.')}</div>
        {!payeurs ? <Spinner /> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>{t('Payeur')}</th><th style={thR}>{t('Patients')}</th><th style={thR}>{t('Factures')}</th><th style={thR}>{t('Montant depuis 2022')}</th><th style={th}>{t('Dernière facture')}</th><th style={th}>{t('Catégorie')}</th></tr></thead>
              <tbody>
                {payeurs.map((p) => (
                  <tr key={p.code}>
                    <td style={td}>{p.nom}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{p.code}</div></td>
                    <td style={tdR}>{fmt(p.patients)}</td><td style={tdR}>{fmt(p.factures)}</td><td style={tdR}>{fmt(p.montant)}</td><td style={td}>{fmtDate(p.derniere)}</td>
                    <td style={td}><div style={{ display: 'flex', gap: 6 }}>
                      <select aria-label={t('Catégorie')} value={choix[p.code] || ''} onChange={(e) => setChoix((c) => ({ ...c, [p.code]: e.target.value }))} style={field}><option value="">{t('— choisir —')}</option>{options}</select>
                      <button type="button" style={btn} disabled={saving || !choix[p.code]} onClick={() => ajouter(p.code, choix[p.code])}><Plus size={14} /> {t('Suivre')}</button>
                    </div></td>
                  </tr>
                ))}
                {!payeurs.length && !error && <tr><td colSpan={6} style={{ ...td, color: 'var(--fg-muted)' }}>{t('Aucun payeur à classer.')}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="ged-card" style={{ padding: 14 }}>
        <strong style={{ fontSize: 14 }}>{t('Comptes suivis')}</strong>
        <form onSubmit={async (e) => { e.preventDefault(); if (await ajouter(code.trim().toUpperCase(), categorie)) setCode(''); }} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '10px 0' }}>
          <input value={code} onChange={(e) => setCode(e.target.value)} aria-label={t('Code du compte payeur')} placeholder={t('Code du compte payeur (ex. 4112800)')} style={{ ...field, flex: '1 1 240px' }} />
          <select aria-label={t('Catégorie')} value={categorie} onChange={(e) => setCategorie(e.target.value)} style={field}>{options}</select>
          <button type="submit" style={btn} disabled={saving || !code.trim()}><Plus size={14} /> {t('Ajouter')}</button>
        </form>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('Payeur')}</th><th style={th}>{t('Catégorie')}</th><th style={th} aria-label={t('Retirer')} /></tr></thead>
            <tbody>{clients.map((c) => (
              <tr key={c.code}>
                <td style={td}>{c.introuvable ? t('introuvable dans Sage') : c.nom}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{c.code}</div></td>
                <td style={td}><select aria-label={t('Catégorie')} disabled={saving} value={c.categorie} onChange={(e) => save(actuels.map((x) => (x.code === c.code ? { ...x, categorie: e.target.value } : x)))} style={field}>{options}</select></td>
                <td style={{ ...td, textAlign: 'right' }}><button type="button" style={btn} disabled={saving} title={t('Ne plus suivre ce compte')} aria-label={`${t('Ne plus suivre ce compte')} ${c.code}`} onClick={() => save(actuels.filter((x) => x.code !== c.code))}><Trash2 size={14} /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export default function ControleSage() {
  const { t } = useTranslation();
  const anneeCourante = Number(today().slice(0, 4));
  const [annee, setAnnee] = useState(anneeCourante);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('vue');
  const [fiche, setFiche] = useState(null); // { sens, code }
  // Payants comptant masqués au départ, affichables d'un clic
  const [cats, setCats] = useState(() => Object.keys(CATEGORIES).filter((k) => k !== 'comptant'));
  const zone = useRef(null);
  const appel = useRef(0);

  const load = useCallback(async (refresh = false) => {
    const id = ++appel.current;
    setLoading(true); setError(null);
    try { const r = await controleSageAPI.vue({ annee, ...(refresh ? { refresh: 1 } : {}) }); if (id === appel.current) setData(r.data); }
    catch (e) { if (id === appel.current) { setData(null); setError(errMsg(e, t)); } }
    finally { if (id === appel.current) setLoading(false); }
  }, [annee, t]);
  useEffect(() => { load(); }, [load]);

  const clients = useMemo(() => (data?.clients || []).filter((c) => cats.includes(c.categorie)), [data, cats]);
  const fournisseurs = data?.fournisseurs || [];
  const ouverte = fiche && (fiche.sens === 'achat' ? fournisseurs : data?.clients || []).find((x) => x.code === fiche.code);
  const go = (id) => { setFiche(null); setTab(id); };
  const annees = Array.from({ length: anneeCourante - 2022 + 1 }, (_, i) => anneeCourante - i);
  const pret = data && data.annee === annee;

  const exporter = async () => {
    try {
      const nom = ouverte ? ouverte.nom || ouverte.code : t('Contrôle Sage');
      const n = await exportTablesToExcel(zone.current, { fileName: `controle-sage-${ouverte?.code || tab}-${annee}`, sheetName: t('Contrôle Sage'), title: `${nom} ${annee}` });
      if (!n) toast.error(t('Aucun tableau à exporter ici. Ouvrez d’abord « Voir les chiffres » ou une liste.'));
    } catch { toast.error(t('Export impossible.')); }
  };

  return (
    <div className="stats-page animate-pageFade">
      <div className="stats-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--fg)', margin: '0 0 4px' }}>{t('Contrôle Sage')}</h1>
          <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
            {t('Gescom et Compta réunies, en consultation. Rien n’est modifié dans Sage.')}
            {pret && <> · {t('Lu à {{h}}', { h: new Date(data.generatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) })}</>}
          </div>
        </div>
        <div className="stats-actions" style={{ flexWrap: 'wrap' }}>
          <select aria-label={t('Année')} value={annee} onChange={(e) => setAnnee(Number(e.target.value))} style={field}>{annees.map((a) => <option key={a} value={a}>{a}</option>)}</select>
          <button type="button" style={btn} onClick={exporter} disabled={!pret}><Download size={14} /> {t('Excel')}</button>
          <button type="button" style={btn} onClick={() => load(true)} disabled={loading}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {t('Actualiser')}</button>
        </div>
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && !pret && <><Spinner /><div style={{ textAlign: 'center', fontSize: 13, color: 'var(--fg-muted)' }}>{t('Lecture de Sage en cours, quelques secondes…')}</div></>}

      {pret && (
        <>
          {!data.reportsPresents && <ErrorBox>{t('Les reports de {{a}} ne sont pas encore passés dans Sage : les soldes ne tiennent pas compte des années précédentes.', { a: annee })}</ErrorBox>}
          {!ouverte && (
            <>
              <Tabs value={tab} onChange={go} tabs={[['vue', t('Vue d’ensemble')], ['clients', t('Clients')], ['ventes', t('Factures et BL')], ['fournisseurs', t('Fournisseurs')], ['achats', t('Achats')], ['comptes', t('Comptes suivis')]]} />
              {['vue', 'clients', 'ventes'].includes(tab) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                  {Object.entries(CATEGORIES).map(([k, l]) => {
                    const on = cats.includes(k);
                    return <button key={k} type="button" aria-pressed={on} onClick={() => setCats((c) => (on ? c.filter((x) => x !== k) : [...c, k]))} style={{ ...btn, borderRadius: 999, height: 30, background: on ? 'var(--brand-soft)' : 'var(--surface)', color: on ? 'var(--brand-fg)' : 'var(--fg-muted)', fontWeight: on ? 600 : 400 }}>{on ? '✓ ' : ''}{t(l)}</button>;
                  })}
                </div>
              )}
            </>
          )}
          <div ref={zone}>
            {ouverte ? <Fiche key={`${fiche.sens}-${fiche.code}`} tiers={ouverte} sens={fiche.sens} annee={annee} onClose={() => setFiche(null)} t={t} /> : (
              <>
                {tab === 'vue' && <Vue clients={clients} fournisseurs={fournisseurs} annee={annee} go={go} t={t} />}
                {tab === 'clients' && <Liste key="clients" sens="vente" lignes={clients} onOpen={(code) => setFiche({ sens: 'vente', code })} t={t} />}
                {tab === 'ventes' && <Pieces key="ventes" sens="vente" natureInitiale="bl" categories={cats} annee={annee} t={t} />}
                {tab === 'fournisseurs' && <Liste key="fournisseurs" sens="achat" lignes={fournisseurs} onOpen={(code) => setFiche({ sens: 'achat', code })} t={t} />}
                {tab === 'achats' && <Pieces key="achats" sens="achat" annee={annee} t={t} />}
                {tab === 'comptes' && <Comptes clients={data.clients} onSaved={() => load(true)} t={t} />}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
