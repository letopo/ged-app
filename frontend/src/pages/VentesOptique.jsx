// frontend/src/pages/VentesOptique.jsx
// Finances › Ventes d'optique : état des ventes de lunettes lu dans Sage sur la
// période choisie. Facturé / en BL, PHP / personnel / autres payeurs, récap par
// mois, catégories, ancienneté des BL non facturés, export Excel.
// Demande du DG (22/12/2026). Lecture seule.
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { Loader, RefreshCw, Download, Glasses } from 'lucide-react';
import { ventesOptiqueAPI } from '../services/phpService';
import { fmt, errMsg, input, btn, card, th, td, num, small } from './BrouillardCaisse';

const GROUPES = ['PHP', 'Personnel HSJM', 'Autres'];
const LIB = { PHP: 'PHP', 'Personnel HSJM': 'Personnel HSJM', Autres: 'Autres payeurs' };
// Palette vérifiée (daltonisme, contraste) ; les montants sont toujours écrits à côté
const COUL = { PHP: '#2A5BA8', 'Personnel HSJM': '#1A9C8A', Autres: '#D08A1E' };
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const iso = (d) => d.toISOString().slice(0, 10);
const today = () => iso(new Date(Date.now() + 3600 * 1000));
const part = (a, b) => (!b ? '—' : a > 0 && a / b < 0.005 ? '< 1 %' : `${Math.round((a / b) * 100)} %`);
const somme = (o) => GROUPES.reduce((s, g) => s + o[g].FA + o[g].BL, 0);

function raccourcis() {
  const t = today();
  const a = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const debutMois = (y, mo) => `${y}-${String(mo).padStart(2, '0')}-01`;
  const finMois = (y, mo) => iso(new Date(Date.UTC(y, mo, 0)));
  const mp = m === 1 ? [a - 1, 12] : [a, m - 1];
  return [
    ['Cette année', `${a}-01-01`, t],
    ['Ce mois-ci', debutMois(a, m), t],
    ['Mois dernier', debutMois(...mp), finMois(...mp)],
    ['Année dernière', `${a - 1}-01-01`, `${a - 1}-12-31`],
  ];
}

function Kpi({ valeur, libelle, couleur }) {
  return (
    <div style={{ ...card, padding: '12px 14px', flex: '1 1 160px' }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: couleur || 'var(--fg)', lineHeight: 1.1 }}>{valeur}</div>
      <div style={{ ...small, marginTop: 4, fontSize: 12 }}>{libelle}</div>
    </div>
  );
}

const Hachure = ({ id, c }) => (
  <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="6" height="6" fill={c} fillOpacity=".22" /><line x1="0" y1="0" x2="0" y2="6" stroke={c} strokeWidth="2.2" />
  </pattern>
);

function Legende({ t }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: 'var(--fg-muted)' }}>
      {GROUPES.map((g) => (
        <span key={g} style={{ display: 'inline-flex', gap: 10 }}>
          <span><i style={{ display: 'inline-block', width: 12, height: 10, borderRadius: 2, background: COUL[g], marginRight: 4 }} />{t(LIB[g])} · {t('facturé')}</span>
          <span><i style={{ display: 'inline-block', width: 12, height: 10, borderRadius: 2, marginRight: 4, background: `repeating-linear-gradient(45deg, ${COUL[g]} 0 2px, ${COUL[g]}38 2px 6px)` }} />{t('en BL')}</span>
        </span>
      ))}
    </div>
  );
}

