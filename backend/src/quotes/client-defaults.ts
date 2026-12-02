import type { QuoteKind } from '@prisma/client';

/**
 * Perfil de cotação do cliente: os campos que, no legado, se repetem em todos os
 * processos do mesmo cliente (98–100 % nos clientes com 5+ processos — apólice,
 * parceiro, cobertura, taxas, coberturas acessórias, impostos segurados, comissões,
 * cidade de destino). O SIGRA traz o que é do processo; o perfil traz o que é do
 * cliente. Assim o operador só revisa o que muda de um processo para outro.
 *
 * Fica em `Company.quoteDefaults`, separado por ramo, e é sempre o retrato da
 * **última cotação salva** daquele cliente — não há tela própria para manter.
 * A tela só usa o perfil para preencher campos ainda vazios: o que veio do SIGRA
 * ou foi digitado pelo operador vence.
 */
export const CLIENT_DEFAULT_FIELDS = [
  // Partes e apólice
  'policyId', 'insurerId', 'partnerId', 'coverageId',
  'contactName', 'contactPhone', 'contactEmail',
  // Carga
  'commodityTypeId', 'packagingId',
  // Destino (na importação, a cidade do cliente)
  'destinationStateName', 'destinationCityName',
  // Financeiro — a moeda vem do SIGRA na importação; na exportação (agenciamento) não
  // existe, e cada cliente usa sempre a mesma (legado: 315 de 324 exportações em USD).
  'currencyId',
  'billingVia', 'budgetMode', 'declaredValue', 'overPercent',
  'clientDiscount', 'insurerDiscount', 'standardDiscount',
  'letterAdditionalPercent', 'vesselAdditionalPercent',
  // Comissões
  'salespersonId', 'partnerPercent', 'brokerPercent', 'salespersonPercent',
  // Verbas e taxas
  'expensePercent', 'profitPercent',
  'clientBaseRate', 'clientExtraRate', 'clientWarRate',
  'insurerBaseRate', 'insurerExtraRate', 'insurerWarRate',
  'minimumPremium', 'taxRateClient', 'taxRateInsurer',
  // Coberturas acessórias
  'warStrike', 'machineryStoppage', 'expensesCovered', 'expectedProfitCovered',
  'minimumPremiumApplied', 'transshipment',
  // Impostos segurados (importação)
  'taxImportDuty', 'taxIpi', 'taxIcms', 'taxPis', 'taxCofins',
] as const;

export type ClientDefaultField = (typeof CLIENT_DEFAULT_FIELDS)[number];
export type ClientQuoteDefaults = Partial<Record<ClientDefaultField, string | number | boolean>>;
export type ClientQuoteDefaultsByKind = Partial<Record<QuoteKind, ClientQuoteDefaults>>;

/** Recorta do payload da cotação só os campos do perfil, sem vazios. */
export function pickClientDefaults(source: Record<string, unknown>): ClientQuoteDefaults {
  const out: ClientQuoteDefaults = {};
  for (const field of CLIENT_DEFAULT_FIELDS) {
    const value = source[field];
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[field] = value;
    } else if (typeof value === 'object' && 'toNumber' in (value as object)) {
      // Prisma.Decimal
      out[field] = (value as { toNumber(): number }).toNumber();
    }
  }
  return out;
}

/** Lê o JSON do banco de forma defensiva — um perfil malformado vira "sem perfil". */
export function readClientDefaults(raw: unknown, kind: QuoteKind): ClientQuoteDefaults | null {
  if (!raw || typeof raw !== 'object') return null;
  const forKind = (raw as Record<string, unknown>)[kind];
  if (!forKind || typeof forKind !== 'object') return null;
  const picked = pickClientDefaults(forKind as Record<string, unknown>);
  return Object.keys(picked).length > 0 ? picked : null;
}
