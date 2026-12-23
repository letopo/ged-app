// frontend/src/components/commandes/ComptaSage.jsx — onglet Factures d'une
// commande : ce que dit la comptabilité Sage (étape 3, 23/12/2026). Lecture
// seule de Sage ; « Reporter » recopie le paiement trouvé dans la facture du suivi.
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw, Loader, ArrowDownToLine, Landmark } from 'lucide-react';
import { commandesAPI } from '../../services/api';
import { btn, small, carte, badge, fmtF, fmtDate, fmtQuand, errMsg } from './styles';

const AIDE = {
  'Payée': 'Le règlement est lettré avec la facture dans Sage.',
  'Payée (à confirmer)': 'Un règlement du même montant a été trouvé, mais il n’est pas lettré avec la facture (ou c’est un acompte retrouvé par son libellé) : à confirmer avec la comptabilité.',
  'Paiement non retrouvé': 'La facture est en comptabilité, mais aucun règlement rattachable n’a été trouvé (il peut faire partie d’un chèque groupé non lettré).',
  'Facture non retrouvée': 'Aucune écriture du même montant (TTC ou net d’IR 5,5 %) autour de la date de la facture.',
};

export default function ComptaSage({ commande, factures, ecriture, onVerifie, onReporter }) {
  const [enCours, setEnCours] = useState(false);
  const fournisseur = commande.fournisseur;
  const verifiees = factures.filter((f) => f.sageStatut);
  const derniere = verifiees.map((f) => f.sageVerifieLe).filter(Boolean).sort().pop();

  const verifier = async () => {
    setEnCours(true);
    try {
      const { data } = await commandesAPI.verifierSageCommande(commande.id);
      onVerifie(data);
      toast.success('Comptabilité Sage vérifiée.');
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };

  if (!factures.length) return null;
  return (
    <div style={{ ...carte, marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Landmark size={15} style={{ color: 'var(--brand)' }} />
        <strong style={{ fontSize: 13, flex: 1 }}>Ce que dit la comptabilité (Sage)</strong>
        <span style={small}>
          {fournisseur?.sageCtNum ? `Compte ${fournisseur.sageCtNum}` : 'Fournisseur sans compte Sage (onglet Fournisseurs)'}
          {derniere ? ` · vérifié ${fmtQuand(derniere)}` : ''}
        </span>
        <button type="button" style={btn(false, enCours || !fournisseur?.sageCtNum)} disabled={enCours || !fournisseur?.sageCtNum} onClick={verifier}>
          {enCours ? <Loader size={13} className="animate-spin" /> : <RefreshCw size={13} />} Vérifier dans Sage
        </button>
      </div>
      {verifiees.map((f) => {
        const d = f.sageDetails || {};
        const aReporter = ecriture && ['Payée', 'Payée (à confirmer)'].includes(f.sageStatut) && d.montantPaye && (Number(f.montantPaye) || 0) + 1 < d.montantPaye;
        return (
          <div key={f.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 150 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Facture {f.numero || '—'} · {fmtF(f.montantTtc)}</div>
              <span style={badge(f.sageStatut)} title={AIDE[f.sageStatut]}>{f.sageStatut}</span>
            </div>
            <div style={{ flex: 1, minWidth: 220, fontSize: 12, lineHeight: 1.6 }}>
              {d.facture
                ? <div>Passée en compta le {fmtDate(d.facture.date)} ({d.facture.journal} {d.facture.piece}) : {fmtF(d.facture.montant)}{d.retenue ? ` — nette de la retenue IR (${fmtF(d.retenue)})` : ''}</div>
                : <div style={small}>{AIDE['Facture non retrouvée']}</div>}
              {(d.paiements || []).map((p, i) => (
                <div key={i}>{d.acompte ? 'Acompte' : 'Réglée'} le {fmtDate(p.date)} : {fmtF(p.montant)} — {p.libelle} ({p.journal} {p.piece}){p.lettrage ? ` · lettre ${p.lettrage}` : ''}</div>
              ))}
              {d.lettrageGroupe && <div>Soldée dans Sage (lettre {d.lettrageGroupe}, règlement groupé avec d’autres factures).</div>}
              {f.sageStatut === 'Paiement non retrouvé' && <div style={small}>{AIDE['Paiement non retrouvé']}</div>}
              {f.sageStatut === 'Payée (à confirmer)' && <div style={small}>{AIDE['Payée (à confirmer)']}</div>}
            </div>
            {aReporter && (
              <button type="button" style={btn(true)} onClick={() => onReporter(f, d)} title="Recopie montant, date, mode et référence du paiement dans la facture du suivi">
                <ArrowDownToLine size={13} /> Reporter dans le suivi
              </button>
            )}
          </div>
        );
      })}
      {!verifiees.length && <div style={small}>Pas encore vérifié. La GED cherche la facture et son règlement dans le compte du fournisseur (lecture seule de Sage).</div>}
    </div>
  );
}
