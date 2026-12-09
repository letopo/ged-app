// frontend/src/pages/ControleSage.jsx
// Finances › Contrôle Sage (01/12/2026) : consultation de la Gescom et de la
// Compta pour la CCG et le Contrôle interne (poste « Contrôle Sage »).
// Rien n'est écrit dans Sage ; seule la liste des comptes suivis est
// enregistrée, dans la GED.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { AlertCircle, ChevronDown, ChevronRight, Download, Info, Loader, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts';
import { controleSageAPI } from '../services/phpService';
import { exportTablesToExcel } from '../utils/tableToExcel';
import { exportListeExcel } from '../utils/listeExcel';

// Arborescence demandée par la CCG. Les clés sont celles du serveur
// (utils/sageControle.js) ; une rubrique sans enfants montre ses comptes si elle
// en a plusieurs, et « parCompte » les montre toujours (Olea, Ascoma…).
const ARBRE = [
  { key: 'php', label: 'PHP', enfants: [
    { key: 'php.mutuelle', label: 'Mutuelle' }, { key: 'php.visite', label: 'Visite systématique' },
    { key: 'php.famille', label: 'Famille' }, { key: 'php.sc', label: 'S/C PHP' },
    { key: 'php.medicaments', label: 'Médicaments' }, { key: 'php.tisserins', label: 'Tisserins' },
  ] },
  { key: 'hsjm', label: 'HSJM', enfants: [
    { key: 'hsjm.visite', label: 'Visite systématique' },
    { key: 'hsjm.frais', label: 'Frais médicaux', enfants: [
      { key: 'hsjm.frais.personnel', label: 'Personnel' }, { key: 'hsjm.frais.famille', label: 'Famille' },
    ] },
  ] },
  { key: 'assurance', label: 'Assurances', parCompte: true },
  { key: 'entreprise', label: 'Entreprises', parCompte: true },
  { key: 'comptant', label: 'Payants comptant', parCompte: true },
];
const TOUT = 'tout'; // tous les groupes sauf les payants comptant
const groupeDe = (c) => c.categorie.split('.')[0];
// Rubriques où l'on peut ranger un compte : { 'hsjm.frais.famille': ['HSJM', 'Frais médicaux', 'Famille'], … }
const CHEMINS = {};
const lister = (defs, parents = []) => defs.forEach((d) => {
  const chemin = [...parents, d.label];
  if (d.enfants) lister(d.enfants, chemin); else CHEMINS[d.key] = chemin;
});
lister(ARBRE);
const chemin = (k, t) => (CHEMINS[k] || [k]).map((x) => t(x)).join(' › ');

const NATURES = {
  vente: { facture: 'Factures', bl: 'BL non facturés' },
  achat: { facture: 'Factures', commande: 'Bons de commande', reception: 'Bons de réception' },
};
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');
const fmtM = (n) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : fmt(n));
// Devise d'affichage : Sage tient les comptes en FCFA ; l'euro est calculé à la
// parité fixe (1 € = 655,957 FCFA). Choisie en haut de la page, elle est posée
// ici à chaque rendu de la page : tous les écrans se redessinent avec elle.
const PARITE_EURO = 655.957;
const DEVISES = { XAF: 'FCFA', EUR: '€' };
let devise = 'XAF';
const enDevise = (n) => (devise === 'EUR' ? (Number(n) || 0) / PARITE_EURO : Number(n) || 0);
const unite = () => DEVISES[devise];
const mt = (n) => (devise === 'EUR'
  ? enDevise(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : fmt(n));
const mtM = (n) => fmtM(enDevise(n));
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

// Roue centrée : les icônes sont en display: block (Tailwind), text-align ne les centre pas
const Spinner = ({ message }) => (
  <div role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 40, width: '100%', boxSizing: 'border-box', textAlign: 'center' }}>
    <Loader size={22} className="animate-spin" color="var(--fg-muted)" aria-hidden="true" />
    {message && <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{message}</div>}
  </div>
);
const ErrorBox = ({ children }) => <div className="ged-card" role="alert" style={{ padding: 14, marginBottom: 14, color: 'var(--danger)', display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}><AlertCircle size={16} /> {children}</div>;

// Carte de chiffre, avec l'explication en dessous
function Kpi({ label, value, help, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className="ged-card" data-export-kpi={label}
      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', padding: 14, textAlign: 'left', color: 'var(--fg)', cursor: onClick ? 'pointer' : 'default', font: 'inherit' }}>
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
          <YAxis tickFormatter={mtM} tick={{ fontSize: 11, fill: 'var(--fg-muted)' }} tickLine={false} axisLine={false} width={64} />
          <Tooltip cursor={{ fill: 'var(--surface-2)' }} formatter={(v) => `${mt(v)} ${unite()}`} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--fg)' }} itemStyle={{ color: 'var(--fg)' }} />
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
            <tbody>{data.map((d) => <tr key={d.mois}><td style={td}>{d.mois}</td><td style={tdR}>{mt(d[annee - 1])}</td><td style={tdR}>{mt(d[annee])}</td></tr>)}</tbody>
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
          <div key={label}><div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{label}</div><div style={{ fontSize: 16, fontWeight: i === 4 ? 800 : 600 }}>{mt(v)}</div></div>
        ))}
      </div>
      {compta.solde < 0 && <div style={{ fontSize: 12.5, marginTop: 10, color: 'var(--fg-muted)' }}>{fournisseur
        ? t('Solde négatif : plus de paiements que de factures en Compta (avance, ou facture pas encore saisie). À vérifier.')
        : t('Solde négatif : plus de règlements que de factures en Compta (avance, ou règlement sur un autre compte). À vérifier.')}</div>}
    </div>
  );
}

