// frontend/src/pages/rh/EcheanceModals.jsx — renouveler un contrat, décider d'une fin de période d'essai
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Loader } from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { input, textarea, btn, label, small, fmtDate } from '../../components/commandes/styles';
import { COULEUR_RH, errMsg, Fenetre } from './rhUi';

const lendemain = (d) => {
  if (!d) return '';
  const x = new Date(`${String(d).slice(0, 10)}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};
const plusUnAn = (d) => {
  if (!d) return '';
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCFullYear(x.getUTCFullYear() + 1);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
};

/** agent : { id, nom, contratType, contratFin } */
export function RenouvelerContrat({ agent, contrats = ['CDI', 'CDD', 'Stage', 'Vacation', 'Prestation'], onClose, onSaved }) {
  const debut = lendemain(agent.contratFin) || '';
  const [f, setF] = useState({ contratType: agent.contratType && agent.contratType !== 'CDI' ? agent.contratType : 'CDD', contratDebut: debut, contratFin: plusUnAn(debut), note: '' });
  const [enCours, setEnCours] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const envoyer = async () => {
    setEnCours(true);
    try {
      const { data } = await espaceRHAPI.renouvelerContrat(agent.id, f);
      toast.success(data.message);
      onSaved();
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };
  return (
    <Fenetre titre={`Nouveau contrat — ${agent.nom}`} onClose={onClose} onSubmit={envoyer}
      pied={<>
        <button type="button" style={{ ...btn(false), height: 38 }} onClick={onClose} disabled={enCours}>Annuler</button>
        <button type="submit" style={{ ...btn(true, enCours), height: 38, background: COULEUR_RH }} disabled={enCours}>{enCours && <Loader size={14} className="animate-spin" />} Enregistrer le contrat</button>
      </>}>
      <div style={{ fontSize: 13.5 }}>
        Contrat actuel : <strong>{agent.contratType || '—'}</strong>{agent.contratFin ? ` jusqu’au ${fmtDate(agent.contratFin)}` : ''}.
        <div style={small}>Il sera gardé dans « Contrats précédents » de la fiche.</div>
      </div>
      <label htmlFor="c-type" style={label}>Nouveau contrat
        <select id="c-type" style={{ ...input, height: 38 }} value={f.contratType} onChange={(e) => set('contratType', e.target.value)}>
          {contrats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
        <label htmlFor="c-debut" style={label}>Début
          <input id="c-debut" type="date" required style={{ ...input, height: 38 }} value={f.contratDebut} onChange={(e) => set('contratDebut', e.target.value)} />
        </label>
        {f.contratType !== 'CDI' && (
          <label htmlFor="c-fin" style={label}>Fin
            <input id="c-fin" type="date" required min={f.contratDebut || undefined} style={{ ...input, height: 38 }} value={f.contratFin} onChange={(e) => set('contratFin', e.target.value)} />
          </label>
        )}
      </div>
      <label htmlFor="c-note" style={label}>Remarque (facultatif)
        <textarea id="c-note" style={textarea} maxLength={300} value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Avenant n°…, décision de la Direction du…" />
      </label>
    </Fenetre>
  );
}

/** agent : { id, nom, periodeEssaiFin } */
export function DecisionEssai({ agent, onClose, onSaved }) {
  const [decision, setDecision] = useState('confirme');
  const [nouvelleFin, setNouvelleFin] = useState('');
  const [enCours, setEnCours] = useState(false);
  const envoyer = async () => {
    setEnCours(true);
    try {
      const { data } = await espaceRHAPI.decisionEssai(agent.id, { decision, nouvelleFin });
      toast.success(data.message);
      onSaved();
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };
  return (
    <Fenetre titre={`Période d’essai — ${agent.nom}`} onClose={onClose} onSubmit={envoyer}
      pied={<>
        <button type="button" style={{ ...btn(false), height: 38 }} onClick={onClose} disabled={enCours}>Annuler</button>
        <button type="submit" style={{ ...btn(true, enCours), height: 38, background: COULEUR_RH }} disabled={enCours}>{enCours && <Loader size={14} className="animate-spin" />} Enregistrer la décision</button>
      </>}>
      <div style={{ fontSize: 13.5 }}>Fin prévue de la période d’essai : <strong>{fmtDate(agent.periodeEssaiFin)}</strong>.</div>
      <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend style={{ ...label, marginBottom: 6 }}>Décision</legend>
        {[['confirme', 'Concluante : l’agent est confirmé à son poste'], ['prolonge', 'Prolonger la période d’essai']].map(([v, l]) => (
          <label key={v} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, cursor: 'pointer', minHeight: 30 }}>
            <input type="radio" name="decision" value={v} checked={decision === v} onChange={() => setDecision(v)} style={{ width: 18, height: 18 }} /> {l}
          </label>
        ))}
      </fieldset>
      {decision === 'prolonge' && (
        <label htmlFor="e-fin" style={label}>Nouvelle fin
          <input id="e-fin" type="date" required min={lendemain(agent.periodeEssaiFin)} style={{ ...input, height: 38, maxWidth: 200 }} value={nouvelleFin} onChange={(e) => setNouvelleFin(e.target.value)} />
        </label>
      )}
      <div style={small}>Une période d’essai non concluante se traite par le départ de l’agent (fiche › Compte et départ).</div>
    </Fenetre>
  );
}
