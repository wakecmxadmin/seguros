import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Banknote, FileText, LayoutList, Table2 } from 'lucide-react';
import { Page } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { DataTable, type Column } from '@/components/ui/table';
import { Pagination } from '@/components/ui/pagination';
import { Kpi, KpiGroup } from '@/components/ui/kpi';
import { FiltersPopover } from '@/components/ui/filters-popover';
import { DateRangePicker, rangeLabel } from '@/components/ui/date-range-picker';
import {
  ChoicePills,
  chipsNotInQuick,
  FilterChips,
  FilterTrigger,
  ListToolbar,
  QuickFilterPills,
  removeChip,
  SearchPill,
  SegmentedPills,
  SelectionBar,
  toggleQuickFilter,
  type FilterChip,
  type QuickFilter,
} from '@/components/ui/list-toolbar';
import { QuoteKind } from '@/lib/enums';
import { useSessionState } from '@/lib/use-session-state';
import { KindBadge } from '../quotes/QuoteList';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '@/components/ui/dialog';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { useAuth } from '@/stores/auth';

interface Commission {
  id: string;
  beneficiary: 'PARTNER' | 'BROKER' | 'SALESPERSON';
  status: 'PENDING' | 'INVOICE_REQUESTED' | 'PAID' | 'CANCELED';
  premiumBase: string;
  percent: string;
  amount: string;
  amountBrl: string;
  invoiceNumber: string | null;
  paymentDate: string | null;
  currency: { code: string } | null;
  company: { id: string; legalName: string; tradeName: string | null } | null;
  employee: { id: string; name: string } | null;
  /** Número do processo no SIGRA da cotação de origem, quando houver. */
  sigraId: number | null;
  endorsement: {
    number: string;
    quote: {
      number: number;
      kind: 'IMPORT' | 'EXPORT';
      client: { legalName: string; tradeName: string | null };
    };
  };
}

interface StatementRow {
  key: string;
  beneficiary: string;
  name: string;
  count: number;
  amount: number;
  amountBrl: number;
  pending: number;
  paid: number;
}

const BENEFICIARY = { PARTNER: 'Parceiro', BROKER: 'Corretora', SALESPERSON: 'Vendedor' };

const STATUS = {
  PENDING: { label: 'Em aberto', text: 'text-warning' },
  INVOICE_REQUESTED: { label: 'NF solicitada', text: 'text-navy' },
  PAID: { label: 'Paga', text: 'text-success' },
  CANCELED: { label: 'Cancelada', text: 'text-muted-foreground' },
};

const STATUS_OPTIONS = { PENDING: 'Em aberto', INVOICE_REQUESTED: 'NF solicitada', PAID: 'Pagas', CANCELED: 'Canceladas' };

interface CommissionFilters {
  status: string;
  beneficiary: string;
  kind: string;
  /** Período do lançamento. */
  from: string;
  to: string;
  paymentFrom: string;
  paymentTo: string;
}

const EMPTY_FILTERS: CommissionFilters = {
  status: '',
  beneficiary: '',
  kind: '',
  from: '',
  to: '',
  paymentFrom: '',
  paymentTo: '',
};

function filterChips(f: CommissionFilters) {
  const chips: FilterChip<CommissionFilters>[] = [];
  if (f.status) chips.push({ label: STATUS_OPTIONS[f.status as keyof typeof STATUS_OPTIONS], clear: ['status'] });
  if (f.beneficiary)
    chips.push({ label: BENEFICIARY[f.beneficiary as keyof typeof BENEFICIARY], clear: ['beneficiary'] });
  if (f.kind) chips.push({ label: QuoteKind[f.kind as keyof typeof QuoteKind], clear: ['kind'] });
  if (f.from || f.to) chips.push({ label: `Lançada ${rangeLabel({ from: f.from, to: f.to })}`, clear: ['from', 'to'] });
  if (f.paymentFrom || f.paymentTo)
    chips.push({
      label: `Paga ${rangeLabel({ from: f.paymentFrom, to: f.paymentTo })}`,
      clear: ['paymentFrom', 'paymentTo'],
    });
  return chips;
}

