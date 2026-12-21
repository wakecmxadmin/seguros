import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { EmptyState, Loading } from '@/components/ui/states';
import { DataTable, type Column } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { formatBrl, formatFraction } from './format';
import { ImportsList } from './ImportsList';
import { NewImportCard } from './NewImportCard';
import { competenceLabel, competenceOptions } from './spreadsheet-import';
import type { ImportSettings, PendingMovement, RateDivergence } from './types';

const TABS = ['nova', 'pendentes', 'divergencias', 'importacoes'] as const;
type TabKey = (typeof TABS)[number];

/** Importação do relatório mensal: upload, linhas sem cliente, divergências de taxa e histórico. */
export default function CommissionImport() {
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const canManage = can('commission_import:manage');
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('aba');
  const tab: TabKey = TABS.includes(rawTab as TabKey) ? (rawTab as TabKey) : 'nova';
  const rawCompetence = params.get('competencia') ?? '';
  const competence = /^\d{4}-\d{2}$/.test(rawCompetence) ? rawCompetence : '';

  const setParam = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );

  /** Cliente escolhido em cada linha pendente. */
  const [choices, setChoices] = useState<Record<string, string>>({});

  const { data: importedCompetences = [] } = useQuery({
    queryKey: ['sales-commissions', 'imported-competences'],
    queryFn: async () => (await api.get<string[]>('/sales-commissions/imports/competences')).data,
  });

  const { data: settings } = useQuery({
    queryKey: ['sales-commissions', 'settings'],
    queryFn: async () => (await api.get<ImportSettings>('/sales-commissions/import-settings')).data,
  });

  const { data: overview, isLoading } = useQuery({
    queryKey: ['sales-commissions', 'overview', competence],
    enabled: !!competence,
    queryFn: async () =>
      (
        await api.get<{ pending: PendingMovement[]; divergences: RateDivergence[] }>(
          '/sales-commissions/import-overview',
          { params: { competence } },
        )
      ).data,
  });
  const pending = overview?.pending ?? [];
  const divergences = overview?.divergences ?? [];

  const { data: clients = [] } = useQuery({
    queryKey: ['sales-commissions', 'client-options'],
    queryFn: async () =>
      (await api.get<{ id: string; name: string }[]>('/sales-commissions/client-options')).data,
  });

  const link = useMutation({
    mutationFn: async (movement: PendingMovement) => {
      const clientId = choices[movement.id];
      if (!clientId) throw new Error('Escolha o cliente para vincular esta linha.');
      return (await api.post<{ linked: number }>(`/sales-commissions/movements/${movement.id}/link`, { clientId }))
        .data.linked;
    },
    onSuccess: (count) => {
      toast.success(`${count} linha(s) vinculada(s). Painéis e relatórios foram atualizados.`);
      queryClient.invalidateQueries({ queryKey: ['sales-commissions'] });
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível vincular a linha.')),
  });

  const pendingColumns: Column<PendingMovement>[] = [
    { key: 'process', header: 'Processo', render: (m) => m.process ?? '—' },
    {
      key: 'name',
      header: 'Nome no arquivo',
      render: (m) => (
        <span className="block max-w-72 truncate" title={m.clientNameInFile ?? ''}>
          {m.clientNameInFile ?? '—'}
        </span>
      ),
    },
    { key: 'profit', header: 'Profit', numeric: true, render: (m) => formatBrl(m.profitBrl) },
    {
      key: 'client',
      header: 'Cliente',
      width: '280px',
      render: (m) => (
        <Select
          value={choices[m.id] ?? ''}
          onChange={(e) => setChoices((c) => ({ ...c, [m.id]: e.target.value }))}
          aria-label={`Cliente para o processo ${m.process ?? ''}`}
          disabled={!canManage}
        >
          <option value="">Escolher cliente</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'action',
            header: 'Ação',
            numeric: true,
            render: (m: PendingMovement) => (
              <Button size="sm" disabled={!choices[m.id] || link.isPending} onClick={() => link.mutate(m)}>
                <Link2 className="h-4 w-4" /> Vincular
              </Button>
            ),
          },
        ]
      : []),
  ];

  const divergenceColumns: Column<RateDivergence>[] = [
    { key: 'process', header: 'Processo', render: (d) => d.process ?? '—' },
    { key: 'client', header: 'Cliente', render: (d) => d.client },
    { key: 'implied', header: 'Taxa implícita', numeric: true, render: (d) => formatFraction(d.impliedRate, 4) },
    { key: 'policy', header: 'Taxa da apólice', numeric: true, render: (d) => formatFraction(d.policyRate, 4) },
    {
      key: 'diff',
      header: 'Diferença (p.p.)',
      numeric: true,
      render: (d) => <span className="text-warning">{formatFraction(d.differencePoints, 4)}</span>,
    },
  ];

  return (
    <Page
      title="Importação"
      description={
        !competence
          ? 'Selecione uma competência para visualizar ou importar relatórios.'
          : tab === 'nova'
            ? `Envie o relatório mensal de cargas averbadas — competência ${competenceLabel(competence)}.`
            : tab === 'importacoes'
              ? 'Histórico dos relatórios já importados.'
              : `Linhas aguardando vínculo e conferência de apólice — competência ${competenceLabel(competence)}.`
      }
      actions={
        <div className="w-64">
          <label htmlFor="competence" className="field-label">
            Competência
          </label>
          <Select id="competence" value={competence} onChange={(e) => setParam('competencia', e.target.value)}>
            <option value="" disabled>
              Selecione a competência
            </option>
            {competenceOptions().map((o) => {
              const imported = importedCompetences.includes(o.value);
              return (
                <option key={o.value} value={o.value} disabled={imported}>
                  {o.label}
                  {imported ? ' — já importado' : ''}
                </option>
              );
            })}
          </Select>
        </div>
      }
    >
      <Tabs value={tab} onValueChange={(v) => setParam('aba', v)}>
        <TabsList>
          <TabsTrigger value="nova">Nova importação</TabsTrigger>
          <TabsTrigger value="pendentes">
            Linhas não identificadas
            {pending.length > 0 && <Badge variant="warning">{pending.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="divergencias">
            Divergências de taxa
            {divergences.length > 0 && <Badge>{divergences.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="importacoes">Relatórios importados</TabsTrigger>
        </TabsList>

        <TabsContent value="nova">
          {canManage ? (
            <NewImportCard competence={competence} settings={settings} />
          ) : (
            <div className="rounded-lg border border-border bg-surface shadow-card">
              <EmptyState title="Apenas administradores podem importar relatórios." />
            </div>
          )}
        </TabsContent>

        <TabsContent value="pendentes">
          <div className="rounded-lg border border-border bg-surface shadow-card">
            {isLoading ? (
              <Loading />
            ) : pending.length === 0 ? (
              <EmptyState
                title="Nenhuma linha aguardando vínculo nesta competência."
                description={competence ? undefined : 'Selecione uma competência acima.'}
              />
            ) : (
              <DataTable columns={pendingColumns} rows={pending} rowKey={(m) => m.id} />
            )}
          </div>
        </TabsContent>

        <TabsContent value="divergencias">
          <div className="rounded-lg border border-border bg-surface shadow-card">
            <p className="border-b border-border p-4 text-[13.5px] text-muted-foreground">
              Taxa de compra implícita = A Pagar Seguradora USD AGRAVO ÷ valor da carga USD. Divergências
              acima de 0,01 ponto percentual frente à apólice do cliente. Informativo: não altera o cálculo
              da comissão.
            </p>
            {isLoading ? (
              <Loading />
            ) : divergences.length === 0 ? (
              <EmptyState title="Nenhuma divergência de taxa nesta competência." />
            ) : (
              <DataTable
                columns={divergenceColumns}
                rows={divergences}
                rowKey={(d) => `${d.process}-${d.client}-${d.impliedRate}`}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="importacoes">
          <ImportsList canManage={canManage} />
        </TabsContent>
      </Tabs>
    </Page>
  );
}
