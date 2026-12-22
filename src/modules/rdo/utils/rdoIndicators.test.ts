import { describe, expect, it } from 'vitest';
import type { RDOData, Team } from '../types';
import { calcularIndicadoresRdo, chaveDia, classificarClima, mesesDoIntervalo } from './rdoIndicators';

const teams = [
  { id: 't1', projectId: 'p1' }, { id: 't2', projectId: 'p1' }, { id: 't3', projectId: 'p2' },
] as Team[];

const rdo = (over: Partial<RDOData> & { date: string; teamId?: string }): RDOData => ({
  id: `${over.date}-${over.teamId ?? 't1'}-${Math.random()}`,
  teamId: 't1', workforce: [], equipment: [], activities: [], occurrences: [],
  ...over,
} as RDOData);

const base = { teams, de: '2026-11', ate: '2026-12', classificacoes: ['Chuva', 'Falta de liberação'] };

describe('indicadores dos RDOs', () => {
  it('datas e meses', () => {
    expect(chaveDia('05/11/2026')).toBe('2026-11-05');
    expect(chaveDia('2026-11-05')).toBe('2026-11-05');
    expect(chaveDia('xx')).toBe('');
    expect(mesesDoIntervalo('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('classifica o clima do texto livre', () => {
    expect(classificarClima('Claro')).toBe('Bom');
    expect(classificarClima('Ensolarado')).toBe('Bom');
    expect(classificarClima('Parcialmente nublado')).toBe('Nublado');
    expect(classificarClima('Chuvoso')).toBe('Chuvoso');
    expect(classificarClima('Chuva forte')).toBe('Chuvoso');
    expect(classificarClima('Impraticável')).toBe('Impraticável');
    expect(classificarClima('')).toBe('Não informado');
  });

  it('conta RDOs, dias de obra e respeita o período', () => {
    const r = calcularIndicadoresRdo({
      ...base,
      rdos: [
        rdo({ date: '02/11/2026', teamId: 't1' }), rdo({ date: '02/11/2026', teamId: 't2' }), // mesmo dia, mesma obra
        rdo({ date: '02/11/2026', teamId: 't3' }), rdo({ date: '03/12/2026' }),
        rdo({ date: '15/10/2026' }), // fora do período
      ],
      hoje: '2026-12-21',
    });
    expect(r.totalRdos).toBe(4);
    expect(r.diasDeObra).toBe(3);
    expect(r.datasComRdo).toBe(2);
    // Obra p1 lança de 15/10 a 03/12: nov tem 21 dias úteis, 1 com RDO → 20; dez 01–03 → 2 sem RDO.
    // Obra p2 só tem 02/11 → nenhum dia útil sem RDO na faixa dela.
    expect(r.rdosPorMes).toEqual([
      { mes: '2026-11', rdos: 3, diasDeObra: 2, diasUteisSemRdo: 20 },
      { mes: '2026-12', rdos: 1, diasDeObra: 1, diasUteisSemRdo: 2 },
    ]);
    expect(r.diasUteisSemRdo).toBe(22);
  });

  it('pluviometria: maior valor do dia na obra, média entre obras', () => {
    const r = calcularIndicadoresRdo({
      ...base, de: '2026-11', ate: '2026-11',
      rdos: [
        rdo({ date: '02/11/2026', teamId: 't1', rainIndexMm: 10 }), rdo({ date: '02/11/2026', teamId: 't2', rainIndexMm: 20 }),
        rdo({ date: '02/11/2026', teamId: 't3', rainIndexMm: 0 }), rdo({ date: '05/11/2026', rainIndexMm: 4 }),
      ],
    });
    expect(r.pluviometria.porMes).toBe(false);
    expect(r.pluviometria.serie).toHaveLength(30);
    expect(r.pluviometria.serie[1]).toEqual({ chave: '2026-11-02', rotulo: '02/11', mm: 10 }); // (20 + 0) / 2
    expect(r.pluviometria.acumuladoMm).toBe(14);
    expect(r.pluviometria.mediaMm).toBe(0.5); // 14 mm ÷ 30 dias
    expect(r.pluviometria.diasComChuva).toBe(2);
    expect(r.pluviometria.maiorMm).toBe(10);
    expect(r.pluviometria.maiorDia).toBe('2026-11-02');
  });

  it('clima: pior tipo do dia de obra, por turno', () => {
    const r = calcularIndicadoresRdo({
      ...base,
      rdos: [
        rdo({ date: '02/11/2026', teamId: 't1', weatherMorning: 'Claro', weatherAfternoon: 'Nublado' }),
        rdo({ date: '02/11/2026', teamId: 't2', weatherMorning: 'Chuvoso', weatherAfternoon: 'Claro' }),
        rdo({ date: '03/11/2026', weather: 'Bom' }),
      ],
    });
    const por = Object.fromEntries(r.clima.map(c => [c.tipo, c]));
    expect(por.Chuvoso.manha).toBe(1);
    expect(por.Bom.manha).toBe(1);
    expect(por.Nublado.tarde).toBe(1);
    expect(por.Bom.tarde).toBe(1);
  });

  it('efetivo médio diário, pico e horas/homem (estimadas sem horas)', () => {
    const r = calcularIndicadoresRdo({
      ...base,
      rdos: [
        rdo({ date: '02/11/2026', workforce: [{ role: 'Pedreiro', count: 4, totalHours: 36 }, { role: 'Encarregado', count: 1 }], equipment: [{ name: 'Retroescavadeira', count: 1, hoursOperated: 6 }] }),
        rdo({ date: '03/11/2026', workforce: [{ role: 'Pedreiro', count: 2, totalHours: 18 }], equipment: [{ name: 'Retroescavadeira', count: 2 }] }),
      ],
    });
    expect(r.efetivo.mediaPessoas).toBe(3.5);
    expect(r.efetivo.mediaMod).toBe(3);
    expect(r.efetivo.mediaMoi).toBe(0.5);
    expect(r.efetivo.picoPessoas).toBe(5);
    expect(r.efetivo.mediaEquipamentos).toBe(1.5);
    expect(r.efetivo.picoEquipamentos).toBe(2);
    expect(r.efetivo.funcoes[0]).toMatchObject({ nome: 'Pedreiro', grupo: 'MOD', media: 3, pico: 4 });
    expect(r.horas.hh).toBe(62); // 36 + 18 + 1 × 8
    expect(r.horas.hhEstimadas).toBe(8);
    expect(r.horas.horasEquipamento).toBe(6);
  });

  it('impactos: quantidade e horas, por classificação, responsabilidade e mês', () => {
    const r = calcularIndicadoresRdo({
      ...base,
      rdos: [
        rdo({ date: '02/11/2026', occurrences: [
          { description: 'a', category: 'Chuva', eligibility: 'Força maior', impactTimeMinutes: 120 },
          { description: 'b', category: 'Outra', eligibility: 'Contratante', impactTimeMinutes: 30 },
        ] }),
        rdo({ date: '03/12/2026', occurrences: [{ description: 'c', category: 'Chuva' }] }),
      ],
    });
    expect(r.impactos.total).toEqual({ quantidade: 3, horas: 2.5 });
    expect(r.impactos.semDuracao).toBe(1);
    expect(r.impactos.porClassificacao[0]).toEqual({ nome: 'Chuva', quantidade: 2, horas: 2 });
    expect(r.impactos.porClassificacao[1]).toEqual({ nome: 'Não classificada', quantidade: 1, horas: 0.5 });
    expect(r.impactos.porResponsabilidade.find(x => x.nome === 'Força maior')).toEqual({ nome: 'Força maior', quantidade: 1, horas: 2 });
    expect(r.impactos.porMes).toEqual([{ mes: '2026-11', quantidade: 2, horas: 2.5 }, { mes: '2026-12', quantidade: 1, horas: 0 }]);
  });

  it('performance: HH líquida (sem almoço) menos HH impactada', () => {
    const r = calcularIndicadoresRdo({
      ...base,
      rdos: [
        // 10 pessoas × 9 h = 90 HH; almoço 10 → líquida 80; impacto 2 h × 10 pessoas = 20 → produtiva 60
        rdo({ date: '02/11/2026', workforce: [{ role: 'Pedreiro', count: 10, totalHours: 90 }] as RDOData['workforce'],
          occurrences: [{ description: 'Trem', impactTimeMinutes: 120 }] as RDOData['occurrences'] }),
        // 5 pessoas sem horas → 5 × 8 = 40; almoço 5 → líquida 35; impacto de 12 h limitado à jornada líquida (7 h) → 35
        rdo({ date: '03/12/2026', workforce: [{ role: 'Servente', count: 5 }] as RDOData['workforce'],
          occurrences: [{ description: 'Chuva', impactTimeMinutes: 720 }] as RDOData['occurrences'] }),
        // impacto sem efetivo: não entra em HH, é contado à parte
        rdo({ date: '04/12/2026', occurrences: [{ description: 'X', impactTimeMinutes: 60 }] as RDOData['occurrences'] }),
      ],
    });
    expect(r.performance.hhAlmoco).toBe(15);
    expect(r.performance.hhLiquida).toBe(115);
    expect(r.performance.hhImpactada).toBe(55);
    expect(r.performance.hhProdutiva).toBe(60);
    expect(r.performance.indice).toBeCloseTo(60 / 115, 4);
    expect(r.performance.rdosImpactoSemEfetivo).toBe(1);
    expect(r.performance.porMes).toEqual([
      { mes: '2026-11', horasLiquidas: 80, horasImpactadas: 20, indice: 0.75 },
      { mes: '2026-12', horasLiquidas: 35, horasImpactadas: 35, indice: 0 },
    ]);
  });

  it('orçado × real pelas dimensões e custo da improdutividade', () => {
    const item = (name: string, group: 'MOD' | 'MOI' | 'EQUIP', custo: number, plano: Record<string, number>, rdoEq?: string) => ({
      name, normalizedName: name.toUpperCase(), rdoEquivalent: rdoEq, rdoEquivalentNormalized: rdoEq?.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
      group, monthlyUnitCost: custo, hasMissingCost: false, hasMissingGroup: false,
      monthlyPlan: Object.entries(plano).map(([monthKey, quantity]) => ({ monthKey, monthLabel: monthKey, quantity })),
    });
    const r = calcularIndicadoresRdo({
      ...base, de: '2026-11', ate: '2026-11',
      obras: ['p1', 'p2'],
      dimensoes: {
        p1: [
          item('Pedreiro', 'MOD', 5000, { '2026-11': 4, '2026-12': 9 }),
          item('Escavadeira', 'EQUIP', 30000, { '2026-11': 1 }, 'Escavadeira hidráulica'),
        ] as never,
      },
      rdos: [
        // 2 dias em p1: pedreiros 10 e 6 → média 8/dia; escavadeira 1 e 1 → 1
        rdo({ date: '02/11/2026', workforce: [{ role: 'Pedreiro', count: 10, totalHours: 90 }] as RDOData['workforce'],
          equipment: [{ name: 'Escavadeira hidráulica', count: 1 }] as RDOData['equipment'],
          occurrences: [{ description: 'Trem', impactTimeMinutes: 120 }] as RDOData['occurrences'] }),
        rdo({ date: '03/11/2026', workforce: [{ role: 'Pedreiro', count: 6, totalHours: 54 }] as RDOData['workforce'],
          equipment: [{ name: 'Escavadeira hidráulica', count: 1 }] as RDOData['equipment'] }),
        // função fora das dimensões, em obra sem dimensões
        rdo({ date: '02/11/2026', teamId: 't3', workforce: [{ role: 'Soldador', count: 2 }] as RDOData['workforce'] }),
      ],
    });
    const o = r.orcamento;
    expect(o.temDimensoes).toBe(true);
    expect(o.obrasSemDimensoes).toBe(1);
    const pedreiro = o.funcoes.find(f => f.nome === 'Pedreiro')!;
    expect(pedreiro).toMatchObject({ grupo: 'MOD', qtdOrcada: 4, qtdReal: 8, pico: 10, custoOrcado: 20000, custoReal: 40000, gap: 20000, semOrcamento: false });
    // nov/2026 tem 21 dias úteis: 4 × 21 × 8 = 672 HH orçadas; HH reais 144; líquidas 128; impacto 20 → 6.250
    expect(pedreiro).toMatchObject({ hhOrcadas: 672, hhReais: 144, hhLiquidas: 128, hhImpacto: 20, custoImpacto: 6250 });
    expect(pedreiro.performance).toBeCloseTo(108 / 128, 4);
    expect(o.funcoes.find(f => f.nome === 'Soldador')).toMatchObject({ qtdReal: 2, semOrcamento: true, custoReal: 0 });
    expect(o.equipamentos[0]).toMatchObject({ nome: 'Escavadeira', qtdOrcada: 1, qtdReal: 1, custoOrcado: 30000, custoReal: 30000, gap: 0 });
    // p1 em nov: HH líquida = (90 − 10) + (54 − 6) = 128; impactada = 2 h × 10 = 20 → 40.000 × 20/128 = 6.250
    // HM: 1 escavadeira × jornada líquida 8 h nos 2 dias = 16; impactada 2 h × 1 = 2 → 30.000 × 2/16 = 3.750
    expect(o.improdutividade).toMatchObject({ maoDeObra: 6250, equipamentos: 3750, custo: 10000 });
    expect(o.improdutividade.porMes).toEqual([{ mes: '2026-11', custo: 10000 }]);
    // Performance com equipamentos (soma o soldador da p2: 2 × 8 − 2 = 14 HH): (128 + 14 + 16 − 20 − 2) ÷ (128 + 14 + 16)
    expect(r.performance).toMatchObject({ hmLiquida: 16, hmImpactada: 2, horasLiquidas: 158, horasProdutivas: 136 });
    expect(r.performance.indice).toBeCloseTo(136 / 158, 4);
  });
});
