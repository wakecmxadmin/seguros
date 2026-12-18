/**
 * Relatório em formato de planilha: uma lista de colunas e as linhas.
 * É a mesma estrutura que alimenta a tela e os arquivos exportados — assim o
 * arquivo sai idêntico ao que o operador vê.
 */

export type SheetColumnType = 'text' | 'integer' | 'money' | 'rate' | 'percent' | 'date';

export interface SheetColumn {
  key: string;
  label: string;
  type: SheetColumnType;
  /** Largura sugerida em caracteres (xlsx e txt). */
  width?: number;
  /** Soma a coluna na linha de totais. */
  total?: boolean;
}

/** Datas viajam como `YYYY-MM-DD`; números como número; o resto, texto. */
export type SheetCell = string | number | null;

export interface SheetRow {
  [key: string]: SheetCell | undefined;
  /** Rota do sistema aberta ao clicar na linha (ex.: `/quotes/<id>`). */
  _link?: string;
}

export interface SheetResult {
  slug: string;
  title: string;
  /** Bloco de cabeçalho do relatório (Segurado, Seguradora, Período…). */
  info: Array<[label: string, value: string]>;
  columns: SheetColumn[];
  rows: SheetRow[];
  /** Totais por `key` de coluna; `null` quando o relatório não tem linha de totais. */
  totals: Record<string, number | null> | null;
  totalsLabel: string;
  /** Avisos exibidos acima da tabela (ex.: linhas sem câmbio). */
  notices: string[];
  /** Nome-base do arquivo exportado, sem extensão. */
  fileName: string;
  /** No xlsx, escreve título e bloco de cabeçalho acima da tabela, como o legado. */
  titleBlock: boolean;
}

export type SheetFormat = 'xlsx' | 'csv' | 'txt';

export interface SheetCatalogItem {
  slug: string;
  title: string;
  group: 'operational' | 'management';
  description: string;
}
