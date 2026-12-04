// frontend/src/utils/programmeOperatoireExcel.js
// Programme opératoire de la semaine en .xlsx, sur le modèle du PDF « Planning
// Opératoire » (templates/PlanningOperatoire.jsx) : titre, tableau bordé, 1re
// ligne de chaque jour en jaune, paysage A4. Une ligne par intervention, avec
// le jour sur chaque ligne et des filtres sur l'en-tête, pour faire ses
// statistiques dans Excel. exceljs n'est chargé qu'au moment de l'export.

const JOURS = ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE'];
const FONT = 'Calibri';
const BORDER = { style: 'thin', color: { argb: 'FF000000' } };
const BOX = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };
const YELLOW = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } };

// 'AAAA-MM-JJ' + n jours → Date à minuit UTC (exceljs écrit l'heure UTC : en heure
// locale, Douala UTC+1, la date tombait la veille)
const dayOf = (weekStart, n) => { const [y, m, d] = weekStart.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)); };

/**
 * @param {{ weekStart: string, periode: string, lignes: object[], t: Function }} p
 *   lignes : interventions de la semaine (jour, service, nomPatient, age,
 *   natureIntervention, intervenant, numeroSalle), dans l'ordre de l'écran
 */
export async function exportProgrammeOperatoireExcel({ weekStart, periode, lignes, t }) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GED HSJM';
  wb.created = new Date();
  const ws = wb.addWorksheet(t('Programme opératoire'), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  // Colonnes du PDF, plus la date du jour (utile pour trier et compter)
  const cols = [
    { header: t('JOUR DE LA\nSEMAINE'), width: 13, key: 'jour', center: true, bold: true },
    { header: t('DATE'), width: 11, key: 'date', center: true },
    { header: t('SERVICE'), width: 18, key: 'service', center: true },
    { header: t('NOM/PRÉNOM DU PATIENT OU\nDE LA PATIENTE'), width: 32, key: 'nomPatient' },
    { header: t('ÂGE'), width: 9, key: 'age', center: true },
    { header: t("NATURE DE L'INTERVENTION CHIRURGICALE"), width: 48, key: 'natureIntervention' },
    { header: t('INTERVENANT'), width: 22, key: 'intervenant', center: true },
    { header: t('N° SALLE'), width: 9, key: 'numeroSalle', center: true },
  ];
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
  const last = cols.length;

  // Titre et service (comme l'en-tête du PDF)
  ws.mergeCells(1, 1, 1, last);
  const title = ws.getCell(1, 1);
  title.value = t('PROGRAMME OPÉRATOIRE DE LA SEMAINE {{periode}}', { periode: (periode || '').toUpperCase() });
  title.font = { name: FONT, size: 15, bold: true };
  title.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getRow(1).height = 28;
  ws.mergeCells(2, 1, 2, last);
  const sub = ws.getCell(2, 1);
  sub.value = `${t('Service')} : ${t('Tous services')} — ${t('{{count}} intervention(s)', { count: lignes.length })}`;
  sub.font = { name: FONT, size: 12, bold: true };
  sub.alignment = { horizontal: 'center' };
  sub.border = { bottom: { style: 'medium', color: { argb: 'FF000000' } } };

  // En-tête du tableau (ligne 4)
  const head = ws.getRow(4);
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { name: FONT, size: 10, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = BOX;
  });
  head.height = 32;

  // Une ligne par intervention ; la 1re de chaque jour en jaune, comme le PDF
  lignes.forEach((l, idx) => {
    const n = JOURS.indexOf(l.jour);
    const values = {
      ...l,
      jour: l.jour ? t(l.jour) : '',
      date: n >= 0 ? dayOf(weekStart, n) : null,
      service: (l.service || '').toUpperCase(),
      nomPatient: (l.nomPatient || '').toUpperCase(),
      natureIntervention: (l.natureIntervention || '').toUpperCase(),
      intervenant: (l.intervenant || '').toUpperCase(),
      // N° de salle en nombre quand c'en est un (somme, tri)
      numeroSalle: /^\d+$/.test(String(l.numeroSalle || '').trim()) ? Number(l.numeroSalle) : (l.numeroSalle || ''),
    };
    const newDay = l.jour && (idx === 0 || l.jour !== lignes[idx - 1].jour);
    const row = ws.getRow(5 + idx);
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.value = values[c.key] ?? '';
      cell.font = { name: FONT, size: 10, bold: !!c.bold };
      cell.alignment = { horizontal: c.center ? 'center' : 'left', vertical: 'top', wrapText: true };
      cell.border = BOX;
      if (c.key === 'date') cell.numFmt = 'dd/mm/yyyy';
      if (newDay) cell.fill = YELLOW;
    });
  });

  // Filtres sur l'en-tête, titres répétés à l'impression
  if (lignes.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + lignes.length, column: last } };
  ws.pageSetup.printTitlesRow = '4:4';

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `Programme operatoire ${weekStart}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
