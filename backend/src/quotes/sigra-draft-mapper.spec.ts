import {
  extractSigraId,
  incotermFromSigra,
  mapSigraAgencyToQuoteDraft,
  mapSigraToQuoteDraft,
  modalFromSigra,
  summarizeItems,
  cargoConditionOf,
  matchPortByName,
  parseEmbarkation,
  taxesInCurrency,
  processRateOf,
} from './sigra-draft-mapper';
import type { SigraAgencyProcess, SigraProcessSummary } from '../sigra/sigra-process.types';

/** Casos tirados das rodadas de mapeamento do SIGRA (docs/21), com os valores reais. */

describe('extractSigraId', () => {
  it.each([
    ['FRES0579/26  1927944', 1927944],
    ['KLE 116/2026  1925212', 1925212],
    ['1923284   KLE 117/2026', 1923284],
    ['1935396', 1935396],
    ['PO 260172', null],
    ['E26068 - ZD050', null],
    ['PINHO7509 006/2026', null],
    ['', null],
    [null, null],
  ])('%s → %s', (text, expected) => {
    expect(extractSigraId(text as string | null)).toBe(expected);
  });

  it('ignora números maiores que 7 dígitos (CNPJ, CE Mercante)', () => {
    expect(extractSigraId('CE 162605362827511')).toBeNull();
    expect(extractSigraId('06337280000100')).toBeNull();
  });
});

describe('catálogos do SIGRA', () => {
  it('modal por global.sx_modal.id', () => {
    expect(modalFromSigra('1')).toBe('SEA');
    expect(modalFromSigra('3')).toBe('AIR');
    expect(modalFromSigra('2')).toBe('ROAD');
    expect(modalFromSigra('7')).toBe('RAIL');
    expect(modalFromSigra('5')).toBeNull(); // meios próprios
    expect(modalFromSigra(null)).toBeNull();
  });

  it('incoterm pelo código, inclusive DPU e OCV', () => {
    expect(incotermFromSigra('CIP')).toBe('CIP');
    expect(incotermFromSigra(' fob ')).toBe('FOB');
    expect(incotermFromSigra('DPU')).toBe('DPU');
    expect(incotermFromSigra('OCV')).toBe('OCV');
    expect(incotermFromSigra('XYZ')).toBeNull();
  });
});

const summary = (overrides: Partial<SigraProcessSummary> = {}): SigraProcessSummary => ({
  id: '1935396',
  cdDi: null, tipoServico: null, statusRegistro: null,
  docCarga: 'HRY26900757', docCargaMaster: null, tipoConhecimento: 'BL',
  localEmbarque: 'CNTAO - TSINGTAO',
  dtRegistro: null, dtEmbarque: new Date('2026-09-27T04:00:00Z'), dtPresencaCarga: null,
  dtChegadaBrasil: null, dtLiberacao: null, dtParametrizacao: null, dtInicioDesova: null, dtFimDesova: null,
  pesoBruto: '1500.5', pesoLiquido: null,
  vlFretePrepaidExt: null, vlFreteCollectExt: null, vlFrete: null, vlFreteExt: '820',
  vlFob: null, vlFobExt: '12345.67', vlSeguro: null, vlSeguroExt: null, vlSiscomex: null,
  vlTaxasCapatazia: null, vlTaxasDiversas: null, vlAduaneiroBrl: null, vlAduaneiroExt: null,
  vlTaxaDolar: '5.8', vlIi: '100', vlIpi: '50', vlPis: null, vlCofins: '10',
  ceMercante: '162605366288445', avaria: null,
  codigo: '260174',
  clientDocument: '04.049.640/0001-00',
  clientName: 'MULTI MERCANTES LTDA',
  modalId: '1',
  currencyCode: 'usd',
  incotermCode: 'FOB',
  invoiceNumber: '26empalux0608',
  arrivalDate: '2026-11-11',
  ...overrides,
});

