/**
 * Aba Compras do Financeiro: pedidos de compra do Protheus ligados ao razão.
 *
 * Fontes em fin_bronze:
 *   - pedidos_compra (lista inteira por carga, ver financeiroPlanilhas.ts)
 *   - razao_totvs: lançamentos de nota fiscal trazem `pedido` = pedido(6) + item(4). Deles vêm a conta
 *     contábil do item, o CC quando o pedido não tem e a descrição ("COMPRA <descrição>").
 *   - dim_centro_custo (casada pelos dígitos do CC: 304101 = 3.0.4.101), dim_conta
 *
 * Itens ainda não entregues não têm lançamento: recebem a conta mais usada do mesmo produto.
 * Acesso: o mesmo do módulo Financeiro (assertAcessoFinanceiro).
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { assertAcessoFinanceiro, bigquery, DATASET_BRONZE, LOCATION } from "./financeiro";
import {
    CcCompras,
    ComprasPayload,
    ContaCompras,
    digitosCc,
    ehRegularizacao,
    FornecedorCompras,
    ItemAbertoRow,
    OrigemCc,
    OrigemConta,
    parteRelacionada,
    RegularizacaoRow,
    VolumeRow,
} from "./shared/financeiro/compras";
import {
    chaveProduto,
    CompraPreco,
    CompraPrecoRow,
    compraValida,
    familiaDaDescricao,
    HistoricoPreco,
    paraLinhaProduto,
    ProdutoPrecoRow,
    resumirProduto,
} from "./shared/financeiro/precos";

const B = DATASET_BRONZE;
const CHAVE_RAZAO = "REGEXP_REPLACE(COALESCE(pedido, ''), r'[^0-9]', '')";
/** Lançamentos de nota fiscal ligados a item de pedido (sem fornecedores 2.x nem apuração). */
const FILTRO_RAZAO = `
    LENGTH(${CHAVE_RAZAO}) = 10
    AND NOT STARTS_WITH(TRIM(COALESCE(conta, '')), '2')
    AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'APURA')
    AND NOT CONTAINS_SUBSTR(UPPER(COALESCE(historico, '')), 'ZERAMENTO')`;

const SQL_ITENS = `
WITH
ped AS (
    SELECT filial, pedido, item, chave_razao, fornecedor, razao_social, produto,
        NULLIF(TRIM(COALESCE(descricao, '')), '') AS descricao, unidade,
        CAST(quantidade AS FLOAT64) AS quantidade, CAST(preco_unitario AS FLOAT64) AS preco,
        CAST(valor_total AS FLOAT64) AS valor, CAST(qtd_entregue AS FLOAT64) AS entregue,
        CAST(saldo_aberto AS FLOAT64) AS saldo, emissao, entrega, aprovacao,
        NULLIF(TRIM(COALESCE(centro_custo, '')), '') AS centro_custo
    FROM \`${B}.pedidos_compra\`
),
raz AS (
    SELECT filial, ${CHAVE_RAZAO} AS chave, TRIM(conta) AS conta,
        REGEXP_REPLACE(COALESCE(centro_custo, ''), r'[^0-9]', '') AS cc,
        CAST(COALESCE(debito, 0) - COALESCE(credito, 0) AS FLOAT64) AS valor,
        NULLIF(TRIM(REGEXP_REPLACE(COALESCE(descricao, ''), r'^\\s*COMPRA\\s+', '')), '') AS descricao
    FROM \`${B}.razao_totvs\`
    WHERE ${FILTRO_RAZAO}
),
raz_conta AS (
    SELECT filial, chave, conta
    FROM (SELECT filial, chave, conta, SUM(valor) AS v FROM raz GROUP BY 1, 2, 3)
    QUALIFY ROW_NUMBER() OVER (PARTITION BY filial, chave ORDER BY v DESC, conta) = 1
),
raz_cc AS (
    SELECT filial, chave, cc
    FROM (SELECT filial, chave, cc, SUM(valor) AS v FROM raz WHERE cc != '' GROUP BY 1, 2, 3)
    QUALIFY ROW_NUMBER() OVER (PARTITION BY filial, chave ORDER BY v DESC, cc) = 1
),
raz_item AS (
    SELECT filial, chave, SUM(valor) AS contabilizado, ANY_VALUE(descricao) AS descricao
    FROM raz GROUP BY 1, 2
),
prod_conta AS (
    SELECT produto, conta
    FROM (
        SELECT p.produto, rc.conta, SUM(p.valor) AS v
        FROM ped p JOIN raz_conta rc ON rc.filial = p.filial AND rc.chave = p.chave_razao
        GROUP BY 1, 2
    )
    QUALIFY ROW_NUMBER() OVER (PARTITION BY produto ORDER BY v DESC, conta) = 1
),
prod_desc AS (
    SELECT p.produto, COALESCE(MAX(p.descricao), ANY_VALUE(ri.descricao)) AS descricao
    FROM ped p LEFT JOIN raz_item ri ON ri.filial = p.filial AND ri.chave = p.chave_razao
    GROUP BY 1
)
SELECT
    p.pedido, p.item, p.fornecedor, p.razao_social, p.produto,
    COALESCE(p.descricao, ri.descricao, pd.descricao) AS descricao, p.unidade,
    p.quantidade, p.preco, p.valor, p.entregue, p.saldo,
    CAST(p.emissao AS STRING) AS emissao, CAST(p.entrega AS STRING) AS entrega, p.aprovacao,
    p.centro_custo AS cc_pedido, rcc.cc AS cc_razao,
    rc.conta AS conta_razao, pc.conta AS conta_produto, ri.contabilizado
FROM ped p
LEFT JOIN raz_item ri ON ri.filial = p.filial AND ri.chave = p.chave_razao
LEFT JOIN raz_conta rc ON rc.filial = p.filial AND rc.chave = p.chave_razao
LEFT JOIN raz_cc rcc ON rcc.filial = p.filial AND rcc.chave = p.chave_razao
LEFT JOIN prod_conta pc ON pc.produto = p.produto
LEFT JOIN prod_desc pd ON pd.produto = p.produto`;

