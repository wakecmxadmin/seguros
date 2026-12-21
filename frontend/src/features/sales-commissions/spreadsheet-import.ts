/**
 * Leitura e mapeamento do relatório mensal de cargas averbadas (.xlsx/.xls).
 * Porte de `importacao.ts` do Coomex Hub: a planilha é lida no navegador e só as
 * linhas já mapeadas seguem para a API.
 */
import * as XLSX from 'xlsx';

export type MovementField =
  | 'process'
  | 'partner'
  | 'definitive'
  | 'reference'
  | 'clientNameInFile'
  | 'cnpj'
  | 'negotiatedRate'
  | 'insurerFxRate'
  | 'receiptFxRate'
  | 'clientPremiumUsd'
  | 'clientPremiumBrl'
  | 'insurerPayableUsd'
  | 'insurerPayableUsdLoaded'
  | 'payableBrl'
  | 'diffUsd'
  | 'businessIntermediation'
  | 'profitBrl'
  | 'insuredValue'
  | 'profitabilityPct';

interface FieldDef {
  field: MovementField;
  label: string;
  numeric: boolean;
  required?: boolean;
  aliases: readonly string[];
}

/** Sem acentos, minúsculo, espaços colapsados. */
export function normalize(text: unknown): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chave de comparação de cabeçalhos: só letras e números. */
export function headerKey(text: unknown): string {
  return normalize(text).replace(/[^a-z0-9]/g, '');
}

/** Os 19 campos do relatório, com os cabeçalhos que o setor já usa. */
export const FIELDS: readonly FieldDef[] = [
  { field: 'process', label: 'Processo', numeric: false, required: true, aliases: ['processo'] },
  { field: 'partner', label: 'Parceiro', numeric: false, aliases: ['parceiro'] },
  { field: 'definitive', label: 'Definitiva', numeric: false, aliases: ['definitiva'] },
  { field: 'reference', label: 'Referência', numeric: false, aliases: ['referencia', 'ref'] },
  {
    field: 'clientNameInFile',
    label: 'Cliente',
    numeric: false,
    required: true,
    aliases: ['cliente', 'nomecliente', 'razaosocial'],
  },
  { field: 'cnpj', label: 'CNPJ', numeric: false, aliases: ['cnpj', 'cnpjcliente'] },
  {
    field: 'negotiatedRate',
    label: 'Taxa Negociada',
    numeric: true,
    required: true,
    aliases: ['taxanegociada', 'taxavendida', 'taxa'],
  },
  {
    field: 'insurerFxRate',
    label: 'Tx. Câmbio Seguradora',
    numeric: true,
    aliases: ['txcambioseguradora', 'taxacambioseguradora', 'cambioseguradora'],
  },
  {
    field: 'receiptFxRate',
    label: 'Tx.Rec.',
    numeric: true,
    aliases: ['txrec', 'txrecebimento', 'taxarecebimento', 'txrecb'],
  },
  {
    field: 'clientPremiumUsd',
    label: 'Prêmio.Cli USD',
    numeric: true,
    required: true,
    aliases: ['premiocliusd', 'premioclienteusd', 'premiousd'],
  },
  {
    field: 'clientPremiumBrl',
    label: 'Prêmio.Cli R$',
    numeric: true,
    required: true,
    aliases: ['premioclir', 'premioclibrl', 'premioclienter', 'premiobrl', 'premior'],
  },
  {
    field: 'insurerPayableUsd',
    label: 'A Pagar Seguradora USD',
    numeric: true,
    aliases: ['apagarseguradorausd'],
  },
  {
    field: 'insurerPayableUsdLoaded',
    label: 'A Pagar Seguradora USD AGRAVO',
    numeric: true,
    aliases: ['apagarseguradorausdagravo', 'apagarseguradorausdcomagravo'],
  },
  { field: 'payableBrl', label: 'A Pagar R$', numeric: true, aliases: ['apagarr', 'apagarbrl'] },
  { field: 'diffUsd', label: 'Dif USD', numeric: true, aliases: ['difusd', 'diferencausd'] },
  {
    field: 'businessIntermediation',
    label: 'Intermediação de Negócios 30%',
    numeric: true,
    aliases: [
      'intermediacaodenegocios30',
      'intermediacaodenegocios',
      'intermediacaonegocios30',
      'intermediacaonegocios',
    ],
  },
  {
    field: 'profitBrl',
    label: 'Profit',
    numeric: true,
    required: true,
    aliases: ['difr', 'difbrl', 'diferencar', 'difrs', 'profit'],
  },
  {
    field: 'insuredValue',
    label: 'Valor Assegurado USD',
    numeric: true,
    aliases: [
      'valorassegurado',
      'valorasseguradousd',
      'valorsegurado',
      'importanciasegurada',
      'is',
      'valorassegurdo',
    ],
  },
  {
    field: 'profitabilityPct',
    label: '% de Rentabilidade',
    numeric: true,
    aliases: ['derentabilidade', 'rentabilidade', 'percentualderentabilidade', 'pctrentabilidade'],
  },
];

