# 22 — Planilhas operacionais do setor de seguros

> Documento **vivo**: atualizar a cada rodada de mapeamento com a Tathy.
> Última atualização: 18/12/2026 (rodada 1 — leitura dos relatórios do legado).

## 1. Por que este documento existe

Reunião com o setor de seguros (dez/2026) mudou o foco do projeto: o valor do sistema novo está em
**automatizar cálculos e centralizar o trabalho**, não em copiar telas do legado. Hoje a rotina é
manual — planilhas Excel, anotações e cópia de dados soltos de e-mail, projetos Lovable, documentos,
outros Excel e do legado.

A **Tathy** é a usuária de referência (avatar/exemplo em telas, testes e documentação).

Meta de interface: as tabelas de relatório devem ser **o mais parecidas possível com o Excel**
(colunas na mesma ordem, mesma linha de totais, filtro, ordenação, exportar `.xlsx`), para não haver
curva de aprendizado.

## 2. Fluxo de trabalho (como entendido até agora)

1. A Tathy **abre o processo vazio** (como provisória) e **preenche tudo à mão**. Nada vem do SIGRA nesse momento.
2. Classifica a apólice/cotação como **pontual** (abre e fecha) ou **única** (vale o ano todo, com várias definitivas).
3. Faz aprovação/operações e fecha a entrevista.
4. Faz a averbação.
5. **No fim do ciclo** vincula o processo ao SIGRA, só para **puxar os dados da definitiva**:
   BL, conhecimento mercante, invoice, packing list e os documentos.

> Correção importante: o SIGRA **não** é a origem do cadastro inicial. Ele entra no final.

### Cotação pontual × única
- **Pontual**: abre e fecha (uma operação).
- **Única**: vale o ano todo do cliente, com várias definitivas penduradas na mesma cotação.
  (Hipótese a confirmar: o número em `Processo` do relatório de produção — ex.: 2041 aparece em 25
  definitivas — é a cotação única do cliente.)

### Troca de número de apólice
- Ao mudar o número da apólice, o sistema deve mostrar **resumo de todas as cotações que usam aquela apólice**.
- Para alteração rápida (renegociação etc.) em que o valor padrão se mantém, basta **recalcular as
  cotações com base na apólice nova** — sem refazer uma a uma.
- Hoje o setor refaz as cotações manualmente (clientes de cotação única).

## 3. Arquivos de exemplo

Ficam em `docs/samples/` (**ignorada pelo git** — contém dados reais de clientes).

| Arquivo | O que é | Estado |
|---|---|---|
| `RelatorioFinanceiro_Fidcargo_…10hrs_28min.xls` | Relatório de definitivas — **importação**, 01/11 a 01/12/2026 | 298 definitivas |
| `RelatorioFinanceiro_Fidcargo_…10hrs_28min-2.xls` | Relatório de definitivas — **exportação**, mesmo período | só cabeçalho (sem dados) |
| `Provisória(s)_18_12_26_10_29.txt` | Exportação de provisórias (CSV com `;`) | só cabeçalho (sem dados) |
| `RelatorioProducao_Pinhoseg_18_12_2026-2.xls` | Relatório de produção | 114 linhas + linha de totais |

Todos são gerados pelo legado. A **planilha de controle mensal** (a principal) ainda não chegou — a
Tathy está esboçando e vai enviar.

## 4. Relatório de definitivas ("Relação de Embarques" / `RelatorioFinanceiro_Fidcargo`)

Aba `Relatorio Faturamento`. Cabeçalho do relatório: Segurado, Seguradora (`Todas`), Apólice Nr,
Movimento de (período). Dados começam na linha 9.

Colunas (18):

| # | Coluna | Observação |
|---|---|---|
| 1 | Definitiva | Número da definitiva (106813…107413 no exemplo) |
| 2 | Segurado | Cliente (ex.: FRESNOMAQ INDUSTRIA DE MAQUINAS S/A) |
| 3 | Modal | Marítimo (274), Aéreo (23), Terrestre (1) |
| 4 | Veículo Transporte | Navio/voo; 24 linhas em branco |
| 5–6 | País / Complemento Origem | China em 261 de 298 (complemento = cidade/província) |
| 7–8 | País / Complemento Destino | Sempre Brasil na importação (Vitória, São José dos Pinhais…) |
| 9–10 | Data saída / Data chegada | Datas Excel |
| 11 | Moeda | Dólar EUA (284), Euro (9), Iuan (3), Iene (2) |
| 12–16 | Fob, Frete, Despesas, Lucros, Impostos | **Texto** no formato BR (`83.910,80`), não número |
| 17 | Valor do prêmio Bruto (0,054%) | |
| 18 | Valor do prêmio Líquido (20% DESC) | |

### Fórmulas confirmadas nos dados

```
valor_assegurado = Fob + Frete + Despesas + Lucros + Impostos
prêmio_bruto     = valor_assegurado × 0,054%      (0,00054)
prêmio_líquido   = prêmio_bruto × 0,80             (desconto de 20%)
```

