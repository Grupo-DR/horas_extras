"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.finDigitacaoImportar = exports.finPrevisaoSalvar = exports.finMedicoesSalvar = exports.finDigitacaoListar = exports.TABELA_PREVISOES = exports.TABELA_MEDICOES = void 0;
/**
 * Lakehouse financeiro — digitação de medições de obra e previsões semanais (aba "Medições e
 * Previsões" do módulo Financeiro). Decisão de 25/11/2026: esses dados são digitados no portal.
 *
 * Tabelas em fin_bronze (criadas no primeiro uso):
 *   - medicoes_obra: CC DR × mês → medição (lida por finConsulta como Real do modo Medição;
 *     os impostos sobre as medições são calculados lá, regra 6.2).
 *   - previsoes_semanais: CC DR × mês × etapa (semana) × grupo → valor (receita +, custos −).
 *
 * Gravação por DML (apaga as chaves enviadas e insere as preenchidas). A carga do histórico da
 * planilha "Tabelas Medições.xlsm" substitui os meses presentes no arquivo (só super admin).
 *
 * Regras e leitura da planilha: src/modules/financeiro/lib/digitacao.ts (copiado para shared/).
 */
const https_1 = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const financeiro_1 = require("./financeiro");
const financeiroPlanilhas_1 = require("./financeiroPlanilhas");
const digitacao_1 = require("./shared/financeiro/digitacao");
exports.TABELA_MEDICOES = "medicoes_obra";
exports.TABELA_PREVISOES = "previsoes_semanais";
const MAX_LINHAS_SALVAR = 3000;
const MAX_LINHAS_IMPORTAR = 60000;
const SCHEMA_MEDICOES = [
    { name: "ano", type: "INT64", mode: "REQUIRED" },
    { name: "mes", type: "INT64", mode: "REQUIRED" },
    { name: "cc_dr", type: "STRING", mode: "REQUIRED" },
    { name: "cc_totvs", type: "STRING" },
    { name: "area", type: "STRING", description: "Obras ou Rental (define as alíquotas e contas dos impostos)" },
    { name: "conta", type: "STRING", description: "0.0.0.0.000001 (Medições)" },
    { name: "medicao", type: "NUMERIC" },
    { name: "origem", type: "STRING", description: "digitado ou planilha" },
    { name: "atualizado_em", type: "TIMESTAMP" },
    { name: "atualizado_por", type: "STRING" },
];
const SCHEMA_PREVISOES = [
    { name: "ano", type: "INT64", mode: "REQUIRED" },
    { name: "mes", type: "INT64", mode: "REQUIRED" },
    { name: "etapa", type: "INT64", mode: "REQUIRED", description: "Semana do mês (1 a 4)" },
    { name: "ref_etapa", type: "DATE", description: "Segunda-feira da etapa" },
    { name: "cc_dr", type: "STRING", mode: "REQUIRED" },
    { name: "cc_totvs", type: "STRING" },
    { name: "area", type: "STRING" },
    { name: "grupo", type: "STRING", mode: "REQUIRED", description: "Código do grupo (00, 02...11)" },
    { name: "grupo_nome", type: "STRING" },
    { name: "conta", type: "STRING", description: "Conta representativa do grupo" },
    { name: "valor", type: "NUMERIC", description: "Receita positiva, custos negativos" },
    { name: "origem", type: "STRING" },
    { name: "atualizado_em", type: "TIMESTAMP" },
    { name: "atualizado_por", type: "STRING" },
];
const garantirMedicoes = () => (0, financeiro_1.garantirTabela)(exports.TABELA_MEDICOES, SCHEMA_MEDICOES, {
    clustering: { fields: ["ano", "cc_dr"] },
    description: "Medições de obra por CC DR e mês (digitadas no portal ou carregadas da planilha).",
});
const garantirPrevisoes = () => (0, financeiro_1.garantirTabela)(exports.TABELA_PREVISOES, SCHEMA_PREVISOES, {
    clustering: { fields: ["ano", "mes", "cc_dr"] },
    description: "Previsões semanais dos engenheiros por CC DR, mês, etapa e grupo contábil.",
});
// ─── Validação ───────────────────────────────────────────────────────────────
const inteiro = (v, min, max, campo) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max)
        throw new https_1.HttpsError("invalid-argument", `${campo} inválido.`);
    return n;
};
const textoCurto = (v, campo, obrigatorio = true) => {
    const s = String(v ?? "").trim();
    if (!s) {
        if (obrigatorio)
            throw new https_1.HttpsError("invalid-argument", `${campo} não informado.`);
        return null;
    }
    if (s.length > 30)
        throw new https_1.HttpsError("invalid-argument", `${campo} inválido.`);
    return s;
};
const area = (v) => (v === "Rental" ? "Rental" : "Obras");
/** null apaga o valor; número precisa ser finito e de tamanho razoável. */
const valorOuNulo = (v) => {
    if (v === null || v === undefined || v === "")
        return null;
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) >= 1e12)
        throw new https_1.HttpsError("invalid-argument", "Valor inválido.");
    return Math.round(n * 100) / 100;
};
const lista = (v, max) => {
    if (!Array.isArray(v) || v.length === 0)
        throw new https_1.HttpsError("invalid-argument", "Nada para salvar.");
    if (v.length > max)
        throw new https_1.HttpsError("invalid-argument", `Envie no máximo ${max} linhas por vez.`);
    return v;
};
const campo = (o, k) => (o && typeof o === "object" ? o[k] : undefined);
const executar = async (query, params, types) => {
    const [job] = await financeiro_1.bigquery.createQueryJob({ location: financeiro_1.LOCATION, query, params, types: types });
    await job.getQueryResults();
};
const tabela = (nome) => `\`${financeiro_1.DATASET_BRONZE}.${nome}\``;
const tabelaNaoExiste = (err) => /not found/i.test(String(err?.message ?? err));
const consultar = async (query, params) => {
    try {
        const [rows] = await financeiro_1.bigquery.query({ location: financeiro_1.LOCATION, query, params });
        return rows;
    }
    catch (err) {
        if (tabelaNaoExiste(err))
            return [];
        throw err;
    }
};
// ─── Leitura ─────────────────────────────────────────────────────────────────
/**
 * Medições do ano, previsões do mês (todos os CCs) e faturamento/impostos do razão por CC DR e
 * mês do ano (para a alíquota efetiva dos impostos previstos).
 * Entrada: { ano, mes }.
 */
