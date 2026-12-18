import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EndorsementType, Prisma, RateLineItem } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../../auth/decorators/current-user.decorator';
import { money } from '../../common/money';
import { ReportsService } from '../reports.service';
import type { ReportFiltersDto } from '../dto/reports.dto';
import { sheetFile } from './sheet-export';
import type {
  SheetCatalogItem,
  SheetColumn,
  SheetFormat,
  SheetResult,
  SheetRow,
} from './sheet.types';

export const SHEET_SLUGS = ['definitives', 'provisionals', 'production'] as const;
export type SheetSlug = (typeof SHEET_SLUGS)[number];

export const SHEET_CATALOG: Array<SheetCatalogItem & { slug: SheetSlug }> = [
  {
    slug: 'definitives',
    title: 'Relação de embarques',
    group: 'operational',
    description: 'Definitivas do período, com FOB, frete, despesas, lucros, impostos e prêmio.',
  },
  {
    slug: 'provisionals',
    title: 'Provisórias',
    group: 'operational',
    description: 'Provisórias do período, no mesmo layout da relação de embarques.',
  },
  {
    slug: 'production',
    title: 'Produção',
    group: 'operational',
    description: 'Prêmio do cliente × a pagar à seguradora, com diferença e rentabilidade.',
  },
];

const MODAL_LABEL: Record<string, string> = {
  AIR: 'Aéreo',
  SEA: 'Marítimo',
  ROAD: 'Terrestre',
  RAIL: 'Ferroviário',
};

const br = (iso: string) => iso.split('-').reverse().join('/');
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const name = (c?: { legalName: string; tradeName: string | null } | null) =>
  c ? c.tradeName || c.legalName : null;

// ---------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------

/** Colunas da relação de embarques/provisórias, na ordem do arquivo do legado. */
function embarkationColumns(firstKey: string, firstLabel: string): SheetColumn[] {
  return [
    { key: firstKey, label: firstLabel, type: 'text', width: 14 },
    { key: 'insured', label: 'Segurado', type: 'text', width: 38 },
    { key: 'modal', label: 'Modal', type: 'text', width: 12 },
    { key: 'vessel', label: 'Veículo Transporte', type: 'text', width: 24 },
    { key: 'originCountry', label: 'País Origem', type: 'text', width: 16 },
    { key: 'originPlace', label: 'Complemento Origem', type: 'text', width: 20 },
    { key: 'destinationCountry', label: 'País Destino', type: 'text', width: 16 },
    { key: 'destinationPlace', label: 'Complemento Destino', type: 'text', width: 22 },
    { key: 'departure', label: 'Data saída', type: 'date', width: 12 },
    { key: 'arrival', label: 'Data chegada', type: 'date', width: 12 },
    { key: 'currency', label: 'Moeda', type: 'text', width: 14 },
    { key: 'cost', label: 'Fob', type: 'money', width: 15 },
    { key: 'freight', label: 'Frete', type: 'money', width: 14 },
    { key: 'expenses', label: 'Despesas', type: 'money', width: 14 },
    { key: 'profit', label: 'Lucros', type: 'money', width: 14 },
    { key: 'taxes', label: 'Impostos', type: 'money', width: 14 },
    { key: 'premiumGross', label: 'Valor do prêmio Bruto', type: 'money', width: 18 },
    { key: 'premiumNet', label: 'Valor do prêmio Líquido', type: 'money', width: 18 },
  ];
}

/** Colunas da Planilha de Produção, na ordem do relatório do legado. */
const PRODUCTION_COLUMNS: SheetColumn[] = [
  { key: 'process', label: 'Processo', type: 'integer', width: 10 },
  { key: 'partner', label: 'Parceiro', type: 'text', width: 28 },
  { key: 'endorsement', label: 'Definitiva', type: 'text', width: 14 },
  { key: 'reference', label: 'Referência', type: 'text', width: 22 },
  { key: 'rme', label: 'RME', type: 'text', width: 10 },
  { key: 'client', label: 'Cliente', type: 'text', width: 34 },
  { key: 'insurerRate', label: 'Tx. Câmbio Seguradora', type: 'rate', width: 14 },
  { key: 'receiptRate', label: 'Tx.Rec.', type: 'rate', width: 10 },
  { key: 'premiumClientUsd', label: 'Prêmio.Cli USD', type: 'money', width: 14, total: true },
  { key: 'premiumClientBrl', label: 'Prêmio.Cli R$', type: 'money', width: 14, total: true },
  { key: 'premiumInsurerUsd', label: 'A Pagar Seguradora USD', type: 'money', width: 16, total: true },
  { key: 'payableUsd', label: 'A Pagar Seguradora AGRAVO USD', type: 'money', width: 18, total: true },
  { key: 'payableBrl', label: 'A Pagar R$', type: 'money', width: 14, total: true },
  { key: 'diffUsd', label: 'Dif USD', type: 'money', width: 12, total: true },
  { key: 'diffBrl', label: 'Dif R$', type: 'money', width: 12, total: true },
  { key: 'profitability', label: '% de Rentabilidade', type: 'percent', width: 14 },
];

