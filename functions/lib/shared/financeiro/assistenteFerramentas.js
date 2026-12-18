"use strict";
// ARQUIVO GERADO por functions/scripts/sync-shared.js. Nao editar aqui.
// Fonte: src/modules/financeiro/lib/assistenteFerramentas.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.buscarContas = exports.rankingCentrosCusto = exports.desviosPorConta = exports.resultadoDre = exports.descricoesContas = exports.rotuloMeses = exports.combinarDre = exports.periodosDe = exports.filtrosDe = exports.ccsParaLancamentos = exports.resolverCentrosCusto = exports.buscarCentrosCusto = exports.contextoDados = exports.mesesSemRazao = void 0;
/**
 * Ferramentas do Assistente IA do Financeiro que rodam sobre o motor do portal (mesmos números
 * das telas). Funções puras: recebem a base (FinConsultaPayload) e os argumentos escolhidos pela IA
 * e devolvem objetos pequenos, com valores arredondados, prontos para voltar ao modelo.
 *
 * Copiado para as Functions por functions/scripts/sync-shared.js.
 */
const gerencialEngine_1 = require("./gerencialEngine");
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const r2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const pct = (a, b) => a === null || a === undefined || !b ? null : Math.round((a / b) * 1000) / 10;
const dif = (real, comp) => (real === null && comp === null ? null : r2((real ?? 0) - (comp ?? 0)));
// ─── Contexto ────────────────────────────────────────────────────────────────
/** O que a IA precisa saber da base antes de consultar (vai no prompt de sistema). */
const fmtAnoMes = (am) => `${String(am % 100).padStart(2, '0')}/${Math.floor(am / 100)}`;
/** Faixas contínuas de meses: [202601..202611] → "01/2026–11/2026". */
const faixas = (meses) => {
    const out = [];
    let ini = 0;
    let ant = 0;
    const prox = (am) => (am % 100 === 12 ? am + 89 : am + 1);
    for (const m of [...meses].sort((a, b) => a - b)) {
        if (ini && m === prox(ant)) {
            ant = m;
            continue;
        }
        if (ini)
            out.push(ini === ant ? fmtAnoMes(ini) : `${fmtAnoMes(ini)}–${fmtAnoMes(ant)}`);
        ini = ant = m;
    }
    if (ini)
        out.push(ini === ant ? fmtAnoMes(ini) : `${fmtAnoMes(ini)}–${fmtAnoMes(ant)}`);
    return out.join(', ');
};
const mesesComReal = new WeakMap();
const mesesComRealDe = (payload) => {
    let set = mesesComReal.get(payload);
    if (!set) {
        set = new Set();
        const f = payload.fato;
        for (let i = 0; i < f.v.length; i++)
            if (f.s[i] === 0 && f.v[i] !== 0)
                set.add(f.m[i]);
        mesesComReal.set(payload, set);
    }
    return set;
};
/**
 * Meses do filtro com algum Real (medição, valores gerenciais) mas sem o razão Totvs carregado: o resultado
 * real desses meses está incompleto (receita sem os custos). null se a base não informa a cobertura.
 */
