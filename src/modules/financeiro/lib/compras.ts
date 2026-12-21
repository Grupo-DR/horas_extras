/**
 * Aba Compras: formato do retorno da Cloud Function finCompras e cálculos puros sobre ele.
 * Compartilhado com as Functions (sync-shared): o servidor monta o payload, o portal resume.
 *
 * Fonte: pedidos_compra (lista de pedidos do Protheus) ligada ao razão pela chave pedido(6)+item(4),
 * que é a coluna `pedido` dos lançamentos de nota fiscal. Do razão vêm a conta contábil e, quando o
 * pedido não tem, o centro de custo; itens ainda não entregues recebem a conta mais usada do produto.
 */

export interface CcCompras {
  ccTotvs: string;
  ccDr: string;
  nome: string;
  regional: string;
}

export interface ContaCompras {
  conta: string;
  descricao: string;
  grupo: string;
}

export interface FornecedorCompras {
  codigo: string;
  nome: string;
  parteRelacionada: boolean;
}

/** De onde veio a conta do item: 0 sem conta, 1 razão (o próprio item), 2 histórico do produto. */
export type OrigemConta = 0 | 1 | 2;
/** De onde veio o CC do item: 0 sem CC, 1 pedido, 2 razão. */
export type OrigemCc = 0 | 1 | 2;

/**
 * Item com saldo em aberto:
 * [pedido, item, emissao, entrega, fornecedor, produto, descricao, unidade, qtdAberta, precoUnitario,
 *  saldo, aprovacao, cc, conta, origemConta, origemCc]. Índices -1 = sem CC/conta.
 */
export type ItemAbertoRow = [
  string, string, string, string | null, number, string, string | null, string, number, number,
  number, string, number, number, OrigemConta, OrigemCc,
];

/**
 * Volume pedido agregado por mês de emissão × CC × fornecedor × conta:
 * [anoMes (AAAAMM), cc, fornecedor, conta, valor, itens, valorEntregue, valorRegularizacao,
 *  itensRegularizacao, valorContabilizado].
 */
export type VolumeRow = [number, number, number, number, number, number, number, number, number, number];

/** Pedido de regularização (entrega antes da emissão): [pedido, emissao, entrega, fornecedor, cc, valor, itens]. */
export type RegularizacaoRow = [string, string, string, number, number, number, number];

export interface ComprasMeta {
  geradoEm: string;
  arquivo: string | null;
  carregadoEm: string | null;
  carregadoPor: string | null;
  emissaoDe: string | null;
  emissaoAte: string | null;
  /** Última competência do razão (0101) com lançamentos ligados a pedido. */
  razaoAte: string | null;
  itens: number;
}

export interface ComprasPayload {
  meta: ComprasMeta;
  ccs: CcCompras[];
  contas: ContaCompras[];
  fornecedores: FornecedorCompras[];
  abertos: ItemAbertoRow[];
  volume: VolumeRow[];
  regularizacao: RegularizacaoRow[];
}

/** Empresas do grupo: compras entre partes relacionadas são lidas à parte. */
const PARTES_RELACIONADAS = [/^DR RENTAL\b/, /^RD PARTICIPA/, /^DR CONSTRUTORA\b/];
export const parteRelacionada = (nome: string): boolean => {
  const n = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  return PARTES_RELACIONADAS.some(r => r.test(n));
};

/** Tira o "COMPRA " que o classificador do histórico põe na descrição do razão. */
export const descricaoDoRazao = (d: string | null | undefined): string | null => {
  const s = String(d ?? '').replace(/^\s*COMPRA\s+/i, '').replace(/\s+/g, ' ').trim();
  return s || null;
};

/** Dígitos do CC: 3.0.4.101 → 304101, como vem no pedido. */
export const digitosCc = (cc: string | null | undefined): string => String(cc ?? '').replace(/\D/g, '');

// ---------------------------------------------------------------- itens em aberto

export interface ItemAberto {
  pedido: string;
  item: string;
  emissao: string;
  entrega: string | null;
  fornecedor: number;
  produto: string;
  descricao: string | null;
  unidade: string;
  qtdAberta: number;
  precoUnitario: number;
  saldo: number;
  aprovacao: string;
  cc: number;
  conta: number;
  origemConta: OrigemConta;
  origemCc: OrigemCc;
}

export const lerAberto = (r: ItemAbertoRow): ItemAberto => ({
  pedido: r[0], item: r[1], emissao: r[2], entrega: r[3], fornecedor: r[4], produto: r[5], descricao: r[6],
  unidade: r[7], qtdAberta: r[8], precoUnitario: r[9], saldo: r[10], aprovacao: r[11], cc: r[12], conta: r[13],
  origemConta: r[14], origemCc: r[15],
});

export type FaixaAtraso = 'a_vencer' | 'ate_30' | 'de_31_a_90' | 'mais_90' | 'sem_data';
export const FAIXAS: { id: FaixaAtraso; rotulo: string }[] = [
  { id: 'a_vencer', rotulo: 'A vencer' },
  { id: 'ate_30', rotulo: 'Atraso até 30 dias' },
  { id: 'de_31_a_90', rotulo: '31 a 90 dias' },
  { id: 'mais_90', rotulo: 'Mais de 90 dias' },
  { id: 'sem_data', rotulo: 'Sem data' },
];

const DIA = 86_400_000;
/** Dias de atraso em relação à entrega prevista (negativo = a vencer). */
export const diasAtraso = (entrega: string | null, hoje: string): number | null =>
  entrega ? Math.round((Date.parse(hoje) - Date.parse(entrega)) / DIA) : null;