/** Colonnes empilées par mois : payeur (couleur), facturé (plein) / en BL (hachuré). */
function GraphiqueMois({ mois, t }) {
  const [survol, setSurvol] = useState(null);
  if (!mois.length) return null;
  const W = 900, H = 260, x0 = 54, y0 = 222, top = 22;
  const max = Math.max(...mois.map(somme)) * 1.1 || 1;
  const pas = Math.pow(10, Math.floor(Math.log10(max)));
  const tick = [1, 2, 5, 10].map((k) => k * pas).find((v) => max / v <= 6);
  const sc = (v) => (v / max) * (y0 - top);
  const gap = (W - x0 - 10) / mois.length, bw = Math.min(46, gap * 0.62);
  const ticks = [];
  for (let v = 0; v <= max; v += tick) ticks.push(v);
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t('Ventes par mois')}>
        <defs>{GROUPES.map((g, i) => <Hachure key={g} id={`vo-h${i}`} c={COUL[g]} />)}</defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x0} x2={W - 6} y1={y0 - sc(v)} y2={y0 - sc(v)} stroke="var(--border)" strokeWidth="1" />
            <text x={x0 - 8} y={y0 - sc(v) + 4} textAnchor="end" fontSize="11" fill="var(--fg-subtle)">{v >= 1e6 ? `${v / 1e6} M` : fmt(v)}</text>
          </g>
        ))}
        {mois.map((m, i) => {
          const x = x0 + i * gap + (gap - bw) / 2;
          let y = y0;
          const rects = [];
          GROUPES.forEach((g, k) => ['FA', 'BL'].forEach((e) => {
            const v = m[g][e]; if (!v) return;
            const h = sc(v); y -= h;
            rects.push(<rect key={g + e} x={x} y={y + 1} width={bw} height={Math.max(h - 2, 0.8)} fill={e === 'FA' ? COUL[g] : `url(#vo-h${k})`} />);
          }));
          const n = Number(m.mois.slice(5)) - 1;
          return (
            <g key={m.mois} onMouseEnter={() => setSurvol({ m, x: (x + bw / 2) / W })} onMouseLeave={() => setSurvol(null)}>
              <rect x={x0 + i * gap} y={top} width={gap} height={y0 - top} fill="transparent" />
              {rects}
              <text x={x + bw / 2} y={y - 6} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--fg)">{(somme(m) / 1e6).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</text>
              <text x={x + bw / 2} y={y0 + 16} textAnchor="middle" fontSize="11" fill="var(--fg-subtle)">{t(MOIS[n])}{mois.length > 12 ? ` ${m.mois.slice(2, 4)}` : ''}</text>
            </g>
          );
        })}
        <line x1={x0} x2={W - 6} y1={y0} y2={y0} stroke="var(--fg-subtle)" />
      </svg>
      {survol && (
        <div style={{ position: 'absolute', top: 0, left: `${Math.min(Math.max(survol.x * 100, 12), 78)}%`, transform: 'translateX(-50%)', ...card, padding: '8px 10px', fontSize: 12, pointerEvents: 'none', boxShadow: '0 4px 14px rgba(0,0,0,.12)', minWidth: 220 }}>
          <strong style={{ textTransform: 'capitalize' }}>{MOIS_LONG[Number(survol.m.mois.slice(5)) - 1]} {survol.m.mois.slice(0, 4)}</strong>
          {GROUPES.map((g) => (survol.m[g].FA + survol.m[g].BL > 0) && (
            <div key={g} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: COUL[g], marginRight: 5 }} />{t(LIB[g])}</span>
              <span>{fmt(survol.m[g].FA)} <span style={small}>+ {fmt(survol.m[g].BL)} {t('en BL')}</span></span>
            </div>
          ))}
          <div style={{ borderTop: '1px solid var(--border)', marginTop: 4, paddingTop: 4, display: 'flex', justifyContent: 'space-between' }}>
            <span>{t('Total')}</span><strong>{fmt(somme(survol.m))} FCFA</strong>
          </div>
        </div>
      )}
    </div>
  );
}

