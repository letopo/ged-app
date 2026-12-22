// frontend/src/pages/FolioCaisse.jsx
// Finances › Folio de caisse (15/12/2026) : le folio du jour de la caissière, sur le
// modèle papier « CAISSE DU JJ MM AAAA ». Recettes par rubrique lues dans Sage
// Gescom (CAI1 + OM), recettes manuelles et dépenses (ou pièces de caisse de la
// GED), payements OM, versements déjà faits (ex. la pharmacie au DG le
// week-end), versement net ; envoyé au DG pour signature. Une fois
// signé, le folio est repris dans le brouillard mensuel de la comptable.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  Loader, RefreshCw, ChevronLeft, ChevronRight, FileText, Send, Plus, Trash2, Pencil, Receipt, Unlock, ClipboardList, Lock,
} from 'lucide-react';
import { caisseFolioAPI } from '../services/phpService';
import { showPdfPreview } from '../components/PdfPreviewModal';
import {
  fmt, todayIso, errMsg, jourDe, fmtStamp, input, btn, iconBtn, card, th, td, num, small, tag, FormLigne, PiecesCaisse, ETATS_FOLIO,
} from './BrouillardCaisse';

const decaler = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const longue = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const JOURS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
// Heure locale de Douala (UTC+1) d'un instant → « HH:MM »
const hhmm = (d) => new Date(new Date(d).getTime() + 3600 * 1000).toISOString().slice(11, 16);
const jj = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

function EnvoiModal({ data, onClose, onDone, t }) {
  const [circuit, setCircuit] = useState(null);
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);
  // Heure d'arrêt de la caisse : celle déjà donnée, sinon maintenant si le folio est celui du jour
  const [arret, setArret] = useState(() => (data.folio.arretAt ? hhmm(data.folio.arretAt) : data.date === todayIso() ? hhmm(Date.now()) : ''));
  useEffect(() => { caisseFolioAPI.circuit().then((r) => setCircuit(r.data)).catch((e) => setCircuit({ error: errMsg(e, t) })); }, [t]);
  const pret = /^\d{2}:\d{2}$/.test(arret) && circuit?.steps && circuit.steps.every((s) => s.chosenId || sel[s.key]);
  const envoyer = async () => {
    setBusy(true);
    try {
      const r = await caisseFolioAPI.soumettre(data.folio.id, { selections: sel, arret });
      toast.success(r.data.message || t('Folio et relevé envoyés au DG.'));
      onDone(r.data);
    } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ ...card, width: 'min(500px, 100%)', padding: 18 }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{t('Envoyer le folio et le relevé du {{d}} au DG', { d: data.date.split('-').reverse().join('/') })}</h3>
        <p style={{ ...small, margin: '0 0 6px' }}>{t('Le folio est arrêté (plus de modification). Deux documents partent ensemble en signature chez le DG :')}</p>
        <ul style={{ ...small, margin: '0 0 10px', paddingLeft: 18 }}>
          <li>{t('le folio de caisse (versement net : {{v}} FCFA) ;', { v: fmt(data.totaux.versementNet) })}</li>
          <li>{t('le relevé de caisse (total des rubriques : {{v}} FCFA).', { v: fmt(data.releve?.total || 0) })}</li>
        </ul>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '0 0 4px' }}>
          <span style={{ width: 150, fontWeight: 600 }}>{t('Caisse arrêtée à')}</span>
          <input type="time" value={arret} onChange={(e) => setArret(e.target.value)} style={input} required />
        </label>
        <p style={{ ...small, margin: '0 0 10px' }}>{t('Seuls les règlements saisis dans Sage avant cette heure comptent ; les montants sont recalculés à l’envoi. Ceux saisis après (pharmacie de nuit) restent pour le lendemain, après leur changement de date dans Sage.')}</p>
        {data.totaux.recettesSage === 0 && <p style={{ color: 'var(--warning)', fontSize: 13, fontWeight: 600, margin: '0 0 10px' }}>{t('Attention : aucune recette lue dans Sage pour ce jour.')}</p>}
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

