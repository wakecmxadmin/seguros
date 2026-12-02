import { Prisma } from '@prisma/client';
import { pickClientDefaults, readClientDefaults } from './client-defaults';

describe('perfil de cotação do cliente', () => {
  it('guarda só os campos do perfil — nada do que é do processo', () => {
    const picked = pickClientDefaults({
      policyId: 'p1', partnerId: 'x', clientBaseRate: 0.08, warStrike: true, taxIcms: false,
      cost: 131580.64, freight: 31200, reference: '260174  1935396', commodityDescription: 'LED',
      contactName: '', insurerId: null,
    });
    expect(picked).toEqual({
      policyId: 'p1', partnerId: 'x', clientBaseRate: 0.08, warStrike: true, taxIcms: false,
    });
  });

  it('converte Decimal do Prisma em número', () => {
    expect(pickClientDefaults({ partnerPercent: new Prisma.Decimal('30') })).toEqual({ partnerPercent: 30 });
  });

  it('lê por ramo e trata JSON malformado como "sem perfil"', () => {
    const raw = { IMPORT: { policyId: 'p1' }, EXPORT: 'lixo' };
    expect(readClientDefaults(raw, 'IMPORT')).toEqual({ policyId: 'p1' });
    expect(readClientDefaults(raw, 'EXPORT')).toBeNull();
    expect(readClientDefaults(null, 'IMPORT')).toBeNull();
  });
});
