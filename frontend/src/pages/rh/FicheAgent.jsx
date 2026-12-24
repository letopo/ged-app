// frontend/src/pages/rh/FicheAgent.jsx — Module RH, étape 2 (24/12/2026)
// La fiche d'un agent, sur la maquette validée le 23/12 : aperçu, identité,
// poste et carrière, contrat et paie, absences, documents, historique.
// RH et administrateurs : tout ; saisie du personnel : identité et poste.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Loader, Pencil, Printer, FilePlus, AlertTriangle, Plus, Trash2, Check, X, Settings } from 'lucide-react';
import { espaceRHAPI } from '../../services/api';
import { input, btn, iconBtn, label, th, td, small, fmtDate } from '../../components/commandes/styles';
import { COULEUR_RH, errMsg, pageStyle, Carte, Chip, FilAriane, anciennete, initiales } from './rhUi';
import AbsenceModal from './AbsenceModal';
import { RenouvelerContrat, DecisionEssai } from './EcheanceModals';

const fmtJ = (n) => (Number.isInteger(Number(n)) ? String(n) : String(n).replace('.', ','));

const CATEGORIES = ['Agent de maîtrise', 'Cat V et VI', 'Cat I à IV', 'Autres cadres', 'Chefs de services', 'Directeurs', 'Directeur Général'];
const SITUATIONS = ['Célibataire', 'Marié(e)', 'Divorcé(e)', 'Veuf(ve)'];

// Champs de chaque rubrique, par groupe (mêmes noms que l'API)
const GROUPES = {
  identite: [
    { titre: 'État civil', champs: [
      { k: 'lastName', l: 'Nom' }, { k: 'firstName', l: 'Prénoms' },
      { k: 'gender', l: 'Sexe', options: [['M', 'Masculin'], ['F', 'Féminin']] },
      { k: 'birthDate', l: 'Date de naissance', type: 'date' }, { k: 'birthPlace', l: 'Lieu de naissance' },
      { k: 'nationalite', l: 'Nationalité', suggestions: ['Camerounaise'] },
      { k: 'maritalStatus', l: 'Situation familiale', options: SITUATIONS.map((s) => [s, s]) },
      { k: 'childrenCount', l: 'Enfants à charge', type: 'number' },
    ] },
    { titre: 'Pièce d’identité', champs: [{ k: 'cniNumero', l: 'N° de CNI' }, { k: 'cniExpiration', l: 'Expire le', type: 'date' }] },
    { titre: 'Coordonnées', champs: [{ k: 'telephone', l: 'Téléphone', type: 'tel' }, { k: 'telephone2', l: 'Téléphone 2', type: 'tel' }, { k: 'email', l: 'E-mail', type: 'email' }, { k: 'adresse', l: 'Quartier, ville' }] },
    { titre: 'Personne à prévenir en cas d’urgence', champs: [{ k: 'urgenceNom', l: 'Nom' }, { k: 'urgenceLien', l: 'Lien de parenté' }, { k: 'urgenceTelephone', l: 'Téléphone', type: 'tel' }] },
  ],
  poste: [
    { titre: 'Poste actuel', champs: [
      { k: 'matricule', l: 'Matricule' }, { k: 'serviceId', l: 'Service', service: true },
      { k: 'fonction', l: 'Fonction', suggestions: ['Infirmier(e)', 'Aide-soignant(e)', 'Sage-femme', 'Médecin', 'Major', 'Technicien de laboratoire', 'Pharmacien(ne)', 'Secrétaire', 'Chauffeur', 'Agent d’entretien'] },
      { k: 'typeAgent', l: 'Type d’agent', types: true },
      { k: 'categorie', l: 'Catégorie', options: CATEGORIES.map((c) => [c, c]) },
      { k: 'classement', l: 'Classement (catégorie, échelon)' }, { k: 'responsable', l: 'Responsable direct' },
      { k: 'rythmeTravail', l: 'Rythme de travail', suggestions: ['Jour', 'Jour et garde de nuit', 'Nuit', 'Administratif'] },
      { k: 'dateEntree', l: 'Entrée à l’hôpital', type: 'date' },
    ] },
    { titre: 'Diplômes et ordre professionnel', champs: [{ k: 'diplome', l: 'Diplôme principal' }, { k: 'diplomeAnnee', l: 'Année', type: 'number' }, { k: 'ecole', l: 'Établissement' }, { k: 'ordreNumero', l: 'N° d’inscription à l’ordre' }] },
  ],
  contrat: [
    { titre: 'Contrat en cours', champs: [
      { k: 'contratType', l: 'Type de contrat', contrats: true },
      { k: 'contratDebut', l: 'Début', type: 'date' }, { k: 'contratFin', l: 'Fin', type: 'date' },
      { k: 'periodeEssaiFin', l: 'Fin de la période d’essai', type: 'date' },
      { k: 'tempsTravail', l: 'Temps de travail', options: [['Temps plein', 'Temps plein'], ['Temps partiel', 'Temps partiel']] },
    ] },
    { titre: 'Sécurité sociale et paie', champs: [
      { k: 'cnpsNumero', l: 'N° d’immatriculation CNPS' },
      { k: 'modePaiement', l: 'Mode de paiement', options: ['Virement bancaire', 'Mobile money', 'Espèces', 'Chèque'].map((m) => [m, m]) },
      { k: 'banque', l: 'Banque' },
    ] },
  ],
};

