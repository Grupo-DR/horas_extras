import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GraficoSpec, lerGrafico } from '../lib/assistenteGrafico';

const CORES = ['#0b1d4f', '#2563eb', '#0891b2', '#16a34a', '#ca8a04', '#ea580c', '#db2777', '#7c3aed', '#dc2626', '#65a30d', '#64748b', '#a16207'];

const fmtCheio = (v: number, unidade: GraficoSpec['unidade']) =>
  unidade === '%'
    ? `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
    : unidade === 'R$'
      ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
      : v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

const fmtEixo = (v: number, unidade: GraficoSpec['unidade']) => {
  if (unidade === '%') return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  const a = Math.abs(v);
  const p = unidade === 'R$' ? 'R$ ' : '';
  if (a >= 1e6) return `${p}${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e3) return `${p}${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return `${p}${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
};

const curto = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Desenha um bloco ```grafico da resposta do Assistente. */
const GraficoAssistenteBase: React.FC<{ json: string }> = ({ json }) => {
  const g = useMemo(() => lerGrafico(json), [json]);
  const [ocultas, setOcultas] = useState<Set<string>>(() => new Set());
  if (!g) return <p className="my-2 text-xs italic text-slate-400">Gráfico em formato inválido.</p>;

  // Gastos vêm negativos: se todos os valores são ≤ 0, o gráfico mostra o valor absoluto.
  const todosNegativos = g.dados.every(d => d.valores.every(v => v === null || v <= 0));
  const sinal = todosNegativos ? -1 : 1;
  const linhas = g.dados.map(d => {
    const row: Record<string, string | number | null> = { rotulo: d.rotulo };
    g.series.forEach((s, i) => { row[s] = d.valores[i] === null ? null : (d.valores[i] as number) * sinal; });
    return row;
  });
  const fmt = (v: unknown) => (typeof v === 'number' ? fmtCheio(v, g.unidade) : '—');
  const tooltip = (
    <Tooltip
      formatter={(v: unknown, nome: unknown) => [fmt(v), String(nome)]}
      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }}
    />
  );
  const multi = g.series.length > 1;
  // Clique na legenda esconde/mostra a série (útil com muitas linhas).
  const alternar = (serie: string) =>
    setOcultas(prev => {
      const n = new Set(prev);
      if (n.has(serie)) n.delete(serie);
      else n.add(serie);
      return n;
    });
  const legenda = multi ? (
    <Legend
      wrapperStyle={{ fontSize: 11, cursor: 'pointer' }}
      formatter={v => curto(String(v), 36)}
      onClick={e => alternar(String((e as { dataKey?: unknown }).dataKey ?? e.value))}
    />
  ) : null;

  let grafico: React.ReactElement;
  let altura = g.series.length > 4 ? 380 : 300;
  if (g.tipo === 'pizza') {
    const s = g.series[0];
    const total = linhas.reduce((a, r) => a + Math.abs(Number(r[s] ?? 0)), 0);
    altura = 320;
    grafico = (
      <PieChart>
        <Pie
          data={linhas.map(r => ({ name: String(r.rotulo), value: Math.abs(Number(r[s] ?? 0)) }))}
          dataKey="value"
          nameKey="name"
          innerRadius="45%"
          outerRadius="80%"
          paddingAngle={1}
          label={({ value }) => (total ? `${((Number(value) / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '')}
          labelLine={false}
        >
          {linhas.map((_, i) => <Cell key={i} fill={CORES[i % CORES.length]} />)}
        </Pie>
        <Tooltip
          formatter={(v: unknown, nome: unknown) => [
            `${fmtCheio(Number(v), g.unidade)} (${total ? ((Number(v) / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : 0}%)`,
            String(nome),
          ]}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }}
        />
        <Legend layout="vertical" align="right" verticalAlign="middle" wrapperStyle={{ fontSize: 11, maxWidth: '45%' }} formatter={v => curto(String(v), 40)} />
      </PieChart>
    );
  } else if (g.tipo === 'barras_horizontais') {
    altura = Math.max(200, linhas.length * (multi ? 44 : 32) + 60);
    grafico = (
      <BarChart data={linhas} layout="vertical" margin={{ left: 8, right: 24 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
        <XAxis type="number" tickFormatter={v => fmtEixo(Number(v), g.unidade)} tick={{ fontSize: 11, fill: '#64748b' }} />
        <YAxis type="category" dataKey="rotulo" width={220} tick={{ fontSize: 11, fill: '#334155' }} tickFormatter={v => curto(String(v), 34)} />
        {tooltip}
        {legenda}
        {g.series.map((s, i) => <Bar key={s} dataKey={s} hide={ocultas.has(s)} fill={CORES[i % CORES.length]} radius={[0, 4, 4, 0]} />)}
      </BarChart>
    );
  } else if (g.tipo === 'linha') {
    grafico = (
      <LineChart data={linhas} margin={{ left: 8, right: 24, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="rotulo" tick={{ fontSize: 11, fill: '#64748b' }} />
        <YAxis tickFormatter={v => fmtEixo(Number(v), g.unidade)} tick={{ fontSize: 11, fill: '#64748b' }} width={92} />
        {tooltip}
        {legenda}
        {g.series.map((s, i) => (
          <Line key={s} type="monotone" dataKey={s} hide={ocultas.has(s)} stroke={CORES[i % CORES.length]} strokeWidth={2} dot={{ r: 3 }} connectNulls />
        ))}
      </LineChart>
    );
  } else {
    grafico = (
      <BarChart data={linhas} margin={{ left: 8, right: 24, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
        <XAxis dataKey="rotulo" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={v => curto(String(v), 14)} interval={0} />
        <YAxis tickFormatter={v => fmtEixo(Number(v), g.unidade)} tick={{ fontSize: 11, fill: '#64748b' }} width={92} />
        {tooltip}
        {legenda}
        {g.series.map((s, i) => <Bar key={s} dataKey={s} hide={ocultas.has(s)} fill={CORES[i % CORES.length]} radius={[4, 4, 0, 0]} />)}
      </BarChart>
    );
  }

  return (
    <figure className="my-3 rounded-xl border border-slate-200 bg-white p-3">
      {g.titulo && <figcaption className="mb-2 text-xs font-semibold text-slate-700">{g.titulo}</figcaption>}
      <div style={{ height: altura }}>
        <ResponsiveContainer width="100%" height="100%">{grafico}</ResponsiveContainer>
      </div>
      <p className="mt-1 text-[10px] text-slate-400">
        {todosNegativos && g.tipo !== 'pizza' ? 'Gastos em valor absoluto. ' : ''}
        {multi && g.tipo !== 'pizza' ? 'Clique na legenda para esconder ou mostrar uma série.' : ''}
      </p>
    </figure>
  );
};

export const GraficoAssistente = React.memo(GraficoAssistenteBase);
