import { useEffect, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Button } from '@/components/ui/button';

/**
 * Painel de filtros que abre logo abaixo do botão "Filtros". Trabalha sobre um
 * rascunho: nada muda na lista até clicar em Aplicar; Cancelar descarta.
 */
export function FiltersPopover<F>({
  value,
  empty,
  onApply,
  trigger,
  children,
}: {
  value: F;
  /** Filtros zerados — usados por "Limpar filtros". */
  empty: F;
  onApply: (filters: F) => void;
  /** O botão que abre o painel (ex.: `FilterTrigger`). */
  trigger: ReactNode;
  /** Campos do painel, editando o rascunho. */
  children: (draft: F, setDraft: (update: (draft: F) => F) => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  // Reabre sempre a partir do que está aplicado, descartando rascunhos abandonados.
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className="z-50 flex max-h-[var(--radix-popover-content-available-height)] w-[30rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-raised animate-slide-up"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {children(draft, (update) => setDraft((d) => update(d)))}
          </div>

          <div className="flex items-center gap-2 border-t border-border bg-surface-alt/50 px-4 py-3">
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto rounded-full"
              onClick={() => setDraft(empty)}
            >
              Limpar filtros
            </Button>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              className="rounded-full"
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
            >
              Aplicar
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
