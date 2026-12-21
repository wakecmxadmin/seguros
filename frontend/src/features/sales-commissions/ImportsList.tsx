import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import { DataTable, type Column } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { competenceLabel } from './spreadsheet-import';
import type { ImportRow, ImportStatus } from './types';

const STATUS_LABEL: Record<ImportStatus, string> = {
  PROCESSING: 'processando',
  PENDING_LINK: 'pendente de vínculo',
  COMPLETED: 'concluída',
  ERROR: 'erro',
};

/** Histórico de relatórios importados; o admin pode excluir (competência não travada). */
export function ImportsList({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<ImportRow | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['sales-commissions', 'imports'],
    queryFn: async () => (await api.get<ImportRow[]>('/sales-commissions/imports')).data,
  });

  const remove = useMutation({
    mutationFn: (row: ImportRow) => api.delete(`/sales-commissions/imports/${row.id}`),
    onSuccess: () => {
      setTarget(null);
      toast.success('Importação excluída — movimentos e comissões da competência foram removidos.');
      queryClient.invalidateQueries({ queryKey: ['sales-commissions'] });
    },
    onError: (e) => toast.error(errorMessage(e, 'Não foi possível excluir a importação.')),
  });

  const columns: Column<ImportRow>[] = [
    { key: 'competence', header: 'Competência', render: (r) => competenceLabel(r.competence) },
    {
      key: 'file',
      header: 'Arquivo',
      render: (r) => (
        <span className="block max-w-72 truncate" title={r.fileName ?? ''}>
          {r.fileName ?? '—'}
        </span>
      ),
    },
    { key: 'total', header: 'Linhas', numeric: true, render: (r) => r.totalRows },
    { key: 'linked', header: 'Vinculadas', numeric: true, render: (r) => r.linkedRows },
    {
      key: 'pending',
      header: 'Pendentes',
      numeric: true,
      render: (r) =>
        r.pendingRows > 0 ? (
          <Link
            to={`/commission-import?aba=pendentes&competencia=${r.competence}`}
            className="text-warning underline-offset-4 hover:underline"
          >
            {r.pendingRows} resolver
          </Link>
        ) : (
          0
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge variant={r.status === 'PENDING_LINK' ? 'warning' : r.status === 'ERROR' ? 'danger' : 'neutral'}>
          {STATUS_LABEL[r.status]}
        </Badge>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'action',
            header: 'Ação',
            numeric: true,
            render: (r: ImportRow) => (
              <Button
                variant="outline"
                size="sm"
                className="text-danger"
                disabled={remove.isPending}
                onClick={() => setTarget(r)}
              >
                <Trash2 className="h-4 w-4" /> Excluir
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="rounded-lg border border-border bg-surface shadow-card">
      <p className="border-b border-border p-4 text-[13.5px] text-muted-foreground">
        {canManage
          ? 'Somente administradores podem excluir. A exclusão remove os movimentos e as comissões da competência — não é permitida se o fechamento já estiver aprovado ou pago.'
          : 'Histórico de relatórios importados. A exclusão é restrita a administradores.'}
      </p>
      {isLoading ? (
        <Loading />
      ) : isError ? (
        <LoadError message={errorMessage(error)} />
      ) : !data?.length ? (
        <EmptyState title="Nenhum relatório importado até agora." />
      ) : (
        <DataTable columns={columns} rows={data} rowKey={(r) => r.id} />
      )}

      {target && (
        <ConfirmDialog
          destructive
          title="Excluir importação?"
          description={`Serão apagados os ${target.totalRows} movimentos e todas as comissões da competência ${competenceLabel(target.competence)}. Esta ação não pode ser desfeita.`}
          confirmLabel="Excluir definitivamente"
          loading={remove.isPending}
          onConfirm={() => remove.mutate(target)}
          onCancel={() => setTarget(null)}
        />
      )}
    </div>
  );
}
