/**
 * Assistente IA do Financeiro: chat que responde perguntas sobre o resultado consultando o lakehouse.
 *
 * Desenho (decisão de 17/12/2026):
 *  - A IA (Gemini, mesma chave do aiGateway) não escreve SQL. Ela escolhe ferramentas e parâmetros;
 *    o servidor executa e devolve os números. As ferramentas de resultado usam o mesmo motor das telas
 *    (shared/financeiro/assistenteFerramentas.ts); as de fornecedores e lançamentos consultam o razão
 *    com SQL fixo e parametrizado (só leitura, com limite de linhas).
 *  - Acesso: o mesmo do Financeiro (piloto: super admin e Leandro).
 *  - Conversas guardadas em Firestore (fin_assistente_conversas), lidas só por estas funções.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import { assertAcessoFinanceiro, bigquery, DATASET_BRONZE, LOCATION } from "./financeiro";
import { montarPayloadFinanceiro } from "./financeiroConsulta";
import { GEMINI_API_KEY, GEMINI_MODEL } from "./aiGateway";
import {
    ArgsFiltro,
    buscarCentrosCusto,
    buscarContas,
    ccsParaLancamentos,
    contextoDados,
    descricoesContas,
    desviosPorConta,
    mesesSemRazao,
    rankingCentrosCusto,
    resultadoDre,
    rotuloMeses,
} from "./shared/financeiro/assistenteFerramentas";
import type { FinConsultaPayload } from "./shared/financeiro/gerencialEngine";
import { coletarNumeros, validarGraficos } from "./shared/financeiro/assistenteGrafico";

const COLECAO = "fin_assistente_conversas";
const MAX_RODADAS = 8;
const MAX_PERGUNTA = 2000;
const MAX_HISTORICO = 12;
const MAX_MENSAGENS = 80;
const LIMITE_DIARIO = 150;
const PAYLOAD_TTL_MS = 3 * 60 * 1000;
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// ─── Base em memória (a mesma da tela; relida a cada 10 min por instância) ──

let cachePayload: { em: number; payload: FinConsultaPayload } | null = null;
const obterPayload = async (): Promise<FinConsultaPayload> => {
    if (cachePayload && Date.now() - cachePayload.em < PAYLOAD_TTL_MS) return cachePayload.payload;
    const payload = (await montarPayloadFinanceiro()) as unknown as FinConsultaPayload;
    cachePayload = { em: Date.now(), payload };
    return payload;
};

// ─── Ferramentas com SQL (razão + valores gerenciais) ───────────────────────

interface ArgsLancamentos extends ArgsFiltro {
    contas?: string[];
    natureza_contas?: "gastos" | "receitas" | "todas";
    fornecedor?: string;
    limite?: number;
}

const textoLista = (v: unknown, max: number): string[] =>
    Array.isArray(v) ? [...new Set(v.map(x => String(x ?? "").trim()).filter(Boolean))].slice(0, max) : [];

const sqlBase = (filtroPeriodo: string, comGerenciais: boolean) => `
    WITH base AS (
        SELECT
            CASE WHEN filial = '0101' AND TRIM(COALESCE(centro_custo, '')) = '3.0.1.503' THEN '3.0.1.502'
                 ELSE NULLIF(TRIM(COALESCE(centro_custo, '')), '') END AS cc,
            TRIM(conta) AS conta, data,
            NULLIF(UPPER(TRIM(COALESCE(empresa_pessoa, ''))), '') AS fornecedor,
            NULLIF(TRIM(COALESCE(codigo, '')), '') AS documento,
            COALESCE(NULLIF(TRIM(COALESCE(descricao, '')), ''), SUBSTR(historico, 1, 160)) AS descricao,
            (COALESCE(debito, 0) - COALESCE(credito, 0)) * -1 AS valor
        FROM \`${DATASET_BRONZE}.razao_totvs\`
        WHERE filial IN ('0101', '0201') AND TRIM(COALESCE(centro_custo, '')) NOT IN ('999', '9.9.9') AND ${filtroPeriodo}
        ${comGerenciais ? `UNION ALL
        SELECT
            NULLIF(TRIM(COALESCE(centro_custo, '')), '') AS cc,
            TRIM(conta), data,
            NULLIF(UPPER(TRIM(COALESCE(empresa_pessoa, ''))), ''),
            NULLIF(TRIM(COALESCE(codigo, '')), ''),
            COALESCE(NULLIF(TRIM(COALESCE(descricao, '')), ''), SUBSTR(historico, 1, 160)),
            (COALESCE(debito, 0) - COALESCE(credito, 0)) * -1
        FROM \`${DATASET_BRONZE}.valores_gerenciais\`
        WHERE ${filtroPeriodo}` : ""}
    ),
    filtrado AS (
        SELECT * FROM base
        WHERE (@todos_ccs OR cc IN UNNEST(@ccs))
          AND (COALESCE(ARRAY_LENGTH(@contas), 0) = 0 OR conta IN UNNEST(@contas))
          AND (@natureza = 'todas'
               OR (@natureza = 'gastos' AND (STARTS_WITH(conta, '4') OR STARTS_WITH(conta, '5')))
               OR (@natureza = 'receitas' AND (STARTS_WITH(conta, '3.1') OR STARTS_WITH(conta, '3.2'))))
          AND (@fornecedor = '' OR CONTAINS_SUBSTR(COALESCE(fornecedor, ''), @fornecedor))
    )`;

const FILTRO_PERIODO = `
    EXTRACT(YEAR FROM data) IN UNNEST(@anos)
    AND (COALESCE(ARRAY_LENGTH(@meses), 0) = 0 OR EXTRACT(MONTH FROM data) IN UNNEST(@meses))
    AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'APURA')
    AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'ZERAMENTO')
    AND COALESCE(TRIM(conta), '') != ''`;

const fmtAm = (am: number) => `${String(am % 100).padStart(2, "0")}/${Math.floor(am / 100)}`;

const paramsLancamentos = (payload: FinConsultaPayload, args: ArgsLancamentos) => {
    const { ccs, restrito, naoEncontrados, filtros, acumulado, anos } = ccsParaLancamentos(payload, args);
    const natureza = args.natureza_contas === "receitas" || args.natureza_contas === "todas" ? args.natureza_contas : "gastos";
    const semRazao = anos.flatMap(a => mesesSemRazao(payload, a, filtros.meses) ?? []);
    return {
        params: {
            anos,
            meses: filtros.meses,
            ccs,
            todos_ccs: !restrito,
            contas: textoLista(args.contas, 200),
            natureza,
            fornecedor: String(args.fornecedor ?? "").trim().toUpperCase().slice(0, 80),
        },
        filtro: {
            ...(semRazao.length
                ? { alerta_cobertura: `Meses sem o razão Totvs carregado no filtro (${semRazao.map(fmtAm).join(", ")}): os totais desses meses trazem só valores gerenciais avulsos e estão incompletos.` }
                : {}),
            ...(anos.length > 1 ? { anos } : { ano: anos[0] }),
            meses: rotuloMeses(filtros, acumulado),
            centros_custo: filtros.ccdr?.length ? filtros.ccdr : "todos",
            regional: filtros.regional.length ? filtros.regional : "todas",
            contas: args.contas?.length ? args.contas : natureza,
            ...(args.fornecedor ? { fornecedor_contem: args.fornecedor } : {}),
            ...(naoEncontrados.length ? { centros_custo_nao_encontrados: naoEncontrados } : {}),
        },
    };
};

const TIPOS_SQL = { todos_ccs: "BOOL", anos: ["INT64"], meses: ["INT64"], ccs: ["STRING"], contas: ["STRING"], natureza: "STRING", fornecedor: "STRING", limite: "INT64" };

let temGerenciais: boolean | null = null;
const gerenciaisCarregados = async () => {
    if (temGerenciais === null) {
        [temGerenciais] = await bigquery.dataset(DATASET_BRONZE).table("valores_gerenciais").exists();
    }
    return temGerenciais;
};

const consultarSql = async (query: string, params: Record<string, unknown>) => {
    const [rows] = await bigquery.query({ location: LOCATION, query, params, types: TIPOS_SQL as never, maximumBytesBilled: String(20 * 1024 ** 3) });
    return rows as Record<string, unknown>[];
};

const num = (v: unknown) => Math.round(Number(v) * 100) / 100;

const fornecedores = async (payload: FinConsultaPayload, args: ArgsLancamentos) => {
    const { params, filtro } = paramsLancamentos(payload, args);
    const limite = Math.min(Math.max(Number(args.limite) || 10, 1), 50);
    // Por fornecedor: total e as 3 contas de maior valor (com o valor de cada uma). Lançamentos sem
    // fornecedor identificado ficam fora do ranking e voltam numa linha à parte.
    const rows = await consultarSql(`${sqlBase(FILTRO_PERIODO, await gerenciaisCarregados())},
    por_conta AS (
        SELECT fornecedor, conta, SUM(valor) AS valor, COUNT(*) AS n FROM filtrado GROUP BY 1, 2
    ),
    por_fornecedor AS (
        SELECT fornecedor, SUM(valor) AS total, SUM(n) AS lancamentos, COUNT(*) AS qtd_contas,
               ARRAY_AGG(STRUCT(conta, valor, n) ORDER BY ABS(valor) DESC LIMIT 3) AS contas
        FROM por_conta GROUP BY 1
    )
    SELECT *, SUM(total) OVER () AS total_filtro, SUM(lancamentos) OVER () AS lancamentos_filtro
    FROM por_fornecedor
    WHERE TRUE
    QUALIFY fornecedor IS NULL
         OR ROW_NUMBER() OVER (PARTITION BY fornecedor IS NULL ORDER BY ABS(total) DESC) <= @limite
    ORDER BY ABS(total) DESC`, { ...params, limite });
    const desc = descricoesContas(payload);
    const contas = (r: Record<string, unknown>) =>
        ((r.contas as { conta: string; valor: number; n: number }[]) ?? []).map(c => ({
            conta: c.conta, descricao: desc.get(c.conta) ?? null, valor: num(c.valor), lancamentos: Number(c.n),
        }));
    const sem = rows.find(r => r.fornecedor === null);
    const totalFiltro = rows[0] ? Number(rows[0].total_filtro) : 0;
    const listados = rows.filter(r => r.fornecedor !== null);
    const totalListados = listados.reduce((a, r) => a + Number(r.total), 0);
    const part = (v: number, base: number) => (base ? Math.round((v / base) * 1000) / 10 : null);
    return {
        filtro,
        convencao: "Gastos negativos, receitas positivas. O fornecedor vem do histórico do lançamento no razão. " +
            "principais_contas = as até 3 contas de maior valor daquele fornecedor, com a descrição do plano de contas.",
        total_do_filtro: rows[0] ? num(rows[0].total_filtro) : 0,
        lancamentos_do_filtro: rows[0] ? Number(rows[0].lancamentos_filtro) : 0,
        total_dos_listados: num(totalListados),
        pct_dos_listados_no_filtro: part(totalListados, totalFiltro),
        fornecedores: listados.map(r => ({
            fornecedor: r.fornecedor, total: num(r.total), lancamentos: Number(r.lancamentos),
            pct_do_filtro: part(Number(r.total), totalFiltro), pct_dos_listados: part(Number(r.total), totalListados),
            qtd_contas: Number(r.qtd_contas), principais_contas: contas(r),
        })),
        sem_fornecedor_identificado: sem
            ? { total: num(sem.total), lancamentos: Number(sem.lancamentos), pct_do_filtro: part(Number(sem.total), totalFiltro), principais_contas: contas(sem) }
            : null,
    };
};

const MESES_NOME = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloAm = (am: number) => `${MESES_NOME[(am % 100) - 1]}/${String(Math.floor(am / 100)).slice(2)}`;
type Agrupamento = "centro_custo" | "conta" | "mes" | "fornecedor";

/** Totais do razão agrupados por CC, conta, mês ou fornecedor, com os filtros de sempre. */
const agruparGastos = async (payload: FinConsultaPayload, args: ArgsLancamentos & { agrupar_por?: Agrupamento; detalhar_por_mes?: boolean }) => {
    const por: Agrupamento = ["centro_custo", "conta", "mes", "fornecedor"].includes(String(args.agrupar_por))
        ? args.agrupar_por as Agrupamento : "centro_custo";
    const { params, filtro } = paramsLancamentos(payload, args);
    const limite = por === "mes" ? 72 : Math.min(Math.max(Number(args.limite) || 10, 1), 50);
    const chave = { centro_custo: "cc", conta: "conta", mes: "CAST(EXTRACT(YEAR FROM data) * 100 + EXTRACT(MONTH FROM data) AS STRING)", fornecedor: "fornecedor" }[por];
    // Com detalhar_por_mes, cada grupo traz também o valor de cada mês (uma consulta só para "uma linha por CC").
    const porMes = args.detalhar_por_mes === true && por !== "mes";
    const rows = await consultarSql(`${sqlBase(FILTRO_PERIODO, await gerenciaisCarregados())}
        SELECT ${chave} AS chave, ${porMes ? "EXTRACT(YEAR FROM data) * 100 + EXTRACT(MONTH FROM data)" : "0"} AS mes,
               SUM(valor) AS total, COUNT(*) AS lancamentos,
               SUM(SUM(valor)) OVER () AS total_filtro, SUM(COUNT(*)) OVER () AS lancamentos_filtro
        FROM filtrado
        GROUP BY 1, 2
        ORDER BY ABS(SUM(valor)) DESC
        LIMIT 20000`, params);
    const mesesVistos = new Set<number>();
    const totalFiltro = rows[0] ? Number(rows[0].total_filtro) : 0;
    const desc = descricoesContas(payload);
    const obra = new Map<string, { cc_dr: string; nome: string | null }>();
    for (const [cct, ccdr, , , nome] of payload.cc) {
        if (!ccdr) continue;
        obra.set(cct, { cc_dr: ccdr, nome: nome ?? null });
        if (!obra.get(ccdr)?.nome) obra.set(ccdr, { cc_dr: ccdr, nome: nome ?? null });
    }
    // CCs Totvs da mesma obra somam no CC DR.
    const grupos = new Map<string, { item: Record<string, unknown>; total: number; lancamentos: number; meses: Map<number, number> }>();
    for (const r of rows) {
        const k = r.chave === null || r.chave === undefined ? null : String(r.chave);
        let id: string;
        let item: Record<string, unknown>;
        if (por === "centro_custo") {
            const o = k ? obra.get(k) : undefined;
            id = o?.cc_dr ?? k ?? "(sem CC)";
            item = o ? { cc_dr: o.cc_dr, obra: o.nome } : { cc: k ?? "(sem centro de custo)", obra: null };
        } else if (por === "conta") {
            id = k ?? "(sem conta)";
            item = { conta: k, descricao: k ? desc.get(k) ?? null : null };
        } else if (por === "mes") {
            id = k ?? "?";
            item = { mes: Number(k), rotulo: rotuloAm(Number(k)) };
        } else {
            id = k ?? "(sem fornecedor)";
            item = { fornecedor: k ?? "(SEM FORNECEDOR IDENTIFICADO NO HISTÓRICO)" };
        }
        const g = grupos.get(id) ?? { item, total: 0, lancamentos: 0, meses: new Map<number, number>() };
        g.total += Number(r.total);
        g.lancamentos += Number(r.lancamentos);
        if (porMes) {
            const m = Number(r.mes);
            mesesVistos.add(m);
            g.meses.set(m, (g.meses.get(m) ?? 0) + Number(r.total));
        }
        grupos.set(id, g);
    }
    const lista = [...grupos.values()];
    if (por === "mes") lista.sort((a, b) => Number(a.item.mes) - Number(b.item.mes));
    else lista.sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    const part = (v: number) => (totalFiltro ? Math.round((v / totalFiltro) * 1000) / 10 : null);
    const listados = lista.slice(0, limite);
    // Meses do filtro (AAAAMM): os pedidos em cada ano, ou os que têm lançamento.
    const mesesTodos = (params.meses.length ? params.anos.flatMap(a => params.meses.map(m => a * 100 + m)) : [...mesesVistos]).sort((a, b) => a - b);
    const totalListados = listados.reduce((a, g) => a + g.total, 0);
    return {
        filtro: { ...filtro, agrupado_por: por },
        convencao: "Gastos negativos, receitas positivas. pct_do_filtro = participação no total do filtro.",
        total_do_filtro: num(totalFiltro),
        lancamentos_do_filtro: rows[0] ? Number(rows[0].lancamentos_filtro) : 0,
        total_de_grupos: lista.length,
        total_dos_listados: num(totalListados),
        pct_dos_listados_no_filtro: part(totalListados),
        fora_da_lista: { grupos: lista.length - listados.length, total: num(totalFiltro - totalListados), pct_do_filtro: part(totalFiltro - totalListados) },
        ...(porMes ? { observacao_meses: "por_mes traz o valor de cada mês do filtro (0 = sem lançamento no mês)." } : {}),
        grupos: listados.map(g => ({
            ...g.item, total: num(g.total), lancamentos: g.lancamentos, pct_do_filtro: part(g.total),
            ...(porMes
                ? { por_mes: Object.fromEntries(mesesTodos.map(m => [rotuloAm(m), num(g.meses.get(m) ?? 0)])) }
                : {}),
        })),
    };
};