const mesesSemRazao = (payload, ano, meses) => {
    const razao = payload.meta.mesesRazao;
    if (!razao)
        return null;
    const comRazao = new Set(razao);
    const comReal = mesesComRealDe(payload);
    const alvo = (meses.length ? meses : Array.from({ length: 12 }, (_, i) => i + 1)).map(m => ano * 100 + m);
    return alvo.filter(am => comReal.has(am) && !comRazao.has(am));
};
exports.mesesSemRazao = mesesSemRazao;
const contextoDados = (payload) => {
    let ultimoReal = 0;
    const f = payload.fato;
    for (let i = 0; i < f.v.length; i++)
        if (f.s[i] === 0 && f.m[i] > ultimoReal)
            ultimoReal = f.m[i];
    return {
        anos: payload.meta.anosDisponiveis,
        ultimoMesComReal: ultimoReal ? `${String(ultimoReal % 100).padStart(2, '0')}/${Math.floor(ultimoReal / 100)}` : null,
        ultimoAnoMesReal: ultimoReal || null,
        temMedicao: payload.meta.temMedicao,
        versoesVigentes: payload.meta.versoes.map(v => `${v.tipo} ${v.ano}: ${v.nome}`),
        regionais: [...new Set(payload.cc.map(c => c[3]).filter((r) => !!r && r !== 'Encerrado'))].sort(),
        razaoCarregado: payload.meta.mesesRazao?.length ? faixas(payload.meta.mesesRazao) : null,
        medicoesCarregadas: payload.meta.mesesMedicao?.length ? faixas(payload.meta.mesesMedicao) : null,
    };
};
exports.contextoDados = contextoDados;
const catalogo = (payload) => {
    const porDr = new Map();
    for (const [cct, ccdr, tipo, reg, nome, status] of payload.cc) {
        if (!ccdr || gerencialEngine_1.DASHBOARD_EXCLUDED_CCDR.has(ccdr))
            continue;
        const ativo = norm(status) === 'ATIVO';
        const item = porDr.get(ccdr) ?? { cc_dr: ccdr, nome: nome ?? null, regional: reg, tipo, ativo: false, cc_totvs: [] };
        item.cc_totvs.push(cct);
        if (ativo)
            item.ativo = true;
        if (!item.nome && nome)
            item.nome = nome;
        porDr.set(ccdr, item);
    }
    return [...porDr.values()].sort((a, b) => a.cc_dr.localeCompare(b.cc_dr, 'pt-BR', { numeric: true }));
};
const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');
/**
 * Código digitado pela metade: "1804" ou "18.04" → 3018.04 (fim do código); "3018" → 3018.01, 3018.02… (início).
 * Só para entradas sem letras e com 3+ dígitos.
 */