// ---------------------------------------------------------------------------

const quoteInclude = {
  rateLines: true,
  client: { select: { legalName: true, tradeName: true } },
  insurer: { select: { id: true, legalName: true, tradeName: true } },
  policy: { select: { number: true, description: true } },
  originCountry: { select: { name: true } },
  originPort: { select: { name: true } },
  destinationCountry: { select: { name: true } },
  destinationPort: { select: { name: true } },
} satisfies Prisma.QuoteInclude;

@Injectable()
export class ReportSheetsService {
  constructor(
    private prisma: PrismaService,
    private reports: ReportsService,
  ) {}

  catalog() {
    return SHEET_CATALOG;
  }

  async build(slug: string, filters: ReportFiltersDto, user: AuthenticatedUser): Promise<SheetResult> {
    switch (slug) {
      case 'definitives':
        return this.embarkations(EndorsementType.FINAL, filters, user);
      case 'provisionals':
        return this.embarkations(EndorsementType.PROVISIONAL, filters, user);
      case 'production':
        return this.production(filters, user);
      default:
        throw new NotFoundException('Relatório não encontrado.');
    }
  }

  async file(slug: string, filters: ReportFiltersDto, user: AuthenticatedUser, format: SheetFormat) {
    return sheetFile(await this.build(slug, filters, user), format);
  }

  // =========================================================================
  // Relação de embarques (definitivas) e provisórias
  // =========================================================================

