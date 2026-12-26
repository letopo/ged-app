// frontend/src/components/chat/OrdreMissionDepuisDiscussion.jsx
// Ordre de mission sans quitter la Discussion (26/12/2026) : « /om » ou le menu
// du trombone. Mêmes champs, même PDF (aperçu OrdreDeMissionApercu capturé par
// utils/captureFormulairePdf.js) et même circuit que la page : postes du type de
// mission (+ comptable si frais de mission), calculé par le serveur ; quand un
// poste a plusieurs titulaires, on choisit ici comme dans « Soumettre ».
// Le numéro d'ordre n'est réservé qu'à l'envoi. Une fois envoyé, l'ordre de
// mission est posté en carte de suivi dans la conversation.
import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { X, Loader, Send, Car, Plus } from 'lucide-react';
import { postesAPI, servicesAPI, usersAPI, documentsAPI, workflowAPI } from '../../services/api';
import chatService from '../../services/chatService';
import { useAuth } from '../../contexts/AuthContext';
import { useDocumentVisibility } from '../VisibilityChoice';
import PersonAutocomplete from '../PersonAutocomplete';
import VehicleSelect from '../vehicles/VehicleSelect';
import { hasModule } from '../../utils/modules';
import { OrdreDeMissionApercu, MissionMealsPreview, VALIDATION_ZONES } from '../../pages/templates/OrdreDeMission';
import { capturerFormulaireEnPdf } from '../../utils/captureFormulairePdf';

export const CATEGORIE_OM = 'Ordre de mission';
const champ = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)', fontSize: 14, boxSizing: 'border-box' };
const titre = { fontSize: 12.5, fontWeight: 600, color: 'var(--fg-muted)', marginBottom: 4 };
const petitBouton = { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--fg-muted)', display: 'flex', padding: 4 };
const aujourdhui = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Douala' });
const deuxImages = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

