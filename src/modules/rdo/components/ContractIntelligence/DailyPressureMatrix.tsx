import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Flame, X } from 'lucide-react';
import {
  buildMonthPressureCalendar,
  DailyOccurrencePressure,
  pressureIntensityLevel,
} from '../../utils/occurrenceAnalytics';
import { isoToBrDate } from '../../utils/priceTableVersioning';

interface DailyPressureMatrixProps {
  byDate: Map<string, DailyOccurrencePressure>;
  availableMonths: string[];
  selectedDateIso: string | null;
  onSelectDateIso: (iso: string | null) => void;
}

type PressureMetric = 'hours' | 'count';

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const;

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

const fmtHours = (v: number) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const LEVEL_STYLES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'border-slate-100 bg-slate-50/70 text-slate-400',
  1: 'border-amber-200 bg-amber-50 text-amber-950 hover:border-amber-300',
  2: 'border-amber-300 bg-amber-200/80 text-amber-950 hover:border-amber-400',
  3: 'border-orange-500 bg-orange-400 text-white hover:bg-orange-500',
  4: 'border-rose-700 bg-rose-600 text-white hover:bg-rose-700',
};

const LEVEL_SWATCH: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-slate-100 border-slate-200',
  1: 'bg-amber-50 border-amber-200',
  2: 'bg-amber-200 border-amber-300',
  3: 'bg-orange-400 border-orange-500',
  4: 'bg-rose-600 border-rose-700',
};

const buildDayTooltip = (p: DailyOccurrencePressure): string => {
  const lines = [
    `${p.brDate} · ${fmtHours(p.hours)} h · ${p.count} ${p.count === 1 ? 'impacto' : 'impactos'}`,
  ];
  const resp: string[] = [];
  if (p.contratanteHours > 0) resp.push(`Contratante: ${fmtHours(p.contratanteHours)} h`);
  if (p.contratadaHours > 0) resp.push(`Contratada: ${fmtHours(p.contratadaHours)} h`);
  if (p.forcaMaiorHours > 0) resp.push(`Força maior: ${fmtHours(p.forcaMaiorHours)} h`);
  if (p.naoClassificadoHours > 0) resp.push(`Não classificado: ${fmtHours(p.naoClassificadoHours)} h`);
  if (resp.length > 0) lines.push(resp.join(' · '));
  if (p.topCategories.length > 0) {
    lines.push(
      'Principais causas: ' +
        p.topCategories.map(c => `${c.name} (${c.count} · ${fmtHours(c.hours)} h)`).join('; ')
    );
  }
  lines.push('Clique para filtrar a tabela por este dia.');
  return lines.join('\n');
};

/**
 * Matriz de Pressão Diária (mapa de calor Seg–Dom):
 * mostra em cada dia a quantidade de impactos e as horas impactadas,
 * com intensidade de cor proporcional ao pico do mês e clique para filtrar a tabela.
 */
