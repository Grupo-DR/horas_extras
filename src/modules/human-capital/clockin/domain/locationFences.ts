/**
 * Cercas por local de cadastro (mesmo cadastro de "Localizações" da Carol).
 *
 * Ligação batida → cerca: pelo código do local (idêntico na planilha de marcações e na de
 * localizações); se a batida vier sem código, pela descrição normalizada (sem acentos, sem
 * maiúsculas e sem o "- UF" do fim), porque a descrição varia ("São Roque" × "São Roque - SP").
 */
import { ClockinLocationFence, ClockinPunch, ClockinSite } from './clockinTypes';

export type LocationFenceIssue = 'NO_COORDINATES' | 'INVALID_RADIUS';

export const LOCATION_FENCE_ISSUE_LABELS: Record<LocationFenceIssue, string> = {
    NO_COORDINATES: 'Sem coordenadas',
    INVALID_RADIUS: 'Raio inválido',
};

/** Limite do raio aceito (o mesmo do editor de cercas). */
export const MAX_FENCE_RADIUS_METERS = 50_000;

/** Código do local: até 20 caracteres, sem "/" (vira o id do documento no banco). */
export const isValidLocationCode = (code: string): boolean => /^[^/]{1,20}$/.test(code.trim());

/** "01", "1" e " 001 " são o mesmo local. */
export const normalizeLocationCode = (code: string): string => code.trim().replace(/^0+(?=\d)/, '');

const UF_SUFFIX = /[\s,/-]+(ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)$/;

/** "São Roque - SP" → "sao roque"; "Obra Orlandia/SP" → "obra orlandia". */
export const normalizeLocationName = (name: string): string =>
    name
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[.]/g, '')
        .trim()
        .replace(UF_SUFFIX, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

export interface LocationFenceIndex {
    byCode: Map<string, ClockinLocationFence>;
    byName: Map<string, ClockinLocationFence>;
}

export const buildFenceIndex = (fences: ClockinLocationFence[]): LocationFenceIndex => ({
    byCode: new Map(fences.map(f => [normalizeLocationCode(f.code), f])),
    byName: new Map(fences.map(f => [normalizeLocationName(f.name), f])),
});

/** A batida é de pessoa cadastrada neste local? Pelo código; batida sem código, pela descrição. */
export const belongsToLocation = (
    punch: Pick<ClockinPunch, 'locationCode' | 'locationName'>,
    location: Pick<ClockinLocationFence, 'code' | 'name'>
): boolean =>
    punch.locationCode
        ? !!location.code.trim() && normalizeLocationCode(punch.locationCode) === normalizeLocationCode(location.code)
        : !!punch.locationName && normalizeLocationName(punch.locationName) === normalizeLocationName(location.name);

/** Cerca do local de cadastro da batida: pelo código; sem código, pela descrição. */
export const findFenceForPunch = (
    punch: Pick<ClockinPunch, 'locationCode' | 'locationName'>,
    index: LocationFenceIndex
): ClockinLocationFence | null => {
    if (punch.locationCode) return index.byCode.get(normalizeLocationCode(punch.locationCode)) ?? null;
    return punch.locationName ? index.byName.get(normalizeLocationName(punch.locationName)) ?? null : null;
};

export const fenceIssues = (fence: ClockinLocationFence): LocationFenceIssue[] => {
    const issues: LocationFenceIssue[] = [];
    if (fence.lat === null || fence.lon === null) issues.push('NO_COORDINATES');
    if (!(fence.radius > 0 && fence.radius <= MAX_FENCE_RADIUS_METERS)) issues.push('INVALID_RADIUS');
    return issues;
};

/** Círculo da cerca para conferir batidas; null se a cerca estiver incompleta. */
export const fenceSite = (fence: ClockinLocationFence): ClockinSite | null =>
    fenceIssues(fence).length === 0
        ? { name: fence.name, lat: fence.lat as number, lon: fence.lon as number, radius: fence.radius }
        : null;

/** Círculos que valem para a batida (zero ou um), para desenhar no mapa. */
export const sitesForPunch = (punch: Pick<ClockinPunch, 'locationCode' | 'locationName'>, index: LocationFenceIndex): ClockinSite[] => {
    const fence = findFenceForPunch(punch, index);
    const site = fence && fenceSite(fence);
    return site ? [site] : [];
};

/**
 * Coordenadas no campo "Endereço" da Carol: os dois primeiros números decimais
 * ("-20.638520, -47.915528, Singapore" → [-20.638520, -47.915528]). Endereço sem coordenadas → null.
 */
export const coordinatesFromAddress = (address: string): [number, number] | null => {
    const numbers = address.match(/-?\d{1,3}\.\d+/g);
    if (!numbers || numbers.length < 2) return null;
    const [lat, lon] = numbers.slice(0, 2).map(Number);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
    return [lat, lon];
};

// ─── Importação da planilha de localizações da Carol ─────────────────────────

export interface LocationSheetIssue {
    /** Linha na planilha (1 = cabeçalho). */
    row: number;
    message: string;
}

export interface LocationSheetResult {
    fences: ClockinLocationFence[];
    issues: LocationSheetIssue[];
}

const HEADERS = {
    code: 'codigo',
    name: 'descricao do local',
    timezone: 'fuso horario',
    address: 'endereco',
    radius: 'raio',
} as const;

const plain = (value: unknown) =>
    String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Lê a exportação "Localizações" da Carol (Código, Descrição do local, Fuso horário, Endereço,
 * Raio). Locais sem coordenadas entram como cerca incompleta, para serem completados na tela.
 */
export const parseCarolLocations = (rows: unknown[][]): LocationSheetResult => {
    const header = (rows[0] ?? []).map(plain);
    const col = (prefix: string) => header.findIndex(h => h.startsWith(prefix));
    const idx = { code: col(HEADERS.code), name: col(HEADERS.name), timezone: col(HEADERS.timezone), address: col(HEADERS.address), radius: col(HEADERS.radius) };
    if (idx.code < 0 || idx.name < 0 || idx.address < 0 || idx.radius < 0) {
        throw new Error('Planilha fora do formato de Localizações da Carol: faltam as colunas Código, Descrição do local, Endereço ou Raio.');
    }

    const fences: ClockinLocationFence[] = [];
    const issues: LocationSheetIssue[] = [];
    const seen = new Set<string>();
    rows.slice(1).forEach((r, i) => {
        const row = i + 2;
        const code = String(r[idx.code] ?? '').trim();
        if (!code) return;
        if (seen.has(normalizeLocationCode(code))) {
            issues.push({ row, message: `Código ${code} repetido; mantida a primeira ocorrência.` });
            return;
        }
        seen.add(normalizeLocationCode(code));
        const coords = coordinatesFromAddress(String(r[idx.address] ?? ''));
        const radius = Number(String(r[idx.radius] ?? '').replace(',', '.'));
        const fence: ClockinLocationFence = {
            code,
            name: String(r[idx.name] ?? '').trim() || code,
            lat: coords?.[0] ?? null,
            lon: coords?.[1] ?? null,
            radius: Number.isFinite(radius) ? radius : 0,
            ...(idx.timezone >= 0 && r[idx.timezone] ? { timezone: String(r[idx.timezone]).trim() } : {}),
        };
        if (!coords) issues.push({ row, message: `${fence.name}: endereço sem coordenadas ("${String(r[idx.address] ?? '')}"); complete na tela.` });
        if (fenceIssues(fence).includes('INVALID_RADIUS')) issues.push({ row, message: `${fence.name}: raio inválido (${String(r[idx.radius] ?? '')}).` });
        fences.push(fence);
    });
    return { fences, issues };
};
