import { escapeHtml } from './commission-utils';

/**
 * HTML dos e-mails do comissionamento. Estilos inline (clientes de e-mail ignoram CSS
 * externo) e a mesma estrutura dos templates do Coomex Hub.
 */

const NAVY = '#0D1B3D';

const th = `color:#ffffff;font-size:12px;padding:8px 6px;vertical-align:top;`;
const td = `color:#0f172a;font-size:13px;padding:8px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top;word-wrap:break-word;`;

function frame(preview: string, header: string, body: string) {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(preview)}</title></head>
<body style="margin:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;margin:24px auto">
${header}
<tr><td style="padding:24px">${body}</td></tr>
</table></td></tr></table></body></html>`;
}

export interface ReportEmailData {
  name: string;
  company: string;
  competence: string;
  total: string;
  items: { process: string; client: string; value: string }[];
}

/** Relatório individual de comissões, com o PDF e a planilha em anexo. */
export function reportEmail(d: ReportEmailData) {
  const header = `<tr><td style="background:${NAVY};padding:24px">
    <h1 style="color:#ffffff;font-size:20px;margin:0">${escapeHtml(d.company)}</h1>
    <p style="color:#c7d2fe;font-size:13px;margin:4px 0 0">Relatório de comissões — ${escapeHtml(d.competence)}</p>
  </td></tr>`;

  const rows = d.items
    .map(
      (i) => `<tr>
        <td style="${td}">${escapeHtml(i.process)}</td>
        <td style="${td}">${escapeHtml(i.client)}</td>
        <td style="${td}text-align:right">${escapeHtml(i.value)}</td></tr>`,
    )
    .join('');

  const body = `
    <p style="font-size:15px;color:${NAVY};margin-top:0">Olá, ${escapeHtml(d.name)}!</p>
    <p style="font-size:14px;color:#334155">Segue o resumo das comissões apuradas em ${escapeHtml(d.competence)}. O relatório completo está anexado em PDF e Excel.</p>
    <div style="background:#f8fafc;border-radius:10px;padding:16px;margin:16px 0">
      <p style="font-size:12px;color:#64748b;margin:0">Total a receber</p>
      <p style="font-size:24px;font-weight:bold;color:${NAVY};margin:4px 0 0">${escapeHtml(d.total)}</p>
      <p style="font-size:12px;color:#64748b;margin:8px 0 0">${d.items.length} processo(s)</p>
    </div>
    ${
      rows
        ? `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;table-layout:fixed">
      <thead><tr style="background:${NAVY}">
        <th align="left" style="${th}">Processo</th><th align="left" style="${th}">Cliente</th><th align="right" style="${th}">Valor</th>
      </tr></thead><tbody>${rows}</tbody></table>`
        : ''
    }`;
  return frame(`Relatório de comissões — ${d.competence}`, header, body);
}

export interface ClosingSummaryData {
  competence: string;
  total: string;
  items: { name: string; tier: string; processes: number; value: string }[];
}

/** Resumo enviado ao financeiro quando o fechamento é aprovado. */
export function closingSummaryEmail(d: ClosingSummaryData) {
  const rows = d.items
    .map(
      (i) => `<tr>
        <td align="left" style="${td}">${escapeHtml(i.name)}</td>
        <td align="left" style="${td}">${escapeHtml(i.tier)}</td>
        <td align="right" style="${td}text-align:right">${i.processes}</td>
        <td align="right" style="${td}text-align:right;font-weight:700">${escapeHtml(i.value)}</td></tr>`,
    )
    .join('');

  const body = `
    <h1 style="color:${NAVY};font-size:20px;margin-top:0">Fechamento de comissões aprovado</h1>
    <p style="color:#334155;font-size:14px">O fechamento de ${escapeHtml(d.competence)} foi aprovado. Abaixo, o valor a pagar para cada comercial.</p>
    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;table-layout:fixed">
      <colgroup><col width="32%"><col width="25%"><col width="17%"><col width="26%"></colgroup>
      <thead><tr style="background:${NAVY}">
        <th align="left" style="${th}">Comercial</th><th align="left" style="${th}">Classificação</th>
        <th align="right" style="${th}">Processos</th><th align="right" style="${th}">A pagar</th>
      </tr></thead><tbody>${rows}</tbody></table>
    <hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0">
    <p style="color:${NAVY};font-size:16px;font-weight:700">Total a pagar: ${escapeHtml(d.total)}</p>`;
  return frame(`Fechamento aprovado — ${d.competence}`, '', body);
}
