// frontend/src/components/commandes/DocumentsCommande.jsx — onglet « Documents »
// d'une commande fournisseur (étape 2, 23/12/2026) : proformas, bons de
// commande, BL, factures, pièces de caisse de la GED liés à la commande.
//  - « Lier un document de la GED » : sélecteur de la discussion (tous formats) ;
//  - « Déposer un fichier » : rangé dans la GED, visible par le service ;
//  - suggestions : documents dont le titre porte le n° de proforma, de commande,
//    de facture ou de BL, et pièces de caisse dont le n° est dans l'onglet Caisse.
// Le lien ne donne aucun droit : un document qu'on ne peut pas lire est « réservé ».
import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link2, Upload, Eye, Trash2, Loader, Lock, Sparkles, FileText } from 'lucide-react';
import { commandesAPI, documentsAPI } from '../../services/api';
import GedDocumentPicker from '../GedDocumentPicker';
import DocumentViewer from '../DocumentViewer';
import { useConfirm } from '../ConfirmModal';
import { input, btn, iconBtn, small, carte, badge, fmtDate, errMsg } from './styles';

const ROLE_PAR_CATEGORIE = { Proforma: 'Proforma', Factures: 'Facture', Facture: 'Facture', 'Bon de commande': 'Bon de commande', 'Bon de commande interne': 'Bon de commande', 'Bon de livraison': 'Bon de livraison', 'Pièce de caisse': 'Pièce de caisse' };
// Catégorie GED d'un fichier déposé depuis la fiche
const CATEGORIE_PAR_ROLE = { Proforma: 'Proforma', Facture: 'Factures', 'Bon de livraison': 'Bon de livraison', 'Bon de commande': 'Bon de commande' };
const STATUTS = { approved: 'Approuvé', pending_validation: 'En validation', rejected: 'Rejeté', draft: 'Brouillon', in_progress: 'En cours' };

