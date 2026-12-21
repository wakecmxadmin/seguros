import {
  automaticReferenceRate,
  automaticSplit,
  calculateEntries,
  checkPolicyRate,
  eligibleForFreeCommission,
  exceedsCap,
  profitInBrl,
  type ClientContext,
  type ClientInput,
  type MovementInput,
  type RuleInput,
} from './commission-calc';

const emptyRule: RuleInput = {
  pctFinder: 0,
  pctConsultant: 0,
  pctManager: 0,
  pctDirector: 0,
  freePctFinder: 0,
  freePctConsultant: 0,
  freePctManager: 0,
  freePctDirector: 0,
  referenceRate: null,
};

const emptyClient: ClientInput = {
  id: 'c1',
  registeredAt: '2026-01-01',
  soldRate: null,
  finderId: null,
  consultantId: null,
  managerId: null,
  directorId: null,
  capExempt: false,
};

const movement: MovementInput = {
  profitBrl: 100,
  diffUsd: null,
  clientPremiumBrl: 1000,
  insurerFxRate: 5.3744,
  insuredValue: 238133.1,
};

const TAX = 0.199;

describe('comissão percentual', () => {
  const ctx = (): ClientContext => ({
    client: { ...emptyClient, consultantId: 'cons', managerId: 'ges', directorId: 'dir' },
    rule: { ...emptyRule, pctConsultant: 0.03, pctManager: 0.005, pctDirector: 0.015 },
  });

  it('aplica o % de cada classificação sobre o Profit líquido de imposto', () => {
    const entries = calculateEntries(movement, ctx(), TAX);
    const liquid = 100 * (1 - TAX);
    expect(entries.map((e) => [e.tier, e.agentId])).toEqual([
      ['CONSULTANT', 'cons'],
      ['MANAGER', 'ges'],
      ['DIRECTOR', 'dir'],
    ]);
    expect(entries[0]!.percentValue).toBeCloseTo(liquid * 0.03, 10);
    expect(entries[1]!.percentValue).toBeCloseTo(liquid * 0.005, 10);
    expect(entries[2]!.percentValue).toBeCloseTo(liquid * 0.015, 10);
    expect(entries[0]!.freeValue).toBe(0);
  });

  it('não gera nada sem regra de comissão para o cliente', () => {
    expect(calculateEntries(movement, { client: ctx().client, rule: null }, TAX)).toEqual([]);
  });

  it('ignora classificação sem comercial vinculado ou com % zerado', () => {
    const c = ctx();
    c.client.managerId = null;
    c.rule!.pctDirector = 0;
    const entries = calculateEntries(movement, c, TAX);
    expect(entries.map((e) => e.tier)).toEqual(['CONSULTANT']);
  });

  it('sem Profit usa Dif USD × câmbio da seguradora', () => {
    expect(profitInBrl({ profitBrl: null, diffUsd: 10, insurerFxRate: 5 })).toBe(50);
    expect(profitInBrl({ profitBrl: 0, diffUsd: 10, insurerFxRate: 5 })).toBe(0);
    expect(profitInBrl({ profitBrl: null, diffUsd: null, insurerFxRate: 5 })).toBe(0);
  });
});

describe('Finder da Fresnomaq', () => {
  const ctx = (): ClientContext => ({
    client: { ...emptyClient, registeredAt: '2026-08-01', finderId: 'finder', capExempt: true },
    rule: { ...emptyRule, pctFinder: 0.3 },
  });

  it('calcula 30% sobre o Prêmio R$ líquido de imposto', () => {
    const [finder] = calculateEntries({ ...movement, clientPremiumBrl: 1000 }, ctx(), TAX);
    expect(finder?.total).toBeCloseTo(1000 * (1 - TAX) * 0.3, 6);
  });

  it('não gera comissão quando o processo não tem Prêmio R$', () => {
    expect(calculateEntries({ ...movement, clientPremiumBrl: 0 }, ctx(), TAX)).toHaveLength(0);
  });
});

