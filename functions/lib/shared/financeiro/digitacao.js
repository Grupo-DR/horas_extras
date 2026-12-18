"use strict";
// ARQUIVO GERADO por functions/scripts/sync-shared.js. Nao editar aqui.
// Fonte: src/modules/financeiro/lib/digitacao.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.lerTabelasMedicoes = exports.totalImpostos = exports.impostosSobreReceita = exports.aliquotaEfetiva = exports.CC_EXCECAO_IMPOSTOS = exports.CONTAS_IMPOSTO = exports.ALIQUOTA_PADRAO = exports.etapaAtual = exports.etapasDoMes = exports.ETAPAS_POR_MES = exports.valorDigitado = exports.valorGravado = exports.codigoDoGrupo = exports.grupoPorCodigo = exports.GRUPOS_PREVISAO = exports.normalizarArea = exports.GRUPO_MEDICAO = exports.CONTA_MEDICAO = void 0;
/**
 * Digitação do Financeiro: medições de obra e previsões semanais dos engenheiros (funções puras).
 *
 * Regras herdadas do BI (projeto_financeiro/HTML/DOCUMENTACAO.md):
 *  - Medição: um valor por CC DR × mês, conta "0.0.0.0.000001" (grupo "0. MEDIÇÃO").
 *  - Previsão semanal: por CC DR × mês × etapa (semana) × grupo contábil. Cada etapa é uma
 *    projeção do mês inteiro; a leitura usa a última etapa preenchida (§6.7).
 *    As etapas são as quatro primeiras segundas-feiras do mês (Tbl_Semanal, coluna Ref Etapa).
 *  - Impostos não são digitados: saem da receita pela regra 6.2 (alíquota efetiva do CC no mês;
 *    sem ela, 8,113% Obras e 3,65% Rental). A exceção do CC 3.0.4.301 vale só para medições.
 *
 * Este arquivo é copiado para as Functions por functions/scripts/sync-shared.js.
 */