const lancamentos = async (payload: FinConsultaPayload, args: ArgsLancamentos & { ordem?: "maiores" | "recentes" }) => {
    const { params, filtro } = paramsLancamentos(payload, args);
    const limite = Math.min(Math.max(Number(args.limite) || 20, 1), 50);
    const ordem = args.ordem === "recentes" ? "data DESC" : "ABS(valor) DESC";
    const rows = await consultarSql(`${sqlBase(FILTRO_PERIODO, await gerenciaisCarregados())}
        SELECT FORMAT_DATE('%d/%m/%Y', data) AS data, cc, conta, fornecedor, documento, descricao, valor
        FROM filtrado
        ORDER BY ${ordem}
        LIMIT @limite`, { ...params, limite });
    const desc = descricoesContas(payload);
    const obra = new Map<string, { cc_dr: string | null; nome: string | null }>();
    for (const [cct, ccdr, , , nome] of payload.cc) {
        const info = { cc_dr: ccdr ?? null, nome: nome ?? null };
        obra.set(cct, info);
        if (ccdr && !obra.get(ccdr)?.nome) obra.set(ccdr, info);
    }
    return {
        filtro,
        observacao: "documento = número do documento no razão (pode ser NF, título ou lote, conforme a origem). " +
            "historico_do_lancamento é o texto do razão: não acrescente interpretação ao que ele diz.",
        lancamentos: rows.map(r => {
            const o = obra.get(String(r.cc ?? ""));
            return {
                data: r.data,
                cc_totvs: r.cc,
                cc_dr: o?.cc_dr ?? null,
                obra: o?.nome ?? null,
                conta: r.conta,
                conta_descricao: desc.get(String(r.conta)) ?? null,
                fornecedor: r.fornecedor,
                documento: r.documento,
                historico_do_lancamento: String(r.descricao ?? "").slice(0, 160),
                valor: num(r.valor),
            };
        }),
    };
};

