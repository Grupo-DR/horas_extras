import { describe, expect, it } from 'vitest';
import { InsuranceContract, InsurancePolicy } from '../types';
import {
  contractTotals,
  effectiveEndDate,
  expiryAlerts,
  expiryStatus,
  IMPORT_COLUMNS,
  mergeImportedContracts,
  parseInsuranceSheet,
  parsePercentage,
  policyPremiumTotal,
  summarizePortfolio,
} from './insurance';

const policy = (over: Partial<InsurancePolicy> = {}): InsurancePolicy => ({
  id: 'p', type: 'Garantia', broker: 'BH Garantia', contact: { name: '', email: '', phone: '' }, percentage: 0.1,
  insurer: 'Berkley', policyNumber: '1', startDate: '2025-07-28', endDate: '2026-07-31', premium: 100, endorsements: [], ...over,
});

const contract = (policies: InsurancePolicy[], budget = 1000): InsuranceContract => ({
  id: 'c', contract: 'CW1', client: 'Rumo', object: '', contractValue: 0, budget, policies,
});

const TODAY = '2026-12-02';

describe('seguros', () => {
  it('vigência efetiva vem do endosso que prorrogou por último', () => {
    const p = policy({ endorsements: [
      { id: 'e1', newEndDate: '2026-12-31', premium: 50 },
      { id: 'e2', premium: 20 }, // só valor
    ] });
    expect(effectiveEndDate(p)).toBe('2026-12-31');
    expect(policyPremiumTotal(p)).toBe(170);
  });

  it('alerta conforme os dias que faltam (como na planilha)', () => {
    expect(expiryStatus('2027-02-28', TODAY)).toEqual({ level: 'OK', days: 88, label: 'Vigente, faltam 88 dias' });
    expect(expiryStatus('2027-01-31', TODAY).level).toBe('WARNING'); // 60 dias
    expect(expiryStatus('2026-12-31', TODAY)).toMatchObject({ level: 'CRITICAL', days: 29 });
    expect(expiryStatus('2026-12-02', TODAY).label).toBe('Vence hoje');
    expect(expiryStatus('2026-11-30', TODAY)).toMatchObject({ level: 'EXPIRED', label: 'Vencida há 2 dias' });
  });

  it('orçado − realizado por contrato e resumo da carteira', () => {
    const c = contract([
      policy({ id: 'a', premium: 400, endorsements: [{ id: 'e', newEndDate: '2026-12-31', premium: 300 }] }),
      policy({ id: 'b', premium: 500, endDate: '2027-11-04' }),
    ]);
    expect(contractTotals(c)).toEqual({ budget: 1000, realized: 1200, balance: -200 });
    const s = summarizePortfolio([c], TODAY);
    expect(s).toMatchObject({ contracts: 1, policies: 2, byLevel: { EXPIRED: 0, CRITICAL: 1, WARNING: 0, OK: 1 } });
    expect(expiryAlerts([c], TODAY).map(a => a.policy.id)).toEqual(['a']);
  });

  it('percentual em fração, número ou texto', () => {
    expect(parsePercentage(0.1)).toBe(0.1);
    expect(parsePercentage(1)).toBe(1);
    expect(parsePercentage('20%')).toBe(0.2);
    expect(parsePercentage('')).toBeNull();
  });

  it('lê a planilha agrupando apólices por contrato, com endossos', () => {
    let n = 0;
    const header = [...Object.values(IMPORT_COLUMNS), 'Endosso 1 - fim', 'Endosso 1 - prêmio'];
    const row = (contrato: string, apolice: string, endosso: [string, number] | ['', null]) => [
      contrato, 'Rumo', 'Trecho', 1000, 90, 'BH', 'Jade', 'x@y', '(31)', 'Garantia', 0.1, 'BMG', `Nº ${apolice}`,
      '29/01/2025', '31/01/2027', 'R$ 28.246,49', ...endosso,
    ];
    const r = parseInsuranceSheet([
      header,
      row('CW1', '111', ['31/12/2027', 10]),
      row('CW1', '222', ['', null]),
      row('CW2', '333', ['', null]),
      [],
    ], () => `id${n++}`);
    expect(r.errors).toEqual([]);
    expect(r.contracts.map(c => [c.contract, c.policies.length])).toEqual([['CW1', 2], ['CW2', 1]]);
    const p = r.contracts[0].policies[0];
    expect(p).toMatchObject({ policyNumber: '111', startDate: '2025-01-29', endDate: '2027-01-31', premium: 28246.49, percentage: 0.1 });
    expect(p.endorsements).toMatchObject([{ newEndDate: '2027-12-31', premium: 10 }]);
    expect(r.contracts[0].policies[1].endorsements).toEqual([]);
  });

  it('recusa planilha sem as colunas obrigatórias e importa substituindo pelo número do contrato', () => {
    expect(parseInsuranceSheet([['Contrato']], () => 'x').errors[0]).toMatch(/Tipo/);
    const atual = [contract([], 1), { ...contract([], 2), id: 'c2', contract: 'CW2' }];
    const novo = [{ ...contract([], 9), id: 'n', contract: 'cw1' }, { ...contract([], 3), id: 'n3', contract: 'CW3' }];
    const m = mergeImportedContracts(atual, novo);
    expect(m).toMatchObject({ added: 1, replaced: 1 });
    expect(m.contracts.map(c => c.contract)).toEqual(['CW2', 'cw1', 'CW3']);
  });
});