interface ItemSql {
    pedido: string;
    item: string;
    fornecedor: string;
    razao_social: string | null;
    produto: string;
    descricao: string | null;
    unidade: string | null;
    quantidade: number | null;
    preco: number | null;
    valor: number | null;
    entregue: number | null;
    saldo: number | null;
    emissao: string;
    entrega: string | null;
    aprovacao: string | null;
    cc_pedido: string | null;
    cc_razao: string | null;
    conta_razao: string | null;
    conta_produto: string | null;
    contabilizado: number | null;
}

const consultar = async <T>(query: string): Promise<T[]> => {
    const [rows] = await bigquery.query({ location: LOCATION, query });
    return rows as T[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const naoExiste = (err: unknown) => /not found/i.test(String((err as Error)?.message ?? err));

export const montarPayloadCompras = async (): Promise<ComprasPayload> => {
    let itens: ItemSql[], meta: Record<string, unknown>[], dimCc: Record<string, string | null>[];
    let dimConta: Record<string, string | null>[], contasRazao: Record<string, string | null>[];
    try {
        [itens, meta, dimCc, dimConta, contasRazao] = await Promise.all([
            consultar<ItemSql>(SQL_ITENS),
            consultar<Record<string, unknown>>(`
                SELECT ANY_VALUE(arquivo) AS arquivo, CAST(MAX(carregado_em) AS STRING) AS carregado_em,
                    ANY_VALUE(carregado_por) AS carregado_por,
                    CAST(MIN(emissao) AS STRING) AS emissao_de, CAST(MAX(emissao) AS STRING) AS emissao_ate,
                    (SELECT MAX(competencia) FROM \`${B}.razao_totvs\` WHERE ${FILTRO_RAZAO}) AS razao_ate
                FROM \`${B}.pedidos_compra\``),
            consultar<Record<string, string | null>>(`
                SELECT cc_totvs, cc_dr, identificacao, regional FROM \`${B}.dim_centro_custo\`
                QUALIFY ROW_NUMBER() OVER (PARTITION BY cc_totvs ORDER BY carregado_em DESC) = 1`),
            consultar<Record<string, string | null>>(`
                SELECT TRIM(conta) AS conta, descricao, grupo FROM \`${B}.dim_conta\`
                QUALIFY ROW_NUMBER() OVER (PARTITION BY TRIM(conta) ORDER BY carregado_em DESC) = 1`),
            consultar<Record<string, string | null>>(`
                SELECT TRIM(conta) AS conta, ANY_VALUE(descricao_conta) AS descricao
                FROM \`${B}.razao_totvs\` WHERE ${FILTRO_RAZAO} GROUP BY 1`),
        ]);
    } catch (err) {
        if (naoExiste(err) && /pedidos_compra/.test(String((err as Error)?.message ?? err))) {
            throw new HttpsError("failed-precondition", "Nenhuma lista de pedidos de compra carregada ainda. Carregue em Cargas Financeiras → Pedidos de compra.");
        }
        logger.error("finCompras: falha na consulta", { err: String(err) });
        throw new HttpsError("internal", "Não foi possível consultar os pedidos de compra no BigQuery.");
    }

    // Dimensões indexadas: só entram as que aparecem nos pedidos.
    const ccPorDigitos = new Map<string, Record<string, string | null>>();
    for (const c of dimCc) ccPorDigitos.set(digitosCc(c.cc_totvs), c);
    const ccs: CcCompras[] = [];
    const idxCc = new Map<string, number>();
    const cc = (digitos: string | null): number => {
        if (!digitos) return -1;
        let i = idxCc.get(digitos);
        if (i === undefined) {
            const d = ccPorDigitos.get(digitos);
            i = ccs.push({
                ccTotvs: d?.cc_totvs ?? digitos,
                ccDr: d?.cc_dr ?? digitos,
                nome: d?.identificacao ?? "(CC fora da Planilha Dimensão)",
                regional: d?.regional ?? "",
            }) - 1;
            idxCc.set(digitos, i);
        }
        return i;
    };

    const contaDim = new Map(dimConta.map(c => [String(c.conta), c]));
    const contaRazao = new Map(contasRazao.map(c => [String(c.conta), c.descricao]));
    const contas: ContaCompras[] = [];
    const idxConta = new Map<string, number>();
    const conta = (c: string | null): number => {
        if (!c) return -1;
        let i = idxConta.get(c);
        if (i === undefined) {
            const d = contaDim.get(c);
            i = contas.push({ conta: c, descricao: d?.descricao ?? contaRazao.get(c) ?? c, grupo: d?.grupo ?? "" }) - 1;
            idxConta.set(c, i);
        }
        return i;
    };

    const fornecedores: FornecedorCompras[] = [];
    const idxForn = new Map<string, number>();
    const fornecedor = (codigo: string, nome: string | null): number => {
        let i = idxForn.get(codigo);
        if (i === undefined) {
            const n = (nome ?? "").trim() || codigo;
            i = fornecedores.push({ codigo, nome: n, parteRelacionada: parteRelacionada(n) }) - 1;
            idxForn.set(codigo, i);
        }
        return i;
    };

    const abertos: ItemAbertoRow[] = [];
    const volume = new Map<string, VolumeRow>();
    const regularizacao = new Map<string, RegularizacaoRow>();

    for (const it of itens) {
        const ccPedido = it.cc_pedido ? digitosCc(it.cc_pedido) : "";
        const ccItem = cc(ccPedido || it.cc_razao || null);
        const origemCc: OrigemCc = ccPedido ? 1 : it.cc_razao ? 2 : 0;
        const contaItem = conta(it.conta_razao ?? it.conta_produto);
        const origemConta: OrigemConta = it.conta_razao ? 1 : it.conta_produto ? 2 : 0;
        const forn = fornecedor(it.fornecedor, it.razao_social);
        const valor = Number(it.valor ?? 0);
        const preco = Number(it.preco ?? 0);
        const saldo = Number(it.saldo ?? 0);
        const regularizado = ehRegularizacao(it.emissao, it.entrega);

        if (saldo > 0.005) {
            abertos.push([
                it.pedido, it.item, it.emissao, it.entrega, forn, it.produto, it.descricao, it.unidade ?? "",
                Math.max(0, Number(it.quantidade ?? 0) - Number(it.entregue ?? 0)), preco, r2(saldo),
                it.aprovacao ?? "Liberado", ccItem, contaItem, origemConta, origemCc,
            ]);
        }

        const anoMes = Number(it.emissao.slice(0, 4)) * 100 + Number(it.emissao.slice(5, 7));
        const k = `${anoMes}|${ccItem}|${forn}|${contaItem}`;
        const v = volume.get(k) ?? [anoMes, ccItem, forn, contaItem, 0, 0, 0, 0, 0, 0];
        v[4] += valor;
        v[5]++;
        v[6] += Math.min(Number(it.entregue ?? 0), Number(it.quantidade ?? 0)) * preco;
        if (regularizado) { v[7] += valor; v[8]++; }
        v[9] += Number(it.contabilizado ?? 0);
        volume.set(k, v);

        if (regularizado) {
            const g = regularizacao.get(it.pedido) ?? [it.pedido, it.emissao, it.entrega as string, forn, ccItem, 0, 0];
            g[5] += valor;
            g[6]++;
            if ((it.entrega as string) < g[2]) g[2] = it.entrega as string;
            regularizacao.set(it.pedido, g);
        }
    }

    const m = meta[0] ?? {};
    return {
        meta: {
            geradoEm: new Date().toISOString(),
            arquivo: (m.arquivo as string) ?? null,
            carregadoEm: (m.carregado_em as string) ?? null,
            carregadoPor: (m.carregado_por as string) ?? null,
            emissaoDe: (m.emissao_de as string) ?? null,
            emissaoAte: (m.emissao_ate as string) ?? null,
            razaoAte: (m.razao_ate as string) ?? null,
            itens: itens.length,
        },
        ccs, contas, fornecedores, abertos,
        volume: [...volume.values()].map(v => v.map((x, i) => (i >= 4 && i !== 5 && i !== 8 ? r2(x) : x)) as VolumeRow),
        regularizacao: [...regularizacao.values()].map(g => { g[5] = r2(g[5]); return g; }).sort((a, b) => b[5] - a[5]),
    };
};

/** Cache por instância: a lista só muda com nova carga; "Atualizar" força a consulta. */
let cache: { payload: ComprasPayload; em: number } | null = null;
const TTL_MS = 10 * 60_000;

export const finCompras = onCall({ region: "us-central1", timeoutSeconds: 120, memory: "1GiB" }, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "O usuário deve estar logado.");
    await assertAcessoFinanceiro(request.auth.uid);
    const forcar = request.data?.forcar === true;
    if (!forcar && cache && Date.now() - cache.em < TTL_MS) return cache.payload;
    const inicio = Date.now();
    const payload = await montarPayloadCompras();
    cache = { payload, em: Date.now() };
    logger.info("finCompras: consulta montada", {
        ms: Date.now() - inicio, itens: payload.meta.itens, abertos: payload.abertos.length, volume: payload.volume.length,
    });
    return payload;
});

