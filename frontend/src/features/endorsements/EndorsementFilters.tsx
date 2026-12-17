import type { ReactNode } from 'react';
import { DateRangePicker, rangeLabel } from '@/components/ui/date-range-picker';
import { Field } from '@/components/ui/field';
import { FiltersPopover } from '@/components/ui/filters-popover';
import { ChoicePills, type FilterChip } from '@/components/ui/list-toolbar';
import { QuoteKind } from '@/lib/enums';

export interface EndorsementFilters {
  /** PROVISIONAL, FINAL ou EXTENDED ("Definitivas em prorrogação" do legado). */
  type: string;
  position: string;
  kind: string;
  /** 'true' = só provisórias com saldo a averbar. */
  withBalance: string;
  /** 'true' = só provisórias em aberto (nem baixadas, nem canceladas). */
  openOnly: string;
  issueFrom: string;
  issueTo: string;
  berthingFrom: string;
  berthingTo: string;
}

export const EMPTY_ENDORSEMENT_FILTERS: EndorsementFilters = {
  type: '',
  position: '',
  kind: '',
  withBalance: '',
  openOnly: '',
  issueFrom: '',
  issueTo: '',
  berthingFrom: '',
  berthingTo: '',
};

export const ENDORSEMENT_TYPE_OPTIONS = {
  PROVISIONAL: 'Provisórias',
  FINAL: 'Definitivas',
  EXTENDED: 'Em prorrogação',
};

export const ENDORSEMENT_POSITION_OPTIONS = {
  PENDING: 'Pendentes',
  FOLLOW_UP: 'Follow-up',
  SETTLED: 'Baixadas',
  CANCELED: 'Canceladas',
};

/** Parâmetros da API a partir dos filtros — só os preenchidos. */
export function endorsementFiltersToParams(f: EndorsementFilters): Record<string, string> {
  const params: Record<string, string | undefined> = {
    // "Em prorrogação" não é um tipo no banco: o backend filtra definitivas com prorrogação ativa.
    ...(f.type === 'EXTENDED' ? { extended: 'true' } : { type: f.type }),
    position: f.position,
    kind: f.kind,
    withBalance: f.withBalance,
    openOnly: f.openOnly,
    from: f.issueFrom,
    to: f.issueTo,
    berthingFrom: f.berthingFrom,
    berthingTo: f.berthingTo,
  };
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>;
}

/** Filtros aplicados em linguagem de gente, um por etiqueta. */
export function endorsementFilterChips(f: EndorsementFilters) {
  const chips: FilterChip<EndorsementFilters>[] = [];
  if (f.type)
    chips.push({ label: ENDORSEMENT_TYPE_OPTIONS[f.type as keyof typeof ENDORSEMENT_TYPE_OPTIONS], clear: ['type'] });
  if (f.position)
    chips.push({
      label: ENDORSEMENT_POSITION_OPTIONS[f.position as keyof typeof ENDORSEMENT_POSITION_OPTIONS],
      clear: ['position'],
    });
  if (f.kind) chips.push({ label: QuoteKind[f.kind as keyof typeof QuoteKind], clear: ['kind'] });
  if (f.withBalance) chips.push({ label: 'Com saldo', clear: ['withBalance'] });
  if (f.openOnly) chips.push({ label: 'Em aberto', clear: ['openOnly'] });
  if (f.issueFrom || f.issueTo)
    chips.push({
      label: `Emissão ${rangeLabel({ from: f.issueFrom, to: f.issueTo })}`,
      clear: ['issueFrom', 'issueTo'],
    });
  if (f.berthingFrom || f.berthingTo)
    chips.push({
      label: `Atracação ${rangeLabel({ from: f.berthingFrom, to: f.berthingTo })}`,
      clear: ['berthingFrom', 'berthingTo'],
    });
  return chips;
}

/** Painel de filtros da lista de averbações. */
export function EndorsementFiltersPopover({
  value,
  onApply,
  children,
}: {
  value: EndorsementFilters;
  onApply: (filters: EndorsementFilters) => void;
  /** O botão que abre o painel. */
  children: ReactNode;
}) {
  return (
    <FiltersPopover
      value={value}
      empty={EMPTY_ENDORSEMENT_FILTERS}
      onApply={onApply}
      trigger={children}
    >
      {(draft, setDraft) => {
        const set = <K extends keyof EndorsementFilters>(key: K, v: EndorsementFilters[K]) =>
          setDraft((d) => ({ ...d, [key]: v }));
        return (
          <>
            <Field label="Tipo">
              <ChoicePills
                value={draft.type}
                onChange={(v) => set('type', v)}
                options={ENDORSEMENT_TYPE_OPTIONS}
                allLabel="Todas"
              />
            </Field>

            <Field label="Posição">
              <ChoicePills
                value={draft.position}
                onChange={(v) => set('position', v)}
                options={ENDORSEMENT_POSITION_OPTIONS}
                allLabel="Qualquer"
              />
            </Field>

            <Field label="Operação">
              <ChoicePills value={draft.kind} onChange={(v) => set('kind', v)} options={QuoteKind} />
            </Field>

            <Field label="Saldo">
              <ChoicePills
                value={draft.withBalance}
                onChange={(v) => set('withBalance', v)}
                options={{ true: 'Com saldo a averbar' }}
                allLabel="Qualquer"
              />
            </Field>

            <Field label="Emissão">
              <DateRangePicker
                aria-label="Período de emissão"
                value={{ from: draft.issueFrom, to: draft.issueTo }}
                onChange={({ from, to }) => setDraft((d) => ({ ...d, issueFrom: from, issueTo: to }))}
              />
            </Field>

            <Field label="Atracação">
              <DateRangePicker
                aria-label="Período de atracação"
                value={{ from: draft.berthingFrom, to: draft.berthingTo }}
                onChange={({ from, to }) =>
                  setDraft((d) => ({ ...d, berthingFrom: from, berthingTo: to }))
                }
              />
            </Field>
          </>
        );
      }}
    </FiltersPopover>
  );
}

/**
 * Visão de abertura de Averbações: só provisórias em aberto — as únicas (PU), que recebem
 * várias definitivas, e as normais que aguardam a atracação. As definitivas já emitidas
 * ficam um clique adiante (e as da PU, dentro da provisória mãe).
 */
export const DEFAULT_ENDORSEMENT_FILTERS: EndorsementFilters = {
  ...EMPTY_ENDORSEMENT_FILTERS,
  type: 'PROVISIONAL',
  openOnly: 'true',
};
