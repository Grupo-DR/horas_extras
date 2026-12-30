/**
 * Motor de cálculo da Visão Gerencial — porte fiel em TypeScript das medidas DAX
 * validadas em `src/modules/financeiro/legacy/engine.js` e `legacy/config/gerencial.js`.
 */

export type IndicadorGerencial = 'Margem Bruta' | 'Receita/Medições' | 'Custos/Despesas';
export type ComparativoGerencial = 'Budget' | 'Forecast';
export type ReceitaBaseMode = 'medicao' | 'faturamento';
export type StatusTone = 'blue' | 'green' | 'yellow' | 'red' | 'gray';

export interface FinPlanoVersao {
  tipo: 'budget' | 'forecast';
  ano: number;
  nome: string;
  tipoForecast: string | null;
  revisao: number | null;
}

export interface FinConsultaMeta {
  versoes: FinPlanoVersao[];
  fontesCarregadas: string[];
  fontesAusentes: string[];
  temMedicao: boolean;
  anosDisponiveis: number[];
  geradoEm: string;
  /** Meses (AAAAMM) com lançamentos no razão Totvs carregado. Fora deles, o Real de custos está incompleto. */
  mesesRazao?: number[];
  /** Meses (AAAAMM) com medições digitadas/importadas. */
  mesesMedicao?: number[];
}

/** Formato colunar compacto devolvido pela Cloud Function `finConsulta`. */
export interface FinConsultaPayload {
  /**
   * [ccTotvs, ccDr, tipoCc, regional, identificação (nome da obra), status ("Ativo"/"Inativo")].
   * Os dois últimos só vêm nas versões novas de finConsulta.
   */
  cc: [string, string | null, string | null, string | null, (string | null)?, (string | null)?][];
  /** [conta, descricao, grupo, tipoConta, tipoConta2] */
  conta: [string, string | null, string | null, string | null, string | null][];
  fato: {
    c: number[];
    k: number[];
    m: number[];
    /**
     * 0 = Real, 1 = Budget, 2 = Forecast, 3 = impostos calculados sobre as medições (Real do modo
     * Medição, regra 6.2; valores negativos como na contabilidade).
     */
    s: number[];
    v: number[];
  };
  meta: FinConsultaMeta;
}

export interface GerencialFilters {
  indicador: IndicadorGerencial;
  tipo: ComparativoGerencial;
  tipoCC: string[];
  regional: string[];
  anos: number[];
  meses: number[];
  receitaBase: ReceitaBaseMode;
  /** Só estes CC DR (vazio/ausente = todos). Usado no demonstrativo da obra em Centros de Custo. */
  ccdr?: string[];
  /**
   * Só centros de custo ativos (status da dimensão). O CC DR conta como ativo se algum CC TOTVS
   * dele estiver ativo. Sem status no payload (finConsulta antiga), não filtra.
   */
  apenasAtivos?: boolean;
}

export const MESES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export const INDICADORES_GERENCIAIS: readonly IndicadorGerencial[] = [
  'Margem Bruta',
  'Receita/Medições',
  'Custos/Despesas',
] as const;

export const COMPARATIVOS_GERENCIAIS: readonly ComparativoGerencial[] = ['Budget', 'Forecast'] as const;

/** Exatamente os mesmos CC DR excluídos na página Dashboard de `legacy/config/gerencial.js`. */
export const DASHBOARD_EXCLUDED_CCDR = new Set([
  '100.1', '100.2', '100.3', '100.4', '100.5',
  '200.0', '201.1', '201.2', '201.5', '201.7', '201.8', '201.9',
  '202.0', '202.2', '202.3', '202.4', '202.5', '202.6', '202.7', '202.8', '202.9',
  '203.0', '203.1', '203.2', '203.3', '203.4', '203.5', '203.6', '203.7', '203.8', '203.9',
  '204.0', '204.2', '204.3', '204.4', '204.5', '9999',
]);

const ALLOWED_TIPO_CC = new Set(['Construtora', 'Rental', 'Sede', 'Gestão de Ativos']);
const REG_ORDER = ['Regional 01', 'Regional 02', 'Sede'] as const;
const GESTAO_ATIVOS = 'Gestão de Ativos';
const REG_SEDE = 2;
const REG_ATIVOS = 4;
const REG_KEYS = 5;

// ─── Semântica DAX de BLANK ──────────────────────────────────────────────────

const isB = (v: number | null | undefined): v is null | undefined => v === null || v === undefined;
const add = (...vals: (number | null | undefined)[]): number | null => {
  let sum: number | null = null;
  for (const v of vals) {
    if (!isB(v)) sum = (sum ?? 0) + v;
  }
  return sum;
};
const absVal = (v: number | null | undefined): number | null => (isB(v) ? null : Math.abs(v));
const snap1 = (r: number) => (Math.abs(r - 1) < 1e-9 ? 1 : r);
const div = (a: number | null | undefined, b: number | null | undefined): number | null =>
  isB(b) || b === 0 || isB(a) ? null : snap1(a / b);
const sub = (a: number | null | undefined, b: number | null | undefined): number | null =>
  isB(a) && isB(b) ? null : (a ?? 0) - (b ?? 0);
const z = (v: number | null | undefined): number => (isB(v) ? 0 : v);
const clamp01 = (v: number | null | undefined): number => Math.min(1, Math.max(0, z(v)));

const upper = (s: string | null | undefined): string => (s ?? '').toUpperCase();
const cmpText = (a: string | null | undefined, b: string | null | undefined): number =>
  (a ?? '').localeCompare(b ?? '', 'pt-BR', { sensitivity: 'accent' });

const isMed = (s: string | null | undefined): boolean => {
  const u = upper(s);
  return u.includes('MEDIÇÃO') || u.includes('MEDICAO');
};
const isRB = (s: string | null | undefined): boolean => upper(s).includes('RECEITA BRUTA');
const isFat = (s: string | null | undefined): boolean => upper(s).includes('FATURAMENTO');
const grupoExcl = (s: string | null | undefined): boolean => isMed(s) || isRB(s);

// ─── Formatação pt-BR ────────────────────────────────────────────────────────