// Listes de chaque rubrique
const LISTES = {
  identite: [{ k: 'enfants', titre: 'Enfants à charge', ajout: 'Ajouter un enfant', colonnes: [{ k: 'prenom', l: 'Prénom' }, { k: 'dateNaissance', l: 'Né(e) le', type: 'date' }, { k: 'acte', l: 'Acte de naissance fourni', type: 'check' }] }],
  poste: [
    { k: 'formations', titre: 'Formations suivies', ajout: 'Ajouter une formation', colonnes: [{ k: 'intitule', l: 'Formation' }, { k: 'date', l: 'Date', type: 'date' }, { k: 'organisme', l: 'Organisme' }] },
    { k: 'parcours', titre: 'Parcours dans l’établissement', ajout: 'Ajouter une affectation', colonnes: [{ k: 'depuis', l: 'Depuis le', type: 'date' }, { k: 'service', l: 'Service' }, { k: 'fonction', l: 'Fonction' }, { k: 'motif', l: 'Motif (embauche, mutation, avancement…)' }] },
  ],
  contrat: [{ k: 'contrats', titre: 'Contrats précédents', ajout: 'Ajouter un contrat', colonnes: [{ k: 'type', l: 'Type' }, { k: 'du', l: 'Du', type: 'date' }, { k: 'au', l: 'Au', type: 'date' }, { k: 'note', l: 'Remarque' }] }],
};

const LIBELLES = Object.fromEntries([
  ...Object.values(GROUPES).flat().flatMap((g) => g.champs.map((c) => [c.k, c.l])),
  ...Object.values(LISTES).flat().map((l) => [l.k, l.titre]),
  ['pieces', 'Pièces du dossier'],
]);

const ONGLETS = [
  { id: 'apercu', label: 'Aperçu' },
  { id: 'identite', label: 'Identité', rubrique: 'identite' },
  { id: 'poste', label: 'Poste et carrière', rubrique: 'poste' },
  { id: 'contrat', label: 'Contrat et paie', rubrique: 'contrat', complet: true },
  { id: 'absences', label: 'Absences et congés', complet: true },
  { id: 'documents', label: 'Documents', complet: true },
  { id: 'historique', label: 'Historique', complet: true },
];

const STATUTS = { approved: ['Signé', 'ok'], rejected: ['Refusé', 'danger'], pending: ['En cours', 'attention'], in_progress: ['En cours', 'attention'], draft: ['Brouillon', null] };
const ABSENCES = ['Demande de permutation', 'Attestation de départ en congé annuel'];
const ACTIONS = {
  absence_ajoutee: 'a enregistré une absence', absence_modifiee: 'a modifié une absence', absence_supprimee: 'a supprimé une absence',
  contrat_renouvele: 'a enregistré un nouveau contrat', essai_confirme: 'a confirmé l’agent', essai_prolonge: 'a prolongé la période d’essai',
};
const LIBELLES_ECHEANCE = { contrat: 'Fin de contrat', essai: 'Fin de période d’essai', cni: 'Expiration de la CNI', visite: 'Prochaine visite médicale', retraite: 'Départ à la retraite' };
const quand = (j) => (j < 0 ? `dépassée de ${-j} j` : j === 0 ? 'aujourd’hui' : `dans ${j} j`);

