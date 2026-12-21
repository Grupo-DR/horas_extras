"use strict";
// ARQUIVO GERADO por functions/scripts/sync-shared.js. Nao editar aqui.
// Fonte: src/modules/financeiro/lib/precos.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.NOME_CATEGORIA = exports.prefixoProduto = exports.precosPorFornecedor = exports.seriePorMes = exports.compraValida = exports.resumirProduto = exports.lerProduto = exports.paraLinhaProduto = exports.somarDias = exports.mediana = exports.chaveProduto = exports.familiaDaDescricao = exports.LIMITE_DISPERSAO = void 0;
/** Maior ÷ menor preço em 12 meses acima disso = unidade ou quantidade digitada de formas diferentes. */
exports.LIMITE_DISPERSAO = 4;
// ---------------------------------------------------------------- agrupamento por descrição
const TAMANHOS_LETRA = 'PP|P|M|G|GG|XG|XGG|EG|EXG|EXGG|G1|G2|G3|G4';
/** Descrição sem tamanho/numeração, para juntar as variações de um mesmo produto. */
const familiaDaDescricao = (descricao) => {
    let s = String(descricao ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    if (!s.trim())
        return null;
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
exports.familiaDaDescricao = familiaDaDescricao;
/** Chave do produto no catálogo: família da descrição ou, sem descrição, o código. */
const chaveProduto = (produto, descricao) => {
    const f = (0, exports.familiaDaDescricao)(descricao);
    return f ? `F:${f}` : `P:${produto.trim()}`;
};
exports.chaveProduto = chaveProduto;
// ---------------------------------------------------------------- medidas
const mediana = (v) => {
    if (v.length === 0)
        return null;
    const s = [...v].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
exports.mediana = mediana;
const DIA = 86400000;
const somarDias = (iso, dias) => new Date(Date.parse(iso) + dias * DIA).toISOString().slice(0, 10);
exports.somarDias = somarDias;
const r4 = (n) => Math.round(n * 10000) / 10000;
const r2 = (n) => Math.round(n * 100) / 100;
const paraLinhaProduto = (p) => [
    p.chave, p.nome, p.codigos, p.unidade, p.compras, p.fornecedores, p.valor, p.primeira, p.ultima,
    p.ultimoPreco, p.referencia, p.variacao, p.impactoAnual, p.minimo12m, p.maximo12m, p.inconsistente,
];
exports.paraLinhaProduto = paraLinhaProduto;
const lerProduto = (r) => ({
    chave: r[0], nome: r[1], codigos: r[2], unidade: r[3], compras: r[4], fornecedores: r[5], valor: r[6],
    primeira: r[7], ultima: r[8], ultimoPreco: r[9], referencia: r[10], variacao: r[11], impactoAnual: r[12],
    minimo12m: r[13], maximo12m: r[14], inconsistente: r[15],
});
exports.lerProduto = lerProduto;
/** Indicadores de preço de um produto (compras em qualquer ordem). */
const resumirProduto = (chave, nome, unidade, compras) => {
    if (compras.length === 0)
        return null;
    const ord = [...compras].sort((a, b) => a.emissao.localeCompare(b.emissao));
    const ultima = ord[ord.length - 1].emissao;
    const inicio12m = (0, exports.somarDias)(ultima, -365);
    const janela = ord.filter(c => c.emissao >= inicio12m);
    const ultimoPreco = (0, exports.mediana)(ord.filter(c => c.emissao === ultima).map(c => c.preco));
    const referencia = (0, exports.mediana)(janela.filter(c => c.emissao < ultima).map(c => c.preco));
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
        inconsistente: minimo12m > 0 && maximo12m / minimo12m > exports.LIMITE_DISPERSAO,
    };
};
exports.resumirProduto = resumirProduto;
/** Compra entra na análise de preço? */
const compraValida = (o) => o.preco > 0 && o.quantidade > 0 && o.aprovacao !== 'Reprovado' && !(o.residuoEliminado && o.entregue <= 0);
exports.compraValida = compraValida;
/** Mediana, mínimo e máximo por mês de emissão. */
const seriePorMes = (compras) => {
    const m = new Map();
    for (const c of compras) {
        const k = Number(c[2].slice(0, 4)) * 100 + Number(c[2].slice(5, 7));
        m.set(k, [...(m.get(k) ?? []), c[4]]);
    }
    return [...m.entries()].sort(([a], [b]) => a - b).map(([anoMes, p]) => ({
        anoMes, mediana: (0, exports.mediana)(p), minimo: Math.min(...p), maximo: Math.max(...p), compras: p.length,
    }));
};
exports.seriePorMes = seriePorMes;
/** Comparativo entre fornecedores do mesmo produto, do menor preço mediano para o maior. */
const precosPorFornecedor = (compras) => {
    const m = new Map();
    for (const c of compras)
        m.set(c[3], [...(m.get(c[3]) ?? []), c]);
    return [...m.entries()].map(([fornecedor, l]) => {
        const ord = [...l].sort((a, b) => a[2].localeCompare(b[2]));
        const ult = ord[ord.length - 1];
        return {
            fornecedor,
            compras: l.length,
            quantidade: l.reduce((s, c) => s + c[5], 0),
            mediana: (0, exports.mediana)(l.map(c => c[4])),
            minimo: Math.min(...l.map(c => c[4])),
            ultimoPreco: ult[4],
            ultima: ult[2],
        };
    }).sort((a, b) => a.mediana - b.mediana);
};
exports.precosPorFornecedor = precosPorFornecedor;
/** Categoria pelo prefixo do código do produto (EPI2430 → EPI). */
const prefixoProduto = (produto) => (produto.match(/^[A-Z]+/) ?? ['?'])[0];
exports.prefixoProduto = prefixoProduto;
exports.NOME_CATEGORIA = {
    SV: 'Serviços',
    MAT: 'Materiais',
    MC: 'Material de consumo',
    PEC: 'Peças',
    EPI: 'EPI',
    EPC: 'EPC',
    UNI: 'Uniformes',
    FER: 'Ferramentas',
};
//# sourceMappingURL=precos.js.map