/**
 * Aba Compras → Preços: quanto se pagou por um mesmo produto ao longo do tempo.
 * Compartilhado com as Functions (sync-shared): o servidor monta o catálogo e o histórico de cada
 * produto (finComprasPrecos); o portal desenha.
 *
 * Base: itens de pedido com quantidade e preço > 0, sem os reprovados e sem os que tiveram o resíduo
 * eliminado sem nenhuma entrega (não chegaram a ser comprados). Data = emissão do pedido.
 *
 * Agrupamento: códigos com a mesma descrição sem o tamanho viram um produto só
 * (BOTINA ... Nº35, Nº36... → BOTINA ...). Sem descrição, o código fica sozinho.
 * Medidas robustas (mediana), porque o mesmo código às vezes é digitado em unidades diferentes
 * (metro × rolo); quando o maior preço passa de LIMITE_DISPERSAO × o menor, o preço é marcado inconsistente.
 */

export interface CompraPreco {
  produto: string;
  pedido: string;
  item: string;
  emissao: string;
  fornecedor: string;
  fornecedorNome: string;
  preco: number;
  quantidade: number;
  /** Dígitos do CC Totvs (304101) ou null. */
  cc: string | null;
  aprovacao: string;
}

/** Maior ÷ menor preço em 12 meses acima disso = unidade ou quantidade digitada de formas diferentes. */
export const LIMITE_DISPERSAO = 4;

// ---------------------------------------------------------------- agrupamento por descrição

const TAMANHOS_LETRA = 'PP|P|M|G|GG|XG|XGG|EG|EXG|EXGG|G1|G2|G3|G4';

