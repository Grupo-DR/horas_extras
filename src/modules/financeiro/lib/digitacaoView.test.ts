import { describe, expect, it } from 'vitest';
import { catalogoCcs, lerValorDigitado, referenciasPrevisao } from './digitacaoView';
import type { FinConsultaPayload } from './gerencialEngine';

const payload = (): FinConsultaPayload => ({
  cc: [
    ['3.0.1.502', '3015.02', 'Construtora', 'Regional 01', 'Obra A', 'Inativo'],
    ['3.0.1.503', '3015.03', 'Rental', 'Regional 01', 'Rental A', 'Ativo'],
    ['3.0.1.512', '3015.02', 'Construtora', 'Regional 01', 'Obra A', 'Ativo'],
    ['3.0.9.999', '9999', 'Sede', 'Sede', 'Excluído', 'Ativo'],
  ],
  conta: [
    ['3.1.1.01.000001', 'Receita', '00. RECEITA BRUTA', 'Faturamento', null],
    ['3.4.1.01.000002', 'PIS', '01. IMPOSTOS', 'Impostos', null],
    ['4.1.1.01.000001', 'Salários', '02. MÃO DE OBRA, ENCARGOS E BENEFÍCIOS', 'Despesa', null],
    ['0.0.0.0.000001', 'Medições', '0. MEDIÇÃO', 'Medição', null],
  ],
  fato: {
    c: [0, 2, 0, 0, 2, 0, 0, 0],
    k: [0, 2, 0, 1, 2, 3, 1, 1],
    m: [202612, 202612, 202612, 202612, 202612, 202612, 202612, 202612],
    s: [1, 1, 0, 0, 0, 0, 3, 2],
    v: [1000, -400, 900, -80, -350, 1200, -97, -90],
  },
  meta: { versoes: [], fontesCarregadas: [], fontesAusentes: [], temMedicao: true, anosDisponiveis: [2026], geradoEm: '' },
});

describe('catálogo de CCs da digitação', () => {
  it('um item por CC DR, com o CC Totvs ativo e a área pela tipo de CC, sem os excluídos', () => {
    const cat = catalogoCcs(payload());
    expect(cat.map(c => c.ccDr)).toEqual(['3015.02', '3015.03']);
    expect(cat[0]).toMatchObject({ ccTotvs: '3.0.1.512', ativo: true, areaPadrao: 'Obras' });
    expect(cat[1]).toMatchObject({ ccTotvs: '3.0.1.503', areaPadrao: 'Rental' });
  });
});

describe('referências da previsão', () => {
  it('Budget/Forecast por grupo; no Real, receita = medição e impostos sobre ela', () => {
    const r = referenciasPrevisao(payload(), '3015.02', 202612);
    expect(r.budget).toEqual({ '00': 1000, '02': -400 });
    expect(r.forecast).toEqual({ '01': -90 });
    expect(r.real).toEqual({ '00': 1200, '01': -97, '02': -350 });
  });
});

describe('valor digitado', () => {
  it('aceita formato brasileiro, ponto decimal e vazio', () => {
    expect(lerValorDigitado('1.234,56')).toBe(1234.56);
    expect(lerValorDigitado('1234.5')).toBe(1234.5);
    expect(lerValorDigitado('1.234.567')).toBe(1234567);
    expect(lerValorDigitado('R$ -10')).toBe(-10);
    expect(lerValorDigitado('  ')).toBeNull();
    expect(lerValorDigitado('abc')).toBeUndefined();
  });
});
