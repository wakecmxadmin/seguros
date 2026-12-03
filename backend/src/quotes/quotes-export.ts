import type { Modal, QuoteKind, QuotePosition, QuoteStatus } from '@prisma/client';
import { workbook, type Column } from '../common/spreadsheet';

/** Linha exportada da lista de cotações — ver `QuotesService.exportRows`. */
export interface QuoteExportRow {
  process: number | null;
  number: number;
  issueDate: Date;
  reference: string;
  client: string;
  partner: string;
  insurer: string;
  kind: QuoteKind;
  modal: Modal;
  status: QuoteStatus;
  position: QuotePosition;
  salesperson: string;
  policy: string;
  currency: string;
  insuredAmount: number;
  premiumClient: number;
  premiumInsurer: number;
  pendingLimitDate: Date | null;
}

const KIND: Record<QuoteKind, string> = { IMPORT: 'Importação', EXPORT: 'Exportação' };
const MODAL: Record<Modal, string> = { SEA: 'Marítimo', AIR: 'Aéreo', ROAD: 'Terrestre', RAIL: 'Ferroviário' };
const STATUS: Record<QuoteStatus, string> = { QUOTE: 'Cotação', PROVISIONAL: 'Provisória', FINAL: 'Definitiva' };
const POSITION: Record<QuotePosition, string> = {
  OPEN_PROPOSAL: 'Proposta em aberto',
  APPROVED: 'Aprovada',
  REJECTED: 'Reprovada',
  PENDING: 'Pendente',
  FOLLOW_UP: 'Follow-up',
  CANCELED: 'Cancelada',
};

const COLUMNS: Column<QuoteExportRow>[] = [
  { header: 'Processo', value: (r) => r.process, width: 11 },
  { header: 'Cotação nº', value: (r) => r.number, width: 10 },
  { header: 'Emissão', value: (r) => r.issueDate, format: 'date', width: 11 },
  { header: 'Referência', value: (r) => r.reference, width: 22 },
  { header: 'Cliente', value: (r) => r.client, width: 32 },
  { header: 'Parceiro', value: (r) => r.partner, width: 24 },
  { header: 'Seguradora', value: (r) => r.insurer, width: 22 },
  { header: 'Operação', value: (r) => KIND[r.kind], width: 12 },
  { header: 'Transporte', value: (r) => MODAL[r.modal], width: 12 },
  { header: 'Situação', value: (r) => STATUS[r.status], width: 12 },
  { header: 'Posição', value: (r) => POSITION[r.position], width: 18 },
  { header: 'Vendedor', value: (r) => r.salesperson, width: 20 },
  { header: 'Apólice', value: (r) => r.policy, width: 14 },
  { header: 'Moeda', value: (r) => r.currency, width: 8 },
  { header: 'I.S.', value: (r) => r.insuredAmount, format: 'money', width: 16 },
  { header: 'Prêmio cliente', value: (r) => r.premiumClient, format: 'money', width: 14 },
  { header: 'Prêmio seguradora', value: (r) => r.premiumInsurer, format: 'money', width: 14 },
  { header: 'Limite', value: (r) => r.pendingLimitDate, format: 'date', width: 11 },
];

const stamp = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export async function quotesWorkbook(rows: QuoteExportRow[]) {
  return {
    filename: `cotacoes-${stamp()}.xlsx`,
    buffer: await workbook('Cotações', `Cotações — exportado em ${new Date().toLocaleDateString('pt-BR')}`, COLUMNS, rows),
  };
}

const brDate = (d: Date | null) => (d ? d.toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '');
const brNumber = (n: number) => n.toFixed(2).replace('.', ',');

function cell(value: string | number | Date | null, format?: Column<QuoteExportRow>['format']) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return brDate(value);
  if (typeof value === 'number' && format === 'money') return brNumber(value);
  const text = String(value);
  // Aspas quando o valor tem separador, aspas ou quebra de linha.
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * CSV no formato que o Excel em português abre direto: `;` como separador,
 * vírgula decimal, datas dd/mm/aaaa e BOM para os acentos.
 */
export function quotesCsv(rows: QuoteExportRow[]) {
  const lines = [
    COLUMNS.map((c) => cell(c.header)).join(';'),
    ...rows.map((r) => COLUMNS.map((c) => cell(c.value(r), c.format)).join(';')),
  ];
  return { filename: `cotacoes-${stamp()}.csv`, content: `﻿${lines.join('\r\n')}` };
}