const planilha_1 = require("./planilha");
exports.CONTA_MEDICAO = '0.0.0.0.000001';
exports.GRUPO_MEDICAO = '0. MEDIÇÃO';
const normalizarArea = (v) => ((0, planilha_1.norm)(v).includes('RENTAL') ? 'Rental' : 'Obras');
exports.normalizarArea = normalizarArea;
/** Impostos (01) não são digitados: são calculados sobre a receita prevista. */
exports.GRUPOS_PREVISAO = [
    { codigo: '00', nome: '00. RECEITA BRUTA', conta: '3.1.1.01.000001', tipo: 'receita' },
    { codigo: '02', nome: '02. MÃO DE OBRA, ENCARGOS E BENEFÍCIOS', conta: '4.1.1.01.000001', tipo: 'custo' },
    { codigo: '03', nome: '03. LOCAÇÃO', conta: '4.1.1.02.000005', tipo: 'custo' },
    { codigo: '04', nome: '04. COMBUSTÍVEL', conta: '4.1.1.03.000006', tipo: 'custo' },
    { codigo: '05', nome: '05. TRANSPORTE', conta: '4.1.1.04.000001', tipo: 'custo' },
    { codigo: '06', nome: '06. ALOJAMENTOS E ESTADIAS', conta: '4.1.1.05.000001', tipo: 'custo' },
    { codigo: '07', nome: '07. MAT. INS. FER. E EPIS', conta: '4.1.1.06.000001', tipo: 'custo' },
    { codigo: '08', nome: '08. DESPESAS COM VEIC. MÁQ. E EQUIP.', conta: '4.1.1.07.000007', tipo: 'custo' },
    { codigo: '09', nome: '09. INFORMATICA E TELECOM', conta: '4.1.1.08.000005', tipo: 'custo' },
    { codigo: '10', nome: '10. DESPESAS ADMINISTRATIVAS', conta: '4.1.1.09.000009', tipo: 'custo' },
    { codigo: '11', nome: '11. DEPRECIAÇÃO/AMORTIZAÇÃO', conta: '5.1.1.09.000016', tipo: 'custo' },
];
const grupoPorCodigo = (codigo) => exports.GRUPOS_PREVISAO.find(g => g.codigo === codigo);
exports.grupoPorCodigo = grupoPorCodigo;
/** Código de dois dígitos no início do nome do grupo ("11-DEPRECIAÇÃO", "02. MÃO DE OBRA"); null se não houver. */
const codigoDoGrupo = (nome) => {
    const m = /^\s*(\d{1,2})\s*[.\-–)]/.exec(String(nome ?? ''));
    return m ? m[1].padStart(2, '0') : null;
};
exports.codigoDoGrupo = codigoDoGrupo;
/** Valor como o usuário digita (custo positivo) → valor gravado (custo negativo). E vice-versa. */
const valorGravado = (grupo, digitado) => grupo.tipo === 'custo' ? -digitado : digitado;
exports.valorGravado = valorGravado;
const valorDigitado = (grupo, gravado) => grupo.tipo === 'custo' ? -gravado : gravado;
exports.valorDigitado = valorDigitado;
// ─── Etapas (semanas) ────────────────────────────────────────────────────────
exports.ETAPAS_POR_MES = 4;
const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
/** As quatro primeiras segundas-feiras do mês (mesma numeração da Tbl_Semanal). */
const etapasDoMes = (ano, mes) => {
    const primeiro = new Date(Date.UTC(ano, mes - 1, 1));
    const ateSegunda = (8 - primeiro.getUTCDay()) % 7; // getUTCDay: 0 domingo, 1 segunda
    return Array.from({ length: exports.ETAPAS_POR_MES }, (_, i) => ({
        etapa: i + 1,
        ref: iso(new Date(Date.UTC(ano, mes - 1, 1 + ateSegunda + 7 * i))),
    }));
};
exports.etapasDoMes = etapasDoMes;
/** Etapa em curso na data (AAAA-MM-DD) para o mês: a última cuja segunda-feira já chegou (mínimo 1). */
const etapaAtual = (ano, mes, hoje) => {
    let atual = 1;
    for (const e of (0, exports.etapasDoMes)(ano, mes))
        if (e.ref <= hoje)
            atual = e.etapa;
    return atual;
};
exports.etapaAtual = etapaAtual;
// ─── Impostos sobre a receita (regra 6.2) ────────────────────────────────────
exports.ALIQUOTA_PADRAO = { Obras: 0.08113, Rental: 0.0365 };
const PIS_COFINS = 0.0365;
exports.CONTAS_IMPOSTO = {
    Obras: { PIS: '3.4.1.01.000002', COFINS: '3.4.1.01.000003', ISS: '3.4.1.01.000001' },
    Rental: { PIS: '3.4.1.02.000003', COFINS: '3.4.1.02.000004', ISS: '3.4.1.02.000007' },
};
exports.CC_EXCECAO_IMPOSTOS = '3.0.4.301';
/**
 * Alíquota efetiva do CC no mês: −Impostos ÷ Faturamento do razão (impostos vêm negativos).
 * Sem faturamento ou sem impostos, null (vale a alíquota padrão).
 */
const aliquotaEfetiva = (faturamento, impostos) => faturamento > 0 && impostos < 0 ? -impostos / faturamento : null;
exports.aliquotaEfetiva = aliquotaEfetiva;
/**
 * PIS, COFINS e ISS sobre a receita (medição ou receita prevista).
 * `excecao` aplica a regra da Controladoria do CC 3.0.4.301 (só nas medições).
 */
