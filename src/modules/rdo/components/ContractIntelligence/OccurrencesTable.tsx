/**
 * OccurrencesTable.tsx
 * Análise e triagem manual de ocorrências do RDO (Inteligência Contratual).
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FilterX,
  Search,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OccurrenceFact } from '../../src/analytics/types/analyticsTypes';
import { Team } from '../../types';
import { useCanWriteRdo } from '../../hooks/useCanWriteRdo';
import { useParametersStore } from '../../src/stores/parametersStore';
import { sortClassifications } from '../../utils/occurrenceClassifications';
import {
  buildClassificationRanking,
  buildDailyPressureByDate,
  CANONICAL_ELIGIBILITIES,
  CanonicalEligibility,
  ELIGIBILITY_META,
  normalizeEligibility,
  normalizeSearchText,
  occurrenceKey,
  OccurrenceSortKey,
  resolveRegisteredCategory,
  sortOccurrenceFacts,
  summarizeOccurrences,
  UNCLASSIFIED_LABEL,
} from '../../utils/occurrenceAnalytics';
import { isoToBrDate, toIsoDate } from '../../utils/priceTableVersioning';
import { Badge, Button } from '../ui';
import { ClassificationCombobox } from './ClassificationCombobox';
import { DailyPressureMatrix } from './DailyPressureMatrix';

interface OccurrencesTableProps {
  facts: OccurrenceFact[];
  projectName?: string;
  teams?: Team[];
  onNavigateToRDO?: (rdoId: string, teamId: string) => void;
  onCategoryChange?: (rdoId: string, occurrenceIndex: number, newCategory: string) => void;
  onEligibilityChange?: (rdoId: string, occurrenceIndex: number, newEligibility: string) => void;
  onBatchUpdate?: (
    targets: { rdoId: string; occurrenceIndex: number }[],
    patch: { category?: string; eligibility?: string }
  ) => Promise<void>;
}

type QuickFilter = 'ALL' | 'UNCLASSIFIED' | CanonicalEligibility;

const fmtNum = (v: number, dec = 1) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

const fmtPct = (v: number) =>
  `${v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;

const TOP_CHART_LIMIT = 8;

/** Encurta prefixo repetitivo e quebra o rótulo em até 3 linhas no eixo X para nenhuma barra ficar sem nome. */
const wrapAxisLabel = (raw: string, maxCharsPerLine = 16, maxLines = 3): string[] => {
  const cleaned = raw.replace(/^Atividade\s+paralisada\s*[-–]\s*/i, '').trim() || raw;
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length === maxLines - 1) {
        const rest = words.slice(words.indexOf(word)).join(' ');
        current = rest.length > maxCharsPerLine ? `${rest.slice(0, maxCharsPerLine - 1)}…` : rest;
        break;
      }
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
};

