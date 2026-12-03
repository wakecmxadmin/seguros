import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { Prisma, PrismaClient, QuoteKind } from '@prisma/client';
import { pickClientDefaults, readClientDefaults } from '../src/quotes/client-defaults';

/**
 * Semeia o **perfil de cotação** dos clientes (`Company.quoteDefaults`) a partir
 * do processo mais recente de cada cliente no legado — os numerários extraídos em
 * `prisma/data/mapeamento/` (400 de importação e 324 de exportação, docs/19).
 *
 * No legado esses campos se repetem em 98–100 % dos processos do mesmo cliente;
 * o último processo é o retrato mais atual (a taxa da FRESNOMAQ, por exemplo,
 * mudou ao longo do ano). Não sobrescreve perfil já existente: a última cotação
 * salva na plataforma vale mais do que o legado.
 *
 * Uso:
 *   npm run seed:client-defaults            # só mostra o que faria
 *   npm run seed:client-defaults -- --apply # grava
 */

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

type LegacyProcess = Record<string, unknown> & {
  cdCliente?: number;
  dtTransacao?: string;
  id?: { cdTransacao?: number };
};

const FILES: Array<{ kind: QuoteKind; path: string }> = [
  { kind: QuoteKind.IMPORT, path: 'prisma/data/mapeamento/num-pagos-imp.json' },
  { kind: QuoteKind.EXPORT, path: 'prisma/data/mapeamento/num-pagos-exp.json' },
];

const LEGACY_PARTNERS_WITHOUT_DOCUMENT = [
  { legacyCode: '277', name: 'Paulo Bach' },
  { legacyCode: '278', name: 'Agenciamento' },
];

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const when = (p: LegacyProcess) => Date.parse(p.dtTransacao ?? '') || 0;

