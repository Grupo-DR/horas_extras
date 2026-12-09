import { describe, expect, it } from 'vitest';
import {
  analiseVertical,
  classificarDiretoIndireto,
  computeDashboardGerencial,
  FinConsultaPayload,
  fmtDeltaPP,
  statusOfRatio,
  toneOfDesvio,
} from './gerencialEngine';

const samplePayload = (): FinConsultaPayload => ({
  cc: [
    ['3.0.1.001', '3011.01', 'Construtora', 'Regional 01'],
    ['3.0.2.001', '3021.01', 'Construtora', 'Regional 02'],
    ['3.0.9.999', '9999', 'Sede', 'Sede'], // excluído no dashboard
  ],
  conta: [
    ['3.1.1.01.000001', 'Receita Serviços', '00. RECEITA BRUTA', 'Faturamento', 'Receita'],
    ['3.1.2.01.000001', 'Impostos s/ Receita', '01. IMPOSTOS', 'Impostos', 'Impostos'],
    ['3.2.1.01.000001', 'Pessoal Direto', '02. CUSTO DIRETO', 'Despesa', 'Pessoal'],
    ['0.0.0.0.000001', 'Medição Obra', '0. MEDIÇÃO', 'Medição', 'Medição'],
  ],
  fato: {
    // Jan/2026 (202601) Regional 01:
    // Budget: Rec +1000, Imp -100, Cus -700 => Tot +200, ML = 200 / 900 = 22.22%
    // Real (Razão): Rec +1100, Imp -110, Cus -750 => Tot +240, ML = 240 / 990 = 24.24%
    // Real (Medição): Med +1200 (com sinal imp -1 no modo medicao => rImp = +110 se negativo no banco, aqui simulamos realImp=-110)
    // Regional 02 Budget: Rec +500, Cus -400
    // CC 9999 (excluído): Cus -9999 (não deve somar!)
    c: [0, 0, 0, 0, 0, 0, 0, 1, 1, 2],
    k: [0, 1, 2, 0, 1, 2, 3, 0, 2, 2],
    m: [202601, 202601, 202601, 202601, 202601, 202601, 202601, 202602, 202602, 202601],
    s: [1, 1, 1, 0, 0, 0, 0, 1, 1, 0],
    v: [1000, -100, -700, 1100, -110, -750, 1200, 500, -400, -9999],
  },
  meta: {
    versoes: [{ tipo: 'budget', ano: 2026, nome: 'Original', tipoForecast: null, revisao: null }],
    fontesCarregadas: ['dim_centro_custo', 'dim_conta', 'razao_totvs', 'budget'],
    fontesAusentes: ['medicoes_obra'],
    temMedicao: true,
    anosDisponiveis: [2026],
    geradoEm: '2026-12-03T22:00:00.000Z',
  },
});

