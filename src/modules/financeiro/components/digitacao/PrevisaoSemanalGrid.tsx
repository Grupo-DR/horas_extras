import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Save, Search, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  aliquotaEfetiva,
  AreaFin,
  etapaAtual,
  etapasDoMes,
  GrupoPrevisao,
  GRUPOS_PREVISAO,
  grupoPorCodigo,
  impostosSobreReceita,
  totalImpostos,
  valorDigitado,
  valorGravado,
} from '../../lib/digitacao';
import { CcDigitacao, compararCcDr, fmtValor, referenciasPrevisao } from '../../lib/digitacaoView';
import { FinConsultaPayload } from '../../lib/gerencialEngine';
import { PrevisaoEnvio, PrevisaoGravada, RazaoFatImp, salvarPrevisao } from '../../services/finDigitacaoService';
import { CelulaValor } from './CelulaValor';

const GRADE = 'previsao';
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const RECEITA = GRUPOS_PREVISAO[0];
const CUSTOS = GRUPOS_PREVISAO.filter(g => g.tipo === 'custo');

interface Props {
  ano: number;
  mes: number;
  payload: FinConsultaPayload;
  ccs: CcDigitacao[];
  gravadas: PrevisaoGravada[];
  razao: RazaoFatImp[];
  onSalvo: () => void;
  onAlteracoesChange: (pendentes: boolean) => void;
}

const chave = (ccDr: string, etapa: number, grupo: string) => `${ccDr}|${etapa}|${grupo}`;
const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Linha calculada (sem edição) da tabela. */
const LinhaCalculada: React.FC<{
  rotulo: string;
  valores: (number | null)[];
  refs: (number | null)[];
  etapaAlvo: number;
  forte?: boolean;
  pct?: boolean;
}> = ({ rotulo, valores, refs, etapaAlvo, forte, pct }) => {
  const fmt = (v: number | null) =>
    v === null || !Number.isFinite(v) ? '–' : pct ? `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%` : fmtValor(v);
  const tom = (v: number | null) => (forte && v !== null && v < 0 ? 'text-rose-600' : '');
  return (
    <tr className={forte ? 'bg-slate-50 font-semibold' : 'text-slate-600'}>
      <td className={`sticky left-0 z-10 border-r border-slate-200 px-4 py-1.5 text-xs ${forte ? 'bg-slate-50 text-slate-900' : 'bg-white italic'}`}>{rotulo}</td>
      {valores.map((v, i) => (
        <td key={i} className={`whitespace-nowrap px-3 py-1.5 text-right text-xs tabular-nums ${i + 1 === etapaAlvo ? 'bg-blue-50/40' : ''} ${tom(v)}`}>{fmt(v)}</td>
      ))}
      {refs.map((v, i) => (
        <td key={`r${i}`} className={`whitespace-nowrap px-3 py-1.5 text-right text-xs tabular-nums text-slate-500 ${i === 0 ? 'border-l border-slate-200' : ''} ${tom(v)}`}>{fmt(v)}</td>
      ))}
    </tr>
  );
};

