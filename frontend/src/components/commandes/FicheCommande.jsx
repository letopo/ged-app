// frontend/src/components/commandes/FicheCommande.jsx — fiche d'une commande
// fournisseur : en-tête, articles, réceptions, factures, avances de caisse,
// historique. Plusieurs membres du service peuvent l'ouvrir en même temps : une
// modification d'un collègue recharge la fiche (ou, si vous êtes en train de
// modifier l'en-tête, affiche un bandeau au lieu d'écraser votre saisie).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import toast from 'react-hot-toast';
import { X, Loader, Save, Trash2, PackageCheck, History, AlertTriangle, RefreshCw } from 'lucide-react';
import { commandesAPI } from '../../services/api';
import { useConfirm } from '../ConfirmModal';
import TableElements from './TableElements';
import DocumentsCommande from './DocumentsCommande';
import ComptaSage from './ComptaSage';
import { input, textarea, btn, iconBtn, label, small, carte, badge, fmt, fmtF, fmtDate, fmtQuand, pct, errMsg, todayIso } from './styles';

const ENTETE = ['numero', 'refProforma', 'dateCommande', 'fournisseurId', 'categorie', 'objet', 'tvaPct', 'modeLivraison', 'datePrevue', 'statut', 'priorite', 'commentaires'];
const versFormulaire = (c) => Object.fromEntries(ENTETE.map((k) => [k, c?.[k] ?? '']));
const ONGLETS = [
  { id: 'lignes', label: 'Articles' },
  { id: 'receptions', label: 'Réceptions' },
  { id: 'factures', label: 'Factures' },
  { id: 'caisse', label: 'Caisse' },
  { id: 'documents', label: 'Documents' },
  { id: 'historique', label: 'Historique' },
];