const impostosSobreReceita = (receita, area, aliquota, opcoes = {}) => {
    let pis;
    let cofins;
    let iss;
    const anoMes = opcoes.anoMes ?? 0;
    if (opcoes.excecao && opcoes.ccTotvs === exports.CC_EXCECAO_IMPOSTOS && anoMes >= 202601) {
        [pis, cofins, iss] = anoMes === 202601 ? [0.0165, 0.076, 0] : [0.0065, 0.03, 0.05];
    }
    else if (area === 'Rental') {
        [pis, cofins, iss] = [0.0065, 0.03, 0];
    }
    else {
        const taxa = aliquota ?? exports.ALIQUOTA_PADRAO.Obras;
        if (taxa >= PIS_COFINS)
            [pis, cofins, iss] = [0.0065, 0.03, taxa - PIS_COFINS];
        else
            [pis, cofins, iss] = [(taxa * 0.65) / 3.65, (taxa * 3) / 3.65, 0];
    }
    const contas = exports.CONTAS_IMPOSTO[area];
    return [
        ['PIS', pis],
        ['COFINS', cofins],
        ['ISS', iss],
    ]
        .map(([imposto, taxa]) => ({ imposto, conta: contas[imposto], valor: Math.round(receita * taxa * 100) / 100 }))
        .filter(i => i.valor !== 0);
};
exports.impostosSobreReceita = impostosSobreReceita;
const totalImpostos = (lista) => lista.reduce((s, i) => s + i.valor, 0);
exports.totalImpostos = totalImpostos;
const anoMesDe = (v) => {
    const d = (0, planilha_1.dataExcel)(v);
    if (!d)
        return null;
    return { ano: Number(d.slice(0, 4)), mes: Number(d.slice(5, 7)) };
};
const abaPorNome = (abas, nome) => {
    const chave = Object.keys(abas).find(n => (0, planilha_1.norm)(n) === (0, planilha_1.norm)(nome));
    return chave ? abas[chave] : null;
};
/**
 * Lê as abas Tbl_Medcao e Tbl_Semanal. Ignora linhas sem valor, os impostos da previsão
 * (calculados pelo portal) e grupos fora da lista (lacunas). O CC Totvs vem da própria planilha
 * (medições) ou do mapa CC DR → CC Totvs informado.
 */
