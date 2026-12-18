import { describe, expect, it } from 'vitest';
import {
  buscarCentrosCusto,
  buscarContas,
  ccsParaLancamentos,
  contextoDados,
  desviosPorConta,
  filtrosDe,
  mesesSemRazao,
  rankingCentrosCusto,
  resolverCentrosCusto,
  resultadoDre,
} from './assistenteFerramentas';
import type { FinConsultaPayload } from './gerencialEngine';

// Duas obras em jan/2026 (receita pelo faturamento):
// 3044.02 Budget: Rec 1000, Materiais -300, Lanches -100 | Real: Rec 1000, Materiais -500, Lanches -90 => EBIT 600 → 410
// 3045.01 Budget: Rec 2000, Materiais -500              | Real: Rec 2100, Materiais -450              => EBIT 1500 → 1650
const payload = (): FinConsultaPayload => ({
  cc: [
    ['3.0.4.402', '3044.02', 'Construtora', 'Regional 01', 'VALE CARAJAS', 'ATIVO'],
    ['3.0.4.501', '3045.01', 'Construtora', 'Regional 02', 'VLI PAULISTA', 'ATIVO'],
  ],
  conta: [
    ['3.1.1.01.000001', 'RECEITA DE SERVICOS', '00. RECEITA BRUTA', 'Faturamento', 'Receita'],
    ['4.1.2.06.000001', 'MATERIAIS APLICADOS', '05. MATERIAIS', 'Despesa', 'Materiais'],
    ['4.1.2.01.000017', 'LANCHES E REFEICOES', '02. PESSOAL', 'Despesa', 'Pessoal'],
    ['4.1.2.09.000099', 'CONTA SEM LANCAMENTO', '09. GERAIS', 'Despesa', 'Gerais'],
  ],
  fato: {
    c: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    k: [0, 1, 2, 0, 1, 2, 0, 1, 0, 1],
    m: [202601, 202601, 202601, 202601, 202601, 202601, 202601, 202601, 202601, 202601],
    s: [1, 1, 1, 0, 0, 0, 1, 1, 0, 0],
    v: [1000, -300, -100, 1000, -500, -90, 2000, -500, 2100, -450],
  },
  meta: {
    versoes: [{ tipo: 'budget', ano: 2026, nome: 'Original', tipoForecast: null, revisao: null }],
    fontesCarregadas: ['dim_centro_custo', 'dim_conta', 'razao_totvs', 'budget'],
    fontesAusentes: [],
    temMedicao: false,
    anosDisponiveis: [2026],
    geradoEm: '2026-12-17T12:00:00.000Z',
  },
});

