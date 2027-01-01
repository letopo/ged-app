// frontend/src/components/chat/DtDepuisDiscussion.jsx
// Créer une demande de travaux sans quitter la Discussion (26/12/2026) : « /dt »,
// le menu du trombone ou « Créer une DT » sur un message (texte repris comme
// description). Même PDF et même circuit que la page « Nouvelle DT »
// (components/dt/circuitDT.js, creerDemandeTravaux.js). Une fois créée, la
// demande est postée en carte de suivi dans la conversation.
import { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { X, Loader, Send, Wrench } from 'lucide-react';
import { listsAPI, workflowAPI } from '../../services/api';
import chatService from '../../services/chatService';
import { useAuth } from '../../contexts/AuthContext';
import { useDocumentVisibility } from '../VisibilityChoice';
import DemandeTravaux from '../../pages/templates/DemandeTravaux';
import { construireCircuitDT, etapesChoisies, TYPES_DT, PRIORITES_DT } from '../dt/circuitDT';
import { creerDemandeTravaux, motifFinal } from '../dt/creerDemandeTravaux';
import ChoixEquipements, { choixVide, choixFait, choixPourEnvoi, lignesEquipements, useEquipementsDT } from '../dt/ChoixEquipements';

const champ = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)', fontSize: 14, boxSizing: 'border-box' };
const titre = { fontSize: 12.5, fontWeight: 600, color: 'var(--fg-muted)', marginBottom: 4 };

