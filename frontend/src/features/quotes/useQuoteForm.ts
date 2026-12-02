import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { formatMoney, formatRate, parseNumber } from '@/lib/format';

export interface QuoteFormValues {
  kind: 'IMPORT' | 'EXPORT';
  modal: 'AIR' | 'SEA' | 'ROAD' | 'RAIL';

  issueDate: string;
  pendingLimitDate: string;
  policyId: string | null;
  insurerId: string | null;
  clientId: string | null;
  partnerId: string | null;
  singleProvisional: boolean;

  contactName: string;
  contactPhone: string;
  contactEmail: string;

  originCountryId: string | null;
  originStateName: string;
  originCityName: string;
  originPortId: string | null;
  departureForecast: string;

  destinationCountryId: string | null;
  destinationStateName: string;
  destinationCityName: string;
  destinationPortId: string | null;

  commodityDescription: string;
  notes: string;
  internalNotes: string;
  cargoCondition: 'NEW' | 'USED';
  ncm: string;
  brand: string;
  weightKg: string;
  invoiceNumber: string;
  commodityTypeId: string | null;
  coverageId: string | null;
  packagingId: string | null;

  incoterm: string;
  currencyId: string | null;
  overPercent: string;
  reference: string;
  billingVia: 'BROKER' | 'PARTNER';
  budgetMode: 'RATES' | 'VALUES';
  declaredValue: string;

  clientDiscount: string;
  insurerDiscount: string;
  expensePercent: string;
  profitPercent: string;

  standardDiscount: string;
  letterAdditionalPercent: string;
  vesselAdditionalPercent: string;
  irbValue: string;
  /** Taxas da linha de impostos (%). Vazio = mesma taxa das demais linhas. */
  taxRateClient: string;
  taxRateInsurer: string;
  irbCurrencyId: string | null;

  salespersonId: string | null;
  partnerPercent: string;
  brokerPercent: string;
  salespersonPercent: string;

  warStrike: boolean;
  machineryStoppage: boolean;
  expensesCovered: boolean;
  expectedProfitCovered: boolean;
  minimumPremiumApplied: boolean;
  transshipment: boolean;
  creditLetter: boolean;

  taxImportDuty: boolean;
  taxIpi: boolean;
  taxIcms: boolean;
  taxPis: boolean;
  taxCofins: boolean;

  // Verbas e taxas
  cost: string;
  freight: string;
  taxes: string;
  cifValue: string;
  clientBaseRate: string;
  clientExtraRate: string;
  clientWarRate: string;
  insurerBaseRate: string;
  insurerExtraRate: string;
  insurerWarRate: string;
  minimumPremium: string;
  /** Agravo: desconto da seguradora sobre o prêmio, em %. */
  payableDiscountPercent: string;
}

export interface CalculationLine {
  item: string;
  amount: number;
  client: { base: number; extra: number; war: number; total: number; premium: number };
  insurer: { base: number; extra: number; war: number; total: number; premium: number };
}

export interface CalculationResult {
  lines: CalculationLine[];
  insuredAmount: number;
  premiumClientRaw: number;
  premiumClient: number;
  premiumInsurer: number;
  minimumPremiumUsed: boolean;
  /** Prêmio cobrado no numerário — na exportação depende do incoterm. */
  premiumCharged: number;
  irb: number;
  grossMargin: number;
  marginPercent: number;
  /** Resultado do legado: prêmio − seguradora − comissão do parceiro + IRB. */
  netResult: number;
  insurerPayable: number;
  payableDiscount: number;
  commissions: { partner: number; broker: number; salesperson: number; total: number };
  exchangeRate: number;
  insuredAmountBrl: number;
  premiumClientBrl: number;
  premiumInsurerBrl: number;
  premiumChargedBrl: number;
}

