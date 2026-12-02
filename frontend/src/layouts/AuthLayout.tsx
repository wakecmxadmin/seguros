import { ReactNode } from 'react';
import logoLight from '@/assets/logo-light.png';
import logoDark from '@/assets/logo-dark.png';
import shipPhoto from '@/assets/login-ship.jpg';
import wakeLogo from '@/assets/wake-logo-white.png';
import { cn } from '@/lib/utils';

interface AuthLayoutProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * Layout das telas de acesso: painel institucional (foto + texto) à esquerda,
 * marca e formulário à direita. No mobile o painel some e sobra só o formulário.
 */
export function AuthLayout({ title, description, children, footer }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen">
      {/* Painel institucional */}
      <aside className="hidden w-1/2 shrink-0 bg-background p-12 lg:flex">
        <div className="relative flex h-full w-full flex-col justify-end overflow-hidden rounded-2xl shadow-sm">
          <img
            src={shipPhoto}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-overlay/30 to-transparent" />

          <div className="relative p-10">
            <p className="max-w-sm text-[22px] font-semibold leading-snug text-white">
              Seguro de transporte internacional, do orçamento à averbação.
            </p>
            <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-white/70">
              Cotação, provisória, definitiva e financeiro no mesmo lugar.
            </p>
          </div>

          <div className="relative border-t border-white/15 px-10 py-6">
            <p className="text-[13px] text-white/50">
              Pinho Corretora de Seguros · Comércio Exterior
            </p>
          </div>
        </div>
      </aside>

      {/* Formulário */}
      <main className="flex flex-1 flex-col items-center px-6 pb-8 pt-12">
        <div className="flex w-full flex-1 items-center justify-center">
          <div className="w-full max-w-[400px] animate-slide-up">
            <div className="mb-10">
              <Brand />
            </div>

            <h1 className="text-[26px] font-semibold tracking-tight text-foreground">{title}</h1>
            {description && (
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}

            <div className="mt-8">{children}</div>

            {footer && <div className="mt-8">{footer}</div>}
          </div>
        </div>

        <PoweredByWake />
      </main>
    </div>
  );
}

/** Assinatura "Powered by Wake" no rodapé das telas de acesso. */
function PoweredByWake() {
  return (
    <div className="mt-10 flex items-center gap-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
      Powered by
      {/* O PNG é branco: no tema claro invertemos para ficar escuro. */}
      <img src={wakeLogo} alt="Wake" className="h-[18px] w-auto invert dark:invert-0" />
    </div>
  );
}

/**
 * Logo Coomex com fundo transparente — duas versões: letras navy no tema
 * claro e letras claras no escuro (o símbolo em gradiente é o mesmo).
 */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('block', className ?? 'w-32')}>
      <img src={logoLight} alt="Coomex" className="block w-full dark:hidden" />
      <img src={logoDark} alt="Coomex" className="hidden w-full dark:block" />
    </span>
  );
}
