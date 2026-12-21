import { Prisma } from '@prisma/client';
import { CommissionClosingService } from './commission-closing.service';

const d = (n: number) => new Prisma.Decimal(n);
const COMPETENCE = new Date('2026-10-01T00:00:00Z');

/** Prisma em memória só com o que o `loadLines` consulta. */
function build(data: { entries: any[]; movements: any[]; agents: any[]; clients: any[] }) {
  const prisma: any = {
    salesCommissionEntry: { findMany: jest.fn(async ({ where }: any) =>
      data.entries.filter((e) => !where.agentId || e.agentId === where.agentId)) },
    salesCommissionMovement: { findMany: jest.fn(async ({ where }: any) =>
      where.id ? data.movements.filter((m) => where.id.in.includes(m.id)) : data.movements) },
    salesAgent: { findMany: jest.fn(async () => data.agents) },
    salesClient: { findMany: jest.fn(async () => data.clients) },
  };
  return new CommissionClosingService(prisma, {} as any, {} as any, {} as any, {} as any);
}

const agents = [
  { id: 'a-fin', fullName: 'Fernanda Finder' },
  { id: 'a-con', fullName: 'Carlos Consultor' },
];
const clients = [
  { id: 'c1', name: 'ACME', soldRate: d(0.002), finderId: 'a-fin' },
  { id: 'c2', name: 'Beta', soldRate: null, finderId: null },
];
const movement = (id: string, clientId: string | null, process: string, profit: number) => ({
  id, clientId, process, reference: `R-${process}`, clientNameInFile: `Arquivo ${process}`,
  clientPremiumBrl: d(1000), clientPremiumUsd: d(200), insuredValue: d(100000),
  insurerFxRate: d(5), receiptFxRate: d(5.5), payableBrl: d(800), profitBrl: d(profit),
});
const entry = (id: string, movementId: string, agentId: string, total: number) => ({
  id, movementId, competence: COMPETENCE, clientId: 'c1', agentId, tier: 'CONSULTANT',
  grossBase: d(100), taxPercent: d(0.199), netBase: d(80.1), appliedPercent: d(0.03),
  percentValue: d(total), freeValue: d(0), total: d(total),
});

describe('CommissionClosingService.loadLines', () => {
  const data = {
    agents,
    clients,
    movements: [
      movement('m1', 'c1', 'P1', 100), // tem comissão do consultor; Finder (Fernanda) sem linha
      movement('m2', 'c2', 'P2', 50), // sem nenhuma comissão → "Sem Vínculo Comercial"
    ],
    entries: [entry('e1', 'm1', 'a-con', 2.4)],
  };

  it('gestor vê a comissão, o processo sem comercial e o Finder zerado', async () => {
    const lines = await build(data).loadLines(COMPETENCE, { all: true, agentId: null });
    const byId = Object.fromEntries(lines.map((l) => [l.id, l]));

    expect(lines).toHaveLength(3);
    expect(byId['e1']).toMatchObject({ agentName: 'Carlos', clientName: 'ACME', process: 'P1', total: 2.4 });
    expect(byId['no-agent-m2']).toMatchObject({
      agentId: null, agentName: 'Sem Vínculo Comercial', total: 0, clientName: 'Beta', profitBrl: 50,
    });
    expect(byId['finder-m1']).toMatchObject({
      agentId: 'a-fin', agentName: 'Fernanda', tier: 'FINDER', total: 0, process: 'P1',
    });
  });

  it('as linhas extras usam o imposto de referência das comissões calculadas', async () => {
    const lines = await build(data).loadLines(COMPETENCE, { all: true, agentId: null });
    const extra = lines.find((l) => l.id === 'no-agent-m2')!;
    expect(extra.taxPercent).toBeCloseTo(0.199, 10);
    expect(extra.netBase).toBeCloseTo(50 * (1 - 0.199), 10);
  });

  it('não repete o Finder quando ele já tem comissão no processo', async () => {
    const withFinder = { ...data, entries: [...data.entries, entry('e2', 'm1', 'a-fin', 5)] };
    const lines = await build(withFinder).loadLines(COMPETENCE, { all: true, agentId: null });
    expect(lines.filter((l) => l.agentId === 'a-fin')).toHaveLength(1);
    expect(lines.find((l) => l.id === 'finder-m1')).toBeUndefined();
  });

  it('o consultor vê só as próprias comissões, sem linhas extras', async () => {
    const lines = await build(data).loadLines(COMPETENCE, { all: false, agentId: 'a-con' });
    expect(lines.map((l) => l.id)).toEqual(['e1']);
  });

  it('usuário sem comercial ligado não vê nada', async () => {
    expect(await build(data).loadLines(COMPETENCE, { all: false, agentId: null })).toEqual([]);
  });

  it('imposto da linha incide sobre o Profit do processo', async () => {
    const [line] = await build(data).loadLines(COMPETENCE, { all: false, agentId: 'a-con' });
    expect(line!.taxValue).toBeCloseTo(100 * 0.199, 10);
  });
});

describe('CommissionClosingService.groupByAgent', () => {
  const service = build({ entries: [], movements: [], agents: [], clients: [] });
  const line = (agentId: string | null, name: string, tier: any, total: number) =>
    ({ agentId, agentName: name, tier, total }) as any;

  it('soma por comercial, ordena do maior para o menor e conta as linhas', () => {
    const groups = service.groupByAgent([
      line('a', 'Ana', 'CONSULTANT', 10),
      line('b', 'Bia', 'MANAGER', 30),
      line('a', 'Ana', 'CONSULTANT', 5),
      line(null, 'Sem Vínculo Comercial', null, 0),
    ]);
    expect(groups.map((g) => [g.name, g.total, g.processes, g.tier])).toEqual([
      ['Bia', 30, 1, 'Gestor'],
      ['Ana', 15, 2, 'Consultor'],
      ['Sem Vínculo Comercial', 0, 1, '—'],
    ]);
  });
});
