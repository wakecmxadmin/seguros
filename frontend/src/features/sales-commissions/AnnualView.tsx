import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { EmptyState, Loading } from '@/components/ui/states';
import { DataTable, type Column } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatBrl } from './format';
import { competenceLabel } from './spreadsheet-import';
import { CLOSING_STATUS_LABEL, type AnnualMonth } from './types';

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Visão do consultor: o ano inteiro, mês a mês, com atalho para o detalhe de cada competência. */
export function AnnualView({ year, onSelect }: { year: number; onSelect: (competence: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ['sales-commissions', 'annual', year],
    queryFn: async () =>
      (await api.get<{ months: AnnualMonth[] }>('/sales-commissions/closing/annual', { params: { year } })).data,
  });

  const months = data?.months ?? [];
  const withValue = useMemo(() => months.filter((m) => m.processes > 0), [months]);
  const total = withValue.reduce((s, m) => s + m.total, 0);
  const best = withValue.reduce<AnnualMonth | null>((b, m) => (!b || m.total > b.total ? m : b), null);
  const average = withValue.length ? total / withValue.length : 0;
  const chart = months.map((m, i) => ({ month: MONTHS[i]!, total: m.total }));

  if (isLoading) return <Loading />;

  const columns: Column<AnnualMonth>[] = [
    { key: 'competence', header: 'Competência', render: (m) => <b>{competenceLabel(m.competence)}</b> },
    { key: 'processes', header: 'Processos', render: (m) => m.processes },
    {
      key: 'status',
      header: 'Situação',
      render: (m) => (m.status ? <Badge>{CLOSING_STATUS_LABEL[m.status]}</Badge> : '—'),
    },
    { key: 'total', header: 'Comissão', numeric: true, render: (m) => formatBrl(m.total) },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:grid-cols-3">
        <div>
          <p className="text-[12.5px] text-muted-foreground">Total de comissões em {year}</p>
          <p className="tabular mt-1 text-[20px] font-semibold text-navy">{formatBrl(total)}</p>
        </div>
        <div>
          <p className="text-[12.5px] text-muted-foreground">Média por competência</p>
          <p className="tabular mt-1 text-[20px] font-semibold">{formatBrl(average)}</p>
        </div>
        <div>
          <p className="text-[12.5px] text-muted-foreground">Melhor competência</p>
          <p className="tabular mt-1 text-[20px] font-semibold">
            {best ? `${competenceLabel(best.competence)} · ${formatBrl(best.total)}` : '—'}
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-surface p-5 shadow-card">
        <h3 className="mb-4 text-[14px] font-semibold">Minha performance em {year}</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="month" fontSize={12} stroke="hsl(var(--muted-foreground))" />
              <YAxis
                fontSize={12}
                stroke="hsl(var(--muted-foreground))"
                tickFormatter={(v: number) => v.toLocaleString('pt-BR', { notation: 'compact' })}
              />
              <Tooltip
                formatter={(v) => formatBrl(Number(v))}
                labelFormatter={(l) => `${l}/${year}`}
                cursor={{ fill: 'hsl(var(--surface-alt))' }}
              />
              <Bar dataKey="total" name="Comissão" fill="hsl(var(--navy))" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-surface shadow-card">
        <div className="px-4 pb-2 pt-4">
          <h3 className="text-[14px] font-semibold">Fechamentos de {year}</h3>
          <p className="text-[12.5px] text-muted-foreground">Clique em uma competência para ver os processos.</p>
        </div>
        {withValue.length === 0 ? (
          <EmptyState title={`Nenhuma comissão em ${year}.`} />
        ) : (
          <DataTable
            columns={columns}
            rows={[...withValue].reverse()}
            rowKey={(m) => m.competence}
            onRowClick={(m) => onSelect(m.competence)}
            summary={{ label: 'Total', cells: { total: formatBrl(total) } }}
          />
        )}
      </div>
    </div>
  );
}
