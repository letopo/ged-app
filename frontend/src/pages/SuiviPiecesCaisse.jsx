// frontend/src/pages/SuiviPiecesCaisse.jsx
// Finances › Suivi des pièces de caisse (09/12/2026) : les pièces de caisse de la
// GED face aux sorties du journal « CAISSE DEPENSE » de Sage (lecture seule).
// La comptable tape le n° GED (PC-2026-1657) dans « N° de référence » à la saisie
// dans Sage : la pièce est alors rattachée toute seule. Pour les pièces saisies
// sans ce numéro, la GED propose les écritures de même montant à ± 7 jours ; la
// comptable confirme d'un clic (ou en lot pour les propositions sûres).
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { Loader, Link2, CheckCircle2, AlertTriangle, HelpCircle, RefreshCw, Unlink, Check, Info } from 'lucide-react';
import { suiviPiecesCaisseAPI } from '../services/phpService';
import FichePieceCaisse from '../components/caisse/FichePieceCaisse';

const fmt = (n) => Number(n || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR') : '—');
const todayIso = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10);
const moisDe = (iso, delta = 0) => {
  const [y, m] = iso.split('-').map(Number);
  const debut = new Date(Date.UTC(y, m - 1 + delta, 1));
  const fin = new Date(Date.UTC(y, m + delta, 0));
  return { from: debut.toISOString().slice(0, 10), to: fin.toISOString().slice(0, 10) };
};
const errMsg = (e, t) => e.response?.data?.message || t('Erreur serveur.');

