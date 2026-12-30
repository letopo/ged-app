// frontend/src/components/schedules/ProgrammeMensuelEdit.jsx
// Saisie d'un programme mensuel (majors, agents des services hospitaliers, biomédical et radiologie, paramédical, laboratoire) : une ligne par personne, J / R d'un
// clic, congés avec leurs dates. Repris du mois précédent.
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../services/api';
import scheduleService from '../../services/scheduleService';
import { showPdfPreview } from '../PdfPreviewModal';
import { construireMensuelPdf } from './programmeMensuelPdf';
import { casesLigne, choixRythmes, colonnesMensuel, estCycle, joursOuvres, joursRythme, modeleDe } from './mensuelRegles';

const clone = (x) => JSON.parse(JSON.stringify(x));
const input = { width: '100%', boxSizing: 'border-box', padding: '3px 5px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--surface)', color: 'var(--fg)', fontSize: 12 };
const petit = { padding: '1px 6px', fontSize: 11, border: '1px solid var(--border)', borderRadius: 4, background: 'var(--surface-2)', color: 'var(--fg-muted)', cursor: 'pointer', lineHeight: 1.5 };
const bouton = (fond, couleur = '#fff') => ({ padding: '8px 16px', border: 'none', borderRadius: 'var(--radius-2)', background: fond, color: couleur, fontSize: 14, fontWeight: 500, cursor: 'pointer' });

