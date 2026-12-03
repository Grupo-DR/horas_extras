"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.obrasReceitaPlano = void 0;
/**
 * Obras (RDO Online): receita bruta mensal do Budget e do Forecast vigentes, por obra (CC DR),
 * lida do lakehouse financeiro (fin_bronze.budget / fin_bronze.forecast + plano_versoes).
 * Só leitura. Quem tem o RDO Online (ou é super admin) pode consultar.
 */
const https_1 = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const financeiro_1 = require("./financeiro");
const MAX_CCS = 200;
/** Grupo da receita bruta no plano de contas do Budget/Forecast ("00. RECEITA BRUTA"). */
const PREFIXO_RECEITA = "00.";
const TIPOS = ["budget", "forecast"];
const assertAcessoObras = async (uid) => {
    const snap = await admin.firestore().collection("user_profiles").doc(uid).get();
    const p = snap.data();
    const rdo = p?.modules?.construction_rdo;
    if (p?.isSuperAdmin === true || rdo?.enabled === true)
        return;
    throw new https_1.HttpsError("permission-denied", "Sem acesso ao RDO Online.");
};
const tabelaNaoExiste = (err) => /not found/i.test(String(err?.message ?? err));
exports.obrasReceitaPlano = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 60 }, async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError("unauthenticated", "Faça login.");
    await assertAcessoObras(request.auth.uid);
    const ccs = Array.isArray(request.data?.ccs)
        ? [...new Set(request.data.ccs.map(c => String(c ?? "").trim()).filter(Boolean))]
        : [];
    if (ccs.length === 0)
        return { linhas: [], versoes: [], semDados: [] };
    if (ccs.length > MAX_CCS)
        throw new https_1.HttpsError("invalid-argument", `No máximo ${MAX_CCS} obras por consulta.`);
    const linhas = [];
    const semDados = [];
    for (const tipo of TIPOS) {
        try {
            const [rows] = await financeiro_1.bigquery.query({
                location: financeiro_1.LOCATION,
                query: `
                    SELECT p.cc_dr AS cc, p.competencia, SUM(p.valor) AS valor
                    FROM \`${financeiro_1.DATASET_BRONZE}.${tipo}\` p
                    JOIN \`${financeiro_1.DATASET_BRONZE}.plano_versoes\` v ON v.versao_id = p.versao_id
                    WHERE v.vigente AND v.tipo = @tipo
                      AND STARTS_WITH(p.grupo, @receita)
                      AND p.cc_dr IN UNNEST(@ccs)
                    GROUP BY cc, competencia`,
                params: { tipo, receita: PREFIXO_RECEITA, ccs },
            });
            rows.forEach((r) => linhas.push({ tipo, cc: r.cc, competencia: r.competencia, valor: Number(r.valor) || 0 }));
        }
        catch (err) {
            // Tabela ainda não criada = nenhuma carga desse tipo feita.
            if (tabelaNaoExiste(err)) {
                semDados.push(tipo);
                continue;
            }
            logger.error("obrasReceitaPlano: falha na consulta", { tipo, err: String(err) });
            throw new https_1.HttpsError("internal", "Não foi possível consultar o Budget/Forecast.");
        }
    }
    let versoes = [];
    try {
        const [rows] = await financeiro_1.bigquery.query({
            location: financeiro_1.LOCATION,
            query: `
                SELECT tipo, ano, nome, tipo_forecast, revisao
                FROM \`${financeiro_1.DATASET_BRONZE}.plano_versoes\`
                WHERE vigente
                ORDER BY ano, tipo`,
        });
        versoes = rows.map((r) => ({
            tipo: r.tipo,
            ano: Number(r.ano),
            nome: r.nome,
            tipoForecast: r.tipo_forecast ?? null,
            revisao: r.revisao === null || r.revisao === undefined ? null : Number(r.revisao),
        }));
    }
    catch (err) {
        if (!tabelaNaoExiste(err))
            logger.warn("obrasReceitaPlano: versões indisponíveis", { err: String(err) });
    }
    return { linhas, versoes, semDados };
});
//# sourceMappingURL=obrasFinanceiro.js.map