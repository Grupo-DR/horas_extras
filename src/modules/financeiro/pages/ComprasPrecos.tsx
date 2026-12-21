import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CartesianGrid, Legend, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Download, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { utils, writeFile } from 'xlsx';
import { digitosCc, ComprasPayload } from '../lib/compras';
import {
  HistoricoPreco,
  LIMITE_DISPERSAO,
  lerProduto,
  NOME_CATEGORIA,
  prefixoProduto,
  precosPorFornecedor,
  ProdutoPreco,
  seriePorMes,
} from '../lib/precos';
import { fmtBrlCompact, fmtPct } from '../lib/gerencialEngine';
import { CatalogoPrecos, fetchCatalogoPrecos, fetchHistoricoPreco } from '../services/finComprasService';

type Ordem = 'impacto' | 'alta' | 'queda' | 'valor' | 'compras' | 'recente';

const ORDENS: { id: Ordem; rotulo: string }[] = [
  { id: 'impacto', rotulo: 'Maior impacto anual' },
  { id: 'alta', rotulo: 'Maior alta (%)' },
  { id: 'queda', rotulo: 'Maior queda (%)' },
  { id: 'valor', rotulo: 'Mais comprado (R$)' },
  { id: 'compras', rotulo: 'Mais vezes comprado' },
  { id: 'recente', rotulo: 'Compra mais recente' },
];

const CORES = ['#0b1d4f', '#0ea5e9', '#f59e0b', '#10b981', '#a855f7', '#ef4444', '#64748b'];

export const fmtPreco = (v: number | null | undefined) =>
  v === null || v === undefined ? '–'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2 });
