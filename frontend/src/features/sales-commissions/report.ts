/** Relatórios de comissão em Excel e PDF — porte de `relatorio.ts` do Coomex Hub. */
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatBrl, formatDecimal, formatFraction } from './format';
import { freePercent, processValues, summarize } from './process-values';
import type { ClosingAgent, ClosingLine } from './types';

export interface ReportBlock {
  /** Nulo no relatório consolidado. */
  agent: ClosingAgent | null;
  lines: readonly ClosingLine[];
}

export interface ReportOptions {
  competenceLabel: string;
  /** Usado no nome do arquivo: "01-2026". */
  fileSuffix: string;
  filtersText: string;
  includeDetail: boolean;
}

const NAVY: [number, number, number] = [13, 27, 61];
const LIGHT_GRAY: [number, number, number] = [244, 246, 251];
const NOTE = 'Valores sujeitos à conferência do fechamento contábil.';

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? '';

export function reportFileName(block: ReportBlock, suffix: string): string {
  const name = block.agent ? slug(firstWord(block.agent.fullName)) : 'consolidado';
  return `comissao_${name || 'comercial'}_${suffix}`;
}

function issuedAt(): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date());
}

const detailColumns = [
  'Processo',
  'Referência',
  'Cliente',
  'Valor Assegurado R$',
  'Prêmio Líq.',
  'Profit Bruto',
  'Profit Líq.',
  '% Comissão',
  'Comissão',
  '% Comissão livre',
  'Comissão livre',
  'Total',
];

function detailRows(lines: readonly ClosingLine[]): string[][] {
  return lines.map((l) => {
    const v = processValues(l);
    const free = freePercent(l);
    return [
      l.process,
      l.reference,
      l.clientName,
      formatBrl(v.insuredValueBrl),
      formatBrl(v.netPremium),
      formatBrl(v.grossProfit),
      formatBrl(v.netProfit),
      l.appliedPercent > 0 ? formatFraction(l.appliedPercent, 2) : '—',
      formatBrl(l.percentValue),
      free > 0 ? formatFraction(free, 2) : '—',
      formatBrl(l.freeValue),
      formatBrl(l.percentValue + l.freeValue),
    ];
  });
}

/* ---------------------------------- Excel --------------------------------- */

export function buildExcel(block: ReportBlock, o: ReportOptions, base64 = false): string {
  const s = summarize(block.lines);
  const data: (string | number)[][] = [];

  data.push(['Relatório de Comissões']);
  data.push([`Competência: ${o.competenceLabel}`]);
  if (block.agent) {
    data.push([`Fechamento de ${o.competenceLabel} —`, firstWord(block.agent.fullName)]);
  } else {
    data.push([`Filtros aplicados: ${o.filtersText}`]);
  }
  data.push([]);

  if (block.agent) {
    data.push(['Identificação do comercial']);
    data.push(['Comercial', block.agent.fullName]);
    data.push([]);
  }

  data.push(['Resumo']);
  data.push(['Prêmio total R$', formatBrl(s.premium)]);
  data.push(['Profit (bruto)', formatBrl(s.profit)]);
  data.push([`(−) Impostos ${formatDecimal(s.taxPercent * 100, 1)}%`, formatBrl(-s.taxes)]);
  data.push(['Profit Líquido', formatBrl(s.netProfit)]);
  data.push(['Prêmio Líquido', formatBrl(s.netBase)]);
  data.push(['Percentual aplicado', s.percents]);
  data.push(['Comissão por percentual', formatBrl(s.percentCommission)]);
  data.push(['Comissão livre', formatBrl(s.freeCommission)]);
  data.push(['TOTAL A RECEBER', formatBrl(s.total)]);
  data.push([]);

  if (o.includeDetail) {
    data.push(['Detalhamento por processo']);
    data.push(detailColumns);
    for (const row of detailRows(block.lines)) data.push(row);
    data.push([]);
  }

  data.push([`Emitido em ${issuedAt()}`]);
  data.push([NOTE]);

  const sheet = XLSX.utils.aoa_to_sheet(data);
  sheet['!cols'] = [{ wch: 30 }, ...detailColumns.slice(1).map(() => ({ wch: 18 }))];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Comissão');
  if (base64) return XLSX.write(book, { type: 'base64', bookType: 'xlsx' }) as string;
  XLSX.writeFile(book, `${reportFileName(block, o.fileSuffix)}.xlsx`);
  return '';
}

/* ----------------------------------- PDF ---------------------------------- */

