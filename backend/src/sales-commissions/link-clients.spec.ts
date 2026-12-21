import { createClientLinker, normalizeText, type LinkableClient } from './link-clients';

const clients: LinkableClient[] = [
  { id: 'a', name: 'ACME Importadora Ltda', cnpj: '11.222.333/0001-44', reportName: null },
  { id: 'b', name: 'Beta Máquinas S/A', cnpj: null, reportName: 'BETA MAQ' },
  { id: 'c', name: 'Gamma Alimentos do Brasil', cnpj: null, reportName: null },
  { id: 'd', name: 'Gamma Alimentos do Sul', cnpj: null, reportName: null },
];

describe('createClientLinker', () => {
  const link = createClientLinker(clients);

  it('prioriza o CNPJ, ignorando pontuação', () => {
    expect(link({ cnpj: '11222333000144', clientNameInFile: 'OUTRO NOME' })).toBe('a');
  });

  it('ignora CNPJ curto demais (menos de 11 dígitos)', () => {
    expect(link({ cnpj: '123', clientNameInFile: null })).toBeNull();
  });

  it('usa o nome no relatório, sem acento nem caixa', () => {
    expect(link({ cnpj: null, clientNameInFile: '  beta   maq ' })).toBe('b');
  });

  it('usa o prefixo do nome quando o relatório trunca com "..."', () => {
    expect(link({ cnpj: null, clientNameInFile: 'ACME Importadora Lt...' })).toBe('a');
  });

  it('não vincula por prefixo quando há mais de um candidato', () => {
    expect(link({ cnpj: null, clientNameInFile: 'Gamma Alimentos...' })).toBeNull();
  });

  it('não vincula por prefixo curto demais', () => {
    expect(link({ cnpj: null, clientNameInFile: 'Bet...' })).toBeNull();
  });

  it('devolve nulo quando nada confere', () => {
    expect(link({ cnpj: null, clientNameInFile: 'Desconhecida' })).toBeNull();
    expect(link({ cnpj: null, clientNameInFile: null })).toBeNull();
  });
});

describe('normalizeText', () => {
  it('remove acentos e colapsa espaços', () => {
    expect(normalizeText('  Máquinas   AÇO ')).toBe('maquinas aco');
    expect(normalizeText(null)).toBe('');
  });
});