exports.finDigitacaoListar = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 60, memory: "512MiB" }, async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError("unauthenticated", "Faça login para acessar o Financeiro.");
    await (0, financeiro_1.assertAcessoFinanceiro)(request.auth.uid);
    const ano = inteiro(request.data?.ano, 2020, 2100, "Ano");
    const mes = inteiro(request.data?.mes, 1, 12, "Mês");
    try {
        const [medicoes, previsoes, razao] = await Promise.all([
            consultar(`
                SELECT mes, cc_dr, cc_totvs, area, CAST(medicao AS FLOAT64) AS valor, origem,
                       FORMAT_TIMESTAMP('%FT%TZ', atualizado_em) AS em, atualizado_por AS por
                FROM ${tabela(exports.TABELA_MEDICOES)} WHERE ano = @ano
            `, { ano }),
            consultar(`
                SELECT etapa, cc_dr, cc_totvs, area, grupo, CAST(valor AS FLOAT64) AS valor, origem,
                       FORMAT_TIMESTAMP('%FT%TZ', atualizado_em) AS em, atualizado_por AS por
                FROM ${tabela(exports.TABELA_PREVISOES)} WHERE ano = @ano AND mes = @mes
            `, { ano, mes }),
            consultar(`
                WITH dconta AS (
                    SELECT TRIM(conta) AS conta, tipo_conta FROM ${tabela("dim_conta")}
                    QUALIFY ROW_NUMBER() OVER (PARTITION BY conta ORDER BY carregado_em DESC) = 1
                ),
                dcc AS (
                    SELECT TRIM(cc_totvs) AS cc_totvs, TRIM(cc_dr) AS cc_dr FROM ${tabela("dim_centro_custo")}
                    QUALIFY ROW_NUMBER() OVER (PARTITION BY cc_totvs ORDER BY carregado_em DESC) = 1
                ),
                r AS (
                    SELECT
                        CASE WHEN filial = '0101' AND TRIM(COALESCE(centro_custo, '')) = '3.0.1.503' THEN '3.0.1.502'
                             ELSE TRIM(COALESCE(centro_custo, '')) END AS cc_totvs,
                        TRIM(conta) AS conta,
                        EXTRACT(MONTH FROM data) AS mes,
                        (COALESCE(debito, 0) - COALESCE(credito, 0)) * -1 AS valor
                    FROM ${tabela("razao_totvs")}
                    WHERE filial IN ('0101', '0201') AND EXTRACT(YEAR FROM data) = @ano
                      AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'APURA')
                      AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'ZERAMENTO')
                )
                SELECT COALESCE(dcc.cc_dr, r.cc_totvs) AS cc_dr, r.mes,
                       CAST(SUM(IF(dconta.tipo_conta = 'Faturamento', r.valor, 0)) AS FLOAT64) AS fat,
                       CAST(SUM(IF(dconta.tipo_conta = 'Impostos', r.valor, 0)) AS FLOAT64) AS imp
                FROM r
                JOIN dconta ON dconta.conta = r.conta
                LEFT JOIN dcc ON dcc.cc_totvs = r.cc_totvs
                WHERE dconta.tipo_conta IN ('Faturamento', 'Impostos')
                GROUP BY 1, 2
            `, { ano }),
        ]);
        const s = (v) => (v === null || v === undefined ? null : String(v));
        return {
            ano,
            mes,
            /** [mes, ccDr, ccTotvs, area, valor, origem, atualizadoEm, atualizadoPor] */
            medicoes: medicoes.map(r => [Number(r.mes), s(r.cc_dr), s(r.cc_totvs), s(r.area), Number(r.valor), s(r.origem), s(r.em), s(r.por)]),
            /** [etapa, ccDr, ccTotvs, area, grupo, valor, origem, atualizadoEm, atualizadoPor] */
            previsoes: previsoes.map(r => [Number(r.etapa), s(r.cc_dr), s(r.cc_totvs), s(r.area), s(r.grupo), Number(r.valor), s(r.origem), s(r.em), s(r.por)]),
            /** [ccDr, mes, faturamento, impostos] do razão (impostos negativos). */
            razao: razao.map(r => [s(r.cc_dr), Number(r.mes), Number(r.fat), Number(r.imp)]),
        };
    }
    catch (err) {
        logger.error("finDigitacaoListar: falha", { ano, mes, err: String(err) });
        throw new https_1.HttpsError("internal", "Não foi possível ler as medições e previsões.");
    }
});
// ─── Gravação ────────────────────────────────────────────────────────────────
/**
 * Salva medições de um ano. Entrada: { ano, linhas: [{ mes, ccDr, ccTotvs, area, valor|null }] }.
 * Valor nulo apaga a medição daquele CC no mês.
 */
