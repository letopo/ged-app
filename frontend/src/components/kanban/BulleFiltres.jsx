// Filtres du tableau : mot-clé, membres, échéance, priorité, étiquettes.
import React from 'react';
import { Clock, User } from 'lucide-react';
import { SANS_FILTRE, nbFiltres, nomComplet } from '../../utils/kanban';
import { Bulle, Choix, Etiquette, Membre } from './Base';

const ECHEANCES = [['sans', 'Aucune date'], ['retard', 'En retard'], ['semaine', 'Dans les 7 prochains jours']];
export const PRIORITES = [['urgent', 'Urgente'], ['high', 'Haute'], ['medium', 'Normale'], ['low', 'Basse']];

export default function BulleFiltres({ ancre, filtre, onChange, membres, etiquettes, moi, onFermer }) {
  const bascule = (cle, v) => onChange({ ...filtre, [cle]: filtre[cle].includes(v) ? filtre[cle].filter((x) => x !== v) : [...filtre[cle], v] });
  const coche = (cle, v, contenu) => <Choix key={v} coche={filtre[cle].includes(v)} onChange={() => bascule(cle, v)}>{contenu}</Choix>;
  return (
    <Bulle ancre={ancre} titre="Filtres" largeur={340} onFermer={onFermer}>
      <label className="kb-label" htmlFor="kb-filtre">Mot-clé</label>
      <input id="kb-filtre" className="kb-champ" autoFocus placeholder="Titre, motif, demandeur, membre…" value={filtre.texte} onChange={(e) => onChange({ ...filtre, texte: e.target.value })} />
      <div className="kb-label">Membres</div>
      {coche('membres', 'aucun', <><span className="kb-membre vide"><User size={14} /></span>Sans membre</>)}
      {moi && coche('membres', moi.id, <><Membre user={moi} />Mes cartes</>)}
      {membres.filter((m) => m.id !== moi?.id).map((m) => coche('membres', m.id, <><Membre user={m} />{nomComplet(m)}</>))}
      <div className="kb-label">Échéance</div>
      {ECHEANCES.map(([v, l]) => coche('echeances', v, <><Clock size={16} />{l}</>))}
      <div className="kb-label">Priorité</div>
      {PRIORITES.map(([v, l]) => coche('priorites', v, l))}
      <div className="kb-label">Étiquettes</div>
      {coche('etiquettes', 'aucune', 'Sans étiquette')}
      {etiquettes.map((e) => coche('etiquettes', e.id, <Etiquette etiquette={e} className="grande" />))}
      <button type="button" className="kb-btn large" style={{ marginTop: 12 }} disabled={!nbFiltres(filtre)} onClick={() => onChange(SANS_FILTRE)}>Effacer les filtres</button>
    </Bulle>
  );
}
