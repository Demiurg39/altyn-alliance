'use strict';
/* =====================================================================
   Чтение списков вахты (.xlsx) и генерация отчёта уборки (.xlsx)
   на базе exceljs (без самописного ZIP/XML-парсера на сервере).
   ===================================================================== */
const ExcelJS = require('exceljs');
const {
  isoToRu,
  isValidIsoDate,
  classifySheetKind,
  parseSheetRows,
} = require('../../app/js/core.js');

function extractCellValue(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val;
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) {
      return val.richText.map(part => part.text || '').join('');
    }
    if (val.result !== undefined && val.result !== null) {
      return extractCellValue(val.result);
    }
    if (val.text !== undefined) {
      return String(val.text);
    }
    if (val.hyperlink) {
      return String(val.text || val.hyperlink);
    }
    return '';
  }
  return val;
}

async function parseXlsxBuffer(buf, filename, empLookup, fallbackDate = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Файл повреждён или не является .xlsx');
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch {
    throw new Error('Не удалось прочитать файл Excel (.xlsx)');
  }

  const allSheets = wb.worksheets;
  const recognized = allSheets.filter(ws => classifySheetKind(ws.name) !== 'other');
  const targetSheets = recognized.length ? recognized : allSheets.slice(0, 1);

  const result = {
    arr: [],
    dep: [],
    bad: [],
    sheets: allSheets.map(ws => ws.name),
    title: '',
  };

  for (const ws of targetSheets) {
    const rowEntries = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      const cells = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cells[colNumber - 1] = extractCellValue(cell.value);
      });
      rowEntries.push({ rowNum, cells });
    });

    const parsed = parseSheetRows(ws.name, rowEntries, empLookup);
    if (!result.title && parsed.title) result.title = parsed.title;
    result.bad.push(...parsed.bad);

    const kind = classifySheetKind(ws.name);
    if (kind === 'dep') result.dep = result.dep.concat(parsed.data);
    else result.arr = result.arr.concat(parsed.data);
  }

  const m = String(filename || '').match(/(\d{4}-\d{2}-\d{2})/);
  result.date =
    (m && isValidIsoDate(m[1]) ? m[1] : '') ||
    result.arr[0]?.in ||
    result.dep[0]?.out ||
    fallbackDate;
  result.src = String(filename || 'upload.xlsx');
  return result;
}

