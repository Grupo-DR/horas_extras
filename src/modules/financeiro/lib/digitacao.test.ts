import { describe, expect, it } from 'vitest';
import {
  aliquotaEfetiva,
  codigoDoGrupo,
  etapaAtual,
  etapasDoMes,
  impostosSobreReceita,
  lerTabelasMedicoes,
  totalImpostos,
  valorDigitado,
  valorGravado,
  grupoPorCodigo,
} from './digitacao';

/** Data → número de série do Excel. */
const serial = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000 + 25569;

describe('etapas da previsão semanal', () => {
  it('são as quatro primeiras segundas-feiras do mês, como na Tbl_Semanal', () => {
    expect(etapasDoMes(2026, 1).map(e => e.ref)).toEqual(['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26']);
    expect(etapasDoMes(2026, 6).map(e => e.ref)).toEqual(['2026-06-01', '2026-06-08', '2026-06-15', '2026-06-22']);
    expect(etapasDoMes(2026, 12).map(e => e.ref)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    // Março tem cinco segundas; a quinta (30/03) não vira etapa.
    expect(etapasDoMes(2026, 3).map(e => e.ref)).toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23']);
  });

  it('etapa em curso é a última cuja segunda-feira já chegou', () => {
    expect(etapaAtual(2026, 12, '2026-12-03')).toBe(1);
    expect(etapaAtual(2026, 12, '2026-12-17')).toBe(2);
    expect(etapaAtual(2026, 12, '2026-12-31')).toBe(4);
    expect(etapaAtual(2026, 11, '2026-12-17')).toBe(4);
  });
});

describe('impostos sobre a receita (regra 6.2)', () => {
  it('alíquota efetiva só existe com faturamento e impostos no mês', () => {
    expect(aliquotaEfetiva(1000, -100)).toBeCloseTo(0.1, 10);
    expect(aliquotaEfetiva(0, -100)).toBeNull();
    expect(aliquotaEfetiva(1000, 0)).toBeNull();
  });

  it('Obras com alíquota ≥ 3,65%: PIS 0,65%, COFINS 3%, ISS o restante', () => {
    const r = impostosSobreReceita(100_000, 'Obras', 0.1);
    expect(r).toEqual([
      { imposto: 'PIS', conta: '3.4.1.01.000002', valor: 650 },
      { imposto: 'COFINS', conta: '3.4.1.01.000003', valor: 3000 },
      { imposto: 'ISS', conta: '3.4.1.01.000001', valor: 6350 },
    ]);
  });

  it('Obras sem alíquota usa 8,113%', () => {
    expect(totalImpostos(impostosSobreReceita(100_000, 'Obras', null))).toBeCloseTo(8113, 2);
  });

  it('Obras com alíquota < 3,65%: PIS e COFINS proporcionais, sem ISS', () => {
    const r = impostosSobreReceita(100_000, 'Obras', 0.0365 / 2);
    expect(r.map(i => i.imposto)).toEqual(['PIS', 'COFINS']);
    expect(r[0].valor).toBeCloseTo(325, 2);
    expect(r[1].valor).toBeCloseTo(1500, 2);
  });

  it('Rental: PIS 0,65% e COFINS 3% nas contas da Rental, sem ISS', () => {
    expect(impostosSobreReceita(100_000, 'Rental', 0.2)).toEqual([
      { imposto: 'PIS', conta: '3.4.1.02.000003', valor: 650 },
      { imposto: 'COFINS', conta: '3.4.1.02.000004', valor: 3000 },
    ]);
  });

  it('exceção da Controladoria para o CC 3.0.4.301 só quando pedida (medições)', () => {
    const jan = impostosSobreReceita(100_000, 'Obras', 0.1, { ccTotvs: '3.0.4.301', anoMes: 202601, excecao: true });
    expect(jan.map(i => i.valor)).toEqual([1650, 7600]);
    const fev = impostosSobreReceita(100_000, 'Obras', 0.1, { ccTotvs: '3.0.4.301', anoMes: 202602, excecao: true });
    expect(fev.map(i => i.valor)).toEqual([650, 3000, 5000]);
    const prev = impostosSobreReceita(100_000, 'Obras', 0.1, { ccTotvs: '3.0.4.301', anoMes: 202602 });
    expect(prev.map(i => i.valor)).toEqual([650, 3000, 6350]);
  });
});

describe('grupos da previsão', () => {
  it('lê o código do grupo nos dois formatos da planilha', () => {
    expect(codigoDoGrupo('11. DEPRECIAÇÃO/AMORTIZAÇÃO')).toBe('11');
    expect(codigoDoGrupo('11-DEPRECIAÇÃO/AMORTIZAÇÃO')).toBe('11');
    expect(codigoDoGrupo('00. RECEITA BRUTA')).toBe('00');
    expect(codigoDoGrupo('LACUNA')).toBeNull();
  });

  it('custo é digitado positivo e gravado negativo', () => {
    const mo = grupoPorCodigo('02')!;
    const rec = grupoPorCodigo('00')!;
    expect(valorGravado(mo, 1500)).toBe(-1500);
    expect(valorDigitado(mo, -1500)).toBe(1500);
    expect(valorGravado(rec, 1500)).toBe(1500);
  });
});

describe('leitura da planilha Tabelas Medições', () => {
  const abas = {
    Tbl_Medcao: [
      ['Ano', 'Mês', 'Custo', 'Área', 'Medição', 'Grupo', 'Conta', 'CC Totvs'],
      [2024, serial('2024-12-01'), '3015.03', 'Rental', 581007.05, '0. MEDIÇÃO', '0.0.0.0.000001', '3.0.1.503'],
      [2026, serial('2026-01-01'), '3018.04', 'Obras', 1000, '0. MEDIÇÃO', '0.0.0.0.000001', ''],
      [2026, serial('2026-02-01'), '3018.04', 'Obras', null, '0. MEDIÇÃO', '0.0.0.0.000001', '3.0.1.804'],
    ],
    Tbl_Semanal: [
      ['Ano', 'Mês', 'Custo', 'Área', 'Projeção', 'Grupo', 'Etapa', 'Conta', 'Mês Referência', 'Ref Etapa'],
      [2026, serial('2026-01-01'), '3015.02', 'Obras', 5000, '00. RECEITA BRUTA', 1, '3.1.1.01.000001', 1, serial('2026-01-05')],
      [2026, serial('2026-01-01'), '3015.02', 'Obras', 400, '01. IMPOSTOS', 1, '3.1.2.00.000000', 1, serial('2026-01-05')],
      [2026, serial('2026-01-01'), '3015.02', 'Obras', -2000, '11-DEPRECIAÇÃO/AMORTIZAÇÃO', 1, '5.1.1.09.000016', 1, serial('2026-01-05')],
      [2026, serial('2026-01-01'), '3015.02', 'Obras', null, '03. LOCAÇÃO', 1, '4.1.1.02.000005', 1, serial('2026-01-05')],
      [2026, serial('2026-01-01'), '3015.02', 'Obras', 10, 'LACUNA', 1, '', 1, serial('2026-01-05')],
    ],
  };

  it('lê medições e previsões, sem impostos, vazios e lacunas', () => {
    const r = lerTabelasMedicoes(abas, new Map([['3018.04', '3.0.1.804'], ['3015.02', '3.0.1.502']]));
    expect(r.medicoes).toEqual([
      { ano: 2024, mes: 12, ccDr: '3015.03', ccTotvs: '3.0.1.503', area: 'Rental', valor: 581007.05 },
      { ano: 2026, mes: 1, ccDr: '3018.04', ccTotvs: '3.0.1.804', area: 'Obras', valor: 1000 },
    ]);
    expect(r.previsoes).toEqual([
      { ano: 2026, mes: 1, etapa: 1, ccDr: '3015.02', ccTotvs: '3.0.1.502', area: 'Obras', grupo: '00', valor: 5000 },
      { ano: 2026, mes: 1, etapa: 1, ccDr: '3015.02', ccTotvs: '3.0.1.502', area: 'Obras', grupo: '11', valor: -2000 },
    ]);
    expect(r.avisos.join(' ')).toContain('LACUNA');
  });

  it('avisa quando faltam as abas', () => {
    const r = lerTabelasMedicoes({ Outra: [] });
    expect(r.medicoes).toHaveLength(0);
    expect(r.avisos).toHaveLength(2);
  });
});
