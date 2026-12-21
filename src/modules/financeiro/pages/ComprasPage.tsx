import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Download, Loader2, RefreshCw, Search } from 'lucide-react';
import { utils, writeFile } from 'xlsx';
import { toast } from 'sonner';
import {
  aceitaCc,
  aceitaFornecedor,
  agrupar,
  anosDoVolume,
  ComprasPayload,
  comprometidoPorCc,
  concentracao,
  diasAtraso,
  DIAS_REGULARIZACAO,
  FaixaAtraso,
  FAIXAS,
  faixaDoAtraso,
  FiltroPartes,
  ItemAberto,
  lerAberto,
  lerVolume,
  LinhaVolume,
  resumirComprometido,
} from '../lib/compras';
import { fmtBrl, fmtBrlCompact, fmtPct } from '../lib/gerencialEngine';
import { fetchCompras } from '../services/finComprasService';
import { ComprasPrecos } from './ComprasPrecos';

type Secao = 'COMPROMETIDO' | 'VOLUME' | 'CONTROLE' | 'PRECOS';

const SECOES: { id: Secao; label: string; dica: string }[] = [
  { id: 'COMPROMETIDO', label: 'Comprometido', dica: 'Saldo dos pedidos ainda não entregues' },
  { id: 'VOLUME', label: 'Volume de compras', dica: 'Pedidos emitidos por mês, fornecedor, categoria e obra' },
  { id: 'CONTROLE', label: 'Controle', dica: 'Regularizações, saldos parados, bloqueios e itens sem CC' },
  { id: 'PRECOS', label: 'Preços', dica: 'Quanto se pagou por um mesmo produto ao longo do tempo e por fornecedor' },
];

const COR_FAIXA: Record<FaixaAtraso, string> = {
  a_vencer: 'bg-emerald-500',
  ate_30: 'bg-amber-400',
  de_31_a_90: 'bg-orange-500',
  mais_90: 'bg-rose-600',
  sem_data: 'bg-slate-400',
};

const TOM_APROVACAO: Record<string, string> = {
  Liberado: 'bg-emerald-50 text-emerald-700',
  Bloqueado: 'bg-amber-50 text-amber-800',
  Reprovado: 'bg-rose-50 text-rose-700',
};

const hojeLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dataBr = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const int = (n: number) => n.toLocaleString('pt-BR');
const mesCurto = (anoMes: number) => `${String(anoMes % 100).padStart(2, '0')}/${String(Math.floor(anoMes / 100)).slice(2)}`;

// ---------------------------------------------------------------- peças visuais

const Kpi: React.FC<{ titulo: string; valor: string; detalhe?: string; tom?: 'normal' | 'alerta' | 'risco' }> = ({ titulo, valor, detalhe, tom = 'normal' }) => (
  <div className={`rounded-2xl border bg-white p-4 shadow-sm ${tom === 'risco' ? 'border-rose-200' : tom === 'alerta' ? 'border-amber-200' : 'border-slate-200'}`}>
    <div className="text-xs font-medium text-slate-500">{titulo}</div>
    <div className={`mt-1 text-xl font-bold tabular-nums ${tom === 'risco' ? 'text-rose-700' : tom === 'alerta' ? 'text-amber-800' : 'text-slate-900'}`}>{valor}</div>
    {detalhe && <div className="mt-0.5 text-xs text-slate-500">{detalhe}</div>}
  </div>
);

