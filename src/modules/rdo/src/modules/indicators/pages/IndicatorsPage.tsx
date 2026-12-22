import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Gauge } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { EmptyState, PageHeader, Select, Td, Th } from '../../../../components/ui';
import {
  HORAS_PADRAO_DIA, calcularIndicadoresRdo, mesesComRdo, mesesDoIntervalo, rotuloMes, type LinhaOrcamento,
} from '../../../../utils/rdoIndicators';
import { getDimensions } from '../../../../services/firestoreService';
import type { DimensionItem } from '../../../analytics/types/analyticsTypes';
import { useProjectsList } from '../../../stores/projectStore';
import { useTeamsList } from '../../../stores/teamStore';
import { useRdosList } from '../../../stores/rdoStore';
import { useParametersStore } from '../../../stores/parametersStore';

const SEM_REGIONAL = 'Sem Regional';

// Paleta categórica (slots 1–2); verde e vermelho ficam reservados para status (OK / fora).
const COR = { s1: '#257de0', s2: '#f47230', grade: '#e2e8f0', eixo: '#64748b' };

const n0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const fmtGap = (v: number) => (Math.abs(v) < 0.5 ? brl.format(0) : `${v > 0 ? '+' : '−'}${brl.format(Math.abs(v))}`);
const fmtData = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '—');

type Tom = 'ok' | 'alerta';
type Status = { tom: Tom; texto: string };

/** Meta de performance: abaixo dela, vermelho. */
const META_PERFORMANCE = 0.85;
const tomPerformance = (v: number | null): Tom | undefined => (v === null ? undefined : v >= META_PERFORMANCE ? 'ok' : 'alerta');
/** Custo/horas: real até o orçado = verde; acima = vermelho. */
const tomGap = (gap: number): Tom => (gap > 0.5 ? 'alerta' : 'ok');

const ESTILO_TOM: Record<Tom, { selo: string; borda: string }> = {
  ok: { selo: 'bg-emerald-50 text-emerald-800 ring-emerald-200', borda: 'border-t-emerald-500' },
  alerta: { selo: 'bg-rose-50 text-rose-800 ring-rose-200', borda: 'border-t-rose-500' },
};