export const PrevisaoSemanalGrid: React.FC<Props> = ({ ano, mes, payload, ccs, gravadas, razao, onSalvo, onAlteracoesChange }) => {
  const etapas = useMemo(() => etapasDoMes(ano, mes), [ano, mes]);
  const etapaHoje = useMemo(() => etapaAtual(ano, mes, hojeIso()), [ano, mes]);
  const [edicoes, setEdicoes] = useState<Map<string, number | null>>(new Map());
  const [areas, setAreas] = useState<Map<string, AreaFin>>(new Map());
  const [etapaAlvo, setEtapaAlvo] = useState(etapaHoje);
  const [ccSel, setCcSel] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setEdicoes(new Map());
    setAreas(new Map());
  }, [gravadas]);
  useEffect(() => setEtapaAlvo(etapaHoje), [etapaHoje]);

  const base = useMemo(() => {
    const valores = new Map<string, number>();
    const area = new Map<string, AreaFin>();
    const ultima = new Map<string, { em: string; por: string | null }>();
    for (const [etapa, ccDr, , a, grupo, valor, , em, por] of gravadas) {
      const g = grupoPorCodigo(grupo);
      if (!g) continue;
      valores.set(chave(ccDr, etapa, grupo), valorDigitado(g, valor));
      if (a && !area.has(ccDr)) area.set(ccDr, a);
      const u = ultima.get(ccDr);
      if (em && (!u || em > u.em)) ultima.set(ccDr, { em, por });
    }
    return { valores, area, ultima };
  }, [gravadas]);

  const valorDe = (ccDr: string, etapa: number, grupo: string): number | null => {
    const k = chave(ccDr, etapa, grupo);
    return edicoes.has(k) ? edicoes.get(k)! : base.valores.get(k) ?? null;
  };
  const etapaTemValor = (ccDr: string, etapa: number) => GRUPOS_PREVISAO.some(g => valorDe(ccDr, etapa, g.codigo) !== null);

  // CCs: os ativos (inclusive Sede) e os que já têm previsão no mês.
  const lista = useMemo(() => {
    const comDados = new Set(gravadas.map(g => g[1]));
    const itens: CcDigitacao[] = ccs.filter(c => c.ativo || comDados.has(c.ccDr));
    for (const g of gravadas) {
      if (!itens.some(c => c.ccDr === g[1])) {
        itens.push({ ccDr: g[1], nome: null, ccTotvs: g[2], tipo: null, regional: null, ativo: false, areaPadrao: g[3] ?? 'Obras' });
      }
    }
    return itens.sort((a, b) => compararCcDr(a.ccDr, b.ccDr));
  }, [ccs, gravadas]);

  useEffect(() => {
    if (!ccSel || !lista.some(c => c.ccDr === ccSel)) setCcSel(lista[0]?.ccDr ?? null);
  }, [lista, ccSel]);

  const cc = lista.find(c => c.ccDr === ccSel) ?? null;
  const areaDe = (c: CcDigitacao): AreaFin => areas.get(c.ccDr) ?? base.area.get(c.ccDr) ?? c.areaPadrao;

  const pendentes = edicoes.size + areas.size;
  useEffect(() => onAlteracoesChange(pendentes > 0), [pendentes, onAlteracoesChange]);
  const ccsComPendencia = useMemo(() => {
    const s = new Set<string>(areas.keys());
    for (const k of edicoes.keys()) s.add(k.split('|')[0]);
    return s;
  }, [edicoes, areas]);

  const editar = (ccDr: string, etapa: number, grupo: string, valor: number | null) => {
    setEdicoes(prev => {
      const next = new Map(prev);
      const k = chave(ccDr, etapa, grupo);
      if ((base.valores.get(k) ?? null) === valor) next.delete(k);
      else next.set(k, valor);
      return next;
    });
  };

  const editaveis: GrupoPrevisao[] = GRUPOS_PREVISAO;
  const colarBloco = (linha: number, coluna: number, bloco: (number | null)[][]) => {
    if (!cc) return;
    bloco.forEach((valores, i) => {
      const g = editaveis[linha + i];
      if (!g) return;
      valores.forEach((v, j) => {
        const etapa = coluna + j + 1;
        if (etapa <= etapas.length) editar(cc.ccDr, etapa, g.codigo, v);
      });
    });
  };

  const copiarAnterior = () => {
    if (!cc) return;
    let origem = 0;
    for (let e = etapaAlvo - 1; e >= 1; e--) {
      if (etapaTemValor(cc.ccDr, e)) { origem = e; break; }
    }
    if (!origem) {
      toast.info('Não há semana anterior preenchida neste mês para copiar.');
      return;
    }
    if (etapaTemValor(cc.ccDr, etapaAlvo) && !window.confirm(`A semana ${etapaAlvo} já tem valores. Substituir pelos da semana ${origem}?`)) return;
    for (const g of GRUPOS_PREVISAO) editar(cc.ccDr, etapaAlvo, g.codigo, valorDe(cc.ccDr, origem, g.codigo));
    toast.success(`Semana ${origem} copiada para a semana ${etapaAlvo}. Ajuste o que mudou e salve.`);
  };

  const salvar = async () => {
    const porCc = new Map(lista.map(c => [c.ccDr, c]));
    const envio = new Map<string, PrevisaoEnvio>();
    const incluir = (ccDr: string, etapa: number, codigo: string) => {
      const g = grupoPorCodigo(codigo)!;
      const c = porCc.get(ccDr);
      const digitado = valorDe(ccDr, etapa, codigo);
      envio.set(chave(ccDr, etapa, codigo), {
        etapa,
        ccDr,
        ccTotvs: c?.ccTotvs ?? null,
        area: c ? areaDe(c) : 'Obras',
        grupo: codigo,
        valor: digitado === null ? null : valorGravado(g, digitado),
      });
    };
    for (const k of edicoes.keys()) {
      const [ccDr, etapa, grupo] = k.split('|');
      incluir(ccDr, Number(etapa), grupo);
    }
    for (const ccDr of areas.keys()) {
      for (const e of etapas) for (const g of GRUPOS_PREVISAO) if (valorDe(ccDr, e.etapa, g.codigo) !== null) incluir(ccDr, e.etapa, g.codigo);
    }
    if (envio.size === 0) return;
    setSalvando(true);
    try {
      const r = await salvarPrevisao(ano, mes, [...envio.values()]);
      toast.success(`Previsão de ${MESES[mes - 1]}/${ano} salva (${r.salvas} valor(es)${r.apagadas ? `, ${r.apagadas} apagado(s)` : ''}).`);
      onSalvo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar a previsão.');
    } finally {
      setSalvando(false);
    }
  };

  // Alíquota efetiva do mês (razão) para os impostos previstos; sem ela, a padrão da área.
  const aliquota = useMemo(() => {
    if (!cc) return null;
    const r = razao.find(x => x[0] === cc.ccDr && x[1] === mes);
    return r ? aliquotaEfetiva(r[2], r[3]) : null;
  }, [razao, cc, mes]);

  const refs = useMemo(() => (cc ? referenciasPrevisao(payload, cc.ccDr, ano * 100 + mes) : null), [payload, cc, ano, mes]);

  const termo = busca.trim().toLowerCase();
  const botoes = lista.filter(c => !termo || c.ccDr.toLowerCase().includes(termo) || (c.nome ?? '').toLowerCase().includes(termo));

  if (!cc) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
        Nenhum centro de custo ativo na dimensão.
      </section>
    );
  }

  const area = areaDe(cc);
  // Colunas de valores: etapas digitadas; referências: Budget, Forecast, Real (com sinal convertido para leitura).
  const receitaEtapa = etapas.map(e => valorDe(cc.ccDr, e.etapa, RECEITA.codigo));
  const impostosEtapa = receitaEtapa.map(r => (r === null ? null : totalImpostos(impostosSobreReceita(r, area, aliquota))));
  const custosEtapa = etapas.map(e => {
    const vs = CUSTOS.map(g => valorDe(cc.ccDr, e.etapa, g.codigo));
    return vs.every(v => v === null) ? null : vs.reduce<number>((s, v) => s + (v ?? 0), 0);
  });
  const vazia = (i: number) => receitaEtapa[i] === null && custosEtapa[i] === null;
  const rlEtapa = etapas.map((_e, i) => (vazia(i) ? null : (receitaEtapa[i] ?? 0) - (impostosEtapa[i] ?? 0)));
  const resultadoEtapa = etapas.map((_e, i) => (vazia(i) ? null : (rlEtapa[i] ?? 0) - (custosEtapa[i] ?? 0)));
  const margemEtapa = etapas.map((_e, i) => (rlEtapa[i] ? (resultadoEtapa[i] ?? 0) / rlEtapa[i]! : null));

  const cenarios = ['budget', 'forecast', 'real'] as const;
  const refGrupo = (codigo: string) =>
    cenarios.map(cn => {
      const v = refs?.[cn][codigo];
      if (v === undefined) return null;
      return codigo === '00' ? v : -v; // impostos e custos aparecem positivos, como são digitados
    });
  const refReceita = refGrupo('00');
  const refImpostos = refGrupo('01');
  const refCustos = cenarios.map(cn => {
    const vs = CUSTOS.map(g => refs?.[cn][g.codigo]).filter((v): v is number => v !== undefined);
    return vs.length ? -vs.reduce((s, v) => s + v, 0) : null;
  });
  const refVazio = (i: number) => refReceita[i] === null && refCustos[i] === null;
  const refRl = cenarios.map((_c, i) => (refVazio(i) ? null : (refReceita[i] ?? 0) - (refImpostos[i] ?? 0)));
  const refResultado = cenarios.map((_c, i) => (refVazio(i) ? null : (refRl[i] ?? 0) - (refCustos[i] ?? 0)));
  const refMargem = cenarios.map((_c, i) => (refRl[i] ? (refResultado[i] ?? 0) / refRl[i]! : null));

  const ultima = base.ultima.get(cc.ccDr);
  const linhaEditavel = (g: GrupoPrevisao, l: number) => (
    <tr key={g.codigo} className="hover:bg-slate-50/60">
      <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-1 text-xs font-medium text-slate-800">
        {g.tipo === 'custo' ? '(−) ' : ''}{g.nome}
      </td>
      {etapas.map((e, i) => (
        <td key={e.etapa} className={`px-1.5 py-1 ${e.etapa === etapaAlvo ? 'bg-blue-50/40' : ''}`}>
          <CelulaValor
            grade={GRADE}
            linha={l}
            coluna={i}
            valor={valorDe(cc.ccDr, e.etapa, g.codigo)}
            alterado={edicoes.has(chave(cc.ccDr, e.etapa, g.codigo))}
            destaque={e.etapa === etapaAlvo}
            onChange={v => editar(cc.ccDr, e.etapa, g.codigo, v)}
            onColarBloco={colarBloco}
          />
        </td>
      ))}
      {refGrupo(g.codigo).map((v, i) => (
        <td key={i} className={`whitespace-nowrap px-3 py-1 text-right text-xs tabular-nums text-slate-500 ${i === 0 ? 'border-l border-slate-200' : ''}`}>
          {v === null ? '–' : fmtValor(v)}
        </td>
      ))}
    </tr>
  );

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-700">
            Centros de custo
            <span className="font-normal text-slate-400">
              {' '}· <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" /> semana {etapaHoje} preenchida
              {' '}· <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400 align-middle" /> só semanas anteriores
              {' '}· <span className="inline-block h-1.5 w-1.5 rounded-full bg-slate-300 align-middle" /> sem previsão
            </span>
          </p>
          {lista.length > 12 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Buscar CC ou obra"
                className="h-7 w-48 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:bg-white focus:outline-none"
              />
            </div>
          )}
        </div>
        <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {botoes.map(c => {
            const ativo = c.ccDr === cc.ccDr;
            const temHoje = etapaTemValor(c.ccDr, etapaHoje);
            const temAlguma = etapas.some(e => etapaTemValor(c.ccDr, e.etapa));
            const dot = temHoje ? 'bg-emerald-500' : temAlguma ? 'bg-amber-400' : 'bg-slate-300';
            return (
              <button
                key={c.ccDr}
                type="button"
                onClick={() => setCcSel(c.ccDr)}
                title={c.nome ?? undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                  ativo ? 'border-[#0b1d4f] bg-[#0b1d4f] text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
                {c.ccDr}
                {ccsComPendencia.has(c.ccDr) && <span className={`text-[10px] ${ativo ? 'text-amber-200' : 'text-amber-600'}`}>●</span>}
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {cc.ccDr} · {cc.nome ?? 'Centro de custo'} <span className="font-normal text-slate-400">· {MESES[mes - 1]}/{ano}</span>
            </h2>
            <p className="text-xs text-slate-500">
              Cada semana é a projeção do mês inteiro; vale a última semana preenchida. Custos digitados positivos.
              Impostos calculados ({area === 'Rental' ? 'Rental: PIS 0,65% + COFINS 3%' : aliquota !== null
                ? `alíquota do mês no razão: ${(aliquota * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}%`
                : 'sem alíquota do mês no razão: 8,113%'}).
              {ultima && (
                <span className="text-slate-400">
                  {' '}· Última alteração {new Date(ultima.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                  {ultima.por ? ` por ${ultima.por}` : ''}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              Área
              <select
                value={area}
                onChange={e => {
                  const nova = e.target.value as AreaFin;
                  setAreas(prev => {
                    const next = new Map(prev);
                    if ((base.area.get(cc.ccDr) ?? cc.areaPadrao) === nova) next.delete(cc.ccDr);
                    else next.set(cc.ccDr, nova);
                    return next;
                  });
                }}
                className={`h-7 rounded-md border px-1.5 text-xs ${areas.has(cc.ccDr) ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}
              >
                <option value="Obras">Obras</option>
                <option value="Rental">Rental</option>
              </select>
            </label>
            <button
              type="button"
              onClick={copiarAnterior}
              disabled={etapaAlvo === 1}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              title="Copia a última semana preenchida para a semana selecionada"
            >
              <Copy className="h-3.5 w-3.5" /> Copiar semana anterior → semana {etapaAlvo}
            </button>
            {pendentes > 0 && (
              <button
                type="button"
                onClick={() => { setEdicoes(new Map()); setAreas(new Map()); }}
                disabled={salvando}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Undo2 className="h-3.5 w-3.5" /> Descartar
              </button>
            )}
            <button
              type="button"
              onClick={() => void salvar()}
              disabled={pendentes === 0 || salvando}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b1d4f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#132c70] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Salvar{pendentes > 0 ? ` (${ccsComPendencia.size} CC${ccsComPendencia.size > 1 ? 's' : ''})` : ''}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <th className="sticky left-0 z-10 min-w-[300px] border-r border-slate-200 bg-slate-50 px-4 py-2">Grupo contábil</th>
                {etapas.map(e => (
                  <th key={e.etapa} className={`min-w-[120px] px-1.5 py-1 text-center ${e.etapa === etapaAlvo ? 'bg-blue-50' : ''}`}>
                    <button
                      type="button"
                      onClick={() => setEtapaAlvo(e.etapa)}
                      className={`w-full rounded-md px-1 py-1 uppercase ${e.etapa === etapaAlvo ? 'text-[#0b1d4f]' : 'hover:bg-slate-100'}`}
                      title="Selecionar esta semana"
                    >
                      Semana {e.etapa}
                      <span className="block text-[10px] font-medium normal-case text-slate-400">
                        {ddmm(e.ref)}{e.etapa === etapaHoje ? ' · atual' : ''}
                      </span>
                    </button>
                  </th>
                ))}
                <th className="min-w-[110px] border-l border-slate-200 px-3 py-2 text-right">Budget</th>
                <th className="min-w-[110px] px-3 py-2 text-right">Forecast</th>
                <th className="min-w-[110px] px-3 py-2 text-right">Real</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {linhaEditavel(RECEITA, 0)}
              <LinhaCalculada rotulo="(−) 01. IMPOSTOS (calculado)" valores={impostosEtapa} refs={refImpostos} etapaAlvo={etapaAlvo} />
              <LinhaCalculada rotulo="= Receita líquida" valores={rlEtapa} refs={refRl} etapaAlvo={etapaAlvo} forte />
              {CUSTOS.map((g, i) => linhaEditavel(g, i + 1))}
              <LinhaCalculada rotulo="= Custos e despesas" valores={custosEtapa} refs={refCustos} etapaAlvo={etapaAlvo} forte />
              <LinhaCalculada rotulo="= Resultado" valores={resultadoEtapa} refs={refResultado} etapaAlvo={etapaAlvo} forte />
              <LinhaCalculada rotulo="Margem (% da receita líquida)" valores={margemEtapa} refs={refMargem} etapaAlvo={etapaAlvo} pct />
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-400">
          Clique no título da semana para selecioná-la. Enter desce para o próximo grupo; dá para colar um bloco copiado do Excel.
          Budget, Forecast e Real são do mesmo CC no mês (Real pela medição, quando houver).
        </p>
      </section>
    </div>
  );
};