export function emptyQuote(kind: 'IMPORT' | 'EXPORT'): QuoteFormValues {
  return {
    kind,
    modal: 'SEA',
    issueDate: new Date().toISOString().slice(0, 10),
    pendingLimitDate: '',
    policyId: null,
    insurerId: null,
    clientId: null,
    partnerId: null,
    singleProvisional: false,
    contactName: '',
    contactPhone: '',
    contactEmail: '',
    originCountryId: null,
    originStateName: '',
    originCityName: '',
    originPortId: null,
    departureForecast: '',
    destinationCountryId: null,
    destinationStateName: '',
    destinationCityName: '',
    destinationPortId: null,
    commodityDescription: '',
    notes: '',
    internalNotes: '',
    cargoCondition: 'NEW',
    ncm: '',
    brand: '',
    weightKg: '0,00',
    invoiceNumber: '',
    commodityTypeId: null,
    coverageId: null,
    packagingId: null,
    incoterm: 'CFR',
    currencyId: null,
    overPercent: '0,00',
    reference: '',
    billingVia: 'BROKER',
    budgetMode: 'RATES',
    declaredValue: 'DECLARED',
    clientDiscount: '0,00',
    insurerDiscount: '0,00',
    // Defaults do legado.
    expensePercent: '10,00',
    profitPercent: '10,00',
    standardDiscount: '0,00',
    letterAdditionalPercent: '10,00',
    vesselAdditionalPercent: '0,00',
    irbValue: '0,00',
    taxRateClient: '',
    taxRateInsurer: '',
    irbCurrencyId: null,
    salespersonId: null,
    partnerPercent: '30,00',
    brokerPercent: '0,00',
    salespersonPercent: '0,00',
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
    cost: '0,00',
    freight: '0,00',
    taxes: '0,00',
    cifValue: '0,00',
    clientBaseRate: '0,00000',
    clientExtraRate: '0,00000',
    clientWarRate: '0,00000',
    insurerBaseRate: '0,00000',
    insurerExtraRate: '0,00000',
    insurerWarRate: '0,00000',
    minimumPremium: '0,00',
    // O agravo é preenchido a partir dos Parâmetros assim que eles carregam
    // (ver useQuoteForm → usePayableDiscountDefault).
    payableDiscountPercent: '0,00',
  };
}