const lerTabelasMedicoes = (abas, ccTotvsPorCcDr = new Map()) => {
    const avisos = [];
    const medicoes = [];
    const previsoes = [];
    const abaMed = abaPorNome(abas, 'Tbl_Medcao');
    if (!abaMed)
        avisos.push('Aba "Tbl_Medcao" não encontrada: nenhuma medição lida.');
    else {
        const cab = (0, planilha_1.localizarColunas)(abaMed, { mes: ['Mês', 'Mes'], cc: ['Custo', 'CC DR'], area: ['Área', 'Area'], valor: ['Medição', 'Medicao'], cct: ['CC Totvs'] }, ['mes', 'cc', 'valor']);
        if (!cab)
            avisos.push('Tbl_Medcao: cabeçalho (Mês, Custo, Medição) não encontrado.');
        else {
            const chaves = new Set();
            for (let i = cab.headerIdx + 1; i < abaMed.length; i++) {
                const r = abaMed[i] ?? [];
                const ccDr = (0, planilha_1.texto)(r[cab.idx.cc]);
                const am = anoMesDe(r[cab.idx.mes]);
                const bruto = r[cab.idx.valor];
                if (!ccDr || !am || bruto === null || bruto === undefined || (0, planilha_1.texto)(bruto) === '')
                    continue;
                const valor = (0, planilha_1.numero)(bruto);
                if (!Number.isFinite(valor)) {
                    avisos.push(`Tbl_Medcao linha ${i + 1}: valor inválido (${(0, planilha_1.texto)(bruto)}).`);
                    continue;
                }
                const chave = `${am.ano}|${am.mes}|${ccDr}`;
                if (chaves.has(chave)) {
                    avisos.push(`Tbl_Medcao linha ${i + 1}: ${ccDr} ${am.mes}/${am.ano} repetido; os valores foram somados.`);
                    const ant = medicoes.find(m => m.ano === am.ano && m.mes === am.mes && m.ccDr === ccDr);
                    ant.valor += valor;
                    continue;
                }
                chaves.add(chave);
                const cct = cab.idx.cct >= 0 ? (0, planilha_1.texto)(r[cab.idx.cct]) : '';
                medicoes.push({
                    ...am,
                    ccDr,
                    ccTotvs: cct || ccTotvsPorCcDr.get(ccDr) || null,
                    area: (0, exports.normalizarArea)(cab.idx.area >= 0 ? r[cab.idx.area] : null),
                    valor,
                });
            }
        }
    }
    const abaSem = abaPorNome(abas, 'Tbl_Semanal');
    if (!abaSem)
        avisos.push('Aba "Tbl_Semanal" não encontrada: nenhuma previsão lida.');
    else {
        const cab = (0, planilha_1.localizarColunas)(abaSem, {
            mes: ['Mês', 'Mes'],
            cc: ['Custo', 'CC DR'],
            area: ['Área', 'Area'],
            valor: ['Projeção', 'Projecao'],
            grupo: ['Grupo'],
            etapa: ['Etapa'],
        }, ['mes', 'cc', 'valor', 'grupo', 'etapa']);
        if (!cab)
            avisos.push('Tbl_Semanal: cabeçalho (Mês, Custo, Projeção, Grupo, Etapa) não encontrado.');
        else {
            const porChave = new Map();
            const gruposIgnorados = new Set();
            for (let i = cab.headerIdx + 1; i < abaSem.length; i++) {
                const r = abaSem[i] ?? [];
                const bruto = r[cab.idx.valor];
                if (bruto === null || bruto === undefined || (0, planilha_1.texto)(bruto) === '')
                    continue;
                const ccDr = (0, planilha_1.texto)(r[cab.idx.cc]);
                const am = anoMesDe(r[cab.idx.mes]);
                const etapa = Number(r[cab.idx.etapa]);
                if (!ccDr || !am || !Number.isInteger(etapa) || etapa < 1 || etapa > exports.ETAPAS_POR_MES)
                    continue;
                const nomeGrupo = (0, planilha_1.texto)(r[cab.idx.grupo]);
                const codigo = (0, exports.codigoDoGrupo)(nomeGrupo);
                if (!codigo || !(0, exports.grupoPorCodigo)(codigo)) {
                    if (!(0, planilha_1.norm)(nomeGrupo).includes('IMPOSTO'))
                        gruposIgnorados.add(nomeGrupo || '(vazio)');
                    continue;
                }
                const valor = (0, planilha_1.numero)(bruto);
                if (!Number.isFinite(valor)) {
                    avisos.push(`Tbl_Semanal linha ${i + 1}: valor inválido (${(0, planilha_1.texto)(bruto)}).`);
                    continue;
                }
                const chave = `${am.ano}|${am.mes}|${etapa}|${ccDr}|${codigo}`;
                const ant = porChave.get(chave);
                if (ant) {
                    ant.valor += valor;
                    continue;
                }
                porChave.set(chave, {
                    ...am,
                    etapa,
                    ccDr,
                    ccTotvs: ccTotvsPorCcDr.get(ccDr) ?? null,
                    area: (0, exports.normalizarArea)(cab.idx.area >= 0 ? r[cab.idx.area] : null),
                    grupo: codigo,
                    valor,
                });
            }
            previsoes.push(...porChave.values());
            if (gruposIgnorados.size > 0) {
                avisos.push(`Tbl_Semanal: grupos ignorados (fora da previsão digitável): ${[...gruposIgnorados].join(', ')}.`);
            }
        }
    }
    return { medicoes, previsoes, avisos };
};
exports.lerTabelasMedicoes = lerTabelasMedicoes;
//# sourceMappingURL=digitacao.js.map