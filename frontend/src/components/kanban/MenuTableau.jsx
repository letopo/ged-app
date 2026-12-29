// Panneau « Menu » du tableau : fond, étiquettes, éléments archivés, import.
import React, { useEffect, useState } from 'react';
import { Archive, Check, ChevronLeft, Image, RefreshCw, RotateCcw, Tag, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { trelloAPI } from '../../services/api';
import { FONDS, titreCarte } from '../../utils/kanban';
import { Ligne } from './Base';
import BulleEtiquettes from './BulleEtiquettes';

const TITRES = { menu: 'Menu', fond: 'Changer le fond', archives: 'Éléments archivés' };

export default function MenuTableau({ serviceType, fond, etiquettes, onRegler, onImporter, importEnCours, onChange, onFermer }) {
  const [vue, setVue] = useState('menu');
  const [archives, setArchives] = useState(null);
  const [texte, setTexte] = useState('');
  const [ancreEt, setAncreEt] = useState(null);

  const charger = () => trelloAPI.archives(serviceType).then((r) => setArchives(r.data.data)).catch(() => { toast.error('Archives indisponibles.'); setArchives({ cartes: [], listes: [] }); });
  useEffect(() => { if (vue === 'archives') { setArchives(null); charger(); } }, [vue, serviceType]);
  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [onFermer]);

  const restaurer = async (type, id) => {
    try {
      await (type === 'liste' ? trelloAPI.modifierListe : trelloAPI.updateCard)(id, { isArchived: false });
      toast.success(type === 'liste' ? 'Liste restaurée.' : 'Carte restaurée.');
      charger(); onChange();
    } catch (e) { toast.error(e.response?.data?.message || 'Restauration impossible.'); }
  };
  const trouvees = (archives?.cartes || []).filter((c) => { const x = titreCarte(c); return `${x.titre} ${x.detail}`.toLowerCase().includes(texte.trim().toLowerCase()); });

  return (
    <aside className="kb-v kb-menu" aria-label="Menu du tableau">
      <div className="kb-bulle-tete">
        {vue !== 'menu' ? <button type="button" className="kb-ico" onClick={() => setVue('menu')} aria-label="Retour"><ChevronLeft size={16} /></button> : <span style={{ width: 32 }} />}
        <span>{TITRES[vue]}</span>
        <button type="button" className="kb-ico" onClick={onFermer} aria-label="Fermer le menu"><X size={16} /></button>
      </div>
      <div className="kb-bulle-corps">
        {vue === 'menu' && <>
          <Ligne Icone={Image} onClick={() => setVue('fond')}>Changer le fond</Ligne>
          <Ligne Icone={Tag} onClick={(e) => setAncreEt(e.currentTarget)}>Étiquettes</Ligne>
          <Ligne Icone={Archive} onClick={() => setVue('archives')}>Éléments archivés</Ligne>
          {onImporter && <Ligne Icone={RefreshCw} disabled={importEnCours} onClick={onImporter}>{importEnCours ? 'Import en cours…' : 'Importer les anciennes demandes'}</Ligne>}
          <div className="kb-label" style={{ marginTop: 20 }}>Raccourcis clavier</div>
          <dl className="kb-touches">
            <dt><kbd>F</kbd></dt><dd>Filtres</dd>
            <dt><kbd>Q</kbd></dt><dd>Mes cartes</dd>
            <dt><kbd>X</kbd></dt><dd>Effacer les filtres</dd>
            <dt><kbd>Échap</kbd></dt><dd>Fermer</dd>
          </dl>
        </>}
        {vue === 'fond' && <>
          <p className="kb-vide" style={{ textAlign: 'left' }}>Le fond est le même pour tout le service.</p>
          <div className="kb-fonds">
            {Object.entries(FONDS).map(([cle, bg]) => (
              <button key={cle} type="button" aria-label={`Fond ${cle}`} aria-pressed={cle === fond} style={{ background: bg }} onClick={() => onRegler({ fond: cle })}>
                {cle === fond && <Check size={20} color="#fff" />}
              </button>
            ))}
          </div>
        </>}
        {vue === 'archives' && (!archives ? <p className="kb-vide">Chargement…</p> : <>
          {archives.listes.length > 0 && <div className="kb-label">Listes</div>}
          {archives.listes.map((l) => (
            <div key={l.id} className="kb-archive"><strong>{l.name}</strong>
              <button type="button" className="kb-btn" onClick={() => restaurer('liste', l.id)}><RotateCcw size={14} /> Restaurer</button></div>
          ))}
          <div className="kb-label">Cartes</div>
          <input className="kb-champ" placeholder="Rechercher…" aria-label="Rechercher une carte archivée" value={texte} onChange={(e) => setTexte(e.target.value)} />
          {trouvees.map((c) => {
            const x = titreCarte(c);
            return (
              <div key={c.id} className="kb-archive">
                <div><strong>{x.titre}</strong>{x.detail && <p>{x.detail}</p>}<small>{c.listName}</small></div>
                <button type="button" className="kb-btn" onClick={() => restaurer('carte', c.id)}><RotateCcw size={14} /> Restaurer</button>
              </div>
            );
          })}
          {!trouvees.length && <p className="kb-vide">Aucune carte archivée.</p>}
        </>)}
      </div>
      {ancreEt && <BulleEtiquettes ancre={ancreEt} etiquettes={etiquettes} onEnregistrer={(l) => onRegler({ etiquettes: l })} onFermer={() => setAncreEt(null)} />}
    </aside>
  );
}