const ALIAS_TO_FIELD = new Map<string, MovementField>();
for (const def of FIELDS) {
  ALIAS_TO_FIELD.set(headerKey(def.label), def.field);
  for (const alias of def.aliases) ALIAS_TO_FIELD.set(headerKey(alias), def.field);
}

/** Índice da coluna do arquivo → campo do sistema ('' = ignorar). */
export type ColumnMapping = Record<string, MovementField | ''>;

export interface ParsedFile {
  fileName: string;
  headers: string[];
  rows: unknown[][];
}

function ignorableRow(row: unknown[]): boolean {
  const filled = row.filter((c) => c !== null && c !== undefined && String(c).trim() !== '');
  if (filled.length === 0) return true;
  const firstCells = row
    .slice(0, 3)
    .map((c) => normalize(c))
    .join(' ');
  return /\btotal\b/.test(firstCells);
}

/** Lê a primeira aba: cabeçalho na linha 1; linhas vazias e de TOTAL são descartadas. */
export function readSpreadsheet(fileName: string, buffer: ArrayBuffer): ParsedFile {
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(buffer, { type: 'array' });
  } catch {
    // O SheetJS devolve mensagens técnicas em inglês (ex.: "Invalid HTML"); traduz para o operador.
    throw new Error('Não foi possível ler o arquivo. Confirme que é uma planilha .xlsx ou .xls válida.');
  }
  const first = book.SheetNames[0];
  if (!first) throw new Error('O arquivo não possui abas.');
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[first]!, {
    header: 1,
    blankrows: false,
    raw: true,
  });
  const headers = (matrix[0] ?? []).map((c) => String(c ?? '').trim());
  const rows = matrix.slice(1).filter((r) => !ignorableRow(r));
  return { fileName, headers, rows };
}

/** Sugere o mapeamento pelos nomes dos cabeçalhos. */
export function autoMapping(headers: readonly string[]): {
  mapping: ColumnMapping;
  unrecognized: string[];
} {
  const mapping: ColumnMapping = {};
  const unrecognized: string[] = [];
  const used = new Set<MovementField>();
  headers.forEach((header, index) => {
    const field = ALIAS_TO_FIELD.get(headerKey(header));
    if (field && !used.has(field)) {
      mapping[String(index)] = field;
      used.add(field);
    } else {
      mapping[String(index)] = '';
      if (header.trim()) unrecognized.push(header);
    }
  });
  return { mapping, unrecognized };
}

/** Rótulos dos campos obrigatórios que ficaram sem coluna. */
export function missingRequired(mapping: ColumnMapping): string[] {
  const present = new Set(Object.values(mapping).filter(Boolean));
  return FIELDS.filter((f) => f.required && !present.has(f.field)).map((f) => f.label);
}

/** Aceita "1.234,56", "19,9%", "(100)" e números. */
export function parseSheetNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value).trim();
  if (!text) return null;
  const negative = /^\(.*\)$/.test(text);
  const percent = text.includes('%');
  text = text
    .replace(/[()%]/g, '')
    .replace(/r\$/gi, '')
    .replace(/us\$/gi, '')
    .replace(/\s/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  const result = percent ? n / 100 : n;
  return negative ? -result : result;
}

/** Linha pronta para a API (campos numéricos nulos = coluna ausente ou vazia). */
export type MovementPayload = Record<MovementField, string | number | null>;

