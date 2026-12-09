// frontend/src/pages/Remboursements.jsx
// Finances › Remboursements patients (09/12/2026). Avant : la secrétaire
// imprimait la facture « en négatif » et la portait à la comptable. Ici, elle
// cherche le patient (nom, n° de compte Sage ou n° de facture), choisit la
// facture négative lue dans Sage (montant non modifiable), indique à qui remettre
// l'argent et envoie la demande à la comptable. La comptable crée ensuite la
// pièce de caisse depuis « Mes tâches ». Onglet « Demandes » : suivi jusqu'au
// paiement (toutes les demandes pour la comptable et les administrateurs).
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Loader, Search, Eye, Send, Undo2, CheckCircle, AlertTriangle } from 'lucide-react';
import { remboursementsAPI } from '../services/phpService';
import { showPdfPreview } from '../components/PdfPreviewModal';
import { useAuth } from '../contexts/AuthContext';

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('fr-FR') : '—');
const input = { height: 36, padding: '0 10px', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 14, minWidth: 0 };
const btn = (primary, disabled) => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 'var(--radius-2)', fontSize: 13.5, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, border: primary ? 'none' : '1px solid var(--border)', background: primary ? 'var(--brand)' : 'var(--surface)', color: primary ? '#fff' : 'var(--fg)', whiteSpace: 'nowrap' });
const label = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--fg-muted)', minWidth: 0 };
const th = { padding: '7px 8px', fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', textAlign: 'left' };
const td = { padding: '7px 8px', borderBottom: '1px solid var(--border)', fontSize: 13 };
const num = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const errMsg = (e, t) => e.response?.data?.message || t('Erreur serveur.');

/** Où en est une demande : envoyée → pièce de caisse créée → payée (ou refusée). */
function Etat({ d, t }) {
  if (d.status === 'rejected') return <span style={{ color: 'var(--danger)', fontWeight: 600 }}>{t('Refusée')}</span>;
  const pc = d.pieceDeCaisse;
  if (pc?.payee) return <span style={{ color: 'var(--success)', fontWeight: 600 }}>{t('Payée')}{pc.numero ? ` · ${pc.numero}` : ''}</span>;
  if (pc) return <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('Pièce de caisse en signature')}{pc.numero ? ` · ${pc.numero}` : ''}</span>;
  return <span style={{ color: 'var(--warning)', fontWeight: 600 }}>{t('Chez la comptable')}</span>;
}

