// frontend/src/pages/SuiviCommandes.jsx — Suivi des commandes fournisseurs (23/12/2026)
// Chaque service a son propre suivi ; ses membres y travaillent ensemble, en
// direct. Repris du classeur Excel de l'Informatique (commandes, articles,
// réceptions, factures, caisse, tableau de bord), avec en plus l'historique,
// les retenues à la source et les fournisseurs communs à l'établissement.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Loader, Plus, Upload, Search, ShoppingCart, BarChart3, Truck, Settings, RefreshCw, AlertTriangle, Pencil, Landmark, Download, Bell } from 'lucide-react';
import { commandesAPI } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import FicheCommande from '../components/commandes/FicheCommande';
import BonsSignes from '../components/commandes/BonsSignes';
import { input, btn, iconBtn, label, th, td, tdNum, small, carte, badge, fmt, fmtF, fmtDate, pct, errMsg } from '../components/commandes/styles';

const annee = new Date().getFullYear();

/** Ce que dit Sage d'une commande, par rapport au suivi (étape 3). */
export function sageCommande(c) {
  const fs = (c.factures || []).filter((f) => f.sageStatut);
  if (!fs.length) return null;
  const aReporter = fs.some((f) => ['Payée', 'Payée (à confirmer)'].includes(f.sageStatut) && f.sageDetails?.montantPaye && (Number(f.montantPaye) || 0) + 1 < f.sageDetails.montantPaye);
  if (aReporter) return { texte: 'Paiement trouvé dans Sage', ton: 'Payée', aReporter: true };
  if (fs.some((f) => f.sageStatut === 'Payée (à confirmer)')) return { texte: 'Sage : à confirmer', ton: 'Payée (à confirmer)' };
  if (fs.some((f) => f.sageStatut === 'Paiement non retrouvé' && Number(f.montantPaye) > 0)) return { texte: 'Sage : paiement non retrouvé', ton: 'Paiement non retrouvé' };
  if (fs.every((f) => f.sageStatut === 'Payée')) return { texte: '✓ Payée dans Sage', ton: 'Payée' };
  return { texte: `Sage : ${fs[0].sageStatut.toLowerCase()}`, ton: fs[0].sageStatut };
}

