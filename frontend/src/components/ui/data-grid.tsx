import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ArrowDown, ArrowUp, ListFilter, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  formatCell,
  isNumericType,
  type SheetColumn,
  type SheetData,
  type SheetRow,
} from '@/lib/sheet';

/**
 * Grade no estilo planilha: numeração de linhas, ordenação, filtro por valores
 * (como o filtro automático do Excel), colunas redimensionáveis, seleção de
 * intervalo com mouse ou teclado e Ctrl+C colando direto no Excel.
 */

interface Cell {
  r: number;
  c: number;
}
interface Selection {
  anchor: Cell;
  focus: Cell;
}
type Sort = { key: string; dir: 'asc' | 'desc' } | null;

const EMPTY_LABEL = '(vazio)';
const ROW_NUMBER_WIDTH = 48;

const defaultWidth = (col: SheetColumn) => Math.max(84, Math.min(320, (col.width ?? 14) * 8 + 24));

function compare(col: SheetColumn, a: SheetRow, b: SheetRow) {
  const x = a[col.key];
  const y = b[col.key];
  const xe = x === null || x === undefined || x === '';
  const ye = y === null || y === undefined || y === '';
  if (xe || ye) return xe === ye ? 0 : xe ? 1 : -1; // vazios sempre ao final
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  return String(x).localeCompare(String(y), 'pt-BR', { numeric: true, sensitivity: 'base' });
}