// ── Pièces Gescom (factures, BL, commandes, réceptions) ──────────────────────
function Lignes({ sens, piece, bl, t }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { controleSageAPI.piece(sens, piece).then((r) => setData(r.data.piece)).catch((e) => setError(errMsg(e, t))); }, [sens, piece]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>;
  if (!data) return <Spinner />;
  return (
    <div style={{ overflowX: 'auto' }}>
      {/* Un BL précis (mode « un BL par ligne ») : seulement ses lignes ; '' = lignes sans BL */}
      {data.lignes.filter((l) => bl === undefined || (l.pieceBL || '') === bl).map((l, i) => (
        <div key={i} style={{ display: 'flex', gap: 12, padding: '5px 0', fontSize: 12.5, borderBottom: '1px solid var(--border)' }}>
          <span style={{ flex: 1, minWidth: 180 }}>{l.designation}{l.reference && <span style={{ color: 'var(--fg-muted)' }}> · {l.reference}</span>}{sens === 'vente' && l.pieceBL && <span style={{ color: 'var(--fg-muted)' }}> · {t('BL')} {l.pieceBL}{l.dateBL ? ` (${fmtDate(l.dateBL)})` : ''}</span>}</span>
          <span style={{ whiteSpace: 'nowrap' }}>{l.quantite.toLocaleString('fr-FR')} × {mt(l.prixUnitaire)}</span>
          <strong style={{ whiteSpace: 'nowrap', minWidth: 80, textAlign: 'right' }}>{mt(l.montant)}</strong>
        </div>
      ))}
      {!data.lignes.length && <span style={{ fontSize: 13 }}>{t('Aucune ligne dans Sage.')}</span>}
    </div>
  );
}