/* ---------- экспорт графика уборки в Excel (.xlsx) ---------- */
async function buildCleaningWorkbook(schedule) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Альянс Алтын · Вахтовые лагеря Джеруй';
  wb.created = new Date();

  const { summary, items, excludedRepair } = schedule;
  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFDCDCDC' } },
    left: { style: 'thin', color: { argb: 'FFDCDCDC' } },
    bottom: { style: 'thin', color: { argb: 'FFDCDCDC' } },
    right: { style: 'thin', color: { argb: 'FFDCDCDC' } },
  };
  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E1E1E' } };
  const headerFont = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  const accentFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCB018' } };
  const urgentFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF0D6' } };
  const zebraFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F8F8' } };

  /* === Лист 1: Сводка === */
  const wsSum = wb.addWorksheet('Сводка', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  wsSum.mergeCells('A1:F1');
  const titleCell = wsSum.getCell('A1');
  titleCell.value = 'Задание на уборку комнат · Вахтовые лагеря рудника Джеруй';
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFCB018' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF121212' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsSum.getRow(1).height = 32;

  const periodStr =
    summary.days > 1
      ? `${isoToRu(summary.date)} – ${isoToRu(summary.dateTo)} (${summary.days} дн.)`
      : isoToRu(summary.date);

  const metaRows = [
    ['Дата / период', periodStr],
    ['Лагерь', summary.campName],
    ['Корпус', summary.korpus],
    ['Расчётное окно уборки (1 час)', summary.windowLabel],
    ['Всего комнат на уборку', summary.totalRooms],
    ['Срочных комнат (окно 1 час)', summary.urgentRooms],
    ['Сейчас на уборке (статус)', summary.nowRooms],
    ['Плановых (без немедленного заезда)', summary.plannedRooms],
    ['Итого комплектов постельного белья (коек)', summary.totalLinenSets],
    ['Исключено (комнаты на ремонте)', summary.excludedRepairCount],
  ];

  metaRows.forEach(([label, val], idx) => {
    const r = wsSum.getRow(idx + 3);
    r.getCell(1).value = label;
    r.getCell(1).font = { name: 'Calibri', size: 11, bold: idx >= 4 && idx <= 8 };
    r.getCell(2).value = val;
    r.getCell(2).font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: idx === 5 && summary.urgentRooms > 0 ? { argb: 'FFC62800' } : { argb: 'FF121212' },
    };
    r.getCell(1).border = thinBorder;
    r.getCell(2).border = thinBorder;
    if (idx === 5 && summary.urgentRooms > 0) {
      r.getCell(1).fill = urgentFill;
      r.getCell(2).fill = urgentFill;
    } else if (idx === 8) {
      r.getCell(1).fill = accentFill;
      r.getCell(2).fill = accentFill;
    }
    r.height = 21;
  });

  const tblStart = metaRows.length + 5;
  wsSum.mergeCells(`A${tblStart - 1}:F${tblStart - 1}`);
  const subTitle = wsSum.getCell(`A${tblStart - 1}`);
  subTitle.value = 'Разбивка по корпусам и этажам';
  subTitle.font = { name: 'Calibri', size: 12, bold: true };
  wsSum.getRow(tblStart - 1).height = 24;

  const sumHeaders = [
    'Лагерь',
    'Корпус',
    'Этаж',
    'Комнат на уборку',
    'Срочных (окно 1 час)',
    'Комплектов белья (коек)',
  ];
  const shRow = wsSum.getRow(tblStart);
  sumHeaders.forEach((h, i) => {
    const cell = shRow.getCell(i + 1);
    cell.value = h;
    cell.fill = headerFill;
    cell.font = headerFont;
    cell.alignment = { vertical: 'middle', horizontal: i >= 2 ? 'center' : 'left', wrapText: true };
    cell.border = thinBorder;
  });
  shRow.height = 26;

  summary.byBuilding.forEach((b, idx) => {
    const r = wsSum.getRow(tblStart + 1 + idx);
    const vals = [b.campName, b.korpus, b.floor, b.rooms, b.urgent, b.linenSets];
    vals.forEach((v, i) => {
      const cell = r.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 11 };
      cell.alignment = { vertical: 'middle', horizontal: i >= 2 ? 'center' : 'left' };
      cell.border = thinBorder;
      if (idx % 2 === 1) cell.fill = zebraFill;
    });
    r.height = 20;
  });

  const totRow = wsSum.getRow(tblStart + 1 + summary.byBuilding.length);
  ['ИТОГО', '', '', summary.totalRooms, summary.urgentRooms, summary.totalLinenSets].forEach(
    (v, i) => {
      const cell = totRow.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 11, bold: true };
      cell.fill = accentFill;
      cell.alignment = { vertical: 'middle', horizontal: i >= 2 ? 'center' : 'left' };
      cell.border = thinBorder;
    }
  );
  totRow.height = 22;

  if (excludedRepair.length > 0) {
    const noteRow = wsSum.getRow(tblStart + 3 + summary.byBuilding.length);
    noteRow.getCell(1).value =
      'Исключены из задания (комнаты на ремонте): ' +
      [...new Set(excludedRepair.map(x => x.room))].join(', ');
    noteRow.getCell(1).font = {
      name: 'Calibri',
      size: 10,
      italic: true,
      color: { argb: 'FF646464' },
    };
  }

  wsSum.columns = [
    { width: 38 },
    { width: 24 },
    { width: 12 },
    { width: 20 },
    { width: 22 },
    { width: 24 },
  ];

  /* === Лист 2: Список на уборку === */
  const wsList = wb.addWorksheet('Список на уборку', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  const listHeaders = [
    '№',
    'Лагерь',
    'Корпус',
    'Этаж',
    'Комната',
    'Смена',
    'Приоритет',
    'Окно уборки (1 час)',
    'Источник',
    'Коек к уборке (бельё)',
    'Объём',
    'Заезд новой смены',
    'Примечания',
    'Отметка уборщицы',
  ];

  const lhRow = wsList.getRow(1);
  listHeaders.forEach((h, i) => {
    const cell = lhRow.getCell(i + 1);
    cell.value = h;
    cell.fill = headerFill;
    cell.font = headerFont;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  lhRow.height = 30;

  wsList.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: listHeaders.length },
  };

  items.forEach((it, idx) => {
    const r = wsList.getRow(idx + 2);
    const isUrgent = it.priority === 'urgent';
    const rowVals = [
      idx + 1,
      it.campName,
      it.korpus,
      it.floor,
      it.room,
      it.shiftLabel,
      it.priorityLabel,
      it.windowLabel,
      it.sourceLabel + (summary.days > 1 ? ` (${isoToRu(it.date)})` : ''),
      it.bedsToClean,
      it.volumeLabel,
      it.arrivalLabel,
      it.notes || '',
      '',
    ];

    rowVals.forEach((v, i) => {
      const cell = r.getCell(i + 1);
      cell.value = v;
      cell.border = thinBorder;
      cell.alignment = {
        vertical: 'middle',
        horizontal: [0, 2, 3, 4, 5, 7, 9, 11, 13].includes(i) ? 'center' : 'left',
        wrapText: true,
      };
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        bold: i === 4 || (isUrgent && (i === 6 || i === 7)),
        color: isUrgent && (i === 6 || i === 7) ? { argb: 'FFC62800' } : { argb: 'FF121212' },
      };
      if (isUrgent) {
        cell.fill = urgentFill;
      } else if (idx % 2 === 1) {
        cell.fill = zebraFill;
      }
    });
    r.height = 24;
  });

  wsList.columns = [
    { width: 6 },
    { width: 20 },
    { width: 10 },
    { width: 8 },
    { width: 13 },
    { width: 12 },
    { width: 22 },
    { width: 18 },
    { width: 24 },
    { width: 14 },
    { width: 28 },
    { width: 18 },
    { width: 28 },
    { width: 18 },
  ];

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

module.exports = { parseXlsxBuffer, buildCleaningWorkbook };
