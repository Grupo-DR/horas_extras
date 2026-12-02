import React, { useEffect, useRef } from 'react';
import { DiaPlanilha, Planilha } from '../../utils/planningSheet';
import { formatMoneyCompact } from '../../utils';

interface PlanningSheetTableProps {
  planilha: Planilha;
  /** Com uma turma escolhida o planejado é editável; em "todas as turmas" é a soma, só leitura. */
  editavel: boolean;
  /** Dias com planejado alterado e ainda não salvo. */
  diasAlterados: Set<string>;
  onPlanejadoChange: (iso: string, valor: number) => void;
  selecionado: string | null;
  onSelecionar: (iso: string) => void;
}

const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaRotulo = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const diaSemana = (iso: string) => SEMANA[new Date(`${iso}T00:00:00`).getDay()];

/** Aceita "1.234,56", "1234,56" ou "1234.56"; vazio = 0. */
const parseMoney = (raw: string): number => {
  const t = raw.trim();
  if (!t) return 0;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : 0;
};
const moneyToInput = (v: number) => (v ? v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '');

const Saldo: React.FC<{ valor: number | null }> = ({ valor }) => {
  if (valor === null) return <span className="text-slate-300">–</span>;
  if (Math.abs(valor) < 0.5) return <span className="text-slate-400">0</span>;
  return <span className={valor > 0 ? 'text-emerald-700' : 'text-rose-600'}>{valor > 0 ? '+' : ''}{formatMoneyCompact(valor)}</span>;
};

const Linha: React.FC<{ dia: DiaPlanilha } & Omit<PlanningSheetTableProps, 'planilha'>> = ({
  dia, editavel, diasAlterados, onPlanejadoChange, selecionado, onSelecionar,
}) => {
  const ref = useRef<HTMLTableRowElement>(null);
  const ativo = selecionado === dia.iso;
  useEffect(() => { if (ativo) ref.current?.scrollIntoView({ block: 'nearest' }); }, [ativo]);

  return (
    <tr
      ref={ref}
      onClick={() => onSelecionar(dia.iso)}
      className={`border-t border-slate-100 ${ativo ? 'bg-blue-50' : dia.diaUtil ? 'hover:bg-slate-50' : 'bg-slate-50/70'}`}
    >
      <td className="whitespace-nowrap px-3 py-1.5">
        <span className="font-medium text-slate-900">{diaRotulo(dia.iso)}</span>
        <span className="ml-1.5 text-xs text-slate-400">{diaSemana(dia.iso)}</span>
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{dia.budget ? formatMoneyCompact(dia.budget) : <span className="text-slate-300">–</span>}</td>
      <td className="px-2 py-1">
        {editavel ? (
          <input
            key={`${dia.iso}_${dia.planejado}`}
            defaultValue={moneyToInput(dia.planejado)}
            onBlur={e => onPlanejadoChange(dia.iso, parseMoney(e.target.value))}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onClick={e => e.stopPropagation()}
            inputMode="decimal"
            placeholder="–"
            aria-label={`Planejado em ${diaRotulo(dia.iso)}`}
            className={`h-7 w-full rounded-md border px-2 text-right text-[13px] tabular-nums focus:border-[#0b1d4f] focus:outline-none ${
              diasAlterados.has(dia.iso) ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-transparent bg-transparent hover:border-slate-200'
            }`}
          />
        ) : (
          <div className="px-2 text-right tabular-nums text-slate-700">{dia.planejado ? formatMoneyCompact(dia.planejado) : <span className="text-slate-300">–</span>}</div>
        )}
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums font-medium text-slate-900">
        {dia.real === null ? <span className="font-normal text-slate-300">–</span> : dia.real ? formatMoneyCompact(dia.real) : <span className="font-normal text-slate-400">0</span>}
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums"><Saldo valor={dia.saldoPlanejado} /></td>
    </tr>
  );
};

/** Tabela do período, dia a dia: budget, planejado (editável por turma), real dos RDOs e saldo. */
export const PlanningSheetTable: React.FC<PlanningSheetTableProps> = ({ planilha, ...props }) => (
  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <div className="max-h-[640px] overflow-auto">
      <table className="w-full text-[13px]">
        <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Dia</th>
            <th className="px-3 py-2 text-right font-medium">Budget</th>
            <th className="px-3 py-2 text-right font-medium">Planejado</th>
            <th className="px-3 py-2 text-right font-medium">Real (RDO)</th>
            <th className="px-3 py-2 text-right font-medium" title="Real − planejado">Saldo</th>
          </tr>
        </thead>
        <tbody>
          {planilha.dias.map(dia => <Linha key={dia.iso} dia={dia} {...props} />)}
        </tbody>
        <tfoot className="sticky bottom-0 bg-slate-50 text-[13px] font-semibold text-slate-900">
          <tr className="border-t border-slate-200">
            <td className="px-3 py-2">Período</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatMoneyCompact(planilha.totais.budget)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatMoneyCompact(planilha.totais.planejado)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{formatMoneyCompact(planilha.totais.real)}</td>
            <td className="px-3 py-2 text-right tabular-nums" title="Até hoje: real − planejado"><Saldo valor={planilha.totais.saldoPlanejado} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
);