export default function ProgrammeMensuelEdit({ schedule, employees = [] }) {
  const navigate = useNavigate();
  const [mensuel, setMensuel] = useState(() => clone(schedule.content.mensuel));
  const [modifie, setModifie] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const { services, sections, codes, gris, moisSeul, separations, signataires, conges, rythmes: avecCycles } = modeleDe(schedule);
  const typesConge = Object.entries(conges || { CA: 'CA', CM: 'CM' });
  const colonnes = colonnesMensuel(schedule.year, schedule.month, moisSeul).filter((c) => !c.hors);
  const avecRythme = services || avecCycles;
  const remplir = (l) => { l.jours = joursRythme(l.rythme, colonnes, schedule.scheduleType, l.depart); };
  const suite = [...codes, ''];
  const rythmes = choixRythmes(colonnes, schedule.scheduleType);
  const nouvelleLigne = (service = '') => (avecRythme
    ? { ...(services ? { service } : {}), nom: '', rythme: rythmes[0][0], jours: joursRythme(rythmes[0][0], colonnes, schedule.scheduleType), conges: [] }
    : { nom: '', jours: joursOuvres(colonnes), conges: [] });
  const maj = (fn) => { setMensuel((prev) => { const n = clone(prev); fn(n.lignes); return n; }); setModifie(true); };
  const noms = useMemo(() => [...new Set(employees.map((e) => String(e.lastName || '').trim().toUpperCase()).filter(Boolean))].sort(), [employees]);
  const datesInversees = mensuel.lignes.some((l) => l.conges.some((c) => c.du && c.au && c.au < c.du));

  const enregistrer = async () => {
    if (datesInversees) { toast.error('Un congé finit avant de commencer : corrigez ses dates.'); return null; }
    setEnCours(true);
    try {
      const r = await scheduleService.saveMensuel(schedule.id, mensuel);
      const propre = r.schedule?.content?.mensuel || mensuel;
      setMensuel(clone(propre));
      setModifie(false);
      toast.success('Programme enregistré');
      return propre;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Enregistrement impossible');
      return null;
    } finally {
      setEnCours(false);
    }
  };
  const nomFichier = `${modeleDe(schedule).fichier}-${schedule.year}-${String(schedule.month).padStart(2, '0')}.pdf`;
  const apercu = () => showPdfPreview({ title: schedule.title, fileName: nomFichier, load: async () => (await construireMensuelPdf(schedule, mensuel)).blob });
  const soumettre = async () => {
    const sansNom = services ? mensuel.lignes.filter((l) => !l.nom.trim()).length : 0;
    if (!window.confirm(`${sansNom ? `Attention : ${sansNom} ligne(s) sans nom.\n\n` : ''}Générer le PDF et soumettre le programme à la validation (${Object.values(signataires).join(' → ')}) ?`)) return;
    const propre = await enregistrer();
    if (!propre) return;
    if (!propre.lignes.some((l) => l.nom)) { toast.error('Le programme est vide : ajoutez au moins une personne.'); return; }
    setEnCours(true);
    try {
      const { blob, signatureZones } = await construireMensuelPdf(schedule, propre);
      const fd = new FormData();
      fd.append('file', blob, nomFichier);
      fd.append('title', schedule.title);
      fd.append('description', `${scheduleService.getScheduleTypeLabels()[schedule.scheduleType]} - ${scheduleService.getMonthName(schedule.month)} ${schedule.year}`);
      fd.append('category', 'Planning');
      fd.append('metadata', JSON.stringify({ scheduleId: schedule.id, scheduleType: schedule.scheduleType, month: schedule.month, year: schedule.year, signatureZones, signaturePage: 1 }));
      const res = await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      await scheduleService.submitForValidation(schedule.id);
      toast.success('Programme soumis à la validation');
      const docId = res.data?.document?.id || res.data?.data?.id;
      navigate(docId ? `/documents/${docId}` : `/schedules/${schedule.id}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Génération ou soumission impossible');
    } finally {
      setEnCours(false);
    }
  };

  const deplacer = (li) => (
    <>
      <button type="button" style={petit} aria-label="Monter" disabled={li === 0} onClick={() => maj((t) => { [t[li - 1], t[li]] = [t[li], t[li - 1]]; })}>↑</button>{' '}
      <button type="button" style={petit} aria-label="Descendre" disabled={li === mensuel.lignes.length - 1} onClick={() => maj((t) => { [t[li + 1], t[li]] = [t[li], t[li + 1]]; })}>↓</button>
    </>
  );
  const th = { fontSize: 11, padding: 3, color: 'var(--fg)', textAlign: 'center' };
  return (
    <div style={{ minHeight: '100vh', background: 'var(--surface-2)' }}>
      <datalist id="mensuel-noms">{noms.map((n) => <option key={n} value={n} />)}</datalist>
      <div style={{ position: 'sticky', top: 0, zIndex: 20, background: 'var(--surface)', borderBottom: '1px solid var(--border)', padding: '10px 16px', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <button type="button" onClick={() => navigate('/schedules')} style={{ background: 'none', border: 'none', color: 'var(--fg-muted)', cursor: 'pointer', fontSize: 14 }}>← Retour</button>
          <span style={{ fontWeight: 600, marginLeft: 8 }}>{schedule.title}</span>
          {modifie && <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--warning)' }}>Modifications non enregistrées</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={bouton('var(--surface-3)', 'var(--fg)')} onClick={apercu}>Aperçu PDF</button>
          <button type="button" style={bouton('var(--brand)')} disabled={enCours} onClick={enregistrer}>Enregistrer</button>
          <button type="button" style={bouton('var(--success)')} disabled={enCours} onClick={soumettre}>{enCours ? 'Patientez…' : 'Générer le PDF et soumettre'}</button>
        </div>
      </div>

      <div style={{ padding: 16, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          {avecRythme
            ? `Le rythme remplit la ligne ; cliquez ensuite sur un jour pour le changer (${codes.map((c) => (c === 'W' ? 'gris = week-end ou jour férié travaillé' : c)).join(', ')}, vide). ${!services ? 'Pour un cycle de jours et de nuits, indiquez son premier jour. ' : sections ? 'Chaque service forme son propre tableau : pour en ajouter un, ajoutez une ligne et écrivez son nom. ' : 'Deux lignes voisines du même service partagent sa case. '}`
            : 'J du lundi au vendredi, R le week-end : cliquez sur un jour pour le changer (J, R, vide). '}
          Un congé couvre ses jours en une seule case. Le mois suivant reprendra les noms et les congés en cours.
        </div>
        <div style={{ background: 'var(--surface)', borderRadius: 'var(--radius-3)', padding: 12, boxShadow: 'var(--shadow-1)', overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: 535 + (services ? 420 : avecRythme ? 230 : 0) + colonnes.length * 30 }}>
            <colgroup>{services && <col style={{ width: 180 }} />}<col style={{ width: 160 }} />{avecRythme && <col style={{ width: services ? 215 : 230 }} />}<col style={{ width: services ? 105 : 80 }} />{colonnes.map((c) => <col key={c.index} style={{ width: 30 }} />)}<col style={{ width: 295 }} /></colgroup>
            <thead>
              <tr>
                {services && <th style={{ ...th, textAlign: 'left' }}>Service</th>}
                <th style={{ ...th, textAlign: 'left' }}>Nom</th>
                {avecRythme && <th style={{ ...th, textAlign: 'left' }}>Rythme</th>}
                <th style={th} />
                {colonnes.map((c) => <th key={c.index} style={{ ...th, background: c.weekEnd ? 'var(--surface-3)' : undefined, color: c.jour !== c.index + 1 ? 'var(--fg-subtle)' : th.color }}>{c.lettre}<br />{c.jour}</th>)}
                <th style={{ ...th, textAlign: 'left', paddingLeft: 10 }}>Congés</th>
              </tr>
            </thead>
            <tbody>
              {mensuel.lignes.map((l, li) => (l.separation ? (
                <tr key={li} style={{ borderTop: '1px solid var(--border)' }}>
                  <td colSpan={avecRythme ? 2 : 1} style={{ padding: 6, fontSize: 12, color: 'var(--fg-subtle)' }}>— ligne vide —</td>
                  <td style={{ padding: 3, whiteSpace: 'nowrap' }}>{deplacer(li)}{' '}<button type="button" style={{ ...petit, color: 'var(--danger)' }} aria-label="Supprimer la ligne" onClick={() => maj((t) => { t.splice(li, 1); })}>✕</button></td>
                  <td colSpan={colonnes.length + 1} />
                </tr>
              ) : (
                <tr key={li} style={{ borderTop: '1px solid var(--border)' }}>
                  {services && <td style={{ padding: 3 }}><input style={input} aria-label="Service" placeholder="Service" value={l.service} onChange={(e) => maj((t) => { t[li].service = e.target.value.toUpperCase(); })} /></td>}
                  <td style={{ padding: 3 }}><input style={{ ...input, fontWeight: 600 }} list="mensuel-noms" aria-label="Nom" placeholder="Nom" value={l.nom} onChange={(e) => maj((t) => { t[li].nom = e.target.value.toUpperCase(); })} /></td>
                  {avecRythme && (
                    <td style={{ padding: 3 }}>
                      <select style={input} aria-label="Rythme" value={l.rythme} onChange={(e) => maj((t) => { t[li].rythme = e.target.value; t[li].depart = estCycle(e.target.value, schedule.scheduleType) ? t[li].depart || colonnes[0].date : undefined; remplir(t[li]); })}>
                        {rythmes.map(([v, x]) => <option key={v} value={v}>{x}</option>)}
                      </select>
                      {estCycle(l.rythme, schedule.scheduleType) && (
                        <label style={{ display: 'flex', gap: 4, alignItems: 'center', marginTop: 3, fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap' }}>
                          Premier jour du cycle
                          <input type="date" style={{ ...input, padding: '2px 1px', fontSize: 10 }} value={l.depart || ''} onChange={(e) => { const v = e.target.value; if (v) maj((t) => { t[li].depart = v; remplir(t[li]); }); }} />
                        </label>
                      )}
                    </td>
                  )}
                  <td style={{ padding: 3, whiteSpace: 'nowrap' }}>
                    {services && <><button type="button" style={petit} title="Ajouter une ligne dans ce service" aria-label="Ajouter une ligne dans ce service" onClick={() => maj((t) => { t.splice(li + 1, 0, nouvelleLigne(l.service)); })}>+</button>{' '}</>}
                    {deplacer(li)}{' '}
                    <button type="button" style={{ ...petit, color: 'var(--danger)' }} aria-label="Supprimer la ligne" onClick={() => { if (!(l.nom || l.service) || window.confirm(`Retirer « ${l.nom || l.service} » du programme ?`)) maj((t) => { t.splice(li, 1); }); }}>✕</button>
                  </td>
                  {casesLigne(l, colonnes, conges).map((c) => (
                    <td key={c.index} colSpan={c.nb} style={{ padding: 1 }}>
                      {c.conge
                        ? <div style={{ height: 26, lineHeight: '26px', textAlign: 'center', fontSize: 11, borderRadius: 3, background: 'var(--warning-soft)', color: 'var(--fg)', whiteSpace: 'nowrap', overflow: 'hidden' }}>{c.texte}</div>
                        : <button type="button" aria-label={`${l.nom || l.service}, le ${colonnes[c.index].jour} : ${c.code === 'W' ? 'travaillé (gris)' : c.code || 'vide'}`}
                          onClick={() => maj((t) => { t[li].jours[c.index] = suite[(suite.indexOf(c.code) + 1) % suite.length]; })}
                          style={{ display: 'block', width: '100%', height: 26, padding: 0, fontSize: 11, border: '1px solid var(--border)', borderRadius: 3, cursor: 'pointer', color: 'var(--fg)', background: c.code === 'W' ? '#8c8c8c' : c.code && c.code === gris ? 'var(--surface-3)' : 'var(--surface)' }}>{c.texte}</button>}
                    </td>
                  ))}
                  <td style={{ padding: '3px 3px 3px 10px' }}>
                    {l.conges.map((c, k) => (
                      <div key={k} style={{ display: 'flex', gap: 3, marginBottom: 3 }}>
                        <select style={{ ...input, width: 46, padding: '2px 1px', flex: 'none' }} aria-label="Type de congé" value={c.type} onChange={(e) => maj((t) => { t[li].conges[k].type = e.target.value; })}>{typesConge.map(([v, x]) => <option key={v} value={v} title={x}>{v}</option>)}</select>
                        {['du', 'au'].map((cle) => <input key={cle} type="date" title={cle === 'du' ? 'Du' : 'Au'} aria-label={cle === 'du' ? 'Du' : 'Au'} style={{ ...input, padding: '2px 1px', fontSize: 10, borderColor: c.du && c.au && c.au < c.du ? 'var(--danger)' : 'var(--border)' }} value={c[cle] || ''} onChange={(e) => maj((t) => { t[li].conges[k][cle] = e.target.value || null; })} />)}
                        <button type="button" style={petit} aria-label="Retirer le congé" onClick={() => maj((t) => { t[li].conges.splice(k, 1); })}>✕</button>
                      </div>
                    ))}
                    {l.conges.length < 4 && <button type="button" style={petit} onClick={() => maj((t) => { t[li].conges.push({ type: 'CA', du: null, au: null }); })}>+ Congé</button>}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
          <button type="button" style={{ ...petit, marginTop: 10, padding: '4px 10px' }} onClick={() => maj((t) => { t.push(nouvelleLigne(sections ? t[t.length - 1]?.service : '')); })}>{services ? '+ Ajouter une ligne' : '+ Ajouter une personne'}</button>
          {separations && <button type="button" style={{ ...petit, margin: '10px 0 0 8px', padding: '4px 10px' }} onClick={() => maj((t) => { t.push({ separation: true, nom: '', jours: [], conges: [] }); })}>+ Ligne vide entre deux groupes</button>}
        </div>
      </div>
    </div>
  );
}