Conferido linha a linha: 295 das 298 batem com centavos de tolerância. Exemplo (def. 107413):
83.910,80 + 9.400,00 + 9.331,08 + 10.264,19 + 35.705,32 = 148.611,39 → bruto 80,25 → líquido 64,20.

Pontos a observar:
- **Taxa diferente em alguns casos**: def. 107297 (marítimo) e 107266 (aéreo) têm bruto = ~0,1% do
  assegurado (146,88 e 20,31), não 0,054%. Possivelmente condição/taxa especial por cliente,
  modal ou mercadoria — **perguntar à Tathy**.
- Há **prêmio mínimo**: os menores prêmios são 0,42 / 0,52 / 0,84 (valores baixos, em geral moeda
  estrangeira — Euro/Iene). Não está claro se há mínimo por definitiva.
- **101 de 298** definitivas têm Lucros = 0 e Impostos = 0 (ex.: Multi Mercantes) — o assegurado ali
  é só Fob + Frete + Despesas. Descobrir a regra (por cliente? por tipo de operação?).
- Para moeda não-dólar (Euro, Iuan, Iene) os campos vêm na moeda original; o prêmio parece sair na
  mesma moeda. **Confirmar** se o prêmio é convertido para USD.
- Clientes do exemplo: Fresnomaq (167), Multi Mercantes (35), Farm Direct (18), PDA (16), RBX (12), Doble TT (4)…

## 5. Arquivo de provisórias (`.txt`)

CSV com separador `;`, UTF-8. Colunas = as mesmas do relatório de definitivas (Processo no lugar de
Definitiva), **sem** as colunas de apólice/seguradora. O cabeçalho já traz a regra do prêmio:
`Valor do prêmio Bruto (0.054%)` e `Valor do prêmio Líquido (20% DESC)`.

Falta um exemplo **com dados** para validar o parser.

## 6. Relatório de produção (`RelatorioProducao_Pinhoseg`)

Aba `Sheet0`, 114 linhas de dados + linha `Totais`.

| Coluna | Observação |
|---|---|
| Processo | Número repetido entre linhas (2041 ×25, 2052 ×21, 2118 ×16…) — provável cotação |
| Parceiro | Pinho (56), ASCENSUS TRADING & LOGIST… (53), AGENCIAMENTO (3), PAULO BACH, outros |
| Definitiva | Número da definitiva (chave de cruzamento com o relatório de definitivas) |
| Referência | Texto livre do cliente/parceiro (PO, nº de invoice…) |
| RME | Vazia em todas as linhas do exemplo |
| Cliente | Nome (truncado em 25 caracteres + `...`) |
| Tx. Câmbio Seguradora | Zerada |
| Tx. Rec. | Câmbio usado na recepção/cobrança (ex.: 6,0675) |
| Prêmio.Cli USD / R$ | Prêmio cobrado do cliente; R$ = USD × Tx. Rec. |
| A Pagar Seguradora USD | Custo com a seguradora |
| A Pagar Seguradora AGRAVO 25% USD | = A Pagar × 0,75 |
| A Pagar R$ | Zerada |
| Dif USD | Margem em dólar |
| Dif R$ / % de Rentabilidade | Zeradas |

### Fórmulas confirmadas nos dados

```
Prêmio.Cli R$             = Prêmio.Cli USD × Tx. Rec.
A Pagar c/ AGRAVO 25%     = A Pagar Seguradora USD × 0,75
Dif USD                   = Prêmio.Cli USD − A Pagar c/ AGRAVO 25%
```

Conferido nas 114 linhas (diferença ≤ 0,02). Exemplo: 102,00 − 29,51 = 72,49 (arquivo mostra 72,50 por arredondamento).

- A linha de **Totais** soma Prêmio.Cli USD (14.622,64), Prêmio.Cli R$ (85.287,19), A Pagar (9.674,84),
  A Pagar c/ agravo (7.256,11) e Dif USD (7.366,53).
- As colunas **Tx. Câmbio Seguradora, A Pagar R$, Dif R$ e % de Rentabilidade vêm zeradas** do
  legado: o legado não calcula. É aí que a planilha de controle mensal (manual) completa o trabalho
  e o sistema novo pode automatizar.
- **Os números de definitiva do relatório de produção (106823–107455) não coincidem com o
  relatório de definitivas do exemplo** (períodos diferentes). Para validar o cruzamento falta um
  par de arquivos do mesmo período.

## 7. Regras de negócio anotadas (a confirmar)

Vêm das anotações da reunião; os números abaixo ainda precisam ser validados com a Tathy.

| Regra | Situação |
|---|---|
| A pagar à seguradora: **agravo normal 25%**; **Fresnomaq: máximo 30%** | Os 25% aparecem nos dados. O 30% da Fresnomaq **não** apareceu — todas as linhas Fresnomaq do exemplo usam 25%. Entender quando se aplica. |
| **Comissão de 30%** sobre o valor, **só para a Ascensus** | Só a Ascensus tem comissão; "diversos não têm". Não está no relatório de produção — vive na planilha manual. Definir base de cálculo (prêmio cliente? Dif?) |
| Planilha de **definitivas**: soma de Fob + Frete + Despesas + Lucros + Impostos = **valor assegurado**; vai para o sistema Lovable e daí para o comercial | Fórmula confirmada (seção 4) |
| **Relatório de produção** compara com os dados do arquivo de definitivas | Chave: nº da definitiva |
| **Planilha de profit por mês** | Nasce da definitiva + produção. É a **planilha de controle mensal** — aguardando envio |

