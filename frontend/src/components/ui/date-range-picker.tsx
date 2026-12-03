import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Período em datas ISO (`yyyy-mm-dd`); string vazia = sem limite daquele lado. */
export interface DateRange {
  from: string;
  to: string;
}

export interface DateRangePreset {
  label: string;
  range: () => DateRange;
}

// ---------------------------------------------------------------------------
// Datas locais (sem fuso): `new Date('2026-12-03')` seria UTC e cairia no dia
// anterior no Brasil, então tudo aqui passa por ano/mês/dia.
// ---------------------------------------------------------------------------

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const endOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};
const display = (iso: string) => iso.split('-').reverse().join('/');

const range = (from: Date, to: Date): DateRange => ({ from: toIso(from), to: toIso(to) });

/** Atalhos para datas que já aconteceram (ex.: emissão). */
export const PAST_PRESETS: DateRangePreset[] = [
  { label: 'Hoje', range: () => range(today(), today()) },
  { label: 'Últimos 7 dias', range: () => range(addDays(today(), -6), today()) },
  { label: 'Últimos 30 dias', range: () => range(addDays(today(), -29), today()) },
  { label: 'Este mês', range: () => range(startOfMonth(today()), endOfMonth(today())) },
  {
    label: 'Mês passado',
    range: () => range(addMonths(today(), -1), endOfMonth(addMonths(today(), -1))),
  },
  {
    label: 'Este ano',
    range: () => range(new Date(today().getFullYear(), 0, 1), new Date(today().getFullYear(), 11, 31)),
  },
];

