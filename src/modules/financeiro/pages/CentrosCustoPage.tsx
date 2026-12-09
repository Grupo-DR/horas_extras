import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import {
  CcRankingRow,
  computeDashboardGerencial,
  fmtBrl,
  fmtBrlCompact,
  fmtDeltaPct,
  fmtPct,
  FinConsultaPayload,
  RankingMetrica,
} from '../lib/gerencialEngine';
import { DreTable, TONE_PILL } from '../components/DreTable';
import { FiltrosGerenciaisBar, useFiltrosGerenciais } from '../components/FiltrosGerenciais';

interface CentrosCustoPageProps {
  payload: FinConsultaPayload;
}

type Indicador = 'receita' | 'custo' | 'margem';
type SortKey = 'ccdr' | `${Indicador}` | `${Indicador}Desv`;

const INDICADORES: { key: Indicador; titulo: string }[] = [
  { key: 'receita', titulo: 'Faturamento' },
  { key: 'custo', titulo: 'Custo' },
  { key: 'margem', titulo: 'Margem' },
];

const fmtValor = (ind: Indicador, v: number | null) => (ind === 'margem' ? fmtPct(v, 1) : fmtBrlCompact(v));
const fmtDesvio = (ind: Indicador, v: number | null) => (ind === 'margem' ? fmtDeltaPct(v) : fmtPct(v, 0));

const sortValue = (row: CcRankingRow, key: SortKey): number | string | null => {
  if (key === 'ccdr') return row.ccdr;
  if (key.endsWith('Desv')) return row[key.replace('Desv', '') as Indicador].desvio;
  return row[key as Indicador].real;
};

/** Valor + previsto + desvio de um indicador numa linha do ranking. */
const MetricaCells: React.FC<{ ind: Indicador; m: RankingMetrica; bold?: boolean }> = ({ ind, m, bold }) => (
  <>
    <td
      className={`whitespace-nowrap border-l border-slate-200/70 px-2.5 py-2 text-right text-xs tabular-nums ${
        bold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'
      }`}
      title={ind === 'margem' ? undefined : fmtBrl(m.real)}
    >
      {fmtValor(ind, m.real)}
    </td>
    <td
      className="whitespace-nowrap px-2.5 py-2 text-right text-xs tabular-nums text-slate-500"
      title={ind === 'margem' ? undefined : fmtBrl(m.comp)}
    >
      {fmtValor(ind, m.comp)}
    </td>
    <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums">
      {m.desvio !== null ? (
        <span
          className={`inline-flex min-w-[52px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TONE_PILL[m.tone]}`}
        >
          {fmtDesvio(ind, m.desvio)}
        </span>
      ) : (
        <span className="text-slate-300">–</span>
      )}
    </td>
  </>
);

/**
 * Centros de Custo: ranking por CC DR (Faturamento, Custo e Margem, real × Budget/Forecast) e,
 * ao clicar numa obra, o demonstrativo Grupo → Descrição → Conta só dela.
 */
