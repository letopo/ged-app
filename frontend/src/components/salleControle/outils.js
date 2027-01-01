// Petits outils communs aux scènes : formats, disposition, volumes.
export const AMBRE = '#ffc14d', ROUGE = '#ff4f6d', GRIS = '#7686a6';
export const nf = new Intl.NumberFormat('fr-FR');
export const n0 = (x) => nf.format(Math.round(x));
export const n1 = (x) => x.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const pl = (n, s, p = `${s}s`) => `${n0(n)} ${n > 1 ? p : s}`;
export const grille = (i, n, cols, dx, dz) => [((i % cols) - (cols - 1) / 2) * dx, (Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2) * dz];
export const boite = (x, y, z, sx, sy, sz, col, info, a = 1) => ({ k: 0, x, y, z, sx, sy, sz, col, info, a });
export const socle = (x, y, z, r, h, col, info, a = 1) => ({ k: 1, x, y, z, sx: r, sy: h, sz: r, col, info, a });
export const pion = (x, y, z, col, info, a = 1) => ({ k: 2, x, y, z, sx: 0.95, sy: 0.95, sz: 0.95, col, info, a });
/** Montant court, en FCFA : 6,4 M ou 840 000 */
export const mf = (x) => (Math.abs(x) >= 1e6 ? `${n1(x / 1e6)}\u00a0M` : n0(x));
export const somme = (liste, champ) => liste.reduce((s, x) => s + (x[champ] || 0), 0);
/** Nombre de volumes à dessiner pour n éléments, à raison de `par` éléments chacun. */
export const paquets = (n, par) => (n ? Math.max(1, Math.round(n / par)) : 0);
