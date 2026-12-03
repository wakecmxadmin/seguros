/**
 * Amostras do SIGRA para a equipe conferir — monta ~30 cotações a partir de processos
 * reais do SIGRA, pelo mesmo caminho do botão "Puxar do SIGRA" (`getSigraDraft`, já com
 * o perfil do cliente), e compara cada uma com o numerário pago do **legado** do mesmo
 * processo (`prisma/data/mapeamento/num-pagos-*.json`, onde a referência traz o id SIGRA).
 *
 * Gera `amostras-sigra.xlsx` com uma linha por processo — Plataforma × Legado nos campos
 * que importam, diferença de I.S. e prêmio, e o que ficou vazio — para a operação dizer o
 * que falta, o que sobra e o que está certo.
 *
 * ⚠️ Só o usuário roda este script (nunca o Claude Code, ver CLAUDE.md § Trabalho no banco
 * do SIGRA): ele lê o SIGRA de produção. Grava no banco da plataforma só com `--apply`.
 *
 * Uso:
 *   npm run sigra:samples                      # simulação: só gera a planilha
 *   npm run sigra:samples -- --apply           # cria as cotações (status Cotação)
 *   npm run sigra:samples -- 1935396 1903943   # só estes processos
 *   npm run sigra:samples -- --remove          # apaga as amostras e as averbações delas
 *
 * Com `--apply`, cada amostra também recebe as averbações **reais** do legado (provisória e
 * definitiva com os números e valores do numerário), para a equipe ver o processo inteiro.
 *
 * As cotações criadas levam a referência SIGRA e a marca `SAMPLE_MARK` na observação
 * interna; processo que já tem cotação é pulado. O perfil do cliente é restaurado depois
 * de cada criação — a amostra não deve virar "a última cotação" dele.
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { Prisma, QuoteKind } from '@prisma/client';
import ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { QuotesService } from '../src/quotes/quotes.service';
import type { AuthenticatedUser } from '../src/auth/decorators/current-user.decorator';
import type { QuoteSigraDraft } from '../src/quotes/sigra-draft-mapper';

const SAMPLE_MARK = 'Amostra SIGRA para conferência';
const IMPORT_LIMIT = 23;
const OUTPUT = 'amostras-sigra.xlsx';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const REMOVE = args.includes('--remove');
const explicitIds = args.filter((a) => /^\d{7}$/.test(a)).map(Number);

type Legacy = Record<string, any>;
interface Sample {
  sigraId: number;
  kind: QuoteKind;
  legacy: Legacy | null;
}

const sigraIdOf = (ref: unknown) => String(ref ?? '').match(/\b(19\d{5})\b/)?.[1];
const when = (p: Legacy) => Date.parse(p.dtTransacao ?? '') || 0;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function loadLegacy(kind: QuoteKind): Legacy[] {
  const path = resolve(`prisma/data/mapeamento/num-pagos-${kind === 'IMPORT' ? 'imp' : 'exp'}.json`);
  if (!existsSync(path)) return [];
  return (JSON.parse(readFileSync(path, 'utf8')) as Legacy[])
    .filter((p) => sigraIdOf(p.nuReferencia))
    .sort((a, b) => when(b) - when(a));
}

/** Importação: o processo mais recente de cada cliente; exportação: todos os que têm id. */
function pickSamples(): Sample[] {
  const imports = loadLegacy('IMPORT');
  const exports = loadLegacy('EXPORT');
  const all = [...imports.map((p) => ({ p, kind: 'IMPORT' as QuoteKind })), ...exports.map((p) => ({ p, kind: 'EXPORT' as QuoteKind }))];

  if (explicitIds.length) {
    return explicitIds.map((id) => {
      const hit = all.find(({ p }) => sigraIdOf(p.nuReferencia) === String(id));
      return { sigraId: id, kind: hit?.kind ?? 'IMPORT', legacy: hit?.p ?? null };
    });
  }

  const seenClients = new Set<string>();
  const picked: Sample[] = [];
  for (const p of imports) {
    if (picked.length >= IMPORT_LIMIT) break;
    if (seenClients.has(String(p.cdCliente))) continue;
    seenClients.add(String(p.cdCliente));
    picked.push({ sigraId: Number(sigraIdOf(p.nuReferencia)), kind: 'IMPORT', legacy: p });
  }
  // Poucos clientes distintos: completa com os mais recentes ainda não escolhidos.
  for (const p of imports) {
    if (picked.length >= IMPORT_LIMIT) break;
    const id = Number(sigraIdOf(p.nuReferencia));
    if (!picked.some((s) => s.sigraId === id)) picked.push({ sigraId: id, kind: 'IMPORT', legacy: p });
  }
  const seenIds = new Set<number>();
  for (const p of exports) {
    const id = Number(sigraIdOf(p.nuReferencia));
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    picked.push({ sigraId: id, kind: 'EXPORT', legacy: p });
  }
  return picked;
}

