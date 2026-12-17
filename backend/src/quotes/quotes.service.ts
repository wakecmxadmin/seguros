import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Modal, Prisma, QuoteKind, QuotePosition, QuoteStatus, RateLineItem } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FxService } from '../fx/fx.service';
import { SigraProcessService } from '../sigra/sigra-process.service';
import type { RequestContext } from '../auth/auth.service';
import type { AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { calculateQuote, type CalculationInput } from './quote-calculator';
import {
  mapSigraAgencyToQuoteDraft, resolveSigraId, mapSigraToQuoteDraft, matchPortByName, taxesInCurrency,
  type QuoteSigraDraft,
} from './sigra-draft-mapper';
import { resolveClientRate } from '../policies/rate-resolver';
import { SettingsService } from '../settings/settings.service';
import { CalculateQuoteDto, ListQuotesDto, PreviewQuoteDto, SaveQuoteDto } from './dto/quotes.dto';
import {
  pickClientDefaults,
  readClientDefaults,
  type ClientQuoteDefaults,
} from './client-defaults';

const listSelect = {
  id: true,
  number: true,
  reference: true,
  kind: true,
  status: true,
  position: true,
  issueDate: true,
  pendingLimitDate: true,
  insuredAmount: true,
  premiumClient: true,
  premiumInsurer: true,
  modal: true,
  client: { select: { id: true, legalName: true, tradeName: true } },
  partner: { select: { id: true, legalName: true, tradeName: true } },
  insurer: { select: { id: true, legalName: true, tradeName: true } },
  salesperson: { select: { id: true, name: true } },
  currency: { select: { id: true, code: true } },
  policy: { select: { id: true, number: true } },
  // Só para resolver o processo SIGRA de cada linha (`sigraId`); não vai na resposta.
  externalReferences: { where: { source: 'SIGRA' }, select: { source: true, value: true } },
} satisfies Prisma.QuoteSelect;

const detailInclude = {
  client: { select: { id: true, legalName: true, tradeName: true, document: true } },
  partner: { select: { id: true, legalName: true, tradeName: true } },
  insurer: { select: { id: true, legalName: true, tradeName: true } },
  policy: true,
  currency: true,
  coverage: true,
  packaging: true,
  commodityType: true,
  salesperson: { select: { id: true, name: true } },
  originCountry: { select: { id: true, name: true } },
  destinationCountry: { select: { id: true, name: true } },
  originPort: { select: { id: true, name: true, code: true } },
  destinationPort: { select: { id: true, name: true, code: true } },
  rateLines: true,
  externalReferences: { orderBy: { source: 'asc' } },
} satisfies Prisma.QuoteInclude;

@Injectable()
export class QuotesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private fx: FxService,
    private sigra: SigraProcessService,
    private settings: SettingsService,
  ) {}

  // -------------------------------------------------------------------------
  // Listagem
  // -------------------------------------------------------------------------

  async list(filters: ListQuotesDto, user: AuthenticatedUser) {
    const page = filters.page ?? 1;
    const perPage = Math.min(filters.perPage ?? 25, 200);

    const where = this.listWhere(filters, user);

    const [items, total] = await Promise.all([
      this.prisma.quote.findMany({
        where,
        select: listSelect,
        orderBy: { number: 'desc' },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
      this.prisma.quote.count({ where }),
    ]);

    return {
      items: items.map(({ externalReferences, ...quote }) => ({
        ...quote,
        sigraId: resolveSigraId(quote.reference, externalReferences)?.sigraId ?? null,
      })),
      total,
      page,
      perPage,
      pages: Math.ceil(total / perPage),
    };
  }

  /**
   * Filtros da lista de cotações — compartilhados pela listagem paginada e pela
   * exportação, para que o arquivo traga exatamente o que a tela mostra.
   */
  private listWhere(filters: ListQuotesDto, user: AuthenticatedUser): Prisma.QuoteWhereInput {
    return {
      ...this.scopeFor(user),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.position ? { position: filters.position } : {}),
      ...(filters.clientId ? { clientId: filters.clientId } : {}),
      ...(filters.partnerId ? { partnerId: filters.partnerId } : {}),
      ...(filters.insurerId ? { insurerId: filters.insurerId } : {}),
      ...(filters.modal ? { modal: filters.modal } : {}),
      ...(filters.shipFrom || filters.shipTo
        ? {
            departureForecast: {
              ...(filters.shipFrom ? { gte: new Date(filters.shipFrom) } : {}),
              ...(filters.shipTo ? { lte: new Date(`${filters.shipTo}T23:59:59`) } : {}),
            },
          }
        : {}),
      ...(filters.from || filters.to
        ? {
            issueDate: {
              ...(filters.from ? { gte: new Date(filters.from) } : {}),
              ...(filters.to ? { lte: new Date(`${filters.to}T23:59:59`) } : {}),
            },
          }
        : {}),
      ...(filters.search
        ? {
            OR: [
              ...(Number.isFinite(Number(filters.search))
                ? [{ number: Number(filters.search) }]
                : []),
              { reference: { contains: filters.search, mode: 'insensitive' as const } },
              // Processo SIGRA vinculado fora da referência livre.
              {
                externalReferences: {
                  some: { source: 'SIGRA', value: { contains: filters.search, mode: 'insensitive' as const } },
                },
              },
              { commodityDescription: { contains: filters.search, mode: 'insensitive' as const } },
              { invoiceNumber: { contains: filters.search, mode: 'insensitive' as const } },
              { client: { legalName: { contains: filters.search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
  }

  /** Teto de linhas por exportação — acima disso, refine os filtros. */
  static readonly EXPORT_LIMIT = 10_000;

  /**
   * Cotações para exportar (planilha, CSV ou PDF), com os mesmos filtros e busca
   * da listagem — todas as linhas, não só a página visível.
   */
  async exportRows(filters: ListQuotesDto, user: AuthenticatedUser) {
    const where = this.listWhere(filters, user);
    const [items, total] = await Promise.all([
      this.prisma.quote.findMany({
        where,
        select: listSelect,
        orderBy: { number: 'desc' },
        take: QuotesService.EXPORT_LIMIT,
      }),
      this.prisma.quote.count({ where }),
    ]);

    const name = (c: { legalName: string; tradeName: string | null } | null) =>
      c ? c.tradeName || c.legalName : '';

    const rows = items.map(({ externalReferences, ...q }) => ({
      process: resolveSigraId(q.reference, externalReferences)?.sigraId ?? null,
      number: q.number,
      issueDate: q.issueDate,
      reference: q.reference ?? '',
      client: name(q.client),
      partner: name(q.partner),
      insurer: name(q.insurer),
      kind: q.kind,
      modal: q.modal,
      status: q.status,
      position: q.position,
      salesperson: q.salesperson?.name ?? '',
      policy: q.policy?.number ?? '',
      currency: q.currency?.code ?? '',
      insuredAmount: Number(q.insuredAmount),
      premiumClient: Number(q.premiumClient),
      premiumInsurer: Number(q.premiumInsurer),
      pendingLimitDate: q.pendingLimitDate,
    }));

    return { rows, total, truncated: total > rows.length };
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const quote = await this.prisma.quote.findFirst({
      where: { id, ...this.scopeFor(user) },
      include: detailInclude,
    });
    if (!quote) throw new NotFoundException('Cotação não encontrada.');
    return quote;
  }

  /**
   * Usuários externos só enxergam os próprios processos — controle que não
   * existia no legado, onde qualquer login via tudo.
   */
  private scopeFor(user: AuthenticatedUser): Prisma.QuoteWhereInput {
    if (user.clientId) return { clientId: user.clientId };
    if (user.partnerId) return { partnerId: user.partnerId };
    return {};
  }

  // -------------------------------------------------------------------------
  // Cálculo
  // -------------------------------------------------------------------------

  /** Prévia do cálculo, sem persistir. Alimenta o recálculo reativo da tela. */
  async preview(dto: PreviewQuoteDto) {
    const input = await this.buildCalculationInput(dto);
    return { input, result: calculateQuote(input) };
  }

  /**
   * Monta a entrada do motor a partir do que veio da tela, completando taxas
   * pela apólice/cobertura e a cotação do câmbio pelo cadastro.
   */
  private async buildCalculationInput(
    dto: CalculateQuoteDto & { clientId?: string },
  ): Promise<CalculationInput> {
    const policy = dto.policyId
      ? await this.prisma.policy.findUnique({ where: { id: dto.policyId } })
      : null;

    const coverage = dto.coverageId
      ? await this.prisma.coverage.findUnique({ where: { id: dto.coverageId } })
      : null;

    const commodity = dto.commodityTypeId
      ? await this.prisma.commodityType.findUnique({ where: { id: dto.commodityTypeId } })
      : null;

    const isAir = dto.modal === 'AIR';

    /**
     * Taxa negociada com o cliente — "cada cliente tem uma taxa"
     * (docs/12-reuniao-cliente.md). Vence a cobertura e a apólice, e só perde
     * para o valor digitado na tela.
     */
    const clientRate = dto.clientId
      ? resolveClientRate(
          await this.prisma.clientRate.findMany({ where: { clientId: dto.clientId, active: true } }),
          {
            policyId: dto.policyId ?? null,
            coverageId: dto.coverageId ?? null,
            commodityTypeId: dto.commodityTypeId ?? null,
            modal: dto.modal,
            kind: dto.kind,
            date: dto.issueDate ? new Date(dto.issueDate) : new Date(),
          },
        )
      : null;

    // Precedência: taxa digitada > taxa do cliente > taxa da cobertura > taxa da apólice.
    const coverageClient = coverage
      ? Number(isAir ? coverage.airRateClient : coverage.seaRateClient)
      : 0;
    const coverageInsurer = coverage
      ? Number(isAir ? coverage.airRateInsurer : coverage.seaRateInsurer)
      : 0;

    const baseClient =
      dto.clientBaseRate ??
      (Number(clientRate?.rateClient ?? 0) ||
        coverageClient ||
        Number(policy?.baseRateClient ?? 0));

    const baseInsurer =
      dto.insurerBaseRate ??
      (Number(clientRate?.rateInsurer ?? 0) ||
        coverageInsurer ||
        Number(policy?.baseRateInsurer ?? 0));

    // Adicional sugerido pelo tipo de mercadoria, se o operador não informou.
    const commodityRate = commodity
      ? Number(isAir ? commodity.airRate : commodity.seaRoadRate)
      : 0;

    // Câmbio: usa a taxa cadastrada para a data, com fallback ao último dia útil.
    let exchangeRate = dto.exchangeRate ?? 0;
    if (!exchangeRate && dto.currencyId) {
      try {
        const found = await this.fx.rateFor(
          dto.currencyId,
          dto.issueDate ? new Date(dto.issueDate) : new Date(),
        );
        exchangeRate = found.rate;
      } catch {
        // Sem cotação cadastrada o cálculo segue; só os valores em R$ ficam zerados.
        exchangeRate = 0;
      }
    }

    return {
      kind: dto.kind,
      incoterm: dto.incoterm ?? null,
      irb: await this.irbInProcessCurrency(dto, exchangeRate),
      taxRates: { client: dto.taxRateClient ?? null, insurer: dto.taxRateInsurer ?? null },
      cost: dto.cost ?? 0,
      freight: dto.freight ?? 0,
      taxes: dto.taxes ?? 0,
      expensePercent: dto.expensePercent ?? 0,
      profitPercent: dto.profitPercent ?? 0,
      expensesCovered: dto.expensesCovered,
      expectedProfitCovered: dto.expectedProfitCovered,
      warStrike: dto.warStrike,
      minimumPremiumApplied: dto.minimumPremiumApplied,
      minimumPremium:
        dto.minimumPremium ??
        (clientRate?.minimumPremium != null
          ? Number(clientRate.minimumPremium)
          : Number(policy?.minimumPremium ?? 0)),
      clientRates: {
        base: baseClient,
        extra: dto.clientExtraRate ?? commodityRate,
        war: dto.clientWarRate ?? 0,
      },
      insurerRates: {
        base: baseInsurer,
        extra: dto.insurerExtraRate ?? 0,
        war: dto.insurerWarRate ?? 0,
      },
      vesselAdditionalPercent: dto.vesselAdditionalPercent ?? 0,
      exchangeRate,
      partnerPercent: dto.partnerPercent ?? 0,
      brokerPercent: dto.brokerPercent ?? 0,
      salespersonPercent: dto.salespersonPercent ?? 0,
      payableDiscountPercent:
        dto.payableDiscountPercent ?? (await this.resolvePayableDiscount(dto.kind, dto.clientId)),
    };
  }

  /**
   * IRB na moeda do processo. No legado ele é digitado em US$ na maioria dos
   * casos, com moeda própria; quando difere da moeda do processo, converte
   * pelas cotações do dia. Sem cotação, usa o valor como veio — melhor um IRB
   * na moeda errada visível na tela do que um IRB sumido do resultado.
   */
  private async irbInProcessCurrency(
    dto: CalculateQuoteDto,
    processRate: number,
  ): Promise<number> {
    const value = dto.irbValue ?? 0;
    if (!value || !dto.irbCurrencyId || dto.irbCurrencyId === dto.currencyId) return value;
    try {
      const date = dto.issueDate ? new Date(dto.issueDate) : new Date();
      const irbRate = (await this.fx.rateFor(dto.irbCurrencyId, date)).rate;
      return processRate > 0 ? (value * irbRate) / processRate : value;
    } catch {
      return value;
    }
  }

  /**
   * Agravo efetivo do processo: o negociado com o cliente, quando houver, e na
   * falta dele o parâmetro do ramo.
   *
   * O legado tinha um slot fixo "Importação Fresno" porque não sabia
   * representar exceção por cliente — era o agravo da FRESNOMAQ. Aqui a
   * exceção mora no cadastro do cliente e vale para qualquer um.
   */
  async resolvePayableDiscount(kind: QuoteKind, clientId?: string | null): Promise<number> {
    const client = clientId
      ? await this.prisma.company.findUnique({
          where: { id: clientId },
          select: { payableDiscountPercent: true },
        })
      : null;

    return this.settings.payableDiscountFor(kind, client?.payableDiscountPercent ?? null);
  }

  // -------------------------------------------------------------------------
  // Perfil de cotação do cliente (client-defaults.ts)
  // -------------------------------------------------------------------------

  /**
   * Perfil do cliente para o ramo — o que preencher ao escolher o cliente numa
   * cotação nova. Apólice inativa ou vencida sai do perfil (com a seguradora e as
   * taxas, que vêm dela) para o operador escolher outra.
   */
  async getClientDefaults(clientId: string, kind: QuoteKind): Promise<ClientQuoteDefaults | null> {
    const client = await this.prisma.company.findUnique({
      where: { id: clientId },
      select: { quoteDefaults: true },
    });
    const defaults = readClientDefaults(client?.quoteDefaults, kind);
    if (!defaults?.policyId) return defaults;

    const policy = await this.prisma.policy.findUnique({
      where: { id: String(defaults.policyId) },
      select: { active: true, validTo: true, kind: true },
    });
    const usable =
      policy?.active && policy.kind === kind && (!policy.validTo || policy.validTo >= new Date());
    if (usable) return defaults;

    const {
      policyId: _p, insurerId: _i, clientBaseRate: _cb, insurerBaseRate: _ib, minimumPremium: _m,
      ...rest
    } = defaults;
    return rest;
  }

  /** Perfil + o nome do parceiro, que a tela precisa para mostrar o campo preenchido. */
  async getClientDefaultsView(clientId: string, kind: QuoteKind) {
    const defaults = await this.getClientDefaults(clientId, kind);
    const partner = defaults?.partnerId
      ? await this.prisma.company.findUnique({
          where: { id: String(defaults.partnerId) },
          select: { legalName: true, tradeName: true },
        })
      : null;
    return {
      defaults,
      labels: { partner: partner ? partner.tradeName ?? partner.legalName : null },
    };
  }

  /** A última cotação salva vira o perfil do cliente naquele ramo. */
  private async rememberClientDefaults(dto: SaveQuoteDto) {
    const client = await this.prisma.company.findUnique({
      where: { id: dto.clientId },
      select: { quoteDefaults: true },
    });
    const current =
      client?.quoteDefaults && typeof client.quoteDefaults === 'object'
        ? (client.quoteDefaults as Record<string, unknown>)
        : {};
    await this.prisma.company.update({
      where: { id: dto.clientId },
      data: {
        quoteDefaults: {
          ...current,
          [dto.kind]: pickClientDefaults(dto as unknown as Record<string, unknown>),
        } as Prisma.InputJsonValue,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Persistência
  // -------------------------------------------------------------------------

  async create(dto: SaveQuoteDto, user: AuthenticatedUser, ctx: RequestContext) {
    await this.assertClient(dto.clientId);
    const input = await this.buildCalculationInput(dto);
    const result = calculateQuote(input);

    const quote = await this.prisma.quote.create({
      data: {
        ...this.payload(dto),
        status: QuoteStatus.QUOTE,
        position: QuotePosition.OPEN_PROPOSAL,
        insuredAmount: result.insuredAmount,
        premiumClient: result.premiumClient,
        premiumInsurer: result.premiumInsurer,
        premiumCharged: result.premiumCharged,
        payableDiscountPercent: input.payableDiscountPercent ?? 0,
        payableDiscount: result.payableDiscount,
        insurerPayable: result.insurerPayable,
        exchangeRate: result.exchangeRate,
        insuredAmountBrl: result.insuredAmountBrl,
        premiumClientBrl: result.premiumClientBrl,
        premiumInsurerBrl: result.premiumInsurerBrl,
        calculatedAt: new Date(),
        createdById: user.id,
        updatedById: user.id,
        rateLines: { create: this.rateLinesData(result) },
      },
      include: detailInclude,
    });

    await this.audit.record({
      userId: user.id,
      action: 'quote_created',
      entity: 'Quote',
      entityId: quote.id,
      after: { number: quote.number, insuredAmount: result.insuredAmount },
      ...ctx,
    });

    await this.rememberClientDefaults(dto);
    return quote;
  }

  async update(id: string, dto: SaveQuoteDto, user: AuthenticatedUser, ctx: RequestContext) {
    const before = await this.findOne(id, user);

    // Uma cotação já convertida em averbação não volta a ser editada.
    if (before.status !== QuoteStatus.QUOTE) {
      throw new BadRequestException(
        'Esta cotação já virou averbação e não pode mais ser alterada.',
      );
    }
    if (before.position === QuotePosition.CANCELED) {
      throw new BadRequestException('Cotação cancelada não pode ser alterada.');
    }

    const input = await this.buildCalculationInput(dto);
    const result = calculateQuote(input);

    const after = await this.prisma.quote.update({
      where: { id },
      data: {
        ...this.payload(dto),
        insuredAmount: result.insuredAmount,
        premiumClient: result.premiumClient,
        premiumInsurer: result.premiumInsurer,
        premiumCharged: result.premiumCharged,
        payableDiscountPercent: input.payableDiscountPercent ?? 0,
        payableDiscount: result.payableDiscount,
        insurerPayable: result.insurerPayable,
        exchangeRate: result.exchangeRate,
        insuredAmountBrl: result.insuredAmountBrl,
        premiumClientBrl: result.premiumClientBrl,
        premiumInsurerBrl: result.premiumInsurerBrl,
        calculatedAt: new Date(),
        updatedById: user.id,
        rateLines: { deleteMany: {}, create: this.rateLinesData(result) },
      },
      include: detailInclude,
    });

    await this.audit.record({
      userId: user.id,
      action: 'quote_updated',
      entity: 'Quote',
      entityId: id,
      before: {
        insuredAmount: before.insuredAmount,
        premiumClient: before.premiumClient,
        premiumInsurer: before.premiumInsurer,
      },
      after: {
        insuredAmount: result.insuredAmount,
        premiumClient: result.premiumClient,
        premiumInsurer: result.premiumInsurer,
      },
      ...ctx,
    });

    await this.rememberClientDefaults(dto);
    return after;
  }

  /** Aprova ou reprova a cotação — o legado tinha `aprovaTransacao`/`reprovarTransacao`. */
  async decide(
    id: string,
    approved: boolean,
    reason: string | undefined,
    user: AuthenticatedUser,
    ctx: RequestContext,
  ) {
    const quote = await this.findOne(id, user);

    if (quote.status !== QuoteStatus.QUOTE) {
      throw new BadRequestException('Só cotações em aberto podem ser aprovadas ou reprovadas.');
    }
    if (quote.position !== QuotePosition.OPEN_PROPOSAL) {
      throw new BadRequestException(
        `Esta cotação já está como "${quote.position}" e não aguarda decisão.`,
      );
    }
    if (approved && Number(quote.insuredAmount) <= 0) {
      throw new BadRequestException(
        'Não é possível aprovar uma cotação sem importância segurada. Informe os valores e recalcule.',
      );
    }

    const updated = await this.prisma.quote.update({
      where: { id },
      data: {
        position: approved ? QuotePosition.APPROVED : QuotePosition.REJECTED,
        internalNotes: reason
          ? `${quote.internalNotes ? `${quote.internalNotes}\n` : ''}${
              approved ? 'Aprovada' : 'Reprovada'
            }: ${reason}`
          : quote.internalNotes,
        updatedById: user.id,
      },
      include: detailInclude,
    });

    await this.audit.record({
      userId: user.id,
      action: approved ? 'quote_approved' : 'quote_rejected',
      entity: 'Quote',
      entityId: id,
      before: { position: quote.position },
      after: { position: updated.position, reason },
      ...ctx,
    });

    return updated;
  }

  async cancel(id: string, reason: string, user: AuthenticatedUser, ctx: RequestContext) {
    const quote = await this.findOne(id, user);

    if (quote.status !== QuoteStatus.QUOTE) {
      throw new BadRequestException(
        'Cotações que já viraram averbação não podem ser canceladas por aqui.',
      );
    }

    const updated = await this.prisma.quote.update({
      where: { id },
      data: { position: QuotePosition.CANCELED, updatedById: user.id },
      include: detailInclude,
    });

    await this.audit.record({
      userId: user.id,
      action: 'quote_canceled',
      entity: 'Quote',
      entityId: id,
      after: { reason },
      ...ctx,
    });

    return updated;
  }

  // -------------------------------------------------------------------------

  private rateLinesData(result: ReturnType<typeof calculateQuote>) {
    return result.lines.map((line) => ({
      item: line.item as RateLineItem,
      amount: line.amount,
      baseRateClient: line.client.base,
      extraRateClient: line.client.extra,
      warRateClient: line.client.war,
      premiumClient: line.client.premium,
      baseRateInsurer: line.insurer.base,
      extraRateInsurer: line.insurer.extra,
      warRateInsurer: line.insurer.war,
      premiumInsurer: line.insurer.premium,
    }));
  }

  private payload(dto: SaveQuoteDto): any {
    return {
      kind: dto.kind,
      issueDate: dto.issueDate ? new Date(dto.issueDate) : undefined,
      pendingLimitDate: dto.pendingLimitDate ? new Date(dto.pendingLimitDate) : null,
      policyId: dto.policyId ?? null,
      insurerId: dto.insurerId ?? null,
      clientId: dto.clientId,
      partnerId: dto.partnerId ?? null,
      singleProvisional: dto.singleProvisional ?? false,
      contactName: dto.contactName ?? null,
      contactPhone: dto.contactPhone ?? null,
      contactEmail: dto.contactEmail ?? null,

      modal: dto.modal,
      originCountryId: dto.originCountryId ?? null,
      originStateName: dto.originStateName ?? null,
      originCityName: dto.originCityName ?? null,
      originPortId: dto.originPortId ?? null,
      departureForecast: dto.departureForecast ? new Date(dto.departureForecast) : null,

      destinationCountryId: dto.destinationCountryId ?? null,
      destinationStateName: dto.destinationStateName ?? null,
      destinationCityName: dto.destinationCityName ?? null,
      destinationPortId: dto.destinationPortId ?? null,

      commodityDescription: dto.commodityDescription ?? null,
      notes: dto.notes ?? null,
      internalNotes: dto.internalNotes ?? null,
      cargoCondition: dto.cargoCondition ?? 'NEW',
      ncm: dto.ncm ?? null,
      brand: dto.brand ?? null,
      weightKg: dto.weightKg ?? 0,
      invoiceNumber: dto.invoiceNumber ?? null,
      commodityTypeId: dto.commodityTypeId ?? null,
      coverageId: dto.coverageId ?? null,
      packagingId: dto.packagingId ?? null,

      incoterm: dto.incoterm ?? 'CFR',
      currencyId: dto.currencyId,
      overPercent: dto.overPercent ?? 0,
      reference: dto.reference ?? null,
      billingVia: dto.billingVia ?? 'BROKER',
      budgetMode: dto.budgetMode ?? 'RATES',
      declaredValue: dto.declaredValue ?? 'DECLARED',

      clientDiscount: dto.clientDiscount ?? 0,
      insurerDiscount: dto.insurerDiscount ?? 0,
      expensePercent: dto.expensePercent ?? 0,
      profitPercent: dto.profitPercent ?? 0,

      standardDiscount: dto.standardDiscount ?? 0,
      letterAdditionalPercent: dto.letterAdditionalPercent ?? 0,
      vesselAdditionalPercent: dto.vesselAdditionalPercent ?? 0,
      irbValue: dto.irbValue ?? 0,
      irbCurrencyId: dto.irbCurrencyId ?? null,
      taxRateClient: dto.taxRateClient ?? null,
      taxRateInsurer: dto.taxRateInsurer ?? null,

      salespersonId: dto.salespersonId ?? null,
      partnerPercent: dto.partnerPercent ?? 0,
      brokerPercent: dto.brokerPercent ?? 0,
      salespersonPercent: dto.salespersonPercent ?? 0,

      warStrike: dto.warStrike ?? false,
      machineryStoppage: dto.machineryStoppage ?? false,
      expensesCovered: dto.expensesCovered ?? false,
      expectedProfitCovered: dto.expectedProfitCovered ?? false,
      minimumPremiumApplied: dto.minimumPremiumApplied ?? false,
      transshipment: dto.transshipment ?? false,
      creditLetter: dto.creditLetter ?? false,

      taxImportDuty: dto.taxImportDuty ?? false,
      taxIpi: dto.taxIpi ?? false,
      taxIcms: dto.taxIcms ?? false,
      taxPis: dto.taxPis ?? false,
      taxCofins: dto.taxCofins ?? false,
    };
  }

  private async assertClient(clientId: string) {
    const client = await this.prisma.company.findUnique({
      where: { id: clientId },
      include: { roles: true },
    });
    if (!client) throw new BadRequestException('Cliente não encontrado.');
    if (!client.roles.some((r) => r.role === 'CLIENT')) {
      throw new BadRequestException(
        `"${client.legalName}" não tem o papel de cliente. Ajuste o cadastro da empresa.`,
      );
    }
    if (!client.active) {
      throw new BadRequestException(`"${client.legalName}" está inativa.`);
    }
  }

  // -------------------------------------------------------------------------
  // Referências externas
  // -------------------------------------------------------------------------

  /**
   * "Todos usam referências diferentes, às vezes pro mesmo processo."
   * Cada sistema (Pinho, SIGRA, cliente, parceiro) tem a sua.
   */
  async addReference(
    quoteId: string,
    dto: { source: string; label?: string; value: string },
    user: AuthenticatedUser,
    ctx: RequestContext,
  ) {
    await this.findOne(quoteId, user);

    const existing = await this.prisma.externalReference.findFirst({
      where: { quoteId, source: dto.source, value: dto.value },
    });
    if (existing) {
      throw new BadRequestException('Esta referência já está cadastrada no processo.');
    }

    const created = await this.prisma.externalReference.create({
      data: { quoteId, source: dto.source, label: dto.label ?? null, value: dto.value },
    });

    await this.audit.record({
      userId: user.id,
      action: 'quote_reference_added',
      entity: 'Quote',
      entityId: quoteId,
      after: { source: dto.source, value: dto.value },
      ...ctx,
    });

    return created;
  }

  async removeReference(
    quoteId: string,
    referenceId: string,
    user: AuthenticatedUser,
    ctx: RequestContext,
  ) {
    await this.findOne(quoteId, user);

    const reference = await this.prisma.externalReference.findFirst({
      where: { id: referenceId, quoteId },
    });
    if (!reference) throw new NotFoundException('Referência não encontrada.');

    await this.prisma.externalReference.delete({ where: { id: referenceId } });
    await this.audit.record({
      userId: user.id,
      action: 'quote_reference_removed',
      entity: 'Quote',
      entityId: quoteId,
      before: { source: reference.source, value: reference.value },
      ...ctx,
    });

    return { ok: true };
  }

  /**
   * Busca um processo do SIGRA e traduz em sugestões de preenchimento do
   * formulário de nova cotação — botão "Puxar do SIGRA". Importação vem de
   * `imp_processo`; exportação, do agenciamento (`age_processo`). Não cria nem
   * altera nada; a referência só é gravada quando a cotação é salva.
   */
  async getSigraDraft(sigraId: number): Promise<QuoteSigraDraft> {
    this.assertSigraConfigured();
    const kind = await this.sigra.getKind(sigraId);
    if (!kind) throw new NotFoundException(`Processo ${sigraId} não encontrado no SIGRA.`);

    let draft: QuoteSigraDraft;
    if (kind === 'IMPORT') {
      const data = await this.sigra.getFullProcess(sigraId);
      if (!data.summary) throw new NotFoundException(`Processo ${sigraId} não encontrado no SIGRA.`);
      draft = mapSigraToQuoteDraft(data);
    } else if (kind === 'AGENCY') {
      const agency = await this.sigra.getAgencyProcess(sigraId);
      if (!agency) throw new NotFoundException(`Processo ${sigraId} não encontrado no SIGRA.`);
      draft = mapSigraAgencyToQuoteDraft(agency);
    } else {
      throw new BadRequestException(
        kind === 'EXPORT_CUSTOMS'
          ? `O processo ${sigraId} é de despacho de exportação no SIGRA. Os processos com seguro ficam no agenciamento — confira o número.`
          : `O processo ${sigraId} não é de importação nem de agenciamento no SIGRA.`,
      );
    }

    const [clientId, currencyId, origin, destinationCountryId, destinationPortId] = await Promise.all([
      this.resolveSigraClient(draft.keys.clientDocument),
      this.resolveCurrencyByCode(draft.keys.currencyCode),
      draft.keys.originIata
        ? this.resolveOriginFromIata(draft.keys.originIata, draft.keys.originPortName, draft.keys.originCountryName)
        : this.resolveOriginFromLocode(
            draft.keys.originLocode, draft.keys.originPortName, draft.suggestion.modal ?? 'SEA',
          ),
      draft.keys.destinationCountryIso2
        ? this.resolveCountryByIso2(draft.keys.destinationCountryIso2)
        : this.resolveCountryByName(draft.keys.destinationCountryName),
      this.resolveBrazilianPort(draft.keys.destinationPortHints, draft.suggestion.modal),
    ]);

    const profile = clientId ? await this.getClientDefaults(clientId, draft.kind) : null;
    const originCountryId = draft.keys.originCountryIso2
      ? await this.resolveCountryByIso2(draft.keys.originCountryIso2)
      : origin.originCountryId ?? (await this.resolveCountryByName(draft.keys.originCountryName));

    // Importação: destino é a cidade do cliente — a do perfil (último processo) ou,
    // sem perfil, a do cadastro (no legado elas coincidem em 30 de 37 clientes).
    let destinationCityName = draft.suggestion.destinationCityName;
    let destinationStateName = draft.suggestion.destinationStateName;
    if (clientId && draft.kind === 'IMPORT') {
      const company = await this.prisma.company.findUnique({
        where: { id: clientId },
        select: { cityName: true, stateName: true },
      });
      destinationCityName =
        (profile?.destinationCityName as string | undefined) ?? company?.cityName ?? null;
      destinationStateName =
        (profile?.destinationStateName as string | undefined) ?? company?.stateName ?? null;
    }

    // Moeda do perfil cobre a exportação, que não tem moeda no SIGRA.
    if (profile?.currencyId && !currencyId) {
      draft.missing = draft.missing.filter((m) => m !== 'Moeda');
    }

    // Impostos só entram quando o cliente segura impostos — e só os que ele segura.
    let taxes: number | null = null;
    if (clientId && draft.kind === 'IMPORT' && draft.info.taxes) {
      if (profile) {
        taxes = taxesInCurrency(
          draft.info.taxes,
          {
            ii: profile.taxImportDuty === true,
            ipi: profile.taxIpi === true,
            pis: profile.taxPis === true,
            cofins: profile.taxCofins === true,
            icms: profile.taxIcms === true,
          },
          draft.info.processRate,
        );
      }
    }

    if (draft.keys.clientDocument && !clientId) {
      draft.missing = [
        `Cliente (${draft.info.clientName ?? draft.keys.clientDocument} não está no cadastro)`,
        ...draft.missing.filter((m) => m !== 'Cliente'),
      ];
    }

    return {
      ...draft,
      suggestion: {
        ...draft.suggestion,
        clientId,
        currencyId,
        ...origin,
        originCountryId,
        destinationCountryId,
        destinationPortId,
        destinationCityName,
        destinationStateName,
        taxes,
      },
      info: { ...draft.info, taxesFromProfile: taxes !== null },
    };
  }

  private assertSigraConfigured() {
    if (!this.sigra.isConfigured()) {
      throw new ServiceUnavailableException('A integração com o SIGRA não está configurada neste ambiente.');
    }
  }

  /**
   * Cliente do SIGRA (`processo.id_parceiro`) → nosso cadastro, pelo CNPJ.
   * Tenta o CNPJ completo; na falta, a raiz (8 dígitos) quando só um cliente a
   * tiver — matriz e filial costumam estar cadastradas separadas.
   */
  private async resolveSigraClient(document: string | null): Promise<string | null> {
    if (!document) return null;
    const isClient = { roles: { some: { role: 'CLIENT' as const } } };

    const exact = await this.prisma.company.findFirst({
      where: { document, active: true, ...isClient },
      select: { id: true },
    });
    if (exact) return exact.id;
    if (document.length !== 14) return null;

    const sameRoot = await this.prisma.company.findMany({
      where: { document: { startsWith: document.slice(0, 8) }, active: true, ...isClient },
      select: { id: true },
      take: 2,
    });
    return sameRoot.length === 1 ? sameRoot[0].id : null;
  }

  /**
   * Porto/aeroporto de destino na importação: casa o nome da URF de chegada (ou do
   * recinto) com os portos brasileiros do cadastro. Sem correspondência, fica vazio —
   * diferente da origem, não cadastra: nome de URF não é nome de porto.
   */
  private async resolveBrazilianPort(hints: string[], modal: Modal | null): Promise<string | null> {
    if (hints.length === 0) return null;
    const ports = await this.prisma.port.findMany({
      where: { active: true, country: { iso2: 'BR' }, ...(modal ? { modal } : {}) },
      select: { id: true, name: true },
    });
    return matchPortByName(hints, ports)?.id ?? null;
  }

  private async resolveCurrencyByCode(code: string | null): Promise<string | null> {
    if (!code) return null;
    const currency = await this.prisma.currency.findUnique({ where: { code }, select: { id: true } });
    return currency?.id ?? null;
  }

  /** Por nome, sem diferenciar acento nem caixa ("Malasia" = "Malásia", "QUÊNIA" = "Quênia"). */
  private async resolveCountryByName(name: string | null): Promise<string | null> {
    if (!name?.trim()) return null;
    const wanted = foldText(name);
    const countries = await this.prisma.country.findMany({
      where: { active: true },
      select: { id: true, name: true },
    });
    const exact = countries.find((c) => foldText(c.name) === wanted);
    if (exact) return exact.id;
    // Catálogo do SIGRA com complemento ("CHINA, REPUBLICA POPULAR"): o nome do cadastro
    // como início, em palavra inteira — o mais longo vence ("COREIA DO SUL" antes de "COREIA").
    const prefix = countries
      .filter((c) => new RegExp(`^${escapeRegExp(foldText(c.name))}(\\W|$)`).test(wanted))
      .sort((a, b) => b.name.length - a.name.length)[0];
    return prefix?.id ?? null;
  }

  /**
   * Aeroporto de embarque pelo código IATA. Fora do cadastro, cadastra com o nome do
   * SIGRA (ou o próprio código), desde que o país seja conhecido — como no marítimo.
   */
  private async resolveOriginFromIata(iata: string, airportName: string | null, countryName: string | null) {
    const countryId = await this.resolveCountryByName(countryName);
    let port = await this.prisma.port.findFirst({ where: { code: iata, modal: 'AIR' } });
    if (!port && countryId) {
      port = await this.prisma.port.create({
        data: { code: iata, name: titleCase(airportName ?? iata), modal: 'AIR', countryId },
      });
    }
    return { originCountryId: port?.countryId ?? countryId, originPortId: port?.id ?? null };
  }


  /**
   * `local_embarque` do SIGRA vem como `"<UN/LOCODE> - <nome>"` (ex.:
   * `"CNTAO - TSINGTAO"`). O prefixo é o próprio código UN/LOCODE — casa com o
   * nosso catálogo de portos/países quando existir; senão fica `null` (o
   * operador escolhe manualmente, o catálogo tem só os portos mais usados).
   */
  private async resolveOriginFromLocode(
    locode: string | null,
    portName: string | null = null,
    modal: Modal = 'SEA',
  ) {
    if (!locode) return { originCountryId: null, originPortId: null };

    const [country, existing] = await Promise.all([
      this.prisma.country.findFirst({ where: { iso2: locode.slice(0, 2) } }),
      this.prisma.port.findFirst({ where: { code: locode } }),
    ]);

    // Porto fora do catálogo (que nasceu com só 44): cadastra pelo próprio UN/LOCODE,
    // em vez de deixar o operador escolher "Outro" como no legado.
    let port = existing;
    if (!port && country && portName) {
      port = await this.prisma.port.create({
        data: { code: locode, name: titleCase(portName), modal, countryId: country.id },
      });
    }

    return { originCountryId: country?.id ?? null, originPortId: port?.id ?? null };
  }

  private async resolveCountryByIso2(iso2: string): Promise<string | null> {
    const country = await this.prisma.country.findFirst({ where: { iso2 }, select: { id: true } });
    return country?.id ?? null;
  }

  /** Id do processo SIGRA da cotação — ver `resolveSigraId`. */
  private async sigraIdFor(quote: { id: string; reference: string | null }) {
    const links = await this.prisma.externalReference.findMany({
      where: { quoteId: quote.id, source: 'SIGRA' },
    });
    return resolveSigraId(quote.reference, links);
  }

  /** Cotação para a tela, com o número do processo SIGRA a que ela aponta (ou `null`). */
  async findOneForView(id: string, user: AuthenticatedUser) {
    const quote = await this.findOne(id, user);
    return { ...quote, sigraId: resolveSigraId(quote.reference, quote.externalReferences)?.sigraId ?? null };
  }

  /** Dados brutos do processo de importação no SIGRA vinculado à cotação (`null` sem vínculo). */
  async getSigraData(quoteId: string, user: AuthenticatedUser) {
    const quote = await this.findOne(quoteId, user);
    const found = await this.sigraIdFor(quote);
    if (!found) return null;
    this.assertSigraConfigured();
    return this.sigra.getFullProcess(found.sigraId);
  }

  /**
   * Resumo do processo SIGRA vinculado à cotação, para o cartão "Processo no
   * SIGRA" e para a sugestão de data de chegada na definitiva. Nunca lança por
   * ausência de vínculo ou de integração — devolve o estado para a tela.
   */
  async getSigraOverview(quoteId: string, user: AuthenticatedUser) {
    const quote = await this.findOne(quoteId, user);
    const found = await this.sigraIdFor(quote);
    if (!found) return { status: 'unlinked' as const };
    if (!this.sigra.isConfigured()) return { status: 'unavailable' as const, sigraId: found.sigraId };

    const kind = await this.sigra.getKind(found.sigraId);
    if (!kind) return { status: 'not_found' as const, sigraId: found.sigraId, linkedBy: found.linkedBy };

    const documents = await this.sigra.getDocuments(found.sigraId);
    const base = { status: 'ok' as const, sigraId: found.sigraId, linkedBy: found.linkedBy, kind, documents };

    if (kind === 'IMPORT') {
      const summary = await this.sigra.getSummary(found.sigraId);
      return {
        ...base,
        code: summary?.codigo ?? null,
        clientName: summary?.clientName ?? null,
        arrivalDate: summary?.arrivalDate ?? null,
        arrivalSource: 'Chegada ao Brasil (CCT)',
        departureDate: summary?.dtEmbarque ? new Date(summary.dtEmbarque).toISOString().slice(0, 10) : null,
        documentNumber: summary?.docCarga ?? null,
        vessel: null,
      };
    }
    if (kind === 'AGENCY') {
      const agency = await this.sigra.getAgencyProcess(found.sigraId);
      const draft = agency ? mapSigraAgencyToQuoteDraft(agency) : null;
      return {
        ...base,
        code: agency?.codigo ?? null,
        clientName: agency?.clientName ?? null,
        arrivalDate: agency?.arrivalDate ?? null,
        arrivalSource: 'Chegada ao destino (agenciamento)',
        departureDate: agency?.departureDate ?? null,
        documentNumber: agency?.documentNumber ?? null,
        vessel: draft?.info.vessel ?? null,
      };
    }
    return { ...base, code: null, clientName: null, arrivalDate: null, arrivalSource: null, departureDate: null, documentNumber: null, vessel: null };
  }

  /** Busca um processo por qualquer uma das referências cadastradas. */
  async findByReference(value: string, user: AuthenticatedUser) {
    const references = await this.prisma.externalReference.findMany({
      where: { value: { contains: value, mode: 'insensitive' }, quote: this.scopeFor(user) },
      include: {
        quote: {
          select: {
            id: true,
            number: true,
            kind: true,
            status: true,
            client: { select: { legalName: true, tradeName: true } },
          },
        },
      },
      take: 20,
    });

    return references;
  }

  /** Totais para o painel de acompanhamento. */
  async summary(user: AuthenticatedUser) {
    const where = this.scopeFor(user);

    const [open, approved, pendingLimit] = await Promise.all([
      this.prisma.quote.count({
        where: { ...where, status: QuoteStatus.QUOTE, position: QuotePosition.OPEN_PROPOSAL },
      }),
      this.prisma.quote.count({
        where: { ...where, status: QuoteStatus.QUOTE, position: QuotePosition.APPROVED },
      }),
      this.prisma.quote.count({
        where: {
          ...where,
          status: QuoteStatus.QUOTE,
          position: { in: [QuotePosition.OPEN_PROPOSAL, QuotePosition.APPROVED] },
          pendingLimitDate: { lt: new Date() },
        },
      }),
    ]);

    // Operação do mês corrente (pela emissão): o que entrou neste mês, por tipo e situação.
    const now = new Date();
    const monthWhere: Prisma.QuoteWhereInput = {
      ...where,
      issueDate: {
        gte: new Date(now.getFullYear(), now.getMonth(), 1),
        lt: new Date(now.getFullYear(), now.getMonth() + 1, 1),
      },
    };
    const [byKind, byStatus, clients, allByKind, allByStatus] = await Promise.all([
      this.prisma.quote.groupBy({ by: ['kind'], where: monthWhere, _count: { _all: true } }),
      this.prisma.quote.groupBy({ by: ['status'], where: monthWhere, _count: { _all: true } }),
      this.prisma.quote.groupBy({ by: ['clientId'], where: monthWhere }),
      // Totais gerais — contadores dos filtros rápidos da lista.
      this.prisma.quote.groupBy({ by: ['kind'], where, _count: { _all: true } }),
      this.prisma.quote.groupBy({ by: ['status'], where, _count: { _all: true } }),
    ]);
    const countOf = <K extends string>(rows: Array<Record<string, unknown> & { _count: { _all: number } }>, field: string, key: K) =>
      rows.find((r) => r[field] === key)?._count._all ?? 0;

    return {
      open,
      approved,
      overduePendingLimit: pendingLimit,
      month: {
        import: countOf(byKind, 'kind', QuoteKind.IMPORT),
        export: countOf(byKind, 'kind', QuoteKind.EXPORT),
        provisional: countOf(byStatus, 'status', QuoteStatus.PROVISIONAL),
        final: countOf(byStatus, 'status', QuoteStatus.FINAL),
        clients: clients.length,
        total: byKind.reduce((sum, r) => sum + r._count._all, 0),
      },
      totals: {
        quote: countOf(allByStatus, 'status', QuoteStatus.QUOTE),
        import: countOf(allByKind, 'kind', QuoteKind.IMPORT),
        export: countOf(allByKind, 'kind', QuoteKind.EXPORT),
        provisional: countOf(allByStatus, 'status', QuoteStatus.PROVISIONAL),
        final: countOf(allByStatus, 'status', QuoteStatus.FINAL),
      },
    };
  }
}

/** `"NANSHA"` → `"Nansha"`, `"HONG KONG"` → `"Hong Kong"`. */
function titleCase(text: string) {
  return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

function foldText(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
