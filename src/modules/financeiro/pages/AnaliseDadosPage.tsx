import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ReceiptText } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  analiseVertical,
  CATEGORIA_LABEL,
  CategoriaCusto,
  computeDashboardGerencial,
  DreCell,
  EstruturaLinha,
  EstruturaValor,
  FinConsultaPayload,
  fmtBrl,
  fmtBrlCompact,
  fmtDeltaPct,
  fmtPct,
} from '../lib/gerencialEngine';
import { TONE_PILL } from '../components/DreTable';
import { FiltrosGerenciaisBar, useFiltrosGerenciais } from '../components/FiltrosGerenciais';
import { ContaDetalhe, LancamentosModal } from '../components/LancamentosModal';

interface AnaliseDadosPageProps {
  payload: FinConsultaPayload;
}

const CATS: CategoriaCusto[] = ['DIR', 'IND', 'ADM'];
const COR: Record<CategoriaCusto, string> = { DIR: '#0b1d4f', IND: '#3b82f6', ADM: '#f59e0b' };
const PILL = 'inline-flex min-w-[46px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold';

const cell = (v: EstruturaValor): DreCell => ({ comp: v.comp, real: v.real, result: null, tone: 'gray' });

/** Células Budget/Forecast | Real | Dif. R$ | % Fat. previsto | % Fat. real | % Fat. desvio (mesma leitura do demonstrativo). */
const ValoresCells: React.FC<{ v: EstruturaValor; fat: EstruturaValor; forte?: boolean }> = ({ v, fat, forte }) => {
  const av = analiseVertical(cell(v), cell(fat));
  const td = 'whitespace-nowrap px-2.5 py-2 text-right text-xs tabular-nums';
  return (
    <>
      <td className={`border-l border-slate-200/70 ${td} text-slate-600`}>{fmtBrl(v.comp)}</td>
      <td className={`${td} ${forte ? 'font-bold text-slate-900' : 'font-medium text-slate-800'}`}>{fmtBrl(v.real)}</td>
      <td className={`${td} font-medium ${av.difRsTone === 'red' ? 'text-rose-700' : av.difRsTone === 'green' ? 'text-emerald-700' : 'text-slate-400'}`}>
        {fmtBrl(av.difRs)}
      </td>
      <td className={`border-l border-slate-100 ${td} text-slate-500`}>{fmtPct(av.compPct)}</td>
      <td className={`${td} text-slate-700`}>{fmtPct(av.realPct)}</td>
      <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums">
        {av.aderente === null ? (
          <span className="text-slate-300">–</span>
        ) : (
          <span className={`${PILL} ${TONE_PILL[av.aderente ? 'green' : 'red']}`}>{fmtDeltaPct(av.difPct)}</span>
        )}
      </td>
    </>
  );
};

/** Card de uma categoria: quanto pesa no faturamento (real × previsto) e o valor em R$. */
const CategoriaCard: React.FC<{ titulo: string; cor?: string; v: EstruturaValor; fat: EstruturaValor; tipo: string }> = ({
  titulo,
  cor,
  v,
  fat,
  tipo,
}) => {
  const av = analiseVertical(cell(v), cell(fat));
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        {cor && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: cor }} aria-hidden="true" />}
        <p className="text-xs font-semibold text-slate-600">{titulo}</p>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <p className="text-2xl font-bold tabular-nums text-slate-900">{fmtPct(av.realPct)}</p>
        {av.aderente !== null && (
          <span className={`${PILL} ${TONE_PILL[av.aderente ? 'green' : 'red']}`} title={`% do faturamento real − previsto (${tipo})`}>
            {fmtDeltaPct(av.difPct)}
          </span>
        )}
      </div>
      <p className="text-[11px] text-slate-400">do faturamento · {tipo} {fmtPct(av.compPct)}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 text-[11px]">
        <div>
          <p className="text-slate-400">Real</p>
          <p className="font-semibold tabular-nums text-slate-800" title={fmtBrl(v.real)}>{fmtBrlCompact(v.real)}</p>
        </div>
        <div className="text-right">
          <p className="text-slate-400">Dif. R$</p>
          <p
            className={`font-semibold tabular-nums ${av.difRsTone === 'red' ? 'text-rose-700' : av.difRsTone === 'green' ? 'text-emerald-700' : 'text-slate-400'}`}
            title={fmtBrl(av.difRs)}
          >
            {fmtBrlCompact(av.difRs)}
          </p>
        </div>
      </div>
    </div>
  );
};

/**
 * Análise de Dados: estrutura de custos — custos diretos e indiretos das obras e despesas
 * administrativas da Sede — em R$ e em % do faturamento, previsto × real.
 */