describe('mapSigraToQuoteDraft (importação)', () => {
  const draft = mapSigraToQuoteDraft({ summary: summary(), additions: [], items: [], containers: [] });

  it('sugere modal, incoterm, invoice e a referência no formato do legado', () => {
    expect(draft.kind).toBe('IMPORT');
    expect(draft.suggestion.modal).toBe('SEA');
    expect(draft.suggestion.incoterm).toBe('FOB');
    expect(draft.suggestion.invoiceNumber).toBe('26empalux0608');
    expect(draft.suggestion.reference).toBe('260174  1935396');
  });

  it('passa as chaves para resolver cliente, moeda e porto', () => {
    expect(draft.keys.clientDocument).toBe('04049640000100');
    expect(draft.keys.currencyCode).toBe('USD');
    expect(draft.keys.originLocode).toBe('CNTAO');
  });

  it('valores e chegada', () => {
    expect(draft.suggestion.cost).toBe(12345.67);
    expect(draft.suggestion.freight).toBe(820);
    expect(draft.info.arrivalDate).toBe('2026-11-11');
    expect(draft.info.documentNumber).toBe('HRY26900757');
    expect(draft.missing).toEqual([]);
  });

  it('impostos do SIGRA (R$) não preenchem o campo — só viram informação convertida', () => {
    // Processo real 1935396: II+IPI+PIS+COFINS = R$ 354.484,87, câmbio 5,6143, cliente não segura impostos.
    const real = mapSigraToQuoteDraft({
      summary: summary({
        vlTaxaDolar: '5.61430', vlIi: '145242.94', vlIpi: '101757.68', vlPis: '19209.95', vlCofins: '88274.30',
      }),
      additions: [], items: [], containers: [],
    });
    expect(real.suggestion.taxes).toBeNull();
    expect(real.info.taxes?.totalBrl).toBe(354484.87);
    expect(real.info.taxes?.totalInCurrency).toBe(63139.64);
    expect(real.info.taxes?.icms).toBeNull();
  });

  it('soma o ICMS por item quando vier', () => {
    const withIcms = mapSigraToQuoteDraft({
      summary: summary(), additions: [], items: [], containers: [], icmsTotal: '40',
    });
    expect(withIcms.info.taxes?.icms).toBe(40);
    expect(withIcms.info.taxes?.totalBrl).toBe(200);
  });

  it('converte impostos de outra moeda pelo câmbio da fatura', () => {
    const eur = mapSigraToQuoteDraft({
      summary: summary({ currencyCode: 'EUR', vlFob: '64000', vlFobExt: '10000' }),
      additions: [], items: [], containers: [],
    });
    expect(eur.info.processRate).toBe(6.4);
    expect(eur.info.taxes?.totalInCurrency).toBe(25);
  });

  it('importação: destino Brasil e nome do porto de embarque', () => {
    expect(draft.keys.destinationCountryIso2).toBe('BR');
    expect(draft.keys.originPortName).toBe('TSINGTAO');
  });

  it('cai no tipo de conhecimento quando o modal não vem', () => {
    const air = mapSigraToQuoteDraft({
      summary: summary({ modalId: null, tipoConhecimento: 'AWB' }),
      additions: [], items: [], containers: [],
    });
    expect(air.suggestion.modal).toBe('AIR');
  });

  it('avisa o que falta', () => {
    const empty = mapSigraToQuoteDraft({
      summary: summary({ clientDocument: null, currencyCode: null, vlFobExt: null }),
      additions: [], items: [], containers: [],
    });
    expect(empty.missing).toEqual(['Cliente', 'Moeda', 'Valor da mercadoria']);
  });
});

const agency = (overrides: Partial<SigraAgencyProcess> = {}): SigraAgencyProcess => ({
  id: '1921824',
  codigo: 'Pi/2264/26',
  clientDocument: '05445030000125',
  clientName: 'Kalay do Brasil Ltda',
  clientReference: 'KLE 109/2026',
  incotermCode: 'CIP',
  modalId: '3',
  cargoType: 'Aéreo',
  origin: 'CURITIBA VIA GUARULHOS',
  destination: 'NAIROBI - Quênia',
  finalDestination: null,
  vesselName: null,
  voyage: null,
  flight: 'LH6965S',
  documentNumber: '020-03846533',
  departureDate: '2026-10-15',
  arrivalDate: '2026-10-21',
  dueNumber: null,
  ...overrides,
});