/** Converte o formulário no payload que o backend espera. */
export function toPayload(values: QuoteFormValues) {
  const n = (v: string) => parseNumber(v || '0');

  return {
    kind: values.kind,
    modal: values.modal,
    issueDate: values.issueDate || undefined,
    pendingLimitDate: values.pendingLimitDate || undefined,
    policyId: values.policyId ?? undefined,
    insurerId: values.insurerId ?? undefined,
    clientId: values.clientId ?? undefined,
    partnerId: values.partnerId ?? undefined,
    singleProvisional: values.singleProvisional,
    contactName: values.contactName || undefined,
    contactPhone: values.contactPhone || undefined,
    contactEmail: values.contactEmail || undefined,

    originCountryId: values.originCountryId ?? undefined,
    originStateName: values.originStateName || undefined,
    originCityName: values.originCityName || undefined,
    originPortId: values.originPortId ?? undefined,
    departureForecast: values.departureForecast || undefined,

    destinationCountryId: values.destinationCountryId ?? undefined,
    destinationStateName: values.destinationStateName || undefined,
    destinationCityName: values.destinationCityName || undefined,
    destinationPortId: values.destinationPortId ?? undefined,

    commodityDescription: values.commodityDescription || undefined,
    notes: values.notes || undefined,
    internalNotes: values.internalNotes || undefined,
    cargoCondition: values.cargoCondition,
    ncm: values.ncm || undefined,
    brand: values.brand || undefined,
    weightKg: n(values.weightKg),
    invoiceNumber: values.invoiceNumber || undefined,
    commodityTypeId: values.commodityTypeId ?? undefined,
    coverageId: values.coverageId ?? undefined,
    packagingId: values.packagingId ?? undefined,

    incoterm: values.incoterm,
    currencyId: values.currencyId ?? undefined,
    overPercent: n(values.overPercent),
    reference: values.reference || undefined,
    billingVia: values.billingVia,
    budgetMode: values.budgetMode,
    declaredValue: values.declaredValue,

    clientDiscount: n(values.clientDiscount),
    insurerDiscount: n(values.insurerDiscount),
    expensePercent: n(values.expensePercent),
    profitPercent: n(values.profitPercent),
    standardDiscount: n(values.standardDiscount),
    letterAdditionalPercent: n(values.letterAdditionalPercent),
    vesselAdditionalPercent: n(values.vesselAdditionalPercent),
    irbValue: n(values.irbValue),
    taxRateClient: values.taxRateClient.trim() ? n(values.taxRateClient) : undefined,
    taxRateInsurer: values.taxRateInsurer.trim() ? n(values.taxRateInsurer) : undefined,
    irbCurrencyId: values.irbCurrencyId ?? undefined,

    salespersonId: values.salespersonId ?? undefined,
    partnerPercent: n(values.partnerPercent),
    brokerPercent: n(values.brokerPercent),
    salespersonPercent: n(values.salespersonPercent),

    warStrike: values.warStrike,
    machineryStoppage: values.machineryStoppage,
    expensesCovered: values.expensesCovered,
    expectedProfitCovered: values.expectedProfitCovered,
    minimumPremiumApplied: values.minimumPremiumApplied,
    transshipment: values.transshipment,
    creditLetter: values.creditLetter,

    taxImportDuty: values.taxImportDuty,
    taxIpi: values.taxIpi,
    taxIcms: values.taxIcms,
    taxPis: values.taxPis,
    taxCofins: values.taxCofins,

    cost: n(values.cost),
    freight: n(values.freight),
    taxes: n(values.taxes),
    cifValue: n(values.cifValue),
    clientBaseRate: n(values.clientBaseRate),
    clientExtraRate: n(values.clientExtraRate),
    clientWarRate: n(values.clientWarRate),
    insurerBaseRate: n(values.insurerBaseRate),
    insurerExtraRate: n(values.insurerExtraRate),
    insurerWarRate: n(values.insurerWarRate),
    minimumPremium: n(values.minimumPremium),
    payableDiscountPercent: n(values.payableDiscountPercent),
  };
}

/**
 * Recálculo reativo: o legado só recalculava ao clicar "Calcular", então era
 * comum salvar um processo com totais desatualizados.
 */