// ── À traiter : alertes du service (étape 4) ────────────────────────────────
const TON_ALERTE = { danger: 'var(--danger)', attention: 'var(--warning)', info: 'var(--brand)' };
function ATraiter({ alertes, onOuvrir }) {
  const [ouvert, setOuvert] = useState(false);
  if (!alertes?.length) return null;
  const nb = (niv) => alertes.filter((a) => a.niveau === niv).length;
  const visibles = ouvert ? alertes : alertes.slice(0, 4);
  return (
    <div style={{ ...carte, display: 'flex', flexDirection: 'column', gap: 6, borderLeft: `3px solid ${TON_ALERTE[alertes[0].niveau]}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Bell size={15} style={{ color: TON_ALERTE[alertes[0].niveau] }} />
        <strong style={{ fontSize: 13, flex: 1 }}>À traiter : {alertes.length} point{alertes.length > 1 ? 's' : ''}</strong>
        <span style={small}>{[nb('danger') && `${nb('danger')} urgent(s)`, nb('attention') && `${nb('attention')} à surveiller`, nb('info') && `${nb('info')} pour info`].filter(Boolean).join(' · ')}</span>
      </div>
      {visibles.map((a) => (
        <button key={a.cle} type="button" onClick={() => onOuvrir(a.commandeId)}
          style={{ display: 'flex', gap: 8, alignItems: 'baseline', background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: 'var(--fg)' }}>
          <span style={{ width: 8, height: 8, borderRadius: 4, background: TON_ALERTE[a.niveau], flexShrink: 0, transform: 'translateY(-1px)' }} />
          <span><strong>{a.numero}</strong>{a.fournisseur ? ` · ${a.fournisseur}` : ''} — {a.texte}</span>
        </button>
      ))}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        {alertes.length > 4 && <button type="button" style={btn(false)} onClick={() => setOuvert((x) => !x)}>{ouvert ? 'Réduire' : `Voir les ${alertes.length}`}</button>}
        <span style={small}>Les membres du service reçoivent chaque matin les nouveaux points (notification et e-mail).</span>
      </div>
    </div>
  );
}

// ── Vérification des paiements dans Sage (tout le service) ───────────────────
function VerifSage({ service, ecriture, onClose, onFait }) {
  const [res, setRes] = useState(null);
  const [enCours, setEnCours] = useState(false);
  const lancer = async (reporter) => {
    setEnCours(true);
    try {
      const { data } = await commandesAPI.verifierSageService(service.id, reporter);
      setRes(data);
      onFait();
      if (reporter) toast.success(`${data.reportees.length} paiement(s) repris de Sage dans le suivi.`);
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };
  useEffect(() => { lancer(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nbPayees = res?.resume?.['Payée'] || 0;
  return (
    <div style={{ ...carte, display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'var(--brand)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Landmark size={15} style={{ color: 'var(--brand)' }} />
        <strong style={{ flex: 1 }}>Paiements dans la comptabilité (Sage) — {service.name}</strong>
        {enCours && <Loader size={14} className="animate-spin" />}
      </div>
      <p style={{ ...small, margin: 0 }}>La GED lit le compte de chaque fournisseur dans Sage (lecture seule) et retrouve la facture puis son règlement. Rien n’est modifié dans Sage.</p>
      {res && (
        <div style={{ fontSize: 13, lineHeight: 1.7 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {Object.entries(res.resume).filter(([, n]) => n).map(([st, n]) => <span key={st} style={badge(st)}>{st} : {n}</span>)}
            {!Object.values(res.resume).some(Boolean) && <span style={small}>Aucune facture à vérifier.</span>}
          </div>
          {res.sansCompte.length > 0 && <div style={{ color: 'var(--warning)' }}>⚠ Sans compte Sage (onglet Fournisseurs) : {res.sansCompte.join(', ')}</div>}
          {res.reportees.length > 0 && <div>Repris dans le suivi : {res.reportees.map((r) => `${r.commande} (${fmtF(r.montant)})`).join(', ')}</div>}
          <div style={small}>Le détail est dans l’onglet Factures de chaque commande ; la colonne Paiement de la liste signale les écarts.</div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" style={btn(false)} onClick={onClose}>Fermer</button>
        {ecriture && res && nbPayees > 0 && (
          <button type="button" style={btn(true, enCours)} disabled={enCours} onClick={() => lancer(true)} title="Seulement les règlements lettrés avec la facture dans Sage">
            Reporter les paiements certains dans le suivi
          </button>
        )}
      </div>
    </div>
  );
}
const ONGLETS = [
  { id: 'commandes', label: 'Commandes', icon: ShoppingCart },
  { id: 'tableau', label: 'Tableau de bord', icon: BarChart3 },
  { id: 'fournisseurs', label: 'Fournisseurs', icon: Truck },
];

// ── Tableau de bord ──────────────────────────────────────────────────────────
function Tuile({ titre, valeur, sous, alerte }) {
  return (
    <div style={{ ...carte, padding: 12 }}>
      <div style={small}>{titre}</div>
      <div style={{ fontSize: 19, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: alerte ? 'var(--danger)' : 'var(--fg)' }}>{valeur}</div>
      {sous && <div style={small}>{sous}</div>}
    </div>
  );
}

function PetitTableau({ titre, colonnes, lignes }) {
  return (
    <div style={{ ...carte, minWidth: 0 }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{titre}</div>
      <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{colonnes.map((c, i) => <th key={c} style={{ ...th, position: 'static', ...(i ? { textAlign: 'right' } : {}) }}>{c}</th>)}</tr></thead>
        <tbody>
          {lignes.length === 0 && <tr><td colSpan={colonnes.length} style={{ ...td, ...small }}>—</td></tr>}
          {lignes.map((l, i) => <tr key={i}>{l.map((v, j) => <td key={j} style={j ? { ...tdNum, whiteSpace: 'nowrap' } : td}>{v}</td>)}</tr>)}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function TableauDeBord({ t, du, au, setDu, setAu }) {
  if (!t) return null;
  const c = t.commandes; const f = t.factures; const k = t.caisse;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label style={label}>Du<input type="date" style={{ ...input, width: 150 }} value={du} onChange={(e) => setDu(e.target.value)} /></label>
        <label style={label}>Au<input type="date" style={{ ...input, width: 150 }} value={au} onChange={(e) => setAu(e.target.value)} /></label>
        {[annee - 1, annee].map((a) => (
          <button key={a} type="button" style={btn(du === `${a}-01-01` && au === `${a}-12-31`)} onClick={() => { setDu(`${a}-01-01`); setAu(`${a}-12-31`); }}>{a}</button>
        ))}
        <button type="button" style={btn(!du && !au)} onClick={() => { setDu(''); setAu(''); }}>Tout</button>
        <span style={small}>Période sur la date de commande.</span>
      </div>

      <div style={{ fontWeight: 700, fontSize: 13 }}>Commandes et réceptions</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        <Tuile titre="Commandes" valeur={fmt(c.nb)} sous={`${fmt(c.articles)} article(s)`} />
        <Tuile titre="Montant TTC" valeur={fmtF(c.montantTtc)} sous={`HT ${fmtF(c.montantHt)} · moyenne ${fmtF(c.moyenneTtc)}`} />
        <Tuile titre="Reçues entièrement" valeur={fmt(c.recues)} sous={`taux de réception ${pct(c.tauxReception)}`} />
        <Tuile titre="Partiellement reçues" valeur={fmt(c.partielles)} sous={`${fmt(c.nonRecues)} non reçue(s)`} />
        <Tuile titre="Livraisons en retard" valeur={fmt(c.enRetard)} alerte={c.enRetard > 0} sous="date prévue dépassée" />
      </div>

      <div style={{ fontWeight: 700, fontSize: 13 }}>Factures et paiements</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        <Tuile titre="Facturé" valeur={fmtF(f.montantFacture)} sous={`${fmt(f.nb)} facture(s)`} />
        <Tuile titre="Payé" valeur={fmtF(f.montantPaye)} sous={f.retenues ? `+ ${fmtF(f.retenues)} de retenues` : ''} />
        <Tuile titre="Reste à payer" valeur={fmtF(f.resteAPayer)} alerte={f.resteAPayer > 0} sous={`taux de règlement ${pct(f.tauxReglement)}`} />
        <Tuile titre="Factures en retard" valeur={fmt(f.enRetard)} alerte={f.enRetard > 0} sous="échéance dépassée" />
        <Tuile titre="Commandes non facturées" valeur={fmt(f.nonFacturees)} />
      </div>

      <div style={{ fontWeight: 700, fontSize: 13 }}>Caisse</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        <Tuile titre="Pièces de caisse" valeur={fmt(k.nb)} />
        <Tuile titre="Total avancé" valeur={fmtF(k.avance)} />
        <Tuile titre="Total justifié" valeur={fmtF(k.justifie)} />
        <Tuile titre="À justifier" valeur={fmt(k.aJustifier)} alerte={k.aJustifier > 0} />
        <Tuile titre="Reliquats à rendre" valeur={fmtF(k.reliquats)} alerte={k.reliquats > 0} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
        <PetitTableau titre="Statut des commandes" colonnes={['Statut', 'Nb', 'Montant TTC']}
          lignes={t.parStatut.filter((s) => s.nb).map((s) => [<span style={badge(s.statut)}>{s.statut}</span>, fmt(s.nb), fmtF(s.montant)])} />
        <PetitTableau titre="Statut des factures" colonnes={['Statut', 'Nb', 'Montant TTC']}
          lignes={f.parStatut.filter((s) => s.nb).map((s) => [<span style={badge(s.statut)}>{s.statut}</span>, fmt(s.nb), fmtF(s.montant)])} />
        <PetitTableau titre="Par fournisseur" colonnes={['Fournisseur', 'Cmd', 'TTC', 'Payé', 'Reste']}
          lignes={t.parFournisseur.map((x) => [x.fournisseur, fmt(x.nb), fmtF(x.montant), fmtF(x.paye), fmtF(x.reste)])} />
        <PetitTableau titre="Par catégorie" colonnes={['Catégorie', 'Cmd', 'TTC']}
          lignes={t.parCategorie.map((x) => [x.categorie, fmt(x.nb), fmtF(x.montant)])} />
      </div>
    </div>
  );
}

// ── Fournisseurs ─────────────────────────────────────────────────────────────
function Fournisseurs({ fournisseurs, ecriture, onChange }) {
  const [edition, setEdition] = useState(null);
  const [q, setQ] = useState('');
  const enregistrer = async () => {
    try {
      await commandesAPI.enregistrerFournisseur(edition);
      toast.success('Fournisseur enregistré.');
      setEdition(null);
      onChange();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const liste = fournisseurs.filter((f) => !q || [f.nom, f.contact, f.telephone, f.email].some((v) => String(v || '').toLowerCase().includes(q.toLowerCase())));
  const set = (k, v) => setEdition((e) => ({ ...e, [k]: v }));
  // Compte fournisseur dans Sage (lecture) : pour l'étape « paiements lus dans Sage »
  const [comptes, setComptes] = useState(null);
  const [rechSage, setRechSage] = useState(false);
  const chercherSage = async () => {
    const q = String(edition?.nom || '').replace(/\b(SARL|SA|SAS|ETS|STE|SOCIETE|SOLUTIONS?|&|ET|AND)\b/gi, ' ').trim().split(/\s+/)[0] || '';
    if (q.length < 2) { toast.error('Saisissez d’abord le nom du fournisseur.'); return; }
    setRechSage(true);
    try { setComptes((await commandesAPI.chercherFournisseurSage(q)).data.comptes); } catch (e) { toast.error(errMsg(e)); } finally { setRechSage(false); }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ ...small, margin: 0 }}>La liste des fournisseurs est commune à tous les services : un fournisseur ajouté ici est proposé à tout le monde.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={{ ...input, maxWidth: 280 }} placeholder="Rechercher un fournisseur…" value={q} onChange={(e) => setQ(e.target.value)} />
        {ecriture && <button type="button" style={btn(true)} onClick={() => setEdition({ nom: '', actif: true })}><Plus size={14} /> Nouveau fournisseur</button>}
      </div>
      {edition && (
        <div style={{ ...carte, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          {[['nom', 'Nom *'], ['contact', 'Contact'], ['telephone', 'Téléphone'], ['email', 'E-mail'], ['delaiMoyen', 'Délai moyen (jours)'], ['sageCtNum', 'Compte Sage (ex. 4013206)']].map(([k, l]) => (
            <label key={k} style={label}>{l}<input style={input} value={edition[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></label>
          ))}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
            <button type="button" style={btn(false, rechSage)} disabled={rechSage} onClick={chercherSage} title="Chercher le compte du fournisseur dans Sage (par son nom)">
              {rechSage ? <Loader size={13} className="animate-spin" /> : <Landmark size={13} />} Chercher dans Sage
            </button>
          </div>
          {comptes && (
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={small}>{comptes.length ? 'Comptes Sage trouvés :' : 'Aucun compte fournisseur trouvé dans Sage pour ce nom.'}</span>
              {comptes.map((c) => (
                <button key={c.ctNum} type="button" style={btn(edition.sageCtNum === c.ctNum)} onClick={() => { set('sageCtNum', c.ctNum); setComptes(null); }}>
                  {c.ctNum} · {c.intitule}
                </button>
              ))}
            </div>
          )}
          <label style={{ ...label, gridColumn: '1 / -1' }}>Notes<input style={input} value={edition.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></label>
          {edition.id && (
            <label style={{ ...label, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={edition.actif !== false} onChange={(e) => set('actif', e.target.checked)} /> Actif (proposé dans les commandes)
            </label>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', gridColumn: '1 / -1' }}>
            <button type="button" style={btn(false)} onClick={() => { setEdition(null); setComptes(null); }}>Annuler</button>
            <button type="button" style={btn(true)} onClick={() => { setComptes(null); enregistrer(); }}>Enregistrer</button>
          </div>
        </div>
      )}
      <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Fournisseur', 'Contact', 'Téléphone', 'E-mail', 'Délai moyen', 'Compte Sage', 'Notes', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {liste.length === 0 && <tr><td colSpan={8} style={{ ...td, ...small, textAlign: 'center' }}>Aucun fournisseur.</td></tr>}
            {liste.map((f) => (
              <tr key={f.id} style={{ opacity: f.actif ? 1 : 0.55 }}>
                <td style={td}><strong>{f.nom}</strong>{!f.actif && <span style={{ ...small, marginLeft: 6 }}>(inactif)</span>}</td>
                <td style={td}>{f.contact || '—'}</td><td style={td}>{f.telephone || '—'}</td><td style={td}>{f.email || '—'}</td>
                <td style={tdNum}>{f.delaiMoyen != null ? `${f.delaiMoyen} j` : '—'}</td>
                <td style={td}>{f.sageCtNum || '—'}</td><td style={td}>{f.notes || '—'}</td>
                <td style={td}>{ecriture && <button type="button" style={iconBtn} onClick={() => setEdition({ ...f })} aria-label="Modifier" title="Modifier"><Pencil size={13} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Accès (administrateurs) ──────────────────────────────────────────────────
function Acces({ onChange }) {
  const [services, setServices] = useState(null);
  const charger = useCallback(() => commandesAPI.acces().then(({ data }) => setServices(data.services)).catch((e) => toast.error(errMsg(e))), []);
  useEffect(() => { charger(); }, [charger]);
  const basculer = async (s, active) => {
    try {
      const { data } = await commandesAPI.setAcces(s.id, { active, tvaDefaut: s.tvaDefaut });
      toast.success(data.message);
      charger(); onChange();
    } catch (e) { toast.error(errMsg(e)); }
  };
  if (!services) return <Loader className="animate-spin" />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ ...carte, fontSize: 13, lineHeight: 1.5 }}>
        <strong>Deux façons de donner l’accès :</strong>
        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
          <li><strong>À un service entier</strong> : activez-le ci-dessous. Tous ses membres voient et modifient le même suivi, et seulement le leur.</li>
          <li><strong>À une personne</strong> : Administration › Postes & Fonctions › « Suivi des commandes fournisseurs ». Elle accède au suivi de ses propres services.</li>
          <li><strong>En lecture, tous services</strong> (Direction, comptable…) : poste « Suivi des commandes (lecture, tous services) ».</li>
        </ul>
      </div>
      <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Service', 'Suivi des commandes', 'TVA proposée par défaut'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {services.map((s) => (
              <tr key={s.id}>
                <td style={td}>{s.name}</td>
                <td style={td}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={s.active} onChange={(e) => basculer(s, e.target.checked)} /> {s.active ? 'Activé' : 'Non activé'}
                  </label>
                </td>
                <td style={td}>
                  {s.active ? (
                    <select style={{ ...input, width: 120 }} value={String(Number(s.tvaDefaut))} onChange={(e) => basculer({ ...s, tvaDefaut: e.target.value }, true)}>
                      <option value="0">0 %</option><option value="19.25">19,25 %</option>
                    </select>
                  ) : <span style={small}>—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Import Excel ─────────────────────────────────────────────────────────────
function ImportExcel({ service, onClose, onFait }) {
  const [fichier, setFichier] = useState(null);
  const [apercu, setApercu] = useState(null);
  const [enCours, setEnCours] = useState(false);
  const lancer = async (ecrire, f = fichier) => {
    if (!f) return;
    setEnCours(true);
    try {
      const { data } = await commandesAPI.importer(service.id, f, !ecrire);
      if (ecrire) { toast.success(`${data.rapport.commandes} commande(s) importée(s).`); onFait(); onClose(); } else setApercu(data.rapport);
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };
  return (
    <div style={{ ...carte, display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--brand)' }}>
      <div style={{ fontWeight: 700 }}>Importer un classeur Excel dans le suivi « {service.name} »</div>
      <p style={{ ...small, margin: 0 }}>Classeur sur le modèle « Suivi des commandes fournisseurs » (onglets Suivi des commandes, Lignes de commande, Réceptions, Factures, Caisse, Paramètres). Une commande dont le n° existe déjà est laissée de côté : vous pouvez réimporter sans créer de doublons.</p>
      <input type="file" accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0] || null; setFichier(f); setApercu(null); if (f) lancer(false, f); }} />
      {enCours && !apercu && <div style={small}><Loader size={12} className="animate-spin" /> Lecture du classeur…</div>}
      {fichier && !apercu && !enCours && <div style={small}>Cliquez sur « Aperçu » pour vérifier le contenu : « Importer » devient cliquable ensuite.</div>}
      {apercu && (
        <div style={{ fontSize: 13, lineHeight: 1.6 }}>
          <div><strong>{apercu.commandes}</strong> commande(s), {apercu.articles} article(s), {apercu.receptions} réception(s), {apercu.factures} facture(s), {apercu.caisse} avance(s) de caisse.</div>
          {apercu.fournisseursCrees.length > 0 && <div>Nouveaux fournisseurs : {apercu.fournisseursCrees.join(', ')}</div>}
          {apercu.ignorees.length > 0 && <div style={small}>Laissées de côté : {apercu.ignorees.join(', ')}</div>}
          {apercu.avertissements.map((a) => <div key={a} style={{ color: 'var(--warning)' }}>⚠ {a}</div>)}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" style={btn(false)} onClick={onClose}>Annuler</button>
        <button type="button" style={btn(false, !fichier || enCours)} disabled={!fichier || enCours} onClick={() => lancer(false)}>{apercu ? 'Relire' : 'Aperçu'}</button>
        <button type="button" style={btn(true, !apercu || !apercu.commandes || enCours)} disabled={!apercu || !apercu.commandes || enCours} onClick={() => lancer(true)}>
          {enCours && <Loader size={14} className="animate-spin" />} Importer
        </button>
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function SuiviCommandes() {
  const { user } = useAuth();
  const [droits, setDroits] = useState(null);
  const [serviceId, setServiceId] = useState(() => localStorage.getItem('ged.commandes.service') || '');
  const [donnees, setDonnees] = useState(null);
  const [fournisseurs, setFournisseurs] = useState([]);
  const [onglet, setOnglet] = useState('commandes');
  const [chargement, setChargement] = useState(true);
  const [ouverte, setOuverte] = useState(null); // id, 'nouvelle' ou null
  const [importer, setImporter] = useState(false);
  const [verifSage, setVerifSage] = useState(false);
  const [evenement, setEvenement] = useState(null);
  const [q, setQ] = useState('');
  const [filtreStatut, setFiltreStatut] = useState('');
  const [filtrePaiement, setFiltrePaiement] = useState('');
  const [du, setDu] = useState(`${annee}-01-01`);
  const [au, setAu] = useState(`${annee}-12-31`);
  const serviceRef = useRef(serviceId);

  const service = droits?.services.find((s) => s.id === serviceId) || null;
  const isAdmin = ['admin', 'superadmin'].includes(user?.role);

  useEffect(() => {
    commandesAPI.droits().then(({ data }) => {
      setDroits(data);
      const choix = data.services.find((s) => s.id === serviceId) ? serviceId : data.services[0]?.id || '';
      setServiceId(choix);
      if (!data.services.length) setChargement(false);
    }).catch((e) => { toast.error(errMsg(e)); setChargement(false); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const chargerFournisseurs = useCallback(() => commandesAPI.fournisseurs().then(({ data }) => setFournisseurs(data.fournisseurs)).catch(() => {}), []);
  useEffect(() => { chargerFournisseurs(); }, [chargerFournisseurs]);

  const [exportEnCours, setExportEnCours] = useState(false);
  const exporter = async () => {
    setExportEnCours(true);
    try {
      const { data } = await commandesAPI.exporter(serviceId, onglet === 'tableau' ? { du: du || undefined, au: au || undefined } : {});
      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url; a.download = `Suivi commandes ${service?.name || ''} ${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast.error(errMsg(e)); } finally { setExportEnCours(false); }
  };

  const charger = useCallback(async (silencieux = false) => {
    if (!serviceId) return;
    if (!silencieux) setChargement(true);
    try {
      const { data } = await commandesAPI.liste(serviceId, { du: du || undefined, au: au || undefined });
      if (serviceRef.current === serviceId) setDonnees(data);
    } catch (e) { toast.error(errMsg(e)); } finally { setChargement(false); }
  }, [serviceId, du, au]);

  useEffect(() => {
    serviceRef.current = serviceId;
    if (serviceId) localStorage.setItem('ged.commandes.service', serviceId);
    charger();
  }, [charger, serviceId]);

  // En direct : un collègue a modifié le suivi de ce service
  useEffect(() => {
    const surChangement = (e) => {
      const evt = e.detail;
      if (evt?.serviceId !== serviceRef.current) return;
      setEvenement({ ...evt, recu: Date.now() });
      charger(true);
      if (evt.quoi === 'import' && evt.par !== user?.id) toast(`${evt.parNom} a importé des commandes.`, { icon: '📥' });
    };
    window.addEventListener('commandesChanged', surChangement);
    return () => window.removeEventListener('commandesChanged', surChangement);
  }, [charger, user?.id]);

  const commandes = useMemo(() => {
    const liste = donnees?.commandes || [];
    const mots = q.trim().toLowerCase();
    return liste.filter((c) => {
      if (filtreStatut === 'retard') { if (!(c.calc.retardLivraison > 0 || c.calc.facturesEnRetard > 0)) return false; } else if (filtreStatut && c.statut !== filtreStatut) return false;
      if (filtrePaiement === 'sage') { if (!sageCommande(c)?.aReporter) return false; } else if (filtrePaiement && c.calc.statutPaiement !== filtrePaiement) return false;
      if (!mots) return true;
      return [c.numero, c.refProforma, c.objet, c.fournisseur?.nom, c.categorie, ...(c.lignes || []).map((l) => l.designation), ...(c.factures || []).map((f) => f.numero), ...(c.receptions || []).map((r) => r.numeroBl)]
        .some((v) => String(v || '').toLowerCase().includes(mots));
    });
  }, [donnees, q, filtreStatut, filtrePaiement]);

  if (!droits) return <div style={{ padding: 40, textAlign: 'center' }}><Loader className="animate-spin" /></div>;

  const onglets = [...ONGLETS, ...(isAdmin ? [{ id: 'acces', label: 'Accès', icon: Settings }] : [])];
  const ecriture = !!service?.ecriture;

  return (
    // La zone principale de la GED n'a pas de marge : chaque page met la sienne.
    <div className="animate-pageFade" style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1400, width: '100%', margin: '0 auto', padding: '20px clamp(14px, 3vw, 32px) 40px', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Suivi des commandes fournisseurs</h1>
          <div style={small}>Commandes, articles, réceptions, factures et avances de caisse du service. Vos collègues voient vos changements en direct.</div>
        </div>
        {droits.services.length > 1 && (
          <select style={{ ...input, width: 220 }} value={serviceId} onChange={(e) => { setServiceId(e.target.value); setDonnees(null); }} aria-label="Service">
            {droits.services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.ecriture ? '' : ' (lecture)'}</option>)}
          </select>
        )}
        {droits.services.length === 1 && <span style={{ ...badge('Confirmée'), fontSize: 12 }}>{service?.name}</span>}
        {service && <button type="button" style={btn(false)} onClick={() => setVerifSage((x) => !x)} title="Retrouver les factures et leurs règlements dans la comptabilité"><Landmark size={14} /> Vérifier dans Sage</button>}
        {service && <button type="button" style={btn(false, exportEnCours)} disabled={exportEnCours} onClick={exporter} title="Toutes les commandes du service, sur le modèle du classeur (se réimporte tel quel)">{exportEnCours ? <Loader size={14} className="animate-spin" /> : <Download size={14} />} Exporter Excel</button>}
        {ecriture && <button type="button" style={btn(false)} onClick={() => setImporter((x) => !x)}><Upload size={14} /> Importer Excel</button>}
        {ecriture && <button type="button" style={btn(true)} onClick={() => setOuverte('nouvelle')}><Plus size={14} /> Nouvelle commande</button>}
      </div>

      {!droits.services.length && onglet !== 'acces' && (
        <div style={{ ...carte, display: 'flex', gap: 10, alignItems: 'center' }}>
          <AlertTriangle size={16} style={{ color: 'var(--warning)' }} />
          <span style={{ fontSize: 13 }}>
            {isAdmin ? 'Aucun service n’a encore le suivi des commandes : activez-en un dans l’onglet Accès.' : 'Vous n’êtes membre d’aucun service qui utilise le suivi des commandes. Demandez à un administrateur de vous ajouter au service ou de vous donner le poste.'}
          </span>
        </div>
      )}

      {verifSage && service && <VerifSage key={service.id} service={service} ecriture={ecriture} onClose={() => setVerifSage(false)} onFait={() => charger(true)} />}
      {importer && service && <ImportExcel service={service} onClose={() => setImporter(false)} onFait={() => { charger(); chargerFournisseurs(); }} />}

      {ecriture && <BonsSignes key={`bons-${service.id}`} service={service} evenement={evenement} onFait={() => { charger(true); chargerFournisseurs(); }} />}

      <div role="tablist" style={{ display: 'flex', gap: 2, borderBottom: '1px solid var(--border)', overflowX: 'auto' }}>
        {onglets.map((o) => (
          <button key={o.id} type="button" role="tab" aria-selected={onglet === o.id} onClick={() => setOnglet(o.id)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', fontSize: 13, fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', color: onglet === o.id ? 'var(--brand)' : 'var(--fg-muted)', borderBottom: `2px solid ${onglet === o.id ? 'var(--brand)' : 'transparent'}`, marginBottom: -1 }}>
            <o.icon size={14} /> {o.label}
          </button>
        ))}
      </div>

      {onglet === 'acces' && isAdmin && <Acces onChange={() => commandesAPI.droits().then(({ data }) => { setDroits(data); if (!serviceId && data.services[0]) setServiceId(data.services[0].id); })} />}
      {onglet === 'fournisseurs' && <Fournisseurs fournisseurs={fournisseurs} ecriture={droits.admin || droits.services.some((s) => s.ecriture)} onChange={chargerFournisseurs} />}
      {onglet === 'tableau' && service && (chargement && !donnees ? <Loader className="animate-spin" /> : <TableauDeBord t={donnees?.tableau} du={du} au={au} setDu={setDu} setAu={setAu} />)}

      {onglet === 'commandes' && service && (
        <>
          <ATraiter alertes={donnees?.alertes} onOuvrir={(id) => setOuverte(id)} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
              <Search size={14} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--fg-subtle)' }} />
              <input style={{ ...input, paddingLeft: 28 }} placeholder="N°, proforma, article, fournisseur, BL, facture…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select style={{ ...input, width: 190 }} value={filtreStatut} onChange={(e) => setFiltreStatut(e.target.value)} aria-label="Statut">
              <option value="">Tous les statuts</option>
              <option value="retard">⚠ En retard (livraison ou paiement)</option>
              {droits.listes.statuts.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select style={{ ...input, width: 170 }} value={filtrePaiement} onChange={(e) => setFiltrePaiement(e.target.value)} aria-label="Paiement">
              <option value="">Tous les paiements</option>
              {['Non facturé', 'Non payé', 'Acompte versé', 'Payé'].map((s) => <option key={s}>{s}</option>)}
              <option value="sage">💡 Paiement trouvé dans Sage, à reporter</option>
            </select>
            <button type="button" style={iconBtn} onClick={() => charger()} title="Actualiser" aria-label="Actualiser"><RefreshCw size={14} /></button>
            <span style={small}>{commandes.length} commande(s){donnees && commandes.length !== donnees.commandes.length ? ` sur ${donnees.commandes.length}` : ''} · toutes dates</span>
          </div>

          {chargement && !donnees ? <div style={{ textAlign: 'center', padding: 30 }}><Loader className="animate-spin" /></div> : (
            <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', maxHeight: '68vh' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['N°', 'Date', 'Fournisseur', 'Objet', 'Montant TTC', 'Réception', 'Statut', 'Paiement', 'Reste à payer', 'Modifiée par'].map((h, i) => (
                      <th key={h} style={{ ...th, ...([4, 8].includes(i) ? { textAlign: 'right' } : {}) }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {commandes.length === 0 && (
                    <tr><td colSpan={10} style={{ ...td, textAlign: 'center', color: 'var(--fg-subtle)', padding: 24 }}>
                      {donnees?.commandes.length ? 'Aucune commande ne correspond aux filtres.' : 'Aucune commande pour l’instant : créez-en une ou importez votre classeur Excel.'}
                    </td></tr>
                  )}
                  {commandes.map((c) => {
                    const k = c.calc;
                    const recent = evenement && evenement.commandeId === c.id && evenement.par !== user?.id && Date.now() - evenement.recu < 8000;
                    return (
                      <tr key={c.id} onClick={() => setOuverte(c.id)} onKeyDown={(e) => { if (e.key === 'Enter') setOuverte(c.id); }} tabIndex={0}
                        style={{ cursor: 'pointer', background: recent ? 'var(--warning-soft)' : undefined, transition: 'background 0.6s' }}>
                        <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600 }}>
                          {c.numero}
                          {c.priorite !== 'Normale' && <div><span style={badge(c.priorite)}>{c.priorite}</span></div>}
                        </td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(c.dateCommande)}</td>
                        <td style={td}>{c.fournisseur?.nom || '—'}</td>
                        <td style={{ ...td, maxWidth: 300 }}>
                          {c.objet || '—'}
                          <div style={small}>{k.nbArticles} article(s){k.nbDocuments ? ` · ${k.nbDocuments} document(s)` : ''}{c.refProforma ? ` · ${c.refProforma}` : ''}</div>
                        </td>
                        <td style={tdNum}>{fmtF(k.montantTtc)}</td>
                        <td style={{ ...td, minWidth: 110 }}>
                          <div style={{ height: 6, borderRadius: 3, background: 'var(--surface-2, var(--border))', overflow: 'hidden' }} aria-hidden>
                            <div style={{ width: pct(k.pctRecu).replace(' ', ''), height: '100%', background: k.pctRecu >= 1 ? 'var(--success)' : 'var(--warning)' }} />
                          </div>
                          <div style={small}>{fmt(k.qteRecue)} / {fmt(k.qteTotale)}{k.retardLivraison ? <span style={{ color: 'var(--danger)' }}> · {k.retardLivraison} j de retard</span> : ''}</div>
                        </td>
                        <td style={td}><span style={badge(c.statut)}>{c.statut}</span></td>
                        <td style={td}>
                          <span style={badge(k.statutPaiement)}>{k.statutPaiement}</span>
                          {(() => { const sg = sageCommande(c); return sg && <div style={{ marginTop: 3 }}><span style={{ ...badge(sg.ton), fontSize: 10 }} title="Comptabilité Sage (détail dans l’onglet Factures)">{sg.texte}</span></div>; })()}
                          {k.facturesEnRetard > 0 && <div style={{ ...small, color: 'var(--danger)' }}>échéance dépassée</div>}
                        </td>
                        <td style={tdNum}>{k.resteAPayer ? fmtF(k.resteAPayer) : '—'}</td>
                        <td style={{ ...td, ...small }}>{c.modifiePar ? `${c.modifiePar.firstName} ${c.modifiePar.lastName?.[0] || ''}.` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {ouverte && service && (
        <FicheCommande
          key={ouverte}
          commandeId={ouverte === 'nouvelle' ? null : ouverte}
          service={service}
          listes={droits.listes}
          fournisseurs={fournisseurs}
          ecriture={ecriture}
          prochainNumero={donnees?.prochainNumero}
          tvaDefaut={donnees?.tvaDefaut}
          moi={user?.id}
          evenement={evenement}
          onClose={() => setOuverte(null)}
          onChange={(nouvelId) => { charger(true); if (nouvelId) setOuverte(nouvelId); }}
        />
      )}
    </div>
  );
}
