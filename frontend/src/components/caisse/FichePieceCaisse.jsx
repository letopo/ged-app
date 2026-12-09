// frontend/src/components/caisse/FichePieceCaisse.jsx
// Fiche d'une pièce de caisse (Suivi des pièces de caisse, 09/12/2026) : à
// gauche la pièce de la GED (lignes, circuit, PDF), à droite la pièce Sage
// détaillée (toutes ses lignes, dates de saisie). Pour une pièce à confirmer,
// les écritures proposées se consultent une par une avant de choisir.
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { X, Loader, FileText, ExternalLink, Check, Unlink } from 'lucide-react';
import { suiviPiecesCaisseAPI } from '../../services/phpService';
import { showPdfPreview } from '../PdfPreviewModal';

const fmt = (n) => Number(n || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(String(d).length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('fr-FR') : '—');
const fmtDateHeure = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const errMsg = (e, t) => e.response?.data?.message || t('Erreur serveur.');

const th = { padding: '6px 8px', fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', textAlign: 'left', whiteSpace: 'nowrap' };
const td = { padding: '6px 8px', borderBottom: '1px solid var(--border)', fontSize: 12.5, verticalAlign: 'top' };
const num = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const small = { fontSize: 11.5, color: 'var(--fg-subtle)' };
const btn = (primary, disabled) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 11px', borderRadius: 'var(--radius-2)', fontSize: 12.5, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, border: primary ? 'none' : '1px solid var(--border)', background: primary ? 'var(--brand)' : 'var(--surface)', color: primary ? '#fff' : 'var(--fg)', whiteSpace: 'nowrap', textDecoration: 'none' });
const STATUTS = { draft: 'Brouillon', in_progress: 'En signature', pending_validation: 'En signature', approved: 'Validée', rejected: 'Refusée' };
const ETAPES = { pending: 'En attente', approved: 'Validée', rejected: 'Refusée', en_pause: 'En pause', queued: 'À venir' };

function Champ({ label, children }) {
  return (
    <div style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0' }}>
      <span style={{ width: 120, flexShrink: 0, color: 'var(--fg-muted)' }}>{label}</span>
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  );
}

function Bloc({ titre, children, actions }) {
  return (
    <section style={{ flex: 1, minWidth: 300, display: 'flex', flexDirection: 'column', gap: 10, border: '1px solid var(--border)', borderRadius: 'var(--radius-3, 10px)', padding: 14, background: 'var(--surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 15, marginRight: 'auto' }}>{titre}</strong>
        {actions}
      </div>
      {children}
    </section>
  );
}

function FicheGed({ id, t }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { suiviPiecesCaisseAPI.fiche(id).then((r) => setD(r.data.data)).catch((e) => setErr(errMsg(e, t))); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <Bloc titre={t('Pièce GED')}><div style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</div></Bloc>;
  if (!d) return <Bloc titre={t('Pièce GED')}><div style={{ display: 'flex', justifyContent: 'center', padding: 20 }}><Loader size={18} className="animate-spin" /></div></Bloc>;
  const pdf = () => showPdfPreview({ title: d.numero || d.titre, fileName: `${d.numero || 'piece-de-caisse'}.pdf`, load: () => suiviPiecesCaisseAPI.pdf(d.id).then((r) => r.data) });
  return (
    <Bloc titre={`${t('Pièce GED')} ${d.numero || ''}`} actions={(
      <>
        {d.pdf && <button type="button" onClick={pdf} style={btn(true)}><FileText size={14} /> {t('Voir le PDF')}</button>}
        <Link to={`/documents/${d.id}`} style={btn(false)}><ExternalLink size={14} /> {t('Ouvrir dans la GED')}</Link>
      </>
    )}>
      <div>
        <Champ label={t('Date')}>{fmtDate(d.date)}</Champ>
        <Champ label={t('Bénéficiaire')}><strong>{d.beneficiaire || '—'}</strong></Champ>
        <Champ label={t('Objet')}>{d.objet || '—'}</Champ>
        <Champ label={t('Montant')}><strong>{fmt(d.montant)} FCFA</strong>{d.totalEnLettres && <div style={small}>{d.totalEnLettres}</div>}</Champ>
        <Champ label={t('État')}>{t(STATUTS[d.statut] || d.statut)}{d.paye && <> · {t('payée le {{d}}', { d: fmtDate(d.payeLe) })}</>}</Champ>
        <Champ label={t('Établie par')}>{d.creePar || '—'} <span style={small}>{fmtDateHeure(d.creeLe)}</span></Champ>
        {d.documentLie && <Champ label={t('Document lié')}><Link to={`/documents/${d.documentLie.id}`} style={{ color: 'var(--brand)' }}>{d.documentLie.titre || d.documentLie.categorie}</Link></Champ>}
      </div>
      {d.lignes.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>{t('Réf. compta')}</th><th style={th}>{t('Libellé')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Entrées')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Sorties')}</th></tr></thead>
            <tbody>
              {d.lignes.map((l, i) => (
                <tr key={i}><td style={td}>{l.refCompta || '—'}</td><td style={td}>{l.libelle || '—'}</td><td style={num}>{l.entrees ? fmt(l.entrees) : ''}</td><td style={num}>{l.sorties ? fmt(l.sorties) : ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.circuit.length > 0 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--fg-muted)', marginBottom: 4 }}>{t('Circuit de signature')}</div>
          {d.circuit.map((e) => (
            <div key={e.etape} style={{ fontSize: 12.5, padding: '2px 0' }}>
              {e.etape}. {e.par || '—'} · <span style={{ color: e.statut === 'approved' ? 'var(--success)' : e.statut === 'rejected' ? 'var(--danger)' : 'var(--fg-muted)' }}>{t(ETAPES[e.statut] || e.statut)}</span>
              {e.le && <span style={small}> · {fmtDateHeure(e.le)}</span>}
              {e.commentaire && <div style={small}>{e.commentaire}</div>}
            </div>
          ))}
        </div>
      )}
    </Bloc>
  );
}

function FicheSage({ ecNo, t, action }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    setP(null); setErr(null);
    suiviPiecesCaisseAPI.ficheSage(ecNo).then((r) => setP(r.data.data)).catch((e) => setErr(errMsg(e, t)));
  }, [ecNo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</div>;
  if (!p) return <div style={{ display: 'flex', justifyContent: 'center', padding: 20 }}><Loader size={18} className="animate-spin" /></div>;
  return (
    <>
      <div>
        <Champ label={t('Journal')}>{p.journal} <span style={small}>{p.journalIntitule}</span></Champ>
        <Champ label={t('N° de pièce')}><strong>{p.piece}</strong></Champ>
        <Champ label={t('Date')}>{fmtDate(p.date)}</Champ>
        <Champ label={t('Référence')}>{p.refPiece || '—'}</Champ>
        <Champ label={t('N° de référence')}>{p.reference || <span style={small}>{t('vide (le n° GED n’a pas été tapé)')}</span>}</Champ>
        <Champ label={t('Saisie dans Sage')}>{fmtDateHeure(p.creeLe)}{p.createur && <span style={small}> · {t('code {{c}}', { c: p.createur })}</span>}</Champ>
        {p.modifieLe && p.creeLe && new Date(p.modifieLe) - new Date(p.creeLe) > 60_000 && <Champ label={t('Modifiée')}>{fmtDateHeure(p.modifieLe)}</Champ>}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{t('Compte')}</th><th style={th}>{t('Libellé')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Débit')}</th><th style={{ ...th, textAlign: 'right' }}>{t('Crédit')}</th></tr></thead>
          <tbody>
            {p.lignes.map((l) => (
              <tr key={l.ecNo}>
                <td style={td}>
                  <strong>{l.compte}</strong> <span style={small}>{l.compteIntitule}</span>
                  {l.tiers && <div style={small}>{t('Tiers')} {l.tiers} {l.tiersIntitule}</div>}
                </td>
                <td style={td}>{l.libelle}{l.lettrage && <div style={small}>{t('lettrage {{l}}', { l: l.lettrage })}</div>}</td>
                <td style={num}>{l.debit ? fmt(l.debit) : ''}</td>
                <td style={num}>{l.credit ? fmt(l.credit) : ''}</td>
              </tr>
            ))}
            <tr>
              <td style={{ ...td, fontWeight: 600 }} colSpan={2}>{t('Total')}</td>
              <td style={{ ...num, fontWeight: 600 }}>{fmt(p.totalDebit)}</td>
              <td style={{ ...num, fontWeight: 600 }}>{fmt(p.totalCredit)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {action}
    </>
  );
}

/**
 * pc : ligne du suivi (etat, sage, propositions…) ; sortie : sortie Sage sans pièce GED.
 * onConfirmer(pc, ecNo) / onRetirer(pc) : actions de la page ; busy : action en cours.
 */
export default function FichePieceCaisse({ pc, sortie, onClose, onConfirmer, onRetirer, busy }) {
  const { t } = useTranslation();
  const [choix, setChoix] = useState(pc?.propositions?.[0]?.ecNo || null);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  let sage;
  if (sortie) {
    sage = <Bloc titre={t('Pièce Sage')}><FicheSage ecNo={sortie.ecNo} t={t} /></Bloc>;
  } else if (pc.etat === 'lie') {
    sage = (
      <Bloc titre={t('Pièce Sage')} actions={pc.mode === 'confirme' && (
        <button type="button" onClick={() => onRetirer(pc)} disabled={!!busy} style={btn(false, !!busy)}><Unlink size={13} /> {t('Retirer le lien')}</button>
      )}>
        <div style={{ fontSize: 12.5, color: pc.ecart ? 'var(--danger)' : 'var(--success)' }}>
          {pc.mode === 'reference' ? t('Rattachée par le n° GED tapé dans Sage.') : t('Rattachement confirmé à la main.')}
          {pc.ecart ? ` ${t('Écart de montant : {{m}} FCFA.', { m: fmt(pc.ecart) })}` : ` ${t('Même montant.')}`}
        </div>
        <FicheSage ecNo={pc.sage.ecNo} t={t} />
      </Bloc>
    );
  } else if (pc.etat === 'a_confirmer') {
    sage = (
      <Bloc titre={t('Écritures Sage possibles')}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {pc.propositions.map((s) => (
            <button key={s.ecNo} type="button" onClick={() => setChoix(s.ecNo)} style={{ ...btn(choix === s.ecNo), height: 'auto', padding: '6px 10px', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
              <span>{t('Pièce Sage n° {{n}}', { n: s.piece })}</span>
              <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.85 }}>
                {fmtDate(s.date)} · {s.refPiece || '—'}{s.memeNom ? ` · ${t('même nom')}` : ''}
              </span>
            </button>
          ))}
        </div>
        {choix && (
          <FicheSage key={choix} ecNo={choix} t={t} action={(
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => onConfirmer(pc, choix)} disabled={!!busy} style={btn(true, !!busy)}>
                {busy === pc.id ? <Loader size={14} className="animate-spin" /> : <Check size={14} />} {t('C’est elle : rattacher')}
              </button>
            </div>
          )} />
        )}
      </Bloc>
    );
  } else {
    sage = (
      <Bloc titre={t('Pièce Sage')}>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          {t('Aucune écriture du journal de caisse ne correspond à cette pièce (même montant à ± 7 jours, ou n° GED tapé dans Sage). Elle n’est peut-être pas encore saisie.')}
        </div>
      </Bloc>
    );
  }

  return (
    <div role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '4vh 12px', overflowY: 'auto' }}>
      <div className="ged-card" style={{ width: '100%', maxWidth: 1150, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--bg, var(--surface))' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 17, marginRight: 'auto' }}>
            {sortie ? t('Sortie de caisse Sage n° {{n}}', { n: sortie.piece }) : t('Pièce de caisse {{n}}', { n: pc.numero || '' })}
          </strong>
          <button type="button" onClick={onClose} aria-label={t('Fermer')} style={{ ...btn(false), width: 32, padding: 0, justifyContent: 'center' }}><X size={16} /></button>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'stretch' }}>
          {pc && <FicheGed id={pc.id} t={t} />}
          {sage}
        </div>
      </div>
    </div>
  );
}