describe('comissão livre', () => {
  const ctx = (minimumRate: number): ClientContext => ({
    client: { ...emptyClient, registeredAt: '2026-11-30', soldRate: 0.002, consultantId: 'consultor' },
    // referência gravada quando a taxa mínima ainda era 1,20 %
    rule: { ...emptyRule, referenceRate: 0 },
    minimumRate,
  });

  it('usa a taxa mínima vigente: (0,20% − 0,12%) × Prêmio Líquido', () => {
    const [entry] = calculateEntries({ ...movement, clientPremiumBrl: 402.4 }, ctx(0.0012), TAX);
    expect(entry?.freeValue).toBeCloseTo(402.4 * (1 - TAX) * 0.0008, 6);
  });

  it('não gera comissão livre quando a taxa vendida é menor que a mínima', () => {
    const entries = calculateEntries({ ...movement, clientPremiumBrl: 402.4, profitBrl: 0 }, ctx(0.012), TAX);
    expect(entries).toHaveLength(0);
  });

  it('soma comissão percentual e livre quando o cliente é elegível', () => {
    const c = ctx(0.0012);
    c.rule!.pctConsultant = 0.03;
    const [entry] = calculateEntries({ ...movement, clientPremiumBrl: 402.4 }, c, TAX);
    expect(entry!.percentValue).toBeCloseTo(100 * (1 - TAX) * 0.03, 8);
    expect(entry!.total).toBeCloseTo(entry!.percentValue + entry!.freeValue, 10);
  });

  it('cliente anterior à data de corte não tem comissão livre', () => {
    const c = ctx(0.0012);
    c.client.registeredAt = '2026-08-31';
    expect(calculateEntries(movement, c, TAX)).toEqual([]);
    expect(eligibleForFreeCommission('2026-09-01')).toBe(true);
    expect(eligibleForFreeCommission('2026-08-31')).toBe(false);
    expect(eligibleForFreeCommission(null)).toBe(false);
  });

  it('rateia igualmente entre os comerciais vinculados quando a regra não define rateio', () => {
    const c = ctx(0.0012);
    c.client.managerId = 'gestor';
    const entries = calculateEntries({ ...movement, clientPremiumBrl: 1000 }, c, TAX);
    const total = 1000 * (1 - TAX) * 0.0008;
    expect(entries).toHaveLength(2);
    for (const e of entries) expect(e.freeValue).toBeCloseTo(total / 2, 10);
  });

  it('usa o rateio da regra quando ele soma algo', () => {
    const c = ctx(0.0012);
    c.client.managerId = 'gestor';
    c.rule!.freePctConsultant = 0.7;
    c.rule!.freePctManager = 0.3;
    const entries = calculateEntries({ ...movement, clientPremiumBrl: 1000 }, c, TAX);
    const total = 1000 * (1 - TAX) * 0.0008;
    expect(entries.find((e) => e.tier === 'CONSULTANT')!.freeValue).toBeCloseTo(total * 0.7, 10);
    expect(entries.find((e) => e.tier === 'MANAGER')!.freeValue).toBeCloseTo(total * 0.3, 10);
  });
});

describe('regras de apoio', () => {
  it('taxa de referência automática = taxa vendida − taxa mínima, nunca negativa', () => {
    expect(automaticReferenceRate(0.002, 0.0012)).toBeCloseTo(0.0008, 12);
    expect(automaticReferenceRate(0.001, 0.0012)).toBe(0);
    expect(automaticReferenceRate(null, 0.0012)).toBeNull();
    expect(automaticReferenceRate(0, 0.0012)).toBeNull();
  });

  it('rateio automático divide entre os vinculados', () => {
    const split = automaticSplit({ ...emptyClient, finderId: 'a', directorId: 'b' });
    expect(split).toEqual({ FINDER: 0.5, CONSULTANT: 0, MANAGER: 0, DIRECTOR: 0.5 });
    expect(automaticSplit(emptyClient)).toEqual({ FINDER: 0, CONSULTANT: 0, MANAGER: 0, DIRECTOR: 0 });
  });

  it('teto de 5 % com tolerância de ponto flutuante e exceção', () => {
    expect(exceedsCap(0.05)).toBe(false);
    expect(exceedsCap(0.03 + 0.005 + 0.015)).toBe(false);
    expect(exceedsCap(0.0501)).toBe(true);
    expect(exceedsCap(0.3, true)).toBe(false);
  });
});

describe('conferência de taxa de apólice', () => {
  const mov = { process: 'P1', insurerPayableUsdLoaded: 30, cargoValueUsd: 10000 };

  it('aponta divergência acima de 0,01 ponto percentual', () => {
    const d = checkPolicyRate(mov, 'ACME', 0.004);
    expect(d?.impliedRate).toBeCloseTo(0.003, 12);
    expect(d?.differencePoints).toBeCloseTo(0.001, 12);
  });

  it('tolera diferenças dentro de 0,01 p.p.', () => {
    expect(checkPolicyRate(mov, 'ACME', 0.00295)).toBeNull();
    expect(checkPolicyRate(mov, 'ACME', 0.003)).toBeNull();
  });

  // Igual ao legado: a comparação é `diferença <= 0,0001` em ponto flutuante, então uma
  // diferença de exatamente 0,01 p.p. pode ser apontada por ruído (0,003 − 0,0029 =
  // 0,00010000000000000026). Mantido de propósito para os resultados baterem.
  it('na fronteira exata de 0,01 p.p. o ruído de ponto flutuante vale, como no legado', () => {
    expect(checkPolicyRate(mov, 'ACME', 0.0029)).not.toBeNull();
  });

  it('ignora quando falta taxa da apólice, agravo ou valor da carga', () => {
    expect(checkPolicyRate(mov, 'ACME', null)).toBeNull();
    expect(checkPolicyRate({ ...mov, insurerPayableUsdLoaded: null }, 'ACME', 0.004)).toBeNull();
    expect(checkPolicyRate({ ...mov, cargoValueUsd: 0 }, 'ACME', 0.004)).toBeNull();
  });
});
