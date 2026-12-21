/**
 * Valores por processo exibidos no Fechamento e nos relatórios.
 * Porte de `valoresProcesso`, `percentualLivre` e `resumir` do Coomex Hub.
 */
import type { ClosingLine } from './types';
import { formatFraction } from './format';

export interface ProcessValues {
  insuredValueBrl: number;
  premium: number;
  premiumTax: number;
  profitTax: number;
  netPremium: number;
  grossProfit: number;
  netProfit: number;
}

export function processValues(l: ClosingLine): ProcessValues {
  const rate = Number(l.soldRate ?? 0);
  const insuredValueBrl = l.insuredValue * l.purchaseFx;
  const premium = rate > 0 && insuredValueBrl > 0 ? insuredValueBrl * rate : l.premiumBrl;
  const premiumTax = premium * l.taxPercent;
  // Finder da FRESNOMAQ: a parte dele é o % sobre o Prêmio R$, então o Profit da linha
  // é essa parte (bruta e líquida de imposto), não o Profit do processo.
  const finderOnPremium = l.tier === 'FINDER' && !!l.clientId && l.clientCapExempt;
  const grossProfit = finderOnPremium ? l.premiumBrl * l.appliedPercent : l.profitBrl;
  const netProfit = finderOnPremium ? l.percentValue : l.profitBrl * (1 - l.taxPercent);
  return {
    insuredValueBrl,
    premium,
    premiumTax,
    profitTax: grossProfit - netProfit,
    netPremium: premium - premiumTax,
    grossProfit,
    netProfit,
  };
}

/** % efetivo da comissão livre sobre o Prêmio Líquido do processo. */
export function freePercent(l: ClosingLine): number {
  const base = l.premiumBrl * (1 - l.taxPercent);
  return base > 0 && l.freeValue > 0 ? l.freeValue / base : 0;
}

export interface Summary {
  premium: number;
  profit: number;
  taxes: number;
  netBase: number;
  netProfit: number;
  taxPercent: number;
  percents: string;
  percentCommission: number;
  freeCommission: number;
  total: number;
}

export function summarize(lines: readonly ClosingLine[]): Summary {
  const seen = new Set<string>();
  let premium = 0;
  let profit = 0;
  let taxes = 0;
  let netBase = 0;
  let netProfit = 0;
  let percentCommission = 0;
  let freeCommission = 0;
  let taxPercent = 0;
  const percents = new Set<number>();

  for (const l of lines) {
    percentCommission += l.percentValue;
    freeCommission += l.freeValue;
    taxPercent = l.taxPercent || taxPercent;
    if (l.appliedPercent > 0) percents.add(l.appliedPercent);
    // Cada processo conta uma vez, mesmo com vários comerciais.
    const key = l.movementId ?? l.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const v = processValues(l);
    premium += l.premiumBrl;
    profit += v.grossProfit;
    taxes += v.profitTax;
    netBase += v.netPremium;
    netProfit += v.netProfit;
  }

  return {
    premium,
    profit,
    taxes,
    netBase,
    netProfit,
    taxPercent,
    percents:
      percents.size === 0
        ? '—'
        : [...percents]
            .sort((a, b) => a - b)
            .map((p) => formatFraction(p, 2))
            .join(' · '),
    percentCommission,
    freeCommission,
    total: percentCommission + freeCommission,
  };
}
