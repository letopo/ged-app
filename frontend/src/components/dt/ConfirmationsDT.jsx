// « Mes tâches » : travaux à confirmer (service demandeur) et travaux à
// reprendre (service technique, après une contestation). 25/12/2026.
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { CheckCircle, XCircle, Wrench, Loader } from 'lucide-react';
import { workflowAPI } from '../../services/api';
import RapportIntervention, { rapportVide, rapportPourEnvoi, libelleResultat, dureeLisible } from './RapportIntervention';
import { EquipementDeLaDemande } from './ChoixEquipements';

const carte = { border: '1px solid var(--border)', borderRadius: 'var(--radius-3)', padding: 12, background: 'var(--surface)', display: 'grid', gap: 6 };
const bouton = (fond, couleur = '#fff') => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 'var(--radius-2)', border: fond === 'transparent' ? '1px solid var(--border)' : 'none', background: fond, color: couleur, fontSize: 12, fontWeight: 600, cursor: 'pointer' });
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

function Rapport({ r, t }) {
  if (!r) return null;
  return (
    <div style={{ fontSize: 12, color: 'var(--fg-muted)', display: 'grid', gap: 2 }}>
      <span><strong style={{ color: 'var(--fg)' }}>{t(libelleResultat(r.resultat))}</strong>{r.parNom ? ` — ${r.parNom}` : ''}{r.le ? `, ${dateFr(r.le)}` : ''}</span>
      <span style={{ whiteSpace: 'pre-wrap' }}>{r.travaux}</span>
      {r.pieces && <span>{t('Pièces')} : {r.pieces}</span>}
      {r.dureeMinutes !== null && r.dureeMinutes !== undefined && <span>{t('Durée')} : {dureeLisible(r.dureeMinutes)}</span>}
    </div>
  );
}

