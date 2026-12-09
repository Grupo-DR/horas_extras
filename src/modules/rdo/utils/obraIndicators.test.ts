import { describe, expect, it } from 'vitest';
import type { HistogramItem, RDOData, SCurveDoc, Team } from '../types';
import {
  agruparRdosPorObra, avaliar, calcularIndicadores, consolidar, financeiroAte, formatarDesvio,
  mesPadrao, mesesDisponiveis, recursosPrevistosAte, recursosRealizadosAte, recursosRealizadosPorMes, textoAnalise,
} from './obraIndicators';

const curva = (over: Partial<SCurveDoc> = {}): SCurveDoc => ({
  projectId: 'p1',
  startWeek: '2026-01-05',
  weekCount: 8,
  baselines: [
    { id: 'lb0', name: 'LB0', createdAt: '', fisico: {}, financeiro: { '2026-01-05': 100, '2026-01-26': 100, '2026-02-02': 100 } },
  ],
  realizado: { fisico: {}, financeiro: { '2026-01-05': 120, '2026-01-26': 90, '2026-02-02': 50 } },
  tendencia: { fisico: {}, financeiro: {} },
  updatedAt: '',
  ...over,
});

const hist = (category: HistogramItem['category'], name: string, plan: [string, number][]): HistogramItem => ({
  id: name, projectId: 'p1', category, name, normalizedName: name.toUpperCase(), peakQty: 0,
  sourceGroup: category === 'EQUIPAMENTOS' ? 'EQUIPMENT' : 'WORKFORCE',
  monthlyPlan: plan.map(([monthKey, quantity]) => ({ monthKey, monthLabel: monthKey, quantity })),
});

const rdo = (date: string, workforce: [string, number][], equipment: [string, number][] = [], teamId = 't1'): RDOData => ({
  id: `${date}-${teamId}`, teamId, date,
  workforce: workforce.map(([role, count]) => ({ role, count })) as RDOData['workforce'],
  equipment: equipment.map(([name, count]) => ({ name, count })) as RDOData['equipment'],
  activities: [], occurrences: [],
});

describe('avanço financeiro', () => {
  it('acumula previsto e realizado nas semanas que começam até o fim do mês', () => {
    expect(financeiroAte(curva(), '2026-01')).toEqual({ previsto: 200, realizado: 210, temBase: true });
    expect(financeiroAte(curva(), '2026-02')).toEqual({ previsto: 300, realizado: 260, temBase: true });
  });

  it('usa a linha de base vigente (a última revisão)', () => {
    const c = curva();
    c.baselines.push({ id: 'lb1', name: 'LB1', createdAt: '', fisico: {}, financeiro: { '2026-01-05': 300 } });
    expect(financeiroAte(c, '2026-01').previsto).toBe(300);
  });

  it('sem curva não tem base', () => {
    expect(financeiroAte(undefined, '2026-01')).toEqual({ previsto: 0, realizado: 0, temBase: false });
  });
});

describe('recursos', () => {
  const histograms = [
    hist('MAO_OBRA_DIRETA', 'Pedreiro', [['2026-01', 10], ['2026-02', 12]]),
    hist('MAO_OBRA_INDIRETA', 'Encarregado', [['2026-01', 2], ['2026-02', 2]]),
    hist('EQUIPAMENTOS', 'Escavadeira', [['2026-01', 3], ['2026-03', 4]]),
  ];

  it('soma o previsto do histograma até o mês', () => {
    expect(recursosPrevistosAte(histograms, '2026-02')).toEqual({ MOD: 22, MOI: 4, EQUIP: 3 });
  });

  it('realizado = efetivo médio diário de cada mês, somado mês a mês', () => {
    const rdos = [
      rdo('05/01/2026', [['Pedreiro', 8], ['Encarregado', 2]], [['Escavadeira', 2]]),
      rdo('05/01/2026', [['Pedreiro', 4]], [], 't2'), // outra turma no mesmo dia: soma no dia
      rdo('06/01/2026', [['Pedreiro', 10], ['Engenheiro Civil', 1]], [['Escavadeira', 4]]),
      rdo('02/02/2026', [['Servente', 6]]),
    ];
    const porMes = recursosRealizadosPorMes(rdos, histograms);
    // Jan: MOD (8+4+10)/2 = 11; MOI (2+1)/2 = 1,5 (Engenheiro pelo nome); Equip (2+4)/2 = 3
    expect(porMes.get('2026-01')).toEqual({ MOD: 11, MOI: 1.5, EQUIP: 3 });
    expect(recursosRealizadosAte(porMes, '2026-02')).toEqual({ MOD: 17, MOI: 1.5, EQUIP: 3 });
    expect(recursosRealizadosAte(porMes, '2026-01').MOD).toBe(11);
  });

  it('a função cadastrada no histograma manda na classificação', () => {
    const h = [hist('MAO_OBRA_DIRETA', 'TECNICO DE CAMPO', [['2026-01', 1]])];
    const porMes = recursosRealizadosPorMes([rdo('05/01/2026', [['Técnico de Campo', 3]])], h);
    expect(porMes.get('2026-01')).toEqual({ MOD: 3, MOI: 0, EQUIP: 0 });
  });
});

