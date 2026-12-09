import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

// ─── Dropdown Multi-Seleção de Meses ─────────────────────────────────────────

export const MonthMultiSelect: React.FC<{
  selected: number[];
  onChange: (meses: number[]) => void;
}> = ({ selected, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const label = useMemo(() => {
    if (selected.length === 0 || selected.length === 12) return 'Todos os meses';
    if (selected.length <= 3) {
      return [...selected]
        .sort((a, b) => a - b)
        .map(m => MESES_CURTOS[m - 1])
        .join(', ');
    }
    return `${selected.length} meses`;
  }, [selected]);

  const toggle = (m: number) => {
    if (selected.includes(m)) {
      onChange(selected.filter(x => x !== m));
    } else {
      onChange([...selected, m].sort((a, b) => a - b));
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-slate-300"
      >
        <span className="text-slate-400">Meses:</span>
        <span className="font-semibold text-slate-800">{label}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <div className="absolute left-0 top-10 z-40 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div className="mb-2 flex flex-wrap gap-1 border-b border-slate-100 pb-2">
            <button
              type="button"
              onClick={() => onChange([])}
              className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => onChange([1, 2, 3])}
              className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
            >
              1º Tri
            </button>
            <button
              type="button"
              onClick={() => onChange([4, 5, 6])}
              className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
            >
              2º Tri
            </button>
            <button
              type="button"
              onClick={() => onChange([7, 8, 9])}
              className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
            >
              3º Tri
            </button>
            <button
              type="button"
              onClick={() => onChange([10, 11, 12])}
              className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
            >
              4º Tri
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MESES_CURTOS.map((nome, idx) => {
              const m = idx + 1;
              const active = selected.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggle(m)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#0b1d4f] text-white'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {nome}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
