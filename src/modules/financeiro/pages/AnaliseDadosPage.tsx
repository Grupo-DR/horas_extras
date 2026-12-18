import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Info, ReceiptText } from 'lucide-react';
import {
  analiseVertical,
  CATEGORIA_LABEL,
  CategoriaCusto,
  computeDashboardGerencial,
  DreCell,
  DreContabilLinha,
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

  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [contaAberta, setContaAberta] = useState<{ alvo: ContaDetalhe; ccs: string[]; semCc: boolean } | null>(null);
  const obraDoCc = useMemo(() => new Map(payload.cc.map(([cct, ccdr]) => [cct, ccdr || cct])), [payload.cc]);

  const linha = (key: EstruturaLinha['key']) => estrutura.linhas.find(l => l.key === key)!;
  const dre = snapshot.dreContabil;
  const rl: DreContabilLinha = dre.linhas.find(l => l.key === 'RL')!;
  const fat = linha('FAT');

  const toggle = (key: string) =>
    setAbertos(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const abrirConta = (cat: CategoriaCusto, grupo: string, conta: string, real: number | null) =>
    setContaAberta({
      alvo: { conta, grupo, desc: CATEGORIA_LABEL[cat], realDre: real },
      ccs: cat === 'ADM' ? estrutura.ccsSede : estrutura.ccsObras,
      semCc: cat !== 'ADM' && snapshot.exportacao.semCc,
    });
  const abrirContaDre = (linhaDre: string, conta: string, real: number | null) =>
    setContaAberta({
      alvo: { conta, grupo: linhaDre, desc: 'DRE', realDre: real },
      ccs: snapshot.exportacao.ccs,
      semCc: snapshot.exportacao.semCc,
    });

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

      {/* DRE pelo plano de contas */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Demonstração do Resultado (DRE)</h2>
            <p className="text-xs text-slate-500">
              Todas as contas de resultado do razão, pela natureza no plano de contas (Lei 6.404/76, art. 187) · análise
              vertical sobre a receita líquida · clique nas linhas para abrir e na conta para ver os lançamentos
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAbertos(prev => new Set([...prev, ...dre.linhas.flatMap(l => [`dre|${l.key}`, ...l.subs.map(sb => `dre|${l.key}|${sb.label}`)])]))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Expandir tudo
            </button>
            <button
              type="button"
              onClick={() => setAbertos(prev => new Set([...prev].filter(k => !k.startsWith('dre|'))))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Recolher
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="sticky left-0 z-10 min-w-[340px] border-r border-slate-200 bg-slate-50 px-4 py-2.5">Linha</th>
                <th className="border-l border-slate-200 px-2.5 py-2 text-right">{tipo}</th>
                <th className="px-2.5 py-2 text-right">Real</th>
                <th className="px-2.5 py-2 text-right" title={`Real − ${tipo} (positivo = favorável)`}>Dif. R$</th>
                <th className="border-l border-slate-100 px-2.5 py-2 text-right">% RL {tipo}</th>
                <th className="px-2.5 py-2 text-right">% RL Real</th>
                <th className="px-2 py-2 text-right" title="% da receita líquida no Real − no previsto. Verde = aderente.">% RL Desvio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dre.linhas.map(l => {
                const lKey = `dre|${l.key}`;
                const abre = !l.subtotal && l.subs.length > 0;
                const aberto = abre && abertos.has(lKey);
                const destaque = l.key === 'RL' || l.key === 'EBITDA';
                const bg = l.subtotal ? (destaque ? 'bg-blue-50/70' : 'bg-slate-100/80') : 'bg-white';
                return (
                  <React.Fragment key={l.key}>
                    <tr onClick={abre ? () => toggle(lKey) : undefined} className={`${bg} ${abre ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
                      <td className={`sticky left-0 z-10 border-r border-slate-200 px-4 py-2 text-xs ${bg} ${l.subtotal ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
                        <span className="flex items-center gap-1.5">
                          {abre ? (
                            aberto ? <ChevronDown className="h-3.5 w-3.5 text-slate-500" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <span className="w-3.5" />
                          )}
                          {l.label}
                        </span>
                      </td>
                      <ValoresCells v={l} fat={rl} forte={l.subtotal} />
                    </tr>
                    {aberto &&
                      l.subs.map(sb => {
                        const sKey = `${lKey}|${sb.label}`;
                        const sAberto = abertos.has(sKey);
                        return (
                          <React.Fragment key={sKey}>
                            <tr onClick={() => toggle(sKey)} className="cursor-pointer bg-white hover:bg-slate-50">
                              <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-1.5 pl-10 pr-4 text-xs font-medium text-slate-700">
                                <span className="flex items-center gap-1.5">
                                  {sAberto ? <ChevronDown className="h-3 w-3 text-slate-400" /> : <ChevronRight className="h-3 w-3 text-slate-300" />}
                                  <span className="truncate">{sb.label}</span>
                                  <span className="ml-auto text-[10px] font-medium text-slate-400">{sb.contas.length}</span>
                                </span>
                              </td>
                              <ValoresCells v={sb} fat={rl} />
                            </tr>
                            {sAberto &&
                              sb.contas.map(c => (
                                <tr
                                  key={`${sKey}|${c.conta}`}
                                  onClick={c.semLancamentos ? undefined : () => abrirContaDre(l.label, c.conta, c.real)}
                                  title={c.semLancamentos ? 'Valor digitado ou calculado: não há lançamentos no razão' : 'Clique para ver os lançamentos desta conta'}
                                  className={`group/conta bg-white ${c.semLancamentos ? '' : 'cursor-pointer hover:bg-blue-50/60'}`}
                                >
                                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-1.5 pl-16 pr-4 text-[11px] text-slate-500 group-hover/conta:bg-blue-50 group-hover/conta:text-[#0b1d4f]">
                                    <span className="flex items-center gap-1.5">
                                      <span className="font-mono">{c.conta}</span>
                                      <span className="truncate text-slate-400" title={c.desc ?? undefined}>{c.desc}</span>
                                      {!c.semLancamentos && (
                                        <ReceiptText className="h-3 w-3 shrink-0 opacity-0 transition group-hover/conta:opacity-100" aria-hidden="true" />
                                      )}
                                    </span>
                                  </td>
                                  <ValoresCells v={c} fat={rl} />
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
        {dre.observacoes.length > 0 && (
          <div className="space-y-1 border-t border-slate-100 px-5 py-3">
            {dre.observacoes.map(o => (
              <p key={o} className="flex items-start gap-1.5 text-[11px] text-slate-500">
                <Info className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400" /> {o}
              </p>
            ))}
          </div>
        )}
      </section>

      {contaAberta && (
        <LancamentosModal
          alvo={contaAberta.alvo}
          anos={anos}
          meses={meses}
          ccs={contaAberta.ccs}
          semCc={contaAberta.semCc}
          obraDoCc={obraDoCc}
          onClose={() => setContaAberta(null)}
        />
      )}
    </div>
  );
};
