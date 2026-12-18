"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.finLancamentos = exports.finConsulta = exports.montarPayloadFinanceiro = void 0;
/**
 * Lakehouse financeiro — consulta consolidada da camada bronze com regras da camada prata
 * aplicadas em SQL, devolvendo os dados no formato colunar compacto que o motor do portal lê.
 *
 * Fontes lidas em fin_bronze (southamerica-east1):
 *   - dim_centro_custo, dim_conta
 *   - razao_totvs (filiais 0101/0201, sem CC 999, sem APURA/ZERAMENTO, 3.0.1.503 -> 3.0.1.502)
 *   - valores_gerenciais (se carregada; sem APURA/ZERAMENTO)
 *   - medicoes_obra (digitadas na aba Medições e Previsões; impostos sobre elas calculados aqui,
 *     regra 6.2, no cenário 3 do fato)
 *   - budget e forecast (apenas versões vigentes em plano_versoes; 3015.03 Construtora -> 3015.02)
 *
 * Controle de acesso aplicado no servidor: super admin ou área BI "Financeiro".
 */
const https_1 = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const financeiro_1 = require("./financeiro");
const digitacao_1 = require("./shared/financeiro/digitacao");
const tabelaNaoExiste = (err) => /not found/i.test(String(err?.message ?? err));
const queryOptional = async (sql, fonte, fontesAusentes) => {
    try {
        const [rows] = await financeiro_1.bigquery.query({ location: financeiro_1.LOCATION, query: sql });
        return rows;
    }
    catch (err) {
        if (tabelaNaoExiste(err)) {
            fontesAusentes.push(fonte);
            return null;
        }
        logger.error("finConsulta: falha na consulta", { fonte, err: String(err) });
        throw new https_1.HttpsError("internal", `Não foi possível consultar a fonte "${fonte}" no BigQuery.`);
    }
};
/**
 * Monta a base consolidada (formato colunar lido pelo motor do portal). Usada pela tela
 * (finConsulta) e pelo Assistente IA (financeiroAssistente.ts).
 */
