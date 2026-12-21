import {
  BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException,
} from '@nestjs/common';
import { SalesCommissionStatus, SalesCommissionTier } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { TIER_LABEL, type Tier } from './commission-calc';
import { CommissionContextService, SETTING_FINANCE_EMAIL } from './commission-context.service';
import { closingSummaryEmail, reportEmail } from './commission-emails';
import {
  competenceLabel, competenceToDate, dateToCompetence, displayNames, formatBrl, num, num0, parseEmails,
} from './commission-utils';

type RequestContext = { ip: string | null; userAgent: string | null };

/** Uma comissão já enriquecida com o movimento, o cliente e o comercial (a "LinhaComissao" do legado). */
export interface ClosingLine {
  id: string;
  movementId: string | null;
  /** aaaa-mm */
  competence: string;
  clientId: string | null;
  clientName: string;
  agentId: string | null;
  agentName: string;
  tier: SalesCommissionTier | null;
  process: string;
  reference: string;
  premiumBrl: number;
  premiumUsd: number;
  insuredValue: number;
  /** Câmbio de compra (seguradora). */
  purchaseFx: number;
  /** Câmbio de venda (recebimento). */
  saleFx: number;
  soldRate: number | null;
  /** Cliente com a exceção FRESNOMAQ (Finder sobre o prêmio líquido). */
  clientCapExempt: boolean;
  insurerPaidBrl: number;
  profitBrl: number;
  taxPercent: number;
  taxValue: number;
  netBase: number;
  appliedPercent: number;
  percentValue: number;
  freeValue: number;
  total: number;
}

/** Permissão de gestão: vê todos os comerciais e executa as ações. Sem ela, só as próprias comissões. */
const MANAGE = 'commission_closing:manage';

interface Scope {
  all: boolean;
  /** Comercial ligado ao usuário (nulo quando o usuário não é um comercial). */
  agentId: string | null;
}

const DEFAULT_FINANCE_EMAIL_ENV = 'SALES_COMMISSION_FINANCE_EMAIL';
const SENDING_ITEMS_LIMIT = 200;

@Injectable()
export class CommissionClosingService {
  private readonly logger = new Logger(CommissionClosingService.name);