const toParams = (f: CommissionFilters) =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Record<string, string>;

const muted = <span className="text-muted-foreground">—</span>;

/** Nome do favorecido, seja empresa, funcionário ou a própria corretora. */
function beneficiaryName(commission: Commission) {
  return (
    commission.company?.tradeName ??
    commission.company?.legalName ??
    commission.employee?.name ??
    'Corretora'
  );
}

export default function Commissions() {
  const { can, user } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);

  // Visão, busca, filtros e paginação ficam salvos na sessão, por usuário.
  const [state, setState] = useSessionState(`commissions-list:${user?.id ?? 'anon'}`, {
    view: 'list' as 'list' | 'statement',
    search: '',
    filters: EMPTY_FILTERS,
    page: 1,
    perPage: 50 as number,
  });
  const { view, search, filters, page, perPage } = state;
  const setView = (value: 'list' | 'statement') => setState((s) => ({ ...s, view: value }));
  const setSearch = (value: string) => setState((s) => ({ ...s, search: value, page: 1 }));
  const setPage = (value: number) => setState((s) => ({ ...s, page: value }));
  const setPerPage = (value: number) => setState((s) => ({ ...s, perPage: value, page: 1 }));
  const applyFilters = (next: CommissionFilters) => setState((s) => ({ ...s, filters: next, page: 1 }));

  // Mudou a lista: a seleção antiga deixa de fazer sentido.
  useEffect(() => setSelected(new Set()), [view, search, filters, page, perPage]);

  const params = { ...(search ? { search } : {}), ...toParams(filters) };

  const listQuery = useQuery({
    queryKey: ['commissions', search, filters, page, perPage],
    queryFn: async () => {
      const { data } = await api.get('/commissions', { params: { ...params, page, perPage } });
      return data as {
        items: Commission[];
        total: number;
        pages: number;
        totals: { amount: number; amountBrl: number };
      };
    },
    enabled: view === 'list',
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    const data = listQuery.data;
    if (data && data.pages > 0 && page > data.pages) setPage(data.pages);
  }, [listQuery.data, page]);

  const statementQuery = useQuery({
    queryKey: ['commission-statement', search, filters],
    queryFn: async () => {
      const { data } = await api.get('/commissions/statement', { params });
      return data as {
        rows: StatementRow[];
        totals: { count: number; amount: number; amountBrl: number; pending: number; paid: number };
      };
    },
    enabled: view === 'statement',
  });

  // Contadores por status vêm do resumo financeiro, que exige acesso ao numerário.
  const { data: summary } = useQuery({
    queryKey: ['finance-summary'],
    queryFn: async () => {
      const { data } = await api.get('/finance/summary');
      return data as { commissionsByStatus: Record<string, number> };
    },
    enabled: can('cash_request:create'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['commissions'] });
    queryClient.invalidateQueries({ queryKey: ['commission-statement'] });
    queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
  };

  const requestInvoice = useMutation({
    mutationFn: (ids: string[]) => api.post('/commissions/request-invoice', { ids }),
    onSuccess: ({ data }) => {
      invalidate();
      setSelected(new Set());
      toast.success(`Nota fiscal solicitada para ${data.count} comissão(ões).`);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const items = listQuery.data?.items ?? [];
  const chips = filterChips(filters);
  const byStatus = summary?.commissionsByStatus;

  const quickFilters: QuickFilter<CommissionFilters>[] = (
    [
      ['PENDING', 'Em aberto', 'bg-warning'],
      ['INVOICE_REQUESTED', 'NF solicitada', 'bg-navy'],
      ['PAID', 'Pagas', 'bg-success'],
    ] as const
  ).map(([status, label, dot]) => ({
    label,
    fields: ['status'],
    active: filters.status === status,
    set: { status },
    count: byStatus ? (byStatus[status] ?? 0) : undefined,
    dot,
  }));
  const visibleChips = chipsNotInQuick(chips, quickFilters);

  const columns: Column<Commission>[] = [
    {
      key: 'beneficiary',
      header: 'Favorecido',
      render: (row) => (
        <span className="block max-w-[220px] truncate font-medium" title={beneficiaryName(row)}>
          {beneficiaryName(row)}
        </span>
      ),
    },
    {
      key: 'process',
      header: 'Processo',
      render: (row) =>
        row.sigraId ? (
          <span className="tabular">{row.sigraId}</span>
        ) : (
          <span className="tabular text-muted-foreground" title="Sem processo SIGRA vinculado">
            Cot. {row.endorsement.quote.number}
          </span>
        ),
    },
    {
      key: 'beneficiaryType',
      header: 'Tipo',
      render: (row) => <span className="text-muted-foreground">{BENEFICIARY[row.beneficiary]}</span>,
    },
    {
      key: 'endorsement',
      header: 'Averbação',
      render: (row) => <span className="tabular">{row.endorsement.number}</span>,
    },
    {
      key: 'client',
      header: 'Cliente',
      render: (row) => {
        const client = row.endorsement.quote.client.tradeName || row.endorsement.quote.client.legalName;
        return (
          <span className="block max-w-[200px] truncate" title={client}>
            {client}
          </span>
        );
      },
    },
    {
      key: 'kind',
      header: 'Operação',
      render: (row) => <KindBadge kind={row.endorsement.quote.kind} />,
    },
    {
      key: 'base',
      header: 'Base',
      numeric: true,
      render: (row) => <span className="text-muted-foreground">{formatMoney(row.premiumBase)}</span>,
    },
    {
      key: 'percent',
      header: '%',
      numeric: true,
      render: (row) => <span className="text-muted-foreground">{Number(row.percent).toFixed(2)}</span>,
    },
    {
      key: 'amount',
      header: 'Comissão',
      numeric: true,
      render: (row) => (
        <span className="font-medium">
          {formatMoney(row.amount)}
          <span className="ml-1 text-[12px] font-normal text-muted-foreground">{row.currency?.code}</span>
        </span>
      ),
    },
    {
      key: 'amountBrl',
      header: 'Comissão R$',
      numeric: true,
      render: (row) => formatMoney(row.amountBrl),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <span className={STATUS[row.status].text}>{STATUS[row.status].label}</span>,
    },
    {
      key: 'invoice',
      header: 'NF',
      render: (row) => (row.invoiceNumber ? <span className="tabular">{row.invoiceNumber}</span> : muted),
    },
    {
      key: 'paymentDate',
      header: 'Pagamento',
      render: (row) =>
        row.paymentDate ? (
          <span className="tabular text-muted-foreground">{formatDate(row.paymentDate)}</span>
        ) : (
          muted
        ),
    },
  ];

  const statementColumns: Column<StatementRow>[] = [
    { key: 'name', header: 'Favorecido', render: (row) => <span className="font-medium">{row.name}</span> },
    {
      key: 'beneficiary',
      header: 'Tipo',
      render: (row) => (
        <span className="text-muted-foreground">{BENEFICIARY[row.beneficiary as keyof typeof BENEFICIARY]}</span>
      ),
    },
    {
      key: 'count',
      header: 'Lançamentos',
      numeric: true,
      render: (row) => <span className="text-muted-foreground">{row.count}</span>,
    },
    { key: 'amount', header: 'Total', numeric: true, render: (row) => <span className="font-medium">{formatMoney(row.amount)}</span> },
    { key: 'amountBrl', header: 'Total R$', numeric: true, render: (row) => formatMoney(row.amountBrl) },
    { key: 'paid', header: 'Pago', numeric: true, render: (row) => <span className="text-success">{formatMoney(row.paid)}</span> },
    {
      key: 'pending',
      header: 'Em aberto',
      numeric: true,
      render: (row) => <span className="text-warning">{formatMoney(row.pending)}</span>,
    },
  ];

  const pendingCount = byStatus?.PENDING ?? 0;
  const invoiceCount = byStatus?.INVOICE_REQUESTED ?? 0;
  const canPay = can('commission:pay');

  return (
    <Page
      title="Comissões"
      description="Rateio do prêmio entre parceiro, corretora e vendedor — a “intermediação de negócios” do sistema antigo."
    >
      {/* Indicadores: cada um aplica o filtro correspondente — não é um dashboard decorativo. */}
      {(pendingCount > 0 || invoiceCount > 0) && (
        <div className="mb-5">
          <KpiGroup title="Pede ação">
            {pendingCount > 0 && (
              <Kpi
                value={pendingCount}
                label="em aberto"
                tone="warning"
                onClick={() => applyFilters({ ...EMPTY_FILTERS, status: 'PENDING' })}
              />
            )}
            {invoiceCount > 0 && (
              <Kpi
                value={invoiceCount}
                label="aguardando NF"
                onClick={() => applyFilters({ ...EMPTY_FILTERS, status: 'INVOICE_REQUESTED' })}
              />
            )}
          </KpiGroup>
        </div>
      )}

      <ListToolbar
        left={
          <>
            <FiltersPopover
              value={filters}
              empty={EMPTY_FILTERS}
              onApply={applyFilters}
              trigger={<FilterTrigger count={chips.length} />}
            >
              {(draft, setDraft) => (
                <>
                  <Field label="Status">
                    <ChoicePills
                      value={draft.status}
                      onChange={(v) => setDraft((d) => ({ ...d, status: v }))}
                      options={STATUS_OPTIONS}
                      allLabel="Todas"
                    />
                  </Field>
                  <Field label="Favorecido">
                    <ChoicePills
                      value={draft.beneficiary}
                      onChange={(v) => setDraft((d) => ({ ...d, beneficiary: v }))}
                      options={BENEFICIARY}
                    />
                  </Field>
                  <Field label="Operação">
                    <ChoicePills
                      value={draft.kind}
                      onChange={(v) => setDraft((d) => ({ ...d, kind: v }))}
                      options={QuoteKind}
                    />
                  </Field>
                  <Field label="Lançamento">
                    <DateRangePicker
                      aria-label="Período do lançamento"
                      value={{ from: draft.from, to: draft.to }}
                      onChange={({ from, to }) => setDraft((d) => ({ ...d, from, to }))}
                    />
                  </Field>
                  <Field label="Pagamento">
                    <DateRangePicker
                      aria-label="Período do pagamento"
                      value={{ from: draft.paymentFrom, to: draft.paymentTo }}
                      onChange={({ from, to }) => setDraft((d) => ({ ...d, paymentFrom: from, paymentTo: to }))}
                    />
                  </Field>
                </>
              )}
            </FiltersPopover>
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
              placeholder="Buscar por favorecido, averbação, processo ou NF"
            />
            <SegmentedPills
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'Lançamentos', icon: LayoutList },
                { value: 'statement', label: 'Extrato', icon: Table2 },
              ]}
            />
          </>
        }
      />

      {view === 'list' ? (
        <>
          {canPay && (
            <SelectionBar
              count={selected.size}
              noun={['comissão', 'comissões']}
              feminine
              onClear={() => setSelected(new Set())}
            >
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                loading={requestInvoice.isPending}
                onClick={() => requestInvoice.mutate([...selected])}
              >
                <FileText className="h-4 w-4" />
                Solicitar NF
              </Button>
              <Button size="sm" className="rounded-full" onClick={() => setPaying(true)}>
                <Banknote className="h-4 w-4" />
                Pagar
              </Button>
            </SelectionBar>
          )}

          <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">
            {listQuery.isLoading ? (
              <Loading />
            ) : listQuery.isError ? (
              <LoadError message={errorMessage(listQuery.error)} />
            ) : items.length === 0 ? (
              <EmptyState
                title="Nenhuma comissão"
                description={
                  search || chips.length
                    ? 'Ajuste a busca ou os filtros.'
                    : 'As comissões são geradas automaticamente quando uma definitiva é emitida.'
                }
              />
            ) : (
              <DataTable
                columns={columns}
                rows={items}
                rowKey={(r) => r.id}
                dense
                selection={
                  canPay
                    ? {
                        selected,
                        onChange: setSelected,
                        canSelect: (r) => r.status === 'PENDING' || r.status === 'INVOICE_REQUESTED',
                      }
                    : undefined
                }
                summary={
                  listQuery.data
                    ? {
                        label: 'Total do filtro',
                        cells: {
                          amount: formatMoney(listQuery.data.totals.amount),
                          amountBrl: formatMoney(listQuery.data.totals.amountBrl),
                        },
                      }
                    : undefined
                }
              />
            )}
          </div>

          {listQuery.data && items.length > 0 && (
            <Pagination
              page={page}
              pages={listQuery.data.pages}
              total={listQuery.data.total}
              perPage={perPage}
              onPageChange={setPage}
              onPerPageChange={setPerPage}
              noun={['comissão', 'comissões']}
            />
          )}
        </>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">
          {statementQuery.isLoading ? (
            <Loading />
          ) : statementQuery.isError ? (
            <LoadError message={errorMessage(statementQuery.error)} />
          ) : (statementQuery.data?.rows.length ?? 0) === 0 ? (
            <EmptyState
              title="Sem comissões"
              description={search || chips.length ? 'Ajuste a busca ou os filtros.' : undefined}
            />
          ) : (
            <DataTable
              columns={statementColumns}
              rows={statementQuery.data!.rows}
              rowKey={(r) => r.key}
              dense
              summary={{
                label: 'Total',
                cells: {
                  count: statementQuery.data!.totals.count,
                  amount: formatMoney(statementQuery.data!.totals.amount),
                  amountBrl: formatMoney(statementQuery.data!.totals.amountBrl),
                  paid: <span className="text-success">{formatMoney(statementQuery.data!.totals.paid)}</span>,
                  pending: <span className="text-warning">{formatMoney(statementQuery.data!.totals.pending)}</span>,
                },
              }}
            />
          )}
        </div>
      )}

      {paying && (
        <PayDialog
          ids={[...selected]}
          onClose={() => setPaying(false)}
          onPaid={() => {
            invalidate();
            setSelected(new Set());
          }}
        />
      )}
    </Page>
  );
}

function PayDialog({
  ids,
  onClose,
  onPaid,
}: {
  ids: string[];
  onClose: () => void;
  onPaid: () => void;
}) {
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [invoiceNumber, setInvoiceNumber] = useState('');

  const pay = useMutation({
    mutationFn: () =>
      api.post('/commissions/pay', {
        ids,
        paymentDate,
        invoiceNumber: invoiceNumber || undefined,
      }),
    onSuccess: ({ data }) => {
      toast.success(`${data.count} comissão(ões) marcada(s) como paga(s).`);
      onPaid();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader
          title="Registrar pagamento"
          description={`${ids.length} comissão(ões) selecionada(s).`}
        />
        <DialogBody>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Data do pagamento" htmlFor="paymentDate">
              <Input
                id="paymentDate"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </Field>
            <Field label="Nota fiscal" htmlFor="invoiceNumber">
              <Input
                id="invoiceNumber"
                placeholder="NF-0000"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
            </Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={pay.isPending} onClick={() => pay.mutate()}>
            Confirmar pagamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