/** Dias mínimos de entrega antes da emissão para contar como regularização (1 dia é pedido digitado no dia seguinte). */
export const DIAS_REGULARIZACAO = 2;
/** Pedido de regularização: a entrega prevista é anterior à emissão, isto é, o pedido veio depois da compra. */
export const ehRegularizacao = (emissao: string, entrega: string | null): boolean =>
  entrega !== null && (diasAtraso(entrega, emissao) ?? 0) >= DIAS_REGULARIZACAO;

export const faixaDoAtraso = (dias: number | null): FaixaAtraso =>
  dias === null ? 'sem_data' : dias <= 0 ? 'a_vencer' : dias <= 30 ? 'ate_30' : dias <= 90 ? 'de_31_a_90' : 'mais_90';

// ---------------------------------------------------------------- filtros

export type FiltroPartes = 'todos' | 'terceiros' | 'partes';

export interface FiltrosCompras {
  /** Índices de CC aceitos; vazio = todos. -1 inclui os itens sem CC. */
  ccs: number[];
  partes: FiltroPartes;
}

export const aceitaFornecedor = (f: FornecedorCompras | undefined, partes: FiltroPartes) =>
  partes === 'todos' || (partes === 'partes') === (f?.parteRelacionada === true);

export const aceitaCc = (cc: number, ccs: number[]) => ccs.length === 0 || ccs.includes(cc);

// ---------------------------------------------------------------- agregações

export interface Grupo<K> {
  chave: K;
  valor: number;
  qtd: number;
}

/** Soma por chave e ordena do maior para o menor valor. */
export const agrupar = <T, K>(itens: T[], chave: (t: T) => K, valor: (t: T) => number): Grupo<K>[] => {
  const m = new Map<K, Grupo<K>>();
  for (const t of itens) {
    const k = chave(t);
    const g = m.get(k) ?? { chave: k, valor: 0, qtd: 0 };
    g.valor += valor(t);
    g.qtd++;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.valor - a.valor);
};

export interface ResumoComprometido {
  saldo: number;
  itens: number;
  pedidos: number;
  porFaixa: Record<FaixaAtraso, number>;
  porAprovacao: Record<string, number>;
  semCc: number;
}

export const resumirComprometido = (itens: ItemAberto[], hoje: string): ResumoComprometido => {
  const porFaixa: Record<FaixaAtraso, number> = { a_vencer: 0, ate_30: 0, de_31_a_90: 0, mais_90: 0, sem_data: 0 };
  const porAprovacao: Record<string, number> = {};
  let saldo = 0, semCc = 0;
  for (const i of itens) {
    saldo += i.saldo;
    porFaixa[faixaDoAtraso(diasAtraso(i.entrega, hoje))] += i.saldo;
    porAprovacao[i.aprovacao] = (porAprovacao[i.aprovacao] ?? 0) + i.saldo;
    if (i.cc < 0) semCc += i.saldo;
  }
  return { saldo, itens: itens.length, pedidos: new Set(itens.map(i => i.pedido)).size, porFaixa, porAprovacao, semCc };
};

/** Saldo por CC com a abertura por faixa de atraso. */
export interface CcComprometido {
  cc: number;
  saldo: number;
  pedidos: number;
  porFaixa: Record<FaixaAtraso, number>;
}

export const comprometidoPorCc = (itens: ItemAberto[], hoje: string): CcComprometido[] => {
  const m = new Map<number, CcComprometido & { ps: Set<string> }>();
  for (const i of itens) {
    const g = m.get(i.cc) ?? { cc: i.cc, saldo: 0, pedidos: 0, ps: new Set<string>(), porFaixa: { a_vencer: 0, ate_30: 0, de_31_a_90: 0, mais_90: 0, sem_data: 0 } };
    g.saldo += i.saldo;
    g.ps.add(i.pedido);
    g.porFaixa[faixaDoAtraso(diasAtraso(i.entrega, hoje))] += i.saldo;
    m.set(i.cc, g);
  }
  return [...m.values()].map(({ ps, ...g }) => ({ ...g, pedidos: ps.size })).sort((a, b) => b.saldo - a.saldo);
};

export interface LinhaVolume {
  anoMes: number;
  cc: number;
  fornecedor: number;
  conta: number;
  valor: number;
  itens: number;
  valorEntregue: number;
  valorRegularizacao: number;
  itensRegularizacao: number;
  valorContabilizado: number;
}

export const lerVolume = (r: VolumeRow): LinhaVolume => ({
  anoMes: r[0], cc: r[1], fornecedor: r[2], conta: r[3], valor: r[4], itens: r[5], valorEntregue: r[6],
  valorRegularizacao: r[7], itensRegularizacao: r[8], valorContabilizado: r[9],
});

/** Participação acumulada dos maiores: quanto do total os N primeiros grupos concentram. */
export const concentracao = (grupos: { valor: number }[], n: number): number => {
  const total = grupos.reduce((s, g) => s + g.valor, 0);
  if (total <= 0) return 0;
  return grupos.slice(0, n).reduce((s, g) => s + g.valor, 0) / total;
};

/** Anos de emissão presentes no volume, do mais recente para o mais antigo. */
export const anosDoVolume = (linhas: LinhaVolume[]): number[] =>
  [...new Set(linhas.map(l => Math.floor(l.anoMes / 100)))].sort((a, b) => b - a);