export function DataGrid({
  columns,
  rows,
  totals,
  totalsLabel,
  onOpenRow,
  className,
}: Pick<SheetData, 'columns' | 'rows' | 'totals' | 'totalsLabel'> & {
  onOpenRow?: (row: SheetRow) => void;
  className?: string;
}) {
  const [sort, setSort] = useState<Sort>(null);
  const [filters, setFilters] = useState<Record<string, Set<string>>>({});
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [selection, setSelection] = useState<Selection | null>(null);
  const dragging = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const widthOf = (col: SheetColumn) => widths[col.key] ?? defaultWidth(col);

  // --- Linhas visíveis (filtro + ordenação) --------------------------------

  const textOf = useCallback(
    (col: SheetColumn, row: SheetRow) => formatCell(col, row[col.key]) || EMPTY_LABEL,
    [],
  );

  const passes = useCallback(
    (row: SheetRow, skip?: string) =>
      columns.every((col) => {
        const allowed = filters[col.key];
        return !allowed || col.key === skip || allowed.has(textOf(col, row));
      }),
    [columns, filters, textOf],
  );

  const view = useMemo(() => {
    const filtered = rows.filter((r) => passes(r));
    const col = sort && columns.find((c) => c.key === sort.key);
    if (!sort || !col) return filtered;
    const sign = sort.dir === 'asc' ? 1 : -1;
    // Vazios ficam no fim nas duas direções, por isso o sinal só vale para os preenchidos.
    return [...filtered].sort((a, b) => {
      const empty = (r: SheetRow) => r[col.key] === null || r[col.key] === undefined || r[col.key] === '';
      if (empty(a) || empty(b)) return compare(col, a, b);
      return sign * compare(col, a, b);
    });
  }, [rows, passes, sort, columns]);

  // Mudou o conjunto de linhas: a seleção antiga pode apontar para fora.
  useEffect(() => {
    setSelection((s) => (s && s.focus.r < view.length && s.anchor.r < view.length ? s : null));
  }, [view.length]);

  // --- Seleção -----------------------------------------------------------------

  const lastRow = view.length - 1;
  const lastCol = columns.length - 1;

  const range = useMemo(() => {
    if (!selection) return null;
    const { anchor, focus } = selection;
    return {
      r1: Math.min(anchor.r, focus.r),
      r2: Math.max(anchor.r, focus.r),
      c1: Math.min(anchor.c, focus.c),
      c2: Math.max(anchor.c, focus.c),
    };
  }, [selection]);

  const inRange = (r: number, c: number) =>
    !!range && r >= range.r1 && r <= range.r2 && c >= range.c1 && c <= range.c2;

  useEffect(() => {
    const stop = () => {
      dragging.current = false;
    };
    window.addEventListener('mouseup', stop);
    return () => window.removeEventListener('mouseup', stop);
  }, []);

  // Mantém a célula ativa à vista ao navegar pelo teclado.
  useEffect(() => {
    if (!selection) return;
    const { r, c } = selection.focus;
    containerRef.current
      ?.querySelector(`[data-cell="${r}:${c}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selection?.focus.r, selection?.focus.c]); // eslint-disable-line react-hooks/exhaustive-deps

  function move(dr: number, dc: number, extend: boolean, jump: boolean) {
    if (!view.length) return;
    setSelection((s) => {
      const from = s?.focus ?? { r: 0, c: 0 };
      const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
      const next: Cell = {
        r: jump && dr ? (dr > 0 ? lastRow : 0) : clamp(from.r + dr, lastRow),
        c: jump && dc ? (dc > 0 ? lastCol : 0) : clamp(from.c + dc, lastCol),
      };
      return { anchor: extend && s ? s.anchor : next, focus: next };
    });
  }

  function copySelection() {
    if (!range) return;
    const lines: string[] = [];
    for (let r = range.r1; r <= range.r2; r++) {
      const cells: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) cells.push(formatCell(columns[c], view[r][columns[c].key]));
      lines.push(cells.join('\t'));
    }
    void navigator.clipboard
      .writeText(lines.join('\n'))
      .then(() => {
        const n = (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1);
        toast.success(n === 1 ? 'Célula copiada.' : `${n} células copiadas.`);
      })
      .catch(() => toast.error('Não foi possível copiar.'));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    if (arrows[e.key]) {
      e.preventDefault();
      move(arrows[e.key][0], arrows[e.key][1], e.shiftKey, mod);
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      move(e.key === 'PageDown' ? 15 : -15, 0, e.shiftKey, false);
    } else if (e.key === 'Home') {
      e.preventDefault();
      move(mod ? -Infinity : 0, -Infinity, e.shiftKey, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      move(mod ? Infinity : 0, Infinity, e.shiftKey, true);
    } else if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      if (view.length) setSelection({ anchor: { r: 0, c: 0 }, focus: { r: lastRow, c: lastCol } });
    } else if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copySelection();
    } else if (e.key === 'Enter' && selection && onOpenRow) {
      e.preventDefault();
      onOpenRow(view[selection.focus.r]);
    } else if (e.key === 'Escape') {
      setSelection(null);
    }
  }

  // --- Resumo da seleção (barra de status, como no Excel) -------------------------

  const summary = useMemo(() => {
    if (!range || (range.r1 === range.r2 && range.c1 === range.c2)) return null;
    let count = 0;
    let numbers = 0;
    let sum = 0;
    for (let r = range.r1; r <= range.r2; r++) {
      for (let c = range.c1; c <= range.c2; c++) {
        const col = columns[c];
        const v = view[r][col.key];
        if (v === null || v === undefined || v === '') continue;
        count++;
        if (isNumericType(col.type) && typeof v === 'number') {
          numbers++;
          sum += v;
        }
      }
    }
    return { count, numbers, sum };
  }, [range, view, columns]);

  // --- Redimensionar colunas --------------------------------------------------------

  function startResize(e: React.MouseEvent, col: SheetColumn) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = widthOf(col);
    const onMove = (ev: MouseEvent) =>
      setWidths((w) => ({ ...w, [col.key]: Math.max(56, startWidth + ev.clientX - startX) }));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function toggleSort(col: SheetColumn) {
    setSort((s) =>
      s?.key !== col.key ? { key: col.key, dir: 'asc' } : s.dir === 'asc' ? { key: col.key, dir: 'desc' } : null,
    );
  }

  const tableWidth = ROW_NUMBER_WIDTH + columns.reduce((acc, c) => acc + widthOf(c), 0);
  const activeFilters = Object.keys(filters).length;

  return (
    <div className={cn('overflow-hidden rounded-lg border border-border bg-surface shadow-card', className)}>
      <div
        ref={containerRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="max-h-[calc(100vh-21rem)] min-h-[260px] select-none overflow-auto outline-none"
      >
        <table
          className="border-separate border-spacing-0 text-[13px]"
          style={{ width: tableWidth, tableLayout: 'fixed' }}
        >
          <colgroup>
            <col style={{ width: ROW_NUMBER_WIDTH }} />
            {columns.map((c) => (
              <col key={c.key} style={{ width: widthOf(c) }} />
            ))}
          </colgroup>

          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 border-b border-r border-border bg-surface-alt" />
              {columns.map((col, c) => {
                const sorted = sort?.key === col.key ? sort.dir : null;
                return (
                  <th
                    key={col.key}
                    className={cn(
                      'sticky top-0 z-20 border-b border-r border-border bg-surface-alt p-0 text-[12px] font-semibold text-muted-foreground',
                      selection && c >= (range?.c1 ?? 0) && c <= (range?.c2 ?? -1) && 'text-foreground',
                    )}
                  >
                    <div className="relative flex h-8 items-center">
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        title={`Ordenar por ${col.label}`}
                        className={cn(
                          'flex h-full min-w-0 flex-1 items-center gap-1 px-2 hover:bg-border/40',
                          isNumericType(col.type) ? 'justify-end text-right' : 'text-left',
                        )}
                      >
                        <span className="truncate">{col.label}</span>
                        {sorted === 'asc' && <ArrowUp className="h-3 w-3 shrink-0 text-teal" />}
                        {sorted === 'desc' && <ArrowDown className="h-3 w-3 shrink-0 text-teal" />}
                      </button>
                      <ColumnFilter
                        col={col}
                        rows={rows.filter((r) => passes(r, col.key))}
                        selected={filters[col.key]}
                        textOf={textOf}
                        onChange={(set) =>
                          setFilters((f) => {
                            const next = { ...f };
                            if (set) next[col.key] = set;
                            else delete next[col.key];
                            return next;
                          })
                        }
                      />
                      <span
                        onMouseDown={(e) => startResize(e, col)}
                        onDoubleClick={() => setWidths((w) => ({ ...w, [col.key]: defaultWidth(col) }))}
                        className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-teal/40"
                      />
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {view.map((row, r) => {
              const rowSelected = !!range && r >= range.r1 && r <= range.r2;
              return (
                <tr key={r}>
                  <td
                    onMouseDown={(e) => {
                      containerRef.current?.focus();
                      // Linha inteira: âncora na primeira coluna, foco na última.
                      setSelection((s) => ({
                        anchor: { r: e.shiftKey && s ? s.anchor.r : r, c: 0 },
                        focus: { r, c: lastCol },
                      }));
                    }}
                    className={cn(
                      'sticky left-0 z-10 cursor-pointer border-b border-r border-border bg-surface-alt px-1 text-center text-[11.5px] tabular text-muted-foreground',
                      rowSelected && 'bg-teal/15 font-semibold text-foreground',
                    )}
                  >
                    {r + 1}
                  </td>
                  {columns.map((col, c) => {
                    const text = formatCell(col, row[col.key]);
                    const isFocus = selection?.focus.r === r && selection.focus.c === c;
                    return (
                      <td
                        key={col.key}
                        data-cell={`${r}:${c}`}
                        title={text.length > 18 ? text : undefined}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          containerRef.current?.focus();
                          dragging.current = true;
                          const here = { r, c };
                          setSelection((s) => ({ anchor: e.shiftKey && s ? s.anchor : here, focus: here }));
                        }}
                        onMouseEnter={() => {
                          if (dragging.current) setSelection((s) => (s ? { ...s, focus: { r, c } } : s));
                        }}
                        onDoubleClick={() => onOpenRow?.(row)}
                        className={cn(
                          'h-7 truncate border-b border-r border-border/70 px-2',
                          isNumericType(col.type) && 'tabular text-right',
                          inRange(r, c) && 'bg-teal/10',
                          isFocus && 'bg-surface outline outline-2 -outline-offset-2 outline-teal',
                        )}
                      >
                        {text}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>

          {totals && (
            <tfoot>
              <tr>
                <td className="sticky bottom-0 left-0 z-20 border-r border-t border-border bg-surface-alt" />
                {columns.map((col, c) => {
                  const value = totals[col.key];
                  return (
                    <td
                      key={col.key}
                      className={cn(
                        'sticky bottom-0 z-10 h-8 truncate border-r border-t border-border bg-surface-alt px-2 text-[13px] font-semibold',
                        isNumericType(col.type) && 'tabular text-right',
                      )}
                    >
                      {c === 0 ? totalsLabel : col.total && value != null ? formatCell(col, value) : ''}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-surface-alt/60 px-3 py-1.5 text-[12.5px] text-muted-foreground">
        <span>
          {view.length === rows.length
            ? `${rows.length} ${rows.length === 1 ? 'linha' : 'linhas'}`
            : `${view.length} de ${rows.length} linhas`}
        </span>
        {(activeFilters > 0 || sort) && (
          <button
            type="button"
            className="text-teal hover:underline"
            onClick={() => {
              setFilters({});
              setSort(null);
            }}
          >
            Limpar filtros e ordem
          </button>
        )}
        <span className="ml-auto flex items-center gap-4">
          {summary ? (
            <>
              <span>Contagem: <b className="tabular font-semibold text-foreground">{summary.count}</b></span>
              {summary.numbers > 0 && (
                <>
                  <span>Soma: <b className="tabular font-semibold text-foreground">{formatMoney(summary.sum)}</b></span>
                  <span>
                    Média:{' '}
                    <b className="tabular font-semibold text-foreground">{formatMoney(summary.sum / summary.numbers)}</b>
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="hidden sm:inline">
              Clique ou use as setas · Ctrl+C copia para o Excel{onOpenRow ? ' · duplo clique abre o processo' : ''}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Filtro por valores de uma coluna — lista os valores distintos com caixas de seleção. */
function ColumnFilter({
  col,
  rows,
  selected,
  textOf,
  onChange,
}: {
  col: SheetColumn;
  /** Linhas que passam pelos filtros das OUTRAS colunas. */
  rows: SheetRow[];
  selected?: Set<string>;
  textOf: (col: SheetColumn, row: SheetRow) => string;
  onChange: (set: Set<string> | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Set<string>>(new Set());

  const distinct = useMemo(() => {
    if (!open) return [];
    const values = Array.from(new Set(rows.map((r) => textOf(col, r))));
    return values.sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  }, [open, rows, col, textOf]);

  useEffect(() => {
    if (open) {
      setSearch('');
      setDraft(new Set(selected ?? distinct));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = distinct.filter((v) => v.toLowerCase().includes(search.trim().toLowerCase()));
  const allShownChecked = shown.length > 0 && shown.every((v) => draft.has(v));

  function toggle(value: string) {
    setDraft((d) => {
      const next = new Set(d);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function toggleAllShown() {
    setDraft((d) => {
      const next = new Set(d);
      for (const v of shown) {
        if (allShownChecked) next.delete(v);
        else next.add(v);
      }
      return next;
    });
  }

  function apply() {
    onChange(distinct.every((v) => draft.has(v)) ? null : draft);
    setOpen(false);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          title={`Filtrar ${col.label}`}
          aria-label={`Filtrar ${col.label}`}
          className={cn(
            'mr-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-border/60',
            selected ? 'bg-teal/15 text-teal' : 'text-muted-foreground/60 hover:text-foreground',
          )}
        >
          <ListFilter className="h-3 w-3" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={12}
          className="z-50 w-64 overflow-hidden rounded-xl border border-border bg-surface shadow-raised"
        >
          <div className="border-b border-border p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar"
                className="h-8 w-full rounded-md border border-border bg-surface pl-7 pr-2 text-[13px] outline-none focus:border-teal"
              />
            </div>
          </div>
          <div className="max-h-60 overflow-y-auto p-1.5 text-[13px]">
            <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 font-medium hover:bg-surface-alt">
              <input type="checkbox" checked={allShownChecked} onChange={toggleAllShown} />
              (Selecionar tudo)
            </label>
            {shown.map((v) => (
              <label key={v} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-surface-alt">
                <input type="checkbox" checked={draft.has(v)} onChange={() => toggle(v)} />
                <span className="truncate" title={v}>{v}</span>
              </label>
            ))}
            {shown.length === 0 && <p className="px-2 py-3 text-muted-foreground">Nenhum valor.</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-border bg-surface-alt/50 p-2">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={apply} disabled={draft.size === 0}>
              OK
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
