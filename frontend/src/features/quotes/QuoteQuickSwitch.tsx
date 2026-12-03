import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as Popover from '@radix-ui/react-popover';
import { AlertCircle, Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { QuoteStatus } from '@/lib/enums';
import { cn } from '@/lib/utils';
import { STATUS_STYLE } from './QuoteList';

/** Teto de itens na lista — é um atalho, não uma listagem. */
const RESULT_LIMIT = 30;

interface QuoteOption {
  id: string;
  number: number;
  sigraId: number | null;
  reference: string | null;
  status: keyof typeof QuoteStatus;
  client: { legalName: string; tradeName: string | null } | null;
}

interface QuotePage {
  items: QuoteOption[];
  total: number;
}

function useDebounced<T>(value: T, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Troca rápida de processo a partir da trilha da cotação: o número vira um
 * gatilho que abre busca e lista, e escolher outro processo navega direto para
 * ele — sem voltar para a lista de cotações.
 *
 * A busca é feita no servidor (`GET /quotes?search=`), que já respeita o escopo
 * de quem está vendo (cliente/parceiro externos só veem os próprios processos).
 */
export function QuoteQuickSwitch({
  currentId,
  currentLabel,
}: {
  currentId: string;
  currentLabel: string;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const search = useDebounced(input.trim());

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['quotes', 'quick-switch', search],
    queryFn: async () => {
      const { data } = await api.get<QuotePage>('/quotes', {
        params: { perPage: RESULT_LIMIT, ...(search ? { search } : {}) },
      });
      return data;
    },
    // Só busca quando a lista abre: a tela não paga por uma consulta que talvez ninguém use.
    enabled: open,
    // Mantém a lista anterior entre teclas, para não piscar vazia a cada busca.
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const items = data?.items ?? [];
  const showSkeletons = isLoading && !data;

  // Nova busca: volta o destaque para o primeiro resultado.
  useEffect(() => setActive(0), [search]);

  // Mantém o item destacado visível ao navegar pelo teclado.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function close() {
    setOpen(false);
    setInput('');
  }

  function choose(option: QuoteOption) {
    close();
    if (option.id !== currentId) navigate(`/quotes/${option.id}`);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const option = items[active];
      if (option) choose(option);
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-haspopup="listbox"
          title="Trocar de processo"
          className="group -mx-1 inline-flex max-w-[min(20rem,55vw)] items-center gap-1 rounded px-1 py-0.5 font-medium text-foreground outline-none transition-colors hover:bg-navy/8 hover:text-navy focus-visible:ring-2 focus-visible:ring-navy/30 data-[state=open]:bg-navy/8 data-[state=open]:text-navy"
        >
          <span className="tabular truncate">{currentLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50 transition-transform group-hover:opacity-100 group-data-[state=open]:rotate-180" />
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-[24rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border bg-surface shadow-raised animate-slide-up"
          onOpenAutoFocus={(e) => {
            // Foco direto na busca, não no primeiro item.
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Buscar por processo, referência ou cliente…"
              aria-label="Buscar processo"
              className="h-10 w-full bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          {isError ? (
            <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
              <AlertCircle className="h-5 w-5 text-danger" />
              <p className="text-[13px] text-muted-foreground">Não foi possível carregar os processos.</p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="text-[12px] font-medium text-navy hover:underline"
              >
                Tentar de novo
              </button>
            </div>
          ) : showSkeletons ? (
            <div className="space-y-1 p-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5 px-2 py-1.5">
                  <div className="h-3 w-28 animate-pulse rounded bg-muted" />
                  <div className="h-2.5 w-48 max-w-full animate-pulse rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">
              Nenhum processo encontrado.
            </p>
          ) : (
            <ul ref={listRef} role="listbox" className="max-h-72 overflow-y-auto p-1 [scrollbar-width:thin]">
              {items.map((option, index) => {
                const isCurrent = option.id === currentId;
                const client = option.client?.tradeName || option.client?.legalName;
                return (
                  <li
                    key={option.id}
                    role="option"
                    aria-selected={index === active}
                    data-index={index}
                    onMouseMove={() => setActive(index)}
                    onClick={() => choose(option)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2',
                      index === active && 'bg-surface-alt',
                    )}
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-2">
                        <span className="tabular text-[13.5px] font-medium text-foreground">
                          {option.sigraId ?? `Cotação ${option.number}`}
                        </span>
                        <Badge variant={STATUS_STYLE[option.status].variant} dot>
                          {QuoteStatus[option.status]}
                        </Badge>
                      </span>
                      <span className="truncate text-[12px] text-muted-foreground">
                        {[client, option.reference].filter(Boolean).join(' · ') || 'Sem cliente'}
                      </span>
                    </span>
                    <Check
                      className={cn('h-4 w-4 shrink-0 text-navy', isCurrent ? 'opacity-100' : 'opacity-0')}
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {!isError && !showSkeletons && (isFetching || (data && data.total > items.length)) && (
            <div className="flex items-center justify-center gap-1.5 border-t border-border px-2 py-1.5 text-[11.5px] text-muted-foreground">
              {isFetching ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Buscando…
                </>
              ) : (
                <>
                  Mostrando {items.length} de {data!.total} — refine a busca para ver mais.
                </>
              )}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
