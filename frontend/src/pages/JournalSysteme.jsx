// frontend/src/pages/JournalSysteme.jsx
// Journal système (super-administrateur, contrôlé aussi côté serveur) :
// ce qui se passe sur la GED sans passer par `docker logs`.
//  - Vue d'ensemble : compteurs 24 h / 7 jours, adresses à surveiller
//  - Erreurs du serveur : avertissements et erreurs (déjà masqués), regroupés
//  - Sécurité : connexions, échecs, blocages, accès refusés, changements de compte
// Conservation 90 jours (purge automatique côté serveur).
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollText, RefreshCw, Loader, ShieldAlert, AlertTriangle, XCircle, LogIn, Ban, Search, ChevronDown, ChevronRight } from 'lucide-react';
import { journalSystemeAPI } from '../services/api';

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-3)', boxShadow: 'var(--shadow-1)' };
const btn = (actif) => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 'var(--radius-2)',
  border: actif ? 'none' : '1px solid var(--border)', background: actif ? 'var(--primary, #2563EB)' : 'var(--surface)',
  color: actif ? '#fff' : 'var(--fg)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
});
const champ = {
  padding: '7px 10px', borderRadius: 'var(--radius-2)', border: '1.5px solid var(--border)',
  background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, outline: 'none',
};
const th = { textAlign: 'left', padding: '8px 10px', fontSize: 12, fontWeight: 700, color: 'var(--fg-muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' };
const td = { padding: '8px 10px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'top' };

const ACTIONS = {
  LOGIN: 'Connexion réussie',
  LOGIN_FAILED: 'Connexion échouée',
  LOGIN_BLOCKED: 'Compte désactivé',
  LOGIN_2FA_FAILED: 'Code 2FA incorrect',
  LOGIN_RATE_LIMITED: 'Trop de tentatives',
  ACCESS_DENIED: 'Accès refusé',
  LOGOUT_DEVICE: 'Appareil déconnecté',
  LOGOUT_OTHER_DEVICES: 'Autres appareils déconnectés',
  PASSKEY_ADDED: 'Empreinte / clé ajoutée',
  PASSKEY_REMOVED: 'Empreinte / clé retirée',
  '2FA_RESET_BY_ADMIN': '2FA réinitialisée par un admin',
  ROLE_CHANGED: 'Rôle modifié',
};
const GRAVE = new Set(['LOGIN_FAILED', 'LOGIN_BLOCKED', 'LOGIN_2FA_FAILED', 'LOGIN_RATE_LIMITED', 'ACCESS_DENIED']);
const ROUGE = 'var(--danger, #DC2626)';
const ORANGE = 'var(--warning, #CA8A04)';

const fmt = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
const nb = (n) => Number(n || 0).toLocaleString('fr-FR');

function details(d) {
  if (!d || typeof d !== 'object') return '';
  const parts = [];
  if (d.motif) parts.push(d.motif);
  if (d.identifiant) parts.push(`identifiant « ${d.identifiant} »`);
  if (d.methode && d.chemin) parts.push(`${d.methode} ${d.chemin}`);
  else if (d.methode) parts.push(`par ${d.methode}`);
  if (d.method) parts.push(`par ${d.method}`);
  return parts.join(' — ');
}

function Tuile({ icon: Icon, titre, h24, j7, alerte }) {
  return (
    <div style={{ ...card, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
        <Icon size={14} /> {titre}
      </div>
      <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6, color: alerte && h24 > 0 ? alerte : 'var(--fg)' }}>{nb(h24)}</div>
      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>dernières 24 h · {nb(j7)} sur 7 jours</div>
    </div>
  );
}

function Pagination({ page, pages, total, onPage }) {
  if (!total) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 4px 0', fontSize: 13, color: 'var(--fg-muted)' }}>
      <span>{nb(total)} ligne{total > 1 ? 's' : ''}</span>
      <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button style={btn(false)} disabled={page <= 1} onClick={() => onPage(page - 1)}>Précédent</button>
        <span>Page {page} / {Math.max(1, pages)}</span>
        <button style={btn(false)} disabled={page >= pages} onClick={() => onPage(page + 1)}>Suivant</button>
      </span>
    </div>
  );
}

function Filtres({ children }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>{children}</div>;
}

function Recherche({ valeur, onChange, placeholder }) {
  return (
    <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--fg-muted)' }} />
      <input style={{ ...champ, paddingLeft: 28, width: 230 }} value={valeur} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}

function Periode({ du, au, onDu, onAu }) {
  return (
    <>
      <input type="date" style={champ} value={du} onChange={(e) => onDu(e.target.value)} title="Du" />
      <input type="date" style={champ} value={au} onChange={(e) => onAu(e.target.value)} title="Au" />
    </>
  );
}