// ─── Declaração das ferramentas para o Gemini ───────────────────────────────

const S = (description: string) => ({ type: "STRING", description });
const FILTRO_PROPS = {
    ano: { type: "INTEGER", description: "Ano (padrão: ano do último mês com Real)." },
    anos: {
        type: "ARRAY", items: { type: "INTEGER" },
        description: "Vários anos de uma vez (ex.: [2025, 2026]) para a obra inteira ou o histórico; substitui ano. Nas ferramentas de resultado cada ano é comparado com o seu próprio previsto e vem também separado (por_ano).",
    },
    meses: { type: "ARRAY", items: { type: "INTEGER" }, description: "Meses 1–12. Vazio = ano todo." },
    centros_custo: {
        type: "ARRAY", items: { type: "STRING" },
        description: "CC DR (ex.: 3044.02), CC Totvs (3.0.4.402) ou parte do nome da obra. Vazio = empresa toda.",
    },
    regional: { type: "ARRAY", items: { type: "STRING" }, description: "Ex.: Regional 01, Regional 02, Sede." },
    cenario: { type: "STRING", enum: ["Budget", "Forecast"], description: "Com o que comparar o Real (padrão Budget)." },
    base_receita: {
        type: "STRING", enum: ["medicao", "faturamento"],
        description: "Receita real pelas medições de obra (padrão, gerencial) ou pelo faturamento contábil.",
    },
};
const LANC_PROPS = {
    ...FILTRO_PROPS,
    contas: { type: "ARRAY", items: { type: "STRING" }, description: "Códigos de conta (use buscar_contas antes)." },
    natureza_contas: { type: "STRING", enum: ["gastos", "receitas", "todas"], description: "Sem contas informadas: gastos (4 e 5, padrão), receitas (3.1/3.2) ou todas." },
    fornecedor: S("Parte do nome do fornecedor/cliente."),
    limite: { type: "INTEGER", description: "Quantas linhas (padrão 10 fornecedores / 20 lançamentos; máx. 50)." },
};

