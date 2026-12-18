import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadFile } from '@/lib/download';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import { api, errorMessage } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { useAuth } from '@/stores/auth';
import { cn } from '@/lib/utils';
import { paramsOf, useReportsContext, type Filters } from './reportFilters';

type Dimension = 'client' | 'partner' | 'policy' | 'state';

const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: 'client', label: 'Por cliente' },
  { value: 'partner', label: 'Por parceiro' },
  { value: 'policy', label: 'Por apólice' },
  { value: 'state', label: 'Por estado' },
];

interface RankingRow {
  key: string;
  label: string;
  position: number;
  percent: number;
  insuredUsd: number;
  premiumClientUsd: number;
  premiumClientBrl: number;
  premiumInsurerUsd: number;
  partnerCommissionUsd: number;
  irbUsd: number;
  irbBrl: number;
  resultUsd: number;
  processes: number;
  clients: number;
}

interface RankingData {
  from: string;
  to: string;
  rows: RankingRow[];
  totals: Omit<RankingRow, 'key' | 'label' | 'position'>;
  missingRates: number;
}

/** Rankings a partir das averbações definitivas do período, em dólar. */
export default function Rankings() {
  const { can } = useAuth();
  const { filters, invalidPeriod } = useReportsContext();
  const [dimension, setDimension] = useState<Dimension>('client');
  const [exporting, setExporting] = useState(false);

  async function exportXlsx() {
    setExporting(true);
    try {
      await downloadFile(
        `/reports/rankings/${dimension}/export`,
        paramsOf(filters),
        'ranking.xlsx',
        'Não foi possível gerar a planilha.',
      );
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border">
        <div className="flex items-center gap-1 overflow-x-auto">
          {DIMENSIONS.map((d) => (
            <button
              key={d.value}
              onClick={() => setDimension(d.value)}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-3.5 py-2 text-[13.5px] font-medium transition-colors',
                dimension === d.value
                  ? 'border-teal text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {d.label}
            </button>
          ))}
        </div>
        {can('report:export') && (
          <Button variant="outline" size="sm" className="mb-2" loading={exporting} disabled={invalidPeriod} onClick={exportXlsx}>
            <Download className="h-4 w-4" />
            Exportar Excel
          </Button>
        )}
      </div>

      {invalidPeriod ? null : <RankingTable dimension={dimension} filters={filters} />}
    </>
  );
}

// ---------------------------------------------------------------------------

function MissingRatesNotice({ count }: { count: number }) {
  if (!count) return null;
  return (
    <div className="mb-3 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/8 px-3 py-2 text-[13px] text-foreground">
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      {count} definitiva(s) em moeda diferente do dólar sem câmbio do dia cadastrado — aparecem
      zeradas. Importe a PTAX do período em Cadastros → Câmbio.
    </div>
  );
}


const th = 'px-3 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap';
const td = 'px-3 py-2 text-[13.5px] whitespace-nowrap';
const num = 'tabular text-right';


const RANKING_COLUMNS: Record<
  Dimension,
  { title: string; columns: (keyof RankingRow)[] }
> = {
  client: {
    title: 'Cliente',
    columns: ['percent', 'insuredUsd', 'premiumClientUsd', 'premiumInsurerUsd', 'resultUsd', 'irbUsd', 'processes'],
  },
  partner: {
    title: 'Parceiro',
    columns: ['percent', 'insuredUsd', 'premiumClientUsd', 'irbUsd', 'partnerCommissionUsd', 'resultUsd', 'processes', 'clients'],
  },
  policy: {
    title: 'Apólice',
    columns: ['percent', 'insuredUsd', 'premiumClientUsd', 'premiumClientBrl', 'irbUsd', 'irbBrl', 'processes'],
  },
  state: {
    title: 'Estado',
    columns: ['percent', 'insuredUsd', 'premiumClientUsd', 'premiumClientBrl', 'irbUsd', 'irbBrl', 'processes'],
  },
};

const COLUMN_LABEL: Partial<Record<keyof RankingRow, string>> = {
  percent: '% do prêmio',
  insuredUsd: 'I.S. US$',
  premiumClientUsd: 'Prêmio US$',
  premiumClientBrl: 'Prêmio R$',
  premiumInsurerUsd: 'Prêmio seg. US$',
  partnerCommissionUsd: 'Comissão US$',
  irbUsd: 'IRB US$',
  irbBrl: 'IRB R$',
  resultUsd: 'Resultado US$',
  processes: 'Processos',
  clients: 'Clientes',
};

function cellValue(key: keyof RankingRow, value: number) {
  if (key === 'processes' || key === 'clients') return value.toLocaleString('pt-BR');
  if (key === 'percent') return `${formatMoney(value)}%`;
  return formatMoney(value);
}

function RankingTable({ dimension, filters }: { dimension: Dimension; filters: Filters }) {
  const config = RANKING_COLUMNS[dimension];
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['reports', 'ranking', dimension, filters],
    queryFn: async () => {
      const { data } = await api.get(`/reports/rankings/${dimension}`, { params: paramsOf(filters) });
      return data as RankingData;
    },
  });

  if (isLoading) return <Panel><Loading /></Panel>;
  if (isError) return <Panel><LoadError message={errorMessage(error)} /></Panel>;
  if (!data || data.rows.length === 0) {
    return (
      <Panel>
        <EmptyState
          title="Nada para ranquear"
          description="Nenhuma definitiva emitida no período com esses filtros."
        />
      </Panel>
    );
  }

  return (
    <>
      <MissingRatesNotice count={data.missingRates} />
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border bg-surface-alt/60">
                <th className={cn(th, 'w-12 text-right')}>#</th>
                <th className={th}>{config.title}</th>
                {config.columns.map((c) => (
                  <th key={c} className={cn(th, 'text-right')}>
                    {COLUMN_LABEL[c]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key} className="border-b border-border last:border-0 hover:bg-surface-alt/50">
                  <td className={cn(td, num, 'text-muted-foreground')}>{r.position}</td>
                  <td className={cn(td, 'max-w-[320px] truncate font-medium')} title={r.label}>
                    {r.label}
                  </td>
                  {config.columns.map((c) => (
                    <td
                      key={c}
                      className={cn(
                        td,
                        num,
                        c === 'resultUsd' && (r[c] as number) < 0 && 'text-danger',
                        c === 'percent' && 'text-muted-foreground',
                      )}
                    >
                      {cellValue(c, r[c] as number)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border bg-surface-alt/60 font-semibold">
                <td className={td} colSpan={2}>
                  Total
                </td>
                {config.columns.map((c) => (
                  <td key={c} className={cn(td, num)}>
                    {cellValue(c, data.totals[c as keyof RankingData['totals']] as number)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </Panel>
    </>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">{children}</div>
  );
}
