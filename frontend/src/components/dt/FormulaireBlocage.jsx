// frontend/src/components/dt/FormulaireBlocage.jsx
// Mise en attente d'une demande de travaux, avec son motif (obligatoire).
// Utilisé dans « Mes tâches » et au glisser-déposer du Suivi technique.
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader } from 'lucide-react';
import toast from 'react-hot-toast';
import { workflowAPI, commandesAPI } from '../../services/api';
import { hasModule } from '../../utils/modules';

const MOTIFS_COMMANDE = ['piece', 'achat', 'prestataire'];
export const motifsBlocage = (t) => [
  ['piece', t('En attente de pièce détachée')],
  ['achat', t('En attente de devis ou d’achat')],
  ['prestataire', t('En attente d’un prestataire extérieur')],
  ['service', t('En attente du service demandeur')],
  ['reforme', t('Appareil à réformer (décision de la direction)')],
  ['autre', t('Autre (à préciser)')],
];

const champ = { width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--bg-surface, #fff)', color: 'var(--fg)', fontSize: 13, boxSizing: 'border-box' };
const bouton = { padding: '7px 14px', borderRadius: 'var(--radius-2)', fontSize: 13, cursor: 'pointer' };

/** @param {{ taskId, serviceId, user, onAnnuler, onFini }} props — onFini : après l'enregistrement */
export default function FormulaireBlocage({ taskId, serviceId, user, onAnnuler, onFini }) {
  const { t } = useTranslation();
  const [b, setB] = useState({ motif: '', precision: '', reprisePrevue: '', commandeId: '' });
  const [envoi, setEnvoi] = useState(false);
  // Commandes ouvertes du suivi du service (null = pas d'accès / pas chargé)
  const [commandes, setCommandes] = useState(null);
  const maj = (cle) => (e) => setB(x => ({ ...x, [cle]: e.target.value }));
  const avecCommande = MOTIFS_COMMANDE.includes(b.motif);

  useEffect(() => {
    if (!serviceId || !hasModule(user, 'commandes')) return undefined;
    let actif = true;
    commandesAPI.liste(serviceId)
      .then(({ data }) => actif && setCommandes((data?.commandes || []).filter(c => !['Reçue', 'Annulée'].includes(c.statut))))
      .catch(() => {});
    return () => { actif = false; };
  }, [serviceId]);

  const enregistrer = async () => {
    if (!b.motif) { toast.error(t('Choisissez le motif de la mise en attente.')); return; }
    if (b.motif === 'autre' && !b.precision.trim()) { toast.error(t('Précisez la raison.')); return; }
    setEnvoi(true);
    try {
      const commandeId = avecCommande ? (b.commandeId || null) : null;
      await workflowAPI.validateTask(taskId, {
        status: 'en_pause', validationType: 'pause',
        comment: b.precision || motifsBlocage(t).find(([c]) => c === b.motif)[1],
        blocage: { motif: b.motif, precision: b.precision || null, reprisePrevue: b.reprisePrevue || null, commandeId },
      });
      toast.success(commandeId
        ? t('Demande mise en attente de la commande : elle reprendra toute seule à sa réception.')
        : t('Demande mise en attente. Elle est dans « Bloqué » du Suivi technique.'));
      onFini();
    } catch (err) {
      toast.error(err.response?.data?.message || t('Impossible de mettre la demande en attente.'));
      setEnvoi(false);
    }
  };

  return (
    <div style={{ padding: 12, border: '1px solid rgba(245,158,11,0.45)', borderRadius: 'var(--radius-3)', background: 'rgba(245,158,11,0.05)', display: 'grid', gap: 8 }}>
      <label style={{ fontSize: 12, fontWeight: 600, color: '#92400e' }}>{t('Pourquoi la demande est-elle bloquée ?')}
        <select autoFocus style={{ ...champ, marginTop: 6, fontWeight: 400 }} value={b.motif} onChange={maj('motif')}>
          <option value="">{t('— Choisir le motif —')}</option>
          {motifsBlocage(t).map(([c, l]) => <option key={c} value={c}>{l}</option>)}
        </select>
      </label>
      <textarea style={champ} rows={2} maxLength={300} value={b.precision} onChange={maj('precision')}
        placeholder={b.motif === 'autre' ? t('Précisez la raison (obligatoire)') : t('Précision (facultatif) : référence de la pièce, prestataire…')} />
      {avecCommande && commandes && (
        <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
          {t('Commande fournisseur attendue (facultatif) : la demande reprendra toute seule quand elle sera reçue')}
          <select style={{ ...champ, marginTop: 4 }} value={b.commandeId} onChange={maj('commandeId')}>
            <option value="">{commandes.length ? t('— Aucune commande —') : t('Aucune commande en cours dans le suivi du service')}</option>
            {commandes.map(c => (
              <option key={c.id} value={c.id}>
                {[c.numero, c.fournisseur?.nom, c.lignes?.[0]?.designation, c.statut].filter(Boolean).join(' · ').slice(0, 120)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
        {t('Reprise prévue le (facultatif) : un rappel vous sera envoyé ce jour-là')}
        <input type="date" style={{ ...champ, marginTop: 4 }} value={b.reprisePrevue} min={new Date().toISOString().slice(0, 10)} onChange={maj('reprisePrevue')} />
      </label>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" style={{ ...bouton, border: '1px solid var(--border)', background: 'transparent', color: 'var(--fg)' }} onClick={onAnnuler} disabled={envoi}>{t('Annuler')}</button>
        <button type="button" style={{ ...bouton, border: 'none', background: '#d97706', color: '#fff', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={enregistrer} disabled={envoi}>
          {envoi ? <Loader size={14} className="animate-spin" /> : t('Mettre en attente')}
        </button>
      </div>
    </div>
  );
}
