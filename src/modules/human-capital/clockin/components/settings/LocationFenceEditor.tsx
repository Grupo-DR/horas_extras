import React, { useMemo, useState } from 'react';
import { Loader2, Save, Sparkles, X } from 'lucide-react';
import { evaluateSites, suggestSitesFromPunches } from '../../domain/clockinAudit';
import { parseCoordinates } from '../../domain/clockinParser';
import { AuditedPunch, ClockinLocationFence, ClockinSite } from '../../domain/clockinTypes';
import { belongsToLocation, isValidLocationCode, MAX_FENCE_RADIUS_METERS, normalizeLocationCode } from '../../domain/locationFences';
import { formatInt, formatMeters, formatPercent, formatPunchDateTime, MAP_COLORS } from '../clockinFormat';
import ClockinMap, { MapCircle, MapPoint } from '../ClockinMap';

/** Máximo de pontos desenhados no mapa do editor (amostra uniforme acima disso). */
const MAX_MAP_POINTS = 3_000;

interface Props {
    /** Cerca em edição; sem ela, cadastro novo (com código/nome sugeridos, se vierem). */
    initial?: Partial<ClockinLocationFence>;
    /** Códigos (normalizados) já usados por outras cercas, para não duplicar. */
    takenCodes: Set<string>;
    audited: AuditedPunch[];
    onCancel: () => void;
    onSave: (fence: ClockinLocationFence) => Promise<void>;
}

const inputClass = 'mt-1 w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-sm focus:border-[#1e3a8a] focus:outline-none';
const labelClass = 'block text-[11px] font-bold text-gray-600';