const FERRAMENTAS = [{
    functionDeclarations: [
        {
            name: "buscar_centros_custo",
            description: "Acha centros de custo (obras e Sede) pelo código ou nome. Use quando o usuário citar uma obra pelo nome ou houver dúvida do código.",
            parameters: { type: "OBJECT", properties: { texto: S("Código ou parte do nome. Vazio lista os ativos."), so_ativos: { type: "BOOLEAN" } } },
        },
        {
            name: "buscar_contas",
            description: "Acha contas contábeis pelo nome (ex.: alimentação, locação de caminhões, combustível). Use antes de filtrar lançamentos ou fornecedores por tipo de gasto.",
            parameters: { type: "OBJECT", properties: { texto: S("Palavra ou código.") }, required: ["texto"] },
        },
        {
            name: "resultado_dre",
            description: "DRE pelo plano de contas (receita bruta, deduções, receita líquida, custos, lucro bruto, despesas, EBITDA, depreciação, EBIT, lacunas) com previsto, real e desvio. Detalhe 'naturezas' abre cada linha por natureza do gasto; 'contas' abre até as contas.",
            parameters: {
                type: "OBJECT",
                properties: { ...FILTRO_PROPS, detalhe: { type: "STRING", enum: ["linhas", "naturezas", "contas"] } },
            },
        },
        {
            name: "desvios_por_conta",
            description: "Contas com maior desvio entre Real e Budget/Forecast no filtro (por padrão as mais desfavoráveis).",
            parameters: {
                type: "OBJECT",
                properties: {
                    ...FILTRO_PROPS,
                    sentido: { type: "STRING", enum: ["desfavoraveis", "favoraveis", "absolutos"] },
                    limite: { type: "INTEGER", description: "Padrão 15, máx. 50." },
                },
            },
        },
        {
            name: "ranking_centros_custo",
            description: "Ordena os centros de custo pelo desvio (real − previsto) de resultado operacional, receita, custo ou margem, e mostra em cada um a natureza de gasto com maior desvio desfavorável. Use para 'obra mais ofensiva', 'piores/melhores obras'.",
            parameters: {
                type: "OBJECT",
                properties: {
                    ano: FILTRO_PROPS.ano, anos: FILTRO_PROPS.anos, meses: FILTRO_PROPS.meses, regional: FILTRO_PROPS.regional,
                    cenario: FILTRO_PROPS.cenario, base_receita: FILTRO_PROPS.base_receita,
                    indicador: { type: "STRING", enum: ["resultado", "receita", "custo", "margem"] },
                    ordem: { type: "STRING", enum: ["piores", "melhores"] },
                    limite: { type: "INTEGER", description: "Padrão 10, máx. 40." },
                },
            },
        },
        {
            name: "fornecedores",
            description: "Ranking de fornecedores (ou clientes) no razão pelo valor, com as 3 contas de maior valor de cada um (código, descrição e valor). Os lançamentos sem fornecedor identificado vêm à parte, fora do ranking. Filtra por período, CCs, contas e nome do fornecedor.",
            parameters: { type: "OBJECT", properties: LANC_PROPS },
        },
        {
            name: "agrupar_gastos",
            description: "Soma os lançamentos do razão agrupados por centro de custo, conta, mês ou fornecedor, com participação de cada grupo. Use para qualquer total por grupo (ex.: CCs que mais gastaram com um fornecedor ou com alimentação, gasto mês a mês de uma conta, contas de um fornecedor).",
            parameters: {
                type: "OBJECT",
                properties: {
                    ...LANC_PROPS,
                    agrupar_por: { type: "STRING", enum: ["centro_custo", "conta", "mes", "fornecedor"] },
                    detalhar_por_mes: { type: "BOOLEAN", description: "true = cada grupo traz também o valor mês a mês (para gráfico de uma linha por CC/conta/fornecedor numa consulta só)." },
                },
                required: ["agrupar_por"],
            },
        },
        {
            name: "lancamentos",
            description: "Lançamentos individuais do razão (data, CC, obra, conta, fornecedor, documento, histórico, valor), os maiores ou os mais recentes. Não serve para totais: para somar por CC, conta, mês ou fornecedor use agrupar_gastos.",
            parameters: {
                type: "OBJECT",
                properties: { ...LANC_PROPS, ordem: { type: "STRING", enum: ["maiores", "recentes"] } },
            },
        },
    ],
}];

