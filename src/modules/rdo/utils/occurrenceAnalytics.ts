/**
 * Funções puras de normalização, ordenação cronológica e agregação de ocorrências
 * da aba Ocorrências (Inteligência Contratual).
 */
import { OccurrenceFact } from '../src/analytics/types/analyticsTypes';
import { toIsoDate } from './priceTableVersioning';

export type CanonicalEligibility =
  | 'Contratante'
  | 'Contratada'
  | 'Força maior'
  | 'Não Classificado';

export const CANONICAL_ELIGIBILITIES: readonly CanonicalEligibility[] = [
  'Contratante',
  'Contratada',
  'Força maior',
  'Não Classificado',
] as const;

export const ELIGIBILITY_META: Record<
  CanonicalEligibility,
  {
    label: string;
    shortLabel: string;
    barColor: string;
    textColor: string;
    bgColor: string;
    borderColor: string;
  }
> = {
  'Contratante': {
    label: 'Contratante (Pleito)',
    shortLabel: 'Contratante',
    barColor: '#2563eb',
    textColor: '#1d4ed8',
    bgColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  'Contratada': {
    label: 'Contratada (Risco)',
    shortLabel: 'Contratada',
    barColor: '#d97706',
    textColor: '#b45309',
    bgColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  'Força maior': {
    label: 'Força maior',
    shortLabel: 'Força maior',
    barColor: '#dc2626',
    textColor: '#b91c1c',
    bgColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  'Não Classificado': {
    label: 'Não classificado',
    shortLabel: 'Não classificado',
    barColor: '#94a3b8',
    textColor: '#475569',
    bgColor: '#f1f5f9',
    borderColor: '#cbd5e1',
  },
};

/** Converte valores atuais e legados (`POTENCIAL_PLEITO`, `RISCO_CONTRATADA`, etc.) para o rótulo canônico. */
export const normalizeEligibility = (raw?: string | null): CanonicalEligibility => {
  switch (raw) {
    case 'Contratante':
    case 'POTENCIAL_PLEITO':
      return 'Contratante';
    case 'Contratada':
    case 'RISCO_CONTRATADA':
      return 'Contratada';
    case 'Força maior':
      return 'Força maior';
    default:
      return 'Não Classificado';
  }
};

/** Normaliza texto para busca insensível a acentos e maiúsculas. */
export const normalizeSearchText = (value?: string | null): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const UNCLASSIFIED_LABEL = 'Não classificada';

export const resolveRegisteredCategory = (
  category: string | undefined,
  registeredSet: Set<string>
): string => (category && registeredSet.has(category) ? category : '');

/** Chave única e estável de uma ocorrência na tabela. */
export const occurrenceKey = (f: Pick<OccurrenceFact, 'rdoId' | 'occurrenceIndex'>): string =>
  `${f.rdoId}::${f.occurrenceIndex}`;

export interface EligibilityBucket {
  eligibility: CanonicalEligibility;
  count: number;
  hours: number;
  pctHours: number;
}

export interface OccurrenceSummary {
  totalCount: number;
  totalHours: number;
  avgHours: number;
  withoutDurationCount: number;
  classifiedCount: number;
  unclassifiedCount: number;
  unclassifiedHours: number;
  classifiedPercent: number;
  byEligibility: Record<CanonicalEligibility, EligibilityBucket>;
}

export const summarizeOccurrences = (
  facts: OccurrenceFact[],
  registeredSet: Set<string>
): OccurrenceSummary => {
  let totalHours = 0;
  let withoutDurationCount = 0;
  let classifiedCount = 0;
  let unclassifiedCount = 0;
  let unclassifiedHours = 0;

  const counts: Record<CanonicalEligibility, number> = {
    'Contratante': 0,
    'Contratada': 0,
    'Força maior': 0,
    'Não Classificado': 0,
  };
  const hours: Record<CanonicalEligibility, number> = {
    'Contratante': 0,
    'Contratada': 0,
    'Força maior': 0,
    'Não Classificado': 0,
  };

  for (const f of facts) {
    const h = Number.isFinite(f.impactHours) ? f.impactHours : 0;
    totalHours += h;
    if (f.status === 'SEM_DURACAO_EXPLICITA') withoutDurationCount += 1;

    const cat = resolveRegisteredCategory(f.category, registeredSet);
    if (cat) {
      classifiedCount += 1;
    } else {
      unclassifiedCount += 1;
      unclassifiedHours += h;
    }

    const elig = normalizeEligibility(f.eligibility);
    counts[elig] += 1;
    hours[elig] += h;
  }

  const totalCount = facts.length;
  const pct = (h: number) => (totalHours > 0 ? (h / totalHours) * 100 : 0);

  const byEligibility = {} as Record<CanonicalEligibility, EligibilityBucket>;
  for (const elig of CANONICAL_ELIGIBILITIES) {
    byEligibility[elig] = {
      eligibility: elig,
      count: counts[elig],
      hours: Number(hours[elig].toFixed(2)),
      pctHours: pct(hours[elig]),
    };
  }

  return {
    totalCount,
    totalHours: Number(totalHours.toFixed(2)),
    avgHours: totalCount > 0 ? totalHours / totalCount : 0,
    withoutDurationCount,
    classifiedCount,
    unclassifiedCount,
    unclassifiedHours: Number(unclassifiedHours.toFixed(2)),
    classifiedPercent: totalCount > 0 ? Math.round((classifiedCount / totalCount) * 100) : 0,
    byEligibility,
  };
};

export interface ClassificationRankingRow {
  name: string;
  isUnclassified: boolean;
  totalHours: number;
  count: number;
  pctHours: number;
  contratanteHours: number;
  contratadaHours: number;
  forcaMaiorHours: number;
  naoClassificadoHours: number;
}

export const buildClassificationRanking = (
  facts: OccurrenceFact[],
  registeredSet: Set<string>,
  options?: { hideUnclassified?: boolean }
): ClassificationRankingRow[] => {
  const hideUnclassified = options?.hideUnclassified ?? false;
  const map = new Map<
    string,
    {
      isUnclassified: boolean;
      totalHours: number;
      count: number;
      contratanteHours: number;
      contratadaHours: number;
      forcaMaiorHours: number;
      naoClassificadoHours: number;
    }
  >();

  let displayedTotalHours = 0;

  for (const f of facts) {
    const cat = resolveRegisteredCategory(f.category, registeredSet);
    const isUnclassified = !cat;
    if (hideUnclassified && isUnclassified) continue;

    const name = cat || UNCLASSIFIED_LABEL;
    const h = Number.isFinite(f.impactHours) ? f.impactHours : 0;
    displayedTotalHours += h;

    const entry = map.get(name) ?? {
      isUnclassified,
      totalHours: 0,
      count: 0,
      contratanteHours: 0,
      contratadaHours: 0,
      forcaMaiorHours: 0,
      naoClassificadoHours: 0,
    };

    entry.totalHours += h;
    entry.count += 1;

    const elig = normalizeEligibility(f.eligibility);
    if (elig === 'Contratante') entry.contratanteHours += h;
    else if (elig === 'Contratada') entry.contratadaHours += h;
    else if (elig === 'Força maior') entry.forcaMaiorHours += h;
    else entry.naoClassificadoHours += h;

    map.set(name, entry);
  }

  return Array.from(map.entries())
    .map(([name, e]) => ({
      name,
      isUnclassified: e.isUnclassified,
      totalHours: Number(e.totalHours.toFixed(2)),
      count: e.count,
      pctHours: displayedTotalHours > 0 ? (e.totalHours / displayedTotalHours) * 100 : 0,
      contratanteHours: Number(e.contratanteHours.toFixed(2)),
      contratadaHours: Number(e.contratadaHours.toFixed(2)),
      forcaMaiorHours: Number(e.forcaMaiorHours.toFixed(2)),
      naoClassificadoHours: Number(e.naoClassificadoHours.toFixed(2)),
    }))
    .sort((a, b) => {
      if (b.totalHours !== a.totalHours) return b.totalHours - a.totalHours;
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
};

export type OccurrenceSortKey = 'date' | 'description' | 'category' | 'team' | 'impactHours' | 'eligibility';

export const sortOccurrenceFacts = (
  facts: OccurrenceFact[],
  sortKey: OccurrenceSortKey,
  sortDir: 'asc' | 'desc',
  registeredSet: Set<string>,
  teamNameById: Map<string, string>
): OccurrenceFact[] => {
  const factor = sortDir === 'asc' ? 1 : -1;
  return [...facts].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'date': {
        const isoA = toIsoDate(a.date) ?? '';
        const isoB = toIsoDate(b.date) ?? '';
        cmp = isoA.localeCompare(isoB);
        break;
      }
      case 'impactHours':
        cmp = (a.impactHours || 0) - (b.impactHours || 0);
        break;
      case 'category': {
        const catA = resolveRegisteredCategory(a.category, registeredSet) || UNCLASSIFIED_LABEL;
        const catB = resolveRegisteredCategory(b.category, registeredSet) || UNCLASSIFIED_LABEL;
        cmp = catA.localeCompare(catB, 'pt-BR');
        break;
      }
      case 'eligibility':
        cmp = normalizeEligibility(a.eligibility).localeCompare(normalizeEligibility(b.eligibility), 'pt-BR');
        break;
      case 'team': {
        const tA = teamNameById.get(a.teamId) ?? a.teamId;
        const tB = teamNameById.get(b.teamId) ?? b.teamId;
        cmp = tA.localeCompare(tB, 'pt-BR');
        break;
      }
      default:
        cmp = String(a.description ?? '').localeCompare(String(b.description ?? ''), 'pt-BR');
    }
    return cmp * factor;
  });
};
