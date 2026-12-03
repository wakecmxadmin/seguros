import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';

interface PageProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /** Caminho de volta, para telas que se chega a partir de outra (ex.: Configurações). */
  backTo?: string;
  /** Rótulo do link de volta — o nome da tela de origem (ex.: "Cotações"). */
  backLabel?: string;
  /** Elementos ao lado do título (ex.: badge de status). */
  titleAside?: ReactNode;
  /** Item atual da trilha, depois do link de volta (ex.: seletor do processo). */
  crumb?: ReactNode;
}

/** Cabeçalho e contêiner padrão das telas internas. */
export function Page({
  title,
  description,
  actions,
  children,
  backTo,
  backLabel,
  crumb,
  titleAside,
}: PageProps) {
  return (
    // Espaçamento e largura únicos para todas as telas: o conteúdo fica ancorado à
    // esquerda (junto da barra lateral) e a sobra de monitores largos vai para a direita.
    <div className="max-w-[1680px] px-6 py-8 lg:px-8">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          {backTo && (
            <nav aria-label="Trilha" className="mb-1.5 flex items-center gap-1.5 text-[13px]">
              <Link
                to={backTo}
                className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLabel ?? 'Voltar'}
              </Link>
              {crumb && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" />
                  {crumb}
                </>
              )}
            </nav>
          )}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">{title}</h1>
            {titleAside}
          </div>
          {description && <div className="mt-1 text-[14px] text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