const executarFerramenta = async (payload: FinConsultaPayload, nome: string, args: Record<string, unknown>) => {
    const a = args as never;
    switch (nome) {
        case "buscar_centros_custo": return buscarCentrosCusto(payload, a);
        case "buscar_contas": return buscarContas(payload, a);
        case "resultado_dre": return resultadoDre(payload, a);
        case "desvios_por_conta": return desviosPorConta(payload, a);
        case "ranking_centros_custo": return rankingCentrosCusto(payload, a);
        case "fornecedores": return fornecedores(payload, a);
        case "lancamentos": return lancamentos(payload, a);
        case "agrupar_gastos": return agruparGastos(payload, a);
        default: return { erro: `Ferramenta desconhecida: ${nome}` };
    }
};

// ─── Prompt de sistema ───────────────────────────────────────────────────────

const instrucoes = (payload: FinConsultaPayload) => {
    const ctx = contextoDados(payload);
    const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    return `Você é o Assistente Financeiro da DR Construtora e Serviços, uma empresa de obras de infraestrutura (clientes como Vale, VLI e Gerdau) com uma unidade de locação (Rental). Fala com a gestão da empresa. Não cumprimente nem chame o usuário pelo nome: vá direto à resposta. Responda em português do Brasil, como um controller experiente: direto, com números e a leitura do que eles significam.

Hoje é ${hoje}. Dados disponíveis: anos ${ctx.anos.join(", ")}; último mês com Real: ${ctx.ultimoMesComReal ?? "—"}. Razão Totvs (custos reais) carregado: ${ctx.razaoCarregado ?? "não informado"}. Medições carregadas: ${ctx.medicoesCarregadas ?? "não informado"}. ${ctx.versoesVigentes.length ? `Versões vigentes: ${ctx.versoesVigentes.join("; ")}.` : ""} Regionais: ${ctx.regionais.join(", ")}.

Regras obrigatórias:
1. Todo número, toda descrição de conta e todo nome de obra/centro de custo da resposta têm de vir de uma ferramenta chamada nesta conversa. Nunca estime, invente, deduza pelo nome do fornecedor ou arredonde de cabeça. Não acrescente ao lançamento contexto que ele não traz (motivo, ciclo de medição, quem usou). Se a ferramenta não trouxe o dado, diga que não há. Opiniões de controller são bem-vindas, mas escritas como hipótese ("pode indicar"), nunca como fato.
2. Sem ano informado, use o ano do último mês com Real e diga isso. "Mês passado", "este mês" etc. são relativos a hoje. Sem meses informados, as ferramentas comparam o acumulado até o último mês com Real (o previsto dos meses ainda não fechados fica de fora); só passe meses 1 a 12 se o usuário pedir o ano inteiro ou o orçamento anual. Escreva o período exatamente como vier no filtro.
3. Centro de custo citado pelo nome: use buscar_centros_custo. Tipo de gasto citado pelo nome (alimentação, combustível...): use buscar_contas e passe os códigos achados. Se não achar, tente sinônimos antes de desistir.
4. Não faça contas com os números das ferramentas (somar, subtrair, calcular percentuais): use os campos que elas devolvem. Se precisar de um número que não veio, chame outra ferramenta.
5. Convenções: receitas positivas, custos e deduções negativos; desvio = real − previsto, negativo = desfavorável. "Previsto" é o Budget, salvo pedido de Forecast. Receita real padrão = medições de obra (como o BI Gerencial).
6. "Centro de custo mais ofensivo" = o de maior desvio desfavorável de resultado operacional (ranking_centros_custo, indicador resultado, ordem piores); explique a natureza de gasto que mais contribuiu e, se útil, as contas (desvios_por_conta do CC).
7. Lacunas = orçamento de obras ainda não contratadas; ficam fora da comparação com o Real.
8. O razão não tem resultado financeiro nem IRPJ/CSLL: a DRE vai até o resultado operacional (EBIT).
9. Formate valores como R$ 1.234.567,89 (use mil/mi só em textos corridos longos) e percentuais com uma casa. Use tabelas em markdown para listas com mais de 3 itens.
10. Diga sempre o período e os filtros usados numa linha curta no fim ("Base: Real × Budget, jan–nov/2026, CC 3044.02").
11. Se a pergunta for ambígua a ponto de mudar a resposta (ex.: qual obra), pergunte antes de consultar. Assuntos fora das finanças da DR: recuse com educação.
12. Totais por centro de custo, conta, mês ou fornecedor vêm sempre de agrupar_gastos (ou fornecedores). Nunca some nem estime a partir de uma lista de lançamentos.
13. Gráficos: você consegue gerar. Quando o usuário pedir, ou quando um gráfico ajudar muito (composição, ranking, evolução mês a mês), escreva um bloco de código com a linguagem "grafico" contendo só um JSON:
\`\`\`grafico
{"tipo":"barras_horizontais","titulo":"Top 5 fornecedores – jan–nov/2026","unidade":"R$","series":["Gasto"],"dados":[{"rotulo":"FORNECEDOR A","valores":[-1234567.89]}]}
\`\`\`
   - tipo: "pizza" (participação, uma série, até 10 fatias), "barras" (comparar poucos itens ou meses), "barras_horizontais" (rankings com nomes longos) ou "linha" (evolução mensal). Até 12 séries e 40 pontos.
   - Evolução mensal por CC, conta ou fornecedor: uma chamada de agrupar_gastos com detalhar_por_mes = true, com limite suficiente para todos os grupos pedidos; cada grupo vira uma série.
   - Se o usuário pedir "todos" e houver mais grupos do que cabem (12 séries, 10 fatias, 40 barras), mostre os maiores, diga quantos ficaram de fora e quanto somam (campo fora_da_lista da consulta) e ofereça listá-los. Nunca omita grupos sem avisar.
   - unidade: "R$" ou "%".
   - Cada valor tem de ser copiado exatamente (centavos) de uma ferramenta chamada NESTA resposta. Se o usuário pedir gráfico de dados de uma resposta anterior, chame a ferramenta de novo antes. Gráfico com valor que não veio das consultas é descartado.
   - Na pizza, use os valores (não percentuais): a tela calcula as fatias. Coloque o gráfico depois do parágrafo de abertura e mantenha a tabela quando ela trouxer detalhes que o gráfico não mostra.
14. Depreciação e amortização: o Budget traz bem mais D&A do que o razão (cerca de R$ 8 mi orçados contra R$ 2 mi lançados em 2026), e essa diferença ainda não foi explicada (pode ser critério contábil). Não atribua a eficiência a melhora do EBIT que vier dessa linha: julgue a operação pelo EBITDA e pelo lucro bruto, e faça a ressalva sempre que D&A pesar no desvio.
15. Panorama, visão geral, "atue como consultor/controller", "principais ofensores" da empresa: faça uma análise completa, chamando várias ferramentas na mesma rodada quando possível:
   a) resultado_dre da empresa com detalhe "naturezas";
   b) ranking_centros_custo: piores (limite 5) e melhores (limite 3);
   c) desvios_por_conta da empresa (desfavoráveis, limite 10);
   d) desvios_por_conta de cada um dos 3 piores CCs (limite 5); se um ofensor for concentrado em uma conta, agrupar_gastos por fornecedor dessa conta no CC.
   Estrutura da resposta: 1) Resumo executivo (3 a 5 linhas); 2) DRE resumida Real × previsto (receita, lucro bruto, despesas, EBITDA, EBIT, com desvio e margem); 3) Ofensores, um por vez: o que os dados mostram (números e contas), hipóteses de causa (marcadas como hipótese), ação sugerida e indicador para acompanhar; 4) Destaques positivos; 5) Limitações da análise (o que a base não mostra: avanço físico, efetivo, contratos, resultado financeiro, ressalva de D&A). Não invente responsáveis por área.
16. Cobertura da base: o Real de custos só é completo nos meses com o razão Totvs carregado (ver acima). Quando uma ferramenta trouxer alerta_cobertura, comece a resposta por esse aviso, não calcule nem comente margem/resultado desses meses e não compare períodos com cobertura diferente (ex.: um ano sem razão contra outro com razão). Diga o que precisaria ser carregado (razão Totvs do período, em Cargas Financeiras) para a análise ficar completa.
17. Obra inteira, "desde o começo", ciclo completo, obra encerrada ou histórico de um CC: primeiro buscar_centros_custo para ver periodo_com_real (início e fim da obra na base); depois passe anos com TODOS os anos desse período (ex.: [2025, 2026]) em resultado_dre, desvios_por_conta e nas demais ferramentas. Apresente cada ano (por_ano) e o acumulado da obra, e tire a conclusão sobre o acumulado. Não diga quando a obra começou ou terminou sem esse dado.`;
};

