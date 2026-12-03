/**
 * Obras (RDO Online): receita bruta mensal do Budget e do Forecast vigentes, por obra (CC DR),
 * lida do lakehouse financeiro (fin_bronze.budget / fin_bronze.forecast + plano_versoes).
 * Só leitura. Quem tem o RDO Online (ou é super admin) pode consultar.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import { bigquery, DATASET_BRONZE, LOCATION } from "./financeiro";

const MAX_CCS = 200;
/** Grupo da receita bruta no plano de contas do Budget/Forecast ("00. RECEITA BRUTA"). */
const PREFIXO_RECEITA = "00.";
const TIPOS = ["budget", "forecast"] as const;
type TipoPlano = typeof TIPOS[number];

interface LinhaReceita {
    tipo: TipoPlano;
    cc: string;
    competencia: string;
    valor: number;
}

interface VersaoVigente {
    tipo: TipoPlano;
    ano: number;
    nome: string;
    tipoForecast: string | null;
    revisao: number | null;
}

const assertAcessoObras = async (uid: string) => {
    const snap = await admin.firestore().collection("user_profiles").doc(uid).get();
    const p = snap.data();
    const rdo = p?.modules?.construction_rdo;
    if (p?.isSuperAdmin === true || rdo?.enabled === true) return;
    throw new HttpsError("permission-denied", "Sem acesso ao RDO Online.");
};

const tabelaNaoExiste = (err: unknown) => /not found/i.test(String((err as Error)?.message ?? err));

export const obrasReceitaPlano = onCall({ region: "us-central1", timeoutSeconds: 60 }, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Faça login.");
    await assertAcessoObras(request.auth.uid);

    const ccs = Array.isArray(request.data?.ccs)
        ? [...new Set((request.data.ccs as unknown[]).map(c => String(c ?? "").trim()).filter(Boolean))]
        : [];
    if (ccs.length === 0) return { linhas: [], versoes: [], semDados: [] };
    if (ccs.length > MAX_CCS) throw new HttpsError("invalid-argument", `No máximo ${MAX_CCS} obras por consulta.`);

    const linhas: LinhaReceita[] = [];
    const semDados: TipoPlano[] = [];
    for (const tipo of TIPOS) {
        try {
            const [rows] = await bigquery.query({
                location: LOCATION,
                query: `
                    SELECT p.cc_dr AS cc, p.competencia, SUM(p.valor) AS valor
                    FROM \`${DATASET_BRONZE}.${tipo}\` p
                    JOIN \`${DATASET_BRONZE}.plano_versoes\` v ON v.versao_id = p.versao_id
                    WHERE v.vigente AND v.tipo = @tipo
                      AND STARTS_WITH(p.grupo, @receita)
                      AND p.cc_dr IN UNNEST(@ccs)
                    GROUP BY cc, competencia`,
                params: { tipo, receita: PREFIXO_RECEITA, ccs },
            });
            rows.forEach((r: { cc: string; competencia: string; valor: unknown }) =>
                linhas.push({ tipo, cc: r.cc, competencia: r.competencia, valor: Number(r.valor) || 0 }));
        } catch (err) {
            // Tabela ainda não criada = nenhuma carga desse tipo feita.
            if (tabelaNaoExiste(err)) { semDados.push(tipo); continue; }
            logger.error("obrasReceitaPlano: falha na consulta", { tipo, err: String(err) });
            throw new HttpsError("internal", "Não foi possível consultar o Budget/Forecast.");
        }
    }

    let versoes: VersaoVigente[] = [];
    try {
        const [rows] = await bigquery.query({
            location: LOCATION,
            query: `
                SELECT tipo, ano, nome, tipo_forecast, revisao
                FROM \`${DATASET_BRONZE}.plano_versoes\`
                WHERE vigente
                ORDER BY ano, tipo`,
        });
        versoes = rows.map((r: { tipo: TipoPlano; ano: unknown; nome: string; tipo_forecast: string | null; revisao: unknown }) => ({
            tipo: r.tipo,
            ano: Number(r.ano),
            nome: r.nome,
            tipoForecast: r.tipo_forecast ?? null,
            revisao: r.revisao === null || r.revisao === undefined ? null : Number(r.revisao),
        }));
    } catch (err) {
        if (!tabelaNaoExiste(err)) logger.warn("obrasReceitaPlano: versões indisponíveis", { err: String(err) });
    }

    return { linhas, versoes, semDados };
});
