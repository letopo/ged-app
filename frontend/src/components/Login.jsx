// frontend/src/components/Login.jsx - VERSION AVEC REDIRECTION PAR RÔLE

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, Link } from 'react-router-dom';
import { authAPI } from '../services/api';
import { LogIn, Mail, Lock, Loader, AlertCircle, Fingerprint } from 'lucide-react';
import { passkeySupport, loginWithPasskey, isCancelled } from '../utils/passkeys';
import TwoFactorVerify from './TwoFactorVerify';
import { isAndroidApp, changerServeurGed } from '../utils/androidApp';
import GedMark from './brand/GedMark';
import { arriveSurEspaceRH, noterEspaceRHOuvert } from '../utils/espaceRH';

const REMEMBER_KEY = 'ged-remember-device';

export default function Login({ onLogin }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [formData, setFormData] = useState({ username: '', password: '' });
  // « Rester connecté sur cet appareil » : choix retenu par le navigateur
  const [remember, setRemember] = useState(() => {
    try { return localStorage.getItem(REMEMBER_KEY) === '1'; } catch { return false; }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [show2FA, setShow2FA] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [twoFA, setTwoFA] = useState({ method: 'totp' }); // méthode, adresse masquée, remarque

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const redirectByRole = (role, connecte) => {
    if (arriveSurEspaceRH(connecte)) { noterEspaceRHOuvert(); navigate('/rh'); return; }
    if (role === 'gardien') navigate('/portail');
    else if (role === 'agent_accueil_php' || role === 'agent_accueil_normal') navigate('/accueil');
    else if (role === 'caissier') navigate('/caisse');
    else navigate('/dashboard');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!formData.username || !formData.password) { setError(t('Veuillez remplir tous les champs')); return; }

    try {
      setLoading(true);
      try { localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0'); } catch { /* stockage indisponible */ }
      const response = await authAPI.login({ ...formData, remember });
      const data = response.data;

      if (data.requires2FA) {
        setTempToken(data.tempToken);
        setTwoFA({ method: data.method || 'totp', maskedEmail: data.maskedEmail, notice: data.notice });
        setShow2FA(true);
        return;
      }

      if (onLogin) onLogin(data.token, data.user);
      redirectByRole(data.user.role, data.user);
    } catch (err) {
      setError(err.response?.data?.error || t('Erreur lors de la connexion'));
    } finally {
      setLoading(false);
    }
  };

  // Connexion sans mot de passe : empreinte, Face ID ou code PIN de l'appareil
  // Dans l’APK Android, la WebView ne gère pas les passkeys : verrouillage natif à la place
  const passkeys = isAndroidApp() ? { supported: false } : passkeySupport();
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const handlePasskey = async () => {
    setError('');
    try { localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0'); } catch { /* stockage indisponible */ }
    try {
      setPasskeyLoading(true);
      const data = await loginWithPasskey({ remember });
      if (onLogin) onLogin(data.token, data.user);
      redirectByRole(data.user.role, data.user);
    } catch (err) {
      if (!isCancelled(err)) setError(err.response?.data?.error || t('Connexion par empreinte ou code PIN impossible. Utilisez votre mot de passe.'));
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handle2FASuccess = (data) => {
    if (onLogin) onLogin(data.token, data.user);
    redirectByRole(data.user.role, data.user);
  };

  if (show2FA) {
    return (
      <TwoFactorVerify
        tempToken={tempToken}
        method={twoFA.method}
        maskedEmail={twoFA.maskedEmail}
        notice={twoFA.notice}
        onSuccess={handle2FASuccess}
        onBack={() => { setShow2FA(false); setTempToken(''); }}
      />
    );
  }

  const inputStyle = {
    width: '100%', paddingLeft: 40, paddingRight: 16, paddingTop: 12, paddingBottom: 12,
    border: '1.5px solid var(--border)', borderRadius: 'var(--radius-3)',
    background: 'var(--surface)', color: 'var(--fg)', fontSize: 14, outline: 'none',
    boxSizing: 'border-box',
  };
  const labelStyle = { display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--fg)', marginBottom: 8 };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(135deg, var(--brand-soft) 0%, var(--surface-2) 100%)',
      padding: '0 16px',
    }}>
      <div style={{ maxWidth: 440, width: '100%' }}>
        <div style={{
          background: 'var(--surface)', borderRadius: 'var(--radius-4)',
          boxShadow: 'var(--shadow-3)', border: '1px solid var(--border)', padding: 32,
        }}>
          <div style={{ textAlign: 'center', marginBottom: 32 }}>
            <div style={{ display: 'inline-flex', marginBottom: 16 }}>
              <GedMark size={64} title="GED-APP" />
            </div>
            <h2 style={{ fontSize: 26, fontWeight: 700, color: 'var(--fg)', margin: 0 }}>{t('Connexion')}</h2>
            <p style={{ color: 'var(--fg-muted)', marginTop: 8, fontSize: 14 }}>{t('Accédez à votre espace GED')}</p>
          </div>

          {error && (
            <div style={{
              marginBottom: 24, padding: 16,
              background: 'var(--danger-soft)', border: '1px solid var(--danger)',
              borderRadius: 'var(--radius-3)', display: 'flex', alignItems: 'flex-start', gap: 8,
            }}>
              <AlertCircle size={18} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 1 }} />
              <span style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div>
              <label style={labelStyle}>{t("Nom d'utilisateur")}</label>
              <div style={{ position: 'relative' }}>
                <Mail size={18} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-muted)' }} />
                <input type="text" name="username" autoComplete="username" autoCapitalize="none" value={formData.username} onChange={handleChange}
                  style={inputStyle} placeholder={t("Entrez votre nom d'utilisateur")} disabled={loading} />
              </div>
            </div>

            <div>
              <label style={labelStyle}>{t('Mot de passe')}</label>
              <div style={{ position: 'relative' }}>
                <Lock size={18} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-muted)' }} />
                <input type="password" name="password" autoComplete="current-password" value={formData.password} onChange={handleChange}
                  style={inputStyle} placeholder={t('Entrez votre mot de passe')} disabled={loading} />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', fontSize: 13, color: 'var(--fg)' }}>
              <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} disabled={loading}
                style={{ width: 16, height: 16, marginTop: 1, accentColor: 'var(--brand)', flexShrink: 0 }} />
              <span>
                {t('Rester connecté sur cet appareil')}
                <span style={{ display: 'block', fontSize: 12, color: 'var(--fg-muted)', marginTop: 2 }}>
                  {t('Pas de déconnexion automatique. À ne pas cocher sur un ordinateur partagé.')}
                </span>
              </span>
            </label>

            <button type="submit" disabled={loading} style={{
              width: '100%', padding: '12px 16px',
              background: 'var(--brand)', color: '#fff',
              border: 'none', borderRadius: 'var(--radius-3)', fontSize: 14, fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.7 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              transition: 'background .15s',
            }}
              onMouseEnter={e => { if (!loading) e.currentTarget.style.background = 'var(--brand-active)'; }}
              onMouseLeave={e => e.currentTarget.style.background = 'var(--brand)'}
            >
              {loading ? <><Loader size={18} className="animate-spin" />{t('Connexion en cours...')}</> : <><LogIn size={18} />{t('Se connecter')}</>}
            </button>

            {passkeys.supported && !passkeys.needsDomain && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--fg-muted)', fontSize: 12 }}>
                  <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />{t('ou')}<span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                </div>
                <button type="button" onClick={handlePasskey} disabled={loading || passkeyLoading} style={{
                  width: '100%', padding: '11px 16px', background: 'var(--surface)', color: 'var(--fg)',
                  border: '1.5px solid var(--border)', borderRadius: 'var(--radius-3)', fontSize: 14, fontWeight: 600,
                  cursor: loading || passkeyLoading ? 'not-allowed' : 'pointer', opacity: passkeyLoading ? 0.7 : 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}>
                  {passkeyLoading ? <Loader size={18} className="animate-spin" /> : <Fingerprint size={18} style={{ color: 'var(--brand)' }} />}
                  {t('Empreinte, Face ID ou code PIN')}
                </button>
                <p style={{ margin: '-8px 0 0', fontSize: 12, color: 'var(--fg-muted)', textAlign: 'center' }}>
                  {t('Sans mot de passe, sur les appareils où vous l’avez activé (Paramètres › Sécurité).')}
                </p>
              </>
            )}
          </form>

          <div style={{ marginTop: 24, textAlign: 'center' }}>
            <p style={{ color: 'var(--fg-muted)', fontSize: 13 }}>
              {t('Pas encore de compte ?')}{' '}
              <Link to="/register" style={{ color: 'var(--brand)', fontWeight: 500, textDecoration: 'none' }}>
                {t('Créer un compte')}
              </Link>
            </p>
            <p style={{ color: 'var(--fg-muted)', fontSize: 13, marginTop: 8 }}>
              <Link to="/verify" style={{ color: 'var(--brand)', fontWeight: 500, textDecoration: 'none' }}>
                {t('Vérifier un document signé')}
              </Link>
            </p>
            {isAndroidApp() && (
              <p style={{ color: 'var(--fg-muted)', fontSize: 13, marginTop: 8 }}>
                {t('Serveur')} : {window.location.host}{' · '}
                <button type="button" onClick={changerServeurGed} style={{
                  border: 'none', background: 'none', padding: 0, cursor: 'pointer',
                  color: 'var(--brand)', fontWeight: 500, fontSize: 13,
                }}>
                  {t('Changer de serveur')}
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