// ---------------------------------------------------------------- Preços

/** Itens para a análise de preço, com a descrição do produto (do pedido ou, na falta, do razão). */
const SQL_PRECOS = `
WITH
ped AS (
    SELECT filial, chave_razao, pedido, item, TRIM(produto) AS produto, NULLIF(TRIM(COALESCE(descricao, '')), '') AS descricao,
        unidade, fornecedor, razao_social, CAST(preco_unitario AS FLOAT64) AS preco, CAST(quantidade AS FLOAT64) AS quantidade,
        CAST(qtd_entregue AS FLOAT64) AS entregue, residuo_eliminado, aprovacao, CAST(emissao AS STRING) AS emissao,
        NULLIF(TRIM(COALESCE(centro_custo, '')), '') AS cc
    FROM \`${B}.pedidos_compra\`
),
raz AS (
    SELECT filial, ${CHAVE_RAZAO} AS chave,
        ANY_VALUE(NULLIF(TRIM(REGEXP_REPLACE(COALESCE(descricao, ''), r'^\\s*COMPRA\\s+', '')), '')) AS descricao
    FROM \`${B}.razao_totvs\`
    WHERE ${FILTRO_RAZAO}
    GROUP BY 1, 2
),
prod AS (
    SELECT p.produto, COALESCE(MAX(p.descricao), ANY_VALUE(r.descricao)) AS descricao
    FROM ped p LEFT JOIN raz r ON r.filial = p.filial AND r.chave = p.chave_razao
    GROUP BY 1
)
SELECT p.produto, d.descricao, p.unidade, p.pedido, p.item, p.emissao, p.fornecedor, p.razao_social,
    p.preco, p.quantidade, p.entregue, p.residuo_eliminado, p.aprovacao, p.cc
FROM ped p LEFT JOIN prod d USING (produto)`;

