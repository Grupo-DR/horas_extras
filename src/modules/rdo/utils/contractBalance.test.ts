import { describe, expect, it } from 'vitest';
import { ContractData, MonthlyBudgetEntry } from '../types';
import { calcularSaldo, dataFimVigente, diffMeses, valorDoAditivo } from './contractBalance';

// Dados fictícios. A tradução foi conferida contra o Power BI "saldo_contratos.pbix" (13 obras, 0 diferenças).
const med = (comp: string, valor: number, extra: Partial<MonthlyBudgetEntry> = {}): MonthlyBudgetEntry => ({
  id: comp, name: comp, startDate: `${comp}-01`, endDate: `${comp}-28`, budget: 0, forecast: 0, measured: valor, ...extra,
});
const contrato = (extra: Partial<ContractData> = {}): ContractData => ({
  projectId: 'p1', contractValue: 1_000_000, contractStartDate: '2026-01-10', contractEndDate: '2026-10-01',
  addenda: [], monthlyEntries: [], updatedAt: '', ...extra,
});
const hoje = new Date(2026, 5, 15); // 15/06/2026

describe('saldo de contratos (medidas do Power BI)', () => {
  it('DATEDIFF em meses ignora o dia', () => {
    expect(diffMeses('2026-01-31', '2026-02-01')).toBe(1);
    expect(diffMeses('2024-07-20', '2027-08-30')).toBe(37);
  });

  it('supressão sempre reduz; aditivo de prazo usa a nova data fim (ou soma dias nos antigos)', () => {
    expect(valorDoAditivo({ id: '', type: 'SUPPRESSION', description: '', addedValue: 5000, approvedAt: '', createdAt: '' })).toBe(-5000);
    const c = contrato({ addenda: [
      { id: '1', type: 'TIME', description: '', addedDays: 30, approvedAt: '2026-02-01', createdAt: '' },
      { id: '2', type: 'TIME_AND_VALUE', description: '', addedValue: 100, newEndDate: '2027-01-31', approvedAt: '2026-04-01', createdAt: '' },
    ] });
    expect(dataFimVigente(c, '2026-03-01')).toBe('2026-10-31');
    expect(dataFimVigente(c)).toBe('2027-01-31');
  });

  it('contrato, prazo, ritmo e situação', () => {
    const r = calcularSaldo(contrato({
      addenda: [{ id: 'a', type: 'VALUE', description: '', addedValue: 200_000, approvedAt: '2026-03-15', createdAt: '' }],
      monthlyEntries: [med('2026-01', 100_000), med('2026-02', 150_000), med('2026-03', 200_000), med('2026-04', 0), med('2026-05', 250_000)],
    }), hoje);
    expect(r.valorVigente).toBe(1_200_000);
    expect(r.executadoAcumulado).toBe(700_000);
    expect(r.saldo).toBe(500_000);
    expect(r.ultimaMedicao).toBe('2026-05-01');
    expect(r.prazoTotalMeses).toBe(10);          // jan a out
    expect(r.mesesDecorridos).toBe(5);           // jan a mai
    expect(r.mesesRestantes).toBe(5);            // mai → out
    expect(r.pctPrazo).toBe(0.5);
    expect(r.desvio).toBeCloseTo((700 / 1200 - 0.5) * 100, 9);
    expect(r.mediaMensal).toBe(140_000);
    expect(r.mediaUltimos3).toBeCloseTo(200_000, 6); // últimos 3 meses com medição (abril zerado fica fora): fev, mar, mai
    expect(r.necessarioPorMes).toBe(100_000);
    expect(r.situacao).toBe('Adiantado');
    // Histórico: o aditivo de março entra a partir de março.
    expect(r.medicoes.map(m => m.valorVigente)).toEqual([1_000_000, 1_000_000, 1_200_000, 1_200_000]);
    expect(r.medicoes.at(-1)).toMatchObject({ competencia: '2026-05', acumulado: 700_000, saldo: 500_000 });
  });

  it('situações especiais', () => {
    expect(calcularSaldo(contrato({ contractValue: 0 }), hoje).situacao).toBe('Cadastro incompleto');
    expect(calcularSaldo(contrato(), hoje).situacao).toBe('Sem medição');
    expect(calcularSaldo(contrato({ monthlyEntries: [med('2026-02', 1_100_000)] }), hoje).situacao).toBe('Valor excedido');
    expect(calcularSaldo(contrato({ monthlyEntries: [med('2026-02', 1_000_000)] }), hoje).situacao).toBe('Concluído');
    expect(calcularSaldo(contrato({ monthlyEntries: [med('2026-02', 10)] }), new Date(2026, 11, 1)).situacao).toBe('Prazo vencido');
    expect(calcularSaldo(contrato({ monthlyEntries: [med('2026-05', 10)] }), hoje).situacao).toBe('Atrasado');
  });
});
