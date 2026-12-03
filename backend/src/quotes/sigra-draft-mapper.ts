import type { Incoterm, Modal, QuoteKind } from '@prisma/client';
import type { SigraAgencyProcess, SigraFullProcess } from '../sigra/sigra-process.types';
import { money } from '../common/money';

/**
 * Tradução dos dados do SIGRA em sugestões para o formulário de cotação.
 * Função pura — os ids do nosso banco (cliente, moeda, país, porto) são
 * resolvidos depois pelo `QuotesService`, a partir das chaves que vêm aqui
 * (CNPJ, sigla ISO, UN/LOCODE, nome do país). Mapeamento: docs/21.
 */

export interface QuoteSigraDraft {
  sigraId: string;
  kind: QuoteKind;
  /** Sugestões para o formulário — tudo editável, nada é gravado sozinho. */
  suggestion: {
    modal: Modal | null;
    incoterm: Incoterm | null;
    weightKg: number | null;
    ncm: string | null;
    invoiceNumber: string | null;
    commodityDescription: string | null;
    /** Valor da mercadoria na moeda do processo (importação: FOB estrangeiro). */
    cost: number | null;
    freight: number | null;
    /**
     * Impostos na moeda do processo. O mapper sempre devolve `null`: quem preenche é o
     * `QuotesService`, e só quando o perfil do cliente diz que ele segura impostos
     * (ver `taxesInCurrency`).
     */
    taxes: number | null;
    /** "<código Pinho>  <id SIGRA>", o formato que a referência já usa no legado. */
    reference: string | null;
    /** Resolvidos pelo `QuotesService`. */
    clientId: string | null;
    currencyId: string | null;
    originCountryId: string | null;
    originPortId: string | null;
    destinationCountryId: string | null;
    originCityName: string | null;
    destinationCityName: string | null;
    destinationStateName: string | null;
    /** Exportação: previsão de saída = data de embarque do agenciamento. */
    departureForecast: string | null;
    /** Importação: "MaterialUsado" em algum item → USED; senão NEW (null sem itens). */
    cargoCondition: 'NEW' | 'USED' | null;
    /** Resolvido pelo `QuotesService` a partir de `keys.destinationPortHints`. */
    destinationPortId: string | null;
  };
  /** Chaves para resolver os ids acima — não vão para o formulário. */
  keys: {
    clientDocument: string | null;
    currencyCode: string | null;
    originLocode: string | null;
    destinationCountryName: string | null;
    /** Importação: o destino é sempre o Brasil. */
    destinationCountryIso2: string | null;
    /** Exportação: a origem é sempre o Brasil. */
    originCountryIso2: string | null;
    /** Nome do porto de embarque (`"CNNSA - NANSHA"` → `"NANSHA"`), para cadastrá-lo se faltar. */
    originPortName: string | null;
    /**
     * Importação: textos para achar o porto/aeroporto de destino no cadastro, em ordem
     * de preferência — URF de chegada, depois o recinto.
     */
    destinationPortHints: string[];
  };
  /** Só informativo — exibir ao operador, nunca gravar direto num campo. */
  info: {
    clientName: string | null;
    documentNumber: string | null;
    ceMercante: string | null;
    departureDate: string | null;
    arrivalDate: string | null;
    vessel: string | null;
    origin: string | null;
    destination: string | null;
    exporterName: string | null;
    /**
     * Câmbio do próprio processo no SIGRA — NÃO aplicar como câmbio da cotação:
     * é a exceção da tarefa 49, sem decisão de negócio.
     */
    exchangeRate: number | null;
    /** Moeda da fatura (ISO) e o câmbio dela no processo — usados para converter os impostos. */
    currencyCode: string | null;
    processRate: number | null;
    /**
     * Impostos do processo no SIGRA, em R$. No legado só alguns clientes seguram impostos
     * (Multi Mercantes 0/37 processos, FRESNOMAQ 230/231) e o valor entra na moeda do
     * processo — por isso a conversão pela taxa do próprio processo.
     */
    taxes: SigraTaxes | null;
    /** `true` quando o campo Impostos foi preenchido pelo perfil do cliente. */
    taxesFromProfile: boolean;
  };
  /** O que o SIGRA não tem e o operador precisa preencher. */
  missing: string[];
}

