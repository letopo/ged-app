// Tableau de bord des demandes de travaux d'un service technique (25/12/2026).
// Affiché dans le Suivi technique (bouton « Tableau de bord »).
import React, { useEffect, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import { Loader, AlertTriangle } from 'lucide-react';
import { trelloAPI } from '../../services/api';

const PRIORITES = { urgente: '🚨 Urgente', normale: '🔧 Normale', programmable: '📅 Programmable' };
const ETATS = { a_faire: 'À faire', en_cours: 'En cours', bloque: 'Bloquée' };
const RESULTATS = { repare: 'Réparé', partiel: 'Réparé partiellement', non_reparable: 'Non réparable', sans_panne: 'Aucune panne' };
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

const carte = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-3)', padding: 16 };
const titre = { fontSize: 13, fontWeight: 700, color: 'var(--fg)', margin: '0 0 12px' };
const th = { textAlign: 'left', fontSize: 11, fontWeight: 600, color: 'var(--fg-muted)', textTransform: 'uppercase', padding: '6px 8px', borderBottom: '1px solid var(--border)' };
const td = { fontSize: 13, color: 'var(--fg)', padding: '6px 8px', borderBottom: '1px solid var(--border)', verticalAlign: 'top' };

const heures = (h) => (h === null || h === undefined ? '—' : h < 24 ? `${h} h` : `${Math.round((h / 24) * 10) / 10} j`);
const jours = (j) => (j === null || j === undefined ? '—' : `${j} j`);
const duree = (min) => (!min ? '—' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);

function Chiffre({ label, valeur, couleur, aide }) {
  return (
    <div style={{ ...carte, padding: 14 }} title={aide}>
      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: couleur || 'var(--fg)', fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>{valeur}</div>
    </div>
  );
}