  constructor(
    private prisma: PrismaService,
    private context: CommissionContextService,
    private audit: AuditService,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  /** Quem pode ver o quê: gestor vê tudo; os demais, só o comercial ligado ao próprio usuário. */
  private async scope(user: AuthenticatedUser): Promise<Scope> {
    if (user.permissions.includes(MANAGE)) return { all: true, agentId: null };
    const agent = await this.prisma.salesAgent.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    return { all: false, agentId: agent?.id ?? null };
  }

  // --- Consulta --------------------------------------------------------------

  /** Competências que têm comissões calculadas, da mais recente para a mais antiga. */
  async competences(user: AuthenticatedUser): Promise<string[]> {
    const scope = await this.scope(user);
    if (!scope.all && !scope.agentId) return [];
    const rows = await this.prisma.salesCommissionEntry.groupBy({
      by: ['competence'],
      where: scope.all ? {} : { agentId: scope.agentId },
      orderBy: { competence: 'desc' },
    });
    return rows.map((r) => dateToCompetence(r.competence));
  }

  /** Fechamento de uma competência: estado, linhas, comerciais, empresa e envios. */
  async get(competence: string, user: AuthenticatedUser) {
    const competenceDate = competenceToDate(competence);
    const scope = await this.scope(user);

    const [closing, lines, agents, company, dispatches] = await Promise.all([
      this.prisma.salesCommissionClosing.findUnique({ where: { competence: competenceDate } }),
      this.loadLines(competenceDate, scope),
      this.prisma.salesAgent.findMany({ orderBy: { fullName: 'asc' } }),
      scope.all ? this.prisma.salesCompanyProfile.findFirst() : Promise.resolve(null),
      scope.all
        ? this.prisma.salesCommissionDispatch.findMany({
            where: { competence: competenceDate },
            select: { agentId: true, sentAt: true },
            orderBy: { sentAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    return {
      closing: closing && {
        status: closing.status,
        approvedByName: closing.approvedByName,
        approvedAt: closing.approvedAt,
        paidByName: closing.paidByName,
        paidAt: closing.paidAt,
        notes: closing.notes,
      },
      lines,
      agents: agents
        .filter((a) => scope.all || a.id === scope.agentId)
        .map((a) => ({
          id: a.id,
          fullName: a.fullName,
          tier: a.tier,
          email: a.email,
          phone: a.phone,
          cpf: a.cpf,
          invoiceLegalName: a.invoiceLegalName,
          invoiceCnpj: a.invoiceCnpj,
          bank: a.bank,
          agency: a.agency,
          account: a.account,
          accountType: a.accountType,
          pixKey: a.pixKey,
          pixType: a.pixType,
        })),
      company,
      dispatches,
    };
  }

  /**
   * Comissões da competência com processo, cliente e comercial. Para quem não é gestor,
   * só as próprias. Além das comissões calculadas, o gestor vê:
   *  - processos sem comissão (cliente sem comercial) sob "Sem Vínculo Comercial", para
   *    não sumirem do relatório;
   *  - o Finder como linha própria, mesmo com percentual 0, em todos os processos do
   *    cliente a que está vinculado — para ele não sumir da lista.
   */
  async loadLines(competence: Date, scope: Scope): Promise<ClosingLine[]> {
    if (!scope.all && !scope.agentId) return [];

    const entries = await this.prisma.salesCommissionEntry.findMany({
      where: { competence, ...(scope.all ? {} : { agentId: scope.agentId }) },
    });

    const movementWhere = scope.all
      ? { competence }
      : { id: { in: [...new Set(entries.map((e) => e.movementId))] } };

    const [movements, agents, clients] = await Promise.all([
      this.prisma.salesCommissionMovement.findMany({ where: movementWhere }),
      this.prisma.salesAgent.findMany({ select: { id: true, fullName: true } }),
      this.prisma.salesClient.findMany({ select: { id: true, name: true, soldRate: true, finderId: true, capExempt: true } }),
    ]);

    const names = displayNames(agents);
    const movementById = new Map(movements.map((m) => [m.id, m]));
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const competenceKey = dateToCompetence(competence);

    const lines: ClosingLine[] = entries.map((e) => {
      const m = movementById.get(e.movementId);
      const grossBase = num0(e.grossBase);
      const taxPercent = num0(e.taxPercent);
      const client = e.clientId ? clientById.get(e.clientId) : undefined;
      return {
        id: e.id,
        movementId: e.movementId,
        competence: dateToCompetence(e.competence),
        clientId: e.clientId,
        clientName: client?.name ?? m?.clientNameInFile ?? '—',
        agentId: e.agentId,
        agentName: (e.agentId ? names.get(e.agentId) : null) ?? 'Sem Vínculo Comercial',
        tier: e.tier,
        process: m?.process ?? '—',
        reference: m?.reference ?? '—',
        premiumBrl: num0(m?.clientPremiumBrl),
        premiumUsd: num0(m?.clientPremiumUsd),
        insuredValue: num0(m?.insuredValue),
        purchaseFx: num0(m?.insurerFxRate),
        saleFx: num0(m?.receiptFxRate),
        soldRate: client ? num(client.soldRate) : null,
        clientCapExempt: client?.capExempt ?? false,
        insurerPaidBrl: num0(m?.payableBrl),
        profitBrl: num(m?.profitBrl) ?? grossBase,
        taxPercent,
        // Imposto sobre o Profit do processo (a base da comissão pode ser outra, ex.: Finder sobre o prêmio).
        taxValue: (num(m?.profitBrl) ?? grossBase) * taxPercent,
        netBase: num0(e.netBase),
        appliedPercent: num0(e.appliedPercent),
        percentValue: num0(e.percentValue),
        freeValue: num0(e.freeValue),
        total: num0(e.total),
      };
    });

    if (scope.all) {
      const withEntry = new Set(entries.map((e) => e.movementId));
      const hasEntryFor = new Set(entries.map((e) => `${e.movementId}:${e.agentId}`));
      const referenceTax = lines.find((l) => l.taxPercent > 0)?.taxPercent ?? 0;

      const extra = (
        m: (typeof movements)[number],
        id: string,
        agentId: string | null,
        agentName: string,
        tier: SalesCommissionTier | null,
      ): ClosingLine => {
        const profit = num0(m.profitBrl);
        const client = m.clientId ? clientById.get(m.clientId) : undefined;
        return {
          id,
          movementId: m.id,
          competence: competenceKey,
          clientId: m.clientId ?? null,
          clientName: client?.name ?? m.clientNameInFile ?? '—',
          agentId,
          agentName,
          tier,
          process: m.process ?? '—',
          reference: m.reference ?? '—',
          premiumBrl: num0(m.clientPremiumBrl),
          premiumUsd: num0(m.clientPremiumUsd),
          insuredValue: num0(m.insuredValue),
          purchaseFx: num0(m.insurerFxRate),
          saleFx: num0(m.receiptFxRate),
          soldRate: client ? num(client.soldRate) : null,
          clientCapExempt: client?.capExempt ?? false,
          insurerPaidBrl: num0(m.payableBrl),
          profitBrl: profit,
          taxPercent: referenceTax,
          taxValue: profit * referenceTax,
          netBase: profit * (1 - referenceTax),
          appliedPercent: 0,
          percentValue: 0,
          freeValue: 0,
          total: 0,
        };
      };

      for (const m of movements) {
        if (withEntry.has(m.id)) continue;
        lines.push(extra(m, `no-agent-${m.id}`, null, 'Sem Vínculo Comercial', null));
      }

      for (const m of movements) {
        if (!withEntry.has(m.id)) continue;
        const finderId = m.clientId ? (clientById.get(m.clientId)?.finderId ?? null) : null;
        if (!finderId || hasEntryFor.has(`${m.id}:${finderId}`)) continue;
        lines.push(extra(m, `finder-${m.id}`, finderId, names.get(finderId) ?? 'Finder', 'FINDER'));
      }
    }

    return lines;
  }

  /** Agrupa por comercial, do maior para o menor total — a tabela do Fechamento. */
  groupByAgent(lines: readonly ClosingLine[]) {
    const groups = new Map<
      string,
      { id: string; name: string; tier: string; total: number; processes: number }
    >();
    for (const l of lines) {
      const id = l.agentId ?? 'no-agent';
      const group = groups.get(id) ?? {
        id,
        name: l.agentName,
        tier: l.tier ? TIER_LABEL[l.tier as Tier] : '—',
        total: 0,
        processes: 0,
      };
      group.total += l.total;
      group.processes += 1;
      groups.set(id, group);
    }
    return [...groups.values()].sort((a, b) => b.total - a.total);
  }

  /** Visão anual do consultor: total e quantidade de comissões por mês. */
  async annual(year: number, agentIdParam: string | undefined, user: AuthenticatedUser) {
    const scope = await this.scope(user);
    let agentId = scope.agentId;
    if (scope.all) {
      if (!agentIdParam) throw new BadRequestException('Informe o comercial.');
      agentId = agentIdParam;
    } else if (agentIdParam && agentIdParam !== scope.agentId) {
      throw new ForbiddenException('Você só pode ver as próprias comissões.');
    }
    if (!agentId) return { year, months: [] };

    const rows = await this.prisma.salesCommissionEntry.findMany({
      where: {
        agentId,
        competence: { gte: new Date(`${year}-01-01T00:00:00Z`), lte: new Date(`${year}-12-31T00:00:00Z`) },
      },
      select: { competence: true, total: true, status: true },
    });

    const months = Array.from({ length: 12 }, (_, i) => ({
      competence: `${year}-${String(i + 1).padStart(2, '0')}`,
      total: 0,
      processes: 0,
      status: null as SalesCommissionStatus | null,
    }));
    for (const r of rows) {
      const month = months[r.competence.getUTCMonth()];
      if (!month) continue;
      month.total += num0(r.total);
      month.processes += 1;
      month.status = r.status;
    }
    return { year, months };
  }

  // --- Fluxo: calculada → aprovada → paga -----------------------------------

  async approve(competence: string, user: AuthenticatedUser, ctx: RequestContext) {
    const date = competenceToDate(competence);
    const lines = await this.loadLines(date, { all: true, agentId: null });
    if (lines.length === 0) {
      throw new BadRequestException(`Não há comissões calculadas para ${competenceLabel(competence)}.`);
    }
    const current = await this.prisma.salesCommissionClosing.findUnique({ where: { competence: date } });
    if (current && current.status !== 'CALCULATED') {
      throw new BadRequestException('Esta competência já foi aprovada.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.salesCommissionClosing.upsert({
        where: { competence: date },
        create: {
          competence: date,
          status: 'APPROVED',
          approvedById: user.id,
          approvedByName: user.name,
          approvedAt: new Date(),
        },
        update: {
          status: 'APPROVED',
          approvedById: user.id,
          approvedByName: user.name,
          approvedAt: new Date(),
          paidById: null,
          paidByName: null,
          paidAt: null,
        },
      });
      await tx.salesCommissionEntry.updateMany({ where: { competence: date }, data: { status: 'APPROVED' } });
    });

    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_approved',
      entity: 'SalesCommissionClosing',
      entityId: competence,
      after: { total: lines.reduce((s, l) => s + l.total, 0) },
      ...ctx,
    });

    // A aprovação já valeu: falha no aviso ao financeiro não a desfaz, só é reportada.
    const financeEmail = await this.notifyFinance(competence, lines);
    return { status: 'APPROVED' as const, financeEmail };
  }

  async markPaid(competence: string, user: AuthenticatedUser, ctx: RequestContext) {
    const date = competenceToDate(competence);
    const closing = await this.prisma.salesCommissionClosing.findUnique({ where: { competence: date } });
    if (closing?.status !== 'APPROVED') {
      throw new BadRequestException('Só é possível marcar como paga uma competência aprovada.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.salesCommissionClosing.update({
        where: { competence: date },
        data: { status: 'PAID', paidById: user.id, paidByName: user.name, paidAt: new Date() },
      });
      await tx.salesCommissionEntry.updateMany({ where: { competence: date }, data: { status: 'PAID' } });
    });
    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_paid',
      entity: 'SalesCommissionClosing',
      entityId: competence,
      ...ctx,
    });
    return { status: 'PAID' as const };
  }

  async undo(competence: string, user: AuthenticatedUser, ctx: RequestContext) {
    const date = competenceToDate(competence);
    const closing = await this.prisma.salesCommissionClosing.findUnique({ where: { competence: date } });
    if (!closing || closing.status === 'CALCULATED') {
      throw new BadRequestException('Esta competência não está aprovada.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.salesCommissionClosing.update({
        where: { competence: date },
        data: {
          status: 'CALCULATED',
          approvedById: null,
          approvedByName: null,
          approvedAt: null,
          paidById: null,
          paidByName: null,
          paidAt: null,
        },
      });
      await tx.salesCommissionEntry.updateMany({ where: { competence: date }, data: { status: 'CALCULATED' } });
    });
    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_approval_undone',
      entity: 'SalesCommissionClosing',
      entityId: competence,
      before: { status: closing.status },
      ...ctx,
    });
    return { status: 'CALCULATED' as const };
  }

  // --- E-mails ---------------------------------------------------------------

  private async financeAddress(): Promise<string | null> {
    return (
      (await this.context.getSetting(SETTING_FINANCE_EMAIL)) ||
      this.config.get<string>(DEFAULT_FINANCE_EMAIL_ENV) ||
      null
    );
  }

  /** Resumo consolidado ao financeiro. Nunca lança: devolve o resultado para a tela avisar. */
  private async notifyFinance(competence: string, lines: readonly ClosingLine[]) {
    try {
      const to = await this.financeAddress();
      if (!to) {
        return { sent: false, reason: 'O e-mail do financeiro não está configurado.' };
      }
      const groups = this.groupByAgent(lines);
      const html = closingSummaryEmail({
        competence: competenceLabel(competence),
        total: formatBrl(groups.reduce((s, g) => s + g.total, 0)),
        items: groups.map((g) => ({
          name: g.name,
          tier: g.tier,
          processes: g.processes,
          value: formatBrl(g.total),
        })),
      });
      await this.mail.sendRaw(to, `Fechamento aprovado — ${competenceLabel(competence)}`, html);
      return { sent: true, to };
    } catch (error) {
      this.logger.error('Falha ao enviar o resumo ao financeiro', error as Error);
      return { sent: false, reason: 'Não foi possível enviar o e-mail agora.' };
    }
  }

  /** Envia o relatório individual (PDF e Excel anexados) para cada e-mail do comercial. */
  async sendReport(
    competence: string,
    dto: { agentId: string; fileName: string; pdf: string; excel: string },
    user: AuthenticatedUser,
    ctx: RequestContext,
  ) {
    const date = competenceToDate(competence);
    const agent = await this.prisma.salesAgent.findUnique({ where: { id: dto.agentId } });
    if (!agent) throw new NotFoundException('Comercial não encontrado.');

    const recipients = parseEmails(agent.email);
    if (recipients.length === 0) throw new BadRequestException('O comercial não tem e-mail cadastrado.');

    // Total e itens vêm do banco, nunca do navegador.
    const lines = (await this.loadLines(date, { all: true, agentId: null })).filter(
      (l) => l.agentId === agent.id,
    );
    if (lines.length === 0) {
      throw new BadRequestException('Este comercial não tem comissões nesta competência.');
    }
    const names = displayNames(await this.prisma.salesAgent.findMany({ select: { id: true, fullName: true } }));
    const company = await this.prisma.salesCompanyProfile.findFirst();

    const html = reportEmail({
      name: names.get(agent.id) ?? agent.fullName,
      company: company?.tradeName || company?.legalName || 'Pinho Seguros',
      competence: competenceLabel(competence),
      total: formatBrl(lines.reduce((s, l) => s + l.total, 0)),
      items: lines.slice(0, SENDING_ITEMS_LIMIT).map((l) => ({
        process: l.process,
        client: l.clientName,
        value: formatBrl(l.total),
      })),
    });
    const attachments = [
      { filename: `${dto.fileName}.pdf`, content: Buffer.from(dto.pdf, 'base64'), contentType: 'application/pdf' },
      {
        filename: `${dto.fileName}.xlsx`,
        content: Buffer.from(dto.excel, 'base64'),
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    ];

    // Cada destinatário é enviado separado: a falha de um não impede os outros.
    const sent: string[] = [];
    const failures: { email: string; reason: string }[] = [];
    for (const email of recipients) {
      try {
        await this.mail.sendRaw(email, `Relatório de comissões — ${competenceLabel(competence)}`, html, attachments);
        await this.prisma.salesCommissionDispatch.create({
          data: { competence: date, agentId: agent.id, email, sentById: user.id },
        });
        sent.push(email);
      } catch (error) {
        this.logger.error(`Falha ao enviar relatório a ${email}`, error as Error);
        failures.push({ email, reason: 'Não foi possível enviar agora.' });
      }
    }

    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_report_sent',
      entity: 'SalesAgent',
      entityId: agent.id,
      after: { competence, sent, failures: failures.length },
      ...ctx,
    });
    return { sent, failures };
  }
}
