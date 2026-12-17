import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  Plus,
} from 'lucide-react';
import { Page } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { Modal, QuoteKind, QuotePosition, QuoteStatus } from '@/lib/enums';
import { useAuth } from '@/stores/auth';
import { useSessionState } from '@/lib/use-session-state';
import { Pagination } from '@/components/ui/pagination';
import { ExportMenu, type ExportFormat } from '@/components/ui/export-menu';
import { downloadFile } from '@/lib/download';
import { toast } from 'sonner';
import { Kpi, KpiGroup } from '@/components/ui/kpi';
import {
  chipsNotInQuick,
  FilterChips,
  FilterTrigger,
  ListToolbar,
  QuickFilterPills,
  removeChip,
  SearchPill,
  toggleQuickFilter,
  type QuickFilter,
} from '@/components/ui/list-toolbar';
import {
  activeFilterChips,
  EMPTY_FILTERS,
  filtersToParams,
  QuoteFiltersPopover,
  type QuoteFilters,
} from './QuoteFiltersPopover';

interface QuoteRow {
  id: string;
  number: number;
  /** Número do processo no SIGRA, quando a cotação aponta para um. */
  sigraId: number | null;
  reference: string | null;
  kind: keyof typeof QuoteKind;
  status: keyof typeof QuoteStatus;
  position: keyof typeof QuotePosition;
  issueDate: string;
  pendingLimitDate: string | null;
  insuredAmount: string;
  premiumClient: string;
  modal: keyof typeof Modal;
  client: { id: string; legalName: string; tradeName: string | null };
  partner: { id: string; legalName: string; tradeName: string | null } | null;
  insurer: { id: string; legalName: string; tradeName: string | null } | null;
  salesperson: { id: string; name: string } | null;
  currency: { code: string } | null;
  policy: { number: string } | null;
}

/**
 * Cor por status — preserva a leitura que os usuários já têm do legado
 * (amarelo/rosa/branco), trocando a linha inteira colorida por badge + faixa
 * na borda, que mantém o contraste do texto.
 */
/** Teto de linhas por exportação — o mesmo do backend (`QuotesService.EXPORT_LIMIT`). */
const EXPORT_LIMIT = 10_000;

export const STATUS_STYLE = {
  QUOTE: { variant: 'quote' as const, accent: 'hsl(var(--status-quote))' },
  PROVISIONAL: { variant: 'provisional' as const, accent: 'hsl(var(--status-provisional))' },
  FINAL: { variant: 'final' as const, accent: 'hsl(var(--status-final))' },
};

/** Posição comercial como texto colorido ao lado do badge de status — mantém a linha única. */
const POSITION_TEXT: Record<string, string> = {
  OPEN_PROPOSAL: 'text-warning',
  APPROVED: 'text-success',
  REJECTED: 'text-danger',
  PENDING: 'text-warning',
};

/**
 * Importação x exportação: cor (azul x laranja) e direção da seta diferentes,
 * para distinguir de relance — e sem depender só da cor.
 */
const KIND_STYLE = {
  IMPORT: { label: 'Impo', variant: 'import' as const, Icon: ArrowDownToLine },
  EXPORT: { label: 'Expo', variant: 'export' as const, Icon: ArrowUpFromLine },
};

export function KindBadge({ kind }: { kind: keyof typeof QuoteKind }) {
  const { label, variant, Icon } = KIND_STYLE[kind];
  return (
    <Badge variant={variant} className="gap-1 pl-2">
      <Icon className="h-3 w-3" />
      {label}
    </Badge>
  );
}

