// « [[doc:id|titre]] » : lien vers un document de la GED, dans les réponses
// d'Assistance (backend/src/utils/assistanceRecherches.js).
export const RE_LIEN_DOC = /(\[\[doc:[0-9a-f-]{36}\|[^\]]*\]\])/g;

export const lireLien = (morceau) => {
  const m = /^\[\[doc:([0-9a-f-]{36})\|([^\]]*)\]\]$/.exec(morceau);
  return m ? { id: m[1], titre: m[2] } : null;
};

/** Texte à copier, citer ou résumer : le titre seul. */
export const sansLiens = (texte) => String(texte || '').replace(RE_LIEN_DOC, (m) => lireLien(m)?.titre || '');