describe('mapSigraAgencyToQuoteDraft (exportação)', () => {
  const draft = mapSigraAgencyToQuoteDraft(agency());

  it('traz a logística e a referência do cliente como fatura', () => {
    expect(draft.kind).toBe('EXPORT');
    expect(draft.suggestion.modal).toBe('AIR');
    expect(draft.suggestion.incoterm).toBe('CIP');
    expect(draft.suggestion.invoiceNumber).toBe('KLE 109/2026');
    expect(draft.suggestion.reference).toBe('Pi/2264/26  1921824');
    expect(draft.keys.destinationCountryName).toBe('Quênia');
    expect(draft.info.vessel).toBe('Voo LH6965S');
    expect(draft.info.documentNumber).toBe('020-03846533');
  });

  it('origem Brasil, cidades e previsão de saída', () => {
    expect(draft.keys.originCountryIso2).toBe('BR');
    expect(draft.suggestion.originCityName).toBe('Curitiba');
    expect(draft.suggestion.destinationCityName).toBe('Nairobi');
    expect(draft.suggestion.departureForecast).toBe('2026-10-15');
  });

  it('não inventa valor de mercadoria nem frete: o SIGRA não tem', () => {
    expect(draft.suggestion.cost).toBeNull();
    expect(draft.suggestion.freight).toBeNull();
    expect(draft.missing).toEqual(['Valor da mercadoria', 'Frete', 'Moeda']);
  });

  it('marítimo: navio e viagem; destino sem país não resolve país', () => {
    const sea = mapSigraAgencyToQuoteDraft(
      agency({ modalId: '1', destination: 'Caucedo', vesselName: 'COSTA RICA EXPRESS', voyage: '2632N', flight: null }),
    );
    expect(sea.suggestion.modal).toBe('SEA');
    expect(sea.info.vessel).toBe('COSTA RICA EXPRESS · 2632N');
    expect(sea.keys.destinationCountryName).toBeNull();
  });
});

describe('taxesInCurrency (perfil do cliente)', () => {
  const taxes = {
    ii: 100, ipi: 50, pis: null, cofins: 10, icms: 40, totalBrl: 200, totalInCurrency: null,
  };
  const none = { ii: false, ipi: false, pis: false, cofins: false, icms: false };

  it('soma só os impostos que o cliente segura', () => {
    expect(taxesInCurrency(taxes, { ...none, ii: true, icms: true }, 5)).toBe(28);
  });

  it('cliente que não segura impostos: nada', () => {
    expect(taxesInCurrency(taxes, none, 5)).toBeNull();
  });

  it('sem câmbio, sem conversão', () => {
    expect(taxesInCurrency(taxes, { ...none, ii: true }, null)).toBeNull();
  });

  it('câmbio do processo em qualquer moeda: vl_fob ÷ vl_fob_ext', () => {
    // 1935396: 738.733,19 ÷ 131.580,64 = 5,6143 (= vl_taxa_dolar)
    expect(processRateOf(738733.19, 131580.64, 'USD', 5.6143)).toBeCloseTo(5.6143, 4);
    expect(processRateOf(140000, 22500, 'EUR', 5.6)).toBeCloseTo(6.2222, 4);
    expect(processRateOf(null, null, 'USD', 5.6143)).toBe(5.6143);
    expect(processRateOf(null, null, 'EUR', 5.6143)).toBeNull();
  });
});

describe('summarizeItems', () => {
  it('até três itens distintos, o resto vira contagem', () => {
    expect(summarizeItems(['A', 'B', 'A'])).toBe('A / B');
    expect(summarizeItems(['A', 'B', 'C', 'D', 'E'])).toBe('A / B / C e mais 2 itens');
    expect(summarizeItems([])).toBeNull();
  });
});

describe('cargoConditionOf', () => {
  it('marca usada quando algum item é MaterialUsado', () => {
    expect(cargoConditionOf([{ condicaoMercadoria: 'MaterialNovo' }, { condicaoMercadoria: 'MaterialUsado' }])).toBe('USED');
    expect(cargoConditionOf([{ condicaoMercadoria: 'MaterialNovo' }, { condicaoMercadoria: 'BemEncomenda' }])).toBe('NEW');
    expect(cargoConditionOf([{ condicaoMercadoria: null }, {}])).toBeNull();
  });
});