const porCodigoParcial = (cat, entrada) => {
    const d = soDigitos(entrada);
    if (d.length < 3 || /[A-Z]/i.test(entrada))
        return [];
    const fim = cat.filter(c => soDigitos(c.cc_dr).endsWith(d));
    if (fim.length > 0)
        return fim;
    return cat.filter(c => soDigitos(c.cc_dr).startsWith(d));
};
const buscarCentrosCusto = (payload, args) => {
    const termo = norm(args.texto);
    const cat = catalogo(payload);
    const parcial = new Set(porCodigoParcial(cat, termo).map(c => c.cc_dr));
    const lista = cat.filter(c => {
        if (args.so_ativos !== false && !c.ativo && !termo)
            return false;
        if (!termo)
            return true;
        return parcial.has(c.cc_dr) || [c.cc_dr, c.nome, c.regional, c.tipo, ...c.cc_totvs].some(v => norm(v).includes(termo));
    });
    const periodo = periodoComRealPorCc(payload);
    return {
        encontrados: lista.length,
        centros_custo: lista.slice(0, 60).map(c => {
            const p = periodo.get(c.cc_dr);
            return { ...c, periodo_com_real: p ? `${fmtAnoMes(p[0])}–${fmtAnoMes(p[1])}` : null };
        }),
    };
};
exports.buscarCentrosCusto = buscarCentrosCusto;
/** Primeiro e último mês com Real de cada CC DR (início e fim da obra na base). */
const periodoComRealPorCc = (payload) => {
    const porC = new Map();
    const f = payload.fato;
    for (let i = 0; i < f.v.length; i++) {
        if (f.s[i] !== 0 || f.v[i] === 0)
            continue;
        const p = porC.get(f.c[i]);
        if (!p)
            porC.set(f.c[i], [f.m[i], f.m[i]]);
        else {
            if (f.m[i] < p[0])
                p[0] = f.m[i];
            if (f.m[i] > p[1])
                p[1] = f.m[i];
        }
    }
    const porDr = new Map();
    for (const [c, [ini, fim]] of porC) {
        const ccdr = payload.cc[c]?.[1];
        if (!ccdr)
            continue;
        const p = porDr.get(ccdr);
        if (!p)
            porDr.set(ccdr, [ini, fim]);
        else {
            p[0] = Math.min(p[0], ini);
            p[1] = Math.max(p[1], fim);
        }
    }
    return porDr;
};
/** Resolve o que a IA mandou (CC DR, CC Totvs ou nome) em CC DR da dimensão. */
const resolverCentrosCusto = (payload, entradas) => {
    if (!entradas || entradas.length === 0)
        return { ccdr: [], naoEncontrados: [] };
    const cat = catalogo(payload);
    const ccdr = new Set();
    const naoEncontrados = [];
    for (const e of entradas) {
        const t = norm(e);
        if (!t)
            continue;
        const exato = cat.find(c => norm(c.cc_dr) === t || c.cc_totvs.some(x => norm(x) === t));
        if (exato) {
            ccdr.add(exato.cc_dr);
            continue;
        }
        const parcial = porCodigoParcial(cat, t);
        if (parcial.length > 0 && parcial.length <= 15) {
            parcial.forEach(c => ccdr.add(c.cc_dr));
            continue;
        }
        const porNome = cat.filter(c => norm(c.nome).includes(t));
        if (porNome.length > 0 && porNome.length <= 5)
            porNome.forEach(c => ccdr.add(c.cc_dr));
        else
            naoEncontrados.push(e);
    }
    return { ccdr: [...ccdr], naoEncontrados };
};
exports.resolverCentrosCusto = resolverCentrosCusto;
/** CCs (Totvs e DR) que entram numa consulta de lançamentos com estes filtros. */
const ccsParaLancamentos = (payload, args) => {
    const periodos = (0, exports.periodosDe)(payload, args, { comparacao: false });
    const { filtros, naoEncontrados, acumulado } = periodos[0];
    const ccs = new Set();
    for (const p of periodos)
        for (const cc of (0, gerencialEngine_1.computeDashboardGerencial)(payload, p.filtros).exportacao.ccs)
            ccs.add(cc);
    for (const [cct, ccdr] of payload.cc)
        if (ccdr && ccs.has(cct))
            ccs.add(ccdr);
    return {
        ccs: [...ccs],
        restrito: (filtros.ccdr?.length ?? 0) > 0 || filtros.regional.length > 0,
        naoEncontrados,
        filtros,
        acumulado,
        anos: periodos.map(p => p.filtros.anos[0]),
    };
};
exports.ccsParaLancamentos = ccsParaLancamentos;
// ─── Filtros ─────────────────────────────────────────────────────────────────
/**
 * Filtros do motor a partir dos argumentos da IA. Em comparações (Real × previsto), sem meses pedidos, usa o
 * acumulado até o último mês fechado com Real: o mês corrente ainda está em aberto e o previsto dos meses sem
 * Real inflaria qualquer desvio. Consultas só de Real (comparacao: false) ficam com o ano todo.
 */