export const CentrosCustoPage: React.FC<CentrosCustoPageProps> = ({ payload }) => {
  const f = useFiltrosGerenciais(payload, { apenasAtivos: true });
  const { filters, tipo, anos, meses } = f;
  const [busca, setBusca] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'receita', dir: 'desc' });
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [buscaCc, setBuscaCc] = useState('');
  const demonstrativoRef = useRef<HTMLDivElement>(null);

  const snapshot = useMemo(() => computeDashboardGerencial(payload, filters), [payload, filters]);

  const linhas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const filtradas = q
      ? snapshot.ranking.filter(r => `${r.ccdr} ${r.nome ?? ''} ${r.regional ?? ''}`.toLowerCase().includes(q))
      : snapshot.ranking;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtradas].sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      if (va === null && vb === null) return a.ccdr.localeCompare(b.ccdr, 'pt-BR');
      if (va === null) return 1; // sem valor sempre no fim
      if (vb === null) return -1;
      if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'pt-BR') * dir;
      return (va - vb) * dir;
    });
  }, [snapshot.ranking, busca, sort]);

  // Sempre há um CC aberto: o de maior faturamento real, ou o próximo quando um filtro tira o atual.
  useEffect(() => {
    if (selecionado && snapshot.ranking.some(r => r.ccdr === selecionado)) return;
    const maior = snapshot.ranking.reduce<CcRankingRow | null>(
      (best, r) => (best === null || (r.receita.real ?? -Infinity) > (best.receita.real ?? -Infinity) ? r : best),
      null
    );
    setSelecionado(maior?.ccdr ?? null);
  }, [snapshot.ranking, selecionado]);

  const botoesCc = useMemo(() => {
    const q = buscaCc.trim().toLowerCase();
    return q
      ? snapshot.ranking.filter(r => `${r.ccdr} ${r.nome ?? ''} ${r.regional ?? ''}`.toLowerCase().includes(q))
      : snapshot.ranking;
  }, [snapshot.ranking, buscaCc]);

  const abrirNoDemonstrativo = (ccdr: string) => {
    setSelecionado(ccdr);
    demonstrativoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const obra = selecionado ? snapshot.ranking.find(r => r.ccdr === selecionado) ?? null : null;
  const snapshotObra = useMemo(
    () => (selecionado ? computeDashboardGerencial(payload, { ...filters, ccdr: [selecionado] }) : null),
    [payload, filters, selecionado]
  );

  const clickSort = (key: SortKey) =>
    setSort(prev =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'ccdr' ? 'asc' : 'desc' }
    );

  const SortTh: React.FC<{ k: SortKey; children: React.ReactNode; className?: string }> = ({ k, children, className }) => (
    <th className={`px-2.5 py-1.5 text-right ${className ?? ''}`}>
      <button
        type="button"
        onClick={() => clickSort(k)}
        className={`inline-flex items-center gap-0.5 uppercase hover:text-slate-800 ${sort.key === k ? 'text-[#0b1d4f]' : ''}`}
      >
        {children}
        {sort.key === k && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </th>
  );

  return (
    <div className="space-y-5">
      <FiltrosGerenciaisBar f={f} options={snapshot.options} />

      {/* Botões dos centros de custo + demonstrativo do selecionado */}
      <div ref={demonstrativoRef} className="scroll-mt-4 space-y-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-700">
              Centros de custo {snapshot.temStatusCc ? 'ativos ' : ''}
              <span className="font-normal text-slate-400">· {snapshot.ranking.length} com dados · clique para trocar o demonstrativo</span>
            </p>
            {snapshot.ranking.length > 12 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={buscaCc}
                  onChange={e => setBuscaCc(e.target.value)}
                  placeholder="Filtrar CC ou obra..."
                  className="h-7 w-48 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>
          {snapshot.ranking.length === 0 ? (
            <p className="text-xs text-slate-400">Nenhum centro de custo com dados para os filtros atuais.</p>
          ) : (
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {botoesCc.map(r => {
                const ativo = r.ccdr === selecionado;
                const dot = r.margem.tone === 'green' ? 'bg-emerald-500' : r.margem.tone === 'red' ? 'bg-rose-500' : 'bg-slate-300';
                return (
                  <button
                    key={r.ccdr}
                    type="button"
                    onClick={() => setSelecionado(r.ccdr)}
                    aria-pressed={ativo}
                    title={`${[r.nome, r.regional].filter(Boolean).join(' · ') || r.ccdr} · margem ${fmtPct(r.margem.real, 1)} (${fmtDeltaPct(r.margem.desvio)} vs ${tipo})`}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                      ativo
                        ? 'border-[#0b1d4f] bg-[#0b1d4f] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
                    {r.ccdr}
                  </button>
                );
              })}
              {botoesCc.length === 0 && <p className="text-xs text-slate-400">Nenhum CC encontrado.</p>}
            </div>
          )}
        </section>

        {obra && snapshotObra && (
          <DreTable
            key={obra.ccdr}
            titulo={`Demonstrativo · ${obra.ccdr}${obra.nome ? ` – ${obra.nome}` : ''}`}
            subtitulo={
              <>
                Comparativo <strong>{tipo}</strong> × Real do centro de custo, com o % de cada linha sobre o faturamento ·
                clique nas linhas para expandir Grupo → Descrição → Conta e na conta para ver os lançamentos
              </>
            }
            snapshot={snapshotObra}
            payload={payload}
            tipo={tipo}
            anos={anos}
            meses={meses}
            arquivo={`Demonstrativo_${obra.ccdr}`}
            colunas={[snapshotObra.dre.columns.length - 1]}
            detalhado
          />
        )}
      </div>

      {/* Ranking de obras */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Centros de Custo</h2>
            <p className="text-xs text-slate-500">
              Real × <strong>{tipo}</strong> por CC DR · clique no título da coluna para ordenar e numa linha para abrir o
              demonstrativo dela acima
            </p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={busca}
              onChange={e => setBusca(e.target.value)}
              placeholder="Buscar CC ou obra..."
              className="h-8 w-56 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="max-h-[560px] overflow-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <th rowSpan={2} className="sticky left-0 z-10 min-w-[240px] border-r border-slate-200 bg-slate-50 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => clickSort('ccdr')}
                    className={`inline-flex items-center gap-0.5 uppercase hover:text-slate-800 ${sort.key === 'ccdr' ? 'text-[#0b1d4f]' : ''}`}
                  >
                    Centro de custo
                    {sort.key === 'ccdr' && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
                {INDICADORES.map(ind => (
                  <th key={ind.key} colSpan={3} className="border-l border-slate-200 px-3 py-2 text-center">
                    {ind.titulo}
                  </th>
                ))}
              </tr>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold tracking-wider text-slate-400">
                {INDICADORES.map(ind => (
                  <React.Fragment key={ind.key}>
                    <SortTh k={ind.key} className="border-l border-slate-200">
                      Real
                    </SortTh>
                    <th className="px-2.5 py-1.5 text-right uppercase">{tipo}</th>
                    <SortTh k={`${ind.key}Desv` as SortKey}>Desvio</SortTh>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-slate-400">
                    Nenhum centro de custo com dados para os filtros atuais.
                  </td>
                </tr>
              ) : (
                linhas.map(r => {
                  const ativo = r.ccdr === selecionado;
                  return (
                    <tr
                      key={r.ccdr}
                      onClick={() => abrirNoDemonstrativo(r.ccdr)}
                      className={`cursor-pointer transition ${ativo ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                    >
                      <td
                        className={`sticky left-0 z-10 border-r border-slate-200 px-4 py-2 ${ativo ? 'bg-blue-50' : 'bg-white'}`}
                      >
                        <div className="text-xs font-bold text-slate-900">{r.ccdr}</div>
                        <div className="truncate text-[11px] text-slate-500" title={r.nome ?? undefined}>
                          {[r.nome, r.regional].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      {INDICADORES.map(ind => (
                        <MetricaCells key={ind.key} ind={ind.key} m={r[ind.key]} />
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-20">
              <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold">
                <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-slate-900">
                  Total · {snapshot.ranking.length} CC
                </td>
                {INDICADORES.map(ind => (
                  <MetricaCells key={ind.key} ind={ind.key} m={snapshot.rankingTotal[ind.key]} bold />
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

    </div>
  );
};