const dataBr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const int = (n: number) => n.toLocaleString('pt-BR');
const mesCurto = (t: number) => {
  const d = new Date(t);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCFullYear()).slice(2)}`;
};

const Variacao: React.FC<{ v: number | null }> = ({ v }) => {
  if (v === null) return <span className="text-slate-400">–</span>;
  const tom = v > 0.05 ? 'bg-rose-50 text-rose-700' : v < -0.05 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600';
  return <span className={`inline-flex min-w-[52px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${tom}`}>{v > 0 ? '+' : ''}{fmtPct(v, 0)}</span>;
};

const Kpi: React.FC<{ titulo: string; valor: React.ReactNode; detalhe?: string }> = ({ titulo, valor, detalhe }) => (
  <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
    <div className="text-[11px] font-medium text-slate-500">{titulo}</div>
    <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">{valor}</div>
    {detalhe && <div className="truncate text-[11px] text-slate-500" title={detalhe}>{detalhe}</div>}
  </div>
);

// ---------------------------------------------------------------- histórico de um produto

const DetalheProduto: React.FC<{ chave: string; ccRotulo: (digitos: string | null) => string; onFechar: () => void }> = ({ chave, ccRotulo, onFechar }) => {
  const [h, setH] = useState<HistoricoPreco | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setH(null);
    setErro(null);
    fetchHistoricoPreco(chave)
      .then(d => { if (vivo) setH(d); })
      .catch(e => { if (vivo) setErro(e instanceof Error ? e.message : 'Falha ao consultar o histórico.'); });
    return () => { vivo = false; };
  }, [chave]);

  const calc = useMemo(() => {
    if (!h) return null;
    const porFornecedor = precosPorFornecedor(h.compras);
    const mensal = seriePorMes(h.compras);
    // Fornecedores com mais compras ganham cor própria; o resto vira "Outros".
    const principais = [...porFornecedor].sort((a, b) => b.compras - a.compras).slice(0, CORES.length - 1).map(f => f.fornecedor);
    const series = new Map<string, { t: number; preco: number; fornecedor: string; qtd: number; pedido: string }[]>();
    for (const c of h.compras) {
      const nome = principais.includes(c[3]) ? h.fornecedores[c[3]].nome : 'Outros';
      series.set(nome, [...(series.get(nome) ?? []), { t: Date.parse(c[2]), preco: c[4], fornecedor: h.fornecedores[c[3]].nome, qtd: c[5], pedido: c[0] }]);
    }
    const ultima = h.compras[h.compras.length - 1];
    const ini12 = new Date(Date.parse(ultima[2]) - 365 * 86_400_000).toISOString().slice(0, 10);
    const janela = h.compras.filter(c => c[2] >= ini12);
    const menor = janela.reduce((m, c) => (c[4] < m[4] ? c : m), janela[0]);
    const maior = janela.reduce((m, c) => (c[4] > m[4] ? c : m), janela[0]);
    return { porFornecedor, mensal, series: [...series.entries()], ultima, menor, maior };
  }, [h]);

  const exportar = () => {
    if (!h) return;
    const wb = utils.book_new();
    utils.book_append_sheet(wb, utils.json_to_sheet(h.compras.map(c => ({
      Data: dataBr(c[2]), Pedido: c[0], Item: c[1], Codigo: h.codigos[c[8]]?.codigo, Descricao: h.codigos[c[8]]?.descricao ?? '',
      Fornecedor: h.fornecedores[c[3]].nome, CC: ccRotulo(c[6]), Quantidade: c[5], Unidade: h.unidade, 'Preço unitário': c[4], Aprovacao: c[7],
    }))), 'Compras');
    writeFile(wb, `precos-${(h.codigos[0]?.codigo ?? 'produto').trim()}.xlsx`);
  };

  return (
    <section className="rounded-2xl border border-blue-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900">{h?.nome ?? 'Carregando...'}</h3>
          {h && (
            <div className="mt-1 flex flex-wrap gap-1">
              {h.codigos.map(c => (
                <span key={c.codigo} title={c.descricao ?? ''} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{c.codigo}</span>
              ))}
              <span className="text-[11px] text-slate-500">· unidade {h.unidade || '—'}</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportar} disabled={!h} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <Download className="h-3.5 w-3.5" /> Excel
          </button>
          <button type="button" onClick={onFechar} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" title="Fechar"><X className="h-4 w-4" /></button>
        </div>
      </div>

      {erro ? (
        <p className="px-4 py-6 text-sm text-rose-700">{erro}</p>
      ) : !h || !calc ? (
        <div className="flex items-center gap-2 px-4 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Buscando as compras do produto...</div>
      ) : (
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            <Kpi titulo="Último preço" valor={fmtPreco(calc.ultima[4])} detalhe={`${dataBr(calc.ultima[2])} · ${h.fornecedores[calc.ultima[3]].nome}`} />
            <Kpi titulo="Compras" valor={int(h.compras.length)} detalhe={`${int(h.fornecedores.length)} fornecedor(es) desde ${dataBr(h.compras[0][2])}`} />
            <Kpi titulo="Menor preço (12 meses)" valor={fmtPreco(calc.menor[4])} detalhe={`${dataBr(calc.menor[2])} · ${h.fornecedores[calc.menor[3]].nome}`} />
            <Kpi titulo="Maior preço (12 meses)" valor={fmtPreco(calc.maior[4])} detalhe={`${dataBr(calc.maior[2])} · ${h.fornecedores[calc.maior[3]].nome}`} />
            <Kpi titulo="Último × menor" valor={<Variacao v={calc.menor[4] > 0 ? calc.ultima[4] / calc.menor[4] - 1 : null} />} detalhe="Quanto o último preço está acima do menor dos 12 meses" />
          </div>

          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" dataKey="t" domain={['dataMin', 'dataMax']} tickFormatter={mesCurto} tick={{ fontSize: 11, fill: '#64748b' }} scale="time" />
                <YAxis type="number" dataKey="preco" tick={{ fontSize: 11, fill: '#64748b' }} width={70} tickFormatter={v => fmtPreco(Number(v)).replace('R$', '').trim()} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  content={({ active, payload }) => {
                    const p = active && payload?.[0]?.payload as { t: number; preco: number; fornecedor?: string; qtd?: number; pedido?: string } | undefined;
                    if (!p) return null;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
                        <div className="font-semibold text-slate-800">{fmtPreco(p.preco)}</div>
                        <div className="text-slate-500">{p.fornecedor ? `${new Date(p.t).toLocaleDateString('pt-BR', { timeZone: 'UTC' })} · ${p.fornecedor}` : `Mediana de ${mesCurto(p.t)}`}</div>
                        {p.pedido && <div className="text-slate-500">Pedido {p.pedido} · {int(p.qtd ?? 0)} {h.unidade}</div>}
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                {calc.series.map(([nome, dados], i) => (
                  <Scatter key={nome} name={nome} data={dados} fill={nome === 'Outros' ? CORES[CORES.length - 1] : CORES[i % (CORES.length - 1)]} fillOpacity={0.75} />
                ))}
                <Scatter
                  name="Mediana do mês"
                  data={calc.mensal.map(m => ({ t: Date.UTC(Math.floor(m.anoMes / 100), (m.anoMes % 100) - 1, 15), preco: m.mediana }))}
                  fill="#111827"
                  line={{ stroke: '#111827', strokeWidth: 1.5 }}
                  shape="diamond"
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Fornecedor</th><th className="px-3 py-2 text-right">Compras</th>
                    <th className="px-3 py-2 text-right">Mediana</th><th className="px-3 py-2 text-right">Menor</th>
                    <th className="px-3 py-2 text-right">Último</th><th className="px-3 py-2 text-right">Última compra</th>
                  </tr>
                </thead>
                <tbody>
                  {calc.porFornecedor.map((f, i) => (
                    <tr key={f.fornecedor} className={`border-t border-slate-100 ${i === 0 && calc.porFornecedor.length > 1 ? 'bg-emerald-50/60' : ''}`}>
                      <td className="max-w-[220px] truncate px-3 py-1.5" title={h.fornecedores[f.fornecedor].nome}>{h.fornecedores[f.fornecedor].nome}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{int(f.compras)}</td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtPreco(f.mediana)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtPreco(f.minimo)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmtPreco(f.ultimoPreco)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{dataBr(f.ultima)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Data</th><th className="px-3 py-2">Pedido</th><th className="px-3 py-2">Fornecedor</th>
                    <th className="px-3 py-2">CC</th><th className="px-3 py-2 text-right">Qtd</th><th className="px-3 py-2 text-right">Preço</th>
                    <th className="px-3 py-2 text-right">× anterior</th>
                  </tr>
                </thead>
                <tbody>
                  {[...h.compras].reverse().map((c, i, arr) => {
                    const anterior = arr[i + 1];
                    return (
                      <tr key={`${c[0]}-${c[1]}`} className="border-t border-slate-100">
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{dataBr(c[2])}</td>
                        <td className="px-3 py-1.5 font-mono" title={h.codigos[c[8]]?.descricao ?? ''}>
                          {c[0]}{h.codigos.length > 1 && <span className="ml-1 text-slate-400">{h.codigos[c[8]]?.codigo}</span>}
                        </td>
                        <td className="max-w-[160px] truncate px-3 py-1.5" title={h.fornecedores[c[3]].nome}>{h.fornecedores[c[3]].nome}</td>
                        <td className="px-3 py-1.5" title={ccRotulo(c[6])}>{c[6] ?? '—'}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{c[5].toLocaleString('pt-BR', { maximumFractionDigits: 2 })}</td>
                        <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                          {fmtPreco(c[4])}
                          {c[7] !== 'Liberado' && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">{c[7]}</span>}
                        </td>
                        <td className="px-3 py-1.5 text-right"><Variacao v={anterior && anterior[4] > 0 ? c[4] / anterior[4] - 1 : null} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------- catálogo

export const ComprasPrecos: React.FC<{ payload: ComprasPayload }> = ({ payload }) => {
  const [dados, setDados] = useState<CatalogoPrecos | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('SEM_SV');
  const [minCompras, setMinCompras] = useState(2);
  const [ordem, setOrdem] = useState<Ordem>('impacto');
  const [inconsistentes, setInconsistentes] = useState(false);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const topoRef = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async (forcar: boolean) => {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await fetchCatalogoPrecos(forcar));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível consultar os preços.');
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => { void carregar(false); }, [carregar]);

  const ccRotulo = useMemo(() => {
    const m = new Map(payload.ccs.map(c => [digitosCc(c.ccTotvs), `${c.ccDr} · ${c.nome}`]));
    return (d: string | null) => (d ? m.get(d) ?? d : 'Sem CC');
  }, [payload]);

  const produtos = useMemo(() => (dados?.catalogo ?? []).map(lerProduto), [dados]);
  const categorias = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of produtos) { const k = prefixoProduto(p.codigos[0]); m.set(k, (m.get(k) ?? 0) + p.valor); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [produtos]);

  const lista = useMemo(() => {
    const q = busca.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const ok = (p: ProdutoPreco) => {
      const cat = prefixoProduto(p.codigos[0]);
      if (categoria === 'SEM_SV' ? cat === 'SV' : categoria !== '' && cat !== categoria) return false;
      if (p.compras < minCompras) return false;
      if (!inconsistentes && p.inconsistente) return false;
      if (q && !p.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().includes(q) && !p.codigos.some(c => c.includes(q))) return false;
      return true;
    };
    const val = (p: ProdutoPreco): number => {
      switch (ordem) {
        case 'impacto': return p.impactoAnual ?? -Infinity;
        case 'alta': return p.variacao ?? -Infinity;
        case 'queda': return p.variacao === null ? -Infinity : -p.variacao;
        case 'valor': return p.valor;
        case 'compras': return p.compras;
        default: return Date.parse(p.ultima);
      }
    };
    return produtos.filter(ok).sort((a, b) => val(b) - val(a));
  }, [produtos, busca, categoria, minCompras, inconsistentes, ordem]);

  const altas = lista.filter(p => (p.variacao ?? 0) > 0.05).length;
  const quedas = lista.filter(p => (p.variacao ?? 0) < -0.05).length;
  const impactoTotal = lista.reduce((s, p) => s + Math.max(0, p.impactoAnual ?? 0), 0);

  const abrir = (chave: string) => {
    setSelecionado(chave);
    requestAnimationFrame(() => topoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (carregando && !dados) {
    return <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><Loader2 className="h-5 w-5 animate-spin text-[#0b1d4f]" /> Montando o histórico de preços de todos os produtos...</div>;
  }
  if (erro || !dados) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-white p-5">
        <AlertTriangle className="mt-0.5 h-5 w-5 text-rose-600" />
        <div>
          <p className="text-sm text-slate-700">{erro}</p>
          <button type="button" onClick={() => void carregar(true)} className="mt-3 rounded-lg bg-[#0b1d4f] px-3 py-1.5 text-xs font-semibold text-white">Tentar novamente</button>
        </div>
      </div>
    );
  }

  const semDescricao = produtos.filter(p => /^[A-Z]+\d+$/.test(p.nome.trim())).length;

  return (
    <div className="space-y-5" ref={topoRef}>
      {selecionado && <DetalheProduto chave={selecionado} ccRotulo={ccRotulo} onFechar={() => setSelecionado(null)} />}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi titulo="Produtos na lista" valor={int(lista.length)} detalhe={`de ${int(produtos.length)} produtos comprados`} />
        <Kpi titulo="Subiram mais de 5%" valor={int(altas)} detalhe="Último preço × mediana dos 12 meses anteriores" />
        <Kpi titulo="Caíram mais de 5%" valor={int(quedas)} />
        <Kpi titulo="Impacto anual das altas" valor={fmtBrlCompact(impactoTotal)} detalhe="Se os preços novos se mantiverem no volume de 12 meses" />
      </div>

      {semDescricao > produtos.length / 3 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          {int(semDescricao)} produtos aparecem só pelo código, porque a lista de pedidos veio sem descrição e o item ainda não tem nota no razão.
          Reexporte a lista no Protheus escolhendo a descrição do produto em "Qual Descr. Produto?" e carregue de novo: os nomes aparecem e os tamanhos
          de um mesmo produto (ex.: botina Nº35 a Nº44) passam a ser somados.
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Preços por produto</h3>
            <p className="text-xs text-slate-500">
              Variação = último preço ÷ mediana dos 12 meses anteriores. Códigos com a mesma descrição sem o tamanho são somados. Clique para ver o histórico.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Produto ou código..." className="w-52 rounded-lg border border-slate-200 py-1.5 pl-7 pr-2 text-xs focus:border-blue-400 focus:outline-none" />
            </label>
            <select value={categoria} onChange={e => setCategoria(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
              <option value="SEM_SV">Tudo menos serviços</option>
              <option value="">Todas as categorias</option>
              {categorias.map(c => <option key={c} value={c}>{NOME_CATEGORIA[c] ? `${NOME_CATEGORIA[c]} (${c})` : c}</option>)}
            </select>
            <select value={minCompras} onChange={e => setMinCompras(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
              {[1, 2, 3, 5, 10].map(n => <option key={n} value={n}>{n === 1 ? 'Qualquer nº de compras' : `${n}+ compras`}</option>)}
            </select>
            <select value={ordem} onChange={e => setOrdem(e.target.value as Ordem)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
              {ORDENS.map(o => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600" title={`Maior preço mais de ${LIMITE_DISPERSAO}× o menor em 12 meses: em geral unidade ou quantidade digitada de formas diferentes.`}>
              <input type="checkbox" checked={inconsistentes} onChange={e => setInconsistentes(e.target.checked)} /> Mostrar preços inconsistentes
            </label>
            <button type="button" onClick={() => void carregar(true)} disabled={carregando} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw className={`h-3.5 w-3.5 ${carregando ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
        {lista.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">Nenhum produto com esses filtros.</p>
        ) : (
          <div className="max-h-[620px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2">Un</th>
                  <th className="px-3 py-2 text-right">Compras</th>
                  <th className="px-3 py-2 text-right">Forn.</th>
                  <th className="px-3 py-2 text-right">Última compra</th>
                  <th className="px-3 py-2 text-right">Último preço</th>
                  <th className="px-3 py-2 text-right">Mediana 12m ant.</th>
                  <th className="px-3 py-2 text-right">Variação</th>
                  <th className="px-3 py-2 text-right">Impacto anual</th>
                  <th className="px-3 py-2 text-right">Menor – maior (12m)</th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, 400).map(p => (
                  <tr key={p.chave} onClick={() => abrir(p.chave)} className={`cursor-pointer border-t border-slate-100 hover:bg-blue-50/60 ${selecionado === p.chave ? 'bg-blue-50' : ''}`}>
                    <td className="max-w-[340px] truncate px-3 py-1.5" title={`${p.nome}\n${p.codigos.join(', ')}`}>
                      {p.nome}
                      {p.codigos.length > 1 ? <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{p.codigos.length} códigos</span>
                        : p.nome !== p.codigos[0] && <span className="ml-1.5 font-mono text-[10px] text-slate-400">{p.codigos[0]}</span>}
                      {p.inconsistente && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">unidades divergentes</span>}
                    </td>
                    <td className="px-3 py-1.5 text-slate-500">{p.unidade}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{int(p.compras)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{int(p.fornecedores)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{dataBr(p.ultima)}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtPreco(p.ultimoPreco)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{fmtPreco(p.referencia)}</td>
                    <td className="px-3 py-1.5 text-right"><Variacao v={p.variacao} /></td>
                    <td className={`px-3 py-1.5 text-right tabular-nums ${(p.impactoAnual ?? 0) > 0 ? 'text-rose-700' : (p.impactoAnual ?? 0) < 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {p.impactoAnual === null ? '–' : fmtBrlCompact(p.impactoAnual)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-500">{fmtPreco(p.minimo12m)} – {fmtPreco(p.maximo12m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lista.length > 400 && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Mostrando 400 de {int(lista.length)}. Use a busca ou os filtros.</p>}
          </div>
        )}
      </section>
    </div>
  );
};