/** Padrões da tela de Nova Cotação (frontend `emptyQuote`), em número. */
function screenDefaults(kind: QuoteKind) {
  return {
    kind,
    issueDate: new Date().toISOString().slice(0, 10),
    incoterm: 'CFR',
    billingVia: 'BROKER',
    budgetMode: 'RATES',
    declaredValue: 'DECLARED',
    cargoCondition: 'NEW',
    singleProvisional: false,
    overPercent: 0,
    clientDiscount: 0,
    insurerDiscount: 0,
    expensePercent: 10,
    profitPercent: 10,
    standardDiscount: 0,
    letterAdditionalPercent: 10,
    vesselAdditionalPercent: 0,
    irbValue: 0,
    partnerPercent: 30,
    brokerPercent: 0,
    salespersonPercent: 0,
    warStrike: kind === 'EXPORT',
    machineryStoppage: false,
    expensesCovered: false,
    expectedProfitCovered: false,
    minimumPremiumApplied: false,
    transshipment: false,
    creditLetter: false,
    taxImportDuty: false,
    taxIpi: false,
    taxIcms: false,
    taxPis: false,
    taxCofins: false,
    cost: 0,
    freight: 0,
    taxes: 0,
    cifValue: 0,
    weightKg: 0,
  };
}

/** Padrões da tela → perfil do cliente → o que o SIGRA trouxe (o SIGRA vence). */
function buildDto(draft: QuoteSigraDraft, profile: Record<string, unknown> | null, payable: number) {
  const s = draft.suggestion;
  const fromSigra: Record<string, unknown> = {
    modal: s.modal,
    incoterm: s.incoterm,
    weightKg: s.weightKg,
    ncm: s.ncm,
    invoiceNumber: s.invoiceNumber,
    commodityDescription: s.commodityDescription,
    cost: s.cost,
    freight: s.freight,
    taxes: s.taxes,
    reference: s.reference,
    clientId: s.clientId,
    currencyId: s.currencyId,
    originCountryId: s.originCountryId,
    originPortId: s.originPortId,
    originCityName: s.originCityName,
    destinationCountryId: s.destinationCountryId,
    destinationPortId: s.destinationPortId,
    destinationCityName: s.destinationCityName,
    destinationStateName: s.destinationStateName,
    departureForecast: s.departureForecast,
    cargoCondition: s.cargoCondition,
  };
  const dto: Record<string, unknown> = {
    ...screenDefaults(draft.kind),
    modal: 'SEA',
    payableDiscountPercent: payable,
    ...(profile ?? {}),
  };
  for (const [key, value] of Object.entries(fromSigra)) {
    if (value !== null && value !== undefined && value !== '') dto[key] = value;
  }
  dto.internalNotes = `${SAMPLE_MARK} — gerada em ${new Date().toLocaleDateString('pt-BR')} a partir do processo SIGRA ${draft.sigraId}.`;
  return dto;
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const quotes = app.get(QuotesService);
  const logger = new Logger('sigra-samples');

  try {
    if (REMOVE) {
      const samples = await prisma.quote.findMany({
        where: { internalNotes: { startsWith: SAMPLE_MARK } },
        select: { id: true },
      });
      const ids = samples.map((q) => q.id);
      let kept = 0;
      for (const quoteId of ids) {
        try {
          // Definitivas antes das provisórias (a definitiva aponta para a provisória).
          await prisma.$transaction([
            // Só as comissões ainda pendentes; paga ou com NF pedida bloqueia (fica).
            prisma.commission.deleteMany({ where: { endorsement: { quoteId }, status: 'PENDING', invoiceRequestedAt: null } }),
            prisma.endorsement.deleteMany({ where: { quoteId, type: 'FINAL' } }),
            prisma.endorsement.deleteMany({ where: { quoteId } }),
            prisma.quote.delete({ where: { id: quoteId } }),
          ]);
        } catch {
          kept++; // averbação já usada em lote, numerário ou comissão — fica
        }
      }
      console.log(`${ids.length - kept} amostra(s) apagada(s), com as averbações; ${kept} mantida(s) por terem uso no financeiro ou em lote.`);
      return;
    }

    // Autor das cotações: o primeiro usuário interno ativo (normalmente o administrador).
    const author = await prisma.user.findFirst({
      where: { type: 'INTERNAL', status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, email: true, name: true },
    });
    if (APPLY && !author) throw new Error('Nenhum usuário interno ativo para registrar como autor.');
    const user: AuthenticatedUser = {
      id: author?.id ?? '', email: author?.email ?? '', name: author?.name ?? '',
      type: 'INTERNAL', permissions: [], roles: [], clientId: null, partnerId: null,
    };

    const [countries, ports, currencies, policies, partners] = await Promise.all([
      prisma.country.findMany({ select: { id: true, name: true } }),
      prisma.port.findMany({ select: { id: true, name: true } }),
      prisma.currency.findMany({ select: { id: true, code: true } }),
      prisma.policy.findMany({ select: { id: true, number: true } }),
      prisma.company.findMany({ where: { roles: { some: { role: 'PARTNER' } } }, select: { id: true, legalName: true } }),
    ]);
    const nameOf = (list: Array<{ id: string; [k: string]: any }>, id: unknown, field = 'name') =>
      (list.find((x) => x.id === id)?.[field] as string | undefined) ?? null;

    const samples = pickSamples();
    console.log(`=== Amostras do SIGRA ${APPLY ? '(criando cotações)' : '(simulação — use --apply para criar)'} ===`);
    console.log(`${samples.length} processo(s): ${samples.filter((s) => s.kind === 'IMPORT').length} importação, ${samples.filter((s) => s.kind === 'EXPORT').length} exportação.\n`);

    const rows: Record<string, unknown>[] = [];
    for (const sample of samples) {
      const label = `${sample.sigraId} (${sample.kind === 'IMPORT' ? 'imp' : 'exp'})`;
      const L = sample.legacy ?? {};
      const row: Record<string, unknown> = {
        sigra: sample.sigraId,
        ramo: sample.kind === 'IMPORT' ? 'Importação' : 'Exportação',
        legacyClient: txt(L.deCliente),
        legacyModal: txt(L.deModal),
        legacyCurrency: txt(L.deMoeda),
        legacyCost: num(L.vlMercadoria),
        legacyFreight: num(L.vlFrete),
        legacyTaxes: num(L.vlImpostos),
        legacyInsured: num(L.impSegurada),
        legacyRates: L.txBasicaCliente != null ? `${L.txBasicaCliente} / ${L.txBasicaSeguradora}` : null,
        legacyPremiumClient: num(L.vlFinalPremioCliente),
        legacyPremiumInsurer: num(L.vlFinalPremioSeguradora),
        legacyOrigin: [txt(L.dePaisOrigem), txt(L.deCidadeOrigem)].filter(Boolean).join(' / ') || null,
        legacyDestination: [txt(L.deCidadeDestino), txt(L.deEstadoSiglaDestino), txt(L.dePaisDestino)].filter(Boolean).join(' / ') || null,
        legacyVessel: txt(L.deNavio),
        legacyBrand: txt(L.deMarca),
        legacyCommodity: txt(L.deMercadoria),
        legacyPartner: txt(L.deParceiro),
      };

      try {
        const already = await prisma.externalReference.findFirst({
          where: { source: 'SIGRA', value: String(sample.sigraId) },
          select: { quote: { select: { id: true, number: true, internalNotes: true } } },
        });

        const draft = await quotes.getSigraDraft(sample.sigraId);
        const s = draft.suggestion;
        const profile = s.clientId ? await quotes.getClientDefaults(s.clientId, draft.kind) : null;
        const payable = s.clientId ? await quotes.resolvePayableDiscount(draft.kind, s.clientId) : 0;
        const dto = buildDto(draft, profile as Record<string, unknown> | null, payable);

        let insured: number | null = null;
        let premiumClient: number | null = null;
        let premiumInsurer: number | null = null;
        let calcError: string | null = null;
        if (dto.clientId && dto.currencyId) {
          try {
            const { result } = await quotes.preview(dto as any);
            insured = result.insuredAmount;
            premiumClient = result.premiumClient;
            premiumInsurer = result.premiumInsurer;
          } catch (err) {
            calcError = (err as Error).message;
          }
        }

        const empty = [
          ['Cliente', dto.clientId], ['Moeda', dto.currencyId], ['Apólice', dto.policyId],
          ['Parceiro', dto.partnerId], ['Cobertura', dto.coverageId], ['Mercadoria (tipo)', dto.commodityTypeId],
          ['Custo', dto.cost], ['Frete', dto.freight], ['Peso', dto.weightKg], ['NCM', dto.ncm],
          ['País de origem', dto.originCountryId], ['Porto de origem', dto.originPortId],
          ['Cidade de origem', dto.originCityName], ['País de destino', dto.destinationCountryId],
          ['Cidade de destino', dto.destinationCityName], ['Porto de destino', dto.destinationPortId],
          ['Navio', null], ['Marca', null],
        ].filter(([, v]) => v === null || v === undefined || v === '' || v === 0).map(([k]) => k);

        Object.assign(row, {
          client: draft.info.clientName,
          clientFound: s.clientId ? 'sim' : 'NÃO (fora do cadastro)',
          modal: dto.modal,
          currency: nameOf(currencies, dto.currencyId, 'code'),
          incoterm: dto.incoterm,
          policy: nameOf(policies, dto.policyId, 'number'),
          partner: nameOf(partners, dto.partnerId, 'legalName'),
          cost: dto.cost,
          freight: dto.freight,
          taxes: dto.taxes,
          insured,
          rates: dto.clientBaseRate != null ? `${dto.clientBaseRate} / ${dto.insurerBaseRate ?? '—'}` : '(da apólice)',
          premiumClient,
          premiumInsurer,
          insuredDiff: insured != null && row.legacyInsured ? (insured - Number(row.legacyInsured)) / Number(row.legacyInsured) : null,
          premiumDiff: premiumClient != null && row.legacyPremiumClient ? (premiumClient - Number(row.legacyPremiumClient)) / Number(row.legacyPremiumClient) : null,
          origin: [nameOf(countries, dto.originCountryId), dto.originCityName, nameOf(ports, dto.originPortId)].filter(Boolean).join(' / ') || null,
          destination: [dto.destinationCityName, dto.destinationStateName, nameOf(countries, dto.destinationCountryId), nameOf(ports, dto.destinationPortId)].filter(Boolean).join(' / ') || null,
          vessel: draft.info.vessel,
          commodity: dto.commodityDescription,
          cargoCondition: dto.cargoCondition === 'USED' ? 'Usada' : 'Nova',
          weight: dto.weightKg,
          ncm: dto.ncm,
          document: draft.info.documentNumber,
          sigraMissing: draft.missing.join('; ') || null,
          empty: empty.join(', ') || null,
          note: calcError ? `Cálculo: ${calcError}` : null,
        });

        let quoteId: string | null = null;
        if (APPLY) {
          if (already) {
            row.platformQuote = `${already.quote.number} (já existia)`;
          } else if (!dto.clientId || !dto.currencyId) {
            row.platformQuote = 'não criada — falta cliente ou moeda';
          } else {
            const company = await prisma.company.findUnique({ where: { id: dto.clientId as string }, select: { quoteDefaults: true } });
            const quote = await quotes.create(dto as any, user, {});
            await prisma.company.update({
              where: { id: dto.clientId as string },
              data: { quoteDefaults: (company?.quoteDefaults ?? Prisma.DbNull) as Prisma.InputJsonValue },
            });
            await quotes.addReference(quote.id, { source: 'SIGRA', label: 'Processo SIGRA', value: String(sample.sigraId) }, user, {});
            row.platformQuote = quote.number;
            quoteId = quote.id;
          }
          if (already?.quote.internalNotes?.startsWith(SAMPLE_MARK)) quoteId = already.quote.id;
          if (quoteId && sample.legacy) {
            row.endorsements = await importLegacyEndorsements(prisma, quoteId, sample.legacy, user.id);
          }
        } else if (already) {
          row.platformQuote = `${already.quote.number} (já existe)`;
        }
        console.log(`  ✓ ${label} ${draft.info.clientName ?? ''} — I.S. ${insured ?? '—'} × legado ${row.legacyInsured ?? '—'}${row.platformQuote ? ` → ${row.platformQuote}` : ''}${row.endorsements ? ` · ${row.endorsements}` : ''}`);
      } catch (err) {
        row.note = (err as Error).message;
        console.log(`  ✗ ${label}: ${(err as Error).message}`);
      }
      rows.push(row);
    }

    await writeWorkbook(rows);
    console.log(`\nPlanilha gerada: ${resolve(OUTPUT)}`);
  } catch (err) {
    logger.error(err);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

/**
 * Replica nas amostras as averbações **reais** do legado — números (P-####, D-######,
 * E-#####) e valores do numerário pago —, para a equipe ver o processo inteiro. Grava
 * direto, sem o fluxo de emissão: a emissão numeraria P-0001 e exigiria aprovação.
 * Exportação: o legado não tem provisória (`nuProvisoria` = 0 em 324 de 324), só a definitiva.
 */
async function importLegacyEndorsements(
  prisma: PrismaService,
  quoteId: string,
  L: Legacy,
  userId: string,
): Promise<string> {
  const quote = await prisma.quote.findUnique({ where: { id: quoteId }, select: { kind: true, currencyId: true } });
  if (!quote?.currencyId) return '— (cotação sem moeda)';
  const finalNumber = L.id?.nuAverbacao
    ? `${quote.kind === 'IMPORT' ? 'D' : 'E'}-${String(L.id.nuAverbacao).padStart(quote.kind === 'IMPORT' ? 6 : 5, '0')}`
    : null;
  const provisionalNumber = L.nuProvisoria ? `P-${String(L.nuProvisoria).padStart(4, '0')}` : null;
  if (!finalNumber) return '— (sem averbação no legado)';

  const date = (v: unknown) => (Date.parse(String(v ?? '')) ? new Date(String(v)) : null);
  const vessel = L.cdNavio
    ? await prisma.vessel.findUnique({ where: { legacyCode: String(L.cdNavio) }, select: { id: true } })
    : null;
  const values = {
    quoteId,
    currencyId: quote.currencyId,
    issuedAt: date(L.dtTransacao) ?? new Date(),
    berthingDate: date(L.dtSaida),
    blNumber: txt(L.nuConhecimentoEmbarque),
    vesselId: vessel?.id ?? null,
    insuredAmount: num(L.impSegurada) ?? 0,
    premiumClient: num(L.vlFinalPremioCliente) ?? 0,
    premiumInsurer: num(L.vlFinalPremioSeguradora) ?? 0,
    exchangeRate: num(L.txMoeda) ?? 0,
    insuredAmountBrl: num(L.vlFinalImpostoSeguradoraReais) ?? 0,
    premiumClientBrl: num(L.vlFinalPremioClienteReais) ?? 0,
    notes: `${SAMPLE_MARK} — averbação importada do legado.`,
    createdById: userId,
  };
  const log = (to: 'SETTLED' | 'FOLLOW_UP') => ({ create: { to, userId, reason: 'Importada do legado (amostra)' } });

  const existing = await prisma.endorsement.findMany({
    where: { number: { in: [finalNumber, provisionalNumber].filter((n): n is string => !!n) } },
    select: { number: true },
  });
  const label = [provisionalNumber, finalNumber].filter(Boolean).join(' → ');
  if (existing.length) {
    const final = await prisma.endorsement.findUnique({ where: { number: finalNumber }, select: { id: true } });
    const added = final ? await importLegacyCommissions(prisma, final.id, quoteId, L, userId) : 0;
    return `${label} (já existia)${added ? ` + ${added} comissão(ões)` : ''}`;
  }

  let finalId: string | null = null;
  await prisma.$transaction(async (tx) => {
    const parent = provisionalNumber
      ? await tx.endorsement.create({
          data: {
            ...values, number: provisionalNumber, type: 'PROVISIONAL', position: 'SETTLED',
            balance: 0, balancePercent: 0, positionHistory: log('SETTLED'),
          },
        })
      : null;
    finalId = (await tx.endorsement.create({
      data: {
        ...values, number: finalNumber, type: 'FINAL', position: 'FOLLOW_UP', parentId: parent?.id ?? null,
        balance: 0, balancePercent: 0, positionHistory: log('FOLLOW_UP'),
      },
    })).id;
    await tx.quote.update({ where: { id: quoteId }, data: { status: 'FINAL', position: 'FOLLOW_UP' } });
  });
  const added = finalId ? await importLegacyCommissions(prisma, finalId, quoteId, L, userId) : 0;
  return `${label}${added ? ` + ${added} comissão(ões)` : ''}`;
}

/**
 * Comissões (intermediação) da definitiva, com os números do legado: parceiro e vendedor
 * pelo percentual do numerário sobre o prêmio do cliente — a mesma regra da emissão na
 * plataforma (30 % × 57,97 = 17,39 no 1927944). O R$ usa o câmbio do pagamento do
 * numerário (`txDolarNumerario`), como o legado. Idempotente: não duplica.
 */
async function importLegacyCommissions(
  prisma: PrismaService,
  endorsementId: string,
  quoteId: string,
  L: Legacy,
  userId: string,
): Promise<number> {
  if (await prisma.commission.count({ where: { endorsementId } })) return 0;
  const endorsement = await prisma.endorsement.findUniqueOrThrow({
    where: { id: endorsementId },
    select: { currencyId: true, premiumClient: true, exchangeRate: true },
  });
  const quote = await prisma.quote.findUniqueOrThrow({
    where: { id: quoteId },
    select: { partnerId: true, salespersonId: true },
  });
  // O parceiro do próprio processo no legado; na falta, o da cotação (perfil do cliente).
  const partnerRole = L.cdParceiro
    ? await prisma.companyRole.findUnique({
        where: { role_legacyCode: { role: 'PARTNER', legacyCode: String(L.cdParceiro) } },
        select: { companyId: true },
      })
    : null;
  const premium = Number(endorsement.premiumClient);
  const rate = num(L.txDolarNumerario) ?? Number(endorsement.exchangeRate);
  const entries = [
    { beneficiary: 'PARTNER' as const, percent: num(L.vlComissaoParceiro) ?? 0, companyId: partnerRole?.companyId ?? quote.partnerId, employeeId: null },
    { beneficiary: 'SALESPERSON' as const, percent: num(L.vlComissaoFuncionario) ?? 0, companyId: null, employeeId: quote.salespersonId },
  ].filter((e) => e.percent > 0);

  let created = 0;
  for (const e of entries) {
    const amount = Math.round(premium * e.percent) / 100;
    if (amount <= 0) continue;
    await prisma.commission.create({
      data: {
        endorsementId,
        beneficiary: e.beneficiary,
        companyId: e.companyId,
        employeeId: e.employeeId,
        currencyId: endorsement.currencyId,
        premiumBase: premium,
        percent: e.percent,
        amount,
        exchangeRate: rate,
        amountBrl: Math.round(amount * rate * 100) / 100,
        notes: `${SAMPLE_MARK} — comissão importada do legado.`,
        createdById: userId,
      },
    });
    created++;
  }
  return created;
}

/** Uma linha por processo; colunas de comparação lado a lado (Plataforma | Legado). */
async function writeWorkbook(rows: Record<string, unknown>[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Comparação', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
  const money = '#,##0.00';
  const pct = '0.0%';
  const columns: Array<{ header: string; key: string; width?: number; numFmt?: string; legacy?: boolean }> = [
    { header: 'Processo SIGRA', key: 'sigra', width: 12 },
    { header: 'Ramo', key: 'ramo', width: 11 },
    { header: 'Cotação criada', key: 'platformQuote', width: 14 },
    { header: 'Averbações (do legado)', key: 'endorsements', width: 22 },
    { header: 'Cliente', key: 'client', width: 30 },
    { header: 'Cliente (legado)', key: 'legacyClient', width: 30, legacy: true },
    { header: 'Cliente no cadastro?', key: 'clientFound', width: 12 },
    { header: 'Modal', key: 'modal', width: 8 },
    { header: 'Modal (legado)', key: 'legacyModal', width: 10, legacy: true },
    { header: 'Moeda', key: 'currency', width: 7 },
    { header: 'Moeda (legado)', key: 'legacyCurrency', width: 11, legacy: true },
    { header: 'Incoterm', key: 'incoterm', width: 8 },
    { header: 'Apólice', key: 'policy', width: 16 },
    { header: 'Parceiro', key: 'partner', width: 24 },
    { header: 'Parceiro (legado)', key: 'legacyPartner', width: 24, legacy: true },
    { header: 'Custo', key: 'cost', width: 13, numFmt: money },
    { header: 'Custo (legado)', key: 'legacyCost', width: 13, numFmt: money, legacy: true },
    { header: 'Frete', key: 'freight', width: 11, numFmt: money },
    { header: 'Frete (legado)', key: 'legacyFreight', width: 11, numFmt: money, legacy: true },
    { header: 'Impostos', key: 'taxes', width: 12, numFmt: money },
    { header: 'Impostos (legado)', key: 'legacyTaxes', width: 12, numFmt: money, legacy: true },
    { header: 'I.S.', key: 'insured', width: 13, numFmt: money },
    { header: 'I.S. (legado)', key: 'legacyInsured', width: 13, numFmt: money, legacy: true },
    { header: 'Dif. I.S.', key: 'insuredDiff', width: 8, numFmt: pct },
    { header: 'Taxa cli/seg %', key: 'rates', width: 12 },
    { header: 'Taxa cli/seg % (legado)', key: 'legacyRates', width: 12, legacy: true },
    { header: 'Prêmio cliente', key: 'premiumClient', width: 11, numFmt: money },
    { header: 'Prêmio cliente (legado)', key: 'legacyPremiumClient', width: 11, numFmt: money, legacy: true },
    { header: 'Dif. prêmio', key: 'premiumDiff', width: 8, numFmt: pct },
    { header: 'Prêmio seguradora', key: 'premiumInsurer', width: 11, numFmt: money },
    { header: 'Prêmio seguradora (legado)', key: 'legacyPremiumInsurer', width: 11, numFmt: money, legacy: true },
    { header: 'Origem', key: 'origin', width: 28 },
    { header: 'Origem (legado)', key: 'legacyOrigin', width: 24, legacy: true },
    { header: 'Destino', key: 'destination', width: 34 },
    { header: 'Destino (legado)', key: 'legacyDestination', width: 28, legacy: true },
    { header: 'Navio / voo', key: 'vessel', width: 18 },
    { header: 'Navio (legado)', key: 'legacyVessel', width: 18, legacy: true },
    { header: 'Mercadoria', key: 'commodity', width: 36 },
    { header: 'Mercadoria (legado)', key: 'legacyCommodity', width: 30, legacy: true },
    { header: 'Marca (legado)', key: 'legacyBrand', width: 16, legacy: true },
    { header: 'Situação', key: 'cargoCondition', width: 8 },
    { header: 'Peso (kg)', key: 'weight', width: 10, numFmt: money },
    { header: 'NCM', key: 'ncm', width: 10 },
    { header: 'Conhecimento', key: 'document', width: 16 },
    { header: 'Ficou vazio', key: 'empty', width: 40 },
    { header: 'Aviso do SIGRA', key: 'sigraMissing', width: 28 },
    { header: 'Observação', key: 'note', width: 30 },
    { header: 'Comentário da operação', key: 'review', width: 40 },
  ];
  ws.columns = columns.map(({ header, key, width }) => ({ header, key, width }));
  for (const row of rows) ws.addRow(row);

  const header = ws.getRow(1);
  header.font = { bold: true };
  header.alignment = { wrapText: true, vertical: 'middle' };
  header.height = 32;
  columns.forEach((col, i) => {
    const column = ws.getColumn(i + 1);
    if (col.numFmt) column.numFmt = col.numFmt;
    const fill = col.legacy ? 'FFF3F4F6' : col.key === 'review' ? 'FFFFF7D6' : null;
    if (fill) {
      column.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
      });
    }
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  const help = wb.addWorksheet('Como revisar');
  help.getColumn(1).width = 110;
  [
    'Cada linha é um processo real: o que a plataforma montou sozinha (SIGRA + perfil do cliente) ao lado do que foi cotado no legado (colunas cinza).',
    'O perfil do cliente é a última cotação dele no legado: apólice, parceiro, taxas, comissões, coberturas e impostos segurados.',
    'Para cada processo, anote na coluna amarela "Comentário da operação":',
    '  • campo errado (qual, e qual seria o certo);',
    '  • informação que faltou e é necessária para emitir;',
    '  • campo que aparece mas não é usado e pode sair da tela.',
    'Diferenças de I.S. e prêmio acima de ~1% merecem olhar: podem ser câmbio, impostos ou taxa diferente da última cotação.',
    'A exportação não tem valor da mercadoria nem frete no SIGRA (agenciamento): custo e frete ficam vazios — é esperado.',
  ].forEach((line) => help.addRow([line]));

  await wb.xlsx.writeFile(OUTPUT);
}

main();
