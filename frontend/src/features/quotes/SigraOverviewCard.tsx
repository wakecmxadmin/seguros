import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileText, Link2 } from 'lucide-react';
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
 * Dados do processo no SIGRA e os PDFs anexados lá (BL, invoice, packing list,
 * TFA, DI/DUIMP…). Os documentos abrem direto do SIGRA — nada é copiado.
 */
export function SigraOverviewCard({ quoteId }: { quoteId: string }) {
  const { can } = useAuth();
  const { data, isLoading, isError, error } = useSigraOverview(quoteId);

  if (!can('sigra:read')) return null;

  return (
    <>
      <CollapsibleCard
        title="Processo no SIGRA"
        storageKey="quote-sigra"
        icon={<Link2 className="h-3.5 w-3.5 text-muted-foreground" />}
        className="mt-3"
      >
        <div className="px-4 py-3 text-[13px]">
          {isLoading && <p className="text-muted-foreground">Consultando o SIGRA…</p>}

          {isError && (
            <p className="text-danger">
              {errorMessage(error, 'Não foi possível consultar o SIGRA.')}
            </p>
          )}

          {data?.status === 'unlinked' && (
            <p className="leading-relaxed text-muted-foreground">
              Sem vínculo. Inclua o número do processo SIGRA (7 dígitos) na referência e salve.
            </p>
          )}

          {data?.status === 'unavailable' && (
            <p className="text-muted-foreground">
              Processo {data.sigraId}: a integração com o SIGRA não está ativa neste ambiente.
            </p>
          )}

          {data?.status === 'not_found' && (
            <p className="text-warning">
              O processo {data.sigraId}
              {data.linkedBy === 'reference' ? ' (lido da referência)' : ''} não existe no SIGRA.
            </p>
          )}

          {data?.status === 'ok' && (
            <>
              <p className="font-medium text-foreground">
                <span className="tabular">{data.sigraId}</span>
                {data.code && (
                  <span className="ml-1.5 font-normal text-muted-foreground">{data.code}</span>
                )}
              </p>
              <dl className="mt-1.5 space-y-0.5 text-muted-foreground">
                {[
                  ['Cliente', data.clientName],
                  ['Conhecimento', data.documentNumber],
                  ['Navio / voo', data.vessel],
                  ['Embarque', data.departureDate ? formatDate(data.departureDate) : null],
                  ['Chegada', data.arrivalDate ? formatDate(data.arrivalDate) : null],
                ]
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt>{label}</dt>
                      <dd className="truncate text-right text-foreground">{value}</dd>
                    </div>
                  ))}
              </dl>
            </>
          )}
        </div>
      </CollapsibleCard>

      {data?.status === 'ok' && <SigraDocumentsCard documents={data.documents} />}
    </>
  );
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
