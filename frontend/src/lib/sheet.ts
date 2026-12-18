import { formatDate, formatMoney } from './format';

/** Contrato dos relatórios em formato de planilha (`/reports/sheets/:slug`). */

export type SheetColumnType = 'text' | 'integer' | 'money' | 'rate' | 'percent' | 'date';

export interface SheetColumn {
  key: string;
  label: string;
  type: SheetColumnType;
  width?: number;
  total?: boolean;
}

export type SheetCell = string | number | null | undefined;

export interface SheetRow {
  [key: string]: SheetCell;
  /** Rota do sistema aberta ao dar duplo clique na linha. */
  _link?: string;
}

export interface SheetData {
  slug: string;
  title: string;
  info: Array<[string, string]>;
  columns: SheetColumn[];
  rows: SheetRow[];
  totals: Record<string, number | null> | null;
  totalsLabel: string;
  notices: string[];
}

export interface SheetCatalogItem {
  slug: string;
  title: string;
  group: 'operational' | 'management';
  description: string;
}

export const isNumericType = (type: SheetColumnType) => type !== 'text' && type !== 'date';

/** Texto exibido (e copiado) de uma célula, no padrão brasileiro. */
export function formatCell(col: SheetColumn, value: SheetCell): string {
  if (value === null || value === undefined || value === '') return '';
  switch (col.type) {
    case 'date':
      return formatDate(String(value));
    case 'money':
    case 'percent':
      return formatMoney(value as number, 2);
    case 'rate':
      return formatMoney(value as number, 4);
    case 'integer':
      return String(Math.trunc(Number(value)));
    default:
      return String(value);
  }
}
