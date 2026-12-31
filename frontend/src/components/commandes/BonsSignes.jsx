// frontend/src/components/commandes/BonsSignes.jsx — Suivi des commandes (31/12/2026)
// Bons de commande de la GED entièrement signés, pas encore dans le suivi du
// service : à ajouter, à lier à une commande déjà saisie, ou à écarter.
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FileSignature, Loader } from 'lucide-react';
import { commandesAPI } from '../../services/api';
import { input, btn, th, td, tdNum, small, carte, fmtF, fmtDate, errMsg } from './styles';

export default function BonsSignes({ service, evenement, onFait }) {
  const [bons, setBons] = useState([]);
  const [choix, setChoix] = useState({}); // documentId → 'creer' | 'lier' | 'ignorer' | ''
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    try {
      const { data } = await commandesAPI.bonsCommande(service.id);
      setBons(data.bons);
      // On garde les choix déjà faits ; par défaut : lier si une commande y ressemble
      setChoix((avant) => Object.fromEntries(data.bons.map((b) => [b.documentId, avant[b.documentId] ?? (b.semblable ? 'lier' : 'creer')])));
    } catch { setBons([]); }
  }, [service.id]);
  useEffect(() => { charger(); }, [charger, evenement?.recu]);

  if (!bons.length) return null;
  const retenus = bons.filter((b) => choix[b.documentId]);

  const valider = async () => {
    setEnCours(true);
    try {
      const { data } = await commandesAPI.reprendreBonsCommande(service.id, retenus.map((b) => ({ documentId: b.documentId, action: choix[b.documentId], commandeId: b.semblable?.id })));
      toast.success([data.creees && `${data.creees} commande(s) ajoutée(s)`, data.liees && `${data.liees} bon(s) lié(s)`, data.ignorees && `${data.ignorees} écarté(s)`, data.passees && `${data.passees} déjà repris`].filter(Boolean).join(' · ') || 'Rien à faire.');
      onFait();
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); await charger(); }
  };

  return (
    <div style={{ ...carte, display: 'flex', flexDirection: 'column', gap: 10, borderLeft: '3px solid var(--brand)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <FileSignature size={15} style={{ color: 'var(--brand)' }} />
        <strong style={{ fontSize: 13, flex: 1, minWidth: 200 }}>
          {bons.length > 1 ? `${bons.length} bons de commande signés ne sont pas encore dans le suivi` : 'Un bon de commande signé n’est pas encore dans le suivi'}
        </strong>
        <button type="button" style={btn(false)} aria-expanded={ouvert} onClick={() => setOuvert((x) => !x)}>{ouvert ? 'Fermer' : 'Voir et ajouter'}</button>
      </div>
      {ouvert && (
        <>
          <div style={{ overflowX: 'auto', maxHeight: '50vh' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['N°', 'Date', 'Fournisseur', 'Objet', 'Montant TTC', 'Que faire ?'].map((h, i) => <th key={h} style={{ ...th, ...(i === 4 ? { textAlign: 'right' } : {}) }}>{h}</th>)}</tr></thead>
              <tbody>
                {bons.map((b) => (
                  <tr key={b.documentId}>
                    <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600 }}>{b.numero || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(b.date)}</td>
                    <td style={td}>{b.fournisseur || '—'}</td>
                    <td style={{ ...td, maxWidth: 300 }}>{b.objet || '—'}<div style={small}>{b.nbArticles} article(s)</div></td>
                    <td style={tdNum}>{b.montantTtc ? fmtF(b.montantTtc) : '—'}</td>
                    <td style={{ ...td, minWidth: 230 }}>
                      <select style={input} value={choix[b.documentId] || ''} aria-label={`Que faire du bon ${b.numero || b.title}`}
                        onChange={(e) => { const v = e.target.value; setChoix((c) => ({ ...c, [b.documentId]: v })); }}>
                        {b.semblable && <option value="lier">Lier à {b.semblable.numero} (même montant)</option>}
                        <option value="creer">Ajouter une commande</option>
                        <option value="ignorer">Écarter (ne plus proposer)</option>
                        <option value="">Décider plus tard</option>
                      </select>
                      {b.semblable && <div style={small}>{b.semblable.numero} · {b.semblable.fournisseur || 'sans fournisseur'} · {fmtDate(b.semblable.dateCommande)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <span style={{ ...small, flex: 1, minWidth: 220 }}>Les commandes ajoutées sont au statut « À commander » : pensez à le mettre à jour pour celles qui sont déjà passées ou reçues.</span>
            <button type="button" style={btn(true, enCours || !retenus.length)} disabled={enCours || !retenus.length} onClick={valider}>
              {enCours && <Loader size={14} className="animate-spin" />} Valider ({retenus.length})
            </button>
          </div>
        </>
      )}
    </div>
  );
}