describe('status e consolidado', () => {
  it('financeiro acima é bom; recursos abaixo é bom', () => {
    expect(avaliar('FINANCEIRO', 100, 105.37, true).ok).toBe(true);
    expect(avaliar('FINANCEIRO', 100, 99, true).ok).toBe(false);
    expect(avaliar('MOI', 96, 83, true).ok).toBe(true);
    expect(avaliar('EQUIP', 208, 230, true).ok).toBe(false);
    expect(avaliar('MOD', 0, 10, false).ok).toBeNull();
  });

  it('exemplo do relatório: 5,37% acima no financeiro e 13,54% abaixo na MOI', () => {
    const fin = avaliar('FINANCEIRO', 13828214.10, 14570570.51, true);
    expect(formatarDesvio(fin.desvio)).toBe('+5,37%');
    expect(textoAnalise('FINANCEIRO', fin)).toMatch(/^5,37% acima do previsto\. Previsto Acumulado R\$\s13\.828\.214,10 e Realizado Acumulado R\$\s14\.570\.570,51\.$/);
    expect(textoAnalise('MOI', avaliar('MOI', 96, 83, true))).toBe('13,54% abaixo do previsto. Previsto Acumulado 96 homem/mês e Realizado Acumulado 83 homem/mês.');
  });

  it('consolida só as obras com base no indicador', () => {
    const teams: Team[] = [{ id: 't1', projectId: 'p1', name: 'A', createdAt: '' }, { id: 't9', projectId: 'p2', name: 'B', createdAt: '' }];
    const rdos = [rdo('05/01/2026', [['Pedreiro', 10]]), rdo('05/01/2026', [['Pedreiro', 50]], [], 't9')];
    const { obras, consolidado } = calcularIndicadores({
      projectIds: ['p1', 'p2'],
      curves: new Map([['p1', curva()]]),
      histograms: new Map([['p1', [hist('MAO_OBRA_DIRETA', 'Pedreiro', [['2026-01', 8]])]]]),
      rdosPorObra: agruparRdosPorObra(rdos, teams),
      monthKey: '2026-01',
    });
    expect(obras[1].indicadores.MOD).toMatchObject({ realizado: 50, temBase: false, ok: null });
    expect(consolidado.MOD).toMatchObject({ previsto: 8, realizado: 10, ok: false });
    expect(consolidado.FINANCEIRO).toMatchObject({ previsto: 200, realizado: 210, ok: true });
    expect(consolidar([]).EQUIP.temBase).toBe(false);
  });
});

describe('meses', () => {
  it('lista os meses com dado e escolhe o mês corrente (ou o último antes dele)', () => {
    const meses = mesesDisponiveis([curva()], [hist('MAO_OBRA_DIRETA', 'X', [['2026-04', 1]])], [rdo('10/12/2025', [])]);
    expect(meses).toEqual(['2025-12', '2026-01', '2026-02', '2026-04']);
    expect(mesPadrao(meses, new Date(2026, 2, 15))).toBe('2026-02');
    expect(mesPadrao(meses, new Date(2025, 0, 1))).toBe('2025-12');
  });
});
