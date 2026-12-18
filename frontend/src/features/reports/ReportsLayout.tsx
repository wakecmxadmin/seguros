import { useMemo, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, FileSpreadsheet, Trophy } from 'lucide-react';
import { Page } from '@/components/ui/page';
import { api } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { cn } from '@/lib/utils';
import type { SheetCatalogItem } from '@/lib/sheet';
import { ReportFiltersBar, defaultFilters, type ReportsContext } from './reportFilters';

const GROUPS: Array<{ key: SheetCatalogItem['group']; title: string }> = [
  { key: 'operational', title: 'Operacionais' },
  { key: 'management', title: 'Gerenciais' },
];

/**
 * Moldura de todos os relatórios: lista lateral agrupada + filtros comuns.
 * Cada relatório é uma rota filha (`/reports/:slug`); os filtros ficam aqui
 * para o período não se perder ao trocar de relatório.
 */
export function ReportsLayout() {
  const { can } = useAuth();
  const location = useLocation();
  const [filters, setFilters] = useState(defaultFilters);
  const invalidPeriod = !!filters.from && !!filters.to && filters.from > filters.to;
  const canSheets = can('report:production');
  const canRanking = can('report:ranking');

  const { data: catalog = [] } = useQuery({
    queryKey: ['reports', 'sheets'],
    queryFn: async () => (await api.get('/reports/sheets')).data as SheetCatalogItem[],
    enabled: canSheets,
    staleTime: Infinity,
  });

  const context = useMemo<ReportsContext>(() => ({ filters, invalidPeriod }), [filters, invalidPeriod]);

  if (location.pathname.replace(/\/$/, '') === '/reports') {
    return <Navigate to={canSheets ? '/reports/definitives' : '/reports/rankings'} replace />;
  }

  return (
    <Page
      title="Relatórios"
      description="Os mesmos relatórios do legado, em tela, com filtro, ordenação e exportação para Excel, CSV e TXT."
    >
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Relatórios" className="flex gap-4 overflow-x-auto lg:flex-col lg:gap-5 lg:self-start">
          {GROUPS.map((group) => {
            const items = catalog.filter((c) => c.group === group.key);
            const showRanking = group.key === 'management' && canRanking;
            if (!items.length && !showRanking) return null;
            return (
              <div key={group.key} className="shrink-0">
                <p className="mb-1.5 px-2.5 text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.title}
                </p>
                <ul className="flex gap-1 lg:flex-col">
                  {items.map((item) => (
                    <li key={item.slug}>
                      <SideLink to={`/reports/${item.slug}`} icon={FileSpreadsheet} title={item.description}>
                        {item.title}
                      </SideLink>
                    </li>
                  ))}
                  {showRanking && (
                    <li>
                      <SideLink to="/reports/rankings" icon={Trophy} title="Clientes, parceiros, apólices e estados">
                        Rankings
                      </SideLink>
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
          {!canSheets && !canRanking && (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <BarChart3 className="h-4 w-4" /> Sem relatórios disponíveis.
            </p>
          )}
        </nav>

        <div className="min-w-0">
          <ReportFiltersBar filters={filters} onChange={setFilters} invalidPeriod={invalidPeriod} />
          <Outlet context={context} />
        </div>
      </div>
    </Page>
  );
}

function SideLink({
  to,
  icon: Icon,
  title,
  children,
}: {
  to: string;
  icon: typeof FileSpreadsheet;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <NavLink
      to={to}
      title={title}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[13.5px] transition-colors',
          isActive
            ? 'bg-teal/10 font-medium text-foreground'
            : 'text-muted-foreground hover:bg-surface-alt hover:text-foreground',
        )
      }
    >
      <Icon className="h-4 w-4 shrink-0" />
      {children}
    </NavLink>
  );
}
