// frontend/src/components/schedules/RotationParamedicaleEdit.jsx
// Saisie de la rotation du personnel paramédical (modèle papier) : les files
// A, B, C, D × les services, avec congés et remplaçants, puis le roulement du
// mois. Repris du mois précédent ; le rythme des équipes continue tout seul.
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../services/api';
import scheduleService from '../../services/scheduleService';
import { showPdfPreview } from '../PdfPreviewModal';
import { construireRotationPdf } from './rotationParamedicalePdf';
import { RYTHMES, joursDuRythme, estGrisee } from './rotationRegles';

const clone = (x) => JSON.parse(JSON.stringify(x));
const input = { width: '100%', boxSizing: 'border-box', padding: '3px 5px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--surface)', color: 'var(--fg)', fontSize: 12 };
const petit = { padding: '1px 6px', fontSize: 11, border: '1px solid var(--border)', borderRadius: 4, background: 'var(--surface-2)', color: 'var(--fg-muted)', cursor: 'pointer', lineHeight: 1.5 };
const bouton = (fond, couleur = '#fff') => ({ padding: '8px 16px', border: 'none', borderRadius: 'var(--radius-2)', background: fond, color: couleur, fontSize: 14, fontWeight: 500, cursor: 'pointer' });
const carte = { background: 'var(--surface)', borderRadius: 'var(--radius-3)', padding: 12, boxShadow: 'var(--shadow-1)', overflowX: 'auto' };
const SUITE = ['J', 'N', 'R', 'P', 'CA', 'CM', ''];