// Retarde la recherche le temps de la frappe
function useDiffere(valeur, ms = 350) {
  const [v, setV] = useState(valeur);
  useEffect(() => { const t = setTimeout(() => setV(valeur), ms); return () => clearTimeout(t); }, [valeur, ms]);
  return v;
}

function OngletErreurs({ rafraichir }) {
  const [niveau, setNiveau] = useState('');
  const [q, setQ] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [ouvert, setOuvert] = useState(null);
  const qd = useDiffere(q);

  useEffect(() => { setPage(1); }, [niveau, qd, du, au]);
  useEffect(() => {
    let annule = false;
    setData(null);
    journalSystemeAPI.erreurs({ niveau: niveau || undefined, q: qd || undefined, du: du || undefined, au: au || undefined, page })
      .then((r) => { if (!annule) setData(r.data); })
      .catch(() => { if (!annule) setData({ erreur: true }); });
    return () => { annule = true; };
  }, [niveau, qd, du, au, page, rafraichir]);

  return (
    <div>
      <Filtres>
        <select style={champ} value={niveau} onChange={(e) => setNiveau(e.target.value)}>
          <option value="">Erreurs et avertissements</option>
          <option value="error">Erreurs seulement</option>
          <option value="warn">Avertissements seulement</option>
        </select>
        <Recherche valeur={q} onChange={setQ} placeholder="Rechercher dans les messages" />
        <Periode du={du} au={au} onDu={setDu} onAu={setAu} />
      </Filtres>
      {!data ? <Chargement /> : data.erreur ? <Vide texte="Impossible de lire le journal." /> : !data.lignes.length ? <Vide texte="Aucune erreur sur cette période." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th} /><th style={th}>Dernière fois</th><th style={th}>Niveau</th><th style={th}>Message</th><th style={{ ...th, textAlign: 'right' }}>Fois</th></tr></thead>
            <tbody>
              {data.lignes.map((l) => {
                const plie = ouvert !== l.id;
                const [titre, ...pile] = l.message.split('\n');
                return (
                  <tr key={l.id} onClick={() => setOuvert(plie ? l.id : null)} style={{ cursor: pile.length ? 'pointer' : 'default' }}>
                    <td style={{ ...td, width: 18, color: 'var(--fg-muted)' }}>{pile.length ? (plie ? <ChevronRight size={14} /> : <ChevronDown size={14} />) : null}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(l.dernier)}{l.occurrences > 1 && <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>depuis {fmt(l.premier)}</div>}</td>
                    <td style={td}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700, color: l.niveau === 'error' ? ROUGE : ORANGE }}>
                        {l.niveau === 'error' ? <XCircle size={14} /> : <AlertTriangle size={14} />}{l.niveau === 'error' ? 'Erreur' : 'Avertissement'}
                      </span>
                    </td>
                    <td style={{ ...td, wordBreak: 'break-word' }}>
                      {titre}
                      {!plie && pile.length > 0 && <pre style={{ margin: '6px 0 0', fontSize: 11, whiteSpace: 'pre-wrap', color: 'var(--fg-muted)' }}>{pile.join('\n')}</pre>}
                    </td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{nb(l.occurrences)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

function OngletSecurite({ rafraichir, typeInitial }) {
  const [type, setType] = useState(typeInitial || '');
  const [q, setQ] = useState('');
  const [du, setDu] = useState('');
  const [au, setAu] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const qd = useDiffere(q);

  useEffect(() => { setType(typeInitial || ''); }, [typeInitial]);
  useEffect(() => { setPage(1); }, [type, qd, du, au]);
  useEffect(() => {
    let annule = false;
    setData(null);
    journalSystemeAPI.securite({ type: type || undefined, q: qd || undefined, du: du || undefined, au: au || undefined, page })
      .then((r) => { if (!annule) setData(r.data); })
      .catch(() => { if (!annule) setData({ erreur: true }); });
    return () => { annule = true; };
  }, [type, qd, du, au, page, rafraichir]);

  return (
    <div>
      <Filtres>
        <select style={champ} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Tous les événements</option>
          <option value="echecs">Connexions échouées et blocages</option>
          <option value="refus">Accès refusés</option>
          <option value="connexions">Connexions et déconnexions</option>
          <option value="comptes">Changements de compte (rôle, 2FA, empreinte)</option>
        </select>
        <Recherche valeur={q} onChange={setQ} placeholder="Utilisateur, e-mail ou adresse IP" />
        <Periode du={du} au={au} onDu={setDu} onAu={setAu} />
      </Filtres>
      {!data ? <Chargement /> : data.erreur ? <Vide texte="Impossible de lire le journal." /> : !data.lignes.length ? <Vide texte="Aucun événement sur cette période." /> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Date</th><th style={th}>Événement</th><th style={th}>Utilisateur</th><th style={th}>Adresse IP</th><th style={th}>Appareil</th><th style={th}>Détail</th></tr></thead>
            <tbody>
              {data.lignes.map((l) => (
                <tr key={l.id}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(l.date)}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600, color: GRAVE.has(l.action) ? ROUGE : 'var(--fg)' }}>{ACTIONS[l.action] || l.action}</td>
                  <td style={td}>{l.utilisateur || <span style={{ color: 'var(--fg-muted)' }}>inconnu</span>}</td>
                  <td style={{ ...td, fontFamily: 'monospace', fontSize: 12 }}>{l.ip || '—'}</td>
                  <td style={{ ...td, color: 'var(--fg-muted)' }}>{l.appareil || '—'}</td>
                  <td style={{ ...td, color: 'var(--fg-muted)', wordBreak: 'break-word' }}>{details(l.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

const Chargement = () => <div style={{ padding: 30, textAlign: 'center', color: 'var(--fg-muted)' }}><Loader size={18} className="animate-spin" /></div>;
const Vide = ({ texte }) => <div style={{ padding: 30, textAlign: 'center', color: 'var(--fg-muted)', fontSize: 14 }}>{texte}</div>;

export default function JournalSysteme() {
  const [onglet, setOnglet] = useState('securite');
  const [typeSecu, setTypeSecu] = useState('');
  const [resume, setResume] = useState(null);
  const [rafraichir, setRafraichir] = useState(0);
  const [chargement, setChargement] = useState(false);

  const charger = useCallback(() => {
    setChargement(true);
    journalSystemeAPI.resume()
      .then((r) => setResume(r.data))
      .catch(() => setResume({ erreur: true }))
      .finally(() => setChargement(false));
  }, []);
  useEffect(() => { charger(); }, [charger, rafraichir]);

  const voir = (o, type = '') => { setOnglet(o); setTypeSecu(type); };

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1300, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, display: 'flex', alignItems: 'center', gap: 8 }}><ScrollText size={22} /> Journal système</h1>
          <div style={{ fontSize: 13, color: 'var(--fg-muted)', marginTop: 4 }}>
            Erreurs du serveur et événements de sécurité, sans données personnelles dans les messages.
            Conservés {resume?.conservationJours || 90} jours, puis effacés automatiquement.
          </div>
        </div>
        <button style={btn(false)} onClick={() => setRafraichir((n) => n + 1)} disabled={chargement}>
          <RefreshCw size={14} className={chargement ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {resume && !resume.erreur && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            <Tuile icon={XCircle} titre="Erreurs" h24={resume.erreurs.h24} j7={resume.erreurs.j7} alerte={ROUGE} />
            <Tuile icon={AlertTriangle} titre="Avertissements" h24={resume.avertissements.h24} j7={resume.avertissements.j7} />
            <Tuile icon={LogIn} titre="Connexions réussies" h24={resume.connexions.h24} j7={resume.connexions.j7} />
            <Tuile icon={ShieldAlert} titre="Connexions échouées" h24={resume.echecs.h24} j7={resume.echecs.j7} alerte={ROUGE} />
            <Tuile icon={Ban} titre="Accès refusés" h24={resume.refus.h24} j7={resume.refus.j7} alerte={ORANGE} />
          </div>
          {resume.suspects.length > 0 && (
            <div style={{ ...card, padding: '12px 16px', borderColor: ROUGE }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: ROUGE, fontSize: 14 }}>
                <ShieldAlert size={16} /> À surveiller : adresses avec au moins 5 connexions échouées en 24 h
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {resume.suspects.map((s) => (
                  <span key={s.ip} style={{ fontSize: 13, padding: '4px 10px', borderRadius: 999, background: 'var(--surface-2, rgba(220,38,38,0.08))', border: '1px solid var(--border)' }}>
                    <b style={{ fontFamily: 'monospace' }}>{s.ip || '?'}</b> · {s.n} échecs · dernier {fmt(s.dernier)}
                  </span>
                ))}
              </div>
              <button style={{ ...btn(false), marginTop: 10 }} onClick={() => voir('securite', 'echecs')}>Voir les connexions échouées</button>
            </div>
          )}
        </>
      )}
      {resume?.erreur && <div style={{ ...card, padding: 14, color: ROUGE }}>Impossible de lire le résumé du journal.</div>}

      <div style={{ ...card, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button style={btn(onglet === 'securite')} onClick={() => voir('securite')}><ShieldAlert size={14} /> Sécurité</button>
          <button style={btn(onglet === 'erreurs')} onClick={() => voir('erreurs')}><XCircle size={14} /> Erreurs du serveur</button>
        </div>
        {onglet === 'securite'
          ? <OngletSecurite rafraichir={rafraichir} typeInitial={typeSecu} />
          : <OngletErreurs rafraichir={rafraichir} />}
      </div>
    </div>
  );
}