// Montant OM modifiable sur place (enregistré à la sortie du champ)
function ChampOm({ valeur, onSave, actif, t }) {
  const [v, setV] = useState(valeur ? String(valeur) : '');
  useEffect(() => { setV(valeur ? String(valeur) : ''); }, [valeur]);
  if (!actif) return valeur ? fmt(valeur) : '';
  const commit = () => { const n = Number(String(v).replace(/\s/g, '')) || 0; if (n !== (Number(valeur) || 0)) onSave(n); };
  return (
    <input value={v} onChange={(e) => setV(e.target.value.replace(/[^\d\s]/g, ''))} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      inputMode="numeric" placeholder="0" aria-label={t('Montant OM')} style={{ ...input, height: 26, width: 110, textAlign: 'right' }} />
  );
}

// Ajout d'un versement déjà fait ailleurs (ex. la pharmacie qui verse au DG le week-end) :
// il se déduit du versement net comme les payements OM.
function AjoutVersement({ onSave, busy, onCancel, t }) {
  const [libelle, setLibelle] = useState(() => t('Versement pharmacie au DG'));
  const [montant, setMontant] = useState('');
  const ok = libelle.trim() && Number(montant.replace(/\s/g, '')) > 0;
  const valider = () => { if (ok) onSave({ libelle: libelle.trim(), montant: Number(montant.replace(/\s/g, '')) }); };
  return (
    <tr>
      <td style={td} />
      <td style={td}><input autoFocus value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={120} aria-label={t('Libellé du versement')} style={{ ...input, height: 26, width: '100%' }} /></td>
      <td style={num}><input value={montant} onChange={(e) => setMontant(e.target.value.replace(/[^\d\s]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') valider(); }}
        inputMode="numeric" placeholder="0" aria-label={t('Montant du versement')} style={{ ...input, height: 26, width: 110, textAlign: 'right' }} /></td>
      <td style={num} colSpan={2} />
      <td style={{ ...td, whiteSpace: 'nowrap' }}>
        <button type="button" style={btn(true, busy || !ok)} disabled={busy || !ok} onClick={valider}>{t('Ajouter')}</button>{' '}
        <button type="button" style={btn(false)} onClick={onCancel}>{t('Annuler')}</button>
      </td>
    </tr>
  );
}

export default function FolioCaisse() {
  const { t } = useTranslation();
  const [date, setDate] = useState(todayIso);
  const [data, setData] = useState(null);
  const [mois, setMois] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ajout, setAjout] = useState(false);
  const [edition, setEdition] = useState(null);
  const [pcOuvert, setPcOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [ajoutVersement, setAjoutVersement] = useState(false);

  const chargerMois = useCallback(() => {
    caisseFolioAPI.mois(Number(date.slice(0, 4)), Number(date.slice(5, 7))).then((r) => setMois(r.data)).catch(() => setMois(null));
  }, [date]);
  const appliquer = useCallback((d) => {
    setData(d);
    if (d?.sage && !d.sage.ok) toast.error(t('Sage : {{m}}', { m: d.sage.message }));
    chargerMois();
  }, [t, chargerMois]);
  const charger = useCallback(async ({ sage = false } = {}) => {
    setLoading(true);
    try { appliquer((await caisseFolioAPI.get(date, { sage })).data); } catch (e) { toast.error(errMsg(e, t)); setData(null); } finally { setLoading(false); }
  }, [date, appliquer, t]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => { setAjout(false); setEdition(null); setPcOuvert(false); setAjoutVersement(false); }, [date]);

  const action = async (fn, msg) => {
    setBusy(true);
    try { const r = await fn(); appliquer(r.data); if (msg) toast.success(msg); return true; } catch (e) { toast.error(errMsg(e, t)); return false; } finally { setBusy(false); }
  };

  const ecrire = !!data?.droits?.ecrire;
  const f = data?.existe ? data.folio : null;
  const ouvert = f?.statut === 'ouvert';
  const peutModifier = ecrire && ouvert;
  const etat = f ? ETATS_FOLIO[f.etat] : null;
  const aujourdhui = todayIso();

  const jours = useMemo(() => {
    const a = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
    const n = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return Array.from({ length: n }, (_, i) => `${date.slice(0, 8)}${String(i + 1).padStart(2, '0')}`);
  }, [date]);

  const apercu = () => showPdfPreview({
    title: t('Folio de caisse du {{d}}', { d: date.split('-').reverse().join('/') }),
    fileName: `folio-caisse-${date}.pdf`,
    load: () => caisseFolioAPI.pdf(f.id).then((r) => r.data),
  });
  const apercuReleve = () => showPdfPreview({
    title: t('Relevé de caisse du {{d}}', { d: date.split('-').reverse().join('/') }),
    fileName: `releve-caisse-${date}.pdf`,
    load: () => caisseFolioAPI.relevePdf(f.id).then((r) => r.data),
  });
  const releveSigne = data?.releveDocument?.etat === 'signe';
  const rouvrir = async () => {
    if (!window.confirm(t('Rouvrir ce folio pour le corriger ? Le folio et le relevé en signature seront arrêtés ; vous les renverrez ensemble.'))) return;
    await action(() => caisseFolioAPI.rouvrir(f.id), t('Folio rouvert.'));
  };
  const supprimer = async () => {
    if (!window.confirm(t('Supprimer définitivement le folio du {{d}} ?', { d: date.split('-').reverse().join('/') }))) return;
    setBusy(true);
    try { const r = await caisseFolioAPI.supprimer(f.id); toast.success(r.data?.message || t('Folio supprimé.')); await charger(); } catch (e) { toast.error(errMsg(e, t)); } finally { setBusy(false); }
  };
  const majOm = (champ, v) => action(() => caisseFolioAPI.maj(f.id, { [champ]: v }));
  const majVersements = (liste, msg) => action(() => caisseFolioAPI.maj(f.id, { versements: liste }), msg);
  const versements = f?.versements || [];
  const enAttente = data?.enAttente || [];

  const tot = data?.totaux;
  const sepIndex = data?.lignes ? data.lignes.findIndex((l) => l.origine !== 'sage') : -1;
  const ncol = peutModifier ? 6 : 5;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1180, margin: '0 auto', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}><ClipboardList size={20} />{t('Folio de caisse')}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
          <button type="button" style={iconBtn} onClick={() => setDate(decaler(date, -1))} aria-label={t('Jour précédent')}><ChevronLeft size={15} /></button>
          <input type="date" value={date} max={aujourdhui} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ ...input, height: 28 }} aria-label={t('Jour')} />
          <button type="button" style={iconBtn} disabled={date >= aujourdhui} onClick={() => setDate(decaler(date, 1))} aria-label={t('Jour suivant')}><ChevronRight size={15} /></button>
          {date !== aujourdhui && <button type="button" style={{ ...btn(false), height: 28 }} onClick={() => setDate(aujourdhui)}>{t('Aujourd’hui')}</button>}
        </div>
        <span style={{ flex: 1 }} />
        {peutModifier && <button type="button" style={btn(false, busy)} disabled={busy} onClick={() => action(() => caisseFolioAPI.actualiserSage(f.id), t('Recettes relues dans Sage.'))}><RefreshCw size={14} />{t('Relire Sage')}</button>}
        {f && <button type="button" style={btn(false)} onClick={apercu}><FileText size={14} />{data.document?.etat === 'signe' ? t('Folio signé') : t('Aperçu du folio')}</button>}
        {f && <button type="button" style={btn(false)} onClick={apercuReleve}><FileText size={14} />{releveSigne ? t('Relevé signé') : t('Relevé de caisse')}</button>}
        {peutModifier && <button type="button" style={btn(true, busy || enAttente.length > 0)} disabled={busy || enAttente.length > 0} onClick={() => setEnvoi(true)}
          title={enAttente.length ? t('{{r}} encore à 1 FCFA dans Sage : envoi impossible', { r: enAttente.join(', ') }) : undefined}><Send size={14} />{t('Envoyer au DG')}</button>}
      </div>

      {/* Les jours du mois et l'état de leur folio */}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {jours.map((d) => {
          const j = mois?.jours?.[d];
          const e = j ? ETATS_FOLIO[j.etat] : null;
          const futur = d > aujourdhui;
          const sel = d === date;
          return (
            <button key={d} type="button" disabled={futur} onClick={() => setDate(d)}
              title={j ? `${t(e[0])} · ${t('versement net')} ${fmt(j.versementNet)}` : futur ? '' : t('Pas encore de folio')}
              style={{
                width: 40, padding: '3px 0', borderRadius: 8, cursor: futur ? 'default' : 'pointer', fontSize: 12, lineHeight: 1.15,
                border: `1.5px solid ${sel ? 'var(--brand)' : e ? e[1] : 'var(--border)'}`, background: sel ? 'var(--brand-soft)' : 'var(--surface)',
                color: futur ? 'var(--fg-subtle)' : 'var(--fg)', opacity: futur ? 0.45 : 1,
              }}>
              <div style={{ fontSize: 10, color: 'var(--fg-subtle)' }}>{t(JOURS[new Date(`${d}T00:00:00Z`).getUTCDay()])}</div>
              <strong>{jourDe(d)}</strong>
            </button>
          );
        })}
      </div>

      {loading && !data && <div style={small}><Loader size={14} className="animate-spin" /> {t('Chargement…')}</div>}

      {data && !data.existe && (
        <div style={{ ...card, maxWidth: 560 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: 15, textTransform: 'capitalize' }}>{longue(date)}</h3>
          <p style={{ ...small, margin: 0 }}>{t('La caisse n’a pas encore ouvert le folio de ce jour.')}</p>
        </div>
      )}

      {f && (
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15, textTransform: 'capitalize' }}>{t('Caisse du')} {longue(date)}</h3>
            {etat && <span style={tag(etat[1])}>{t(etat[0])}</span>}
            <span style={{ flex: 1 }} />
            {peutModifier && (
              <>
                <button type="button" style={btn(false)} onClick={() => { setPcOuvert(!pcOuvert); setAjout(false); }}><Receipt size={14} />{t('Pièces de caisse GED')}</button>
                <button type="button" style={btn(true)} onClick={() => { setAjout(true); setEdition(null); setPcOuvert(false); }}><Plus size={14} />{t('Opération')}</button>
              </>
            )}
          </div>
          <div style={{ ...small, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            <span>{t('Caissier(ère)')} : <strong style={{ color: 'var(--fg)' }}>{f.caissierNom || '—'}</strong></span>
            {f.sageLuAt && <span>{t('Recettes lues dans Sage le {{d}}', { d: fmtStamp(f.sageLuAt) })}</span>}
            {f.statut === 'envoye' && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--fg)' }}>
                <Lock size={12} />{t('Envoyé le {{d}} par {{n}}', { d: fmtStamp(f.envoyeAt), n: f.envoyeParNom || '—' })}
                {data.document && <> · <a href={`/documents/${data.document.id}`} style={{ color: 'var(--brand)' }}>{t('folio')}</a></>}
                {data.releveDocument && <> · <a href={`/documents/${data.releveDocument.id}`} style={{ color: 'var(--brand)' }}>{t('relevé')}</a>{data.releveDocument.etat === 'refuse' && <strong style={{ color: 'var(--danger)' }}> ({t('refusé')})</strong>}</>}
                {data.document?.etat === 'refuse' && <strong style={{ color: 'var(--danger)' }}> ({t('folio refusé')})</strong>}
                {ecrire && f.etat !== 'signe' && <button type="button" style={{ ...btn(false), height: 24, marginLeft: 6 }} onClick={rouvrir}><Unlock size={12} />{t('Rouvrir')}</button>}
              </span>
            )}
            {data.droits?.supprimer && (
              <button type="button" disabled={busy} onClick={supprimer} style={{ ...btn(false), height: 24, marginLeft: 'auto', color: 'var(--danger)', borderColor: 'var(--danger)' }}><Trash2 size={12} />{t('Supprimer le folio')}</button>
            )}
          </div>
          {enAttente.length > 0 && (
            <p style={{ color: 'var(--warning)', fontSize: 13, fontWeight: 600, margin: '0 0 8px' }}>
              {t('{{r}} : montant d’attente de 1 FCFA dans Sage, le total du jour n’est pas encore saisi. Faites-le saisir dans Sage, puis cliquez sur « Relire Sage ». L’envoi au DG est bloqué d’ici là.', { r: enAttente.join(', ') })}
            </p>
          )}
          {(() => {
            const a = f.sageApresArret;
            if (!a) return null;
            const detail = (x) => x.rubriques.map((r) => `${r.libelle} ${fmt(r.montant)}`).join(', ');
            return (
              <>
                {a.veille?.n > 0 && (
                  <p style={{ color: 'var(--warning)', fontSize: 13, fontWeight: 600, margin: '0 0 8px' }}>
                    {t('{{n}} règlement(s) saisi(s) après l’arrêt de la caisse du {{v}} ({{m}} FCFA : {{d}}) sont encore datés du {{v}} dans Sage. Changez leur date au {{j}} dans Sage, puis « Relire Sage » : sinon ils ne sont comptés dans aucun folio.', { n: a.veille.n, v: jj(a.veille.date), m: fmt(a.veille.montant), d: detail(a.veille), j: jj(date) })}
                  </p>
                )}
                {a.arret && (
                  <p style={{ ...small, fontSize: 12.5, margin: '0 0 8px' }}>
                    {t('Caisse arrêtée à {{h}} : seuls les règlements saisis dans Sage avant cette heure sont comptés.', { h: a.arret.slice(11, 16) })}
                    {a.apres?.n > 0 && ' ' + t('{{n}} règlement(s) saisi(s) après ({{m}} FCFA : {{d}}) ne sont pas comptés ; ils seront comptés le lendemain une fois leur date changée dans Sage.', { n: a.apres.n, m: fmt(a.apres.montant), d: detail(a.apres) })}
                  </p>
                )}
              </>
            );
          })()}
          {data.sage?.ok && data.sage.autres !== 0 && (
            <p style={{ color: 'var(--warning)', fontSize: 13, margin: '0 0 8px' }}>{t('{{m}} FCFA de règlements Sage n’entrent dans aucune rubrique connue (ligne AUTRES) : à vérifier.', { m: fmt(data.sage.autres) })}</p>
          )}

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={th}>{t('Numéros')}</th><th style={th}>{t('Libellé')}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{t('Recettes')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Dépenses')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Solde')}</th>
                  {peutModifier && <th style={th} />}
                </tr>
              </thead>
              <tbody>
                {!data.lignes.length && <tr><td colSpan={ncol} style={{ ...td, color: 'var(--fg-subtle)' }}>{t('Aucune recette dans Sage ni opération pour ce jour.')}</td></tr>}
                {data.lignes.map((l, i) => (l.id && edition === l.id ? (
                  <tr key={l.id}><td colSpan={ncol} style={td}>
                    <FormLigne t={t} date={date} busy={busy} sansCode initial={{ type: l.type, libelle: l.libelle, piece: l.piece || '', montant: String(l.montant) }}
                      onCancel={() => setEdition(null)}
                      onSave={async (v) => { if (await action(() => caisseFolioAPI.modifierLigne(l.id, v))) setEdition(null); }} />
                  </td></tr>
                ) : (
                  <tr key={l.id || `r-${l.code}`} style={i === sepIndex && i > 0 ? { borderTop: '2px solid var(--border)' } : undefined}>
                    <td style={td}>{l.piece || ''}</td>
                    <td style={td}>
                      {l.libelle}
                      {l.origine === 'sage' && <span style={tag('var(--brand)')} title={t('{{n}} règlement(s) dans Sage', { n: l.n })}>Sage</span>}
                      {l.origine === 'pc' && <span style={tag('var(--success)')}>PC GED</span>}
                    </td>
                    <td style={{ ...num, color: l.attente ? 'var(--warning)' : 'var(--success)', fontWeight: l.attente ? 700 : undefined }}
                      title={l.attente ? t('Montant d’attente : total du jour pas encore saisi dans Sage') : undefined}>{l.type === 'recette' ? fmt(l.montant) : ''}{l.attente ? ' ⚠' : ''}</td>
                    <td style={{ ...num, color: 'var(--danger)' }}>{l.type === 'depense' ? fmt(l.montant) : ''}</td>
                    <td style={{ ...num, color: l.solde < 0 ? 'var(--danger)' : 'var(--fg)' }}>{fmt(l.solde)}</td>
                    {peutModifier && (
                      <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {l.id && (
                          <>
                            <button type="button" style={iconBtn} title={t('Modifier')} onClick={() => { setEdition(l.id); setAjout(false); }}><Pencil size={13} /></button>{' '}
                            <button type="button" style={iconBtn} title={t('Supprimer')} onClick={() => { if (window.confirm(t('Supprimer « {{l}} » ?', { l: l.libelle }))) action(() => caisseFolioAPI.supprimerLigne(l.id)); }}><Trash2 size={13} /></button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                )))}
                <tr style={{ background: 'var(--surface-2, transparent)', borderTop: '2px solid var(--border)' }}>
                  <td style={td} /><td style={{ ...td, fontWeight: 700 }}>{t('TOTAUX CUMULES')}</td>
                  <td style={{ ...num, fontWeight: 700, color: 'var(--success)' }}>{fmt(tot.recettes)}</td>
                  <td style={{ ...num, fontWeight: 700, color: 'var(--danger)' }}>{fmt(tot.depenses)}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{fmt(tot.solde)}</td>{peutModifier && <td style={td} />}
                </tr>
                {[['omCaution', 'PAYEMENT OM CAUTION', 'caution'], ['omClients', 'PAYEMENT OM CLIENTS COMPTANT', 'clients']].map(([k, lib, cle]) => (
                  <tr key={k}>
                    <td style={td} />
                    <td style={td}>
                      {t(lib)}
                      {f.omManuel && f.omSage && Number(f.omSage[cle] || 0) !== Number(f[k] || 0) && <span style={{ ...small, marginLeft: 6 }}>{t('(Sage : {{m}})', { m: fmt(f.omSage[cle] || 0) })}</span>}
                    </td>
                    <td style={num}><ChampOm t={t} actif={peutModifier} valeur={f[k]} onSave={(v) => majOm(k, v)} /></td>
                    <td style={num} /><td style={num} />{peutModifier && <td style={td} />}
                  </tr>
                ))}
                {versements.map((v, i) => (
                  <tr key={`v${i}`}>
                    <td style={td} />
                    <td style={td}>{v.libelle.toUpperCase()}</td>
                    <td style={num}>
                      {peutModifier
                        ? <ChampOm t={t} actif valeur={v.montant} onSave={(m) => majVersements(m > 0 ? versements.map((x, j) => (j === i ? { ...x, montant: m } : x)) : versements.filter((_, j) => j !== i))} />
                        : fmt(v.montant)}
                    </td>
                    <td style={num} /><td style={num} />
                    {peutModifier && (
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>
                        <button type="button" style={iconBtn} title={t('Supprimer')} onClick={() => { if (window.confirm(t('Supprimer « {{l}} » ?', { l: v.libelle }))) majVersements(versements.filter((_, j) => j !== i), t('Versement supprimé.')); }}><Trash2 size={13} /></button>
                      </td>
                    )}
                  </tr>
                ))}
                {peutModifier && (ajoutVersement
                  ? <AjoutVersement t={t} busy={busy} onCancel={() => setAjoutVersement(false)}
                      onSave={async (v) => { if (await majVersements([...versements, v], t('Versement ajouté.'))) setAjoutVersement(false); }} />
                  : (
                    <tr>
                      <td style={td} />
                      <td style={td} colSpan={ncol - 1}>
                        <button type="button" onClick={() => setAjoutVersement(true)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand)', cursor: 'pointer', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Plus size={13} />{t('Ajouter un versement (ex. pharmacie au DG le week-end)')}
                        </button>
                      </td>
                    </tr>
                  ))}
                <tr style={{ background: 'var(--surface-2, transparent)' }}>
                  <td style={td} /><td style={{ ...td, fontWeight: 700 }}>{t('VERSEMENT NET')}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{fmt(tot.versementRecettes)}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{fmt(tot.depenses)}</td>
                  <td style={{ ...num, fontWeight: 800, color: tot.versementNet < 0 ? 'var(--danger)' : 'var(--fg)' }}>{fmt(tot.versementNet)}</td>{peutModifier && <td style={td} />}
                </tr>
              </tbody>
            </table>
          </div>
          {peutModifier && (
            <p style={{ ...small, margin: '8px 0 0' }}>
              {t('Les recettes viennent de Sage (règlements du jour, caisse et Orange Money). Les payements OM se reprennent de Sage ; corrigez-les si votre cumul diffère. Les versements déjà faits (ex. la pharmacie au DG) se déduisent du versement net.')}
              {f.omManuel && <> <button type="button" onClick={() => action(() => caisseFolioAPI.maj(f.id, { omSage: true }), t('OM repris de Sage.'))} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand)', cursor: 'pointer', fontSize: 'inherit' }}>{t('Reprendre les OM de Sage')}</button></>}
            </p>
          )}
          {ajout && peutModifier && (
            <FormLigne t={t} date={date} busy={busy} sansCode onCancel={() => setAjout(false)}
              onSave={async (v) => { if (await action(() => caisseFolioAPI.ajouterLigne(f.id, v), t('Opération ajoutée.'))) setAjout(false); }} />
          )}
          {pcOuvert && peutModifier && (
            <PiecesCaisse t={t} folioId={f.id} date={date} version={data.lignes.length} onClose={() => setPcOuvert(false)}
              onPick={(p) => action(() => caisseFolioAPI.ajouterLigne(f.id, { type: 'depense', documentId: p.id }), t('Pièce de caisse reprise.'))} />
          )}
        </div>
      )}

      {envoi && f && <EnvoiModal t={t} data={data} onClose={() => setEnvoi(false)} onDone={(d) => { setEnvoi(false); appliquer(d); }} />}
    </div>
  );
}
