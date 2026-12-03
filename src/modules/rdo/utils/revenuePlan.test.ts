import { describe, expect, it } from 'vitest';
import { ContractData, MonthlyBudgetEntry } from '../types';
import { applyRevenuePlan, applyRevenuePlanToMap, buildRevenueIndex, projectCc, yearRevenue } from './revenuePlan';

const entry = (id: string, startDate: string, endDate: string, budget = 1, forecast = 2): MonthlyBudgetEntry => ({
  id, name: id, startDate, endDate, budget, forecast, measured: 0,
});

const contract = (monthlyEntries: MonthlyBudgetEntry[]): ContractData => ({
  projectId: 'p1', contractValue: 0, contractStartDate: '', contractEndDate: '', monthlyEntries, addenda: [], updatedAt: '',
});

const index = buildRevenueIndex([
  { tipo: 'budget', cc: '3018.05', competencia: '2026-03', valor: 600 },
  { tipo: 'budget', cc: '3018.05', competencia: '2026-03', valor: 400 }, // soma das contas
  { tipo: 'budget', cc: '3018.05', competencia: '2026-04', valor: 300 },
  { tipo: 'forecast', cc: '3018.05', competencia: '2026-03', valor: 900 },
  { tipo: 'budget', cc: '3018.05', competencia: '2025-12', valor: 50 },
]);

describe('receita do Budget/Forecast nas obras', () => {
  it('liga a obra pelo código do nome', () => {
    expect(projectCc({ name: '3018.05 - CW58778/CW58773' })).toBe('3018.05');
  });

  it('o mês vai para o período que termina nele; mês sem valor fica com o digitado', () => {
    const r = applyRevenuePlan(contract([
      entry('mar', '2026-02-21', '2026-03-20'),
      entry('abr', '2026-03-21', '2026-04-20'),
      entry('mai', '2026-04-21', '2026-05-20', 7, 8),
    ]), '3018.05', index).monthlyEntries;
    expect(r.map(e => [e.id, e.budget, e.forecast])).toEqual([['mar', 1000, 900], ['abr', 300, 2], ['mai', 7, 8]]);
    expect(r.map(e => e.planSource)).toEqual([
      { budget: true, forecast: true },
      { budget: true, forecast: false },
      { budget: false, forecast: false },
    ]);
  });

  it('dois períodos terminando no mesmo mês dividem o valor', () => {
    const r = applyRevenuePlan(contract([entry('a', '2026-03-01', '2026-03-15'), entry('b', '2026-03-16', '2026-03-31')]), '3018.05', index);
    expect(r.monthlyEntries.map(e => e.budget)).toEqual([500, 500]);
  });

  it('obra sem nada no financeiro não muda; total do ano por tipo', () => {
    const cd = contract([entry('mar', '2026-02-21', '2026-03-20')]);
    expect(applyRevenuePlan(cd, '9999.01', index)).toBe(cd);
    expect(yearRevenue(index, '3018.05', 'budget', 2026)).toBe(1300);
    expect(yearRevenue(index, '3018.05', 'forecast', 2027)).toBeNull();
    const map = applyRevenuePlanToMap({ p1: cd }, [{ id: 'p1', name: '3018.05 - X' }], index);
    expect(map.p1.monthlyEntries[0].budget).toBe(1000);
  });
});