const valeurAffichee = (c, v, refs) => {
  if (v == null || v === '') return <span style={{ color: 'var(--fg-subtle)' }}>—</span>;
  if (c.type === 'date') return fmtDate(v);
  if (c.service) return refs?.services?.find((s) => s.id === v)?.name || '—';
  if (c.options) return c.options.find(([val]) => val === v)?.[1] || v;
  return String(v);
};

function Champ({ c, valeur, onChange, refs }) {
  const id = `champ-${c.k}`;
  let ctrl;
  if (c.options || c.service || c.contrats) {
    const opts = c.service ? refs.services.map((s) => [s.id, s.name]) : c.contrats ? refs.contrats.map((x) => [x, x]) : c.options;
    ctrl = (
      <select id={id} style={{ ...input, height: 38 }} value={valeur ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        {valeur && !opts.some(([v]) => v === valeur) && <option value={valeur}>{valeur}</option>}
      </select>
    );
  } else {
    const liste = c.types ? refs.types : c.suggestions;
    ctrl = (
      <>
        <input id={id} type={c.type || 'text'} style={{ ...input, height: 38 }} value={valeur ?? ''} list={liste ? `${id}-liste` : undefined}
          onChange={(e) => onChange(e.target.value)} min={c.type === 'number' ? 0 : undefined} />
        {liste && <datalist id={`${id}-liste`}>{liste.map((s) => <option key={s} value={s} />)}</datalist>}
      </>
    );
  }
  return <label htmlFor={id} style={label}>{c.l}{ctrl}</label>;
}

function Groupe({ g, fiche, brouillon, edition, setVal, refs }) {
  return (
    <Carte titre={g.titre}>
      {edition ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
          {g.champs.map((c) => <Champ key={c.k} c={c} valeur={brouillon[c.k]} onChange={(v) => setVal(c.k, v)} refs={refs} />)}
        </div>
      ) : (
        <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 40%) 1fr', gap: '9px 14px', margin: 0, fontSize: 13.5 }}>
          {g.champs.map((c) => (
            <React.Fragment key={c.k}>
              <dt style={{ color: 'var(--fg-muted)' }}>{c.l}</dt>
              <dd style={{ margin: 0, fontWeight: 500 }}>{valeurAffichee(c, fiche[c.k], refs)}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </Carte>
  );
}

function Liste({ def, lignes, edition, onChange }) {
  const maj = (i, k, v) => onChange(lignes.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <Carte titre={def.titre} style={{ gridColumn: '1 / -1' }}
      droite={edition && <button type="button" style={{ ...btn(false), height: 32 }} onClick={() => onChange([...lignes, {}])}><Plus size={14} /> {def.ajout}</button>}>
      {!lignes.length ? <div style={{ ...small, fontSize: 13 }}>{edition ? 'Aucune ligne : utilisez le bouton pour en ajouter.' : 'Rien d’enregistré.'}</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
            <thead><tr>{def.colonnes.map((c) => <th key={c.k} style={th}>{c.l}</th>)}{edition && <th style={{ ...th, width: 40 }}><span className="sr-only">Retirer</span></th>}</tr></thead>
            <tbody>
              {lignes.map((l, i) => (
                // eslint-disable-next-line react/no-array-index-key
                <tr key={i}>
                  {def.colonnes.map((c) => (
                    <td key={c.k} style={td}>
                      {edition ? (
                        c.type === 'check'
                          ? <input type="checkbox" checked={!!l[c.k]} onChange={(e) => maj(i, c.k, e.target.checked)} aria-label={c.l} style={{ width: 18, height: 18 }} />
                          : <input type={c.type || 'text'} style={input} value={l[c.k] ?? ''} onChange={(e) => maj(i, c.k, e.target.value)} aria-label={c.l} />
                      ) : c.type === 'check' ? (l[c.k] ? 'Oui' : <span style={{ color: 'var(--warning)', fontWeight: 600 }}>Non</span>)
                        : c.type === 'date' ? fmtDate(l[c.k]) : (l[c.k] || '—')}
                    </td>
                  ))}
                  {edition && <td style={td}><button type="button" style={iconBtn} onClick={() => onChange(lignes.filter((_, j) => j !== i))} aria-label="Retirer la ligne"><Trash2 size={14} /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Carte>
  );
}

function Pieces({ fiche, brouillon, edition, setVal }) {
  const pieces = fiche.piecesDossier || [];
  const coches = edition ? (brouillon.pieces || {}) : Object.fromEntries(pieces.map((p) => [p.code, p.fournie]));
  const n = pieces.filter((p) => coches[p.code]).length;
  return (
    <Carte titre={`Pièces du dossier administratif · ${n}/${pieces.length}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
        {pieces.map((p) => (edition ? (
          <label key={p.code} style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer', minHeight: 28 }}>
            <input type="checkbox" checked={!!coches[p.code]} onChange={(e) => setVal('pieces', { ...coches, [p.code]: e.target.checked })} style={{ width: 18, height: 18 }} />
            {p.libelle}
          </label>
        ) : (
          <span key={p.code} style={{ color: p.fournie ? 'var(--fg)' : 'var(--warning)', fontWeight: p.fournie ? 400 : 600 }}>{p.fournie ? '✓' : '✗'} {p.libelle}</span>
        )))}
      </div>
      <div style={small}>Liste provisoire, à valider avec le RH.</div>
    </Carte>
  );
}

const DocsTable = ({ docs, vide }) => (!docs.length ? <div style={{ ...small, fontSize: 13 }}>{vide}</div> : (
  <div style={{ overflowX: 'auto' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
      <thead><tr><th style={th}>Document</th><th style={th}>Titre</th><th style={th}>Date</th><th style={th}>État</th></tr></thead>
      <tbody>
        {docs.map((d) => {
          const [txt, ton] = STATUTS[d.statut] || [d.statut, null];
          return (
            <tr key={d.id}>
              <td style={td}><Link to={`/documents/${d.id}`} style={{ color: 'var(--brand)', fontWeight: 600 }}>{d.categorie}</Link></td>
              <td style={{ ...td, maxWidth: 320 }}>{d.titre}</td>
              <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(d.date)}</td>
              <td style={td}><Chip ton={ton}>{txt}</Chip></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
));

export default function FicheAgent() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [onglet, setOnglet] = useState('apercu');
  const [edition, setEdition] = useState(false);
  const [brouillon, setBrouillon] = useState({});
  const [enCours, setEnCours] = useState(false);
  const [modalAbsence, setModalAbsence] = useState(null);
  const [modalEcheance, setModalEcheance] = useState(null);

  const charger = useCallback(async () => {
    try {
      const { data: d } = await espaceRHAPI.fiche(id);
      setData(d);
    } catch (e) {
      toast.error(errMsg(e));
      if (e?.response?.status === 403 || e?.response?.status === 404) navigate('/rh/personnel', { replace: true });
    }
  }, [id, navigate]);
  useEffect(() => { charger(); }, [charger]);

  const droits = data?.droits || {};
  const fiche = data?.fiche;
  const refs = data?.references;
  const onglets = ONGLETS.filter((o) => !o.complet || droits.complet);
  const courant = onglets.find((o) => o.id === onglet) || onglets[0];
  const modifiable = (courant.rubrique && droits.rubriques?.includes(courant.rubrique)) || (courant.id === 'documents' && droits.rubriques?.includes('pieces'));

  const commencer = () => {
    const r = courant.id === 'documents' ? 'pieces' : courant.rubrique;
    const b = {};
    for (const g of GROUPES[r] || []) for (const c of g.champs) b[c.k] = fiche[c.k] ?? '';
    for (const l of LISTES[r] || []) b[l.k] = fiche[l.k] || [];
    if (r === 'pieces') b.pieces = Object.fromEntries((fiche.piecesDossier || []).map((p) => [p.code, p.fournie]));
    setBrouillon(b);
    setEdition(true);
  };
  const changerOnglet = (o) => {
    if (edition && !window.confirm('Abandonner les modifications en cours ?')) return;
    setEdition(false);
    setOnglet(o);
  };
  const setVal = (k, v) => setBrouillon((b) => ({ ...b, [k]: v }));
  const enregistrer = async () => {
    setEnCours(true);
    try {
      const { data: r } = await espaceRHAPI.modifier(id, brouillon);
      toast.success(r.modifies?.length ? 'Fiche enregistrée.' : 'Aucun changement.');
      setEdition(false);
      await charger();
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };

  const absences = useMemo(() => (data?.documents || []).filter((d) => ABSENCES.includes(d.categorie)), [data]);

  if (!fiche) return <div style={{ padding: 60, textAlign: 'center' }}><Loader className="animate-spin" /></div>;

  const nom = `${fiche.lastName} ${fiche.firstName}`;
  const echeances = data.echeances?.liste || [];
  const alertes = [
    ...(fiche.alertes || []),
    ...echeances.filter((e) => e.type === 'visite' && e.statut !== 'a_venir')
      .map((e) => ({ niveau: e.statut === 'depassee' ? 'danger' : 'attention', cle: 'visite', texte: `Visite médicale ${e.statut === 'depassee' ? 'à faire' : 'à prévoir'} : ${e.detail ? `${e.detail.toLowerCase()}, ` : ''}prochaine prévue le ${fmtDate(e.date)}.` })),
    ...echeances.filter((e) => e.type === 'retraite' && e.statut !== 'a_venir')
      .map((e) => ({ niveau: 'attention', cle: 'retraite', texte: `Départ à la retraite le ${fmtDate(e.date)} (${quand(e.joursRestants)}).` })),
    ...(data.echeances?.sansVisite ? [{ niveau: 'info', cle: 'sans-visite', texte: 'Aucune visite médicale enregistrée : pas de certificat d’aptitude signé à son nom dans la GED.' }] : []),
  ];
  const pieces = fiche.piecesDossier || [];
  const nbPieces = pieces.filter((p) => p.fournie).length;

  const actionsEdition = modifiable && (edition ? (
    <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" style={btn(false)} onClick={() => setEdition(false)} disabled={enCours}><X size={14} /> Annuler</button>
      <button type="button" style={{ ...btn(true, enCours), background: COULEUR_RH }} onClick={enregistrer} disabled={enCours}>{enCours ? <Loader size={14} className="animate-spin" /> : <Check size={14} />} Enregistrer</button>
    </div>
  ) : <button type="button" style={btn(false)} onClick={commencer}><Pencil size={14} /> Modifier « {courant.label} »</button>);

  return (
    <div className="animate-pageFade" style={pageStyle}>
      <FilAriane etapes={[{ label: 'Espace RH', to: '/rh' }, { label: 'Personnel', to: '/rh/personnel' }, { label: nom }]} />

      <Carte style={{ padding: '20px 22px', gap: 16 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <div aria-hidden="true" style={{ width: 72, height: 72, borderRadius: 18, background: COULEUR_RH, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 25, fontWeight: 800, flexShrink: 0 }}>{initiales(fiche.firstName, fiche.lastName)}</div>
          <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{nom}</h1>
            <div style={{ fontSize: 14, color: 'var(--fg-muted)' }}>{[fiche.fonction, fiche.service?.name].filter(Boolean).join(' · ') || 'Fonction et service à renseigner'}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              <Chip ton={fiche.isActive ? 'rh' : 'danger'}>{fiche.isActive ? '● En poste' : 'Parti(e)'}</Chip>
              {fiche.matricule && <Chip>Matricule {fiche.matricule}</Chip>}
              {fiche.typeAgent ? <Chip>{fiche.typeAgent}</Chip> : <Chip ton="attention">Type d’agent à renseigner</Chip>}
              {fiche.contratType && <Chip>{fiche.contratType}</Chip>}
              {fiche.categorie && <Chip>{fiche.categorie}</Chip>}
              {fiche.anciennete && <Chip>{anciennete(fiche.anciennete)} d’ancienneté</Chip>}
              {droits.complet && <Chip ton={fiche.userId ? null : 'attention'}>{fiche.userId ? 'Compte GED lié' : 'Sans compte GED'}</Chip>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {droits.complet && <Link to="/create-from-template" style={{ ...btn(false), height: 38, textDecoration: 'none' }}><FilePlus size={15} /> Créer un document</Link>}
            <button type="button" style={{ ...btn(false), height: 38 }} onClick={() => window.print()}><Printer size={15} /> Imprimer</button>
            {droits.complet && <Link to="/employees" style={{ ...btn(false), height: 38, textDecoration: 'none' }} title="Compte GED lié, départ de l’agent"><Settings size={15} /> Compte et départ</Link>}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <div><div style={small}>Âge</div><div style={{ fontSize: 20, fontWeight: 800 }}>{fiche.age != null ? `${fiche.age} ans` : '—'}</div></div>
          <div><div style={small}>Ancienneté</div><div style={{ fontSize: 20, fontWeight: 800 }}>{anciennete(fiche.anciennete) || '—'}</div></div>
          {droits.complet && <div><div style={small}>Dossier administratif</div><div style={{ fontSize: 20, fontWeight: 800, color: nbPieces < pieces.length ? 'var(--warning)' : COULEUR_RH }}>{nbPieces}/{pieces.length} <span style={{ ...small, fontSize: 13 }}>pièces</span></div></div>}
          {droits.complet && data.conges?.solde && (
            <div>
              <div style={small}>Congés {data.conges.annee} restants</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: data.conges.solde.reste < 0 ? 'var(--danger)' : COULEUR_RH }}>
                {fmtJ(data.conges.solde.reste)} <span style={{ ...small, fontSize: 13 }}>/ {fmtJ(data.conges.solde.droit)} j{data.conges.regles.confirmees ? '' : ' · provisoire'}</span>
              </div>
            </div>
          )}
        </div>
      </Carte>

      {alertes.length > 0 && (
        <section aria-label="Points d’attention" style={{ border: '1px solid color-mix(in srgb, var(--warning) 35%, var(--border))', background: 'color-mix(in srgb, var(--warning) 6%, var(--surface))', borderRadius: 'var(--radius-3)', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {alertes.map((a) => (
            <div key={a.cle} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13.5 }}>
              <AlertTriangle size={15} style={{ color: a.niveau === 'danger' ? 'var(--danger)' : 'var(--warning)', flexShrink: 0, marginTop: 2 }} />
              <span>{a.texte}</span>
            </div>
          ))}
        </section>
      )}

      <div role="tablist" aria-label="Rubriques de la fiche" style={{ display: 'flex', gap: 2, flexWrap: 'wrap', borderBottom: '1px solid var(--border)' }}>
        {onglets.map((o) => (
          <button key={o.id} type="button" role="tab" aria-selected={courant.id === o.id} onClick={() => changerOnglet(o.id)}
            style={{ padding: '11px 14px', minHeight: 44, fontSize: 13.5, fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', marginBottom: -1,
              color: courant.id === o.id ? COULEUR_RH : 'var(--fg-muted)', borderBottom: `2px solid ${courant.id === o.id ? COULEUR_RH : 'transparent'}` }}>
            {o.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <div style={{ alignSelf: 'center', paddingBottom: 6 }}>{actionsEdition}</div>
      </div>

      {courant.id === 'apercu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 16, alignItems: 'start' }}>
          <Groupe g={{ titre: 'Identité', champs: [GROUPES.identite[0].champs[3], GROUPES.identite[0].champs[6], GROUPES.identite[0].champs[7], GROUPES.identite[2].champs[0]] }} fiche={fiche} refs={refs} />
          <Groupe g={{ titre: 'Poste', champs: [GROUPES.poste[0].champs[2], GROUPES.poste[0].champs[1], GROUPES.poste[0].champs[6], GROUPES.poste[0].champs[8]] }} fiche={fiche} refs={refs} />
          <Groupe g={GROUPES.identite[3]} fiche={fiche} refs={refs} />
          {droits.complet && (
            <Carte titre="Prochaines échéances" droite={<Link to="/rh/echeances" style={{ ...small, color: 'var(--brand)' }}>Toutes les échéances</Link>}>
              {!echeances.length ? <div style={{ ...small, fontSize: 13 }}>Aucune date à surveiller (contrat, essai, CNI, visite, retraite).</div> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
                  {echeances.slice(0, 6).map((e) => (
                    <div key={e.id} style={{ display: 'flex', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <span>{LIBELLES_ECHEANCE[e.type]}</span>
                      <span style={{ fontWeight: 600, color: e.statut === 'depassee' ? 'var(--danger)' : e.statut === 'proche' ? 'var(--warning)' : 'var(--fg)' }}>{fmtDate(e.date)} · {quand(e.joursRestants)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Carte>
          )}
          {droits.complet && <Pieces fiche={fiche} />}
          {droits.complet && (
            <Carte titre="Dernières demandes">
              <DocsTable docs={(data.documents || []).slice(0, 4)} vide="Aucune demande à son nom dans la GED." />
            </Carte>
          )}
        </div>
      )}

      {['identite', 'poste', 'contrat'].includes(courant.id) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 16, alignItems: 'start' }}>
          {GROUPES[courant.id].map((g) => <Groupe key={g.titre} g={g} fiche={fiche} brouillon={brouillon} edition={edition} setVal={setVal} refs={refs} />)}
          {(LISTES[courant.id] || []).map((l) => (
            <Liste key={l.k} def={l} lignes={edition ? (brouillon[l.k] || []) : (fiche[l.k] || [])} edition={edition} onChange={(v) => setVal(l.k, v)} />
          ))}
          {courant.id === 'contrat' && !edition && (
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" style={{ ...btn(false), height: 36 }} onClick={() => setModalEcheance('contrat')}>{fiche.contratType ? 'Nouveau contrat ou renouvellement' : 'Enregistrer un contrat'}</button>
              {fiche.periodeEssaiFin && <button type="button" style={{ ...btn(false), height: 36 }} onClick={() => setModalEcheance('essai')}>Décider de la période d’essai</button>}
              <span style={{ ...small, flex: 1, minWidth: 220 }}>Le salaire n’est pas affiché : à décider avec le RH et la Direction.</span>
            </div>
          )}
        </div>
      )}

      {courant.id === 'absences' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 16, alignItems: 'start' }}>
          {data.conges?.solde && (
            <Carte titre={`Congé annuel ${data.conges.annee}`} droite={<Link to="/rh/absences?onglet=regles" style={{ ...small, color: 'var(--brand)' }}>Règles{data.conges.regles.confirmees ? '' : ' (provisoires)'}</Link>}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, textAlign: 'center' }}>
                {[['Droit', data.conges.solde.droit, 'var(--fg)'], ['Pris', data.conges.solde.pris, 'var(--fg)'], ['Reste', data.conges.solde.reste, data.conges.solde.reste < 0 ? 'var(--danger)' : COULEUR_RH]].map(([l, v, c]) => (
                  <div key={l} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', padding: '10px 6px' }}>
                    <div style={small}>{l}</div><div style={{ fontSize: 22, fontWeight: 800, color: c }}>{fmtJ(v)}</div>
                  </div>
                ))}
              </div>
              <div style={small}>
                {data.conges.solde.ancienneteInconnue ? 'Date d’entrée inconnue : droit de base, sans ancienneté.' : `Dont ${fmtJ(data.conges.solde.bonus)} jour(s) d’ancienneté.`}
                {data.conges.solde.permissions ? ` ${fmtJ(data.conges.solde.permissions)} jour(s) de permission signés cette année, non déduits.` : ''}
              </div>
            </Carte>
          )}
          <Carte titre="Absences" style={{ gridColumn: '1 / -1' }}
            droite={<button type="button" style={{ ...btn(true), height: 34, background: COULEUR_RH }} onClick={() => setModalAbsence({})}><Plus size={14} /> Enregistrer une absence</button>}>
            {!(data.absences || []).length ? <div style={{ ...small, fontSize: 13 }}>Aucune absence enregistrée ni permission à son nom sur les deux dernières années.</div> : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 600 }}>
                  <thead><tr><th style={th}>Type</th><th style={th}>Période</th><th style={{ ...th, textAlign: 'right' }}>Jours</th><th style={th}>Détail</th><th style={th}><span className="sr-only">Action</span></th></tr></thead>
                  <tbody>
                    {[...data.absences].reverse().map((a) => {
                      const t = (data.conges?.types || []).find((x) => x.code === a.type);
                      return (
                        <tr key={a.id}>
                          <td style={td}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: t?.couleur || '#F59E0B', marginRight: 6 }} />{t?.libelle || 'Permission (GED)'}</td>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(a.dateDebut)} → {fmtDate(a.dateFin)}</td>
                          <td style={{ ...td, textAlign: 'right' }}>{fmtJ(a.jours)}</td>
                          <td style={{ ...td, maxWidth: 300 }}>
                            {a.source === 'ged' ? <>{a.motif || 'Permission'}{a.enAttente && <span style={small}> · en attente de signature</span>}</> : <>{a.decompte ? `Déduit des congés ${a.exercice}` : ''}{a.note ? `${a.decompte ? ' · ' : ''}${a.note}` : ''}</>}
                          </td>
                          <td style={{ ...td, textAlign: 'right' }}>
                            {a.source === 'ged'
                              ? <Link to={`/documents/${a.documentId}`} style={{ color: 'var(--brand)', fontWeight: 600 }}>Ouvrir</Link>
                              : <button type="button" style={{ ...btn(false), height: 28 }} onClick={() => setModalAbsence({ absence: a })}>Modifier</button>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Carte>
          <Carte titre="Permutations et attestations de congé dans la GED" style={{ gridColumn: '1 / -1' }}>
            <DocsTable docs={absences} vide="Aucune permutation ni attestation de congé à son nom." />
          </Carte>
        </div>
      )}

      {courant.id === 'documents' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 16, alignItems: 'start' }}>
          <Carte titre="Documents de la GED à son nom" style={{ gridColumn: '1 / -1' }}>
            <DocsTable docs={data.documents || []} vide="Aucun document RH à son nom." />
          </Carte>
          <Pieces fiche={fiche} brouillon={brouillon} edition={edition} setVal={setVal} />
        </div>
      )}

      {courant.id === 'historique' && (
        <Carte titre="Historique de la fiche">
          {!(data.historique || []).length ? <div style={{ ...small, fontSize: 13 }}>Aucun changement enregistré depuis la mise en place du dossier.</div> : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {data.historique.map((h, i) => (
                // eslint-disable-next-line react/no-array-index-key
                <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 160px) 1fr', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 13.5 }}>
                  <span style={{ color: 'var(--fg-muted)' }}>{new Date(h.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                  <span>{h.par || 'Quelqu’un'} {ACTIONS[h.action] ? `${ACTIONS[h.action]} : ${h.details?.texte || ''}` : `a modifié : ${(h.details?.champs || []).map((c) => LIBELLES[c] || c).join(', ')}`}</span>
                </div>
              ))}
            </div>
          )}
        </Carte>
      )}

      {modalEcheance === 'contrat' && (
        <RenouvelerContrat contrats={refs?.contrats} agent={{ id: fiche.id, nom, contratType: fiche.contratType, contratFin: fiche.contratFin }}
          onClose={() => setModalEcheance(null)} onSaved={() => { setModalEcheance(null); charger(); }} />
      )}
      {modalEcheance === 'essai' && (
        <DecisionEssai agent={{ id: fiche.id, nom, periodeEssaiFin: fiche.periodeEssaiFin }}
          onClose={() => setModalEcheance(null)} onSaved={() => { setModalEcheance(null); charger(); }} />
      )}
      {modalAbsence && data.conges && (
        <AbsenceModal types={data.conges.types} agentFixe={{ id: fiche.id, nom: nom }} absence={modalAbsence.absence}
          onClose={() => setModalAbsence(null)} onSaved={() => { setModalAbsence(null); charger(); }} />
      )}
    </div>
  );
}
