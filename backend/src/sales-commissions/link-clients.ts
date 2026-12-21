/**
 * Vínculo automático de cada linha do relatório mensal com um cliente.
 * Porte de `vincularClientes` do Coomex Hub.
 */

/** Sem acentos, minúsculo, espaços colapsados. */
export function normalizeText(text: unknown): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function digitsOnly(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

export interface LinkableClient {
  id: string;
  name: string;
  cnpj: string | null;
  reportName: string | null;
}

export interface LinkableRow {
  cnpj: string | null;
  clientNameInFile: string | null;
}

/**
 * Procura o cliente da linha, nesta ordem: CNPJ → nome no relatório (aprendido) →
 * prefixo do nome (só quando existe um único candidato).
 */
export function createClientLinker(clients: readonly LinkableClient[]) {
  const byCnpj = new Map<string, string>();
  const byReportName = new Map<string, string>();
  const names: { id: string; name: string }[] = [];

  for (const c of clients) {
    const d = digitsOnly(c.cnpj);
    if (d) byCnpj.set(d, c.id);
    const report = normalizeText(c.reportName);
    if (report) byReportName.set(report, c.id);
    names.push({ id: c.id, name: normalizeText(c.name) });
  }

  return (row: LinkableRow): string | null => {
    let clientId: string | null = null;

    const d = digitsOnly(row.cnpj);
    if (d.length >= 11) clientId = byCnpj.get(d) ?? null;

    const fileName = normalizeText(row.clientNameInFile);
    if (!clientId && fileName) clientId = byReportName.get(fileName) ?? null;

    if (!clientId && fileName) {
      // Nomes truncados do relatório vêm como "EMPRESA FULANO LTD...".
      const prefix = fileName.split('...')[0]!.replace(/[.\s]+$/, '').trim();
      if (prefix.length >= 4) {
        const candidates = names.filter((n) => n.name.startsWith(prefix) || prefix.startsWith(n.name));
        if (candidates.length === 1) clientId = candidates[0]!.id;
      }
    }
    return clientId;
  };
}
