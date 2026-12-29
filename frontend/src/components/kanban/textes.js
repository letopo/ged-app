// Suivi technique : libellés courts et pièces jointes.
export const MOTIFS_COURTS = {
  piece: 'Attente pièce', achat: 'Attente achat', prestataire: 'Attente prestataire', service: 'Attente service',
  reforme: 'À réformer', fiche: 'Fiche de suivi', besoin: 'Demande de besoin', autre: 'En attente',
};
// Le chemin enregistré est celui du serveur : seul le nom du fichier sert dans l'adresse
export const urlPiece = (a) => `/api/uploads/${encodeURIComponent(String(a.filePath || '').split('/').pop())}`;
export const estImage = (a) => /^image\/(png|jpe?g|webp|gif)$/.test(a.fileType || '');
export const poids = (o) => (o < 1048576 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1048576).toFixed(1).replace('.', ',')} Mo`);

/** Phrase de l'historique d'une carte. */
export function phraseActivite(a, nomDe) {
  const d = a.actionData || {};
  const jour = (x) => new Date(x).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  switch (a.actionType) {
    case 'card_created': return 'a créé cette carte';
    case 'card_moved': return d.vers ? `a déplacé cette carte ${d.de ? `de « ${d.de} » ` : ''}vers « ${d.vers} »` : 'a déplacé cette carte';
    case 'card_archived': return d.restauree ? 'a restauré cette carte' : 'a archivé cette carte';
    case 'card_assigned': return `a ajouté ${nomDe(d.userId)} à cette carte`;
    case 'card_unassigned': return `a retiré ${nomDe(d.userId)} de cette carte`;
    case 'due_date_set': return d.date ? `a fixé l’échéance au ${jour(d.date)}` : 'a retiré l’échéance';
    case 'priority_changed': return `a changé la priorité : ${({ urgent: 'urgente', high: 'haute', medium: 'normale', low: 'basse' })[d.new] || d.new}`;
    case 'attachment_added': return `a joint ${d.fichier || 'un fichier'}`;
    case 'card_updated': return d.champ === 'title' ? `a renommé cette carte (avant : « ${d.ancien} »)` : 'a modifié la description';
    default: return 'a modifié cette carte';
  }
}
