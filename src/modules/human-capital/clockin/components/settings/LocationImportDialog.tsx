import React, { useState } from 'react';
import { read, utils } from 'xlsx';
import { AlertTriangle, FileSpreadsheet, Loader2, Save, Upload, X } from 'lucide-react';
import { ClockinLocationFence } from '../../domain/clockinTypes';
import { fenceIssues, LOCATION_FENCE_ISSUE_LABELS, LocationSheetResult, normalizeLocationCode, parseCarolLocations } from '../../domain/locationFences';
import { formatMeters } from '../clockinFormat';

interface Props {
    existing: ClockinLocationFence[];
    onCancel: () => void;
    /** Grava as cercas confirmadas; só é chamado depois do "Confirmar e salvar". */
    onConfirm: (fences: ClockinLocationFence[], fileName: string) => Promise<void>;
}

/**
 * Importação da planilha "Localizações" da Carol em dois passos: ler e conferir a prévia,
 * e só então gravar. Nada vai ao banco antes do "Confirmar e salvar".
 */
const LocationImportDialog: React.FC<Props> = ({ existing, onCancel, onConfirm }) => {
    const [fileName, setFileName] = useState('');
    const [result, setResult] = useState<LocationSheetResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const existingCodes = new Set(existing.map(f => normalizeLocationCode(f.code)));

    const readFile = async (file: File) => {
        setError(null);
        setResult(null);
        setFileName(file.name);
        try {
            const workbook = read(await file.arrayBuffer());
            const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: null, raw: false });
            const parsed = parseCarolLocations(rows);
            if (parsed.fences.length === 0) throw new Error('Nenhum local encontrado na planilha.');
            setResult(parsed);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Não foi possível ler a planilha.');
        }
    };

    const confirm = async () => {
        if (!result) return;
        setSaving(true);
        try {
            await onConfirm(result.fences, fileName);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Falha ao salvar.');
            setSaving(false);
        }
    };

    const newCount = result?.fences.filter(f => !existingCodes.has(normalizeLocationCode(f.code))).length ?? 0;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="importar-titulo">
            <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
                    <h3 id="importar-titulo" className="text-sm font-bold uppercase text-[#1e3a8a]">Importar cercas da Carol</h3>
                    <button onClick={onCancel} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Fechar"><X size={16} /></button>
                </div>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
                    <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 px-6 py-6 text-center hover:border-[#1e3a8a] hover:bg-gray-50">
                        <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ''; }} />
                        <Upload size={18} className="mb-1 text-[#1e3a8a]" />
                        <span className="text-sm font-bold text-gray-800">{fileName || 'Selecione a planilha de Localizações exportada da Carol'}</span>
                        <span className="text-[11px] text-gray-500">Colunas: Código, Descrição do local, Fuso horário, Endereço (coordenadas) e Raio. Nada é gravado antes de confirmar.</span>
                    </label>

                    {error && <p className="text-xs text-rose-600">{error}</p>}

                    {result && (
                        <>
                            <p className="flex items-center gap-2 text-xs text-gray-600">
                                <FileSpreadsheet size={14} className="text-[#1e3a8a]" />
                                {result.fences.length} locais: {newCount} novos e {result.fences.length - newCount} que substituem cercas já cadastradas.
                            </p>
                            <table className="w-full text-xs">
                                <thead className="bg-gray-50 text-[10px] uppercase text-gray-500">
                                    <tr>
                                        <th className="px-3 py-2 text-left">Código</th>
                                        <th className="px-3 py-2 text-left">Local</th>
                                        <th className="px-3 py-2 text-left">Coordenadas</th>
                                        <th className="px-3 py-2 text-right">Raio</th>
                                        <th className="px-3 py-2 text-left">Situação</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.fences.map(f => {
                                        const issues = fenceIssues(f);
                                        return (
                                            <tr key={f.code} className="border-t border-gray-50">
                                                <td className="px-3 py-1.5 font-mono text-gray-700">{f.code}</td>
                                                <td className="px-3 py-1.5 font-semibold text-gray-800">{f.name}</td>
                                                <td className="px-3 py-1.5 text-gray-600">{f.lat !== null && f.lon !== null ? `${f.lat.toFixed(5)}, ${f.lon.toFixed(5)}` : '–'}</td>
                                                <td className="px-3 py-1.5 text-right text-gray-700">{formatMeters(f.radius)}</td>
                                                <td className="px-3 py-1.5">
                                                    {issues.length
                                                        ? issues.map(i => <span key={i} className="mr-1 rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700">{LOCATION_FENCE_ISSUE_LABELS[i]}</span>)
                                                        : existingCodes.has(normalizeLocationCode(f.code)) ? <span className="text-gray-500">Substitui</span> : <span className="font-semibold text-emerald-600">Nova</span>}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                            {result.issues.length > 0 && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                                    <p className="mb-1 flex items-center gap-1 font-bold"><AlertTriangle size={12} /> Avisos</p>
                                    <ul className="list-disc space-y-0.5 pl-5">{result.issues.map(i => <li key={`${i.row}_${i.message}`}>Linha {i.row}: {i.message}</li>)}</ul>
                                </div>
                            )}
                        </>
                    )}
                </div>

                <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
                    <button onClick={onCancel} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-600">Cancelar</button>
                    <button onClick={() => void confirm()} disabled={!result || saving}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1e3a8a] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
                        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Confirmar e salvar {result ? `${result.fences.length} cercas` : ''}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default LocationImportDialog;
