import React, { useMemo, useState } from 'react';
import { ExternalLink, FileSpreadsheet, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { UserProfile } from '../../../types';
import { FENCE_PROBLEM_LABELS } from '../../domain/clockinAudit';
import { AuditedPunch, CarolFenceHealth, ClockinLocationFence } from '../../domain/clockinTypes';
import {
    buildFenceIndex, fenceIssues, findFenceForPunch, LOCATION_FENCE_ISSUE_LABELS, normalizeLocationCode,
} from '../../domain/locationFences';
import { deleteLocationFence, importLocationFences, saveLocationFence } from '../../services/clockinStore';
import { formatInt, formatMeters, formatPercent, mapsUrl } from '../clockinFormat';
import ClockinFencesMap from '../ClockinFencesMap';
import LocationFenceEditor from './LocationFenceEditor';
import LocationImportDialog from './LocationImportDialog';

interface Props {
    user: UserProfile;
    canEdit: boolean;
    audited: AuditedPunch[];
    fenceHealth: CarolFenceHealth[];
    locationFences: ClockinLocationFence[];
    onFencesChange: (fences: ClockinLocationFence[]) => void;
}

interface FenceUsage {
    punches: number;
    evaluated: number;
    inside: number;
}

type Editing = { initial?: Partial<ClockinLocationFence>; previousCode?: string };

const sortByName = (fences: ClockinLocationFence[]) => [...fences].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

const Badge: React.FC<{ tone: 'ok' | 'warn'; children: React.ReactNode }> = ({ tone, children }) => (
    <span className={`mr-1 inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
        tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-orange-200 bg-orange-50 text-orange-700'
    }`}>{children}</span>
);

/**
 * Configurações da Auditoria de Ponto: cercas por local de cadastro (cadastrar, editar,
 * excluir, importar da Carol), locais das batidas ainda sem cerca e o diagnóstico das cercas da Carol.
 */
const ClockinSettings: React.FC<Props> = ({ user, canEdit, audited, fenceHealth, locationFences, onFencesChange }) => {
    const [editing, setEditing] = useState<Editing | null>(null);
    const [importing, setImporting] = useState(false);
    const [selectedKey, setSelectedKey] = useState<string | null>(null);

    const fenceIndex = useMemo(() => buildFenceIndex(locationFences), [locationFences]);

    /** Batidas de cada cerca no período carregado, e quantas ficaram dentro dela. */
    const usage = useMemo(() => {
        const byCode = new Map<string, FenceUsage>();
        audited.forEach(p => {
            const fence = findFenceForPunch(p, fenceIndex);
            if (!fence) return;
            const row = byCode.get(fence.code) ?? { punches: 0, evaluated: 0, inside: 0 };
            row.punches++;
            if (p.fenceSource === 'SITE' && p.effectiveFence !== 'NOT_EVALUATED') {
                row.evaluated++;
                if (p.effectiveFence === 'INSIDE') row.inside++;
            }
            byCode.set(fence.code, row);
        });
        return byCode;
    }, [audited, fenceIndex]);

    /** Locais de cadastro que aparecem nas batidas e ainda não têm cerca no portal. */
    const uncovered = useMemo(
        () => fenceHealth.filter(h => (h.locationCode || h.locationName) && !findFenceForPunch(h, fenceIndex)),
        [fenceHealth, fenceIndex]
    );

    const takenCodes = useMemo(() => new Set(
        locationFences.map(f => normalizeLocationCode(f.code))
            .filter(code => !editing?.previousCode || code !== normalizeLocationCode(editing.previousCode))
    ), [locationFences, editing]);

    const handleSave = async (fence: ClockinLocationFence) => {
        const saved = await saveLocationFence(fence, user, editing?.previousCode);
        const replaced = new Set([editing?.previousCode, saved.code].filter(Boolean).map(c => normalizeLocationCode(c as string)));
        onFencesChange(sortByName([...locationFences.filter(f => !replaced.has(normalizeLocationCode(f.code))), saved]));
        setEditing(null);
    };

    const handleDelete = async (fence: ClockinLocationFence) => {
        if (!confirm(`Excluir a cerca ${fence.code} · ${fence.name}? As batidas desse local voltam a usar a cerca da Carol.`)) return;
        await deleteLocationFence(fence.code, user);
        onFencesChange(locationFences.filter(f => f.code !== fence.code));
    };

    const handleImport = async (fences: ClockinLocationFence[], fileName: string) => {
        const saved = await importLocationFences(fences, fileName, user);
        const imported = new Set(saved.map(f => normalizeLocationCode(f.code)));
        onFencesChange(sortByName([...locationFences.filter(f => !imported.has(normalizeLocationCode(f.code))), ...saved]));
        setImporting(false);
    };

    return (
        <div className="space-y-6">
            <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
                    <div>
                        <h3 className="text-sm font-bold uppercase text-[#1e3a8a]">Cercas por local</h3>
                        <p className="text-[11px] text-gray-500">
                            Cada batida é conferida com a cerca do local de cadastro do colaborador (mesmo código do local na Carol).
                            Local sem cerca aqui usa a cerca da Carol. Os números de batidas são do período carregado.
                        </p>
                    </div>
                    {canEdit && (
                        <div className="flex gap-2">
                            <button onClick={() => setImporting(true)} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50">
                                <FileSpreadsheet size={14} /> Importar da Carol
                            </button>
                            <button onClick={() => setEditing({})} className="inline-flex items-center gap-1 rounded-lg bg-[#1e3a8a] px-3 py-1.5 text-xs font-bold text-white">
                                <Plus size={14} /> Nova cerca
                            </button>
                        </div>
                    )}
                </div>

                {locationFences.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-gray-500">
                        Nenhuma cerca cadastrada. Use "Importar da Carol" com a planilha de Localizações ou cadastre uma "Nova cerca".
                    </p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="bg-gray-50 text-[10px] uppercase text-gray-500">
                                <tr>
                                    <th className="px-4 py-2 text-left">Código</th>
                                    <th className="px-3 py-2 text-left">Local</th>
                                    <th className="px-3 py-2 text-left">Centro</th>
                                    <th className="px-3 py-2 text-right">Raio</th>
                                    <th className="px-3 py-2 text-right">Batidas</th>
                                    <th className="px-3 py-2 text-right">Dentro</th>
                                    <th className="px-3 py-2 text-left">Situação</th>
                                    <th className="px-4 py-2" />
                                </tr>
                            </thead>
                            <tbody>
                                {locationFences.map(f => {
                                    const issues = fenceIssues(f);
                                    const u = usage.get(f.code);
                                    const selected = selectedKey === f.code;
                                    return (
                                        <tr key={f.code} onClick={() => setSelectedKey(selected ? null : f.code)}
                                            className={`cursor-pointer border-t border-gray-50 ${selected ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                                            <td className="px-4 py-2 font-mono text-gray-700">{f.code}</td>
                                            <td className="px-3 py-2 font-semibold text-gray-800">{f.name}</td>
                                            <td className="px-3 py-2">
                                                {f.lat !== null && f.lon !== null ? (
                                                    <a href={mapsUrl(f.lat, f.lon)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
                                                        className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                                                        <MapPin size={12} /> {f.lat.toFixed(4)}, {f.lon.toFixed(4)} <ExternalLink size={10} />
                                                    </a>
                                                ) : <span className="text-gray-400">–</span>}
                                            </td>
                                            <td className="px-3 py-2 text-right text-gray-700">{formatMeters(f.radius)}</td>
                                            <td className="px-3 py-2 text-right text-gray-600">{u ? formatInt(u.punches) : '–'}</td>
                                            <td className="px-3 py-2 text-right text-gray-700">{u?.evaluated ? formatPercent(u.inside / u.evaluated) : '–'}</td>
                                            <td className="px-3 py-2">
                                                {issues.length
                                                    ? issues.map(i => <Badge key={i} tone="warn">{LOCATION_FENCE_ISSUE_LABELS[i]}</Badge>)
                                                    : <Badge tone="ok">Ativa</Badge>}
                                            </td>
                                            <td className="px-4 py-2 text-right whitespace-nowrap">
                                                {canEdit && (
                                                    <>
                                                        <button onClick={e => { e.stopPropagation(); setEditing({ initial: f, previousCode: f.code }); }}
                                                            className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-[#1e3a8a]" title="Editar" aria-label={`Editar ${f.name}`}>
                                                            <Pencil size={14} />
                                                        </button>
                                                        <button onClick={e => { e.stopPropagation(); void handleDelete(f); }}
                                                            className="rounded-md p-1.5 text-gray-500 hover:bg-rose-50 hover:text-rose-600" title="Excluir" aria-label={`Excluir ${f.name}`}>
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {uncovered.length > 0 && (
                    <div className="border-t border-gray-100 bg-amber-50/40 px-5 py-3">
                        <p className="mb-2 text-[11px] font-bold text-amber-800">Locais das batidas sem cerca no portal (usam a cerca da Carol)</p>
                        <div className="flex flex-wrap gap-2">
                            {uncovered.map(h => (
                                <span key={h.key} className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-[11px] text-gray-700">
                                    {h.locationCode && <span className="font-mono">{h.locationCode}</span>} {h.locationName || 'Sem descrição'} · {formatInt(h.punchCount)} batidas
                                    {canEdit && h.locationCode && (
                                        <button onClick={() => setEditing({ initial: { code: h.locationCode, name: h.locationName } })} className="font-bold text-[#1e3a8a] hover:underline">
                                            Cadastrar
                                        </button>
                                    )}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <ClockinFencesMap
                audited={audited}
                fenceHealth={fenceHealth}
                locationFences={locationFences}
                selectedKey={selectedKey}
                onClearSelection={() => setSelectedKey(null)}
            />

            <details className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                <summary className="cursor-pointer px-5 py-4 text-sm font-bold uppercase text-[#1e3a8a]">Diagnóstico das cercas configuradas na Carol</summary>
                <p className="px-5 pb-3 text-[11px] text-gray-500">
                    Como a Carol avaliou as batidas de cada local no período. Local com problema na Carol não gera alerta de "fora da cerca"
                    enquanto não tiver cerca cadastrada aqui.
                </p>
                <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                        <thead className="bg-gray-50 text-[10px] uppercase text-gray-500">
                            <tr>
                                <th className="px-4 py-2 text-left">Local</th>
                                <th className="px-3 py-2 text-right">Batidas</th>
                                <th className="px-3 py-2 text-right">Raio na Carol</th>
                                <th className="px-3 py-2 text-right">Distância mediana</th>
                                <th className="px-3 py-2 text-right">Dentro</th>
                                <th className="px-4 py-2 text-left">Diagnóstico</th>
                            </tr>
                        </thead>
                        <tbody>
                            {fenceHealth.map(h => (
                                <tr key={h.key} className="border-t border-gray-50">
                                    <td className="px-4 py-2 font-semibold text-gray-800">{h.locationCode ? `${h.locationCode} · ` : ''}{h.locationName}</td>
                                    <td className="px-3 py-2 text-right text-gray-600">{formatInt(h.punchCount)}</td>
                                    <td className="px-3 py-2 text-right text-gray-700">{formatMeters(h.radius)}</td>
                                    <td className="px-3 py-2 text-right text-gray-700">{formatMeters(h.medianDistance)}</td>
                                    <td className="px-3 py-2 text-right text-gray-700">{formatPercent(h.insideRate)}</td>
                                    <td className="px-4 py-2">
                                        {h.problems.length === 0
                                            ? <Badge tone="ok">OK</Badge>
                                            : h.problems.map(problem => <Badge key={problem} tone="warn">{FENCE_PROBLEM_LABELS[problem]}</Badge>)}
                                    </td>
                                </tr>
                            ))}
                            {fenceHealth.length === 0 && (
                                <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-400">Sem batidas importadas no período.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </details>

            {editing && (
                <LocationFenceEditor
                    initial={editing.initial}
                    takenCodes={takenCodes}
                    audited={audited}
                    onCancel={() => setEditing(null)}
                    onSave={handleSave}
                />
            )}
            {importing && (
                <LocationImportDialog existing={locationFences} onCancel={() => setImporting(false)} onConfirm={handleImport} />
            )}
        </div>
    );
};

export default ClockinSettings;