export interface SigraTaxes {
  ii: number | null;
  ipi: number | null;
  pis: number | null;
  cofins: number | null;
  /** `null` quando a consulta do ICMS por item não trouxe valor. */
  icms: number | null;
  totalBrl: number;
  /** Total convertido para a moeda do processo (`processRate`). */
  totalInCurrency: number | null;
}

export type TaxFlags = Record<'ii' | 'ipi' | 'pis' | 'cofins' | 'icms', boolean>;

/**
 * Soma só os impostos que o cliente segura e converte de R$ para a moeda do processo.
 * `null` quando nenhum está marcado ou não há câmbio.
 */
export function taxesInCurrency(
  taxes: SigraTaxes | null,
  flags: TaxFlags,
  processRate: number | null,
): number | null {
  if (!taxes || !processRate) return null;
  const keys = (Object.keys(flags) as Array<keyof TaxFlags>).filter((k) => flags[k]);
  if (keys.length === 0) return null;
  const brl = keys.reduce((acc, k) => acc + (taxes[k] ?? 0), 0);
  return money(brl / processRate);
}

/**
 * Câmbio da moeda da fatura no processo (R$ por unidade): `vl_fob` ÷ `vl_fob_ext`.
 * Vale para qualquer moeda — no 1935396 dá 5,6143, igual à `vl_taxa_dolar`. Sem os
 * dois valores, cai na taxa do dólar quando a moeda é USD.
 */
export function processRateOf(
  fobBrl: number | null,
  fobForeign: number | null,
  currencyCode: string | null,
  dollarRate: number | null,
): number | null {
  if (fobBrl && fobForeign) return fobBrl / fobForeign;
  return currencyCode === 'USD' ? dollarRate : null;
}

