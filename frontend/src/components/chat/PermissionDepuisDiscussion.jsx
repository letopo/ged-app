// frontend/src/components/chat/PermissionDepuisDiscussion.jsx
// Demande de permission sans quitter la Discussion (26/12/2026) : « /permission »
// ou le menu du trombone. Même PDF (pdf-templates/PermissionPdf.jsx) et mêmes
// règles que la page « Demande de permission » (2 jours ouvrables de délai, sauf
// administrateurs ; week-ends exclus). Comme dans « Soumettre », le demandeur
// choisit ses validateurs : le circuit de sa dernière permission est proposé.
// Une fois envoyée, la demande est postée en carte de suivi dans la conversation.
import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { pdf } from '@react-pdf/renderer';
import { X, Loader, Send, CalendarDays, Plus, Trash2, ArrowUp, ArrowDown, AlertTriangle } from 'lucide-react';
import { servicesAPI, usersAPI, documentsAPI, workflowAPI } from '../../services/api';
import chatService from '../../services/chatService';
import { useAuth } from '../../contexts/AuthContext';
import { useDocumentVisibility } from '../VisibilityChoice';
import {
  PERMISSION_TYPES, EXCEPTIONAL_REASONS, calculateBusinessDays, permissionEarliestStart, isPermissionAdmin,
} from '../../pages/templates/DemandePermission';
import { PermissionPdfDocument, PERMISSION_SIGNATURE_ZONES } from '../../pdf-templates/PermissionPdf';

export const CATEGORIE_PERMISSION = 'Demande de permission';
const champ = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--fg)', fontSize: 14, boxSizing: 'border-box' };
const titre = { fontSize: 12.5, fontWeight: 600, color: 'var(--fg-muted)', marginBottom: 4 };
const petitBouton = { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--fg-muted)', display: 'flex', padding: 4 };
const frDate = (iso) => iso.split('-').reverse().join('/');
const nomDe = (u) => `${u.firstName || ''} ${u.lastName || ''}`.trim();

