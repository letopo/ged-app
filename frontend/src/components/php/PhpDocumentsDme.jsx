// frontend/src/components/php/PhpDocumentsDme.jsx
// Fiche Patient PHP › « Documents signés du DME » (14/12/2026) : ordonnances et
// bulletins d'examens (signés ou non, 14/12) du DME, rangés automatiquement dans la fiche
// (copies refaites par la GED en attendant le PDF officiel du DME).
import { useCallback, useEffect, useState } from 'react';
import { Loader, FileText, RefreshCw, FlaskConical, Pill } from 'lucide-react';
import { phpPatientAPI } from '../../services/phpService';
import { showPdfPreview } from '../PdfPreviewModal';

const fmt = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const FILTRES = [['tous', 'Tous'], ['ordonnance', 'Ordonnances'], ['bulletin', 'Bulletins']];

export default function PhpDocumentsDme({ patientId, t = (s) => s }) {
  const [docs, setDocs] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [actualisation, setActualisation] = useState(false);
  const [filtre, setFiltre] = useState('tous');
  const [tout, setTout] = useState(false);

  const load = useCallback(async () => {
    try { setDocs((await phpPatientAPI.documentsDme(patientId)).data.documents || []); setErreur(null); }
    catch (err) { setErreur(err.response?.data?.message || t('Documents du DME illisibles.')); }
  }, [patientId, t]);
  useEffect(() => { setDocs(null); load(); }, [load]);

  const actualiser = async () => {
    setActualisation(true);
    try {
      const { data } = await phpPatientAPI.actualiserDocumentsDme(patientId);
      if (data.resultat?.disponible === false) setErreur(data.resultat.raison);
      else { setDocs(data.documents || []); setErreur(null); }
    } catch (err) { setErreur(err.response?.data?.message || t('DME injoignable.')); }
    finally { setActualisation(false); }
  };

  const ouvrir = (d) => showPdfPreview({
    title: d.titre,
    fileName: `${d.type === 'ordonnance' ? 'ordonnance' : 'bulletin-examens'}-${d.dmeId}.pdf`,
    load: () => phpPatientAPI.documentDmePdf(patientId, d.id).then((r) => r.data),
  });

  const liste = (docs || []).filter((d) => filtre === 'tous' || d.type === filtre);
  const visibles = tout ? liste : liste.slice(0, 8);
  const n = (type) => (docs || []).filter((d) => d.type === type).length;

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, background: 'var(--surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <FileText size={13} style={{ color: 'var(--brand)' }} />
        <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--fg-muted)', margin: 0, flex: 1 }}>
          {t('Documents du DME')}{docs?.length ? ` (${docs.length})` : ''}
        </h3>
        <button type="button" onClick={actualiser} disabled={actualisation} title={t('Récupérer les nouveaux documents du DME')}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--fg-muted)', padding: 2 }}>
          {actualisation ? <Loader size={13} className="animate-spin" /> : <RefreshCw size={13} />}
        </button>
      </div>

      {erreur && <p className="text-xs" style={{ margin: '0 0 6px', color: 'var(--warning)' }}>{erreur}</p>}
      {!docs && !erreur && <p className="text-xs" style={{ margin: 0, color: 'var(--fg-subtle)' }}>{t('Chargement…')}</p>}
      {docs && !docs.length && !erreur && (
        <p className="text-xs" style={{ margin: 0, color: 'var(--fg-muted)' }}>
          {t('Aucune ordonnance signée ni aucun bulletin d’examens dans le DME pour ce patient (la fiche DME doit être confirmée).')}
        </p>
      )}

      {docs?.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 4, marginBottom: 6, flexWrap: 'wrap' }}>
            {FILTRES.map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFiltre(k)} className="text-xs"
                style={{ padding: '2px 8px', borderRadius: 999, cursor: 'pointer', border: '1px solid var(--border)',
                  background: filtre === k ? 'var(--brand-soft)' : 'transparent', color: filtre === k ? 'var(--brand)' : 'var(--fg-muted)' }}>
                {t(l)}{k !== 'tous' ? ` ${n(k)}` : ''}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {visibles.map((d) => (
              <button key={d.id} type="button" onClick={() => ouvrir(d)}
                style={{ display: 'flex', gap: 8, alignItems: 'flex-start', textAlign: 'left', padding: '6px 8px', borderRadius: 8, cursor: 'pointer',
                  border: '1px solid var(--border)', background: 'var(--surface-2)', opacity: d.etat === 'annule' ? 0.6 : 1 }}>
                {d.type === 'ordonnance' ? <Pill size={14} style={{ color: 'var(--brand)', marginTop: 2, flex: 'none' }} />
                  : <FlaskConical size={14} style={{ color: 'var(--success)', marginTop: 2, flex: 'none' }} />}
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="text-xs font-semibold" style={{ display: 'block', color: 'var(--fg)', overflowWrap: 'anywhere' }}>{d.titre}</span>
                  <span className="text-xs" style={{ color: 'var(--fg-muted)' }}>
                    {fmt(d.dateDocument)}{d.signataire ? ` · ${d.signataire}` : ''} · {d.signeLe ? `${t('signé le')} ${fmt(d.signeLe)}` : <span style={{ color: 'var(--warning)', fontWeight: 600 }}>{t('non signé')}</span>}
                    {d.etat === 'annule' ? ` · ${t('annulé ensuite dans le DME')}` : ''}
                    {d.source === 'dme' ? ` · ${t('PDF officiel du DME')}` : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {liste.length > 8 && (
            <button type="button" onClick={() => setTout(!tout)} className="text-xs"
              style={{ marginTop: 6, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--brand)', padding: 0 }}>
              {tout ? t('Voir moins') : t('Voir les {{count}} documents', { count: liste.length })}
            </button>
          )}
          <p className="text-xs" style={{ margin: '6px 0 0', color: 'var(--fg-subtle)' }}>
            {t('Copies refaites par la GED à partir des données du DME. Un bulletin « non signé » est mis à jour quand le médecin le signe.')}
          </p>
        </>
      )}
    </div>
  );
}