function Pieces({ sens, natureFixe, tiers, rubrique, annee, t }) {
  const [nature, setNature] = useState(natureFixe || 'facture');
  // Les pièces ouvertes (BL, commandes, réceptions) peuvent être anciennes : toutes dates
  const periode = (n) => (n === 'facture' ? { from: `${annee}-01-01`, to: `${annee}-12-31` } : { from: '2000-01-01', to: today() });
  const [dates, setDates] = useState(() => periode(nature));
  const [saisie, setSaisie] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [state, setState] = useState({ loading: true });
  // Factures de vente : une ligne par BL (demande de la CCG), gardé sur ce poste
  const [parBL, setParBL] = useState(() => { try { return localStorage.getItem('controleSage.parBL') === '1'; } catch { return false; } });
  const detailBL = sens === 'vente' && nature === 'facture' && parBL;
  const choisirParBL = (v) => { setParBL(v); setPage(1); try { localStorage.setItem('controleSage.parBL', v ? '1' : '0'); } catch { /* navigation privée */ } };
  const [exportEnCours, setExportEnCours] = useState(false);

  // Export Excel de TOUTE la liste (toutes les pages), écrit à partir des données
  const exporterTout = async () => {
    setExportEnCours(true);
    const attente = toast.loading(t('Lecture de toute la liste dans Sage…'));
    try {
      const { data: d } = await controleSageAPI.piecesTout({ sens, nature, ...(tiers ? { tiers } : rubrique ? { rubrique } : {}), ...dates, q, ...(detailBL && { parBL: 1 }) });
      const vente = sens === 'vente';
      const columns = [
        { header: d.parBL ? t('Facture') : t('Pièce'), get: (p) => p.piece, width: 16 },
        { header: t('Date'), get: (p) => p.date, type: 'date' },
        ...(d.parBL ? [{ header: t('BL'), get: (p) => p.pieceBL || t('sans BL'), width: 16 }, { header: t('Date du BL'), get: (p) => p.dateBL, type: 'date' }] : []),
        { header: vente ? t('Patient / client') : t('Fournisseur'), get: (p) => p.tiers, width: 32 },
        ...(vente && !tiers ? [{ header: t('Payeur'), get: (p) => p.payeur.nom || p.payeur.code, width: 28 }, { header: t('Compte payeur'), get: (p) => p.payeur.code, width: 12 }] : []),
        { header: vente ? t('Service') : t('Référence'), get: (p) => p.reference || '', width: 20 },
        ...(nature === 'facture' ? [{ header: t('En Compta'), get: (p) => (p.comptabilisee ? t('Oui') : t('Pas encore')), width: 11 }] : []),
        { header: d.parBL ? t('Montant du BL ({{u}})', { u: unite() }) : t('Montant TTC ({{u}})', { u: unite() }), get: (p) => enDevise(p.montant), type: 'money' },
      ];
      const libelle = d.parBL ? t('Factures — un BL par ligne') : t(NATURES[sens][nature]);
      const cible = tiers || rubrique || '';
      await exportListeExcel({
        fileName: `controle-sage-${nature}${d.parBL ? '-par-bl' : ''}${cible ? `-${cible.replace(/[^\w-]+/g, '-')}` : ''}-${dates.from}-${dates.to}`,
        sheetName: libelle,
        title: `${t('Contrôle Sage')} — ${libelle}`,
        notes: [
          t('Du {{du}} au {{au}}{{q}} · {{n}} lignes · montants en {{u}}', { du: fmtDate(dates.from), au: fmtDate(dates.to), q: q ? ` · « ${q} »` : '', n: fmt(d.total), u: unite() }),
          ...(devise === 'EUR' ? [t('Euros calculés à la parité fixe 1 € = 655,957 FCFA')] : []),
        ],
        columns,
        rows: d.pieces,
        moneyFormat: devise === 'EUR' ? '#,##0.00' : '#,##0',
        totalLabel: t('Total'),
      });
      toast.success(t('{{n}} lignes exportées.', { n: fmt(d.total) }), { id: attente });
    } catch (e) {
      toast.error(e.code === 'ECONNABORTED' ? t('Sage a mis trop de temps à répondre : réduisez la période.') : errMsg(e, t), { id: attente });
    } finally { setExportEnCours(false); }
  };

  useEffect(() => { setDates(periode(nature)); setPage(1); }, [annee]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = setTimeout(() => { setQ(saisie.trim()); setPage(1); }, 400); return () => clearTimeout(id); }, [saisie]);
  useEffect(() => {
    let actif = true;
    setState({ loading: true }); setOpen(null);
    controleSageAPI.pieces({ sens, nature, ...(tiers ? { tiers } : rubrique ? { rubrique } : {}), ...dates, q, page, ...(detailBL && { parBL: 1 }) })
      .then((r) => actif && setState({ data: r.data }))
      .catch((e) => actif && setState({ error: errMsg(e, t) }));
    return () => { actif = false; };
  }, [sens, nature, tiers, rubrique, dates, q, page, detailBL]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, error, loading } = state;
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {!natureFixe && <select aria-label={t('Type de pièce')} value={nature} onChange={(e) => { setNature(e.target.value); setDates(periode(e.target.value)); setPage(1); }} style={field}>
          {Object.entries(NATURES[sens]).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </select>}
        <input type="date" aria-label={t('Du')} value={dates.from} max={dates.to} onChange={(e) => { if (e.target.value) { setDates((d) => ({ ...d, from: e.target.value })); setPage(1); } }} style={field} />
        <input type="date" aria-label={t('Au')} value={dates.to} min={dates.from} onChange={(e) => { if (e.target.value) { setDates((d) => ({ ...d, to: e.target.value })); setPage(1); } }} style={field} />
        <input value={saisie} onChange={(e) => setSaisie(e.target.value)} aria-label={t('Rechercher')} placeholder={sens === 'vente' ? (detailBL ? t('N° de facture, de BL, service ou patient…') : t('N° de pièce, service ou patient…')) : t('N° de pièce, référence ou fournisseur…')} style={{ ...field, flex: '1 1 220px' }} />
        {sens === 'vente' && nature === 'facture' && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }} title={t('Une facture regroupe souvent plusieurs BL : chaque BL est affiché sur sa propre ligne, avec son montant. L’export Excel suit le même détail.')}>
            <input type="checkbox" checked={parBL} onChange={(e) => choisirParBL(e.target.checked)} /> {t('Un BL par ligne')}
          </label>
        )}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && <Spinner />}
      {data && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <div data-export-note style={{ fontSize: 13, color: 'var(--fg-muted)', flex: '1 1 260px' }}>
            {data.parBL
              ? t('{{n}} BL, {{m}} {{u}} au total.', { n: fmt(data.total), m: mt(data.montant), u: unite() })
              : t('{{n}} pièces, {{m}} {{u}} au total.', { n: fmt(data.total), m: mt(data.montant), u: unite() })}
            {data.total > data.pageSize && ` ${t('Le bouton « Excel » du haut exporte la page affichée ; « Toute la liste » exporte tout.')}`}
          </div>
          {data.total > 0 && (
            <button type="button" style={{ ...btn, height: 30 }} onClick={exporterTout} disabled={exportEnCours}>
              {exportEnCours ? <Loader size={14} className="animate-spin" /> : <Download size={14} />} {t('Excel — toute la liste ({{n}} lignes)', { n: fmt(data.total) })}
            </button>
          )}
          </div>
          <div className="ged-card" style={{ overflowX: 'auto' }} data-export-title={data.parBL ? t('Factures — un BL par ligne') : t(NATURES[sens][nature])}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                <th style={th}>{data.parBL ? t('Facture') : t('Pièce')}</th><th style={th}>{t('Date')}</th>
                {data.parBL && <><th style={th}>{t('BL')}</th><th style={th}>{t('Date du BL')}</th></>}
                <th style={th}>{sens === 'vente' ? t('Patient / client') : t('Fournisseur')}</th>
                {sens === 'vente' && !tiers && <th style={th}>{t('Payeur')}</th>}
                <th style={th}>{sens === 'vente' ? t('Service') : t('Référence')}</th>
                {nature === 'facture' && <th style={th}>{t('En Compta')}</th>}
                <th style={thR}>{data.parBL ? t('Montant du BL') : t('Montant TTC')}</th>
              </tr></thead>
              <tbody>
                {data.pieces.map((p) => {
                  const key = `${p.type}-${p.piece}${data.parBL ? `-${p.pieceBL || ''}` : ''}`;
                  return (
                    <React.Fragment key={key}>
                      <tr>
                        <td style={td}><button type="button" style={link} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{p.piece}</button></td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(p.date)}</td>
                        {data.parBL && <><td style={td}>{p.pieceBL || <span style={{ color: 'var(--fg-muted)' }}>{t('sans BL')}</span>}</td><td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(p.dateBL)}</td></>}
                        <td style={td}>{p.tiers}</td>
                        {sens === 'vente' && !tiers && <td style={td}>{p.payeur.nom || p.payeur.code}</td>}
                        <td style={td}>{p.reference || '—'}</td>
                        {nature === 'facture' && <td style={td}>{p.comptabilisee ? t('Oui') : t('Pas encore')}</td>}
                        <td style={tdR}>{mt(p.montant)}</td>
                      </tr>
                      {open === key && <tr><td colSpan={9} style={{ ...td, background: 'var(--surface-2)' }}><Lignes sens={sens} piece={p.piece} bl={data.parBL ? (p.pieceBL || '') : undefined} t={t} /></td></tr>}
                    </React.Fragment>
                  );
                })}
                {!data.pieces.length && <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucune pièce sur cette période.')}</td></tr>}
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
                <td style={tdR}>{e.debit ? mt(e.debit) : ''}</td><td style={tdR}>{e.credit ? mt(e.credit) : ''}</td><td style={td}>{e.lettrage || '—'}</td><td style={{ ...tdR, fontWeight: 600 }}>{mt(e.solde)}</td>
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

// ── Fiche d'un fournisseur ───────────────────────────────────────────────────
function FicheFournisseur({ tiers, annee, onClose, t }) {
  const [tab, setTab] = useState('resume');
  return (
    <>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{tiers.nom || tiers.code}</div>
          <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{tiers.code} · {t('Fournisseur')} · {annee}</div>
        </div>
        <button type="button" style={btn} onClick={onClose}><X size={14} /> {t('Fermer la fiche')}</button>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['resume', t('Résumé')], ['pieces', t('Factures et commandes')], ['ecritures', t('Écritures comptables')]]} />
      {tab === 'resume' && (
        <>
          <Kpis>
            <Kpi label={t('Facturé (Gescom)')} value={`${mt(tiers.factures.montant)} ${unite()}`} help={t('{{n}} factures, dont {{p}} pas encore en Compta', { n: fmt(tiers.factures.nb), p: fmt(tiers.factures.nonCompta.nb) })} />
            <Kpi label={t('Bons de commande ouverts')} value={`${mt(tiers.commandes.montant)} ${unite()}`} help={t('{{n}} bons, toutes dates', { n: fmt(tiers.commandes.nb) })} />
            <Kpi label={t('Réceptions non facturées')} value={`${mt(tiers.receptions.montant)} ${unite()}`} help={t('{{n}} bons, toutes dates', { n: fmt(tiers.receptions.nb) })} />
            <Kpi label={t('Solde dû au fournisseur')} value={`${mt(tiers.compta.solde)} ${unite()}`} help={t('Dernier règlement : {{d}}', { d: fmtDate(tiers.compta.dernierReglement) })} />
          </Kpis>
          <CalculSolde compta={tiers.compta} fournisseur t={t} />
          <Mensuel lignes={[tiers]} annee={annee} title={t('Facturé par mois ({{u}})', { u: unite() })} t={t} />
        </>
      )}
      {tab === 'pieces' && <Pieces sens="achat" tiers={tiers.code} annee={annee} t={t} />}
      {tab === 'ecritures' && <Ecritures code={tiers.code} annee={annee} t={t} />}
    </>
  );
}