/** Atalhos para datas que estão por vir (ex.: previsão de embarque). */
export const FUTURE_PRESETS: DateRangePreset[] = [
  { label: 'Hoje', range: () => range(today(), today()) },
  { label: 'Próximos 7 dias', range: () => range(today(), addDays(today(), 6)) },
  { label: 'Próximos 30 dias', range: () => range(today(), addDays(today(), 29)) },
  { label: 'Este mês', range: () => range(startOfMonth(today()), endOfMonth(today())) },
  {
    label: 'Próximo mês',
    range: () => range(addMonths(today(), 1), endOfMonth(addMonths(today(), 1))),
  },
];

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/** Grade de 6 semanas do mês, começando no domingo. */
function monthGrid(month: Date) {
  const first = startOfMonth(month);
  const start = addDays(first, -first.getDay());
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function rangeLabel({ from, to }: DateRange) {
  if (from && to) return from === to ? display(from) : `${display(from)} – ${display(to)}`;
  if (from) return `A partir de ${display(from)}`;
  if (to) return `Até ${display(to)}`;
  return '';
}

/**
 * Calendário de um mês com seleção de período: o primeiro clique marca o
 * início, o segundo o fim (invertendo se vier antes). Com o início marcado, o
 * período acompanha o mouse antes do segundo clique.
 */
function RangeCalendar({
  value,
  onChange,
  onComplete,
}: {
  value: DateRange;
  onChange: (range: DateRange) => void;
  onComplete: () => void;
}) {
  const [month, setMonth] = useState(() => startOfMonth(value.from ? parse(value.from) : today()));
  const [hover, setHover] = useState<string | null>(null);

  // Escolhendo o fim: o período "provisório" vai do início até o dia sob o mouse.
  const picking = !!value.from && !value.to;
  const [lo, hi] = (() => {
    const end = picking ? hover ?? value.from : value.to;
    if (!value.from || !end) return [value.from, value.from];
    return value.from <= end ? [value.from, end] : [end, value.from];
  })();

  function pick(iso: string) {
    if (!picking) {
      onChange({ from: iso, to: '' });
      return;
    }
    onChange(iso < value.from ? { from: iso, to: value.from } : { from: value.from, to: iso });
    onComplete();
  }

  const todayIso = toIso(today());
  const title = month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  return (
    <div className="w-[16.5rem] select-none" onMouseLeave={() => setHover(null)}>
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth((m) => addMonths(m, -1))}
          aria-label="Mês anterior"
          className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground hover:bg-surface-alt hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-[13.5px] font-semibold capitalize text-foreground">{title}</span>
        <button
          type="button"
          onClick={() => setMonth((m) => addMonths(m, 1))}
          aria-label="Próximo mês"
          className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground hover:bg-surface-alt hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground">
        {WEEKDAYS.map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-0.5" role="grid">
        {monthGrid(month).map((day) => {
          const iso = toIso(day);
          const outside = day.getMonth() !== month.getMonth();
          const isStart = !!lo && iso === lo;
          const isEnd = !!hi && iso === hi;
          const inRange = !!lo && !!hi && iso > lo && iso < hi;
          const edge = isStart || isEnd;
          return (
            <div
              key={iso}
              className={cn(
                'relative flex h-8 items-center justify-center',
                // Faixa do período, contínua entre início e fim.
                inRange && 'bg-navy/10',
                isStart && hi && hi !== lo && 'bg-gradient-to-r from-transparent from-50% to-navy/10 to-50%',
                isEnd && lo && hi !== lo && 'bg-gradient-to-l from-transparent from-50% to-navy/10 to-50%',
              )}
            >
              <button
                type="button"
                onClick={() => pick(iso)}
                onMouseEnter={() => setHover(iso)}
                aria-label={day.toLocaleDateString('pt-BR', { dateStyle: 'full' })}
                aria-pressed={edge}
                className={cn(
                  'tabular relative grid h-8 w-8 place-items-center rounded-full text-[13px] transition-colors',
                  edge
                    ? 'bg-navy font-semibold text-accent-foreground'
                    : outside
                      ? 'text-muted-foreground/50 hover:bg-surface-alt'
                      : 'text-foreground hover:bg-surface-alt',
                  iso === todayIso && !edge && 'font-semibold text-navy ring-1 ring-inset ring-navy/40',
                )}
              >
                {day.getDate()}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-2 h-4 text-center text-[12px] text-muted-foreground">
        {picking ? 'Escolha a data final' : !value.from ? 'Escolha a data inicial' : ''}
      </p>
    </div>
  );
}

/**
 * Campo de período: uma pílula que mostra o intervalo escolhido e abre um
 * calendário com atalhos ("Este mês", "Últimos 7 dias"…). Substitui o par de
 * `<input type="date">` nativos, que mudam de cara a cada navegador.
 */
export function DateRangePicker({
  value,
  onChange,
  presets = PAST_PRESETS,
  placeholder = 'Qualquer data',
  className,
  'aria-label': ariaLabel,
}: {
  value: DateRange;
  onChange: (range: DateRange) => void;
  presets?: DateRangePreset[];
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = rangeLabel(value);
  const filled = !!(value.from || value.to);

  const presetLabel = presets.find((p) => {
    const r = p.range();
    return r.from === value.from && r.to === value.to;
  })?.label;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className={cn('relative', className)}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={ariaLabel}
            className={cn(
              'flex h-9 w-full items-center gap-2 rounded-full border bg-surface pl-3.5 pr-9 text-left text-[13.5px] transition-colors',
              'border-border-strong hover:border-navy/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
              'data-[state=open]:border-navy/50 data-[state=open]:ring-2 data-[state=open]:ring-navy/15',
            )}
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
            {filled ? (
              <span className="tabular truncate text-foreground">
                {presetLabel ? (
                  <>
                    {presetLabel}
                    <span className="ml-1.5 text-muted-foreground">{label}</span>
                  </>
                ) : (
                  label
                )}
              </span>
            ) : (
              <span className="truncate text-muted-foreground/80">{placeholder}</span>
            )}
          </button>
        </Popover.Trigger>
        {filled && (
          <button
            type="button"
            onClick={() => onChange({ from: '', to: '' })}
            aria-label="Limpar período"
            className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-surface-alt hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className="z-50 flex overflow-hidden rounded-2xl border border-border bg-surface shadow-raised animate-slide-up"
        >
          <ul className="flex w-[9.5rem] flex-col gap-0.5 border-r border-border bg-surface-alt/40 p-2">
            {presets.map((preset) => (
              <li key={preset.label}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(preset.range());
                    setOpen(false);
                  }}
                  className={cn(
                    'w-full rounded-full px-3 py-1.5 text-left text-[13px] transition-colors',
                    preset.label === presetLabel
                      ? 'bg-navy font-medium text-accent-foreground'
                      : 'text-foreground hover:bg-surface-alt',
                  )}
                >
                  {preset.label}
                </button>
              </li>
            ))}
          </ul>
          <div className="p-3">
            <RangeCalendar value={value} onChange={onChange} onComplete={() => setOpen(false)} />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
