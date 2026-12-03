import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Loading, LoadError } from '@/components/ui/states';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { Modal, QuoteKind, QuotePosition, QuoteStatus } from '@/lib/enums';
import logo from '@/assets/logo.jpeg';

interface ExportRow {
  process: number | null;
  number: number;
  issueDate: string;
  reference: string;
  client: string;
  insurer: string;
  kind: keyof typeof QuoteKind;
  modal: keyof typeof Modal;
  status: keyof typeof QuoteStatus;
  position: keyof typeof QuotePosition;
  currency: string;
  insuredAmount: number;
  premiumClient: number;
}

/** Rótulos dos filtros que vieram na URL, para o cabeçalho do relatório. */
function describeFilters(params: URLSearchParams) {
  const parts: string[] = [];
  const range = (label: string, from: string | null, to: string | null) => {
    if (from || to) parts.push(`${label} ${from ? formatDate(from) : '…'} a ${to ? formatDate(to) : '…'}`);
  };
  const status = params.get('status') as keyof typeof QuoteStatus | null;
  const kind = params.get('kind') as keyof typeof QuoteKind | null;
  const modal = params.get('modal') as keyof typeof Modal | null;
  const position = params.get('position') as keyof typeof QuotePosition | null;
  if (status) parts.push(QuoteStatus[status]);
  if (kind) parts.push(QuoteKind[kind]);
  if (modal) parts.push(Modal[modal]);
  if (position) parts.push(QuotePosition[position]);
  range('Emissão', params.get('from'), params.get('to'));
  range('Embarque', params.get('shipFrom'), params.get('shipTo'));
  if (params.get('search')) parts.push(`Busca: “${params.get('search')}”`);
  return parts.length ? parts.join(' · ') : 'Todas as cotações';
}

/**
 * Lista de cotações para imprimir ou salvar em PDF, com os mesmos filtros da
 * tela (vêm na URL). Abre o diálogo de impressão assim que os dados chegam.
 */
export default function QuotesPrint() {
  const [params] = useSearchParams();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['quotes-print', params.toString()],
    queryFn: async () =>
      (await api.get('/quotes/export', { params: { ...Object.fromEntries(params), format: 'json' } }))
        .data as { rows: ExportRow[]; total: number; truncated: boolean },
  });

  // Com os dados na tela, já abre a impressão — o caminho mais curto até o PDF.
  useEffect(() => {
    if (data?.rows.length) {
      const timer = setTimeout(() => window.print(), 300);
      return () => clearTimeout(timer);
    }
  }, [data]);

  return (
    <div className="min-h-screen bg-surface-alt print:bg-white">
      <style>{'@page { size: A4 landscape; margin: 12mm; }'}</style>

      <div className="mx-auto flex max-w-[1400px] items-center justify-between px-4 py-4 print:hidden">
        <p className="text-[13px] text-muted-foreground">
          Escolha “Salvar como PDF” na janela de impressão para gerar o arquivo.
        </p>
        <Button onClick={() => window.print()} disabled={!data?.rows.length}>
          <Printer className="h-4 w-4" />
          Imprimir
        </Button>
      </div>

      <div className="mx-auto max-w-[1400px] bg-white px-8 py-8 text-[10.5px] text-black shadow-card print:max-w-none print:p-0 print:shadow-none">
        {isLoading ? (
          <Loading />
        ) : isError ? (
          <LoadError message={errorMessage(error)} />
        ) : data ? (
          <>
            <header className="mb-4 flex items-start justify-between border-b border-black/20 pb-3">
              <img src={logo} alt="Coomex" className="h-10 w-24 object-contain" />
              <div className="text-right">
                <h1 className="text-[15px] font-semibold uppercase tracking-wide">Relação de cotações</h1>
                <p className="mt-1">{describeFilters(params)}</p>
                <p className="text-black/60">
                  {data.total} {data.total === 1 ? 'cotação' : 'cotações'}
                  {data.truncated && ` (mostrando as ${data.rows.length} mais recentes)`} · gerado em{' '}
                  {new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                </p>
              </div>
            </header>

            {data.rows.length === 0 ? (
              <p className="py-10 text-center text-black/60">Nenhuma cotação com esses filtros.</p>
            ) : (
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-black/40 text-left align-bottom">
                    {['Processo', 'Emissão', 'Referência', 'Cliente', 'Seguradora', 'Operação', 'Situação', 'Posição'].map(
                      (h) => (
                        <th key={h} className="py-1.5 pr-2 font-semibold">
                          {h}
                        </th>
                      ),
                    )}
                    <th className="py-1.5 pr-2 text-right font-semibold">I.S.</th>
                    <th className="py-1.5 text-right font-semibold">Prêmio</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.number} className="border-b border-black/10 align-top [break-inside:avoid]">
                      <td className="tabular py-1 pr-2 font-medium">{r.process ?? `Cot. ${r.number}`}</td>
                      <td className="tabular py-1 pr-2">{formatDate(r.issueDate)}</td>
                      <td className="max-w-[150px] truncate py-1 pr-2">{r.reference}</td>
                      <td className="max-w-[220px] truncate py-1 pr-2">{r.client}</td>
                      <td className="max-w-[130px] truncate py-1 pr-2">{r.insurer}</td>
                      <td className="py-1 pr-2">
                        {QuoteKind[r.kind]} · {Modal[r.modal]}
                      </td>
                      <td className="py-1 pr-2">{QuoteStatus[r.status]}</td>
                      <td className="py-1 pr-2">{QuotePosition[r.position]}</td>
                      <td className="tabular whitespace-nowrap py-1 pr-2 text-right">
                        {formatMoney(r.insuredAmount)} {r.currency}
                      </td>
                      <td className="tabular whitespace-nowrap py-1 text-right">{formatMoney(r.premiumClient)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
