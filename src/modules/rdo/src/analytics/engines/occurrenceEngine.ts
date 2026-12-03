/**
 * occurrenceEngine.ts
 * Motor de Ocorrências
 *
 * Transforma as ocorrências dos RDOs em fatos para a análise. Classificação e
 * responsabilidade são sempre escolha do usuário: nada é preenchido automaticamente.
 */

import { RDOData } from '../../../types';
import { OccurrenceFact, OccurrenceEligibility, OccurrenceStatus } from '../types/analyticsTypes';

export interface BuildOccurrenceFactsParams {
  projectId: string;
  rdos: RDOData[];
}

/**
 * Converte as ocorrências do RDO em fatos classificados.
 */
export function buildOccurrenceFacts(params: BuildOccurrenceFactsParams): { facts: OccurrenceFact[]; warnings: string[] } {
  const { projectId, rdos } = params;
  const facts: OccurrenceFact[] = [];
  const warnings: string[] = [];

  for (const rdo of rdos) {
    if (rdo.projectId && rdo.projectId !== projectId) continue;

    const occurrences = rdo.occurrences || [];
    for (let i = 0; i < occurrences.length; i++) {
      const occ = occurrences[i];
      const minutes = occ.impactTimeMinutes || 0;
      const hours = minutes / 60;
      const status: OccurrenceStatus = hours > 0 ? 'DURACAO_CALCULADA' : 'SEM_DURACAO_EXPLICITA';

      facts.push({
        projectId,
        rdoId: rdo.id,
        occurrenceIndex: i,
        date: rdo.date,
        teamId: rdo.teamId,
        description: occ.description,
        category: occ.category || '',
        eligibility: (occ.eligibility as OccurrenceEligibility) || 'Não Classificado',
        impactMinutes: minutes,
        impactHours: hours,
        status
      });
    }
  }

  // Ordenar mais recentes primeiro
  facts.sort((a, b) => b.date.localeCompare(a.date));

  return { facts, warnings };
}
