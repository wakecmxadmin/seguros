import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, Check, Plus, Send } from 'lucide-react';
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
  SelectionBar,
  toggleQuickFilter,
  type FilterChip,
  type QuickFilter,
} from '@/components/ui/list-toolbar';
import { Modal, QuoteKind } from '@/lib/enums';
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
import { formatDate, formatMoney, formatRate, parseNumber } from '@/lib/format';
import { useAuth } from '@/stores/auth';

interface CashRequest {
  id: string;
  version: number;
  status: 'PENDING_SEND' | 'SENT' | 'RECEIVED' | 'CANCELED';
  premiumInsurer: string;
  discountPercent: string;
  discountAmount: string;
  amount: string;
  amountBrl: string;
  receivedAmountBrl: string | null;
  chargeDate: string | null;
  sentAt: string | null;
  paymentDate: string | null;
  currency: { code: string } | null;
  /** Número do processo no SIGRA da cotação de origem, quando houver. */
  sigraId: number | null;
  endorsement: {
    id: string;
    number: string;
    quote: {
      number: number;
      kind: 'IMPORT' | 'EXPORT';
      modal: keyof typeof Modal;
      client: { legalName: string; tradeName: string | null };
      partner: { legalName: string; tradeName: string | null } | null;
      insurer: { legalName: string; tradeName: string | null } | null;
    };
  };
}

interface PendingEndorsement {
  id: string;
  number: string;
  premiumInsurer: string;
  insuredAmount: string;
  currency: { code: string } | null;
  quote: {
    number: number;
    kind: 'IMPORT' | 'EXPORT';
    clientId: string;
    client: { legalName: string; tradeName: string | null };
    insurer: { legalName: string; tradeName: string | null } | null;
  };
}

const STATUS = {
  PENDING_SEND: { label: 'Falta enviar', text: 'text-warning' },
  SENT: { label: 'Enviado', text: 'text-navy' },
  RECEIVED: { label: 'Recebido', text: 'text-success' },
  CANCELED: { label: 'Cancelado', text: 'text-muted-foreground' },
};

interface CashFilters {
  status: string;
  kind: string;
  /** Período da solicitação. */
  from: string;
  to: string;
  paymentFrom: string;
  paymentTo: string;
}

const EMPTY_FILTERS: CashFilters = { status: '', kind: '', from: '', to: '', paymentFrom: '', paymentTo: '' };

const STATUS_OPTIONS = { PENDING_SEND: 'Falta enviar', SENT: 'Enviados', RECEIVED: 'Recebidos', CANCELED: 'Cancelados' };

function filterChips(f: CashFilters) {
  const chips: FilterChip<CashFilters>[] = [];
  if (f.status) chips.push({ label: STATUS_OPTIONS[f.status as keyof typeof STATUS_OPTIONS], clear: ['status'] });
  if (f.kind) chips.push({ label: QuoteKind[f.kind as keyof typeof QuoteKind], clear: ['kind'] });
  if (f.from || f.to) chips.push({ label: `Solicitado ${rangeLabel({ from: f.from, to: f.to })}`, clear: ['from', 'to'] });
  if (f.paymentFrom || f.paymentTo)
    chips.push({
      label: `Pago ${rangeLabel({ from: f.paymentFrom, to: f.paymentTo })}`,
      clear: ['paymentFrom', 'paymentTo'],
    });
  return chips;
}

const toParams = (f: CashFilters) =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Record<string, string>;

const nameOf = (c: { legalName: string; tradeName: string | null } | null) =>
  c ? c.tradeName || c.legalName : null;

const muted = <span className="text-muted-foreground">—</span>;