export default function ConfirmationsDT({ onChange }) {
  const { t } = useTranslation();
  const [listes, setListes] = useState({ aConfirmer: [], aReprendre: [] });
  const [refus, setRefus] = useState(null);       // { documentId, commentaire }
  const [rapport, setRapport] = useState(null);   // { documentId, valeur }
  const [envoi, setEnvoi] = useState(null);

  const charger = () => workflowAPI.confirmationsDT()
    .then(({ data }) => setListes({ aConfirmer: data.aConfirmer || [], aReprendre: data.aReprendre || [] }))
    .catch(() => {});
  useEffect(() => { charger(); }, []);

  const fini = async () => { await charger(); onChange?.(); };

  const confirmer = async (documentId, ok, commentaire) => {
    setEnvoi(documentId);
    try {
      const { data } = await workflowAPI.confirmerTravauxDT(documentId, { ok, commentaire });
      toast.success(data?.message || t('Réponse enregistrée.'));
      setRefus(null);
      await fini();
    } catch (err) {
      toast.error(err.response?.data?.message || t('Impossible d’enregistrer la réponse.'));
    } finally { setEnvoi(null); }
  };

  const envoyerRapport = async () => {
    if (rapport.equipementEnCours) { toast.error(t('Enregistrez d’abord l’équipement choisi.')); return; }
    const r = rapportPourEnvoi(rapport.valeur, t);
    if (r.erreur) { toast.error(r.erreur); return; }
    setEnvoi(rapport.documentId);
    try {
      const { data } = await workflowAPI.nouveauRapportDT(rapport.documentId, { intervention: r.intervention });
      toast.success(data?.message || t('Rapport envoyé.'));
      setRapport(null);
      await fini();
    } catch (err) {
      toast.error(err.response?.data?.message || t('Impossible d’envoyer le rapport.'));
    } finally { setEnvoi(null); }
  };

  if (!listes.aConfirmer.length && !listes.aReprendre.length) return null;

  return (
    <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
      {listes.aConfirmer.length > 0 && (
        <section style={{ border: '1px solid rgba(22,163,74,0.35)', background: 'rgba(22,163,74,0.05)', borderRadius: 'var(--radius-3)', padding: 12 }}>
          <h3 style={{ fontSize: 14, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8, color: 'var(--fg)' }}>
            <CheckCircle size={16} style={{ color: 'var(--success)' }} />
            {t('Travaux à confirmer')} ({listes.aConfirmer.length})
          </h3>
          <p style={{ fontSize: 12, color: 'var(--fg-muted)', margin: '0 0 8px' }}>
            {t('Le service technique a terminé ces demandes. Confirmez que tout fonctionne, ou signalez que le problème persiste.')}
          </p>
          <div style={{ display: 'grid', gap: 8 }}>
            {listes.aConfirmer.map((d) => (
              <div key={d.documentId} style={carte}>
                <strong style={{ fontSize: 13 }}>{d.title}</strong>
                {d.motif && <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{t('Demande')} : {d.motif}</span>}
                <Rapport r={d.intervention} t={t} />
                {refus?.documentId === d.documentId ? (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <textarea rows={2} maxLength={1000} autoFocus value={refus.commentaire}
                      onChange={(e) => setRefus({ ...refus, commentaire: e.target.value })}
                      placeholder={t('Qu’est-ce qui ne fonctionne toujours pas ? (obligatoire)')}
                      style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13, boxSizing: 'border-box' }} />
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button style={bouton('transparent', 'var(--fg)')} onClick={() => setRefus(null)}>{t('Annuler')}</button>
                      <button style={bouton('var(--danger)')} disabled={envoi === d.documentId || !refus.commentaire.trim()}
                        onClick={() => confirmer(d.documentId, false, refus.commentaire)}>
                        {envoi === d.documentId ? <Loader size={12} className="animate-spin" /> : <XCircle size={12} />} {t('Envoyer')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button style={bouton('var(--success)')} disabled={envoi === d.documentId} onClick={() => confirmer(d.documentId, true)}>
                      {envoi === d.documentId ? <Loader size={12} className="animate-spin" /> : <CheckCircle size={12} />} {t('Oui, ça fonctionne')}
                    </button>
                    <button style={bouton('transparent', 'var(--danger)')} onClick={() => setRefus({ documentId: d.documentId, commentaire: '' })}>
                      <XCircle size={12} /> {t('Non, le problème persiste')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {listes.aReprendre.length > 0 && (
        <section style={{ border: '1px solid rgba(220,38,38,0.35)', background: 'rgba(220,38,38,0.04)', borderRadius: 'var(--radius-3)', padding: 12 }}>
          <h3 style={{ fontSize: 14, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8, color: 'var(--fg)' }}>
            <Wrench size={16} style={{ color: 'var(--danger)' }} />
            {t('Travaux à reprendre')} ({listes.aReprendre.length})
          </h3>
          <div style={{ display: 'grid', gap: 8 }}>
            {listes.aReprendre.map((d) => (
              <div key={d.documentId} style={carte}>
                <strong style={{ fontSize: 13 }}>{d.title}</strong>
                <span style={{ fontSize: 12, color: 'var(--danger)' }}>
                  ❌ {d.confirmation?.parNom}{d.confirmation?.le ? ` (${dateFr(d.confirmation.le)})` : ''} : « {d.confirmation?.commentaire} »
                </span>
                <Rapport r={d.intervention} t={t} />
                {rapport?.documentId === d.documentId ? (
                  <>
                    {d.type === 'Biomedical' && (
                      <EquipementDeLaDemande documentId={d.documentId} metadata={d}
                        onEdition={(enCours) => setRapport((r) => (r ? { ...r, equipementEnCours: enCours } : r))}
                        onChange={(e) => setListes((l) => ({ ...l, aReprendre: l.aReprendre.map((x) => (x.documentId === d.documentId ? { ...x, ...{ equipements: null, equipementHorsListe: null }, ...e } : x)) }))} />
                    )}
                    <RapportIntervention equipementConnu={!!d.equipements?.length} value={rapport.valeur} onChange={(valeur) => setRapport({ ...rapport, valeur })} titre={t('Nouveau rapport d’intervention')} />
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button style={bouton('transparent', 'var(--fg)')} onClick={() => setRapport(null)}>{t('Annuler')}</button>
                      <button style={bouton('var(--brand)')} disabled={envoi === d.documentId} onClick={envoyerRapport}>
                        {envoi === d.documentId ? <Loader size={12} className="animate-spin" /> : <CheckCircle size={12} />} {t('Envoyer le rapport')}
                      </button>
                    </div>
                  </>
                ) : (
                  <div>
                    <button style={bouton('var(--brand)')} onClick={() => setRapport({
                      documentId: d.documentId,
                      valeur: { ...rapportVide(), equipement: d.intervention?.equipement || '', numeroSerie: d.intervention?.numeroSerie || '' },
                    })}>
                      <Wrench size={12} /> {t('Nouveau rapport après intervention')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