const filtrosDe = (payload, args, opcoes = {}) => {
    const ctx = (0, exports.contextoDados)(payload);
    const anoPadrao = ctx.ultimoAnoMesReal ? Math.floor(ctx.ultimoAnoMesReal / 100) : new Date().getFullYear();
    const { ccdr, naoEncontrados } = (0, exports.resolverCentrosCusto)(payload, args.centros_custo);
    const ano = Number.isInteger(args.ano) ? args.ano : anoPadrao;
    let meses = (args.meses ?? []).filter(m => Number.isInteger(m) && m >= 1 && m <= 12);
    let acumulado = false;
    let ultimoMes = ctx.ultimoAnoMesReal && Math.floor(ctx.ultimoAnoMesReal / 100) === ano ? ctx.ultimoAnoMesReal % 100 : 12;
    const hoje = opcoes.hoje ?? new Date();
    if (ano === hoje.getFullYear() && hoje.getMonth() >= 1)
        ultimoMes = Math.min(ultimoMes, hoje.getMonth()); // getMonth() = mês anterior (1–12)
    if ((opcoes.comparacao ?? true) && meses.length === 0 && ultimoMes < 12) {
        meses = Array.from({ length: ultimoMes }, (_, i) => i + 1);
        acumulado = true;
    }
    const filtros = {
        indicador: 'Margem Bruta',
        tipo: args.cenario === 'Forecast' ? 'Forecast' : 'Budget',
        tipoCC: [],
        regional: (args.regional ?? []).filter(Boolean),
        anos: [ano],
        meses,
        receitaBase: args.base_receita ?? (payload.meta.temMedicao ? 'medicao' : 'faturamento'),
        ...(ccdr.length > 0 ? { ccdr } : {}),
    };
    return { filtros, naoEncontrados, acumulado };
};
exports.filtrosDe = filtrosDe;
/** Um período por ano pedido (anos: [2025, 2026] → dois períodos, cada um com o seu corte de meses). */
const periodosDe = (payload, args, opcoes = {}) => {
    const anos = [...new Set((args.anos ?? []).filter(a => Number.isInteger(a)))].sort((a, b) => a - b).slice(0, 6);
    if (anos.length <= 1)
        return [(0, exports.filtrosDe)(payload, { ...args, ano: anos[0] ?? args.ano }, opcoes)];
    return anos.map(ano => (0, exports.filtrosDe)(payload, { ...args, ano, anos: undefined }, opcoes));
};
exports.periodosDe = periodosDe;
const ORDEM_DRE = ['RB', 'DED', 'RL', 'CSP', 'LB', 'DESP', 'OUT', 'EBITDA', 'DA', 'EBIT', 'FIN', 'LAIR', 'IR', 'LL', 'LAC', 'EBITL'];
const somar = (a, b) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
/** Soma DREs de períodos diferentes (linha, natureza e conta). */
const combinarDre = (dres) => {
    if (dres.length === 1)
        return dres[0];
    const linhas = new Map();
    for (const d of dres)
        for (const l of d.linhas) {
            let x = linhas.get(l.key);
            if (!x) {
                x = { key: l.key, label: l.label, subtotal: l.subtotal, comp: null, real: null, subs: [] };
                linhas.set(l.key, x);
            }
            x.comp = somar(x.comp, l.comp);
            x.real = somar(x.real, l.real);
            for (const sub of l.subs) {
                let y = x.subs.find(z => z.label === sub.label);
                if (!y) {
                    y = { label: sub.label, comp: null, real: null, contas: [] };
                    x.subs.push(y);
                }
                y.comp = somar(y.comp, sub.comp);
                y.real = somar(y.real, sub.real);
                for (const c of sub.contas) {
                    let z = y.contas.find(w => w.conta === c.conta);
                    if (!z) {
                        z = { ...c, comp: null, real: null };
                        y.contas.push(z);
                    }
                    z.comp = somar(z.comp, c.comp);
                    z.real = somar(z.real, c.real);
                }
            }
        }
    return {
        linhas: [...linhas.values()].sort((a, b) => ORDEM_DRE.indexOf(a.key) - ORDEM_DRE.indexOf(b.key)),
        observacoes: [...new Set(dres.flatMap(d => d.observacoes))],
    };
};
exports.combinarDre = combinarDre;
const dreDosPeriodos = (payload, periodos, ccdr) => (0, exports.combinarDre)(periodos.map(p => (0, gerencialEngine_1.computeDashboardGerencial)(payload, ccdr ? { ...p.filtros, ccdr } : p.filtros).dreContabil));
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Período escrito como a IA deve repeti-lo na resposta. */
const rotuloMeses = (f, acumulado) => acumulado
    ? `jan–${MESES[f.meses.length - 1]} (acumulado até o último mês fechado com Real; o mês em aberto e os seguintes ficam de fora)`
    : f.meses.length ? f.meses.map(m => MESES[m - 1]).join(', ') : 'ano todo';