/** Cadastro/edição da cerca de um local: código, descrição, centro (clique no mapa) e raio. */
const LocationFenceEditor: React.FC<Props> = ({ initial, takenCodes, audited, onCancel, onSave }) => {
    const [code, setCode] = useState(initial?.code ?? '');
    const [name, setName] = useState(initial?.name ?? '');
    const [coordinates, setCoordinates] = useState(
        initial?.lat != null && initial?.lon != null ? `${initial.lat}, ${initial.lon}` : ''
    );
    const [radius, setRadius] = useState(initial?.radius ? String(initial.radius) : '100');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const coords = parseCoordinates(coordinates);
    const radiusValue = Number(radius);
    const site: ClockinSite | null = coords && radiusValue > 0
        ? { name: name || code, lat: coords[0], lon: coords[1], radius: radiusValue }
        : null;

    // Batidas das pessoas cadastradas neste local (pelo código digitado; sem código, pela descrição).
    const punches = useMemo(
        () => audited.filter(p => belongsToLocation(p, { code, name })),
        [audited, code, name]
    );

    const gpsPunches = useMemo(() => {
        const withGps = punches.filter(p => p.lat !== null && p.lon !== null);
        const step = Math.max(1, Math.ceil(withGps.length / MAX_MAP_POINTS));
        return withGps.filter((_, i) => i % step === 0);
    }, [punches]);

    const coverage = useMemo(() => {
        if (!site) return null;
        const results = punches.map(p => evaluateSites(p, [site])).filter((r): r is NonNullable<typeof r> => r !== null);
        return results.length ? results.filter(r => r.inside).length / results.length : null;
    }, [punches, site]);

    const mapPoints = useMemo<MapPoint[]>(() => gpsPunches.map(p => {
        const inside = site ? evaluateSites(p, [site])?.inside : undefined;
        return {
            lat: p.lat as number,
            lon: p.lon as number,
            color: inside === undefined ? '#64748b' : inside ? MAP_COLORS.punch.none : MAP_COLORS.punch.high,
            label: `${p.name} · ${formatPunchDateTime(p.punchedAt)}`,
        };
    }), [gpsPunches, site]);

    const mapCircles = useMemo<MapCircle[]>(() => (site ? [{
        lat: site.lat, lon: site.lon, radius: site.radius, color: '#1e3a8a', showCenter: true, pulse: 'normal',
        label: `${site.name} · raio ${formatMeters(site.radius)}`,
    }] : []), [site]);

    const suggest = () => {
        const [best] = suggestSitesFromPunches(punches, 1);
        if (!best) return setError('Poucas batidas com GPS confiável neste local para sugerir a cerca.');
        setError(null);
        setCoordinates(`${best.lat.toFixed(6)}, ${best.lon.toFixed(6)}`);
        setRadius(String(best.radius));
    };

    const handleSave = async () => {
        const trimmedCode = code.trim();
        if (!isValidLocationCode(trimmedCode)) return setError('Informe o código do local (até 20 caracteres, sem "/").');
        if (takenCodes.has(normalizeLocationCode(trimmedCode))) return setError(`Já existe uma cerca com o código ${trimmedCode}.`);
        if (!name.trim()) return setError('Informe a descrição do local.');
        if (coordinates.trim() && !coords) return setError('Coordenadas inválidas. Use "latitude, longitude", como no Google Maps.');
        if (!Number.isFinite(radiusValue) || radiusValue <= 0 || radiusValue > MAX_FENCE_RADIUS_METERS) {
            return setError(`O raio deve ser entre 1 e ${formatInt(MAX_FENCE_RADIUS_METERS)} m.`);
        }
        setSaving(true);
        setError(null);
        try {
            await onSave({
                code: trimmedCode,
                name: name.trim(),
                lat: coords?.[0] ?? null,
                lon: coords?.[1] ?? null,
                radius: radiusValue,
                ...(initial?.timezone ? { timezone: initial.timezone } : {}),
            });
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Falha ao salvar.');
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="cerca-titulo">
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
                    <h3 id="cerca-titulo" className="text-sm font-bold uppercase text-[#1e3a8a]">{initial?.code ? 'Editar cerca' : 'Nova cerca'}</h3>
                    <button onClick={onCancel} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Fechar"><X size={16} /></button>
                </div>

                <div className="space-y-3 px-5 py-4">
                    <div className="grid grid-cols-12 gap-3">
                        <label className={`${labelClass} col-span-4 md:col-span-2`}>Código<input className={inputClass} value={code} onChange={e => setCode(e.target.value)} placeholder="0029" autoFocus /></label>
                        <label className={`${labelClass} col-span-8 md:col-span-4`}>Descrição do local<input className={inputClass} value={name} onChange={e => setName(e.target.value)} placeholder="Gerdau - MG" /></label>
                        <label className={`${labelClass} col-span-8 md:col-span-4`}>Coordenadas do centro<input className={inputClass} value={coordinates} onChange={e => setCoordinates(e.target.value)} placeholder="-20.543398, -43.744835" /></label>
                        <label className={`${labelClass} col-span-4 md:col-span-2`}>Raio (m)<input className={inputClass} value={radius} onChange={e => setRadius(e.target.value)} inputMode="numeric" /></label>
                    </div>
                    <p className="text-[11px] text-gray-500">
                        <b>Clique no mapa</b> para posicionar o centro, ou cole as coordenadas do Google Maps. A batida conta como dentro com folga da
                        precisão do GPS (até 100 m). O código deve ser o mesmo do local na Carol: é por ele que a batida encontra a cerca.
                    </p>

                    <ClockinMap points={mapPoints} circles={mapCircles} height={380} railways
                        onMapClick={(lat, lon) => setCoordinates(`${lat.toFixed(6)}, ${lon.toFixed(6)}`)} />

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-gray-600">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: MAP_COLORS.punch.none }} /> Batida dentro</span>
                        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: MAP_COLORS.punch.high }} /> Batida fora</span>
                        <span>{formatInt(punches.length)} batidas de pessoas cadastradas neste local</span>
                        <span className="ml-auto font-bold text-gray-800">
                            {coverage === null ? 'Defina o centro e o raio para ver a cobertura' : `${formatPercent(coverage)} das batidas com GPS ficariam dentro`}
                        </span>
                    </div>
                    {error && <p className="text-xs text-rose-600">{error}</p>}
                </div>

                <div className="flex flex-wrap gap-2 border-t border-gray-100 px-5 py-3">
                    <button onClick={suggest} disabled={punches.length === 0}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40">
                        <Sparkles size={14} /> Sugerir pelas batidas
                    </button>
                    <div className="ml-auto flex gap-2">
                        <button onClick={onCancel} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-600">Cancelar</button>
                        <button onClick={() => void handleSave()} disabled={saving}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1e3a8a] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Salvar cerca
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LocationFenceEditor;
