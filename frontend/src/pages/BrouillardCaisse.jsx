// frontend/src/pages/BrouillardCaisse.jsx
// Finances › Brouillard de caisse (15/12/2026) : remplace le classeur Excel
// mensuel « BROUILLARD DE CAISSE » (un onglet par jour + récapitulatif « C »).
// La recette du jour est lue dans Sage (journal CAI1) ; la caissière saisit les
// dépenses (ou les reprend des pièces de caisse de la GED) ; à la fin du mois, le
// brouillard part en signature au Directeur, avec les folios journaliers signés (FolioCaisse.jsx).
// Brouillard journalier (24/12/2026) : deux journaux, « Brouillard de caisse » et
// « Payement OM », préremplis par le folio signé, corrigés par la comptable
// d'après son papier ; chaque jour, la feuille part en signature au DG, avec la
// liste des règlements clients du jour lue dans Sage (30/12/2026).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Loader, RefreshCw, ChevronLeft, ChevronRight, FileText, Upload, Send, Plus, Trash2, Pencil, Check, X, Receipt, Lock, Unlock, BookOpen,
} from 'lucide-react';
import { brouillardCaisseAPI, caisseFolioAPI } from '../services/phpService';
import { showPdfPreview } from '../components/PdfPreviewModal';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
export const fmt = (n) => (n == null ? '' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 0 }));
export const todayIso = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10);
export const errMsg = (e, t) => e.response?.data?.message || t('Erreur serveur.');
export const jourDe = (iso) => Number(iso.slice(8));
export const fmtStamp = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export const input = { height: 32, padding: '0 10px', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13.5, minWidth: 0 };
export const btn = (primary, disabled) => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 'var(--radius-2)', fontSize: 13, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, border: primary ? 'none' : '1px solid var(--border)', background: primary ? 'var(--brand)' : 'var(--surface)', color: primary ? '#fff' : 'var(--fg)', whiteSpace: 'nowrap' });
export const iconBtn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg-muted)', cursor: 'pointer' };
export const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-3, 12px)', padding: 14 };
export const th = { padding: '7px 8px', fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', textAlign: 'left', background: 'var(--surface-2, var(--surface))' };
export const td = { padding: '6px 8px', borderBottom: '1px solid var(--border)', fontSize: 13, verticalAlign: 'middle' };
export const num = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
export const small = { fontSize: 11.5, color: 'var(--fg-subtle)' };
// La zone principale de la GED n'a pas de marge : chaque page met la sienne
// (même cadre que Suivi des commandes).
export const pageStyle = (maxWidth = 1400) => ({ display: 'flex', flexDirection: 'column', gap: 12, maxWidth, width: '100%', margin: '0 auto', padding: '20px clamp(14px, 3vw, 32px) 40px', boxSizing: 'border-box' });
// Chargement d'une page : roue centrée, comme dans les autres modules.
export const Chargement = ({ texte }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '60px 0', color: 'var(--fg-subtle)', fontSize: 13 }}>
    <Loader size={28} className="animate-spin" style={{ color: 'var(--brand)' }} />
    {texte}
  </div>
);
export const tag = (color) => ({ display: 'inline-block', fontSize: 10.5, fontWeight: 600, padding: '0 6px', borderRadius: 999, border: `1px solid ${color}`, color, marginLeft: 6, whiteSpace: 'nowrap', verticalAlign: 1 });
const ORIGINES = { sage: ['Sage', 'var(--brand)'], pc: ['PC GED', 'var(--success)'], import: ['Excel', 'var(--fg-subtle)'], folio: ['Folio signé', 'var(--success)'] };
export const ETATS_FOLIO = { ouvert: ['en préparation', 'var(--fg-subtle)'], en_signature: ['chez le DG', 'var(--warning)'], signe: ['signé', 'var(--success)'], refuse: ['refusé', 'var(--danger)'] };
const STATUTS_DOC = { pending_validation: 'en signature', approved: 'signé', rejected: 'refusé' };
const JOURNAUX = { caisse: 'Brouillard de caisse', om: 'Payement OM', regl: 'Liste des règlements' };
const ETATS_ENVOI = { en_signature: ['chez le DG', 'var(--warning)'], signe: ['visé DG', 'var(--success)'], refuse: ['refusé', 'var(--danger)'] };
/** Date de la feuille envoyée (chez le DG ou signée) qui bloque ce jour, sinon null. */
const jourBloquePar = (envois, date) => Object.entries(envois || {})
  .filter(([d, e]) => d >= date && (e.etat === 'en_signature' || e.etat === 'signe'))
  .map(([d]) => d).sort()[0] || null;