exports.rotuloMeses = rotuloMeses;
/** Descrição de cada conta do plano (código → descrição). */
const descricoesContas = (payload) => new Map(payload.conta.map(c => [c[0], c[1] && c[1] !== c[0] ? c[1] : null]));
exports.descricoesContas = descricoesContas;
const alertaCobertura = (payload, f) => {
    const sem = (0, exports.mesesSemRazao)(payload, f.anos[0], f.meses);
    return sem && sem.length
        ? {
            alerta_cobertura: `O razão Totvs não está carregado em ${faixas(sem)}: nesses meses o Real tem receita (medições) e só custos avulsos (valores gerenciais), sem os custos do Totvs. O resultado real desses meses está incompleto: não tire conclusões de margem ou resultado sobre eles.`,
        }
        : {};
};
const descreverFiltro = (payload, f, naoEncontrados, acumulado = false) => ({
    ...alertaCobertura(payload, f),
    ano: f.anos[0],
    meses: (0, exports.rotuloMeses)(f, acumulado),
    centros_custo: f.ccdr?.length ? f.ccdr : 'todos',
    regional: f.regional.length ? f.regional : 'todas',
    comparado_com: f.tipo,
    receita_real_por: f.receitaBase === 'medicao' ? 'medições de obra' : 'faturamento contábil',
    ...(naoEncontrados.length ? { centros_custo_nao_encontrados: naoEncontrados } : {}),
});
const descreverPeriodos = (payload, periodos) => {
    if (periodos.length === 1) {
        const p = periodos[0];
        return descreverFiltro(payload, p.filtros, p.naoEncontrados, p.acumulado);
    }
    const partes = periodos.map(p => descreverFiltro(payload, p.filtros, p.naoEncontrados, p.acumulado));
    const alertas = partes.map(x => x.alerta_cobertura).filter(Boolean);
    const { ano: _ano, meses: _meses, alerta_cobertura: _alerta, ...resto } = partes[0];
    void _ano;
    void _meses;
    void _alerta;
    return {
        ...(alertas.length ? { alerta_cobertura: alertas.join(' ') } : {}),
        anos: periodos.map(p => p.filtros.anos[0]),
        meses_por_ano: Object.fromEntries(periodos.map(p => [p.filtros.anos[0], (0, exports.rotuloMeses)(p.filtros, p.acumulado)])),
        ...resto,
        soma: 'Os valores de linhas/contas são a soma dos anos; por_ano traz cada ano separado.',
    };
};
// ─── DRE ─────────────────────────────────────────────────────────────────────
const valores = (comp, real, rl) => ({
    previsto: r2(comp),
    real: r2(real),
    desvio: dif(real, comp),
    pct_rl_previsto: pct(comp, rl?.comp),
    pct_rl_real: pct(real, rl?.real),
});
/** DRE pelo plano de contas, com o nível de detalhe pedido. */
const resultadoDre = (payload, args) => {
    const periodos = (0, exports.periodosDe)(payload, args);
    const dre = dreDosPeriodos(payload, periodos);
    const rl = dre.linhas.find(l => l.key === 'RL');
    const detalhe = args.detalhe ?? 'linhas';
    const porAno = periodos.length > 1
        ? periodos.map(p => {
            const d = (0, gerencialEngine_1.computeDashboardGerencial)(payload, p.filtros).dreContabil;
            const rlAno = d.linhas.find(l => l.key === 'RL');
            return {
                ano: p.filtros.anos[0],
                meses: (0, exports.rotuloMeses)(p.filtros, p.acumulado),
                linhas: d.linhas.map(l => ({ linha: l.label, ...valores(l.comp, l.real, rlAno) })),
            };
        })
        : undefined;
    return {
        filtro: descreverPeriodos(payload, periodos),
        convencao: 'Receitas positivas, deduções e custos negativos. desvio = real − previsto (positivo = favorável). % sobre a receita líquida.',
        ...(porAno ? { por_ano: porAno } : {}),
        linhas: dre.linhas.map(l => ({
            linha: l.label,
            ...valores(l.comp, l.real, rl),
            ...(detalhe !== 'linhas' && l.subs.length
                ? {
                    aberturas: l.subs.map(s => ({
                        natureza: s.label,
                        ...valores(s.comp, s.real, rl),
                        ...(detalhe === 'contas'
                            ? {
                                contas: [...s.contas]
                                    .sort((a, b) => Math.abs((b.real ?? 0) - (b.comp ?? 0)) - Math.abs((a.real ?? 0) - (a.comp ?? 0)))
                                    .slice(0, 12)
                                    .map(c => ({ conta: c.conta, descricao: c.desc, ...valores(c.comp, c.real, rl) })),
                            }
                            : {}),
                    })),
                }
                : {}),
        })),
        observacoes: dre.observacoes,
    };
};
exports.resultadoDre = resultadoDre;
/** Contas com maior desvio (real − previsto) no filtro; desfavoráveis primeiro por padrão. */
const desviosPorConta = (payload, args) => {
    const periodos = (0, exports.periodosDe)(payload, args);
    const filtros = periodos[0].filtros;
    const dre = dreDosPeriodos(payload, periodos);
    const rl = dre.linhas.find(l => l.key === 'RL');
    // No modo medição o Real da receita está na conta de medição e o previsto nas contas de faturamento:
    // comparar conta a conta daria dois desvios falsos (um de cada sinal). A receita vira uma linha só.
    const modoMedicao = filtros.receitaBase === 'medicao';
    const contas = dre.linhas
        .filter(l => !l.subtotal && l.key !== 'LAC')
        .flatMap((l) => modoMedicao && l.key === 'RB'
        ? [{ linha: l.label, natureza: 'Receita', c: { conta: 'RECEITA BRUTA', desc: 'Medições de obra (Real) × receita bruta prevista', comp: l.comp, real: l.real } }]
        : l.subs.flatMap(s => s.contas.map(c => ({ linha: l.label, natureza: s.label, c }))))
        .map(({ linha, natureza, c }) => ({
        conta: c.conta,
        descricao: c.desc,
        linha_dre: linha,
        natureza,
        ...valores(c.comp, c.real, rl),
        desvio_pct_do_previsto: c.comp ? Math.round((((c.real ?? 0) - c.comp) / Math.abs(c.comp)) * 1000) / 10 : null,
    }))
        .filter(c => c.desvio !== null && Math.abs(c.desvio) >= 0.01);
    const sentido = args.sentido ?? 'desfavoraveis';
    contas.sort((a, b) => sentido === 'favoraveis' ? b.desvio - a.desvio : sentido === 'absolutos' ? Math.abs(b.desvio) - Math.abs(a.desvio) : a.desvio - b.desvio);
    const limite = Math.min(Math.max(args.limite ?? 15, 1), 50);
    return {
        filtro: descreverPeriodos(payload, periodos),
        convencao: 'desvio = real − previsto; negativo = desfavorável (gastou mais ou faturou menos que o previsto).',
        total_contas_com_desvio: contas.length,
        contas: contas.slice(0, limite),
    };
};
exports.desviosPorConta = desviosPorConta;
/**
 * Centros de custo ordenados pelo indicador. "resultado" = resultado operacional (EBIT) da DRE do CC;
 * desvio = real − previsto. Para cada CC traz também a natureza que mais pesou no desvio.
 */
