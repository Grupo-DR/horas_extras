import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getClockinCCName } from '../domain/carolCostCenters';
import { AuditedPunch } from '../domain/clockinTypes';
import { buildFenceAdherence } from '../domain/fenceAdherence';
import { formatInt, formatPercent } from './clockinFormat';

interface Props {
    audited: AuditedPunch[];
}

const COLORS = { inside: '#10b981', outside: '#e11d48', bar: '#1e3a8a' };

const Panel: React.FC<{ title: string; subtitle?: string; className?: string; children: React.ReactNode }> = ({ title, subtitle, className = '', children }) => (
    <section className={`rounded-2xl border border-gray-100 bg-white p-5 shadow-sm ${className}`}>
        <h3 className="text-sm font-bold uppercase text-[#1e3a8a]">{title}</h3>
        {subtitle && <p className="text-[11px] text-gray-500">{subtitle}</p>}
        {children}
    </section>
);

/** Cor do índice: verde a partir de 90%, âmbar de 70% a 90%, vermelho abaixo. */
const rateColor = (rate: number | null) =>
    rate === null ? 'text-gray-400' : rate >= 0.9 ? 'text-emerald-600' : rate >= 0.7 ? 'text-amber-600' : 'text-rose-600';
const rateBar = (rate: number | null) =>
    rate === null ? 'bg-gray-200' : rate >= 0.9 ? 'bg-emerald-500' : rate >= 0.7 ? 'bg-amber-500' : 'bg-rose-500';

