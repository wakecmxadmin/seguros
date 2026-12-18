import ExcelJS from 'exceljs';
import type { SheetCell, SheetColumn, SheetFormat, SheetResult } from './sheet.types';

/**
 * Gera os arquivos de um relatório. xlsx leva números de verdade (dá para
 * somar no Excel); csv e txt seguem o padrão brasileiro: separador `;`,
 * vírgula decimal e data dd/mm/aaaa.
 */

const XLSX_FORMATS = {
  integer: '0',
  money: '#,##0.00',
  rate: '0.0000',
  percent: '0.00"%"',
  date: 'dd/mm/yyyy',
} as const;

const CONTENT_TYPES: Record<SheetFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
};

const br = (iso: string) => iso.split('-').reverse().join('/');

/** Número no padrão brasileiro. `grouping` liga o ponto de milhar. */
function brNumber(value: number, digits: number, grouping: boolean) {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: grouping,
  });
}

/** Texto de uma célula nos arquivos de texto (csv/txt). */
export function cellText(col: SheetColumn, value: SheetCell | undefined, grouping: boolean): string {
  if (value === null || value === undefined || value === '') return '';
  switch (col.type) {
    case 'date':
      return br(String(value));
    case 'money':
      return brNumber(Number(value), 2, grouping);
    case 'percent':
      return brNumber(Number(value), 2, grouping);
    case 'rate':
      return brNumber(Number(value), 4, grouping);
    case 'integer':
      return String(Math.trunc(Number(value)));
    default:
      return String(value);
  }
}

function totalOf(sheet: SheetResult, col: SheetColumn, index: number): SheetCell {
  if (index === 0) return sheet.totalsLabel;
  if (!sheet.totals || !col.total) return null;
  return sheet.totals[col.key] ?? null;
}

// ---------------------------------------------------------------------------

async function toXlsx(sheet: SheetResult) {
  const book = new ExcelJS.Workbook();
  const ws = book.addWorksheet(sheet.title.slice(0, 31));

  let row = 1;
  if (sheet.titleBlock) {
    ws.getCell(row, 1).value = sheet.title.toUpperCase();
    ws.getCell(row, 1).font = { bold: true, size: 13 };
    row += 2; // linha em branco, como no legado
    for (const [label, value] of sheet.info) {
      ws.getCell(row, 1).value = label.toUpperCase();
      ws.getCell(row, 1).font = { bold: true };
      ws.getCell(row, 2).value = value;
      row += 1;
    }
    row += 1;
  }

  const headerRow = row;
  sheet.columns.forEach((col, i) => {
    const cell = ws.getCell(headerRow, i + 1);
    cell.value = col.label;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    const column = ws.getColumn(i + 1);
    column.width = col.width ?? 16;
    if (col.type !== 'text') column.numFmt = XLSX_FORMATS[col.type];
  });
  ws.getRow(headerRow).height = 30;

  for (const r of sheet.rows) {
    ws.addRow(
      sheet.columns.map((col) => {
        const v = r[col.key] ?? null;
        return col.type === 'date' && typeof v === 'string' ? new Date(`${v}T00:00:00Z`) : v;
      }),
    );
  }

  if (sheet.totals) {
    const totalRow = ws.addRow(sheet.columns.map((col, i) => totalOf(sheet, col, i)));
    totalRow.font = { bold: true };
    totalRow.eachCell((cell) => {
      cell.border = { top: { style: 'thin' } };
    });
  }

  ws.views = [{ state: 'frozen', ySplit: headerRow }];
  ws.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: headerRow, column: sheet.columns.length },
  };

  return Buffer.from(await book.xlsx.writeBuffer());
}

// ---------------------------------------------------------------------------

function quoteCsv(text: string) {
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(sheet: SheetResult) {
  const lines = [sheet.columns.map((c) => quoteCsv(c.label)).join(';')];
  for (const r of sheet.rows) {
    lines.push(sheet.columns.map((c) => quoteCsv(cellText(c, r[c.key], false))).join(';'));
  }
  if (sheet.totals) {
    lines.push(
      sheet.columns
        .map((c, i) => {
          const v = totalOf(sheet, c, i);
          return v === null ? '' : quoteCsv(typeof v === 'number' ? cellText(c, v, false) : v);
        })
        .join(';'),
    );
  }
  // BOM: sem ele o Excel em português abre o UTF-8 com acentos quebrados.
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

/**
 * Texto de largura fixa no estilo do arquivo de provisórias do legado: cada
 * coluna preenchida até a largura do maior valor, separadas e terminadas por `;`.
 */
function toTxt(sheet: SheetResult) {
  const table: string[][] = [sheet.columns.map((c) => c.label)];
  for (const r of sheet.rows) {
    table.push(sheet.columns.map((c) => cellText(c, r[c.key], true)));
  }
  if (sheet.totals) {
    table.push(
      sheet.columns.map((c, i) => {
        const v = totalOf(sheet, c, i);
        return v === null ? '' : typeof v === 'number' ? cellText(c, v, true) : v;
      }),
    );
  }

  const widths = sheet.columns.map((_, i) => Math.max(...table.map((line) => line[i].length)));
  const out = table.map((line) => line.map((cell, i) => cell.padEnd(widths[i])).join(';') + ';');
  return Buffer.from(`${out.join('\r\n')}\r\n`, 'utf8');
}

// ---------------------------------------------------------------------------

export async function sheetFile(sheet: SheetResult, format: SheetFormat) {
  const buffer =
    format === 'xlsx' ? await toXlsx(sheet) : format === 'csv' ? toCsv(sheet) : toTxt(sheet);
  return {
    filename: `${sheet.fileName}.${format}`,
    contentType: CONTENT_TYPES[format],
    buffer,
  };
}
