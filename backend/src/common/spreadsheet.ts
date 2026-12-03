import ExcelJS from 'exceljs';

/**
 * Planilhas exportadas pelo sistema (relatórios, listas). Números saem como
 * números de verdade — o Excel do legado levava os valores como texto já
 * formatado ("1.234,56"), o que impedia somar no próprio Excel.
 */

export interface Column<T> {
  header: string;
  value: (row: T) => string | number | Date | null;
  format?: 'money' | 'rate' | 'percent' | 'date';
  width?: number;
  total?: string;
}

const FORMATS = {
  money: '#,##0.00',
  rate: '0.0000',
  percent: '0.00"%"',
  date: 'dd/mm/yyyy',
};

/** Planilha de uma aba: título na linha 1, cabeçalho na 3 e, se houver `totals`, linha de total. */
export async function workbook<T>(
  sheetName: string,
  title: string,
  columns: Column<T>[],
  rows: T[],
  totals?: Record<string, unknown>,
) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 3 }] });

  sheet.getCell('A1').value = title;
  sheet.getCell('A1').font = { bold: true, size: 13 };

  const header = sheet.getRow(3);
  columns.forEach((col, i) => {
    const cell = header.getCell(i + 1);
    cell.value = col.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    sheet.getColumn(i + 1).width = col.width ?? 16;
    if (col.format) sheet.getColumn(i + 1).numFmt = FORMATS[col.format];
  });
  header.height = 30;

  for (const row of rows) {
    sheet.addRow(columns.map((col) => col.value(row) ?? null));
  }

  if (totals) {
    const totalRow = sheet.addRow(
      columns.map((col, i) => (i === 0 ? 'Total' : col.total ? (totals[col.total] as number) ?? null : null)),
    );
    totalRow.font = { bold: true };
    totalRow.eachCell((cell) => {
      cell.border = { top: { style: 'thin' } };
    });
  }

  // Filtro do Excel no cabeçalho — quem abre a planilha já consegue ordenar e filtrar.
  sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: columns.length } };

  return Buffer.from(await book.xlsx.writeBuffer());
}