export default function RotationParamedicaleEdit({ schedule, employees = [] }) {
  const navigate = useNavigate();
  const [rotation, setRotation] = useState(() => clone(schedule.content.rotation));
  const [modifie, setModifie] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const jours = scheduleService.joursDuMois(schedule.year, schedule.month);
  const maj = (fn) => { setRotation((prev) => { const n = clone(prev); fn(n); return n; }); setModifie(true); };
  const noms = useMemo(() => [...new Set(employees.map((e) => String(e.lastName || '').trim().toUpperCase()).filter(Boolean))].sort(), [employees]);

  const enregistrer = async () => {
    setEnCours(true);
    try {
      const r = await scheduleService.saveRotation(schedule.id, rotation);
      const propre = r.schedule?.content?.rotation || rotation;
      setRotation(clone(propre));
      setModifie(false);
      toast.success('Planning enregistré');
      return propre;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Enregistrement impossible');
      return null;
    } finally {
      setEnCours(false);
    }
  };
  const nomFichier = `rotation-paramedical-${schedule.year}-${String(schedule.month).padStart(2, '0')}.pdf`;
  const apercu = () => showPdfPreview({ title: schedule.title, fileName: nomFichier, load: async () => construireRotationPdf(schedule, rotation).blob });
  const soumettre = async () => {
    if (!window.confirm('Générer le PDF et soumettre le planning à la validation (Directrice des soins → Directeur Général) ?')) return;
    const propre = await enregistrer();
    if (!propre) return;
    setEnCours(true);
    try {
      const { blob, signatureZones } = construireRotationPdf(schedule, propre);
      const fd = new FormData();
      fd.append('file', blob, nomFichier);
      fd.append('title', schedule.title);
      fd.append('description', `Rotation du personnel paramédical - ${scheduleService.getMonthName(schedule.month)} ${schedule.year}`);
      fd.append('category', 'Planning');
      fd.append('metadata', JSON.stringify({ scheduleId: schedule.id, scheduleType: schedule.scheduleType, month: schedule.month, year: schedule.year, signatureZones, signaturePage: 1 }));
      const res = await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      await scheduleService.submitForValidation(schedule.id);
      toast.success('Planning soumis à la validation');
      const docId = res.data?.document?.id || res.data?.data?.id;
      navigate(docId ? `/documents/${docId}` : `/schedules/${schedule.id}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Génération ou soumission impossible');
    } finally {
      setEnCours(false);
    }
  };

  // Roulement : la ligne suit son rythme, décalé d'un jour à la fois si besoin
  const appliquer = (l, rythme, decalage) => { l.rythme = rythme; l.decalage = decalage; if (rythme) l.jours = joursDuRythme(rythme, decalage, jours.length); };
  const decaler = (li, sens) => maj((r) => { const l = r.roulement[li]; appliquer(l, l.rythme, (l.decalage - sens + l.rythme.length) % l.rythme.length); });

  const majPersonne = (fi, ci, k, fn) => maj((r) => fn(r.files[fi].cases[ci][k]));
  const personne = (p, fi, ci, k) => (
    <div key={k} style={{ padding: 3, marginBottom: 4, borderRadius: 4, border: '1px solid var(--border)', background: estGrisee(p) ? 'var(--surface-3)' : undefined }}>
      <div style={{ display: 'flex', gap: 2 }}>
        <input style={{ ...input, fontWeight: 600, textTransform: 'uppercase' }} list="rotation-noms" value={p.nom} placeholder="Nom"
          onChange={(e) => majPersonne(fi, ci, k, (x) => { x.nom = e.target.value.toUpperCase(); })} />
        <button type="button" style={petit} title="Retirer" aria-label="Retirer" onClick={() => maj((r) => { r.files[fi].cases[ci].splice(k, 1); })}>✕</button>
      </div>
      <select style={{ ...input, marginTop: 2, color: p.absence ? 'var(--fg)' : 'var(--fg-muted)' }} value={p.absence?.type || ''} aria-label="Absence"
        onChange={(e) => majPersonne(fi, ci, k, (x) => {
          x.absence = e.target.value ? { du: null, au: null, ...x.absence, type: e.target.value } : null;
          if (!x.absence) x.remplacant = '';
        })}>
        <option value="">Présent(e)</option>
        <option value="CA">Congé annuel (CA)</option>
        <option value="CM">Congé maladie (CM)</option>
      </select>
      {p.absence && (
        <>
          {[['du', 'Du'], ['au', 'Au']].map(([cle, label]) => (
            <label key={cle} style={{ display: 'flex', gap: 3, alignItems: 'center', fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>
              <span style={{ width: 16 }}>{label}</span>
              <input type="date" style={{ ...input, padding: '2px 3px', fontSize: 11 }} value={p.absence[cle] || ''} onChange={(e) => majPersonne(fi, ci, k, (x) => { x.absence[cle] = e.target.value || null; })} />
            </label>
          ))}
          <div style={{ display: 'flex', gap: 2, marginTop: 2 }}>
            <input style={{ ...input, textTransform: 'uppercase' }} list="rotation-noms" value={p.remplacant} placeholder="Remplaçant" onChange={(e) => majPersonne(fi, ci, k, (x) => { x.remplacant = e.target.value.toUpperCase(); })} />
            <button type="button" style={petit} title="Pas de remplaçant : SP, case grisée" onClick={() => majPersonne(fi, ci, k, (x) => { x.remplacant = 'SP'; })}>SP</button>
          </div>
        </>
      )}
    </div>
  );

  const deplacerColonne = (i, j) => maj((r) => {
    const permuter = (t) => { [t[i], t[j]] = [t[j], t[i]]; };
    permuter(r.colonnes); r.files.forEach((f) => permuter(f.cases));
  });
  const th = { fontSize: 11, padding: 3, verticalAlign: 'top', color: 'var(--fg)' };
  return (
    <div style={{ minHeight: '100vh', background: 'var(--surface-2)' }}>
      <datalist id="rotation-noms">{noms.map((n) => <option key={n} value={n} />)}</datalist>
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

      <div style={{ padding: 16, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Chaque nouveau mois reprend le précédent : corrigez ce qui change. Les congés terminés disparaissent et le roulement continue.
        </div>

        <div style={carte}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Files et services</div>
          <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: 80 + rotation.colonnes.length * 164 }}>
            <colgroup><col style={{ width: 80 }} />{rotation.colonnes.map((_, i) => <col key={i} style={{ width: 164 }} />)}</colgroup>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: 'left' }}>File</th>
                {rotation.colonnes.map((c, i) => (
                  <th key={i} style={th}>
                    <input style={{ ...input, fontWeight: 700, textAlign: 'center' }} value={c.groupe} aria-label="Catégorie" placeholder="Catégorie" onChange={(e) => maj((r) => { r.colonnes[i].groupe = e.target.value; })} />
                    <input style={{ ...input, textAlign: 'center', marginTop: 2 }} value={c.service} aria-label="Service" placeholder="Service" onChange={(e) => maj((r) => { r.colonnes[i].service = e.target.value; })} />
                    <div style={{ display: 'flex', gap: 2, justifyContent: 'center', marginTop: 2 }}>
                      <button type="button" style={petit} disabled={i === 0} aria-label="Déplacer à gauche" onClick={() => deplacerColonne(i, i - 1)}>←</button>
                      <button type="button" style={petit} disabled={i === rotation.colonnes.length - 1} aria-label="Déplacer à droite" onClick={() => deplacerColonne(i, i + 1)}>→</button>
                      <button type="button" style={{ ...petit, color: 'var(--danger)' }} aria-label="Supprimer la colonne" onClick={() => {
                        if (window.confirm(`Supprimer la colonne « ${c.groupe} ${c.service} » et ses noms ?`)) maj((r) => { r.colonnes.splice(i, 1); r.files.forEach((f) => f.cases.splice(i, 1)); });
                      }}>✕</button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rotation.files.map((f, fi) => (
                <tr key={fi} style={{ borderTop: '2px solid var(--border)' }}>
                  <td style={{ padding: 3, verticalAlign: 'top' }}>
                    <input style={{ ...input, fontWeight: 700, textAlign: 'center' }} aria-label="File" value={f.nom} onChange={(e) => maj((r) => { r.files[fi].nom = e.target.value; })} />
                    <button type="button" style={{ ...petit, color: 'var(--danger)', marginTop: 3 }} onClick={() => { if (window.confirm(`Supprimer la file « ${f.nom} » et ses noms ?`)) maj((r) => { r.files.splice(fi, 1); }); }}>Supprimer</button>
                  </td>
                  {f.cases.map((c, ci) => (
                    <td key={ci} style={{ padding: 3, verticalAlign: 'top', borderLeft: '1px solid var(--border)' }}>
                      {c.map((p, k) => personne(p, fi, ci, k))}
                      <button type="button" style={petit} onClick={() => maj((r) => { r.files[fi].cases[ci].push({ nom: '', absence: null, remplacant: '' }); })}>+ Personne</button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button type="button" style={{ ...petit, padding: '4px 10px' }} onClick={() => maj((r) => { r.files.push({ nom: 'E', cases: r.colonnes.map(() => []) }); })}>+ Ajouter une file</button>
            <button type="button" style={{ ...petit, padding: '4px 10px' }} onClick={() => maj((r) => { r.colonnes.push({ groupe: 'NOUVEAU', service: '' }); r.files.forEach((f) => f.cases.push([])); })}>+ Ajouter une colonne</button>
          </div>
        </div>

        <div style={carte}>
          <div style={{ fontWeight: 600 }}>Roulement du mois</div>
          <div style={{ fontSize: 13, color: 'var(--fg-muted)', margin: '2px 0 8px' }}>
            Choisissez le rythme, puis décalez-le d’un jour avec ◀ ▶. Cliquez sur un jour pour le changer à la main (J, N, R, P, CA, CM, vide).
          </div>
          <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: 430 + jours.length * 32 }}>
            <colgroup><col style={{ width: 130 }} /><col style={{ width: 220 }} /><col style={{ width: 80 }} />{jours.map((j) => <col key={j.jour} style={{ width: 32 }} />)}</colgroup>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: 'left' }}>Nom</th><th style={{ ...th, textAlign: 'left' }}>Rythme</th><th style={th} />
                {jours.map((j) => <th key={j.jour} style={{ ...th, textAlign: 'center', background: j.weekEnd ? 'var(--surface-3)' : undefined }}>{j.lettre}<br />{j.jour}</th>)}
              </tr>
            </thead>
            <tbody>
              {rotation.roulement.map((l, li) => (
                <tr key={li} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: 3 }}><input style={{ ...input, fontWeight: 600 }} list="rotation-noms" value={l.nom} aria-label="Nom" onChange={(e) => maj((r) => { r.roulement[li].nom = e.target.value; })} /></td>
                  <td style={{ padding: 3 }}>
                    <select style={input} value={l.rythme} aria-label="Rythme" onChange={(e) => maj((r) => appliquer(r.roulement[li], e.target.value, 0))}>
                      {RYTHMES.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
                      {l.rythme && !RYTHMES.some((x) => x.code === l.rythme) && <option value={l.rythme}>{l.rythme}</option>}
                      <option value="">Libre (à la main)</option>
                    </select>
                  </td>
                  <td style={{ padding: 3, whiteSpace: 'nowrap' }}>
                    <button type="button" style={petit} disabled={!l.rythme} aria-label="Un jour plus tôt" title="Un jour plus tôt" onClick={() => decaler(li, -1)}>◀</button>{' '}
                    <button type="button" style={petit} disabled={!l.rythme} aria-label="Un jour plus tard" title="Un jour plus tard" onClick={() => decaler(li, 1)}>▶</button>{' '}
                    <button type="button" style={{ ...petit, color: 'var(--danger)' }} aria-label="Supprimer la ligne" onClick={() => { if (window.confirm(`Supprimer la ligne « ${l.nom} » du roulement ?`)) maj((r) => { r.roulement.splice(li, 1); }); }}>✕</button>
                  </td>
                  {jours.map((j) => {
                    const c = l.jours[j.jour - 1] || '';
                    return (
                      <td key={j.jour} style={{ padding: 1 }}>
                        <button type="button" aria-label={`${l.nom}, le ${j.jour} : ${c || 'vide'}`}
                          onClick={() => maj((r) => { r.roulement[li].jours[j.jour - 1] = SUITE[(SUITE.indexOf(c) + 1) % SUITE.length]; })}
                          style={{ width: '100%', height: 26, padding: 0, fontSize: 11, border: '1px solid var(--border)', borderRadius: 3, cursor: 'pointer', color: 'var(--fg)', fontWeight: c === 'R' ? 400 : 600, background: c === 'R' ? 'var(--surface-3)' : c === 'N' ? 'var(--brand-soft)' : 'var(--surface)' }}>{c}</button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" style={{ ...petit, marginTop: 10, padding: '4px 10px' }} onClick={() => maj((r) => { r.roulement.push({ nom: '', rythme: 'RRRNNN', decalage: 0, jours: joursDuRythme('RRRNNN', 0, jours.length) }); })}>+ Ajouter une personne au roulement</button>
        </div>
      </div>
    </div>
  );
}
