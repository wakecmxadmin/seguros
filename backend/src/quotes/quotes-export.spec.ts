import { quotesCsv, type QuoteExportRow } from './quotes-export';

const row: QuoteExportRow = {
  process: 1903943,
  number: 6,
  issueDate: new Date('2026-12-03T00:00:00Z'),
  reference: 'TEUFELBERGER 282385',
  client: 'PAPIRUS; IND "DE" PAPEL',
  partner: '',
  insurer: 'Seguradora X',
  kind: 'IMPORT',
  modal: 'SEA',
  status: 'PROVISIONAL',
  position: 'APPROVED',
  salesperson: 'Fulano',
  policy: '123',
  currency: 'EUR',
  insuredAmount: 45073.67,
  premiumClient: 85.6,
  premiumInsurer: 24.34,
  pendingLimitDate: null,
};

describe('quotesCsv', () => {
  const { content, filename } = quotesCsv([row]);
  const [header, line] = content.replace('﻿', '').split('\r\n');

  it('abre no Excel em português: BOM, `;` e nome .csv', () => {
    expect(content.startsWith('﻿')).toBe(true);
    expect(header.split(';')[0]).toBe('Processo');
    expect(filename).toMatch(/^cotacoes-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('formata datas, rótulos e valores no padrão brasileiro', () => {
    expect(line).toContain(';03/12/2026;');
    expect(line).toContain(';Importação;Marítimo;Provisória;Aprovada;');
    expect(line).toContain(';45073,67;85,60;24,34;');
  });

  it('protege valores com separador ou aspas', () => {
    expect(line).toContain(';"PAPIRUS; IND ""DE"" PAPEL";');
  });

  it('deixa vazio o que não existe', () => {
    expect(line.endsWith(';')).toBe(true);
  });
});