exports.finMedicoesSalvar = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 120 }, async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError("unauthenticated", "Faça login para acessar o Financeiro.");
    const { email } = await (0, financeiro_1.assertAcessoFinanceiro)(request.auth.uid);
    const ano = inteiro(request.data?.ano, 2020, 2100, "Ano");
    const vistos = new Set();
    const linhas = lista(request.data?.linhas, MAX_LINHAS_SALVAR).map(l => {
        const mes = inteiro(campo(l, "mes"), 1, 12, "Mês");
        const ccDr = textoCurto(campo(l, "ccDr"), "CC DR");
        const chave = `${mes}|${ccDr}`;
        if (vistos.has(chave))
            throw new https_1.HttpsError("invalid-argument", `CC ${ccDr} repetido no mês ${mes}.`);
        vistos.add(chave);
        return {
            mes,
            cc_dr: ccDr,
            cc_totvs: textoCurto(campo(l, "ccTotvs"), "CC Totvs", false),
            area: area(campo(l, "area")),
            valor: valorOuNulo(campo(l, "valor")),
        };
    });
    await garantirMedicoes();
    try {
        await executar(`
            BEGIN TRANSACTION;
            DELETE FROM ${tabela(exports.TABELA_MEDICOES)} t
            WHERE t.ano = @ano AND EXISTS (SELECT 1 FROM UNNEST(@linhas) l WHERE l.mes = t.mes AND l.cc_dr = t.cc_dr);
            INSERT INTO ${tabela(exports.TABELA_MEDICOES)} (ano, mes, cc_dr, cc_totvs, area, conta, medicao, origem, atualizado_em, atualizado_por)
            SELECT @ano, l.mes, l.cc_dr, l.cc_totvs, l.area, @conta, CAST(ROUND(l.valor, 2) AS NUMERIC), 'digitado', CURRENT_TIMESTAMP(), @por
            FROM UNNEST(@linhas) l WHERE l.valor IS NOT NULL;
            COMMIT TRANSACTION;
        `, { ano, linhas, conta: digitacao_1.CONTA_MEDICAO, por: email }, {
            ano: "INT64", conta: "STRING", por: "STRING",
            linhas: [{ mes: "INT64", cc_dr: "STRING", cc_totvs: "STRING", area: "STRING", valor: "FLOAT64" }],
        });
    }
    catch (err) {
        logger.error("finMedicoesSalvar: falha", { ano, n: linhas.length, err: String(err) });
        throw new https_1.HttpsError("internal", "Não foi possível salvar as medições. Tente de novo.");
    }
    logger.info("finMedicoesSalvar", { ano, linhas: linhas.length, por: email });
    return { salvas: linhas.filter(l => l.valor !== null).length, apagadas: linhas.filter(l => l.valor === null).length };
});
/**
 * Salva previsões semanais de um mês. Entrada:
 * { ano, mes, linhas: [{ etapa, ccDr, ccTotvs, area, grupo, valor|null }] } (valor já com sinal:
 * receita +, custos −). Valor nulo apaga a célula.
 */