export default function TableauDeBordDT({ serviceType }) {
  const [jours_, setJours] = useState(30);
  const [data, setData] = useState(null);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let actif = true;
    setData(null); setErreur('');
    trelloAPI.tableauDeBord(serviceType, jours_)
      .then(({ data: d }) => actif && setData(d))
      .catch((e) => actif && setErreur(e.response?.data?.message || 'Impossible de charger le tableau de bord.'));
    return () => { actif = false; };
  }, [serviceType, jours_]);

  if (erreur) return <div style={{ padding: 24, color: 'var(--danger)', display: 'flex', gap: 8, alignItems: 'center' }}><AlertTriangle size={16} />{erreur}</div>;
  if (!data) return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 48 }}><Loader size={28} className="animate-spin" style={{ color: 'var(--brand)' }} /></div>;

  const { enCours, periode, parPriorite, retards, totalRetards, blocages, techniciens, demandeurs, parMois } = data;
  const moisData = parMois.map((m) => ({ ...m, label: `${MOIS[Number(m.mois.slice(5)) - 1]} ${m.mois.slice(2, 4)}` }));

  return (
    <div style={{ padding: '16px clamp(12px, 3vw, 28px) 40px', maxWidth: 1300, margin: '0 auto', display: 'grid', gap: 16, boxSizing: 'border-box', width: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--fg)' }}>Tableau de bord des demandes de travaux</h2>
        <div style={{ display: 'flex', gap: 2, padding: 3, background: 'var(--surface-2)', borderRadius: 'var(--radius-2)', border: '1px solid var(--border)' }}>
          {[[30, '30 jours'], [90, '3 mois'], [365, '12 mois']].map(([j, l]) => (
            <button key={j} onClick={() => setJours(j)} style={{ padding: '5px 12px', borderRadius: 'var(--radius-2)', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: jours_ === j ? 600 : 400, background: jours_ === j ? 'var(--surface)' : 'transparent', color: jours_ === j ? 'var(--brand)' : 'var(--fg-muted)' }}>{l}</button>
          ))}
        </div>
      </div>

      <div>
        <p style={{ ...titre, marginBottom: 8 }}>Aujourd’hui</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <Chiffre label="À faire" valeur={enCours.aFaire} />
          <Chiffre label="En cours" valeur={enCours.enCours} couleur="var(--brand)" />
          <Chiffre label="Bloquées" valeur={enCours.bloquees} couleur="#d97706" />
          <Chiffre label="En retard" valeur={totalRetards} couleur={totalRetards ? 'var(--danger)' : undefined} aide="Au-delà du délai de leur priorité : urgente 1 j, normale 7 j, programmable 30 j" />
          <Chiffre label="À confirmer par le demandeur" valeur={enCours.aConfirmer} />
          <Chiffre label="Contestées" valeur={enCours.contestees} couleur={enCours.contestees ? 'var(--danger)' : undefined} />
        </div>
      </div>

      <div>
        <p style={{ ...titre, marginBottom: 8 }}>Sur la période</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <Chiffre label="Reçues" valeur={periode.recues} />
          <Chiffre label="Terminées" valeur={periode.terminees} couleur="var(--success)" />
          <Chiffre label="Prise en charge (médiane)" valeur={heures(periode.priseEnChargeHeures.mediane)} aide={`Moyenne : ${heures(periode.priseEnChargeHeures.moyenne)}`} />
          <Chiffre label="Traitement (médiane)" valeur={jours(periode.traitementJours.mediane)} aide={`Moyenne : ${jours(periode.traitementJours.moyenne)}`} />
          <Chiffre label="Travaux confirmés" valeur={periode.confirmations.confirmees + periode.confirmations.auto} aide={`Dont ${periode.confirmations.auto} acceptés d’office (sans réponse à 7 jours)`} />
          <Chiffre label="Travaux contestés" valeur={periode.confirmations.contestees} />
        </div>
      </div>

      <div style={carte}>
        <p style={titre}>Demandes reçues et terminées par mois</p>
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={moisData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--fg-muted)' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--fg-muted)' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="recues" name="Reçues" fill="#94a3b8" radius={[3, 3, 0, 0]} />
              <Bar dataKey="terminees" name="Terminées" fill="#16a34a" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div style={carte}>
          <p style={titre}>Par priorité (demandes ouvertes)</p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Priorité</th><th style={th}>Ouvertes</th><th style={th}>En retard</th></tr></thead>
            <tbody>
              {Object.entries(parPriorite).map(([p, v]) => (
                <tr key={p}><td style={td}>{PRIORITES[p]}</td><td style={td}>{v.ouvertes}</td><td style={{ ...td, color: v.retard ? 'var(--danger)' : 'var(--fg)' }}>{v.retard}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={carte}>
          <p style={titre}>Motifs de blocage (aujourd’hui)</p>
          {blocages.length ? (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>{blocages.map((b) => <tr key={b.motif}><td style={td}>{b.motif}</td><td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{b.n}</td></tr>)}</tbody>
            </table>
          ) : <p style={{ fontSize: 13, color: 'var(--fg-muted)', margin: 0 }}>Aucune demande bloquée.</p>}
        </div>
        <div style={carte}>
          <p style={titre}>Résultat des interventions (période)</p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {Object.entries(periode.resultats).map(([k, n]) => <tr key={k}><td style={td}>{RESULTATS[k]}</td><td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{n}</td></tr>)}
              {periode.sansRapport > 0 && <tr><td style={{ ...td, color: 'var(--fg-muted)' }}>Sans rapport (avant le 25/12/2026)</td><td style={{ ...td, textAlign: 'right', color: 'var(--fg-muted)' }}>{periode.sansRapport}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div style={carte}>
        <p style={titre}>Par technicien</p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
            <thead><tr><th style={th}>Technicien</th><th style={th}>En cours</th><th style={th}>Bloquées</th><th style={th}>Terminées (période)</th><th style={th}>Temps déclaré</th><th style={th}>Contestées</th></tr></thead>
            <tbody>
              {techniciens.length ? techniciens.map((x) => (
                <tr key={x.id}><td style={td}>{x.nom}</td><td style={td}>{x.enCours}</td><td style={td}>{x.bloquees}</td><td style={td}>{x.terminees}</td><td style={td}>{duree(x.minutes)}</td><td style={{ ...td, color: x.contestees ? 'var(--danger)' : 'var(--fg)' }}>{x.contestees}</td></tr>
              )) : <tr><td style={{ ...td, color: 'var(--fg-muted)' }} colSpan={6}>Aucune demande prise en charge.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div style={carte}>
        <p style={titre}>Demandes en retard ({totalRetards}{totalRetards > retards.length ? `, ${retards.length} plus anciennes affichées` : ''})</p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
            <thead><tr><th style={th}>Demande</th><th style={th}>Service demandeur</th><th style={th}>Priorité</th><th style={th}>État</th><th style={th}>Chez</th><th style={th}>Depuis</th></tr></thead>
            <tbody>
              {retards.length ? retards.map((r) => (
                <tr key={r.documentId}>
                  <td style={td}>{r.motif || r.title}</td>
                  <td style={td}>{r.service || '—'}</td>
                  <td style={td}>{PRIORITES[r.priorite]}</td>
                  <td style={td}>{ETATS[r.etat]}{r.blocage ? <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{r.blocage}</div> : null}</td>
                  <td style={td}>{r.chez || '—'}</td>
                  <td style={{ ...td, color: 'var(--danger)', fontWeight: 600, whiteSpace: 'nowrap' }}>{r.depuisJours} j</td>
                </tr>
              )) : <tr><td style={{ ...td, color: 'var(--fg-muted)' }} colSpan={6}>Aucune demande en retard. 👍</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div style={carte}>
        <p style={titre}>Services demandeurs (période)</p>
        {demandeurs.length ? (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>{demandeurs.map((d) => <tr key={d.service}><td style={td}>{d.service}</td><td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{d.n}</td></tr>)}</tbody>
          </table>
        ) : <p style={{ fontSize: 13, color: 'var(--fg-muted)', margin: 0 }}>Aucune demande reçue sur la période.</p>}
      </div>
    </div>
  );
}
