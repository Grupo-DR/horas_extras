import React from 'react';
import { Planilha } from '../../utils/planningSheet';
import { formatMoneyCompact } from '../../utils';
import { CalendarGrid } from '../calendar/CalendarGrid';

interface PlanningCalendarProps {
  planilha: Planilha;
  selecionado: string | null;
  onSelecionar: (iso: string) => void;
}

const sinal = (v: number) => `${v > 0 ? '+' : ''}${formatMoneyCompact(v)}`;
const corSaldo = (v: number) => (Math.abs(v) < 0.5 ? 'text-slate-400' : v > 0 ? 'text-emerald-700' : 'text-rose-600');

/** Fundo do dia pelo saldo do real em relação ao planejado (ou ao budget, quando não há planejado). */
const fundoDoDia = (saldoPlanejado: number | null, saldoBudget: number | null, temReferencia: boolean) => {
  const saldo = temReferencia ? saldoPlanejado : saldoBudget;
  if (saldo === null || Math.abs(saldo) < 0.5) return '';
  return saldo > 0 ? 'bg-emerald-50/70' : 'bg-rose-50/70';
};

/** Calendário do período: real do dia e os saldos em relação ao planejado e ao budget. */
export const PlanningCalendar: React.FC<PlanningCalendarProps> = ({ planilha, selecionado, onSelecionar }) => (
  <section className="rounded-xl border border-slate-200 bg-white" aria-label="Calendário do período">
    <CalendarGrid
      semanas={planilha.semanas}
      podeClicar={() => true}
      onClickDia={d => onSelecionar(d.iso)}
      selecionado={selecionado}
      classeDia={d => fundoDoDia(d.saldoPlanejado, d.saldoBudget, d.planejado > 0)}
      dicaDia={d => (d.rdos ? `${d.rdos} RDO(s)` : undefined)}
      renderConteudo={d => d.real === null ? (
        d.planejado > 0 && <div className="mt-1 tabular-nums text-slate-400">plan. {formatMoneyCompact(d.planejado)}</div>
      ) : (
        <dl className="mt-0.5 space-y-px tabular-nums">
          <div className="font-semibold text-slate-900">{formatMoneyCompact(d.real)}</div>
          {d.saldoPlanejado !== null && d.planejado > 0 && (
            <div className="flex justify-between gap-1"><dt className="text-slate-500">x plan.</dt><dd className={corSaldo(d.saldoPlanejado)}>{sinal(d.saldoPlanejado)}</dd></div>
          )}
          {d.saldoBudget !== null && d.budget > 0 && (
            <div className="flex justify-between gap-1"><dt className="text-slate-500">x budget</dt><dd className={corSaldo(d.saldoBudget)}>{sinal(d.saldoBudget)}</dd></div>
          )}
        </dl>
      )}
    />
    <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 px-4 py-2 text-[11px] text-slate-500">
      <span>Valor grande: real do dia (produção dos RDOs).</span>
      <span><span className="text-emerald-700">verde</span> acima / <span className="text-rose-600">vermelho</span> abaixo do planejado (ou do budget, quando não há planejado)</span>
      <span>Clique no dia para localizá-lo na tabela.</span>
    </footer>
  </section>
);
