import { ReactNode, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CollapsibleCardProps {
  title: string;
  icon?: ReactNode;
  /** Conteúdo extra à direita do título (ex.: spinner de carregamento). */
  extra?: ReactNode;
  /** Chave para lembrar se o card fica aberto ou recolhido neste navegador. */
  storageKey: string;
  className?: string;
  children: ReactNode;
}

function readOpen(key: string): boolean {
  try {
    return localStorage.getItem(`card:${key}`) !== 'closed';
  } catch {
    return true;
  }
}

/** Card de coluna lateral que abre e recolhe clicando no cabeçalho. */
export function CollapsibleCard({
  title,
  icon,
  extra,
  storageKey,
  className,
  children,
}: CollapsibleCardProps) {
  const [open, setOpen] = useState(() => readOpen(storageKey));

  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(`card:${storageKey}`, next ? 'open' : 'closed');
    } catch {
      // sem persistência — vale só até sair da tela
    }
  }

  return (
    <section
      className={cn(
        'overflow-hidden rounded-lg border border-border bg-surface shadow-card',
        className,
      )}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={cn(
          'flex w-full items-center gap-1.5 bg-surface-alt/60 px-4 py-2.5 text-left transition-colors hover:bg-surface-alt',
          open && 'border-b border-border',
        )}
      >
        {icon}
        <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {extra}
          <ChevronDown
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform',
              !open && '-rotate-90',
            )}
          />
        </span>
      </button>
      {open && children}
    </section>
  );
}
