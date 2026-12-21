import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Loader2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ColumnMappingDialog } from './ColumnMappingDialog';
import {
  applySavedMapping,
  autoMapping,
  buildMovements,
  downloadTemplate,
  mappingByName,
  missingRequired,
  readSpreadsheet,
  type ColumnMapping,
  type ParsedFile,
} from './spreadsheet-import';
import type { ImportResult, ImportSettings } from './types';

const EXTENSIONS = ['.xlsx', '.xls'];

/** Upload do relatório mensal: lê a planilha no navegador e envia as linhas já mapeadas. */
export function NewImportCard({
  competence,
  settings,
}: {
  competence: string;
  settings: ImportSettings | undefined;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [unrecognized, setUnrecognized] = useState<string[]>([]);
  const [mappingOpen, setMappingOpen] = useState(false);

  const importFile = useMutation({
    mutationFn: async (params: { file: ParsedFile; mapping: ColumnMapping }) => {
      const movements = buildMovements(params.file, params.mapping);
      if (movements.length === 0) throw new Error('Nenhuma linha válida encontrada no arquivo.');
      const { data } = await api.post<ImportResult>('/sales-commissions/imports', {
        competence,
        fileName: params.file.fileName,
        movements,
      });
      return data;
    },
    onSuccess: (r) => {
      setFile(null);
      toast.success(
        `${r.totalRows} linhas importadas — ${r.linkedRows} vinculadas, ${r.pendingRows} pendentes, ${r.entriesCreated} comissões geradas.`,
      );
      queryClient.invalidateQueries({ queryKey: ['sales-commissions'] });
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível importar o arquivo.')),
  });

  const saveMapping = useMutation({
    mutationFn: (byName: Record<string, string>) =>
      api.put('/sales-commissions/import-settings/column-mapping', { mapping: byName }),
  });

  async function prepare(selected: File) {
    if (!competence) {
      toast.error('Selecione a competência (mês/ano) antes de enviar o arquivo.');
      return;
    }
    const name = selected.name.toLowerCase();
    if (!EXTENSIONS.some((e) => name.endsWith(e))) {
      toast.error('Envie um arquivo .xlsx ou .xls.');
      return;
    }
    try {
      const parsed = readSpreadsheet(selected.name, await selected.arrayBuffer());
      const auto = autoMapping(parsed.headers);
      const merged: ColumnMapping = settings?.columnMapping
        ? { ...auto.mapping, ...applySavedMapping(settings.columnMapping, parsed) }
        : auto.mapping;

      setFile(parsed);
      setMapping(merged);
      setUnrecognized(auto.unrecognized);

      if (auto.unrecognized.length > 0 || missingRequired(merged).length > 0) {
        setMappingOpen(true);
        return;
      }
      importFile.mutate({ file: parsed, mapping: merged });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível ler o arquivo.');
    }
  }

  async function confirmMapping() {
    if (!file) return;
    setMappingOpen(false);
    try {
      await saveMapping.mutateAsync(mappingByName(mapping, file));
      queryClient.invalidateQueries({ queryKey: ['sales-commissions', 'settings'] });
    } catch {
      // Falhar em memorizar o mapeamento não impede a importação.
    }
    importFile.mutate({ file, mapping });
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-5 shadow-card">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
            <FileSpreadsheet className="h-[18px] w-[18px] text-teal" />
            Relatório mensal de cargas averbadas
          </h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            Envie a planilha do mês em .xlsx ou .xls. O cálculo das comissões é feito no ato.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={downloadTemplate}>
          <Download className="h-4 w-4" /> Baixar planilha padrão
        </Button>
      </div>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void prepare(dropped);
        }}
        disabled={importFile.isPending}
        className={cn(
          'flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center transition-colors',
          dragging ? 'border-teal bg-teal/5' : 'border-border-strong hover:bg-surface-alt/60',
        )}
      >
        {importFile.isPending ? (
          <>
            <Loader2 className="h-6 w-6 animate-spin text-teal" />
            <span className="text-[13.5px] text-muted-foreground">Importando e calculando comissões…</span>
          </>
        ) : (
          <>
            <UploadCloud className="h-6 w-6 text-teal" />
            <span className="text-[14px] font-medium text-foreground">
              Arraste a planilha aqui ou clique para selecionar
            </span>
            <span className="text-[12.5px] text-muted-foreground">
              Cabeçalho na linha 1 · a linha de TOTAL é ignorada
            </span>
          </>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const selected = e.target.files?.[0];
          e.target.value = '';
          if (selected) void prepare(selected);
        }}
      />

      {file && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
          <span>Arquivo: {file.fileName}</span>
          <span>·</span>
          <span>{file.rows.length} linhas de dados</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const auto = autoMapping(file.headers);
              setMapping({ ...auto.mapping, ...mapping });
              setUnrecognized(auto.unrecognized);
              setMappingOpen(true);
            }}
          >
            Revisar mapeamento
          </Button>
        </div>
      )}

      <ColumnMappingDialog
        open={mappingOpen && !!file}
        headers={file?.headers ?? []}
        mapping={mapping}
        unrecognized={unrecognized}
        onChange={setMapping}
        onCancel={() => setMappingOpen(false)}
        onConfirm={() => void confirmMapping()}
      />
    </div>
  );
}