const montarPayloadFinanceiro = async () => {
    const fontesCarregadas = [];
    const fontesAusentes = [];
    // 1. Dimensões (obrigatórias para montar os eixos de CC e Conta)
    const [dimCcRows, dimContaRows, versoesRows] = await Promise.all([
        queryOptional(`
            SELECT cc_totvs, identificacao, cc_dr, tipo_cc, status, regional
            FROM \`${financeiro_1.DATASET_BRONZE}.dim_centro_custo\`
            QUALIFY ROW_NUMBER() OVER (PARTITION BY cc_totvs ORDER BY carregado_em DESC) = 1
            ORDER BY cc_totvs
        `, "dim_centro_custo", fontesAusentes),
        queryOptional(`
            SELECT conta, descricao, grupo, tipo_conta, tipo_conta_2
            FROM \`${financeiro_1.DATASET_BRONZE}.dim_conta\`
            QUALIFY ROW_NUMBER() OVER (PARTITION BY conta ORDER BY carregado_em DESC) = 1
            ORDER BY conta
        `, "dim_conta", fontesAusentes),
        queryOptional(`
            SELECT tipo, ano, nome, tipo_forecast, revisao
            FROM \`${financeiro_1.DATASET_BRONZE}.plano_versoes\`
            WHERE vigente = TRUE
            ORDER BY ano DESC, tipo ASC
        `, "plano_versoes", fontesAusentes),
    ]);
    if (dimCcRows)
        fontesCarregadas.push("dim_centro_custo");
    if (dimContaRows)
        fontesCarregadas.push("dim_conta");
    // 2. Fontes de fatos em paralelo (todas tolerantes à ausência inicial)
    const [razaoRows, gerenciaisRows, budgetRows, forecastRows, medicoesRows] = await Promise.all([
        queryOptional(`
            SELECT
                CASE
                    WHEN filial = '0101' AND TRIM(COALESCE(centro_custo, '')) = '3.0.1.503' THEN '3.0.1.502'
                    ELSE NULLIF(TRIM(COALESCE(centro_custo, '')), '')
                END AS cc_totvs,
                TRIM(conta) AS conta,
                ANY_VALUE(NULLIF(TRIM(COALESCE(descricao_conta, '')), '')) AS descricao,
                EXTRACT(YEAR FROM data) * 100 + EXTRACT(MONTH FROM data) AS ano_mes,
                SUM((COALESCE(debito, 0) - COALESCE(credito, 0)) * -1) AS valor
            FROM \`${financeiro_1.DATASET_BRONZE}.razao_totvs\`
            WHERE filial IN ('0101', '0201')
              AND TRIM(COALESCE(centro_custo, '')) NOT IN ('999', '9.9.9')
              AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'APURA')
              AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'ZERAMENTO')
              AND COALESCE(TRIM(conta), '') != ''
            GROUP BY cc_totvs, conta, ano_mes
            HAVING ABS(SUM((COALESCE(debito, 0) - COALESCE(credito, 0)) * -1)) > 0.0001
        `, "razao_totvs", fontesAusentes),
        queryOptional(`
            SELECT
                NULLIF(TRIM(COALESCE(centro_custo, '')), '') AS cc_totvs,
                TRIM(conta) AS conta,
                EXTRACT(YEAR FROM data) * 100 + EXTRACT(MONTH FROM data) AS ano_mes,
                SUM((COALESCE(debito, 0) - COALESCE(credito, 0)) * -1) AS valor
            FROM \`${financeiro_1.DATASET_BRONZE}.valores_gerenciais\`
            WHERE COALESCE(TRIM(conta), '') != ''
              AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'APURA')
              AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'ZERAMENTO')
            GROUP BY cc_totvs, conta, ano_mes
            HAVING ABS(SUM((COALESCE(debito, 0) - COALESCE(credito, 0)) * -1)) > 0.0001
        `, "valores_gerenciais", fontesAusentes),
        versoesRows
            ? queryOptional(`
                WITH cc_map AS (
                    SELECT cc_dr, MIN(cc_totvs) AS cc_totvs
                    FROM \`${financeiro_1.DATASET_BRONZE}.dim_centro_custo\`
                    WHERE COALESCE(TRIM(cc_dr), '') != ''
                    GROUP BY cc_dr
                ),
                base AS (
                    SELECT
                        CASE
                            WHEN TRIM(p.cc_dr) = '3015.03' AND CONTAINS_SUBSTR(UPPER(COALESCE(p.classe, '')), 'CONSTRUTORA')
                                THEN '3015.02'
                            ELSE TRIM(p.cc_dr)
                        END AS cc_dr_norm,
                        TRIM(p.conta) AS conta,
                        EXTRACT(YEAR FROM p.data) * 100 + EXTRACT(MONTH FROM p.data) AS ano_mes,
                        COALESCE(p.valor, 0) AS valor
                    FROM \`${financeiro_1.DATASET_BRONZE}.budget\` p
                    JOIN \`${financeiro_1.DATASET_BRONZE}.plano_versoes\` v ON v.versao_id = p.versao_id
                    WHERE v.vigente = TRUE AND v.tipo = 'budget'
                      AND COALESCE(TRIM(p.conta), '') != ''
                )
                SELECT
                    COALESCE(m.cc_totvs, base.cc_dr_norm) AS cc_totvs,
                    base.conta,
                    base.ano_mes,
                    SUM(base.valor) AS valor
                FROM base
                LEFT JOIN cc_map m ON m.cc_dr = base.cc_dr_norm
                GROUP BY cc_totvs, conta, ano_mes
                HAVING ABS(SUM(base.valor)) > 0.0001
            `, "budget", fontesAusentes)
            : Promise.resolve(null),
        versoesRows
            ? queryOptional(`
                WITH cc_map AS (
                    SELECT cc_dr, MIN(cc_totvs) AS cc_totvs
                    FROM \`${financeiro_1.DATASET_BRONZE}.dim_centro_custo\`
                    WHERE COALESCE(TRIM(cc_dr), '') != ''
                    GROUP BY cc_dr
                ),
                base AS (
                    SELECT
                        CASE
                            WHEN TRIM(p.cc_dr) = '3015.03' AND CONTAINS_SUBSTR(UPPER(COALESCE(p.classe, '')), 'CONSTRUTORA')
                                THEN '3015.02'
                            ELSE TRIM(p.cc_dr)
                        END AS cc_dr_norm,
                        TRIM(p.conta) AS conta,
                        EXTRACT(YEAR FROM p.data) * 100 + EXTRACT(MONTH FROM p.data) AS ano_mes,
                        COALESCE(p.valor, 0) AS valor
                    FROM \`${financeiro_1.DATASET_BRONZE}.forecast\` p
                    JOIN \`${financeiro_1.DATASET_BRONZE}.plano_versoes\` v ON v.versao_id = p.versao_id
                    WHERE v.vigente = TRUE AND v.tipo = 'forecast'
                      AND COALESCE(TRIM(p.conta), '') != ''
                )
                SELECT
                    COALESCE(m.cc_totvs, base.cc_dr_norm) AS cc_totvs,
                    base.conta,
                    base.ano_mes,
                    SUM(base.valor) AS valor
                FROM base
                LEFT JOIN cc_map m ON m.cc_dr = base.cc_dr_norm
                GROUP BY cc_totvs, conta, ano_mes
                HAVING ABS(SUM(base.valor)) > 0.0001
            `, "forecast", fontesAusentes)
            : Promise.resolve(null),
        queryOptional(`
            SELECT
                NULLIF(TRIM(COALESCE(cc_totvs, '')), '') AS cc_totvs,
                TRIM(cc_dr) AS cc_dr,
                ANY_VALUE(area) AS area,
                CAST(ano AS INT64) * 100 + CAST(mes AS INT64) AS ano_mes,
                CAST(SUM(COALESCE(medicao, 0)) AS FLOAT64) AS valor
            FROM \`${financeiro_1.DATASET_BRONZE}.medicoes_obra\`
            GROUP BY cc_totvs, cc_dr, ano_mes
            HAVING ABS(SUM(COALESCE(medicao, 0))) > 0.0001
        `, "medicoes_obra", fontesAusentes),
    ]);
    if (razaoRows)
        fontesCarregadas.push("razao_totvs");
    if (gerenciaisRows)
        fontesCarregadas.push("valores_gerenciais");
    if (budgetRows)
        fontesCarregadas.push("budget");
    if (forecastRows)
        fontesCarregadas.push("forecast");
    if (medicoesRows)
        fontesCarregadas.push("medicoes_obra");
    // 3. Indexação compacta de dimensões
    /** [ccTotvs, ccDr, tipoCc, regional, identificação, status ("Ativo"/"Inativo")] */
    const ccList = [];
    const ccIndex = new Map();
    const ccDrToIndex = new Map();
    for (const r of dimCcRows ?? []) {
        const key = String(r.cc_totvs ?? "").trim();
        if (!key || ccIndex.has(key))
            continue;
        const idx = ccList.length;
        ccIndex.set(key, idx);
        const ccdr = r.cc_dr ? String(r.cc_dr).trim() : null;
        if (ccdr && !ccDrToIndex.has(ccdr))
            ccDrToIndex.set(ccdr, idx);
        ccList.push([
            key,
            ccdr,
            r.tipo_cc ? String(r.tipo_cc).trim() : null,
            r.regional ? String(r.regional).trim() : null,
            r.identificacao ? String(r.identificacao).trim() : null,
            r.status ? String(r.status).trim() : null,
        ]);
    }
    const contaList = [];
    const contaIndex = new Map();
    let temMedicao = false;
    for (const r of dimContaRows ?? []) {
        const key = String(r.conta ?? "").trim();
        if (!key || contaIndex.has(key))
            continue;
        contaIndex.set(key, contaList.length);
        contaList.push([
            key,
            r.descricao ? String(r.descricao).trim() : null,
            r.grupo ? String(r.grupo).trim() : null,
            r.tipo_conta ? String(r.tipo_conta).trim() : null,
            r.tipo_conta_2 ? String(r.tipo_conta_2).trim() : null,
        ]);
    }
    const resolveCc = (raw) => {
        if (!raw)
            return -1;
        const clean = raw.trim();
        const direct = ccIndex.get(clean);
        if (direct !== undefined)
            return direct;
        const byDr = ccDrToIndex.get(clean);
        if (byDr !== undefined)
            return byDr;
        return -1;
    };
    const resolveConta = (raw, descricao) => {
        if (!raw)
            return -1;
        const clean = raw.trim();
        if (!clean)
            return -1;
        const existing = contaIndex.get(clean);
        if (existing !== undefined)
            return existing;
        // Conta não mapeada na dimensão: entra com grupo/tipo nulos para não perder rastreabilidade.
        const idx = contaList.length;
        contaIndex.set(clean, idx);
        contaList.push([clean, descricao ? String(descricao).trim() : clean, null, null, null]);
        return idx;
    };
    // 4. Consolidação de fatos por chave (cenario, ccIdx, contaIdx, anoMes)
    const fatoMap = new Map();
    const anosSet = new Set();
    const ingest = (rows, cenario, skipFaturamentoImpostos = false) => {
        if (!rows)
            return;
        for (const r of rows) {
            const k = resolveConta(r.conta, r.descricao);
            if (k < 0)
                continue;
            const tipoConta = contaList[k][3];
            if (skipFaturamentoImpostos && (tipoConta === "Faturamento" || tipoConta === "Impostos")) {
                continue;
            }
            const c = resolveCc(r.cc_totvs);
            const m = Number(r.ano_mes);
            const v = Number(r.valor);
            if (!Number.isFinite(m) || !Number.isFinite(v) || Math.abs(v) < 0.0001)
                continue;
            if (cenario === 0 && tipoConta === "Medição")
                temMedicao = true;
            const ano = Math.floor(m / 100);
            if (ano >= 2020 && ano <= 2100)
                anosSet.add(ano);
            const key = `${cenario}|${c}|${k}|${m}`;
            const prev = fatoMap.get(key);
            if (prev)
                prev.v += v;
            else
                fatoMap.set(key, { c, k, m, s: cenario, v });
        }
    };
    ingest(razaoRows, 0, false);
    ingest(gerenciaisRows, 0, false);
    // Medições digitadas (aba Medições e Previsões): Real do modo Medição, na conta 0.0.0.0.000001.
    // O CC vem pelo CC Totvs gravado ou, sem ele, pelo CC DR.
    const garantirConta = (conta, desc, grupo, tipo) => {
        if (contaIndex.has(conta))
            return;
        contaIndex.set(conta, contaList.length);
        contaList.push([conta, desc, grupo, tipo, null]);
    };
    garantirConta(digitacao_1.CONTA_MEDICAO, "Medições", digitacao_1.GRUPO_MEDICAO, "Medição");
    const ccDaMedicao = (r) => {
        const cct = r.cc_totvs ? String(r.cc_totvs).trim() : "";
        if (cct && ccIndex.has(cct))
            return cct;
        return r.cc_dr ? String(r.cc_dr).trim() : cct || null;
    };
    ingest((medicoesRows ?? []).map(r => ({ cc_totvs: ccDaMedicao(r), conta: digitacao_1.CONTA_MEDICAO, ano_mes: r.ano_mes, valor: r.valor })), 0, false);
    // Impostos sobre as medições (regra 6.2): alíquota efetiva do CC DR no mês pelo razão
    // (−Impostos ÷ Faturamento); sem ela, a padrão. Vão no cenário 3, negativos.
    if (medicoesRows && medicoesRows.length > 0) {
        const fatImp = new Map();
        for (const r of razaoRows ?? []) {
            const k = contaIndex.get(String(r.conta ?? "").trim());
            const tipo = k === undefined ? null : contaList[k][3];
            if (tipo !== "Faturamento" && tipo !== "Impostos")
                continue;
            const c = resolveCc(r.cc_totvs);
            const ccdr = c >= 0 ? ccList[c][1] ?? ccList[c][0] : String(r.cc_totvs ?? "");
            const chave = `${ccdr}|${Number(r.ano_mes)}`;
            const acc = fatImp.get(chave) ?? { fat: 0, imp: 0 };
            if (tipo === "Faturamento")
                acc.fat += Number(r.valor) || 0;
            else
                acc.imp += Number(r.valor) || 0;
            fatImp.set(chave, acc);
        }
        for (const area of ["Obras", "Rental"]) {
            for (const [imposto, conta] of Object.entries(digitacao_1.CONTAS_IMPOSTO[area])) {
                garantirConta(conta, imposto, "01. IMPOSTOS", "Impostos");
            }
        }
        for (const r of medicoesRows) {
            const cc = ccDaMedicao(r);
            const c = resolveCc(cc);
            const m = Number(r.ano_mes);
            const valor = Number(r.valor);
            if (!Number.isFinite(m) || !Number.isFinite(valor))
                continue;
            const ccdr = (r.cc_dr ? String(r.cc_dr).trim() : "") || (c >= 0 ? ccList[c][1] : null) || cc || "";
            const fi = fatImp.get(`${ccdr}|${m}`);
            const aliquota = fi ? (0, digitacao_1.aliquotaEfetiva)(fi.fat, fi.imp) : null;
            const ccTotvs = c >= 0 ? ccList[c][0] : cc;
            for (const imp of (0, digitacao_1.impostosSobreReceita)(valor, (0, digitacao_1.normalizarArea)(r.area), aliquota, { ccTotvs, anoMes: m, excecao: true })) {
                const k = contaIndex.get(imp.conta);
                const key = `3|${c}|${k}|${m}`;
                const prev = fatoMap.get(key);
                if (prev)
                    prev.v -= imp.valor;
                else
                    fatoMap.set(key, { c, k, m, s: 3, v: -imp.valor });
            }
        }
    }
    ingest(budgetRows, 1, false);
    ingest(forecastRows, 2, false);
    const fatoC = [];
    const fatoK = [];
    const fatoM = [];
    const fatoS = [];
    const fatoV = [];
    for (const item of fatoMap.values()) {
        if (Math.abs(item.v) < 0.0001)
            continue;
        fatoC.push(item.c);
        fatoK.push(item.k);
        fatoM.push(item.m);
        fatoS.push(item.s);
        fatoV.push(Math.round(item.v * 100) / 100);
    }
    const versoes = (versoesRows ?? []).map(v => ({
        tipo: v.tipo,
        ano: Number(v.ano),
        nome: v.nome,
        tipoForecast: v.tipo_forecast ?? null,
        revisao: v.revisao === null || v.revisao === undefined ? null : Number(v.revisao),
    }));
    const anosDisponiveis = Array.from(anosSet).sort((a, b) => b - a);
    return {
        cc: ccList,
        conta: contaList,
        fato: { c: fatoC, k: fatoK, m: fatoM, s: fatoS, v: fatoV },
        meta: {
            versoes,
            fontesCarregadas,
            fontesAusentes,
            temMedicao,
            anosDisponiveis,
            geradoEm: new Date().toISOString(),
            mesesRazao: [...new Set((razaoRows ?? []).map(r => Number(r.ano_mes)))].sort((x, y) => x - y),
            mesesMedicao: [...new Set((medicoesRows ?? []).map(r => Number(r.ano_mes)))].sort((x, y) => x - y),
        },
    };
};
exports.montarPayloadFinanceiro = montarPayloadFinanceiro;
exports.finConsulta = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 60, memory: "512MiB" }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Faça login para acessar o Financeiro.");
    }
    await (0, financeiro_1.assertAcessoFinanceiro)(request.auth.uid);
    return (0, exports.montarPayloadFinanceiro)();
});
// ─── Lançamentos do Real (exportação detalhada da DRE) ───────────────────────
/** Acima disso o arquivo fica pesado demais para o navegador: o usuário deve filtrar mais. */
const MAX_LANCAMENTOS = 150000;
const MAX_HISTORICO = 240;
const intList = (v, min, max) => Array.isArray(v) ? [...new Set(v.map(Number).filter(n => Number.isInteger(n) && n >= min && n <= max))] : [];
/**
 * Lançamentos (razão TOTVS + valores gerenciais) do período, com as mesmas regras do Real
 * de `finConsulta`, já filtrados pelos CCs que passam nos filtros da tela.
 *
 * Entrada: { anos: number[], meses: number[], ccs: string[] (cc_totvs aceitos), semCc: boolean }
 * Saída colunar: linhas = [data, ccTotvs, conta, tipo, documento, fornecedor/cliente, descrição, pedido, valor]
 */