export const fmtBrl = (v: number | null | undefined): string => {
  if (isB(v)) return '–';
  if (Math.abs(v) < 0.005) return 'R$ 0,00';
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

export const fmtBrlCompact = (v: number | null | undefined): string => {
  if (isB(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e6) {
    return `${v < 0 ? '-' : ''}R$ ${(a / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  }
  if (a >= 1e3) {
    return `${v < 0 ? '-' : ''}R$ ${(a / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  }
  return fmtBrl(v);
};

export const fmtPct = (v: number | null | undefined, dec = 1): string => {
  if (isB(v)) return '–';
  return `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}%`;
};

export const fmtDeltaPP = (v: number | null | undefined): string => {
  if (isB(v)) return '–';
  const pp = v * 100;
  const sign = pp > 0.05 ? '+' : pp < -0.05 ? '-' : '';
  return `${sign}${Math.abs(pp).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`;
};

/** Diferença de margens com sinal, em % (−21,7%). Ex.: prevista −5,4% e real −27,1% → −21,7%. */
export const fmtDeltaPct = (v: number | null | undefined): string => {
  if (isB(v)) return '–';
  const pct = v * 100;
  const sign = pct > 0.05 ? '+' : pct < -0.05 ? '-' : '';
  return `${sign}${Math.abs(pct).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
};

// ─── Status visual (regras exatas do engine.js) ──────────────────────────────

export const statusOfRatio = (
  r: number | null,
  ehCusto: boolean
): { tone: StatusTone; label: string; color: string } => {
  if (isB(r)) return { tone: 'gray', label: 'Sem dados', color: '#94a3b8' };
  if (ehCusto) {
    if (r > 1) return { tone: 'red', label: 'Acima do previsto', color: '#dc2626' };
    if (r >= 0.95) return { tone: 'green', label: 'Dentro do plano', color: '#16a34a' };
    if (r >= 0.90) return { tone: 'yellow', label: 'Atenção', color: '#f59e0b' };
    return { tone: 'blue', label: 'Economia', color: '#2563eb' };
  }
  if (r > 1) return { tone: 'blue', label: 'Acima do plano', color: '#2563eb' };
  if (r >= 0.95) return { tone: 'green', label: 'Dentro do plano', color: '#16a34a' };
  if (r >= 0.90) return { tone: 'yellow', label: 'Atenção', color: '#f59e0b' };
  return { tone: 'red', label: 'Crítico', color: '#dc2626' };
};

/**
 * Cor do desvio na DRE e nos cards: só verde (favorável) ou vermelho (desfavorável).
 * Compara os valores com sinal: custo vem negativo, então gastar menos que o previsto dá
 * um real MAIOR que o comparativo — a mesma regra vale para receita, custo e resultado.
 */
export const toneOfDesvio = (real: number | null | undefined, comp: number | null | undefined): StatusTone => {
  if (isB(real) || isB(comp)) return 'gray';
  return real >= comp - 0.005 ? 'green' : 'red';
};

/**
 * Análise vertical de uma linha do demonstrativo: quanto ela representa do faturamento
 * (comparativo sobre o faturamento do comparativo; real sobre o faturamento real), a diferença
 * em R$ e a aderência (diferença entre as duas participações).
 * Valores com sinal (custo negativo): participação real maior que a prevista é favorável,
 * tanto em receita quanto em custo. Diferença até −0,05% conta como aderente (arredonda para 0,0%).
 */
export interface DreAnaliseVertical {
  compPct: number | null;
  realPct: number | null;
  difPct: number | null;
  aderente: boolean | null;
  difRs: number | null;
  difRsTone: StatusTone;
}

export const TOLERANCIA_ADERENCIA = 0.0005;

export const analiseVertical = (cell: DreCell, faturamento: DreCell): DreAnaliseVertical => {
  const base = (v: number | null) => (isB(v) || v <= 0 ? null : v);
  const compPct = cell.comp === null && cell.real === null ? null : div(cell.comp ?? 0, base(faturamento.comp));
  const realPct = cell.comp === null && cell.real === null ? null : div(cell.real ?? 0, base(faturamento.real));
  const difPct = isB(compPct) || isB(realPct) ? null : realPct - compPct;
  const difRs = sub(cell.real, cell.comp);
  return {
    compPct,
    realPct,
    difPct,
    aderente: difPct === null ? null : difPct >= -TOLERANCIA_ADERENCIA,
    difRs,
    difRsTone: difRs === null ? 'gray' : difRs >= -0.005 ? 'green' : 'red',
  };
};

/** Mesma regra para valores em módulo (cards de custo mostram o custo positivo). */
const toneOfCard = (real: number | null, comp: number | null, menorEhMelhor: boolean): StatusTone =>
  menorEhMelhor ? toneOfDesvio(isB(real) ? real : -real, isB(comp) ? comp : -comp) : toneOfDesvio(real, comp);

const TONE_COLOR: Record<StatusTone, string> = {
  blue: '#2563eb',
  green: '#16a34a',
  yellow: '#f59e0b',
  red: '#dc2626',
  gray: '#94a3b8',
};

// ─── Estruturas internas de agregação ────────────────────────────────────────

interface CcMeta {
  cct: string | null;
  ccdr: string | null;
  tipo: string | null;
  reg: string | null;
  nome: string | null;
  status: string | null;
}

interface ContaMeta {
  conta: string;
  desc: string | null;
  grupo: string | null;
  tc: string | null;
  tc2: string | null;
}

/** Cenários no fato: Real, Budget, Forecast e impostos sobre medição; 4 tipos de conta × (soma, contagem). */
const N_CENARIOS = 4;
const CEN_IMPOSTOS_MEDICAO = 3;
const T_LEN = N_CENARIOS * 8;

const TCI: Record<string, number> = {
  Faturamento: 0,
  Impostos: 1,
  Despesa: 2,
  'Medição': 3,
};

interface Metrics {
  bRec: number | null;
  bImp: number | null;
  bCus: number | null;
  bTot: number | null;
  fRec: number | null;
  fImp: number | null;
  fCus: number | null;
  fTot: number | null;
  rRec: number | null;
  rImp: number | null;
  rCus: number | null;
  rTot: number | null;
  bML: number | null;
  fML: number | null;
  rML: number | null;
}

export interface IndicadorCardResult {
  key: string;
  title: string;
  /** Linha de contexto acima do título (ex.: "Obras · Regional 01 + 02"). */
  subtitle: string;
  /** Como mostrar real/comparativo: moeda ou percentual (margem). */
  format: 'brl' | 'pct';
  isMain: boolean;
  real: number | null;
  comp: number | null;
  delta: number | null;
  atingimento: number | null;
  ringPct: number;
  tone: StatusTone;
  statusLabel: string;
  color: string;
}

export interface MonthlyEvolutionRow {
  month: number | null;
  label: string;
  budget: number | null;
  forecast: number | null;
  real: number | null;
  desvBudget: number | null;
  desvBudgetTone: StatusTone;
  desvForecast: number | null;
  desvForecastTone: StatusTone;
  isTotal?: boolean;
}

export interface DreCell {
  comp: number | null;
  real: number | null;
  result: number | null;
  tone: StatusTone;
}

export interface DreAccountRow {
  conta: string;
  cells: DreCell[];
}

export interface DreDescRow {
  desc: string;
  cells: DreCell[];
  contas: DreAccountRow[];
}

export interface DreGroupRow {
  grupo: string;
  cells: DreCell[];
  descs: DreDescRow[];
}

export interface DreGerencialResult {
  columns: string[];
  /** Quando as colunas representam meses (1..12), traz o número do mês de cada coluna (exceto Total). */
  meses?: number[];
  kpiLabel: string;
  kpiCells: DreCell[];
  /** Contas que formam a linha de receita (só na exportação, para abrir as notas de cliente). */
  kpiContas: DreAccountRow[];
  groups: DreGroupRow[];
  totalCells: DreCell[];
}

/** O que a exportação detalhada precisa para buscar e posicionar os lançamentos. */
export interface ExportacaoLancamentos {
  /** cc_totvs que passam nos filtros de tipo de CC e regional. */
  ccs: string[];
  /** Lançamentos sem CC reconhecido entram (sem filtro de tipo/regional). */
  semCc: boolean;
  /** cc_totvs → coluna da DRE (0 Regional 01, 1 Regional 02, 2 Sede + Ativos; null = só no Total). */
  colunaPorCc: Record<string, number | null>;
}

/** Real × previsto de um indicador numa linha do ranking de centros de custo. */
export interface RankingMetrica {
  real: number | null;
  comp: number | null;
  /** Receita e custo: real ÷ previsto. Margem: real − previsto (diferença de margens). */
  desvio: number | null;
  tone: StatusTone;
}

export interface CcRankingRow {
  ccdr: string;
  nome: string | null;
  regional: string | null;
  tipoCC: string | null;
  receita: RankingMetrica;
  custo: RankingMetrica;
  margem: RankingMetrica;
}

export interface DashboardGerencialSnapshot {
  cards: IndicadorCardResult[];
  /** Uma linha por CC DR (filtros de período, tipo de CC e regional aplicados). */
  ranking: CcRankingRow[];
  rankingTotal: CcRankingRow;
  exportacao: ExportacaoLancamentos;
  monthly: MonthlyEvolutionRow[];
  dre: DreGerencialResult;
  /** Mesmo demonstrativo de `dre`, aberto mês a mês (colunas por mês ativo + Total). */
  dreMensal: DreGerencialResult;
  options: {
    anos: number[];
    tipoCC: string[];
    regionais: string[];
  };
  /** O payload trouxe o status dos CCs (dá para filtrar só os ativos). */
  temStatusCc: boolean;
  /** Receita, impostos, custos diretos/indiretos e despesas da Sede (aba Análise de Dados). */
  estrutura: EstruturaCustos;
  /** Demonstração do Resultado pelo plano de contas (aba Análise de Dados). */
  dreContabil: DreContabil;
}


// ─── Estrutura de custos (aba Análise de Dados) ──────────────────────────────

/** DIR = custo direto, IND = custo indireto (CCs de obra), ADM = despesa administrativa (CCs da Sede). */
export type CategoriaCusto = 'DIR' | 'IND' | 'ADM';

export const CATEGORIA_LABEL: Record<CategoriaCusto, string> = {
  DIR: 'Custos Diretos',
  IND: 'Custos Indiretos',
  ADM: 'Despesas Administrativas (Sede)',
};

export interface EstruturaValor {
  comp: number | null;
  real: number | null;
}

export interface EstruturaConta extends EstruturaValor {
  conta: string;
  desc: string | null;
}

export interface EstruturaGrupo extends EstruturaValor {
  grupo: string;
  contas: EstruturaConta[];
}

export type EstruturaLinhaKey = 'FAT' | 'IMP' | 'RL' | 'DIR' | 'IND' | 'MO' | 'ADM' | 'RES';

export interface EstruturaLinha extends EstruturaValor {
  key: EstruturaLinhaKey;
  label: string;
  /** Subtotais (Receita Líquida, Margem das Obras, Resultado) aparecem em destaque. */
  subtotal: boolean;
  /** Só nas linhas de custo: grupos → contas. */
  grupos?: EstruturaGrupo[];
}

export interface EstruturaMes {
  month: number;
  label: string;
  fat: EstruturaValor;
  DIR: EstruturaValor;
  IND: EstruturaValor;
  ADM: EstruturaValor;
}

export interface EstruturaCustos {
  linhas: EstruturaLinha[];
  mensal: EstruturaMes[];
  /** cc_totvs do filtro separados entre obras e Sede (para abrir os lançamentos de cada categoria). */
  ccsObras: string[];
  ccsSede: string[];
}

// ─── DRE contábil (aba Análise de Dados) ─────────────────────────────────────

/**
 * Linhas da Demonstração do Resultado (Lei 6.404/76, art. 187; CPC 26), pela natureza da conta no plano:
 * 3.1/3.2 receita bruta · 3.3/3.4 deduções · 4 custo dos serviços prestados · 5.1 despesas operacionais.
 * Depreciação e amortização saem de custos e despesas e ficam numa linha própria (EBITDA → EBIT).
 */
export type DreContabilLinhaKey =
  | 'RB' | 'DED' | 'RL' | 'CSP' | 'LB' | 'DESP' | 'OUT' | 'EBITDA' | 'DA' | 'EBIT' | 'FIN' | 'LAIR' | 'IR' | 'LL'
  | 'LAC' | 'EBITL';

export interface DreContabilConta extends EstruturaValor {
  conta: string;
  desc: string | null;
  /** Medições e impostos calculados sobre elas não têm lançamentos no razão. */
  semLancamentos: boolean;
}

export interface DreContabilSub extends EstruturaValor {
  label: string;
  contas: DreContabilConta[];
}

export interface DreContabilLinha extends EstruturaValor {
  key: DreContabilLinhaKey;
  label: string;
  subtotal: boolean;
  subs: DreContabilSub[];
}

export interface DreContabil {
  linhas: DreContabilLinha[];
  /** Avisos de leitura (ex.: razão sem resultado financeiro e sem IR/CSLL). */
  observacoes: string[];
}

/** Natureza do gasto pelo 4º nível do plano (4.1.2.01 → 01). */
export const NATUREZA_GASTO: Record<string, string> = {
  '01': 'Pessoal, encargos e benefícios',
  '02': 'Locações',
  '03': 'Combustíveis',
  '04': 'Transporte',
  '05': 'Alojamento e estadias',
  '06': 'Materiais, insumos, ferramentas e EPIs',
  '07': 'Veículos, máquinas e equipamentos',
  '08': 'Informática e telecomunicações',
  '09': 'Gerais e administrativas',
};

/** Contas de PIS/COFINS/ISS do plano (quando a descrição não diz o imposto). */
const IMPOSTO_POR_CONTA: Record<string, string> = {
  '3.4.1.01.000001': 'ISS', '3.4.1.01.000002': 'PIS', '3.4.1.01.000003': 'COFINS',
  '3.4.1.02.000001': 'PIS', '3.4.1.02.000002': 'COFINS', '3.4.1.02.000003': 'PIS',
  '3.4.1.02.000004': 'COFINS', '3.4.1.02.000007': 'ISS',
};

const RX_DA = /DEPRECIA|AMORTIZA|EXAUST/;
const RX_IR = /IMPOSTO DE RENDA|\bIRPJ\b|\bCSLL\b|CONTRIBUICAO SOCIAL SOBRE (O )?LUCRO/;
const RX_FIN_REC = /RENDIMENTO|RECEITAS? FINANCEIRA|JUROS (ATIVOS|RECEBIDOS)|DESCONTOS? OBTIDO|VARIACAO CAMBIAL ATIVA|VARIACAO MONETARIA ATIVA/;
const RX_FIN = /JUROS|FINANCEIR|\bIOF\b|TARIFAS? BANC|DESPESAS? BANC|VARIACAO (CAMBIAL|MONETARIA)|DESCONTOS? CONCEDIDO|ENCARGOS FINANC/;

const semAcento = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/**
 * Linha e sublinha da DRE para uma conta. null = fora da DRE (contas patrimoniais ou sem código).
 * `tipoConta` é o Tipo Conta da dimensão ("Medição" identifica a conta de medições).
 */
export const classificarContaDre = (
  conta: string,
  desc: string | null,
  grupo: string | null,
  tipoConta: string | null
): { linha: DreContabilLinhaKey; sub: string } | null => {
  const c = (conta ?? '').trim();
  const d = semAcento(desc);
  // Lacunas: Budget/Forecast de negócios ainda não contratados. Ficam fora da comparação com o Real.
  if (/LACUNA/.test(semAcento(c)) || /LACUNA/.test(semAcento(grupo))) {
    const sub = tipoConta === 'Faturamento' ? 'Receitas' : tipoConta === 'Impostos' ? 'Deduções' : 'Custos e despesas';
    return { linha: 'LAC', sub };
  }
  if (tipoConta === 'Medição' || c.startsWith('0.')) return { linha: 'RB', sub: 'Medições de obra' };
  const nivel = c.split('.');
  // A dimensão manda quando contradiz o plano (conta 3.x marcada como Despesa é custo).
  if (nivel[0] === '3' && tipoConta === 'Despesa') nivel[0] = '4';
  if (nivel[0] === '3') {
    if (nivel[1] === '3' || nivel[1] === '4' || tipoConta === 'Impostos') {
      const imposto =
        /\bISS\b/.test(d) ? 'ISS' : /\bPIS\b/.test(d) ? 'PIS' : /COFINS/.test(d) ? 'COFINS' : IMPOSTO_POR_CONTA[c] ?? 'Outras deduções';
      return { linha: 'DED', sub: imposto };
    }
    if (nivel[1] === '1' || nivel[1] === '2') {
      return { linha: 'RB', sub: /LOCAC/.test(d) ? 'Locação de bens' : /CONSORCIO/.test(d) ? 'Consórcios' : 'Prestação de serviços' };
    }
    if (RX_FIN_REC.test(d) || RX_FIN.test(d)) return { linha: 'FIN', sub: 'Receitas financeiras' };
    return { linha: 'OUT', sub: 'Outras receitas operacionais' };
  }
  if (nivel[0] === '4' || nivel[0] === '5') {
    if (RX_IR.test(d)) return { linha: 'IR', sub: 'IRPJ e CSLL' };
    const ehDa = RX_DA.test(d) || /^11\b/.test((grupo ?? '').trim());
    if (ehDa) return { linha: 'DA', sub: nivel[0] === '4' ? 'Nos custos dos serviços' : 'Nas despesas operacionais' };
    if (nivel[0] === '5' && nivel[1] !== '1') {
      if (RX_FIN.test(d)) return { linha: 'FIN', sub: 'Despesas financeiras' };
      return { linha: 'OUT', sub: 'Outras despesas operacionais' };
    }
    if (RX_FIN.test(d) && !/SEGURO/.test(d)) return { linha: 'FIN', sub: 'Despesas financeiras' };
    const natureza = NATUREZA_GASTO[nivel[3] ?? ''] ?? 'Outros';
    return { linha: nivel[0] === '4' ? 'CSP' : 'DESP', sub: natureza };
  }
  if (nivel[0] === '6' || nivel[0] === '7') {
    if (RX_IR.test(d)) return { linha: 'IR', sub: 'IRPJ e CSLL' };
    if (RX_FIN_REC.test(d)) return { linha: 'FIN', sub: 'Receitas financeiras' };
    if (RX_FIN.test(d)) return { linha: 'FIN', sub: 'Despesas financeiras' };
    return { linha: 'OUT', sub: 'Outras receitas e despesas' };
  }
  // Fora do plano de contas (ex.: Budget 2025 com o custo da obra numa linha única "CUSTOS - 3045.01"):
  // vale o tipo da dimensão, para o valor não sumir da DRE.
  if (tipoConta === 'Despesa') return { linha: 'CSP', sub: SUB_SEM_ABERTURA };
  if (tipoConta === 'Faturamento') return { linha: 'RB', sub: 'Prestação de serviços' };
  if (tipoConta === 'Impostos') return { linha: 'DED', sub: 'Outras deduções' };
  return null;
};

/** Natureza dos custos orçados numa linha única, sem conta do plano. */
export const SUB_SEM_ABERTURA = 'Custos orçados sem abertura por conta';

/**
 * Direto ou indireto pela dimensão de contas (Tipo Conta 2). Sem a marcação, pelo número da conta:
 * terceiro nível 2 (4.1.2…) = direto; 1 (4.1.1…, 5.1.1…) = indireto.
 */
export const classificarDiretoIndireto = (conta: string, tipoConta2: string | null | undefined): 'DIR' | 'IND' => {
  const t = (tipoConta2 ?? '').trim().toUpperCase();
  if (t === 'DIRETO') return 'DIR';
  if (t === 'INDIRETO') return 'IND';
  return conta.split('.')[2] === '2' ? 'DIR' : 'IND';
};

// ─── Cálculo completo da Página 1 (Dashboard Gerencial) ──────────────────────

export const computeDashboardGerencial = (
  D: FinConsultaPayload,
  filters: GerencialFilters
): DashboardGerencialSnapshot => {
  const NCC = D.cc.length;
  const NK = D.conta.length;

  const CC: CcMeta[] = D.cc.map(r => ({ cct: r[0], ccdr: r[1], tipo: r[2], reg: r[3], nome: r[4] ?? null, status: r[5] ?? null }));
  CC.push({ cct: null, ccdr: null, tipo: null, reg: null, nome: null, status: null }); // índice NCC = CC sem correspondência

  const K: ContaMeta[] = D.conta.map(r => ({
    conta: r[0],
    desc: r[1],
    grupo: r[2],
    tc: r[3],
    tc2: r[4],
  }));

  const TC = K.map(k => (k.tc && k.tc in TCI ? TCI[k.tc] : -1));
  // 0 Regional 01 · 1 Regional 02 · 2 Sede · 3 demais (encerrados, lacuna…) · 4 Gestão de Ativos
  const regKey = CC.map(c => {
    const idx = c.reg ? REG_ORDER.indexOf(c.reg as (typeof REG_ORDER)[number]) : -1;
    if (idx >= 0) return idx;
    if (c.reg === GESTAO_ATIVOS || c.tipo === GESTAO_ATIVOS) return REG_ATIVOS;
    return 3;
  });

  // Opções dinâmicas para os slicers (mesmo filtro visual de gerencial.js)
  const tipoCCSet = new Set<string>();
  const regSet = new Set<string>();
  for (let i = 0; i < NCC; i++) {
    const c = CC[i];
    if (c.ccdr && DASHBOARD_EXCLUDED_CCDR.has(c.ccdr)) continue;
    if (c.tipo && ALLOWED_TIPO_CC.has(c.tipo)) {
      tipoCCSet.add(c.tipo);
      const tipoMatches = filters.tipoCC.length === 0 || filters.tipoCC.includes(c.tipo);
      if (tipoMatches && c.reg && c.reg !== 'Encerrado') {
        regSet.add(c.reg);
      }
    }
  }
  const tipoCCOptions = Array.from(tipoCCSet).sort(cmpText);
  const regionalOptions = Array.from(regSet).sort(cmpText);
  const anosOptions = D.meta.anosDisponiveis.length > 0 ? D.meta.anosDisponiveis : [2026, 2025];

  // CC ativo: pelo status da dimensão; o CC DR é ativo se algum CC TOTVS dele for.
  const temStatus = CC.some(c => c.status != null && c.status !== '');
  const filtrarAtivos = !!filters.apenasAtivos && temStatus;
  const ehAtivo = (st: string | null) => (st ?? '').trim().toUpperCase() === 'ATIVO';
  const ccdrAtivos = new Set<string>();
  for (const c of CC) if (c.ccdr && ehAtivo(c.status)) ccdrAtivos.add(c.ccdr);
  const ccAtivo = (c: CcMeta) => (c.ccdr ? ccdrAtivos.has(c.ccdr) : ehAtivo(c.status));

  // Máscaras de contexto
  const ccOK = new Uint8Array(NCC + 1);
  for (let i = 0; i <= NCC; i++) {
    const c = CC[i];
    let ok = true;
    if (c.ccdr && DASHBOARD_EXCLUDED_CCDR.has(c.ccdr)) ok = false;
    if (ok && filters.tipoCC.length > 0 && (!c.tipo || !filters.tipoCC.includes(c.tipo))) ok = false;
    if (ok && filters.regional.length > 0 && (!c.reg || !filters.regional.includes(c.reg))) ok = false;
    if (ok && filters.ccdr && filters.ccdr.length > 0 && (!c.ccdr || !filters.ccdr.includes(c.ccdr))) ok = false;
    if (ok && filtrarAtivos && (i === NCC || !ccAtivo(c))) ok = false;
    ccOK[i] = ok ? 1 : 0;
  }

  const exportacao: ExportacaoLancamentos = { ccs: [], semCc: ccOK[NCC] === 1, colunaPorCc: {} };
  for (let i = 0; i < NCC; i++) {
    const cct = CC[i].cct;
    if (!cct) continue;
    if (ccOK[i]) exportacao.ccs.push(cct);
    const r = regKey[i];
    exportacao.colunaPorCc[cct] = r === 0 ? 0 : r === 1 ? 1 : r === REG_SEDE || r === REG_ATIVOS ? 2 : null;
  }

  const kOK = new Uint8Array(NK);
  for (let i = 0; i < NK; i++) {
    kOK[i] = K[i].grupo != null && K[i].grupo !== '' ? 1 : 0;
  }

  const anosFilter = filters.anos.length > 0 ? new Set(filters.anos) : null;
  const mesesFilter = filters.meses.length > 0 ? new Set(filters.meses) : null;
  const mOK = (ym: number): boolean => {
    const y = Math.floor(ym / 100);
    const mo = ym % 100;
    if (anosFilter && !anosFilter.has(y)) return false;
    if (mesesFilter && !mesesFilter.has(mo)) return false;
    return true;
  };

  const fa = D.fato;
  const fN = fa.v.length;
  const fc = fa.c.map(c => (c < 0 || c >= NCC ? NCC : c));

  // Receita real: Medição (tc=3) se modo 'medicao', Faturamento (tc=0) se modo 'faturamento'.
  const realRecTc = filters.receitaBase === 'medicao' ? 3 : 0;
  // Impostos reais: no modo Medição, os calculados sobre as medições (cenário 3); no Faturamento, os do razão.
  const realImpCen = filters.receitaBase === 'medicao' ? CEN_IMPOSTOS_MEDICAO : 0;

  const aggregate = <KKey>(
    groupFn: (i: number, k: number, c: number) => KKey | null,
    ignoreConta = false
  ): Map<KKey, Float64Array> => {
    const map = new Map<KKey, Float64Array>();
    for (let i = 0; i < fN; i++) {
      const c = fc[i];
      if (!ccOK[c]) continue;
      const k = fa.k[i];
      if (!ignoreConta && !kOK[k]) continue;
      if (!mOK(fa.m[i])) continue;
      const key = groupFn(i, k, c);
      if (key === null) continue;
      let T = map.get(key);
      if (!T) {
        T = new Float64Array(T_LEN);
        map.set(key, T);
      }
      const tc = TC[k];
      if (tc < 0) continue;
      const s = fa.s[i];
      if (s < 0 || s >= N_CENARIOS) continue;
      const offset = s * 8 + tc * 2;
      T[offset] += fa.v[i];
      T[offset + 1] += 1;
    }
    return map;
  };

  const sumT = (list: (Float64Array | undefined | null)[]): Float64Array | null => {
    let any = false;
    const out = new Float64Array(T_LEN);
    for (const t of list) {
      if (!t) continue;
      any = true;
      for (let j = 0; j < T_LEN; j++) out[j] += t[j];
    }
    return any ? out : null;
  };

  const gVal = (T: Float64Array | null | undefined, cen: number, tc: number): number | null =>
    T && T[cen * 8 + tc * 2 + 1] > 0 ? T[cen * 8 + tc * 2] : null;

  const calcMetrics = (T: Float64Array | null | undefined): Metrics => {
    const bRec = gVal(T, 1, 0);
    const bImp = gVal(T, 1, 1);
    const bCus = gVal(T, 1, 2);
    const fRec = gVal(T, 2, 0);
    const fImp = gVal(T, 2, 1);
    const fCus = gVal(T, 2, 2);
    const rRec = gVal(T, 0, realRecTc);
    const rImp = gVal(T, realImpCen, 1);
    const rCus = gVal(T, 0, 2);

    const bTot = add(bRec, bImp, bCus);
    const fTot = add(fRec, fImp, fCus);
    const rTot = add(rRec, rImp, rCus);

    return {
      bRec, bImp, bCus, bTot,
      fRec, fImp, fCus, fTot,
      rRec, rImp, rCus, rTot,
      bML: div(bTot, add(bRec, bImp)),
      fML: div(fTot, add(fRec, fImp)),
      rML: div(rTot, add(rRec, rImp)),
    };
  };

  const indicador = filters.indicador;
  const tipo = filters.tipo;
  const ehMargem = indicador === 'Margem Bruta';
  const ehCusto = indicador === 'Custos/Despesas';
  const ehReceita = indicador === 'Receita/Medições';

  // ── 1. Cards: Receita/Medições, Custos/Despesas das obras e da sede, Margem Bruta ──
  // Fixos (não dependem do indicador escolhido); seguem os filtros de período, tipo e regional.
  const byReg = aggregate((_i, _k, c) => regKey[c]);
  const allRegT = sumT(Array.from(byReg.values()));
  // Obras = tudo que não é Sede (Regional 01, Regional 02 e CCs sem regional/encerrados).
  const obrasT = sumT(Array.from(byReg.entries()).filter(([reg]) => reg !== REG_SEDE).map(([, t]) => t));
  const sedeT = byReg.get(REG_SEDE);

  const porTipo = <T>(budget: T, forecast: T): T => (tipo === 'Forecast' ? forecast : budget);

  const buildCard = (
    key: string,
    title: string,
    subtitle: string,
    format: 'brl' | 'pct',
    real: number | null,
    comp: number | null,
    menorEhMelhor: boolean,
    isMain = false
  ): IndicadorCardResult => {
    // Razão de margens só faz sentido com margem prevista positiva (−27% ÷ −5% não é "atingimento").
    const atingimento = format === 'pct' && !(z(comp) > 0) ? null : div(real, comp);
    const rv = menorEhMelhor ? div(comp, real) : atingimento;
    const tone = toneOfCard(real, comp, menorEhMelhor);
    const statusLabel =
      tone === 'gray'
        ? 'Sem dados'
        : menorEhMelhor
          ? tone === 'green' ? 'Dentro do previsto' : 'Acima do previsto'
          : tone === 'green' ? 'No plano ou acima' : 'Abaixo do plano';
    return {
      key,
      title,
      subtitle,
      format,
      isMain,
      real,
      comp,
      delta: sub(real, comp),
      atingimento,
      ringPct: Math.round(clamp01(rv) * 100),
      tone,
      statusLabel,
      color: TONE_COLOR[tone],
    };
  };

  const mAll = calcMetrics(allRegT);
  const mObras = calcMetrics(obrasT);
  const mSede = calcMetrics(sedeT);

  // ── Ranking por CC DR (tela Centros de Custo) ─────────────────────────────
  const metrica = (real: number | null, comp: number | null, menorEhMelhor: boolean, ehMargemLinha: boolean): RankingMetrica => ({
    real,
    comp,
    desvio: ehMargemLinha ? (isB(real) || isB(comp) ? null : real - comp) : div(real, comp),
    tone: toneOfCard(real, comp, menorEhMelhor),
  });
  const linhaRanking = (ccdr: string, meta: CcMeta | null, m: Metrics): CcRankingRow => ({
    ccdr,
    nome: meta?.nome ?? null,
    regional: meta?.reg ?? null,
    tipoCC: meta?.tipo ?? null,
    receita: metrica(absVal(m.rRec), absVal(porTipo(m.bRec, m.fRec)), false, false),
    custo: metrica(absVal(m.rCus), absVal(porTipo(m.bCus, m.fCus)), true, false),
    margem: metrica(m.rML, porTipo(m.bML, m.fML), false, true),
  });
  const metaPorCcdr = new Map<string, CcMeta>();
  for (let i = 0; i < NCC; i++) {
    const c = CC[i];
    if (c.ccdr && !metaPorCcdr.has(c.ccdr)) metaPorCcdr.set(c.ccdr, c);
  }
  const ranking: CcRankingRow[] = [];
  for (const [ccdr, T] of aggregate((_i, _k, c) => CC[c].ccdr ?? null)) {
    const row = linhaRanking(ccdr, metaPorCcdr.get(ccdr) ?? null, calcMetrics(T));
    const vazio = [row.receita, row.custo, row.margem].every(x => isB(x.real) && isB(x.comp));
    if (!vazio) ranking.push(row);
  }
  ranking.sort((a, b) => cmpText(a.ccdr, b.ccdr));

  const receitaFonte = filters.receitaBase === 'medicao' ? 'Medição' : 'Faturamento';
  const cards: IndicadorCardResult[] = [
    buildCard('RECEITA', 'Faturamento', `Receita · ${receitaFonte}`, 'brl',
      absVal(mAll.rRec), absVal(porTipo(mAll.bRec, mAll.fRec)), false),
    buildCard('CUSTO_OBRAS', 'Custo Obras', 'Custos/Despesas das obras', 'brl',
      absVal(mObras.rCus), absVal(porTipo(mObras.bCus, mObras.fCus)), true),
    buildCard('CUSTO_SEDE', 'Custo Adm', 'Custos/Despesas da sede', 'brl',
      absVal(mSede.rCus), absVal(porTipo(mSede.bCus, mSede.fCus)), true),
    buildCard('MARGEM', 'Margem Bruta', 'Consolidado', 'pct',
      mAll.rML, porTipo(mAll.bML, mAll.fML), false),
  ];

  // ── 2. Evolução Mensal ─────────────────────────────────────────────────────
  const byMonth = aggregate(i => fa.m[i] % 100);
  const monthMetric = (m: Metrics) => ({
    b: ehReceita ? absVal(m.bRec) : ehCusto ? absVal(m.bCus) : m.bML,
    f: ehReceita ? absVal(m.fRec) : ehCusto ? absVal(m.fCus) : m.fML,
    r: ehReceita ? absVal(m.rRec) : ehCusto ? absVal(m.rCus) : m.rML,
  });

  // Desvio: margem em pontos percentuais (real − previsto); receita e custo em % do previsto.
  // Dividir margens negativas (−27,1% ÷ −5,4%) dá 499% e parece melhora — por isso a margem não usa razão.
  // Cor só verde/vermelho: margem e receita melhoram para cima; custo (em módulo) melhora para baixo.
  const desvio = (real: number | null, comp: number | null) => ({
    value: ehMargem ? (isB(real) || isB(comp) ? null : real - comp) : div(real, comp),
    tone: toneOfCard(real, comp, ehCusto),
  });

  const monthly: MonthlyEvolutionRow[] = [];
  for (let mo = 1; mo <= 12; mo++) {
    if (mesesFilter && !mesesFilter.has(mo)) continue;
    const mv = monthMetric(calcMetrics(byMonth.get(mo)));
    if (isB(mv.b) && isB(mv.f) && isB(mv.r)) continue;
    const db = desvio(mv.r, mv.b);
    const df = desvio(mv.r, mv.f);
    monthly.push({
      month: mo,
      label: MESES_PT[mo - 1],
      budget: mv.b,
      forecast: mv.f,
      real: mv.r,
      desvBudget: db.value,
      desvBudgetTone: db.tone,
      desvForecast: df.value,
      desvForecastTone: df.tone,
    });
  }

  const totMonthVals = monthMetric(calcMetrics(sumT(Array.from(byMonth.values()))));
  const totDb = desvio(totMonthVals.r, totMonthVals.b);
  const totDf = desvio(totMonthVals.r, totMonthVals.f);
  monthly.push({
    month: null,
    label: 'Total',
    budget: totMonthVals.b,
    forecast: totMonthVals.f,
    real: totMonthVals.r,
    desvBudget: totDb.value,
    desvBudgetTone: totDb.tone,
    desvForecast: totDf.value,
    desvForecastTone: totDf.tone,
    isTotal: true,
  });

  // ── 3. Demonstrativos (Regional 01 | Regional 02 | Sede + Ativos | Total)
  // Sede e Gestão de Ativos dividem a terceira coluna; o nome segue o que o filtro deixa entrar.
  const temNoFiltro = (reg: number) => regKey.some((r, i) => r === reg && ccOK[i] === 1);
  const comSede = temNoFiltro(REG_SEDE);
  const comAtivos = temNoFiltro(REG_ATIVOS);
  const tituloSedeAtivos = comSede && !comAtivos ? 'Sede' : comAtivos && !comSede ? GESTAO_ATIVOS : 'Sede + Ativos';

  const dreCols: { idx: number[] | null; title: string }[] = [
    { idx: [0], title: 'Regional 01' },
    { idx: [1], title: 'Regional 02' },
    { idx: [REG_SEDE, REG_ATIVOS], title: tituloSedeAtivos },
    { idx: null, title: 'Total' },
  ];

  const byContaReg = aggregate((_i, k, c) => k * 10 + regKey[c], true);

  const Tof = (keys: number[], colIdx: number[] | null): Float64Array | null => {
    const list: Float64Array[] = [];
    for (const k of keys) {
      for (let j = 0; j < REG_KEYS; j++) {
        if (colIdx !== null && !colIdx.includes(j)) continue;
        const t = byContaReg.get(k * 10 + j);
        if (t) list.push(t);
      }
    }
    return list.length > 0 ? sumT(list) : null;
  };

  const valorComp = (m: Metrics) => (tipo === 'Forecast' ? m.fTot : m.bTot);

  const allK: number[] = [];
  const keysOK: number[] = [];
  for (let k = 0; k < NK; k++) {
    allK.push(k);
    if (kOK[k]) keysOK.push(k);
  }

  // Linha KPI topo da DRE: Receita Bruta / Medição (ou Faturamento)
  const kRB = allK.filter(k => isRB(K[k].grupo));
  const kRealRec =
    filters.receitaBase === 'medicao'
      ? allK.filter(k => isMed(K[k].grupo))
      : allK.filter(k => isRB(K[k].grupo) || isFat(K[k].grupo));

  const kpiLabel =
    filters.receitaBase === 'medicao' ? 'Receita Bruta / Medição' : 'Receita Bruta / Faturamento';

  /** Monta um demonstrativo completo (KPI topo + Grupo → Descrição → Conta + Total) para qualquer conjunto de colunas. */
  const buildDreResult = <TCol>(
    cols: { col: TCol | null; title: string }[],
    tof: (keys: number[], col: TCol | null) => Float64Array | null,
    mesesCols?: number[]
  ): DreGerencialResult => {
    const makeRowCells = (keys: number[]): DreCell[] =>
      cols.map(({ col }) => {
        const m = calcMetrics(tof(keys, col));
        const comp = valorComp(m);
        const real = m.rTot;
        return {
          comp,
          real,
          result: div(real, comp),
          tone: toneOfDesvio(real, comp),
        };
      });

    const kpiCells: DreCell[] = cols.map(({ col }) => {
      const a = valorComp(calcMetrics(tof(kRB, col)));
      const b = calcMetrics(tof(kRealRec, col)).rTot;
      return {
        comp: a,
        real: b,
        result: div(b, a),
        tone: toneOfDesvio(b, a),
      };
    });

    const kpiContas: DreAccountRow[] = Array.from(new Set([...kRB, ...kRealRec]))
      .filter(k => {
        const m = calcMetrics(tof([k], null));
        return !isB(valorComp(m)) || !isB(m.rTot);
      })
      .sort((a, b) => cmpText(K[a].conta, K[b].conta))
      .map(k => ({ conta: K[k].conta || '(Conta não informada)', cells: makeRowCells([k]) }));

    // Hierarquia Grupo > Descrição > Conta (excluindo Receita Bruta/Medição que já estão na linha KPI)
    const activeLines: number[] = [];
    for (const k of keysOK) {
      const m = calcMetrics(tof([k], null));
      if (!isB(valorComp(m)) || !isB(m.rTot)) activeLines.push(k);
    }

    const groupMap = new Map<string, Map<string, number[]>>();
    for (const k of activeLines) {
      const gName = K[k].grupo ?? '(Sem grupo)';
      if (grupoExcl(gName)) continue;
      const dName = K[k].desc ?? '(Sem descrição)';
      let descMap = groupMap.get(gName);
      if (!descMap) {
        descMap = new Map();
        groupMap.set(gName, descMap);
      }
      const list = descMap.get(dName) ?? [];
      list.push(k);
      descMap.set(dName, list);
    }

    const groups: DreGroupRow[] = Array.from(groupMap.entries())
      .sort((a, b) => cmpText(a[0], b[0]))
      .map(([grupo, descMap]) => {
        const gKeys = keysOK.filter(k => (K[k].grupo ?? '(Sem grupo)') === grupo);
        const descs: DreDescRow[] = Array.from(descMap.entries())
          .sort((a, b) => cmpText(a[0], b[0]))
          .map(([desc, contasIdx]) => {
            const dKeys = keysOK.filter(
              k => (K[k].grupo ?? '(Sem grupo)') === grupo && (K[k].desc ?? '(Sem descrição)') === desc
            );
            const contas: DreAccountRow[] = [...contasIdx]
              .sort((a, b) => cmpText(K[a].conta, K[b].conta))
              .map(k => ({
                conta: K[k].conta || '(Conta não informada)',
                cells: makeRowCells([k]),
              }));
            return { desc, cells: makeRowCells(dKeys), contas };
          });
        return { grupo, cells: makeRowCells(gKeys), descs };
      });

    const totalCells = makeRowCells(keysOK);

    return {
      columns: cols.map(c => c.title),
      ...(mesesCols ? { meses: mesesCols } : {}),
      kpiLabel,
      kpiCells,
      kpiContas,
      groups,
      totalCells,
    };
  };

  const dre = buildDreResult<number[]>(
    dreCols.map(c => ({ col: c.idx, title: c.title })),
    Tof
  );

  // ── 3b. Demonstrativo mês a mês (mesma estrutura de `dre`, com colunas por mês ativo + Total)
  const byContaMes = aggregate((i, k) => k * 100 + (fa.m[i] % 100), true);

  const TofMes = (keys: number[], mo: number | null): Float64Array | null => {
    const list: Float64Array[] = [];
    for (const k of keys) {
      if (mo !== null) {
        const t = byContaMes.get(k * 100 + mo);
        if (t) list.push(t);
      } else {
        for (let m = 1; m <= 12; m++) {
          const t = byContaMes.get(k * 100 + m);
          if (t) list.push(t);
        }
      }
    }
    return list.length > 0 ? sumT(list) : null;
  };

  const activeDreMonths: number[] = [];
  for (let mo = 1; mo <= 12; mo++) {
    if (mesesFilter && !mesesFilter.has(mo)) continue;
    let hasData = false;
    for (const k of allK) {
      const t = byContaMes.get(k * 100 + mo);
      if (!t) continue;
      const m = calcMetrics(t);
      if (!isB(valorComp(m)) || !isB(m.rTot)) {
        hasData = true;
        break;
      }
    }
    if (hasData) activeDreMonths.push(mo);
  }

  const dreMensalCols: { col: number | null; title: string }[] = [
    ...activeDreMonths.map(mo => ({ col: mo, title: MESES_PT[mo - 1] })),
    { col: null, title: 'Total' },
  ];

  const dreMensal = buildDreResult<number>(dreMensalCols, TofMes, activeDreMonths);

  // ── 4. Estrutura de custos: diretos e indiretos (obras) × despesas administrativas (Sede)
  type CatLinha = 'FAT' | 'IMP' | CategoriaCusto;
  const catDe = (k: number, c: number): CatLinha | null => {
    const tc = TC[k];
    if (tc === 0 || tc === 3) return 'FAT';
    if (tc === 1) return 'IMP';
    if (tc !== 2) return null;
    if (regKey[c] === REG_SEDE) return 'ADM';
    return classificarDiretoIndireto(K[k].conta ?? '', K[k].tc2);
  };
  const valorDe = (T: Float64Array | null | undefined): EstruturaValor => {
    const m = calcMetrics(T);
    return { comp: valorComp(m), real: m.rTot };
  };
  const CATS: CatLinha[] = ['FAT', 'IMP', 'DIR', 'IND', 'ADM'];
  const porCatConta = aggregate((_i, k, c) => {
    const cat = catDe(k, c);
    return cat === null ? null : CATS.indexOf(cat) * NK + k;
  });
  const porCatMes = aggregate((i, k, c) => {
    const cat = catDe(k, c);
    return cat === null ? null : CATS.indexOf(cat) * 100 + (fa.m[i] % 100);
  });

  const totalCat = new Map<CatLinha, EstruturaValor>();
  const gruposCat = new Map<CategoriaCusto, EstruturaGrupo[]>();
  CATS.forEach((cat, ci) => {
    const tabelas: Float64Array[] = [];
    const porGrupo = new Map<string, { T: Float64Array[]; contas: EstruturaConta[] }>();
    for (let k = 0; k < NK; k++) {
      const T = porCatConta.get(ci * NK + k);
      if (!T) continue;
      tabelas.push(T);
      const v = valorDe(T);
      if (isB(v.comp) && isB(v.real)) continue;
      const g = K[k].grupo ?? '(Sem grupo)';
      let entry = porGrupo.get(g);
      if (!entry) { entry = { T: [], contas: [] }; porGrupo.set(g, entry); }
      entry.T.push(T);
      entry.contas.push({ conta: K[k].conta || '(Conta não informada)', desc: K[k].desc, ...v });
    }
    totalCat.set(cat, valorDe(sumT(tabelas)));
    if (cat === 'DIR' || cat === 'IND' || cat === 'ADM') {
      gruposCat.set(
        cat,
        Array.from(porGrupo.entries())
          .sort((a, b) => cmpText(a[0], b[0]))
          .map(([grupo, e]) => ({
            grupo,
            ...valorDe(sumT(e.T)),
            contas: e.contas.sort((a, b) => cmpText(a.conta, b.conta)),
          }))
      );
    }
  });

  const somaV = (...vs: EstruturaValor[]): EstruturaValor => ({ comp: add(...vs.map(v => v.comp)), real: add(...vs.map(v => v.real)) });
  const vFat = totalCat.get('FAT')!;
  const vImp = totalCat.get('IMP')!;
  const vDir = totalCat.get('DIR')!;
  const vInd = totalCat.get('IND')!;
  const vAdm = totalCat.get('ADM')!;
  const vRl = somaV(vFat, vImp);
  const vMo = somaV(vRl, vDir, vInd);
  const estruturaLinhas: EstruturaLinha[] = [
    { key: 'FAT', label: filters.receitaBase === 'medicao' ? 'Receita Bruta / Medição' : 'Receita Bruta / Faturamento', subtotal: false, ...vFat },
    { key: 'IMP', label: '(−) Impostos', subtotal: false, ...vImp },
    { key: 'RL', label: '= Receita Líquida', subtotal: true, ...vRl },
    { key: 'DIR', label: `(−) ${CATEGORIA_LABEL.DIR}`, subtotal: false, ...vDir, grupos: gruposCat.get('DIR') },
    { key: 'IND', label: `(−) ${CATEGORIA_LABEL.IND}`, subtotal: false, ...vInd, grupos: gruposCat.get('IND') },
    { key: 'MO', label: '= Margem das Obras', subtotal: true, ...vMo },
    { key: 'ADM', label: `(−) ${CATEGORIA_LABEL.ADM}`, subtotal: false, ...vAdm, grupos: gruposCat.get('ADM') },
    { key: 'RES', label: '= Resultado', subtotal: true, ...somaV(vMo, vAdm) },
  ];

  const estruturaMensal: EstruturaMes[] = [];
  for (let mo = 1; mo <= 12; mo++) {
    if (mesesFilter && !mesesFilter.has(mo)) continue;
    const get = (cat: CatLinha) => valorDe(porCatMes.get(CATS.indexOf(cat) * 100 + mo));
    const row: EstruturaMes = { month: mo, label: MESES_PT[mo - 1], fat: get('FAT'), DIR: get('DIR'), IND: get('IND'), ADM: get('ADM') };
    const vazio = [row.fat, row.DIR, row.IND, row.ADM].every(v => isB(v.comp) && isB(v.real));
    if (!vazio) estruturaMensal.push(row);
  }

  // ── 5. DRE contábil: todas as contas de resultado, pela natureza no plano ───
  const porConta = new Map<number, Float64Array>(); // [Real, Budget, Forecast, Impostos s/ medição]
  for (let i = 0; i < fN; i++) {
    if (!ccOK[fc[i]] || !mOK(fa.m[i])) continue;
    const s = fa.s[i];
    if (s < 0 || s >= N_CENARIOS) continue;
    const k = fa.k[i];
    let arr = porConta.get(k);
    if (!arr) { arr = new Float64Array(N_CENARIOS * 2); porConta.set(k, arr); }
    arr[s * 2] += fa.v[i];
    arr[s * 2 + 1] += 1;
  }
  const modoMedicao = filters.receitaBase === 'medicao';
  const lado = (arr: Float64Array, s: number): number | null => (arr[s * 2 + 1] > 0 ? arr[s * 2] : null);
  type Acc = { comp: number | null; real: number | null };
  const linhasDre = new Map<DreContabilLinhaKey, Map<string, DreContabilConta[]>>();
  for (const [k, arr] of porConta) {
    const meta = K[k];
    const cls = classificarContaDre(meta.conta, meta.desc, meta.grupo, meta.tc);
    if (!cls) continue;
    const ehMedicao = cls.sub === 'Medições de obra';
    let real: number | null;
    if (ehMedicao) real = modoMedicao ? lado(arr, 0) : null;
    else if (modoMedicao && (cls.linha === 'RB' || cls.linha === 'DED')) real = cls.linha === 'DED' ? lado(arr, CEN_IMPOSTOS_MEDICAO) : null;
    else real = lado(arr, 0);
    const comp = lado(arr, tipo === 'Forecast' ? 2 : 1);
    if (isB(comp) && isB(real)) continue;
    const subs = linhasDre.get(cls.linha) ?? new Map<string, DreContabilConta[]>();
    linhasDre.set(cls.linha, subs);
    const lista = subs.get(cls.sub) ?? [];
    subs.set(cls.sub, lista);
    const descConta = meta.desc && meta.desc !== meta.conta ? meta.desc : null;
    lista.push({ conta: meta.conta, desc: descConta, comp, real, semLancamentos: ehMedicao || (modoMedicao && cls.linha === 'DED') });
  }
  const somaAcc = (vs: Acc[]): Acc => ({ comp: add(...vs.map(v => v.comp)), real: add(...vs.map(v => v.real)) });
  const linhaDre = (key: DreContabilLinhaKey, label: string): DreContabilLinha => {
    const subs: DreContabilSub[] = Array.from(linhasDre.get(key) ?? [])
      .map(([lbl, contas]) => ({ label: lbl, ...somaAcc(contas), contas: contas.sort((a, b) => cmpText(a.conta, b.conta)) }))
      .sort((a, b) => Math.abs(z(b.real) || z(b.comp)) - Math.abs(z(a.real) || z(a.comp)));
    return { key, label, subtotal: false, subs, ...somaAcc(subs) };
  };
  const subtotalDre = (key: DreContabilLinhaKey, label: string, partes: Acc[]): DreContabilLinha => ({
    key, label, subtotal: true, subs: [], ...somaAcc(partes),
  });
  const dRB = linhaDre('RB', modoMedicao ? 'Receita operacional bruta (medições)' : 'Receita operacional bruta');
  const dDED = linhaDre('DED', '(−) Deduções da receita bruta');
  const dRL = subtotalDre('RL', '= Receita operacional líquida', [dRB, dDED]);
  const dCSP = linhaDre('CSP', '(−) Custo dos serviços prestados');
  const dLB = subtotalDre('LB', '= Lucro bruto', [dRL, dCSP]);
  const dDESP = linhaDre('DESP', '(−) Despesas gerais e administrativas');
  const dOUT = linhaDre('OUT', '(±) Outras receitas e despesas operacionais');
  const dEBITDA = subtotalDre('EBITDA', '= EBITDA', [dLB, dDESP, dOUT]);
  const dDA = linhaDre('DA', '(−) Depreciação e amortização');
  const dEBIT = subtotalDre('EBIT', '= Resultado operacional (EBIT)', [dEBITDA, dDA]);
  const dFIN = linhaDre('FIN', '(±) Resultado financeiro');
  const dIR = linhaDre('IR', '(−) IRPJ e CSLL');
  const linhasContabeis: DreContabilLinha[] = [dRB, dDED, dRL, dCSP, dLB, dDESP];
  if (dOUT.subs.length > 0) linhasContabeis.push(dOUT);
  linhasContabeis.push(dEBITDA, dDA, dEBIT);
  const observacoes: string[] = [];
  if (dFIN.subs.length > 0 || dIR.subs.length > 0) {
    const dLAIR = subtotalDre('LAIR', '= Resultado antes do IRPJ e CSLL', [dEBIT, dFIN]);
    linhasContabeis.push(dFIN, dLAIR, dIR, subtotalDre('LL', '= Resultado líquido do período', [dLAIR, dIR]));
  } else {
    observacoes.push(
      'O razão carregado não traz contas de resultado financeiro (juros, rendimentos, tarifas bancárias) nem de IRPJ/CSLL: a demonstração termina no resultado operacional (EBIT).'
    );
  }
  if (dCSP.subs.some(sb => sb.label === SUB_SEM_ABERTURA)) {
    observacoes.push(
      `Parte do ${tipo} traz o custo da obra numa linha única, sem conta do plano (ex.: "CUSTOS - 3045.01" no Budget 2025). Esse valor entra no custo dos serviços como "${SUB_SEM_ABERTURA}": a comparação por natureza e por conta fica incompleta nesses CCs, mas o total está certo.`
    );
  }
  const dLAC = linhaDre('LAC', '(±) Lacunas do orçamento (negócios ainda não contratados)');
  if (dLAC.subs.length > 0) {
    linhasContabeis.push(dLAC, subtotalDre('EBITL', '= Resultado operacional com as lacunas', [dEBIT, dLAC]));
    observacoes.push(
      `As lacunas do ${tipo} (receitas e custos de obras ainda não contratadas) ficam fora das linhas comparadas com o Real, como no BI, e aparecem somadas no fim.`
    );
  }
  if (modoMedicao) {
    observacoes.push('Receita pelas medições de obra e deduções calculadas sobre elas (regra 6.2), como no BI Gerencial. Para a DRE contábil pura, troque para Faturamento.');
  }

  const ccsObras: string[] = [];
  const ccsSede: string[] = [];
  for (let i = 0; i < NCC; i++) {
    const cct = CC[i].cct;
    if (!cct || !ccOK[i]) continue;
    (regKey[i] === REG_SEDE ? ccsSede : ccsObras).push(cct);
  }

  return {
    cards,
    ranking,
    rankingTotal: linhaRanking('Total', null, mAll),
    exportacao,
    monthly,
    dre,
    dreMensal,
    options: {
      anos: anosOptions,
      tipoCC: tipoCCOptions,
      regionais: regionalOptions,
    },
    temStatusCc: temStatus,
    estrutura: { linhas: estruturaLinhas, mensal: estruturaMensal, ccsObras, ccsSede },
    dreContabil: { linhas: linhasContabeis, observacoes },
  };
};
