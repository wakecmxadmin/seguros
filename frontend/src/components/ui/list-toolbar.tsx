import { forwardRef, type ReactNode } from 'react';
import { Filter, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Peças da barra acima das listas (cotações, averbações…): botão de Filtros,
 * filtros rápidos em pílula, etiquetas dos filtros aplicados e busca. Tudo em
 * pílula e com a mesma altura (36px), para a barra ler como uma coisa só.
 */

/** Filtro aplicado, em linguagem de gente; `clear` são os campos que ele limpa. */
export interface FilterChip<F> {
  label: string;
  clear: Array<keyof F>;
}

/** Atalho de filtro: liga/desliga os campos que controla. */
export interface QuickFilter<F> {
  label: string;
  fields: Array<keyof F>;
  active: boolean;
  set: Partial<F>;
  /** Total da categoria (geral, independe dos demais filtros). */
  count?: number;
  /** Classe de cor do ponto à esquerda, quando a categoria tem cor própria. */
  dot?: string;
}

/** Liga o atalho, ou desliga (limpando os campos dele) se já estiver ativo. */
export function toggleQuickFilter<F>(filters: F, quick: QuickFilter<F>): F {
  const cleared = Object.fromEntries(quick.fields.map((key) => [key, '']));
  return { ...filters, ...(quick.active ? cleared : quick.set) };
}

/** Etiquetas só do que os atalhos ativos não mostram — sem repetir informação. */
export function chipsNotInQuick<F>(chips: FilterChip<F>[], quick: QuickFilter<F>[]) {
  return chips.filter(
    (chip) => !quick.some((q) => q.active && chip.clear.every((key) => q.fields.includes(key))),
  );
}

/** Remove um filtro aplicado, limpando os campos da etiqueta. */
export function removeChip<F>(filters: F, chip: FilterChip<F>): F {
  return { ...filters, ...Object.fromEntries(chip.clear.map((key) => [key, ''])) };
}

/** Botão "Filtros" — usado como gatilho do painel (`FiltersPopover`). */
export const FilterTrigger = forwardRef<HTMLButtonElement, { count: number } & React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ count, className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-navy transition-colors',
        'hover:border-navy/30 hover:bg-navy/5 data-[state=open]:border-navy/30 data-[state=open]:bg-navy/8',
        className,
      )}
      {...props}
    >
      <Filter className="h-3.5 w-3.5" />
      Filtros
      {count > 0 && (
        <span className="tabular ml-0.5 rounded-full bg-navy px-1.5 text-[11px] font-semibold leading-[18px] text-accent-foreground">
          {count}
        </span>
      )}
    </button>
  ),
);
FilterTrigger.displayName = 'FilterTrigger';

export function QuickFilterPills<F>({
  items,
  onToggle,
}: {
  items: QuickFilter<F>[];
  onToggle: (quick: QuickFilter<F>) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtros rápidos">
      {items.map((quick) => (
        <button
          key={quick.label}
          type="button"
          aria-pressed={quick.active}
          onClick={() => onToggle(quick)}
          className={cn(
            'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors',
            quick.active
              ? 'border-navy bg-navy text-accent-foreground'
              : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
          )}
        >
          {quick.dot && !quick.active && (
            <span className={cn('h-1.5 w-1.5 rounded-full', quick.dot)} aria-hidden />
          )}
          {quick.label}
          {quick.count !== undefined && (
            <span
              className={cn(
                'tabular rounded-full px-1.5 text-[11.5px] leading-[18px]',
                quick.active ? 'bg-white/20 text-accent-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {quick.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function FilterChips<F>({
  chips,
  onRemove,
  onClearAll,
  showClearAll,
}: {
  chips: FilterChip<F>[];
  onRemove: (chip: FilterChip<F>) => void;
  onClearAll: () => void;
  /** "Limpar" aparece quando há mais de um filtro aplicado (contando os atalhos). */
  showClearAll: boolean;
}) {
  return (
    <>
      {chips.length > 0 && <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />}
      {chips.map((chip) => (
        <span
          key={chip.label}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-border bg-surface pl-3 pr-1 text-[12.5px] text-foreground"
        >
          {chip.label}
          <button
            type="button"
            onClick={() => onRemove(chip)}
            className="grid h-5 w-5 place-items-center rounded-full text-muted-foreground hover:bg-surface-alt hover:text-foreground"
            aria-label={`Remover filtro ${chip.label}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
      {showClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="px-1 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
        >
          Limpar
        </button>
      )}
    </>
  );
}

export function SearchPill({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative min-w-0 flex-1 sm:w-[320px] sm:flex-none">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Buscar"
        className="h-9 rounded-full pl-9 text-[13.5px]"
      />
    </div>
  );
}

/** Layout da barra: filtros à esquerda; busca e ações à direita. */
export function ListToolbar({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">{left}</div>
      <div className="flex w-full items-center gap-2 sm:w-auto">{right}</div>
    </div>
  );
}

/** Grupo de opções exclusivas em pílulas — para 2 a 5 opções no painel de filtros. */
export function ChoicePills({
  value,
  onChange,
  options,
  allLabel = 'Todos',
}: {
  value: string;
  onChange: (value: string) => void;
  options: Record<string, string>;
  allLabel?: string;
}) {
  const entries: Array<[string, string]> = [['', allLabel], ...Object.entries(options)];
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={value === key}
          className={cn(
            'rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors',
            value === key
              ? 'border-navy/30 bg-navy/8 text-navy'
              : 'border-border text-muted-foreground hover:bg-surface-alt hover:text-foreground',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Faixa que aparece acima da tabela quando há linhas marcadas: quantas estão
 * selecionadas, as ações em lote e "Limpar seleção".
 */
export function SelectionBar({
  count,
  noun,
  feminine = false,
  onClear,
  children,
}: {
  count: number;
  /** Singular e plural do que está selecionado. */
  noun: [string, string];
  /** Concordância: "comissões selecionadas" x "numerários selecionados". */
  feminine?: boolean;
  onClear: () => void;
  /** Ações em lote (botões em pílula). */
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-full border border-navy/20 bg-navy/5 py-1.5 pl-4 pr-1.5 animate-fade-in">
      <span className="tabular text-[13px] font-medium text-navy">
        {count} {count === 1 ? noun[0] : noun[1]} {`selecionad${feminine ? 'a' : 'o'}${count === 1 ? '' : 's'}`}
      </span>
      <button
        type="button"
        onClick={onClear}
        className="px-1 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
      >
        Limpar seleção
      </button>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

/** Alternância entre visões da mesma lista (ex.: Lançamentos / Extrato), em pílula. */
export function SegmentedPills<V extends string>({
  value,
  onChange,
  options,
}: {
  value: V;
  onChange: (value: V) => void;
  options: Array<{ value: V; label: string; icon?: React.ComponentType<{ className?: string }> }>;
}) {
  return (
    <div className="flex h-9 shrink-0 items-center rounded-full border border-border bg-surface p-0.5" role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'flex h-full items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors',
            value === option.value ? 'bg-navy text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {option.icon && <option.icon className="h-3.5 w-3.5" />}
          {option.label}
        </button>
      ))}
    </div>
  );
}