export default function CashRequests() {
  const { can, user } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [settling, setSettling] = useState<CashRequest | null>(null);

  // Busca, filtros e paginação ficam salvos na sessão, por usuário.
  const [view, setView] = useSessionState(`cash-requests-list:${user?.id ?? 'anon'}`, {
    search: '',
    filters: EMPTY_FILTERS,
    page: 1,
    perPage: 50 as number,
  });
  const { search, filters, page, perPage } = view;
  const setSearch = (value: string) => setView((v) => ({ ...v, search: value, page: 1 }));
  const setPage = (value: number) => setView((v) => ({ ...v, page: value }));
  const setPerPage = (value: number) => setView((v) => ({ ...v, perPage: value, page: 1 }));
  const applyFilters = (next: CashFilters) => setView((v) => ({ ...v, filters: next, page: 1 }));

  // Mudou a lista: a seleção antiga deixa de fazer sentido.
  useEffect(() => setSelected(new Set()), [search, filters, page, perPage]);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['cash-requests', search, filters, page, perPage],
    queryFn: async () => {
      const { data } = await api.get('/cash-requests', {
        params: { ...(search ? { search } : {}), ...toParams(filters), page, perPage },
      });
      return data as {
        items: CashRequest[];
        total: number;
        pages: number;
        totals: { amount: number; amountBrl: number };
      };
    },
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (data && data.pages > 0 && page > data.pages) setPage(data.pages);
  }, [data, page]);

  const { data: pending } = useQuery({
    queryKey: ['pending-endorsements'],
    queryFn: async () => {
      const { data } = await api.get('/cash-requests/pending-endorsements');
      return data as PendingEndorsement[];
    },
  });

  const { data: summary } = useQuery({
    queryKey: ['finance-summary'],
    queryFn: async () => {
      const { data } = await api.get('/finance/summary');
      return data as { cashToSend: number; cashSent: number; cashByStatus: Record<string, number> };
    },
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['cash-requests'] });
    queryClient.invalidateQueries({ queryKey: ['pending-endorsements'] });
    queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
  };

  const send = useMutation({
    mutationFn: (ids: string[]) => api.post('/cash-requests/send', { ids }),
    onSuccess: ({ data }) => {
      invalidate();
      setSelected(new Set());
      toast.success(`${data.count} numerário(s) enviado(s) à seguradora.`);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => api.patch(`/cash-requests/${id}/cancel`),
    onSuccess: () => {
      invalidate();
      toast.success('Numerário cancelado.');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const items = data?.items ?? [];
  const chips = filterChips(filters);
  const pendingCount = pending?.length ?? 0;

  const quickFilters: QuickFilter<CashFilters>[] = (
    [
      ['PENDING_SEND', 'Falta enviar', 'bg-warning'],
      ['SENT', 'Enviados', 'bg-navy'],
      ['RECEIVED', 'Recebidos', 'bg-success'],
    ] as const
  ).map(([status, label, dot]) => ({
    label,
    fields: ['status'],
    active: filters.status === status,
    set: { status },
    count: summary?.cashByStatus[status] ?? (summary ? 0 : undefined),
    dot,
  }));
  const visibleChips = chipsNotInQuick(chips, quickFilters);

  const columns: Column<CashRequest>[] = [
    {
      key: 'number',
      header: 'Averbação',
      render: (row) => (
        <span className="tabular font-medium">
          {row.endorsement.number}
          {row.version > 1 && <span className="ml-1 font-normal text-muted-foreground">v{row.version}</span>}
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
      key: 'client',
      header: 'Cliente',
      render: (row) => {
        const client = nameOf(row.endorsement.quote.client)!;
        const partner = nameOf(row.endorsement.quote.partner);
        return (
          <span className="block max-w-[220px] truncate" title={partner ? `${client} — via ${partner}` : client}>
            {client}
          </span>
        );
      },
    },
    {
      key: 'insurer',
      header: 'Seguradora',
      render: (row) =>
        row.endorsement.quote.insurer ? (
          <span className="block max-w-[140px] truncate">{nameOf(row.endorsement.quote.insurer)}</span>
        ) : (
          muted
        ),
    },
    {
      key: 'kind',
      header: 'Operação',
      render: (row) => (
        <span className="inline-flex items-center gap-2">
          <KindBadge kind={row.endorsement.quote.kind} />
          <span className="text-[12.5px] text-muted-foreground">{Modal[row.endorsement.quote.modal]}</span>
        </span>
      ),
    },
    {
      key: 'premium',
      header: 'Prêmio seg.',
      numeric: true,
      render: (row) => <span className="text-muted-foreground">{formatMoney(row.premiumInsurer)}</span>,
    },
    {
      key: 'discount',
      header: 'Agravo',
      numeric: true,
      render: (row) =>
        Number(row.discountAmount) > 0 ? (
          <span className="text-muted-foreground" title={`${formatRate(row.discountPercent)}%`}>
            −{formatMoney(row.discountAmount)}
          </span>
        ) : (
          muted
        ),
    },
    {
      key: 'amount',
      header: 'A pagar',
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
      header: 'A pagar R$',
      numeric: true,
      render: (row) => formatMoney(row.receivedAmountBrl ?? row.amountBrl),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <span className={STATUS[row.status].text}>{STATUS[row.status].label}</span>,
    },
    {
      key: 'sentAt',
      header: 'Envio',
      render: (row) =>
        row.sentAt ? <span className="tabular text-muted-foreground">{formatDate(row.sentAt)}</span> : muted,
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
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div className="-my-1 flex items-center justify-end gap-0.5">
          {can('cash_request:settle') && row.status === 'SENT' && (
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Dar baixa" onClick={() => setSettling(row)}>
              <Check className="h-4 w-4 text-success" />
            </Button>
          )}
          {can('cash_request:settle') && row.status !== 'RECEIVED' && row.status !== 'CANCELED' && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Cancelar numerário"
              onClick={() => cancel.mutate(row.id)}
            >
              <Ban className="h-4 w-4" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const hasActions = !!summary && (summary.cashToSend > 0 || summary.cashSent > 0 || pendingCount > 0);

  return (
    <Page
      title="Numerário"
      description="Valor devido à seguradora por averbação definitiva, já com o agravo abatido."
    >
      {/* Indicadores: cada um leva à ação correspondente — não é um dashboard decorativo. */}
      {hasActions && (
        <div className="mb-5">
          <KpiGroup title="Pede ação">
            {pendingCount > 0 && can('cash_request:create') && (
              <Kpi value={pendingCount} label="definitivas sem numerário" onClick={() => setCreating(true)} />
            )}
            {summary!.cashToSend > 0 && (
              <Kpi
                value={summary!.cashToSend}
                label="falta enviar à seguradora"
                tone="warning"
                onClick={() => applyFilters({ ...EMPTY_FILTERS, status: 'PENDING_SEND' })}
              />
            )}
            {summary!.cashSent > 0 && (
              <Kpi
                value={summary!.cashSent}
                label="aguardando pagamento"
                onClick={() => applyFilters({ ...EMPTY_FILTERS, status: 'SENT' })}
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
                    />
                  </Field>
                  <Field label="Operação">
                    <ChoicePills
                      value={draft.kind}
                      onChange={(v) => setDraft((d) => ({ ...d, kind: v }))}
                      options={QuoteKind}
                    />
                  </Field>
                  <Field label="Solicitação">
                    <DateRangePicker
                      aria-label="Período da solicitação"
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
              placeholder="Buscar por averbação, processo, cliente ou seguradora"
            />
            {can('cash_request:create') && pendingCount > 0 && (
              <Button className="h-9 shrink-0 rounded-full px-3.5" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" />
                Solicitar ({pendingCount})
              </Button>
            )}
          </>
        }
      />

      {can('cash_request:create') && (
        <SelectionBar count={selected.size} noun={['numerário', 'numerários']} onClear={() => setSelected(new Set())}>
          <Button
            size="sm"
            className="rounded-full"
            loading={send.isPending}
            onClick={() => send.mutate([...selected])}
          >
            <Send className="h-4 w-4" />
            Enviar à seguradora
          </Button>
        </SelectionBar>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">
        {isLoading ? (
          <Loading />
        ) : isError ? (
          <LoadError message={errorMessage(error)} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Nenhum numerário"
            description={
              search || chips.length
                ? 'Ajuste a busca ou os filtros.'
                : 'Solicite o numerário das averbações definitivas emitidas.'
            }
          />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(r) => r.id}
            dense
            selection={
              can('cash_request:create')
                ? { selected, onChange: setSelected, canSelect: (r) => r.status === 'PENDING_SEND' }
                : undefined
            }
            summary={
              data
                ? {
                    label: 'Total do filtro',
                    cells: { amount: formatMoney(data.totals.amount), amountBrl: formatMoney(data.totals.amountBrl) },
                  }
                : undefined
            }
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
          noun={['numerário', 'numerários']}
        />
      )}

      {creating && pending && (
        <CreateCashRequestDialog endorsements={pending} onClose={() => setCreating(false)} onCreated={invalidate} />
      )}

      {settling && (
        <SettleDialog request={settling} onClose={() => setSettling(null)} onSettled={invalidate} />
      )}
    </Page>
  );
}

function CreateCashRequestDialog({
  endorsements,
  onClose,
  onCreated,
}: {
  endorsements: PendingEndorsement[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [endorsementId, setEndorsementId] = useState(endorsements[0]?.id ?? '');

  const selected = endorsements.find((e) => e.id === endorsementId);
  const premium = Number(selected?.premiumInsurer ?? 0);

  // O agravo não é digitado aqui: é regra de negócio (agravo do cliente, senão
  // o do ramo), resolvida pelo backend. Deixar o operador preencher à mão foi
  // justamente a origem do erro relatado na reunião — enviar o valor sem ele.
  const { data: resolved } = useQuery({
    queryKey: ['payable-discount', selected?.quote.kind, selected?.quote.clientId],
    queryFn: async () => {
      const { data } = await api.get('/quotes/payable-discount', {
        params: { kind: selected!.quote.kind, clientId: selected!.quote.clientId },
      });
      return data as { percent: number };
    },
    enabled: !!selected,
    staleTime: 5 * 60 * 1000,
  });

  const percent = resolved?.percent ?? 0;
  const discount = (premium * percent) / 100;
  const total = Math.max(premium - discount, 0);

  const create = useMutation({
    mutationFn: () => api.post('/cash-requests', { endorsementId }),
    onSuccess: () => {
      toast.success('Numerário solicitado.');
      onCreated();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader
          title="Solicitar numerário"
          description="Valor a pagar à seguradora pela averbação definitiva."
        />
        <DialogBody>
          <Field label="Averbação definitiva" htmlFor="endorsementId" required>
            <select
              id="endorsementId"
              value={endorsementId}
              onChange={(e) => setEndorsementId(e.target.value)}
              className="h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-foreground shadow-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
            >
              {endorsements.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.number} — {e.quote.client.tradeName || e.quote.client.legalName} ·{' '}
                  {formatMoney(e.premiumInsurer)} {e.currency?.code}
                </option>
              ))}
            </select>
          </Field>

          <div className="mt-5 rounded-md border border-border bg-surface-alt/50 px-4 py-3">
            <dl className="space-y-1.5 text-[13.5px]">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Prêmio da seguradora</dt>
                <dd className="tabular text-foreground">{formatMoney(premium)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  Agravo ({formatRate(percent)}%)
                  <span className="ml-1 text-[12px]">· do cliente ou dos Parâmetros</span>
                </dt>
                <dd className="tabular text-final">−{formatMoney(discount)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5 font-semibold">
                <dt className="text-foreground">Total a pagar</dt>
                <dd className="tabular text-foreground">
                  {formatMoney(total)} {selected?.currency?.code}
                </dd>
              </div>
            </dl>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={create.isPending} onClick={() => create.mutate()}>
            Solicitar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SettleDialog({
  request,
  onClose,
  onSettled,
}: {
  request: CashRequest;
  onClose: () => void;
  onSettled: () => void;
}) {
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState(formatMoney(request.amountBrl));

  const settle = useMutation({
    mutationFn: () =>
      api.patch(`/cash-requests/${request.id}/settle`, {
        paymentDate,
        receivedAmountBrl: parseNumber(amount),
      }),
    onSuccess: () => {
      toast.success('Baixa registrada.');
      onSettled();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader
          title="Dar baixa"
          description={`Averbação ${request.endorsement.number}`}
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
            <Field
              label="Valor recebido (R$)"
              htmlFor="receivedAmount"
              hint="Ajuste se diferir do calculado."
            >
              <Input
                id="receivedAmount"
                className="tabular text-right"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={settle.isPending} onClick={() => settle.mutate()}>
            Confirmar baixa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