export function useQuoteCalculation(values: QuoteFormValues) {
  const [result, setResult] = useState<CalculationResult | null>(null);
  const [calculating, setCalculating] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // Só os campos que afetam o cálculo entram na dependência.
  const signature = useMemo(
    () =>
      JSON.stringify([
        values.kind, values.modal, values.currencyId, values.policyId, values.coverageId,
        values.commodityTypeId, values.issueDate,
        values.cost, values.freight, values.taxes, values.incoterm,
        values.irbValue, values.irbCurrencyId, values.taxRateClient, values.taxRateInsurer,
        values.expensePercent, values.profitPercent,
        values.clientBaseRate, values.clientExtraRate, values.clientWarRate,
        values.insurerBaseRate, values.insurerExtraRate, values.insurerWarRate,
        values.minimumPremium, values.vesselAdditionalPercent, values.payableDiscountPercent,
        values.warStrike, values.expensesCovered, values.expectedProfitCovered,
        values.minimumPremiumApplied,
        values.partnerPercent, values.brokerPercent, values.salespersonPercent,
      ]),
    [values],
  );

  const run = useCallback(async () => {
    if (!values.currencyId) {
      setResult(null);
      return;
    }
    setCalculating(true);
    try {
      const { data } = await api.post('/quotes/preview', toPayload(values));
      setResult(data.result as CalculationResult);
    } catch {
      // Erro de cálculo não deve travar a digitação; o resumo apenas não atualiza.
    } finally {
      setCalculating(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(run, 400);
    return () => clearTimeout(timer.current);
  }, [run]);

  return { result, calculating };
}

/**
 * Agravo default do processo.
 *
 * A regra (agravo do cliente, senão o do ramo) vive no backend — aqui só
 * perguntamos qual é, para o operador ver o número antes de salvar e poder
 * sobrescrever. Duplicar a regra no frontend garantiria divergência.
 */
export function usePayableDiscountDefault(
  values: QuoteFormValues,
  set: <K extends keyof QuoteFormValues>(key: K, value: QuoteFormValues[K]) => void,
  enabled: boolean,
) {
  const { data } = useQuery({
    queryKey: ['payable-discount', values.kind, values.clientId],
    queryFn: async () => {
      const { data } = await api.get('/quotes/payable-discount', {
        params: { kind: values.kind, clientId: values.clientId ?? undefined },
      });
      return data as { percent: number };
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });

  const percent = data?.percent;

  useEffect(() => {
    if (!enabled || percent === undefined) return;
    set('payableDiscountPercent', formatRate(percent));
    // Reage à troca de ramo/cliente e à resposta do servidor, não a cada tecla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, percent]);
}

type ClientDefaults = Partial<Record<keyof QuoteFormValues, string | number | boolean>>;

/**
 * Perfil do cliente: ao escolher o cliente numa cotação nova (à mão ou pelo
 * "Puxar do SIGRA"), preenche apólice, parceiro, taxas, coberturas, impostos
 * segurados, comissões e destino com o que valeu na última cotação dele — no
 * legado esses campos se repetiam em praticamente todo processo do cliente.
 * Os campos do processo (valores, peso, NCM…) nunca fazem parte do perfil.
 */
export function useClientDefaults(
  values: QuoteFormValues,
  set: <K extends keyof QuoteFormValues>(key: K, value: QuoteFormValues[K]) => void,
  enabled: boolean,
) {
  const [partnerLabel, setPartnerLabel] = useState<string | null>(null);
  const [appliedFor, setAppliedFor] = useState<string | null>(null);
  // O que o perfil anterior preencheu — ao trocar de cliente, esses campos podem
  // ser substituídos pelo novo perfil; o resto (SIGRA, digitação) não.
  const fromProfile = useRef<Partial<Record<keyof QuoteFormValues, unknown>>>({});
  const clientId = values.clientId;

  const { data } = useQuery({
    queryKey: ['client-defaults', values.kind, clientId],
    queryFn: async () => {
      const { data } = await api.get('/quotes/client-defaults', {
        params: { kind: values.kind, clientId },
      });
      return data as { defaults: ClientDefaults | null; labels: { partner?: string | null } };
    },
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });

  useEffect(() => {
    if (!enabled || !clientId || !data || appliedFor === clientId) return;
    setAppliedFor(clientId);
    if (!data.defaults) return;

    const blank = emptyQuote(values.kind);
    const filled: Partial<Record<keyof QuoteFormValues, unknown>> = {};
    for (const [key, value] of Object.entries(data.defaults) as Array<
      [keyof QuoteFormValues, string | number | boolean]
    >) {
      if (!(key in blank)) continue;
      // Só preenche o que ainda está vazio (ou veio do perfil anterior).
      const current = values[key];
      const untouched = current === blank[key] || current === fromProfile.current[key];
      if (!untouched) continue;

      let next: QuoteFormValues[typeof key];
      if (typeof value === 'number') {
        // Mesmas casas decimais do campo vazio: taxas com 5, valores e % com 2.
        const template = String(blank[key] ?? '');
        const digits = template === '' ? 5 : (template.split(',')[1]?.length ?? 2);
        next = formatMoney(value, digits) as never;
      } else {
        next = value as never;
      }
      set(key, next);
      filled[key] = next;
    }
    fromProfile.current = filled;
    setPartnerLabel(data.labels.partner ?? null);
    toast.info('Preenchido com o perfil do cliente: apólice, parceiro, taxas, coberturas e comissões da última cotação dele.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, clientId, data]);

  return {
    /** Nome do parceiro preenchido pelo perfil, para o combobox exibir. */
    partnerLabel,
    /** `true` depois que o perfil do cliente atual foi aplicado. */
    applied: !!data?.defaults && appliedFor === clientId,
  };
}