export const DailyPressureMatrix: React.FC<DailyPressureMatrixProps> = ({
  byDate,
  availableMonths,
  selectedDateIso,
  onSelectDateIso,
}) => {
  const [metric, setMetric] = useState<PressureMetric>('hours');
  const [monthIdx, setMonthIdx] = useState(0);

  // Mantém índice válido ao trocar de obra ou filtros.
  useEffect(() => {
    setMonthIdx(0);
  }, [availableMonths.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Se o usuário tiver uma data selecionada de outro mês, acompanha o mês dela.
  useEffect(() => {
    if (!selectedDateIso) return;
    const key = selectedDateIso.slice(0, 7);
    const idx = availableMonths.indexOf(key);
    if (idx >= 0) setMonthIdx(idx);
  }, [selectedDateIso, availableMonths]);

  const currentMonthKey = availableMonths[monthIdx] ?? availableMonths[0] ?? null;

  const calendar = useMemo(
    () => (currentMonthKey ? buildMonthPressureCalendar(currentMonthKey, byDate) : null),
    [currentMonthKey, byDate]
  );

  if (!calendar) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-400">
        <CalendarDays className="mb-2 h-5 w-5" />
        Sem ocorrências com data válida para exibir a matriz diária.
      </div>
    );
  }

  const monthTitle = `${MONTHS_PT[calendar.month - 1]} ${calendar.year}`;
  const canPrev = monthIdx < availableMonths.length - 1; // availableMonths é do mais recente para o mais antigo
  const canNext = monthIdx > 0;

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Matriz de Pressão Diária</h3>
          <p className="text-xs text-slate-500">
            Horas e quantidade de impactos por dia · clique no dia para filtrar
          </p>
        </div>

        {/* Alternador de cor: Horas vs Qtd */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setMetric('hours')}
            className={`rounded-md px-2 py-1 transition ${
              metric === 'hours' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Horas
          </button>
          <button
            type="button"
            onClick={() => setMetric('count')}
            className={`rounded-md px-2 py-1 transition ${
              metric === 'count' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Qtd.
          </button>
        </div>
      </div>

      {/* Navegação de mês + resumo mensal */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => setMonthIdx(i => Math.min(availableMonths.length - 1, i + 1))}
            aria-label="Mês anterior com ocorrências"
            className="rounded-md p-1 text-slate-500 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[116px] text-center text-xs font-semibold text-slate-800">
            {monthTitle}
          </span>
          <button
            type="button"
            disabled={!canNext}
            onClick={() => setMonthIdx(i => Math.max(0, i - 1))}
            aria-label="Próximo mês com ocorrências"
            className="rounded-md p-1 text-slate-500 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-slate-600">
          <span>
            <strong className="text-slate-900">{fmtHours(calendar.totalHours)} h</strong>
          </span>
          <span className="text-slate-300">·</span>
          <span>
            <strong className="text-slate-900">{calendar.totalCount}</strong> imp.
          </span>
          <span className="text-slate-300">·</span>
          <span>
            <strong className="text-slate-900">{calendar.daysWithImpact}</strong>{' '}
            {calendar.daysWithImpact === 1 ? 'dia' : 'dias'}
          </span>
        </div>
      </div>

      {selectedDateIso && (
        <div className="mt-2 flex items-center justify-between rounded-lg border border-[#0b1d4f]/25 bg-[#0b1d4f]/[0.04] px-2.5 py-1 text-[11px] text-[#0b1d4f]">
          <span>
            Filtrando dia <strong>{isoToBrDate(selectedDateIso)}</strong>
          </span>
          <button
            type="button"
            onClick={() => onSelectDateIso(null)}
            className="inline-flex items-center gap-0.5 font-medium hover:underline"
          >
            <X className="h-3 w-3" /> Limpar
          </button>
        </div>
      )}

      {/* Grade Seg–Dom */}
      <div className="mt-3">
        <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {WEEKDAYS.map(w => (
            <div key={w}>{w}</div>
          ))}
        </div>

        <div className="space-y-1.5">
          {calendar.weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7 gap-1.5">
              {week.map(cell => {
                if (!cell.inMonth) {
                  return <div key={cell.iso} className="h-14 rounded-lg bg-transparent" aria-hidden="true" />;
                }

                const p = cell.pressure;
                const val = p ? (metric === 'hours' ? p.hours : p.count) : 0;
                const maxVal = metric === 'hours' ? calendar.maxDayHours : calendar.maxDayCount;
                // Se o dia tem ocorrência mas sem duração (0h), marca nível 1 para ficar visível.
                const level: 0 | 1 | 2 | 3 | 4 = p
                  ? val > 0
                    ? pressureIntensityLevel(val, maxVal)
                    : 1
                  : 0;
                const isSelected = selectedDateIso === cell.iso;
                const isDark = level >= 3;

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={!p}
                    onClick={() => p && onSelectDateIso(isSelected ? null : cell.iso)}
                    title={p ? buildDayTooltip(p) : `${isoToBrDate(cell.iso)} · Sem ocorrências`}
                    className={`flex h-14 flex-col justify-between rounded-lg border p-1.5 text-left transition ${
                      LEVEL_STYLES[level]
                    } ${p ? 'cursor-pointer' : 'cursor-default'} ${
                      isSelected ? 'ring-2 ring-[#0b1d4f] ring-offset-1' : ''
                    }`}
                  >
                    <span
                      className={`text-[10px] font-semibold leading-none tabular-nums ${
                        isDark ? 'text-white/90' : p ? 'text-slate-700' : 'text-slate-400'
                      }`}
                    >
                      {cell.day}
                    </span>

                    {p ? (
                      <div className="leading-tight tabular-nums">
                        <div className="text-[11px] font-bold tracking-tight">
                          {p.hours > 0 ? `${fmtHours(p.hours)}h` : '0h'}
                        </div>
                        <div className={`text-[10px] font-medium ${isDark ? 'text-white/85' : 'text-slate-600'}`}>
                          {p.count} {p.count === 1 ? 'imp.' : 'imp.'}
                        </div>
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-300">—</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Rodapé: escala + pico do mês */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
        <div className="flex items-center gap-1">
          <span>Menor</span>
          {([0, 1, 2, 3, 4] as const).map(lvl => (
            <span
              key={lvl}
              className={`h-3 w-3 rounded-xs border ${LEVEL_SWATCH[lvl]}`}
              title={lvl === 0 ? 'Sem impacto' : `Nível ${lvl}`}
            />
          ))}
          <span>Pico</span>
        </div>

        {calendar.peakDay && (
          <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-slate-600">
            <Flame className="h-3 w-3 text-rose-600" />
            Pico: <strong className="text-slate-800">{calendar.peakDay.brDate.slice(0, 5)}</strong> (
            {fmtHours(calendar.peakDay.hours)}h · {calendar.peakDay.count} imp.)
          </span>
        )}
      </div>
    </div>
  );
};
