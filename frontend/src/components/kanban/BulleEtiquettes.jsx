// Étiquettes : cocher celles de la carte, créer / renommer / recolorer celles du tableau.
import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { COULEURS } from '../../utils/kanban';
import { Bulle, Etiquette } from './Base';

/**
 * @param choisies      étiquettes de la carte (absent = gestion du tableau seulement)
 * @param onBasculer    (id) => void
 * @param onEnregistrer (liste complète) => Promise<boolean>
 */
export default function BulleEtiquettes({ ancre, etiquettes, choisies, onBasculer, onEnregistrer, onFermer }) {
  const [texte, setTexte] = useState('');
  const [edition, setEdition] = useState(null); // { id?, nom, couleur }
  const [envoi, setEnvoi] = useState(false);
  const [aSupprimer, setASupprimer] = useState(false);

  const enregistrer = async (liste, nouvelle) => {
    setEnvoi(true);
    const ok = await onEnregistrer(liste);
    setEnvoi(false);
    if (!ok) return;
    if (nouvelle && choisies) onBasculer(nouvelle);
    setEdition(null); setASupprimer(false);
  };

  if (edition) {
    const valider = (e) => {
      e.preventDefault();
      if (edition.id) return enregistrer(etiquettes.map((x) => (x.id === edition.id ? { ...edition, nom: edition.nom.trim() } : x)));
      const id = `e_${Date.now().toString(36)}`;
      return enregistrer([...etiquettes, { ...edition, id, nom: edition.nom.trim() }], id);
    };
    return (
      <Bulle ancre={ancre} titre={edition.id ? 'Modifier l’étiquette' : 'Créer une étiquette'} onFermer={onFermer} onRetour={() => { setEdition(null); setASupprimer(false); }}>
        <form onSubmit={valider}>
          <div className="kb-apercu"><Etiquette etiquette={edition} className="grande" /></div>
          <label className="kb-label" htmlFor="kb-et-nom">Nom</label>
          <input id="kb-et-nom" className="kb-champ" autoFocus maxLength={60} value={edition.nom} onChange={(e) => setEdition({ ...edition, nom: e.target.value })} />
          <div className="kb-label">Couleur</div>
          <div className="kb-couleurs">
            {Object.entries(COULEURS).map(([c, { fond, nom }]) => (
              <button key={c} type="button" title={nom} aria-label={nom} aria-pressed={edition.couleur === c} style={{ background: fond }} onClick={() => setEdition({ ...edition, couleur: c })} />
            ))}
          </div>
          <div className="kb-rang" style={{ marginTop: 12 }}>
            <button className="kb-btn plein" disabled={envoi}>{edition.id ? 'Enregistrer' : 'Créer'}</button>
            {edition.id && (aSupprimer
              ? <button type="button" className="kb-btn rouge" disabled={envoi} onClick={() => enregistrer(etiquettes.filter((x) => x.id !== edition.id))}>Oui, la retirer de toutes les cartes</button>
              : <button type="button" className="kb-btn" onClick={() => setASupprimer(true)}>Supprimer</button>)}
          </div>
        </form>
      </Bulle>
    );
  }

  const cochees = new Set((choisies || []).map((e) => e.id));
  const toutes = [...etiquettes, ...(choisies || []).filter((c) => !etiquettes.some((e) => e.id === c.id))];
  const visibles = toutes.filter((e) => (e.nom || COULEURS[e.couleur]?.nom || '').toLowerCase().includes(texte.trim().toLowerCase()));
  return (
    <Bulle ancre={ancre} titre="Étiquettes" onFermer={onFermer}>
      <input className="kb-champ" placeholder="Rechercher une étiquette…" aria-label="Rechercher une étiquette" value={texte} onChange={(e) => setTexte(e.target.value)} />
      <div style={{ display: 'grid', gap: 4, margin: '10px 0' }}>
        {visibles.map((e) => (
          <div key={e.id} className="kb-rang" style={{ flexWrap: 'nowrap' }}>
            {choisies ? (
              <label className="kb-choix" style={{ flex: 1 }}>
                <input type="checkbox" checked={cochees.has(e.id)} onChange={() => onBasculer(e.id)} /><Etiquette etiquette={e} className="grande" />
              </label>
            ) : <Etiquette etiquette={e} className="grande" />}
            {etiquettes.includes(e) && <button type="button" className="kb-ico" aria-label={`Modifier l’étiquette ${e.nom}`} onClick={() => setEdition({ ...e })}><Pencil size={14} /></button>}
          </div>
        ))}
        {!visibles.length && <p className="kb-vide">Aucune étiquette.</p>}
      </div>
      <button type="button" className="kb-btn large" onClick={() => setEdition({ nom: texte.trim(), couleur: 'green' })}>Créer une étiquette</button>
    </Bulle>
  );
}
