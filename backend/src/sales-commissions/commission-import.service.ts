import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SalesCommissionStatus, SalesImportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { calculateEntries, checkPolicyRate, type ClientContext } from './commission-calc';
import {
  CommissionContextService, SETTING_COLUMN_MAPPING,
} from './commission-context.service';
import {
  competenceLabel, competenceToDate, dateToCompetence, num, num0,
} from './commission-utils';
import { createClientLinker, normalizeText } from './link-clients';
import type { CreateImportDto, MovementRowDto } from './dto/sales-commissions.dto';

type RequestContext = { ip: string | null; userAgent: string | null };
type Db = PrismaService | Prisma.TransactionClient;

const STATUS_LABEL: Record<SalesCommissionStatus, string> = {
  CALCULATED: 'calculada',
  APPROVED: 'aprovada',
  PAID: 'paga',
};

const chunks = <T,>(items: readonly T[], size: number): T[][] => {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
};

/** Importação do relatório mensal, vínculo de linhas e conferência de taxa. */
@Injectable()
export class CommissionImportService {
  constructor(
    private prisma: PrismaService,
    private context: CommissionContextService,
    private audit: AuditService,
  ) {}

  /** Lança se a competência estiver aprovada ou paga: reimportar/recalcular fica bloqueado. */
  async ensureOpen(competence: Date, db: Db = this.prisma) {
    const closing = await db.salesCommissionClosing.findUnique({ where: { competence } });
    if (closing && closing.status !== 'CALCULATED') {
      throw new BadRequestException(
        `A competência está ${STATUS_LABEL[closing.status]}. Desfaça a aprovação na página Fechamento antes de reimportar ou recalcular.`,
      );
    }
  }

  // --- Parâmetros ------------------------------------------------------------

  async settings() {
    const [taxPercent, rawMapping] = await Promise.all([
      this.context.taxPercent(),
      this.context.getSetting(SETTING_COLUMN_MAPPING),
    ]);
    let columnMapping: Record<string, string> | null = null;
    if (rawMapping) {
      try {
        columnMapping = JSON.parse(rawMapping) as Record<string, string>;
      } catch {
        columnMapping = null;
      }
    }
    return { taxPercent, columnMapping };
  }

  async saveColumnMapping(mapping: Record<string, string>) {
    await this.context.setSetting(SETTING_COLUMN_MAPPING, JSON.stringify(mapping));
    return { ok: true };
  }

  /** Competências que já têm importação — o seletor bloqueia as repetidas. */
  async importedCompetences(): Promise<string[]> {
    const rows = await this.prisma.salesCommissionImport.findMany({
      select: { competence: true },
      orderBy: { competence: 'desc' },
    });
    return [...new Set(rows.map((r) => dateToCompetence(r.competence)))];
  }

