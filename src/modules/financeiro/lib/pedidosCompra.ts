/**
 * Leitura da "Lista de Pedidos de Compras e Autorizações de Entregas" do Protheus (relação de pedidos de
 * compra, uma linha por item). Cada carga substitui a lista inteira: o status dos pedidos muda (entregas,
 * aprovações, resíduos eliminados), então vale sempre o retrato mais recente.
 *
 * Saldo em aberto de um item = (quantidade − entregue) × preço unitário, se o resíduo não foi eliminado.
 * O centro de custo vem sem máscara ("304101" = CC Totvs 3.0.4.101); a ligação com a dimensão e com o razão
 * (conta contábil e CC dos itens sem CC, pelo campo "pedido" do histórico) é feita na consulta.
 *
 * Copiado para as Functions por functions/scripts/sync-shared.js.
 */
import { dataExcel, Linhas, localizarColunas, norm, numero, texto } from './planilha';

export interface ItemPedido {
  linha: number;
  filial: string;            // "0101"
  pedido: string;            // "033691" (6 dígitos)
  item: string;              // "0001" (4 dígitos)
  tipoDocto: string;         // "Pedido de Compras" | "Autorização de Entrega"
  fornecedor: string;        // código "003492"
  loja: string;
  razaoSocial: string;
  produto: string;           // "SV0084"
  descricao: string;         // descrição do produto (vazia se o relatório não trouxe)
  unidade: string;
  quantidade: number;
  precoUnitario: number;
  valorTotal: number;
  desconto: number;
  qtdEntregue: number;
  emissao: string;           // "AAAA-MM-DD"
  entrega: string | null;    // data prevista de entrega
  residuoEliminado: boolean; // saldo encerrado sem entrega
  aprovacao: string;         // "Liberado" | "Bloqueado" | "Reprovado"
  centroCusto: string;       // como veio, só dígitos ("304101"); vazio se não houver
}

export interface LeituraPedidos {
  itens: ItemPedido[];
  avisos: string[];
  emissaoDe: string | null;
  emissaoAte: string | null;
  filiais: string[];
}

const COLUNAS = {
  filial: ['FILIAL'],
  agrupamento: ['AGRUPAMENTO'],
  fornecedor: ['FORNECEDOR'],
  loja: ['LOJA'],
  razaoSocial: ['RAZAO SOCIAL'],
  tipoDocto: ['TIPO DOCTO', 'TIPO DOCUMENTO'],
  pedido: ['NUMERO PC', 'NUMERO DO PEDIDO', 'PEDIDO'],
  item: ['ITEM'],
  produto: ['PRODUTO'],
  descricao: ['DESC. PRODUTO', 'DESCRICAO DO PRODUTO', 'DESCRICAO'],
  unidade: ['UNIDADE'],
  quantidade: ['QUANTIDADE'],
  precoUnitario: ['PRC UNITARIO', 'PRECO UNITARIO'],
  valorTotal: ['VLR.TOTAL', 'VALOR TOTAL'],
  desconto: ['VL. DESCONTO', 'VALOR DESCONTO'],
  qtdEntregue: ['QTD.ENTREGUE', 'QUANTIDADE ENTREGUE'],
  emissao: ['DT EMISSAO', 'DATA EMISSAO'],
  entrega: ['DT. ENTREGA', 'DATA ENTREGA'],
  residuo: ['RESID. ELIM.', 'RESIDUO ELIMINADO'],
  aprovacao: ['CONTROLE AP.', 'CONTROLE APROVACAO'],
  centroCusto: ['CENTRO DE CUSTO', 'C. CUSTO'],
} as const;

const OBRIGATORIAS = ['filial', 'fornecedor', 'pedido', 'item', 'produto', 'quantidade', 'precoUnitario', 'qtdEntregue', 'emissao'] as const;

/** Data do Excel (número), texto "dd/mm/aaaa" ou Date. */
const data = (v: unknown): string | null => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  return dataExcel(v);
};

/** "Por Produto LOCACAO DE RADIOS" → "LOCACAO DE RADIOS" (o relatório agrupado põe a descrição ali). */
const descricaoDoAgrupamento = (v: unknown) => {
  const s = texto(v);
  const m = /^POR PRODUTO\s+(.+)$/i.exec(s);
  return m ? m[1].trim() : '';
};