// Envoi de la feuille du jour au DG (circuit : le Directeur seul)
function SignatureJourModal({ moisId, date, journal, onClose, onDone, t }) {
  const [circuit, setCircuit] = useState(null);
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { brouillardCaisseAPI.circuit(moisId).then((r) => setCircuit(r.data)).catch((e) => setCircuit({ error: errMsg(e, t) })); }, [moisId, t]);
  const pret = circuit?.steps && circuit.steps.every((s) => s.chosenId || sel[s.key]);
  const envoyer = async () => {
    setBusy(true);
    try {
      const r = await brouillardCaisseAPI.soumettreJour(moisId, { date, journal, selections: sel });
      toast.success(r.data.message || t('Feuille envoyée au DG.'));
      onDone(r.data);
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  const jj = new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' });
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ ...card, width: 'min(500px, 100%)', padding: 18 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{t('Envoyer « {{j}} » du {{d}} au DG', { j: t(JOURNAUX[journal]), d: jj })}</h3>
        <p style={{ ...small, margin: '0 0 10px' }}>{journal === 'regl' ? t('La liste est relue dans Sage au moment de l’envoi, puis part en signature au Directeur. Vérifiez que tous les règlements du jour y sont saisis.') : t('La feuille du jour part en signature au Directeur. Tant qu’elle est chez lui ou signée, ce jour et ceux d’avant ne se modifient plus (si elle est refusée, vous la corrigez et la renvoyez).')}</p>
        {!circuit ? <div style={small}><Loader size={12} className="animate-spin" /> {t('Chargement…')}</div>
          : circuit.error ? <div style={{ color: 'var(--danger)', fontSize: 13 }}>{circuit.error}</div>
            : circuit.steps.map((s) => (
              <label key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 6 }}>
                <span style={{ width: 90 }}>{t(s.label)}</span>
                {s.holders.length === 1 ? <strong>{s.holders[0].name}</strong> : (
                  <select style={input} value={sel[s.key] || ''} onChange={(e) => setSel({ ...sel, [s.key]: e.target.value })}>
                    <option value="">{t('Choisir…')}</option>
                    {s.holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                  </select>
                )}
              </label>
            ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button type="button" style={btn(false)} onClick={onClose}>{t('Annuler')}</button>
          <button type="button" style={btn(true, !pret || busy)} disabled={!pret || busy} onClick={envoyer}>{busy ? <Loader size={14} className="animate-spin" /> : <Send size={14} />}{t('Envoyer au DG')}</button>
        </div>
      </div>
    </div>
  );
}

// Liste des règlements clients du jour (30/12/2026) : lue dans la Gestion
// commerciale de Sage, comme l'impression « Saisie des règlements clients ».
function ReglementsClients({ t, moisId, jours, jour, setJour, envois, ecrire, onEnvoyer }) {
  const [parJour, setParJour] = useState({});
  const [liste, setListe] = useState(null); // { date, ... } ou { date, erreur }
  const [relire, setRelire] = useState(0);
  const envoi = envois[jour] || null;
  const envoye = envoi && envoi.etat !== 'refuse';
  useEffect(() => {
    let actif = true;
    brouillardCaisseAPI.reglements(moisId).then((r) => { if (actif) setParJour(r.data.jours || {}); }).catch(() => { if (actif) setParJour({}); });
    return () => { actif = false; };
  }, [moisId, relire]);
  useEffect(() => {
    if (!jour) return undefined;
    let actif = true;
    setListe(null);
    brouillardCaisseAPI.reglements(moisId, jour).then((r) => { if (actif) setListe(r.data); }).catch((e) => { if (actif) setListe({ date: jour, erreur: errMsg(e, t) }); });
    return () => { actif = false; };
  }, [moisId, jour, relire, t]);
  const jj = jour ? new Date(`${jour}T00:00:00Z`) : null;
  const apercu = () => showPdfPreview({
    title: t('Liste des règlements du {{d}}', { d: jj.toLocaleDateString('fr-FR', { timeZone: 'UTC' }) }),
    fileName: `liste-reglements-${jour}.pdf`,
    load: () => brouillardCaisseAPI.jourPdf(moisId, jour, 'regl').then((r) => r.data),
  });
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
      <div style={{ ...card, padding: 0, overflow: 'hidden', flex: '1 1 280px', maxWidth: 360 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{t('Jour')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Règlements')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th></tr></thead>
          <tbody>
            {jours.map((x) => {
              const r = parJour[x.date];
              const e = envois[x.date];
              return (
                <tr key={x.date} onClick={() => setJour(x.date)} style={{ cursor: 'pointer', background: x.date === jour ? 'var(--brand-soft)' : undefined }}>
                  <td style={{ ...td, fontWeight: x.date === jour ? 700 : 500, color: r ? 'var(--fg)' : 'var(--fg-subtle)' }}>
                    {jourDe(x.date)} <span style={small}>{t(JOURS[x.jourSemaine])}</span>
                    {x.date === todayIso() && <span style={tag('var(--brand)')}>{t('auj.')}</span>}
                    {e && <span style={tag(ETATS_ENVOI[e.etat][1])}>{t(ETATS_ENVOI[e.etat][0])}</span>}
                  </td>
                  <td style={num}>{r ? fmt(r.n) : ''}</td>
                  <td style={num}>{r ? fmt(r.montant) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {jour && (
        <div style={{ ...card, flex: '3 1 420px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>
              {t('Règlements clients')} · {jj.toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })}
              {envoi && <span style={tag(ETATS_ENVOI[envoi.etat][1])}>{t(ETATS_ENVOI[envoi.etat][0])}</span>}
            </h3>
            <span style={{ flex: 1 }} />
            <button type="button" style={btn(false, !liste)} disabled={!liste} onClick={() => setRelire((n) => n + 1)}><RefreshCw size={14} />{t('Relire Sage')}</button>
            {!envoye && liste?.n > 0 && <button type="button" style={btn(false)} onClick={apercu}><FileText size={14} />{t('Aperçu')}</button>}
            {ecrire && !envoye && liste?.n > 0 && jour <= todayIso() && (
              <button type="button" style={btn(true)} onClick={onEnvoyer}><Send size={14} />{envoi ? t('Renvoyer au DG') : t('Envoyer au DG')}</button>
            )}
          </div>
          {envoi && (
            <p style={{ ...small, margin: '0 0 8px' }}>
              {t('Feuille envoyée le {{d}} par {{n}}', { d: fmtStamp(envoi.envoyeAt), n: envoi.envoyeParNom || '—' })} · <a href={`/documents/${envoi.documentId}`} style={{ color: 'var(--brand)' }}>{t('voir le document')}</a>.
            </p>
          )}
          {!liste ? <Chargement texte={t('Lecture des règlements dans Sage…')} />
            : liste.erreur ? <p style={{ color: 'var(--danger)', fontSize: 13, margin: 0 }}>{liste.erreur}</p>
              : !liste.n ? <p style={{ ...small, margin: 0 }}>{t('Aucun règlement client dans Sage ce jour-là.')}</p> : (
                <>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, marginBottom: 8 }}>
                    <span>{t('Total général')} : <strong>{fmt(liste.total)} FCFA</strong> ({t('{{n}} règlements', { n: liste.n })})</span>
                    {liste.parJournal.map((x) => <span key={x.journal} style={{ color: 'var(--fg-muted)' }}>{x.journal} : {fmt(x.montant)}</span>)}
                  </div>
                  {liste.attente > 0 && <p style={{ color: 'var(--warning)', fontSize: 12.5, margin: '0 0 8px' }}>{t('{{n}} règlement(s) à 1 FCFA : le vrai montant n’est pas encore saisi dans Sage.', { n: liste.attente })}</p>}
                  {liste.apresArret.n > 0 && <p style={{ color: 'var(--warning)', fontSize: 12.5, margin: '0 0 8px' }}>{t('{{n}} règlement(s) pour {{m}} FCFA saisis après l’arrêt de la caisse : ils sont dans cette liste, mais pas dans le folio de la caissière.', { n: liste.apresArret.n, m: fmt(liste.apresArret.montant) })}</p>}
                  <div style={{ overflow: 'auto', maxHeight: '65vh' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead><tr>{['Journal', 'Libellé', 'Référence', 'Mode'].map((x) => <th key={x} style={{ ...th, position: 'sticky', top: 0 }}>{t(x)}</th>)}<th style={{ ...th, textAlign: 'right', position: 'sticky', top: 0 }}>{t('Montant')}</th></tr></thead>
                      <tbody>
                        {liste.groupes.map((g) => (
                          <React.Fragment key={g.payeur}>
                            <tr style={{ background: 'var(--surface-2)' }}>
                              <td colSpan={4} style={{ ...td, fontWeight: 600 }}>{g.nom || '—'} <span style={small}>{g.payeur}</span></td>
                              <td style={{ ...num, fontWeight: 700 }}>{fmt(g.total)}</td>
                            </tr>
                            {g.lignes.map((l, i) => (
                              <tr key={i}><td style={td}>{l.journal}</td><td style={td}>{l.libelle}</td><td style={td}>{l.reference}</td><td style={td}>{l.mode}</td><td style={num}>{fmt(l.montant)}</td></tr>
                            ))}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
        </div>
      )}
    </div>
  );
}

function Tuile({ label, valeur, couleur, children }) {
  return (
    <div style={{ ...card, padding: '10px 12px', minWidth: 0 }}>
      <div style={small}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 700, color: couleur || 'var(--fg)', fontVariantNumeric: 'tabular-nums' }}>{valeur}</div>
      {children}
    </div>
  );
}

// Formulaire d'une opération (ajout ou modification)
export function FormLigne({ initial, date, onSave, onCancel, t, busy, sansCode = false }) {
  const [f, setF] = useState(() => ({ type: 'depense', libelle: '', piece: '', codeCompta: '', montant: '', ...(initial || {}) }));
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const ok = f.libelle.trim() && Number(String(f.montant).replace(/\s/g, '')) > 0;
  const submit = (e) => { e.preventDefault(); if (ok && !busy) onSave({ ...f, date, montant: String(f.montant).replace(/\s/g, '') }); };
  return (
    <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: sansCode ? '110px 90px minmax(160px, 1fr) 120px auto' : '110px 90px minmax(160px, 1fr) 80px 120px auto', gap: 6, alignItems: 'center', padding: '8px 0' }}>
      <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} style={input} aria-label={t('Type')}>
        <option value="depense">{t('Dépense')}</option>
        <option value="recette">{t('Recette')}</option>
      </select>
      <input value={f.piece || ''} onChange={(e) => setF({ ...f, piece: e.target.value })} placeholder={t('N° pièce')} style={input} maxLength={40} />
      <input ref={ref} value={f.libelle} onChange={(e) => setF({ ...f, libelle: e.target.value })} placeholder={t('Libellé (ex. WINA (mission))')} style={input} maxLength={200} />
      {!sansCode && <input value={f.codeCompta || ''} onChange={(e) => setF({ ...f, codeCompta: e.target.value })} placeholder={t('Code')} style={input} maxLength={20} />}
      <input value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value.replace(/[^\d\s]/g, '') })} placeholder={t('Montant')} inputMode="numeric" style={{ ...input, textAlign: 'right' }} />
      <span style={{ display: 'flex', gap: 4 }}>
        <button type="submit" style={btn(true, !ok || busy)} disabled={!ok || busy}><Check size={14} />{initial ? t('Enregistrer') : t('Ajouter')}</button>
        {onCancel && <button type="button" style={btn(false)} onClick={onCancel}><X size={14} /></button>}
      </span>
    </form>
  );
}

// Pièces de caisse de la GED du jour (et des 7 jours avant) à reprendre
export function PiecesCaisse({ moisId, folioId, date, version, onPick, onClose, t }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    const req = folioId ? caisseFolioAPI.piecesCaisse(folioId) : brouillardCaisseAPI.piecesCaisse(moisId, date);
    req.then((r) => setData(r.data.pieces)).catch((e) => { toast.error(errMsg(e, t)); setData([]); });
  }, [moisId, folioId, date, version, t]);
  return (
    <div style={{ ...card, marginTop: 8, background: 'var(--surface-2, var(--surface))' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong style={{ fontSize: 13 }}>{t('Pièces de caisse de la GED (du {{a}} au {{b}})', { a: new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 86400000).toLocaleDateString('fr-FR', { timeZone: 'UTC' }), b: new Date(`${date}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) })}</strong>
        <button type="button" style={iconBtn} onClick={onClose} aria-label={t('Fermer')}><X size={14} /></button>
      </div>
      {!data ? <div style={small}><Loader size={12} className="animate-spin" /> {t('Chargement…')}</div>
        : !data.length ? <div style={small}>{t('Aucune pièce de caisse datée de ces jours dans la GED.')}</div>
          : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id}>
                    <td style={td}><strong style={{ color: 'var(--brand)' }}>{p.numero || t('Sans numéro')}</strong><div style={small}>{new Date(`${p.date}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}</div></td>
                    <td style={td}>{p.beneficiaire || '—'}{p.objet && <div style={small}>{p.objet}</div>}</td>
                    <td style={num}>{fmt(p.montant)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>
                      {p.repriseLe
                        ? <span style={small}>{t('déjà reprise ({{d}})', { d: new Date(`${p.repriseLe}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) })}</span>
                        : <button type="button" style={btn(false)} onClick={() => onPick(p)}><Plus size={13} />{t('Reprendre')}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
    </div>
  );
}

function ImportModal({ onClose, onDone, t }) {
  const [file, setFile] = useState(null);
  const [apercu, setApercu] = useState(null);
  const [busy, setBusy] = useState(false);
  const lire = async (f) => {
    setFile(f); setApercu(null);
    if (!f) return;
    setBusy(true);
    try { setApercu((await brouillardCaisseAPI.importer(f)).data.apercu); } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  const appliquer = async () => {
    setBusy(true);
    try {
      const r = await brouillardCaisseAPI.importer(file, { appliquer: true, remplacer: !!apercu.existant?.lignes });
      toast.success(t('Brouillard de {{m}} importé.', { m: apercu.libelle.toLowerCase() }));
      onDone(r.data);
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ ...card, width: 'min(560px, 100%)', padding: 18 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{t('Importer un brouillard Excel')}</h3>
        <p style={{ ...small, margin: '0 0 12px' }}>{t('Classeur « BROUILLARD DE CAISSE » (un onglet par jour), au format .xls ou .xlsx.')}</p>
        <input type="file" accept=".xls,.xlsx,.xlsm" onChange={(e) => lire(e.target.files?.[0] || null)} />
        {busy && !apercu && <div style={{ ...small, marginTop: 10 }}><Loader size={12} className="animate-spin" /> {t('Lecture du classeur…')}</div>}
        {apercu && (
          <div style={{ marginTop: 12, fontSize: 13, display: 'grid', gap: 4 }}>
            <div><strong>{apercu.libelle}</strong> · {t('{{n}} onglets de jours, {{l}} opérations', { n: apercu.jours, l: apercu.lignes })}{apercu.caissier ? ` · ${t('Caissier')} : ${apercu.caissier}` : ''}</div>
            <div>{t('Report d’ouverture')} : <strong>{fmt(apercu.soldeOuverture)}</strong> · {t('Recettes')} : <strong>{fmt(apercu.recettes)}</strong> · {t('Dépenses')} : <strong>{fmt(apercu.depenses)}</strong> · {t('Solde final')} : <strong>{fmt(apercu.soldeFinal)}</strong></div>
            {apercu.avertissements.map((a) => <div key={a} style={{ color: 'var(--warning)' }}>{a}</div>)}
            {apercu.existant?.lignes > 0 && <div style={{ color: 'var(--danger)', fontWeight: 600 }}>{t('Le brouillard de ce mois existe déjà avec {{n}} ligne(s) : elles seront remplacées par celles du fichier.', { n: apercu.existant.lignes })}</div>}
            {apercu.existant?.statut === 'cloture' && <div style={{ color: 'var(--danger)', fontWeight: 600 }}>{t('Ce mois est clôturé : il ne peut pas être remplacé.')}</div>}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" style={btn(false)} onClick={onClose}>{t('Annuler')}</button>
          <button type="button" style={btn(true, !apercu || busy || apercu.existant?.statut === 'cloture')} disabled={!apercu || busy || apercu.existant?.statut === 'cloture'} onClick={appliquer}>
            {busy ? <Loader size={14} className="animate-spin" /> : <Upload size={14} />}{apercu?.existant?.lignes ? t('Remplacer') : t('Importer')}
          </button>
        </div>
      </div>
    </div>
  );
}

function SignatureModal({ data, onClose, onDone, t }) {
  const [circuit, setCircuit] = useState(null);
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);
  const m = data.mois;
  const dernier = new Date(Date.UTC(m.annee, m.mois, 0)).toISOString().slice(0, 10);
  const avantFin = todayIso() <= dernier;
  useEffect(() => { brouillardCaisseAPI.circuit(m.id).then((r) => setCircuit(r.data)).catch((e) => setCircuit({ error: errMsg(e, t) })); }, [m.id, t]);
  const pret = circuit?.steps && circuit.steps.every((s) => s.chosenId || sel[s.key]);
  const envoyer = async () => {
    setBusy(true);
    try {
      const r = await brouillardCaisseAPI.soumettre(m.id, { selections: sel, avantFinDuMois: avantFin });
      toast.success(r.data.message || t('Brouillard envoyé en signature.'));
      onDone(r.data);
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ ...card, width: 'min(520px, 100%)', padding: 18 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{t('Clôturer {{m}} et envoyer en signature', { m: m.libelle.toLowerCase() })}</h3>
        <p style={{ ...small, margin: '0 0 10px' }}>{t('Le brouillard est arrêté (plus de modification) et son PDF, avec les folios signés du mois, part en signature au Directeur. Solde de fin de mois : {{s}} FCFA.', { s: fmt(data.totaux.soldeFinal) })}</p>
        {avantFin && <p style={{ color: 'var(--warning)', fontSize: 13, fontWeight: 600, margin: '0 0 10px' }}>{t('Attention : le mois n’est pas terminé.')}</p>}
        {!circuit ? <div style={small}><Loader size={12} className="animate-spin" /> {t('Chargement…')}</div>
          : circuit.error ? <div style={{ color: 'var(--danger)', fontSize: 13 }}>{circuit.error}</div>
            : circuit.steps.map((s, i) => (
              <label key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 6 }}>
                <span style={{ width: 110 }}>{i + 1}. {t(s.label)}</span>
                {s.holders.length === 1 ? <strong>{s.holders[0].name}</strong> : (
                  <select style={input} value={sel[s.key] || ''} onChange={(e) => setSel({ ...sel, [s.key]: e.target.value })}>
                    <option value="">{t('Choisir…')}</option>
                    {s.holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                  </select>
                )}
              </label>
            ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button type="button" style={btn(false)} onClick={onClose}>{t('Annuler')}</button>
          <button type="button" style={btn(true, !pret || busy)} disabled={!pret || busy} onClick={envoyer}>{busy ? <Loader size={14} className="animate-spin" /> : <Send size={14} />}{t('Envoyer en signature')}</button>
        </div>
      </div>
    </div>
  );
}

export default function BrouillardCaisse() {
  const { t } = useTranslation();
  const [periode, setPeriode] = useState(() => { const d = todayIso(); return { annee: Number(d.slice(0, 4)), mois: Number(d.slice(5, 7)) }; });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [jour, setJour] = useState(null);
  const [onglet, setOnglet] = useState('jours');
  const [busy, setBusy] = useState(false);
  const [edition, setEdition] = useState(null); // id de la ligne modifiée
  const [ajout, setAjout] = useState(false);
  const [pcOuvert, setPcOuvert] = useState(false);
  const [importOuvert, setImportOuvert] = useState(false);
  const [signatureOuverte, setSignatureOuverte] = useState(false);
  const [envoiJour, setEnvoiJour] = useState(false);
  const [journal, setJournal] = useState('caisse');
  const [ouverture, setOuverture] = useState({ solde: '', soldeOm: '', caissier: '' });

  const appliquer = useCallback((d) => {
    setData(d);
    if (d.sage && !d.sage.ok) toast.error(t('Recettes Sage non lues : {{m}}', { m: d.sage.message }));
    if (!d.existe) setOuverture({ solde: d.soldePropose != null ? String(d.soldePropose) : '', soldeOm: d.soldeProposeOm != null ? String(d.soldeProposeOm) : '', caissier: '' });
  }, [t]);

  const charger = useCallback(async ({ sage = false } = {}) => {
    setLoading(true);
    try { appliquer((await brouillardCaisseAPI.get(periode.annee, periode.mois, { sage })).data); } catch (e) { toast.error(errMsg(e, t)); setData(null); } finally { setLoading(false); }
  }, [periode, appliquer, t]);
  useEffect(() => { charger(); }, [charger]);

  // Jour sélectionné : aujourd'hui dans le mois en cours, sinon le dernier jour avec des opérations
  useEffect(() => {
    if (!data?.existe) { setJour(null); return; }
    setJour((j) => {
      if (j && data.jours.some((x) => x.date === j)) return j;
      const auj = todayIso();
      if (data.jours.some((x) => x.date === auj)) return auj;
      return [...data.jours].reverse().find((x) => x.lignes.length)?.date || data.jours[0].date;
    });
  }, [data]);
  useEffect(() => { setAjout(false); setEdition(null); setPcOuvert(false); }, [jour, journal]);

  const go = (delta) => setPeriode(({ annee, mois }) => { const m0 = mois - 1 + delta; return { annee: annee + Math.floor(m0 / 12), mois: ((m0 % 12) + 12) % 12 + 1 }; });
  const ecrire = !!data?.droits?.ecrire;
  const ouvert = data?.existe && data.mois.statut === 'ouvert';
  const peutModifier = ecrire && ouvert;
  // Journal affiché : brouillard de caisse ou payement OM
  const vue = data?.existe ? (journal === 'om' ? data.om : data) : null;
  const envois = data?.envois?.[journal] || {};
  const j = useMemo(() => vue?.jours?.find((x) => x.date === jour) || null, [vue, jour]);
  const envoi = j ? envois[j.date] : null;
  const bloque = j ? jourBloquePar(envois, j.date) : null;
  const modifiableJour = peutModifier && !bloque;

  const action = async (fn, msg) => {
    setBusy(true);
    try { const r = await fn(); appliquer(r.data); if (msg) toast.success(msg); return true; } catch (e) { toast.error(errMsg(e, t)); return false; } finally { setBusy(false); }
  };

  const ouvrirMois = () => action(() => brouillardCaisseAPI.creer({ annee: periode.annee, mois: periode.mois, soldeOuverture: ouverture.solde.replace(/\s/g, '') || 0, soldeOuvertureOm: ouverture.soldeOm.replace(/\s/g, '') || 0, caissierNom: ouverture.caissier }), t('Brouillard ouvert.'));
  const apercuJour = () => showPdfPreview({
    title: t('{{j}} du {{d}}', { j: t(JOURNAUX[journal]), d: new Date(`${j.date}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) }),
    fileName: `${journal === 'om' ? 'payement-om' : 'brouillard-caisse'}-${j.date}.pdf`,
    load: () => brouillardCaisseAPI.jourPdf(data.mois.id, j.date, journal).then((r) => r.data),
  });
  const apercuPdf = () => showPdfPreview({
    title: t('Brouillard de caisse {{m}}', { m: data.mois.libelle.toLowerCase() }),
    fileName: `brouillard-caisse-${data.mois.annee}-${String(data.mois.mois).padStart(2, '0')}.pdf`,
    load: () => brouillardCaisseAPI.pdf(data.mois.id).then((r) => r.data),
  });
  const modifierReport = async () => {
    const cle = journal === 'om' ? 'soldeOuvertureOm' : 'soldeOuverture';
    const v = window.prompt(journal === 'om' ? t('Report OM au 1er du mois (FCFA)') : t('Report d’ouverture (solde au 1er du mois, FCFA)'), String(data.mois[cle]));
    if (v == null) return;
    await action(() => brouillardCaisseAPI.maj(data.mois.id, { [cle]: v.replace(/\s/g, '') }), t('Report modifié.'));
  };
  const supprimerBrouillard = async () => {
    const extra = data.document && !['approved', 'rejected'].includes(data.document.status) ? ' ' + t('Le circuit de signature en cours sera arrêté.') : '';
    if (!window.confirm(t('Supprimer définitivement le brouillard de {{m}} et ses {{n}} ligne(s) ?', { m: data.mois.libelle.toLowerCase(), n: data.jours.reduce((s, x) => s + x.lignes.length, 0) }) + extra)) return;
    setBusy(true);
    try { const r = await brouillardCaisseAPI.supprimer(data.mois.id); toast.success(r.data?.message || t('Brouillard supprimé.')); await charger(); }
    catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  const rouvrir = async () => {
    if (!window.confirm(t('Rouvrir ce brouillard pour le corriger ? Le document en signature sera arrêté.'))) return;
    await action(() => brouillardCaisseAPI.rouvrir(data.mois.id), t('Brouillard rouvert.'));
  };

  const titre = `${MOIS[periode.mois - 1]} ${periode.annee}`;

  return (
    <div className="animate-pageFade" style={pageStyle(1280)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}><BookOpen size={20} />{t('Brouillard de caisse')}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
          <button type="button" style={iconBtn} onClick={() => go(-1)} aria-label={t('Mois précédent')}><ChevronLeft size={15} /></button>
          <strong style={{ minWidth: 130, textAlign: 'center', textTransform: 'capitalize' }}>{titre}</strong>
          <button type="button" style={iconBtn} onClick={() => go(1)} aria-label={t('Mois suivant')}><ChevronRight size={15} /></button>
        </div>
        <span style={{ flex: 1 }} />
        {data?.existe && ouvert && ecrire && <button type="button" style={btn(false, busy)} disabled={busy} onClick={() => action(() => brouillardCaisseAPI.actualiserSage(data.mois.id), t('Recettes relues dans Sage.'))}><RefreshCw size={14} />{t('Actualiser Sage')}</button>}
        {data?.existe && <button type="button" style={btn(false)} onClick={apercuPdf}><FileText size={14} />{t('Aperçu PDF')}</button>}
        {ecrire && <button type="button" style={btn(false)} onClick={() => setImportOuvert(true)}><Upload size={14} />{t('Importer Excel')}</button>}
        {data?.existe && ouvert && ecrire && <button type="button" style={btn(true, busy)} disabled={busy} onClick={() => setSignatureOuverte(true)}><Send size={14} />{t('Clôturer et envoyer')}</button>}
      </div>

      {loading && !data && <Chargement texte={t('Chargement…')} />}

      {data && !data.existe && (
        <div style={{ ...card, maxWidth: 560 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>{t('Aucun brouillard pour {{m}}', { m: titre })}</h3>
          {ecrire ? (
            <>
              <p style={{ ...small, margin: '0 0 10px' }}>{data.soldePropose != null ? t('Le report reprend le solde de fin du mois précédent.') : t('Indiquez le solde de la caisse au 1er du mois (report).')} {t('Les recettes du jour seront lues dans Sage (journal CAI1).')}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: 'var(--fg-muted)' }}>{t('Report d’ouverture (FCFA)')}
                  <input style={{ ...input, textAlign: 'right', width: 160 }} inputMode="numeric" value={ouverture.solde} onChange={(e) => setOuverture({ ...ouverture, solde: e.target.value.replace(/[^\d\s]/g, '') })} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: 'var(--fg-muted)' }}>{t('Report OM (FCFA)')}
                  <input style={{ ...input, textAlign: 'right', width: 140 }} inputMode="numeric" value={ouverture.soldeOm} onChange={(e) => setOuverture({ ...ouverture, soldeOm: e.target.value.replace(/[^\d\s]/g, '') })} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: 'var(--fg-muted)' }}>{t('Caissier(ère)')}
                  <input style={{ ...input, width: 180 }} value={ouverture.caissier} placeholder={t('Vous, par défaut')} onChange={(e) => setOuverture({ ...ouverture, caissier: e.target.value })} />
                </label>
                <button type="button" style={btn(true, busy)} disabled={busy} onClick={ouvrirMois}>{busy ? <Loader size={14} className="animate-spin" /> : <Plus size={14} />}{t('Ouvrir le brouillard')}</button>
              </div>
            </>
          ) : <p style={{ ...small, margin: 0 }}>{t('La caissière (poste « Brouillard de caisse ») ne l’a pas encore ouvert.')}</p>}
        </div>
      )}

      {data?.existe && (
        <>
          <div role="tablist" aria-label={t('Journal')} style={{ display: 'flex', gap: 4 }}>
            {Object.entries(JOURNAUX).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={journal === k} onClick={() => setJournal(k)} style={{ ...btn(journal === k), height: 30 }}>{t(l)}</button>
            ))}
          </div>

          {journal === 'regl' && (
            <ReglementsClients t={t} moisId={data.mois.id} jours={data.jours} jour={jour} setJour={setJour} envois={envois} ecrire={ecrire} onEnvoyer={() => setEnvoiJour(true)} />
          )}

          {journal !== 'regl' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            <Tuile label={journal === 'om' ? t('Report OM au 1er') : t('Report au 1er')} valeur={fmt(vue.totaux.soldeOuverture)}>
              {peutModifier && <button type="button" onClick={modifierReport} style={{ ...small, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand)' }}>{t('Modifier')}</button>}
            </Tuile>
            <Tuile label={t('Recettes du mois')} valeur={fmt(vue.totaux.recettes)} couleur="var(--success)">{journal === 'caisse' && <div style={small}>{t('moyenne {{m}} / jour encaissé', { m: fmt(vue.totaux.moyenneRecettes) })}</div>}</Tuile>
            <Tuile label={t('Dépenses du mois')} valeur={fmt(vue.totaux.depenses)} couleur="var(--danger)" />
            <Tuile label={journal === 'om' ? t('Solde OM') : t('Solde de caisse')} valeur={fmt(vue.totaux.soldeFinal)} couleur={vue.totaux.soldeFinal < 0 ? 'var(--danger)' : 'var(--fg)'} />
          </div>}

          <div style={{ ...small, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <span>{t('Caissier')} : <strong style={{ color: 'var(--fg)' }}>{data.mois.caissierNom || '—'}</strong></span>
            {data.mois.importeDe && <span>{t('Repris du classeur')} « {data.mois.importeDe} »</span>}
            {data.mois.sageLuAt && !data.mois.importeDe && <span>{t('Recettes lues dans Sage le {{d}}', { d: fmtStamp(data.mois.sageLuAt) })}</span>}
            {data.mois.statut === 'cloture' && (
              <span style={{ color: 'var(--fg)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Lock size={12} />{t('Clôturé le {{d}} par {{n}}', { d: fmtStamp(data.mois.clotureAt), n: data.mois.clotureParNom || '—' })}
                {data.document && <> · <a href={`/documents/${data.document.id}`} style={{ color: 'var(--brand)' }}>{t('document')} {t(STATUTS_DOC[data.document.status] || data.document.status)}</a></>}
                {ecrire && data.document?.status !== 'approved' && <button type="button" style={{ ...btn(false), height: 24, marginLeft: 6 }} onClick={rouvrir}><Unlock size={12} />{t('Rouvrir')}</button>}
              </span>
            )}
            {data.droits?.supprimer && (
              <button type="button" disabled={busy} onClick={supprimerBrouillard} title={t('Superadmin : supprime le mois et toutes ses lignes')}
                style={{ ...btn(false), height: 24, marginLeft: 'auto', color: 'var(--danger)', borderColor: 'var(--danger)' }}>
                <Trash2 size={12} />{t('Supprimer le brouillard')}
              </button>
            )}
          </div>

          {journal !== 'regl' && <div style={{ display: 'flex', gap: 4 }}>
            {[['jours', 'Jours'], ...(journal === 'caisse' ? [['semaines', 'Récapitulatif par semaine']] : [])].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setOnglet(k)} style={{ ...btn(onglet === k), height: 28 }}>{t(l)}</button>
            ))}
          </div>}

          {onglet === 'semaines' && journal === 'caisse' && (
            <div style={{ ...card, overflowX: 'auto' }}>
              {[['recettes', 'État des recettes par jour et par semaine', 'totalRecettes'], ['depenses', 'État des dépenses par jour et par semaine', 'totalDepenses']].map(([cle, titreEtat, tot]) => (
                <div key={cle} style={{ marginBottom: 16 }}>
                  <strong style={{ fontSize: 13 }}>{t(titreEtat)}</strong>
                  <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
                    <thead><tr><th style={th}>{t('Semaine')}</th>{JOURS.map((x) => <th key={x} style={{ ...th, textAlign: 'right' }}>{t(x)}</th>)}<th style={{ ...th, textAlign: 'right' }}>{t('Total')}</th></tr></thead>
                    <tbody>
                      {data.semaines.map((s) => (
                        <tr key={s.numero}>
                          <td style={td}>{t('Semaine {{n}}', { n: s.numero })} <span style={small}>({jourDe(s.du)}-{jourDe(s.au)})</span></td>
                          {s[cle].map((v, i) => <td key={i} style={num}>{v ? fmt(v) : ''}</td>)}
                          <td style={{ ...num, fontWeight: 700 }}>{fmt(s[tot])}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          {journal !== 'regl' && (onglet === 'jours' || journal === 'om') && (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 360px) minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
              <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>{t('Jour')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Recettes')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Dépenses')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Solde')}</th></tr></thead>
                  <tbody>
                    {vue.jours.map((x) => {
                      const sel = x.date === jour;
                      const vide = !x.lignes.length;
                      return (
                        <tr key={x.date} onClick={() => setJour(x.date)} style={{ cursor: 'pointer', background: sel ? 'var(--brand-soft)' : undefined }}>
                          <td style={{ ...td, fontWeight: sel ? 700 : 500, color: vide ? 'var(--fg-subtle)' : 'var(--fg)' }}>
                            {jourDe(x.date)} <span style={small}>{t(JOURS[x.jourSemaine])}</span>
                            {x.date === todayIso() && <span style={tag('var(--brand)')}>{t('auj.')}</span>}
                            {x.chome && vide && <span style={small} title={t('La caisse est fermée : les recettes sont comptées le jour ouvré suivant.')}> · {t(x.jourSemaine >= 5 ? 'week-end' : 'férié')}</span>}
                            {envois[x.date] ? <span title={t('Feuille du jour envoyée au DG')} style={tag(ETATS_ENVOI[envois[x.date].etat][1])}>{t(ETATS_ENVOI[envois[x.date].etat][0])}</span>
                              : data.folios?.[x.date] && <span title={t('Folio de la caisse')} style={tag(ETATS_FOLIO[data.folios[x.date].etat][1])}>{t(ETATS_FOLIO[data.folios[x.date].etat][0])}</span>}
                          </td>
                          <td style={{ ...num, color: 'var(--success)' }}>{x.recettes ? fmt(x.recettes) : ''}</td>
                          <td style={{ ...num, color: 'var(--danger)' }}>{x.depenses ? fmt(x.depenses) : ''}</td>
                          <td style={{ ...num, color: x.solde < 0 ? 'var(--danger)' : vide ? 'var(--fg-subtle)' : 'var(--fg)' }}>{fmt(x.solde)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {j && (
                <div style={card}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>
                      {t('Folio N° {{n}}', { n: jourDe(j.date) })} · <span style={{ textTransform: 'capitalize' }}>{new Date(`${j.date}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })}</span>
                      {envoi && <span style={tag(ETATS_ENVOI[envoi.etat][1])}>{t(ETATS_ENVOI[envoi.etat][0])}</span>}
                    </h3>
                    <span style={{ flex: 1 }} />
                    <button type="button" style={btn(false)} onClick={apercuJour}><FileText size={14} />{t('Feuille du jour')}</button>
                    {modifiableJour && journal === 'caisse' && <button type="button" style={btn(false)} onClick={() => { setPcOuvert(!pcOuvert); setAjout(false); }}><Receipt size={14} />{t('Pièces de caisse GED')}</button>}
                    {modifiableJour && <button type="button" style={btn(false)} onClick={() => { setAjout(true); setEdition(null); setPcOuvert(false); }}><Plus size={14} />{t('Opération')}</button>}
                    {peutModifier && (!envoi || envoi.etat === 'refuse') && j.date <= todayIso() && (
                      <button type="button" style={btn(true, busy)} disabled={busy} onClick={() => setEnvoiJour(true)}><Send size={14} />{envoi ? t('Renvoyer au DG') : t('Envoyer au DG')}</button>
                    )}
                  </div>
                  {(envoi || bloque) && (
                    <p style={{ ...small, margin: '0 0 8px' }}>
                      {envoi && <>{t('Feuille envoyée le {{d}} par {{n}}', { d: fmtStamp(envoi.envoyeAt), n: envoi.envoyeParNom || '—' })} · <a href={`/documents/${envoi.documentId}`} style={{ color: 'var(--brand)' }}>{t('voir le document')}</a>. </>}
                      {bloque && (bloque === j.date ? t('Elle est chez le DG ou signée : ce jour ne se modifie plus.') : t('La feuille du {{d}} est chez le DG ou signée : ce jour (son report) ne se modifie plus.', { d: new Date(`${bloque}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) }))}
                    </p>
                  )}
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={th}>{t('N° pièce')}</th><th style={th}>{t('Libellé des opérations')}</th>{journal === 'caisse' && <th style={th}>{t('Code')}</th>}
                          <th style={{ ...th, textAlign: 'right' }}>{t('Recettes')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Dépenses')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Solde')}</th>
                          {modifiableJour && <th style={th} />}
                        </tr>
                      </thead>
                      <tbody>
                        <tr style={{ background: 'var(--surface-2, transparent)' }}>
                          <td style={td}>D</td><td style={{ ...td, fontWeight: 600 }}>{jourDe(j.date) === 1 ? t('Report du mois précédent') : t('Report du {{n}}', { n: jourDe(j.date) - 1 })}</td>{journal === 'caisse' && <td style={td} />}
                          <td style={num} /><td style={num} /><td style={{ ...num, fontWeight: 600 }}>{fmt(j.report)}</td>{modifiableJour && <td style={td} />}
                        </tr>
                        {j.lignes.map((l) => (edition === l.id ? (
                          <tr key={l.id}><td colSpan={7} style={td}>
                            <FormLigne t={t} date={j.date} busy={busy} sansCode={journal === 'om'} initial={{ type: l.type, libelle: l.libelle, piece: l.piece || '', codeCompta: l.codeCompta || '', montant: String(l.montant) }}
                              onCancel={() => setEdition(null)}
                              onSave={async (v) => { if (await action(() => brouillardCaisseAPI.modifierLigne(l.id, v))) setEdition(null); }} />
                          </td></tr>
                        ) : (
                          <tr key={l.id}>
                            <td style={td}>{l.piece || (l.origine === 'sage' ? 'D' : '')}</td>
                            <td style={td}>{l.libelle}{ORIGINES[l.origine] && <span style={tag(ORIGINES[l.origine][1])}>{ORIGINES[l.origine][0]}</span>}</td>
                            {journal === 'caisse' && <td style={td}>{l.codeCompta || ''}</td>}
                            <td style={{ ...num, color: 'var(--success)' }}>{l.type === 'recette' ? fmt(l.montant) : ''}</td>
                            <td style={{ ...num, color: 'var(--danger)' }}>{l.type === 'depense' ? fmt(l.montant) : ''}</td>
                            <td style={{ ...num, color: l.solde < 0 ? 'var(--danger)' : 'var(--fg)' }}>{fmt(l.solde)}</td>
                            {modifiableJour && (
                              <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                                <button type="button" style={iconBtn} title={l.origine === 'folio' || l.origine === 'sage' ? t('Corriger d’après le papier') : t('Modifier')} onClick={() => { setEdition(l.id); setAjout(false); }}><Pencil size={13} /></button>
                                {l.origine !== 'sage' && <>{' '}<button type="button" style={iconBtn} title={t('Supprimer')} onClick={() => { if (window.confirm(t('Supprimer « {{l}} » ?', { l: l.libelle }))) action(() => brouillardCaisseAPI.supprimerLigne(l.id)); }}><Trash2 size={13} /></button></>}
                              </td>
                            )}
                          </tr>
                        )))}
                        <tr style={{ background: 'var(--surface-2, transparent)' }}>
                          <td style={td} /><td style={{ ...td, fontWeight: 700 }}>{t('Totaux du {{n}}', { n: jourDe(j.date) })}</td>{journal === 'caisse' && <td style={td} />}
                          <td style={{ ...num, fontWeight: 700, color: 'var(--success)' }}>{fmt(j.recettes)}</td>
                          <td style={{ ...num, fontWeight: 700, color: 'var(--danger)' }}>{fmt(j.depenses)}</td>
                          <td style={{ ...num, fontWeight: 700 }}>{fmt(j.solde)}</td>{modifiableJour && <td style={td} />}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {journal === 'caisse' && !j.lignes.some((l) => l.type === 'recette' && (l.origine === 'sage' || /^recette du/i.test(l.libelle))) && (
                    <p style={{ ...small, margin: '8px 0 0' }}>{t('Pas de recette du jour pour ce jour (ni folio signé, ni Sage).')}</p>
                  )}
                  {data.folios?.[j.date] && (
                    <p style={{ ...small, margin: '8px 0 0' }}>
                      {t('Folio de la caisse')} : <span style={tag(ETATS_FOLIO[data.folios[j.date].etat][1])}>{t(ETATS_FOLIO[data.folios[j.date].etat][0])}</span>
                      {data.folios[j.date].documentId && <> · <a href={`/documents/${data.folios[j.date].documentId}`} style={{ color: 'var(--brand)' }}>{t('voir le document')}</a></>}
                      {data.folios[j.date].etat === 'signe' && <> · {t('ses lignes sont reprises ici ; corrigez-les d’après votre papier si besoin.')}</>}
                    </p>
                  )}
                  {ajout && modifiableJour && (
                    <FormLigne t={t} date={j.date} busy={busy} sansCode={journal === 'om'} onCancel={() => setAjout(false)}
                      onSave={async (v) => { if (await action(() => brouillardCaisseAPI.ajouterLigne(data.mois.id, { ...v, journal }), t('Opération ajoutée.'))) setAjout(false); }} />
                  )}
                  {pcOuvert && modifiableJour && journal === 'caisse' && (
                    <PiecesCaisse t={t} moisId={data.mois.id} date={j.date} version={j.lignes.length} onClose={() => setPcOuvert(false)}
                      onPick={(p) => action(() => brouillardCaisseAPI.ajouterLigne(data.mois.id, { date: j.date, type: 'depense', documentId: p.id }), t('Pièce de caisse reprise.'))} />
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {importOuvert && <ImportModal t={t} onClose={() => setImportOuvert(false)} onDone={(d) => { setImportOuvert(false); setPeriode({ annee: d.mois.annee, mois: d.mois.mois }); appliquer(d); }} />}
      {envoiJour && j && data?.existe && <SignatureJourModal t={t} moisId={data.mois.id} date={j.date} journal={journal} onClose={() => setEnvoiJour(false)} onDone={(d) => { setEnvoiJour(false); appliquer(d); }} />}
      {signatureOuverte && data?.existe && <SignatureModal t={t} data={data} onClose={() => setSignatureOuverte(false)} onDone={(d) => { setSignatureOuverte(false); appliquer(d); }} />}
    </div>
  );
}