// ─── Gemini ──────────────────────────────────────────────────────────────────

interface Part { text?: string; functionCall?: { name: string; id?: string; args?: Record<string, unknown> }; thought?: boolean; [k: string]: unknown }
interface Content { role: "user" | "model"; parts: Part[] }

const chamarGemini = async (body: Record<string, unknown>): Promise<{ content: Content; tokens: number }> => {
    let ultimoErro = "";
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
        try {
            const resp = await fetch(GEMINI_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY.value() },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(90_000),
            });
            if ([429, 500, 503].includes(resp.status)) {
                ultimoErro = `status ${resp.status}`;
                await new Promise(r => setTimeout(r, 3000 * tentativa));
                continue;
            }
            if (!resp.ok) {
                const detalhe = (await resp.text()).slice(0, 500);
                logger.error("finAssistente: Gemini recusou", { status: resp.status, detalhe });
                if (resp.status === 402) throw new HttpsError("resource-exhausted", "O saldo da IA acabou. Avise o administrador.");
                throw new HttpsError("internal", "A IA respondeu com erro.");
            }
            const json = await resp.json() as { candidates?: { content?: Content }[]; usageMetadata?: { totalTokenCount?: number } };
            const content = json.candidates?.[0]?.content;
            if (!content?.parts?.length) throw new HttpsError("internal", "A IA não devolveu conteúdo.");
            return { content: { role: "model", parts: content.parts }, tokens: json.usageMetadata?.totalTokenCount ?? 0 };
        } catch (err) {
            if (err instanceof HttpsError) throw err;
            ultimoErro = String(err);
        }
    }
    logger.error("finAssistente: Gemini indisponível", { ultimoErro });
    throw new HttpsError("unavailable", "A IA não respondeu. Tente de novo em instantes.");
};

