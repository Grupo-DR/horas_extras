import { describe, expect, it } from 'vitest';
import { AuditedPunch, ClockinFenceStatus } from './clockinTypes';
import { buildFenceAdherence, timeBandOf } from './fenceAdherence';
import { makePunch } from './clockinTestUtils';

const audited = (costCenter: string, punchedAt: string, effectiveFence: ClockinFenceStatus): AuditedPunch => ({
    ...makePunch({ costCenter, punchedAt, date: punchedAt.slice(0, 10) }),
    alerts: [], effectiveFence, fenceSource: 'SITE', effectiveDistance: null, worstSeverity: null, rm: null, expectedCostCenters: null,
});

describe('aderência à cerca', () => {
    it('classifica a batida na faixa do dia', () => {
        expect(timeBandOf('2026-11-10T00:00')).toBe('MADRUGADA');
        expect(timeBandOf('2026-11-10T05:59')).toBe('MADRUGADA');
        expect(timeBandOf('2026-11-10T06:00')).toBe('MANHA');
        expect(timeBandOf('2026-11-10T12:00')).toBe('TARDE');
        expect(timeBandOf('2026-11-10T18:30')).toBe('NOITE');
        expect(timeBandOf('2026-11-10T23:59')).toBe('NOITE');
    });

    it('índice = dentro ÷ (dentro + fora); sem avaliação fica fora do índice', () => {
        const r = buildFenceAdherence([
            audited('301903', '2026-11-10T07:00', 'INSIDE'),
            audited('301903', '2026-11-10T17:00', 'INSIDE'),
            audited('301903', '2026-11-10T19:00', 'OUTSIDE'),
            audited('10401', '2026-11-10T08:00', 'NOT_EVALUATED'),
            audited('10401', '2026-11-10T02:00', 'INSIDE'),
        ]);
        expect(r).toMatchObject({ total: 5, inside: 3, outside: 1, notEvaluated: 1, rate: 0.75 });
        expect(r.byTimeBand.map(b => b.count)).toEqual([1, 2, 1, 1]);
        expect(r.byCostCenter).toEqual([
            { costCenter: '301903', total: 3, inside: 2, outside: 1, notEvaluated: 0, rate: 2 / 3 },
            { costCenter: '10401', total: 2, inside: 1, outside: 0, notEvaluated: 1, rate: 1 },
        ]);
    });

    it('sem batidas avaliadas, o índice fica vazio', () => {
        expect(buildFenceAdherence([audited('1', '2026-11-10T07:00', 'NOT_EVALUATED')]).rate).toBeNull();
        expect(buildFenceAdherence([]).rate).toBeNull();
    });
});