describe('gerencialEngine', () => {
  it('calculates Margem Bruta, excludes CC 9999, and builds DRE by regional', () => {
    const res = computeDashboardGerencial(samplePayload(), {
      indicador: 'Margem Bruta',
      tipo: 'Budget',
      tipoCC: [],
      regional: [],
      anos: [2026],
      meses: [],
      receitaBase: 'faturamento',
    });

    // Cards fixos: Receita, Custos das obras, Custos da sede, Margem Bruta
    expect(res.cards.map(c => c.key)).toEqual(['RECEITA', 'CUSTO_OBRAS', 'CUSTO_SEDE', 'MARGEM']);
    const card = (key: string) => res.cards.find(c => c.key === key)!;
    // Receita real 1100 (Reg01) × Budget 1000 + 500 = 1500 → abaixo do plano
    expect(card('RECEITA').real).toBe(1100);
    expect(card('RECEITA').comp).toBe(1500);
    expect(card('RECEITA').tone).toBe('red');
    // Custo das obras real 750 × Budget 700 + 400 = 1100 → gastou menos: verde
    expect(card('CUSTO_OBRAS').real).toBe(750);
    expect(card('CUSTO_OBRAS').comp).toBe(1100);
    expect(card('CUSTO_OBRAS').tone).toBe('green');
    // Sede só tem o CC 9999, excluído do dashboard
    expect(card('CUSTO_SEDE').tone).toBe('gray');
    // Margem: real 240/990 × budget (1500 - 100 - 1100) / (1500 - 100) = 300/1400
    expect(card('MARGEM').real).toBeCloseTo(240 / 990, 6);
    expect(card('MARGEM').comp).toBeCloseTo(300 / 1400, 6);
    expect(card('MARGEM').format).toBe('pct');
    expect(card('MARGEM').tone).toBe('green');

    // CC 9999 (-9999) foi ignorado: custo real total é 750 (não 10749)
    const custoGroup = res.dre.groups.find(g => g.grupo === '02. CUSTO DIRETO')!;
    // Total column is index 3
    expect(custoGroup.cells[3].real).toBe(-750);
    expect(custoGroup.cells[3].comp).toBe(-1100); // -700 Reg01 + -400 Reg02
    expect(custoGroup.cells[3].tone).toBe('green'); // custo menor que o previsto

    // KPI topo da DRE: Receita Bruta / Faturamento
    expect(res.dre.kpiLabel).toBe('Receita Bruta / Faturamento');
    expect(res.dre.kpiCells[0].comp).toBe(1000);
    expect(res.dre.kpiCells[0].real).toBe(1100);

    // Evolução mensal tem Janeiro, Fevereiro e Total
    expect(res.monthly.map(m => m.label)).toEqual(['Janeiro', 'Fevereiro', 'Total']);
  });

  it('switches to Receita/Medições and uses Medição account when receitaBase=medicao', () => {
    const res = computeDashboardGerencial(samplePayload(), {
      indicador: 'Receita/Medições',
      tipo: 'Budget',
      tipoCC: [],
      regional: ['Regional 01'],
      anos: [2026],
      meses: [1],
      receitaBase: 'medicao',
    });

    const dr = res.cards.find(c => c.key === 'RECEITA')!;
    expect(dr.real).toBe(1200);
    expect(dr.comp).toBe(1000);
    expect(dr.atingimento).toBeCloseTo(1.2, 5);
    expect(res.dre.kpiLabel).toBe('Receita Bruta / Medição');
  });

  it('inverts status colors for Custos/Despesas (spending over budget is red, under 90% is blue)', () => {
    expect(statusOfRatio(1.05, true).tone).toBe('red');
    expect(statusOfRatio(0.97, true).tone).toBe('green');
    expect(statusOfRatio(0.92, true).tone).toBe('yellow');
    expect(statusOfRatio(0.85, true).tone).toBe('blue');

    expect(statusOfRatio(1.05, false).tone).toBe('blue');
    expect(statusOfRatio(0.85, false).tone).toBe('red');
    expect(fmtDeltaPP(0.025)).toBe('+2,5 p.p.');
    expect(fmtDeltaPP(-0.012)).toBe('-1,2 p.p.');
  });

  it('desvio da DRE só verde ou vermelho, com a mesma regra para receita, custo e resultado', () => {
    expect(toneOfDesvio(28_364_211, 32_093_182)).toBe('red'); // receita abaixo
    expect(toneOfDesvio(79_022_340, 61_186_271)).toBe('green'); // receita acima
    expect(toneOfDesvio(-2_208_260, -2_540_168)).toBe('green'); // custo menor
    expect(toneOfDesvio(-7_388_037, -6_932_064)).toBe('red'); // custo maior
    expect(toneOfDesvio(-642_176, 5_331_164)).toBe('red'); // resultado negativo × positivo previsto
    expect(toneOfDesvio(-9_388_421, -13_697_186)).toBe('green'); // sede gastou menos
    expect(toneOfDesvio(null, 1_264_352)).toBe('gray');
  });

  it('margem negativa que piora fica vermelha e o desvio sai em p.p. (não 499%)', () => {
    const p = samplePayload();
    // Jan Reg01: Budget custo -950 → margem (1000-100-950)/900 = -5,6%;
    // Real custo -1500 → margem (1100-110-1500)/990 = -51,5%
    p.fato.v[2] = -950;
    p.fato.v[5] = -1500;
    const res = computeDashboardGerencial(p, {
      indicador: 'Margem Bruta', tipo: 'Budget', tipoCC: [], regional: ['Regional 01'],
      anos: [2026], meses: [1], receitaBase: 'faturamento',
    });
    const jan = res.monthly.find(m => m.month === 1)!;
    expect(jan.desvBudget).toBeCloseTo(-510 / 990 - -50 / 900, 6);
    expect(jan.desvBudgetTone).toBe('red');
    const margem = res.cards.find(c => c.key === 'MARGEM')!;
    expect(margem.tone).toBe('red');
    expect(margem.atingimento).toBeNull(); // razão de margens negativas não é atingimento
  });

  it('evolução mensal de custo: gastar menos é verde', () => {
    const res = computeDashboardGerencial(samplePayload(), {
      indicador: 'Custos/Despesas', tipo: 'Budget', tipoCC: [], regional: ['Regional 01'],
      anos: [2026], meses: [1], receitaBase: 'faturamento',
    });
    const jan = res.monthly.find(m => m.month === 1)!;
    expect(jan.real).toBe(750);
    expect(jan.budget).toBe(700);
    expect(jan.desvBudgetTone).toBe('red'); // gastou 750 com 700 previstos
  });

  it('Sede e Gestão de Ativos na mesma coluna, com o nome conforme o filtro', () => {
    const p = samplePayload();
    p.cc.push(['1.0.0.001', '101.01', 'Sede', 'Sede'], ['5.0.0.001', '5001.01', 'Construtora', 'Gestão de Ativos']);
    // Jan, Real: Sede custo -300; Ativos custo -200
    p.fato.c.push(3, 4); p.fato.k.push(2, 2); p.fato.m.push(202601, 202601); p.fato.s.push(0, 0); p.fato.v.push(-300, -200);
    const base = { indicador: 'Margem Bruta' as const, tipo: 'Budget' as const, tipoCC: [], anos: [2026], meses: [], receitaBase: 'faturamento' as const };
    const custo = (regional: string[]) => {
      const res = computeDashboardGerencial(p, { ...base, regional });
      const g = res.dre.groups.find(x => x.grupo === '02. CUSTO DIRETO')!;
      return { titulo: res.dre.columns[2], real: g.cells[2].real };
    };
    expect(custo([])).toEqual({ titulo: 'Sede + Ativos', real: -500 });
    expect(custo(['Regional 01', 'Regional 02', 'Gestão de Ativos'])).toEqual({ titulo: 'Gestão de Ativos', real: -200 });
    expect(custo(['Regional 01', 'Sede'])).toEqual({ titulo: 'Sede', real: -300 });
  });

  it('ranking por CC DR e demonstrativo de uma obra só', () => {
    const p = samplePayload();
    p.cc[0][4] = 'Obra Teste 01';
    const base = { indicador: 'Margem Bruta' as const, tipo: 'Budget' as const, tipoCC: [], regional: [], anos: [2026], meses: [], receitaBase: 'faturamento' as const };
    const res = computeDashboardGerencial(p, base);
    // CC 9999 fica fora; as duas obras aparecem
    expect(res.ranking.map(r => r.ccdr)).toEqual(['3011.01', '3021.01']);
    const r1 = res.ranking[0];
    expect(r1.nome).toBe('Obra Teste 01');
    expect(r1.regional).toBe('Regional 01');
    expect(r1.receita).toMatchObject({ real: 1100, comp: 1000, tone: 'green' });
    expect(r1.receita.desvio).toBeCloseTo(1.1, 6);
    expect(r1.custo).toMatchObject({ real: 750, comp: 700, tone: 'red' }); // gastou mais
    expect(r1.margem.desvio).toBeCloseTo(240 / 990 - 200 / 900, 6); // diferença de margens
    const r2 = res.ranking[1];
    expect(r2.receita).toMatchObject({ real: null, comp: 500, tone: 'gray' });
    expect(res.rankingTotal.receita.comp).toBe(1500);

    const obra = computeDashboardGerencial(p, { ...base, ccdr: ['3011.01'] });
    const custo = obra.dre.groups.find(g => g.grupo === '02. CUSTO DIRETO')!;
    expect(custo.cells[3]).toMatchObject({ real: -750, comp: -700 });
  });
});