// ── Contrôle : arborescence à gauche, élément choisi à droite ────────────────
function construireArbre(clients, t) {
  const compte = (parent, c) => ({ key: `${parent.key}:${c.code}`, label: c.nom || `${c.code} (${t('introuvable dans Sage')})`, chemin: [...parent.chemin, parent.label], comptes: [c], enfants: [] });
  const noeud = (d, parents) => {
    const n = { key: d.key, rubrique: d.key, label: t(d.label), chemin: parents, enfants: [] };
    if (d.enfants) {
      n.enfants = d.enfants.map((e) => noeud(e, [...parents, n.label]));
      n.comptes = n.enfants.flatMap((e) => e.comptes);
    } else {
      n.comptes = clients.filter((c) => c.categorie === d.key).sort((a, b) => (a.nom || a.code).localeCompare(b.nom || b.code, 'fr'));
      if (d.parCompte || n.comptes.length > 1) n.enfants = n.comptes.map((c) => compte(n, c));
    }
    return n;
  };
  const groupes = ARBRE.map((d) => noeud(d, []));
  const suivis = groupes.filter((g) => g.key !== 'comptant');
  return { key: TOUT, rubrique: TOUT, label: t('Tous (hors payants comptant)'), chemin: [], enfants: suivis, comptes: suivis.flatMap((g) => g.comptes), groupes };
}
const aplatir = (nodes) => nodes.flatMap((n) => [n, ...aplatir(n.enfants)]);
const totaux = (n) => ({
  nbFactures: sum(n.comptes, (c) => c.factures.nb), factures: sum(n.comptes, (c) => c.factures.montant),
  nbBl: sum(n.comptes, (c) => c.bl.nb), bl: sum(n.comptes, (c) => c.bl.montant), solde: sum(n.comptes, (c) => c.compta.solde),
});

function Branche({ node, niveau = 0, sel, ouverts, onChoose, t }) {
  const ouvrable = node.enfants.length > 0;
  const ouvert = ouvrable && ouverts.includes(node.key);
  const actif = sel === node.key;
  const tot = totaux(node);
  const Icone = ouvert ? ChevronDown : ChevronRight;
  return (
    <li>
      <button type="button" aria-expanded={ouvrable ? ouvert : undefined} aria-current={actif ? 'true' : undefined} onClick={() => onChoose(node, ouvrable)}
        style={{ display: 'flex', alignItems: 'flex-start', gap: 6, width: '100%', border: 'none', borderRadius: 'var(--radius-2)', padding: `8px 8px 8px ${8 + niveau * 16}px`, textAlign: 'left', cursor: 'pointer', font: 'inherit', background: actif ? 'var(--brand-soft)' : 'none', color: actif ? 'var(--brand-fg)' : 'var(--fg)' }}>
        <span style={{ width: 16, flexShrink: 0, paddingTop: 2 }}>{ouvrable && <Icone size={15} />}</span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13.5, fontWeight: actif || niveau === 0 ? 650 : 500, overflowWrap: 'anywhere' }}>{node.label}</span>
          <span style={{ display: 'block', fontSize: 11.5, color: 'var(--fg-muted)' }}>{t('Factures {{f}} · BL {{b}}', { f: mtM(tot.factures), b: mtM(tot.bl) })}</span>
        </span>
      </button>
      {ouvert && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {node.enfants.map((e) => <Branche key={e.key} node={e} niveau={niveau + 1} sel={sel} ouverts={ouverts} onChoose={onChoose} t={t} />)}
        </ul>
      )}
    </li>
  );
}

