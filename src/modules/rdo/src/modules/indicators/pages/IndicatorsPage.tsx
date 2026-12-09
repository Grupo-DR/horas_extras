import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Gauge, Minus, RefreshCw, XCircle } from 'lucide-react';
import { Button, EmptyState, PageHeader, Select, SortableTh, TableCard, Td, Th, compareValues, useSort } from '../../../../components/ui';
import { getAllSCurves } from '../../../../services/sCurveService';
import { getAllHistograms } from '../../../../services/firestoreService';
import { HistogramItem, SCurveDoc } from '../../../../types';
import { splitProjectName } from '../../../../utils/projectSummary';
import {
  INDICADORES, IndicadorId, IndicadorValor, IndicadoresObra, agruparRdosPorObra, calcularIndicadores,
  formatarDesvio, formatarValor, mesPadrao, mesesDisponiveis, rotuloMes, textoAnalise,
} from '../../../../utils/obraIndicators';
import { useProjectsList } from '../../../stores/projectStore';
import { useTeamsList } from '../../../stores/teamStore';
import { useRdosList } from '../../../stores/rdoStore';

const SEM_REGIONAL = 'Sem Regional';

const toneText = (v: IndicadorValor) => (v.ok === null ? 'text-slate-400' : v.ok ? 'text-emerald-600' : 'text-red-600');

const StatusIcon: React.FC<{ v: IndicadorValor; className?: string }> = ({ v, className = 'h-5 w-5' }) => {
  if (v.ok === null) return <Minus className={`${className} text-slate-300`} aria-label="Sem dados" />;
  return v.ok
    ? <CheckCircle2 className={`${className} text-emerald-600`} aria-label="Dentro do esperado" />
    : <XCircle className={`${className} text-red-600`} aria-label="Fora do esperado" />;
};

const unidadeDe = (id: IndicadorId) => INDICADORES.find(i => i.id === id)?.unidade ?? '';

/** Card de um indicador: desvio em destaque, previsto × realizado e barra de atingimento. */
const IndicadorCard: React.FC<{ id: IndicadorId; label: string; v: IndicadorValor }> = ({ id, label, v }) => {
  const ratio = v.previsto > 0 ? v.realizado / v.previsto : 0;
  const unidade = id === 'FINANCEIRO' ? '' : ` ${unidadeDe(id)}`;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <StatusIcon v={v} />
      </div>
      {v.temBase ? (
        <>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${toneText(v)}`}>{formatarDesvio(v.desvio)}</p>
          <p className="text-[11px] text-slate-400">{v.desvio === null ? 'sem previsto até o mês' : v.desvio >= 0 ? 'acima do previsto' : 'abaixo do previsto'}</p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${v.ok === false ? 'bg-red-500' : 'bg-emerald-500'}`}
              style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
            />
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
            <div>
              <dt className="text-slate-400">Previsto acum.</dt>
              <dd className="font-medium tabular-nums text-slate-700">{formatarValor(id, v.previsto)}{unidade}</dd>
            </div>
            <div className="text-right">
              <dt className="text-slate-400">Realizado acum.</dt>
              <dd className="font-medium tabular-nums text-slate-700">{formatarValor(id, v.realizado)}{unidade}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-400">{id === 'FINANCEIRO' ? 'Nenhuma Curva S financeira lançada.' : 'Nenhum histograma cadastrado.'}</p>
      )}
    </div>
  );
};

/** Tabela no formato do relatório de indicadores: Indicador | Análise | Status. */
const AnaliseTable: React.FC<{ titulo: string; indicadores: IndicadoresObra }> = ({ titulo, indicadores }) => (
  <TableCard>
    <thead>
      <tr>
        <Th className="w-56">Indicador</Th>
        <Th>Análise · {titulo}</Th>
        <Th align="center" className="w-20">Status</Th>
      </tr>
    </thead>
    <tbody>
      {INDICADORES.map(({ id, label }) => (
        <tr key={id}>
          <Td className="font-medium text-slate-900">{label}</Td>
          <Td className="whitespace-normal">{textoAnalise(id, indicadores[id])}</Td>
          <Td align="center"><span className="inline-flex"><StatusIcon v={indicadores[id]} /></span></Td>
        </tr>
      ))}
    </tbody>
  </TableCard>
);