  private async embarkations(
    type: EndorsementType,
    filters: ReportFiltersDto,
    user: AuthenticatedUser,
  ): Promise<SheetResult> {
    const isFinal = type === EndorsementType.FINAL;
    const { from, to } = this.reports.period(filters);
    if (from > to) throw new BadRequestException('Data inicial após a final.');

    const quote: Prisma.QuoteWhereInput = {
      ...(user.clientId ? { clientId: user.clientId } : user.partnerId ? { partnerId: user.partnerId } : {}),
      ...(filters.kind && filters.kind !== 'EXTENDED' ? { kind: filters.kind } : {}),
      ...(filters.clientId ? { clientId: filters.clientId } : {}),
      ...(filters.partnerId ? { partnerId: filters.partnerId } : {}),
      ...(filters.insurerId ? { insurerId: filters.insurerId } : {}),
      ...(filters.policyId ? { policyId: filters.policyId } : {}),
    };

    const endorsements = await this.prisma.endorsement.findMany({
      where: {
        type,
        position: { not: 'CANCELED' },
        issuedAt: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T23:59:59Z`) },
        quote,
      },
      include: {
        currency: { select: { name: true } },
        vessel: { select: { name: true } },
        quote: { include: quoteInclude },
      },
      orderBy: [{ issuedAt: 'desc' }, { sequence: 'desc' }],
    });

    const rows: SheetRow[] = endorsements.map((e) => {
      const q = e.quote;
      const line = (item: RateLineItem) =>
        Number(q.rateLines.find((l) => l.item === item)?.amount ?? 0);

      // Provisória única: cada definitiva averba só uma fatia da importância
      // segurada da cotação — as verbas entram na mesma proporção.
      const quoteInsured = Number(q.insuredAmount);
      const ratio = quoteInsured > 0 ? Number(e.insuredAmount) / quoteInsured : 1;
      const part = (value: number) => money(value * ratio);

      const premiumGross = Number(e.premiumInsurer);
      const insurerDiscount = Number(q.insurerDiscount);

      return {
        [isFinal ? 'endorsement' : 'process']: isFinal ? e.number : String(q.number),
        insured: name(q.client) ?? '',
        modal: MODAL_LABEL[q.modal] ?? q.modal,
        vessel: e.vessel?.name ?? '',
        originCountry: q.originCountry?.name ?? '',
        originPlace: q.originCityName || q.originPort?.name || q.originStateName || '',
        destinationCountry: q.destinationCountry?.name ?? '',
        destinationPlace: q.destinationCityName || q.destinationPort?.name || q.destinationStateName || '',
        departure: day(q.departureForecast),
        arrival: day(e.berthingDate),
        currency: e.currency.name,
        cost: part(line(RateLineItem.COST)),
        freight: part(line(RateLineItem.FREIGHT)),
        expenses: part(line(RateLineItem.EXPENSES)),
        profit: part(line(RateLineItem.EXPECTED_PROFIT)),
        taxes: part(line(RateLineItem.TAXES)),
        premiumGross,
        premiumNet: money(premiumGross * (1 - insurerDiscount / 100)),
        _link: `/quotes/${q.id}`,
      };
    });

    const info = await this.filterInfo(filters, from, to);

    return {
      slug: isFinal ? 'definitives' : 'provisionals',
      title: isFinal ? 'Relação de embarques' : 'Provisórias',
      info,
      columns: embarkationColumns(isFinal ? 'endorsement' : 'process', isFinal ? 'Definitiva' : 'Processo'),
      rows,
      // Moedas misturadas (USD, EUR, CNY…): somar não faria sentido — o legado também não soma.
      totals: null,
      totalsLabel: '',
      notices: [],
      fileName: `${isFinal ? 'relacao-embarques' : 'provisorias'}-${from}-a-${to}`,
      titleBlock: isFinal,
    };
  }

  /** Bloco de cabeçalho: Segurado, Seguradora, Apólice, Movimento. */
  private async filterInfo(filters: ReportFiltersDto, from: string, to: string): Promise<SheetResult['info']> {
    const [client, insurer, policy] = await Promise.all([
      filters.clientId
        ? this.prisma.company.findUnique({
            where: { id: filters.clientId },
            select: { legalName: true, tradeName: true },
          })
        : null,
      filters.insurerId
        ? this.prisma.company.findUnique({
            where: { id: filters.insurerId },
            select: { legalName: true, tradeName: true },
          })
        : null,
      filters.policyId
        ? this.prisma.policy.findUnique({ where: { id: filters.policyId }, select: { number: true } })
        : null,
    ]);
    return [
      ['Segurado', name(client) ?? 'Todos'],
      ['Seguradora', name(insurer) ?? 'Todas'],
      ['Apólice nr', policy?.number ?? ''],
      ['Movimento de', `${br(from)} À ${br(to)}`],
    ];
  }

  // =========================================================================
  // Produção, no layout do legado
  // =========================================================================

  private async production(filters: ReportFiltersDto, user: AuthenticatedUser): Promise<SheetResult> {
    const data = await this.reports.production(filters, user);

    // O legado lista da definitiva mais recente para a mais antiga.
    const rows: SheetRow[] = [...data.rows].reverse().map((r) => ({
      process: r.quoteNumber,
      partner: r.partnerName ?? 'Pinho',
      endorsement: r.endorsementNumber,
      reference: r.reference ?? '',
      rme: '',
      client: r.clientName,
      // Coluna existe no legado, mas vem zerada lá e o sistema novo não a grava.
      insurerRate: null,
      receiptRate: r.brlRate,
      premiumClientUsd: r.premiumClientUsd,
      premiumClientBrl: r.premiumClientBrl,
      premiumInsurerUsd: r.premiumInsurerUsd,
      payableUsd: r.payableUsd,
      payableBrl: r.payableBrl,
      diffUsd: r.diffUsd,
      diffBrl: r.diffBrl,
      profitability: r.profitability,
      _link: `/quotes/${r.quoteId}`,
    }));

    const t = data.totals;
    return {
      slug: 'production',
      title: 'Produção',
      info: [['Movimento de', `${br(data.from)} À ${br(data.to)}`]],
      columns: PRODUCTION_COLUMNS,
      rows,
      totals: {
        premiumClientUsd: t.premiumClientUsd,
        premiumClientBrl: t.premiumClientBrl,
        premiumInsurerUsd: t.premiumInsurerUsd,
        payableUsd: t.payableUsd,
        payableBrl: t.payableBrl,
        diffUsd: t.diffUsd,
        diffBrl: t.diffBrl,
      },
      totalsLabel: 'Totais',
      notices: data.missingRates
        ? [
            `${data.missingRates} definitiva(s) em moeda diferente do dólar sem câmbio do dia cadastrado — aparecem zeradas. Importe a PTAX do período em Cadastros → Câmbio.`,
          ]
        : [],
      fileName: `producao-${data.from}-a-${data.to}`,
      titleBlock: false,
    };
  }
}
