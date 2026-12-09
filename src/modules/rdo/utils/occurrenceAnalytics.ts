/**
 * Funções puras de normalização, ordenação cronológica e agregação de ocorrências
 * da aba Ocorrências (Inteligência Contratual).
 */
import { OccurrenceFact } from '../src/analytics/types/analyticsTypes';
import { isoToBrDate, toIsoDate } from './priceTableVersioning';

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
  avgHours: number;
  pctHours: number;
  pctCount: number;
  contratanteHours: number;
  contratadaHours: number;
  forcaMaiorHours: number;
  naoClassificadoHours: number;
}

export const buildClassificationRanking = (
  facts: OccurrenceFact[],
  registeredSet: Set<string>,
  options?: { hideUnclassified?: boolean; sortBy?: 'hours' | 'count' }
): ClassificationRankingRow[] => {
  const hideUnclassified = options?.hideUnclassified ?? false;
  const sortBy = options?.sortBy ?? 'hours';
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
  let displayedTotalCount = 0;

  for (const f of facts) {
    const cat = resolveRegisteredCategory(f.category, registeredSet);
    const isUnclassified = !cat;
    if (hideUnclassified && isUnclassified) continue;

    const name = cat || UNCLASSIFIED_LABEL;
    const h = Number.isFinite(f.impactHours) ? f.impactHours : 0;
    displayedTotalHours += h;
    displayedTotalCount += 1;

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
      avgHours: e.count > 0 ? Number((e.totalHours / e.count).toFixed(2)) : 0,
      pctHours: displayedTotalHours > 0 ? (e.totalHours / displayedTotalHours) * 100 : 0,
      pctCount: displayedTotalCount > 0 ? (e.count / displayedTotalCount) * 100 : 0,
      contratanteHours: Number(e.contratanteHours.toFixed(2)),
      contratadaHours: Number(e.contratadaHours.toFixed(2)),
      forcaMaiorHours: Number(e.forcaMaiorHours.toFixed(2)),
      naoClassificadoHours: Number(e.naoClassificadoHours.toFixed(2)),
    }))
    .sort((a, b) => {
      if (sortBy === 'count') {
        if (b.count !== a.count) return b.count - a.count;
        if (b.totalHours !== a.totalHours) return b.totalHours - a.totalHours;
      } else {
        if (b.totalHours !== a.totalHours) return b.totalHours - a.totalHours;
        if (b.count !== a.count) return b.count - a.count;
      }
      return a.name.localeCompare(b.name, 'pt-BR');
    });
};

// ─── Matriz de Pressão Diária (Mapa de Calor Seg–Dom) ────────────────────────

export interface DailyOccurrencePressure {
  iso: string;
  brDate: string;
  day: number;
  count: number;
  hours: number;
  contratanteHours: number;
  contratadaHours: number;
  forcaMaiorHours: number;
  naoClassificadoHours: number;
  topCategories: { name: string; count: number; hours: number }[];
}

export interface MonthPressureCell {
  iso: string;
  day: number;
  inMonth: boolean;
  pressure: DailyOccurrencePressure | null;
}

export interface MonthPressureCalendar {
  monthKey: string; // "AAAA-MM"
  year: number;
  month: number; // 1..12
  weeks: MonthPressureCell[][];
  totalHours: number;
  totalCount: number;
  daysWithImpact: number;
  maxDayHours: number;
  maxDayCount: number;
  peakDay: DailyOccurrencePressure | null;
}