function Element({ node, annee, onChoose, t }) {
  const [tab, setTab] = useState('resume');
  // Un seul compte : on ajoute le calcul du solde et les écritures comptables
  const compte = !node.enfants.length && node.comptes.length === 1 ? node.comptes[0] : null;
  const tot = totaux(node);
  const cible = compte ? { tiers: compte.code } : { rubrique: node.rubrique };
  if (!node.comptes.length) return <div className="ged-card" style={{ padding: 20, fontSize: 13.5, color: 'var(--fg-muted)' }}>{t('Aucun compte dans « {{x}} ». Ajoutez-en un dans l’onglet « Comptes suivis ».', { x: node.label })}</div>;
  if (compte?.introuvable) return <div className="ged-card" style={{ padding: 20, fontSize: 13.5, color: 'var(--fg-muted)' }}>{t('Le compte {{c}} est introuvable dans Sage.', { c: compte.code })}</div>;
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        {node.chemin.length > 0 && <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{node.chemin.join(' › ')}</div>}
        <div style={{ fontSize: 18, fontWeight: 700 }}>{node.label}</div>
        <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{compte ? `${compte.code}${compte.nom && compte.nom !== node.label ? ` · ${compte.nom}` : ''}` : t('{{n}} comptes', { n: node.comptes.length })}</div>
      </div>
      <Kpis>
        <Kpi label={t('Total factures {{a}}', { a: annee })} value={`${mt(tot.factures)} ${unite()}`} help={t('{{n}} factures · voir la liste', { n: fmt(tot.nbFactures) })} onClick={() => setTab('facture')} />
        <Kpi label={t('Total BL non facturés')} value={`${mt(tot.bl)} ${unite()}`} help={t('{{n}} BL, toutes dates · voir la liste', { n: fmt(tot.nbBl) })} onClick={() => setTab('bl')} />
        <Kpi label={t('Solde dû')} value={`${mt(tot.solde)} ${unite()}`} help={compte ? t('Dernier règlement : {{d}}', { d: fmtDate(compte.compta.dernierReglement) }) : t('Solde net en Compta, reports compris')} />
      </Kpis>
      <Tabs value={tab} onChange={setTab} tabs={[['resume', t('Résumé')], ['facture', t('Factures')], ['bl', t('BL non facturés')], ...(compte ? [['ecritures', t('Écritures comptables')]] : [])]} />
      {tab === 'resume' && (
        <>
          {node.enfants.length > 0 && (
            <div className="ged-card" style={{ overflowX: 'auto', marginBottom: 14 }} data-export-title={t('Détail')}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>{t('Élément')}</th><th style={thR}>{t('Nb factures')}</th><th style={thR}>{t('Total factures')}</th><th style={thR}>{t('Nb BL')}</th><th style={thR}>{t('Total BL')}</th><th style={thR}>{t('Solde dû')}</th></tr></thead>
                <tbody>{node.enfants.map((e) => {
                  const x = totaux(e);
                  return <tr key={e.key}><td style={td}><button type="button" style={link} onClick={() => onChoose(e)}>{e.label}</button></td><td style={tdR}>{fmt(x.nbFactures)}</td><td style={tdR}>{mt(x.factures)}</td><td style={tdR}>{fmt(x.nbBl)}</td><td style={tdR}>{mt(x.bl)}</td><td style={tdR}>{mt(x.solde)}</td></tr>;
                })}</tbody>
                <tfoot><tr>{[t('Total'), fmt(tot.nbFactures), mt(tot.factures), fmt(tot.nbBl), mt(tot.bl), mt(tot.solde)].map((v, i) => <td key={i} style={{ ...(i ? tdR : td), fontWeight: 700 }}>{v}</td>)}</tr></tfoot>
              </table>
            </div>
          )}
          {compte && <CalculSolde compta={compte.compta} t={t} />}
          <Mensuel lignes={node.comptes} annee={annee} title={t('Facturé par mois ({{u}})', { u: unite() })} t={t} />
        </>
      )}
      {tab === 'facture' && <Pieces key="facture" sens="vente" natureFixe="facture" {...cible} annee={annee} t={t} />}
      {tab === 'bl' && <Pieces key="bl" sens="vente" natureFixe="bl" {...cible} annee={annee} t={t} />}
      {tab === 'ecritures' && compte && <Ecritures code={compte.code} annee={annee} t={t} />}
    </>
  );
}

