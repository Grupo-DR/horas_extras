import { describe, expect, it } from 'vitest';
import type { RDOData } from '../../../types';
import type { DimensionImportResult, DimensionItem } from '../types/analyticsTypes';
import { buildMonthlyResourceFacts } from './resourcesMonthlyEngine';

const item = (over: Partial<DimensionItem> = {}): DimensionItem => ({
  name: 'Caminhão Toco', normalizedName: 'CAMINHAO TOCO', rdoEquivalent: 'Caminhão Toco', rdoEquivalentNormalized: 'CAMINHAO TOCO',
  group: 'EQUIP', monthlyUnitCost: 1000, hasMissingCost: false, hasMissingGroup: false,
  monthlyPlan: [
    { monthKey: '2026-06', monthLabel: 'Jun/2026', quantity: 1 },
    { monthKey: '2026-07', monthLabel: 'Jul/2026', quantity: 1 },
  ],
  ...over,
});

const dims = (items: DimensionItem[]): DimensionImportResult => ({
  items, holidays: [], metadata: {},
  months: [{ monthKey: '2026-06', monthLabel: 'Jun/2026' }, { monthKey: '2026-07', monthLabel: 'Jul/2026' }],
  totalRows: items.length, successCount: items.length, errorCount: 0, errors: [], warnings: [], importedAt: '',
} as DimensionImportResult);

const rdo = (date: string): RDOData => ({
  id: date, teamId: 't1', date,
  workforce: [], equipment: [{ name: 'Caminhão Toco', count: 1 }],
  activities: [{ description: 'Transporte', status: 'DONE', quantity: 1 }], occurrences: [],
} as unknown as RDOData);

describe('buildMonthlyResourceFacts', () => {
  it('inclui os meses com RDO depois do último mês do plano das dimensões', () => {
    // 15/07/2026 e 15/09/2026 são quartas-feiras.
    const { facts } = buildMonthlyResourceFacts({ projectId: 'p1', rdos: [rdo('15/07/2026'), rdo('15/09/2026')], dimensions: dims([item()]) });
    const meses = [...new Set(facts.map(f => f.monthKey))].sort();
    expect(meses).toEqual(['2026-06', '2026-07', '2026-09']);
    const setembro = facts.filter(f => f.monthKey === '2026-09' && f.realizedAverageQty > 0);
    expect(setembro).toHaveLength(1);
    expect(setembro[0]).toMatchObject({ group: 'EQUIP', plannedQty: 0, status: 'REALIZADO_FORA_DO_PLANEJAMENTO' });
  });

  it('apontamento fora da vigência do item aparece como realizado fora do planejamento', () => {
    const { facts } = buildMonthlyResourceFacts({
      projectId: 'p1', rdos: [rdo('15/07/2026')], dimensions: dims([item({ iStart: '2026-06-01', iEnd: '2026-06-30' })]),
    });
    const julho = facts.filter(f => f.monthKey === '2026-07');
    expect(julho.find(f => f.plannedQty === 1)?.realizedAverageQty).toBe(0);
    expect(julho.find(f => f.status === 'REALIZADO_FORA_DO_PLANEJAMENTO')).toMatchObject({ group: 'EQUIP' });
  });

  it('respeita a lista de meses quando informada', () => {
    const { facts } = buildMonthlyResourceFacts({ projectId: 'p1', rdos: [rdo('15/09/2026')], dimensions: dims([item()]), monthKeys: ['2026-06'] });
    expect([...new Set(facts.map(f => f.monthKey))]).toEqual(['2026-06']);
  });
});
