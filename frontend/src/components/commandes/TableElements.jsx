// frontend/src/components/commandes/TableElements.jsx — tableau éditable des
// éléments d'une commande (articles, réceptions, factures, caisse) : une ligne
// s'édite sur place, une ligne vide en bas sert à ajouter.
import React, { useState } from 'react';
import { Pencil, Trash2, Check, X, Plus, Loader } from 'lucide-react';
import { input, iconBtn, th, td, tdNum, small, fmt, fmtDate, badge } from './styles';

function Champ({ col, valeur, onChange, ligne }) {
  const v = valeur ?? '';
  if (col.type === 'select') {
    const options = typeof col.options === 'function' ? col.options(ligne) : col.options;
    return (
      <select value={v} onChange={(e) => onChange(e.target.value)} style={input} aria-label={col.label}>
        <option value="">{col.vide || '—'}</option>
        {options.map((o) => (typeof o === 'string'
          ? <option key={o} value={o}>{o}</option>
          : <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
    );
  }
  return (
    <input
      type={col.type === 'date' ? 'date' : col.type === 'number' ? 'number' : 'text'}
      step={col.type === 'number' ? 'any' : undefined}
      value={v}
      onChange={(e) => onChange(e.target.value)}
      style={{ ...input, ...(col.type === 'number' ? { textAlign: 'right' } : {}) }}
      aria-label={col.label}
      placeholder={col.placeholder}
    />
  );
}

function Affiche({ col, ligne }) {
  const v = col.calc ? col.calc(ligne) : ligne[col.key];
  if (col.badge) return v ? <span style={badge(v)}>{v}</span> : '—';
  if (col.type === 'date') return fmtDate(v);
  if (col.type === 'number' || col.nombre) return v == null || v === '' ? '—' : fmt(v, col.dec ?? 0);
  if (col.type === 'select' && col.options) {
    const options = typeof col.options === 'function' ? col.options(ligne) : col.options;
    const o = options.find((x) => (typeof x === 'string' ? x === v : x.value === v));
    return o ? (typeof o === 'string' ? o : o.label) : (v || '—');
  }
  return v || '—';
}

/**
 * colonnes : [{ key, label, type: text|number|date|select, options, calc, badge, width, nombre, dec }]
 * Les colonnes avec `calc` sont calculées (lecture seule).
 */
export default function TableElements({ colonnes, lignes, ecriture, onAjouter, onModifier, onSupprimer, nouveau = {}, actions, vide, aide }) {
  const [edition, setEdition] = useState(null); // id ou 'nouveau'
  const [brouillon, setBrouillon] = useState({});
  const [enCours, setEnCours] = useState(false);

  const ouvrir = (ligne) => { setEdition(ligne ? ligne.id : 'nouveau'); setBrouillon(ligne ? { ...ligne } : { ...nouveau }); };
  const fermer = () => { setEdition(null); setBrouillon({}); };
  const enregistrer = async () => {
    setEnCours(true);
    const ok = edition === 'nouveau' ? await onAjouter(brouillon) : await onModifier(brouillon);
    setEnCours(false);
    if (ok) fermer();
  };
  const set = (k, v) => setBrouillon((b) => ({ ...b, [k]: v }));
  const editables = colonnes.filter((c) => !c.calc);

  const ligneEdition = (cle) => (
    <tr key={cle} style={{ background: 'var(--brand-soft, rgba(59,130,246,0.06))' }}>
      {colonnes.map((c) => (
        <td key={c.key} style={{ ...td, minWidth: c.width || 90 }}>
          {c.calc ? <span style={small}>{c.calcEdition ? c.calcEdition(brouillon) : 'calculé'}</span>
            : <Champ col={c} valeur={brouillon[c.key]} ligne={brouillon} onChange={(v) => set(c.key, v)} />}
        </td>
      ))}
      <td style={{ ...td, whiteSpace: 'nowrap' }}>
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="button" style={{ ...iconBtn, color: 'var(--success)' }} onClick={enregistrer} disabled={enCours} title="Enregistrer" aria-label="Enregistrer">
            {enCours ? <Loader size={14} className="animate-spin" /> : <Check size={14} />}
          </button>
          <button type="button" style={iconBtn} onClick={fermer} title="Annuler" aria-label="Annuler"><X size={14} /></button>
          {actions?.edition && actions.edition(brouillon, setBrouillon)}
        </div>
      </td>
    </tr>
  );

  return (
    <div>
      {aide && <p style={{ ...small, margin: '0 0 8px' }}>{aide}</p>}
      <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {colonnes.map((c) => <th key={c.key} style={{ ...th, ...(c.type === 'number' || c.nombre ? { textAlign: 'right' } : {}) }}>{c.label}</th>)}
              <th style={{ ...th, width: 1 }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {lignes.length === 0 && edition !== 'nouveau' && (
              <tr><td colSpan={colonnes.length + 1} style={{ ...td, color: 'var(--fg-subtle)', textAlign: 'center' }}>{vide || 'Aucune ligne.'}</td></tr>
            )}
            {lignes.map((l) => (edition === l.id ? ligneEdition(l.id) : (
              <tr key={l.id}>
                {colonnes.map((c) => (
                  <td key={c.key} style={c.type === 'number' || c.nombre ? tdNum : td}><Affiche col={c} ligne={l} /></td>
                ))}
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  {ecriture && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      {actions?.ligne && actions.ligne(l)}
                      <button type="button" style={iconBtn} onClick={() => ouvrir(l)} disabled={!!edition} title="Modifier" aria-label="Modifier"><Pencil size={13} /></button>
                      <button type="button" style={{ ...iconBtn, color: 'var(--danger)' }} onClick={() => onSupprimer(l)} disabled={!!edition} title="Supprimer" aria-label="Supprimer"><Trash2 size={13} /></button>
                    </div>
                  )}
                </td>
              </tr>
            )))}
            {edition === 'nouveau' && ligneEdition('nouveau')}
          </tbody>
        </table>
      </div>
      {ecriture && !edition && editables.length > 0 && (
        <button type="button" onClick={() => ouvrir(null)} style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--brand)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
          <Plus size={14} /> Ajouter
        </button>
      )}
    </div>
  );
}