function Controle({ clients, annee, sel, setSel, zone, t }) {
  const racine = useMemo(() => construireArbre(clients, t), [clients, t]);
  const noeuds = useMemo(() => [racine, ...aplatir(racine.groupes)], [racine]);
  const node = noeuds.find((n) => n.key === sel) || racine;
  // Ancêtres d'un élément : un seul groupe reste ouvert, le menu reste court
  const ancetres = (n) => noeuds.filter((x) => x !== racine && x.key !== n.key && aplatir(x.enfants).includes(n)).map((x) => x.key);
  const [ouverts, setOuverts] = useState(() => [...ancetres(node), node.key]);
  const choisir = (n, basculer = false) => {
    // Recliquer sur l'élément affiché le referme
    const fermer = basculer && n.key === node.key && ouverts.includes(n.key);
    setOuverts(fermer ? ancetres(n) : [...ancetres(n), n.key]);
    setSel(n.key);
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
      <nav aria-label={t('Éléments à contrôler')} className="ged-card" style={{ flex: '1 1 250px', maxWidth: '100%', padding: 8 }}>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <Branche node={{ ...racine, enfants: [] }} sel={node.key} ouverts={ouverts} onChoose={() => choisir(racine)} t={t} />
          {racine.groupes.map((g) => <Branche key={g.key} node={g} sel={node.key} ouverts={ouverts} onChoose={choisir} t={t} />)}
        </ul>
      </nav>
      <div ref={zone} style={{ flex: '999 1 560px', minWidth: 'min(100%, 480px)', maxWidth: '100%' }}>
        <Element key={node.key} node={node} annee={annee} onChoose={choisir} t={t} />
      </div>
    </div>
  );
}

// ── Vue d'ensemble ───────────────────────────────────────────────────────────
// Phrases tirées des chiffres : elles signalent quoi regarder, sans conclure à une erreur
function aRetenir(clients, fournisseurs, t) {
  const out = [];
  const nb30 = sum(clients, (c) => c.bl.nb30);
  if (nb30) {
    const top = [...clients].sort((a, b) => b.bl.montant30 - a.bl.montant30)[0];
    out.push(t('{{n}} BL de plus de 30 jours ne sont pas facturés ({{m}} {{u}}). Montant le plus élevé : {{top}}.', { n: fmt(nb30), u: unite(), m: mt(sum(clients, (c) => c.bl.montant30)), top: top.nom || top.code }));
  }
  const attente = sum(clients, (c) => c.factures.nonCompta.nb);
  if (attente) out.push(t('{{n}} factures clients ({{m}} {{u}}) ne sont pas encore en Compta : elles ne sont pas dans les soldes.', { n: fmt(attente), u: unite(), m: mt(sum(clients, (c) => c.factures.nonCompta.montant)) }));
  const sansReglement = clients.filter((c) => c.compta.solde >= 1 && !c.compta.dernierReglement);
  if (sansReglement.length) out.push(t('Solde dû mais aucun règlement cette année : {{noms}}. Le règlement peut être passé sur un autre compte.', { noms: sansReglement.map((c) => c.nom || c.code).join(', ') }));
  const negC = clients.filter((c) => c.compta.solde <= -1).length;
  const negF = fournisseurs.filter((x) => x.compta.solde <= -1).length;
  if (negC || negF) out.push(t('Soldes négatifs à vérifier (avance, ou facture pas encore saisie) : clients {{c}}, fournisseurs {{f}}.', { c: negC, f: negF }));
  const od = sum(fournisseurs, (x) => Math.abs(x.compta.od));
  if (od >= 1) out.push(t('Fournisseurs : {{m}} {{u}} (net par fournisseur) sont en opérations diverses. À rapprocher des factures d’achat de la Gescom.', { m: mt(od), u: unite() }));
  const ecr = sum([...clients, ...fournisseurs], (x) => x.compta.ecrituresFacture);
  if (ecr) out.push(t('{{p}} % des écritures de factures sont lettrées. Sans lettrage, Sage ne dit pas quelles factures sont payées : seuls les soldes par compte sont affichés.', { p: ((sum([...clients, ...fournisseurs], (x) => x.compta.lettrees) / ecr) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) }));
  return out;
}

