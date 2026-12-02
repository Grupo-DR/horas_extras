import React from 'react';
import type { DiaGrade } from '../../utils/rdoCalendar';

const DIAS_SEMANA = [
  ['Seg', 'Segunda'], ['Ter', 'Terça'], ['Qua', 'Quarta'], ['Qui', 'Quinta'],
  ['Sex', 'Sexta'], ['Sáb', 'Sábado'], ['Dom', 'Domingo'],
] as const;

interface CalendarGridProps<T extends DiaGrade> {
  semanas: T[][];
  /** Conteúdo da célula (abaixo do número do dia). */
  renderConteudo: (dia: T) => React.ReactNode;
  /** Ícones no canto superior direito da célula. */
  renderIndicadores?: (dia: T) => React.ReactNode;
  /** Dias clicáveis recebem foco e hover; os demais ficam desabilitados. */
  podeClicar?: (dia: T) => boolean;
  onClickDia?: (dia: T) => void;
  dicaDia?: (dia: T) => string | undefined;
  selecionado?: string | null;
  /** Classe extra por dia (ex.: cor de fundo pela situação). */
  classeDia?: (dia: T) => string;
}

/** Grade de semanas (segunda a domingo) usada pelos calendários da obra e do planejamento. */
export const CalendarGrid = <T extends DiaGrade>({
  semanas, renderConteudo, renderIndicadores, podeClicar = () => false, onClickDia, dicaDia, selecionado, classeDia,
}: CalendarGridProps<T>) => (
  <div className="overflow-x-auto">
    <div className="grid min-w-[520px] grid-cols-7">
      {DIAS_SEMANA.map(([curto, longo]) => (
        <div key={curto} className="border-b border-slate-200 bg-slate-50 px-1 py-1 text-center text-[11px] font-medium text-slate-500">
          <span title={longo}>{curto}</span>
        </div>
      ))}
      {semanas.flat().map((dia, i) => {
        const clicavel = dia.ativo && podeClicar(dia);
        return (
          <button
            key={dia.iso}
            type="button"
            onClick={() => clicavel && onClickDia?.(dia)}
            disabled={!clicavel}
            title={dicaDia?.(dia)}
            className={`relative min-h-[78px] border-b border-slate-100 px-1.5 py-1 text-left text-[11px] leading-tight transition ${
              i % 7 !== 6 ? 'border-r' : ''
            } ${!dia.ativo ? 'bg-slate-50/60 text-slate-300' : clicavel ? 'hover:bg-slate-50' : 'text-slate-400'} ${
              selecionado === dia.iso ? 'ring-2 ring-inset ring-[#0b1d4f]' : ''
            } ${dia.ativo ? classeDia?.(dia) ?? '' : ''} disabled:cursor-default`}
          >
            <div className="flex items-start justify-between">
              <span className={`font-medium ${dia.ativo ? 'text-slate-900' : ''}`}>{dia.dia}</span>
              {dia.ativo && renderIndicadores && <span className="flex items-center gap-1">{renderIndicadores(dia)}</span>}
            </div>
            {dia.ativo && renderConteudo(dia)}
          </button>
        );
      })}
    </div>
  </div>
);