export const lerPedidosCompra = (rows: Linhas): LeituraPedidos => {
  const achado = localizarColunas(rows, COLUNAS, OBRIGATORIAS);
  if (!achado) {
    throw new Error(
      'Colunas obrigatórias não encontradas: Filial, Fornecedor, Numero PC, Item, Produto, Quantidade, Prc Unitario, Qtd.Entregue, DT Emissao.'
    );
  }
  const { headerIdx, idx } = achado;
  const col = (r: unknown[], k: keyof typeof COLUNAS) => (idx[k] >= 0 ? r[idx[k]] : null);
  const itens: ItemPedido[] = [];
  const avisos: string[] = [];
  const vistos = new Set<string>();

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const linha = i + 1;
    if (r.every(c => texto(c) === '')) continue;
    const pedido = texto(col(r, 'pedido'));
    const produto = texto(col(r, 'produto'));
    if (!pedido || !produto) continue; // linhas de total/quebra do relatório
    const filial = texto(col(r, 'filial')).slice(0, 4);
    const item = texto(col(r, 'item')).padStart(4, '0');
    const chave = `${filial}|${pedido}|${item}`;
    if (vistos.has(chave)) { avisos.push(`Linha ${linha}: item ${pedido}/${item} repetido; ignorado.`); continue; }
    const emissao = data(col(r, 'emissao'));
    if (!emissao) { avisos.push(`Linha ${linha}: data de emissão inválida; ignorada.`); continue; }
    const quantidade = numero(col(r, 'quantidade'));
    const precoUnitario = numero(col(r, 'precoUnitario'));
    const qtdEntregue = numero(col(r, 'qtdEntregue'));
    const valorTotalLido = numero(col(r, 'valorTotal'));
    if ([quantidade, precoUnitario, qtdEntregue].some(Number.isNaN)) { avisos.push(`Linha ${linha}: quantidade ou preço não numérico; ignorada.`); continue; }
    vistos.add(chave);
    itens.push({
      linha,
      filial,
      pedido: pedido.padStart(6, '0'),
      item,
      tipoDocto: texto(col(r, 'tipoDocto')) || 'Pedido de Compras',
      fornecedor: texto(col(r, 'fornecedor')),
      loja: texto(col(r, 'loja')),
      razaoSocial: texto(col(r, 'razaoSocial')).replace(/\s+/g, ' '),
      produto,
      descricao: (texto(col(r, 'descricao')) || descricaoDoAgrupamento(col(r, 'agrupamento'))).replace(/\s+/g, ' '),
      unidade: texto(col(r, 'unidade')),
      quantidade,
      precoUnitario,
      valorTotal: Number.isNaN(valorTotalLido) || valorTotalLido === 0 ? quantidade * precoUnitario : valorTotalLido,
      desconto: Number.isNaN(numero(col(r, 'desconto'))) ? 0 : numero(col(r, 'desconto')),
      qtdEntregue,
      emissao,
      entrega: data(col(r, 'entrega')),
      residuoEliminado: norm(col(r, 'residuo')) === 'S',
      aprovacao: texto(col(r, 'aprovacao')) || 'Liberado',
      centroCusto: texto(col(r, 'centroCusto')).replace(/\D/g, ''),
    });
  }
  if (itens.length === 0) throw new Error('Nenhum item de pedido encontrado no arquivo.');
  const emissoes = itens.map(i => i.emissao).sort();
  return {
    itens,
    avisos,
    emissaoDe: emissoes[0] ?? null,
    emissaoAte: emissoes[emissoes.length - 1] ?? null,
    filiais: [...new Set(itens.map(i => i.filial))].sort(),
  };
};

/** Saldo em aberto (R$) do item: o que foi pedido e ainda não entrou. */
export const saldoAberto = (i: Pick<ItemPedido, 'quantidade' | 'qtdEntregue' | 'precoUnitario' | 'residuoEliminado'>) =>
  i.residuoEliminado ? 0 : Math.max(0, i.quantidade - i.qtdEntregue) * i.precoUnitario;

/** Faixa de atraso do saldo em relação a uma data de referência (AAAA-MM-DD). */
export const faixaAtraso = (entrega: string | null, hoje: string): 'a_vencer' | 'ate_30' | 'de_31_a_90' | 'mais_90' | 'sem_data' => {
  if (!entrega) return 'sem_data';
  const dias = Math.floor((Date.parse(hoje) - Date.parse(entrega)) / 86_400_000);
  if (dias <= 0) return 'a_vencer';
  if (dias <= 30) return 'ate_30';
  if (dias <= 90) return 'de_31_a_90';
  return 'mais_90';
};
