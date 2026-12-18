import React, { useEffect, useMemo, useState, useRef } from 'react';
import { Filter, RotateCcw } from 'lucide-react';
import {
  COMPARATIVOS_GERENCIAIS,
  ComparativoGerencial,
  DashboardGerencialSnapshot,
  FinConsultaPayload,
  GerencialFilters,
  ReceitaBaseMode,
} from '../lib/gerencialEngine';
import { MonthMultiSelect } from './MonthMultiSelect';

/** Estado dos filtros comuns das abas do Financeiro (comparativo, base de receita, ano, meses, tipo de CC, regional). */
export const useFiltrosGerenciais = (payload: FinConsultaPayload, extra: Partial<GerencialFilters> = {}) => {
  const defaultAno = payload.meta.anosDisponiveis[0] ?? new Date().getFullYear();
  const [tipo, setTipo] = useState<ComparativoGerencial>('Budget');
  const [anos, setAnos] = useState<number[]>([defaultAno]);
  const [meses, setMeses] = useState<number[]>([]);
  const [tipoCC, setTipoCC] = useState<string[]>([]);
  const [regional, setRegional] = useState<string[]>([]);
  const [receitaBase, setReceitaBase] = useState<ReceitaBaseMode>(payload.meta.temMedicao ? 'medicao' : 'faturamento');

  // Quando as medições chegam (ou somem) com a base atualizada, o padrão acompanha: Medição se houver.
  const tinhaMedicao = useRef(payload.meta.temMedicao);
  useEffect(() => {
    if (payload.meta.temMedicao === tinhaMedicao.current) return;
    tinhaMedicao.current = payload.meta.temMedicao;
    setReceitaBase(payload.meta.temMedicao ? 'medicao' : 'faturamento');
  }, [payload.meta.temMedicao]);

  const extraKey = JSON.stringify(extra);
  const filters: GerencialFilters = useMemo(
    () => ({ indicador: 'Margem Bruta', tipo, tipoCC, regional, anos, meses, receitaBase, ...extra }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tipo, tipoCC, regional, anos, meses, receitaBase, extraKey]
  );

  const hasCustomFilters =
    meses.length > 0 || tipoCC.length > 0 || regional.length > 0 || anos.length !== 1 || anos[0] !== defaultAno;
  const resetFilters = () => {
    setAnos([defaultAno]);
    setMeses([]);
    setTipoCC([]);
    setRegional([]);
  };

  return {
    payload, filters, tipo, setTipo, anos, setAnos, meses, setMeses, tipoCC, setTipoCC,
    regional, setRegional, receitaBase, setReceitaBase, hasCustomFilters, resetFilters,
  };
};

export type FiltrosGerenciaisState = ReturnType<typeof useFiltrosGerenciais>;

/** Barra de filtros comum (mesma aparência nas abas Centros de Custo e Análise de Dados). */
export const FiltrosGerenciaisBar: React.FC<{ f: FiltrosGerenciaisState; options: DashboardGerencialSnapshot['options'] }> = ({ f, options }) => {
  const {
    payload, tipo, setTipo, anos, setAnos, meses, setMeses, tipoCC, setTipoCC, regional, setRegional,
    receitaBase, setReceitaBase, hasCustomFilters, resetFilters,
  } = f;

  const versoesVisiveis = useMemo(() => {
    const alvo = anos.length > 0 ? new Set(anos) : new Set(options.anos);
    return payload.meta.versoes.filter(v => alvo.has(v.ano));
  }, [payload.meta.versoes, anos, options.anos]);

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) =>
    setter(list.includes(value) ? list.filter(x => x !== value) : [...list, value]);

  const pill = (active: boolean) =>
    `rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
      active
        ? 'border-[#0b1d4f] bg-[#0b1d4f] text-white'
        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
    }`;

  return (
    <>
      {/* Filtros */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
                {COMPARATIVOS_GERENCIAIS.map(comp => (
                  <button
                    key={comp}
                    type="button"
                    onClick={() => setTipo(comp)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      tipo === comp ? 'bg-white text-[#0b1d4f] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    vs {comp}
                  </button>
                ))}
              </div>
              {payload.meta.temMedicao && (
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                  {(['medicao', 'faturamento'] as const).map(base => (
                    <button
                      key={base}
                      type="button"
                      onClick={() => setReceitaBase(base)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        receitaBase === base ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {base === 'medicao' ? 'Medições' : 'Faturamento'}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {versoesVisiveis.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                {versoesVisiveis.map(v => (
                  <span
                    key={`${v.tipo}-${v.ano}-${v.nome}`}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-600"
                  >
                    {v.tipo === 'budget' ? 'Budget' : 'Forecast'} {v.ano}: <strong className="text-slate-800">{v.nome}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
              <Filter className="h-3.5 w-3.5" />
              Filtros:
            </span>
            <select
              aria-label="Ano"
              value={anos.length === 1 ? String(anos[0]) : 'ALL'}
              onChange={e => setAnos(e.target.value === 'ALL' ? [] : [Number(e.target.value)])}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 focus:border-[#0b1d4f] focus:outline-none"
            >
              <option value="ALL">Todos os anos</option>
              {options.anos.map(a => (
                <option key={a} value={a}>
                  Ano {a}
                </option>
              ))}
            </select>
            <MonthMultiSelect selected={meses} onChange={setMeses} />
            {options.tipoCC.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-l border-slate-200 pl-2.5">
                <span className="mr-1 text-[11px] font-medium text-slate-400">Tipo CC:</span>
                {options.tipoCC.map(tc => (
                  <button key={tc} type="button" onClick={() => toggleItem(tipoCC, tc, setTipoCC)} className={pill(tipoCC.includes(tc))}>
                    {tc}
                  </button>
                ))}
              </div>
            )}
            {options.regionais.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-l border-slate-200 pl-2.5">
                <span className="mr-1 text-[11px] font-medium text-slate-400">Regional:</span>
                {options.regionais.map(reg => (
                  <button key={reg} type="button" onClick={() => toggleItem(regional, reg, setRegional)} className={pill(regional.includes(reg))}>
                    {reg}
                  </button>
                ))}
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
    </>
  );
};
