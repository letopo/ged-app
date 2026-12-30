// frontend/src/components/AssistanceSettingsPanel.jsx
// Paramètres › IA · OCR › Assistance : IA installée sur un serveur de l'hôpital
// (Ollama), à qui l'on écrit dans la Discussion. Réservé au super-administrateur.
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader, Bot, Save, CheckCircle, AlertCircle, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { integrationsAPI } from '../services/api';
import { inputStyle, hintStyle, btn, Field, Notice, EnableToggle } from './SettingsFormParts';

export default function AssistanceSettingsPanel({ tenantId = null }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [cfg, setCfg] = useState({});
  const [modeles, setModeles] = useState([]);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);

  const apply = (payload) => {
    setData(payload);
    setEnabled(Boolean(payload.integration?.enabled));
    setCfg({ ...(payload.integration?.config || {}) });
  };
  useEffect(() => {
    integrationsAPI.get('assistant', tenantId)
      .then((res) => apply(res.data))
      .catch((err) => setData({ error: err.response?.data?.message || t('Impossible de charger les réglages.') }));
  }, [tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  if (data.error) return <Notice tone="error" icon={AlertCircle}>{data.error}</Notice>;
  if (!data.canManage) return null;

  const set = (k) => (e) => setCfg((c) => ({ ...c, [k]: e.target.value }));
  const run = async (kind) => {
    setBusy(kind); setResult(null);
    try {
      const res = await integrationsAPI[kind]('assistant', { enabled, config: cfg }, tenantId);
      if (kind === 'save') { apply(res.data); toast.success(res.data.message || t('Réglages enregistrés.')); }
      else { setModeles(res.data.modeles || []); setResult({ ok: true, message: res.data.message }); }
    } catch (err) {
      const message = err.response?.data?.message || t('Échec.');
      if (kind === 'save') toast.error(message); else setResult({ ok: false, message });
    } finally { setBusy(null); }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); run('save'); }} style={{ marginTop: 32, paddingTop: 24, borderTop: '1px solid var(--border)' }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--fg)', margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <Bot size={18} /> {t('Assistance (IA de l’hôpital)')}
      </h2>
      <p style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 20 }}>
        {t('IA installée sur un serveur de l’hôpital, à qui l’on écrit dans la Discussion. Elle compte et retrouve les documents de la GED selon les droits de chacun, et lit le document partagé dans la conversation. Elle ne consulte ni Sage ni le DME.')}
      </p>
      <EnableToggle checked={enabled} onChange={(e) => setEnabled(e.target.checked)}>{t('Afficher Assistance dans la Discussion')}</EnableToggle>
      <Field label={t('Adresse du serveur d’IA')} hint={t('Serveur Ollama du réseau local, avec son port.')}>
        <input style={inputStyle} value={cfg.url || ''} onChange={set('url')} placeholder="http://192.168.1.10:11434" />
      </Field>
      <Field label={t('Modèle')} hint={t('« Tester » affiche les modèles installés sur le serveur.')}>
        <input style={inputStyle} value={cfg.model || ''} onChange={set('model')} list="assistant-models" />
        <datalist id="assistant-models">{modeles.map((m) => <option key={m} value={m} />)}</datalist>
      </Field>
      <Field label={t('Qui peut l’utiliser')}>
        <select style={inputStyle} value={cfg.access || 'superadmin'} onChange={set('access')}>
          <option value="superadmin">{t('Super-administrateur seulement (essai)')}</option>
          <option value="admins">{t('Administrateurs')}</option>
          <option value="direction">{t('Administrateurs et direction (DG, DGA)')}</option>
          <option value="tous">{t('Tout le personnel')}</option>
        </select>
        <div style={hintStyle}>{t('Une seule question est traitée à la fois : ouvrez l’accès petit à petit.')}</div>
      </Field>
      {result && <Notice tone={result.ok ? 'ok' : 'error'} icon={result.ok ? CheckCircle : AlertCircle}>{result.message}</Notice>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" onClick={() => run('test')} disabled={Boolean(busy)} style={{ ...btn(false), opacity: busy ? 0.6 : 1 }}>
          {busy === 'test' ? <Loader size={13} className="animate-spin" /> : <Zap size={13} />} {t('Tester')}
        </button>
        <button type="submit" disabled={Boolean(busy)} style={{ ...btn(true), opacity: busy ? 0.7 : 1 }}>
          {busy === 'save' ? <Loader size={13} className="animate-spin" /> : <Save size={13} />} {t('Enregistrer')}
        </button>
      </div>
    </form>
  );
}