const rankingCentrosCusto = (payload, args) => {
    const periodos = (0, exports.periodosDe)(payload, { ...args, centros_custo: undefined });
    const ccsRanking = new Map();
    for (const p of periodos)
        for (const r of (0, gerencialEngine_1.computeDashboardGerencial)(payload, p.filtros).ranking)
            if (!ccsRanking.has(r.ccdr))
                ccsRanking.set(r.ccdr, { ccdr: r.ccdr, nome: r.nome, regional: r.regional });
    const indicador = args.indicador ?? 'resultado';
    const linhas = [...ccsRanking.values()].map(r => {
        const dre = dreDosPeriodos(payload, periodos, [r.ccdr]);
        const L = (k) => dre.linhas.find(l => l.key === k);
        const rl = L('RL');
        const ebit = L('EBIT');
        const custos = ['CSP', 'DESP', 'OUT', 'DA'].map(L).filter((l) => !!l);
        const custoComp = custos.reduce((s, l) => (l.comp === null ? s : (s ?? 0) + l.comp), null);
        const custoReal = custos.reduce((s, l) => (l.real === null ? s : (s ?? 0) + l.real), null);
        const naturezas = custos.flatMap(l => l.subs.map(s => ({ natureza: `${l.label.replace(/^\(.\)\s*/, '')} · ${s.label}`, desvio: dif(s.real, s.comp) })));
        naturezas.sort((a, b) => (a.desvio ?? 0) - (b.desvio ?? 0));
        const receita = { previsto: r2(rl?.comp ?? null), real: r2(rl?.real ?? null), desvio: dif(rl?.real ?? null, rl?.comp ?? null) };
        return {
            cc_dr: r.ccdr,
            nome: r.nome,
            regional: r.regional,
            receita_liquida: receita,
            custos_e_despesas: { previsto: r2(custoComp), real: r2(custoReal), desvio: dif(custoReal, custoComp) },
            resultado_operacional: { previsto: r2(ebit?.comp ?? null), real: r2(ebit?.real ?? null), desvio: dif(ebit?.real ?? null, ebit?.comp ?? null) },
            margem_operacional_pct: { previsto: pct(ebit?.comp, rl?.comp), real: pct(ebit?.real, rl?.real) },
            maior_desvio_desfavoravel: naturezas[0] && (naturezas[0].desvio ?? 0) < 0 ? naturezas[0] : null,
        };
    });
    const chave = (x) => {
        if (indicador === 'receita')
            return x.receita_liquida.desvio ?? 0;
        if (indicador === 'custo')
            return x.custos_e_despesas.desvio ?? 0;
        if (indicador === 'margem')
            return (x.margem_operacional_pct.real ?? 0) - (x.margem_operacional_pct.previsto ?? 0);
        return x.resultado_operacional.desvio ?? 0;
    };
    linhas.sort((a, b) => (args.ordem === 'melhores' ? chave(b) - chave(a) : chave(a) - chave(b)));
    const limite = Math.min(Math.max(args.limite ?? 10, 1), 40);
    return {
        filtro: descreverPeriodos(payload, periodos),
        criterio: `${indicador === 'margem' ? 'margem operacional real − prevista (p.p.)' : `desvio de ${indicador} (real − previsto, R$)`}; ordem: ${args.ordem ?? 'piores'} primeiro`,
        centros_custo: linhas.slice(0, limite),
        total_centros_custo: linhas.length,
    };
};
exports.rankingCentrosCusto = rankingCentrosCusto;
/** Como o pessoal fala × como está no plano de contas. */
const SINONIMOS = [
    [/ALIMENTA|COMIDA|REFEIC|MARMIT|RESTAURANT/, ['REFEIC', 'LANCHE', 'ALIMENT']],
    [/COMBUSTIV|DIESEL|GASOLINA|ABASTEC/, ['ABASTEC', 'COMBUST']],
    [/HOTEL|HOSPEDAG|ESTADIA|ALOJAMENT/, ['HOTE', 'ESTADIA', 'ALOJAMENT', 'HOSPEDAG']],
    [/SALARI|FOLHA|PESSOAL/, ['SALARI', 'FOLHA']],
    [/TELEFON|CELULAR|INTERNET/, ['TELEFON', 'INTERNET']],
    [/PASSAGE|VIAGE/, ['PASSAGE', 'VIAGE']],
];
/** Contas do plano pelo nome/código (para achar "alimentação", "locação de caminhões"...). */
const buscarContas = (payload, args) => {
    const termo = norm(args.texto);
    const extras = SINONIMOS.filter(([rx]) => rx.test(termo)).flatMap(([, ts]) => ts);
    const palavras = termo.split(' ').filter(p => p.length >= 3);
    const usadas = new Set(payload.fato.k);
    const achadas = payload.conta
        .map((c, k) => ({ c, k }))
        .filter(({ c, k }) => {
        if (!usadas.has(k) || /LACUNA/.test(norm(c[0])))
            return false;
        const alvo = norm(`${c[0]} ${c[1]} ${c[2]}`);
        return !!termo && (alvo.includes(termo) || (palavras.length > 0 && palavras.every(p => alvo.includes(p))) || extras.some(x => alvo.includes(x)));
    })
        .slice(0, 40)
        .map(({ c }) => ({ conta: c[0], descricao: c[1] !== c[0] ? c[1] : null, grupo: c[2], tipo: c[3] }));
    return { encontradas: achadas.length, contas: achadas };
};
exports.buscarContas = buscarContas;
//# sourceMappingURL=assistenteFerramentas.js.map