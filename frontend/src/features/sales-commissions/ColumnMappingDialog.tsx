import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import {
  FIELDS,
  missingRequired,
  type ColumnMapping,
  type MovementField,
} from './spreadsheet-import';

const IGNORE = '__ignore__';

/** Liga cada coluna do arquivo a um campo do sistema; o resultado fica salvo como padrão. */
export function ColumnMappingDialog({
  open,
  headers,
  mapping,
  unrecognized,
  onChange,
  onCancel,
  onConfirm,
  confirming,
}: {
  open: boolean;
  headers: readonly string[];
  mapping: ColumnMapping;
  unrecognized: readonly string[];
  onChange: (mapping: ColumnMapping) => void;
  onCancel: () => void;
  onConfirm: () => void;
  confirming?: boolean;
}) {
  const missing = missingRequired(mapping);

  function assign(index: number, value: string) {
    const field = value === IGNORE ? '' : (value as MovementField);
    const next: ColumnMapping = { ...mapping };
    // Um campo só pode vir de uma coluna: soltar a anterior.
    if (field) {
      for (const key of Object.keys(next)) if (next[key] === field) next[key] = '';
    }
    next[String(index)] = field;
    onChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onCancel()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader
          title="Mapeamento de colunas"
          description={
            unrecognized.length > 0
              ? `Não reconhecemos ${unrecognized.length} coluna(s) do arquivo. Ligue cada coluna ao campo do sistema — o mapeamento fica salvo como padrão para as próximas importações.`
              : 'Confira a ligação entre as colunas do arquivo e os campos do sistema.'
          }
        />
        <DialogBody>
          <div className="space-y-2">
            {headers.map((header, index) => (
              <div
                key={`${header}-${index}`}
                className="grid grid-cols-2 items-center gap-3 rounded-md border border-border p-2"
              >
                <span className="truncate text-[13.5px] font-medium text-foreground" title={header}>
                  {header || `Coluna ${index + 1}`}
                </span>
                <Select
                  value={mapping[String(index)] || IGNORE}
                  onChange={(e) => assign(index, e.target.value)}
                  aria-label={`Campo para ${header || `coluna ${index + 1}`}`}
                >
                  <option value={IGNORE}>Ignorar esta coluna</option>
                  {FIELDS.map((f) => (
                    <option key={f.field} value={f.field}>
                      {f.label}
                      {f.required ? ' *' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            ))}
          </div>
          {missing.length > 0 && (
            <p className="mt-4 text-[13.5px] text-danger">
              Campos obrigatórios sem coluna: {missing.join(', ')}.
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button disabled={missing.length > 0} loading={confirming} onClick={onConfirm}>
            Confirmar e importar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