export function buildPdf(block: ReportBlock, o: ReportOptions, base64 = false): string {
  const s = summarize(block.lines);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, width, 78, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('Relatório de Comissões', 40, 34);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Competência: ${o.competenceLabel}`, 40, 54);

  doc.setTextColor(...NAVY);
  doc.setFontSize(13);
  doc.text('Relatório de Comissões', 40, 106);
  doc.setFontSize(8.5);
  doc.setTextColor(110);
  if (block.agent) {
    const prefix = `Fechamento de ${o.competenceLabel} — `;
    doc.setFont('helvetica', 'normal');
    doc.text(prefix, 40, 120);
    const prefixWidth = doc.getTextWidth(prefix);
    doc.setFont('helvetica', 'bold');
    doc.text(firstWord(block.agent.fullName), 40 + prefixWidth, 120);
    doc.setFont('helvetica', 'normal');
  } else {
    doc.text(`Filtros aplicados: ${o.filtersText}`, 40, 120);
  }

  let y = 136;

  if (block.agent) {
    autoTable(doc, {
      startY: y,
      head: [['Identificação do comercial', '']],
      body: [['Comercial', block.agent.fullName]],
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: NAVY, textColor: 255 },
      alternateRowStyles: { fillColor: LIGHT_GRAY },
      columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold' } },
      margin: { left: 40, right: 40 },
    });
    y = lastY() + 16;
  }

  autoTable(doc, {
    startY: y,
    head: [['Resumo', 'Valor']],
    body: [
      ['Prêmio total R$', formatBrl(s.premium)],
      ['Profit (bruto)', formatBrl(s.profit)],
      [`(−) Impostos ${formatDecimal(s.taxPercent * 100, 1)}%`, formatBrl(-s.taxes)],
      ['Profit Líquido', formatBrl(s.netProfit)],
      ['Prêmio Líquido', formatBrl(s.netBase)],
      ['Percentual aplicado', s.percents],
      ['Comissão por percentual', formatBrl(s.percentCommission)],
      ['Comissão livre', formatBrl(s.freeCommission)],
      ['TOTAL A RECEBER', formatBrl(s.total)],
    ],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: NAVY, textColor: 255 },
    alternateRowStyles: { fillColor: LIGHT_GRAY },
    columnStyles: { 0: { cellWidth: 220 }, 1: { halign: 'right' } },
    margin: { left: 40, right: 40 },
    didParseCell: (cell) => {
      if (cell.section !== 'body') return;
      const label = String(cell.row.raw ? (cell.row.raw as string[])[0] : '');
      if (label.startsWith('TOTAL')) {
        cell.cell.styles.fontStyle = 'bold';
        cell.cell.styles.fillColor = [230, 236, 250];
        cell.cell.styles.textColor = NAVY;
      }
      if (label.startsWith('(−)')) cell.cell.styles.textColor = [176, 32, 32];
    },
  });
  y = lastY() + 16;

  if (o.includeDetail && block.lines.length > 0) {
    doc.addPage();
    y = 40;
    doc.setFontSize(10);
    doc.setTextColor(...NAVY);
    doc.text('Detalhamento por processo', 40, y);
    autoTable(doc, {
      startY: y + 8,
      head: [detailColumns],
      body: detailRows(block.lines),
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 3 },
      headStyles: { fillColor: NAVY, textColor: 255 },
      alternateRowStyles: { fillColor: LIGHT_GRAY },
      margin: { left: 40, right: 40 },
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    const height = doc.internal.pageSize.getHeight();
    doc.setFontSize(7.5);
    doc.setTextColor(130);
    doc.text(`Emitido em ${issuedAt()}  ·  página ${p}/${pages}`, 40, height - 30);
    doc.text(NOTE, 40, height - 20);
  }

  if (base64) return doc.output('datauristring').split(',')[1] ?? '';
  doc.save(`${reportFileName(block, o.fileSuffix)}.pdf`);
  return '';
}

/** PDF e Excel em base64, para seguirem anexados no e-mail. */
export function reportsBase64(block: ReportBlock, o: ReportOptions) {
  return {
    fileName: reportFileName(block, o.fileSuffix),
    pdf: buildPdf(block, o, true),
    excel: buildExcel(block, o, true),
  };
}

export function downloadReport(block: ReportBlock, format: 'pdf' | 'excel', o: ReportOptions) {
  if (format === 'excel') buildExcel(block, o);
  else buildPdf(block, o);
}
