import { db } from '@/services/firebaseConfig';
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, setDoc, Timestamp, where, writeBatch } from 'firebase/firestore';
import { Scope } from '../../../iam/types';
import { UserProfile } from '../../types';
import { getScopedDocs, writeAudit } from '../../services/firestoreCH';
import { getCCRegional } from '../../data/ccMaster';
import { ClockinCostCenterMapping, ClockinImportMeta, ClockinLocationFence, ClockinPunch } from '../domain/clockinTypes';

/**
 * Persistência da Auditoria de Ponto.
 *
 * hc_clockin_days/{data}_{cc}: todas as batidas de um CC em um dia, num array.
 *   Um mês (~15 mil batidas) vira ~600 documentos em vez de 15 mil — leitura
 *   barata e escopo por CC/regional nas regras do Firestore.
 * hc_clockin_imports/{importId}: histórico dos uploads.
 * hc_clockin_locations/{código}: cercas por local de cadastro (mesmo cadastro de Localizações da Carol).
 * hc_clockin_cc_map/{CC da Carol}: ajustes do de-para CC da Carol → CC do Capital Humano.
 */
const COL_DAYS = 'hc_clockin_days';
const COL_IMPORTS = 'hc_clockin_imports';
const COL_LOCATIONS = 'hc_clockin_locations';
const COL_CC_MAP = 'hc_clockin_cc_map';

/** Margem para o limite de 1 MB por documento (~1 KB por batida). */
const MAX_PUNCHES_PER_DOC = 800;
const BATCH_SIZE = 100;
const MAX_BATCH_BYTES = 4_000_000;

interface ClockinDayDoc {
    date: string;
    costCenter: string;
    regional: string;
    punches: ClockinPunch[];
    importId: string;
    updatedAt?: unknown;
    updatedBy?: string;
}

/** Firestore não aceita undefined. */
const stripUndefined = <T extends object>(obj: T): T =>
    Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

const dayDocId = (date: string, costCenter: string) => `${date}_${costCenter || 'SEM_CC'}`;

export interface SaveClockinProgress {
    done: number;
    total: number;
}

/**
 * Grava as batidas importadas. Reimportar o mesmo período não duplica: as
 * batidas de cada dia/CC são unidas às já gravadas pelo id da batida.
 */
export const saveClockinPunches = async (
    punches: ClockinPunch[],
    meta: ClockinImportMeta,
    user: UserProfile,
    onProgress?: (progress: SaveClockinProgress) => void
): Promise<{ newPunches: number }> => {
    const groups = new Map<string, ClockinPunch[]>();
    punches.forEach(p => {
        const id = dayDocId(p.date, p.costCenter);
        const list = groups.get(id);
        if (list) list.push(p);
        else groups.set(id, [p]);
    });

    const existing = await getScopedDocs<ClockinDayDoc & { _id?: string }>(COL_DAYS, { type: 'ALL' }, 'costCenter', [
        where('date', '>=', meta.periodStart),
        where('date', '<=', meta.periodEnd)
    ]);
    const existingById = new Map(existing.map(d => [dayDocId(d.date, d.costCenter), d]));

    let newPunches = 0;
    const docs = Array.from(groups.entries()).map(([id, list]) => {
        const previous = existingById.get(id)?.punches || [];
        const merged = new Map(previous.map(p => [p.id, p]));
        list.forEach(p => {
            if (!merged.has(p.id)) newPunches++;
            merged.set(p.id, p);
        });
        const all = Array.from(merged.values()).sort((a, b) => a.punchedAt.localeCompare(b.punchedAt));
        if (all.length > MAX_PUNCHES_PER_DOC) {
            throw new Error(`O CC ${list[0].costCenter} tem ${all.length} batidas em ${list[0].date}, acima do limite de ${MAX_PUNCHES_PER_DOC} por dia.`);
        }
        return { id, data: { date: list[0].date, costCenter: list[0].costCenter, regional: getCCRegional(list[0].costCenter), punches: all.map(stripUndefined) } };
    });

    // Lotes limitados por quantidade e por tamanho (requisição do Firestore ≤ 10 MB).
    const batches: Array<typeof docs> = [];
    let current: typeof docs = [];
    let currentBytes = 0;
    docs.forEach(entry => {
        const bytes = JSON.stringify(entry.data).length;
        if (current.length > 0 && (current.length >= BATCH_SIZE || currentBytes + bytes > MAX_BATCH_BYTES)) {
            batches.push(current);
            current = [];
            currentBytes = 0;
        }
        current.push(entry);
        currentBytes += bytes;
    });
    if (current.length) batches.push(current);

    let done = 0;
    for (const group of batches) {
        const batch = writeBatch(db);
        group.forEach(({ id, data }) => {
            batch.set(doc(db, COL_DAYS, id), {
                ...data,
                importId: meta.importId,
                updatedAt: Timestamp.now(),
                updatedBy: user.email
            });
        });
        await batch.commit();
        done += group.length;
        onProgress?.({ done, total: docs.length });
    }

    await setDoc(doc(db, COL_IMPORTS, meta.importId), { ...meta, newPunches, createdAt: Timestamp.now() });
    await writeAudit('CLOCKIN_IMPORT', { ...meta, newPunches, dayDocs: docs.length }, user);
    return { newPunches };
};

