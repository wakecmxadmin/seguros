import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ChevronsUpDown,
  FileText,
  LogOut,
  Menu,
  CalendarCheck,
  Library,
  Receipt,
  ClipboardCheck,
  Upload,
  Settings,
  UserRound,
  Ship,
  Wallet,
  X,
  BarChart3,
  BellRing,
  Sun,
  Moon,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { alertsQuery } from '@/features/alerts/Alerts';
import { Brand } from './AuthLayout';
import { useAuth } from '@/stores/auth';
import { useTheme } from '@/stores/theme';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn, initials } from '@/lib/utils';

interface NavItem {
  label: string;
  to: string;
  icon: typeof Ship;
  /** Permissão necessária para o item aparecer. */
  permission?: string;
  /** Alternativa a `permission`: basta ter uma das permissões da lista. */
  anyPermission?: string[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

/**
 * Navegação por módulo (docs/07-modulos.md). Só os itens já implementados
 * aparecem aqui — o menu cresce conforme os módulos entram.
 */
const NAV: NavGroup[] = [
  {
    title: 'Operação',
    items: [
      { label: 'Cotações', to: '/quotes', icon: Ship, permission: 'quote:list' },
      { label: 'Averbações', to: '/endorsements', icon: FileText, permission: 'endorsement:list' },
      {
        label: 'Fechamento mensal',
        to: '/endorsements/batches',
        icon: CalendarCheck,
        permission: 'endorsement:list',
      },
      {
        label: 'Pendências',
        to: '/alerts',
        icon: BellRing,
        anyPermission: ['quote:list', 'endorsement:list', 'policy:list'],
      },
    ],
  },
  {
    title: 'Financeiro',
    items: [
      { label: 'Numerário', to: '/cash-requests', icon: Wallet, permission: 'cash_request:create' },
      { label: 'Comissões', to: '/commissions', icon: Receipt, permission: 'commission:list' },
      {
        label: 'Importar comissões',
        to: '/commission-import',
        icon: Upload,
        permission: 'commission_import:list',
      },
      {
        label: 'Fechar comissões',
        to: '/commission-closing',
        icon: ClipboardCheck,
        permission: 'commission_closing:list',
      },
      {
        label: 'Relatórios',
        to: '/reports',
        icon: BarChart3,
        anyPermission: ['report:production', 'report:ranking'],
      },
    ],
  },
  {
    title: 'Administração',
    items: [
      { label: 'Cadastros', to: '/registrations', icon: Library, permission: 'catalog:list' },
      {
        // Usuários, papéis, parâmetros e auditoria vivem dentro desta tela.
        label: 'Configurações',
        to: '/settings',
        icon: Settings,
        anyPermission: ['user:list', 'role:list', 'audit:list', 'quote:list'],
      },
    ],
  },
];

/** Botão sol/lua — mostra o tema para o qual vai trocar. */
function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      onClick={toggle}
      title={dark ? 'Usar tema claro' : 'Usar tema escuro'}
      aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-alt hover:text-foreground"
    >
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

export function AppLayout() {
  const { user, signOut, can } = useAuth();
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(false);

  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter(
      (i) =>
        (!i.permission || can(i.permission)) &&
        (!i.anyPermission || i.anyPermission.some((p) => can(p))),
    ),
  })).filter((g) => g.items.length > 0);

  // Número ao lado de "Pendências" — mesma consulta da tela, compartilhada pelo cache.
  const showsAlerts = ['quote:list', 'endorsement:list', 'policy:list'].some((p) => can(p));
  const { data: alerts } = useQuery({ ...alertsQuery, enabled: showsAlerts });

  async function handleSignOut() {
    await signOut();
    navigate('/sign-in', { replace: true });
  }

  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar */}
      <aside
        className={cn(
          // `sticky` + `h-screen` prende a sidebar à altura da janela: sem isso ela
          // acompanha a altura do conteúdo e "estica" em páginas longas.
          'fixed inset-y-0 left-0 z-40 flex w-[208px] flex-col border-r border-border bg-sidebar transition-transform',
          'lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          navOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="relative flex h-16 shrink-0 items-center justify-center px-5">
          <Link to="/" onClick={() => setNavOpen(false)} aria-label="Início">
            <Brand className="w-[148px]" />
          </Link>
          <button
            onClick={() => setNavOpen(false)}
            className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-surface-alt lg:hidden"
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-3">
          {groups.map((group) => (
            <div key={group.title} className="border-t border-border py-3 first:border-0 first:pt-1">
              <p className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/80">
                {group.title}
              </p>
              <ul className="space-y-px">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={() => setNavOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'group flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] transition-colors',
                          isActive
                            ? 'bg-navy/10 font-medium text-foreground'
                            : 'text-foreground/75 hover:bg-surface-alt hover:text-foreground',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <item.icon
                            className={cn(
                              'h-4 w-4 shrink-0',
                              isActive ? 'text-navy' : 'text-muted-foreground group-hover:text-foreground',
                            )}
                          />
                          {item.label}
                          {item.to === '/alerts' && !!alerts?.total && (
                            <span className="tabular ml-auto rounded-full bg-danger px-1.5 text-[11px] font-semibold leading-[18px] text-accent-foreground">
                              {alerts.total > 99 ? '99+' : alerts.total}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* Conta */}
        <div className="flex shrink-0 items-center gap-1 border-t border-border p-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1.5 text-left outline-none transition-colors hover:bg-surface-alt focus-visible:bg-surface-alt">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-navy text-[12px] font-semibold text-accent-foreground">
                  {initials(user?.name ?? '')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-tight text-foreground">
                    {user?.name}
                  </span>
                  <span className="block truncate text-[12px] leading-tight text-muted-foreground">
                    {user?.email}
                  </span>
                </span>
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-[192px]">
              {!!user?.roles.length && (
                <p className="truncate px-2.5 pb-1.5 pt-1 text-[12px] text-muted-foreground">
                  {user.roles.map((r) => r.name).join(', ')}
                </p>
              )}
              <DropdownMenuItem onSelect={() => navigate('/my-account')}>
                <UserRound />
                Minha conta
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={handleSignOut}>
                <LogOut />
                Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ThemeToggle />
        </div>
      </aside>

      {navOpen && (
        <div
          className="fixed inset-0 z-30 bg-overlay/40 lg:hidden"
          onClick={() => setNavOpen(false)}
        />
      )}

      {/* Conteúdo */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-5 lg:hidden">
          <button
            onClick={() => setNavOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-surface-alt"
            aria-label="Abrir menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Brand className="w-[104px]" />
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>

        {/* `overflow-x-clip` (e não `hidden`): corta o transbordo horizontal sem criar
            contexto de rolagem — `hidden` tornaria este <main> o scroller e quebraria
            o `sticky` das barras laterais internas (ex.: Cadastros). */}
        <main className="flex-1 overflow-x-clip">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