export default function FicheCommande({ commandeId, service, listes, fournisseurs, ecriture, prochainNumero, tvaDefaut, onClose, onChange, evenement, moi }) {
  const nouvelle = !commandeId;
  const [commande, setCommande] = useState(null);
  const [historique, setHistorique] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [form, setForm] = useState(() => versFormulaire({ numero: prochainNumero, dateCommande: todayIso(), statut: 'À commander', priorite: 'Normale', tvaPct: tvaDefaut ?? 0 }));
  const [chargement, setChargement] = useState(!nouvelle);
  const [enregistrement, setEnregistrement] = useState(false);
  const [onglet, setOnglet] = useState('lignes');
  const [changementDistant, setChangementDistant] = useState(null);
  const { confirm, ConfirmModalRenderer } = useConfirm();

  const sale = useMemo(() => {
    if (nouvelle || !commande) return false;
    const ref = versFormulaire(commande);
    return ENTETE.some((k) => String(ref[k] ?? '') !== String(form[k] ?? ''));
  }, [form, commande, nouvelle]);

  const appliquer = useCallback((c, h) => {
    setCommande(c);
    setForm(versFormulaire(c));
    if (h) setHistorique(h);
    setChangementDistant(null);
  }, []);

  // onClose est recréé à chaque rendu de la page (rechargement de la liste en
  // direct) : passer par une référence, sinon la fiche se rechargerait et
  // écraserait la saisie en cours.
  const fermerRef = useRef(onClose);
  fermerRef.current = onClose;
  const charger = useCallback(async () => {
    if (!commandeId) return;
    try {
      const { data } = await commandesAPI.detail(commandeId);
      appliquer(data.commande, data.historique);
      setDocuments(data.documents || []);
    } catch (e) {
      toast.error(errMsg(e));
      fermerRef.current?.();
    } finally {
      setChargement(false);
    }
  }, [commandeId, appliquer]);

  useEffect(() => { charger(); }, [charger]);

  // Un collègue a modifié cette commande
  useEffect(() => {
    if (!evenement || !commandeId || evenement.commandeId !== commandeId || evenement.par === moi) return;
    if (evenement.quoi === 'supprimee') { toast(`${evenement.parNom} a supprimé cette commande.`); onClose(); return; }
    if (sale) setChangementDistant(evenement);
    else { charger(); toast(`${evenement.parNom} vient de modifier cette commande.`, { icon: '🔄' }); }
  }, [evenement]); // eslint-disable-line react-hooks/exhaustive-deps

  const apresMaj = (data) => {
    appliquer(data.commande);
    commandesAPI.detail(data.commande.id).then(({ data: d }) => { setHistorique(d.historique); setDocuments(d.documents || []); }).catch(() => {});
    onChange?.();
  };
  // Version du collègue + les champs que j'avais changés : rien n'est perdu,
  // il suffit de relire et de réenregistrer.
  const fusionner = (serveur) => {
    const base = commande ? versFormulaire(commande) : {};
    const miens = ENTETE.filter((k) => String(base[k] ?? '') !== String(form[k] ?? ''));
    const suivant = versFormulaire(serveur);
    miens.forEach((k) => { suivant[k] = form[k]; });
    setCommande(serveur);
    setForm(suivant);
    setChangementDistant(null);
    commandesAPI.detail(serveur.id).then(({ data: d }) => { setHistorique(d.historique); setDocuments(d.documents || []); }).catch(() => {});
    return miens.length;
  };
  const mettreAJourEnGardant = async () => {
    try {
      const { data } = await commandesAPI.detail(commandeId);
      const n = fusionner(data.commande);
      if (n) toast('Version du collègue chargée ; vos changements sont gardés : relisez puis enregistrez.', { icon: '🔄', duration: 6000 });
    } catch (e) { toast.error(errMsg(e)); }
  };
  const conflit = (e) => {
    if (e?.response?.status === 409 && e.response.data?.commande) {
      const n = fusionner(e.response.data.commande);
      toast.error(`${e.response.data.message}${n ? ' Vos changements sont gardés dans le formulaire : relisez puis enregistrez de nouveau.' : ''}`, { duration: 8000 });
      return true;
    }
    return false;
  };

  const enregistrerEntete = async () => {
    setEnregistrement(true);
    try {
      if (nouvelle) {
        const { data } = await commandesAPI.creer(service.id, form);
        toast.success(`Commande ${data.commande.numero} créée.`);
        onChange?.(data.commande.id);
      } else {
        const { data } = await commandesAPI.modifier(commande.id, { ...form, version: commande.version });
        toast.success('Commande enregistrée.');
        apresMaj(data);
      }
    } catch (e) {
      if (!conflit(e)) toast.error(errMsg(e));
    } finally {
      setEnregistrement(false);
    }
  };

  const supprimer = async () => {
    const ok = await confirm({ title: `Supprimer la commande ${commande.numero} ?`, message: 'Ses articles, réceptions, factures et avances de caisse seront supprimés aussi.', confirmLabel: 'Supprimer' });
    if (!ok) return;
    try {
      await commandesAPI.supprimer(commande.id);
      toast.success('Commande supprimée.');
      onChange?.();
      onClose();
    } catch (e) { toast.error(errMsg(e)); }
  };

  const element = (type) => ({
    onAjouter: async (v) => {
      try { apresMaj((await commandesAPI.ajouter(commande.id, type, v)).data); return true; } catch (e) { if (!conflit(e)) toast.error(errMsg(e)); return false; }
    },
    onModifier: async (v) => {
      try { apresMaj((await commandesAPI.modifierElt(commande.id, type, v.id, v)).data); return true; } catch (e) { if (!conflit(e)) toast.error(errMsg(e)); return false; }
    },
    onSupprimer: async (v) => {
      const ok = await confirm({ title: 'Supprimer cette ligne ?', message: 'Elle sera retirée de la commande (l’historique garde la trace).', confirmLabel: 'Supprimer' });
      if (!ok) return;
      try { apresMaj((await commandesAPI.supprimerElt(commande.id, type, v.id)).data); } catch (e) { toast.error(errMsg(e)); }
    },
  });

  const calc = commande?.calc;
  const lignesCalc = calc?.lignes || [];
  const optionsArticles = lignesCalc.map((l) => ({ value: l.id, label: `${l.numero}. ${String(l.designation).slice(0, 40)}` }));
  const receptionnerReste = async (l) => {
    try {
      apresMaj((await commandesAPI.ajouter(commande.id, 'receptions', { ligneId: l.id, quantite: l.resteARecevoir, dateReception: todayIso(), conformite: 'Conforme', receptionnePar: moiNom })).data);
      toast.success(`Article ${l.numero} : ${fmt(l.resteARecevoir)} reçu(s).`);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const moiNom = useMemo(() => { try { const u = JSON.parse(localStorage.getItem('user') || '{}'); return `${u.firstName || ''} ${u.lastName || ''}`.trim(); } catch { return ''; } }, []);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const champ = (k, lib, el) => <label style={label}>{lib}{el}</label>;
  const lectureSeule = !ecriture;

  const contenu = (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9000, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,42,0.45)' }} />
      <div role="dialog" aria-label={nouvelle ? 'Nouvelle commande' : `Commande ${commande?.numero || ''}`}
        style={{ position: 'relative', width: 'min(1100px, 100%)', height: '100%', background: 'var(--bg, var(--surface))', boxShadow: '-8px 0 30px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column' }}>
        {/* Bandeau */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border)', background: 'var(--surface)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 700 }}>
              {nouvelle ? 'Nouvelle commande' : commande?.numero}
              {commande && <span style={{ ...badge(commande.statut), marginLeft: 8 }}>{commande.statut}</span>}
              {calc && <span style={{ ...badge(calc.statutPaiement), marginLeft: 6 }}>{calc.statutPaiement}</span>}
            </div>
            <div style={small}>
              {service.name}
              {commande?.fournisseur?.nom ? ` · ${commande.fournisseur.nom}` : ''}
              {commande?.updatedAt ? ` · modifiée le ${fmtQuand(commande.updatedAt)}` : ''}
            </div>
          </div>
          {!nouvelle && ecriture && <button type="button" style={{ ...iconBtn, color: 'var(--danger)' }} onClick={supprimer} title="Supprimer la commande" aria-label="Supprimer la commande"><Trash2 size={15} /></button>}
          <button type="button" style={iconBtn} onClick={onClose} title="Fermer" aria-label="Fermer"><X size={16} /></button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {chargement ? <div style={{ textAlign: 'center', padding: 40 }}><Loader className="animate-spin" /></div> : (
            <>
              {changementDistant && (
                <div style={{ ...carte, display: 'flex', alignItems: 'center', gap: 10, borderColor: 'var(--warning)', background: 'var(--warning-soft)' }}>
                  <AlertTriangle size={16} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 13 }}>{changementDistant.parNom} vient de modifier cette commande pendant que vous la modifiez.</span>
                  <button type="button" style={btn(false)} onClick={mettreAJourEnGardant} title="Charge sa version en gardant ce que vous avez tapé"><RefreshCw size={13} /> Mettre à jour (garder ma saisie)</button>
                </div>
              )}

              {/* Chiffres clés */}
              {calc && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                  {[
                    ['Montant TTC', fmtF(calc.montantTtc), `${calc.nbArticles} article(s) · HT ${fmtF(calc.montantHt)}`],
                    ['Reçu', pct(calc.pctRecu), `${fmt(calc.qteRecue)} / ${fmt(calc.qteTotale)}${calc.retardLivraison ? ` · ${calc.retardLivraison} j de retard` : ''}`],
                    ['Facturé', fmtF(calc.montantFacture), calc.ecartFacture ? `écart ${fmtF(calc.ecartFacture)} avec la commande` : 'conforme à la commande'],
                    ['Payé', fmtF(calc.montantPaye), calc.retenues ? `+ retenues ${fmtF(calc.retenues)}` : ''],
                    ['Reste à payer', fmtF(calc.resteAPayer), calc.facturesEnRetard ? `${calc.facturesEnRetard} facture(s) en retard` : ''],
                    ['Avance caisse', fmtF(calc.avanceCaisse), ''],
                  ].map(([t, v, s]) => (
                    <div key={t} style={{ ...carte, padding: 10 }}>
                      <div style={small}>{t}</div>
                      <div style={{ fontSize: 16, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
                      {s && <div style={{ ...small, color: /retard|écart/.test(s) ? 'var(--danger)' : 'var(--fg-subtle)' }}>{s}</div>}
                    </div>
                  ))}
                </div>
              )}

              {/* En-tête */}
              <div style={carte}>
                <fieldset disabled={lectureSeule} style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                  {champ('numero', 'N° commande', <input style={input} value={form.numero} onChange={(e) => set('numero', e.target.value)} />)}
                  {champ('refProforma', 'N° proforma / réf. fournisseur', <input style={input} value={form.refProforma} onChange={(e) => set('refProforma', e.target.value)} />)}
                  {champ('dateCommande', 'Date de commande', <input type="date" style={input} value={form.dateCommande} onChange={(e) => set('dateCommande', e.target.value)} />)}
                  {champ('fournisseurId', 'Fournisseur', (
                    <select style={input} value={form.fournisseurId} onChange={(e) => set('fournisseurId', e.target.value)}>
                      <option value="">—</option>
                      {fournisseurs.filter((f) => f.actif || f.id === form.fournisseurId).map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
                    </select>
                  ))}
                  {champ('categorie', 'Catégorie', (
                    <select style={input} value={form.categorie} onChange={(e) => set('categorie', e.target.value)}>
                      <option value="">—</option>{listes.categories.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  ))}
                  {champ('statut', 'Statut', (
                    <select style={input} value={form.statut} onChange={(e) => set('statut', e.target.value)}>
                      {listes.statuts.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  ))}
                  {champ('priorite', 'Priorité', (
                    <select style={input} value={form.priorite} onChange={(e) => set('priorite', e.target.value)}>
                      {listes.priorites.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  ))}
                  {champ('modeLivraison', 'Mode de livraison', (
                    <select style={input} value={form.modeLivraison} onChange={(e) => set('modeLivraison', e.target.value)}>
                      <option value="">—</option>{listes.modesLivraison.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  ))}
                  {champ('datePrevue', 'Livraison prévue le', <input type="date" style={input} value={form.datePrevue} onChange={(e) => set('datePrevue', e.target.value)} />)}
                  {champ('tvaPct', 'TVA % (0 sur une proforma hors taxe)', <input type="number" step="any" style={{ ...input, textAlign: 'right' }} value={form.tvaPct} onChange={(e) => set('tvaPct', e.target.value)} />)}
                  <label style={{ ...label, gridColumn: '1 / -1' }}>Objet de la commande
                    <input style={input} value={form.objet} onChange={(e) => set('objet', e.target.value)} />
                  </label>
                  <label style={{ ...label, gridColumn: '1 / -1' }}>Commentaires
                    <textarea style={textarea} value={form.commentaires} onChange={(e) => set('commentaires', e.target.value)} />
                  </label>
                </fieldset>
                {ecriture && (nouvelle || sale) && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                    {!nouvelle && <button type="button" style={btn(false)} onClick={() => setForm(versFormulaire(commande))}>Annuler</button>}
                    <button type="button" style={btn(true, enregistrement)} disabled={enregistrement} onClick={enregistrerEntete}>
                      {enregistrement ? <Loader size={14} className="animate-spin" /> : <Save size={14} />}
                      {nouvelle ? 'Créer la commande' : 'Enregistrer'}
                    </button>
                  </div>
                )}
                {nouvelle && <p style={{ ...small, marginTop: 8 }}>Les articles, réceptions et factures s’ajoutent une fois la commande créée.</p>}
              </div>

              {!nouvelle && commande && (
                <div>
                  <div role="tablist" style={{ display: 'flex', gap: 2, borderBottom: '1px solid var(--border)', marginBottom: 10, overflowX: 'auto' }}>
                    {ONGLETS.map((o) => {
                      const n = o.id === 'historique' ? historique.length : o.id === 'documents' ? documents.length : (commande[o.id] || []).length;
                      return (
                        <button key={o.id} type="button" role="tab" aria-selected={onglet === o.id} onClick={() => setOnglet(o.id)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '8px 12px', fontSize: 13, fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', color: onglet === o.id ? 'var(--brand)' : 'var(--fg-muted)', borderBottom: `2px solid ${onglet === o.id ? 'var(--brand)' : 'transparent'}`, marginBottom: -1 }}>
                          {o.id === 'historique' && <History size={13} />}
                          {o.label} <span style={small}>{n}</span>
                        </button>
                      );
                    })}
                  </div>

                  {onglet === 'lignes' && (
                    <TableElements
                      ecriture={ecriture} {...element('lignes')}
                      lignes={lignesCalc}
                      nouveau={{ unite: 'U', quantite: 1 }}
                      vide="Aucun article : ajoutez les articles de la proforma (une ligne par article)."
                      colonnes={[
                        { key: 'numero', label: 'N°', type: 'number', width: 60, placeholder: 'auto' },
                        { key: 'designation', label: 'Désignation', width: 220 },
                        { key: 'modele', label: 'Modèle / réf.', width: 120 },
                        { key: 'unite', label: 'Unité', type: 'select', options: listes.unites, width: 90 },
                        { key: 'quantite', label: 'Qté', type: 'number', width: 80 },
                        { key: 'prixUnitaireHt', label: 'P.U. HT', type: 'number', width: 110 },
                        { key: 'montantHt', label: 'Montant HT', nombre: true, calc: (l) => l.montantHt, calcEdition: (b) => fmt((Number(b.quantite) || 0) * (Number(b.prixUnitaireHt) || 0)) },
                        { key: 'qteRecue', label: 'Reçu', nombre: true, calc: (l) => l.qteRecue },
                        { key: 'resteARecevoir', label: 'Reste', nombre: true, calc: (l) => l.resteARecevoir },
                      ]}
                      actions={{
                        ligne: (l) => (l.resteARecevoir > 0 ? (
                          <button type="button" style={{ ...iconBtn, color: 'var(--success)' }} onClick={() => receptionnerReste(l)} title={`Réceptionner le reste (${fmt(l.resteARecevoir)})`} aria-label="Réceptionner le reste">
                            <PackageCheck size={14} />
                          </button>
                        ) : null),
                      }}
                    />
                  )}

                  {onglet === 'receptions' && (
                    <TableElements
                      ecriture={ecriture} {...element('receptions')}
                      lignes={commande.receptions}
                      nouveau={{ dateReception: todayIso(), conformite: 'Conforme', receptionnePar: moiNom }}
                      aide="Une ligne = une livraison. Choisissez l’article pour suivre les réceptions partielles article par article ; sans article, la réception porte sur toute la commande. Astuce : le bouton ✓ de l’onglet Articles réceptionne le reste d’un article en un clic."
                      vide="Aucune réception."
                      colonnes={[
                        { key: 'numeroBl', label: 'N° BL', width: 110 },
                        { key: 'ligneId', label: 'Article', type: 'select', options: optionsArticles, vide: 'Toute la commande', width: 200 },
                        { key: 'dateReception', label: 'Date', type: 'date', width: 130 },
                        { key: 'quantite', label: 'Qté reçue', type: 'number', width: 90 },
                        { key: 'conformite', label: 'Conformité', type: 'select', options: listes.conformites, width: 150 },
                        { key: 'receptionnePar', label: 'Réceptionné par', width: 130 },
                        { key: 'precisions', label: 'Précisions', width: 150 },
                      ]}
                    />
                  )}

                  {onglet === 'factures' && (
                    <>
                    <ComptaSage commande={commande} factures={calc.factures} ecriture={ecriture}
                      onVerifie={(data) => { if (data.commande) apresMaj(data); }}
                      onReporter={(f, d) => element('factures').onModifier({
                        ...f, montantPaye: d.montantPaye, datePaiement: d.datePaiement, modePaiement: d.modePaiement, refPaiement: d.refPaiement,
                        retenue: f.retenue || d.retenue || null,
                      })} />
                    <TableElements
                      ecriture={ecriture} {...element('factures')}
                      lignes={calc.factures}
                      nouveau={{ dateFacture: todayIso(), montantTtc: calc.montantTtc - calc.montantFacture > 0 ? calc.montantTtc - calc.montantFacture : '' }}
                      aide="Une ligne = une facture ou un reçu (acompte, livraison partielle…). La retenue à la source (IR 5,5 %…) n’est ni payée ni due : elle ne compte pas dans le reste à payer."
                      vide="Aucune facture."
                      colonnes={[
                        { key: 'numero', label: 'N° facture', width: 130 },
                        { key: 'dateFacture', label: 'Date', type: 'date', width: 130 },
                        { key: 'montantTtc', label: 'Montant TTC', type: 'number', width: 110 },
                        { key: 'dateEcheance', label: 'Échéance', type: 'date', width: 130 },
                        { key: 'montantPaye', label: 'Payé', type: 'number', width: 110 },
                        { key: 'retenue', label: 'Retenue', type: 'number', width: 100 },
                        { key: 'datePaiement', label: 'Payée le', type: 'date', width: 130 },
                        { key: 'modePaiement', label: 'Mode', type: 'select', options: listes.modesPaiement, width: 150 },
                        { key: 'refPaiement', label: 'Réf. paiement / n° PC', width: 140 },
                        { key: 'resteAPayer', label: 'Reste', nombre: true, calc: (f) => f.resteAPayer },
                        { key: 'statut', label: 'Statut', badge: true, calc: (f) => f.statut },
                        { key: 'sageStatut', label: 'Sage', badge: true, calc: (f) => f.sageStatut },
                      ]}
                      actions={{
                        edition: (b, setB) => (
                          <button type="button" style={{ ...iconBtn, width: 'auto', padding: '0 6px', fontSize: 11 }} title="Retenue IR 5,5 % : payé = 94,5 % du TTC"
                            onClick={() => { const ttc = Number(b.montantTtc) || 0; const r = Math.round(ttc * 0.055); setB({ ...b, retenue: r, montantPaye: ttc - r }); }}>
                            IR 5,5 %
                          </button>
                        ),
                      }}
                    />
                    </>
                  )}

                  {onglet === 'caisse' && (
                    <TableElements
                      ecriture={ecriture} {...element('caisse')}
                      lignes={calc.caisse}
                      nouveau={{ dateRemise: todayIso() }}
                      aide="L’argent est remis avant l’achat : saisissez le montant avancé, puis la dépense justifiée ; le reliquat à rendre et le solde se calculent tout seuls. Un solde négatif = complément dû au bénéficiaire."
                      vide="Aucune avance de caisse."
                      colonnes={[
                        { key: 'numeroPc', label: 'N° pièce de caisse', width: 130 },
                        { key: 'dateRemise', label: 'Remis le', type: 'date', width: 130 },
                        { key: 'beneficiaire', label: 'Bénéficiaire', width: 140 },
                        { key: 'montantAvance', label: 'Avancé', type: 'number', width: 100 },
                        { key: 'montantJustifie', label: 'Justifié', type: 'number', width: 100 },
                        { key: 'montantRendu', label: 'Rendu', type: 'number', width: 100 },
                        { key: 'dateRestitution', label: 'Rendu le', type: 'date', width: 130 },
                        { key: 'justificatif', label: 'Justificatif', width: 120 },
                        { key: 'solde', label: 'Solde', nombre: true, calc: (p) => p.solde },
                        { key: 'statut', label: 'Statut', badge: true, calc: (p) => p.statut },
                      ]}
                    />
                  )}

                  {onglet === 'documents' && (
                    <DocumentsCommande
                      commande={commande}
                      documents={documents}
                      ecriture={ecriture}
                      roles={listes.rolesDocuments || ['Proforma', 'Bon de commande', 'Bon de livraison', 'Facture', 'Pièce de caisse', 'Autre']}
                      onMaj={(data) => { if (data.documents) setDocuments(data.documents); apresMaj(data); }}
                    />
                  )}

                  {onglet === 'historique' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {historique.length === 0 && <div style={small}>Aucun changement enregistré.</div>}
                      {historique.map((h) => (
                        <div key={h.id} style={{ ...carte, padding: '8px 10px' }}>
                          <div style={{ fontSize: 13 }}><strong>{h.userName || '—'}</strong> · {h.action}</div>
                          <div style={small}>{fmtQuand(h.createdAt)}</div>
                          {(h.details?.changes || []).map((c, i) => (
                            <div key={i} style={{ ...small, marginTop: 2 }}>{c.champ} : <s>{c.avant ?? '—'}</s> → <strong style={{ color: 'var(--fg)' }}>{c.apres ?? '—'}</strong></div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {lectureSeule && <p style={small}>Consultation seulement.</p>}
              {commande?.receptions?.length > 0 && <p style={small}>Dernière réception : {fmtDate(calc.derniereReception)}</p>}
            </>
          )}
        </div>
      </div>
      {ConfirmModalRenderer}
    </div>
  );
  return ReactDOM.createPortal(contenu, document.body);
}