/** Batidas do período (YYYY-MM-DD, inclusivo) dentro do escopo do usuário. */
export const getClockinPunches = async (startDate: string, endDate: string, scope?: Scope): Promise<ClockinPunch[]> => {
    const days = await getScopedDocs<ClockinDayDoc>(COL_DAYS, scope, 'costCenter', [
        where('date', '>=', startDate),
        where('date', '<=', endDate)
    ]);
    return days.flatMap(d => d.punches || []).sort((a, b) => a.punchedAt.localeCompare(b.punchedAt));
};

export const getClockinImports = async (max = 20): Promise<Array<ClockinImportMeta & { newPunches?: number }>> => {
    const snapshot = await getDocs(query(collection(db, COL_IMPORTS), orderBy('uploadedAt', 'desc'), limit(max)));
    return snapshot.docs.map(d => d.data() as ClockinImportMeta & { newPunches?: number });
};

/** Documento da cerca: sem campos vazios (o Firestore não aceita undefined). */
const toFenceDoc = (fence: ClockinLocationFence, user: UserProfile): ClockinLocationFence => stripUndefined({
    code: fence.code.trim(),
    name: fence.name.trim() || fence.code.trim(),
    lat: fence.lat,
    lon: fence.lon,
    radius: fence.radius,
    timezone: fence.timezone,
    updatedAt: new Date().toISOString(),
    updatedBy: user.email,
});

/** O código do local é o id do documento (validado na tela: sem "/"). */
const fenceDocId = (code: string) => code.trim();

export const getLocationFences = async (): Promise<ClockinLocationFence[]> => {
    const snapshot = await getDocs(collection(db, COL_LOCATIONS));
    return snapshot.docs
        .map(d => d.data() as ClockinLocationFence)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
};

/** Cria ou atualiza a cerca de um local. `previousCode` permite trocar o código de uma cerca existente. */
export const saveLocationFence = async (
    fence: ClockinLocationFence, user: UserProfile, previousCode?: string
): Promise<ClockinLocationFence> => {
    const record = toFenceDoc(fence, user);
    const batch = writeBatch(db);
    batch.set(doc(db, COL_LOCATIONS, fenceDocId(record.code)), record);
    if (previousCode && fenceDocId(previousCode) !== fenceDocId(record.code)) {
        batch.delete(doc(db, COL_LOCATIONS, fenceDocId(previousCode)));
    }
    await batch.commit();
    await writeAudit('CLOCKIN_FENCE_UPDATE', { code: record.code, name: record.name, radius: record.radius }, user);
    return record;
};

export const deleteLocationFence = async (code: string, user: UserProfile): Promise<void> => {
    await deleteDoc(doc(db, COL_LOCATIONS, fenceDocId(code)));
    await writeAudit('CLOCKIN_FENCE_DELETE', { code }, user);
};

/** Grava as cercas lidas da planilha de Localizações (substitui as de mesmo código). */
export const importLocationFences = async (
    fences: ClockinLocationFence[], fileName: string, user: UserProfile
): Promise<ClockinLocationFence[]> => {
    const records = fences.map(f => toFenceDoc(f, user));
    for (let i = 0; i < records.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        records.slice(i, i + BATCH_SIZE).forEach(r => batch.set(doc(db, COL_LOCATIONS, fenceDocId(r.code)), r));
        await batch.commit();
    }
    await writeAudit('CLOCKIN_FENCE_IMPORT', { fileName, fences: records.length }, user);
    return records;
};

// ─── De-para de centros de custo (Carol → Capital Humano) ────────────────────

export const getCostCenterMappings = async (): Promise<ClockinCostCenterMapping[]> => {
    const snapshot = await getDocs(collection(db, COL_CC_MAP));
    return snapshot.docs.map(d => d.data() as ClockinCostCenterMapping);
};

export const saveCostCenterMapping = async (
    carolCode: string, costCenter: string, user: UserProfile
): Promise<ClockinCostCenterMapping> => {
    const record: ClockinCostCenterMapping = {
        carolCode, costCenter, updatedAt: new Date().toISOString(), updatedBy: user.email,
    };
    await setDoc(doc(db, COL_CC_MAP, carolCode), record);
    await writeAudit('CLOCKIN_CC_MAP_UPDATE', { carolCode, costCenter }, user);
    return record;
};

/** Remove o ajuste: o CC da Carol volta a usar o de-para padrão. */
export const deleteCostCenterMapping = async (carolCode: string, user: UserProfile): Promise<void> => {
    await deleteDoc(doc(db, COL_CC_MAP, carolCode));
    await writeAudit('CLOCKIN_CC_MAP_RESET', { carolCode }, user);
};
