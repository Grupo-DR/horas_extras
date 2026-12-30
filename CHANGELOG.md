# Changelog

Todas as mudanças relevantes do DR Nexus, da mais nova para a mais antiga.
Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/);
versões em [SemVer](https://semver.org/lang/pt-BR/). Regra completa: README, seção "Versionamento".

## [1.19.0] - 2026-12-29

### Adicionado
- **Financeiro · Visão Gerencial: Demonstrativos Financeiros Gerenciais · Mês a Mês** — nova tabela logo abaixo do
  demonstrativo por regional, com a mesma estrutura (Receita Bruta / Medição ou Faturamento, expansão
  `Grupo → Descrição → Conta` e `Total Gerencial`) aberta coluna a coluna por mês ativo + `Total`, respeitando
  todos os filtros da tela. Inclui alternador `Budget/Forecast × Real` / `Só Real`, abertura de lançamentos ao
  clicar na conta e exportação para Excel alocando cada lançamento na coluna do respectivo mês.

## [1.18.0] - 2026-12-21

### Adicionado
- **Obras · Indicadores (nova aba, calculada a partir dos RDOs)**, com filtros de regional, obra e período:
  - **01 RDOs por mês:** RDOs lançados, dias trabalhados e dias úteis (seg–sex) sem RDO enquanto a obra lança RDO.
  - **02 Pluviometria:** chuva por dia ou por mês, com linha da média.
  - **03 Clima:** dias de obra por tipo de clima, manhã, tarde e total.
  - **04 Impactos:** quantidade e horas por classificação e por responsabilidade.
  - **05 Efetivo de pessoas e equipamentos:** média e pico por mês; tabelas de orçado × real por função e por
    equipamento (quantidade, R$ orçado, R$ real e gap), com o orçado vindo das dimensões da Inteligência Contratual.
  - **06 Horas/homem e performance:** HH por mês com a linha de performance e a meta; performance = horas líquidas
    (sem 1 h de almoço) de pessoas e equipamentos menos as horas paradas em impactos; custo da improdutividade
    (mão de obra e equipamentos); por função, HH orçadas, reais, de impacto, R$ de impacto e performance.
  - Verde e vermelho (com ícone e texto) em todos os cards e tabelas; tabelas mostram o top 5 e abrem o resto com
    rolagem interna.
- **Inteligência Contratual · Validação:** "Aditivo" (mais prazo e nova quantidade a partir de um mês) e "Novo
  recurso" (podendo reaproveitar os valores de outro) direto na tabela de equivalências. Reimportar a planilha de
  dimensões avisa antes de substituir esses ajustes.

### Alterado
- **Inteligência Contratual · Validação:** a tabela de equivalências vem primeiro; os alertas ficam abaixo,
  recolhidos, com botão para expandir.

### Corrigido
- **Inteligência Contratual · Recursos:** a matriz parava no último mês do plano das dimensões (ex.: julho) mesmo
  com RDOs até dezembro; agora vai até o último mês com RDO, e apontamentos fora da vigência do item aparecem no
  grupo certo.
- **Inteligência Contratual:** ao trocar de obra, os recursos da obra anterior continuavam na tela (e podiam ser
  salvos na obra errada) quando a nova obra não tinha dimensões ou RDOs.

## [1.17.1] - 2026-12-21

### Corrigido
- **Capital Humano · horas extras vazias no dia 21:** o painel abria na competência que acabou de começar, ainda sem
  eventos no TOTVS, e a lista de anos (montada só com os dados carregados) ficava vazia, prendendo o filtro no ano
  novo; ao trocar o mês o painel consultava 2027. A lista de anos agora vai de 2025 até o ano da competência
  vigente, e, se a primeira consulta ao abrir vier vazia, o painel recua uma vez para a competência anterior.

## [1.17.0] - 2026-12-20

### Adicionado
- **Financeiro · Compras** (aba nova, mesmo acesso do módulo): pedidos de compra do Protheus ligados ao razão pela
  chave pedido + item, que traz a conta contábil, o CC quando o pedido não tem e a descrição do produto
  (Cloud Function `finCompras`).
  - **Comprometido:** saldo em aberto por prazo de entrega (a vencer, até 30, 31 a 90 e mais de 90 dias),
    aprovação, CC e fornecedor, com a lista de itens em aberto exportável para Excel.
  - **Volume de compras:** valor pedido por mês, categoria (conta contábil), CC e fornecedor, com concentração dos
    maiores e compras com empresas do grupo à parte.
  - **Controle:** pedidos de regularização (entrega 2 ou mais dias antes da emissão), saldos parados há mais de
    90 dias, bloqueados e reprovados, e saldo em aberto sem CC.
  - **Preços:** último preço de cada produto contra a mediana dos 12 meses anteriores, variação e impacto anual;
    histórico com gráfico, comparação entre fornecedores e lista de compras (Cloud Function `finComprasPrecos`).
    Códigos com a mesma descrição sem o tamanho são somados, e preços com unidades divergentes ficam marcados.
  - Filtros por regional, CC, terceiros ou empresas do grupo, e ano de emissão.
- **Cargas Financeiras · Pedidos de compra:** carga da "Lista de Pedidos de Compras e Autorizações de Entregas" do
  Protheus na tabela `pedidos_compra`; cada envio substitui a lista inteira.

## [1.16.0] - 2026-12-18

### Adicionado
- **Financeiro · Assistente IA** (aba nova, mesmo acesso do módulo): chat que responde perguntas sobre resultado,
  desvios, centros de custo, contas e fornecedores consultando o lakehouse (Cloud Functions
  `finAssistentePerguntar`, `finAssistenteConversas`, `finAssistenteConversa`, `finAssistenteExcluir`; Gemini).
  - A IA não escreve SQL: escolhe entre consultas prontas — DRE, desvios por conta, ranking de CCs, busca de CC e de
    conta (com sinônimos), fornecedores (com as 3 principais contas), totais agrupados por CC/conta/mês/fornecedor
    (com mês a mês) e lançamentos. As consultas de resultado usam o mesmo motor das telas.
  - Comparações com o previsto param no último mês fechado; análise de vários anos (obra inteira) por ano e
    acumulada; aviso quando o período não tem o razão Totvs carregado.
  - **Gráficos** (pizza, barras, barras horizontais e linha) desenhados na conversa; cada valor é conferido contra
    os números das consultas antes de aparecer.
  - Conversas salvas por usuário, "Como cheguei aqui" com as consultas feitas e limite de 150 perguntas por dia.
- **Financeiro · Medições e Previsões** (aba nova, piloto): digitação das **medições** por CC × mês e da
  **previsão semanal** por grupo contábil (4 etapas por mês), com impostos calculados (regra 6.2) e referências de
  Budget, Forecast e Real; importação única do histórico de "Tabelas Medições.xlsm" (super admin). Cloud Functions
  `finDigitacaoListar`, `finMedicoesSalvar`, `finPrevisaoSalvar` e `finDigitacaoImportar`.
- **Análise de Dados · DRE pelo plano de contas**: receita bruta → deduções → receita líquida → custo dos serviços
  → lucro bruto → despesas → EBITDA → depreciação → EBIT, aberta por natureza e conta, com lacunas do orçamento à
  parte e observações de leitura.

### Alterado
- Base Medição: impostos sobre as medições calculados (cenário próprio no motor); as telas passam para o modo
  Medição quando há medições carregadas.
- Visão Gerencial: tabela da Evolução Mensal com valores completos (centavos).
- Análise de Dados: removido o gráfico mensal (mantida a estrutura do resultado).
- `finConsulta` traz a descrição das contas do razão e os meses cobertos pelo razão e pelas medições.

### Corrigido
- DRE pelo plano de contas: custo orçado numa linha única fora do plano (ex.: "CUSTOS - 3045.01" e
  "CUSTOS - 3043.01" no Budget/Forecast 2025) era descartado; agora entra no custo dos serviços.

## [1.15.0] - 2026-12-08

### Adicionado
- **Módulo Financeiro (`/financeiro`) — lakehouse BigQuery** via Cloud Functions `finConsulta` e `finLancamentos`:
  - **Visão Gerencial**: filtros de comparativo (`Budget`/`Forecast`), base de receita (Medições/Faturamento), ano,
    meses, tipo de CC e regional; **Evolução Mensal** em tabela ou gráfico (Budget em linha, Forecast e Real em
    colunas); cards **Faturamento / Custo Obras / Custo Adm / Margem Bruta**; **Demonstrativos Financeiros
    Gerenciais** (Regional 01, Regional 02, Sede + Ativos com título dinâmico, Total) com expansão
    Grupo → Descrição → Conta. Desvios só em verde/vermelho; desvio de margem como diferença em %.
  - **Centros de Custo**: só CCs **ativos** (status da dimensão); botões de CC para trocar o demonstrativo, que
    mostra Budget/Forecast, Real, Dif. R$, % do faturamento (previsto e real) e **% Fat. Desvio** (aderência),
    com filtro "Só não aderentes"; ranking por CC DR (faturamento, custo e margem) abaixo.
  - **Análise de Dados**: estrutura de custos — **custos diretos e indiretos** das obras (tipo da conta na
    dimensão: 4.1.2 direto, 4.1.1 indireto) e **despesas administrativas** (CCs da Sede) — em cards, gráfico
    mensal (R$ ou % do faturamento) e tabela Receita → Impostos → Margem das Obras → Resultado, aberta por grupo
    e conta.
  - **Lançamentos da conta**: clique numa conta para ver as notas (data, obra/CC, documento, fornecedor/cliente,
    histórico, pedido, valor), com busca, ordenação, conferência com o Real e exportação para Excel.
  - Exportação do demonstrativo para Excel em níveis Grupo → Descrição → Conta → Lançamentos.
  - **Acesso em piloto**: só super admin e quem tiver a liberação individual **"Financeiro · Gerencial"** no
    cadastro de usuários (verificado também no servidor). Card na tela inicial só para quem tem acesso.
- **Obras · Indicadores** (menu abaixo do Painel Geral): previsto × realizado acumulados até o mês — avanço
  financeiro (Curva S), mão de obra direta e indireta e equipamentos (histograma × RDOs, homem/mês) — com filtros
  de regional, obra e mês, cards consolidados, tabela Indicador | Análise | Status e comparação por obra.
- **Inteligência Contratual (Ocorrências)**: gráfico vertical com horas e quantidade de impactos por
  classificação e **Matriz de Pressão Diária** (mapa de calor do mês, clique filtra o dia); exportação de
  Ocorrências ganha a aba `Pressão Diária`.

## [1.14.0] - 2026-12-03

### Adicionado
- **Obras: versionamento e vigência da Tabela de Preços** — cada importação gera uma versão (`v1`, `v2`...) com
  auditoria completa (data/hora, quem importou, arquivo/modelo, origem: Contrato original, Aditivo, Renovação do
  contrato ou Reajuste, observação opcional e período de vigência), armazenada em coleção própria
  (`construction_price_table_versions`) para não estourar o limite de 1 MB por obra no Firestore e pronta para
  espelhamento no BigQuery.
- **Modal de importação com controle de histórico e conflito de datas** — permite escolher entre preservar o
  histórico (valer a partir do período informado) ou alterar todo o histórico; detecta sobreposições de datas,
  exibe exatamente quais versões serão ajustadas/substituídas e exige confirmação explícita antes de salvar.
- **Histórico consultável na aba Tabela de preços** — card com a versão ativa no topo, lista de versões
  anteriores clicável para inspecionar preços antigos e controle de permissão via `useCanWriteRdo()`.
- **Inteligência Contratual: redesenho da aba Ocorrências** — KPIs com horas e % por responsabilidade, progresso
  de triagem e pendentes clicáveis; ranking horizontal empilhado por responsabilidade (sem rótulos cortados,
  clicável para filtrar e com opção de ocultar "Não classificada"); painel de distribuição por responsabilidade;
  busca por texto, pílulas rápidas, combobox pesquisável nas 91 classificações e classificação manual em lote;
  Excel exportado com 2 abas (`Ocorrências` + `Resumo por Classificação`).

### Corrigido
- **Inteligência Contratual (Ocorrências):** corrigida ordenação cronológica de datas (`DD/MM/AAAA`) e
  unificado o filtro de responsabilidade (incluindo registros legados `POTENCIAL_PLEITO` / `RISCO_CONTRATADA`).
- **Cálculo financeiro de RDOs por data de vigência** — `getServiceByCode`, `calculateRDOTotal`, `ProductionPriceTable`,
  `RDOList`, `RDODetail`, `RDOEditForm`, `ContractIntelligence` (fallback) e o prompt da IA do RDO Vale agora
  resolvem preços pela data do RDO (sem duplicar códigos nem aplicar preços novos retroativamente sobre o histórico).
- **RDO fora de vigência** — RDOs cuja data não esteja coberta por nenhuma versão ativa ficam com valor R$ 0,00
  e recebem indicação visual ("Fora da vigência"); obras legadas sem versão continuam válidas até o primeiro
  upload versionado (quando são migradas automaticamente como `v1 Legado`).

### Infra
- Regra do Firestore adicionada para `construction_price_table_versions` (leitura/escrita vinculadas ao módulo `construction_rdo`).

## [1.13.1] - 2026-12-03

### Corrigido
- **Obras: importação do QQP da VLI** — o quadro é reconhecido pelo cabeçalho (CODIGO SAP) em qualquer coluna e
  lido da aba preenchida (ignora a cópia sem quantidades e a alternativa sem preços). Código do serviço = código
  SAP, como no RDO da VLI; código repetido com preços diferentes (mobilizações/desmobilizações) leva o nº do item
  (ex.: `S.VPI-00001/9`). Antes entrava tudo com código "undefined".
- Importação da tabela de preços remove itens sem código deixados por importações anteriores, recusa arquivo
  em formato não reconhecido e informa modelo, aba e quantidade de serviços importados.

## [1.13.0] - 2026-12-02

### Adicionado
- **Obras: Budget e Forecast do Financeiro** — a receita bruta das versões vigentes do Budget e do Forecast
  (lakehouse financeiro) preenche os períodos da aba Financeiro da obra: o mês vai para o período que termina
  nele (dois períodos no mesmo mês dividem o valor). Valores do Financeiro aparecem marcados "Fin" e não são
  editáveis; mês sem valor no Financeiro continua digitado. Cabeçalho mostra as versões usadas.
- **Minhas Obras: colunas Budget e Forecast do ano** (receita bruta do Financeiro), ordenáveis.
- **Inteligência Contratual: barra com todas as obras** no topo — um clique troca a obra analisada.
- **Seguros: encolher detalhes** por contrato e botão "Encolher/Abrir todos" (lembra a escolha).

### Infra
- Cloud Function `obrasReceitaPlano` (consulta somente leitura ao BigQuery, acesso pelo perfil do RDO Online).

## [1.12.0] - 2026-12-02

### Adicionado
- **Obras: aba Seguros** — contratos com apólices (tipo, seguradora, nº, corretora e contato, percentual,
  vigência, prêmio) e endossos (prorrogação e/ou prêmio). Orçado × realizado × saldo por contrato, alerta de
  vencimento (vencida, até 30 e até 60 dias) e importação da planilha de seguros com prévia.
- **Obras: aba Parâmetros** — cadastro das classificações de ocorrência, já com a lista da operação (91 itens).
- **Obras: barra com todas as obras** no topo da tela da obra: um clique troca a obra e mantém a aba aberta.

### Alterado
- Classificação e responsabilidade das ocorrências são escolha do usuário: lista fechada do cadastro (no RDO e
  na Inteligência Contratual), sem preenchimento automático pela descrição nem pela leitura do RDO Vale.
- Inteligência Contratual: a linha da tabela de ocorrências atualiza na hora ao trocar classificação ou
  responsabilidade (antes voltava ao valor anterior até reprocessar).

### Segurança
- Regras do Firestore para `construction_parameters` e `construction_insurance` (leitura e gravação pelo
  perfil do RDO Online).

## [1.11.0] - 2026-12-02

### Adicionado
- **Auditoria de Ponto: nova tela inicial** — índice de aderência à cerca, rosca com batidas dentro × fora
  (quantidade e %), batidas por faixa de horário (madrugada, manhã, tarde, noite) e tabela de aderência
  por centro de custo.
- **Auditoria de Ponto: de-para de centros de custo** em Configurações — cada CC da Carol aponta para um CC
  do Capital Humano (lista completa dos CCs do Capital Humano), com ajuste manual e "Restaurar padrão".

### Alterado
- Alerta "Hora do celular alterada" só quando a hora do celular difere mais de 30 min da hora do GPS
  (antes disparava com diferenças de milissegundos). Detalhe da batida mostra a diferença hora × GPS.
- Alertas revistos: fuso diferente e envio tardio (agora acima de 24 h) passam a média; batida não
  processada passa a baixa. Saíram horário automático desligado, foto aprovada manualmente, sem recibo,
  CPF fora do RM, CC diferente do RM, CC não cadastrado e batida após demissão.
- Configurações sem seletor de período; lista de cercas e tabela de aderência mais baixas, com rolagem.

### Segurança
- Regra do Firestore para `hc_clockin_cc_map` (só quem tem a Auditoria de Ponto liberada).

## [1.10.0] - 2026-12-01

### Adicionado
- **Obras: aba Saldo de contratos** — recriação do Power BI "Saldo Contratos" (DRPBI06): contrato, aditivos
  (valor, prazo, valor e prazo, supressão) e medições mensais, com executado, saldo, prazo decorrido,
  situação (no ritmo, atrasado, valor excedido...), ritmo e projeções, gráfico e histórico. Cálculo conferido
  contra o Power BI nas 13 obras, sem diferenças.
- **Obras: abas Financeiro da obra e Curva S** na tela da obra (vieram do Planejamento). O Financeiro reúne
  contrato, aditivos e períodos com budget, forecast e medido, e a análise budget × forecast × medido.
- **Planejamento novo:** período de medição dia a dia (ex.: 21/02 a 20/03) — tabela com budget (rateado nos
  dias úteis), planejado por turma e real dos RDOs, e calendário com o real e os saldos em relação ao
  planejado e ao budget. Cadastro do período (início, fim, budget, forecast) direto na tela.
- **Auditoria de Ponto: tela Configurações** (antiga Cercas) — cercas por local de cadastro, como na Carol:
  cadastrar, editar, excluir e importar a planilha de Localizações da Carol com prévia antes de gravar.

### Alterado
- Auditoria de Ponto: a batida é conferida com a cerca do local de cadastro do colaborador (pelo código do
  local; sem código, pela descrição). As cercas por centro de custo foram descontinuadas. Configurações
  abre mesmo sem batidas na competência.
- Obras: o Planejamento ficou só com o planejamento diário; tela da obra reorganizada (registro único das
  abas, cabeçalho, barra de abas e tabela de preços em componentes próprios).

## [1.9.0] - 2026-11-27

### Adicionado
- **Obras: calendário mensal dos RDOs** na tela da obra, ao lado da lista de turmas. Cada dia mostra a
  produção em R$ (quando a obra tem tabela de preços), o efetivo MOD e MOI, os equipamentos, o clima e um
  alerta quando houve ocorrência. Filtro por turma, troca de mês e clique no dia para abrir o RDO. MOD/MOI
  vêm da tabela de dimensões da obra; sem ela, são separados pelo nome da função.
- **Obras: aba Alojamentos** — cadastro de hotéis e casas com endereço, pessoas no local e cobrança por
  contrato (período e valor mensal) ou por diárias; total e situação do contrato calculados.
- **Obras: aba Equipamentos** — tipo, código (placa, patrimônio ou frota), período e valor mensal ou
  fechado; situação Na obra / A mobilizar / Desmobilizado e total.
- **Obras: abas Adm Local, Canteiro de Obras e Frente Avançada** — cadastro de itens com fornecedor,
  prazo e valor mensal ou fechado, com situação e total.

### Alterado
- Inteligência Contratual (Classificação de Ocorrências): "Elegibilidade" passou a se chamar
  **Responsabilidade** e "Categoria" passou a se chamar **Classificação** (tela, filtro e Excel exportado);
  o campo da ocorrência no formulário do RDO também virou "Classificação".
- A lista de turmas da obra ficou mais estreita para dar espaço ao calendário.

## [1.8.0] - 2026-11-25

### Adicionado
- **Cargas Financeiras: Budget, Forecast, Valores gerenciais e Dimensões por Excel**, além do razão. A tela
  ganhou uma aba por fonte; cada arquivo é conferido no portal antes do envio (totais por mês, avisos).
- **Versões de Budget e Forecast:** o Budget é identificado por ano e nome da versão (reenviar com o mesmo
  nome substitui aquela versão); o Forecast por ano, tipo (3+9, 6+6 ou 9+3) e revisão numerada
  automaticamente. Todas as versões ficam guardadas e uma por ano fica marcada como **vigente**, escolhida
  no envio ou trocada depois na lista de versões.
- Budget/Forecast cujo nome do mês não bate com a data (coluna "Ano") são **recusados**, com o total de
  linhas divergentes e até 20 exemplos com o número da linha na planilha.
- Funções `finCarregarPlanilha` e `finDefinirVigente`; tabelas `budget`, `forecast`, `plano_versoes`,
  `dim_centro_custo`, `dim_conta` e `valores_gerenciais` na camada bronze; catálogo `fin_versoes` no Firestore.

### Alterado
- O histórico de cargas mostra o nome original do arquivo (com acentos) e a fonte de cada carga.

## [1.7.1] - 2026-11-25

### Corrigido
- Cargas Financeiras: o envio do arquivo era recusado pelo Storage ("User does not have permission").
  A regra consultava o perfil no Firestore, o que exige uma permissão de IAM entre serviços. Agora o
  portal pede à função `finAutorizarCarga` um carimbo no login (custom claim `finCarga`, só para super
  admin) e a regra do Storage confere apenas esse carimbo.

## [1.7.0] - 2026-11-24

### Adicionado
- **Lakehouse financeiro (BigQuery), primeira etapa:** tela **Cargas Financeiras** (só administrador,
  atalho na tela inicial) para enviar o **razão contábil cru exportado do Protheus**. O portal confere o
  arquivo antes de enviar (lançamentos, competências, filiais, avisos) e grava em `fin_bronze.razao_totvs`
  (região São Paulo), substituindo só as competências e filiais do arquivo.
- Leitura do razão no sistema, sem o script Python: junta as linhas de continuação do histórico e
  classifica cada lançamento (Nota Fiscal, Caixinha, Folha, Provisão, bem do ativo...) exatamente como o
  `protheus_parserV5.py` — conferido nos 79.891 lançamentos do razão de 23/11/2026, sem diferenças.
- Código do motor dos relatórios financeiros (Power BI → HTML) recuperado para o repositório e desenho do
  lakehouse em `src/modules/financeiro/LAKEHOUSE.md`.

## [1.6.0] - 2026-11-24

### Adicionado
- RDO Online › Planejamento › **Curva S** física e financeira por obra, no formato da planilha
  "Planejamento - Modelo": semanas de segunda a domingo (numeração ISO), previsto por linha de base
  (LB0 e revisões LB1, LB2...), realizado e tendência, todos digitados no sistema.
- Cálculo automático de acumulados, desvio contra a linha de base vigente e contra a LB0, semana de
  status, término da linha de base e término pela tendência (mesma regra da planilha). Conferido
  contra a planilha modelo: diferença zero em todas as linhas calculadas das duas curvas.
- Curva financeira digitada em R$, com o % calculado sobre o total da linha de base vigente.
- Colar uma coluna do Excel numa célula preenche as semanas seguintes (aceita %, frações e R$).
- Gráfico com previsto acumulado (LB0 e vigente), realizado acumulado, tendência e barras semanais.
- Visualizador só consulta; Gerente e Administrador editam (regra nova `construction_s_curves`).

### Alterado
- "Obras" (tela inicial e seletor de módulos) abre direto o RDO Online; saiu a tela de escolha entre
  painel VLI e RDO. O painel VLI fica em espera: fora dos atalhos, com dados e endereço preservados.

### Corrigido
- Seletor de módulos: "Gestão de Obras" só aparecia para super admin (testava um módulo inexistente);
  agora aparece para quem tem o RDO Online liberado.

## [1.5.5] - 2026-11-24

### Alterado
- RDO Online, aba Minhas Obras com visual de sistema corporativo: sem etiquetas coloridas nas
  tabelas, cabeçalhos em texto normal, linhas mais compactas e colunas ordenáveis (clique no título).
- Lista de obras com colunas separadas para centro de custo, contrato/descrição, cliente e regional;
  obra sem tabela de preços aparece como "não importada" na própria coluna.
- Saiu o alerta de dias sem RDO das obras e turmas; fica só a data do último RDO.
- Editar e excluir (obras, turmas e RDOs) ficam num menu "⋯" na linha, em vez de ícones soltos.
- RDOs da turma sem etiquetas: ocorrências como número e só "N a revisar" quando há o que conferir.

### Adicionado
- Campo Cliente no cadastro da obra (Vale, VLI, Rumo...). Se não for preenchido, o cliente é
  reconhecido pelo nome da obra ou pelo modelo de RDO.

### Corrigido
- Rótulos do cadastro de obra/turma estavam em cinza-claro, com pouco contraste.

## [1.5.4] - 2026-11-18

### Corrigido
- Inteligência Contratual: o filtro de turmas listava as turmas de todas as obras; agora mostra só as
  da obra aberta, em ordem alfabética. Ao trocar de obra, o filtro volta para "Todas as Turmas".
- RDO Vale: a área "Operável Parcialmente" (ou "Inoperável") virava ocorrência só quando a IA
  respondia o código pedido; se respondesse com o texto do documento, a condição se perdia e não
  entrava na análise de improdutividade. O mesmo ajuste vale para o clima ("Chuva", "Sol"...).
- IA: quando o Gemini trava sem responder (aconteceu em 19/11 com um RDO da Vale, que ficou 280 s
  esperando), cada tentativa agora tem limite de 110 s e o servidor tenta de novo sozinho; a mensagem
  final diz que o serviço não respondeu a tempo, em vez de "não foi possível falar com a IA".

## [1.5.3] - 2026-11-18

### Corrigido
- RDO Online: a importação de RDOs da Vale falhava em cerca de metade dos arquivos com "Expected
  property name or '}' in JSON". A IA gastava quase todo o limite de resposta raciocinando e o
  resultado chegava cortado. A leitura de documentos agora usa raciocínio reduzido: nos testes com os
  23 RDOs reais de outubro/2026 nenhuma resposta veio cortada e os números ficaram iguais.
- Se mesmo assim a resposta da IA vier incompleta, o servidor avisa e o usuário recebe uma mensagem
  clara para reenviar o arquivo, em vez do erro técnico.

### Alterado
- No envio de vários RDOs, um arquivo que a IA não consegue ler não interrompe mais o lote: os demais
  são importados e a tela mostra um resumo com importados, já existentes e falhas (com o motivo).
- Os avisos de importação de RDOs e da tabela de preços aparecem como notificações na tela, no lugar
  das janelas de alerta; o erro da tabela de preços mostra o motivo real.
- Obra no modelo Vale sem PQ é avisada antes de começar o envio, sem gastar leitura de IA.

## [1.5.2] - 2026-11-17

### Alterado
- RDO Online, aba Minhas Obras: os cartões grandes deram lugar a tabelas compactas. Obras, turmas e
  RDOs passam a caber numa tela, com busca, filtro por regional e ações (editar, excluir) sempre
  visíveis, inclusive no celular.
- Lista de obras mostra o que importa para acompanhar: turmas, RDOs, data do último RDO (com alerta
  quando passa de 7 dias sem RDO) e se a tabela de preços foi importada (sem ela a produção sai R$ 0).
- Turmas mostram período, último RDO e produção acumulada em R$; saiu a barra de progresso
  decorativa, que não representava nenhum dado.
- RDOs da turma em tabela com efetivo, ocorrências, produção e situação ("a revisar" quando a IA
  deixou atividades para conferir).
- Página da obra com cabeçalho (centro de custo, contrato, regional, modelo de RDO), abas Turmas e
  Tabela de preços com contagem, e busca na tabela de preços.
- Caminho de navegação simples (Obras / obra / turma / RDO) e tela de importação de RDOs mais
  objetiva, com progresso e orientação sobre tamanho e duplicidade.

### Corrigido
- Os filtros do Painel Geral e o calendário de período da Inteligência Contratual não passam mais
  por cima da barra lateral nem do cabeçalho da página.

### Removido
- Cópia antiga e sem uso do app do RDO (`App_fixed.tsx`).

## [1.5.1] - 2026-11-17

### Alterado
- RDO Online com a mesma aparência da tela inicial do portal: fundo claro, cartões brancos com
  borda fina e azul-marinho da marca nos destaques. Saiu o tema escuro.
- A barra lateral escura própria do RDO Online foi trocada pela barra lateral padrão do portal, a
  mesma do painel VLI, Capital Humano e SSMA (clara, recolhível, com seletor de módulos e conta).
- Tabelas, gráficos e etiquetas da Inteligência Contratual com cores ajustadas para fundo claro.

### Corrigido
- Os estilos do RDO Online (cartões, barra de rolagem) não afetam mais as outras telas depois que
  o módulo é aberto.

## [1.5.0] - 2026-11-08

### Adicionado
- RDO Online: modelo de RDO **Vale — Projeto Novas Ferrovias**, escolhido por obra no cadastro
  (Minhas Obras > editar obra > Modelo de RDO). A IA lê o RDO da Vale com atividades por lado e km,
  quantidade do "total", mão de obra e equipamentos por turno (em operação e fiscalizado),
  condição da área, clima, prazos, comentários e assinaturas.
- As atividades do RDO Vale, que não trazem código, são ligadas ao item da PQ da obra pela IA.
  Só códigos que existem na PQ são aceitos; os incertos ficam com status "Revisar".
- Importação da Planilha de Quantidades e Preços (PQ) da Vale na aba Serviços da obra, usando o
  CÓD. ATIVIDADE como código (o número do ITEM se repete na PQ).
- Na edição do RDO, o código da atividade é escolhido numa lista com os itens da tabela da obra.

### Alterado
- O envio de RDOs não grava de novo um RDO que a turma já tem com a mesma data e número; o
  sistema lista os arquivos ignorados.
- Quando a IA está sobrecarregada, o servidor tenta de novo automaticamente antes de avisar o usuário.

## [1.4.3] - 2026-11-04

### Corrigido
- RDO Online: o planejamento diário das equipes passa a ser gravado no banco. Antes ficava só no
  navegador de quem digitou: cada computador via um planejamento diferente e limpar o navegador
  apagava tudo.
- RDO Online: falhas ao salvar contratos, dimensões, composições, histogramas e edições de RDO
  aparecem na tela. Antes a tela mostrava "Salvo" e o dado ficava só no navegador (aconteceu com
  todo Visualizador e com todos os usuários entre 12/10 e 04/11/2026).
- RDO Online: as telas só mostram "Salvo" depois de o banco confirmar; em caso de erro, a edição
  continua na tela para tentar de novo.
- RDO Online: item excluído do histograma não volta mais ao recarregar a página.
- RDO Online: no envio de vários RDOs, os que já foram processados antes de uma falha aparecem na
  lista na hora, sem precisar recarregar.

### Adicionado
- RDO Online: ao abrir o módulo, dados que ficaram só no navegador são comparados com o banco.
  Se houver algo que o banco não tem, aparece um aviso para enviar (Gerente e Administrador),
  baixar em arquivo ou descartar. Cópias iguais às do banco são apagadas do navegador.

### Alterado
- RDO Online: os dados de contrato de todas as obras são carregados numa única consulta.

## [1.4.2] - 2026-11-04

### Segurança
- A chave do Gemini saiu do código publicado. Antes ela ia junto no JavaScript do site e qualquer
  pessoa podia copiá-la. Agora a IA do RDO Online (leitura de RDOs, composições e análises) e do
  Capital Humano (análise de horas extras) passa pela Cloud Function `aiGenerateContent`, que guarda
  a chave no Secret Manager e só atende quem tem o módulo liberado no perfil.

### Alterado
- Arquivos acima de 7 MB enviados à IA são recusados com aviso, em vez de falhar sem explicação.
- O upload de RDOs mostra o motivo real da falha (permissão, tamanho, limite de uso da IA).

## [1.4.1] - 2026-11-04

### Corrigido
- Obras e RDO Online voltam a exibir os dados (555 RDOs, 3.034 registros de produção, equipes,
  projetos e equipamentos). Desde 12/10/2026 as regras do Firestore não tinham regra para essas
  coleções e bloqueavam todo acesso; os dados nunca foram apagados.

### Segurança
- As coleções de Obras e RDO passam a exigir login e o módulo liberado no perfil (antes de 12/10
  ficavam abertas na internet, sem login). Visualizador só lê; Gerente e Administrador gravam,
  como descrito no IAM.
- Publicada a regra que só deixa super admin alterar liberações individuais (`features`).

## [1.4.0] - 2026-11-02

### Alterado
- Nova tela inicial ocupando a largura toda e cabendo na janela no computador: destaque com a
  foto da obra e saudação, áreas do portal numeradas e barra superior com usuário e sair.
  O carrossel de banners foi retirado.

### Adicionado
- Agenda de Eventos na tela inicial: 17 eventos (construção, ferrovias, tecnologia, gestão e agro)
  com data, local, comentário e link oficial, filtro por categoria e datas conferidas em 02/11/2026.
  A lista fica em `src/pages/CentroInteligencia/sectorEvents.ts`.
- Faixa rolante de indicadores na tela inicial (pausa ao passar o mouse; clique abre a página).
- Página Indicadores de Mercado (fase 1), aberta a todos os usuários, com atalho abaixo da agenda: INCC-M, INCC-DI, Selic,
  IPCA, IGP-M, dólar PTAX, PIB da construção e Boletim Focus, direto do Banco Central e do IBGE,
  com minigráfico, variação, fonte e cache local quando uma fonte sai do ar.

### Removido
- Banners do carrossel (`src/assets/carousel`).

## [1.3.0] - 2026-11-02

### Alterado
- Nova tela de login: capa institucional à esquerda e formulário claro à direita, com o logo
  DR, "19 Anos · Construindo História" e opção de mostrar a senha. No celular aparece só o formulário.
- Aba do navegador: título "Grupo DR - Centro de Inteligência" e ícone com o logo DR
  (também na tela inicial do celular).

### Removido
- Vídeo de fundo do login antigo (`login-bg.mp4`, 15 MB).

## [1.2.1] - 2026-10-31

### Segurança
- Gestão de usuários e Cloud Functions de contas só para super admin e admin do IAM, o mesmo
  critério das regras do Firestore. Administradores CH, Comercial e Obras deixam de ver a
  página (que já não funcionava para eles).
- Cloud Functions de contas passam a Node.js 22.

## [1.2.0] - 2026-10-31

### Adicionado
- IAM: caixa "Auditoria de Ponto (piloto)" no perfil, visível só para super admin, para
  liberar ou retirar o acesso sem mexer direto no banco.

### Segurança
- Regras do Firestore: só super admin altera liberações individuais (`features`) de um
  perfil; administradores do IAM continuam editando papéis e escopos.

### Documentação
- README: papéis do Capital Humano, formato dos centros de custo e liberações individuais.

## [1.1.1] - 2026-10-31

### Alterado
- Cloud Functions passam a rodar em Node.js 22: o Google desativou o Node.js 20 em
  30/10/2026 e nenhuma função podia mais ser publicada.

## [1.1.0] - 2026-10-31

### Adicionado
- Capital Humano: aba Auditoria de Ponto (Carol Clock In), em piloto. Importação da exportação
  da Carol, mapa e cercas por obra, linha do tempo e detalhe das batidas, cruzamento por CPF
  com o cadastro do RM.

### Segurança
- Auditoria de Ponto liberada individualmente (`features.clockinAudit` no perfil), na tela,
  nas regras do Firestore e na Cloud Function `hcFetchEmployees`. Super admin não tem acesso
  automático.

## [1.0.0] - 2026-10-31

Primeira versão numerada. Passa a ser exibida no canto inferior direito de todas as telas.

### Adicionado
- Selo com versão, commit e data de publicação no rodapé (clique copia para chamados).
- Capital Humano: botões "Salvar" e "Salvar e enviar ao diretor" para gerentes e Administrador CH.

### Alterado
- Capital Humano: papéis do fluxo de horas extras. Diretor/Presidente só aprova ou devolve;
  Administrador CH segue o fluxo do gerente e não aprova; só super admin altera horas aprovadas.
- IAM: centros de custo do escopo são gravados sem ponto (mesmo formato dos lançamentos).

### Corrigido
- Regras do Firestore: perfis sem o campo `isSuperAdmin` (38 de 53) não conseguiam gravar nem
  ler o planejamento de horas extras; super admins também eram bloqueados no Capital Humano.

### Segurança
- Lançamentos de horas extras só podem ser apagados por super admin.