  /** Clientes ativos, para o seletor de vínculo manual. */
  clientOptions() {
    return this.prisma.salesClient.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  // --- Listagem --------------------------------------------------------------

  async list() {
    const [imports, pending] = await Promise.all([
      this.prisma.salesCommissionImport.findMany({ orderBy: { competence: 'desc' } }),
      this.prisma.salesCommissionMovement.groupBy({
        by: ['importId'],
        where: { clientId: null },
        _count: { _all: true },
      }),
    ]);
    const pendingByImport = new Map(pending.map((p) => [p.importId, p._count._all]));
    return imports.map((i) => {
      const pendingRows = pendingByImport.get(i.id) ?? 0;
      return {
        id: i.id,
        competence: dateToCompetence(i.competence),
        fileName: i.fileName,
        totalRows: i.totalRows,
        linkedRows: i.totalRows - pendingRows,
        pendingRows,
        // Igual ao legado: com pendência, o status exibido é sempre "pendente de vínculo".
        status: pendingRows > 0 ? SalesImportStatus.PENDING_LINK : i.status,
        createdAt: i.createdAt,
      };
    });
  }

  /** Linhas sem cliente e divergências de taxa de uma competência. */
  async overview(competence: string) {
    const competenceDate = competenceToDate(competence);
    const movements = await this.prisma.salesCommissionMovement.findMany({
      where: { competence: competenceDate },
      orderBy: { process: 'asc' },
      include: { client: { include: { policy: true } } },
    });

    const pending = movements
      .filter((m) => !m.clientId)
      .map((m) => ({
        id: m.id,
        process: m.process,
        clientNameInFile: m.clientNameInFile,
        profitBrl: num(m.profitBrl),
      }));

    const divergences = movements.flatMap((m) => {
      // O legado só confere clientes ativos.
      if (!m.client || !m.client.active) return [];
      const d = checkPolicyRate(
        {
          process: m.process,
          insurerPayableUsdLoaded: num(m.insurerPayableUsdLoaded),
          cargoValueUsd: num(m.cargoValueUsd),
        },
        m.client.name,
        num(m.client.policy?.purchaseRate),
      );
      return d ? [d] : [];
    });

    return { pending, divergences };
  }

  // --- Importar --------------------------------------------------------------

  async create(dto: CreateImportDto, user: AuthenticatedUser, ctx: RequestContext) {
    const competence = competenceToDate(dto.competence);
    await this.ensureOpen(competence);

    const existing = await this.prisma.salesCommissionImport.findFirst({
      where: { competence },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      throw new BadRequestException(
        `Já existe uma importação para ${competenceLabel(dto.competence)} (${existing.totalRows} linhas). Exclua o relatório na aba "Relatórios importados" antes de reenviar.`,
      );
    }

    // Mesmo filtro do legado: precisa de processo, cliente ou profit.
    const rows = dto.movements.filter(
      (m) => m.process || m.clientNameInFile || m.profitBrl !== null,
    );
    if (rows.length === 0) throw new BadRequestException('Nenhuma linha válida encontrada no arquivo.');

    const [activeClients, calcContexts, taxPercent] = await Promise.all([
      this.prisma.salesClient.findMany({
        where: { active: true },
        select: { id: true, name: true, cnpj: true, reportName: true },
      }),
      this.context.loadCalcContext(),
      this.context.taxPercent(),
    ]);
    const linkClient = createClientLinker(activeClients);

    const prepared = rows.map((row) => ({
      id: randomUUID(),
      row,
      clientId: linkClient({ cnpj: row.cnpj, clientNameInFile: row.clientNameInFile }),
    }));
    const linked = prepared.filter((p) => p.clientId).length;
    const pending = prepared.length - linked;

    const result = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.salesCommissionImport.create({
          data: {
            competence,
            fileName: dto.fileName,
            taxApplied: taxPercent,
            totalRows: prepared.length,
            linkedRows: linked,
            pendingRows: pending,
            status: pending > 0 ? SalesImportStatus.PENDING_LINK : SalesImportStatus.COMPLETED,
            importedById: user.id,
          },
        });

        let entriesCreated = 0;
        for (const batch of chunks(prepared, 100)) {
          await tx.salesCommissionMovement.createMany({
            data: batch.map((p) => this.movementData(p.id, created.id, competence, p.clientId, p.row)),
          });

          const entries = batch.flatMap((p) => {
            const clientContext = p.clientId ? calcContexts.get(p.clientId) : undefined;
            if (!clientContext) return [];
            return this.entriesData(p.id, competence, p.clientId!, p.row, clientContext, taxPercent);
          });
          for (const part of chunks(entries, 200)) {
            await tx.salesCommissionEntry.createMany({ data: part });
            entriesCreated += part.length;
          }
        }
        return { importId: created.id, entriesCreated };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );

    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_imported',
      entity: 'SalesCommissionImport',
      entityId: result.importId,
      after: { competence: dto.competence, fileName: dto.fileName, rows: prepared.length, linked, pending },
      ...ctx,
    });