export default function QuoteList() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const { user } = useAuth();

  // Busca, filtros e paginação ficam salvos na sessão, por usuário: sair da tela
  // e voltar mantém a lista como a pessoa deixou.
  const [view, setView] = useSessionState(`quotes-list-v2:${user?.id ?? 'anon'}`, {
    search: '',
    // Abre só nas cotações ainda não averbadas: o que já virou provisória/definitiva
    // "desce" para Averbações (provisórias únicas têm uma cotação mãe, não uma por processo).
    filters: { ...EMPTY_FILTERS, status: 'QUOTE' },
    page: 1,
    perPage: 50 as number,
  });
  const { search, filters, page, perPage } = view;
  const setSearch = (value: string) => setView((v) => ({ ...v, search: value, page: 1 }));
  const setPage = (value: number) => setView((v) => ({ ...v, page: value }));
  const setPerPage = (value: number) => setView((v) => ({ ...v, perPage: value, page: 1 }));

  const chips = activeFilterChips(filters);
  const hasFilters = chips.length > 0;

  function applyFilters(next: QuoteFilters) {
    setView((v) => ({ ...v, filters: next, page: 1 }));
  }

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['quotes', search, filters, page, perPage],
    queryFn: async () => {
      const { data } = await api.get('/quotes', {
        params: {
          ...(search ? { search } : {}),
          ...filtersToParams(filters),
          page,
          perPage,
        },
      });
      return data as { items: QuoteRow[]; total: number; page: number; pages: number };
    },
    // Mantém a página anterior na tela enquanto a próxima carrega — sem piscar vazio.
    placeholderData: keepPreviousData,
  });

  // Página salva que deixou de existir (a lista encolheu): vai para a última.
  useEffect(() => {
    if (data && data.pages > 0 && page > data.pages) setPage(data.pages);
  }, [data, page]);

  const { data: summary } = useQuery({
    queryKey: ['quotes-summary'],
    queryFn: async () => {
      const { data } = await api.get('/quotes/summary');
      return data as {
        open: number;
        approved: number;
        overduePendingLimit: number;
        month: {
          import: number;
          export: number;
          provisional: number;
          final: number;
          clients: number;
          total: number;
        };
        totals: { quote: number; import: number; export: number; provisional: number; final: number };
      };
    },
  });

  const items = data?.items ?? [];

  // Mês corrente, para os indicadores "emitidos no mês" e o filtro que eles aplicam.
  const now = new Date();
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const thisMonth = {
    issueFrom: iso(new Date(now.getFullYear(), now.getMonth(), 1)),
    issueTo: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
  const monthName = now.toLocaleDateString('pt-BR', { month: 'long' });

  /**
   * Filtros rápidos — os recortes mais usados, a um clique. Cada um liga/desliga
   * os campos que controla; o painel de Filtros continua para o resto.
   */
  const quickFilters: QuickFilter<QuoteFilters>[] = [
    {
      label: 'Impo',
      fields: ['kind'],
      active: filters.kind === 'IMPORT',
      set: { kind: 'IMPORT' },
      count: summary?.totals.import,
      dot: 'bg-kind-import',
    },
    {
      label: 'Expo',
      fields: ['kind'],
      active: filters.kind === 'EXPORT',
      set: { kind: 'EXPORT' },
      count: summary?.totals.export,
      dot: 'bg-kind-export',
    },
    {
      label: 'Em aberto',
      fields: ['status'],
      active: filters.status === 'QUOTE',
      set: { status: 'QUOTE' },
      count: summary?.totals.quote,
      dot: 'bg-quote',
    },
    {
      label: 'Provisórias',
      fields: ['status'],
      active: filters.status === 'PROVISIONAL',
      set: { status: 'PROVISIONAL' },
      count: summary?.totals.provisional,
      dot: 'bg-provisional',
    },
    {
      label: 'Definitivas',
      fields: ['status'],
      active: filters.status === 'FINAL',
      set: { status: 'FINAL' },
      count: summary?.totals.final,
      dot: 'bg-final',
    },
    {
      label: 'Este mês',
      fields: ['issueFrom', 'issueTo'],
      active: filters.issueFrom === thisMonth.issueFrom && filters.issueTo === thisMonth.issueTo,
      set: thisMonth,
      count: summary?.month.total,
    },
  ];

  const visibleChips = chipsNotInQuick(chips, quickFilters);

  /** Exporta a lista inteira (não só a página) com a busca e os filtros ativos. */
  async function exportList(format: ExportFormat) {
    const params: Record<string, string> = {
      ...(search ? { search } : {}),
      ...filtersToParams(filters),
    };
    if (format === 'pdf') {
      window.open(`/print/quotes?${new URLSearchParams(params)}`, '_blank', 'noopener');
      return;
    }
    try {
      const response = await downloadFile('/quotes/export', { ...params, format }, `cotacoes.${format}`);
      const total = Number(response.headers['x-total-count'] ?? 0);
      if (total > EXPORT_LIMIT) {
        toast.warning(
          `Exportadas as ${EXPORT_LIMIT.toLocaleString('pt-BR')} cotações mais recentes de ${total.toLocaleString('pt-BR')}. Refine os filtros para ver o resto.`,
        );
      }
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  const columns: Column<QuoteRow>[] = [
    {
      key: 'number',
      header: 'Processo',
      width: '96px',
      render: (row) =>
        row.sigraId ? (
          <span className="tabular font-medium">{row.sigraId}</span>
        ) : (
          // Sem processo SIGRA vinculado: mostra o nº interno, apagado, para a linha não ficar sem identificação.
          <span className="tabular text-muted-foreground" title="Sem processo SIGRA vinculado">
            Cot. {row.number}
          </span>
        ),
    },
    {
      key: 'issueDate',
      header: 'Emissão',
      width: '92px',
      render: (row) => (
        <span className="tabular text-muted-foreground">{formatDate(row.issueDate)}</span>
      ),
    },
    {
      key: 'reference',
      header: 'Referência',
      width: '120px',
      render: (row) =>
        row.reference ? (
          <span className="block max-w-[120px] truncate" title={row.reference}>
            {row.reference}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'client',
      header: 'Cliente',
      render: (row) => {
        const client = row.client.tradeName || row.client.legalName;
        const partner = row.partner && (row.partner.tradeName || row.partner.legalName);
        return (
          <span
            className="block max-w-[260px] truncate"
            title={partner ? `${client} — via ${partner}` : client}
          >
            {client}
          </span>
        );
      },
    },
    {
      key: 'insurer',
      header: 'Seguradora',
      render: (row) =>
        row.insurer ? (
          <span className="block max-w-[150px] truncate">
            {row.insurer.tradeName || row.insurer.legalName}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'kind',
      header: 'Tipo',
      render: (row) => (
        <span
          className="inline-flex items-center gap-2 whitespace-nowrap"
          title={`${QuoteKind[row.kind]} · ${Modal[row.modal]}`}
        >
          <KindBadge kind={row.kind} />
          <span className="text-[12.5px] text-muted-foreground">{Modal[row.modal]}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      // Só a posição comercial; o status (cotação/provisória/definitiva) já aparece
      // na faixa colorida da borda da linha.
      render: (row) => (
        <span
          className={`whitespace-nowrap ${POSITION_TEXT[row.position] ?? 'text-muted-foreground'}`}
          title={`${QuoteStatus[row.status]} · ${QuotePosition[row.position]}`}
        >
          {QuotePosition[row.position]}
        </span>
      ),
    },
    {
      key: 'salesperson',
      header: 'Vendedor',
      render: (row) =>
        row.salesperson ? (
          <span className="block max-w-[130px] truncate" title={row.salesperson.name}>
            {row.salesperson.name}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'insuredAmount',
      header: 'I.S.',
      numeric: true,
      render: (row) => (
        <span>
          {formatMoney(row.insuredAmount)}
          <span className="ml-1 text-[12px] text-muted-foreground">{row.currency?.code}</span>
        </span>
      ),
    },
    {
      key: 'premium',
      header: 'Prêmio',
      numeric: true,
      render: (row) => formatMoney(row.premiumClient),
    },
    {
      key: 'policy',
      header: 'Apólice',
      render: (row) => row.policy?.number || <span className="text-muted-foreground">—</span>,
    },
    {
      key: 'pending',
      header: 'Limite',
      render: (row) => {
        if (!row.pendingLimitDate) return <span className="text-muted-foreground">—</span>;
        const overdue = new Date(row.pendingLimitDate) < new Date();
        return (
          <span
            className={`tabular inline-flex items-center gap-1 ${overdue ? 'text-danger' : 'text-muted-foreground'}`}
          >
            {overdue && <AlertTriangle className="h-3.5 w-3.5" />}
            {formatDate(row.pendingLimitDate)}
          </span>
        );
      },
    },
  ];

  return (
    <Page
      title="Cotações"
      description="Processos de seguro de transporte, da proposta à averbação."
    >
      {/* Indicadores: cada um aplica o filtro correspondente — não é um dashboard decorativo. */}
      {summary && (
        <div className="mb-5 flex flex-wrap items-stretch gap-x-6 gap-y-3">
          {(summary.open > 0 || summary.overduePendingLimit > 0) && (
            <KpiGroup title="Pede ação">
              {summary.open > 0 && (
                <Kpi
                  value={summary.open}
                  label="aguardando decisão"
                  onClick={() =>
                    applyFilters({ ...EMPTY_FILTERS, status: 'QUOTE', position: 'OPEN_PROPOSAL' })
                  }
                />
              )}
              {summary.overduePendingLimit > 0 && (
                <Kpi value={summary.overduePendingLimit} label="com prazo vencido" tone="danger" />
              )}
            </KpiGroup>
          )}

          <KpiGroup title={`Emitidos em ${monthName}`}>
            <Kpi
              value={summary.month.import}
              label="importações"
              tone="import"
              onClick={() => applyFilters({ ...EMPTY_FILTERS, ...thisMonth, kind: 'IMPORT' })}
            />
            <Kpi
              value={summary.month.export}
              label="exportações"
              tone="export"
              onClick={() => applyFilters({ ...EMPTY_FILTERS, ...thisMonth, kind: 'EXPORT' })}
            />
            <Kpi
              value={summary.month.provisional}
              label="provisórias"
              tone="provisional"
              onClick={() => applyFilters({ ...EMPTY_FILTERS, ...thisMonth, status: 'PROVISIONAL' })}
            />
            <Kpi
              value={summary.month.final}
              label="definitivas"
              tone="final"
              onClick={() => applyFilters({ ...EMPTY_FILTERS, ...thisMonth, status: 'FINAL' })}
            />
            <Kpi value={summary.month.clients} label="clientes atendidos" />
          </KpiGroup>
        </div>
      )}

      <ListToolbar
        left={
          <>
            <QuoteFiltersPopover value={filters} onApply={applyFilters}>
              <FilterTrigger count={chips.length} />
            </QuoteFiltersPopover>
            <QuickFilterPills items={quickFilters} onToggle={(q) => applyFilters(toggleQuickFilter(filters, q))} />
            <FilterChips
              chips={visibleChips}
              onRemove={(chip) => applyFilters(removeChip(filters, chip))}
              onClearAll={() => applyFilters(EMPTY_FILTERS)}
              showClearAll={chips.length > 1}
            />
          </>
        }
        right={
          <>
            <SearchPill
              value={search}
              onChange={setSearch}
              placeholder="Buscar por processo, cliente, referência ou fatura"
            />
            {can('report:export') && <ExportMenu onExport={exportList} />}
            {can('quote:create') && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button className="h-9 shrink-0 rounded-full px-3.5">
                    <Plus className="h-4 w-4" />
                    Nova cotação
                    <ChevronDown className="-mr-0.5 h-3.5 w-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[168px] rounded-2xl p-1.5">
                  <DropdownMenuItem
                    className="rounded-full px-3"
                    onSelect={() => navigate('/quotes/new?kind=IMPORT')}
                  >
                    <ArrowDownToLine />
                    Importação
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="rounded-full px-3"
                    onSelect={() => navigate('/quotes/new?kind=EXPORT')}
                  >
                    <ArrowUpFromLine />
                    Exportação
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">
        {isLoading ? (
          <Loading />
        ) : isError ? (
          <LoadError message={errorMessage(error)} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Nenhuma cotação encontrada"
            description={
              search || hasFilters
                ? 'Ajuste a busca ou os filtros.'
                : 'Crie a primeira cotação de importação ou exportação.'
            }
            action={
              can('quote:create') && !search && !hasFilters ? (
                <Button onClick={() => navigate('/quotes/new?kind=IMPORT')}>
                  <Plus className="h-4 w-4" />
                  Nova cotação
                </Button>
              ) : undefined
            }
          />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(r) => r.id}
            rowAccent={(r) => STATUS_STYLE[r.status].accent}
            dense
            onRowClick={(r) => navigate(`/quotes/${r.id}`)}
          />
        )}
      </div>

      {data && items.length > 0 && (
        <Pagination
          page={page}
          pages={data.pages}
          total={data.total}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={setPerPage}
          noun={['processo', 'processos']}
        />
      )}
    </Page>
  );
}
