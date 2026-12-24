// frontend/src/pages/rh/EspaceRH.jsx — Module RH, étape 1 (24/12/2026)
// Page d'accueil du RH : ce qui l'attend (demandes en cours, échéances, demandes
// expirées à relancer), le personnel par service et ses raccourcis.
// La saisie du personnel n'y voit que la partie Personnel.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Loader, RefreshCw, Users, CheckSquare, Calendar, FilePlus, AlertTriangle, Clock, Inbox, UserCog, ChevronRight, CalendarDays, CalendarClock,
} from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { noterEspaceRHOuvert } from '../../utils/espaceRH';
import { btn, th, td, small, carte, fmtDate } from '../../components/commandes/styles';

const COULEUR_RH = '#0D9488';
const errMsg = (e) => e?.response?.data?.message || 'Erreur serveur.';
const joursDepuis = (d) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400000));
const depuisTexte = (d) => { const j = joursDepuis(d); return j === 0 ? 'aujourd’hui' : j === 1 ? 'hier' : `il y a ${j} j`; };

function Echeance({ jours }) {
  if (jours == null) return <span style={small}>—</span>;
  const urgent = jours <= 1;
  const proche = jours <= 2;
  const couleur = urgent ? 'var(--danger)' : proche ? 'var(--warning)' : 'var(--fg-muted)';
  const texte = jours < 0 ? 'Dépassée' : jours === 0 ? 'Expire aujourd’hui' : jours === 1 ? 'Expire demain' : `Dans ${jours} jours`;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: couleur, border: `1px solid ${couleur}`, borderRadius: 999, padding: '1px 8px', whiteSpace: 'nowrap' }}>
      {proche && <Clock size={11} />}{texte}
    </span>
  );
}

function Tuile({ valeur, libelle, couleur, icone: Icone, onClick, actif }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      style={{ ...carte, flex: '1 1 170px', textAlign: 'left', cursor: onClick ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', gap: 6,
        borderColor: actif ? couleur : 'var(--border)', boxShadow: actif ? `0 0 0 1px ${couleur}` : 'none', color: 'var(--fg)' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--fg-muted)' }}><Icone size={14} style={{ color: couleur }} />{libelle}</span>
      <span style={{ fontSize: 28, fontWeight: 800, lineHeight: 1, color: valeur ? couleur : 'var(--fg-muted)' }}>{valeur}</span>
    </button>
  );
}

function Raccourci({ to, icone: Icone, libelle, detail }) {
  return (
    <Link to={to} style={{ ...carte, flex: '1 1 200px', display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--fg)', padding: '12px 14px' }}>
      <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: `${COULEUR_RH}18`, color: COULEUR_RH, flexShrink: 0 }}><Icone size={17} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ display: 'block', fontSize: 13 }}>{libelle}</strong>
        <span style={small}>{detail}</span>
      </span>
      <ChevronRight size={15} style={{ color: 'var(--fg-subtle)' }} />
    </Link>
  );
}

