import React, { useMemo, useState } from 'react';
import { Loader2, Plus, RotateCcw } from 'lucide-react';
import { CC_MAP, CC_MASTER, normalizeCC } from '../../../data/ccMaster';
import { UserProfile } from '../../../types';
import { DEFAULT_CAROL_CC_MAP } from '../../domain/carolCostCenters';
import { ClockinCostCenterMapping } from '../../domain/clockinTypes';
import { deleteCostCenterMapping, saveCostCenterMapping } from '../../services/clockinStore';

interface Props {
    user: UserProfile;
    canEdit: boolean;
    mappings: ClockinCostCenterMapping[];
    onMappingsChange: (mappings: ClockinCostCenterMapping[]) => void;
    /** Códigos de CC da Carol que aparecem nas batidas carregadas. */
    carolCodesInUse: string[];
}

/** Valor do select que significa "usar o próprio código da Carol". */
const SAME_CODE = '';

type Origin = 'AJUSTADO' | 'PADRAO' | 'SEM_TRADUCAO';

const ORIGIN_BADGE: Record<Origin, { label: string; className: string }> = {
    AJUSTADO: { label: 'Ajustado', className: 'border-blue-200 bg-blue-50 text-blue-700' },
    PADRAO: { label: 'Padrão', className: 'border-gray-200 bg-gray-50 text-gray-600' },
    SEM_TRADUCAO: { label: 'Mesmo código', className: 'border-gray-200 bg-white text-gray-500' },
};

/** CCs do Capital Humano agrupados por regional, para o select. */
const CC_OPTIONS_BY_REGIONAL = CC_MASTER.reduce<Record<string, typeof CC_MASTER>>((groups, cc) => {
    (groups[cc.regional] ??= []).push(cc);
    return groups;
}, {});

/**
 * De-para "CC da Carol → CC do Capital Humano". A batida continua identificada pelo CC que vem
 * da Carol; aqui se diz a que CC do Capital Humano ele corresponde (ex.: 1004 → 104.01 Capital Humano).
 */