const Painel: React.FC<{ titulo: string; subtitulo?: string; acoes?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ titulo, subtitulo, acoes, className = '', children }) => (
  <section className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${className}`}>
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900">{titulo}</h3>
        {subtitulo && <p className="text-xs text-slate-500">{subtitulo}</p>}
      </div>
      {acoes}
    </div>
    {children}
  </section>
);

interface Coluna<T> {
  titulo: string;
  valor: (t: T) => React.ReactNode;
  direita?: boolean;
  classe?: string;
  title?: (t: T) => string;
}

function Tabela<T>({ colunas, linhas, vazio = 'Nada a mostrar com os filtros atuais.', onLinha, altura = 'max-h-96', ativa }: {
  colunas: Coluna<T>[];
  linhas: T[];
  vazio?: string;
  onLinha?: (t: T) => void;
  altura?: string;
  ativa?: (t: T) => boolean;
}) {
  if (linhas.length === 0) return <p className="px-4 py-8 text-center text-sm text-slate-500">{vazio}</p>;
  return (
    <div className={`${altura} overflow-auto`}>
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
          <tr>{colunas.map(c => <th key={c.titulo} className={`whitespace-nowrap px-3 py-2 font-semibold ${c.direita ? 'text-right' : ''}`}>{c.titulo}</th>)}</tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr
              key={i}
              onClick={onLinha ? () => onLinha(l) : undefined}
              className={`border-t border-slate-100 ${onLinha ? 'cursor-pointer hover:bg-blue-50/60' : ''} ${ativa?.(l) ? 'bg-blue-50' : ''}`}
            >
              {colunas.map(c => (
                <td key={c.titulo} title={c.title?.(l)} className={`px-3 py-1.5 ${c.direita ? 'whitespace-nowrap text-right tabular-nums' : ''} ${c.classe ?? ''}`}>{c.valor(l)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SeloParte: React.FC = () => (
  <span className="ml-1.5 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700" title="Empresa do grupo (parte relacionada)">grupo</span>
);

const Aprovacao: React.FC<{ v: string }> = ({ v }) => (
  <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TOM_APROVACAO[v] ?? 'bg-slate-100 text-slate-700'}`}>{v}</span>
);

