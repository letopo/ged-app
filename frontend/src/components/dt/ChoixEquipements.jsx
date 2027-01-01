// Équipement(s) en panne d'une demande de travaux Biomédical (01/01/2027), choisis
// dans la GMAO : ceux du service d'abord, recherche dans tous les services.
// « Pas dans la liste » est toujours possible : une urgence n'est jamais bloquée.
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, X, Loader, Stethoscope } from 'lucide-react';
import { workflowAPI } from '../../services/api';

export const choixVide = () => ({ equipements: [], horsListe: false, nom: '' });
export const choixDepuisMetadata = (m) => ({
  equipements: m?.equipements || [], horsListe: !!m?.equipementHorsListe, nom: m?.equipementHorsListe?.nom || '',
});
/** Partie des métadonnées envoyée au serveur (qui relit les équipements dans la GMAO). */
export const choixPourEnvoi = (c) => (c.horsListe
  ? { equipementHorsListe: { nom: c.nom.trim() || null } }
  : { equipements: c.equipements.map((e) => ({ id: e.id })) });
export const choixFait = (c) => c.horsListe || c.equipements.length > 0;

const details = (e) => [[e.marque, e.modele].filter(Boolean).join(' '), e.numeroSerie ? `N/S ${e.numeroSerie}` : null, e.emplacement].filter(Boolean);
export const texteEquipement = (e) => [e.nom, ...details(e)].join(' — ');
/** Lignes à écrire sur le PDF et à l'écran. */
export const lignesEquipements = (c) => (c.horsListe ? (c.nom.trim() ? [c.nom.trim()] : []) : c.equipements.map(texteEquipement));

const sansAccents = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Liste de la GMAO ; `liste` vaut null pendant le chargement, `actif` false sans GMAO (ou en cas de panne). */
export function useEquipementsDT(besoin) {
  const [etat, setEtat] = useState({ liste: null, actif: true });
  useEffect(() => {
    if (!besoin || etat.liste) return undefined;
    let vivant = true;
    workflowAPI.equipementsDT()
      .then(({ data }) => { if (vivant) setEtat({ liste: data.equipements || [], actif: !!data.actif }); })
      .catch(() => { if (vivant) setEtat({ liste: [], actif: false }); });
    return () => { vivant = false; };
  }, [besoin]); // eslint-disable-line react-hooks/exhaustive-deps
  return etat;
}

const MAX = 10;
const champ = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)', fontSize: 14, boxSizing: 'border-box' };
const STATUTS = { en_reparation: ['En réparation', 'var(--warning)'], hors_service: ['Hors service', 'var(--danger)'] };

export default function ChoixEquipements({ liste, service, value, onChange }) {
  const { t } = useTranslation();
  const [recherche, setRecherche] = useState('');
  const duService = useMemo(() => (liste || []).filter((e) => service && sansAccents(e.service) === sansAccents(service)), [liste, service]);
  const [tous, setTous] = useState(false);
  const partout = tous || !duService.length;

  const visibles = useMemo(() => {
    const mots = sansAccents(recherche).split(/\s+/).filter(Boolean);
    return (partout ? liste || [] : duService).filter((e) => {
      const texte = sansAccents([e.nom, e.marque, e.modele, e.numeroSerie, e.emplacement, partout ? e.service : ''].join(' '));
      return mots.every((m) => texte.includes(m));
    });
  }, [liste, duService, partout, recherche]);

  const choisi = (e) => value.equipements.some((x) => x.id === e.id);
  const basculer = (e) => onChange({
    ...value, horsListe: false,
    equipements: choisi(e) ? value.equipements.filter((x) => x.id !== e.id) : [...value.equipements, e].slice(0, MAX),
  });

  if (!liste) return <Loader className="animate-spin" size={18} style={{ margin: '8px auto', display: 'block' }} />;
  return (
    <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
      {value.equipements.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {value.equipements.map((e) => (
            <span key={e.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%', padding: '4px 6px 4px 10px', borderRadius: 999, background: 'var(--brand-soft)', color: 'var(--brand)', fontSize: 12.5, fontWeight: 600 }}>
              <span style={{ overflowWrap: 'anywhere' }}>{texteEquipement(e)}</span>
              <button type="button" onClick={() => basculer(e)} aria-label={t('Retirer {{nom}}', { nom: e.nom })} style={{ display: 'flex', padding: 4, border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer' }}><X size={14} /></button>
            </span>
          ))}
        </div>
      )}

      {!value.horsListe && (
        <>
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--fg-muted)' }} />
            <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} style={{ ...champ, paddingLeft: 32 }}
              placeholder={t('Nom, marque, n° de série, salle…')} aria-label={t('Rechercher un équipement')} />
          </div>
          <div role="group" aria-label={t('Équipements')} style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
            {visibles.length === 0 && <div style={{ padding: 12, fontSize: 13, color: 'var(--fg-muted)' }}>{t('Aucun équipement trouvé.')}</div>}
            {visibles.map((e) => (
              <label key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 10px', borderBottom: '1px solid var(--border)', cursor: 'pointer', background: choisi(e) ? 'var(--brand-soft)' : 'var(--surface)' }}>
                <input type="checkbox" checked={choisi(e)} onChange={() => basculer(e)} style={{ marginTop: 3, width: 16, height: 16, flexShrink: 0 }} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, color: 'var(--fg)', overflowWrap: 'anywhere' }}>{e.nom}</span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--fg-muted)', overflowWrap: 'anywhere' }}>
                    {[...details(e), partout ? e.service : null].filter(Boolean).join(' · ') || t('Sans marque ni n° de série')}
                  </span>
                </span>
                {STATUTS[e.statut] && <span style={{ fontSize: 11, fontWeight: 600, color: STATUTS[e.statut][1], whiteSpace: 'nowrap' }}>{t(STATUTS[e.statut][0])}</span>}
              </label>
            ))}
          </div>
          {duService.length > 0 ? (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: 'var(--fg-muted)', cursor: 'pointer' }}>
              <input type="checkbox" checked={tous} onChange={(e) => setTous(e.target.checked)} /> {t('Chercher dans tous les services')}
            </label>
          ) : service && <div style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>{t('Aucun équipement enregistré pour ce service : voici ceux de tous les services.')}</div>}
        </>
      )}

      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, fontWeight: 600, color: 'var(--fg)', cursor: 'pointer' }}>
        <input type="checkbox" checked={value.horsListe} onChange={(e) => onChange({ equipements: [], horsListe: e.target.checked, nom: value.nom })} style={{ width: 16, height: 16 }} />
        {t('Pas dans la liste')}
      </label>
      {value.horsListe && (
        <input value={value.nom} maxLength={200} onChange={(e) => onChange({ ...value, nom: e.target.value })} style={champ}
          placeholder={t('Nom de l’appareil (facultatif)')} aria-label={t('Nom de l’appareil')} />
      )}
    </div>
  );
}

