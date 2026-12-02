import { describe, expect, it } from 'vitest';
import { Project, RDOData } from '../types';
import { budgetDoPeriodo, ehDiaUtil, montarPlanilha } from './planningSheet';

const project: Project = {
  id: 'p1', name: 'Obra', createdAt: '', services: [{ code: 'S1', scope: 'Serviço', unit: 'm', value: 100 }],
};
const rdo = (date: string, teamId: string, quantity: number): RDOData => ({
  id: `${date}-${teamId}`, teamId, date, workforce: [], equipment: [], occurrences: [],
  activities: [{ description: 'x', status: 'DONE', code: 'S1', quantity }],
});
// Período de 21/02/2026 (sábado) a 06/03/2026 (sexta): 10 dias úteis.
const periodo = {
  startDate: '2026-02-21', endDate: '2026-03-06', budget: 50_000,
  teamAllocations: [{ teamId: 'A', budgetPct: 0, forecastPct: 0, budgetValue: 20_000 }],
};
const planejado = new Map([['A_2026-02-23', 3000], ['B_2026-02-23', 1000], ['A_2026-03-05', 2500]]);
const planejadoDe = (teamId: string, iso: string) => planejado.get(`${teamId}_${iso}`) ?? 0;
const hoje = new Date(2026, 1, 25); // 25/02/2026

describe('planilha do planejamento', () => {
  it('dia útil é de segunda a sexta', () => {
    expect(ehDiaUtil('2026-02-21')).toBe(false); // sábado
    expect(ehDiaUtil('2026-02-23')).toBe(true);  // segunda
  });

  it('budget: rateio da turma; em todas as turmas sem rateio, o total do período', () => {
    expect(budgetDoPeriodo(periodo, ['A'], false)).toEqual({ valor: 20_000, fonte: 'RATEIO' });
    expect(budgetDoPeriodo(periodo, ['B'], false)).toEqual({ valor: 0, fonte: 'SEM_BUDGET' });
    expect(budgetDoPeriodo({ ...periodo, teamAllocations: [] }, ['A', 'B'], true)).toEqual({ valor: 50_000, fonte: 'PERIODO' });
  });

  it('monta os dias do período com budget nos dias úteis, planejado e real dos RDOs', () => {
    const p = montarPlanilha({
      periodo, teamIds: ['A'], todasAsTurmas: false, planejadoDe, project, hoje,
      rdos: [rdo('23/02/2026', 'A', 25), rdo('23/02/2026', 'B', 99), rdo('24/02/2026', 'A', 10), rdo('10/03/2026', 'A', 5)],
    });
    expect(p.dias).toHaveLength(14);
    expect(p.diasUteis).toBe(10);
    expect(p.semanas[0][0].iso).toBe('2026-02-16'); // a grade começa na segunda
    const seg = p.dias.find(d => d.iso === '2026-02-23')!;
    expect(seg).toMatchObject({ budget: 2000, planejado: 3000, real: 2500, rdos: 1, saldoPlanejado: -500, saldoBudget: 500 });
    expect(p.dias.find(d => d.iso === '2026-02-21')).toMatchObject({ budget: 0, real: 0 }); // sábado passado sem RDO
    expect(p.dias.find(d => d.iso === '2026-03-05')).toMatchObject({ planejado: 2500, real: null, saldoPlanejado: null }); // futuro
  });

  it('totais: budget e planejado do período; saldos só até hoje', () => {
    const p = montarPlanilha({ periodo, teamIds: ['A'], todasAsTurmas: false, planejadoDe, project, hoje, rdos: [rdo('23/02/2026', 'A', 25)] });
    expect(p.totais.budget).toBeCloseTo(20_000, 6);
    expect(p.totais.planejado).toBe(5500);
    expect(p.totais.real).toBe(2500);
    expect(p.totais.saldoPlanejado).toBe(2500 - 3000);
    // Até 25/02: dias úteis 23, 24 e 25 → budget 6.000.
    expect(p.totais.saldoBudget).toBeCloseTo(2500 - 6000, 6);
  });

  it('todas as turmas somam o planejado e o real de cada turma', () => {
    const p = montarPlanilha({
      periodo, teamIds: ['A', 'B'], todasAsTurmas: true, planejadoDe, project, hoje,
      rdos: [rdo('23/02/2026', 'A', 25), rdo('23/02/2026', 'B', 10)],
    });
    expect(p.fonteBudget).toBe('RATEIO');
    expect(p.dias.find(d => d.iso === '2026-02-23')).toMatchObject({ planejado: 4000, real: 3500, rdos: 2 });
  });
});