// ── Une facture négative : détail lu dans Sage + envoi ───────────────────────
function Facture({ piece, onSent, t }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [beneficiaire, setBeneficiaire] = useState('');
  const [motif, setMotif] = useState('');
  const [comptableId, setComptableId] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    setData(null); setError(null);
    remboursementsAPI.facture(piece)
      .then((r) => { setData(r.data); setBeneficiaire(r.data.facture.patient.nom || ''); })
      .catch((e) => setError(errMsg(e, t)));
  }, [piece]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="ged-card" style={{ padding: 14, color: 'var(--danger)', fontSize: 13.5 }}>{error}</div>;
  if (!data) return <div className="ged-card" style={{ padding: 30, textAlign: 'center' }}><Loader size={18} className="animate-spin" /></div>;
  const { facture: f, demande, comptables } = data;
  const lignes = f.lignes.filter((l) => l.designation || l.quantite || l.montantTTC);
  const deja = Math.round(f.totalTTC - f.netAPayer);
  const choixComptable = comptables.length > 1 && !comptableId;
  const canSend = !demande && comptables.length > 0 && !choixComptable && beneficiaire.trim() && !sending;
  const params = { beneficiaire: beneficiaire.trim() || undefined, motif: motif.trim() || undefined };
  const apercu = () => showPdfPreview({ title: t('Demande de remboursement {{p}}', { p: f.piece }), fileName: `remboursement-${f.piece}.pdf`, load: () => remboursementsAPI.pdf(f.piece, params).then((r) => r.data) });
  const envoyer = async () => {
    setSending(true);
    try {
      const r = await remboursementsAPI.envoyer(f.piece, { ...params, comptableId: comptableId || undefined });
      toast.success(r.data.message, { duration: 6000 });
      onSent?.();
      navigate(`/documents/${r.data.documentId}`);
    } catch (e) { toast.error(errMsg(e, t)); } finally { setSending(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ged-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{t('Patient')}</div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>{f.patient.nom || f.patient.compteTiers}</div>
            <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
              {f.patient.compteTiers}{f.patient.dateEntree ? ` · ${t('Entrée le {{d}}', { d: fmtDate(f.patient.dateEntree) })}` : ''}{f.patient.dateSortie ? ` · ${t('sortie le {{d}}', { d: fmtDate(f.patient.dateSortie) })}` : ''}
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('Facture {{p}} du {{d}}', { p: f.piece, d: fmtDate(f.dateFacture) })}{f.reference ? ` · ${f.reference}` : ''}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{t('À rembourser')}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--brand)' }}>{fmt(f.montant)} <span style={{ fontSize: 12 }}>FCFA</span></div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{t('Total {{a}} · déjà versé {{b}}', { a: fmt(f.totalTTC), b: fmt(deja) })}</div>
          </div>
        </div>
        <div style={{ overflowX: 'auto', maxHeight: 280, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('Date BL')}</th><th style={th}>{t('Désignation')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Qté')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th></tr></thead>
            <tbody>
              {lignes.map((l, i) => (
                <tr key={i}><td style={{ ...td, color: 'var(--fg-muted)', whiteSpace: 'nowrap' }}>{fmtDate(l.dateBl)}</td><td style={td}>{l.designation}</td><td style={num}>{l.quantite ? fmt(l.quantite) : ''}</td><td style={num}>{l.montantTTC ? fmt(l.montantTTC) : ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ged-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14 }}>{t('Envoyer à la comptable')}</strong>
        {demande && (
          <div style={{ fontSize: 13, color: 'var(--warning)', display: 'flex', gap: 6, alignItems: 'center' }}>
            <AlertTriangle size={14} /> {t('Déjà demandé par {{n}} :', { n: demande.demandeur || t('une collègue') })}
            <a href={`/documents/${demande.id}`} style={{ color: 'var(--brand)' }}>{t('voir la demande')}</a>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          <label style={label}>{t('À remettre à (nom de la personne qui encaisse)')}
            <input value={beneficiaire} onChange={(e) => setBeneficiaire(e.target.value)} maxLength={80} style={input} />
          </label>
          <label style={label}>{t('Motif (facultatif)')}
            <input value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={160} placeholder={t('Trop-perçu sur la facture')} style={input} />
          </label>
          {comptables.length > 1 && (
            <label style={label}>{t('Comptable')}
              <select value={comptableId} onChange={(e) => setComptableId(e.target.value)} style={input}>
                <option value="">{t('— choisir —')}</option>
                {comptables.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
        {comptables.length === 1 && <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('Comptable')} : <strong style={{ color: 'var(--fg)' }}>{comptables[0].name}</strong></div>}
        {!comptables.length && <div style={{ fontSize: 13, color: 'var(--danger)' }}>{t('Aucun titulaire pour le poste « Comptable » (Admin › Postes & Fonctions).')}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={apercu} style={btn(false)}><Eye size={14} /> {t('Aperçu')}</button>
          <button type="button" onClick={envoyer} disabled={!canSend} style={btn(true, !canSend)}>
            {sending ? <Loader size={14} className="animate-spin" /> : <Send size={14} />} {t('Envoyer la demande ({{m}} FCFA)', { m: fmt(f.montant) })}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Recherche des factures négatives ─────────────────────────────────────────
function NouvelleDemande({ t }) {
  const [saisie, setSaisie] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(false);
  const [piece, setPiece] = useState(null);
  const charger = (recherche) => {
    setLoading(true);
    remboursementsAPI.factures(recherche).then((r) => setList(r.data.factures)).catch((e) => { setList([]); toast.error(errMsg(e, t)); }).finally(() => setLoading(false));
  };
  useEffect(() => { charger(q); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const chercher = (e) => { e.preventDefault(); setPiece(null); setQ(saisie.trim()); };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <form onSubmit={chercher} className="ged-card" style={{ padding: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ ...label, flex: '1 1 260px' }}>{t('Patient : nom, n° de compte Sage ou n° de facture')}
          <input value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder={t('Ex. : NGUEMA, 4178…, FA00000327165')} style={input} />
        </label>
        <button type="submit" style={btn(true)}><Search size={14} /> {t('Chercher')}</button>
        {q && <button type="button" onClick={() => { setSaisie(''); setQ(''); setPiece(null); }} style={btn(false)}>{t('Factures récentes')}</button>}
      </form>

      <div className="ged-card" style={{ padding: 0, overflowX: 'auto' }}>
        <div style={{ padding: '10px 14px', fontSize: 13, color: 'var(--fg-muted)' }}>
          {q ? t('Factures à rembourser trouvées pour « {{q}} » (depuis 2022).', { q }) : t('Factures à rembourser des 90 derniers jours. Cherchez le patient pour remonter plus loin.')}
        </div>
        {loading ? <div style={{ padding: 30, textAlign: 'center' }}><Loader size={18} className="animate-spin" /></div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={th}>{t('Facture')}</th><th style={th}>{t('Date')}</th><th style={th}>{t('Patient')}</th><th style={th}>{t('Service')}</th>
              <th style={{ ...th, textAlign: 'right' }}>{t('À rembourser')}</th><th style={th}>{t('Suivi')}</th>
            </tr></thead>
            <tbody>
              {(list || []).map((f) => (
                <tr key={f.piece} style={{ background: piece === f.piece ? 'var(--brand-soft)' : undefined }}>
                  <td style={td}><button type="button" onClick={() => setPiece(f.piece)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand)', fontWeight: 600, cursor: 'pointer' }}>{f.piece}</button></td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(f.date)}</td>
                  <td style={td}>{f.patient.nom || f.patient.code}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{f.patient.code}</div></td>
                  <td style={td}>{f.service || '—'}</td>
                  <td style={{ ...num, fontWeight: 700 }}>{fmt(f.montant)}</td>
                  <td style={{ ...td, fontSize: 12.5 }}>
                    {f.demande ? <a href={`/documents/${f.demande.id}`} style={{ color: 'var(--brand)' }}>{t('Demandé par {{n}}', { n: f.demande.demandeur || '—' })}</a>
                      : f.caisseSage ? <span style={{ color: 'var(--fg-muted)' }} title={t('Une sortie de caisse du même montant existe pour ce patient dans Sage')}>{t('Déjà payé en caisse ? ({{d}})', { d: fmtDate(f.caisseSage.date) })}</span>
                        : <span style={{ color: 'var(--fg-subtle)' }}>{t('Pas encore demandé')}</span>}
                  </td>
                </tr>
              ))}
              {list && !list.length && <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucune facture à rembourser.')}</td></tr>}
            </tbody>
          </table>
        )}
      </div>
      {piece && <Facture key={piece} piece={piece} onSent={() => charger(q)} t={t} />}
    </div>
  );
}

// ── Suivi des demandes ───────────────────────────────────────────────────────
function Demandes({ t }) {
  const [data, setData] = useState(null);
  useEffect(() => { remboursementsAPI.demandes().then((r) => setData(r.data)).catch((e) => { setData({ demandes: [] }); toast.error(errMsg(e, t)); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <div className="ged-card" style={{ padding: 30, textAlign: 'center' }}><Loader size={18} className="animate-spin" /></div>;
  const attente = data.demandes.filter((d) => d.status !== 'rejected' && !d.pieceDeCaisse);
  return (
    <div className="ged-card" style={{ padding: 0, overflowX: 'auto' }}>
      <div style={{ padding: '10px 14px', fontSize: 13, color: 'var(--fg-muted)' }}>
        {data.toutVoir ? t('Toutes les demandes.') : t('Vos demandes.')} {t('{{n}} en attente de pièce de caisse, {{m}} FCFA.', { n: attente.length, m: fmt(attente.reduce((s, d) => s + (d.montant || 0), 0)) })}
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>
          <th style={th}>{t('Demandée le')}</th><th style={th}>{t('Patient')}</th><th style={th}>{t('Facture')}</th>
          <th style={{ ...th, textAlign: 'right' }}>{t('Montant')}</th><th style={th}>{t('À remettre à')}</th>{data.toutVoir && <th style={th}>{t('Demandé par')}</th>}<th style={th}>{t('État')}</th>
        </tr></thead>
        <tbody>
          {data.demandes.map((d) => (
            <tr key={d.id}>
              <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(d.date)}</td>
              <td style={td}>{d.patient}<div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{d.compteTiers}</div></td>
              <td style={td}><a href={`/documents/${d.id}`} style={{ color: 'var(--brand)' }}>{d.piece}</a></td>
              <td style={{ ...num, fontWeight: 700 }}>{fmt(d.montant)}</td>
              <td style={td}>{d.beneficiaire}</td>
              {data.toutVoir && <td style={td}>{d.demandeur}</td>}
              <td style={{ ...td, fontSize: 12.5 }}>{d.pieceDeCaisse ? <a href={`/documents/${d.pieceDeCaisse.id}`} style={{ textDecoration: 'none' }}><Etat d={d} t={t} /></a> : <Etat d={d} t={t} />}</td>
            </tr>
          ))}
          {!data.demandes.length && <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: 'var(--fg-muted)' }}>{t('Aucune demande pour l’instant.')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function Remboursements() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const postes = user?.postes || [];
  const admin = ['admin', 'superadmin'].includes(user?.role);
  const peutDemander = admin || postes.includes('remboursement_patient');
  const [tab, setTab] = useState(peutDemander ? 'nouvelle' : 'demandes');
  const onglet = (id, libelle, Icon) => (
    <button type="button" onClick={() => setTab(id)} style={{ ...btn(tab === id), height: 34 }}><Icon size={14} /> {libelle}</button>
  );
  return (
    <div className="stats-page animate-pageFade">
      <div style={{ marginBottom: 14 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--fg)', margin: '0 0 4px' }}>{t('Remboursements patients')}</h1>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('Factures « en négatif » dans Sage : l’avance du patient dépasse ses soins. La demande part à la comptable, qui établit la pièce de caisse. Rien n’est modifié dans Sage.')}</div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {peutDemander && onglet('nouvelle', t('Nouvelle demande'), Undo2)}
        {onglet('demandes', t('Demandes'), CheckCircle)}
      </div>
      {tab === 'nouvelle' && peutDemander ? <NouvelleDemande t={t} /> : <Demandes t={t} />}
    </div>
  );
}