const input = { height: 32, padding: '0 10px', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13.5, minWidth: 0 };
const btn = (primary, disabled) => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 'var(--radius-2)', fontSize: 13, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, border: primary ? 'none' : '1px solid var(--border)', background: primary ? 'var(--brand)' : 'var(--surface)', color: primary ? '#fff' : 'var(--fg)', whiteSpace: 'nowrap' });
const label = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--fg-muted)', minWidth: 0 };
const th = { padding: '7px 8px', fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', textAlign: 'left', background: 'var(--surface-2, var(--surface))' };
const td = { padding: '7px 8px', borderBottom: '1px solid var(--border)', fontSize: 13, verticalAlign: 'top' };
const num = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const small = { fontSize: 11.5, color: 'var(--fg-subtle)' };
const tag = (color) => ({ display: 'inline-block', fontSize: 11, fontWeight: 600, padding: '1px 6px', borderRadius: 999, border: `1px solid ${color}`, color, marginLeft: 6, whiteSpace: 'nowrap' });

const NATURES = {
  remboursement: 'Remboursements (patients)',
  banque: 'Approvisionnements de banque',
  personnel: 'Personnel',
  autre: 'Autres sorties',
};

// Ligne cliquable : ouvre la fiche (pièce GED + pièce Sage)
const cliquable = (onClick) => ({ onClick, onKeyDown: (e) => { if (e.key === 'Enter') onClick(); }, tabIndex: 0, role: 'button' });

function NumeroPc({ pc, t }) {
  return (
    <>
      <span style={{ fontWeight: 600, color: 'var(--brand)' }}>{pc.numero || t('Sans numéro')}</span>
      {pc.numeroEnDouble && <span style={tag('var(--danger)')} title={t('Ce numéro est porté par plusieurs pièces de la GED : confirmez à la main.')}>{t('n° en double')}</span>}
      <div style={small}>{fmtDate(pc.date)}</div>
    </>
  );
}

function Beneficiaire({ pc }) {
  return (
    <>
      <div>{pc.beneficiaire || '—'}</div>
      {pc.objet && <div style={small}>{pc.objet}</div>}
    </>
  );
}

function Ecriture({ s, t }) {
  return (
    <>
      <strong>{t('Pièce Sage n° {{n}}', { n: s.piece })}</strong> <span style={small}>{fmtDate(s.date)}</span>
      <div style={{ fontSize: 12.5 }}>{s.libelle || '—'}</div>
      {(s.refPiece || s.reference) && <div style={small}>{[s.refPiece, s.reference].filter(Boolean).join(' · ')}</div>}
    </>
  );
}

function Carte({ icon: Icon, color, titre, valeur, detail, actif, onClick }) {
  return (
    <button type="button" onClick={onClick} className="ged-card" style={{ padding: '12px 14px', textAlign: 'left', cursor: 'pointer', border: actif ? `2px solid ${color}` : '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 4, background: 'var(--surface)', minWidth: 0 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--fg-muted)' }}><Icon size={14} color={color} /> {titre}</span>
      <span style={{ fontSize: 22, fontWeight: 700, color: 'var(--fg)', fontVariantNumeric: 'tabular-nums' }}>{valeur}</span>
      {detail && <span style={{ fontSize: 11.5, color: 'var(--fg-subtle)' }}>{detail}</span>}
    </button>
  );
}

export default function SuiviPiecesCaisse() {
  const { t } = useTranslation();
  const [periode, setPeriode] = useState(() => moisDe(todayIso()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [onglet, setOnglet] = useState('a_confirmer');
  const [nature, setNature] = useState('');
  const [busy, setBusy] = useState(null);
  const [fiche, setFiche] = useState(null);

  const load = (p = periode) => {
    setLoading(true);
    suiviPiecesCaisseAPI.get(p)
      .then((r) => setData(r.data.data)).catch((e) => toast.error(errMsg(e, t))).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choisirMois = (delta) => { const p = moisDe(periode.from, delta); setPeriode(p); load(p); };

  const listes = useMemo(() => {
    const pcs = data?.pcs || [];
    return {
      lie: pcs.filter((p) => p.etat === 'lie'),
      a_confirmer: pcs.filter((p) => p.etat === 'a_confirmer'),
      absent: pcs.filter((p) => p.etat === 'absent'),
      sage: (data?.sortiesSansPc || []).filter((s) => !nature || s.nature === nature),
    };
  }, [data, nature]);

  const confirmer = async (pc, ecNo) => {
    setBusy(pc.id);
    try {
      const r = await suiviPiecesCaisseAPI.lier(pc.id, ecNo);
      toast.success(r.data.message);
      setFiche(null);
      load();
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(null); }
  };
  const confirmerSures = async () => {
    const liens = listes.a_confirmer.filter((p) => p.sure).map((p) => ({ documentId: p.id, ecNo: p.propositions[0].ecNo }));
    if (!liens.length) return;
    setBusy('lot');
    try {
      const r = await suiviPiecesCaisseAPI.lierEnLot(liens);
      toast.success(r.data.message, { duration: 6000 });
      for (const x of r.data.data.refus || []) toast.error(x.raison);
      load();
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(null); }
  };
  const retirer = async (pc) => {
    setBusy(pc.id);
    try {
      const r = await suiviPiecesCaisseAPI.delier(pc.id);
      toast.success(r.data.message);
      setFiche(null);
      load();
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(null); }
  };

  const r = data?.resume;
  const vide = (cols, texte) => <tr><td colSpan={cols} style={{ ...td, textAlign: 'center', color: 'var(--fg-subtle)', padding: 20 }}>{texte}</td></tr>;

  return (
    <div className="animate-pageFade" style={{ maxWidth: 1150, margin: '0 auto', padding: '8px 4px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--fg)', margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8 }}><Link2 size={20} /> {t('Suivi des pièces de caisse')}</h1>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('Les pièces de caisse de la GED retrouvées dans le journal de caisse de Sage. Cliquez sur une ligne pour ouvrir la pièce GED et le détail de la pièce Sage. Rien n’est modifié dans Sage.')}</div>
      </div>

      <div className="ged-card" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: 'var(--fg-muted)' }}>
        <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>{t('À la saisie dans Sage, tapez le numéro GED de la pièce (par exemple PC-2026-1657) dans le champ « N° de référence » : la pièce est alors rattachée toute seule. Sinon, la GED propose les écritures de même montant à ± {{j}} jours, à confirmer.', { j: data?.fenetre ?? 7 })}</span>
      </div>

      <div className="ged-card" style={{ padding: '10px 14px', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
        <button type="button" onClick={() => choisirMois(-1)} style={btn(false)}>{t('Mois précédent')}</button>
        <button type="button" onClick={() => choisirMois(1)} style={btn(false)}>{t('Mois suivant')}</button>
        <label style={label}>{t('Du')}<input type="date" value={periode.from} onChange={(e) => setPeriode({ ...periode, from: e.target.value })} style={input} /></label>
        <label style={label}>{t('Au')}<input type="date" value={periode.to} onChange={(e) => setPeriode({ ...periode, to: e.target.value })} style={input} /></label>
        <button type="button" onClick={() => load()} disabled={loading} style={btn(true, loading)}>{loading ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />} {t('Afficher')}</button>
        {data && (
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--fg-subtle)', textAlign: 'right' }}>
            {t('Journal Sage {{j}}', { j: data.journal })}
            {data.derniereSaisie && <> · {t('dernière écriture lue : {{d}}', { d: fmtDate(data.derniereSaisie) })}</>}
          </span>
        )}
      </div>

      {!data && loading && <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Loader size={22} className="animate-spin" /></div>}

      {data && r && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <Carte icon={CheckCircle2} color="var(--success)" titre={t('Rattachées à Sage')} valeur={r.lies}
              detail={r.ecarts ? t('{{n}} avec un écart de montant', { n: r.ecarts }) : t('Aucun écart de montant')}
              actif={onglet === 'lie'} onClick={() => setOnglet('lie')} />
            <Carte icon={HelpCircle} color="var(--brand)" titre={t('À confirmer')} valeur={r.aConfirmer}
              detail={t('dont {{n}} sûres', { n: r.sures })} actif={onglet === 'a_confirmer'} onClick={() => setOnglet('a_confirmer')} />
            <Carte icon={AlertTriangle} color="var(--warning, #D97706)" titre={t('Pas encore dans Sage')} valeur={r.absents}
              actif={onglet === 'absent'} onClick={() => setOnglet('absent')} />
            <Carte icon={AlertTriangle} color="var(--danger)" titre={t('Sorties Sage sans pièce GED')} valeur={r.sortiesSansPc}
              detail={`${fmt(r.montantSortiesSansPc)} FCFA`} actif={onglet === 'sage'} onClick={() => setOnglet('sage')} />
          </div>

          {(r.enDouble > 0 || r.sansNumero > 0) && (
            <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
              {r.enDouble > 0 && <>{t('{{n}} pièces portent un numéro déjà utilisé par une autre pièce (avant la correction du 09/12) : elles se confirment à la main.', { n: r.enDouble })} </>}
              {r.sansNumero > 0 && t('{{n}} pièces n’ont pas de numéro GED.', { n: r.sansNumero })}
            </div>
          )}

          <div className="ged-card" style={{ padding: 0, overflow: 'hidden' }}>
            {onglet === 'a_confirmer' && (
              <>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
                  <strong style={{ fontSize: 14, marginRight: 'auto' }}>{t('Propositions à confirmer')}</strong>
                  <span style={small}>{t('Sûre = même montant, même nom, une seule écriture possible.')}</span>
                  <button type="button" onClick={confirmerSures} disabled={!r.sures || !!busy} style={btn(true, !r.sures || !!busy)}>
                    {busy === 'lot' ? <Loader size={14} className="animate-spin" /> : <Check size={14} />} {t('Confirmer les {{n}} propositions sûres', { n: r.sures })}
                  </button>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={th}>{t('Pièce GED')}</th><th style={th}>{t('Bénéficiaire')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th><th style={th}>{t('Écritures Sage possibles')}</th>
                    </tr></thead>
                    <tbody>
                      {listes.a_confirmer.map((pc) => (
                        <tr key={pc.id} style={{ background: pc.sure ? 'var(--success-soft, transparent)' : undefined }}>
                          <td style={{ ...td, cursor: 'pointer' }} {...cliquable(() => setFiche({ pc }))}><NumeroPc pc={pc} t={t} /></td>
                          <td style={{ ...td, cursor: 'pointer' }} onClick={() => setFiche({ pc })}><Beneficiaire pc={pc} /></td>
                          <td style={num}>{fmt(pc.montant)}</td>
                          <td style={td}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              {pc.propositions.map((s) => (
                                <div key={s.ecNo} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                                  <div>
                                    <Ecriture s={s} t={t} />
                                    <div style={small}>
                                      {s.parReference ? t('n° GED tapé dans Sage') : t('{{j}} j après la pièce', { j: s.ecartJours })}
                                      {s.memeNom && <span style={tag('var(--success)')}>{t('même nom')}</span>}
                                    </div>
                                  </div>
                                  <button type="button" onClick={() => confirmer(pc, s.ecNo)} disabled={!!busy} style={btn(false, !!busy)}>
                                    {busy === pc.id ? <Loader size={13} className="animate-spin" /> : <Check size={13} />} {t('C’est elle')}
                                  </button>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {!listes.a_confirmer.length && vide(4, t('Aucune proposition à confirmer sur cette période.'))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {onglet === 'lie' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th style={th}>{t('Pièce GED')}</th><th style={th}>{t('Bénéficiaire')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant GED')}</th>
                    <th style={th}>{t('Écriture Sage')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant Sage')}</th><th style={th}>{t('Rattachée par')}</th>
                  </tr></thead>
                  <tbody>
                    {listes.lie.map((pc) => (
                      <tr key={pc.id} style={{ cursor: 'pointer' }} {...cliquable(() => setFiche({ pc }))}>
                        <td style={td}><NumeroPc pc={pc} t={t} /></td>
                        <td style={td}><Beneficiaire pc={pc} /></td>
                        <td style={num}>{fmt(pc.montant)}</td>
                        <td style={td}><Ecriture s={pc.sage} t={t} />{pc.sage.horsPeriode && <div style={small}>{t('écriture hors de la période affichée')}</div>}</td>
                        <td style={{ ...num, color: pc.ecart ? 'var(--danger)' : undefined }}>
                          {fmt(pc.sage.montant)}
                          {pc.ecart !== 0 && <div style={{ fontSize: 11.5 }}>{t('écart {{m}}', { m: fmt(pc.ecart) })}</div>}
                        </td>
                        <td style={td}>
                          {pc.mode === 'reference' ? t('N° de référence Sage') : (
                            <>
                              <div>{t('Confirmée à la main')}</div>
                              <button type="button" onClick={(e) => { e.stopPropagation(); retirer(pc); }} disabled={!!busy} style={{ ...btn(false, !!busy), height: 26, marginTop: 4, fontSize: 12 }}>
                                {busy === pc.id ? <Loader size={12} className="animate-spin" /> : <Unlink size={12} />} {t('Retirer')}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!listes.lie.length && vide(6, t('Aucune pièce rattachée sur cette période.'))}
                  </tbody>
                </table>
              </div>
            )}

            {onglet === 'absent' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th style={th}>{t('Pièce GED')}</th><th style={th}>{t('Bénéficiaire')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th>
                  </tr></thead>
                  <tbody>
                    {listes.absent.map((pc) => (
                      <tr key={pc.id} style={{ cursor: 'pointer' }} {...cliquable(() => setFiche({ pc }))}>
                        <td style={td}><NumeroPc pc={pc} t={t} /></td>
                        <td style={td}><Beneficiaire pc={pc} /></td>
                        <td style={num}>{fmt(pc.montant)}</td>
                      </tr>
                    ))}
                    {!listes.absent.length && vide(3, t('Toutes les pièces de la période sont retrouvées dans Sage.'))}
                  </tbody>
                </table>
              </div>
            )}

            {onglet === 'sage' && (
              <>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
                  <strong style={{ fontSize: 14, marginRight: 'auto' }}>{t('Sorties de caisse Sage sans pièce GED')}</strong>
                  {[['', 'Toutes'], ...Object.entries(NATURES)].map(([k, l]) => (
                    <button key={k || 'all'} type="button" onClick={() => setNature(k)} style={{ ...btn(nature === k), height: 28, fontSize: 12 }}>{t(l)}</button>
                  ))}
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={th}>{t('Écriture Sage')}</th><th style={th}>{t('Contrepartie')}</th><th style={th}>{t('Nature')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th>
                    </tr></thead>
                    <tbody>
                      {listes.sage.map((s) => (
                        <tr key={s.ecNo} style={{ cursor: 'pointer' }} {...cliquable(() => setFiche({ sortie: s }))}>
                          <td style={td}>
                            <Ecriture s={s} t={t} />
                            {s.cleGed && <div style={{ ...small, color: 'var(--warning, #D97706)' }}>{t('N° GED tapé ({{r}}) : pièce introuvable sur la période', { r: s.reference })}</div>}
                          </td>
                          <td style={td}>{s.contreparties.map((c) => <div key={c.compte} style={{ fontSize: 12.5 }}>{c.compte} <span style={small}>{c.intitule}</span></div>)}</td>
                          <td style={td}>{t(NATURES[s.nature] || NATURES.autre)}</td>
                          <td style={num}>{fmt(s.montant)}</td>
                        </tr>
                      ))}
                      {!listes.sage.length && vide(4, t('Aucune sortie Sage sans pièce GED.'))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {fiche && (
        <FichePieceCaisse key={fiche.pc?.id || fiche.sortie?.ecNo} pc={fiche.pc} sortie={fiche.sortie} busy={busy}
          onClose={() => setFiche(null)} onConfirmer={confirmer} onRetirer={retirer} />
      )}
    </div>
  );
}
