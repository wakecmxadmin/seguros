/**
 * Motor de cálculo do comissionamento dos comerciais.
 *
 * Porte fiel de `calculo.ts` + `regras.ts` do Coomex Hub (Lovable). Função pura, sem
 * banco: recebe números e devolve números. Nada é arredondado aqui — o legado também
 * não arredonda, e os totais só batem se o cálculo seguir idêntico.
 *
 * Percentuais são frações (0,199 = 19,9 %).
 */

export type Tier = 'FINDER' | 'CONSULTANT' | 'MANAGER' | 'DIRECTOR';

export const TIERS: readonly Tier[] = ['FINDER', 'CONSULTANT', 'MANAGER', 'DIRECTOR'];

/** Rótulo exibido ao usuário (o legado usa estes nomes nas telas e relatórios). */
export const TIER_LABEL: Record<Tier, string> = {
  FINDER: 'Finder',
  CONSULTANT: 'Consultor',
  MANAGER: 'Gestor',
  DIRECTOR: 'Diretor',
};

/** Soma máxima das comissões percentuais por cliente (5,00 %). */
export const TOTAL_CAP = 0.05;

/** A partir desta data de cadastro o cliente é elegível à comissão livre. */
export const FREE_COMMISSION_START = '2026-09-01';

/** Taxa de imposto padrão quando nenhuma foi configurada (19,9 %). */
export const DEFAULT_TAX_PERCENT = 0.199;

/** Tolerância da conferência de taxa de apólice: 0,01 ponto percentual. */
export const RATE_DIVERGENCE_TOLERANCE = 0.0001;

export interface MovementInput {
  profitBrl: number | null;
  diffUsd: number | null;
  clientPremiumBrl: number | null;
  insurerFxRate: number | null;
  insuredValue: number | null;
}

export interface RuleInput {
  pctFinder: number;
  pctConsultant: number;
  pctManager: number;
  pctDirector: number;
  freePctFinder: number;
  freePctConsultant: number;
  freePctManager: number;
  freePctDirector: number;
  referenceRate: number | null;
}

export interface ClientInput {
  id: string;
  /** Data de cadastro (ISO `aaaa-mm-dd` ou Date). */
  registeredAt: string | Date | null;
  soldRate: number | null;
  finderId: string | null;
  consultantId: string | null;
  managerId: string | null;
  directorId: string | null;
  /** Exceção FRESNOMAQ: sem teto e Finder sobre o prêmio líquido. */
  capExempt: boolean;
}

export interface ClientContext {
  client: ClientInput;
  rule: RuleInput | null;
  /** Taxa mínima global oferecida ao comercial (fração), base da comissão livre. */
  minimumRate?: number | null;
}

export interface CalculatedEntry {
  tier: Tier;
  agentId: string;
  grossBase: number;
  taxPercent: number;
  netBase: number;
  appliedPercent: number;
  percentValue: number;
  excessBase: number;
  freeValue: number;
  total: number;
}

const AGENT_FIELD: Record<Tier, keyof Pick<ClientInput, 'finderId' | 'consultantId' | 'managerId' | 'directorId'>> = {
  FINDER: 'finderId',
  CONSULTANT: 'consultantId',
  MANAGER: 'managerId',
  DIRECTOR: 'directorId',
};

const PCT_FIELD: Record<Tier, keyof RuleInput> = {
  FINDER: 'pctFinder',
  CONSULTANT: 'pctConsultant',
  MANAGER: 'pctManager',
  DIRECTOR: 'pctDirector',
};

const FREE_FIELD: Record<Tier, keyof RuleInput> = {
  FINDER: 'freePctFinder',
  CONSULTANT: 'freePctConsultant',
  MANAGER: 'freePctManager',
  DIRECTOR: 'freePctDirector',
};

/** Percentuais padrão sugeridos ao criar a regra de um cliente. */
export const DEFAULT_PCT: Record<Tier, number> = {
  FINDER: 0,
  CONSULTANT: 0.03,
  MANAGER: 0.005,
  DIRECTOR: 0.015,
};

// ---------------------------------------------------------------------------
// Regras de rateio e limites (regras.ts)
// ---------------------------------------------------------------------------

/** Taxa de referência automática: taxa vendida ao cliente − taxa mínima. `null` sem taxa vendida. */
export function automaticReferenceRate(
  soldRate: number | null | undefined,
  minimumRate: number | null | undefined,
): number | null {
  const sold = Number(soldRate ?? 0);
  if (!sold) return null;
  const difference = sold - Number(minimumRate ?? 0);
  return difference > 0 ? difference : 0;
}

/** Rateio igualitário da comissão livre entre os comerciais vinculados ao cliente. */
export function automaticSplit(client: ClientInput): Record<Tier, number> {
  const present = TIERS.filter((tier) => Boolean(client[AGENT_FIELD[tier]]));
  const share = present.length > 0 ? 1 / present.length : 0;
  return Object.fromEntries(TIERS.map((tier) => [tier, present.includes(tier) ? share : 0])) as Record<Tier, number>;
}

export function sumFractions(values: readonly (number | null | undefined)[]): number {
  return values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
}

/** Tolerância para ruído de ponto flutuante, como no legado. */
export function exceedsCap(total: number, capExempt = false): boolean {
  if (capExempt) return false;
  return total > TOTAL_CAP + 1e-9;
}

export function validSplit(total: number): boolean {
  return Math.abs(total - 1) < 1e-6;
}