export const AnaliseDadosPage: React.FC<AnaliseDadosPageProps> = ({ payload }) => {
  const f = useFiltrosGerenciais(payload);
  const { filters, tipo, anos, meses } = f;
  const snapshot = useMemo(() => computeDashboardGerencial(payload, filters), [payload, filters]);
  const { estrutura } = snapshot;

  const [modoGrafico, setModoGrafico] = useState<'pct' | 'brl'>('pct');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [contaAberta, setContaAberta] = useState<(ContaDetalhe & { cat: CategoriaCusto }) | null>(null);
  const obraDoCc = useMemo(() => new Map(payload.cc.map(([cct, ccdr]) => [cct, ccdr || cct])), [payload.cc]);

  const linha = (key: EstruturaLinha['key']) => estrutura.linhas.find(l => l.key === key)!;
  const fat = linha('FAT');

  const toggle = (key: string) =>
    setAbertos(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Custos em módulo, em R$ ou em % do faturamento do mesmo lado (previsto ou real) e do mesmo mês.
  const chartData = useMemo(
    () =>
      estrutura.mensal.map(m => {
        const row: Record<string, string | number | null> = { name: m.label.slice(0, 3) };
        for (const cat of CATS) {
          const v = m[cat];
          const conv = (x: number | null, base: number | null) => {
            if (x === null) return null;
            if (modoGrafico === 'brl') return Math.abs(x);
            return base && base > 0 ? (Math.abs(x) / base) * 100 : null;
          };
          row[`${cat}_comp`] = conv(v.comp, m.fat.comp);
          row[`${cat}_real`] = conv(v.real, m.fat.real);
        }
        return row;
      }),
    [estrutura.mensal, modoGrafico]
  );

  const fmtEixo = (v: number) => (modoGrafico === 'pct' ? `${Math.round(v)}%` : fmtBrlCompact(v).replace('R$ ', ''));
  const fmtTooltip = (v: number) =>
    modoGrafico === 'pct' ? `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : fmtBrl(v);

  const abrirConta = (cat: CategoriaCusto, grupo: string, conta: string, real: number | null) =>
    setContaAberta({ cat, conta, grupo, desc: CATEGORIA_LABEL[cat], realDre: real });

  return (
    <div className="space-y-5">
      <FiltrosGerenciaisBar f={f} options={snapshot.options} />

      {/* Cards: peso de cada categoria no faturamento */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CATS.map(cat => (
          <CategoriaCard key={cat} titulo={CATEGORIA_LABEL[cat]} cor={COR[cat]} v={linha(cat)} fat={fat} tipo={tipo} />
        ))}
        <CategoriaCard titulo="Resultado" v={linha('RES')} fat={fat} tipo={tipo} />
      </div>

      {/* Evolução mensal da estrutura de custos */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Estrutura de custos por mês</h2>
            <p className="text-xs text-slate-500">
              Em cada mês: coluna clara = <strong>{tipo}</strong>, coluna escura = Real ·{' '}
              {modoGrafico === 'pct' ? 'em % do faturamento do mês' : 'em R$'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              {CATS.map(cat => (
                <span key={cat} className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COR[cat] }} aria-hidden="true" />
                  {CATEGORIA_LABEL[cat]}
                </span>
              ))}
            </div>
            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
              {(['pct', 'brl'] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModoGrafico(m)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    modoGrafico === m ? 'bg-white text-[#0b1d4f] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m === 'pct' ? '% Fat.' : 'R$'}
                </button>
              ))}
            </div>
          </div>
        </div>
        {chartData.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">Sem dados no período.</p>
        ) : (
          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 8 }} barGap={2} barCategoryGap="20%">
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={v => fmtEixo(Number(v))} width={62} />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  formatter={(val: unknown, name: unknown) => {
                    const [cat, lado] = String(name).split('_') as [CategoriaCusto, string];
                    const rotulo = `${CATEGORIA_LABEL[cat] ?? cat} · ${lado === 'comp' ? tipo : 'Real'}`;
                    return [val === null || val === undefined ? '–' : fmtTooltip(Number(val)), rotulo];
                  }}
                />
                {CATS.map(cat => (
                  <Bar key={`${cat}_comp`} dataKey={`${cat}_comp`} stackId="comp" fill={COR[cat]} fillOpacity={0.35} maxBarSize={22} />
                ))}
                {CATS.map(cat => (
                  <Bar key={`${cat}_real`} dataKey={`${cat}_real`} stackId="real" fill={COR[cat]} maxBarSize={22} />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Estrutura do resultado com abertura por grupo e conta */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">Estrutura do resultado</h2>
          <p className="text-xs text-slate-500">
            Diretos e indiretos pelo tipo da conta na dimensão (4.1.2 = direto, 4.1.1 = indireto) nos CCs de obra; tudo dos
            CCs da Sede entra em Despesas Administrativas · clique nas linhas de custo para abrir grupos e contas, e na conta
            para ver os lançamentos
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="sticky left-0 z-10 min-w-[300px] border-r border-slate-200 bg-slate-50 px-4 py-2.5">Linha</th>
                <th className="border-l border-slate-200 px-2.5 py-2 text-right">{tipo}</th>
                <th className="px-2.5 py-2 text-right">Real</th>
                <th className="px-2.5 py-2 text-right" title={`Real − ${tipo} (positivo = favorável)`}>Dif. R$</th>
                <th className="border-l border-slate-100 px-2.5 py-2 text-right">% Fat. {tipo}</th>
                <th className="px-2.5 py-2 text-right">% Fat. Real</th>
                <th className="px-2 py-2 text-right" title="% do faturamento no Real − no previsto. Verde = aderente.">% Fat. Desvio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {estrutura.linhas.map(l => {
                const cat = (CATS as string[]).includes(l.key) ? (l.key as CategoriaCusto) : null;
                const aberto = cat !== null && abertos.has(l.key);
                const bg = l.subtotal ? 'bg-slate-100/80' : l.key === 'FAT' ? 'bg-blue-50/50' : cat ? 'bg-white' : 'bg-white';
                return (
                  <React.Fragment key={l.key}>
                    <tr
                      onClick={cat ? () => toggle(l.key) : undefined}
                      className={`${bg} ${cat ? 'cursor-pointer hover:bg-slate-50' : ''}`}
                    >
                      <td
                        className={`sticky left-0 z-10 border-r border-slate-200 px-4 py-2 text-xs ${bg} ${
                          l.subtotal || l.key === 'FAT' ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          {cat ? (
                            aberto ? <ChevronDown className="h-3.5 w-3.5 text-slate-500" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <span className="w-3.5" />
                          )}
                          {cat && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COR[cat] }} aria-hidden="true" />}
                          {l.label}
                          {cat && <span className="ml-auto text-[10px] font-medium text-slate-400">{l.grupos?.length ?? 0}</span>}
                        </span>
                      </td>
                      <ValoresCells v={l} fat={fat} forte={l.subtotal} />
                    </tr>
                    {aberto &&
                      (l.grupos ?? []).map(g => {
                        const gKey = `${l.key}||${g.grupo}`;
                        const gAberto = abertos.has(gKey);
                        return (
                          <React.Fragment key={gKey}>
                            <tr onClick={() => toggle(gKey)} className="cursor-pointer bg-white hover:bg-slate-50">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-1.5 pl-10 pr-4 text-xs font-medium text-slate-700">
                                <span className="flex items-center gap-1.5">
                                  {gAberto ? <ChevronDown className="h-3 w-3 text-slate-400" /> : <ChevronRight className="h-3 w-3 text-slate-300" />}
                                  <span className="truncate" title={g.grupo}>{g.grupo}</span>
                                </span>
                              </td>
                              <ValoresCells v={g} fat={fat} />
                            </tr>
                            {gAberto &&
                              g.contas.map(c => (
                                <tr
                                  key={`${gKey}||${c.conta}`}
                                  onClick={() => abrirConta(cat!, g.grupo, c.conta, c.real)}
                                  title="Clique para ver os lançamentos desta conta"
                                  className="group/conta cursor-pointer bg-white hover:bg-blue-50/60"
                                >
                                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-1.5 pl-16 pr-4 text-[11px] text-slate-500 group-hover/conta:bg-blue-50 group-hover/conta:text-[#0b1d4f]">
                                    <span className="flex items-center gap-1.5">
                                      <span className="font-mono">{c.conta}</span>
                                      <span className="truncate text-slate-400" title={c.desc ?? undefined}>{c.desc}</span>
                                      <ReceiptText className="h-3 w-3 shrink-0 opacity-0 transition group-hover/conta:opacity-100" aria-hidden="true" />
                                    </span>
                                  </td>
                                  <ValoresCells v={c} fat={fat} />
                                </tr>
                              ))}
                          </React.Fragment>
                        );
                      })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {contaAberta && (
        <LancamentosModal
          alvo={contaAberta}
          anos={anos}
          meses={meses}
          ccs={contaAberta.cat === 'ADM' ? estrutura.ccsSede : estrutura.ccsObras}
          semCc={contaAberta.cat !== 'ADM' && snapshot.exportacao.semCc}
          obraDoCc={obraDoCc}
          onClose={() => setContaAberta(null)}
        />
      )}
    </div>
  );
};
