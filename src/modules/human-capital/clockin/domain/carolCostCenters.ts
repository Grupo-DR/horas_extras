import { CC_MAP, getCCRegional, normalizeCC } from '../../data/ccMaster';
import { ClockinCostCenterMapping, ClockinPunch } from './clockinTypes';

/** De-para CC da Carol (normalizado) → CC do Capital Humano (ccNorm do CC_MASTER). */
export type CarolCostCenterMap = Record<string, string>;

/**
 * De-para padrão: códigos que a Carol usa e que não batem com o TOTVS RM. Pode ser ajustado em
 * Configurações (coleção hc_clockin_cc_map), que tem prioridade. Só a Auditoria de Ponto traduz —
 * o CC_MASTER (horas extras, headcount) não muda. Padrão das obras: 20xx → 30xx.01.
 * Conferido contra a base salarial do RM (jan/2026): nº de pessoas por CC compatível.
 */
export const DEFAULT_CAROL_CC_MAP: CarolCostCenterMap = {
    '1002': '300001', // 3000.01 Gestão de Ativos
    '1003': '10301',  // 103.01 Comercial
    '1004': '10401',  // 104.01 Capital Humano
    '1005': '10501',  // 105.01 SSMA (Saúde e Segurança)
    '2028': '302801', // 3028.01 Obras Civis Regional 01
    // Inferidos pelo padrão + RM, não confirmados pelo RH:
    '2027': '302701', // 3027.01 VLI TC IBAMA — 1 pessoa na Carol e 1 chapa no RM (afastada em 2024)
    '2045': '304501'  // 3045.01 Rumo Pátio Catanduva - Catiguá
};

/** Nome exibido na auditoria quando o do CC_MASTER não descreve o que a Carol agrupa. */
const CLOCKIN_CC_LABELS: Record<string, string> = {
    // A Carol junta 101.01 (Adm. Financeiro) e 106.01 (Suprimentos) no 1001.
    '1001': 'ADMINISTRATIVO (CONTÁBIL / FINANCEIRO / SUPRIMENTOS)'
};

export interface ResolvedCostCenter {
    /** CC usado no portal (TOTVS quando há equivalência). */
    costCenter: string;
    /** CC como veio da Carol, normalizado. */
    carolCostCenter: string;
    /** Existe no CC_MASTER. */
    known: boolean;
}

export const resolveCarolCostCenter = (raw: string, map: CarolCostCenterMap = DEFAULT_CAROL_CC_MAP): ResolvedCostCenter => {
    const carolCostCenter = normalizeCC(raw.trim());
    const costCenter = map[carolCostCenter] ?? carolCostCenter;
    return { costCenter, carolCostCenter, known: !!CC_MAP[costCenter] };
};

/** De-para vigente: o padrão com os ajustes feitos em Configurações por cima. */
export const buildCostCenterMap = (mappings: ClockinCostCenterMapping[]): CarolCostCenterMap => ({
    ...DEFAULT_CAROL_CC_MAP,
    ...Object.fromEntries(mappings.map(m => [normalizeCC(m.carolCode), normalizeCC(m.costCenter)])),
});

/**
 * Reaplica o de-para às batidas (pelo CC da Carol guardado em cada uma). Assim um ajuste em
 * Configurações vale também para batidas já importadas, sem reimportar.
 */
export const applyCostCenterMap = <T extends ClockinPunch>(punches: T[], map: CarolCostCenterMap): T[] =>
    punches.map(p => {
        const { costCenter } = resolveCarolCostCenter(p.carolCostCenter, map);
        return costCenter === p.costCenter ? p : { ...p, costCenter, regional: costCenter ? getCCRegional(costCenter) : 'Outros' };
    });


/** Nome do CC na auditoria, com aviso quando não existe no cadastro TOTVS. */
export const getClockinCCName = (costCenter: string): string => {
    if (CLOCKIN_CC_LABELS[costCenter]) return CLOCKIN_CC_LABELS[costCenter];
    if (CC_MAP[costCenter]) return CC_MAP[costCenter].name;
    // Código antigo do RM ("2019"): nome da obra 3019.xx correspondente.
    const oldCode = /^20(\d{2})$/.exec(costCenter);
    if (oldCode) {
        const obra = Object.values(CC_MAP).find(c => c.ccNorm.startsWith(`30${oldCode[1]}`));
        if (obra) return `${obra.name} (código antigo do RM)`;
    }
    return costCenter ? 'CC não cadastrado no TOTVS' : 'Sem CC';
};
