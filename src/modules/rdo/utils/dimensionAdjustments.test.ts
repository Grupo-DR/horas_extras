import { describe, expect, it } from 'vitest';
import type { DimensionItem } from '../src/analytics/types/analyticsTypes';
import {
  aditivarItem, criarItemDimensao, mesesEntre, temAjustesManuais, ultimaQuantidade, vigenciaDoItem,
} from './dimensionAdjustments';

const item = (over: Partial<DimensionItem> = {}): DimensionItem => ({
  name: 'Caminhão Toco', normalizedName: 'CAMINHAO TOCO', rdoEquivalent: 'Caminhão Toco', rdoEquivalentNormalized: 'CAMINHAO TOCO',
  group: 'EQUIP', monthlyUnitCost: 1000, hasMissingCost: false, hasMissingGroup: false,
  monthlyPlan: [
    { monthKey: '2026-04', monthLabel: 'Abr/2026', quantity: 1 },
    { monthKey: '2026-05', monthLabel: 'Mai/2026', quantity: 3 },
    { monthKey: '2026-06', monthLabel: 'Jun/2026', quantity: 3 },
    { monthKey: '2026-07', monthLabel: 'Jul/2026', quantity: 3 },
  ],
  ...over,
});

describe('ajustes das dimensões', () => {
  it('lista os meses de um intervalo, inclusive na virada do ano', () => {
    expect(mesesEntre('2026-11-21', '2027-02-10')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(mesesEntre('', '2026-01-01')).toEqual([]);
  });

  it('vigência pelo plano quando a planilha não traz datas, e última quantidade', () => {
    expect(vigenciaDoItem(item())).toEqual({ inicio: '2026-04-01', fim: '2026-07-31' });
    expect(vigenciaDoItem(item({ iStart: '2026-04-15', iEnd: '2026-07-20' }))).toEqual({ inicio: '2026-04-15', fim: '2026-07-20' });
    expect(ultimaQuantidade(item())).toBe(3);
  });

  it('mais prazo: estende até a nova data repetindo a quantidade informada nos meses novos', () => {
    const r = aditivarItem(item(), { novoFim: '2026-12-31', aPartirDe: '2026-08', quantidade: 3 }, 'T');
    expect(r.iEnd).toBe('2026-12-31');
    expect(r.monthlyPlan.map(p => [p.monthKey, p.quantity])).toEqual([
      ['2026-04', 1], ['2026-05', 3], ['2026-06', 3], ['2026-07', 3],
      ['2026-08', 3], ['2026-09', 3], ['2026-10', 3], ['2026-11', 3], ['2026-12', 3],
    ]);
    expect(r.monthlyPlan[4].monthLabel).toBe('Ago/2026');
    expect(r.ajustadoEm).toBe('T');
    expect(r.monthlyUnitCost).toBe(1000);
  });

  it('mais recurso: muda a quantidade a partir de um mês sem mexer nos anteriores nem no prazo', () => {
    const r = aditivarItem(item(), { novoFim: '2026-07-31', aPartirDe: '2026-06', quantidade: 5, custoMensal: 1200 });
    expect(r.monthlyPlan.map(p => p.quantity)).toEqual([1, 3, 5, 5]);
    expect(r.iEnd).toBe('2026-07-31');
    expect(r.monthlyUnitCost).toBe(1200);
  });

  it('não encurta a vigência', () => {
    const r = aditivarItem(item(), { novoFim: '2026-05-31', aPartirDe: '2026-05', quantidade: 2 });
    expect(r.iEnd).toBe('2026-07-31');
    expect(r.monthlyPlan).toHaveLength(4);
  });

  it('novo recurso manual com a mesma quantidade em toda a vigência', () => {
    const r = criarItemDimensao({ nome: 'Retroescavadeira', equivalenciaRdo: 'Retro', grupo: 'EQUIP', custoMensal: 0, inicio: '2026-08-10', fim: '2026-10-05', quantidade: 2 }, 'T');
    expect(r).toMatchObject({ normalizedName: 'RETROESCAVADEIRA', rdoEquivalentNormalized: 'RETRO', group: 'EQUIP', origem: 'MANUAL', hasMissingCost: true, iStart: '2026-08-10', iEnd: '2026-10-05' });
    expect(r.monthlyPlan.map(p => [p.monthKey, p.quantity])).toEqual([['2026-08', 2], ['2026-09', 2], ['2026-10', 2]]);
    expect(temAjustesManuais([item(), r])).toBe(true);
    expect(temAjustesManuais([item()])).toBe(false);
  });
});