    return {
      importId: result.importId,
      totalRows: prepared.length,
      linkedRows: linked,
      pendingRows: pending,
      entriesCreated: result.entriesCreated,
    };
  }

  private movementData(
    id: string,
    importId: string,
    competence: Date,
    clientId: string | null,
    r: MovementRowDto,
  ): Prisma.SalesCommissionMovementCreateManyInput {
    return {
      id,
      importId,
      competence,
      clientId,
      process: r.process,
      partner: r.partner,
      definitive: r.definitive,
      reference: r.reference,
      clientNameInFile: r.clientNameInFile,
      negotiatedRate: r.negotiatedRate,
      insurerFxRate: r.insurerFxRate,
      receiptFxRate: r.receiptFxRate,
      clientPremiumUsd: r.clientPremiumUsd,
      clientPremiumBrl: r.clientPremiumBrl,
      insurerPayableUsd: r.insurerPayableUsd,
      insurerPayableUsdLoaded: r.insurerPayableUsdLoaded,
      payableBrl: r.payableBrl,
      diffUsd: r.diffUsd,
      businessIntermediation: r.businessIntermediation,
      profitBrl: r.profitBrl,
      insuredValue: r.insuredValue,
      profitabilityPct: r.profitabilityPct,
      // Valor da carga = prêmio USD ÷ taxa negociada.
      cargoValueUsd:
        r.clientPremiumUsd !== null && r.negotiatedRate ? r.clientPremiumUsd / r.negotiatedRate : null,
    };
  }

  private entriesData(
    movementId: string,
    competence: Date,
    clientId: string,
    r: Pick<
      MovementRowDto,
      'profitBrl' | 'diffUsd' | 'clientPremiumBrl' | 'insurerFxRate' | 'insuredValue'
    >,
    clientContext: ClientContext,
    taxPercent: number,
  ): Prisma.SalesCommissionEntryCreateManyInput[] {
    return calculateEntries(r, clientContext, taxPercent).map((e) => ({
      movementId,
      competence,
      clientId,
      agentId: e.agentId,
      tier: e.tier,
      grossBase: e.grossBase,
      taxPercent: e.taxPercent,
      netBase: e.netBase,
      appliedPercent: e.appliedPercent,
      percentValue: e.percentValue,
      excessBase: e.excessBase,
      freeValue: e.freeValue,
      total: e.total,
    }));
  }

  // --- Vínculo manual --------------------------------------------------------

  /**
   * Vincula uma linha ao cliente escolhido. Memoriza o nome do arquivo no cliente (as
   * próximas importações já o reconhecem) e vincula também todas as outras linhas
   * pendentes da competência com o mesmo nome, gerando as comissões.
   */
  async link(movementId: string, clientId: string, user: AuthenticatedUser, ctx: RequestContext) {
    const movement = await this.prisma.salesCommissionMovement.findUnique({
      where: { id: movementId },
      include: { import: true },
    });
    if (!movement) throw new NotFoundException('Linha não encontrada.');

    const client = await this.prisma.salesClient.findFirst({ where: { id: clientId, active: true } });
    if (!client) throw new BadRequestException('Escolha o cliente para vincular esta linha.');

    const competence = movement.competence;
    // O legado não confere isso; sem a trava, vincular num mês aprovado criaria
    // comissões "calculadas" dentro de um fechamento já travado.
    await this.ensureOpen(competence);

    const fileName = (movement.clientNameInFile ?? '').trim();
    const taxPercent = num(movement.import.taxApplied) ?? (await this.context.taxPercent());

    const linked = await this.prisma.$transaction(
      async (tx) => {
        if (fileName) {
          await tx.salesClient.update({ where: { id: clientId }, data: { reportName: fileName } });
        }

        // Mesma normalização do vínculo automático (caixa, acentos e espaços repetidos):
        // o legado só ignorava a caixa, e "ACME  LTDA" ficava de fora de "ACME LTDA".
        const target = normalizeText(fileName);
        const sameName = (
          await tx.salesCommissionMovement.findMany({
            where: { competence, clientId: null },
          })
        ).filter((m) => normalizeText(m.clientNameInFile) === target);

        const contexts = await this.context.loadCalcContext(tx);
        const clientContext = contexts.get(clientId);

        for (const m of sameName) {
          await tx.salesCommissionMovement.update({ where: { id: m.id }, data: { clientId } });
          if (!clientContext) continue;
          const entries = this.entriesData(
            m.id,
            competence,
            clientId,
            {
              profitBrl: num(m.profitBrl),
              diffUsd: num(m.diffUsd),
              clientPremiumBrl: num(m.clientPremiumBrl),
              insurerFxRate: num(m.insurerFxRate),
              insuredValue: num(m.insuredValue),
            },
            clientContext,
            taxPercent,
          );
          if (entries.length) await tx.salesCommissionEntry.createMany({ data: entries });
        }

        await this.syncCounters(competence, tx);
        return sameName.length;
      },
      { timeout: 60_000 },
    );

    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_linked',
      entity: 'SalesCommissionMovement',
      entityId: movementId,
      after: { clientId, clientName: client.name, nameInFile: fileName, rows: linked },
      ...ctx,
    });

    return { linked };
  }

  /** Recalcula linhas vinculadas/pendentes e o status das importações da competência. */
  async syncCounters(competence: Date, db: Db = this.prisma) {
    const imports = await db.salesCommissionImport.findMany({ where: { competence }, select: { id: true } });
    for (const imp of imports) {
      const [total, pending] = await Promise.all([
        db.salesCommissionMovement.count({ where: { importId: imp.id } }),
        db.salesCommissionMovement.count({ where: { importId: imp.id, clientId: null } }),
      ]);
      await db.salesCommissionImport.update({
        where: { id: imp.id },
        data: {
          totalRows: total,
          linkedRows: total - pending,
          pendingRows: pending,
          status: pending > 0 ? SalesImportStatus.PENDING_LINK : SalesImportStatus.COMPLETED,
        },
      });
    }
  }

  // --- Excluir ---------------------------------------------------------------

  /** Apaga a importação, os movimentos e as comissões (cascata). Competência travada não pode. */
  async remove(id: string, user: AuthenticatedUser, ctx: RequestContext) {
    const found = await this.prisma.salesCommissionImport.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Importação não encontrada.');
    await this.ensureOpen(found.competence);

    await this.prisma.$transaction(
      async (tx) => {
        // Cobre também comissões soltas da competência, como o legado.
        await tx.salesCommissionEntry.deleteMany({ where: { competence: found.competence } });
        await tx.salesCommissionImport.delete({ where: { id } });
      },
      { timeout: 120_000 },
    );

    await this.audit.record({
      userId: user.id,
      action: 'sales_commission_import_deleted',
      entity: 'SalesCommissionImport',
      entityId: id,
      before: {
        competence: dateToCompetence(found.competence),
        fileName: found.fileName,
        rows: found.totalRows,
      },
      ...ctx,
    });
    return { ok: true };
  }
}