exports.finLancamentos = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 120, memory: "1GiB" }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Faça login para acessar o Financeiro.");
    }
    await (0, financeiro_1.assertAcessoFinanceiro)(request.auth.uid);
    const anos = intList(request.data?.anos, 2000, 2100);
    const meses = intList(request.data?.meses, 1, 12);
    const ccsAceitos = new Set(Array.isArray(request.data?.ccs) ? request.data.ccs.map(c => String(c ?? "").trim()).filter(Boolean) : []);
    const semCc = request.data?.semCc === true;
    /** Só estas contas (clique numa conta da tela); vazio = todas (exportação). */
    const contas = Array.isArray(request.data?.contas)
        ? [...new Set(request.data.contas.map(c => String(c ?? "").trim()).filter(Boolean))].slice(0, 500)
        : [];
    const filtroPeriodo = `
        (COALESCE(ARRAY_LENGTH(@anos), 0) = 0 OR EXTRACT(YEAR FROM data) IN UNNEST(@anos))
        AND (COALESCE(ARRAY_LENGTH(@meses), 0) = 0 OR EXTRACT(MONTH FROM data) IN UNNEST(@meses))
        AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'APURA')
        AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'ZERAMENTO')
        AND COALESCE(TRIM(conta), '') != ''
        AND (COALESCE(ARRAY_LENGTH(@contas), 0) = 0 OR TRIM(conta) IN UNNEST(@contas))`;
    const colunas = `TRIM(conta) AS conta, data, padrao, codigo, empresa_pessoa, descricao, pedido,
        SUBSTR(historico, 1, ${MAX_HISTORICO}) AS historico,
        (COALESCE(debito, 0) - COALESCE(credito, 0)) * -1 AS valor`;
    const params = { anos, meses, contas };
    const types = { anos: ["INT64"], meses: ["INT64"], contas: ["STRING"] };
    const consultar = async (sql, fonte) => {
        try {
            const [rows] = await financeiro_1.bigquery.query({ location: financeiro_1.LOCATION, query: sql, params, types });
            return rows;
        }
        catch (err) {
            if (tabelaNaoExiste(err)) {
                logger.warn("finLancamentos: fonte indisponível", { fonte, err: String(err) });
                return [];
            }
            logger.error("finLancamentos: falha na consulta", { fonte, err: String(err) });
            throw new https_1.HttpsError("internal", `Não foi possível consultar os lançamentos (${fonte}).`);
        }
    };
    const [dimCc, razao, gerenciais] = await Promise.all([
        consultar(`
            SELECT cc_totvs, cc_dr FROM \`${financeiro_1.DATASET_BRONZE}.dim_centro_custo\`
            QUALIFY ROW_NUMBER() OVER (PARTITION BY cc_totvs ORDER BY carregado_em DESC) = 1`, "dim_centro_custo"),
        consultar(`
            SELECT 'razao' AS fonte,
                CASE
                    WHEN filial = '0101' AND TRIM(COALESCE(centro_custo, '')) = '3.0.1.503' THEN '3.0.1.502'
                    ELSE NULLIF(TRIM(COALESCE(centro_custo, '')), '')
                END AS cc,
                ${colunas}
            FROM \`${financeiro_1.DATASET_BRONZE}.razao_totvs\`
            WHERE filial IN ('0101', '0201')
              AND TRIM(COALESCE(centro_custo, '')) NOT IN ('999', '9.9.9')
              AND ${filtroPeriodo}`, "razao_totvs"),
        consultar(`
            SELECT 'gerencial' AS fonte, NULLIF(TRIM(COALESCE(centro_custo, '')), '') AS cc, ${colunas}
            FROM \`${financeiro_1.DATASET_BRONZE}.valores_gerenciais\`
            WHERE ${filtroPeriodo}`, "valores_gerenciais"),
    ]);
    // Mesma resolução de CC de finConsulta: código TOTVS direto ou pelo CC DR.
    const ccTotvs = new Set();
    const porCcDr = new Map();
    for (const r of dimCc) {
        const key = String(r.cc_totvs ?? "").trim();
        if (!key)
            continue;
        ccTotvs.add(key);
        const dr = r.cc_dr ? String(r.cc_dr).trim() : "";
        if (dr && !porCcDr.has(dr))
            porCcDr.set(dr, key);
    }
    const resolver = (raw) => {
        const c = (raw ?? "").trim();
        if (!c)
            return null;
        if (ccTotvs.has(c))
            return c;
        return porCcDr.get(c) ?? null;
    };
    const texto = (v) => (v === null || v === undefined ? "" : String(v).trim());
    const dataIso = (v) => (v && typeof v === "object" ? v.value : texto(v)).slice(0, 10);
    const linhas = [];
    for (const r of [...razao, ...gerenciais]) {
        const cc = resolver(r.cc);
        if (cc ? !ccsAceitos.has(cc) : !semCc)
            continue;
        const valor = Math.round(Number(r.valor) * 100) / 100;
        if (!Number.isFinite(valor) || Math.abs(valor) < 0.005)
            continue;
        if (linhas.length >= MAX_LANCAMENTOS) {
            throw new https_1.HttpsError("resource-exhausted", `Mais de ${MAX_LANCAMENTOS.toLocaleString("pt-BR")} lançamentos no filtro. Filtre por meses ou regional para exportar.`);
        }
        linhas.push([
            dataIso(r.data),
            cc ?? "",
            texto(r.conta),
            texto(r.padrao) || (r.fonte === "gerencial" ? "Valor gerencial" : ""),
            texto(r.codigo),
            texto(r.empresa_pessoa),
            texto(r.descricao) || texto(r.historico),
            texto(r.pedido),
            valor,
        ]);
    }
    linhas.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    logger.info("finLancamentos: consulta atendida", {
        uid: request.auth.uid, anos, meses, ccs: ccsAceitos.size, semCc, contas: contas.length, linhas: linhas.length,
        lidos: { dimCc: dimCc.length, razao: razao.length, gerenciais: gerenciais.length },
    });
    return { linhas };
});
//# sourceMappingURL=financeiroConsulta.js.map