async function main() {
  const mercadorias = JSON.parse(
    readFileSync(resolve('prisma/data/legacy-mercadorias.json'), 'utf8'),
  ) as Array<{ id?: { cdMercadoria?: number }; cdMercadoriaEmbalagem?: string; deMercadoria?: string }>;
  const legacyMercadoria = new Map(mercadorias.map((m) => [String(m.id?.cdMercadoria), m]));

  // `deMoeda` do legado → ISO. Só as moedas que aparecem nos numerários.
  const CURRENCY_BY_LEGACY: Record<string, string> = {
    'DOLAR EUA': 'USD', EURO: 'EUR', 'IUAN RENMINBI': 'CNY', 'COROA SUECA': 'SEK', IENE: 'JPY',
  };
  const currencies = await prisma.currency.findMany({ select: { id: true, code: true } });
  const currencyBy = new Map(currencies.map((c) => [c.code, c.id]));

  // Parceiros do legado com CNPJ zerado — a importação de cadastros os pulou, mas eles
  // recebem comissão (30 %/20 %) em 121 processos. Cadastrados aqui, sem documento.
  const created: string[] = [];
  for (const partner of LEGACY_PARTNERS_WITHOUT_DOCUMENT) {
    const exists = await prisma.companyRole.findUnique({
      where: { role_legacyCode: { role: 'PARTNER', legacyCode: partner.legacyCode } },
    });
    if (exists) continue;
    if (APPLY) {
      await prisma.company.create({
        data: {
          legalName: partner.name,
          tradeName: partner.name,
          roles: { create: { role: 'PARTNER', legacyCode: partner.legacyCode } },
        },
      });
    }
    created.push(`${partner.name} (parceiro #${partner.legacyCode})`);
  }

  const [roles, policies, coverages, commodityTypes, packagings] = await Promise.all([
    prisma.companyRole.findMany({
      where: { role: { in: ['CLIENT', 'PARTNER'] }, NOT: { legacyCode: null } },
      select: { role: true, legacyCode: true, companyId: true },
    }),
    prisma.policy.findMany({ where: { NOT: { legacyCode: null } }, select: { id: true, legacyCode: true, insurerId: true } }),
    prisma.coverage.findMany({ where: { NOT: { legacyCode: null } }, select: { id: true, legacyCode: true } }),
    prisma.commodityType.findMany({ select: { id: true, code: true, name: true } }),
    prisma.packaging.findMany({ select: { id: true, name: true } }),
  ]);
  // Na simulação os parceiros acima ainda não existem: um id provisório só para o relatório.
  if (!APPLY) {
    for (const p of LEGACY_PARTNERS_WITHOUT_DOCUMENT) {
      if (!roles.some((r) => r.role === 'PARTNER' && r.legacyCode === p.legacyCode)) {
        roles.push({ role: 'PARTNER', legacyCode: p.legacyCode, companyId: `(novo) ${p.name}` });
      }
    }
  }
  const roleId = (role: string, code: unknown) =>
    roles.find((r) => r.role === role && r.legacyCode === String(code))?.companyId;
  const policyBy = new Map(policies.map((p) => [p.legacyCode, p]));
  const coverageBy = new Map(coverages.map((c) => [c.legacyCode, c.id]));
  // O catálogo atual tem códigos próprios (`OUT` = Outros), não o `cdMercadoriaEmbalagem`
  // do legado: tenta o código e, se não bater, o nome ("OUTROS" → "Outros").
  const commodityByCode = new Map(commodityTypes.map((c) => [c.code, c.id]));
  const commodityByName = new Map(commodityTypes.map((c) => [c.name.trim().toUpperCase(), c.id]));
  const commodityFor = (cdMercadoria: unknown) => {
    const m = legacyMercadoria.get(String(cdMercadoria));
    if (!m) return undefined;
    return (
      commodityByCode.get(String(m.cdMercadoriaEmbalagem ?? '').trim()) ??
      commodityByName.get(String(m.deMercadoria ?? '').trim().toUpperCase())
    );
  };
  const packagingBy = new Map(packagings.map((p) => [p.name.trim().toUpperCase(), p.id]));

  const pending = new Map<string, Record<string, unknown>>(); // companyId → quoteDefaults
  const report: string[] = [];
  const unresolved = new Map<string, number>();
  const miss = (what: string) => unresolved.set(what, (unresolved.get(what) ?? 0) + 1);

  for (const { kind, path } of FILES) {
    if (!existsSync(resolve(path))) {
      console.log(`· ${path} não encontrado — ramo ${kind} ignorado.`);
      continue;
    }
    const processes = JSON.parse(readFileSync(resolve(path), 'utf8')) as LegacyProcess[];

    const latest = new Map<string, LegacyProcess>();
    for (const p of processes) {
      const key = String(p.cdCliente);
      const current = latest.get(key);
      if (!current || when(p) > when(current)
        || (when(p) === when(current) && (p.id?.cdTransacao ?? 0) > (current.id?.cdTransacao ?? 0))) {
        latest.set(key, p);
      }
    }

    for (const [legacyClient, p] of latest) {
      const clientId = roleId('CLIENT', legacyClient);
      const label = `${String(p.deCliente ?? `#${legacyClient}`).trim()} (${kind === 'IMPORT' ? 'imp' : 'exp'})`;
      if (!clientId) {
        report.push(`  ✗ ${label}: cliente #${legacyClient} não está no cadastro`);
        continue;
      }

      const policy = policyBy.get(String(p.cdApolice ?? ''));
      if (p.cdApolice && !policy) miss(`apólice ${p.cdApolice}`);
      const partnerId = p.cdParceiro ? roleId('PARTNER', p.cdParceiro) : undefined;
      if (p.cdParceiro && !partnerId) miss(`parceiro #${p.cdParceiro}`);
      const coverageId = coverageBy.get(String(p.cdCobertura ?? ''));
      if (p.cdCobertura && !coverageId) miss(`cobertura #${p.cdCobertura}`);
      const commodityTypeId = commodityFor(p.cdMercadoria);
      if (p.cdMercadoria && !commodityTypeId) miss(`mercadoria #${p.cdMercadoria}`);
      const packagingName = text(p.deEmbalagemFormula)?.toUpperCase();
      const packagingId = packagingName ? packagingBy.get(packagingName) : undefined;
      if (packagingName && !packagingId) miss(`embalagem "${packagingName}"`);

      const legacyCurrency = text(p.deMoeda)?.toUpperCase() ?? '';
      const currencyId = currencyBy.get(CURRENCY_BY_LEGACY[legacyCurrency] ?? '');
      if (legacyCurrency && !currencyId) miss(`moeda "${legacyCurrency}"`);

      const defaults = pickClientDefaults({
        currencyId,
        policyId: policy?.id,
        insurerId: policy?.insurerId,
        partnerId,
        coverageId,
        commodityTypeId,
        packagingId,
        contactName: text(p.deContato),
        destinationStateName: kind === 'IMPORT' ? text(p.deEstadoSiglaDestino) : undefined,
        destinationCityName: kind === 'IMPORT' ? text(p.deCidadeDestino) : undefined,
        overPercent: num(p.vlOver),
        standardDiscount: kind === 'EXPORT' ? num(p.vlDescontoPadrao) : undefined,
        partnerPercent: num(p.vlComissaoParceiro),
        salespersonPercent: num(p.vlComissaoFuncionario),
        expensePercent: num(p.vlPercentualDespesa),
        profitPercent: num(p.vlPercentualLucroEsperado),
        clientBaseRate: num(p.txBasicaCliente),
        insurerBaseRate: num(p.txBasicaSeguradora),
        clientExtraRate: num(p.txAdicionalCliente),
        insurerExtraRate: num(p.txAdicionalSeguradora),
        clientWarRate: num(p.txGuerraGreveCliente),
        insurerWarRate: num(p.txGuerraGreveSeguradora),
        taxRateClient: num(p.txBasicaImpostoCliente) || undefined,
        taxRateInsurer: num(p.txBasicaImpostoSeguradora) || undefined,
        minimumPremium: num(p.vlPremioMinimoCliente),
        minimumPremiumApplied: bool(p.flCalculadoMinimo),
        warStrike: bool(p.flGuerraGreve),
        expensesCovered: bool(p.flDespesas),
        expectedProfitCovered: bool(p.flLucroEsperados),
        taxImportDuty: kind === 'IMPORT' ? bool(p.flIi) : undefined,
        taxIpi: kind === 'IMPORT' ? bool(p.flIpi) : undefined,
        taxIcms: kind === 'IMPORT' ? bool(p.flIcms) : undefined,
        taxPis: kind === 'IMPORT' ? bool(p.flPis) : undefined,
        taxCofins: kind === 'IMPORT' ? bool(p.flCofins) : undefined,
      });

      const company = await prisma.company.findUnique({ where: { id: clientId }, select: { quoteDefaults: true } });
      const existing = pending.get(clientId) ?? ((company?.quoteDefaults as Record<string, unknown>) || {});
      if (readClientDefaults(existing, kind)) {
        report.push(`  · ${label}: já tem perfil — mantido`);
        continue;
      }
      pending.set(clientId, { ...existing, [kind]: defaults });
      const taxes = ['taxImportDuty', 'taxIpi', 'taxPis', 'taxCofins', 'taxIcms'].filter(
        (k) => defaults[k as keyof typeof defaults] === true,
      ).length;
      report.push(
        `  ✓ ${label}: apólice ${policy ? 'ok' : '—'}, parceiro ${partnerId ? 'ok' : '—'}, ` +
          `taxa ${defaults.clientBaseRate ?? '—'}/${defaults.insurerBaseRate ?? '—'} %, ` +
          `impostos ${taxes ? `${taxes} segurados` : 'não'}, ${Object.keys(defaults).length} campos`,
      );
    }
  }

  console.log(`=== Perfil de cotação dos clientes ${APPLY ? '(gravando)' : '(simulação — use --apply para gravar)'} ===\n`);
  if (created.length) {
    console.log(`Parceiros do legado sem CNPJ ${APPLY ? 'cadastrados' : 'a cadastrar'}: ${created.join(', ')}\n`);
  }
  console.log(report.sort().join('\n'));
  if (unresolved.size) {
    console.log('\nCódigos do legado sem correspondente no cadastro (campo fica vazio no perfil):');
    for (const [what, n] of unresolved) console.log(`  ⚠ ${what} — ${n} cliente(s)`);
  }

  if (APPLY) {
    for (const [id, quoteDefaults] of pending) {
      await prisma.company.update({ where: { id }, data: { quoteDefaults: quoteDefaults as Prisma.InputJsonValue } });
    }
  }
  console.log(`\n${pending.size} cliente(s) ${APPLY ? 'atualizados' : 'seriam atualizados'}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