const WrappedXAxisTick: React.FC<{ x?: number; y?: number; payload?: { value: string } }> = ({
  x = 0,
  y = 0,
  payload,
}) => {
  const value = payload?.value ?? '';
  const lines = wrapAxisLabel(value);
  return (
    <g transform={`translate(${x},${y + 20})`}>
      <title>{value}</title>
      <text x={0} y={0} textAnchor="middle" fill="#475569" fontSize={11}>
        {lines.map((line, i) => (
          <tspan key={i} x={0} dy={i === 0 ? 0 : 14}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
};

export function OccurrencesTable({
  facts,
  projectName,
  teams = [],
  onNavigateToRDO,
  onCategoryChange,
  onEligibilityChange,
  onBatchUpdate,
}: OccurrencesTableProps) {
  const canWrite = useCanWriteRdo();
  const editable = canWrite && Boolean(onCategoryChange || onEligibilityChange);

  // Filtros
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [selectedDateIso, setSelectedDateIso] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Gráfico de 2 barras (Horas × Quantidade)
  const [hideUnclassifiedInChart, setHideUnclassifiedInChart] = useState(false);
  const [chartSortBy, setChartSortBy] = useState<'hours' | 'count'>('hours');
  const [showAllChartRows, setShowAllChartRows] = useState(false);

  // Ordenação da tabela
  const [sortKey, setSortKey] = useState<OccurrenceSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Seleção manual em lote
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [batchCategory, setBatchCategory] = useState<string>('__KEEP__');
  const [batchEligibility, setBatchEligibility] = useState<string>('__KEEP__');
  const [batchSaving, setBatchSaving] = useState(false);

  // Cadastro fechado de classificações (aba Parâmetros)
  const classifications = useParametersStore(s => s.occurrenceClassifications);
  const classificationsLoaded = useParametersStore(s => s.loaded);
  const loadParameters = useParametersStore(s => s.actions.loadParameters);

  useEffect(() => {
    if (!classificationsLoaded) loadParameters();
  }, [classificationsLoaded, loadParameters]);

  const classificationNames = useMemo(
    () => sortClassifications(classifications).map(c => c.name),
    [classifications]
  );
  const classificationSet = useMemo(() => new Set(classificationNames), [classificationNames]);

  const teamNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) map.set(t.id, t.name);
    return map;
  }, [teams]);

  // Limpa seleções inválidas ao trocar obra/período
  useEffect(() => {
    const valid = new Set(facts.map(occurrenceKey));
    setSelectedKeys(prev => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter(k => valid.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [facts]);

  // Resumo geral (KPIs + pílulas + faixa de responsabilidade)
  const overallSummary = useMemo(
    () => summarizeOccurrences(facts, classificationSet),
    [facts, classificationSet]
  );

  // Categorias presentes nos dados
  const presentCategories = useMemo(() => {
    const set = new Set<string>();
    let hasUnclassified = false;
    for (const f of facts) {
      const cat = resolveRegisteredCategory(f.category, classificationSet);
      if (cat) set.add(cat);
      else hasUnclassified = true;
    }
    const list = Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return { list, hasUnclassified };
  }, [facts, classificationSet]);

  const presentTeams = useMemo(() => {
    const ids = Array.from(new Set(facts.map(f => f.teamId).filter(Boolean)));
    return ids
      .map(id => ({ id, name: teamNameById.get(id) ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [facts, teamNameById]);

  // Base para gráficos (respeita busca, turma e filtro rápido de responsabilidade)
  const chartBaseFacts = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    return facts.filter(f => {
      const regCat = resolveRegisteredCategory(f.category, classificationSet);
      const elig = normalizeEligibility(f.eligibility);

      if (quickFilter === 'UNCLASSIFIED' && regCat !== '') return false;
      if (quickFilter !== 'ALL' && quickFilter !== 'UNCLASSIFIED' && elig !== quickFilter) return false;
      if (teamFilter !== 'ALL' && f.teamId !== teamFilter) return false;

      if (q) {
        const teamName = teamNameById.get(f.teamId) ?? f.teamId;
        const haystack = normalizeSearchText(`${f.date} ${f.description} ${regCat || UNCLASSIFIED_LABEL} ${teamName} ${elig}`);
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [facts, quickFilter, teamFilter, searchQuery, classificationSet, teamNameById]);

  // Base para a Matriz de Pressão Diária (também respeita classificação selecionada no gráfico)
  const matrixFacts = useMemo(() => {
    if (categoryFilter === 'ALL') return chartBaseFacts;
    return chartBaseFacts.filter(f => {
      const regCat = resolveRegisteredCategory(f.category, classificationSet);
      return categoryFilter === '__UNCLASSIFIED__' ? regCat === '' : regCat === categoryFilter;
    });
  }, [chartBaseFacts, categoryFilter, classificationSet]);

  const dailyPressure = useMemo(
    () => buildDailyPressureByDate(matrixFacts, classificationSet),
    [matrixFacts, classificationSet]
  );

  // Ranking por tipo (para gráfico de 2 barras: Horas × Quantidade)
  const ranking = useMemo(
    () =>
      buildClassificationRanking(chartBaseFacts, classificationSet, {
        hideUnclassified: hideUnclassifiedInChart,
        sortBy: chartSortBy,
      }),
    [chartBaseFacts, classificationSet, hideUnclassifiedInChart, chartSortBy]
  );

  const visibleRanking = showAllChartRows ? ranking : ranking.slice(0, TOP_CHART_LIMIT);

  // Fatos filtrados para a tabela (inclui filtro de categoria e dia da matriz)
  const filtered = useMemo(() => {
    return matrixFacts.filter(f => {
      if (selectedDateIso && toIsoDate(f.date) !== selectedDateIso) return false;
      return true;
    });
  }, [matrixFacts, selectedDateIso]);

  const sorted = useMemo(
    () => sortOccurrenceFacts(filtered, sortKey, sortDir, classificationSet, teamNameById),
    [filtered, sortKey, sortDir, classificationSet, teamNameById]
  );

  const hasActiveFilters =
    quickFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    teamFilter !== 'ALL' ||
    selectedDateIso !== null ||
    searchQuery.trim() !== '';

  const clearAllFilters = () => {
    setQuickFilter('ALL');
    setCategoryFilter('ALL');
    setTeamFilter('ALL');
    setSelectedDateIso(null);
    setSearchQuery('');
  };

  const handleSort = (key: OccurrenceSortKey) => {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'date' || key === 'impactHours' ? 'desc' : 'asc');
    }
  };

  const toggleChartCategory = (rowName: string, isUnclassified: boolean) => {
    const targetVal = isUnclassified ? '__UNCLASSIFIED__' : rowName;
    setCategoryFilter(prev => (prev === targetVal ? 'ALL' : targetVal));
  };

  const toggleQuickFilter = (target: QuickFilter) => {
    setQuickFilter(prev => (prev === target ? 'ALL' : target));
  };

  // Seleção em lote
  const visibleKeys = useMemo(() => sorted.map(occurrenceKey), [sorted]);
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every(k => selectedKeys.has(k));
  const someVisibleSelected =
    !allVisibleSelected && visibleKeys.some(k => selectedKeys.has(k));

  const toggleSelectAllVisible = () => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleKeys.forEach(k => next.delete(k));
      } else {
        visibleKeys.forEach(k => next.add(k));
      }
      return next;
    });
  };

  const toggleRowSelection = (key: string) => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedKeys(new Set());
    setBatchCategory('__KEEP__');
    setBatchEligibility('__KEEP__');
  };

  const handleApplyBatch = async () => {
    if (!onBatchUpdate || selectedKeys.size === 0) return;
    const patch: { category?: string; eligibility?: string } = {};
    if (batchCategory !== '__KEEP__') patch.category = batchCategory;
    if (batchEligibility !== '__KEEP__') patch.eligibility = batchEligibility;
    if (patch.category === undefined && patch.eligibility === undefined) return;

    const targets = facts
      .filter(f => selectedKeys.has(occurrenceKey(f)))
      .map(f => ({ rdoId: f.rdoId, occurrenceIndex: f.occurrenceIndex }));

    setBatchSaving(true);
    try {
      await onBatchUpdate(targets, patch);
      clearSelection();
    } finally {
      setBatchSaving(false);
    }
  };

  const handleExportExcel = () => {
    const detailed = sorted.map(f => {
      const regCat = resolveRegisteredCategory(f.category, classificationSet);
      const elig = normalizeEligibility(f.eligibility);
      return {
        Data: f.date,
        Descrição: f.description,
        Classificação: regCat || UNCLASSIFIED_LABEL,
        Turma: teamNameById.get(f.teamId) || f.teamId,
        'Impacto (h)': f.status === 'SEM_DURACAO_EXPLICITA' ? '—' : Number(f.impactHours.toFixed(2)),
        Responsabilidade: ELIGIBILITY_META[elig].shortLabel,
      };
    });

    const summaryRows = buildClassificationRanking(sorted, classificationSet).map(r => ({
      Classificação: r.name,
      Ocorrências: r.count,
      'Horas Totais (h)': r.totalHours,
      'Média (h/ocorr.)': r.avgHours,
      '% das Horas': Number(r.pctHours.toFixed(1)),
      'Contratante (h)': r.contratanteHours,
      'Contratada (h)': r.contratadaHours,
      'Força maior (h)': r.forcaMaiorHours,
      'Não classificado (h)': r.naoClassificadoHours,
    }));

    const dailyRows = Array.from(buildDailyPressureByDate(sorted, classificationSet).byDate.values())
      .sort((a, b) => a.iso.localeCompare(b.iso))
      .map(d => ({
        Data: d.brDate,
        'Qtd. Impactos': d.count,
        'Horas Impactadas (h)': d.hours,
        'Contratante (h)': d.contratanteHours,
        'Contratada (h)': d.contratadaHours,
        'Força maior (h)': d.forcaMaiorHours,
      }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailed), 'Ocorrências');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumo por Tipo');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailyRows), 'Pressão Diária');
    XLSX.writeFile(wb, `Ocorrencias_${(projectName || 'Projeto').replace(/[\\/:*?"<>|]/g, '_')}.xlsx`);
  };

  const SortIcon = ({ k }: { k: OccurrenceSortKey }) =>
    sortKey === k ? (
      sortDir === 'asc' ? (
        <ChevronUp className="inline h-3.5 w-3.5 text-slate-900" />
      ) : (
        <ChevronDown className="inline h-3.5 w-3.5 text-slate-900" />
      )
    ) : null;

  const contratante = overallSummary.byEligibility['Contratante'];
  const contratada = overallSummary.byEligibility['Contratada'];
  const forcaMaior = overallSummary.byEligibility['Força maior'];

  return (
    <div className="space-y-4 text-slate-900">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              Classificação de Ocorrências
            </h2>
            {overallSummary.totalCount > 0 && (
              <Badge tone={overallSummary.unclassifiedCount === 0 ? 'success' : 'warning'}>
                {overallSummary.classifiedCount}/{overallSummary.totalCount} classificadas ({overallSummary.classifiedPercent}%)
              </Badge>
            )}
          </div>
          {projectName && (
            <p className="mt-0.5 text-sm text-slate-500">
              Projeto: <strong className="font-medium text-slate-700">{projectName}</strong> · Classificação manual conforme cadastro de Parâmetros
            </p>
          )}
        </div>
        <Button variant="secondary" icon={Download} onClick={handleExportExcel} disabled={sorted.length === 0}>
          Exportar Excel
        </Button>
      </div>

      {/* KPIs Executivos */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {/* 1. Total + Progresso */}
        <button
          type="button"
          onClick={clearAllFilters}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">Total de Ocorrências</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {overallSummary.totalCount.toLocaleString('pt-BR')}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${overallSummary.classifiedPercent}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            {overallSummary.classifiedPercent}% classificadas manualmente
          </p>
        </button>

        {/* 2. Horas Impactadas */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-left">
          <p className="text-xs font-medium text-slate-500">Horas Impactadas</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {fmtNum(overallSummary.totalHours)} <span className="text-sm font-medium text-slate-500">h</span>
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            Média {fmtNum(overallSummary.avgHours)} h / ocorr.
            {overallSummary.withoutDurationCount > 0 && (
              <span className="block text-amber-700">
                {overallSummary.withoutDurationCount} sem duração explícita
              </span>
            )}
          </p>
        </div>

        {/* 3. Contratante (Pleito) */}
        <button
          type="button"
          onClick={() => toggleQuickFilter('Contratante')}
          className={`rounded-xl border bg-white p-4 text-left transition ${
            quickFilter === 'Contratante'
              ? 'border-blue-500 ring-2 ring-blue-500/20'
              : 'border-slate-200 hover:border-blue-300'
          }`}
        >
          <p className="text-xs font-medium text-blue-700">Contratante (Pleito)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-blue-700">
            {fmtNum(contratante.hours)} <span className="text-sm font-medium">h</span>
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            <strong className="text-slate-700">{contratante.count}</strong> ocorr. · {fmtPct(contratante.pctHours)} das horas
          </p>
        </button>

        {/* 4. Contratada & Força Maior */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-left">
          <p className="text-xs font-medium text-slate-500">Contratada / Força maior</p>
          <div className="mt-1.5 space-y-1.5">
            <button
              type="button"
              onClick={() => toggleQuickFilter('Contratada')}
              className={`flex w-full items-center justify-between rounded-md px-1.5 py-0.5 text-xs transition ${
                quickFilter === 'Contratada' ? 'bg-amber-100 font-semibold text-amber-900' : 'hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-1.5 text-amber-700">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Contratada
              </span>
              <span className="font-semibold tabular-nums text-slate-800">
                {fmtNum(contratada.hours)} h <span className="font-normal text-slate-500">({contratada.count})</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => toggleQuickFilter('Força maior')}
              className={`flex w-full items-center justify-between rounded-md px-1.5 py-0.5 text-xs transition ${
                quickFilter === 'Força maior' ? 'bg-rose-100 font-semibold text-rose-900' : 'hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-1.5 text-rose-700">
                <span className="h-2 w-2 rounded-full bg-rose-600" />
                Força maior
              </span>
              <span className="font-semibold tabular-nums text-slate-800">
                {fmtNum(forcaMaior.hours)} h <span className="font-normal text-slate-500">({forcaMaior.count})</span>
              </span>
            </button>
          </div>
        </div>

        {/* 5. Pendentes de Classificação */}
        <button
          type="button"
          onClick={() => toggleQuickFilter('UNCLASSIFIED')}
          className={`rounded-xl border p-4 text-left transition ${
            quickFilter === 'UNCLASSIFIED'
              ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-500/20'
              : overallSummary.unclassifiedCount > 0
                ? 'border-amber-200 bg-amber-50/50 hover:border-amber-300'
                : 'border-emerald-200 bg-emerald-50/40'
          }`}
        >
          <p className={`text-xs font-medium ${overallSummary.unclassifiedCount > 0 ? 'text-amber-800' : 'text-emerald-700'}`}>
            Pendentes de Triagem
          </p>
          <p className={`mt-1 text-2xl font-bold tabular-nums ${overallSummary.unclassifiedCount > 0 ? 'text-amber-900' : 'text-emerald-700'}`}>
            {overallSummary.unclassifiedCount}
          </p>
          <p className="mt-2 text-[11px] text-slate-600">
            {overallSummary.unclassifiedCount > 0
              ? `${fmtNum(overallSummary.unclassifiedHours)} h sem classificar · clique para filtrar`
              : 'Todas as ocorrências classificadas'}
          </p>
        </button>
      </div>

      {/* Painel Analítico: Gráfico de 2 Barras (Horas × Qtd.) + Matriz de Pressão Diária */}
      {chartBaseFacts.length > 0 && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Esquerda (7 cols): Gráfico de 2 Barras por Tipo (Horas × Quantidade) */}
          <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 xl:col-span-7">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Impacto por Tipo · Horas × Quantidade
                </h3>
                <p className="text-xs text-slate-500">
                  Compare duração total (h) e frequência de paradas · clique para filtrar
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Ordenação por Horas ou Qtd */}
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setChartSortBy('hours')}
                    className={`rounded-md px-2 py-1 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/30 ${
                      chartSortBy === 'hours' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Por Horas
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartSortBy('count')}
                    className={`rounded-md px-2 py-1 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/30 ${
                      chartSortBy === 'count' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Por Qtd.
                  </button>
                </div>

                {categoryFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <X className="h-3 w-3" /> Limpar
                  </button>
                )}

                {overallSummary.unclassifiedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setHideUnclassifiedInChart(v => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      hideUnclassifiedInChart
                        ? 'border-[#0b1d4f] bg-[#0b1d4f] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {hideUnclassifiedInChart ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {hideUnclassifiedInChart ? 'Mostrar não classif.' : 'Ocultar não classif.'}
                  </button>
                )}
              </div>
            </div>

            {visibleRanking.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center text-xs text-slate-500">
                <AlertCircle className="mb-2 h-5 w-5 text-slate-400" />
                Nenhuma ocorrência classificada ainda para exibir no gráfico.
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <div style={{ minWidth: Math.max(460, visibleRanking.length * 104), height: 340 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={visibleRanking}
                      margin={{ top: 22, right: 12, left: 0, bottom: 16 }}
                      barGap={4}
                      barSize={30}
                      barCategoryGap="28%"
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="name"
                        interval={0}
                        tickLine={false}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tick={<WrappedXAxisTick />}
                        height={76}
                      />
                      <YAxis
                        yAxisId="hours"
                        orientation="left"
                        stroke="#2563eb"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={v => `${v}h`}
                        width={42}
                      />
                      <YAxis
                        yAxisId="count"
                        orientation="right"
                        stroke="#0d9488"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                        width={34}
                      />
                      <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0]?.payload as (typeof visibleRanking)[number] | undefined;
                          if (!row) return null;
                          return (
                            <div className="max-w-xs rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg">
                              <p className="font-semibold text-slate-900">{row.name}</p>
                              <div className="mt-2 space-y-1 tabular-nums">
                                <div className="flex items-center justify-between gap-4">
                                  <span className="flex items-center gap-1.5 text-slate-600">
                                    <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
                                    Horas impactadas
                                  </span>
                                  <strong className="text-slate-900">
                                    {fmtNum(row.totalHours)} h ({fmtPct(row.pctHours)})
                                  </strong>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="flex items-center gap-1.5 text-slate-600">
                                    <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" />
                                    Quantidade
                                  </span>
                                  <strong className="text-slate-900">
                                    {row.count} {row.count === 1 ? 'impacto' : 'impactos'} ({fmtPct(row.pctCount)})
                                  </strong>
                                </div>
                                <p className="pt-1 text-[11px] text-slate-500">
                                  Média: <strong className="text-slate-700">{fmtNum(row.avgHours)} h</strong> / impacto
                                </p>
                              </div>
                              <p className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-400">
                                Clique na barra para filtrar a tabela e a matriz
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        yAxisId="hours"
                        dataKey="totalHours"
                        name="Horas impactadas"
                        fill="#2563eb"
                        radius={[4, 4, 0, 0]}
                        cursor="pointer"
                        onClick={(_entry, index) => {
                          const row = visibleRanking[index];
                          if (row) toggleChartCategory(row.name, row.isUnclassified);
                        }}
                      >
                        {visibleRanking.map(row => {
                          const isSelected =
                            categoryFilter === 'ALL' ||
                            (row.isUnclassified && categoryFilter === '__UNCLASSIFIED__') ||
                            (!row.isUnclassified && categoryFilter === row.name);
                          return (
                            <Cell
                              key={row.name}
                              fill="#2563eb"
                              fillOpacity={isSelected ? 1 : 0.25}
                            />
                          );
                        })}
                        <LabelList
                          dataKey="totalHours"
                          position="top"
                          formatter={(val: unknown) => {
                            const n = Number(val);
                            return n > 0 ? `${fmtNum(n)}h` : '';
                          }}
                          style={{ fontSize: 10, fontWeight: 600, fill: '#1d4ed8' }}
                        />
                      </Bar>
                      <Bar
                        yAxisId="count"
                        dataKey="count"
                        name="Quantidade"
                        fill="#0d9488"
                        radius={[4, 4, 0, 0]}
                        cursor="pointer"
                        onClick={(_entry, index) => {
                          const row = visibleRanking[index];
                          if (row) toggleChartCategory(row.name, row.isUnclassified);
                        }}
                      >
                        {visibleRanking.map(row => {
                          const isSelected =
                            categoryFilter === 'ALL' ||
                            (row.isUnclassified && categoryFilter === '__UNCLASSIFIED__') ||
                            (!row.isUnclassified && categoryFilter === row.name);
                          return (
                            <Cell
                              key={row.name}
                              fill="#0d9488"
                              fillOpacity={isSelected ? 1 : 0.25}
                            />
                          );
                        })}
                        <LabelList
                          dataKey="count"
                          position="top"
                          formatter={(val: unknown) => {
                            const n = Number(val);
                            return n > 0 ? `${n}` : '';
                          }}
                          style={{ fontSize: 10, fontWeight: 600, fill: '#0f766e' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Rodapé: legenda das 2 barras + ver todas */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
                  Horas impactadas (eixo esquerdo)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" />
                  Quantidade de impactos (eixo direito)
                </span>
              </div>
              {ranking.length > TOP_CHART_LIMIT && (
                <button
                  type="button"
                  onClick={() => setShowAllChartRows(v => !v)}
                  className="font-medium text-[#0b1d4f] hover:underline"
                >
                  {showAllChartRows ? `Mostrar Top ${TOP_CHART_LIMIT}` : `Ver todas (${ranking.length})`}
                </button>
              )}
            </div>
          </div>

          {/* Direita (5 cols): Matriz de Pressão Diária */}
          <div className="xl:col-span-5">
            <DailyPressureMatrix
              byDate={dailyPressure.byDate}
              availableMonths={dailyPressure.availableMonths}
              selectedDateIso={selectedDateIso}
              onSelectDateIso={setSelectedDateIso}
            />
          </div>
        </div>
      )}

      {/* Pílulas rápidas + Barra de filtros */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: 'Todas', count: overallSummary.totalCount },
              { id: 'UNCLASSIFIED', label: 'Pendentes', count: overallSummary.unclassifiedCount },
              { id: 'Contratante', label: 'Contratante', count: contratante.count },
              { id: 'Contratada', label: 'Contratada', count: contratada.count },
              { id: 'Força maior', label: 'Força maior', count: forcaMaior.count },
              {
                id: 'Não Classificado',
                label: 'Sem responsabilidade',
                count: overallSummary.byEligibility['Não Classificado'].count,
              },
            ] as { id: QuickFilter; label: string; count: number }[]
          ).map(pill => {
            const active = quickFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setQuickFilter(pill.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-[#0b1d4f] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                }`}
              >
                {pill.label}
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}

          {selectedDateIso && (
            <button
              type="button"
              onClick={() => setSelectedDateIso(null)}
              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
            >
              Dia: {isoToBrDate(selectedDateIso)} <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative min-w-[220px] flex-1">
            <span className="sr-only">Buscar ocorrências</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar por descrição, classificação ou turma..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:outline-none focus:ring-2 focus:ring-[#0b1d4f]/15"
            />
          </label>

          <select
            aria-label="Filtrar por classificação"
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="h-9 max-w-[280px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 focus:border-[#0b1d4f] focus:outline-none focus:ring-2 focus:ring-[#0b1d4f]/15"
          >
            <option value="ALL">Todas as classificações</option>
            {presentCategories.hasUnclassified && (
              <option value="__UNCLASSIFIED__">Não classificada</option>
            )}
            {presentCategories.list.map(cat => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {presentTeams.length > 1 && (
            <select
              aria-label="Filtrar por turma"
              value={teamFilter}
              onChange={e => setTeamFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 focus:border-[#0b1d4f] focus:outline-none focus:ring-2 focus:ring-[#0b1d4f]/15"
            >
              <option value="ALL">Todas as turmas</option>
              {presentTeams.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <Button variant="ghost" icon={FilterX} onClick={clearAllFilters}>
              Limpar filtros
            </Button>
          )}
        </div>
      </div>

      {/* Barra contextual de classificação manual em lote */}
      {editable && onBatchUpdate && selectedKeys.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0b1d4f]/30 bg-[#0b1d4f]/[0.04] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-[#0b1d4f]">
            <Badge tone="info">{selectedKeys.size} selecionada(s)</Badge>
            <span className="text-xs text-slate-600">Classificação manual em lote:</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-64">
              <ClassificationCombobox
                value={batchCategory}
                options={classificationNames}
                onChange={val => setBatchCategory(val)}
                placeholder={UNCLASSIFIED_LABEL}
                keepLabel="Manter classificação atual"
                emptyLabel="Limpar (Não classificada)"
                popoverWidth={360}
              />
            </div>

            <select
              aria-label="Responsabilidade em lote"
              value={batchEligibility}
              onChange={e => setBatchEligibility(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:border-[#0b1d4f] focus:outline-none"
            >
              <option value="__KEEP__">Manter responsabilidade</option>
              {CANONICAL_ELIGIBILITIES.map(elig => (
                <option key={elig} value={elig}>
                  {ELIGIBILITY_META[elig].shortLabel}
                </option>
              ))}
            </select>

            <Button
              variant="primary"
              icon={Check}
              onClick={() => void handleApplyBatch()}
              disabled={batchSaving || (batchCategory === '__KEEP__' && batchEligibility === '__KEEP__')}
              className="h-8 px-3 text-xs"
            >
              {batchSaving ? 'Salvando...' : 'Aplicar'}
            </Button>

            <Button variant="ghost" onClick={clearSelection} disabled={batchSaving} className="h-8 px-2.5 text-xs">
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Tabela de Ocorrências */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                {editable && onBatchUpdate && (
                  <th className="w-10 px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todas as ocorrências visíveis"
                      checked={allVisibleSelected}
                      ref={el => {
                        if (el) el.indeterminate = someVisibleSelected;
                      }}
                      onChange={toggleSelectAllVisible}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[#0b1d4f]"
                    />
                  </th>
                )}
                <th
                  className="cursor-pointer whitespace-nowrap px-3 py-2.5 select-none hover:text-slate-800"
                  onClick={() => handleSort('date')}
                >
                  Data <SortIcon k="date" />
                </th>
                <th
                  className="cursor-pointer px-3 py-2.5 select-none hover:text-slate-800"
                  onClick={() => handleSort('description')}
                >
                  Descrição <SortIcon k="description" />
                </th>
                <th
                  className="cursor-pointer whitespace-nowrap px-3 py-2.5 select-none hover:text-slate-800"
                  onClick={() => handleSort('category')}
                >
                  Classificação <SortIcon k="category" />
                </th>
                <th
                  className="cursor-pointer whitespace-nowrap px-3 py-2.5 select-none hover:text-slate-800"
                  onClick={() => handleSort('team')}
                >
                  Turma <SortIcon k="team" />
                </th>
                <th
                  className="cursor-pointer whitespace-nowrap px-3 py-2.5 text-right select-none hover:text-slate-800"
                  onClick={() => handleSort('impactHours')}
                >
                  Impacto (h) <SortIcon k="impactHours" />
                </th>
                <th
                  className="cursor-pointer whitespace-nowrap px-3 py-2.5 select-none hover:text-slate-800"
                  onClick={() => handleSort('eligibility')}
                >
                  Responsabilidade <SortIcon k="eligibility" />
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 text-center">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sorted.map(f => {
                const key = occurrenceKey(f);
                const regCat = resolveRegisteredCategory(f.category, classificationSet);
                const isPending = regCat === '';
                const elig = normalizeEligibility(f.eligibility);
                const eligMeta = ELIGIBILITY_META[elig];
                const isChecked = selectedKeys.has(key);

                return (
                  <tr
                    key={key}
                    className={`transition-colors ${
                      isChecked
                        ? 'bg-[#0b1d4f]/[0.04]'
                        : isPending
                          ? 'bg-amber-50/30 hover:bg-amber-50/60'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    {editable && onBatchUpdate && (
                      <td className="px-3 py-2 text-center align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ocorrência de ${f.date}`}
                          checked={isChecked}
                          onChange={() => toggleRowSelection(key)}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[#0b1d4f]"
                        />
                      </td>
                    )}
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-slate-500">
                      {f.date}
                    </td>
                    <td className="min-w-[220px] max-w-[360px] px-3 py-2.5 text-[13px] leading-snug text-slate-800">
                      {f.description}
                    </td>
                    <td className="min-w-[260px] max-w-[340px] px-3 py-2">
                      <ClassificationCombobox
                        value={regCat}
                        options={classificationNames}
                        disabled={!editable || !onCategoryChange}
                        highlightEmpty={isPending}
                        placeholder="Não classificada — buscar..."
                        emptyLabel="Não classificada"
                        onChange={nextCat => onCategoryChange?.(f.rdoId, f.occurrenceIndex, nextCat)}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">
                      {teamNameById.get(f.teamId) || f.teamId}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2.5 text-right text-xs font-semibold tabular-nums ${
                        f.impactHours > 0 ? 'text-amber-700' : 'text-slate-400'
                      }`}
                    >
                      {f.status === 'SEM_DURACAO_EXPLICITA' ? '—' : fmtNum(f.impactHours)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <select
                        aria-label="Responsabilidade da ocorrência"
                        value={elig}
                        disabled={!editable || !onEligibilityChange}
                        onChange={e => onEligibilityChange?.(f.rdoId, f.occurrenceIndex, e.target.value)}
                        style={{
                          backgroundColor: eligMeta.bgColor,
                          color: eligMeta.textColor,
                          borderColor: eligMeta.borderColor,
                        }}
                        className="h-8 cursor-pointer rounded-lg border px-2.5 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/25 disabled:cursor-not-allowed disabled:opacity-70"
                      >
                        {CANONICAL_ELIGIBILITIES.map(opt => (
                          <option key={opt} value={opt} className="bg-white text-slate-900">
                            {ELIGIBILITY_META[opt].shortLabel}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-center">
                      {onNavigateToRDO && (
                        <button
                          type="button"
                          onClick={() => onNavigateToRDO(f.rdoId, f.teamId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-100"
                        >
                          RDO <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

              {sorted.length === 0 && (
                <tr>
                  <td
                    colSpan={editable && onBatchUpdate ? 8 : 7}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    Nenhuma ocorrência encontrada com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
          <span>
            Mostrando <strong className="text-slate-700">{sorted.length}</strong> de{' '}
            <strong className="text-slate-700">{facts.length}</strong> ocorrência(s)
          </span>
          <span className="tabular-nums">
            Total exibido:{' '}
            <strong className="text-slate-700">
              {fmtNum(sorted.reduce((sum, f) => sum + (f.impactHours || 0), 0))} h
            </strong>
          </span>
        </div>
      </div>
    </div>
  );
}