exports.finPrevisaoSalvar = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 120 }, async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError("unauthenticated", "Faça login para acessar o Financeiro.");
    const { email } = await (0, financeiro_1.assertAcessoFinanceiro)(request.auth.uid);
    const ano = inteiro(request.data?.ano, 2020, 2100, "Ano");
    const mes = inteiro(request.data?.mes, 1, 12, "Mês");
    const refs = (0, digitacao_1.etapasDoMes)(ano, mes);
    const vistos = new Set();
    const linhas = lista(request.data?.linhas, MAX_LINHAS_SALVAR).map(l => {
        const etapa = inteiro(campo(l, "etapa"), 1, digitacao_1.ETAPAS_POR_MES, "Etapa");
        const ccDr = textoCurto(campo(l, "ccDr"), "CC DR");
        const grupo = (0, digitacao_1.grupoPorCodigo)(String(campo(l, "grupo") ?? ""));
        if (!grupo)
            throw new https_1.HttpsError("invalid-argument", "Grupo inválido (impostos e lacunas não são digitados).");
        const chave = `${etapa}|${ccDr}|${grupo.codigo}`;
        if (vistos.has(chave))
            throw new https_1.HttpsError("invalid-argument", "Célula repetida no envio.");
        vistos.add(chave);
        return {
            etapa,
            ref_etapa: refs[etapa - 1].ref,
            cc_dr: ccDr,
            cc_totvs: textoCurto(campo(l, "ccTotvs"), "CC Totvs", false),
            area: area(campo(l, "area")),
            grupo: grupo.codigo,
            grupo_nome: grupo.nome,
            conta: grupo.conta,
            valor: valorOuNulo(campo(l, "valor")),
        };
    });
    await garantirPrevisoes();
    try {
        await executar(`
            BEGIN TRANSACTION;
            DELETE FROM ${tabela(exports.TABELA_PREVISOES)} t
            WHERE t.ano = @ano AND t.mes = @mes
              AND EXISTS (SELECT 1 FROM UNNEST(@linhas) l WHERE l.etapa = t.etapa AND l.cc_dr = t.cc_dr AND l.grupo = t.grupo);
            INSERT INTO ${tabela(exports.TABELA_PREVISOES)}
                (ano, mes, etapa, ref_etapa, cc_dr, cc_totvs, area, grupo, grupo_nome, conta, valor, origem, atualizado_em, atualizado_por)
            SELECT @ano, @mes, l.etapa, CAST(l.ref_etapa AS DATE), l.cc_dr, l.cc_totvs, l.area, l.grupo, l.grupo_nome, l.conta,
                   CAST(ROUND(l.valor, 2) AS NUMERIC), 'digitado', CURRENT_TIMESTAMP(), @por
            FROM UNNEST(@linhas) l WHERE l.valor IS NOT NULL;
            COMMIT TRANSACTION;
        `, { ano, mes, linhas, por: email }, {
            ano: "INT64", mes: "INT64", por: "STRING",
            linhas: [{
                    etapa: "INT64", ref_etapa: "STRING", cc_dr: "STRING", cc_totvs: "STRING", area: "STRING",
                    grupo: "STRING", grupo_nome: "STRING", conta: "STRING", valor: "FLOAT64",
                }],
        });
    }
    catch (err) {
        logger.error("finPrevisaoSalvar: falha", { ano, mes, n: linhas.length, err: String(err) });
        throw new https_1.HttpsError("internal", "Não foi possível salvar a previsão. Tente de novo.");
    }
    logger.info("finPrevisaoSalvar", { ano, mes, linhas: linhas.length, por: email });
    return { salvas: linhas.filter(l => l.valor !== null).length, apagadas: linhas.filter(l => l.valor === null).length };
});
// ─── Carga do histórico (Tabelas Medições.xlsm) ─────────────────────────────
/**
 * Carrega o histórico lido no navegador (lerTabelasMedicoes). Substitui, em cada tabela, os meses
 * presentes no envio. Só super admin. Entrada: { medicoes: LinhaMedicao[], previsoes: LinhaPrevisao[] }.
 */
