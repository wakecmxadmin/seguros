import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONE = {
  neutral: 'text-foreground',
  danger: 'text-danger',
  warning: 'text-warning',
  import: 'text-kind-import',
  export: 'text-kind-export',
  quote: 'text-quote',
  provisional: 'text-provisional',
  final: 'text-final',
} as const;

export type KpiTone = keyof typeof TONE;

/** Grupo de indicadores com um título curto ("Pede ação", "Emitidos em dezembro"). */
export function KpiGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      <div className="flex flex-wrap gap-2.5">{children}</div>
    </div>
  );
}

/**
 * Indicador compacto. Com `onClick` vira atalho para o filtro correspondente —
 * todo indicador deve levar a uma ação, nunca ser só decorativo.
 */
export function Kpi({
  value,
  label,
  tone = 'neutral',
  onClick,
}: {
  value: number;
  label: string;
  tone?: KpiTone;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={cn('tabular block text-[18px] font-semibold', TONE[tone])}>{value}</span>
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
    </>
  );
  const className = cn(
    'min-w-[112px] rounded-md border px-3.5 py-2 text-left',
    tone === 'danger' ? 'border-danger/25 bg-danger/6' : 'border-border bg-surface',
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      title="Filtrar a lista"
      className={cn(className, 'transition-colors hover:border-border-strong hover:bg-surface-alt')}
    >
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