const CostCenterMappingSection: React.FC<Props> = ({ user, canEdit, mappings, onMappingsChange, carolCodesInUse }) => {
    const [extraCodes, setExtraCodes] = useState<string[]>([]);
    const [newCode, setNewCode] = useState('');
    const [savingCode, setSavingCode] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const overrides = useMemo(() => new Map(mappings.map(m => [normalizeCC(m.carolCode), normalizeCC(m.costCenter)])), [mappings]);
    const inUse = useMemo(() => new Set(carolCodesInUse), [carolCodesInUse]);

    // Todos os CCs da tabela do Capital Humano (a Carol usa o mesmo código na maioria), os códigos
    // próprios da Carol com tradução, os que aparecem nas batidas e os incluídos à mão.
    const codes = useMemo(() => [...new Set([
        ...CC_MASTER.map(cc => cc.ccNorm), ...Object.keys(DEFAULT_CAROL_CC_MAP), ...overrides.keys(), ...carolCodesInUse, ...extraCodes,
    ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })), [overrides, carolCodesInUse, extraCodes]);

    const resolve = (code: string): { costCenter: string; origin: Origin } => {
        if (overrides.has(code)) return { costCenter: overrides.get(code)!, origin: 'AJUSTADO' };
        if (DEFAULT_CAROL_CC_MAP[code]) return { costCenter: DEFAULT_CAROL_CC_MAP[code], origin: 'PADRAO' };
        return { costCenter: code, origin: 'SEM_TRADUCAO' };
    };

    const run = async (code: string, action: () => Promise<ClockinCostCenterMapping[]>) => {
        setSavingCode(code);
        setError(null);
        try {
            onMappingsChange(await action());
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Não foi possível salvar o de-para.');
        } finally {
            setSavingCode(null);
        }
    };

    const others = (code: string) => mappings.filter(m => normalizeCC(m.carolCode) !== code);

    const change = (code: string, selected: string) => run(code, async () => {
        const target = selected === SAME_CODE ? code : selected;
        // Igual ao padrão (ou ao próprio código, sem padrão): não precisa de ajuste guardado.
        const defaultTarget = DEFAULT_CAROL_CC_MAP[code] ?? code;
        if (target === defaultTarget) {
            if (overrides.has(code)) await deleteCostCenterMapping(code, user);
            return others(code);
        }
        return [...others(code), await saveCostCenterMapping(code, target, user)];
    });

    const restore = (code: string) => run(code, async () => {
        await deleteCostCenterMapping(code, user);
        return others(code);
    });

    const addCode = () => {
        const code = normalizeCC(newCode.trim());
        if (!/^[0-9A-Za-z]{1,20}$/.test(code)) return setError('Informe o código do CC como vem na Carol (ex.: 1004).');
        if (!codes.includes(code)) setExtraCodes(prev => [...prev, code]);
        setNewCode('');
        setError(null);
    };

    return (
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
                <div>
                    <h3 className="text-sm font-bold uppercase text-[#1e3a8a]">Centros de custo (Carol → Capital Humano)</h3>
                    <p className="text-[11px] text-gray-500">
                        A batida é identificada pelo CC que vem da Carol. Aqui você diz a que centro de custo da tabela do Capital Humano
                        cada código corresponde (ex.: 1004 → 104.01 Capital Humano). Vale também para as batidas já importadas.
                    </p>
                </div>
                {canEdit && (
                    <div className="flex items-center gap-2">
                        <input value={newCode} onChange={e => setNewCode(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addCode(); }}
                            placeholder="CC da Carol" className="w-28 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs" aria-label="Código do CC na Carol" />
                        <button onClick={addCode} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50">
                            <Plus size={14} /> Adicionar
                        </button>
                    </div>
                )}
            </div>
            {error && <p className="px-5 pt-3 text-xs text-rose-600">{error}</p>}

            <div className="max-h-[300px] overflow-auto">
                <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 bg-gray-50 text-[10px] uppercase text-gray-500">
                        <tr>
                            <th className="px-4 py-2 text-left">CC na Carol</th>
                            <th className="px-3 py-2 text-left">CC do Capital Humano</th>
                            <th className="px-3 py-2 text-left">Regional</th>
                            <th className="px-3 py-2 text-left">Origem</th>
                            <th className="px-4 py-2" />
                        </tr>
                    </thead>
                    <tbody>
                        {codes.map(code => {
                            const { costCenter, origin } = resolve(code);
                            const info = CC_MAP[costCenter];
                            const badge = ORIGIN_BADGE[origin];
                            return (
                                <tr key={code} className="border-t border-gray-50">
                                    <td className="px-4 py-2 font-mono text-gray-800">
                                        {code}
                                        {inUse.has(code) && <span className="ml-2 font-sans text-[10px] text-gray-400">nas batidas</span>}
                                    </td>
                                    <td className="px-3 py-1.5">
                                        <select
                                            value={costCenter === code && !CC_MAP[code] ? SAME_CODE : costCenter}
                                            onChange={e => void change(code, e.target.value)}
                                            disabled={!canEdit || savingCode === code}
                                            className="w-full max-w-md rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs disabled:bg-gray-50"
                                            aria-label={`CC do Capital Humano para ${code}`}
                                        >
                                            <option value={SAME_CODE}>— Mesmo código da Carol ({code}) —</option>
                                            {Object.entries(CC_OPTIONS_BY_REGIONAL).map(([regional, list]) => (
                                                <optgroup key={regional} label={regional}>
                                                    {list.map(cc => <option key={cc.ccNorm} value={cc.ccNorm}>{cc.ccNorm} · {cc.name}</option>)}
                                                </optgroup>
                                            ))}
                                        </select>
                                        {!info && <div className="mt-0.5 text-[10px] text-orange-600">Fora da tabela de centros de custo do Capital Humano</div>}
                                    </td>
                                    <td className="px-3 py-2 text-gray-600">{info?.regional ?? '–'}</td>
                                    <td className="px-3 py-2">
                                        <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}>{badge.label}</span>
                                    </td>
                                    <td className="px-4 py-2 text-right whitespace-nowrap">
                                        {savingCode === code && <Loader2 size={14} className="inline animate-spin text-[#1e3a8a]" />}
                                        {canEdit && origin === 'AJUSTADO' && savingCode !== code && (
                                            <button onClick={() => void restore(code)} className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-500 hover:text-[#1e3a8a]"
                                                title={DEFAULT_CAROL_CC_MAP[code] ? `Voltar para o padrão (${DEFAULT_CAROL_CC_MAP[code]})` : 'Voltar a usar o próprio código'}>
                                                <RotateCcw size={12} /> Restaurar padrão
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default CostCenterMappingSection;
