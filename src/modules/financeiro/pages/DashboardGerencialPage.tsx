import React, { useEffect, useMemo, useState, useRef } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DreTable,
} from '../components/DreTable';
import {
  MESES_CURTOS,
  MonthMultiSelect,
} from '../components/MonthMultiSelect';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Filter,
  RotateCcw,
  Table2,
} from 'lucide-react';
import {
  COMPARATIVOS_GERENCIAIS,
  ComparativoGerencial,
  computeDashboardGerencial,
  FinConsultaPayload,
  fmtBrl,
  fmtBrlCompact,
  fmtDeltaPct,
  fmtPct,
  GerencialFilters,
  INDICADORES_GERENCIAIS,
  IndicadorCardResult,
  IndicadorGerencial,
  MESES_PT,
  ReceitaBaseMode,
  StatusTone,
} from '../lib/gerencialEngine';

interface DashboardGerencialPageProps {
  payload: FinConsultaPayload;
  onOpenCargas?: () => void;
}

const FONTE_LABELS: Record<string, string> = {
  dim_centro_custo: 'Dimensão Centros de Custo',
  dim_conta: 'Dimensão Contas',
  razao_totvs: 'Razão TOTVS',
  valores_gerenciais: 'Valores Gerenciais',
  budget: 'Budget',
  forecast: 'Forecast',
  plano_versoes: 'Versões Budget/Forecast',
  medicoes_obra: 'Medições de Obra',
};

const TONE_BADGE: Record<StatusTone, string> = {
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  yellow: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  gray: 'bg-slate-100 text-slate-500 border-slate-200',
};

const TONE_PILL: Record<StatusTone, string> = {
  blue: 'bg-blue-100/80 text-blue-800',
  green: 'bg-emerald-100/80 text-emerald-800',
  yellow: 'bg-amber-100/80 text-amber-800',
  red: 'bg-rose-100/80 text-rose-800',
  gray: 'bg-slate-100 text-slate-500',
};


const formatIndicadorValue = (
  value: number | null,
  indicador: IndicadorGerencial,
  compact = false
): string => {
  if (indicador === 'Margem Bruta') return fmtPct(value, 1);
  return compact ? fmtBrlCompact(value) : fmtBrl(value);
};

const formatIndicadorDelta = (
  delta: number | null,
  indicador: IndicadorGerencial
): string => {
  if (delta === null || delta === undefined) return '–';
  if (indicador === 'Margem Bruta') return fmtDeltaPct(delta);
  const prefix = delta > 0.005 ? '+' : '';
  return `${prefix}${fmtBrlCompact(delta)}`;
};

// ─── Anel Circular de Progresso (SVG) ────────────────────────────────────────

const ProgressRing: React.FC<{
  pct: number;
  atingimento: number | null;
  color: string;
  size?: number;
  strokeWidth?: number;
}> = ({ pct, atingimento, color, size = 86, strokeWidth = 8 }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, pct)) / 100;
  const offset = circumference * (1 - clamped);

  return (
    <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-sm font-bold tabular-nums text-slate-900">
          {atingimento !== null ? fmtPct(atingimento, 0) : '–'}
        </span>
        <span className="text-[10px] font-medium text-slate-400">ating.</span>
      </div>
    </div>
  );
};

// ─── Card de Indicador (Receita, Custos das obras, Custos da sede, Margem) ────

const formatCardValue = (value: number | null, card: IndicadorCardResult, compact: boolean): string =>
  card.format === 'pct' ? fmtPct(value, 1) : compact ? fmtBrlCompact(value) : fmtBrl(value);

const formatCardDelta = (delta: number | null, card: IndicadorCardResult): string => {
  if (delta === null || delta === undefined) return '–';
  if (card.format === 'pct') return fmtDeltaPct(delta);
  const prefix = delta > 0.005 ? '+' : '';
  return `${prefix}${fmtBrlCompact(delta)}`;
};

