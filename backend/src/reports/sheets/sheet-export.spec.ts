import ExcelJS from 'exceljs';
import { sheetFile } from './sheet-export';
import type { SheetResult } from './sheet.types';

const sheet = (over: Partial<SheetResult> = {}): SheetResult => ({
  slug: 'x',
  title: 'Relação de embarques',
  info: [
    ['Segurado', 'Todos'],
    ['Movimento de', '01/11/2026 À 01/12/2026'],
  ],
  columns: [
    { key: 'num', label: 'Definitiva', type: 'text' },
    { key: 'date', label: 'Data saída', type: 'date' },
    { key: 'fob', label: 'Fob', type: 'money', total: true },
  ],
  rows: [
    { num: 'D-107413', date: '2026-09-20', fob: 83910.8 },
    { num: 'D-107412; "x"', date: null, fob: 5 },
  ],
  totals: null,
  totalsLabel: 'Totais',
  notices: [],
  fileName: 'teste',
  titleBlock: true,
  ...over,
});

describe('sheetFile', () => {
  it('csv: BOM, separador ";", vírgula decimal sem milhar, data brasileira e aspas', async () => {
    const f = await sheetFile(sheet(), 'csv');
    const text = f.buffer.toString('utf8');
    expect(f.filename).toBe('teste.csv');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Definitiva;Data saída;Fob');
    expect(lines[1]).toBe('D-107413;20/09/2026;83910,80');
    expect(lines[2]).toBe('"D-107412; ""x""";;5,00');
  });

  it('txt: colunas preenchidas até o maior valor e linha terminada em ";"', async () => {
    const f = await sheetFile(sheet(), 'txt');
    const lines = f.buffer.toString('utf8').trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    for (const l of lines) expect(l.endsWith(';')).toBe(true);
    // todas as linhas têm o mesmo comprimento — largura fixa
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines[1]).toContain('83.910,80'); // txt mantém o ponto de milhar, como o legado
  });

  it('txt/csv: linha de totais quando o relatório tem totais', async () => {
    const f = await sheetFile(sheet({ totals: { fob: 83915.8 } }), 'csv');
    const lines = f.buffer.toString('utf8').trimEnd().split('\r\n');
    expect(lines.at(-1)).toBe('Totais;;83915,80');
  });

  it('xlsx com bloco de título: cabeçalho da tabela na linha 8, como o legado', async () => {
    const f = await sheetFile(sheet({ info: [['Segurado', 'Todos'], ['Seguradora', 'Todas'], ['Apólice nr', ''], ['Movimento de', 'x']] }), 'xlsx');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(f.buffer as unknown as ExcelJS.Buffer);
    const ws = book.worksheets[0];
    expect(ws.getCell('A1').value).toBe('RELAÇÃO DE EMBARQUES');
    expect(ws.getCell('A3').value).toBe('SEGURADO');
    expect(ws.getCell('A8').value).toBe('Definitiva');
    expect(ws.getCell('C9').value).toBe(83910.8); // número de verdade, não texto
  });

  it('xlsx sem título: cabeçalho na linha 1 e linha de totais ao final', async () => {
    const f = await sheetFile(sheet({ titleBlock: false, totals: { fob: 10 } }), 'xlsx');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(f.buffer as unknown as ExcelJS.Buffer);
    const ws = book.worksheets[0];
    expect(ws.getCell('A1').value).toBe('Definitiva');
    expect(ws.getCell('A4').value).toBe('Totais');
    expect(ws.getCell('C4').value).toBe(10);
  });
});
