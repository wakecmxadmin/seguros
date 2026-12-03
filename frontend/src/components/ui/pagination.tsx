import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export const PAGE_SIZES = [25, 50, 75, 100] as const;

/**
 * Páginas a exibir: sempre a primeira e a última, e duas vizinhas da atual;
 * o resto vira reticências. Ex.: 1 … 4 5 6 … 20.
 */
function pageWindow(page: number, pages: number): Array<number | 'gap'> {
  const wanted = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...wanted].sort((a, b) => a - b);
  const result: Array<number | 'gap'> = [];
  sorted.forEach((p, i) => {
    const prev = sorted[i - 1];
    if (prev !== undefined && p - prev === 2) result.push(prev + 1);
    else if (prev !== undefined && p - prev > 2) result.push('gap');
    result.push(p);
  });
  return result;
}

const pill =
  'grid h-8 min-w-[2rem] place-items-center rounded-full px-2 text-[13px] font-medium transition-colors';

/** Rodapé de lista paginada: total exibido, itens por página e navegação. */
export function Pagination({
  page,
  pages,
  total,
  perPage,
  onPageChange,
  onPerPageChange,
  noun = ['registro', 'registros'],
}: {
  page: number;
  pages: number;
  total: number;
  perPage: number;
  onPageChange: (page: number) => void;
  onPerPageChange: (perPage: number) => void;
  /** Singular e plural do que está sendo listado. */
  noun?: [string, string];
}) {
  const first = total === 0 ? 0 : (page - 1) * perPage + 1;
  const last = Math.min(page * perPage, total);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="tabular text-[13px] text-muted-foreground">
        {total === 0
          ? `Nenhum ${noun[0]}`
          : `Mostrando ${first}–${last} de ${total} ${total === 1 ? noun[0] : noun[1]}`}
      </p>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <span>Por página</span>
          <div className="flex items-center rounded-full border border-border bg-surface p-0.5">
            {PAGE_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={perPage === size}
                onClick={() => onPerPageChange(size)}
                className={cn(
                  'tabular rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors',
                  perPage === size ? 'bg-navy text-accent-foreground' : 'hover:text-foreground',
                )}
              >
                {size}
              </button>
            ))}
          </div>
        </div>

        {pages > 1 && (
          <nav aria-label="Paginação" className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label="Página anterior"
              className={cn(pill, 'text-muted-foreground hover:bg-surface-alt hover:text-foreground disabled:pointer-events-none disabled:opacity-40')}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            {pageWindow(page, pages).map((p, i) =>
              p === 'gap' ? (
                <span key={`gap-${i}`} className="px-1 text-[13px] text-muted-foreground">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  aria-current={p === page ? 'page' : undefined}
                  onClick={() => onPageChange(p)}
                  className={cn(
                    pill,
                    'tabular',
                    p === page
                      ? 'bg-navy text-accent-foreground'
                      : 'text-muted-foreground hover:bg-surface-alt hover:text-foreground',
                  )}
                >
                  {p}
                </button>
              ),
            )}
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => onPageChange(page + 1)}
              aria-label="Próxima página"
              className={cn(pill, 'text-muted-foreground hover:bg-surface-alt hover:text-foreground disabled:pointer-events-none disabled:opacity-40')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
