import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileText } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAuth } from '@/stores/auth';

export interface SigraDocument {
  type: string | null;
  number: string | null;
  createdAt: string | null;
  fileName: string | null;
  url: string;
  size: number | null;
}

export type SigraOverview =
  | { status: 'unlinked' }
  | { status: 'unavailable'; sigraId: number }
  | { status: 'not_found'; sigraId: number; linkedBy: 'link' | 'reference' }
  | {
      status: 'ok';
      sigraId: number;
      linkedBy: 'link' | 'reference';
      kind: 'IMPORT' | 'EXPORT_AGENCY' | 'EXPORT_CUSTOMS' | 'OTHER';
      code: string | null;
      clientName: string | null;
      arrivalDate: string | null;
      arrivalSource: string | null;
      departureDate: string | null;
      documentNumber: string | null;
      vessel: string | null;
      documents: SigraDocument[];
    };

/** Resumo do processo SIGRA da cotação — compartilhado com a emissão da definitiva. */
export function useSigraOverview(quoteId: string | null | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ['quote-sigra-overview', quoteId],
    queryFn: async () => {
      const { data } = await api.get<SigraOverview>(`/quotes/${quoteId}/sigra/overview`);
      return data;
    },
    enabled: !!quoteId && can('sigra:read'),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * Dados do processo no SIGRA numa linha, para o cabeçalho da cotação: código,
 * cliente, conhecimento, navio e datas. Os PDFs ficam na coluna lateral
 * (`SigraDocumentsCard`).
 */
export function SigraProcessHeader({ quoteId }: { quoteId: string }) {
  const { can } = useAuth();
  const { data, isLoading, isError, error } = useSigraOverview(quoteId);

  if (!can('sigra:read')) return null;

  if (isLoading) return <p className="text-[13px]">Consultando o SIGRA…</p>;

  if (isError)
    return (
      <p className="text-[13px] text-danger">
        {errorMessage(error, 'Não foi possível consultar o SIGRA.')}
      </p>
    );

  if (data?.status === 'unlinked')
    return (
      <p className="text-[13px]">
        Sem processo SIGRA vinculado. Inclua o número do processo (7 dígitos) na referência e salve.
      </p>
    );

  if (data?.status === 'unavailable')
    return <p className="text-[13px]">A integração com o SIGRA não está ativa neste ambiente.</p>;

  if (data?.status === 'not_found')
    return (
      <p className="text-[13px] text-warning">
        O processo {data.sigraId}
        {data.linkedBy === 'reference' ? ' (lido da referência)' : ''} não existe no SIGRA.
      </p>
    );

  if (data?.status !== 'ok') return null;

  const facts = [
    ['Conhecimento', data.documentNumber],
    ['Navio / voo', data.vessel],
    ['Embarque', data.departureDate ? formatDate(data.departureDate) : null],
    ['Chegada', data.arrivalDate ? formatDate(data.arrivalDate) : null],
  ].filter(([, value]) => value);

  return (
    <div>
      {/* Quem e o quê: o cliente pesa mais que o código interno do processo. */}
      {(data.clientName || data.code) && (
        <p className="text-[14px]">
          {data.clientName && <span className="font-medium text-foreground">{data.clientName}</span>}
          {data.clientName && data.code && <span className="mx-1.5 text-muted-foreground/60">·</span>}
          {data.code && <span>{data.code}</span>}
        </p>
      )}

      {/* Dados do embarque: rótulo pequeno em cima, valor embaixo, separados por divisória. */}
      {facts.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-y-2">
          {facts.map(([label, value]) => (
            <div
              key={label}
              className="border-l border-border pl-4 pr-6 first:border-l-0 first:pl-0"
            >
              <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {label}
              </dt>
              <dd className="tabular mt-0.5 text-[13.5px] text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Documentos do processo SIGRA, para a coluna lateral — só aparece com o processo encontrado. */
export function SigraDocuments({ quoteId }: { quoteId: string }) {
  const { can } = useAuth();
  const { data } = useSigraOverview(quoteId);
  if (!can('sigra:read') || data?.status !== 'ok') return null;
  return <SigraDocumentsCard documents={data.documents} />;
}

/** PDFs anexados ao processo no SIGRA — uma linha por documento, abrem direto de lá. */
function SigraDocumentsCard({ documents }: { documents: SigraDocument[] }) {
  return (
    <CollapsibleCard
      title="Documentos"
      storageKey="quote-sigra-documents"
      icon={<FileText className="h-3.5 w-3.5 text-muted-foreground" />}
      extra={
        documents.length > 0 && (
          <span className="tabular rounded-full bg-muted px-1.5 text-[11px] font-medium leading-[18px] text-muted-foreground">
            {documents.length}
          </span>
        )
      }
      className="mt-3"
    >
      {documents.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted-foreground">Nenhum PDF anexado no SIGRA.</p>
      ) : (
        <ul className="py-1 text-[13px]">
          {documents.map((doc) => (
            <li key={doc.url}>
              <a
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-2 px-4 py-1.5 transition-colors hover:bg-surface-alt"
                title={[doc.type, doc.number, doc.fileName].filter(Boolean).join(' · ')}
              >
                <span className="max-w-[60%] shrink-0 truncate text-foreground group-hover:text-navy">
                  {doc.type ?? doc.fileName ?? 'Documento'}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
                  {doc.number}
                </span>
                {doc.createdAt && (
                  <span className="tabular shrink-0 text-[12px] text-muted-foreground group-hover:hidden">
                    {formatDate(doc.createdAt)}
                  </span>
                )}
                <ExternalLink className="hidden h-3.5 w-3.5 shrink-0 text-navy group-hover:block" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </CollapsibleCard>
  );
}