/** Tableau mois / catégories : payeurs × (facturé, en BL, total) + total général. */
function TableauPayeurs({ titre, lignes, total, t }) {
  const cell = (o) => {
    let f = 0, b = 0;
    const cols = GROUPES.flatMap((g) => { f += o[g].FA; b += o[g].BL; return [o[g].FA, o[g].BL, o[g].FA + o[g].BL]; });
    return [...cols, f, b, f + b];
  };
  const style = (i, gras) => ({ ...num, fontWeight: gras || i % 3 === 2 ? 700 : 400, color: i % 3 === 1 ? 'var(--fg-muted)' : 'var(--fg)', borderLeft: i % 3 === 0 ? '1px solid var(--border)' : undefined });
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={th} rowSpan={2}>{t(titre)}</th>
            {[...GROUPES.map((g) => LIB[g]), 'Total'].map((g) => <th key={g} style={{ ...th, textAlign: 'center', borderLeft: '1px solid var(--border)' }} colSpan={3}>{t(g)}</th>)}
          </tr>
          <tr>{[0, 1, 2, 3].flatMap((k) => ['Facturé', 'En BL', 'Total'].map((s, j) => <th key={`${k}${s}`} style={{ ...th, textAlign: 'right', borderLeft: j === 0 ? '1px solid var(--border)' : undefined }}>{t(s)}</th>))}</tr>
        </thead>
        <tbody>
          {lignes.map(([lib, o]) => (
            <tr key={lib}><td style={td}>{lib}</td>{cell(o).map((v, i) => <td key={i} style={style(i)}>{v ? fmt(v) : '–'}</td>)}</tr>
          ))}
          <tr style={{ background: 'var(--brand-soft)' }}><td style={{ ...td, fontWeight: 700 }}>{t('TOTAL')}</td>{cell(total).map((v, i) => <td key={i} style={style(i, true)}>{fmt(v)}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

export default function VentesOptique() {
  const { t } = useTranslation();
  const [du, setDu] = useState(() => `${today().slice(0, 4)}-01-01`);
  const [au, setAu] = useState(today);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [erreur, setErreur] = useState(null);
  const [export_, setExport] = useState(false);

  const charger = useCallback(async (refresh = false) => {
    setLoading(true); setErreur(null);
    try { setData((await ventesOptiqueAPI.etat(du, au, refresh)).data); } catch (e) { setErreur(errMsg(e, t)); } finally { setLoading(false); }
  }, [du, au, t]);
  useEffect(() => { if (du && au && du <= au) charger(); }, [charger, du, au]);

  const excel = async () => {
    setExport(true);
    try {
      const r = await ventesOptiqueAPI.excel(du, au);
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = url; a.download = `ventes-lunettes-${du}-au-${au}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { toast.error(t('Export impossible.')); } finally { setExport(false); }
  };

  const d = data;
  const tot = d?.total.total || 0;
  const blVieux = d ? d.blEnAttente.ages.slice(2).reduce((s, a) => s + a.montant, 0) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1220, margin: '0 auto', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}><Glasses size={20} />{t('Ventes d’optique')}</h1>
        <span style={{ flex: 1 }} />
        <label style={{ ...small, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{t('Du')}
          <input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} style={input} /></label>
        <label style={{ ...small, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{t('au')}
          <input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} style={input} /></label>
        <button type="button" style={btn(false, loading)} disabled={loading} onClick={() => charger(true)}><RefreshCw size={14} />{t('Relire Sage')}</button>
        <button type="button" style={btn(true, export_ || !d)} disabled={export_ || !d} onClick={excel}>{export_ ? <Loader size={14} className="animate-spin" /> : <Download size={14} />}{t('Excel')}</button>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {raccourcis().map(([lib, a, b]) => (
          <button key={lib} type="button" onClick={() => { setDu(a); setAu(b); }}
            style={{ ...btn(false), height: 26, fontSize: 12, borderColor: du === a && au === b ? 'var(--brand)' : 'var(--border)', background: du === a && au === b ? 'var(--brand-soft)' : 'var(--surface)' }}>{t(lib)}</button>
        ))}
        <span style={{ ...small, alignSelf: 'center', marginLeft: 6 }}>
          {t('Montures, verres, lunettes de soleil, accessoires et montage (famille OPHT de Sage), hors consultations et examens. « Facturé » = BL transformé en facture ; Sage ne montre pas l’encaissement.')}
        </span>
      </div>

      {erreur && <div style={{ ...card, color: 'var(--danger)', fontSize: 13 }}>{erreur}</div>}
      {loading && !d && <div style={small}><Loader size={14} className="animate-spin" /> {t('Lecture de Sage…')}</div>}

      {d && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: loading ? 0.55 : 1 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Kpi valeur={`${fmt(tot)} FCFA`} libelle={t('Ventes de lunettes sur la période')} couleur="var(--brand)" />
            <Kpi valeur={fmt(d.total.FA)} libelle={t('Facturé ({{p}})', { p: part(d.total.FA, tot) })} />
            <Kpi valeur={fmt(d.total.BL)} libelle={t('Encore en BL, à facturer ({{n}} bons)', { n: d.blEnAttente.nombre })} couleur={d.total.BL ? 'var(--warning)' : undefined} />
            <Kpi valeur={fmt(d.montures)} libelle={t('Montures vendues (≈ paires)')} />
            <Kpi valeur={fmt(d.patients)} libelle={t('Patients différents')} />
          </div>

          <div style={card}>
            <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{t('Qui paie les lunettes ?')}</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse', maxWidth: 760 }}>
              <thead><tr><th style={th}>{t('Payeur')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Facturé')}</th><th style={{ ...th, textAlign: 'right' }}>{t('En BL')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Total')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Part')}</th></tr></thead>
              <tbody>
                {GROUPES.map((g) => {
                  const o = d.parGroupe[g];
                  return (
                    <tr key={g}>
                      <td style={td}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: COUL[g], marginRight: 7 }} />{t(LIB[g])}</td>
                      <td style={num}>{fmt(o.FA)}</td><td style={{ ...num, color: 'var(--fg-muted)' }}>{fmt(o.BL)}</td>
                      <td style={{ ...num, fontWeight: 700 }}>{fmt(o.FA + o.BL)}</td><td style={num}>{part(o.FA + o.BL, tot)}</td>
                    </tr>
                  );
                })}
                <tr style={{ background: 'var(--brand-soft)' }}><td style={{ ...td, fontWeight: 700 }}>{t('Total')}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(d.total.FA)}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(d.total.BL)}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(tot)}</td><td style={num}>{tot ? '100 %' : '—'}</td></tr>
              </tbody>
            </table>
            {d.autres.length > 0 && (
              <p style={{ ...small, margin: '8px 0 0' }}>{t('Autres payeurs')} : {d.autres.slice(0, 8).map((a) => `${a.payeur} ${fmt(a.montant)}`).join(' · ')}{d.autres.length > 8 ? ' …' : ''}</p>
            )}
          </div>

          <div style={card}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>{t('Mois par mois (millions FCFA)')}</h3><span style={{ flex: 1 }} /><Legende t={t} />
            </div>
            <GraphiqueMois mois={d.mois} t={t} />
            <TableauPayeurs titre="Mois" t={t} total={d.parGroupe}
              lignes={d.mois.map((m) => [`${t(MOIS_LONG[Number(m.mois.slice(5)) - 1])} ${m.mois.slice(0, 4)}`, m])} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 12 }}>
            <div style={card}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{t('Ce qui se vend')}</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>{t('Catégorie')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Qté')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Part')}</th></tr></thead>
                <tbody>{d.categories.map((c) => (
                  <tr key={c.categorie}><td style={td}>{t(c.categorie)}</td><td style={num}>{fmt(c.qte)}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(somme(c))}</td><td style={num}>{part(somme(c), tot)}</td></tr>
                ))}</tbody>
              </table>
              <h4 style={{ margin: '12px 0 6px', fontSize: 13 }}>{t('Articles les plus vendus')}</h4>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>{d.articles.slice(0, 8).map((a) => (
                  <tr key={a.ref}><td style={{ ...td, fontSize: 12 }}>{a.article}</td><td style={num}>{fmt(a.qte)}</td><td style={num}>{fmt(a.montant)}</td></tr>
                ))}</tbody>
              </table>
            </div>
            <div style={card}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{t('BL pas encore facturés')}</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>{t('Ancienneté (au {{d}})', { d: d.au.split('-').reverse().join('/') })}</th><th style={{ ...th, textAlign: 'right' }}>{t('Bons')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th><th style={{ ...th, textAlign: 'right' }}>{t('dont PHP')}</th></tr></thead>
                <tbody>
                  {d.blEnAttente.ages.map((a, i) => (
                    <tr key={a.libelle}><td style={{ ...td, color: i >= 2 && a.montant ? 'var(--warning)' : undefined, fontWeight: i >= 2 && a.montant ? 600 : 400 }}>{t(a.libelle)}</td><td style={num}>{a.nombre}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(a.montant)}</td><td style={num}>{fmt(a.php)}</td></tr>
                  ))}
                  <tr style={{ background: 'var(--brand-soft)' }}><td style={{ ...td, fontWeight: 700 }}>{t('Total')}</td><td style={{ ...num, fontWeight: 700 }}>{d.blEnAttente.nombre}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(d.total.BL)}</td><td style={{ ...num, fontWeight: 700 }}>{fmt(d.blEnAttente.ages.reduce((s, a) => s + a.php, 0))}</td></tr>
                </tbody>
              </table>
              {blVieux > 0 && (
                <p style={{ fontSize: 13, color: 'var(--warning)', margin: '10px 0 0' }}>
                  {t('{{m}} FCFA de lunettes attendent leur facture depuis plus de 3 mois : la PHP ou le personnel ne peut pas être appelé à payer tant que le BL n’est pas facturé.', { m: fmt(blVieux) })}
                </p>
              )}
              <p style={{ ...small, margin: '10px 0 0' }}>
                {t('Ancienneté calculée à la date de fin de la période, sur les BL de la période. Lu dans Sage le {{d}}.', { d: new Date(d.generatedAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
