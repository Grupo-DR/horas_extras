/**
 * Indicadores da tela inicial da Auditoria de Ponto: aderência à cerca (geral e por centro de
 * custo) e batidas por faixa de horário do dia. Funções puras.
 *
 * Índice de aderência = batidas dentro ÷ (dentro + fora). Batidas sem avaliação de cerca
 * (sem GPS, ou local sem cerca confiável) não entram no índice — são contadas à parte.
 */
import { AuditedPunch } from './clockinTypes';

export type TimeBand = 'MADRUGADA' | 'MANHA' | 'TARDE' | 'NOITE';

export const TIME_BANDS: ReadonlyArray<{ id: TimeBand; label: string; hours: string; from: number; to: number }> = [
    { id: 'MADRUGADA', label: 'Madrugada', hours: '00h–06h', from: 0, to: 6 },
    { id: 'MANHA', label: 'Manhã', hours: '06h–12h', from: 6, to: 12 },
    { id: 'TARDE', label: 'Tarde', hours: '12h–18h', from: 12, to: 18 },
    { id: 'NOITE', label: 'Noite', hours: '18h–24h', from: 18, to: 24 },
];

/** Faixa do dia pela hora local da batida ("AAAA-MM-DDTHH:mm"). */
export const timeBandOf = (punchedAt: string): TimeBand => {
    const hour = Number(punchedAt.slice(11, 13));
    return (TIME_BANDS.find(b => hour >= b.from && hour < b.to) ?? TIME_BANDS[0]).id;
};

export interface AdherenceCounts {
    total: number;
    inside: number;
    outside: number;
    /** Sem avaliação de cerca: fora do índice. */
    notEvaluated: number;
    /** dentro ÷ (dentro + fora); null sem batidas avaliadas. */
    rate: number | null;
}

export interface CostCenterAdherence extends AdherenceCounts {
    costCenter: string;
}

export interface FenceAdherence extends AdherenceCounts {
    byTimeBand: Array<{ band: TimeBand; label: string; hours: string; count: number }>;
    /** Do CC com mais batidas para o com menos. */
    byCostCenter: CostCenterAdherence[];
}

const emptyCounts = (): AdherenceCounts => ({ total: 0, inside: 0, outside: 0, notEvaluated: 0, rate: null });

const count = (target: AdherenceCounts, punch: AuditedPunch) => {
    target.total++;
    if (punch.effectiveFence === 'INSIDE') target.inside++;
    else if (punch.effectiveFence === 'OUTSIDE') target.outside++;
    else target.notEvaluated++;
};

const withRate = <T extends AdherenceCounts>(c: T): T => {
    const evaluated = c.inside + c.outside;
    return { ...c, rate: evaluated ? c.inside / evaluated : null };
};

export const buildFenceAdherence = (audited: AuditedPunch[]): FenceAdherence => {
    const overall = emptyCounts();
    const bands = new Map<TimeBand, number>(TIME_BANDS.map(b => [b.id, 0]));
    const byCc = new Map<string, CostCenterAdherence>();

    audited.forEach(p => {
        count(overall, p);
        const band = timeBandOf(p.punchedAt);
        bands.set(band, (bands.get(band) ?? 0) + 1);
        const row = byCc.get(p.costCenter) ?? { costCenter: p.costCenter, ...emptyCounts() };
        count(row, p);
        byCc.set(p.costCenter, row);
    });

    return {
        ...withRate(overall),
        byTimeBand: TIME_BANDS.map(b => ({ band: b.id, label: b.label, hours: b.hours, count: bands.get(b.id) ?? 0 })),
        byCostCenter: [...byCc.values()].map(withRate).sort((a, b) => b.total - a.total || a.costCenter.localeCompare(b.costCenter)),
    };
};