export function eligibleForFreeCommission(registeredAt: string | Date | null | undefined): boolean {
  if (!registeredAt) return false;
  const iso = registeredAt instanceof Date ? registeredAt.toISOString() : registeredAt;
  return iso.slice(0, 10) >= FREE_COMMISSION_START;
}

// ---------------------------------------------------------------------------
// Cálculo (calculo.ts)
// ---------------------------------------------------------------------------

/** Profit = coluna "Profit" da planilha (fallback: Dif USD × câmbio da seguradora). */
export function profitInBrl(m: Pick<MovementInput, 'profitBrl' | 'diffUsd' | 'insurerFxRate'>): number {
  if (m.profitBrl !== null && m.profitBrl !== undefined) return m.profitBrl;
  if (m.diffUsd !== null && m.diffUsd !== undefined && m.insurerFxRate) return m.diffUsd * m.insurerFxRate;
  return 0;
}

/** Valor assegurado convertido para reais pelo câmbio da seguradora. */
export function insuredValueInBrl(m: Pick<MovementInput, 'insuredValue' | 'insurerFxRate'>): number {
  return (m.insuredValue ?? 0) * (m.insurerFxRate ?? 0);
}

/** Comissões geradas por uma linha do relatório já vinculada a um cliente. */
export function calculateEntries(
  movement: MovementInput,
  context: ClientContext,
  taxPercent: number,
): CalculatedEntry[] {
  const { client, rule, minimumRate } = context;
  if (!rule) return [];

  const freeEnabled = eligibleForFreeCommission(client.registeredAt);

  // Regime padrão: base = Profit R$ da planilha; comissão = Profit líquido × % da
  // classificação. Vale para todos, inclusive elegíveis à comissão livre (as duas somam).
  const grossBase = profitInBrl(movement);
  const netBase = grossBase * (1 - taxPercent);

  // Comissão livre (clientes a partir da data de corte).
  let excess = 0;
  let freeTotal = 0;
  let freeSplit: Record<string, number> = {};
  if (freeEnabled) {
    // A taxa de referência é sempre automática (taxa vendida − taxa mínima vigente);
    // o valor gravado na regra só vale se o cliente não tiver taxa vendida.
    const automatic = automaticReferenceRate(client.soldRate, minimumRate);
    const margin = automatic !== null ? automatic : Number(rule.referenceRate ?? 0);
    if (margin > 0) {
      // Base = Prêmio R$ líquido de imposto (não o valor assegurado da carga).
      const premiumBase = Number(movement.clientPremiumBrl ?? 0);
      excess = premiumBase * margin;
      freeTotal = premiumBase * (1 - taxPercent) * margin;
      if (!Number.isFinite(freeTotal) || freeTotal < 0) freeTotal = 0;
      if (!Number.isFinite(excess) || excess < 0) excess = 0;
    }
    const splitSum = TIERS.reduce((acc, t) => acc + Number(rule[FREE_FIELD[t]] ?? 0), 0);
    const auto = automaticSplit(client);
    freeSplit = Object.fromEntries(
      TIERS.map((t) => [t, splitSum > 0 ? Number(rule[FREE_FIELD[t]] ?? 0) : auto[t]]),
    );
  }

  // Exceção FRESNOMAQ: o % do Finder incide sobre o Prêmio R$ líquido de imposto, em vez
  // do Profit líquido. Sem Prêmio R$ não há comissão do Finder — nunca usar o valor
  // assegurado da carga como base.
  const finderOnPremium = client.capExempt;
  const premiumGross = Math.max(Number(movement.clientPremiumBrl ?? 0), 0);
  const premiumNet = premiumGross * (1 - taxPercent);

  const result: CalculatedEntry[] = [];
  for (const tier of TIERS) {
    const agentId = client[AGENT_FIELD[tier]];
    if (!agentId) continue;

    const percent = Number(rule[PCT_FIELD[tier]] ?? 0);
    const share = freeEnabled ? Number(freeSplit[tier] ?? 0) : 0;

    const onPremium = finderOnPremium && tier === 'FINDER';
    const baseGross = onPremium ? premiumGross : grossBase;
    const baseNet = onPremium ? premiumNet : netBase;

    const percentValue = percent > 0 ? baseNet * percent : 0;
    const freeValue = share > 0 ? freeTotal * share : 0;
    if (percentValue === 0 && freeValue === 0) continue;

    result.push({
      tier,
      agentId,
      grossBase: baseGross,
      taxPercent,
      netBase: baseNet,
      appliedPercent: percent,
      percentValue,
      excessBase: excess,
      freeValue,
      total: percentValue + freeValue,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Conferência de taxa de apólice (informativa)
// ---------------------------------------------------------------------------

export interface RateDivergence {
  process: string | null;
  client: string;
  impliedRate: number;
  policyRate: number;
  differencePoints: number;
}

/** Taxa de compra implícita (A Pagar Seguradora USD AGRAVO ÷ valor da carga) × taxa da apólice. */
export function checkPolicyRate(
  movement: { process: string | null; insurerPayableUsdLoaded: number | null; cargoValueUsd: number | null },
  clientName: string,
  policyRate: number | null,
): RateDivergence | null {
  const loaded = movement.insurerPayableUsdLoaded;
  const cargo = movement.cargoValueUsd;
  if (!loaded || !cargo || policyRate === null) return null;
  const impliedRate = loaded / cargo;
  const difference = Math.abs(impliedRate - policyRate);
  if (difference <= RATE_DIVERGENCE_TOLERANCE) return null;
  return { process: movement.process, client: clientName, impliedRate, policyRate, differencePoints: difference };
}
