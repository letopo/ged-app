// frontend/src/components/commandes/styles.js — styles partagés du Suivi des commandes
export const fmt = (n, dec = 0) => (n == null || n === '' ? '—' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: dec }));
export const fmtF = (n) => (n == null || n === '' ? '—' : `${fmt(n)} F`);
export const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('fr-FR') : '—');
export const fmtQuand = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
export const pct = (x) => `${Math.round((Number(x) || 0) * 100)} %`;
export const errMsg = (e) => e?.response?.data?.message || 'Erreur serveur.';
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala' }).format(new Date());

export const input = { height: 32, padding: '0 9px', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, minWidth: 0, width: '100%', boxSizing: 'border-box' };
export const textarea = { ...input, height: 'auto', minHeight: 60, padding: '6px 9px', resize: 'vertical', fontFamily: 'inherit' };
export const btn = (primary, disabled) => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 'var(--radius-2)', fontSize: 13, fontWeight: 600, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, border: primary ? 'none' : '1px solid var(--border)', background: primary ? 'var(--brand)' : 'var(--surface)', color: primary ? '#fff' : 'var(--fg)', whiteSpace: 'nowrap' });
export const iconBtn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 'var(--radius-2)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg-muted)', cursor: 'pointer', flexShrink: 0 };
export const label = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--fg-muted)', minWidth: 0 };
export const th = { padding: '7px 8px', fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', textAlign: 'left', background: 'var(--surface-2, var(--surface))', position: 'sticky', top: 0, zIndex: 1 };
export const td = { padding: '7px 8px', borderBottom: '1px solid var(--border)', fontSize: 13, verticalAlign: 'top' };
export const tdNum = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
export const small = { fontSize: 11.5, color: 'var(--fg-subtle)' };
export const carte = { border: '1px solid var(--border)', borderRadius: 'var(--radius-3)', background: 'var(--surface)', padding: 14 };

// Couleurs des statuts (texte + bordure ; jamais la couleur seule : le libellé est toujours écrit)
const TON = {
  neutre: 'var(--fg-muted)', info: 'var(--brand)', ok: 'var(--success)', attention: 'var(--warning)', danger: 'var(--danger)',
};
export const TON_STATUT = {
  'Devis demandé': 'neutre', 'À commander': 'neutre', 'Commande envoyée': 'info', 'Confirmée': 'info', 'En cours de livraison': 'info',
  'Partiellement reçue': 'attention', 'Reçue': 'ok', 'Litige': 'danger', 'Annulée': 'neutre',
  'Payé': 'ok', 'Payée': 'ok', 'Acompte versé': 'attention', 'Partiellement payée': 'attention', 'Non payé': 'danger', 'À payer': 'attention',
  'En retard': 'danger', 'Non facturé': 'neutre', 'Soldée': 'ok', 'À justifier': 'attention', 'Reliquat à rendre': 'attention', 'Complément dû': 'danger',
  'Urgente': 'danger', 'Haute': 'attention', 'Normale': 'neutre', 'Basse': 'neutre',
  // Comptabilité Sage (étape 3)
  'Payée (à confirmer)': 'attention', 'Paiement non retrouvé': 'danger', 'Facture non retrouvée': 'neutre',
};
export const badge = (texte) => {
  const c = TON[TON_STATUT[texte] || 'neutre'];
  return { display: 'inline-block', fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 999, border: `1px solid ${c}`, color: c, whiteSpace: 'nowrap', lineHeight: '16px' };
};
