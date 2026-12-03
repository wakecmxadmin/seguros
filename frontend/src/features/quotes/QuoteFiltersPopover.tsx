import type { ReactNode } from 'react';
import { DateRangePicker, FUTURE_PRESETS, rangeLabel } from '@/components/ui/date-range-picker';
import { Field } from '@/components/ui/field';
import { FiltersPopover } from '@/components/ui/filters-popover';
import { ChoicePills, type FilterChip } from '@/components/ui/list-toolbar';
import { Select } from '@/components/ui/select';
import { Modal, QuoteKind, QuotePosition, QuoteStatus } from '@/lib/enums';

export interface QuoteFilters {
  status: string;
  kind: string;
  modal: string;
  position: string;
  /** Período de emissão (`issueDate`). */
  issueFrom: string;
  issueTo: string;
  /** Período da previsão de embarque (`departureForecast`). */
  shipFrom: string;
  shipTo: string;
}

export const EMPTY_FILTERS: QuoteFilters = {
  status: '',
  kind: '',
  modal: '',
  position: '',
  issueFrom: '',
  issueTo: '',
  shipFrom: '',
  shipTo: '',
};

/** Parâmetros da API a partir dos filtros — só os preenchidos. */
export function filtersToParams(f: QuoteFilters): Record<string, string> {
  const params: Record<string, string | undefined> = {
    status: f.status,
    kind: f.kind,
    modal: f.modal,
    position: f.position,
    from: f.issueFrom,
    to: f.issueTo,
    shipFrom: f.shipFrom,
    shipTo: f.shipTo,
  };
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>;
}

/** Filtros aplicados em linguagem de gente, um por etiqueta. */
export function activeFilterChips(f: QuoteFilters) {
  const chips: FilterChip<QuoteFilters>[] = [];
  if (f.status) chips.push({ label: QuoteStatus[f.status as keyof typeof QuoteStatus], clear: ['status'] });
  if (f.kind) chips.push({ label: QuoteKind[f.kind as keyof typeof QuoteKind], clear: ['kind'] });
  if (f.modal) chips.push({ label: Modal[f.modal as keyof typeof Modal], clear: ['modal'] });
  if (f.position)
    chips.push({ label: QuotePosition[f.position as keyof typeof QuotePosition], clear: ['position'] });
  if (f.issueFrom || f.issueTo)
    chips.push({
      label: `Emissão ${rangeLabel({ from: f.issueFrom, to: f.issueTo })}`,
      clear: ['issueFrom', 'issueTo'],
    });
  if (f.shipFrom || f.shipTo)
    chips.push({
      label: `Embarque ${rangeLabel({ from: f.shipFrom, to: f.shipTo })}`,
      clear: ['shipFrom', 'shipTo'],
    });
  return chips;
}

/** Painel de filtros da lista de cotações. */
export function QuoteFiltersPopover({
  value,
  onApply,
  children,
}: {
  value: QuoteFilters;
  onApply: (filters: QuoteFilters) => void;
  /** O botão que abre o painel. */
  children: ReactNode;
}) {
  return (
    <FiltersPopover value={value} empty={EMPTY_FILTERS} onApply={onApply} trigger={children}>
      {(draft, setDraft) => {
        const set = <K extends keyof QuoteFilters>(key: K, v: QuoteFilters[K]) =>
          setDraft((d) => ({ ...d, [key]: v }));
        return (
          <>
            <Field label="Situação">
              <ChoicePills value={draft.status} onChange={(v) => set('status', v)} options={QuoteStatus} />
            </Field>

            <Field label="Operação">
              <ChoicePills value={draft.kind} onChange={(v) => set('kind', v)} options={QuoteKind} />
            </Field>

            <Field label="Tipo de transporte">
              <ChoicePills value={draft.modal} onChange={(v) => set('modal', v)} options={Modal} />
            </Field>

            <Field label="Posição comercial" htmlFor="filter-position">
              <Select
                id="filter-position"
                className="h-9 rounded-full pl-3.5 text-[13.5px]"
                value={draft.position}
                onChange={(e) => set('position', e.target.value)}
              >
                <option value="">Todas</option>
                {Object.entries(QuotePosition).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Emissão">
              <DateRangePicker
                aria-label="Período de emissão"
                value={{ from: draft.issueFrom, to: draft.issueTo }}
                onChange={({ from, to }) => setDraft((d) => ({ ...d, issueFrom: from, issueTo: to }))}
              />
            </Field>

            <Field label="Previsão de embarque">
              <DateRangePicker
                aria-label="Período da previsão de embarque"
                presets={FUTURE_PRESETS}
                value={{ from: draft.shipFrom, to: draft.shipTo }}
                onChange={({ from, to }) => setDraft((d) => ({ ...d, shipFrom: from, shipTo: to }))}
              />
            </Field>
          </>
        );
      }}
    </FiltersPopover>
  );
}