interface PrecoSql {
    produto: string;
    descricao: string | null;
    unidade: string | null;
    pedido: string;
    item: string;
    emissao: string;
    fornecedor: string;
    razao_social: string | null;
    preco: number | null;
    quantidade: number | null;
    entregue: number | null;
    residuo_eliminado: boolean | null;
    aprovacao: string | null;
    cc: string | null;
}

interface BasePrecos {
    geradoEm: string;
    catalogo: ProdutoPrecoRow[];
    grupos: Map<string, { nome: string; unidade: string; descricoes: Map<string, string | null>; compras: CompraPreco[] }>;
}

const montarBasePrecos = async (): Promise<BasePrecos> => {
    let linhas: PrecoSql[];
    try {
        linhas = await consultar<PrecoSql>(SQL_PRECOS);
    } catch (err) {
        if (naoExiste(err) && /pedidos_compra/.test(String((err as Error)?.message ?? err))) {
            throw new HttpsError("failed-precondition", "Nenhuma lista de pedidos de compra carregada ainda. Carregue em Cargas Financeiras → Pedidos de compra.");
        }
        logger.error("finComprasPrecos: falha na consulta", { err: String(err) });
        throw new HttpsError("internal", "Não foi possível consultar os preços no BigQuery.");
    }
    const grupos: BasePrecos["grupos"] = new Map();
    for (const l of linhas) {
        const preco = Number(l.preco ?? 0), quantidade = Number(l.quantidade ?? 0), aprovacao = l.aprovacao ?? "Liberado";
        if (!compraValida({ preco, quantidade, aprovacao, residuoEliminado: l.residuo_eliminado === true, entregue: Number(l.entregue ?? 0) })) continue;
        const chave = chaveProduto(l.produto, l.descricao);
        let g = grupos.get(chave);
        if (!g) {
            g = { nome: familiaDaDescricao(l.descricao) ?? l.produto, unidade: l.unidade ?? "", descricoes: new Map(), compras: [] };
            grupos.set(chave, g);
        }
        g.descricoes.set(l.produto, l.descricao);
        g.compras.push({
            produto: l.produto, pedido: l.pedido, item: l.item, emissao: l.emissao, fornecedor: l.fornecedor,
            fornecedorNome: (l.razao_social ?? "").trim() || l.fornecedor, preco, quantidade, cc: l.cc, aprovacao,
        });
    }
    const catalogo: ProdutoPrecoRow[] = [];
    for (const [chave, g] of grupos) {
        // Um código só: mostra a descrição completa (com tamanho); vários: a família.
        const nome = g.descricoes.size === 1 ? ([...g.descricoes.values()][0] ?? g.nome) : g.nome;
        const p = resumirProduto(chave, nome, g.unidade, g.compras);
        if (p) catalogo.push(paraLinhaProduto(p));
    }
    catalogo.sort((a, b) => b[6] - a[6]);
    return { geradoEm: new Date().toISOString(), catalogo, grupos };
};