export default function DocumentsCommande({ commande, documents, ecriture, roles, onMaj }) {
  const [picker, setPicker] = useState(false);
  const [enAttente, setEnAttente] = useState(null); // { doc } ou { fichier }, + role
  const [enCours, setEnCours] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [visu, setVisu] = useState(null);
  const fichierRef = useRef(null);
  const { confirm, ConfirmModalRenderer } = useConfirm();
  const rolesDepot = roles.filter((r) => r !== 'Pièce de caisse');

  const chargerSuggestions = useCallback(() => {
    commandesAPI.suggestionsDocuments(commande.id).then(({ data }) => setSuggestions(data.suggestions || [])).catch(() => setSuggestions([]));
  }, [commande.id]);
  // Recalculées quand la commande change (n° de facture, de BL, de pièce de caisse…)
  useEffect(() => { chargerSuggestions(); }, [chargerSuggestions, commande.version, documents.length]);

  const lier = async (documentId, role, depose = false) => {
    const { data } = await commandesAPI.lierDocument(commande.id, { documentId, role, depose });
    onMaj(data);
    if (data.caisseCreee) toast.success('Pièce de caisse liée : la ligne a été ajoutée dans l’onglet Caisse.');
    else toast.success('Document lié à la commande.');
  };

  const confirmer = async () => {
    setEnCours(true);
    try {
      if (enAttente.doc) await lier(enAttente.doc.id, enAttente.role);
      else {
        const f = enAttente.fichier;
        const fd = new FormData();
        fd.append('file', f, f.name);
        const ref = enAttente.role === 'Proforma' && commande.refProforma ? ` ${commande.refProforma}` : '';
        fd.append('title', `${enAttente.role} ${commande.numero}${ref}`);
        fd.append('category', CATEGORIE_PAR_ROLE[enAttente.role] || 'Autre');
        fd.append('visibility', 'service');
        const { data } = await documentsAPI.upload(fd);
        const id = data?.data?.id;
        if (!id) throw new Error('Le fichier n’a pas été enregistré dans la GED.');
        await lier(id, enAttente.role, true);
      }
      setEnAttente(null);
    } catch (e) { toast.error(errMsg(e)); } finally { setEnCours(false); }
  };

  const retirer = async (d) => {
    const ok = await confirm({ title: 'Retirer ce document de la commande ?', message: 'Le document reste dans la GED : seul le lien avec la commande est supprimé.', confirmLabel: 'Retirer' });
    if (!ok) return;
    try { onMaj((await commandesAPI.retirerDocument(commande.id, d.lienId)).data); } catch (e) { toast.error(errMsg(e)); }
  };

  const ouvrir = async (d) => {
    try { setVisu((await documentsAPI.getById(d.documentId)).data.data); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {ecriture && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={btn(false)} onClick={() => setPicker(true)}><Link2 size={14} /> Lier un document de la GED</button>
          <button type="button" style={btn(false)} onClick={() => fichierRef.current?.click()}><Upload size={14} /> Déposer un fichier</button>
          <input ref={fichierRef} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setEnAttente({ fichier: f, role: commande.refProforma && !documents.some((x) => x.role === 'Proforma') ? 'Proforma' : 'Facture' }); }} />
        </div>
      )}

      {enAttente && (
        <div style={{ ...carte, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', borderColor: 'var(--brand)' }}>
          <FileText size={16} style={{ color: 'var(--brand)' }} />
          <span style={{ flex: '1 1 220px', fontSize: 13, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <strong>{enAttente.doc ? enAttente.doc.title : enAttente.fichier.name}</strong>
            <div style={small}>{enAttente.doc ? 'Document de la GED' : 'Sera rangé dans la GED, visible par les membres du service'}</div>
          </span>
          <label style={{ ...small, display: 'flex', alignItems: 'center', gap: 6 }}>C’est
            <select style={{ ...input, width: 170 }} value={enAttente.role} onChange={(e) => setEnAttente((x) => ({ ...x, role: e.target.value }))}>
              {(enAttente.doc ? roles : rolesDepot).map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          <button type="button" style={btn(false)} onClick={() => setEnAttente(null)} disabled={enCours}>Annuler</button>
          <button type="button" style={btn(true, enCours)} onClick={confirmer} disabled={enCours}>{enCours && <Loader size={14} className="animate-spin" />} {enAttente.doc ? 'Lier' : 'Déposer et lier'}</button>
        </div>
      )}

      <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-2)', overflow: 'hidden' }}>
        {documents.length === 0 && (
          <div style={{ ...small, padding: 16, textAlign: 'center' }}>Aucun document lié. Liez la proforma, le bon de livraison, la facture ou la pièce de caisse pour tout retrouver depuis la commande.</div>
        )}
        {documents.map((d, i) => (
          <div key={d.lienId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderTop: i ? '1px solid var(--border)' : 'none' }}>
            <span style={{ ...badge('Confirmée'), flexShrink: 0, minWidth: 92, textAlign: 'center' }}>{d.role}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              {d.accessible ? (
                <>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title}</div>
                  <div style={small}>{[d.category, d.numero, STATUTS[d.status] || d.status, fmtDate(d.createdAt)].filter(Boolean).join(' · ')} · lié par {d.ajoutePar || '—'}</div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--fg-muted)' }}><Lock size={13} /> {d.supprime ? 'Document supprimé de la GED' : 'Document réservé'}</div>
                  <div style={small}>{d.supprime ? '' : `Vous n’avez pas le droit de le lire. Demandez à ${d.ajoutePar || 'la personne qui l’a lié'} de vous le transmettre.`}</div>
                </>
              )}
            </div>
            {d.accessible && <button type="button" style={iconBtn} onClick={() => ouvrir(d)} title="Ouvrir" aria-label="Ouvrir"><Eye size={14} /></button>}
            {ecriture && <button type="button" style={{ ...iconBtn, color: 'var(--danger)' }} onClick={() => retirer(d)} title="Retirer de la commande" aria-label="Retirer de la commande"><Trash2 size={14} /></button>}
          </div>
        ))}
      </div>

      {ecriture && suggestions.length > 0 && (
        <div style={{ ...carte, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} style={{ color: 'var(--brand)' }} /> Trouvés dans la GED, peut-être liés à cette commande</div>
          {suggestions.map((s) => (
            <div key={s.documentId} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</div>
                <div style={small}>{[s.category, s.numero, STATUTS[s.status] || s.status, fmtDate(s.createdAt)].filter(Boolean).join(' · ')}</div>
              </div>
              <button type="button" style={btn(false)} onClick={() => setEnAttente({ doc: { id: s.documentId, title: s.title }, role: s.role })}><Link2 size={13} /> Lier</button>
            </div>
          ))}
        </div>
      )}

      {picker && (
        <GedDocumentPicker
          pdfOnly={false}
          title="Lier un document à la commande"
          subtitle={`Commande ${commande.numero}${commande.refProforma ? ` · proforma ${commande.refProforma}` : ''}`}
          pickLabel="Choisir"
          onClose={() => setPicker(false)}
          onPick={(doc) => { setPicker(false); setEnAttente({ doc, role: ROLE_PAR_CATEGORIE[doc.category] || 'Autre' }); }}
        />
      )}
      {visu && <DocumentViewer document={visu} onClose={() => setVisu(null)} />}
      {ConfirmModalRenderer}
    </div>
  );
}
