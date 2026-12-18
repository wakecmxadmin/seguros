import { useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2, Table2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type ExportFormat = 'pdf' | 'xlsx' | 'csv' | 'txt';

const OPTIONS: Array<{ format: ExportFormat; label: string; hint: string; Icon: typeof FileText }> = [
  { format: 'pdf', label: 'PDF', hint: 'para imprimir ou enviar', Icon: FileText },
  { format: 'xlsx', label: 'Excel (.xlsx)', hint: 'com números para somar', Icon: FileSpreadsheet },
  { format: 'csv', label: 'CSV', hint: 'para importar em outro sistema', Icon: Table2 },
  { format: 'txt', label: 'Texto (.txt)', hint: 'colunas alinhadas, como no legado', Icon: FileText },
];

const DEFAULT_FORMATS: ExportFormat[] = ['pdf', 'xlsx', 'csv'];

/**
 * Pílula "Exportar" das listas: baixa a lista com os filtros ativos em PDF,
 * planilha ou CSV. Quem chama decide como gerar cada formato.
 */
export function ExportMenu({
  onExport,
  formats = DEFAULT_FORMATS,
}: {
  onExport: (format: ExportFormat) => Promise<void> | void;
  /** Formatos oferecidos; por padrão PDF, Excel e CSV. */
  formats?: ExportFormat[];
}) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  async function run(format: ExportFormat) {
    setBusy(format);
    try {
      await onExport(format);
    } finally {
      setBusy(null);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={!!busy}
          title="Exportar a lista com os filtros aplicados"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-surface-alt disabled:opacity-60 data-[state=open]:bg-surface-alt"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : (
            <Download className="h-4 w-4 text-muted-foreground" />
          )}
          {busy ? 'Gerando…' : 'Exportar'}
          <ChevronDown className="-mr-0.5 h-3.5 w-3.5 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[232px] rounded-2xl p-1.5">
        {OPTIONS.filter((o) => formats.includes(o.format)).map(({ format, label, hint, Icon }) => (
          <DropdownMenuItem key={format} className="rounded-full px-3" onSelect={() => void run(format)}>
            <Icon />
            <span className="flex-1">{label}</span>
            <span className="text-[11.5px] text-muted-foreground">{hint}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