export default function DtDepuisDiscussion({ conversationId, description = '', onClose, onCreated }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [visibility] = useDocumentVisibility('Demande de travaux');
  const pdfRef = useRef(null);
  const [services, setServices] = useState(null);
  const [validateurs, setValidateurs] = useState([]);
  const [motifs, setMotifs] = useState([]);
  const [serviceId, setServiceId] = useState('');
  const [type, setType] = useState('');
  const [motifId, setMotifId] = useState(description.trim() ? 'autre' : '');
  const [customMotif, setCustomMotif] = useState(description.trim());
  const [priorite, setPriorite] = useState('normale');
  const [avecChef, setAvecChef] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const biomedical = type === 'Biomedical';
  const [equipement, setEquipement] = useState(choixVide());
  const { liste: equipements, actif: gmao } = useEquipementsDT(biomedical);

  useEffect(() => {
    Promise.all([listsAPI.getServicesWithMembers(), workflowAPI.getValidators()])
      .then(([s, v]) => {
        const liste = s.data.data || [];
        setServices(liste);
        setValidateurs(v.data.data || []);
        // Service par défaut : celui du demandeur
        const mien = liste.find((x) => (x.members || []).some((m) => (m.userId || m.user?.id) === user.id && m.isActive !== false));
        if (mien) setServiceId(mien.id);
      })
      .catch(() => { setServices([]); setErreur(t('Impossible de charger les services.')); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!type) return;
    listsAPI.getMotifs(type).then((r) => setMotifs(r.data.data || [])).catch(() => setMotifs([]));
  }, [type]);

  const circuit = useMemo(() => (services && serviceId && type
    ? construireCircuitDT({ services, serviceId, type, validateursFixes: validateurs, demandeurId: user.id, t })
    : null), [services, serviceId, type, validateurs, user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const selection = circuit ? [...circuit.parDefaut, ...(avecChef && circuit.chefId ? [circuit.chefId] : [])] : [];
  const etapes = circuit ? etapesChoisies(circuit.candidats, selection) : [];

  const service = services?.find((s) => s.id === serviceId);
  const motifText = motifs.find((m) => m.id === motifId)?.name || '';
  const description_travaux = motifId === 'autre' ? customMotif : motifText;
  const demandeur = `${user.firstName} ${user.lastName}`;
  const templateData = {
    date_demande: new Date().toLocaleDateString('fr-FR'),
    service: service?.name || '', demandeur, description_travaux, priorite,
    ...(type ? { [type.toLowerCase()]: true } : {}),
    equipements: biomedical ? lignesEquipements(equipement) : [],
  };
  const pret = service && type && (motifId === 'autre' ? customMotif.trim().length >= 3 : !!motifId) && etapes.length > 0
    && (!biomedical || !gmao || choixFait(equipement));

  const envoyer = async () => {
    if (!pret || envoi) return;
    setEnvoi(true);
    setErreur('');
    try {
      const motif = await motifFinal({ motifId, motifText, customMotif, type });
      const documentId = await creerDemandeTravaux({
        element: pdfRef.current,
        infos: { service: service.name, type, motif, demandeur, priorite, equipement: biomedical ? choixPourEnvoi(equipement) : null },
        etapes, visibility, origine: 'discussion',
      });
      // Carte de suivi dans la conversation (et dans le fil du document, côté serveur)
      const sent = await chatService.sendMessage(conversationId, {
        content: t('🔧 Nouvelle demande de travaux ({{type}})', { type: t(TYPES_DT[type].label) }),
        documentId, carte: 'dt',
      });
      if (!sent?.id) toast(t('La demande est créée, mais la carte n’a pas pu être postée dans la conversation.'), { icon: '⚠️' });
      toast.success(t('Demande de travaux créée et envoyée en validation.'));
      onCreated?.(documentId);
      onClose();
    } catch (err) {
      setErreur(err.response?.data?.message || err.message || t('Une erreur est survenue lors de la soumission.'));
    } finally {
      setEnvoi(false);
    }
  };

  const nomEtape = (e) => (e.role === 'service' ? e.firstName : `${e.firstName} ${e.lastName}`.trim());
  const roleEtape = { major: 'Major', chef: 'Chef de Service', service: 'Tout le service', secuLog: 'SécuLog', directeurSoutien: 'Directeur du Soutien' };

  return (
    <div role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !envoi) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div style={{ width: 'min(560px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: 'var(--surface)', borderRadius: 14, boxShadow: 'var(--shadow-3, 0 10px 40px rgba(0,0,0,.3))', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Wrench size={18} color="var(--brand)" />
          <strong style={{ flex: 1, fontSize: 16 }}>{t('Nouvelle demande de travaux')}</strong>
          <button type="button" onClick={onClose} disabled={envoi} aria-label={t('Fermer')} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--fg-muted)', display: 'flex' }}><X size={18} /></button>
        </div>

        {!services ? <Loader className="animate-spin" style={{ margin: '20px auto' }} /> : (
          <>
            <label>
              <div style={titre}>{t('Votre service')}</div>
              <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} style={champ}>
                <option value="">{t('-- Sélectionnez un service --')}</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>

            <div>
              <div style={titre}>{t('Type de problème')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {Object.entries(TYPES_DT).map(([code, d]) => (
                  <button key={code} type="button" onClick={() => { setType(code); setMotifId(description.trim() || motifId === 'autre' ? 'autre' : ''); }}
                    style={{ padding: '8px 6px', borderRadius: 8, cursor: 'pointer', textAlign: 'center', fontSize: 13, fontWeight: 600, color: 'var(--fg)',
                      border: `2px solid ${type === code ? 'var(--brand)' : 'var(--border)'}`, background: type === code ? 'var(--brand-soft)' : 'var(--surface)' }}>
                    {t(d.label)}
                    <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--fg-muted)', marginTop: 2 }}>{t(d.aide)}</div>
                  </button>
                ))}
              </div>
            </div>

            {biomedical && gmao && (
              <div>
                <div style={titre}>{t('Quel équipement est en panne ?')}</div>
                <ChoixEquipements key={serviceId} liste={equipements} service={service?.name} value={equipement} onChange={setEquipement} />
              </div>
            )}

            {type && (
              <label>
                <div style={titre}>{t('Motif de la demande')}</div>
                <select value={motifId} onChange={(e) => setMotifId(e.target.value)} style={champ}>
                  <option value="">{t('-- Choisissez un motif --')}</option>
                  <option value="autre">✏️ {t('Autre (à préciser)')}</option>
                  {motifs.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                {motifId === 'autre' && (
                  <textarea value={customMotif} onChange={(e) => setCustomMotif(e.target.value)} rows={3}
                    placeholder={t('Décrivez précisément le problème...')} style={{ ...champ, marginTop: 6, resize: 'vertical', fontFamily: 'inherit' }} />
                )}
              </label>
            )}

            <div>
              <div style={titre}>{t('Priorité')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {PRIORITES_DT.map(([code, icone, label, aide, couleur]) => (
                  <button key={code} type="button" onClick={() => setPriorite(code)} title={t(aide)}
                    style={{ padding: '8px 6px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700,
                      border: `2px solid ${priorite === code ? couleur : 'var(--border)'}`, background: 'var(--surface)', color: priorite === code ? couleur : 'var(--fg)' }}>
                    {icone} {t(label)}
                  </button>
                ))}
              </div>
            </div>

            {circuit && (
              <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={titre}>{t('Circuit de validation')}</div>
                {etapes.map((e, i) => (
                  <div key={`${e.id}-${e.role}`} style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                    <span style={{ fontWeight: 700, color: 'var(--brand)' }}>{i + 1}.</span>
                    <span><strong>{nomEtape(e)}</strong> <span style={{ color: 'var(--fg-muted)' }}>· {t(roleEtape[e.role] || 'Validateur')}</span></span>
                  </div>
                ))}
                {circuit.chefOptionnel && (
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                    <input type="checkbox" checked={avecChef} onChange={(e) => setAvecChef(e.target.checked)} />
                    {t('Faire aussi viser par le Chef de Service')}
                  </label>
                )}
                {circuit.majorEstDemandeur && <div style={{ color: 'var(--fg-muted)' }}>{t('Vous êtes le Major du service : votre signature de demandeur vaut visa du service.')}</div>}
                {circuit.sansVisa && <div style={{ color: 'var(--warning)' }}>{t('Ni Major ni Chef de Service pour ce service : la demande ira directement au service technique.')}</div>}
              </div>
            )}

            {erreur && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{erreur}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={onClose} disabled={envoi} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', cursor: 'pointer' }}>{t('Annuler')}</button>
              <button type="button" onClick={envoyer} disabled={!pret || envoi}
                style={{ padding: '8px 14px', borderRadius: 8, border: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600,
                  background: pret && !envoi ? 'var(--brand)' : 'var(--surface-3)', color: pret && !envoi ? '#fff' : 'var(--fg-muted)', cursor: pret && !envoi ? 'pointer' : 'default' }}>
                {envoi ? <Loader size={15} className="animate-spin" /> : <Send size={15} />} {t('Créer et envoyer')}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Formulaire officiel, hors écran : c'est lui qui devient le PDF */}
      <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, pointerEvents: 'none' }}>
        <DemandeTravaux formData={templateData} setFormData={() => {}} pdfContainerRef={pdfRef} />
      </div>
    </div>
  );
}