describe('analiseVertical (demonstrativo do centro de custo)', () => {
  const fat = { comp: 1000, real: 800, result: 0.8, tone: 'red' as const };

  it('calcula o % sobre o faturamento de cada lado, a diferença em R$ e a aderência', () => {
    // Custo previsto 300 de 1000 (−30%); real 280 de 800 (−35%): gastou menos em R$, mas pesou mais no faturamento.
    const av = analiseVertical({ comp: -300, real: -280, result: 0.93, tone: 'green' }, fat);
    expect(av.compPct).toBeCloseTo(-0.3);
    expect(av.realPct).toBeCloseTo(-0.35);
    expect(av.difPct).toBeCloseTo(-0.05);
    expect(av.aderente).toBe(false);
    expect(av.difRs).toBe(20);
    expect(av.difRsTone).toBe('green');
  });

  it('custo com peso menor que o previsto é aderente; diferença desprezível também', () => {
    expect(analiseVertical({ comp: -300, real: -200, result: null, tone: 'green' }, fat).aderente).toBe(true);
    expect(analiseVertical({ comp: -300, real: -239.8, result: null, tone: 'green' }, fat).aderente).toBe(true);
  });

  it('linha sem previsto conta como zero; sem faturamento não há %', () => {
    const av = analiseVertical({ comp: null, real: -80, result: null, tone: 'gray' }, fat);
    expect(av.compPct).toBe(0);
    expect(av.realPct).toBeCloseTo(-0.1);
    expect(av.aderente).toBe(false);
    expect(av.difRs).toBe(-80);
    expect(av.difRsTone).toBe('red');
    const semFat = analiseVertical({ comp: -10, real: -10, result: 1, tone: 'green' }, { comp: 0, real: null, result: null, tone: 'gray' });
    expect(semFat.compPct).toBeNull();
    expect(semFat.aderente).toBeNull();
    expect(semFat.difRs).toBe(0);
  });
});

