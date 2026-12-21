"use strict";
// ARQUIVO GERADO por functions/scripts/sync-shared.js. Nao editar aqui.
// Fonte: src/modules/financeiro/lib/pedidosCompra.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.faixaAtraso = exports.saldoAberto = exports.lerPedidosCompra = void 0;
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
const planilha_1 = require("./planilha");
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
};
const OBRIGATORIAS = ['filial', 'fornecedor', 'pedido', 'item', 'produto', 'quantidade', 'precoUnitario', 'qtdEntregue', 'emissao'];
/** Data do Excel (número), texto "dd/mm/aaaa" ou Date. */
const data = (v) => {
    if (v instanceof Date && !Number.isNaN(v.getTime()))
        return v.toISOString().slice(0, 10);
    return (0, planilha_1.dataExcel)(v);
};
/** "Por Produto LOCACAO DE RADIOS" → "LOCACAO DE RADIOS" (o relatório agrupado põe a descrição ali). */
const descricaoDoAgrupamento = (v) => {
    const s = (0, planilha_1.texto)(v);
    const m = /^POR PRODUTO\s+(.+)$/i.exec(s);
    return m ? m[1].trim() : '';
};
const lerPedidosCompra = (rows) => {
    const achado = (0, planilha_1.localizarColunas)(rows, COLUNAS, OBRIGATORIAS);
    if (!achado) {
        throw new Error('Colunas obrigatórias não encontradas: Filial, Fornecedor, Numero PC, Item, Produto, Quantidade, Prc Unitario, Qtd.Entregue, DT Emissao.');
    }
    const { headerIdx, idx } = achado;
    const col = (r, k) => (idx[k] >= 0 ? r[idx[k]] : null);
    const itens = [];
    const avisos = [];
    const vistos = new Set();
    for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i] ?? [];
        const linha = i + 1;
        if (r.every(c => (0, planilha_1.texto)(c) === ''))
            continue;
        const pedido = (0, planilha_1.texto)(col(r, 'pedido'));
        const produto = (0, planilha_1.texto)(col(r, 'produto'));
        if (!pedido || !produto)
            continue; // linhas de total/quebra do relatório
        const filial = (0, planilha_1.texto)(col(r, 'filial')).slice(0, 4);
        const item = (0, planilha_1.texto)(col(r, 'item')).padStart(4, '0');
        const chave = `${filial}|${pedido}|${item}`;
        if (vistos.has(chave)) {
            avisos.push(`Linha ${linha}: item ${pedido}/${item} repetido; ignorado.`);
            continue;
        }
        const emissao = data(col(r, 'emissao'));
        if (!emissao) {
            avisos.push(`Linha ${linha}: data de emissão inválida; ignorada.`);
            continue;
        }
        const quantidade = (0, planilha_1.numero)(col(r, 'quantidade'));
        const precoUnitario = (0, planilha_1.numero)(col(r, 'precoUnitario'));
        const qtdEntregue = (0, planilha_1.numero)(col(r, 'qtdEntregue'));
        const valorTotalLido = (0, planilha_1.numero)(col(r, 'valorTotal'));
        if ([quantidade, precoUnitario, qtdEntregue].some(Number.isNaN)) {
            avisos.push(`Linha ${linha}: quantidade ou preço não numérico; ignorada.`);
            continue;
        }
        vistos.add(chave);
        itens.push({
            linha,
            filial,
            pedido: pedido.padStart(6, '0'),
            item,
            tipoDocto: (0, planilha_1.texto)(col(r, 'tipoDocto')) || 'Pedido de Compras',
            fornecedor: (0, planilha_1.texto)(col(r, 'fornecedor')),
            loja: (0, planilha_1.texto)(col(r, 'loja')),
            razaoSocial: (0, planilha_1.texto)(col(r, 'razaoSocial')).replace(/\s+/g, ' '),
            produto,
            descricao: ((0, planilha_1.texto)(col(r, 'descricao')) || descricaoDoAgrupamento(col(r, 'agrupamento'))).replace(/\s+/g, ' '),
            unidade: (0, planilha_1.texto)(col(r, 'unidade')),
            quantidade,
            precoUnitario,
            valorTotal: Number.isNaN(valorTotalLido) || valorTotalLido === 0 ? quantidade * precoUnitario : valorTotalLido,
            desconto: Number.isNaN((0, planilha_1.numero)(col(r, 'desconto'))) ? 0 : (0, planilha_1.numero)(col(r, 'desconto')),
            qtdEntregue,
            emissao,
            entrega: data(col(r, 'entrega')),
            residuoEliminado: (0, planilha_1.norm)(col(r, 'residuo')) === 'S',
            aprovacao: (0, planilha_1.texto)(col(r, 'aprovacao')) || 'Liberado',
            centroCusto: (0, planilha_1.texto)(col(r, 'centroCusto')).replace(/\D/g, ''),
        });
    }
    if (itens.length === 0)
        throw new Error('Nenhum item de pedido encontrado no arquivo.');
    const emissoes = itens.map(i => i.emissao).sort();
    return {
        itens,
        avisos,
        emissaoDe: emissoes[0] ?? null,
        emissaoAte: emissoes[emissoes.length - 1] ?? null,
        filiais: [...new Set(itens.map(i => i.filial))].sort(),
    };
};
exports.lerPedidosCompra = lerPedidosCompra;
/** Saldo em aberto (R$) do item: o que foi pedido e ainda não entrou. */
const saldoAberto = (i) => i.residuoEliminado ? 0 : Math.max(0, i.quantidade - i.qtdEntregue) * i.precoUnitario;
exports.saldoAberto = saldoAberto;
/** Faixa de atraso do saldo em relação a uma data de referência (AAAA-MM-DD). */
const faixaAtraso = (entrega, hoje) => {
    if (!entrega)
        return 'sem_data';
    const dias = Math.floor((Date.parse(hoje) - Date.parse(entrega)) / 86400000);
    if (dias <= 0)
        return 'a_vencer';
    if (dias <= 30)
        return 'ate_30';
    if (dias <= 90)
        return 'de_31_a_90';
    return 'mais_90';
};
exports.faixaAtraso = faixaAtraso;
//# sourceMappingURL=pedidosCompra.js.map