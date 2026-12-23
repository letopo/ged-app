// backend/src/utils/commandesFournisseursExport.js — Suivi des commandes
// fournisseurs, étape 4 (23/12/2026) : export Excel du suivi d'un service, sur le
// modèle du classeur de l'Informatique (mêmes onglets, mêmes titres de colonnes :
// le fichier exporté se réimporte tel quel). Colonnes calculées en plus, à droite.
import ExcelJS from 'exceljs';

const BLEU = 'FF1F3A5F';
const GRIS = 'FFF1F4F8';
const FORMAT_F = '#,##0" F";-#,##0" F"';

const d = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`) : null);

function onglet(wb, nom, titre, sousTitre, colonnes, lignes) {
  const ws = wb.addWorksheet(nom, { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.getCell('A1').value = titre;
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: BLEU } };
  ws.getCell('A2').value = sousTitre;
  ws.getCell('A2').font = { italic: true, size: 9, color: { argb: 'FF667085' } };
  const entete = ws.getRow(4);
  colonnes.forEach((c, i) => {
    const cell = entete.getCell(i + 1);
    cell.value = c.titre;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.calcule ? 'FF5B6B82' : BLEU } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    ws.getColumn(i + 1).width = c.largeur || 14;
  });
  entete.height = 30;
  lignes.forEach((l, k) => {
    const row = ws.getRow(5 + k);
    colonnes.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const v = c.v(l);
      cell.value = v === undefined ? null : v;
      if (c.type === 'date') cell.numFmt = 'dd/mm/yyyy';
      if (c.type === 'f') cell.numFmt = FORMAT_F;
      if (c.type === 'pct') cell.numFmt = '0%';
      if (c.calcule) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS } };
    });
  });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: colonnes.length } };
  return ws;
}

/**
 * @param commandes commandes JSON (versJson : lignes, receptions, factures, caisse, calc, fournisseur)
 * @param tableau   résultat de tableauDeBord
 */
export async function exporterClasseur({ service, commandes, tableau, fournisseurs, du, au, auteur }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GED HSJM';
  wb.created = new Date();
  const periode = du || au ? `du ${du ? du.split('-').reverse().join('/') : '…'} au ${au ? au.split('-').reverse().join('/') : '…'}` : 'toutes dates';
  const sous = `Service ${service.name} · exporté de la GED le ${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Douala' })}${auteur ? ` par ${auteur}` : ''} · ${periode}. Colonnes grises = calculées par la GED.`;

  const lignes = commandes.flatMap((c) => c.calc.lignes.map((l) => ({ ...l, c, recu: l.qteRecue })));
  const parLigne = Object.fromEntries(lignes.map((l) => [l.id, l]));

  onglet(wb, 'Suivi des commandes', 'SUIVI DES COMMANDES FOURNISSEURS', sous, [
    { titre: 'N° commande', v: (c) => c.numero, largeur: 15 },
    { titre: 'N° proforma', v: (c) => c.refProforma, largeur: 24 },
    { titre: 'Date commande', v: (c) => d(c.dateCommande), type: 'date', largeur: 13 },
    { titre: 'Fournisseur', v: (c) => c.fournisseur?.nom || null, largeur: 24 },
    { titre: 'Catégorie', v: (c) => c.categorie, largeur: 18 },
    { titre: 'Objet', v: (c) => c.objet, largeur: 40 },
    { titre: 'TVA %', v: (c) => Number(c.tvaPct) || 0, largeur: 8 },
    { titre: 'Mode de livraison', v: (c) => c.modeLivraison, largeur: 18 },
    { titre: 'Date prévue', v: (c) => d(c.datePrevue), type: 'date', largeur: 13 },
    { titre: 'Statut', v: (c) => c.statut, largeur: 18 },
    { titre: 'Priorité', v: (c) => c.priorite, largeur: 10 },
    { titre: 'Commentaires', v: (c) => c.commentaires, largeur: 30 },
    { titre: 'Montant HT', v: (c) => c.calc.montantHt, type: 'f', calcule: true, largeur: 14 },
    { titre: 'Montant TTC', v: (c) => c.calc.montantTtc, type: 'f', calcule: true, largeur: 14 },
    { titre: '% reçu', v: (c) => c.calc.pctRecu, type: 'pct', calcule: true, largeur: 8 },
    { titre: 'Retard livraison (j)', v: (c) => c.calc.retardLivraison || null, calcule: true, largeur: 10 },
    { titre: 'Facturé', v: (c) => c.calc.montantFacture, type: 'f', calcule: true, largeur: 14 },
    { titre: 'Payé', v: (c) => c.calc.montantPaye, type: 'f', calcule: true, largeur: 14 },
    { titre: 'Retenues', v: (c) => c.calc.retenues || null, type: 'f', calcule: true, largeur: 12 },
    { titre: 'Reste à payer', v: (c) => c.calc.resteAPayer, type: 'f', calcule: true, largeur: 14 },
    { titre: 'Paiement', v: (c) => c.calc.statutPaiement, calcule: true, largeur: 14 },
    { titre: 'Documents liés', v: (c) => c.calc.nbDocuments || null, calcule: true, largeur: 10 },
  ], commandes);

  onglet(wb, 'Lignes de commande', 'ARTICLES COMMANDÉS', sous, [
    { titre: 'Réf ligne', v: (l) => `${l.c.numero}-${l.numero}`, largeur: 18 },
    { titre: 'N° commande', v: (l) => l.c.numero, largeur: 15 },
    { titre: 'N° article', v: (l) => l.numero, largeur: 9 },
    { titre: 'Désignation', v: (l) => l.designation, largeur: 40 },
    { titre: 'Modèle', v: (l) => l.modele, largeur: 18 },
    { titre: 'Unité', v: (l) => l.unite, largeur: 8 },
    { titre: 'Qté commandée', v: (l) => Number(l.quantite) || 0, largeur: 10 },
    { titre: 'P.U. HT', v: (l) => Number(l.prixUnitaireHt) || 0, type: 'f', largeur: 13 },
    { titre: 'Commentaires', v: (l) => l.commentaires, largeur: 26 },
    { titre: 'Montant HT', v: (l) => (Number(l.quantite) || 0) * (Number(l.prixUnitaireHt) || 0), type: 'f', calcule: true, largeur: 14 },
    { titre: 'Qté reçue', v: (l) => l.recu, calcule: true, largeur: 9 },
  ], lignes);

  const receptions = commandes.flatMap((c) => c.receptions.map((r) => ({ ...r, c, ligne: r.ligneId ? parLigne[r.ligneId] : null })));
  onglet(wb, 'Réceptions', 'RÉCEPTIONS (LIVRAISONS)', sous, [
    { titre: 'N° BL', v: (r) => r.numeroBl, largeur: 18 },
    { titre: 'N° commande', v: (r) => r.c.numero, largeur: 15 },
    { titre: 'N° article', v: (r) => r.ligne?.numero ?? null, largeur: 9 },
    { titre: 'Désignation', v: (r) => r.ligne?.designation || '(toute la commande)', calcule: true, largeur: 36 },
    { titre: 'Date de réception', v: (r) => d(r.dateReception), type: 'date', largeur: 13 },
    { titre: 'Qté reçue', v: (r) => Number(r.quantite) || 0, largeur: 9 },
    { titre: 'Conformité', v: (r) => r.conformite, largeur: 18 },
    { titre: 'Réceptionné par', v: (r) => r.receptionnePar, largeur: 18 },
    { titre: 'Précisions', v: (r) => r.precisions, largeur: 30 },
  ], receptions);

  const factures = commandes.flatMap((c) => c.calc.factures.map((f) => ({ ...f, c })));
  onglet(wb, 'Factures', 'FACTURES ET PAIEMENTS', sous, [
    { titre: 'N° facture', v: (f) => f.numero, largeur: 18 },
    { titre: 'N° commande', v: (f) => f.c.numero, largeur: 15 },
    { titre: 'Date facture', v: (f) => d(f.dateFacture), type: 'date', largeur: 13 },
    { titre: 'Montant facture', v: (f) => Number(f.montantTtc) || 0, type: 'f', largeur: 14 },
    { titre: 'Date d’échéance', v: (f) => d(f.dateEcheance), type: 'date', largeur: 13 },
    { titre: 'Montant payé', v: (f) => f.montantPaye == null ? null : Number(f.montantPaye), type: 'f', largeur: 14 },
    { titre: 'Retenue', v: (f) => f.retenue == null ? null : Number(f.retenue), type: 'f', largeur: 12 },
    { titre: 'Date de paiement', v: (f) => d(f.datePaiement), type: 'date', largeur: 13 },
    { titre: 'Mode de paiement', v: (f) => f.modePaiement, largeur: 18 },
    { titre: 'Réf paiement', v: (f) => f.refPaiement, largeur: 20 },
    { titre: 'Commentaires', v: (f) => f.commentaires, largeur: 26 },
    { titre: 'Reste à payer', v: (f) => f.resteAPayer, type: 'f', calcule: true, largeur: 14 },
    { titre: 'Statut', v: (f) => f.statut, calcule: true, largeur: 16 },
    { titre: 'Comptabilité (Sage)', v: (f) => f.sageStatut, calcule: true, largeur: 22 },
  ], factures);

  const caisse = commandes.flatMap((c) => (c.calc.caisse || c.caisse).map((k) => ({ ...k, c })));
  onglet(wb, 'Caisse', 'AVANCES DE CAISSE', sous, [
    { titre: 'N° pièce de caisse', v: (k) => k.numeroPc, largeur: 16 },
    { titre: 'N° commande', v: (k) => k.c.numero, largeur: 15 },
    { titre: 'Date de remise', v: (k) => d(k.dateRemise), type: 'date', largeur: 13 },
    { titre: 'Bénéficiaire', v: (k) => k.beneficiaire, largeur: 22 },
    { titre: 'Montant avancé', v: (k) => Number(k.montantAvance) || 0, type: 'f', largeur: 14 },
    { titre: 'Montant justifié', v: (k) => k.montantJustifie == null ? null : Number(k.montantJustifie), type: 'f', largeur: 14 },
    { titre: 'Date de restitution', v: (k) => d(k.dateRestitution), type: 'date', largeur: 13 },
    { titre: 'Montant rendu', v: (k) => k.montantRendu == null ? null : Number(k.montantRendu), type: 'f', largeur: 13 },
    { titre: 'Justificatif', v: (k) => k.justificatif, largeur: 22 },
    { titre: 'Commentaires', v: (k) => k.commentaires, largeur: 26 },
    { titre: 'Solde', v: (k) => k.solde ?? null, type: 'f', calcule: true, largeur: 12 },
    { titre: 'Statut', v: (k) => k.statut ?? null, calcule: true, largeur: 16 },
  ], caisse);

  // Tableau de bord (valeurs, pas de formules : lisible partout)
  const tb = wb.addWorksheet('Tableau de bord');
  tb.getColumn(1).width = 36; tb.getColumn(2).width = 18; tb.getColumn(3).width = 18;
  tb.getCell('A1').value = 'TABLEAU DE BORD'; tb.getCell('A1').font = { bold: true, size: 14, color: { argb: BLEU } };
  tb.getCell('A2').value = sous; tb.getCell('A2').font = { italic: true, size: 9, color: { argb: 'FF667085' } };
  const kc = tableau.commandes; const kf = tableau.factures; const kk = tableau.caisse;
  const lignesTb = [
    ['Commandes', null], ['Nombre de commandes', kc.nb], ['Articles', kc.articles], ['Montant HT', kc.montantHt, 'f'], ['Montant TTC', kc.montantTtc, 'f'],
    ['Montant moyen TTC', kc.moyenneTtc, 'f'], ['Reçues entièrement', kc.recues], ['Partiellement reçues', kc.partielles], ['Non reçues', kc.nonRecues],
    ['Taux de réception', kc.tauxReception, 'pct'], ['Livraisons en retard', kc.enRetard],
    [null, null], ['Factures et paiements', null], ['Factures', kf.nb], ['Facturé', kf.montantFacture, 'f'], ['Payé', kf.montantPaye, 'f'],
    ['Retenues à la source', kf.retenues, 'f'], ['Reste à payer', kf.resteAPayer, 'f'], ['Taux de règlement', kf.tauxReglement, 'pct'],
    ['Factures en retard', kf.enRetard], ['Commandes non facturées', kf.nonFacturees],
    [null, null], ['Caisse', null], ['Pièces de caisse', kk.nb], ['Total avancé', kk.avance, 'f'], ['Total justifié', kk.justifie, 'f'],
    ['À justifier', kk.aJustifier], ['Reliquats à rendre', kk.reliquats, 'f'],
  ];
  lignesTb.forEach(([l, v, t], i) => {
    const row = tb.getRow(4 + i);
    row.getCell(1).value = l; row.getCell(2).value = v ?? null;
    if (l && v == null) row.getCell(1).font = { bold: true, color: { argb: BLEU } };
    if (t === 'f') row.getCell(2).numFmt = FORMAT_F;
    if (t === 'pct') row.getCell(2).numFmt = '0%';
  });
  let r = 4 + lignesTb.length + 1;
  tb.getRow(r).getCell(1).value = 'Par fournisseur'; tb.getRow(r).getCell(1).font = { bold: true, color: { argb: BLEU } }; r += 1;
  ['Fournisseur', 'Commandes', 'Montant TTC', 'Payé', 'Reste'].forEach((h, i) => { const c = tb.getRow(r).getCell(i + 1); c.value = h; c.font = { bold: true }; });
  for (const f of tableau.parFournisseur) {
    r += 1;
    const row = tb.getRow(r);
    row.getCell(1).value = f.fournisseur; row.getCell(2).value = f.nb;
    [f.montant, f.paye, f.reste].forEach((v, i) => { row.getCell(3 + i).value = v; row.getCell(3 + i).numFmt = FORMAT_F; });
  }

  // Paramètres : bloc fournisseurs, lu par l'import (titre « Fournisseur » puis colonnes)
  const p = wb.addWorksheet('Paramètres');
  p.getCell('A1').value = 'MES FOURNISSEURS'; p.getCell('A1').font = { bold: true, color: { argb: BLEU } };
  ['Fournisseur', 'Contact', 'Téléphone', 'E-mail', 'Délai moyen (jours)', 'Notes', 'Compte Sage'].forEach((h, i) => {
    const c = p.getRow(2).getCell(i + 1); c.value = h; c.font = { bold: true }; p.getColumn(i + 1).width = i ? 18 : 30;
  });
  fournisseurs.forEach((f, i) => {
    const row = p.getRow(3 + i);
    [f.nom, f.contact, f.telephone, f.email, f.delaiMoyen, f.notes, f.sageCtNum].forEach((v, j) => { row.getCell(j + 1).value = v ?? null; });
  });

  return wb.xlsx.writeBuffer();
}
