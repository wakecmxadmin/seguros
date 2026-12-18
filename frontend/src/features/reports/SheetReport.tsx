import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { TriangleAlert } from 'lucide-react';
import { DataGrid } from '@/components/ui/data-grid';
import { ExportMenu, type ExportFormat } from '@/components/ui/export-menu';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import { api, errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { useAuth } from '@/stores/auth';
import type { SheetData } from '@/lib/sheet';
import { paramsOf, useReportsContext } from './reportFilters';

/** Relatório em formato de planilha — tela e arquivos saem da mesma definição do backend. */
export default function SheetReport() {
  const { slug = '' } = useParams();
  const { can } = useAuth();
  if (!can('report:production')) return <Navigate to="/forbidden" replace />;
  // key: trocar de relatório recomeça ordenação, filtros e seleção da grade.
  return <Sheet key={slug} slug={slug} />;
}

function Sheet({ slug }: { slug: string }) {
  const { filters, invalidPeriod } = useReportsContext();
  const { can } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading, isError, error, isFetching } = useQuery({
    queryKey: ['reports', 'sheet', slug, filters],
    queryFn: async () => (await api.get(`/reports/sheets/${slug}`, { params: paramsOf(filters) })).data as SheetData,
    enabled: !invalidPeriod,
    placeholderData: keepPreviousData,
  });

  async function exportFile(format: ExportFormat) {
    try {
      await downloadFile(
        `/reports/sheets/${slug}/export`,
        { ...paramsOf(filters), format },
        `${slug}.${format}`,
        'Não foi possível gerar o arquivo.',
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (invalidPeriod) return null;
  if (isLoading) return <Loading />;
  if (isError) return <LoadError message={errorMessage(error)} />;
  if (!data) return null;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-foreground">{data.title}</h2>
          <p className="text-[13px] text-muted-foreground">
            {data.info.find(([label]) => label === 'Movimento de')?.join(': ')}
            {isFetching && ' · atualizando…'}
          </p>
        </div>
        {can('report:export') && <ExportMenu formats={['xlsx', 'csv', 'txt']} onExport={exportFile} />}
      </div>

      {data.notices.map((notice) => (
        <div
          key={notice}
          className="mb-3 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/8 px-3 py-2 text-[13px] text-foreground"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          {notice}
        </div>
      ))}

      {data.rows.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface shadow-card">
          <EmptyState title="Nada no período" description="Nenhum registro com esses filtros. Ajuste o período ou os filtros." />
        </div>
      ) : (
        <DataGrid
          columns={data.columns}
          rows={data.rows}
          totals={data.totals}
          totalsLabel={data.totalsLabel}
          onOpenRow={(row) => row._link && navigate(row._link)}
        />
      )}
    </>
  );
}