export default function OrdreMissionDepuisDiscussion({ conversationId, onClose, onCreated }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [visibility] = useDocumentVisibility(CATEGORIE_OM);
  const apercuRef = useRef(null);
  const [types, setTypes] = useState(null);
  const [chauffeursId, setChauffeursId] = useState(null);
  const [type, setType] = useState('');
  const [service, setService] = useState('');
  const [dateDepart, setDateDepart] = useState(aujourdhui());
  const [dateRetour, setDateRetour] = useState(aujourdhui());
  const [heureDepart, setHeureDepart] = useState('');
  const [heureRetour, setHeureRetour] = useState('');
  const [objet, setObjet] = useState('');
  const [missionnaires, setMissionnaires] = useState([{ nom: '', id: null, source: null }]);
  const [conducteur, setConducteur] = useState({ nom: '', id: null, source: null });
  const [immat, setImmat] = useState('');
  const [vehicule, setVehicule] = useState(null);
  const [frais, setFrais] = useState(false);
  const [circuit, setCircuit] = useState(null); // { steps } | { error }
  const [selections, setSelections] = useState({});
  const [apercu, setApercu] = useState(null); // données du PDF, rendues hors écran à l'envoi
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    postesAPI.getOrdreMissionTypes().then((r) => setTypes(r.data?.data || [])).catch(() => setTypes([]));
    servicesAPI.getAll().then((r) => {
      const liste = r.data?.data || r.data || [];
      setChauffeursId(liste.find((s) => (s.name || '').trim().toLowerCase() === 'chauffeurs')?.id || null);
    }).catch(() => {});
    usersAPI.getMyService().then((r) => { if (r.data?.service?.name) setService((s) => s || r.data.service.name); }).catch(() => {});
  }, []);

  // Circuit (postes du type + comptable si frais), recalculé quand le type ou les frais changent
  useEffect(() => {
    if (!type) { setCircuit(null); return; }
    setCircuit(null);
    chatService.getCircuitOM(type, frais)
      .then((r) => {
        if (!r?.success) { setCircuit({ error: r?.error || t('Circuit indisponible.') }); return; }
        setCircuit({ steps: r.data || [] });
        setSelections((sel) => {
          const n = {};
          (r.data || []).forEach((s) => { n[s.posteCode] = s.chosenId || sel[s.posteCode] || ''; });
          return n;
        });
      })
      .catch(() => setCircuit({ error: t('Circuit indisponible.') }));
  }, [type, frais]); // eslint-disable-line react-hooks/exhaustive-deps

  const typeChoisi = types?.find((x) => x.code === type);
  const roSauParc = type === 'ro_sau' && hasModule(user, 'vehicules');
  const noms = missionnaires.filter((m) => (m.nom || '').trim());
  const formData = {
    type_mission: type,
    date_depart: dateDepart, date_retour: dateRetour, heure_depart: heureDepart, heure_retour: heureRetour,
    service_demandeur: service.trim(), objet_mission: objet.trim(),
    missionnaires: noms.map((m) => ({ nom: m.nom.trim(), id: m.id, source: m.source })),
    nom_missionnaire: noms.map((m) => m.nom.trim()).join(', '),
    missionnaire_id: noms[0]?.id || null, missionnaire_source: noms[0]?.source || null,
    nom_conducteur: conducteur.nom.trim(), conducteur_id: conducteur.id, conducteur_source: conducteur.source,
    immat_vehicule: roSauParc ? vehicule?.immatriculation || '' : immat.trim(),
    ...(roSauParc ? { vehicle_id: vehicule?.id || null, vehicule_label: vehicule?.label || '' } : {}),
    frais_mission: frais,
    nbSignataires: (VALIDATION_ZONES[type] || VALIDATION_ZONES.paramedical).length,
  };
  const etapesAChoisir = (circuit?.steps || []).filter((s) => s.needsSelection && !selections[s.posteCode]);
  const retourAvant = dateDepart && dateRetour && dateRetour < dateDepart;
  const manque = !type ? t('Choisissez le type de mission.')
    : !formData.service_demandeur ? t('Indiquez le service demandeur.')
      : formData.objet_mission.length < 3 ? t('Décrivez l’objet de la mission.')
        : !dateDepart || !dateRetour || retourAvant ? t('Vérifiez les dates de départ et de retour.')
          : frais && (!heureDepart || !heureRetour) ? t('Avec frais de mission, les heures de départ et de retour servent au calcul des indemnités.')
            : !noms.length ? t('Ajoutez au moins un missionnaire.')
              : !circuit?.steps ? (circuit?.error || t('Circuit en cours de calcul…'))
                : etapesAChoisir.length ? t('Choisissez le titulaire pour « {{label}} ».', { label: etapesAChoisir[0].label })
                  : '';
  const pret = !manque;

  const envoyer = async () => {
    if (!pret || envoi) return;
    setEnvoi(true);
    setErreur('');
    try {
      // Numéro réservé seulement maintenant (pas à l'ouverture du formulaire)
      const numero = (await documentsAPI.getNextNumero(CATEGORIE_OM)).data?.numero;
      if (!numero) throw new Error(t('Numéro d’ordre de mission indisponible.'));
      const donnees = { ...formData, numero_ordre: numero };
      setApercu(donnees);
      await deuxImages();
      const { blob, signatureZones } = await capturerFormulaireEnPdf(apercuRef.current);
      const upload = new FormData();
      upload.append('file', blob, `Ordre_de_mission_${Date.now()}.pdf`);
      upload.append('title', `Ordre de mission - ${donnees.nom_missionnaire}`);
      upload.append('category', CATEGORIE_OM);
      upload.append('visibility', visibility);
      upload.append('metadata', JSON.stringify({ ...donnees, ...(signatureZones?.length ? { signatureZones } : {}), origine: 'discussion' }));
      const res = await documentsAPI.upload(upload);
      const documentId = res.data?.data?.id;
      if (!documentId) throw new Error(t('Le document n’a pas pu être enregistré.'));
      try {
        await workflowAPI.create({ documentId, posteSelections: selections });
      } catch (wfErr) {
        throw new Error(t('Ordre de mission enregistré dans Documents, mais pas envoyé : {{message}}. Soumettez-le depuis Documents.', { message: wfErr.response?.data?.message || t('erreur inconnue') }));
      }
      const sent = await chatService.sendMessage(conversationId, {
        content: t('🚗 Ordre de mission {{numero}}', { numero }),
        documentId, carte: 'doc',
      });
      if (!sent?.id) toast(t('L’ordre de mission est envoyé, mais la carte n’a pas pu être postée dans la conversation.'), { icon: '⚠️' });
      toast.success(t('Ordre de mission créé et envoyé en validation.'));
      onCreated?.(documentId);
      onClose();
    } catch (err) {
      setErreur(err.response?.data?.message || err.message || t('Une erreur est survenue lors de la soumission.'));
      setApercu(null);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !envoi) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div style={{ width: 'min(600px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: 'var(--surface)', borderRadius: 14, boxShadow: 'var(--shadow-3, 0 10px 40px rgba(0,0,0,.3))', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Car size={18} color="var(--brand)" />
          <strong style={{ flex: 1, fontSize: 16 }}>{t('Nouvel ordre de mission')}</strong>
          <button type="button" onClick={onClose} disabled={envoi} aria-label={t('Fermer')} style={petitBouton}><X size={18} /></button>
        </div>

        {!types ? <Loader className="animate-spin" style={{ margin: '20px auto', color: 'var(--brand)' }} /> : (
          <>
            <div>
              <div style={titre}>{t('Type de mission')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                {types.map((x) => (
                  <button key={x.code} type="button" onClick={() => setType(x.code)} aria-pressed={type === x.code}
                    style={{ padding: '10px 8px', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 13.5, color: 'var(--fg)', border: `1.5px solid ${type === x.code ? 'var(--brand)' : 'var(--border)'}`, background: type === x.code ? 'var(--brand-soft, var(--surface-2))' : 'var(--surface)' }}>
                    {t(x.label)}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label><div style={titre}>{t('Date de départ')}</div><input type="date" value={dateDepart} onChange={(e) => setDateDepart(e.target.value)} style={champ} /></label>
              <label><div style={titre}>{t('Date de retour')}</div><input type="date" value={dateRetour} min={dateDepart || undefined} onChange={(e) => setDateRetour(e.target.value)} style={{ ...champ, borderColor: retourAvant ? 'var(--danger)' : 'var(--border)' }} /></label>
              <label><div style={titre}>{t('Heure de départ')}</div><input type="time" value={heureDepart} onChange={(e) => setHeureDepart(e.target.value)} style={champ} /></label>
              <label><div style={titre}>{t('Heure de retour')}</div><input type="time" value={heureRetour} onChange={(e) => setHeureRetour(e.target.value)} style={champ} /></label>
            </div>

            <label><div style={titre}>{t('Service demandeur')}</div><input value={service} onChange={(e) => setService(e.target.value)} placeholder={t('Ex: Direction')} style={champ} /></label>
            <label><div style={titre}>{t('Objet de la mission')}</div><textarea value={objet} onChange={(e) => setObjet(e.target.value)} rows={2} placeholder={t("Décrivez l'objet de la mission...")} style={{ ...champ, resize: 'vertical' }} /></label>

            <div>
              <div style={titre}>{t('Missionnaire(s)')}</div>
              {missionnaires.map((m, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  <div style={{ flex: 1 }}>
                    <PersonAutocomplete value={m.nom} serviceId={typeChoisi?.serviceId || null} placeholder={t('Rechercher un nom...')}
                      onSelect={(c) => setMissionnaires((ms) => ms.map((x, j) => (j === i ? { nom: c.label, id: c.id, source: c.source } : x)))} />
                  </div>
                  {missionnaires.length > 1 && (
                    <button type="button" onClick={() => setMissionnaires((ms) => ms.filter((_, j) => j !== i))} aria-label={t('Retirer ce missionnaire')} style={{ ...petitBouton, color: 'var(--danger)' }}><X size={15} /></button>
                  )}
                </div>
              ))}
              <button type="button" onClick={() => setMissionnaires((ms) => [...ms, { nom: '', id: null, source: null }])}
                style={{ ...petitBouton, color: 'var(--brand)', fontWeight: 600, fontSize: 13, gap: 4, padding: 0 }}>
                <Plus size={15} /> {t('Ajouter un missionnaire')}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div style={titre}>{t('Conducteur')}</div>
                <PersonAutocomplete value={conducteur.nom} serviceId={chauffeursId} placeholder={t('Rechercher un nom...')}
                  onSelect={(c) => setConducteur({ nom: c.label, id: c.id, source: c.source })} />
              </div>
              <div>
                {roSauParc ? (
                  <><div style={titre}>{t('Ambulance')}</div><VehicleSelect value={vehicule?.id || ''} onChange={(v) => setVehicule(v || null)} /></>
                ) : (
                  <label><div style={titre}>{t('Immatriculation du véhicule')}</div><input value={immat} onChange={(e) => setImmat(e.target.value)} placeholder={t('Ex: AB-123-CD')} style={champ} /></label>
                )}
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={frais} onChange={(e) => setFrais(e.target.checked)} style={{ width: 17, height: 17 }} />
              {t('Ouvre droit aux frais de mission (la comptable est ajoutée au circuit)')}
            </label>
            {frais && <MissionMealsPreview formData={formData} />}

            {type && (
              <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={titre}>{t('Circuit de validation')}</div>
                {!circuit ? <Loader size={16} className="animate-spin" style={{ color: 'var(--fg-muted)' }} />
                  : circuit.error ? <div style={{ fontSize: 13, color: 'var(--danger)' }}>{circuit.error}</div>
                    : circuit.steps.map((s, i) => (
                      <div key={s.posteCode} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, flexWrap: 'wrap' }}>
                        <strong style={{ width: 18 }}>{i + 1}.</strong>
                        <span style={{ color: 'var(--fg-muted)' }}>{t(s.label)}</span>
                        {s.holders.length > 1 ? (
                          <select value={selections[s.posteCode] || ''} onChange={(e) => setSelections((sel) => ({ ...sel, [s.posteCode]: e.target.value }))}
                            style={{ ...champ, width: 'auto', flex: 1, minWidth: 160, padding: '4px 8px', fontSize: 13 }}>
                            <option value="">{t('-- Choisir --')}</option>
                            {s.holders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                          </select>
                        ) : <strong>{s.holders[0]?.name}</strong>}
                      </div>
                    ))}
              </div>
            )}

            {(erreur || (manque && type)) && <div role="alert" style={{ fontSize: 13, color: erreur ? 'var(--danger)' : 'var(--fg-muted)' }}>{erreur || manque}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={onClose} disabled={envoi} style={{ ...champ, width: 'auto', cursor: 'pointer', background: 'var(--surface)' }}>{t('Annuler')}</button>
              <button type="button" onClick={envoyer} disabled={!pret || envoi}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: pret ? 'var(--brand)' : 'var(--surface-3, var(--border))', color: pret ? '#fff' : 'var(--fg-muted)', fontWeight: 600, fontSize: 14, cursor: pret && !envoi ? 'pointer' : 'not-allowed' }}>
                {envoi ? <Loader size={15} className="animate-spin" /> : <Send size={15} />} {t('Créer et envoyer')}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Aperçu imprimable rendu hors écran au moment de l'envoi, capturé en PDF */}
      {apercu && (
        <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: '210mm', pointerEvents: 'none' }}>
          <OrdreDeMissionApercu formData={apercu} pdfContainerRef={apercuRef} />
        </div>
      )}
    </div>
  );
}