/** Descrição sem tamanho/numeração, para juntar as variações de um mesmo produto. */
export const familiaDaDescricao = (descricao: string | null | undefined): string | null => {
  let s = String(descricao ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  if (!s.trim()) return null;
  s = s
    .replace(/\b(?:N\s*[°ºO.]|NA\s*[°º]|NR\.?|NUM(?:ERO)?\.?)\s*[:\-]?\s*\d{1,3}\b/g, ' ')
    .replace(new RegExp(`\\bTAM(?:ANHO)?\\.?\\s*[:\\-]?\\s*(?:\\d{1,3}|${TAMANHOS_LETRA})\\b`, 'g'), ' ')
    .replace(/[°º]/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/[^A-Z0-9/.,%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s || null;
};

/** Chave do produto no catálogo: família da descrição ou, sem descrição, o código. */
export const chaveProduto = (produto: string, descricao: string | null): string => {
  const f = familiaDaDescricao(descricao);
  return f ? `F:${f}` : `P:${produto.trim()}`;
};

// ---------------------------------------------------------------- medidas

export const mediana = (v: number[]): number | null => {
  if (v.length === 0) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const DIA = 86_400_000;
export const somarDias = (iso: string, dias: number): string => new Date(Date.parse(iso) + dias * DIA).toISOString().slice(0, 10);

const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface ProdutoPreco {
  chave: string;
  nome: string;
  codigos: string[];
  unidade: string;
  compras: number;
  fornecedores: number;
  valor: number;
  primeira: string;
  ultima: string;
  /** Mediana dos preços do dia da última compra. */
  ultimoPreco: number;
  /** Mediana dos preços nos 12 meses anteriores à última compra (sem o dia dela). */
  referencia: number | null;
  /** ultimoPreco / referencia − 1. */
  variacao: number | null;
  /** (ultimoPreco − referencia) × quantidade comprada nos 12 meses até a última compra. */
  impactoAnual: number | null;
  minimo12m: number;
  maximo12m: number;
  /** maximo12m / minimo12m acima de LIMITE_DISPERSAO. */
  inconsistente: boolean;
}

/**
 * Linha do catálogo: [chave, nome, codigos, unidade, compras, fornecedores, valor, primeira, ultima,
 * ultimoPreco, referencia, variacao, impactoAnual, minimo12m, maximo12m, inconsistente].
 */
export type ProdutoPrecoRow = [
  string, string, string[], string, number, number, number, string, string,
  number, number | null, number | null, number | null, number, number, boolean,
];

export const paraLinhaProduto = (p: ProdutoPreco): ProdutoPrecoRow => [
  p.chave, p.nome, p.codigos, p.unidade, p.compras, p.fornecedores, p.valor, p.primeira, p.ultima,
  p.ultimoPreco, p.referencia, p.variacao, p.impactoAnual, p.minimo12m, p.maximo12m, p.inconsistente,
];

export const lerProduto = (r: ProdutoPrecoRow): ProdutoPreco => ({
  chave: r[0], nome: r[1], codigos: r[2], unidade: r[3], compras: r[4], fornecedores: r[5], valor: r[6],
  primeira: r[7], ultima: r[8], ultimoPreco: r[9], referencia: r[10], variacao: r[11], impactoAnual: r[12],
  minimo12m: r[13], maximo12m: r[14], inconsistente: r[15],
});

/** Indicadores de preço de um produto (compras em qualquer ordem). */
export const resumirProduto = (
  chave: string, nome: string, unidade: string, compras: CompraPreco[],
): ProdutoPreco | null => {
  if (compras.length === 0) return null;
  const ord = [...compras].sort((a, b) => a.emissao.localeCompare(b.emissao));
  const ultima = ord[ord.length - 1].emissao;
  const inicio12m = somarDias(ultima, -365);
  const janela = ord.filter(c => c.emissao >= inicio12m);
  const ultimoPreco = mediana(ord.filter(c => c.emissao === ultima).map(c => c.preco)) as number;
  const referencia = mediana(janela.filter(c => c.emissao < ultima).map(c => c.preco));
  const minimo12m = Math.min(...janela.map(c => c.preco));
  const maximo12m = Math.max(...janela.map(c => c.preco));
  const qtd12m = janela.reduce((s, c) => s + c.quantidade, 0);
  return {
    chave, nome, unidade,
    codigos: [...new Set(ord.map(c => c.produto))].sort(),
    compras: ord.length,
    fornecedores: new Set(ord.map(c => c.fornecedor)).size,
    valor: r2(ord.reduce((s, c) => s + c.preco * c.quantidade, 0)),
    primeira: ord[0].emissao,
    ultima,
    ultimoPreco: r4(ultimoPreco),
    referencia: referencia === null ? null : r4(referencia),
    variacao: referencia ? r4(ultimoPreco / referencia - 1) : null,
    impactoAnual: referencia === null ? null : r2((ultimoPreco - referencia) * qtd12m),
    minimo12m: r4(minimo12m),
    maximo12m: r4(maximo12m),
    inconsistente: minimo12m > 0 && maximo12m / minimo12m > LIMITE_DISPERSAO,
  };
};

/** Compra entra na análise de preço? */
export const compraValida = (o: { preco: number; quantidade: number; aprovacao: string; residuoEliminado: boolean; entregue: number }) =>
  o.preco > 0 && o.quantidade > 0 && o.aprovacao !== 'Reprovado' && !(o.residuoEliminado && o.entregue <= 0);

// ---------------------------------------------------------------- histórico de um produto

/** Compra no histórico: [pedido, item, emissao, fornecedor (índice), preco, quantidade, cc, aprovacao, codigo (índice)]. */
export type CompraPrecoRow = [string, string, string, number, number, number, string | null, string, number];

export interface HistoricoPreco {
  chave: string;
  nome: string;
  unidade: string;
  codigos: { codigo: string; descricao: string | null }[];
  fornecedores: { codigo: string; nome: string }[];
  compras: CompraPrecoRow[];
}

export interface PontoMensal {
  anoMes: number;
  mediana: number;
  minimo: number;
  maximo: number;
  compras: number;
}

/** Mediana, mínimo e máximo por mês de emissão. */
export const seriePorMes = (compras: CompraPrecoRow[]): PontoMensal[] => {
  const m = new Map<number, number[]>();
  for (const c of compras) {
    const k = Number(c[2].slice(0, 4)) * 100 + Number(c[2].slice(5, 7));
    m.set(k, [...(m.get(k) ?? []), c[4]]);
  }
  return [...m.entries()].sort(([a], [b]) => a - b).map(([anoMes, p]) => ({
    anoMes, mediana: mediana(p) as number, minimo: Math.min(...p), maximo: Math.max(...p), compras: p.length,
  }));
};

export interface PrecoPorFornecedor {
  fornecedor: number;
  compras: number;
  quantidade: number;
  mediana: number;
  minimo: number;
  ultimoPreco: number;
  ultima: string;
}

/** Comparativo entre fornecedores do mesmo produto, do menor preço mediano para o maior. */
export const precosPorFornecedor = (compras: CompraPrecoRow[]): PrecoPorFornecedor[] => {
  const m = new Map<number, CompraPrecoRow[]>();
  for (const c of compras) m.set(c[3], [...(m.get(c[3]) ?? []), c]);
  return [...m.entries()].map(([fornecedor, l]) => {
    const ord = [...l].sort((a, b) => a[2].localeCompare(b[2]));
    const ult = ord[ord.length - 1];
    return {
      fornecedor,
      compras: l.length,
      quantidade: l.reduce((s, c) => s + c[5], 0),
      mediana: mediana(l.map(c => c[4])) as number,
      minimo: Math.min(...l.map(c => c[4])),
      ultimoPreco: ult[4],
      ultima: ult[2],
    };
  }).sort((a, b) => a.mediana - b.mediana);
};

/** Categoria pelo prefixo do código do produto (EPI2430 → EPI). */
export const prefixoProduto = (produto: string): string => (produto.match(/^[A-Z]+/) ?? ['?'])[0];

export const NOME_CATEGORIA: Record<string, string> = {
  SV: 'Serviços',
  MAT: 'Materiais',
  MC: 'Material de consumo',
  PEC: 'Peças',
  EPI: 'EPI',
  EPC: 'EPC',
  UNI: 'Uniformes',
  FER: 'Ferramentas',
};