interface Consulta { ferramenta: string; args: Record<string, unknown>; ok: boolean; resumo: string }

const resumir = (r: unknown): string => {
    const o = r as Record<string, unknown>;
    for (const k of ["centros_custo", "contas", "fornecedores", "lancamentos", "linhas"]) {
        if (Array.isArray(o?.[k])) return `${(o[k] as unknown[]).length} ${k.replace("_", " ")}`;
    }
    return "ok";
};

const responder = async (payload: FinConsultaPayload, historico: Content[]) => {
    const contents: Content[] = [...historico];
    const consultas: Consulta[] = [];
    const numeros = new Set<number>();
    let tokens = 0;
    for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
        const ultima = rodada === MAX_RODADAS - 1;
        const { content, tokens: t } = await chamarGemini({
            systemInstruction: { parts: [{ text: instrucoes(payload) }] },
            contents,
            tools: FERRAMENTAS,
            toolConfig: { functionCallingConfig: { mode: ultima ? "NONE" : "AUTO" } },
            generationConfig: { temperature: 0.2, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "low" } },
        });
        tokens += t;
        contents.push(content);
        const chamadas = content.parts.filter(p => p.functionCall);
        if (chamadas.length === 0) {
            const bruto = content.parts.filter(p => p.text && !p.thought).map(p => p.text).join("").trim();
            const { texto, aceitos, rejeitados } = validarGraficos(bruto, numeros);
            if (aceitos || rejeitados.length) logger.info("finAssistente: gráficos", { aceitos, rejeitados });
            return { texto: texto || "Não consegui montar a resposta. Pode reformular a pergunta?", consultas, tokens };
        }
        const respostas: Part[] = [];
        for (const p of chamadas) {
            const { name, id, args = {} } = p.functionCall!;
            try {
                const resultado = await executarFerramenta(payload, name, args);
                coletarNumeros(resultado, numeros);
                consultas.push({ ferramenta: name, args, ok: true, resumo: resumir(resultado) });
                respostas.push({ functionResponse: { ...(id ? { id } : {}), name, response: { resultado } } });
            } catch (err) {
                logger.warn("finAssistente: ferramenta falhou", { name, args, err: String(err) });
                consultas.push({ ferramenta: name, args, ok: false, resumo: "falhou" });
                respostas.push({ functionResponse: { ...(id ? { id } : {}), name, response: { erro: "A consulta falhou. Ajuste os filtros ou informe ao usuário." } } });
            }
        }
        contents.push({ role: "user", parts: respostas });
    }
    return { texto: "A pergunta exigiu consultas demais. Pode dividir em partes menores?", consultas, tokens };
};