## 8. Planilha de controle mensal (alvo principal)

Ainda não temos o arquivo. O que se sabe:
- Tathy monta **manualmente**, cruzando os dois relatórios do legado (definitivas + produção).
- Reúne as informações principais **já compiladas e calculadas** (profit por mês).
- É o que o sistema novo deve **clonar**: virar uma tela de relatório em formato de tabela, calculada
  automaticamente a partir dos processos, sem cópia manual.
- Ela ainda está esboçando o formato — pode mudar; tratar como "em evolução".

## 9. Outras dores/necessidades citadas

- Copiar as **cotações abertas** do legado para o sistema novo (migração inicial).
- Puxar documentos da **Fresnomaq** (time WAP) direto do Hub.
- Informações descentralizadas hoje: e-mail, projetos Lovable, documentos, outros Excel, legado.

## 10. Perguntas em aberto para a Tathy

1. O que faz a taxa subir para ~0,1% em algumas definitivas (107297, 107266)? Taxa por cliente/modal/mercadoria?
2. Quando o agravo é 30% (Fresnomaq) em vez de 25%?
3. Comissão da Ascensus: 30% sobre qual base (prêmio do cliente, Dif, prêmio líquido)?
4. Por que 101 definitivas têm Lucros e Impostos zerados?
5. Moeda não-USD: o prêmio é convertido? Em que câmbio (Tx. Rec. ou Tx. Câmbio Seguradora)?
6. `Processo` no relatório de produção é o número da cotação única?
7. Existe prêmio mínimo por definitiva?
8. Quais colunas/abas a planilha de controle mensal tem hoje, e qual é a ordem?
9. Existe câmbio oficial para preencher "Tx. Câmbio Seguradora" (hoje zerada)? Qual fonte?
10. De onde vem o desconto de 20% do prêmio líquido da relação de embarques (por apólice, seguradora ou cliente)?

## 11. Como o sistema novo reproduz esses relatórios

Implementado em 18/12/2026 (`/reports/sheets/:slug`, backend em `backend/src/reports/sheets/`).
Uma definição de colunas gera a tela e os arquivos `.xlsx`, `.csv` e `.txt` — o arquivo sai igual à tela.

| Relatório | Slug | Layout |
|---|---|---|
| Relação de embarques | `definitives` | 18 colunas na ordem do legado; no xlsx, título e bloco Segurado/Seguradora/Apólice/Movimento acima da tabela (cabeçalho na linha 8, como o original). Sem linha de totais (moedas misturadas). |
| Provisórias | `provisionals` | Mesmas colunas, com `Processo` no lugar de `Definitiva`. |
| Produção | `production` | 16 colunas na ordem do legado, da definitiva mais recente para a mais antiga; preenche A Pagar R$, Dif R$ e % de Rentabilidade. |

Origem de cada coluna da relação de embarques:
- **Fob, Frete, Despesas, Lucros, Impostos**: verbas da cotação (`COST`, `FREIGHT`, `EXPENSES`, `EXPECTED_PROFIT`, `TAXES`); na provisória única, proporcionais à importância segurada de cada definitiva.
- **Prêmio bruto**: prêmio da seguradora da averbação. Conferido: D-107171, I.S. 93.376,07 × 0,054% = 50,43 — igual ao relatório.
- **Prêmio líquido**: bruto × (1 − desconto da seguradora da cotação). **Hoje igual ao bruto**, porque o campo vem zerado. No legado é bruto × 0,80 ("20% DESC") — falta descobrir onde esse 20% mora (apólice? seguradora?).
- **Data saída** vem da previsão de saída da cotação (vazia nos dados atuais); **Data chegada**, da data de atracação da averbação.

Diferenças deliberadas em relação ao legado:
- Rótulos `Prêmio Bruto` e `Prêmio Líquido` sem o "(0,054%)" e o "(20% DESC)" fixos: o percentual varia por apólice.
- `Tx. Câmbio Seguradora` e `RME` existem nas colunas, mas vêm vazias (o legado também as deixa zeradas).
- Números no xlsx são números de verdade (o legado exportava texto "83.910,80").
- Cliente aparece por inteiro (o legado trunca em 25 caracteres).

## 12. Histórico

- **18/12/2026** — criação. Leitura dos 4 arquivos de exemplo; fórmulas de prêmio (0,054% / 20%) e de
  produção (agravo 25%, Dif) confirmadas contra os dados.
- **18/12/2026 (2)** — relatórios clonados no sistema (seção 11): relação de embarques, provisórias e produção,
  com exportação xlsx/csv/txt. Fórmula do prêmio bruto reconfirmada com dados do próprio sistema.
