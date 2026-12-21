import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck, CheckCircle2, Download, Eye, FileSpreadsheet, FileText, Loader2, Mail, RotateCcw, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Page } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { EmptyState, Loading, LoadError } from '@/components/ui/states';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { AnnualView } from './AnnualView';
import { formatBrl, formatFraction, formatStamp } from './format';
import { freePercent, processValues } from './process-values';
import { downloadReport, reportsBase64, type ReportBlock, type ReportOptions } from './report';
import { competenceLabel } from './spreadsheet-import';
import {
  CLOSING_STATUS_LABEL, TIER_LABEL, type ClosingData, type ClosingLine, type ClosingStatus,
  type FinanceEmailResult,
} from './types';

type Action = 'approve' | 'pay' | 'undo';

const STATUS_BADGE: Record<ClosingStatus, 'neutral' | 'info' | 'success'> = {
  CALCULATED: 'neutral',
  APPROVED: 'info',
  PAID: 'success',
};

interface Group {
  id: string;
  name: string;
  tier: string;
  total: number;
  netProfit: number;
  grossProfit: number;
  insuredValue: number;
  lines: ClosingLine[];
}

const currentCompetence = () => new Date().toISOString().slice(0, 7);

/** Fechamento mensal: comissões agrupadas por comercial, com o fluxo calculada → aprovada → paga. */
export default function CommissionClosing() {
  const { can } = useAuth();
  const canManage = can('commission_closing:manage');
  const queryClient = useQueryClient();
  const year = new Date().getFullYear();

  // Quem não gerencia começa na visão do ano; o gestor, no mês corrente.
  const [competence, setCompetence] = useState(canManage ? currentCompetence() : 'all');
  const [adjusted, setAdjusted] = useState(false);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [viewing, setViewing] = useState<Group | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const annual = !canManage && competence === 'all';

  const { data: competences = [] } = useQuery({
    queryKey: ['sales-commissions', 'closing-competences'],
    queryFn: async () => (await api.get<string[]>('/sales-commissions/closing/competences')).data,
  });

  // Se o mês corrente não tem comissões, abre na competência mais recente que tem.
  if (!adjusted && competences.length > 0) {
    setAdjusted(true);
    if (competence !== 'all' && !competences.includes(competence)) setCompetence(competences[0]!);
  }

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['sales-commissions', 'closing', competence],
    enabled: competence !== 'all',
    queryFn: async () => (await api.get<ClosingData>(`/sales-commissions/closing/${competence}`)).data,
  });

  const status: ClosingStatus = data?.closing?.status ?? 'CALCULATED';
  const lines = data?.lines ?? [];

  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Group>();
    for (const l of lines) {
      const id = l.agentId ?? 'no-agent';
      const v = processValues(l);
      const group = map.get(id) ?? {
        id,
        name: l.agentName,
        tier: l.tier ? TIER_LABEL[l.tier] : '—',
        total: 0,
        netProfit: 0,
        grossProfit: 0,
        insuredValue: 0,
        lines: [],
      };
      group.total += l.total;
      group.netProfit += v.netProfit;
      group.grossProfit += v.grossProfit;
      group.insuredValue += v.insuredValueBrl;
      group.lines.push(l);
      map.set(id, group);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [lines]);

  /** Rodapé: cada processo conta uma vez, mesmo com vários comerciais; profit = o do processo. */
  const footer = useMemo(() => {
    const seen = new Set<string>();
    const sum = { processes: 0, insuredValue: 0, grossProfit: 0, netProfit: 0 };
    for (const l of lines) {
      const key = l.movementId ?? l.id;
      if (seen.has(key)) continue;
      seen.add(key);
      sum.processes += 1;
      sum.insuredValue += processValues(l).insuredValueBrl;
      sum.grossProfit += l.profitBrl;
      sum.netProfit += l.profitBrl * (1 - l.taxPercent);
    }
    return sum;
  }, [lines]);

  const total = groups.reduce((s, g) => s + g.total, 0);
  const lastDispatch = (agentId: string) => data?.dispatches.find((d) => d.agentId === agentId)?.sentAt;

  const reportOptions = (g: Group): ReportOptions => ({
    competenceLabel: competenceLabel(competence),
    fileSuffix: `${competence.slice(5, 7)}-${competence.slice(0, 4)}`,
    filtersText: `Fechamento de ${competenceLabel(competence)} — ${g.name}`,
    includeDetail: true,
  });
  const blockOf = (g: Group): ReportBlock => ({
    agent: data?.agents.find((a) => a.id === g.id) ?? null,
    lines: g.lines,
  });

  function download(g: Group, format: 'pdf' | 'excel') {
    downloadReport(blockOf(g), format, reportOptions(g));
    toast.success(`Relatório de ${g.name} gerado.`);
  }

  async function sendEmail(g: Group) {
    const agent = data?.agents.find((a) => a.id === g.id);
    if (!agent?.email) {
      toast.error(`${g.name} não tem e-mail cadastrado.`);
      return;
    }
    setSending(g.id);
    try {
      const files = reportsBase64(blockOf(g), reportOptions(g));
      const { data: result } = await api.post<{ sent: string[]; failures: { email: string; reason: string }[] }>(
        `/sales-commissions/closing/${competence}/send-report`,
        { agentId: g.id, fileName: files.fileName, pdf: files.pdf, excel: files.excel },
      );
      if (result.sent.length > 0) {
        toast.success(`Relatório enviado para ${result.sent.join('; ')}.`);
        queryClient.invalidateQueries({ queryKey: ['sales-commissions', 'closing', competence] });
      }
      if (result.failures.length > 0) {
        toast.error(`Não enviado: ${result.failures.map((f) => `${f.email}: ${f.reason}`).join('; ')}`);
      }
    } catch (e) {
      toast.error(errorMessage(e, 'Não foi possível enviar o e-mail agora.'));
    } finally {
      setSending(null);
    }
  }

  const act = useMutation({
    mutationFn: async (action: Action) => {
      const { data: result } = await api.post<{ status: ClosingStatus; financeEmail?: FinanceEmailResult }>(
        `/sales-commissions/closing/${competence}/${action}`,
      );
      return { action, financeEmail: result.financeEmail };
    },
    onSuccess: ({ action, financeEmail }) => {
      setConfirm(null);
      if (action === 'approve' && financeEmail) {
        if (financeEmail.sent) toast.success(`Resumo consolidado enviado para ${financeEmail.to}.`);
        else
          toast.error(
            `Fechamento aprovado, mas o e-mail ao financeiro não foi enviado${financeEmail.reason ? `: ${financeEmail.reason}` : '.'}`,
          );
      }
      toast.success(
        action === 'approve'
          ? `Fechamento de ${competenceLabel(competence)} aprovado.`
          : action === 'pay'
            ? 'Comissões marcadas como pagas.'
            : 'Aprovação desfeita — a competência voltou a aceitar reimportação.',
      );
      queryClient.invalidateQueries({ queryKey: ['sales-commissions'] });
    },
    onError: (e) => {
      setConfirm(null);
      toast.error(errorMessage(e, 'Não foi possível concluir a operação.'));
    },
  });

  return (
    <Page
      title="Fechamento"
      description="Comissões da competência agrupadas por comercial, com o fluxo calculada → aprovada → paga."
      actions={
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-52">
            <label htmlFor="closing-competence" className="field-label">
              Competência
            </label>
            <Select
              id="closing-competence"
              value={competence}
              onChange={(e) => setCompetence(e.target.value)}
            >
              {!canManage && <option value="all">{`Todo o ano de ${year}`}</option>}
              {competences.length === 0 ? (
                competence !== 'all' && <option value={competence}>{competenceLabel(competence)}</option>
              ) : (
                competences.map((c) => (
                  <option key={c} value={c}>
                    {competenceLabel(c)}
                  </option>
                ))
              )}
            </Select>
          </div>
          {canManage && (
            <>
              {status === 'CALCULATED' && (
                <Button disabled={groups.length === 0} onClick={() => setConfirm('approve')}>
                  <BadgeCheck className="h-4 w-4" /> Aprovar fechamento do mês
                </Button>
              )}
              {status === 'APPROVED' && (
                <Button onClick={() => setConfirm('pay')}>
                  <CheckCircle2 className="h-4 w-4" /> Marcar como pago
                </Button>
              )}
              {status !== 'CALCULATED' && (
                <Button variant="outline" onClick={() => setConfirm('undo')}>
                  <RotateCcw className="h-4 w-4" /> Desfazer aprovação
                </Button>
              )}
            </>
          )}
        </div>
      }
    >
      {annual ? (
        <AnnualView year={year} onSelect={setCompetence} />
      ) : (
        <>
          <div className="mb-6 grid gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:grid-cols-2 xl:grid-cols-4">
            <div>
              <p className="text-[12.5px] text-muted-foreground">Status da competência</p>
              <Badge variant={STATUS_BADGE[status]} className="mt-2">
                {CLOSING_STATUS_LABEL[status]}
              </Badge>
            </div>
            <div>
              <p className="text-[12.5px] text-muted-foreground">Aprovado por</p>
              <p className="mt-1 text-[14px] font-medium">{data?.closing?.approvedByName ?? '—'}</p>
              <p className="text-[12.5px] text-muted-foreground">{formatStamp(data?.closing?.approvedAt)}</p>
            </div>
            <div>
              <p className="text-[12.5px] text-muted-foreground">Pago por</p>
              <p className="mt-1 text-[14px] font-medium">{data?.closing?.paidByName ?? '—'}</p>
              <p className="text-[12.5px] text-muted-foreground">{formatStamp(data?.closing?.paidAt)}</p>
            </div>
            <div>
              <p className="text-[12.5px] text-muted-foreground">
                {`Total de comissões — ${competenceLabel(competence)}`}
              </p>
              <p className="tabular mt-1 text-[20px] font-semibold text-navy">{formatBrl(total)}</p>
            </div>
          </div>

          {status !== 'CALCULATED' && (
            <p className="mb-6 rounded-lg border border-navy/25 bg-navy/5 p-4 text-[13.5px] text-navy">
              Competência travada: a reimportação e o recálculo estão bloqueados até que a aprovação seja
              desfeita.
            </p>
          )}

          {isLoading ? (
            <Loading />
          ) : isError ? (
            <LoadError message={errorMessage(error)} />
          ) : groups.length === 0 ? (
            <div className="rounded-lg border border-border bg-surface shadow-card">
              <EmptyState
                title="Nenhuma comissão nesta competência"
                description={`Não há comissões calculadas para ${competenceLabel(competence)}.${canManage ? ' Importe o relatório mensal para gerar o fechamento.' : ''}`}
                action={
                  canManage && (
                    <Button asChild variant="outline">
                      <Link to={`/commission-import?competencia=${competence}`}>
                        <Users className="h-4 w-4" /> Ir para a importação
                      </Link>
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <div className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-card">
              <div className="-mx-4 overflow-x-auto sm:mx-0">
                <table className="w-full min-w-[820px] text-[13.5px]">
                  <thead>
                    <tr className="border-b border-border text-[12px] text-muted-foreground">
                      <th className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-medium">Comercial</th>
                      <th className="px-3 py-2 text-left font-medium">Classificação</th>
                      <th className="px-3 py-2 text-right font-medium">Processos</th>
                      <th className="px-3 py-2 text-right font-medium">Valor Assegurado R$</th>
                      <th className="px-3 py-2 text-right font-medium">Profit Bruto</th>
                      <th className="px-3 py-2 text-right font-medium">Profit Líquido</th>
                      <th className="px-3 py-2 text-right font-medium">Total a pagar</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                      <th className="px-3 py-2 text-left font-medium">Relatório</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => {
                      const agent = data?.agents.find((a) => a.id === g.id);
                      const dispatched = canManage ? lastDispatch(g.id) : undefined;
                      return (
                        <tr key={g.id} className="border-b border-border last:border-0">
                          <td className="sticky left-0 z-10 bg-surface px-3 py-2 font-medium">{g.name}</td>
                          <td className="px-3 py-2">{g.tier}</td>
                          <td className="tabular px-3 py-2 text-right">{g.lines.length}</td>
                          <td className="tabular px-3 py-2 text-right">{formatBrl(g.insuredValue)}</td>
                          <td className="tabular px-3 py-2 text-right">{formatBrl(g.grossProfit)}</td>
                          <td className="tabular px-3 py-2 text-right">{formatBrl(g.netProfit)}</td>
                          <td className="tabular px-3 py-2 text-right font-semibold">{formatBrl(g.total)}</td>
                          <td className="px-3 py-2">
                            <Badge variant={STATUS_BADGE[status]}>{CLOSING_STATUS_LABEL[status]}</Badge>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <Button variant="ghost" size="icon" title="Visualizar processos" onClick={() => setViewing(g)}>
                                <Eye className="h-4 w-4" />
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" title="Baixar relatório">
                                    <Download className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onSelect={() => download(g, 'pdf')}>
                                    <FileText /> Baixar em PDF
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => download(g, 'excel')}>
                                    <FileSpreadsheet /> Baixar em Excel
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                              {canManage && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  disabled={sending === g.id || g.id === 'no-agent'}
                                  title={agent?.email ? `Enviar para ${agent.email}` : 'Sem e-mail cadastrado no comercial'}
                                  onClick={() => sendEmail(g)}
                                >
                                  {sending === g.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                                </Button>
                              )}
                              {canManage && (
                                <span
                                  className={cn(
                                    'whitespace-nowrap text-[12.5px]',
                                    dispatched ? 'text-teal' : 'text-muted-foreground',
                                  )}
                                  title={dispatched ? 'Último envio' : undefined}
                                >
                                  {dispatched ? `Enviado ${formatStamp(dispatched)}` : 'Não enviado'}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-surface-alt font-semibold">
                      <td className="sticky left-0 z-10 bg-surface-alt px-3 py-2">Total</td>
                      <td />
                      <td className="tabular px-3 py-2 text-right">{footer.processes}</td>
                      <td className="tabular px-3 py-2 text-right">{formatBrl(footer.insuredValue)}</td>
                      <td className="tabular px-3 py-2 text-right">{formatBrl(footer.grossProfit)}</td>
                      <td className="tabular px-3 py-2 text-right">{formatBrl(footer.netProfit)}</td>
                      <td className="tabular px-3 py-2 text-right">{formatBrl(total)}</td>
                      <td />
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <Dialog open={viewing !== null} onOpenChange={(v) => !v && setViewing(null)}>
        <DialogContent className="max-w-6xl">
          <DialogHeader
            title={`Relatório de ${viewing?.name ?? ''} — ${competenceLabel(competence)}`}
            description={`${viewing?.lines.length ?? 0} processo(s) · Total ${formatBrl(viewing?.total ?? 0)}`}
          />
          <DialogBody>
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full min-w-[1040px] text-[13.5px]">
                <thead>
                  <tr className="border-b border-border text-[12px] text-muted-foreground">
                    <th className="px-3 py-2 text-left font-medium">Processo</th>
                    <th className="px-3 py-2 text-left font-medium">Referência</th>
                    <th className="px-3 py-2 text-left font-medium">Cliente</th>
                    <th className="px-3 py-2 text-right font-medium">Valor Assegurado R$</th>
                    <th className="px-3 py-2 text-right font-medium">Prêmio Líq.</th>
                    <th className="px-3 py-2 text-right font-medium">Profit Bruto</th>
                    <th className="px-3 py-2 text-right font-medium">Profit Líq.</th>
                    <th className="px-3 py-2 text-right font-medium">% Comissão</th>
                    <th className="px-3 py-2 text-right font-medium">Comissão</th>
                    <th className="px-3 py-2 text-right font-medium">% Comissão livre</th>
                    <th className="px-3 py-2 text-right font-medium">Comissão livre</th>
                    <th className="px-3 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(viewing?.lines ?? []).map((l) => {
                    const v = processValues(l);
                    const free = freePercent(l);
                    return (
                      <tr key={l.id} className="border-b border-border last:border-0">
                        <td className="px-3 py-2">{l.process}</td>
                        <td className="px-3 py-2">{l.reference}</td>
                        <td className="px-3 py-2">{l.clientName}</td>
                        <td className="tabular px-3 py-2 text-right">{formatBrl(v.insuredValueBrl)}</td>
                        <td className="tabular px-3 py-2 text-right">{formatBrl(v.netPremium)}</td>
                        <td className="tabular px-3 py-2 text-right">{formatBrl(v.grossProfit)}</td>
                        <td className="tabular px-3 py-2 text-right">{formatBrl(v.netProfit)}</td>
                        <td className="tabular px-3 py-2 text-right">
                          {l.appliedPercent > 0 ? formatFraction(l.appliedPercent, 2) : '—'}
                        </td>
                        <td className="tabular px-3 py-2 text-right">{formatBrl(l.percentValue)}</td>
                        <td className="tabular px-3 py-2 text-right">{free > 0 ? formatFraction(free, 2) : '—'}</td>
                        <td className="tabular px-3 py-2 text-right">{formatBrl(l.freeValue)}</td>
                        <td className="tabular px-3 py-2 text-right font-semibold">
                          {formatBrl(l.percentValue + l.freeValue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => viewing && download(viewing, 'excel')}>
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </Button>
            <Button onClick={() => viewing && download(viewing, 'pdf')}>
              <FileText className="h-4 w-4" /> PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirm && (
        <ConfirmDialog
          title={
            confirm === 'approve'
              ? 'Aprovar o fechamento do mês?'
              : confirm === 'pay'
                ? 'Marcar as comissões como pagas?'
                : 'Desfazer a aprovação?'
          }
          description={
            confirm === 'approve'
              ? `As comissões de ${competenceLabel(competence)} (${formatBrl(total)}) passam para "aprovada" e a competência fica travada para reimportação. A data e o seu usuário ficam registrados.`
              : confirm === 'pay'
                ? 'As comissões aprovadas passam para "paga", com data e usuário registrados.'
                : 'A competência volta para "calculada" e aceita reimportação e recálculo novamente.'
          }
          loading={act.isPending}
          onConfirm={() => act.mutate(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </Page>
  );
}