const IndicadorCard: React.FC<{
  card: IndicadorCardResult;
  comparativo: ComparativoGerencial;
}> = ({ card, comparativo }) => {
  const deltaText = formatCardDelta(card.delta, card);
  const deltaTooltip =
    card.delta !== null && card.format === 'brl' ? `${card.delta > 0 ? '+' : ''}${fmtBrl(card.delta)}` : deltaText;

  return (
    <div className="flex flex-1 items-center gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <ProgressRing pct={card.ringPct} atingimento={card.atingimento} color={card.color} size={64} strokeWidth={6} />

      <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <h3 className="truncate text-base font-bold text-slate-900">{card.title}</h3>
          <p className="truncate text-[11px] text-slate-400">{card.subtitle}</p>
          <span
            className={`mt-1 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONE_BADGE[card.tone]}`}
          >
            {card.statusLabel}
          </span>
        </div>

        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Realizado</div>
          <div
            className="truncate text-lg font-bold tabular-nums text-slate-900"
            title={formatCardValue(card.real, card, false)}
          >
            {formatCardValue(card.real, card, true)}
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{comparativo}</div>
          <div
            className="truncate text-sm font-semibold tabular-nums text-slate-700"
            title={formatCardValue(card.comp, card, false)}
          >
            {formatCardValue(card.comp, card, true)}
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Desvio</div>
          <div className="truncate text-sm font-semibold tabular-nums" style={{ color: card.color }} title={deltaTooltip}>
            {deltaText}
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Página Principal: Dashboard Gerencial ───────────────────────────────────

export const DashboardGerencialPage: React.FC<DashboardGerencialPageProps> = ({
  payload,
  onOpenCargas,
}) => {
  const defaultAno = payload.meta.anosDisponiveis[0] ?? new Date().getFullYear();
  const defaultReceitaBase: ReceitaBaseMode = payload.meta.temMedicao ? 'medicao' : 'faturamento';

  const [indicador, setIndicador] = useState<IndicadorGerencial>('Margem Bruta');
  const [tipo, setTipo] = useState<ComparativoGerencial>('Budget');
  const [anos, setAnos] = useState<number[]>([defaultAno]);
  const [meses, setMeses] = useState<number[]>([]);
  const [tipoCC, setTipoCC] = useState<string[]>([]);
  const [regional, setRegional] = useState<string[]>([]);
  const [receitaBase, setReceitaBase] = useState<ReceitaBaseMode>(defaultReceitaBase);

  const [monthlyView, setMonthlyView] = useState<'table' | 'chart'>('table');

  // Mantém receitaBase coerente se o payload atualizar (ex.: após carregar medições)
  // Quando as medições chegam (ou somem) com a base atualizada, o padrão acompanha: Medição se houver.
  const tinhaMedicao = useRef(payload.meta.temMedicao);
  useEffect(() => {
    if (payload.meta.temMedicao === tinhaMedicao.current) return;
    tinhaMedicao.current = payload.meta.temMedicao;
    setReceitaBase(payload.meta.temMedicao ? 'medicao' : 'faturamento');
  }, [payload.meta.temMedicao]);

  const filters: GerencialFilters = useMemo(
    () => ({ indicador, tipo, tipoCC, regional, anos, meses, receitaBase }),
    [indicador, tipo, tipoCC, regional, anos, meses, receitaBase]
  );

  const snapshot = useMemo(
    () => computeDashboardGerencial(payload, filters),
    [payload, filters]
  );

  const hasCustomFilters =
    meses.length > 0 ||
    tipoCC.length > 0 ||
    regional.length > 0 ||
    anos.length !== 1 ||
    anos[0] !== defaultAno;

  const resetFilters = () => {
    setAnos([defaultAno]);
    setMeses([]);
    setTipoCC([]);
    setRegional([]);
  };

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter(x => x !== value) : [...list, value]);
  };

  const toggleMonthClick = (m: number) => {
    if (meses.length === 1 && meses[0] === m) {
      setMeses([]);
    } else {
      setMeses([m]);
    }
  };

  // Versões vigentes de Budget / Forecast para os anos selecionados
  const versoesVisiveis = useMemo(() => {
    const anosAlvo = anos.length > 0 ? new Set(anos) : new Set(snapshot.options.anos);
    return payload.meta.versoes.filter(v => anosAlvo.has(v.ano));
  }, [payload.meta.versoes, anos, snapshot.options.anos]);

  // Dados para gráfico de evolução mensal (sem a linha Total)
  const chartData = useMemo(
    () =>
      snapshot.monthly
        .filter(r => !r.isTotal && r.month !== null)
        .map(r => {
          const mult = indicador === 'Margem Bruta' ? 100 : 1;
          return {
            name: MESES_CURTOS[(r.month ?? 1) - 1],
            month: r.month,
            Budget: r.budget !== null ? Number((r.budget * mult).toFixed(2)) : null,
            Forecast: r.forecast !== null ? Number((r.forecast * mult).toFixed(2)) : null,
            Real: r.real !== null ? Number((r.real * mult).toFixed(2)) : null,
          };
        }),
    [snapshot.monthly, indicador]
  );


  const missingDims =
    payload.meta.fontesAusentes.includes('dim_centro_custo') ||
    payload.meta.fontesAusentes.includes('dim_conta');
  const otherMissing = payload.meta.fontesAusentes.filter(
    f => f !== 'medicoes_obra' && f !== 'plano_versoes'
  );

  return (
    <div className="space-y-5">
      {/* Alerta claro quando faltam dimensões ou bases principais no BigQuery */}
      {otherMissing.length > 0 && (
        <div
          className={`rounded-2xl border p-4 ${
            missingDims
              ? 'border-amber-300 bg-amber-50/90 text-amber-950'
              : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  missingDims ? 'text-amber-600' : 'text-slate-400'
                }`}
              />
              <div className="space-y-2">
                <div>
                  <h3 className="text-sm font-bold">
                    {missingDims
                      ? 'Faltam as planilhas de Dimensões no BigQuery para calcular o Gerencial'
                      : 'Algumas fontes financeiras ainda não foram carregadas no BigQuery'}
                  </h3>
                  <p className="mt-0.5 text-xs opacity-90">
                    {missingDims
                      ? 'Sem a Planilha Dimensão (Centros de Custo e Contas), o sistema não consegue classificar as contas do Razão em Receita, Impostos, Despesas e Regionais.'
                      : 'Os cálculos abaixo já consideram todas as fontes carregadas até o momento.'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {payload.meta.fontesCarregadas.map(f => (
                    <span
                      key={f}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {FONTE_LABELS[f] ?? f}
                    </span>
                  ))}
                  {otherMissing.map(f => (
                    <span
                      key={f}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900"
                    >
                      Pendente: {FONTE_LABELS[f] ?? f}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {onOpenCargas && (
              <button
                type="button"
                onClick={onOpenCargas}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0b1d4f] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#132c70]"
              >
                <Database className="h-3.5 w-3.5" />
                Abrir Cargas Financeiras
              </button>
            )}
          </div>
        </div>
      )}

      {/* Barra de Filtros */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3">
          {/* Linha 1: Indicador, Comparativo, Base de Receita, Versões */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {/* Indicador */}
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                {INDICADORES_GERENCIAIS.map(ind => (
                  <button
                    key={ind}
                    type="button"
                    onClick={() => setIndicador(ind)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      indicador === ind
                        ? 'bg-[#0b1d4f] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ind}
                  </button>
                ))}
              </div>

              {/* Comparativo */}
              <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
                {COMPARATIVOS_GERENCIAIS.map(comp => (
                  <button
                    key={comp}
                    type="button"
                    onClick={() => setTipo(comp)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      tipo === comp
                        ? 'bg-white text-[#0b1d4f] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    vs {comp}
                  </button>
                ))}
              </div>

              {/* Alternador Medições vs Faturamento quando houver medições */}
              {payload.meta.temMedicao && (
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={() => setReceitaBase('medicao')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      receitaBase === 'medicao'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Medições
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceitaBase('faturamento')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      receitaBase === 'faturamento'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Faturamento
                  </button>
                </div>
              )}
            </div>

            {/* Versões vigentes */}
            {versoesVisiveis.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                {versoesVisiveis.map(v => (
                  <span
                    key={`${v.tipo}-${v.ano}-${v.nome}`}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-600"
                  >
                    {v.tipo === 'budget' ? 'Budget' : 'Forecast'} {v.ano}:{' '}
                    <strong className="text-slate-800">{v.nome}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Linha 2: Ano, Meses, Tipo CC, Regional, Limpar */}
          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filtros:
            </span>

            {/* Ano */}
            <select
              aria-label="Ano"
              value={anos.length === 1 ? String(anos[0]) : 'ALL'}
              onChange={e => {
                const v = e.target.value;
                setAnos(v === 'ALL' ? [] : [Number(v)]);
              }}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 focus:border-[#0b1d4f] focus:outline-none"
            >
              <option value="ALL">Todos os anos</option>
              {snapshot.options.anos.map(a => (
                <option key={a} value={a}>
                  Ano {a}
                </option>
              ))}
            </select>

            {/* Meses */}
            <MonthMultiSelect selected={meses} onChange={setMeses} />

            {/* Tipo CC */}
            {snapshot.options.tipoCC.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-l border-slate-200 pl-2.5">
                <span className="mr-1 text-[11px] font-medium text-slate-400">Tipo CC:</span>
                {snapshot.options.tipoCC.map(tc => {
                  const active = tipoCC.includes(tc);
                  return (
                    <button
                      key={tc}
                      type="button"
                      onClick={() => toggleItem(tipoCC, tc, setTipoCC)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'border-[#0b1d4f] bg-[#0b1d4f] text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {tc}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Regional */}
            {snapshot.options.regionais.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-l border-slate-200 pl-2.5">
                <span className="mr-1 text-[11px] font-medium text-slate-400">Regional:</span>
                {snapshot.options.regionais.map(reg => {
                  const active = regional.includes(reg);
                  return (
                    <button
                      key={reg}
                      type="button"
                      onClick={() => toggleItem(regional, reg, setRegional)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'border-[#0b1d4f] bg-[#0b1d4f] text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {reg}
                    </button>
                  );
                })}
              </div>
            )}

            {hasCustomFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Limpar filtros
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Linha 1: Evolução Mensal (esquerda) + Cards Indicadores (direita) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Evolução Mensal */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Evolução Mensal · {indicador}
              </h2>
              <p className="text-[11px] text-slate-500">
                Clique em um mês na tabela para filtrar o período
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setMonthlyView('table')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  monthlyView === 'table'
                    ? 'bg-white text-[#0b1d4f] shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Tabela
              </button>
              <button
                type="button"
                onClick={() => setMonthlyView('chart')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  monthlyView === 'chart'
                    ? 'bg-white text-[#0b1d4f] shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Gráfico
              </button>
            </div>
          </div>

          {monthlyView === 'table' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <th className="py-2 pr-2">Mês</th>
                    <th className="px-2 py-2 text-right">Budget</th>
                    <th className="px-2 py-2 text-right">Forecast</th>
                    <th className="px-2 py-2 text-right text-slate-700">Real</th>
                    <th className="px-2 py-2 text-right">Desv. Bgt</th>
                    <th className="pl-2 py-2 text-right">Desv. Fcst</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {snapshot.monthly.map(row => {
                    const isSelectedMonth =
                      row.month !== null && meses.includes(row.month);
                    return (
                      <tr
                        key={row.label}
                        onClick={
                          row.month !== null ? () => toggleMonthClick(row.month!) : undefined
                        }
                        className={[
                          row.isTotal
                            ? 'border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900'
                            : 'cursor-pointer hover:bg-blue-50/40',
                          isSelectedMonth ? 'bg-blue-50/70' : '',
                        ].join(' ')}
                      >
                        <td className="whitespace-nowrap py-2 pr-2 font-medium text-slate-800">
                          {row.isTotal ? 'Total' : MESES_PT[(row.month ?? 1) - 1]}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-slate-600">
                          {formatIndicadorValue(row.budget, indicador)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-slate-600">
                          {formatIndicadorValue(row.forecast, indicador)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-slate-900">
                          {formatIndicadorValue(row.real, indicador)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                          {row.desvBudget !== null ? (
                            <span
                              className={`inline-flex min-w-[46px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TONE_PILL[row.desvBudgetTone]}`}
                            >
                              {indicador === 'Margem Bruta' ? fmtDeltaPct(row.desvBudget) : fmtPct(row.desvBudget, 0)}
                            </span>
                          ) : (
                            <span className="text-slate-300">–</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap pl-2 py-2 text-right tabular-nums">
                          {row.desvForecast !== null ? (
                            <span
                              className={`inline-flex min-w-[46px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TONE_PILL[row.desvForecastTone]}`}
                            >
                              {indicador === 'Margem Bruta' ? fmtDeltaPct(row.desvForecast) : fmtPct(row.desvForecast, 0)}
                            </span>
                          ) : (
                            <span className="text-slate-300">–</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-[340px] w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 8 }} barGap={3} barCategoryGap="22%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={v =>
                      indicador === 'Margem Bruta'
                        ? `${v}%`
                        : fmtBrlCompact(Number(v)).replace('R$ ', '')
                    }
                    width={62}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => {
                      if (val === null || val === undefined || val === '') return ['–', ''];
                      const num = Number(val);
                      return indicador === 'Margem Bruta'
                        ? `${num.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
                        : fmtBrl(num);
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  {/* Forecast e Real em colunas; Budget é a linha de referência por cima */}
                  <Bar dataKey="Forecast" fill="#7dd3fc" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="Real" fill="#0b1d4f" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Line
                    type="monotone"
                    dataKey="Budget"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#fff', stroke: '#f59e0b', strokeWidth: 2 }}
                    activeDot={{ r: 5 }}
                    connectNulls
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Cards, um abaixo do outro: Faturamento, Custo Obras, Custo Adm, Margem Bruta */}
        <section className="flex flex-col gap-3 xl:col-span-6">
          {snapshot.cards.map(card => (
            <IndicadorCard key={card.key} card={card} comparativo={tipo} />
          ))}
        </section>
      </div>

      {/* Linha 2: Demonstrativos Financeiros Gerenciais */}
      <DreTable
        titulo="Demonstrativos Financeiros Gerenciais"
        snapshot={snapshot}
        payload={payload}
        tipo={tipo}
        anos={anos}
        meses={meses}
        arquivo="Demonstrativos_Financeiros_Gerenciais"
      />

      {/* Linha 3: Demonstrativos Financeiros Gerenciais — Mês a Mês */}
      <DreTable
        titulo="Demonstrativos Financeiros Gerenciais · Mês a Mês"
        subtitulo={
          <>
            Total consolidado mês a mês (<strong>{tipo}</strong> × Real) · clique nas linhas para expandir Grupo →
            Descrição → Conta e na conta para ver os lançamentos
          </>
        }
        dre={snapshot.dreMensal}
        snapshot={snapshot}
        payload={payload}
        tipo={tipo}
        anos={anos}
        meses={meses}
        arquivo="Demonstrativos_Financeiros_Gerenciais_Mensal"
        permitirModoCompacto
      />
    </div>
  );
};