/** `"SANTIAGO DE CHILE"` → `"Santiago De Chile"`; vazio → `null`. */
function cityFromText(text: string | null | undefined): string | null {
  const t = text?.trim();
  if (!t) return null;
  return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** No máximo três itens distintos — a lista completa da DUIMP não cabe num certificado. */
export function summarizeItems(names: string[]): string | null {
  const distinct = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  if (distinct.length === 0) return null;
  if (distinct.length <= 3) return distinct.join(' / ');
  return `${distinct.slice(0, 3).join(' / ')} e mais ${distinct.length - 3} itens`;
}

/** `global.sx_modal.id` → nosso `Modal`. 5 ("Meios próprios") não tem equivalente. */
const SIGRA_MODAL: Record<string, Modal> = {
  '1': 'SEA',
  '2': 'ROAD',
  '3': 'AIR',
  '7': 'RAIL',
};

const INCOTERMS = new Set<string>([
  'EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DAT', 'DDU', 'DDP', 'CI', 'DPU', 'OCV',
]);

export function modalFromSigra(modalId: string | null): Modal | null {
  return modalId ? (SIGRA_MODAL[modalId] ?? null) : null;
}

export function incotermFromSigra(code: string | null): Incoterm | null {
  const normalized = code?.trim().toUpperCase() ?? '';
  return INCOTERMS.has(normalized) ? (normalized as Incoterm) : null;
}

/**
 * Extrai o id do processo SIGRA de uma referência no formato do legado
 * (`FRES0579/26  1927944`, `KLE 116/2026  1925212`, `1935396`). O id é o
 * `pinho.processo.id`, um número de 7 dígitos (docs/21, rodada 8). Devolve o
 * último encontrado, que é onde o legado costuma colocá-lo.
 */
export function extractSigraId(text: string | null | undefined): number | null {
  if (!text) return null;
  const matches = text.match(/(?<!\d)[12]\d{6}(?!\d)/g);
  return matches ? Number(matches[matches.length - 1]) : null;
}

/** "MaterialUsado" em qualquer item → USED; itens só novos/encomenda → NEW; sem dado → null. */
export function cargoConditionOf(items: Array<{ condicaoMercadoria?: string | null }>): 'NEW' | 'USED' | null {
  const values = items.map((i) => i.condicaoMercadoria?.trim().toLowerCase()).filter(Boolean);
  if (values.length === 0) return null;
  return values.some((v) => v!.includes('usado')) ? 'USED' : 'NEW';
}

const normalize = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/**
 * Acha o porto/aeroporto do cadastro cujo nome aparece no texto da Receita
 * (URF ou recinto). Do nome do cadastro tira o prefixo ("Porto de", "Aeroporto do")
 * e usa o núcleo e o que estiver entre parênteses: "Aeroporto de Curitiba (Afonso Pena)"
 * casa com "CURITIBA" ou "AFONSO PENA". Testa os textos em ordem; vence o termo mais longo.
 */
export function matchPortByName<T extends { id: string; name: string }>(
  hints: string[],
  ports: T[],
): T | null {
  const terms = ports.flatMap((port) => {
    const [core, inParens] = port.name.split('(');
    return [core, inParens?.replace(')', '')]
      .filter((t): t is string => Boolean(t))
      .map((t) => normalize(t).replace(/^(AERO)?PORTO (DE |DO |DA |DOS |DAS )?/, '').trim())
      .filter((t) => t.length >= 4)
      .map((term) => ({ term, port }));
  });
  for (const hint of hints) {
    const text = ` ${normalize(hint)} `;
    const found = terms
      .filter(({ term }) => text.includes(` ${term} `))
      .sort((a, b) => b.term.length - a.term.length)[0];
    if (found) return found.port;
  }
  return null;
}

const toNumber = (value: string | null | undefined): number | null =>
  value === null || value === undefined || value === '' ? null : Number(value);

const digits = (value: string | null) => value?.replace(/\D/g, '') || null;

function referenceFor(codigo: string | null, sigraId: string) {
  return codigo ? `${codigo}  ${sigraId}` : sigraId;
}

/** Importação — `pinho.imp_processo` e satélites. */
export function mapSigraToQuoteDraft(data: SigraFullProcess): QuoteSigraDraft {
  const { summary, additions, items } = data;
  if (!summary) {
    throw new Error('mapSigraToQuoteDraft chamado sem summary.');
  }

  const ncm = additions[0]?.ncm ?? null;
  const commodityDescription = summarizeItems(
    items.map((item) => item.denominacao).filter((v): v is string => Boolean(v)),
  );

  const currencyCode = summary.currencyCode?.trim().toUpperCase() || null;
  const dollarRate = toNumber(summary.vlTaxaDolar);
  const processRate = processRateOf(
    toNumber(summary.vlFob), toNumber(summary.vlFobExt), currencyCode, dollarRate,
  );
  const parts = {
    ii: toNumber(summary.vlIi),
    ipi: toNumber(summary.vlIpi),
    pis: toNumber(summary.vlPis),
    cofins: toNumber(summary.vlCofins),
    icms: toNumber(data.icmsTotal),
  };
  const hasTaxes = Object.values(parts).some((v) => v !== null && v !== 0);
  const allFlags: TaxFlags = { ii: true, ipi: true, pis: true, cofins: true, icms: true };
  const taxes: SigraTaxes | null = hasTaxes
    ? {
        ...parts,
        totalBrl: money(Object.values(parts).reduce<number>((acc, v) => acc + (v ?? 0), 0)),
        totalInCurrency: null,
      }
    : null;
  if (taxes) taxes.totalInCurrency = taxesInCurrency(taxes, allFlags, processRate);

  const modal =
    modalFromSigra(summary.modalId) ?? (/awb/i.test(summary.tipoConhecimento ?? '') ? 'AIR' : null);
  const [locodePart, ...portNameParts] = (summary.localEmbarque ?? '').split(' - ');
  const locode = locodePart?.trim().toUpperCase() ?? '';
  const originPortName = portNameParts.join(' - ').trim() || null;

  const missing: string[] = [];
  if (!summary.clientDocument) missing.push('Cliente');
  if (!summary.currencyCode) missing.push('Moeda');
  if (summary.vlFobExt === null) missing.push('Valor da mercadoria');

  return {
    sigraId: summary.id,
    kind: 'IMPORT',
    suggestion: {
      modal,
      incoterm: incotermFromSigra(summary.incotermCode),
      weightKg: toNumber(summary.pesoBruto),
      ncm,
      invoiceNumber: summary.invoiceNumber ?? items[0]?.numeroInvoice ?? null,
      commodityDescription,
      cost: toNumber(summary.vlFobExt),
      freight: toNumber(summary.vlFreteExt),
      taxes: null,
      reference: referenceFor(summary.codigo, summary.id),
      clientId: null,
      currencyId: null,
      originCountryId: null,
      originPortId: null,
      destinationCountryId: null,
      originCityName: null,
      destinationCityName: null,
      destinationStateName: null,
      departureForecast: null,
      cargoCondition: cargoConditionOf(items),
      destinationPortId: null,
    },
    keys: {
      clientDocument: digits(summary.clientDocument),
      currencyCode,
      originLocode: /^[A-Z]{5}$/.test(locode) ? locode : null,
      destinationCountryName: null,
      destinationCountryIso2: 'BR',
      originCountryIso2: null,
      originPortName,
      destinationPortHints: [summary.urfName, summary.terminalName].filter((v): v is string => Boolean(v)),
    },
    info: {
      clientName: summary.clientName,
      documentNumber: summary.docCarga,
      ceMercante: summary.ceMercante,
      departureDate: summary.dtEmbarque ? new Date(summary.dtEmbarque).toISOString().slice(0, 10) : null,
      arrivalDate: summary.arrivalDate,
      vessel: null,
      origin: summary.localEmbarque,
      destination: summary.terminalName ?? summary.urfName ?? null,
      exporterName: additions[0]?.nome ?? null,
      exchangeRate: dollarRate,
      currencyCode,
      processRate,
      taxes,
      taxesFromProfile: false,
    },
    missing,
  };
}

/**
 * Exportação — `pinho.age_processo` (agenciamento). O SIGRA tem a logística,
 * mas não o valor da mercadoria nem o frete segurado (docs/21, rodada 11):
 * esses ficam para o operador.
 */
export function mapSigraAgencyToQuoteDraft(agency: SigraAgencyProcess): QuoteSigraDraft {
  // "NAIROBI - Quênia" → "Quênia"; "Caucedo" (sem país) → null.
  const destinationParts = agency.destination?.split(' - ') ?? [];
  const destinationCountryName =
    destinationParts.length > 1 ? destinationParts[destinationParts.length - 1].trim() : null;

  // "CURITIBA VIA GUARULHOS" → "Curitiba"; "SANTIAGO DE CHILE - Chile" → "Santiago De Chile".
  const originCityName = cityFromText(agency.origin?.split(/\s+VIA\s+|\s+-\s+/i)[0]);
  const destinationCityName =
    destinationParts.length > 1 ? cityFromText(destinationParts.slice(0, -1).join(' - ')) : null;

  const missing = ['Valor da mercadoria', 'Frete'];
  if (!agency.clientDocument) missing.unshift('Cliente');
  missing.push('Moeda');

  return {
    sigraId: agency.id,
    kind: 'EXPORT',
    suggestion: {
      modal: modalFromSigra(agency.modalId),
      incoterm: incotermFromSigra(agency.incotermCode),
      weightKg: null,
      ncm: null,
      invoiceNumber: agency.clientReference,
      commodityDescription: null,
      cost: null,
      freight: null,
      taxes: null,
      reference: referenceFor(agency.codigo, agency.id),
      clientId: null,
      currencyId: null,
      originCountryId: null,
      originPortId: null,
      destinationCountryId: null,
      originCityName,
      destinationCityName,
      destinationStateName: null,
      departureForecast: agency.departureDate,
      cargoCondition: null,
      destinationPortId: null,
    },
    keys: {
      clientDocument: digits(agency.clientDocument),
      currencyCode: null,
      originLocode: null,
      destinationCountryName,
      destinationCountryIso2: null,
      originCountryIso2: 'BR',
      originPortName: null,
      destinationPortHints: [],
    },
    info: {
      clientName: agency.clientName,
      documentNumber: agency.documentNumber,
      ceMercante: null,
      departureDate: agency.departureDate,
      arrivalDate: agency.arrivalDate,
      vessel:
        [agency.vesselName, agency.voyage].filter(Boolean).join(' · ') ||
        (agency.flight ? `Voo ${agency.flight}` : null),
      origin: agency.origin,
      destination: [agency.destination, agency.finalDestination].filter(Boolean).join(' → ') || null,
      exporterName: null,
      exchangeRate: null,
      currencyCode: null,
      processRate: null,
      taxes: null,
      taxesFromProfile: false,
    },
    missing,
  };
}
