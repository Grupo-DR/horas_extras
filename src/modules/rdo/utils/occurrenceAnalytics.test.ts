import { describe, expect, it } from 'vitest';
import { OccurrenceFact } from '../src/analytics/types/analyticsTypes';
import {
  buildClassificationRanking,
  buildDailyPressureByDate,
  buildMonthPressureCalendar,
  normalizeEligibility,
  pressureIntensityLevel,
  sortOccurrenceFacts,
  summarizeOccurrences,
} from './occurrenceAnalytics';

const makeFact = (overrides: Partial<OccurrenceFact>): OccurrenceFact => ({
  projectId: 'p1',
  rdoId: 'rdo-1',
  teamId: 't1',
  occurrenceIndex: 0,
  date: '30/11/2026',
  description: 'Q 100 08:47 ao 09:10',
  category: '',
  impactMinutes: 60,
  impactHours: 1,
  eligibility: 'Não Classificado',
  status: 'DURACAO_CALCULADA',
  ...overrides,
});

describe('occurrenceAnalytics', () => {
  const registered = new Set(['Atividade paralisada - Chuva', 'Atividade paralisada - Treinamento Contratante']);

  it('normalizes legacy and current eligibility labels consistently', () => {
    expect(normalizeEligibility('POTENCIAL_PLEITO')).toBe('Contratante');
    expect(normalizeEligibility('Contratante')).toBe('Contratante');
    expect(normalizeEligibility('RISCO_CONTRATADA')).toBe('Contratada');
    expect(normalizeEligibility('Contratada')).toBe('Contratada');
    expect(normalizeEligibility('Força maior')).toBe('Força maior');
    expect(normalizeEligibility('REQUER_ANALISE')).toBe('Não Classificado');
    expect(normalizeEligibility(undefined)).toBe('Não Classificado');
  });

  it('sorts DD/MM/YYYY dates chronologically instead of lexicographically', () => {
    const facts = [
      makeFact({ rdoId: 'r1', date: '30/11/2026' }),
      makeFact({ rdoId: 'r2', date: '02/12/2026' }),
      makeFact({ rdoId: 'r3', date: '15/10/2026' }),
    ];

    const desc = sortOccurrenceFacts(facts, 'date', 'desc', registered, new Map());
    expect(desc.map(f => f.date)).toEqual(['02/12/2026', '30/11/2026', '15/10/2026']);

    const asc = sortOccurrenceFacts(facts, 'date', 'asc', registered, new Map());
    expect(asc.map(f => f.date)).toEqual(['15/10/2026', '30/11/2026', '02/12/2026']);
  });

  it('summarizes hours and counts by responsibility and classification status', () => {
    const facts = [
      makeFact({ rdoId: 'r1', category: 'Atividade paralisada - Treinamento Contratante', impactHours: 4, eligibility: 'POTENCIAL_PLEITO' }),
      makeFact({ rdoId: 'r2', category: 'Atividade paralisada - Chuva', impactHours: 2, eligibility: 'Força maior' }),
      makeFact({ rdoId: 'r3', category: '', impactHours: 4, eligibility: 'Não Classificado' }),
      makeFact({ rdoId: 'r4', category: 'Texto legado fora do cadastro', impactHours: 0, status: 'SEM_DURACAO_EXPLICITA', eligibility: 'Contratada' }),
    ];

    const summary = summarizeOccurrences(facts, registered);
    expect(summary.totalCount).toBe(4);
    expect(summary.totalHours).toBe(10);
    expect(summary.classifiedCount).toBe(2);
    expect(summary.unclassifiedCount).toBe(2);
    expect(summary.unclassifiedHours).toBe(4);
    expect(summary.classifiedPercent).toBe(50);
    expect(summary.withoutDurationCount).toBe(1);
    expect(summary.byEligibility['Contratante']).toEqual({ eligibility: 'Contratante', count: 1, hours: 4, pctHours: 40 });
    expect(summary.byEligibility['Força maior']).toEqual({ eligibility: 'Força maior', count: 1, hours: 2, pctHours: 20 });
    expect(summary.byEligibility['Contratada'].count).toBe(1);
  });

  it('builds stacked classification ranking and supports hiding unclassified rows', () => {
    const facts = [
      makeFact({ rdoId: 'r1', category: '', impactHours: 10, eligibility: 'Não Classificado' }),
      makeFact({ rdoId: 'r2', category: 'Atividade paralisada - Treinamento Contratante', impactHours: 3, eligibility: 'Contratante' }),
      makeFact({ rdoId: 'r3', category: 'Atividade paralisada - Treinamento Contratante', impactHours: 2, eligibility: 'Contratada' }),
      makeFact({ rdoId: 'r4', category: 'Atividade paralisada - Chuva', impactHours: 5, eligibility: 'Força maior' }),
    ];

    const full = buildClassificationRanking(facts, registered, { hideUnclassified: false });
    expect(full).toHaveLength(3);
    expect(full[0].name).toBe('Não classificada');
    expect(full[0].totalHours).toBe(10);

    const hidden = buildClassificationRanking(facts, registered, { hideUnclassified: true });
    expect(hidden).toHaveLength(2);
    expect(hidden[0].name).toBe('Atividade paralisada - Treinamento Contratante');
    expect(hidden[0].totalHours).toBe(5);
    expect(hidden[0].contratanteHours).toBe(3);
    expect(hidden[0].contratadaHours).toBe(2);
    expect(hidden[0].pctHours).toBeCloseTo(50, 1);
    expect(hidden[0].avgHours).toBe(2.5);

    const byCount = buildClassificationRanking(facts, registered, { hideUnclassified: true, sortBy: 'count' });
    expect(byCount[0].name).toBe('Atividade paralisada - Treinamento Contratante');
    expect(byCount[0].count).toBe(2);
  });

  it('builds daily pressure map and Mon-Sun monthly calendar correctly', () => {
    const facts = [
      makeFact({ rdoId: 'r1', date: '10/11/2026', category: 'Atividade paralisada - Chuva', impactHours: 1.5, eligibility: 'Força maior' }),
      makeFact({ rdoId: 'r2', date: '10/11/2026', category: 'Atividade paralisada - Treinamento Contratante', impactHours: 2.5, eligibility: 'Contratante' }),
      makeFact({ rdoId: 'r3', date: '25/11/2026', category: '', impactHours: 0.5, eligibility: 'Não Classificado' }),
      makeFact({ rdoId: 'r4', date: '02/12/2026', category: 'Atividade paralisada - Chuva', impactHours: 3, eligibility: 'Força maior' }),
    ];

    const { byDate, availableMonths } = buildDailyPressureByDate(facts, registered);
    expect(availableMonths).toEqual(['2026-12', '2026-11']);

    const nov = buildMonthPressureCalendar('2026-11', byDate);
    expect(nov.totalHours).toBe(4.5);
    expect(nov.totalCount).toBe(3);
    expect(nov.daysWithImpact).toBe(2);
    expect(nov.maxDayHours).toBe(4);
    expect(nov.maxDayCount).toBe(2);
    expect(nov.peakDay?.iso).toBe('2026-11-10');
    expect(nov.weeks.every(w => w.length === 7)).toBe(true);

    expect(pressureIntensityLevel(0, 4)).toBe(0);
    expect(pressureIntensityLevel(0.5, 4)).toBe(1);
    expect(pressureIntensityLevel(2, 4)).toBe(2);
    expect(pressureIntensityLevel(3, 4)).toBe(3);
    expect(pressureIntensityLevel(4, 4)).toBe(4);
  });
});