const historicoDe = (base: BasePrecos, chave: string): HistoricoPreco => {
    const g = base.grupos.get(chave);
    if (!g) throw new HttpsError("not-found", "Produto não encontrado na lista de pedidos.");
    const fornecedores: HistoricoPreco["fornecedores"] = [];
    const idxF = new Map<string, number>();
    const codigos = [...g.descricoes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([codigo, descricao]) => ({ codigo, descricao }));
    const idxC = new Map(codigos.map((c, i) => [c.codigo, i]));
    const compras: CompraPrecoRow[] = [...g.compras]
        .sort((a, b) => a.emissao.localeCompare(b.emissao) || a.pedido.localeCompare(b.pedido))
        .map(c => {
            let f = idxF.get(c.fornecedor);
            if (f === undefined) { f = fornecedores.push({ codigo: c.fornecedor, nome: c.fornecedorNome }) - 1; idxF.set(c.fornecedor, f); }
            return [c.pedido, c.item, c.emissao, f, c.preco, c.quantidade, c.cc, c.aprovacao, idxC.get(c.produto) ?? 0];
        });
    const nome = codigos.length === 1 ? (codigos[0].descricao ?? g.nome) : g.nome;
    return { chave, nome, unidade: g.unidade, codigos, fornecedores, compras };
};

let cachePrecos: { base: BasePrecos; em: number } | null = null;

/** Sem `chave`: catálogo de preços. Com `chave`: histórico de compras daquele produto. */
export const finComprasPrecos = onCall({ region: "us-central1", timeoutSeconds: 120, memory: "1GiB" }, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "O usuário deve estar logado.");
    await assertAcessoFinanceiro(request.auth.uid);
    const forcar = request.data?.forcar === true;
    const chave = typeof request.data?.chave === "string" ? request.data.chave.slice(0, 300) : "";
    if (forcar || !cachePrecos || Date.now() - cachePrecos.em >= TTL_MS) {
        const inicio = Date.now();
        cachePrecos = { base: await montarBasePrecos(), em: Date.now() };
        logger.info("finComprasPrecos: base montada", { ms: Date.now() - inicio, produtos: cachePrecos.base.catalogo.length });
    }
    if (chave) return historicoDe(cachePrecos.base, chave);
    return { geradoEm: cachePrecos.base.geradoEm, catalogo: cachePrecos.base.catalogo };
});
