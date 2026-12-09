// frontend/src/utils/listeExcel.js
// Export Excel d'une longue liste à partir des données (et non du tableau affiché,
// comme tableToExcel.js) : rapide même pour des dizaines de milliers de lignes.
// exceljs n'est chargé qu'au moment de l'export.

const FONT = 'Calibri';
const GRIS = { argb: 'FF6B7280' };
const BORD = { style: 'thin', color: { argb: 'FFD1D5DB' } };

/** Date ISO « AAAA-MM-JJ » → Date Excel (à midi UTC : pas de décalage d'un jour). */
const versDate = (iso) => (iso ? new Date(`${iso}T12:00:00Z`) : null);

/**
 * @param {object} o
 * @param {string} o.fileName  nom du fichier, sans extension
 * @param {string} o.sheetName nom de la feuille
 * @param {string} [o.title]   titre en 1re ligne
 * @param {string[]} [o.notes] lignes de légende sous le titre
 * @param {{ header: string, get: (row) => any, type?: 'text'|'date'|'money', width?: number }[]} o.columns
 * @param {object[]} o.rows
 * @param {string} [o.moneyFormat] format Excel des montants (défaut : '#,##0')
 * @param {string} [o.totalLabel]  libellé de la ligne de total (montants additionnés)
 */
export async function exportListeExcel({ fileName, sheetName, title, notes = [], columns, rows, moneyFormat = '#,##0', totalLabel }) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GED HSJM';
  wb.created = new Date();
  const ws = wb.addWorksheet(String(sheetName || 'Liste').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const n = columns.length;

  let ligne = 1;
  if (title) {
    ws.mergeCells(ligne, 1, ligne, n);
    Object.assign(ws.getCell(ligne, 1), { value: title, font: { name: FONT, bold: true, size: 13 } });
    ligne++;
  }
  for (const note of notes) {
    ws.mergeCells(ligne, 1, ligne, n);
    Object.assign(ws.getCell(ligne, 1), { value: note, font: { name: FONT, italic: true, size: 9, color: GRIS } });
    ligne++;
  }
  if (title || notes.length) ligne++;

  const entete = ligne;
  columns.forEach((c, i) => {
    const cell = ws.getCell(entete, i + 1);
    cell.value = c.header;
    cell.font = { name: FONT, bold: true, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
    cell.border = { top: BORD, left: BORD, bottom: BORD, right: BORD };
    cell.alignment = { horizontal: c.type === 'money' ? 'right' : 'left', vertical: 'middle', wrapText: true };
    ws.getColumn(i + 1).width = c.width || (c.type === 'money' ? 16 : c.type === 'date' ? 12 : 22);
    if (c.type === 'date') ws.getColumn(i + 1).numFmt = 'dd/mm/yyyy';
    if (c.type === 'money') ws.getColumn(i + 1).numFmt = moneyFormat;
  });

  // addRows est bien plus rapide que de remplir les cellules une à une
  ws.addRows(rows.map((r) => columns.map((c) => {
    const v = c.get(r);
    if (c.type === 'date') return versDate(v);
    if (c.type === 'money') return Number(v) || 0;
    return v ?? '';
  })));
  const derniere = entete + rows.length;

  if (totalLabel && rows.length) {
    const t = derniere + 1;
    ws.getCell(t, 1).value = totalLabel;
    columns.forEach((c, i) => {
      const cell = ws.getCell(t, i + 1);
      if (c.type === 'money') {
        const col = ws.getColumn(i + 1).letter;
        cell.value = { formula: `SUM(${col}${entete + 1}:${col}${derniere})`, result: rows.reduce((s, r) => s + (Number(c.get(r)) || 0), 0) };
        cell.numFmt = moneyFormat;
      }
      cell.font = { name: FONT, bold: true, size: 10 };
      cell.border = { top: BORD, bottom: BORD };
    });
  }

  ws.autoFilter = { from: { row: entete, column: 1 }, to: { row: derniere, column: n } };
  ws.views = [{ state: 'frozen', ySplit: entete }];
  ws.pageSetup = { orientation: n > 6 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
