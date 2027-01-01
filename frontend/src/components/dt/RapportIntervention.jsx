// Rapport d'intervention d'une demande de travaux (25/12/2026) : exigé pour
// valider l'étape du service technique, et pour répondre à une contestation.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Wrench } from 'lucide-react';

export const RESULTATS = [
  ['repare', 'Réparé, remis en service'],
  ['partiel', 'Réparé partiellement'],
  ['non_reparable', 'Non réparable'],
  ['sans_panne', 'Aucune panne constatée'],
];

export const rapportVide = () => ({ travaux: '', resultat: '', pieces: '', heures: '', minutes: '', equipement: '', numeroSerie: '' });

/** Rapport prêt à envoyer, ou message d'erreur. */
export function rapportPourEnvoi(r, t = (x) => x) {
  if (!r || String(r.travaux || '').trim().length < 5) return { erreur: t('Décrivez les travaux réalisés (rapport d’intervention).') };
  if (!r.resultat) return { erreur: t('Choisissez le résultat de l’intervention.') };
  const h = Number(r.heures || 0); const m = Number(r.minutes || 0);
  const duree = r.heures === '' && r.minutes === '' ? null : Math.round(h * 60 + m);
  return {
    intervention: {
      travaux: r.travaux.trim(), resultat: r.resultat, pieces: r.pieces?.trim() || null,
      dureeMinutes: Number.isFinite(duree) ? duree : null,
      equipement: r.equipement?.trim() || null, numeroSerie: r.numeroSerie?.trim() || null,
    },
  };
}

export const libelleResultat = (code) => RESULTATS.find(([c]) => c === code)?.[1] || code;
export const dureeLisible = (min) => {
  if (min === null || min === undefined) return null;
  const h = Math.floor(min / 60); const m = min % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
};

const champ = { width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, boxSizing: 'border-box', outline: 'none' };
const etiquette = { fontSize: 12, fontWeight: 600, color: 'var(--fg-muted)', display: 'block', marginBottom: 4 };

// equipementConnu : choisi dans la GMAO, son nom et son n° de série sont repris par le serveur
export default function RapportIntervention({ value, onChange, titre, equipementConnu = false }) {
  const { t } = useTranslation();
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div style={{ padding: 12, marginBottom: 16, border: '1px solid rgba(14,165,233,0.4)', borderRadius: 'var(--radius-3)', background: 'rgba(14,165,233,0.05)', display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Wrench size={16} style={{ color: '#0284c7' }} />
        <strong style={{ fontSize: 13, color: '#075985' }}>{titre || t('Rapport d’intervention (obligatoire pour valider)')}</strong>
      </div>
      <div>
        <label style={etiquette}>{t('Travaux réalisés *')}</label>
        <textarea rows={3} maxLength={2000} style={{ ...champ, resize: 'vertical' }} value={value.travaux} onChange={set('travaux')}
          placeholder={t('Diagnostic, réparation effectuée, réglages, essais…')} />
      </div>
      <div>
        <label style={etiquette}>{t('Résultat *')}</label>
        <select style={champ} value={value.resultat} onChange={set('resultat')}>
          <option value="">{t('— Choisir —')}</option>
          {RESULTATS.map(([c, l]) => <option key={c} value={c}>{t(l)}</option>)}
        </select>
      </div>
      <div>
        <label style={etiquette}>{t('Pièces utilisées')}</label>
        <input style={champ} maxLength={1000} value={value.pieces} onChange={set('pieces')} placeholder={t('Désignation, quantité… (facultatif)')} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        <div>
          <label style={etiquette}>{t('Durée')}</label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="number" min="0" max="999" style={{ ...champ, width: 70 }} value={value.heures} onChange={set('heures')} placeholder="0" />
            <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>h</span>
            <input type="number" min="0" max="59" style={{ ...champ, width: 70 }} value={value.minutes} onChange={set('minutes')} placeholder="0" />
            <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>min</span>
          </div>
        </div>
        {!equipementConnu && <div>
          <label style={etiquette}>{t('Équipement')}</label>
          <input style={champ} maxLength={200} value={value.equipement} onChange={set('equipement')} placeholder={t('Facultatif')} />
        </div>}
        {!equipementConnu && <div>
          <label style={etiquette}>{t('N° de série')}</label>
          <input style={champ} maxLength={100} value={value.numeroSerie} onChange={set('numeroSerie')} placeholder={t('Facultatif')} />
        </div>}
      </div>
      <p style={{ fontSize: 11, color: 'var(--fg-muted)', margin: 0 }}>
        {equipementConnu && <>{t('L’intervention sera ajoutée à la fiche de vie de l’équipement.')} </>}
        {t('Le service demandeur devra ensuite confirmer que tout fonctionne.')}
      </p>
    </div>
  );
}