describe('apenasAtivos (Centros de Custo)', () => {
  const filtros = {
    indicador: 'Margem Bruta' as const, tipo: 'Budget' as const, tipoCC: [], regional: [],
    anos: [2026], meses: [], receitaBase: 'faturamento' as const,
  };

  it('tira do ranking os CC DR inativos; sem status no payload, não filtra', () => {
    const semStatus = computeDashboardGerencial(samplePayload(), { ...filtros, apenasAtivos: true });
    expect(semStatus.temStatusCc).toBe(false);
    const todos = semStatus.ranking.map(r => r.ccdr);
    expect(todos).toContain('3021.01');

    const p = samplePayload();
    p.cc = p.cc.map(r => [r[0], r[1], r[2], r[3], null, r[1] === '3021.01' ? 'Inativo' : 'Ativo']);
    const ativos = computeDashboardGerencial(p, { ...filtros, apenasAtivos: true });
    expect(ativos.temStatusCc).toBe(true);
    expect(ativos.ranking.map(r => r.ccdr)).toEqual(todos.filter(c => c !== '3021.01'));
    // Sem a flag, os inativos continuam (Visão Gerencial não muda).
    expect(computeDashboardGerencial(p, filtros).ranking.map(r => r.ccdr)).toEqual(todos);
  });
});

describe('estrutura de custos (Análise de Dados)', () => {
  const filtros = {
    indicador: 'Margem Bruta' as const, tipo: 'Budget' as const, tipoCC: [], regional: [],
    anos: [2026], meses: [], receitaBase: 'faturamento' as const,
  };

  it('direto/indireto pela dimensão; sem marcação, pelo terceiro nível da conta', () => {
    expect(classificarDiretoIndireto('4.1.1.09.000030', 'Direto')).toBe('DIR');
    expect(classificarDiretoIndireto('4.1.2.01.000001', 'Indireto')).toBe('IND');
    expect(classificarDiretoIndireto('4.1.2.01.000001', null)).toBe('DIR');
    expect(classificarDiretoIndireto('4.1.1.01.000001', '')).toBe('IND');
    expect(classificarDiretoIndireto('5.1.1.01.000001', undefined)).toBe('IND');
  });

  it('separa diretos, indiretos e despesas da Sede e fecha com o resultado', () => {
    const p = samplePayload();
    p.cc.push(['3.0.0.100', '1000.01', 'Sede', 'Sede']);
    p.conta.push(
      ['4.1.1.01.000001', 'Salários', '02. MÃO DE OBRA', 'Despesa', 'Indireto'],
      ['4.1.2.01.000001', 'Salários', '02. MÃO DE OBRA', 'Despesa', 'Direto'],
    );
    // Regional 01, jan: indireto real −50 (budget −40); direto real −30. Sede: indireto real −20 (vira ADM).
    p.fato.c.push(0, 0, 0, 3);
    p.fato.k.push(4, 4, 5, 4);
    p.fato.m.push(202601, 202601, 202601, 202601);
    p.fato.s.push(0, 1, 0, 0);
    p.fato.v.push(-50, -40, -30, -20);

    const { estrutura } = computeDashboardGerencial(p, filtros);
    const linha = (key: string) => estrutura.linhas.find(l => l.key === key)!;
    // A conta 3.2.1 (tc2 "Pessoal") cai em indireto pelo número; soma com a 4.1.1.
    expect(linha('FAT')).toMatchObject({ comp: 1500, real: 1100 });
    expect(linha('IMP')).toMatchObject({ comp: -100, real: -110 });
    expect(linha('DIR')).toMatchObject({ comp: null, real: -30 });
    expect(linha('IND')).toMatchObject({ comp: -1140, real: -800 });
    expect(linha('ADM')).toMatchObject({ comp: null, real: -20 });
    expect(linha('RES').real).toBeCloseTo(1100 - 110 - 30 - 800 - 20);
    expect(linha('RES').real).toBeCloseTo(computeDashboardGerencial(p, filtros).dre.totalCells[3].real!);
    expect(linha('ADM').grupos!.map(g => g.grupo)).toEqual(['02. MÃO DE OBRA']);
    expect(estrutura.ccsSede).toEqual(['3.0.0.100']);
    expect(estrutura.mensal.map(m => m.month)).toEqual([1, 2]);
    expect(estrutura.mensal[0].ADM.real).toBe(-20);
  });
});