function Section({ titre, sousTitre, droite, children }) {
  return (
    <section style={{ ...carte, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{titre}</h2>
          {sousTitre && <div style={{ ...small, marginTop: 2 }}>{sousTitre}</div>}
        </div>
        {droite}
      </div>
      {children}
    </section>
  );
}

const FILTRES = [
  { id: 'toutes', label: 'Toutes' },
  { id: 'moi', label: 'À traiter par moi' },
  { id: 'urgentes', label: 'Expirent sous 2 jours' },
];

function DemandesEnCours({ demandes, filtre, setFiltre, delaiJours }) {
  const navigate = useNavigate();
  const visibles = demandes.filter((d) =>
    filtre === 'moi' ? d.pourMoi : filtre === 'urgentes' ? d.joursRestants != null && d.joursRestants <= 2 : true);
  return (
    <Section
      titre="Demandes en cours"
      sousTitre={`Permissions, permutations, explications, congés, BPC et certificats en attente d’une signature. Sans réponse sous ${delaiJours || 7} jours, une étape est annulée : un rappel part chaque matin les 2 derniers jours.`}
      droite={(
        <div role="tablist" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {FILTRES.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={filtre === f.id} onClick={() => setFiltre(f.id)}
              style={{ ...btn(filtre === f.id), height: 28, padding: '0 10px', fontSize: 12, background: filtre === f.id ? COULEUR_RH : 'var(--surface)' }}>
              {f.label}
            </button>
          ))}
        </div>
      )}
    >
      {!visibles.length ? (
        <div style={{ ...small, fontSize: 13, padding: '18px 0', textAlign: 'center' }}>
          <Inbox size={20} style={{ display: 'block', margin: '0 auto 6px', color: 'var(--fg-subtle)' }} />
          {filtre === 'moi' ? 'Rien ne vous attend : toutes vos demandes sont traitées.' : 'Aucune demande dans cette liste.'}
        </div>
      ) : (
        <div style={{ overflowX: 'auto', margin: '0 -4px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
            <thead>
              <tr>
                <th style={th}>Demande</th>
                <th style={th}>Demandeur</th>
                <th style={th}>En attente chez</th>
                <th style={th}>Depuis</th>
                <th style={th}>Échéance</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((d) => (
                <tr key={d.workflowId} onClick={() => navigate(d.pourMoi ? '/my-tasks' : `/documents/${d.documentId}`)}
                  style={{ cursor: 'pointer', background: d.pourMoi ? `${COULEUR_RH}0d` : 'transparent' }}
                  title={d.pourMoi ? 'Ouvrir mes tâches pour la traiter' : 'Ouvrir le document'}>
                  <td style={td}>
                    <div style={{ fontWeight: 600 }}>{d.categorie}</div>
                    <div style={{ ...small, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.titre}</div>
                  </td>
                  <td style={td}>{d.demandeur || '—'}</td>
                  <td style={td}>
                    <div style={{ fontWeight: d.pourMoi ? 700 : 400, color: d.pourMoi ? COULEUR_RH : 'var(--fg)' }}>{d.pourMoi ? 'Vous' : (d.validateur || '—')}</div>
                    <div style={small}>Étape {d.etape} sur {d.etapes}{d.remplacant ? ' · remplaçant' : ''}</div>
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{depuisTexte(d.depuis)}</td>
                  <td style={td}><Echeance jours={d.joursRestants} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function DemandesExpirees({ demandes }) {
  const navigate = useNavigate();
  return (
    <Section titre="Annulées faute de réponse (30 derniers jours)"
      sousTitre="Demandes remises en brouillon parce qu’une étape n’a pas été signée à temps, et pas encore renvoyées. Le demandeur a été prévenu par e-mail.">
      {!demandes.length ? (
        <div style={{ ...small, fontSize: 13 }}>Aucune : toutes les demandes ont reçu une réponse à temps.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {demandes.slice(0, 12).map((d) => (
            <button key={d.documentId} type="button" onClick={() => navigate(`/documents/${d.documentId}`)}
              style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 2px', border: 'none', borderBottom: '1px solid var(--border)', background: 'none', cursor: 'pointer', textAlign: 'left', color: 'var(--fg)', fontSize: 13 }}>
              <AlertTriangle size={14} style={{ color: 'var(--warning)', flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong>{d.categorie}</strong>{d.demandeur ? ` · ${d.demandeur}` : ''}
                <span style={{ ...small, display: 'block' }}>{d.bloqueeChez ? `Restée sans réponse chez ${d.bloqueeChez}` : 'Restée sans réponse'} · annulée le {fmtDate(d.expireLe)}</span>
              </span>
            </button>
          ))}
          {demandes.length > 12 && <div style={{ ...small, paddingTop: 8 }}>… et {demandes.length - 12} autre(s).</div>}
        </div>
      )}
    </Section>
  );
}

function Effectif({ effectif }) {
  const max = Math.max(1, ...effectif.parService.map((s) => s.n));
  return (
    <Section titre="Personnel" sousTitre={`${effectif.actifs} agent${effectif.actifs > 1 ? 's' : ''} actif${effectif.actifs > 1 ? 's' : ''}${effectif.ajoutesCeMois ? ` · ${effectif.ajoutesCeMois} ajouté(s) ce mois-ci` : ''}`}
      droite={<Link to="/rh/personnel" style={{ ...btn(false), height: 28, fontSize: 12, textDecoration: 'none' }}><Users size={13} /> Fiches du personnel</Link>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {effectif.parService.map((s) => (
          <div key={s.service} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 190px) 1fr 34px', gap: 10, alignItems: 'center', fontSize: 13 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.service}>{s.service}</span>
            <span style={{ height: 8, borderRadius: 4, background: 'var(--surface-2, var(--border))', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${(s.n / max) * 100}%`, background: COULEUR_RH, borderRadius: 4 }} />
            </span>
            <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{s.n}</span>
          </div>
        ))}
        {!effectif.parService.length && <div style={{ ...small, fontSize: 13 }}>Aucun agent enregistré.</div>}
      </div>
      {(effectif.sansCompte > 0 || effectif.sansCategorie > 0) && (
        <div style={{ ...small, display: 'flex', gap: 14, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          {effectif.sansCompte > 0 && <span>{effectif.sansCompte} agent(s) sans compte GED</span>}
          {effectif.sansCategorie > 0 && <span>{effectif.sansCategorie} agent(s) sans catégorie</span>}
        </div>
      )}
    </Section>
  );
}

export default function EspaceRH() {
  const { user } = useAuth();
  const [donnees, setDonnees] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [filtre, setFiltre] = useState('toutes');

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const { data } = await espaceRHAPI.espace();
      setDonnees(data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { noterEspaceRHOuvert(); charger(); }, [charger]);

  const chiffres = useMemo(() => {
    const enCours = donnees?.enCours || [];
    return {
      moi: enCours.filter((d) => d.pourMoi).length,
      total: enCours.length,
      urgentes: enCours.filter((d) => d.joursRestants != null && d.joursRestants <= 2).length,
    };
  }, [donnees]);

  const rh = !!donnees?.droits?.rh;
  const planning = ['director', 'dds', 'medical_chief', 'admin', 'superadmin'].includes(user?.role) || (user?.postes || []).some((p) => ['planning', 'rh'].includes(p));

  return (
    <div className="animate-pageFade" style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1400, width: '100%', margin: '0 auto', padding: '20px clamp(14px, 3vw, 32px) 40px', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: COULEUR_RH, color: '#fff', flexShrink: 0 }}><UserCog size={22} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Espace RH</h1>
          <div style={small}>Bonjour {user?.firstName || ''} : {rh ? 'les demandes qui vous attendent, le personnel et vos raccourcis.' : 'le personnel de l’établissement et vos raccourcis.'}</div>
        </div>
        <button type="button" style={btn(false, chargement)} disabled={chargement} onClick={charger}>
          {chargement ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualiser
        </button>
      </div>

      {!donnees && chargement && <div style={{ padding: 40, textAlign: 'center' }}><Loader className="animate-spin" /></div>}

      {donnees && (
        <>
          {rh && donnees.sansRemplacant?.length > 0 && (
            <div style={{ ...carte, display: 'flex', gap: 10, alignItems: 'flex-start', borderLeft: '3px solid var(--warning)' }}>
              <AlertTriangle size={17} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 1 }} />
              <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <strong>Aucun remplaçant désigné pour le poste RH ({donnees.sansRemplacant.map((u) => u.nom).join(', ')})</strong>
                <span style={{ color: 'var(--fg-muted)' }}>
                  En cas d’absence, les demandes restent bloquées puis sont annulées au bout de {donnees.delaiJours || 7} jours.
                  {donnees.droits.admin
                    ? <> Désignez un remplaçant dans <Link to="/user-management" style={{ color: 'var(--brand)' }}>Utilisateurs</Link> (fiche de l’agent, « Remplaçant »).</>
                    : ' Demandez à un administrateur de vous désigner un remplaçant.'}
                </span>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {rh && <Tuile icone={CheckSquare} libelle="À traiter par moi" valeur={chiffres.moi} couleur={COULEUR_RH} actif={filtre === 'moi'} onClick={() => setFiltre('moi')} />}
            {rh && <Tuile icone={Clock} libelle="Expirent sous 2 jours" valeur={chiffres.urgentes} couleur="var(--danger)" actif={filtre === 'urgentes'} onClick={() => setFiltre('urgentes')} />}
            {rh && <Tuile icone={Inbox} libelle="En cours dans les circuits" valeur={chiffres.total} couleur="var(--brand)" actif={filtre === 'toutes'} onClick={() => setFiltre('toutes')} />}
            {rh && <Tuile icone={AlertTriangle} libelle="Annulées faute de réponse (30 j)" valeur={donnees.expirees?.length || 0} couleur="var(--warning)" />}
            <Tuile icone={Users} libelle="Agents actifs" valeur={donnees.effectif.actifs} couleur={COULEUR_RH} />
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {rh && <Raccourci to="/my-tasks" icone={CheckSquare} libelle="Mes tâches" detail="Signer ou refuser les demandes" />}
            <Raccourci to="/rh/personnel" icone={Users} libelle="Personnel" detail="Liste et fiches des agents" />
            {rh && <Raccourci to="/rh/absences" icone={CalendarDays} libelle="Absences et congés" detail="Calendrier, soldes de congés" />}
            {rh && <Raccourci to="/rh/echeances" icone={CalendarClock} libelle="Contrats et échéances" detail="Fins de contrat, essais, visites" />}
            {planning && <Raccourci to="/schedules" icone={Calendar} libelle="Plannings" detail="Gardes, week-ends, médecins" />}
            {rh && <Raccourci to="/create-from-template" icone={FilePlus} libelle="Créer un document" detail="Attestation, explication, BPC…" />}
          </div>

          {rh && donnees.mois && (
            <div style={{ ...small, fontSize: 12.5 }}>
              Ce mois-ci : <strong>{donnees.mois.creees}</strong> demande(s) RH créée(s), <strong>{donnees.mois.signees}</strong> signée(s), <strong>{donnees.mois.refusees}</strong> refusée(s), <strong>{donnees.mois.expirees}</strong> annulée(s) faute de réponse.
            </div>
          )}

          {rh && <DemandesEnCours demandes={donnees.enCours || []} filtre={filtre} setFiltre={setFiltre} delaiJours={donnees.delaiJours} />}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 16, alignItems: 'start' }}>
            <Effectif effectif={donnees.effectif} />
            {rh && <DemandesExpirees demandes={donnees.expirees || []} />}
          </div>
        </>
      )}
    </div>
  );
}