export default function PermissionDepuisDiscussion({ conversationId, onClose, onCreated }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [visibility] = useDocumentVisibility(CATEGORIE_PERMISSION);
  const [services, setServices] = useState(null);
  const [utilisateurs, setUtilisateurs] = useState([]);
  const [nom, setNom] = useState(`${user.lastName || ''} ${user.firstName || ''}`.trim());
  const [service, setService] = useState('');
  const [periodes, setPeriodes] = useState([{ startDate: '', endDate: '' }]);
  const [motif, setMotif] = useState('Personnel');
  const [evenement, setEvenement] = useState('');
  const [circuit, setCircuit] = useState([]);
  const [circuitRepris, setCircuitRepris] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    servicesAPI.getAll().then((r) => setServices(r.data.data || [])).catch(() => setServices([]));
    usersAPI.getMyService().then((r) => { if (r.data?.service?.name) setService((s) => s || r.data.service.name); }).catch(() => {});
    usersAPI.getAll().then((r) => setUtilisateurs(r.data.users || [])).catch(() => setUtilisateurs([]));
    chatService.getDernierCircuit(CATEGORIE_PERMISSION)
      .then((liste) => { if (liste.length) { setCircuit(liste); setCircuitRepris(true); } })
      .catch(() => {});
  }, []);

  const admin = isPermissionAdmin(user);
  const auPlusTot = permissionEarliestStart();
  const datees = periodes.filter((p) => p.startDate && p.endDate);
  const totalJours = periodes.reduce((a, p) => a + calculateBusinessDays(p.startDate, p.endDate), 0);
  const inversee = periodes.some((p) => p.startDate && p.endDate && p.endDate < p.startDate);
  const tropTot = !admin && periodes.some((p) => p.startDate && p.startDate < auPlusTot);
  const exceptionnel = EXCEPTIONAL_REASONS.find((r) => r.value === evenement);
  const pret = nom.trim() && service && datees.length > 0 && !inversee && !tropTot
    && (motif !== 'Exceptionnel' || !!evenement) && circuit.length > 0;

  const suggestions = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (q.length < 2) return [];
    return utilisateurs
      .filter((u) => u.id !== user.id && u.isActive !== false && !circuit.some((c) => c.id === u.id))
      .filter((u) => `${nomDe(u)} ${u.username || ''}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [recherche, utilisateurs, circuit, user.id]);

  const majPeriode = (i, champNom, valeur) => setPeriodes((ps) => ps.map((p, j) => (j === i ? { ...p, [champNom]: valeur } : p)));
  const deplacer = (i, d) => setCircuit((c) => {
    const n = [...c];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    return n;
  });

  const envoyer = async () => {
    if (!pret || envoi) return;
    setEnvoi(true);
    setErreur('');
    try {
      const dates = datees.map((p) => [p.startDate, p.endDate]);
      const formData = {
        noms_prenoms: nom.trim(), service,
        periods: datees, totalDays: totalJours,
        date_debut: dates.map((d) => d[0]).sort()[0],
        date_fin: dates.map((d) => d[1]).sort().slice(-1)[0],
        motif, motif_exceptionnel: motif === 'Exceptionnel' ? evenement : '',
        objet: 'Demande de permission d\'absence',
        date_lieu: `Njombé le ${new Date().toLocaleDateString('fr-FR')}`,
        remplacant: '',
      };
      const blob = await pdf(<PermissionPdfDocument formData={formData} />).toBlob();
      const upload = new FormData();
      upload.append('file', blob, `Demande_de_permission_${Date.now()}.pdf`);
      upload.append('title', `Demande de permission - ${formData.noms_prenoms}`);
      upload.append('category', CATEGORIE_PERMISSION);
      upload.append('visibility', visibility);
      upload.append('dateDebut', formData.date_debut);
      upload.append('dateFin', formData.date_fin);
      upload.append('metadata', JSON.stringify({ ...formData, signatureZones: PERMISSION_SIGNATURE_ZONES, origine: 'discussion' }));
      const res = await documentsAPI.upload(upload);
      const documentId = res.data?.data?.id;
      if (!documentId) throw new Error(t('Le document n’a pas pu être enregistré.'));
      try {
        await workflowAPI.submitForValidation(documentId, circuit.map((c) => c.id));
      } catch (wfErr) {
        throw new Error(t('Demande enregistrée dans Documents, mais pas envoyée : {{message}}. Soumettez-la depuis Documents.', { message: wfErr.response?.data?.message || t('erreur inconnue') }));
      }
      const sent = await chatService.sendMessage(conversationId, {
        content: t('🗓️ Demande de permission ({{count}} j. ouvrable(s))', { count: totalJours }),
        documentId, carte: 'doc',
      });
      if (!sent?.id) toast(t('La demande est envoyée, mais la carte n’a pas pu être postée dans la conversation.'), { icon: '⚠️' });
      toast.success(t('Demande de permission créée et envoyée en validation.'));
      onCreated?.(documentId);
      onClose();
    } catch (err) {
      setErreur(err.response?.data?.message || err.message || t('Une erreur est survenue lors de la soumission.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !envoi) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div style={{ width: 'min(560px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: 'var(--surface)', borderRadius: 14, boxShadow: 'var(--shadow-3, 0 10px 40px rgba(0,0,0,.3))', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CalendarDays size={18} color="var(--brand)" />
          <strong style={{ flex: 1, fontSize: 16 }}>{t('Nouvelle demande de permission')}</strong>
          <button type="button" onClick={onClose} disabled={envoi} aria-label={t('Fermer')} style={petitBouton}><X size={18} /></button>
        </div>

        {!services ? <Loader className="animate-spin" style={{ margin: '20px auto', color: 'var(--brand)' }} /> : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <label>
                <div style={titre}>{t('Noms et prénom(s)')}</div>
                <input value={nom} onChange={(e) => setNom(e.target.value)} style={champ} />
              </label>
              <label>
                <div style={titre}>{t('Service')}</div>
                <select value={service} onChange={(e) => setService(e.target.value)} style={champ}>
                  <option value="">{t('-- Sélectionner --')}</option>
                  {services.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                  {service && !services.some((s) => s.name === service) && <option value={service}>{service}</option>}
                </select>
              </label>
            </div>

            <div>
              <div style={titre}>{t('Périodes')} <span style={{ fontWeight: 400 }}>({t('week-ends exclus')})</span></div>
              <div style={{ fontSize: 12, color: admin ? 'var(--warning)' : 'var(--fg-muted)', marginBottom: 6 }}>
                {admin
                  ? t('Délai de 2 jours ouvrables : en tant qu\'administrateur, vous pouvez déroger (urgence).')
                  : t('Au moins 2 jours ouvrables à l\'avance : première date possible le {{date}}.', { date: frDate(auPlusTot) })}
              </div>
              {periodes.map((p, i) => {
                const jours = calculateBusinessDays(p.startDate, p.endDate);
                const trop = !admin && p.startDate && p.startDate < auPlusTot;
                const inv = p.startDate && p.endDate && p.endDate < p.startDate;
                return (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('Du')}</span>
                    <input type="date" aria-label={t('Date de début')} value={p.startDate} min={admin ? undefined : auPlusTot}
                      onChange={(e) => majPeriode(i, 'startDate', e.target.value)} style={{ ...champ, width: 150, borderColor: trop ? 'var(--danger)' : 'var(--border)' }} />
                    <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('au')}</span>
                    <input type="date" aria-label={t('Date de fin')} value={p.endDate} min={p.startDate || (admin ? undefined : auPlusTot)}
                      onChange={(e) => majPeriode(i, 'endDate', e.target.value)} style={{ ...champ, width: 150, borderColor: inv ? 'var(--danger)' : 'var(--border)' }} />
                    <span style={{ fontSize: 12, fontWeight: 600, color: jours ? 'var(--brand)' : 'var(--fg-muted)' }}>{t('{{count}} j.', { count: jours })}</span>
                    {periodes.length > 1 && (
                      <button type="button" onClick={() => setPeriodes((ps) => ps.filter((_, j) => j !== i))} aria-label={t('Supprimer la période')} style={{ ...petitBouton, color: 'var(--danger)' }}><Trash2 size={15} /></button>
                    )}
                    {trop && <span style={{ width: '100%', fontSize: 12, color: 'var(--danger)' }}>{t('Trop tôt : au plus tôt le {{date}}.', { date: frDate(auPlusTot) })}</span>}
                    {inv && <span style={{ width: '100%', fontSize: 12, color: 'var(--danger)' }}>{t('La date de fin est avant la date de début.')}</span>}
                  </div>
                );
              })}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setPeriodes((ps) => [...ps, { startDate: '', endDate: '' }])}
                  style={{ ...petitBouton, color: 'var(--brand)', fontWeight: 600, fontSize: 13, gap: 4, padding: 0 }}>
                  <Plus size={15} /> {t('Ajouter une période')}
                </button>
                <span style={{ fontSize: 13 }}>{t('Total')} : <strong>{t('{{count}} jour(s) ouvrable(s)', { count: totalJours })}</strong></span>
              </div>
            </div>

            <label>
              <div style={titre}>{t('Type de permission')}</div>
              <select value={motif} onChange={(e) => { setMotif(e.target.value); setEvenement(''); }} style={champ}>
                {PERMISSION_TYPES.map((o) => <option key={o.value} value={o.value}>{t(o.label)} — {t(o.hint)}</option>)}
              </select>
            </label>
            {motif === 'Exceptionnel' && (
              <label>
                <div style={titre}>{t('Événement')}</div>
                <select value={evenement} onChange={(e) => setEvenement(e.target.value)} style={champ}>
                  <option value="">{t('-- Préciser l\'événement --')}</option>
                  {EXCEPTIONAL_REASONS.map((r) => <option key={r.value} value={r.value}>{t(r.value)}</option>)}
                </select>
                {exceptionnel && totalJours > exceptionnel.days && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12, color: 'var(--warning)' }}>
                    <AlertTriangle size={14} /> {t('Les périodes ({{total}} j.) dépassent la durée prévue pour cet événement ({{days}} j.).', { total: totalJours, days: exceptionnel.days })}
                  </div>
                )}
              </label>
            )}

            <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={titre}>{t('Circuit de validation')}</div>
              {circuitRepris && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{t('Repris de votre dernière demande de permission : modifiez-le si besoin.')}</div>}
              {circuit.length === 0 && <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{t('Ajoutez les personnes qui doivent valider, dans l\'ordre.')}</div>}
              {circuit.map((v, i) => (
                <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5 }}>
                  <strong style={{ width: 18 }}>{i + 1}.</strong>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomDe(v)}</span>
                  <button type="button" disabled={i === 0} onClick={() => deplacer(i, -1)} aria-label={t('Monter')} style={{ ...petitBouton, opacity: i === 0 ? 0.3 : 1 }}><ArrowUp size={14} /></button>
                  <button type="button" disabled={i === circuit.length - 1} onClick={() => deplacer(i, 1)} aria-label={t('Descendre')} style={{ ...petitBouton, opacity: i === circuit.length - 1 ? 0.3 : 1 }}><ArrowDown size={14} /></button>
                  <button type="button" onClick={() => setCircuit((c) => c.filter((x) => x.id !== v.id))} aria-label={t('Retirer')} style={{ ...petitBouton, color: 'var(--danger)' }}><X size={14} /></button>
                </div>
              ))}
              <div style={{ position: 'relative' }}>
                <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder={t('Ajouter un validateur (nom)…')} style={champ} />
                {suggestions.length > 0 && (
                  <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 2, zIndex: 5, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 4px 20px rgba(0,0,0,0.15)', overflow: 'hidden' }}>
                    {suggestions.map((u) => (
                      <button key={u.id} type="button" onClick={() => { setCircuit((c) => [...c, { id: u.id, firstName: u.firstName, lastName: u.lastName }]); setRecherche(''); }}
                        style={{ width: '100%', textAlign: 'left', padding: '8px 10px', border: 'none', background: 'transparent', color: 'var(--fg)', fontSize: 13, cursor: 'pointer' }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}>
                        {nomDe(u)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {erreur && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)' }}>{erreur}</div>}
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
    </div>
  );
}