export const buildDailyPressureByDate = (
  facts: OccurrenceFact[],
  registeredSet: Set<string>
): { byDate: Map<string, DailyOccurrencePressure>; availableMonths: string[] } => {
  const accum = new Map<
    string,
    {
      count: number;
      hours: number;
      contratanteHours: number;
      contratadaHours: number;
      forcaMaiorHours: number;
      naoClassificadoHours: number;
      categories: Map<string, { count: number; hours: number }>;
    }
  >();

  const months = new Set<string>();

  for (const f of facts) {
    const iso = toIsoDate(f.date);
    if (!iso) continue;
    months.add(iso.slice(0, 7));

    const entry = accum.get(iso) ?? {
      count: 0,
      hours: 0,
      contratanteHours: 0,
      contratadaHours: 0,
      forcaMaiorHours: 0,
      naoClassificadoHours: 0,
      categories: new Map(),
    };

    const h = Number.isFinite(f.impactHours) ? f.impactHours : 0;
    entry.count += 1;
    entry.hours += h;

    const elig = normalizeEligibility(f.eligibility);
    if (elig === 'Contratante') entry.contratanteHours += h;
    else if (elig === 'Contratada') entry.contratadaHours += h;
    else if (elig === 'Força maior') entry.forcaMaiorHours += h;
    else entry.naoClassificadoHours += h;

    const catName = resolveRegisteredCategory(f.category, registeredSet) || UNCLASSIFIED_LABEL;
    const cat = entry.categories.get(catName) ?? { count: 0, hours: 0 };
    cat.count += 1;
    cat.hours += h;
    entry.categories.set(catName, cat);

    accum.set(iso, entry);
  }

  const byDate = new Map<string, DailyOccurrencePressure>();
  for (const [iso, e] of accum.entries()) {
    const day = Number(iso.slice(8, 10));
    const topCategories = Array.from(e.categories.entries())
      .map(([name, c]) => ({ name, count: c.count, hours: Number(c.hours.toFixed(2)) }))
      .sort((a, b) => b.hours - a.hours || b.count - a.count)
      .slice(0, 3);

    byDate.set(iso, {
      iso,
      brDate: isoToBrDate(iso),
      day,
      count: e.count,
      hours: Number(e.hours.toFixed(2)),
      contratanteHours: Number(e.contratanteHours.toFixed(2)),
      contratadaHours: Number(e.contratadaHours.toFixed(2)),
      forcaMaiorHours: Number(e.forcaMaiorHours.toFixed(2)),
      naoClassificadoHours: Number(e.naoClassificadoHours.toFixed(2)),
      topCategories,
    });
  }

  const availableMonths = Array.from(months).sort((a, b) => b.localeCompare(a));
  return { byDate, availableMonths };
};

/** Monta a grade mensal Seg–Dom (segunda = coluna 0, domingo = coluna 6) para a Matriz de Pressão. */
export const buildMonthPressureCalendar = (
  monthKey: string,
  byDate: Map<string, DailyOccurrencePressure>
): MonthPressureCalendar => {
  const [year, month] = monthKey.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  // Converte getUTCDay (0=Dom..6=Sáb) para índice Seg=0..Dom=6
  const startOffset = (firstDay.getUTCDay() + 6) % 7;

  const cells: MonthPressureCell[] = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ iso: `pad-start-${i}`, day: 0, inMonth: false, pressure: null });
  }

  let totalHours = 0;
  let totalCount = 0;
  let daysWithImpact = 0;
  let maxDayHours = 0;
  let maxDayCount = 0;
  let peakDay: DailyOccurrencePressure | null = null;

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const pressure = byDate.get(iso) ?? null;
    if (pressure) {
      totalHours += pressure.hours;
      totalCount += pressure.count;
      daysWithImpact += 1;
      if (pressure.hours > maxDayHours) maxDayHours = pressure.hours;
      if (pressure.count > maxDayCount) maxDayCount = pressure.count;
      if (!peakDay || pressure.hours > peakDay.hours || (pressure.hours === peakDay.hours && pressure.count > peakDay.count)) {
        peakDay = pressure;
      }
    }
    cells.push({ iso, day: d, inMonth: true, pressure });
  }

  while (cells.length % 7 !== 0) {
    cells.push({ iso: `pad-end-${cells.length}`, day: 0, inMonth: false, pressure: null });
  }

  const weeks: MonthPressureCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  return {
    monthKey,
    year,
    month,
    weeks,
    totalHours: Number(totalHours.toFixed(2)),
    totalCount,
    daysWithImpact,
    maxDayHours: Number(maxDayHours.toFixed(2)),
    maxDayCount,
    peakDay,
  };
};

/** Nível de intensidade (0..4) para o mapa de calor, proporcional ao pico do mês. */
export const pressureIntensityLevel = (value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 => {
  if (value <= 0 || maxValue <= 0) return 0;
  const ratio = value / maxValue;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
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
