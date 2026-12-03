import { describe, expect, it } from 'vitest';
import { RDOData } from '../../../types';
import { buildOccurrenceFacts } from './occurrenceEngine';

const rdo = (occurrences: RDOData['occurrences']): RDOData =>
  ({ id: 'r1', projectId: 'p1', teamId: 't1', date: '2026-12-01', occurrences } as unknown as RDOData);

describe('fatos de ocorrência', () => {
  it('não preenche classificação nem responsabilidade sozinho', () => {
    const { facts } = buildOccurrenceFacts({
      projectId: 'p1',
      rdos: [rdo([{ description: 'Trem parado na faixa, chuva forte', impactTimeMinutes: 90 }])],
    });
    expect(facts[0]).toMatchObject({ category: '', eligibility: 'Não Classificado', impactHours: 1.5 });
  });

  it('mantém o que o usuário escolheu', () => {
    const { facts } = buildOccurrenceFacts({
      projectId: 'p1',
      rdos: [rdo([{ description: 'x', category: 'Atividade paralisada - Chuva', eligibility: 'Força maior' }])],
    });
    expect(facts[0]).toMatchObject({ category: 'Atividade paralisada - Chuva', eligibility: 'Força maior' });
  });
});