exports.finDigitacaoImportar = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 300, memory: "1GiB" }, async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError("unauthenticated", "Faça login para acessar o Financeiro.");
    const { email, isSuperAdmin } = await (0, financeiro_1.assertAcessoFinanceiro)(request.auth.uid);
    if (!isSuperAdmin)
        throw new https_1.HttpsError("permission-denied", "Só o administrador carrega o histórico da planilha.");
    const brutoMed = Array.isArray(request.data?.medicoes) ? request.data.medicoes : [];
    const brutoPrev = Array.isArray(request.data?.previsoes) ? request.data.previsoes : [];
    if (brutoMed.length + brutoPrev.length === 0)
        throw new https_1.HttpsError("invalid-argument", "Nada para carregar.");
    if (brutoMed.length + brutoPrev.length > MAX_LINHAS_IMPORTAR)
        throw new https_1.HttpsError("invalid-argument", "Arquivo grande demais.");
    const em = new Date().toISOString();
    const cargaId = `digitacao_${Date.now()}`;
    const vistosMed = new Set();
    const medicoes = brutoMed.map(l => {
        const ano = inteiro(campo(l, "ano"), 2020, 2100, "Ano");
        const mes = inteiro(campo(l, "mes"), 1, 12, "Mês");
        const ccDr = textoCurto(campo(l, "ccDr"), "CC DR");
        const chave = `${ano}|${mes}|${ccDr}`;
        if (vistosMed.has(chave))
            throw new https_1.HttpsError("invalid-argument", `Medição repetida: ${ccDr} ${mes}/${ano}.`);
        vistosMed.add(chave);
        const valor = valorOuNulo(campo(l, "valor"));
        return {
            ano, mes, cc_dr: ccDr,
            cc_totvs: textoCurto(campo(l, "ccTotvs"), "CC Totvs", false),
            area: area(campo(l, "area")),
            conta: digitacao_1.CONTA_MEDICAO,
            medicao: valor === null ? null : valor.toFixed(2),
            origem: "planilha", atualizado_em: em, atualizado_por: email,
        };
    }).filter(l => l.medicao !== null);
    const vistosPrev = new Set();
    const previsoes = brutoPrev.map(l => {
        const ano = inteiro(campo(l, "ano"), 2020, 2100, "Ano");
        const mes = inteiro(campo(l, "mes"), 1, 12, "Mês");
        const etapa = inteiro(campo(l, "etapa"), 1, digitacao_1.ETAPAS_POR_MES, "Etapa");
        const ccDr = textoCurto(campo(l, "ccDr"), "CC DR");
        const grupo = (0, digitacao_1.grupoPorCodigo)(String(campo(l, "grupo") ?? ""));
        if (!grupo)
            throw new https_1.HttpsError("invalid-argument", "Grupo inválido na previsão.");
        const chave = `${ano}|${mes}|${etapa}|${ccDr}|${grupo.codigo}`;
        if (vistosPrev.has(chave))
            throw new https_1.HttpsError("invalid-argument", `Previsão repetida: ${ccDr} ${mes}/${ano} etapa ${etapa}.`);
        vistosPrev.add(chave);
        const valor = valorOuNulo(campo(l, "valor"));
        return {
            ano, mes, etapa, ref_etapa: (0, digitacao_1.etapasDoMes)(ano, mes)[etapa - 1].ref,
            cc_dr: ccDr,
            cc_totvs: textoCurto(campo(l, "ccTotvs"), "CC Totvs", false),
            area: area(campo(l, "area")),
            grupo: grupo.codigo, grupo_nome: grupo.nome, conta: grupo.conta,
            valor: valor === null ? null : valor.toFixed(2),
            origem: "planilha", atualizado_em: em, atualizado_por: email,
        };
    }).filter(l => l.valor !== null);
    const mesmoMes = (temp) => `EXISTS (SELECT 1 FROM ${temp} s WHERE s.ano = t.ano AND s.mes = t.mes)`;
    try {
        if (medicoes.length > 0) {
            await (0, financeiroPlanilhas_1.carregarNaBronze)({
                tabela: exports.TABELA_MEDICOES, schema: SCHEMA_MEDICOES, linhas: medicoes, cargaId: `${cargaId}_med`,
                criar: { clustering: { fields: ["ano", "cc_dr"] }, description: "Medições de obra por CC DR e mês." },
                substituir: mesmoMes,
            });
        }
        if (previsoes.length > 0) {
            await (0, financeiroPlanilhas_1.carregarNaBronze)({
                tabela: exports.TABELA_PREVISOES, schema: SCHEMA_PREVISOES, linhas: previsoes, cargaId: `${cargaId}_prev`,
                criar: { clustering: { fields: ["ano", "mes", "cc_dr"] }, description: "Previsões semanais por CC DR, mês, etapa e grupo." },
                substituir: mesmoMes,
            });
        }
    }
    catch (err) {
        logger.error("finDigitacaoImportar: falha", { err: String(err) });
        throw new https_1.HttpsError("internal", "Não foi possível carregar o histórico.");
    }
    const meses = (rows) => new Set(rows.map(r => `${r.ano}-${r.mes}`)).size;
    logger.info("finDigitacaoImportar", { medicoes: medicoes.length, previsoes: previsoes.length, por: email });
    return { medicoes: medicoes.length, previsoes: previsoes.length, mesesMedicoes: meses(medicoes), mesesPrevisoes: meses(previsoes) };
});
//# sourceMappingURL=financeiroDigitacao.js.map