function Vue({ clients, fournisseurs, annee, go, controler, t }) {
  const points = aRetenir(clients, fournisseurs, t);
  const parGroupe = ARBRE.map((g) => [g, clients.filter((c) => groupeDe(c) === g.key)]).filter(([, l]) => l.length);
  return (
    <>
      <Kpis>
        <Kpi label={t('Facturé aux clients')} value={`${mtM(sum(clients, (c) => c.factures.montant))} ${unite()}`} help={t('{{n}} factures en {{a}} (Gescom)', { n: fmt(sum(clients, (c) => c.factures.nb)), a: annee })} onClick={() => controler(TOUT)} />
        <Kpi label={t('BL non facturés')} value={`${mtM(sum(clients, (c) => c.bl.montant))} ${unite()}`} help={t('{{n}} BL à ce jour, toutes dates', { n: fmt(sum(clients, (c) => c.bl.nb)) })} onClick={() => controler(TOUT)} />
        <Kpi label={t('Solde dû par les clients')} value={`${mtM(sum(clients, (c) => c.compta.solde))} ${unite()}`} help={t('Solde net en Compta, reports compris')} onClick={() => controler(TOUT)} />
        <Kpi label={t('Solde dû aux fournisseurs')} value={`${mtM(sum(fournisseurs, (x) => x.compta.solde))} ${unite()}`} help={t('Solde net en Compta, reports compris')} onClick={() => go('fournisseurs')} />
      </Kpis>
      {points.length > 0 && (
        <div className="ged-card" style={{ padding: 14, marginBottom: 14 }}>
          <strong style={{ fontSize: 14, display: 'flex', gap: 6, alignItems: 'center' }}><Info size={15} /> {t('À retenir')}</strong>
          <ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13.5, lineHeight: 1.7, listStyle: 'disc' }}>{points.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      <Mensuel lignes={clients} annee={annee} title={t('Facturé aux clients par mois ({{u}})', { u: unite() })} t={t} />
      <div className="ged-card" style={{ overflowX: 'auto' }} data-export-title={t('Par groupe')}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{t('Groupe')}</th><th style={thR}>{t('Facturé')}</th><th style={thR}>{t('BL non facturés')}</th><th style={thR}>{t('Règlements')}</th><th style={thR}>{t('Solde')}</th></tr></thead>
          <tbody>{parGroupe.map(([g, l]) => (
            <tr key={g.key}><td style={td}><button type="button" style={link} onClick={() => controler(g.key)}>{t(g.label)}</button></td><td style={tdR}>{mt(sum(l, (c) => c.factures.montant))}</td><td style={tdR}>{mt(sum(l, (c) => c.bl.montant))}</td><td style={tdR}>{mt(sum(l, (c) => c.compta.reglements))}</td><td style={{ ...tdR, fontWeight: 700 }}>{mt(sum(l, (c) => c.compta.solde))}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

// ── Liste des fournisseurs ───────────────────────────────────────────────────
function Fournisseurs({ lignes, onOpen, t }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const vues = lignes.filter((l) => !needle || `${l.nom || ''} ${l.code}`.toLowerCase().includes(needle)).sort((a, b) => b.compta.solde - a.compta.solde);
  const cols = [
    [t('Facturé'), (l) => l.factures.montant], [t('Commandes'), (l) => l.commandes.montant], [t('Réceptions'), (l) => l.receptions.montant],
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
        {t('« Facturé », les commandes et les réceptions viennent de la Gescom. Le report, les règlements, les opérations diverses et le solde viennent de la Compta. Cliquez sur un nom pour ouvrir sa fiche.')}
      </div>
      <div className="ged-card" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{t('Fournisseur')}</th><th style={th}>{t('Collectif')}</th>{cols.map(([l]) => <th key={l} style={thR}>{l}</th>)}<th style={th}>{t('Dernier règlement')}</th></tr></thead>
          <tbody>
            {vues.map((l) => (
              <tr key={l.code}>
                <td style={td}><button type="button" style={link} onClick={() => onOpen(l.code)}>{l.nom || l.code}</button><div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{l.code}</div></td>
                <td style={td}>{l.collectif}</td>
                {cols.map(([label, get], i) => <td key={label} style={{ ...tdR, fontWeight: i === cols.length - 1 ? 700 : 400 }}>{mt(get(l))}</td>)}
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(l.compta.dernierReglement)}</td>
              </tr>
            ))}
            {!vues.length && <tr><td colSpan={cols.length + 3} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucun compte à afficher.')}</td></tr>}
          </tbody>
          {vues.length > 0 && <tfoot><tr><td style={{ ...td, fontWeight: 700 }} colSpan={2}>{t('Total')}</td>{cols.map(([label, get]) => <td key={label} style={{ ...tdR, fontWeight: 700 }}>{mt(sum(vues, get))}</td>)}<td style={td} /></tr></tfoot>}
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
  const options = Object.keys(CHEMINS).map((k) => <option key={k} value={k}>{chemin(k, t)}</option>);
  // Ancien compte au nom explicite : rubrique proposée, à valider avec « Suivre »
  const choixDe = (p) => choix[p.code] ?? p.suggestion ?? '';

  return (
    <>
      <div style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 12 }}>
        {t('Les ventes sont classées par compte payeur, dans les rubriques du menu « Contrôle ». Ces choix sont enregistrés dans la GED pour toutes les personnes qui ont accès à cette page. Rien ne change dans Sage. Les fournisseurs sont tous affichés automatiquement.')}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="ged-card" style={{ padding: 14, marginBottom: 14 }}>
        <strong style={{ fontSize: 14 }}>{t('Payeurs à classer')}</strong>
        <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', margin: '4px 0 8px' }}>{t('Ces comptes paient pour au moins 5 patients depuis 2022, mais ne sont pas suivis : leurs montants ne sont dans aucun total. Pour certains anciens comptes, une rubrique est proposée : vérifiez-la, puis cliquez sur « Suivre ».')}</div>
        {!payeurs ? <Spinner /> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>{t('Payeur')}</th><th style={thR}>{t('Patients')}</th><th style={thR}>{t('Factures')}</th><th style={thR}>{t('Montant depuis 2022')}</th><th style={th}>{t('Dernière facture')}</th><th style={th}>{t('Rubrique')}</th></tr></thead>
              <tbody>
                {payeurs.map((p) => (
                  <tr key={p.code}>
                    <td style={td}>{p.nom}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{p.code}</div></td>
                    <td style={tdR}>{fmt(p.patients)}</td><td style={tdR}>{fmt(p.factures)}</td><td style={tdR}>{mt(p.montant)}</td><td style={td}>{fmtDate(p.derniere)}</td>
                    <td style={td}><div style={{ display: 'flex', gap: 6 }}>
                      <select aria-label={t('Rubrique')} value={choixDe(p)} onChange={(e) => setChoix((c) => ({ ...c, [p.code]: e.target.value }))} style={field}><option value="">{t('— choisir —')}</option>{options}</select>
                      <button type="button" style={btn} disabled={saving || !choixDe(p)} onClick={() => ajouter(p.code, choixDe(p))}><Plus size={14} /> {t('Suivre')}</button>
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
          <select aria-label={t('Rubrique')} value={categorie} onChange={(e) => setCategorie(e.target.value)} style={field}>{options}</select>
          <button type="submit" style={btn} disabled={saving || !code.trim()}><Plus size={14} /> {t('Ajouter')}</button>
        </form>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('Payeur')}</th><th style={th}>{t('Rubrique')}</th><th style={th} aria-label={t('Retirer')} /></tr></thead>
            <tbody>{clients.map((c) => (
              <tr key={c.code}>
                <td style={td}>{c.introuvable ? t('introuvable dans Sage') : c.nom}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{c.code}</div></td>
                <td style={td}><select aria-label={t('Rubrique')} disabled={saving} value={c.categorie} onChange={(e) => save(actuels.map((x) => (x.code === c.code ? { ...x, categorie: e.target.value } : x)))} style={field}>{options}</select></td>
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
  const [choixDevise, setChoixDevise] = useState(() => (localStorage.getItem('controleSage.devise') === 'EUR' ? 'EUR' : 'XAF'));
  devise = choixDevise;
  const changerDevise = (d) => { setChoixDevise(d); try { localStorage.setItem('controleSage.devise', d); } catch { /* navigation privée */ } };
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('controle');
  const [sel, setSel] = useState(TOUT); // élément choisi dans l'arborescence
  const [fiche, setFiche] = useState(null); // code du fournisseur ouvert
  // Vue d'ensemble : payants comptant masqués au départ, affichables d'un clic
  const [groupes, setGroupes] = useState(() => ARBRE.map((g) => g.key).filter((k) => k !== 'comptant'));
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

  const clients = useMemo(() => (data?.clients || []).filter((c) => groupes.includes(groupeDe(c))), [data, groupes]);
  const fournisseurs = data?.fournisseurs || [];
  const ouverte = fiche && fournisseurs.find((x) => x.code === fiche);
  const go = (id) => { setFiche(null); setTab(id); };
  const controler = (key) => { setSel(key); go('controle'); };
  const annees = Array.from({ length: anneeCourante - 2022 + 1 }, (_, i) => anneeCourante - i);
  const pret = data && data.annee === annee;

  const exporter = async () => {
    try {
      const nom = ouverte ? ouverte.nom || ouverte.code : t('Contrôle Sage');
      const suffixe = ouverte?.code || (tab === 'controle' ? sel.replace(/[^\w-]+/g, '-') : tab);
      const n = await exportTablesToExcel(zone.current, { fileName: `controle-sage-${suffixe}-${annee}`, sheetName: t('Contrôle Sage'), title: `${nom} ${annee} (${t('montants en {{u}}', { u: unite() })})` });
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
            {choixDevise === 'EUR' && <> · {t('Euros calculés à la parité fixe 1 € = 655,957 FCFA')}</>}
            {pret && <> · {t('Lu à {{h}}', { h: new Date(data.generatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) })}</>}
          </div>
        </div>
        <div className="stats-actions" style={{ flexWrap: 'wrap' }}>
          <select aria-label={t('Année')} value={annee} onChange={(e) => setAnnee(Number(e.target.value))} style={field}>{annees.map((a) => <option key={a} value={a}>{a}</option>)}</select>
          <select aria-label={t('Devise')} value={choixDevise} onChange={(e) => changerDevise(e.target.value)} style={field}>
            <option value="XAF">{t('FCFA')}</option><option value="EUR">{t('Euro (€)')}</option>
          </select>
          <button type="button" style={btn} onClick={exporter} disabled={!pret}><Download size={14} /> {t('Excel')}</button>
          <button type="button" style={btn} onClick={() => load(true)} disabled={loading}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {t('Actualiser')}</button>
        </div>
      </div>

      {error && <ErrorBox>{error}</ErrorBox>}
      {loading && !pret && <Spinner message={t('Lecture de Sage en cours, quelques secondes…')} />}

      {pret && (
        <>
          {!data.reportsPresents && <ErrorBox>{t('Les reports de {{a}} ne sont pas encore passés dans Sage : les soldes ne tiennent pas compte des années précédentes.', { a: annee })}</ErrorBox>}
          {!ouverte && (
            <>
              <Tabs value={tab} onChange={go} tabs={[['controle', t('Contrôle')], ['vue', t('Vue d’ensemble')], ['fournisseurs', t('Fournisseurs')], ['achats', t('Achats')], ['comptes', t('Comptes suivis')]]} />
              {tab === 'vue' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                  {ARBRE.map(({ key: k, label: l }) => {
                    const on = groupes.includes(k);
                    return <button key={k} type="button" aria-pressed={on} onClick={() => setGroupes((c) => (on ? c.filter((x) => x !== k) : [...c, k]))} style={{ ...btn, borderRadius: 999, height: 30, background: on ? 'var(--brand-soft)' : 'var(--surface)', color: on ? 'var(--brand-fg)' : 'var(--fg-muted)', fontWeight: on ? 600 : 400 }}>{on ? '✓ ' : ''}{t(l)}</button>;
                  })}
                </div>
              )}
            </>
          )}
          {!ouverte && tab === 'controle' && <Controle clients={data.clients} annee={annee} sel={sel} setSel={setSel} zone={zone} t={t} />}
          {(ouverte || tab !== 'controle') && <div ref={zone}>
            {ouverte ? <FicheFournisseur key={fiche} tiers={ouverte} annee={annee} onClose={() => setFiche(null)} t={t} /> : (
              <>
                {tab === 'vue' && <Vue clients={clients} fournisseurs={fournisseurs} annee={annee} go={go} controler={controler} t={t} />}
                {tab === 'fournisseurs' && <Fournisseurs lignes={fournisseurs} onOpen={setFiche} t={t} />}
                {tab === 'achats' && <Pieces key="achats" sens="achat" annee={annee} t={t} />}
                {tab === 'comptes' && <Comptes clients={data.clients} onSaved={() => load(true)} t={t} />}
              </>
            )}
          </div>}
        </>
      )}
    </div>
  );
}