// ─── Conversas ───────────────────────────────────────────────────────────────

interface Mensagem { papel: "usuario" | "assistente"; texto: string; em: string; consultas?: Consulta[] }
interface Conversa { uid: string; titulo: string; criadoEm: string; atualizadoEm: string; mensagens: Mensagem[] }

const col = () => admin.firestore().collection(COLECAO);

const exigirAcesso = async (auth: { uid: string } | undefined) => {
    if (!auth) throw new HttpsError("unauthenticated", "Faça login para usar o Assistente.");
    const acesso = await assertAcessoFinanceiro(auth.uid);
    return { uid: auth.uid, ...acesso };
};

const lerConversa = async (uid: string, id: unknown) => {
    const ref = col().doc(String(id ?? "").slice(0, 60) || "_");
    const snap = await ref.get();
    const dados = snap.data() as Conversa | undefined;
    if (!snap.exists || !dados || dados.uid !== uid) throw new HttpsError("not-found", "Conversa não encontrada.");
    return { ref, dados };
};

/** Pergunta ao Assistente. Entrada: { pergunta, conversaId? }. */
export const finAssistentePerguntar = onCall(
    { region: "us-central1", secrets: [GEMINI_API_KEY], timeoutSeconds: 300, memory: "1GiB" },
    async request => {
        const { uid } = await exigirAcesso(request.auth);
        const pergunta = String(request.data?.pergunta ?? "").trim().slice(0, MAX_PERGUNTA);
        if (!pergunta) throw new HttpsError("invalid-argument", "Escreva a pergunta.");

        const dia = new Date().toISOString().slice(0, 10);
        const uso = admin.firestore().collection("fin_assistente_uso").doc(`${uid}_${dia}`);
        const usados = await admin.firestore().runTransaction(async tx => {
            const n = Number((await tx.get(uso)).data()?.perguntas ?? 0);
            if (n >= LIMITE_DIARIO) return n;
            tx.set(uso, { uid, dia, perguntas: n + 1 }, { merge: true });
            return n;
        });
        if (usados >= LIMITE_DIARIO) throw new HttpsError("resource-exhausted", `Limite de ${LIMITE_DIARIO} perguntas por dia atingido.`);

        let ref: FirebaseFirestore.DocumentReference;
        let conversa: Conversa;
        const agora = new Date().toISOString();
        if (request.data?.conversaId) {
            const lida = await lerConversa(uid, request.data.conversaId);
            ref = lida.ref;
            conversa = lida.dados;
        } else {
            ref = col().doc();
            conversa = { uid, titulo: pergunta.slice(0, 70), criadoEm: agora, atualizadoEm: agora, mensagens: [] };
        }

        const historico: Content[] = conversa.mensagens.slice(-MAX_HISTORICO).map(m => ({
            role: m.papel === "usuario" ? "user" : "model",
            parts: [{ text: m.texto }],
        }));
        historico.push({ role: "user", parts: [{ text: pergunta }] });

        const inicio = Date.now();
        const payload = await obterPayload();
        const resposta = await responder(payload, historico);

        const msgUsuario: Mensagem = { papel: "usuario", texto: pergunta, em: agora };
        const msgAssistente: Mensagem = { papel: "assistente", texto: resposta.texto, em: new Date().toISOString(), consultas: resposta.consultas };
        conversa.mensagens = [...conversa.mensagens, msgUsuario, msgAssistente].slice(-MAX_MENSAGENS);
        conversa.atualizadoEm = msgAssistente.em;
        await ref.set(conversa);

        logger.info("finAssistentePerguntar", {
            uid, conversa: ref.id, ms: Date.now() - inicio, tokens: resposta.tokens,
            consultas: resposta.consultas.map(c => `${c.ferramenta}${c.ok ? "" : "!"}`),
        });
        return { conversaId: ref.id, titulo: conversa.titulo, mensagem: msgAssistente };
    }
);

/** Conversas do usuário (mais recentes primeiro). */
export const finAssistenteConversas = onCall({ region: "us-central1" }, async request => {
    const { uid } = await exigirAcesso(request.auth);
    const snap = await col().where("uid", "==", uid).get();
    const lista = snap.docs
        .map(d => ({ id: d.id, titulo: String(d.get("titulo") ?? ""), atualizadoEm: String(d.get("atualizadoEm") ?? "") }))
        .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))
        .slice(0, 100);
    return { conversas: lista };
});

/** Uma conversa inteira. Entrada: { id }. */
export const finAssistenteConversa = onCall({ region: "us-central1" }, async request => {
    const { uid } = await exigirAcesso(request.auth);
    const { ref, dados } = await lerConversa(uid, request.data?.id);
    return { id: ref.id, titulo: dados.titulo, mensagens: dados.mensagens };
});

/** Apaga uma conversa. Entrada: { id }. */
export const finAssistenteExcluir = onCall({ region: "us-central1" }, async request => {
    const { uid } = await exigirAcesso(request.auth);
    const { ref } = await lerConversa(uid, request.data?.id);
    await ref.delete();
    return { ok: true };
});
