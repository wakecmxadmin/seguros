import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Printer } from 'lucide-react';
import { useAuth } from '@/stores/auth';
import { Page } from '@/components/ui/page';
import { Badge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/ui/table';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import { Pagination } from '@/components/ui/pagination';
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
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { Modal } from '@/lib/enums';
import { useSessionState } from '@/lib/use-session-state';
import { cn } from '@/lib/utils';
import { KindBadge } from '../quotes/QuoteList';
import { EndorsementDrawer } from './EndorsementDrawer';
import { EndorsementSelectionDialog } from './EndorsementSelectionDialog';
import {
  DEFAULT_ENDORSEMENT_FILTERS,
  EMPTY_ENDORSEMENT_FILTERS,
  endorsementFilterChips,
  EndorsementFiltersPopover,
  endorsementFiltersToParams,
  type EndorsementFilters,
} from './EndorsementFilters';

type CompanyName = { legalName: string; tradeName: string | null };

export interface EndorsementRow {
  id: string;
  number: string;
  type: 'PROVISIONAL' | 'FINAL';
  position: 'PENDING' | 'FOLLOW_UP' | 'SETTLED' | 'CANCELED';
  issuedAt: string;
  berthingDate: string | null;
  /// Prazos contados da atracação — calculados pelo backend, com os dias em Parâmetros.
  tfaDueDate: string | null;
  endorsementDueDate: string | null;
  overdue: { tfa: boolean; endorsement: boolean } | null;
  blNumber: string | null;
  containerNumber: string | null;
  insuredAmount: string;
  premiumClient: string;
  premiumInsurer: string;
  balance: string;
  balancePercent: string;
  /** Número do processo no SIGRA da cotação de origem, quando houver. */
  sigraId: number | null;
  /** Definitivas já averbadas dentro desta provisória. */
  _count?: { children: number };
  /** Prorrogações ativas (só definitivas). */
  extensions?: { sequence: number }[];
  currency: { code: string } | null;
  vessel: { id: string; name: string } | null;
  quote: {
    id: string;
    number: number;
    kind: 'IMPORT' | 'EXPORT';
    modal: keyof typeof Modal;
    singleProvisional?: boolean;
    client: CompanyName;
    partner: CompanyName | null;
    insurer: CompanyName | null;
  };
}

export const TYPE_LABEL = { PROVISIONAL: 'Provisória', FINAL: 'Definitiva' };

export const POSITION_LABEL = {
  PENDING: 'Pendente',
  FOLLOW_UP: 'Follow-up',
  SETTLED: 'Baixada',
  CANCELED: 'Cancelada',
};

/** Posição como texto colorido — o mesmo padrão da coluna Situação das cotações. */
const POSITION_TEXT: Record<EndorsementRow['position'], string> = {
  PENDING: 'text-warning',
  FOLLOW_UP: 'text-muted-foreground',
  SETTLED: 'text-success',
  CANCELED: 'text-danger',
};

const nameOf = (c: CompanyName | null) => (c ? c.tradeName || c.legalName : null);

const muted = <span className="text-muted-foreground">—</span>;

/** Prazo contado da atracação; vencido fica em vermelho com alerta. */
function Deadline({ date, late }: { date: string | null; late: boolean }) {
  if (!date) return muted;
  return (
    <span
      className={cn(
        'tabular inline-flex items-center gap-1',
        late ? 'font-medium text-danger' : 'text-muted-foreground',
      )}
    >
      {late && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
      {formatDate(date)}
    </span>
  );
}

export default function EndorsementList() {
  const { can, user } = useAuth();
  const [selecting, setSelecting] = useState(false);
  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(params.get('open'));

  // Busca, filtros e paginação ficam salvos na sessão, por usuário.
  const [view, setView] = useSessionState(`endorsements-list-v2:${user?.id ?? 'anon'}`, {
    search: '',
    filters: DEFAULT_ENDORSEMENT_FILTERS,
    page: 1,
    perPage: 50 as number,
  });
  const { search, filters, page, perPage } = view;
  const setSearch = (value: string) => setView((v) => ({ ...v, search: value, page: 1 }));
  const setPage = (value: number) => setView((v) => ({ ...v, page: value }));
  const setPerPage = (value: number) => setView((v) => ({ ...v, perPage: value, page: 1 }));
  const applyFilters = (next: EndorsementFilters) => setView((v) => ({ ...v, filters: next, page: 1 }));

  // Filtros vindos pela URL (a tela de Pendências abre a lista já filtrada) têm
  // prioridade sobre os salvos na sessão.
  useEffect(() => {
    const type = params.get('type');
    const position = params.get('position');
    if (type || position) {
      applyFilters({ ...EMPTY_ENDORSEMENT_FILTERS, type: type ?? '', position: position ?? '' });
    }
    // Só na chegada à tela.
  }, []);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['endorsements', search, filters, page, perPage],
    queryFn: async () => {
      const { data } = await api.get('/endorsements', {
        params: {
          ...(search ? { search } : {}),
          ...endorsementFiltersToParams(filters),
          // Definitivas de provisória única ficam dentro da mãe; só aparecem soltas na aba Definitivas.
          ...(filters.type === 'FINAL' ? {} : { hideSingleChildren: 'true' }),
          page,
          perPage,
        },
      });
      return data as { items: EndorsementRow[]; total: number; page: number; pages: number };
    },
    // Mantém a página anterior na tela enquanto a próxima carrega.
    placeholderData: keepPreviousData,
  });

  // Página salva que deixou de existir (a lista encolheu): vai para a última.
  useEffect(() => {
    if (data && data.pages > 0 && page > data.pages) setPage(data.pages);
  }, [data, page]);

  const { data: summary } = useQuery({
    queryKey: ['endorsements-summary'],
    queryFn: async () => {
      const { data } = await api.get('/endorsements/summary');
      return data as {
        pendingProvisionals: number;
        provisionalsWithBalance: number;
        finalsInFollowUp: number;
        overdueTfa: number;
        totals: { provisional: number; final: number; pending: number; extended: number; withBalance: number };
      };
    },
  });

  const items = data?.items ?? [];
  const chips = endorsementFilterChips(filters);
  const hasFilters = chips.length > 0;

  const quickFilters: QuickFilter<EndorsementFilters>[] = [
    {
      label: 'Provisórias',
      fields: ['type'],
      active: filters.type === 'PROVISIONAL',
      set: { type: 'PROVISIONAL' },
      count: summary?.totals.provisional,
      dot: 'bg-provisional',
    },
    {
      label: 'Definitivas',
      fields: ['type'],
      active: filters.type === 'FINAL',
      set: { type: 'FINAL' },
      count: summary?.totals.final,
      dot: 'bg-final',
    },
    {
      label: 'Em prorrogação',
      fields: ['type'],
      active: filters.type === 'EXTENDED',
      set: { type: 'EXTENDED' },
      count: summary?.totals.extended,
    },
    {
      label: 'Pendentes',
      fields: ['position'],
      active: filters.position === 'PENDING',
      set: { position: 'PENDING' },
      count: summary?.totals.pending,
      dot: 'bg-warning',
    },
    {
      label: 'Com saldo',
      fields: ['withBalance'],
      active: filters.withBalance === 'true',
      set: { withBalance: 'true' },
      count: summary?.totals.withBalance,
    },
  ];
  const visibleChips = chipsNotInQuick(chips, quickFilters);

  const columns: Column<EndorsementRow>[] = [
    {
      key: 'number',
      header: 'Averbação',
      render: (row) => <span className="tabular font-medium">{row.number}</span>,
    },
    {
      key: 'process',
      header: 'Processo',
      // Link para o processo: o clique navega para a cotação em vez de abrir o
      // painel da averbação (stopPropagation impede o clique de chegar à linha).
      render: (row) => (
        <Link
          to={`/quotes/${row.quote.id}`}
          onClick={(e) => e.stopPropagation()}
          title={row.sigraId ? 'Abrir o processo' : 'Abrir a cotação (sem processo SIGRA vinculado)'}
          className={cn(
            'tabular rounded-sm underline-offset-2 transition-colors hover:text-navy hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
            !row.sigraId && 'text-muted-foreground',
          )}
        >
          {row.sigraId ?? `Cot. ${row.quote.number}`}
        </Link>
      ),
    },
    {
      key: 'issuedAt',
      header: 'Emissão',
      render: (row) => <span className="tabular text-muted-foreground">{formatDate(row.issuedAt)}</span>,
    },
    {
      key: 'client',
      header: 'Cliente',
      render: (row) => {
        const client = nameOf(row.quote.client)!;
        const partner = nameOf(row.quote.partner);
        return (
          <span
            className="block max-w-[220px] truncate"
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
        row.quote.insurer ? (
          <span className="block max-w-[140px] truncate" title={nameOf(row.quote.insurer)!}>
            {nameOf(row.quote.insurer)}
          </span>
        ) : (
          muted
        ),
    },
    {
      key: 'kind',
      header: 'Operação',
      render: (row) => (
        <span className="inline-flex items-center gap-2">
          <KindBadge kind={row.quote.kind} />
          <span className="text-[12.5px] text-muted-foreground">{Modal[row.quote.modal]}</span>
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Tipo',
      render: (row) => (
        <span className="inline-flex items-center gap-1">
          <Badge variant={row.type === 'PROVISIONAL' ? 'provisional' : 'final'} dot>
            {TYPE_LABEL[row.type]}
          </Badge>
          {row.type === 'PROVISIONAL' && row.quote.singleProvisional && (
            <Badge
              variant="info"
              title={`Provisória única — recebe várias definitivas (${row._count?.children ?? 0} averbada${row._count?.children === 1 ? '' : 's'})`}
            >
              PU · {row._count?.children ?? 0}
            </Badge>
          )}
          {!!row.extensions?.length && (
            <Badge variant="warning" title="Prorrogada">
              PRG-{row.extensions[row.extensions.length - 1].sequence}
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: 'position',
      header: 'Posição',
      render: (row) => <span className={POSITION_TEXT[row.position]}>{POSITION_LABEL[row.position]}</span>,
    },
    {
      key: 'vessel',
      header: 'Navio',
      render: (row) =>
        row.vessel ? (
          <span className="block max-w-[140px] truncate" title={row.vessel.name}>
            {row.vessel.name}
          </span>
        ) : (
          muted
        ),
    },
    {
      key: 'bl',
      header: 'BL',
      render: (row) =>
        row.blNumber ? (
          <span
            className="tabular block max-w-[130px] truncate"
            title={[row.blNumber, row.containerNumber && `Container ${row.containerNumber}`]
              .filter(Boolean)
              .join(' · ')}
          >
            {row.blNumber}
          </span>
        ) : (
          muted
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
      key: 'balance',
      header: 'Saldo',
      numeric: true,
      render: (row) => {
        if (row.type === 'FINAL') return muted;
        const percent = Number(row.balancePercent);
        return (
          <span className={percent === 0 ? 'text-muted-foreground' : 'text-foreground'}>
            {formatMoney(row.balance)}
            <span className="ml-1 text-[12px] text-muted-foreground">{percent.toFixed(0)}%</span>
          </span>
        );
      },
    },
    {
      key: 'berthing',
      header: 'Atracação',
      render: (row) =>
        row.berthingDate ? (
          <span className="tabular text-muted-foreground">{formatDate(row.berthingDate)}</span>
        ) : (
          muted
        ),
    },
    {
      key: 'tfa',
      header: 'Prazo TFA',
      render: (row) => <Deadline date={row.tfaDueDate} late={!!row.overdue?.tfa} />,
    },
    {
      key: 'endorsementDue',
      header: 'Prazo averb.',
      render: (row) => <Deadline date={row.endorsementDueDate} late={!!row.overdue?.endorsement} />,
    },
  ];

  const hasActions =
    !!summary &&
    (summary.pendingProvisionals > 0 ||
      summary.overdueTfa > 0 ||
      summary.provisionalsWithBalance > 0 ||
      summary.finalsInFollowUp > 0);

  return (
    <Page
      title="Averbações"
      description="Provisórias abrem saldo; definitivas consomem esse saldo até zerá-lo."
    >
      {/* Indicadores: cada um aplica o filtro correspondente — não é um dashboard decorativo. */}
      {summary && hasActions && (
        <div className="mb-5">
          <KpiGroup title="Pede ação">
            {summary.pendingProvisionals > 0 && (
              <Kpi
                value={summary.pendingProvisionals}
                label="provisórias pendentes"
                tone="provisional"
                onClick={() =>
                  applyFilters({ ...EMPTY_ENDORSEMENT_FILTERS, type: 'PROVISIONAL', position: 'PENDING' })
                }
              />
            )}
            {summary.provisionalsWithBalance > 0 && (
              <Kpi
                value={summary.provisionalsWithBalance}
                label="com saldo a averbar"
                onClick={() => applyFilters({ ...EMPTY_ENDORSEMENT_FILTERS, withBalance: 'true' })}
              />
            )}
            {summary.finalsInFollowUp > 0 && (
              <Kpi
                value={summary.finalsInFollowUp}
                label="definitivas em follow-up"
                tone="final"
                onClick={() =>
                  applyFilters({ ...EMPTY_ENDORSEMENT_FILTERS, type: 'FINAL', position: 'FOLLOW_UP' })
                }
              />
            )}
            {summary.overdueTfa > 0 && (
              <Kpi value={summary.overdueTfa} label="com prazo de TFA vencido" tone="danger" />
            )}
          </KpiGroup>
        </div>
      )}

      <ListToolbar
        left={
          <>
            <EndorsementFiltersPopover value={filters} onApply={applyFilters}>
              <FilterTrigger count={chips.length} />
            </EndorsementFiltersPopover>
            <QuickFilterPills items={quickFilters} onToggle={(q) => applyFilters(toggleQuickFilter(filters, q))} />
            <FilterChips
              chips={visibleChips}
              onRemove={(chip) => applyFilters(removeChip(filters, chip))}
              onClearAll={() => applyFilters(EMPTY_ENDORSEMENT_FILTERS)}
              showClearAll={chips.length > 1}
            />
          </>
        }
        right={
          <>
            <SearchPill
              value={search}
              onChange={setSearch}
              placeholder="Buscar por averbação, processo, BL, navio ou cliente"
            />
            {(can('document:generate') || can('report:export')) && (
              <button
                type="button"
                onClick={() => setSelecting(true)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-surface-alt"
              >
                <Printer className="h-4 w-4 text-muted-foreground" />
                Impressão e arquivo
              </button>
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
            title="Nenhuma averbação encontrada"
            description={
              search || hasFilters
                ? 'Ajuste a busca ou os filtros.'
                : 'As averbações são emitidas a partir de cotações aprovadas.'
            }
          />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(r) => r.id}
            rowAccent={(r) =>
              r.type === 'PROVISIONAL' ? 'hsl(var(--status-provisional))' : 'hsl(var(--status-final))'
            }
            dense
            onRowClick={(r) => setSelectedId(r.id)}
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
          noun={['averbação', 'averbações']}
        />
      )}

      {selectedId && <EndorsementDrawer id={selectedId} onClose={() => setSelectedId(null)} />}
      {selecting && <EndorsementSelectionDialog onClose={() => setSelecting(false)} />}
    </Page>
  );
}
