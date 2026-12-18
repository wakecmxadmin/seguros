import { useOutletContext } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Field } from '@/components/ui/field';
import { Combobox } from '@/components/ui/combobox';

/** Filtros comuns a todos os relatórios; ficam no layout para valerem ao trocar de relatório. */
export interface Filters {
  from: string;
  to: string;
  kind: string;
  clientId: string | null;
  partnerId: string | null;
  insurerId: string | null;
}

export interface ReportsContext {
  filters: Filters;
  invalidPeriod: boolean;
}

export const useReportsContext = () => useOutletContext<ReportsContext>();

const today = () => new Date().toISOString().slice(0, 10);

/** Período padrão: do dia 1º do mês até hoje. */
export function defaultFilters(): Filters {
  return {
    from: `${today().slice(0, 8)}01`,
    to: today(),
    kind: '',
    clientId: null,
    partnerId: null,
    insurerId: null,
  };
}

export function paramsOf(filters: Filters) {
  return {
    from: filters.from || undefined,
    to: filters.to || undefined,
    kind: filters.kind || undefined,
    clientId: filters.clientId ?? undefined,
    partnerId: filters.partnerId ?? undefined,
    insurerId: filters.insurerId ?? undefined,
  };
}

export function ReportFiltersBar({
  filters,
  onChange,
  invalidPeriod,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  invalidPeriod: boolean;
}) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });

  return (
    <div className="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-3 shadow-card sm:grid-cols-2 xl:grid-cols-6">
      <Field label="De" error={invalidPeriod ? 'Data inicial após a final.' : undefined}>
        <Input type="date" value={filters.from} onChange={(e) => set('from', e.target.value)} />
      </Field>
      <Field label="Até">
        <Input type="date" value={filters.to} onChange={(e) => set('to', e.target.value)} />
      </Field>
      <Field label="Tipo">
        <Select value={filters.kind} onChange={(e) => set('kind', e.target.value)}>
          <option value="">Todos</option>
          <option value="IMPORT">Importação</option>
          <option value="EXPORT">Exportação</option>
          <option value="EXTENDED">Prorrogadas</option>
        </Select>
      </Field>
      <Field label="Cliente">
        <Combobox
          endpoint="/companies/options"
          params={{ role: 'CLIENT' }}
          value={filters.clientId}
          placeholder="Todos"
          onChange={(id) => set('clientId', id)}
        />
      </Field>
      <Field label="Parceiro">
        <Combobox
          endpoint="/companies/options"
          params={{ role: 'PARTNER' }}
          value={filters.partnerId}
          placeholder="Todos"
          onChange={(id) => set('partnerId', id)}
        />
      </Field>
      <Field label="Seguradora">
        <Combobox
          endpoint="/companies/options"
          params={{ role: 'INSURER' }}
          value={filters.insurerId}
          placeholder="Todas"
          onChange={(id) => set('insurerId', id)}
        />
      </Field>
    </div>
  );
}
