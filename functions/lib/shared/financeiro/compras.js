"use strict";
// ARQUIVO GERADO por functions/scripts/sync-shared.js. Nao editar aqui.
// Fonte: src/modules/financeiro/lib/compras.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.anosDoVolume = exports.concentracao = exports.lerVolume = exports.comprometidoPorCc = exports.resumirComprometido = exports.agrupar = exports.aceitaCc = exports.aceitaFornecedor = exports.faixaDoAtraso = exports.ehRegularizacao = exports.DIAS_REGULARIZACAO = exports.diasAtraso = exports.FAIXAS = exports.lerAberto = exports.digitosCc = exports.descricaoDoRazao = exports.parteRelacionada = void 0;
/** Empresas do grupo: compras entre partes relacionadas são lidas à parte. */
const PARTES_RELACIONADAS = [/^DR RENTAL\b/, /^RD PARTICIPA/, /^DR CONSTRUTORA\b/];
const parteRelacionada = (nome) => {
    const n = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
    return PARTES_RELACIONADAS.some(r => r.test(n));
};
exports.parteRelacionada = parteRelacionada;
/** Tira o "COMPRA " que o classificador do histórico põe na descrição do razão. */
const descricaoDoRazao = (d) => {
    const s = String(d ?? '').replace(/^\s*COMPRA\s+/i, '').replace(/\s+/g, ' ').trim();
    return s || null;
};
exports.descricaoDoRazao = descricaoDoRazao;
/** Dígitos do CC: 3.0.4.101 → 304101, como vem no pedido. */
const digitosCc = (cc) => String(cc ?? '').replace(/\D/g, '');
exports.digitosCc = digitosCc;
const lerAberto = (r) => ({
    pedido: r[0], item: r[1], emissao: r[2], entrega: r[3], fornecedor: r[4], produto: r[5], descricao: r[6],
    unidade: r[7], qtdAberta: r[8], precoUnitario: r[9], saldo: r[10], aprovacao: r[11], cc: r[12], conta: r[13],
    origemConta: r[14], origemCc: r[15],
});
exports.lerAberto = lerAberto;
exports.FAIXAS = [
    { id: 'a_vencer', rotulo: 'A vencer' },
    { id: 'ate_30', rotulo: 'Atraso até 30 dias' },
    { id: 'de_31_a_90', rotulo: '31 a 90 dias' },
    { id: 'mais_90', rotulo: 'Mais de 90 dias' },
    { id: 'sem_data', rotulo: 'Sem data' },
];
const DIA = 86400000;
/** Dias de atraso em relação à entrega prevista (negativo = a vencer). */
const diasAtraso = (entrega, hoje) => entrega ? Math.round((Date.parse(hoje) - Date.parse(entrega)) / DIA) : null;
exports.diasAtraso = diasAtraso;
/** Dias mínimos de entrega antes da emissão para contar como regularização (1 dia é pedido digitado no dia seguinte). */
exports.DIAS_REGULARIZACAO = 2;
/** Pedido de regularização: a entrega prevista é anterior à emissão, isto é, o pedido veio depois da compra. */
const ehRegularizacao = (emissao, entrega) => entrega !== null && ((0, exports.diasAtraso)(entrega, emissao) ?? 0) >= exports.DIAS_REGULARIZACAO;
exports.ehRegularizacao = ehRegularizacao;
const faixaDoAtraso = (dias) => dias === null ? 'sem_data' : dias <= 0 ? 'a_vencer' : dias <= 30 ? 'ate_30' : dias <= 90 ? 'de_31_a_90' : 'mais_90';
exports.faixaDoAtraso = faixaDoAtraso;
const aceitaFornecedor = (f, partes) => partes === 'todos' || (partes === 'partes') === (f?.parteRelacionada === true);
exports.aceitaFornecedor = aceitaFornecedor;
const aceitaCc = (cc, ccs) => ccs.length === 0 || ccs.includes(cc);
exports.aceitaCc = aceitaCc;
/** Soma por chave e ordena do maior para o menor valor. */
const agrupar = (itens, chave, valor) => {
    const m = new Map();
    for (const t of itens) {
        const k = chave(t);
        const g = m.get(k) ?? { chave: k, valor: 0, qtd: 0 };
        g.valor += valor(t);
        g.qtd++;
        m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.valor - a.valor);
};
exports.agrupar = agrupar;
const resumirComprometido = (itens, hoje) => {
    const porFaixa = { a_vencer: 0, ate_30: 0, de_31_a_90: 0, mais_90: 0, sem_data: 0 };
    const porAprovacao = {};
    let saldo = 0, semCc = 0;
    for (const i of itens) {
        saldo += i.saldo;
        porFaixa[(0, exports.faixaDoAtraso)((0, exports.diasAtraso)(i.entrega, hoje))] += i.saldo;
        porAprovacao[i.aprovacao] = (porAprovacao[i.aprovacao] ?? 0) + i.saldo;
        if (i.cc < 0)
            semCc += i.saldo;
    }
    return { saldo, itens: itens.length, pedidos: new Set(itens.map(i => i.pedido)).size, porFaixa, porAprovacao, semCc };
};
exports.resumirComprometido = resumirComprometido;
const comprometidoPorCc = (itens, hoje) => {
    const m = new Map();
    for (const i of itens) {
        const g = m.get(i.cc) ?? { cc: i.cc, saldo: 0, pedidos: 0, ps: new Set(), porFaixa: { a_vencer: 0, ate_30: 0, de_31_a_90: 0, mais_90: 0, sem_data: 0 } };
        g.saldo += i.saldo;
        g.ps.add(i.pedido);
        g.porFaixa[(0, exports.faixaDoAtraso)((0, exports.diasAtraso)(i.entrega, hoje))] += i.saldo;
        m.set(i.cc, g);
    }
    return [...m.values()].map(({ ps, ...g }) => ({ ...g, pedidos: ps.size })).sort((a, b) => b.saldo - a.saldo);
};
exports.comprometidoPorCc = comprometidoPorCc;
const lerVolume = (r) => ({
    anoMes: r[0], cc: r[1], fornecedor: r[2], conta: r[3], valor: r[4], itens: r[5], valorEntregue: r[6],
    valorRegularizacao: r[7], itensRegularizacao: r[8], valorContabilizado: r[9],
});
exports.lerVolume = lerVolume;
/** Participação acumulada dos maiores: quanto do total os N primeiros grupos concentram. */
const concentracao = (grupos, n) => {
    const total = grupos.reduce((s, g) => s + g.valor, 0);
    if (total <= 0)
        return 0;
    return grupos.slice(0, n).reduce((s, g) => s + g.valor, 0) / total;
};
exports.concentracao = concentracao;
/** Anos de emissão presentes no volume, do mais recente para o mais antigo. */
const anosDoVolume = (linhas) => [...new Set(linhas.map(l => Math.floor(l.anoMes / 100)))].sort((a, b) => b - a);
exports.anosDoVolume = anosDoVolume;
//# sourceMappingURL=compras.js.map