export function buildMovements(file: ParsedFile, mapping: ColumnMapping): MovementPayload[] {
  const byField = new Map<MovementField, number>();
  for (const [index, field] of Object.entries(mapping)) {
    if (field) byField.set(field, Number(index));
  }
  const pick = (row: unknown[], field: MovementField): unknown => {
    const i = byField.get(field);
    return i === undefined ? null : row[i];
  };

  return file.rows
    .map((row) => {
      const out = {} as MovementPayload;
      for (const def of FIELDS) {
        if (def.numeric) {
          out[def.field] = parseSheetNumber(pick(row, def.field));
        } else {
          const v = pick(row, def.field);
          const text = v === null || v === undefined ? '' : String(v).trim();
          out[def.field] = text || null;
        }
      }
      return out;
    })
    .filter((m) => m.process || m.clientNameInFile || m.profitBrl !== null);
}

/** Baixa a planilha-modelo com os cabeçalhos aceitos, um exemplo e as instruções. */
export function downloadTemplate() {
  const headers = FIELDS.map((f) => f.label + (f.required ? ' *' : ''));
  const example = FIELDS.map((f) => {
    if (f.field === 'process') return 'IMP-0001';
    if (f.field === 'clientNameInFile') return 'CLIENTE EXEMPLO LTDA';
    if (f.field === 'cnpj') return '00.000.000/0001-00';
    if (f.field === 'partner') return 'PARCEIRO EXEMPLO';
    if (f.field === 'definitive') return 'SIM';
    if (f.field === 'reference') return 'REF-001';
    return f.numeric ? 0 : '';
  });

  const data = XLSX.utils.aoa_to_sheet([headers, example]);
  data['!cols'] = headers.map((h) => ({ wch: Math.max(14, h.length + 2) }));

  const instructions = XLSX.utils.aoa_to_sheet([
    ['Como preencher a planilha de importação'],
    [],
    ['1. Mantenha os cabeçalhos na linha 1 da primeira aba (Dados).'],
    ['2. Campos com * são obrigatórios.'],
    ['3. Apague a linha de exemplo antes de enviar.'],
    ['4. Uma linha por processo; linhas de TOTAL são ignoradas.'],
    ['5. Valores podem usar formato brasileiro (1.234,56) e percentuais (19,9%).'],
    [],
    ['Campo', 'Obrigatório', 'Tipo'],
    ...FIELDS.map((f) => [f.label, f.required ? 'Sim' : 'Não', f.numeric ? 'Número' : 'Texto']),
  ]);
  instructions['!cols'] = [{ wch: 44 }, { wch: 14 }, { wch: 12 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, data, 'Dados');
  XLSX.utils.book_append_sheet(book, instructions, 'Instruções');
  XLSX.writeFile(book, 'modelo-relatorio-mensal-comissoes.xlsx');
}

/** "2026-01" → "01/2026". */
export function competenceLabel(competence: string): string {
  const [year, month] = competence.split('-');
  return `${month}/${year}`;
}

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Competências do ano corrente, da mais recente para a mais antiga. */
export function competenceOptions(): { value: string; label: string }[] {
  const year = new Date().getFullYear();
  const options: { value: string; label: string }[] = [];
  for (let m = 12; m >= 1; m--) {
    options.push({ value: `${year}-${String(m).padStart(2, '0')}`, label: `${MONTHS[m - 1]}/${year}` });
  }
  return options;
}

/** Salva o mapeamento por NOME de coluna, para valer em arquivos futuros. */
export function mappingByName(mapping: ColumnMapping, file: ParsedFile): Record<string, string> {
  const byName: Record<string, string> = {};
  file.headers.forEach((header, index) => {
    const field = mapping[String(index)];
    if (field && header.trim()) byName[header.trim()] = field;
  });
  return byName;
}

/** Aplica o mapeamento salvo (por nome de coluna) aos índices do arquivo atual. */
export function applySavedMapping(saved: Record<string, string>, file: ParsedFile): ColumnMapping {
  const result: ColumnMapping = {};
  file.headers.forEach((header, index) => {
    const field = saved[header.trim()];
    if (field) result[String(index)] = field as MovementField;
  });
  return result;
}
