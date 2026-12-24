// frontend/src/pages/rh/AbsenceModal.jsx — saisir ou modifier une absence (registre du RH)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader, X, Trash2 } from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { input, textarea, btn, label, small } from '../../components/commandes/styles';
import { COULEUR_RH, errMsg } from './rhUi';

/**
 * agentFixe : { id, nom } quand on saisit depuis la fiche ; sinon liste `agents` à choisir.
 * absence : absence du registre à modifier (sinon création).
 */
export default function AbsenceModal({ types, agentFixe, agents = [], absence, onClose, onSaved }) {
  const modif = !!absence;
  const [f, setF] = useState(() => ({
    employeeId: absence?.employeeId || agentFixe?.id || '',
    type: absence?.type || 'conge_annuel',
    dateDebut: absence?.dateDebut || '',
    dateFin: absence?.dateFin || '',
    jours: absence ? String(absence.jours) : '',
    exercice: absence?.exercice ? String(absence.exercice) : '',
    note: absence?.note || '',
  }));
  const [calcule, setCalcule] = useState(null);
  const [joursTouches, setJoursTouches] = useState(modif);
  const [recherche, setRecherche] = useState('');
  const [enCours, setEnCours] = useState(false);
  const premier = useRef(null);

  const typesRH = types.filter((t) => t.code !== 'permission_ged');
  const typeChoisi = typesRH.find((t) => t.code === f.type);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => { premier.current?.focus(); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  // Nombre de jours calculé selon les règles (ouvrables, ouvrés…) ; modifiable à la main
  useEffect(() => {
    if (!f.dateDebut || !f.dateFin || f.dateFin < f.dateDebut) { setCalcule(null); return; }
    let actif = true;
    espaceRHAPI.compterJours(f.dateDebut, f.dateFin).then(({ data }) => {
      if (!actif) return;
      setCalcule(data);
      if (!joursTouches) setF((x) => ({ ...x, jours: String(data.jours) }));
    }).catch(() => {});
    return () => { actif = false; };
  }, [f.dateDebut, f.dateFin, joursTouches]);

  const agentsFiltres = useMemo(() => {
    const m = recherche.trim().toLowerCase();
    return (m ? agents.filter((a) => `${a.nom} ${a.prenom} ${a.matricule || ''} ${a.service || ''}`.toLowerCase().includes(m)) : agents).slice(0, 200);
  }, [agents, recherche]);

  const enregistrer = async (e) => {
    e.preventDefault();
    if (!f.employeeId) { toast.error('Choisissez un agent.'); return; }
    setEnCours(true);
    try {
      const data = { ...f, jours: f.jours === '' ? null : f.jours, exercice: f.exercice || null };
      if (modif) await espaceRHAPI.modifierAbsence(absence.id, data);
      else await espaceRHAPI.creerAbsence(data);
      toast.success(modif ? 'Absence modifiée.' : 'Absence enregistrée.');
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setEnCours(false); }
  };
  const supprimer = async () => {
    if (!window.confirm('Supprimer cette absence du registre ?')) return;
    setEnCours(true);
    try {
      await espaceRHAPI.supprimerAbsence(absence.id);
      toast.success('Absence supprimée.');
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setEnCours(false); }
  };

  return (
    <div role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <form role="dialog" aria-modal="true" aria-labelledby="absence-titre" onSubmit={enregistrer}
        style={{ background: 'var(--surface)', color: 'var(--fg)', borderRadius: 'var(--radius-3)', width: 'min(520px, 100%)', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 18px', borderBottom: '1px solid var(--border)' }}>
          <h2 id="absence-titre" style={{ margin: 0, fontSize: 16, fontWeight: 800, flex: 1 }}>{modif ? 'Modifier l’absence' : 'Enregistrer une absence'}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)', padding: 6 }}><X size={18} /></button>
        </div>

        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {agentFixe || modif ? (
            <div style={{ fontSize: 14 }}><span style={small}>Agent</span><div style={{ fontWeight: 700 }}>{agentFixe?.nom || (absence?.agent ? `${absence.agent.nom} ${absence.agent.prenom}` : '')}</div></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label htmlFor="abs-recherche" style={label}>Agent
                <input id="abs-recherche" ref={premier} style={{ ...input, height: 38 }} placeholder="Rechercher par nom, matricule, service…" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
              </label>
              <select aria-label="Agent" size={6} style={{ ...input, height: 'auto', padding: 4 }} value={f.employeeId} onChange={(e) => set('employeeId', e.target.value)} required>
                {agentsFiltres.map((a) => <option key={a.id} value={a.id}>{a.nom} {a.prenom}{a.service ? ` · ${a.service}` : ''}</option>)}
              </select>
            </div>
          )}

          <label htmlFor="abs-type" style={label}>Type d’absence
            <select id="abs-type" ref={agentFixe || modif ? premier : undefined} style={{ ...input, height: 38 }} value={f.type} onChange={(e) => set('type', e.target.value)}>
              {typesRH.map((t) => <option key={t.code} value={t.code}>{t.libelle}</option>)}
            </select>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            <label htmlFor="abs-debut" style={label}>Du
              <input id="abs-debut" type="date" required style={{ ...input, height: 38 }} value={f.dateDebut} onChange={(e) => set('dateDebut', e.target.value)} />
            </label>
            <label htmlFor="abs-fin" style={label}>Au (inclus)
              <input id="abs-fin" type="date" required min={f.dateDebut || undefined} style={{ ...input, height: 38 }} value={f.dateFin} onChange={(e) => set('dateFin', e.target.value)} />
            </label>
            <label htmlFor="abs-jours" style={label}>Nombre de jours
              <input id="abs-jours" type="number" min="0" step="0.5" style={{ ...input, height: 38 }} value={f.jours} onChange={(e) => { setJoursTouches(true); set('jours', e.target.value); }} />
            </label>
          </div>
          {calcule && (
            <div style={small}>
              Calcul : {calcule.jours} jour{calcule.jours > 1 ? 's' : ''} {calcule.comptage} (jours fériés non retirés).
              {joursTouches && String(calcule.jours) !== f.jours && <button type="button" onClick={() => { setJoursTouches(false); set('jours', String(calcule.jours)); }} style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', padding: 0, fontSize: 'inherit' }}>Reprendre le calcul</button>}
            </div>
          )}

          {typeChoisi?.decompte && (
            <label htmlFor="abs-exercice" style={label}>Déduit des congés de l’année
              <input id="abs-exercice" type="number" min="2000" max="2100" style={{ ...input, height: 38, maxWidth: 160 }} placeholder={f.dateDebut ? f.dateDebut.slice(0, 4) : 'Année'} value={f.exercice} onChange={(e) => set('exercice', e.target.value)} />
              <span style={small}>Par défaut, l’année du premier jour. Changez-la pour un reliquat pris en début d’année suivante.</span>
            </label>
          )}

          <label htmlFor="abs-note" style={label}>Remarque (facultatif)
            <textarea id="abs-note" style={textarea} maxLength={500} value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Certificat reçu, décision n°…, intérim assuré par…" />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '14px 18px', borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
          {modif && <button type="button" style={{ ...btn(false, enCours), height: 38, color: 'var(--danger)' }} onClick={supprimer} disabled={enCours}><Trash2 size={14} /> Supprimer</button>}
          <span style={{ flex: 1 }} />
          <button type="button" style={{ ...btn(false), height: 38 }} onClick={onClose} disabled={enCours}>Annuler</button>
          <button type="submit" style={{ ...btn(true, enCours), height: 38, background: COULEUR_RH }} disabled={enCours}>{enCours && <Loader size={14} className="animate-spin" />} Enregistrer</button>
        </div>
      </form>
    </div>
  );
}