describe('matchPortByName', () => {
  // Os portos brasileiros do cadastro (19), com os textos reais de URF/recinto do SIGRA.
  const ports = [
    'Porto de Santos', 'Porto de Paranaguá', 'Porto de Itajaí', 'Porto de Navegantes',
    'Porto de Rio Grande', 'Porto de Itapoá', 'Porto do Rio de Janeiro', 'Porto de Vitória',
    'Porto de Suape', 'Porto de Salvador', 'Porto de Manaus', 'Aeroporto de Guarulhos',
    'Aeroporto de Viracopos', 'Aeroporto de Curitiba (Afonso Pena)', 'Aeroporto do Galeão',
    'Aeroporto de Confins', 'Aeroporto de Porto Alegre', 'Aeroporto de Manaus (Eduardo Gomes)',
    'Aeroporto de Recife',
  ].map((name, i) => ({ id: String(i), name }));
  const match = (...hints: string[]) => matchPortByName(hints, ports)?.name ?? null;

  it('casa URF e recinto do SIGRA, sem acento', () => {
    expect(match('AEROPORTO INTERNACIONAL DE VIRACOPOS')).toBe('Aeroporto de Viracopos');
    expect(match('CONCESSIONÁRIA DO AEROPORTO INTERNACIONAL DE GUARULHOS S/A')).toBe('Aeroporto de Guarulhos');
    expect(match('TCP - TERMINAL DE CONTEINERES DE PARANAGUA S/A')).toBe('Porto de Paranaguá');
    expect(match('AEROPORTO INTERNACIONAL AFONSO PENA')).toBe('Aeroporto de Curitiba (Afonso Pena)');
  });

  it('respeita a ordem das dicas: a URF de chegada vence o recinto', () => {
    expect(match('AEROPORTO INTERNACIONAL DE VIRACOPOS', 'CONCESSIONÁRIA DO AEROPORTO INTERNACIONAL DE GUARULHOS S/A'))
      .toBe('Aeroporto de Viracopos');
    expect(match('ALFANDEGA XYZ', 'TCP - TERMINAL DE CONTEINERES DE PARANAGUA S/A')).toBe('Porto de Paranaguá');
  });

  it('não casa "PORTO" solto nem texto desconhecido', () => {
    expect(match('PORTO SECO DE FOZ DO IGUACU')).toBeNull();
    expect(match()).toBeNull();
  });
});

describe('mapSigraAgencyToQuoteDraft (agenciamento de importação)', () => {
  // 1903735 — Age do Brasil, LCL Ningbo → Santos, frete 648,27 USD no legado.
  const draft = mapSigraAgencyToQuoteDraft(
    agency({
      direction: 'IMPORT',
      modalId: '1',
      cargoType: 'LCL',
      incotermCode: 'FOB',
      origin: 'NINGBO',
      destination: 'SANTOS',
      originCountryName: 'China',
      currencyCode: 'USD',
      freightSold: '648.27000',
      flight: null,
      vesselName: 'EVER FIT',
      voyage: 'VFIT0027W',
    }),
  );

  it('vira cotação de importação, com destino Brasil e porto pelo texto', () => {
    expect(draft.kind).toBe('IMPORT');
    expect(draft.keys.destinationCountryIso2).toBe('BR');
    expect(draft.keys.originCountryIso2).toBeNull();
    expect(draft.keys.originCountryName).toBe('China');
    expect(draft.keys.destinationPortHints).toEqual(['SANTOS']);
    expect(draft.suggestion.originCityName).toBe('Ningbo');
    expect(draft.suggestion.destinationCityName).toBeNull();
    expect(draft.suggestion.departureForecast).toBeNull();
  });

  it('frete vendido e moeda do agenciamento; só falta o valor da mercadoria', () => {
    expect(draft.suggestion.freight).toBe(648.27);
    expect(draft.keys.currencyCode).toBe('USD');
    expect(draft.missing).toEqual(['Valor da mercadoria']);
    expect(draft.info.vessel).toBe('EVER FIT · VFIT0027W');
  });

  it('na exportação o frete vendido não é usado', () => {
    const exp = mapSigraAgencyToQuoteDraft(agency({ freightSold: '711.20000', currencyCode: 'USD' }));
    expect(exp.suggestion.freight).toBeNull();
    expect(exp.missing).toEqual(['Valor da mercadoria', 'Frete']);
  });
});

describe('parseEmbarkation', () => {
  it('marítimo com UN/LOCODE', () => {
    expect(parseEmbarkation('CNTAO - TSINGTAO')).toEqual({ locode: 'CNTAO', iata: null, portName: 'TSINGTAO', countryName: null });
  });
  it('aéreo com IATA, nome e país (textos reais do SIGRA)', () => {
    expect(parseEmbarkation('KUL - Kuala Lumpur Intl - Malasia')).toEqual({
      locode: null, iata: 'KUL', portName: 'Kuala Lumpur Intl', countryName: 'Malasia',
    });
    expect(parseEmbarkation('MIA - Estados Unidos')).toEqual({
      locode: null, iata: 'MIA', portName: null, countryName: 'Estados Unidos',
    });
  });
  it('vazio ou fora do padrão', () => {
    expect(parseEmbarkation(null).locode).toBeNull();
    expect(parseEmbarkation('NINGBO').iata).toBeNull();
  });
});