type SortKey = 'obra' | IndicadorId;

/**
 * Indicadores das obras: avanço financeiro (Curva S) e recursos (histograma × RDOs), acumulados
 * até o mês escolhido. Consolida as obras do filtro ou mostra uma obra só.
 */
export const IndicatorsPage: React.FC = () => {
  const projects = useProjectsList();
  const teams = useTeamsList();
  const rdos = useRdosList();

  const [curves, setCurves] = useState<SCurveDoc[]>([]);
  const [histograms, setHistograms] = useState<HistogramItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [regional, setRegional] = useState('all');
  const [obraId, setObraId] = useState('all');
  const [mes, setMes] = useState('');
  const { sort, onSort } = useSort<SortKey>({ key: 'obra', dir: 'asc' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [c, h] = await Promise.all([getAllSCurves(), getAllHistograms()]);
      setCurves(c);
      setHistograms(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar Curvas S e histogramas.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const regionais = useMemo(
    () => [...new Set(projects.map(p => p.regional || SEM_REGIONAL))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [projects],
  );

  const projetosFiltro = useMemo(
    () => projects
      .filter(p => regional === 'all' || (p.regional || SEM_REGIONAL) === regional)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true })),
    [projects, regional],
  );

  // Obra escolhida fora da regional nova volta para "Todas".
  useEffect(() => {
    if (obraId !== 'all' && !projetosFiltro.some(p => p.id === obraId)) setObraId('all');
  }, [projetosFiltro, obraId]);

  const curvesMap = useMemo(() => new Map(curves.map(c => [c.projectId, c])), [curves]);
  const histMap = useMemo(() => {
    const m = new Map<string, HistogramItem[]>();
    for (const h of histograms) {
      const lista = m.get(h.projectId);
      if (lista) lista.push(h); else m.set(h.projectId, [h]);
    }
    return m;
  }, [histograms]);
  const rdosPorObra = useMemo(() => agruparRdosPorObra(rdos, teams), [rdos, teams]);

  const escopoIds = useMemo(
    () => (obraId === 'all' ? projetosFiltro.map(p => p.id) : [obraId]),
    [obraId, projetosFiltro],
  );

  const meses = useMemo(() => {
    const ids = new Set(escopoIds);
    return mesesDisponiveis(
      curves.filter(c => ids.has(c.projectId)),
      histograms.filter(h => ids.has(h.projectId)),
      escopoIds.flatMap(id => rdosPorObra.get(id) ?? []),
    );
  }, [escopoIds, curves, histograms, rdosPorObra]);

  useEffect(() => {
    if (!meses.length) return;
    if (!mes || !meses.includes(mes)) setMes(mesPadrao(meses));
  }, [meses, mes]);

  const resultado = useMemo(() => {
    if (!mes) return null;
    return calcularIndicadores({ projectIds: escopoIds, curves: curvesMap, histograms: histMap, rdosPorObra, monthKey: mes });
  }, [mes, escopoIds, curvesMap, histMap, rdosPorObra]);

  const nomeObra = useMemo(() => new Map(projects.map(p => [p.id, p.name])), [projects]);

  const linhas = useMemo(() => {
    if (!resultado) return [];
    const comBase = resultado.obras.filter(o => INDICADORES.some(({ id }) => o.indicadores[id].temBase));
    return [...comBase].sort((a, b) => sort.key === 'obra'
      ? compareValues(nomeObra.get(a.projectId) ?? '', nomeObra.get(b.projectId) ?? '', sort.dir)
      : compareValues(a.indicadores[sort.key].desvio, b.indicadores[sort.key].desvio, sort.dir));
  }, [resultado, sort, nomeObra]);

  const semBase = resultado ? resultado.obras.length - linhas.length : 0;
  const consolidado = resultado?.consolidado ?? null;
  const tituloEscopo = obraId === 'all'
    ? `${linhas.length} obra(s)${regional === 'all' ? '' : ` · ${regional}`}`
    : splitProjectName(nomeObra.get(obraId) ?? '').code;

  const header = (
    <PageHeader
      title="Indicadores das Obras"
      subtitle={mes
        ? `Previsto × realizado acumulados até ${rotuloMes(mes)}. Financeiro pela Curva S; mão de obra e equipamentos pelo histograma × RDOs.`
        : 'Previsto × realizado acumulados: financeiro pela Curva S; mão de obra e equipamentos pelo histograma × RDOs.'}
      actions={
        <>
          <Select label="Regional" value={regional} onChange={e => setRegional(e.target.value)}>
            <option value="all">Todas as regionais</option>
            {regionais.map(r => <option key={r} value={r}>{r}</option>)}
          </Select>
          <Select label="Obra" value={obraId} onChange={e => setObraId(e.target.value)} className="max-w-[18rem]">
            <option value="all">Todas as obras</option>
            {projetosFiltro.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select label="Mês" value={mes} onChange={e => setMes(e.target.value)} disabled={!meses.length}>
            {!meses.length && <option value="">Sem meses</option>}
            {[...meses].reverse().map(m => <option key={m} value={m}>Até {rotuloMes(m)}</option>)}
          </Select>
          <Button variant="secondary" onClick={() => void load()} disabled={loading} title="Recarregar Curvas S e histogramas">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </>
      }
    />
  );

  if (loading && !curves.length && !histograms.length) {
    return <div className="animate-fade-in">{header}<p className="text-sm text-slate-500">Carregando Curvas S e histogramas…</p></div>;
  }

  if (error) {
    return (
      <div className="animate-fade-in">
        {header}
        <EmptyState icon={Gauge} title="Não foi possível carregar os indicadores" description={error}
          action={<Button variant="secondary" onClick={() => void load()}>Tentar de novo</Button>} />
      </div>
    );
  }

  if (!resultado || !consolidado || (obraId === 'all' && !linhas.length)) {
    return (
      <div className="animate-fade-in">
        {header}
        <EmptyState icon={Gauge} title="Sem dados para os indicadores"
          description="Lance a Curva S financeira e o histograma das obras no Planejamento para comparar previsto e realizado." />
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-5">
      {header}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {INDICADORES.map(({ id, label }) => <IndicadorCard key={id} id={id} label={label} v={consolidado[id]} />)}
      </div>

      <AnaliseTable titulo={`${tituloEscopo} · até ${rotuloMes(mes)}`} indicadores={consolidado} />

      {obraId === 'all' && (
        <TableCard
          footer={
            <>
              Clique numa obra para ver a análise dela. Status: financeiro verde quando o realizado está no previsto ou acima;
              mão de obra e equipamentos verdes quando o realizado está no previsto ou abaixo.
              {semBase > 0 && ` ${semBase} obra(s) sem Curva S nem histograma não aparecem.`}
            </>
          }
        >
          <thead>
            <tr>
              <SortableTh label="Obra" sortKey="obra" sort={sort} onSort={k => onSort(k)} />
              {INDICADORES.map(({ id, label }) => (
                <SortableTh key={id} label={label} sortKey={id} sort={sort} onSort={k => onSort(k)} align="right" />
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map(o => {
              const { code, detail } = splitProjectName(nomeObra.get(o.projectId) ?? o.projectId);
              return (
                <tr key={o.projectId} onClick={() => setObraId(o.projectId)} className="cursor-pointer hover:bg-slate-50">
                  <Td>
                    <p className="font-medium text-slate-900">{code}</p>
                    {detail && <p className="max-w-xs truncate text-[11px] text-slate-400">{detail}</p>}
                  </Td>
                  {INDICADORES.map(({ id }) => {
                    const v = o.indicadores[id];
                    return (
                      <Td key={id} align="right">
                        {v.temBase ? (
                          <div className="flex items-center justify-end gap-2" title={textoAnalise(id, v)}>
                            <div>
                              <p className={`font-semibold ${toneText(v)}`}>{formatarDesvio(v.desvio)}</p>
                              <p className="text-[11px] text-slate-400">{formatarValor(id, v.realizado)} / {formatarValor(id, v.previsto)}</p>
                            </div>
                            <StatusIcon v={v} className="h-4 w-4" />
                          </div>
                        ) : <span className="text-slate-300">—</span>}
                      </Td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </TableCard>
      )}
    </div>
  );
};