/** Tela inicial: aderência à cerca (geral e por CC) e batidas por faixa de horário. */
const ClockinOverview: React.FC<Props> = ({ audited }) => {
    const data = useMemo(() => buildFenceAdherence(audited), [audited]);
    const evaluated = data.inside + data.outside;

    const donut = [
        { name: 'Dentro da cerca', value: data.inside, color: COLORS.inside },
        { name: 'Fora da cerca', value: data.outside, color: COLORS.outside },
    ];

    return (
        <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-3">
                <Panel title="Índice de aderência à cerca" subtitle="Batidas dentro da cerca ÷ batidas avaliadas">
                    <div className={`mt-6 text-6xl font-bold tabular-nums ${rateColor(data.rate)}`}>
                        {data.rate === null ? '–' : formatPercent(data.rate)}
                    </div>
                    <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-gray-100">
                        <div className={`h-full rounded-full ${rateBar(data.rate)}`} style={{ width: `${(data.rate ?? 0) * 100}%` }} />
                    </div>
                    <dl className="mt-5 space-y-1.5 text-xs text-gray-600">
                        <div className="flex justify-between"><dt>Batidas avaliadas</dt><dd className="font-semibold tabular-nums text-gray-900">{formatInt(evaluated)}</dd></div>
                        <div className="flex justify-between"><dt>Sem avaliação de cerca</dt><dd className="tabular-nums">{formatInt(data.notEvaluated)}</dd></div>
                        <div className="flex justify-between"><dt>Total de batidas</dt><dd className="tabular-nums">{formatInt(data.total)}</dd></div>
                    </dl>
                    {data.notEvaluated > 0 && (
                        <p className="mt-3 text-[11px] text-gray-400">Sem avaliação: batida sem GPS ou de local sem cerca confiável (não entram no índice).</p>
                    )}
                </Panel>

                <Panel title="Batidas na cerca" subtitle="Quantidade e percentual das batidas avaliadas">
                    {evaluated === 0 ? (
                        <p className="py-16 text-center text-sm text-gray-400">Nenhuma batida avaliada.</p>
                    ) : (
                        <>
                            <div className="relative h-56">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie data={donut} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="90%" paddingAngle={2} stroke="none">
                                            {donut.map(d => <Cell key={d.name} fill={d.color} />)}
                                        </Pie>
                                        <Tooltip formatter={(v: number, n: string) => [`${formatInt(v)} (${formatPercent(v / evaluated)})`, n]} />
                                    </PieChart>
                                </ResponsiveContainer>
                                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                                    <span className="text-2xl font-bold tabular-nums text-gray-900">{formatInt(evaluated)}</span>
                                    <span className="text-[11px] text-gray-500">avaliadas</span>
                                </div>
                            </div>
                            <div className="mt-2 grid grid-cols-2 gap-3">
                                {donut.map(d => (
                                    <div key={d.name} className="rounded-xl border border-gray-100 px-3 py-2">
                                        <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} /> {d.name}
                                        </div>
                                        <div className="mt-0.5 text-lg font-bold tabular-nums text-gray-900">{formatInt(d.value)}</div>
                                        <div className="text-xs tabular-nums text-gray-500">{formatPercent(d.value / evaluated)}</div>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </Panel>

                <Panel title="Batidas por faixa de horário" subtitle="Hora local da batida">
                    <div className="mt-4 h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={data.byTimeBand} margin={{ top: 20, right: 8, left: -12, bottom: 0 }}>
                                <CartesianGrid stroke="#f1f5f9" vertical={false} />
                                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
                                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} allowDecimals={false} />
                                <Tooltip
                                    formatter={(v: number) => [formatInt(v), 'Batidas']}
                                    labelFormatter={(label: string) => {
                                        const band = data.byTimeBand.find(b => b.label === label);
                                        return band ? `${band.label} (${band.hours})` : label;
                                    }}
                                />
                                <Bar dataKey="count" fill={COLORS.bar} radius={[4, 4, 0, 0]} maxBarSize={56}>
                                    <LabelList dataKey="count" position="top" formatter={(v: number) => formatInt(v)} style={{ fontSize: 11, fill: '#334155' }} />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <p className="text-center text-[11px] text-gray-400">{data.byTimeBand.map(b => `${b.label} ${b.hours}`).join(' · ')}</p>
                </Panel>
            </div>

            <Panel title="Aderência por centro de custo">
                <div className="mt-3 max-h-[360px] overflow-auto">
                    <table className="w-full text-xs">
                        <thead className="sticky top-0 z-10 bg-gray-50 text-[10px] uppercase text-gray-500">
                            <tr>
                                <th className="px-4 py-2 text-left">Centro de custo</th>
                                <th className="px-3 py-2 text-right">Total de batidas</th>
                                <th className="px-3 py-2 text-right">Dentro da cerca</th>
                                <th className="px-3 py-2 text-right">Fora da cerca</th>
                                <th className="px-4 py-2 text-left">Índice de aderência</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.byCostCenter.map(row => (
                                <tr key={row.costCenter || 'SEM_CC'} className="border-t border-gray-50">
                                    <td className="max-w-[420px] truncate px-4 py-1" title={getClockinCCName(row.costCenter)}>
                                        <span className="font-semibold text-gray-800">{row.costCenter || 'Sem CC'}</span>
                                        <span className="ml-1.5 text-[11px] text-gray-400">{getClockinCCName(row.costCenter)}</span>
                                    </td>
                                    <td className="px-3 py-1 text-right tabular-nums text-gray-700">{formatInt(row.total)}</td>
                                    <td className="px-3 py-1 text-right tabular-nums text-emerald-700">{formatInt(row.inside)}</td>
                                    <td className="px-3 py-1 text-right tabular-nums text-rose-600">{formatInt(row.outside)}</td>
                                    <td className="px-4 py-1">
                                        <div className="flex items-center gap-2">
                                            <div className="h-2 w-28 overflow-hidden rounded-full bg-gray-100">
                                                <div className={`h-full rounded-full ${rateBar(row.rate)}`} style={{ width: `${(row.rate ?? 0) * 100}%` }} />
                                            </div>
                                            <span className={`w-12 text-right font-bold tabular-nums ${rateColor(row.rate)}`}>{row.rate === null ? '–' : formatPercent(row.rate)}</span>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot className="sticky bottom-0 border-t border-gray-200 bg-gray-50 font-bold text-gray-900">
                            <tr>
                                <td className="px-4 py-2">Total</td>
                                <td className="px-3 py-2 text-right tabular-nums">{formatInt(data.total)}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{formatInt(data.inside)}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-rose-600">{formatInt(data.outside)}</td>
                                <td className={`px-4 py-2 tabular-nums ${rateColor(data.rate)}`}>{data.rate === null ? '–' : formatPercent(data.rate)}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
                {data.notEvaluated > 0 && (
                    <p className="mt-2 text-[11px] text-gray-400">
                        O total inclui {formatInt(data.notEvaluated)} batida(s) sem avaliação de cerca, que não entram em "dentro" nem em "fora".
                    </p>
                )}
            </Panel>
        </div>
    );
};

export default ClockinOverview;