describe('assistenteFerramentas', () => {
  it('descreve a base disponível', () => {
    const ctx = contextoDados(payload());
    expect(ctx.ultimoMesComReal).toBe('01/2026');
    expect(ctx.regionais).toEqual(['Regional 01', 'Regional 02']);
  });

  it('acha centros de custo por nome e resolve códigos', () => {
    expect(buscarCentrosCusto(payload(), { texto: 'vale' }).centros_custo.map(c => c.cc_dr)).toEqual(['3044.02']);
    const r = resolverCentrosCusto(payload(), ['3.0.4.501', 'VALE', 'obra inexistente']);
    expect(r.ccdr.sort()).toEqual(['3044.02', '3045.01']);
    expect(r.naoEncontrados).toEqual(['obra inexistente']);
    expect(resolverCentrosCusto(payload(), ['4402', '44.02']).ccdr).toEqual(['3044.02']);
    expect(resolverCentrosCusto(payload(), ['304']).ccdr.sort()).toEqual(['3044.02', '3045.01']);
    expect(buscarCentrosCusto(payload(), { texto: '4501' }).centros_custo.map(c => c.cc_dr)).toEqual(['3045.01']);
  });

  it('acha contas por sinônimo e ignora as sem lançamento', () => {
    expect(buscarContas(payload(), { texto: 'alimentação' }).contas.map(c => c.conta)).toEqual(['4.1.2.01.000017']);
    expect(buscarContas(payload(), { texto: 'sem lancamento' }).encontradas).toBe(0);
  });

  it('DRE soma as obras no filtro', () => {
    const dre = resultadoDre(payload(), {});
    const rb = dre.linhas.find(l => /^receita operacional bruta/i.test(l.linha));
    expect(rb?.real).toBe(3100);
    expect(rb?.previsto).toBe(3000);
    expect(dre.filtro.centros_custo).toBe('todos');
  });

  it('desvios por conta: desfavoráveis primeiro, só do CC pedido', () => {
    const r = desviosPorConta(payload(), { centros_custo: ['3044.02'] });
    expect(r.contas[0].conta).toBe('4.1.2.06.000001');
    expect(r.contas[0].desvio).toBe(-200);
    expect(r.contas.find(c => c.conta === '4.1.2.01.000017')?.desvio).toBe(10);
  });

  it('ranking: CC mais ofensivo e a natureza que puxou o desvio', () => {
    const r = rankingCentrosCusto(payload(), {});
    expect(r.centros_custo.map(c => c.cc_dr)).toEqual(['3044.02', '3045.01']);
    expect(r.centros_custo[0].resultado_operacional).toEqual({ previsto: 600, real: 410, desvio: -190 });
    expect(r.centros_custo[0].maior_desvio_desfavoravel?.desvio).toBe(-200);
    expect(rankingCentrosCusto(payload(), { ordem: 'melhores' }).centros_custo[0].cc_dr).toBe('3045.01');
  });

  it('modo medição: receita numa linha só e período acumulado até o último Real', () => {
    const p = payload();
    p.meta.temMedicao = true;
    p.conta.push(['0.0.0.0.000001', 'Medição Obra', '0. MEDIÇÃO', 'Medição', 'Medição']);
    // medição real 1200 em jan; Budget de fev (mês sem Real) não pode entrar na comparação
    p.fato.c.push(0, 0);
    p.fato.k.push(4, 0);
    p.fato.m.push(202601, 202602);
    p.fato.s.push(0, 1);
    p.fato.v.push(1200, 5000);
    const r = desviosPorConta(p, { centros_custo: ['3044.02'], sentido: 'absolutos' });
    const receitas = r.contas.filter(c => c.linha_dre.toLowerCase().includes('receita'));
    expect(receitas).toHaveLength(1);
    expect(receitas[0]).toMatchObject({ conta: 'RECEITA BRUTA', previsto: 1000, real: 1200, desvio: 200 });
    expect(String(r.filtro.meses)).toContain('acumulado');
    expect(desviosPorConta(p, { centros_custo: ['3044.02'], meses: [1, 2] }).filtro.meses).toBe('jan, fev');
  });

  it('comparação para no último mês fechado; consulta só de Real fica com o ano todo', () => {
    const p = payload();
    p.fato.c.push(0); p.fato.k.push(1); p.fato.m.push(202612); p.fato.s.push(0); p.fato.v.push(-50); // Real parcial de dez
    const hoje = new Date(2026, 11, 17);
    expect(filtrosDe(p, {}, { hoje }).filtros.meses).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(filtrosDe(p, {}, { hoje: new Date(2027, 0, 10) }).filtros.meses).toEqual([]);
    expect(filtrosDe(p, {}, { hoje, comparacao: false }).filtros.meses).toEqual([]);
    expect(filtrosDe(p, { meses: [12] }, { hoje }).filtros.meses).toEqual([12]);
  });

  it('avisa quando o período tem Real sem o razão Totvs carregado', () => {
    const p = payload();
    p.meta.mesesRazao = [202601];
    p.meta.anosDisponiveis = [2025, 2026];
    // 2025: só receita (ex.: medição importada), sem razão
    p.fato.c.push(0, 0); p.fato.k.push(0, 0); p.fato.m.push(202511, 202512); p.fato.s.push(0, 0); p.fato.v.push(500, 700);
    expect(contextoDados(p).razaoCarregado).toBe('01/2026');
    expect(mesesSemRazao(p, 2025, [])).toEqual([202511, 202512]);
    const dre = resultadoDre(p, { ano: 2025 });
    expect((dre.filtro as Record<string, unknown>).alerta_cobertura).toContain('11/2025–12/2025');
    expect((resultadoDre(p, { ano: 2026 }).filtro as Record<string, unknown>).alerta_cobertura).toBeUndefined();
  });

  it('obra inteira: vários anos, cada um com o seu previsto, por ano e somado', () => {
    const p = payload();
    p.meta.anosDisponiveis = [2025, 2026];
    // 3044.02 em dez/2025: Budget Rec 400, Real Rec 450 e Materiais -100 (sem Budget de materiais)
    p.fato.c.push(0, 0, 0); p.fato.k.push(0, 0, 1); p.fato.m.push(202512, 202512, 202512); p.fato.s.push(1, 0, 0); p.fato.v.push(400, 450, -100);
    const r = resultadoDre(p, { anos: [2025, 2026], centros_custo: ['3044.02'] });
    const rb = (linhas: { linha: string; real: number | null; previsto: number | null }[]) => linhas.find(l => /^receita operacional bruta/i.test(l.linha));
    expect(r.por_ano?.map(a => a.ano)).toEqual([2025, 2026]);
    expect(rb(r.por_ano![0].linhas)).toMatchObject({ real: 450, previsto: 400 });
    expect(rb(r.linhas)).toMatchObject({ real: 1450, previsto: 1400 });
    expect(r.filtro.anos).toEqual([2025, 2026]);
    const d = desviosPorConta(p, { anos: [2025, 2026], centros_custo: ['3044.02'] });
    expect(d.contas[0]).toMatchObject({ conta: '4.1.2.06.000001', desvio: -300 });
    expect(buscarCentrosCusto(p, { texto: '3044.02' }).centros_custo[0].periodo_com_real).toBe('12/2025–01/2026');
    expect(ccsParaLancamentos(p, { anos: [2025, 2026] }).anos).toEqual([2025, 2026]);
  });

  it('CCs para a consulta de lançamentos trazem Totvs e DR', () => {
    const r = ccsParaLancamentos(payload(), { centros_custo: ['3044.02'] });
    expect(r.restrito).toBe(true);
    expect(r.ccs.sort()).toEqual(['3.0.4.402', '3044.02']);
    expect(ccsParaLancamentos(payload(), {}).restrito).toBe(false);
  });
});
