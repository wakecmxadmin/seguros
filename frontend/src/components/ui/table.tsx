import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: string;
  /** Alinha à direita — use para valores numéricos. */
  numeric?: boolean;
  width?: string;
  render: (row: T) => ReactNode;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Faixa colorida na borda esquerda — usada para status. */
  rowAccent?: (row: T) => string | undefined;
  onRowClick?: (row: T) => void;
  footer?: ReactNode;
  /** Linhas mais baixas, uma linha de texto por célula — listas longas. */
  dense?: boolean;
  /** Seleção por checkbox, para ações em lote (ex.: enviar numerários). */
  selection?: {
    selected: Set<string>;
    onChange: (next: Set<string>) => void;
    /** Linhas que podem ser marcadas; as demais ficam sem checkbox. */
    canSelect?: (row: T) => boolean;
  };
  /** Linha de total no rodapé, por chave de coluna (ex.: `{ amount: '1.234,56' }`). */
  summary?: { label: string; cells: Record<string, ReactNode> };
}

const checkboxClass =
  'h-4 w-4 cursor-pointer rounded border-border-strong text-navy focus:ring-2 focus:ring-ring/40';

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  rowAccent,
  onRowClick,
  footer,
  dense,
  selection,
  summary,
}: DataTableProps<T>) {
  const selectableRows = selection ? rows.filter((r) => selection.canSelect?.(r) ?? true) : [];
  const allSelected =
    selectableRows.length > 0 && selectableRows.every((r) => selection!.selected.has(rowKey(r)));

  function toggle(key: string) {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    selection.onChange(next);
  }

  const cellPad = dense ? 'px-3 py-2' : 'px-4 py-2.5';

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-border bg-surface-alt/60">
            {selection && (
              <th className={cn('w-10', cellPad)}>
                {selectableRows.length > 0 && (
                  <input
                    type="checkbox"
                    checked={allSelected}
                    aria-label="Selecionar todos da página"
                    onChange={() =>
                      selection.onChange(allSelected ? new Set() : new Set(selectableRows.map(rowKey)))
                    }
                    className={checkboxClass}
                  />
                )}
              </th>
            )}
            {columns.map((col) => (
              <th
                key={col.key}
                style={col.width ? { width: col.width } : undefined}
                className={cn(
                  'px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground',
                  dense && 'whitespace-nowrap px-3 py-2',
                  col.numeric && 'text-right',
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const accent = rowAccent?.(row);
            return (
              <tr
                key={rowKey(row)}
                onClick={() => onRowClick?.(row)}
                className={cn(
                  'border-b border-border transition-colors last:border-0',
                  onRowClick && 'cursor-pointer',
                  'hover:bg-surface-alt/50',
                )}
                style={accent ? { boxShadow: `inset 3px 0 0 0 ${accent}` } : undefined}
              >
                {selection && (
                  // A célula do checkbox não abre a linha: marcar não é o mesmo que clicar.
                  <td className={cn('w-10', cellPad)} onClick={(e) => e.stopPropagation()}>
                    {(selection.canSelect?.(row) ?? true) && (
                      <input
                        type="checkbox"
                        checked={selection.selected.has(rowKey(row))}
                        onChange={() => toggle(rowKey(row))}
                        aria-label="Selecionar linha"
                        className={checkboxClass}
                      />
                    )}
                  </td>
                )}
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-4 py-2.5 text-[13.5px] text-foreground',
                      dense && 'whitespace-nowrap px-3 py-2',
                      col.numeric && 'tabular text-right',
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {summary && (
          <tfoot>
            <tr className="border-t border-border bg-surface-alt/60">
              {selection && <td className={cellPad} />}
              {columns.map((col, i) => (
                <td
                  key={col.key}
                  className={cn(
                    'text-[13.5px] font-semibold text-foreground',
                    cellPad,
                    dense && 'whitespace-nowrap',
                    col.numeric && 'tabular text-right',
                  )}
                >
                  {i === 0 ? summary.label : summary.cells[col.key]}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
        {footer}
      </table>
    </div>
  );
}