/** Barra empilhada das faixas de atraso. */
const BarraFaixas: React.FC<{ porFaixa: Record<FaixaAtraso, number> }> = ({ porFaixa }) => {
  const total = Object.values(porFaixa).reduce((s, v) => s + v, 0);
  if (total <= 0) return null;
  const faixas = FAIXAS.filter(f => porFaixa[f.id] > 0.005);
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
        {faixas.map(f => <div key={f.id} className={COR_FAIXA[f.id]} style={{ width: `${(100 * porFaixa[f.id]) / total}%` }} title={`${f.rotulo}: ${fmtBrl(porFaixa[f.id])}`} />)}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
        {faixas.map(f => (
          <span key={f.id} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${COR_FAIXA[f.id]}`} />
            {f.rotulo}: <strong className="tabular-nums text-slate-800">{fmtBrlCompact(porFaixa[f.id])}</strong>
            <span className="text-slate-400">({fmtPct(porFaixa[f.id] / total, 0)})</span>
          </span>
        ))}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- contexto de rótulos

interface Rotulos {
  cc: (i: number) => string;
  ccCurto: (i: number) => string;
  conta: (i: number) => string;
  fornecedor: (i: number) => React.ReactNode;
  fornecedorTexto: (i: number) => string;
}

export const criarRotulos = (p: ComprasPayload): Rotulos => ({
  cc: i => (i < 0 ? 'Sem CC' : `${p.ccs[i].ccDr} · ${p.ccs[i].nome}`),
  ccCurto: i => (i < 0 ? 'Sem CC' : p.ccs[i].ccDr),
  conta: i => (i < 0 ? 'Sem conta' : p.contas[i].descricao),
  fornecedorTexto: i => p.fornecedores[i]?.nome ?? '—',
  fornecedor: i => (
    <>
      {p.fornecedores[i]?.nome ?? '—'}
      {p.fornecedores[i]?.parteRelacionada && <SeloParte />}
    </>
  ),
});

// ---------------------------------------------------------------- Comprometido

export const Comprometido: React.FC<{
  payload: ComprasPayload;
  itens: ItemAberto[];
  hoje: string;
  rot: Rotulos;
  ccSelecionado: number | null;
  onCc: (cc: number | null) => void;
}> = ({ payload, itens, hoje, rot, ccSelecionado, onCc }) => {
  const [busca, setBusca] = useState('');
  const [faixa, setFaixa] = useState<FaixaAtraso | ''>('');
  const [aprovacao, setAprovacao] = useState('');

  const resumo = useMemo(() => resumirComprometido(itens, hoje), [itens, hoje]);
  const porCc = useMemo(() => comprometidoPorCc(itens, hoje), [itens, hoje]);
  const porFornecedor = useMemo(() => agrupar(itens, i => i.fornecedor, i => i.saldo).slice(0, 30), [itens]);
  const partes = useMemo(() => itens.filter(i => payload.fornecedores[i.fornecedor]?.parteRelacionada).reduce((s, i) => s + i.saldo, 0), [itens, payload]);
  const travado = (resumo.porAprovacao.Bloqueado ?? 0) + (resumo.porAprovacao.Reprovado ?? 0);

  const detalhe = useMemo(() => {
    const q = busca.trim().toUpperCase();
    return itens
      .filter(i => (!faixa || faixaDoAtraso(diasAtraso(i.entrega, hoje)) === faixa) && (!aprovacao || i.aprovacao === aprovacao))
      .filter(i => !q || i.pedido.includes(q) || i.produto.toUpperCase().includes(q) || (i.descricao ?? '').toUpperCase().includes(q)
        || rot.fornecedorTexto(i.fornecedor).toUpperCase().includes(q))
      .sort((a, b) => b.saldo - a.saldo);
  }, [itens, busca, faixa, aprovacao, hoje, rot]);

  const exportar = () => {
    const linhas = detalhe.map(i => ({
      Pedido: i.pedido, Item: i.item, Emissao: dataBr(i.emissao), Entrega: dataBr(i.entrega),
      'Dias de atraso': diasAtraso(i.entrega, hoje), Fornecedor: rot.fornecedorTexto(i.fornecedor),
      Produto: i.produto, Descricao: i.descricao ?? '', Unidade: i.unidade, 'Qtd aberta': i.qtdAberta,
      'Preço unitário': i.precoUnitario, Saldo: i.saldo, Aprovacao: i.aprovacao, 'CC': rot.cc(i.cc),
      Conta: rot.conta(i.conta), 'Origem da conta': ['', 'Razão', 'Histórico do produto'][i.origemConta],
    }));
    const wb = utils.book_new();
    utils.book_append_sheet(wb, utils.json_to_sheet(linhas), 'Em aberto');
    writeFile(wb, `pedidos-em-aberto-${hoje}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi titulo="Saldo em aberto" valor={fmtBrlCompact(resumo.saldo)} detalhe={`${int(resumo.pedidos)} pedidos · ${int(resumo.itens)} itens`} />
        <Kpi titulo="Atraso acima de 90 dias" valor={fmtBrlCompact(resumo.porFaixa.mais_90)} detalhe={`${fmtPct(resumo.saldo ? resumo.porFaixa.mais_90 / resumo.saldo : null, 0)} do saldo — candidato a eliminar resíduo`} tom={resumo.porFaixa.mais_90 > 0 ? 'risco' : 'normal'} />
        <Kpi titulo="Bloqueado ou reprovado" valor={fmtBrlCompact(travado)} detalhe={`Bloqueado ${fmtBrlCompact(resumo.porAprovacao.Bloqueado ?? 0)} · Reprovado ${fmtBrlCompact(resumo.porAprovacao.Reprovado ?? 0)}`} tom={travado > 0 ? 'alerta' : 'normal'} />
        <Kpi titulo="Empresas do grupo" valor={fmtBrlCompact(partes)} detalhe={`${fmtPct(resumo.saldo ? partes / resumo.saldo : null, 0)} do saldo (DR Rental, RD Participação)`} />
      </div>

      <Painel titulo="Saldo por prazo de entrega" subtitulo={`Atraso contado da data de entrega prevista até hoje (${dataBr(hoje)}).`}>
        <div className="px-4 py-4"><BarraFaixas porFaixa={resumo.porFaixa} /></div>
      </Painel>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Painel titulo="Por centro de custo" subtitulo="Clique numa linha para filtrar a aba pelo CC.">
          <Tabela
            linhas={porCc}
            onLinha={l => onCc(ccSelecionado === l.cc ? null : l.cc)}
            ativa={l => l.cc === ccSelecionado}
            colunas={[
              { titulo: 'Centro de custo', valor: l => rot.cc(l.cc), classe: 'max-w-[260px] truncate', title: l => rot.cc(l.cc) },
              { titulo: 'Saldo', valor: l => fmtBrlCompact(l.saldo), direita: true, title: l => fmtBrl(l.saldo) },
              { titulo: '> 90 dias', valor: l => (l.porFaixa.mais_90 > 0.005 ? fmtBrlCompact(l.porFaixa.mais_90) : '—'), direita: true, classe: 'text-rose-700' },
              { titulo: 'Pedidos', valor: l => int(l.pedidos), direita: true },
            ]}
          />
        </Painel>
        <Painel titulo="Por fornecedor" subtitulo="Os 30 maiores saldos.">
          <Tabela
            linhas={porFornecedor}
            colunas={[
              { titulo: 'Fornecedor', valor: g => rot.fornecedor(g.chave), classe: 'max-w-[300px] truncate', title: g => rot.fornecedorTexto(g.chave) },
              { titulo: 'Saldo', valor: g => fmtBrlCompact(g.valor), direita: true, title: g => fmtBrl(g.valor) },
              { titulo: '% do saldo', valor: g => fmtPct(resumo.saldo ? g.valor / resumo.saldo : null, 1), direita: true },
              { titulo: 'Itens', valor: g => int(g.qtd), direita: true },
            ]}
          />
        </Painel>
      </div>

      <Painel
        titulo="Itens em aberto"
        subtitulo={`${int(detalhe.length)} itens · ${fmtBrl(detalhe.reduce((s, i) => s + i.saldo, 0))}. Conta com ≈ = prevista pelo histórico do produto (item ainda sem nota).`}
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pedido, fornecedor, produto..." className="w-56 rounded-lg border border-slate-200 py-1.5 pl-7 pr-2 text-xs focus:border-blue-400 focus:outline-none" />
            </label>
            <select value={faixa} onChange={e => setFaixa(e.target.value as FaixaAtraso | '')} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
              <option value="">Todos os prazos</option>
              {FAIXAS.map(f => <option key={f.id} value={f.id}>{f.rotulo}</option>)}
            </select>
            <select value={aprovacao} onChange={e => setAprovacao(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
              <option value="">Toda aprovação</option>
              {['Liberado', 'Bloqueado', 'Reprovado'].map(a => <option key={a}>{a}</option>)}
            </select>
            <button type="button" onClick={exportar} disabled={detalhe.length === 0} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
          </div>
        }
      >
        <Tabela
          altura="max-h-[560px]"
          linhas={detalhe.slice(0, 400)}
          colunas={[
            { titulo: 'Pedido', valor: i => <span className="font-mono">{i.pedido}/{i.item.replace(/^0+/, '')}</span> },
            { titulo: 'Emissão', valor: i => dataBr(i.emissao), direita: true },
            {
              titulo: 'Entrega', direita: true,
              valor: i => {
                const d = diasAtraso(i.entrega, hoje);
                return <span className={d !== null && d > 90 ? 'font-semibold text-rose-700' : d !== null && d > 0 ? 'text-amber-700' : ''}>{dataBr(i.entrega)}{d !== null && d > 0 ? ` (+${d}d)` : ''}</span>;
              },
            },
            { titulo: 'Fornecedor', valor: i => rot.fornecedor(i.fornecedor), classe: 'max-w-[220px] truncate', title: i => rot.fornecedorTexto(i.fornecedor) },
            { titulo: 'Produto', valor: i => <><span className="font-mono text-slate-500">{i.produto}</span> {i.descricao ?? ''}</>, classe: 'max-w-[300px] truncate', title: i => `${i.produto} ${i.descricao ?? ''}` },
            { titulo: 'CC', valor: i => rot.ccCurto(i.cc), title: i => rot.cc(i.cc) + (i.origemCc === 2 ? ' (CC do razão)' : '') },
            { titulo: 'Conta', valor: i => `${i.origemConta === 2 ? '≈ ' : ''}${rot.conta(i.conta)}`, classe: 'max-w-[180px] truncate', title: i => rot.conta(i.conta) },
            { titulo: 'Qtd aberta', valor: i => `${i.qtdAberta.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ${i.unidade}`, direita: true },
            { titulo: 'Saldo', valor: i => fmtBrl(i.saldo), direita: true, classe: 'font-semibold text-slate-900' },
            { titulo: 'Aprovação', valor: i => <Aprovacao v={i.aprovacao} /> },
          ]}
        />
        {detalhe.length > 400 && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">Mostrando os 400 maiores saldos de {int(detalhe.length)}. Use a busca ou exporte para o Excel.</p>}
      </Painel>
    </div>
  );
};

// ---------------------------------------------------------------- Volume

export const Volume: React.FC<{ payload: ComprasPayload; linhas: LinhaVolume[]; rot: Rotulos }> = ({ payload, linhas, rot }) => {
  const total = linhas.reduce((s, l) => s + l.valor, 0);
  const itens = linhas.reduce((s, l) => s + l.itens, 0);
  const porFornecedor = useMemo(() => agrupar(linhas, l => l.fornecedor, l => l.valor), [linhas]);
  const porConta = useMemo(() => agrupar(linhas, l => l.conta, l => l.valor), [linhas]);
  const porCc = useMemo(() => agrupar(linhas, l => l.cc, l => l.valor), [linhas]);
  const ehParte = useCallback((f: number) => payload.fornecedores[f]?.parteRelacionada === true, [payload]);
  const partes = linhas.reduce((s, l) => s + (ehParte(l.fornecedor) ? l.valor : 0), 0);
  const regularizacao = linhas.reduce((s, l) => s + l.valorRegularizacao, 0);

  const porMes = useMemo(() => {
    const m = new Map<number, { name: string; Terceiros: number; 'Empresas do grupo': number }>();
    for (const l of linhas) {
      const g = m.get(l.anoMes) ?? { name: mesCurto(l.anoMes), Terceiros: 0, 'Empresas do grupo': 0 };
      if (ehParte(l.fornecedor)) g['Empresas do grupo'] += l.valor;
      else g.Terceiros += l.valor;
      m.set(l.anoMes, g);
    }
    return [...m.entries()].sort(([a], [b]) => a - b).map(([, g]) => g);
  }, [linhas, ehParte]);

  let acumulado = 0;
  const fornecedoresComAcumulado = porFornecedor.slice(0, 40).map(g => {
    acumulado += g.valor;
    return { ...g, acumulado };
  });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi titulo="Valor pedido" valor={fmtBrlCompact(total)} detalhe={`${int(itens)} itens de pedido`} />
        <Kpi titulo="Fornecedores" valor={int(porFornecedor.filter(g => g.valor > 0).length)} detalhe={`10 maiores = ${fmtPct(concentracao(porFornecedor, 10), 0)} do valor`} />
        <Kpi titulo="Empresas do grupo" valor={fmtBrlCompact(partes)} detalhe={`${fmtPct(total ? partes / total : null, 0)} do valor pedido`} />
        <Kpi titulo="Pedidos de regularização" valor={fmtBrlCompact(regularizacao)} detalhe={`${fmtPct(total ? regularizacao / total : null, 1)} do valor — entrega ${DIAS_REGULARIZACAO}+ dias antes da emissão`} tom={total && regularizacao / total > 0.05 ? 'alerta' : 'normal'} />
      </div>

      <Painel titulo="Valor pedido por mês de emissão" subtitulo="Terceiros e empresas do grupo empilhados.">
        <div className="h-[300px] w-full px-2 py-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={porMes} margin={{ top: 8, right: 8, left: 4, bottom: 4 }} barCategoryGap="20%">
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={62} tickFormatter={v => fmtBrlCompact(Number(v)).replace('R$ ', '')} />
              <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '12px' }} formatter={(v: unknown) => fmtBrl(Number(v))} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
              <Bar dataKey="Terceiros" stackId="v" fill="#0b1d4f" maxBarSize={28} />
              <Bar dataKey="Empresas do grupo" stackId="v" fill="#a78bfa" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Painel>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Painel titulo="Por categoria (conta contábil)" subtitulo="Conta do lançamento da nota; itens sem nota usam a conta mais comum do produto.">
          <Tabela
            linhas={porConta}
            colunas={[
              { titulo: 'Conta', valor: g => rot.conta(g.chave), classe: 'max-w-[280px] truncate', title: g => (g.chave >= 0 ? `${payload.contas[g.chave].conta} · ${rot.conta(g.chave)}` : 'Sem conta: produto nunca lançado no razão carregado') },
              { titulo: 'Valor', valor: g => fmtBrlCompact(g.valor), direita: true, title: g => fmtBrl(g.valor) },
              { titulo: '%', valor: g => fmtPct(total ? g.valor / total : null, 1), direita: true },
              { titulo: 'Itens', valor: g => int(g.qtd), direita: true },
            ]}
          />
        </Painel>
        <Painel titulo="Por centro de custo">
          <Tabela
            linhas={porCc}
            colunas={[
              { titulo: 'Centro de custo', valor: g => rot.cc(g.chave), classe: 'max-w-[280px] truncate', title: g => rot.cc(g.chave) },
              { titulo: 'Valor', valor: g => fmtBrlCompact(g.valor), direita: true, title: g => fmtBrl(g.valor) },
              { titulo: '%', valor: g => fmtPct(total ? g.valor / total : null, 1), direita: true },
              { titulo: 'Itens', valor: g => int(g.qtd), direita: true },
            ]}
          />
        </Painel>
      </div>

      <Painel titulo="Fornecedores" subtitulo="Os 40 maiores, com participação acumulada (concentração).">
        <Tabela
          linhas={fornecedoresComAcumulado}
          colunas={[
            { titulo: '#', valor: g => fornecedoresComAcumulado.indexOf(g) + 1, direita: true, classe: 'text-slate-400' },
            { titulo: 'Fornecedor', valor: g => rot.fornecedor(g.chave), classe: 'max-w-[360px] truncate', title: g => `${payload.fornecedores[g.chave]?.codigo} · ${rot.fornecedorTexto(g.chave)}` },
            { titulo: 'Valor', valor: g => fmtBrlCompact(g.valor), direita: true, title: g => fmtBrl(g.valor) },
            { titulo: '%', valor: g => fmtPct(total ? g.valor / total : null, 1), direita: true },
            { titulo: '% acumulado', valor: g => fmtPct(total ? g.acumulado / total : null, 0), direita: true, classe: 'text-slate-500' },
            { titulo: 'Itens', valor: g => int(g.qtd), direita: true },
          ]}
        />
      </Painel>
    </div>
  );
};

// ---------------------------------------------------------------- Controle

export const Controle: React.FC<{
  payload: ComprasPayload;
  abertos: ItemAberto[];
  volume: LinhaVolume[];
  aceita: (cc: number, fornecedor: number, emissao: string) => boolean;
  hoje: string;
  rot: Rotulos;
}> = ({ payload, abertos, volume, aceita, hoje, rot }) => {
  const regularizacoes = useMemo(() => payload.regularizacao.filter(r => aceita(r[4], r[3], r[1])), [payload, aceita]);
  const totalReg = regularizacoes.reduce((s, r) => s + r[5], 0);
  const totalVolume = volume.reduce((s, l) => s + l.valor, 0);
  const regPorFornecedor = useMemo(() => agrupar(regularizacoes, r => r[3], r => r[5]).slice(0, 20), [regularizacoes]);
  const parados = useMemo(() => abertos.filter(i => (diasAtraso(i.entrega, hoje) ?? 0) > 90).sort((a, b) => b.saldo - a.saldo), [abertos, hoje]);
  const travados = useMemo(() => abertos.filter(i => i.aprovacao !== 'Liberado').sort((a, b) => b.saldo - a.saldo), [abertos]);
  const semCc = useMemo(() => agrupar(abertos.filter(i => i.cc < 0), i => i.fornecedor, i => i.saldo), [abertos]);
  const soma = (l: ItemAberto[]) => l.reduce((s, i) => s + i.saldo, 0);

  const colunasItem: Coluna<ItemAberto>[] = [
    { titulo: 'Pedido', valor: i => <span className="font-mono">{i.pedido}/{i.item.replace(/^0+/, '')}</span> },
    { titulo: 'Entrega', valor: i => `${dataBr(i.entrega)} (+${diasAtraso(i.entrega, hoje) ?? 0}d)`, direita: true },
    { titulo: 'Fornecedor', valor: i => rot.fornecedor(i.fornecedor), classe: 'max-w-[220px] truncate', title: i => rot.fornecedorTexto(i.fornecedor) },
    { titulo: 'Produto', valor: i => i.descricao ?? i.produto, classe: 'max-w-[220px] truncate', title: i => `${i.produto} ${i.descricao ?? ''}` },
    { titulo: 'CC', valor: i => rot.ccCurto(i.cc), title: i => rot.cc(i.cc) },
    { titulo: 'Saldo', valor: i => fmtBrl(i.saldo), direita: true, classe: 'font-semibold' },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi titulo="Regularizações" valor={fmtBrlCompact(totalReg)} detalhe={`${int(regularizacoes.length)} pedidos · ${fmtPct(totalVolume ? totalReg / totalVolume : null, 1)} do valor pedido`} tom={totalReg > 0 ? 'alerta' : 'normal'} />
        <Kpi titulo="Saldo parado há mais de 90 dias" valor={fmtBrlCompact(soma(parados))} detalhe={`${int(parados.length)} itens — eliminar resíduo ou cobrar entrega`} tom={parados.length ? 'risco' : 'normal'} />
        <Kpi titulo="Bloqueados ou reprovados" valor={fmtBrlCompact(soma(travados))} detalhe={`${int(travados.length)} itens aguardando aprovação ou reprovados`} tom={travados.length ? 'alerta' : 'normal'} />
        <Kpi titulo="Em aberto sem CC" valor={fmtBrlCompact(semCc.reduce((s, g) => s + g.valor, 0))} detalhe="Não aparece no comprometido de nenhuma obra" tom={semCc.length ? 'alerta' : 'normal'} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Painel titulo="Pedidos de regularização" subtitulo={`Entrega prevista ${DIAS_REGULARIZACAO} ou mais dias antes da emissão: o pedido foi feito depois da compra. Os 300 maiores.`}>
          <Tabela
            linhas={regularizacoes.slice(0, 300)}
            colunas={[
              { titulo: 'Pedido', valor: r => <span className="font-mono">{r[0]}</span> },
              { titulo: 'Emissão', valor: r => dataBr(r[1]), direita: true },
              { titulo: 'Entrega', valor: r => dataBr(r[2]), direita: true },
              { titulo: 'Dias antes', valor: r => int(diasAtraso(r[2], r[1]) ?? 0), direita: true, classe: 'text-amber-700' },
              { titulo: 'Fornecedor', valor: r => rot.fornecedor(r[3]), classe: 'max-w-[200px] truncate', title: r => rot.fornecedorTexto(r[3]) },
              { titulo: 'CC', valor: r => rot.ccCurto(r[4]), title: r => rot.cc(r[4]) },
              { titulo: 'Valor', valor: r => fmtBrl(r[5]), direita: true },
            ]}
          />
        </Painel>
        <Painel titulo="Regularização por fornecedor" subtitulo="Quem mais recebe pedido depois do fato.">
          <Tabela
            linhas={regPorFornecedor}
            colunas={[
              { titulo: 'Fornecedor', valor: g => rot.fornecedor(g.chave), classe: 'max-w-[300px] truncate', title: g => rot.fornecedorTexto(g.chave) },
              { titulo: 'Valor', valor: g => fmtBrlCompact(g.valor), direita: true, title: g => fmtBrl(g.valor) },
              { titulo: '% das regularizações', valor: g => fmtPct(totalReg ? g.valor / totalReg : null, 1), direita: true },
              { titulo: 'Pedidos', valor: g => int(g.qtd), direita: true },
            ]}
          />
        </Painel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Painel titulo="Saldos parados há mais de 90 dias" subtitulo="Entrega prevista vencida há mais de 90 dias. Os 300 maiores.">
          <Tabela linhas={parados.slice(0, 300)} colunas={colunasItem} />
        </Painel>
        <Painel titulo="Bloqueados e reprovados">
          <Tabela linhas={travados.slice(0, 300)} colunas={[...colunasItem, { titulo: 'Aprovação', valor: i => <Aprovacao v={i.aprovacao} /> }]} />
        </Painel>
      </div>

      <Painel titulo="Saldo em aberto sem centro de custo" subtitulo="Pedido sem CC e sem nota lançada: não dá para atribuir a uma obra. Por fornecedor.">
        <Tabela
          linhas={semCc}
          colunas={[
            { titulo: 'Fornecedor', valor: g => rot.fornecedor(g.chave), classe: 'max-w-[360px] truncate', title: g => rot.fornecedorTexto(g.chave) },
            { titulo: 'Saldo', valor: g => fmtBrl(g.valor), direita: true },
            { titulo: 'Itens', valor: g => int(g.qtd), direita: true },
          ]}
        />
      </Painel>
    </div>
  );
};

// ---------------------------------------------------------------- página

export const ComprasPage: React.FC = () => {
  const [payload, setPayload] = useState<ComprasPayload | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [secao, setSecao] = useState<Secao>('COMPROMETIDO');
  const [regional, setRegional] = useState('');
  const [cc, setCc] = useState<number | null>(null);
  const [partes, setPartes] = useState<FiltroPartes>('todos');
  const [ano, setAno] = useState(0);
  const hoje = useMemo(hojeLocal, []);

  const carregar = useCallback(async (forcar: boolean) => {
    setCarregando(true);
    setErro(null);
    try {
      setPayload(await fetchCompras(forcar));
      if (forcar) toast.success('Pedidos de compra atualizados.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível consultar os pedidos de compra.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(false); }, [carregar]);

  const rot = useMemo(() => (payload ? criarRotulos(payload) : null), [payload]);
  const regionais = useMemo(() => [...new Set((payload?.ccs ?? []).map(c => c.regional).filter(Boolean))].sort(), [payload]);
  const opcoesCc = useMemo(
    () => (payload?.ccs ?? []).map((c, i) => ({ i, c })).filter(({ c }) => !regional || c.regional === regional).sort((a, b) => a.c.ccDr.localeCompare(b.c.ccDr)),
    [payload, regional],
  );
  const ccsAceitos = useMemo(() => (cc !== null ? [cc] : regional ? opcoesCc.map(o => o.i) : []), [cc, regional, opcoesCc]);

  const abertos = useMemo(
    () => (payload?.abertos ?? []).map(lerAberto).filter(i => aceitaCc(i.cc, ccsAceitos) && aceitaFornecedor(payload?.fornecedores[i.fornecedor], partes)),
    [payload, ccsAceitos, partes],
  );
  const volumeTodo = useMemo(
    () => (payload?.volume ?? []).map(lerVolume).filter(l => aceitaCc(l.cc, ccsAceitos) && aceitaFornecedor(payload?.fornecedores[l.fornecedor], partes)),
    [payload, ccsAceitos, partes],
  );
  const anos = useMemo(() => anosDoVolume(volumeTodo), [volumeTodo]);
  const volume = useMemo(() => (ano ? volumeTodo.filter(l => Math.floor(l.anoMes / 100) === ano) : volumeTodo), [volumeTodo, ano]);
  const aceitaRegularizacao = useCallback(
    (ccI: number, f: number, emissao: string) => aceitaCc(ccI, ccsAceitos) && aceitaFornecedor(payload?.fornecedores[f], partes) && (!ano || emissao.startsWith(String(ano))),
    [ccsAceitos, partes, payload, ano],
  );

  if (carregando && !payload) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <Loader2 className="h-5 w-5 animate-spin text-[#0b1d4f]" />
        <div>
          <p className="text-sm font-semibold text-slate-800">Consultando os pedidos de compra...</p>
          <p className="text-xs text-slate-500">Ligando cada item de pedido ao lançamento da nota no razão.</p>
        </div>
      </div>
    );
  }
  if (erro || !payload || !rot) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Não foi possível carregar a aba Compras</h2>
            <p className="mt-1 text-sm text-slate-600">{erro}</p>
            <button type="button" onClick={() => void carregar(true)} className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0b1d4f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132c70]">
              <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente
            </button>
          </div>
        </div>
      </div>
    );
  }

  const m = payload.meta;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {SECOES.map(s => (
            <button
              key={s.id}
              type="button"
              title={s.dica}
              onClick={() => setSecao(s.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${secao === s.id ? 'bg-[#0b1d4f] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        {secao === 'PRECOS' ? (
          <p className="text-xs text-slate-500">Preços de toda a empresa: o filtro de obra fica no histórico de cada produto (coluna CC).</p>
        ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select value={regional} onChange={e => { setRegional(e.target.value); setCc(null); }} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
            <option value="">Todas as regionais</option>
            {regionais.map(r => <option key={r}>{r}</option>)}
          </select>
          <select value={cc ?? ''} onChange={e => setCc(e.target.value === '' ? null : Number(e.target.value))} className="max-w-[240px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
            <option value="">Todos os centros de custo</option>
            {!regional && <option value={-1}>Sem CC</option>}
            {opcoesCc.map(({ i, c }) => <option key={i} value={i}>{c.ccDr} · {c.nome}</option>)}
          </select>
          <select value={partes} onChange={e => setPartes(e.target.value as FiltroPartes)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
            <option value="todos">Todos os fornecedores</option>
            <option value="terceiros">Só terceiros</option>
            <option value="partes">Só empresas do grupo</option>
          </select>
          {secao !== 'COMPROMETIDO' && (
            <select value={ano} onChange={e => setAno(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs">
              <option value={0}>Toda a emissão</option>
              {anos.map(a => <option key={a} value={a}>Emissão {a}</option>)}
            </select>
          )}
          <button type="button" onClick={() => void carregar(true)} disabled={carregando} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${carregando ? 'animate-spin' : ''}`} /> Atualizar
          </button>
        </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Lista do Protheus: {m.arquivo ?? '—'} · emissão de {dataBr(m.emissaoDe)} a {dataBr(m.emissaoAte)} · {int(m.itens)} itens
        {m.carregadoEm ? ` · carregada em ${new Date(m.carregadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
        {m.razaoAte ? ` · conta e CC do razão até ${m.razaoAte.slice(5, 7)}/${m.razaoAte.slice(0, 4)}` : ' · razão sem lançamentos ligados a pedido'}
      </p>

      {secao === 'COMPROMETIDO' ? (
        <Comprometido payload={payload} itens={abertos} hoje={hoje} rot={rot} ccSelecionado={cc} onCc={setCc} />
      ) : secao === 'PRECOS' ? (
        <ComprasPrecos payload={payload} />
      ) : secao === 'VOLUME' ? (
        <Volume payload={payload} linhas={volume} rot={rot} />
      ) : (
        <Controle payload={payload} abertos={abertos} volume={volume} aceita={aceitaRegularizacao} hoje={hoje} rot={rot} />
      )}
    </div>
  );
};