/**
 * Côté service technique : équipement de la demande, que le technicien peut corriger.
 * @param onEdition  (bool) une correction est en cours, non enregistrée
 * @param onChange   ({ equipements, equipementHorsListe }) après enregistrement
 */
export function EquipementDeLaDemande({ documentId, metadata, onChange, onEdition }) {
  const { t } = useTranslation();
  const [choix, setChoix] = useState(null); // null = lecture seule
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const { liste, actif } = useEquipementsDT(true);
  const actuel = choixDepuisMetadata(metadata);
  const editer = (c) => { setChoix(c); setErreur(''); onEdition?.(!!c); };
  useEffect(() => () => onEdition?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!actif && !choixFait(actuel)) return null;
  const enregistrer = async () => {
    if (!choixFait(choix)) { setErreur(t('Choisissez un équipement, ou « Pas dans la liste ».')); return; }
    setEnvoi(true);
    try {
      const { data } = await workflowAPI.corrigerEquipementsDT(documentId, choixPourEnvoi(choix));
      onChange?.({ equipements: data.equipements || undefined, equipementHorsListe: data.equipementHorsListe || undefined });
      editer(null);
    } catch (err) {
      setErreur(err.response?.data?.message || t('Enregistrement impossible.'));
    } finally {
      setEnvoi(false);
    }
  };
  const lignes = lignesEquipements(actuel);
  const bouton = { padding: '7px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' };
  return (
    <div style={{ padding: 12, marginBottom: 16, border: '1px solid var(--border)', borderRadius: 'var(--radius-3)', display: 'grid', gap: 8, background: 'var(--surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Stethoscope size={16} style={{ color: 'var(--brand)', flexShrink: 0 }} />
        <strong style={{ fontSize: 13, flex: 1, color: 'var(--fg)' }}>{t('Équipement en panne')}</strong>
        {!choix && actif && <button type="button" style={bouton} onClick={() => editer(actuel)}>{choixFait(actuel) && !actuel.horsListe ? t('Corriger') : t('Choisir')}</button>}
      </div>
      {!choix ? (
        <div style={{ fontSize: 13, color: lignes.length ? 'var(--fg)' : 'var(--fg-muted)', display: 'grid', gap: 2, overflowWrap: 'anywhere' }}>
          {lignes.length ? lignes.map((l, i) => <span key={i}>{l}</span>) : <span>{t('Non précisé par le demandeur.')}</span>}
          {!actuel.equipements.length && <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{t('Choisissez l’appareil dans la liste pour que l’intervention entre dans sa fiche de vie.')}</span>}
        </div>
      ) : (
        <>
          <ChoixEquipements liste={liste} service={metadata?.service} value={choix} onChange={(c) => { setChoix(c); setErreur(''); }} />
          {erreur && <div style={{ fontSize: 12.5, color: 'var(--danger)' }}>{erreur}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" style={bouton} disabled={envoi} onClick={() => editer(null)}>{t('Annuler')}</button>
            <button type="button" style={{ ...bouton, border: 'none', background: 'var(--brand)', color: '#fff' }} disabled={envoi} onClick={enregistrer}>
              {envoi ? t('Enregistrement…') : t('Enregistrer')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