/** Selo verde/vermelho: cor + ícone + texto (nunca só a cor). */
const Selo: React.FC<{ tom: Tom; children: React.ReactNode; className?: string }> = ({ tom, children, className = '' }) => {
  const Icone = tom === 'ok' ? CheckCircle2 : AlertTriangle;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ring-1 ${ESTILO_TOM[tom].selo} ${className}`}>
      <Icone className="h-3 w-3 shrink-0" aria-hidden />
      {children}
    </span>
  );
};

const Kpi: React.FC<{ label: string; value: string; sub?: string; status?: Status }> = ({ label, value, sub, status }) => (
  <div className={`rounded-xl border border-slate-200 border-t-4 bg-white px-4 py-3 ${status ? ESTILO_TOM[status.tom].borda : 'border-t-slate-200'}`}>
    <p className="text-xs font-medium text-slate-500">{label}</p>
    <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
    {sub && <p className="mt-0.5 text-[11px] text-slate-500">{sub}</p>}
    {status && <Selo tom={status.tom} className="mt-2">{status.texto}</Selo>}
  </div>
);

const Secao: React.FC<{ numero: string; titulo: string; descricao?: string; children: React.ReactNode }> = ({ numero, titulo, descricao, children }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-4">
    <header className="mb-3">
      <h3 className="text-sm font-semibold text-slate-900"><span className="mr-2 tabular-nums text-slate-400">{numero}</span>{titulo}</h3>
      {descricao && <p className="mt-0.5 text-xs text-slate-500">{descricao}</p>}
    </header>
    {children}
  </section>
);

const TOTAL = 'bg-slate-50 font-semibold';
const LIMITE_TABELA = 5;

/**
 * Tabela com as 5 primeiras linhas; "Ver todos" abre o resto com rolagem dentro da própria
 * tabela (a página não cresce). Cabeçalho e total ficam fixos durante a rolagem.
 */
const TabelaTop: React.FC<{
  cabecalho: React.ReactNode;
  linhas: React.ReactNode[];
  total?: React.ReactNode;
  colunas: number;
  vazio: string;
}> = ({ cabecalho, linhas, total, colunas, vazio }) => {
  const [aberta, setAberta] = useState(false);
  const temMais = linhas.length > LIMITE_TABELA;
  const visiveis = aberta ? linhas : linhas.slice(0, LIMITE_TABELA);
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className={`overflow-x-auto ${aberta ? 'max-h-80 overflow-y-auto' : ''}`}>
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10">{cabecalho}</thead>
          <tbody>
            {visiveis.length ? visiveis : <tr><Td colSpan={colunas} className="text-slate-500">{vazio}</Td></tr>}
          </tbody>
          {total && linhas.length > 0 && <tfoot className="sticky bottom-0 z-10">{total}</tfoot>}
        </table>
      </div>
      {temMais && (
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
          <span>{aberta ? `${linhas.length} itens; role dentro da tabela` : `Top ${LIMITE_TABELA} de ${linhas.length}`}</span>
          <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => setAberta(v => !v)}>
            {aberta ? 'Recolher' : `Ver todos (${linhas.length})`}
          </button>
        </div>
      )}
    </div>
  );
};

const SemOrcamento = () => (
  <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200">sem orçamento</span>
);

/** Orçado × real de funções ou equipamentos (dimensões × RDO). */
const TabelaOrcamento: React.FC<{ titulo: string; linhas: LinhaOrcamento[]; comGrupo?: boolean; vazio: string }> = ({ titulo, linhas, comGrupo, vazio }) => {
  const tot = linhas.reduce((a, l) => ({ o: a.o + l.custoOrcado, r: a.r + l.custoReal }), { o: 0, r: 0 });
  return (
    <TabelaTop
      colunas={comGrupo ? 8 : 7}
      vazio={vazio}
      cabecalho={
        <tr>
          <Th>{titulo}</Th>
          {comGrupo && <Th>Grupo</Th>}
          <Th align="right">Qtd. orçada</Th>
          <Th align="right">Qtd. real</Th>
          <Th align="right">Pico</Th>
          <Th align="right">R$ orçado</Th>
          <Th align="right">R$ real</Th>
          <Th align="right">Gap</Th>
        </tr>
      }
      linhas={linhas.map(l => (
        <tr key={`${l.nome}|${l.semOrcamento}`}>
          <Td className="whitespace-normal">{l.nome}{l.semOrcamento && <SemOrcamento />}</Td>
          {comGrupo && <Td>{l.grupo}</Td>}
          <Td align="right">{l.semOrcamento ? '—' : n1.format(l.qtdOrcada)}</Td>
          <Td align="right">{n1.format(l.qtdReal)}</Td>
          <Td align="right">{n0.format(l.pico)}</Td>
          <Td align="right">{l.semOrcamento ? '—' : brl.format(l.custoOrcado)}</Td>
          <Td align="right">{l.semOrcamento ? '—' : brl.format(l.custoReal)}</Td>
          <Td align="right">{l.semOrcamento ? '—' : <Selo tom={tomGap(l.gap)}>{fmtGap(l.gap)}</Selo>}</Td>
        </tr>
      ))}
      total={
        <tr>
          <Td colSpan={comGrupo ? 5 : 4} className={TOTAL}>Total</Td>
          <Td align="right" className={TOTAL}>{brl.format(tot.o)}</Td>
          <Td align="right" className={TOTAL}>{brl.format(tot.r)}</Td>
          <Td align="right" className={TOTAL}><Selo tom={tomGap(tot.r - tot.o)}>{fmtGap(tot.r - tot.o)}</Selo></Td>
        </tr>
      }
    />
  );
};

/** HH orçadas × reais, impacto e performance por função. */
const TabelaHorasFuncao: React.FC<{ linhas: LinhaOrcamento[] }> = ({ linhas }) => {
  const ordenadas = useMemo(() => [...linhas].sort((a, b) => b.hhReais - a.hhReais || b.hhOrcadas - a.hhOrcadas), [linhas]);
  const t = linhas.reduce((a, l) => ({
    o: a.o + l.hhOrcadas, r: a.r + l.hhReais, liq: a.liq + l.hhLiquidas, i: a.i + l.hhImpacto, c: a.c + l.custoImpacto,
  }), { o: 0, r: 0, liq: 0, i: 0, c: 0 });
  const perf = (v: number | null) => {
    const tom = tomPerformance(v);
    return tom ? <Selo tom={tom}>{pct.format(v!)}</Selo> : '—';
  };
  return (
    <TabelaTop
      colunas={6}
      vazio="Nenhum efetivo lançado nem orçado."
      cabecalho={
        <tr>
          <Th>Função</Th>
          <Th align="right">HH orçadas</Th>
          <Th align="right">HH reais</Th>
          <Th align="right">HH impacto</Th>
          <Th align="right">R$ impacto</Th>
          <Th align="right">Performance</Th>
        </tr>
      }
      linhas={ordenadas.map(l => (
        <tr key={`${l.nome}|${l.semOrcamento}`}>
          <Td className="whitespace-normal">
            {l.nome} <span className="text-[11px] text-slate-400">{l.grupo}</span>{l.semOrcamento && <SemOrcamento />}
          </Td>
          <Td align="right">{l.semOrcamento ? '—' : n0.format(l.hhOrcadas)}</Td>
          <Td align="right">{n0.format(l.hhReais)}</Td>
          <Td align="right">{n0.format(l.hhImpacto)}</Td>
          <Td align="right">{l.semOrcamento ? '—' : brl.format(l.custoImpacto)}</Td>
          <Td align="right">{perf(l.performance)}</Td>
        </tr>
      ))}
      total={
        <tr>
          <Td className={TOTAL}>Total</Td>
          <Td align="right" className={TOTAL}>{n0.format(t.o)}</Td>
          <Td align="right" className={TOTAL}>{n0.format(t.r)}</Td>
          <Td align="right" className={TOTAL}>{n0.format(t.i)}</Td>
          <Td align="right" className={TOTAL}>{brl.format(t.c)}</Td>
          <Td align="right" className={TOTAL}>{perf(t.liq > 0 ? (t.liq - t.i) / t.liq : null)}</Td>
        </tr>
      }
    />
  );
};

const Destaque: React.FC<{ label: string; value: string; sub?: string; status?: Status }> = ({ label, value, sub, status }) => (
  <div className={`rounded-lg border border-slate-200 border-t-4 bg-slate-50 px-4 py-3 ${status ? ESTILO_TOM[status.tom].borda : 'border-t-slate-200'}`}>
    <p className="text-xs font-medium text-slate-500">{label}</p>
    <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{value}</p>
    {sub && <p className="mt-0.5 text-[11px] text-slate-500">{sub}</p>}
    {status && <Selo tom={status.tom} className="mt-2">{status.texto}</Selo>}
  </div>
);

/** Selo da responsabilidade do impacto. */
const SELO_RESPONSABILIDADE: Record<string, Status> = {
  Contratante: { tom: 'ok', texto: 'pleiteável' },
  Contratada: { tom: 'alerta', texto: 'responsabilidade nossa' },
};

const eixo = { tick: { fill: COR.eixo, fontSize: 11 }, axisLine: false, tickLine: false } as const;
/** Quebra o nome da categoria em até 3 linhas sob a coluna (o nome completo fica no tooltip). */
function quebrarRotulo(texto: string, porLinha = 18, maxLinhas = 3): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (const palavra of texto.replace(/\s+-\s+/g, ' – ').split(/\s+/)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (tentativa.length > porLinha && atual) { linhas.push(atual); atual = palavra; } else atual = tentativa;
  }
  if (atual) linhas.push(atual);
  if (linhas.length > maxLinhas) {
    const cortadas = linhas.slice(0, maxLinhas);
    cortadas[maxLinhas - 1] = `${cortadas[maxLinhas - 1].slice(0, porLinha - 1)}…`;
    return cortadas;
  }
  return linhas;
}

const RotuloQuebrado: React.FC<{ x?: number; y?: number; payload?: { value: string } }> = ({ x = 0, y = 0, payload }) => (
  <text x={x} y={y + 12} textAnchor="middle" fill={COR.eixo} fontSize={11}>
    {quebrarRotulo(String(payload?.value ?? '')).map((linha, i) => (
      <tspan key={i} x={x} dy={i === 0 ? 0 : 13}>{linha}</tspan>
    ))}
  </text>
);

const tooltipStyle = { contentStyle: { borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }, cursor: { fill: 'rgba(15,23,42,0.04)' } };
const legendaProps = { iconType: 'circle' as const, iconSize: 8, wrapperStyle: { fontSize: 12, color: '#334155' } };

/**
 * Indicadores dos RDOs: o que foi lançado no período, por obra ou consolidado.
 * Regras de cálculo em utils/rdoIndicators.ts.
 */
export const IndicatorsPage: React.FC = () => {
  const projects = useProjectsList();
  const teams = useTeamsList();
  const rdos = useRdosList();
  const classificacoes = useParametersStore(s => s.occurrenceClassifications);
  const parametrosCarregados = useParametersStore(s => s.loaded);
  const { loadParameters } = useParametersStore(s => s.actions);

  useEffect(() => { if (!parametrosCarregados) void loadParameters(); }, [parametrosCarregados, loadParameters]);

  const [regional, setRegional] = useState('all');
  const [obraId, setObraId] = useState('all');
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');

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
  useEffect(() => {
    if (obraId !== 'all' && !projetosFiltro.some(p => p.id === obraId)) setObraId('all');
  }, [projetosFiltro, obraId]);

  // RDOs das obras do filtro (o RDO aponta para a turma; a turma, para a obra).
  const rdosEscopo = useMemo(() => {
    const ids = new Set(obraId === 'all' ? projetosFiltro.map(p => p.id) : [obraId]);
    const obraDaTurma = new Map(teams.map(t => [t.id, t.projectId]));
    return rdos.filter(r => ids.has(obraDaTurma.get(r.teamId) ?? r.projectId ?? ''));
  }, [rdos, teams, obraId, projetosFiltro]);

  // Dimensões (orçado) das obras do filtro.
  const idsEscopo = useMemo(() => (obraId === 'all' ? projetosFiltro.map(p => p.id) : [obraId]), [obraId, projetosFiltro]);
  const chaveEscopo = idsEscopo.join(',');
  const [dimensoes, setDimensoes] = useState<{ chave: string; itens: Record<string, DimensionItem[]>; erro?: string }>({ chave: '', itens: {} });
  useEffect(() => {
    let ativo = true;
    const ids = chaveEscopo ? chaveEscopo.split(',') : [];
    Promise.all(ids.map(id => getDimensions(id).then(d => [id, d?.items ?? []] as const)))
      .then(pares => { if (ativo) setDimensoes({ chave: chaveEscopo, itens: Object.fromEntries(pares) }); })
      .catch(e => { if (ativo) setDimensoes({ chave: chaveEscopo, itens: {}, erro: e instanceof Error ? e.message : String(e) }); });
    return () => { ativo = false; };
  }, [chaveEscopo]);
  const dimensoesDoEscopo = dimensoes.chave === chaveEscopo ? dimensoes.itens : null;

  const meses = useMemo(() => mesesComRdo(rdosEscopo), [rdosEscopo]);
  const opcoesMes = useMemo(() => (meses.length ? mesesDoIntervalo(meses[0], meses[meses.length - 1]) : []), [meses]);

  // Período padrão: os 6 meses até o último mês com RDO (sem passar do mês atual).
  useEffect(() => {
    if (!opcoesMes.length) return;
    if (de && ate && opcoesMes.includes(de) && opcoesMes.includes(ate)) return;
    const hoje = new Date();
    const atual = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
    const anteriores = opcoesMes.filter(m => m <= atual);
    const fim = anteriores.length ? anteriores[anteriores.length - 1] : opcoesMes[opcoesMes.length - 1];
    setAte(fim);
    setDe(opcoesMes[Math.max(0, opcoesMes.indexOf(fim) - 5)]);
  }, [opcoesMes, de, ate]);

  // "De" depois de "Até" vira o intervalo invertido, em vez de tela vazia.
  const inicio = de && ate && de > ate ? ate : de;
  const fim = de && ate && de > ate ? de : ate;

  const ind = useMemo(() => (inicio && fim
    ? calcularIndicadoresRdo({
      rdos: rdosEscopo, teams, de: inicio, ate: fim, classificacoes: classificacoes.map(c => c.name),
      dimensoes: dimensoesDoEscopo ?? {}, obras: idsEscopo,
    })
    : null), [rdosEscopo, teams, inicio, fim, classificacoes, dimensoesDoEscopo, idsEscopo]);
  const carregandoOrcado = dimensoesDoEscopo === null;

  const escopo = obraId === 'all'
    ? `${projetosFiltro.length} obra(s)${regional === 'all' ? '' : ` · ${regional}`}`
    : projects.find(p => p.id === obraId)?.name ?? '';

  const header = (
    <PageHeader
      title="Indicadores das Obras"
      subtitle={ind ? `${escopo} · ${rotuloMes(inicio)} a ${rotuloMes(fim)}. Calculado a partir dos RDOs lançados.` : 'Indicadores calculados a partir dos RDOs lançados.'}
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
          <Select label="De" value={de} onChange={e => setDe(e.target.value)} disabled={!opcoesMes.length}>
            {!opcoesMes.length && <option value="">—</option>}
            {opcoesMes.map(m => <option key={m} value={m}>{rotuloMes(m)}</option>)}
          </Select>
          <Select label="Até" value={ate} onChange={e => setAte(e.target.value)} disabled={!opcoesMes.length}>
            {!opcoesMes.length && <option value="">—</option>}
            {opcoesMes.map(m => <option key={m} value={m}>{rotuloMes(m)}</option>)}
          </Select>
        </>
      }
    />
  );

  if (!ind || ind.totalRdos === 0) {
    return (
      <div className="animate-fade-in">
        {header}
        <EmptyState icon={Gauge} title="Nenhum RDO no período" description="Escolha outra obra ou outro período. Os indicadores são calculados a partir dos RDOs lançados." />
      </div>
    );
  }

  const { pluviometria: chuva, efetivo, horas, impactos, performance, orcamento } = ind;
  const avisoOrcado = carregandoOrcado
    ? 'Carregando o orçado das dimensões…'
    : dimensoes.erro
      ? `Não foi possível carregar o orçado: ${dimensoes.erro}`
      : !orcamento.temDimensoes
        ? 'Nenhuma obra do filtro tem dimensões cadastradas na Inteligência Contratual; sem orçado.'
        : orcamento.obrasSemDimensoes > 0
          ? `${orcamento.obrasSemDimensoes} obra(s) com RDO sem dimensões cadastradas: sem orçado nem custo.`
          : '';
  const totalTurnosClima = ind.clima.reduce((a, c) => a + c.manha + c.tarde, 0) || 1;
  const horasEPerformance = horas.porMes.map((h, i) => ({
    ...h,
    performance: performance.porMes[i]?.indice === null || performance.porMes[i]?.indice === undefined ? null : performance.porMes[i].indice! * 100,
  }));
  const impactoTotalHoras = impactos.total.horas || 1;

  // Status (verde/vermelho) dos cards.
  const comOrcado = !carregandoOrcado && orcamento.temDimensoes;
  const statusGap = (gap: number): Status | undefined => (comOrcado
    ? { tom: tomGap(gap), texto: gap > 0.5 ? `${fmtGap(gap)} acima do orçado` : 'dentro do orçado' }
    : undefined);
  const hhOrcadas = orcamento.funcoes.reduce((a, l) => a + l.hhOrcadas, 0);
  const hhReaisComOrcado = orcamento.funcoes.filter(l => !l.semOrcamento).reduce((a, l) => a + l.hhReais, 0);
  const horasNaoClassificadas = impactos.porClassificacao.find(c => c.nome === 'Não classificada')?.horas ?? 0;
  const statusPerformance: Status | undefined = performance.indice === null ? undefined : {
    tom: tomPerformance(performance.indice)!,
    texto: performance.indice >= META_PERFORMANCE ? `na meta (${pct.format(META_PERFORMANCE)})` : `abaixo da meta (${pct.format(META_PERFORMANCE)})`,
  };
  const pontoPerformance = (props: { cx?: number; cy?: number; value?: number | null; index?: number }) => {
    const { cx, cy, value, index } = props;
    if (cx === undefined || cy === undefined || value === null || value === undefined) return <g key={`p${index}`} />;
    const ok = value >= META_PERFORMANCE * 100;
    return <circle key={`p${index}`} cx={cx} cy={cy} r={5} fill={ok ? '#059669' : '#e11d48'} stroke="#fff" strokeWidth={2} />;
  };
  const climaComDados = ind.clima.filter(c => c.manha + c.tarde > 0);

  return (
    <div className="animate-fade-in space-y-5">
      {header}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Kpi
          label="RDOs lançados" value={n0.format(ind.totalRdos)} sub={`${n0.format(ind.diasDeObra)} dias de obra`}
          status={ind.diasUteisSemRdo === 0
            ? { tom: 'ok', texto: 'nenhum dia útil sem RDO' }
            : { tom: 'alerta', texto: `${n0.format(ind.diasUteisSemRdo)} dia(s) útil(eis) sem RDO` }}
        />
        <Kpi label="Chuva acumulada" value={`${n1.format(chuva.acumuladoMm)} mm`} sub={`${n0.format(chuva.diasComChuva)} dia(s) com chuva`} />
        <Kpi
          label="Efetivo médio / dia" value={n1.format(efetivo.mediaPessoas)} sub={`pico de ${n0.format(efetivo.picoPessoas)} pessoas`}
          status={statusGap(orcamento.totalFuncoes.gap)}
        />
        <Kpi
          label="Equipamentos médios / dia" value={n1.format(efetivo.mediaEquipamentos)} sub={`pico de ${n0.format(efetivo.picoEquipamentos)}`}
          status={statusGap(orcamento.totalEquipamentos.gap)}
        />
        <Kpi
          label="Horas/homem" value={n0.format(horas.hh)} sub={`MOD ${n0.format(horas.hhMod)} · MOI ${n0.format(horas.hhMoi)}`}
          status={comOrcado && hhOrcadas > 0
            ? hhReaisComOrcado <= hhOrcadas
              ? { tom: 'ok', texto: `${pct.format(hhReaisComOrcado / hhOrcadas)} do orçado` }
              : { tom: 'alerta', texto: `${pct.format(hhReaisComOrcado / hhOrcadas)} do orçado` }
            : undefined}
        />
        <Kpi
          label="Impactos" value={n0.format(impactos.total.quantidade)} sub={`${n1.format(impactos.total.horas)} h de impacto`}
          status={impactos.total.quantidade === 0 ? undefined : horasNaoClassificadas > 0
            ? { tom: 'alerta', texto: `${pct.format(horasNaoClassificadas / impactoTotalHoras)} das horas sem classificação` }
            : { tom: 'ok', texto: 'todos classificados' }}
        />
        <Kpi
          label="Performance"
          value={performance.indice === null ? '—' : pct.format(performance.indice)}
          sub={`${n0.format(performance.horasProdutivas)} de ${n0.format(performance.horasLiquidas)} h líquidas (pessoas + equipamentos)`}
          status={statusPerformance}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Secao
          numero="01"
          titulo="RDOs lançados por mês"
          descricao={`Dias trabalhados = dias com RDO (obra + data). Dias úteis sem RDO = segunda a sexta sem RDO, enquanto a obra lança RDO (feriados não descontados): ${n0.format(ind.diasUteisSemRdo)} no período.`}
        >
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={ind.rdosPorMes} barGap={2}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="mes" tickFormatter={rotuloMes} {...eixo} />
                <YAxis allowDecimals={false} {...eixo} width={36} />
                <Tooltip {...tooltipStyle} labelFormatter={l => rotuloMes(String(l))} formatter={(v, nome) => [n0.format(Number(v)), nome]} />
                <Legend {...legendaProps} />
                <Bar dataKey="rdos" name="RDOs lançados" fill={COR.s1} radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar dataKey="diasDeObra" name="Dias trabalhados" fill={COR.s2} radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar dataKey="diasUteisSemRdo" name="Dias úteis sem RDO" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Secao>

        <Secao
          numero="02"
          titulo={`Pluviometria ${chuva.porMes ? 'por mês' : 'por dia'}`}
          descricao={chuva.diasInformados
            ? `Chuva informada no RDO (mm)${obraId === 'all' ? ', média entre as obras que informaram' : ''}. Maior chuva: ${n1.format(chuva.maiorMm)} mm em ${fmtData(chuva.maiorDia)}.`
            : 'Nenhum RDO do período informou a pluviometria.'}
        >
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={chuva.serie}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="rotulo" {...eixo} interval="preserveStartEnd" minTickGap={12} />
                <YAxis {...eixo} width={36} />
                <Tooltip {...tooltipStyle} formatter={v => [`${n1.format(Number(v))} mm`, 'Chuva']} />
                <Bar dataKey="mm" name="Chuva (mm)" fill={COR.s1} radius={[4, 4, 0, 0]} maxBarSize={chuva.porMes ? 28 : 12} />
                {chuva.mediaMm > 0 && (
                  <ReferenceLine
                    y={chuva.mediaMm} stroke="#334155" strokeWidth={1.5} strokeDasharray="5 4" ifOverflow="extendDomain"
                    label={{ value: `Média ${n1.format(chuva.mediaMm)} mm${chuva.porMes ? '/mês' : '/dia'}`, position: 'insideTopRight', fill: '#334155', fontSize: 11 }}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Secao>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Secao numero="03" titulo="Dias por tipo de clima" descricao="Dias de obra por clima informado no RDO, em cada turno. Total = turnos da manhã + da tarde. Com mais de um RDO no dia, vale o pior clima.">
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={climaComDados} layout="vertical" barGap={2} margin={{ left: 8 }}>
                <CartesianGrid horizontal={false} stroke={COR.grade} />
                <XAxis type="number" allowDecimals={false} {...eixo} />
                <YAxis type="category" dataKey="tipo" {...eixo} width={96} />
                <Tooltip {...tooltipStyle} formatter={(v, nome) => [`${n0.format(Number(v))} dia(s)`, nome]} />
                <Legend {...legendaProps} />
                <Bar dataKey="manha" name="Manhã" fill={COR.s1} radius={[0, 4, 4, 0]} maxBarSize={16} />
                <Bar dataKey="tarde" name="Tarde" fill={COR.s2} radius={[0, 4, 4, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <TabelaTop
            colunas={5}
            vazio="Nenhum clima informado."
            cabecalho={<tr><Th>Clima</Th><Th align="right">Manhã</Th><Th align="right">Tarde</Th><Th align="right">Total</Th><Th align="right">% do total</Th></tr>}
            linhas={ind.clima.map(c => (
              <tr key={c.tipo}>
                <Td>{c.tipo}</Td>
                <Td align="right">{n0.format(c.manha)}</Td>
                <Td align="right">{n0.format(c.tarde)}</Td>
                <Td align="right">{n0.format(c.manha + c.tarde)}</Td>
                <Td align="right">{pct.format((c.manha + c.tarde) / totalTurnosClima)}</Td>
              </tr>
            ))}
            total={
              <tr>
                <Td className={TOTAL}>Total</Td>
                <Td align="right" className={TOTAL}>{n0.format(ind.clima.reduce((a, c) => a + c.manha, 0))}</Td>
                <Td align="right" className={TOTAL}>{n0.format(ind.clima.reduce((a, c) => a + c.tarde, 0))}</Td>
                <Td align="right" className={TOTAL}>{n0.format(ind.clima.reduce((a, c) => a + c.manha + c.tarde, 0))}</Td>
                <Td align="right" className={TOTAL}>100%</Td>
              </tr>
            }
          />
        </Secao>

        <Secao
          numero="04"
          titulo="Impactos (ocorrências)"
          descricao={`${n0.format(impactos.total.quantidade)} ocorrência(s), ${n1.format(impactos.total.horas)} h de impacto${impactos.semDuracao ? `; ${n0.format(impactos.semDuracao)} sem duração informada` : ''}. Classificação e responsabilidade definidas na Inteligência Contratual.`}
        >
          {impactos.total.quantidade > 0 && (
            <div className="h-80">
              <ResponsiveContainer>
                <BarChart data={impactos.porClassificacao.slice(0, 8)} barGap={2} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={COR.grade} />
                  <XAxis dataKey="nome" axisLine={false} tickLine={false} interval={0} height={56} tick={<RotuloQuebrado />} />
                  <YAxis
                    yAxisId="qtd" orientation="left" {...eixo} width={56} allowDecimals={false}
                    label={{ value: 'Ocorrências', angle: -90, position: 'insideLeft', fill: COR.eixo, fontSize: 11, style: { textAnchor: 'middle' } }}
                  />
                  <YAxis
                    yAxisId="h" orientation="right" {...eixo} width={56}
                    label={{ value: 'Horas', angle: 90, position: 'insideRight', fill: COR.eixo, fontSize: 11, style: { textAnchor: 'middle' } }}
                  />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(v, nome) => (String(nome).startsWith('Horas') ? [`${n1.format(Number(v))} h`, nome] : [n0.format(Number(v)), nome])}
                  />
                  <Legend {...legendaProps} />
                  <Bar yAxisId="qtd" dataKey="quantidade" name="Ocorrências (eixo esq.)" fill={COR.s1} radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar yAxisId="h" dataKey="horas" name="Horas de impacto (eixo dir.)" fill={COR.s2} radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            <TabelaTop
              colunas={4}
              vazio="Nenhuma ocorrência no período."
              cabecalho={<tr><Th>Classificação</Th><Th align="right">Qtd.</Th><Th align="right">Horas</Th><Th align="right">%</Th></tr>}
              linhas={impactos.porClassificacao.map(c => (
                <tr key={c.nome}>
                  <Td className="whitespace-normal">
                    {c.nome}
                    {c.nome === 'Não classificada' && <Selo tom="alerta" className="ml-2">classificar</Selo>}
                  </Td>
                  <Td align="right">{n0.format(c.quantidade)}</Td>
                  <Td align="right">{n1.format(c.horas)}</Td>
                  <Td align="right">{pct.format(c.horas / impactoTotalHoras)}</Td>
                </tr>
              ))}
            />
            <TabelaTop
              colunas={3}
              vazio="Nenhuma ocorrência no período."
              cabecalho={<tr><Th>Responsabilidade</Th><Th align="right">Qtd.</Th><Th align="right">Horas</Th></tr>}
              linhas={impactos.porResponsabilidade.map(c => {
                const selo = c.nome === 'Força maior' ? undefined : SELO_RESPONSABILIDADE[c.nome] ?? { tom: 'alerta' as Tom, texto: 'classificar' };
                return (
                  <tr key={c.nome}>
                    <Td className="whitespace-normal">{c.nome}{selo && <Selo tom={selo.tom} className="ml-2">{selo.texto}</Selo>}</Td>
                    <Td align="right">{n0.format(c.quantidade)}</Td>
                    <Td align="right">{n1.format(c.horas)}</Td>
                  </tr>
                );
              })}
            />
          </div>
        </Secao>
      </div>

      <Secao
        numero="05"
        titulo="Efetivo de pessoas e equipamentos"
        descricao={`Gráficos: média diária = quantidades somadas ÷ dias com RDO. Tabelas: qtd. orçada (dimensões) e real (efetivo médio diário no RDO) em média mensal do período; R$ = qtd. × custo mensal unitário; gap = real − orçado. Pico = maior total num dia.`}
      >
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={efetivo.porMes}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="mes" tickFormatter={rotuloMes} {...eixo} />
                <YAxis {...eixo} width={36} />
                <Tooltip {...tooltipStyle} labelFormatter={l => rotuloMes(String(l))} formatter={(v, nome) => [`${n1.format(Number(v))} pessoas/dia`, nome]} />
                <Legend {...legendaProps} />
                <Bar dataKey="mod" name="MOD" stackId="p" fill={COR.s1} maxBarSize={32} stroke="#fff" strokeWidth={2} />
                <Bar dataKey="moi" name="MOI" stackId="p" fill={COR.s2} radius={[4, 4, 0, 0]} maxBarSize={32} stroke="#fff" strokeWidth={2} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={efetivo.porMes}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="mes" tickFormatter={rotuloMes} {...eixo} />
                <YAxis {...eixo} width={36} />
                <Tooltip {...tooltipStyle} labelFormatter={l => rotuloMes(String(l))} formatter={v => [`${n1.format(Number(v))} /dia`, 'Equipamentos']} />
                <Bar dataKey="equipamentos" name="Equipamentos" fill={COR.s1} radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="mt-4 space-y-3">
          {avisoOrcado && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{avisoOrcado}</p>}
          <TabelaOrcamento titulo="Função" comGrupo linhas={orcamento.funcoes} vazio="Nenhum efetivo lançado nem orçado." />
          <TabelaOrcamento titulo="Equipamento" linhas={orcamento.equipamentos} vazio="Nenhum equipamento lançado nem orçado." />
        </div>
      </Secao>

      <Secao
        numero="06"
        titulo="Horas/homem e performance"
        descricao={`HH reais = horas do RDO (sem horas, quantidade × ${HORAS_PADRAO_DIA} h${horas.hhEstimadas > 0 ? `; ${n0.format(horas.hhEstimadas)} h estimadas assim` : ''}). HH orçadas = qtd. das dimensões × dias úteis (seg–sex) × ${HORAS_PADRAO_DIA} h. Performance = HH líquidas (sem almoço) menos HH de impacto, ÷ HH líquidas; meta ${pct.format(META_PERFORMANCE)} (ponto verde na meta, vermelho abaixo).`}
      >
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Destaque
              label="Performance"
              value={performance.indice === null ? '—' : pct.format(performance.indice)}
              sub={`${n0.format(performance.horasProdutivas)} de ${n0.format(performance.horasLiquidas)} h líquidas (pessoas + equipamentos)`}
              status={statusPerformance}
            />
            <Destaque
              label="Gap de performance"
              value={`${n0.format(performance.hhImpactada + performance.hmImpactada)} h`}
              sub={`perdidas em impactos: ${n0.format(performance.hhImpactada)} HH + ${n0.format(performance.hmImpactada)} h-máquina`}
            />
            <Destaque
              label="Custo da improdutividade"
              value={carregandoOrcado ? '…' : orcamento.temDimensoes ? brl.format(orcamento.improdutividade.custo) : '—'}
              sub={orcamento.temDimensoes
                ? `mão de obra ${brl.format(orcamento.improdutividade.maoDeObra)} · equipamentos ${brl.format(orcamento.improdutividade.equipamentos)}`
                : 'sem dimensões (custo) cadastradas'}
              status={comOrcado
                ? orcamento.improdutividade.custo > 0.5
                  ? { tom: 'alerta', texto: 'custo de horas paradas' }
                  : { tom: 'ok', texto: 'sem custo de parada' }
                : undefined}
            />
          </div>
          <div className="h-72">
            <ResponsiveContainer>
              <ComposedChart data={horasEPerformance}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="mes" tickFormatter={rotuloMes} {...eixo} />
                <YAxis yAxisId="hh" {...eixo} width={52} tickFormatter={v => n0.format(Number(v))} />
                <YAxis yAxisId="perf" orientation="right" {...eixo} width={44} domain={[0, 100]} tickFormatter={v => `${v}%`} />
                <Tooltip
                  {...tooltipStyle}
                  labelFormatter={l => rotuloMes(String(l))}
                  formatter={(v, nome) => (String(nome).startsWith('Performance') ? [`${n1.format(Number(v))}%`, nome] : [`${n0.format(Number(v))} h`, nome])}
                />
                <Legend {...legendaProps} />
                <Bar yAxisId="hh" dataKey="mod" name="HH MOD" stackId="h" fill={COR.s1} maxBarSize={32} stroke="#fff" strokeWidth={2} />
                <Bar yAxisId="hh" dataKey="moi" name="HH MOI" stackId="h" fill={COR.s2} radius={[4, 4, 0, 0]} maxBarSize={32} stroke="#fff" strokeWidth={2} />
                <ReferenceLine
                  yAxisId="perf" y={META_PERFORMANCE * 100} stroke="#334155" strokeWidth={1.5} strokeDasharray="5 4"
                  label={{ value: `Meta ${pct.format(META_PERFORMANCE)}`, position: 'insideTopRight', fill: '#334155', fontSize: 11 }}
                />
                <Line
                  yAxisId="perf" type="monotone" dataKey="performance" name="Performance (eixo dir.)" stroke="#334155" strokeWidth={2}
                  dot={pontoPerformance} activeDot={{ r: 6 }} connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          </div>
          <TabelaHorasFuncao linhas={orcamento.funcoes} />
        </div>
      </Secao>
    </div>
  );
};
