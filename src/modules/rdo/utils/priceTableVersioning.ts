/**
 * Motor puro de versionamento, vigência, detecção de conflitos e resolução de preços por data do RDO.
 * Todas as telas e cálculos do módulo RDO consultam estas funções para manter consistência total
 * (e replicar exatamente a mesma regra temporal no BigQuery).
 */
import {
  PriceTableActor,
  PriceTableApplyMode,
  PriceTableOriginType,
  PriceTableServiceItem,
  PriceTableVersion,
  PriceTableVersionSummary,
  Project,
  RDOData,
  ServiceItem,
} from '../types';

export const PRICE_TABLE_ORIGIN_LABELS: Record<PriceTableOriginType, string> = {
  ORIGINAL: 'Contrato original',
  ADITIVO: 'Aditivo',
  RENOVACAO: 'Renovação do contrato',
  REAJUSTE: 'Reajuste',
  LEGADO: 'Tabela legada',
};

export const UPLOADABLE_PRICE_TABLE_ORIGINS: Exclude<PriceTableOriginType, 'LEGADO'>[] = [
  'ORIGINAL',
  'ADITIVO',
  'RENOVACAO',
  'REAJUSTE',
];

export const PRICE_TABLE_APPLY_MODE_LABELS: Record<PriceTableApplyMode, string> = {
  FROM_PERIOD: 'A partir do período informado',
  ALL_HISTORY: 'Alteração de todo o histórico',
};

// ─── Datas ISO (UTC-safe) ────────────────────────────────────────────────────

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BR_DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/;

/** Converte "DD/MM/AAAA" ou "AAAA-MM-DD" para "AAAA-MM-DD"; retorna null se inválida. */
export const toIsoDate = (dateStr?: string | null): string | null => {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  if (ISO_DATE_RE.test(trimmed)) return trimmed;
  const match = BR_DATE_RE.exec(trimmed);
  if (!match) return null;
  const d = match[1].padStart(2, '0');
  const m = match[2].padStart(2, '0');
  const y = match[3].length === 2 ? `20${match[3]}` : match[3];
  return `${y}-${m}-${d}`;
};

export const isoToBrDate = (iso?: string | null): string => {
  if (!iso) return '';
  const clean = toIsoDate(iso);
  if (!clean) return iso;
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
};

/** Soma/subtrai dias em uma data ISO "AAAA-MM-DD" usando UTC (sem desvio de fuso). */
export const addDaysIso = (iso: string, deltaDays: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
};

export const formatValidityPeriod = (startDate?: string, endDate?: string): string => {
  const start = isoToBrDate(startDate);
  const end = isoToBrDate(endDate);
  if (start && end) return `${start} a ${end}`;
  if (start) return `A partir de ${start}`;
  if (end) return `Até ${end}`;
  return 'Contrato todo';
};

// ─── Comparação de intervalos (com limites abertos -∞ / +∞) ──────────────────

const cmpStart = (a?: string, b?: string): number => {
  if (!a && !b) return 0;
  if (!a) return -1; // -∞ < qualquer data
  if (!b) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

const cmpEnd = (a?: string, b?: string): number => {
  if (!a && !b) return 0;
  if (!a) return 1; // +∞ > qualquer data
  if (!b) return -1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/** Verifica se [aStart, aEnd] e [bStart, bEnd] têm pelo menos 1 dia em comum. */
export const intervalsOverlap = (
  aStart: string | undefined,
  aEnd: string | undefined,
  bStart: string | undefined,
  bEnd: string | undefined
): boolean => {
  const aStartsBeforeBEnds = !aStart || !bEnd || aStart <= bEnd;
  const bStartsBeforeAEnds = !bStart || !aEnd || bStart <= aEnd;
  return aStartsBeforeBEnds && bStartsBeforeAEnds;
};

export const isIsoDateWithin = (iso: string, startDate?: string, endDate?: string): boolean => {
  if (startDate && iso < startDate) return false;
  if (endDate && iso > endDate) return false;
  return true;
};

// ─── Detecção de conflitos e planejamento de importação ──────────────────────

export type PriceTableConflictAction = 'SUPERSEDE' | 'TRIM_END' | 'TRIM_START' | 'PRECEDENCE_INSIDE';

export interface PriceTableConflict {
  versionId: string;
  versionNumber: number;
  originType: PriceTableOriginType;
  fileName: string;
  currentStartDate?: string;
  currentEndDate?: string;
  action: PriceTableConflictAction;
  resultingStartDate?: string;
  resultingEndDate?: string;
  description: string;
}

const buildConflictForVersion = (
  version: Pick<
    PriceTableVersion,
    'id' | 'versionNumber' | 'originType' | 'fileName' | 'effectiveStartDate' | 'effectiveEndDate'
  >,
  newStart: string | undefined,
  newEnd: string | undefined
): PriceTableConflict | null => {
  const eStart = version.effectiveStartDate;
  const eEnd = version.effectiveEndDate;

  if (!intervalsOverlap(eStart, eEnd, newStart, newEnd)) {
    return null;
  }

  const label = `v${version.versionNumber} (${PRICE_TABLE_ORIGIN_LABELS[version.originType]})`;
  const currentRange = formatValidityPeriod(eStart, eEnd);

  // Caso 1: nova versão cobre 100% da versão existente
  if (cmpStart(newStart, eStart) <= 0 && cmpEnd(newEnd, eEnd) >= 0) {
    return {
      versionId: version.id,
      versionNumber: version.versionNumber,
      originType: version.originType,
      fileName: version.fileName,
      currentStartDate: eStart,
      currentEndDate: eEnd,
      action: 'SUPERSEDE',
      description: `${label} [${currentRange}] será totalmente substituída pelo novo período.`,
    };
  }

  // Caso 2: nova versão começa depois do início da existente e vai até ou além do fim da existente
  if (cmpStart(eStart, newStart) < 0 && cmpEnd(newEnd, eEnd) >= 0 && newStart) {
    const trimmedEnd = addDaysIso(newStart, -1);
    return {
      versionId: version.id,
      versionNumber: version.versionNumber,
      originType: version.originType,
      fileName: version.fileName,
      currentStartDate: eStart,
      currentEndDate: eEnd,
      action: 'TRIM_END',
      resultingStartDate: eStart,
      resultingEndDate: trimmedEnd,
      description: `${label} [${currentRange}] terá sua vigência encerrada em ${isoToBrDate(trimmedEnd)}.`,
    };
  }

  // Caso 3: nova versão começa antes ou junto da existente e termina antes do fim da existente
  if (cmpStart(newStart, eStart) <= 0 && cmpEnd(newEnd, eEnd) < 0 && newEnd) {
    const trimmedStart = addDaysIso(newEnd, 1);
    return {
      versionId: version.id,
      versionNumber: version.versionNumber,
      originType: version.originType,
      fileName: version.fileName,
      currentStartDate: eStart,
      currentEndDate: eEnd,
      action: 'TRIM_START',
      resultingStartDate: trimmedStart,
      resultingEndDate: eEnd,
      description: `${label} [${currentRange}] passará a valer a partir de ${isoToBrDate(trimmedStart)}.`,
    };
  }

  // Caso 4: nova versão está estritamente contida no meio da versão existente
  return {
    versionId: version.id,
    versionNumber: version.versionNumber,
    originType: version.originType,
    fileName: version.fileName,
    currentStartDate: eStart,
    currentEndDate: eEnd,
    action: 'PRECEDENCE_INSIDE',
    resultingStartDate: eStart,
    resultingEndDate: eEnd,
    description: `${label} [${currentRange}] continuará ativa fora desse intervalo; entre ${formatValidityPeriod(newStart, newEnd)}, valerá a nova tabela.`,
  };
};

/**
 * Identifica versões ativas que conflitam com o período informado no modo "preservar histórico".
 * No modo ALL_HISTORY não há conflito de datas (todas as versões anteriores são substituídas).
 */
export const detectPriceTableConflicts = (params: {
  existingVersions: PriceTableVersion[];
  legacyServices?: ServiceItem[];
  startDate?: string;
  endDate?: string;
  applyMode: PriceTableApplyMode;
}): PriceTableConflict[] => {
  const { existingVersions, legacyServices = [], startDate, endDate, applyMode } = params;
  if (applyMode === 'ALL_HISTORY') return [];

  const cleanStart = startDate ? toIsoDate(startDate) ?? undefined : undefined;
  const cleanEnd = endDate ? toIsoDate(endDate) ?? undefined : undefined;

  const active = existingVersions
    .filter(v => v.status === 'ACTIVE')
    .sort((a, b) => a.versionNumber - b.versionNumber);

  const conflicts: PriceTableConflict[] = [];

  // Obra legada sem versões ainda: preservará a tabela antiga até o dia anterior ao novo início.
  if (existingVersions.length === 0 && legacyServices.length > 0 && cleanStart) {
    const legacyConflict = buildConflictForVersion(
      {
        id: '__legacy__',
        versionNumber: 1,
        originType: 'LEGADO',
        fileName: 'Tabela anterior da obra',
        effectiveStartDate: undefined,
        effectiveEndDate: undefined,
      },
      cleanStart,
      cleanEnd
    );
    if (legacyConflict) conflicts.push(legacyConflict);
    return conflicts;
  }

  for (const v of active) {
    const c = buildConflictForVersion(v, cleanStart, cleanEnd);
    if (c) conflicts.push(c);
  }
  return conflicts;
};

export interface PlanPriceTableImportInput {
  projectId: string;
  existingVersions: PriceTableVersion[];
  legacyServices?: ServiceItem[];
  newVersionId: string;
  legacyVersionId?: string;
  originType: Exclude<PriceTableOriginType, 'LEGADO'>;
  referenceNote?: string;
  fileName: string;
  source: string;
  startDate?: string;
  endDate?: string;
  applyMode: PriceTableApplyMode;
  items: PriceTableServiceItem[];
  actor: PriceTableActor;
  nowIso?: string;
}

export interface PriceTableImportPlan {
  newVersion: PriceTableVersion;
  /** Versão legada criada automaticamente quando a obra tinha `project.services` sem histórico. */
  createdLegacyVersion?: PriceTableVersion;
  /** Versões existentes que tiveram status ou vigência efetiva ajustados. */
  updatedVersions: PriceTableVersion[];
  /** Lista completa final de versões da obra (para atualizar a store imediatamente). */
  allVersions: PriceTableVersion[];
  conflicts: PriceTableConflict[];
}

export const toVersionSummary = (v: PriceTableVersion): PriceTableVersionSummary => ({
  id: v.id,
  versionNumber: v.versionNumber,
  originType: v.originType,
  referenceNote: v.referenceNote,
  fileName: v.fileName,
  source: v.source,
  applyMode: v.applyMode,
  importedStartDate: v.importedStartDate,
  importedEndDate: v.importedEndDate,
  effectiveStartDate: v.effectiveStartDate,
  effectiveEndDate: v.effectiveEndDate,
  status: v.status,
  importedAt: v.importedAt,
  importedBy: v.importedBy,
  itemCount: v.itemCount,
});

const deduplicateLegacyServices = (services: ServiceItem[]): PriceTableServiceItem[] => {
  const map = new Map<string, PriceTableServiceItem>();
  for (const s of services) {
    const code = String(s.code ?? '').trim();
    if (!code || code.toLowerCase() === 'undefined' || code.toLowerCase() === 'null') continue;
    map.set(code, {
      code,
      scope: String(s.scope ?? '').trim(),
      unit: String(s.unit ?? '').trim(),
      value: Number.isFinite(s.value) ? s.value : 0,
    });
  }
  return Array.from(map.values());
};

/**
 * Monta o plano completo e imutável de importação de uma nova versão da tabela de preços.
 * Não muta os objetos de entrada.
 */
export const planPriceTableImport = (input: PlanPriceTableImportInput): PriceTableImportPlan => {
  const {
    projectId,
    existingVersions,
    legacyServices = [],
    newVersionId,
    legacyVersionId,
    originType,
    referenceNote,
    fileName,
    source,
    applyMode,
    items,
    actor,
  } = input;

  const nowIso = input.nowIso ?? new Date().toISOString();
  const cleanStart = input.startDate ? toIsoDate(input.startDate) ?? undefined : undefined;
  const cleanEnd = input.endDate ? toIsoDate(input.endDate) ?? undefined : undefined;

  if (items.length === 0) {
    throw new Error('Nenhum serviço válido encontrado na planilha.');
  }
  if (applyMode === 'FROM_PERIOD' && !cleanStart) {
    throw new Error('Informe a data inicial de vigência.');
  }
  if (cleanStart && cleanEnd && cleanEnd < cleanStart) {
    throw new Error('A data final de vigência não pode ser anterior à data inicial.');
  }

  const workingVersions: PriceTableVersion[] = existingVersions.map(v => ({ ...v }));
  let createdLegacyVersion: PriceTableVersion | undefined;

  // Se a obra possuía tabela legada sem histórico de versões, cria v1 Legado para preservar auditoria/histórico.
  const cleanLegacyItems = existingVersions.length === 0 ? deduplicateLegacyServices(legacyServices) : [];
  if (cleanLegacyItems.length > 0) {
    createdLegacyVersion = {
      id: legacyVersionId ?? `${projectId}_legacy_v1`,
      projectId,
      versionNumber: 1,
      originType: 'LEGADO',
      referenceNote: 'Migrada automaticamente antes do primeiro upload versionado',
      fileName: 'Tabela anterior da obra',
      source: 'Tabela anterior',
      applyMode: 'FROM_PERIOD',
      importedStartDate: undefined,
      importedEndDate: undefined,
      effectiveStartDate: undefined,
      effectiveEndDate: undefined,
      status: 'ACTIVE',
      importedAt: nowIso,
      importedBy: actor,
      itemCount: cleanLegacyItems.length,
      items: cleanLegacyItems,
    };
  }

  const maxExistingNumber = Math.max(
    0,
    ...workingVersions.map(v => v.versionNumber),
    createdLegacyVersion ? createdLegacyVersion.versionNumber : 0
  );

  const newVersion: PriceTableVersion = {
    id: newVersionId,
    projectId,
    versionNumber: maxExistingNumber + 1,
    originType,
    referenceNote: referenceNote?.trim() || undefined,
    fileName,
    source,
    applyMode,
    importedStartDate: cleanStart,
    importedEndDate: cleanEnd,
    effectiveStartDate: cleanStart,
    effectiveEndDate: cleanEnd,
    status: 'ACTIVE',
    importedAt: nowIso,
    importedBy: actor,
    itemCount: items.length,
    items,
  };

  const updatedVersions: PriceTableVersion[] = [];
  const conflicts: PriceTableConflict[] = [];

  const applyUpdate = (target: PriceTableVersion, patch: Partial<PriceTableVersion>, isLegacyNew: boolean) => {
    Object.assign(target, patch);
    if (!isLegacyNew) {
      updatedVersions.push(target);
    }
  };

  const targets: { version: PriceTableVersion; isLegacyNew: boolean }[] = [
    ...workingVersions.map(version => ({ version, isLegacyNew: false })),
    ...(createdLegacyVersion ? [{ version: createdLegacyVersion, isLegacyNew: true }] : []),
  ];

  if (applyMode === 'ALL_HISTORY') {
    for (const { version, isLegacyNew } of targets) {
      if (version.status !== 'ACTIVE') continue;
      applyUpdate(
        version,
        {
          status: 'SUPERSEDED',
          supersededAt: nowIso,
          supersededByVersionId: newVersion.id,
        },
        isLegacyNew
      );
    }
  } else {
    for (const { version, isLegacyNew } of targets) {
      if (version.status !== 'ACTIVE') continue;
      const conflict = buildConflictForVersion(version, cleanStart, cleanEnd);
      if (!conflict) continue;
      conflicts.push(conflict);

      if (conflict.action === 'SUPERSEDE') {
        applyUpdate(
          version,
          {
            status: 'SUPERSEDED',
            supersededAt: nowIso,
            supersededByVersionId: newVersion.id,
          },
          isLegacyNew
        );
      } else if (conflict.action === 'TRIM_END') {
        applyUpdate(version, { effectiveEndDate: conflict.resultingEndDate }, isLegacyNew);
      } else if (conflict.action === 'TRIM_START') {
        applyUpdate(version, { effectiveStartDate: conflict.resultingStartDate }, isLegacyNew);
      }
      // PRECEDENCE_INSIDE: mantém ativa; resolveVersionForDate prioriza o maior versionNumber.
    }
  }

  const allVersions = [
    ...workingVersions,
    ...(createdLegacyVersion ? [createdLegacyVersion] : []),
    newVersion,
  ].sort((a, b) => b.versionNumber - a.versionNumber);

  return {
    newVersion,
    createdLegacyVersion,
    updatedVersions,
    allVersions,
    conflicts,
  };
};

// ─── Consulta e resolução temporal de preços ─────────────────────────────────

export const hasProjectPriceTable = (project?: Project | null): boolean => {
  if (!project) return false;
  if ((project.priceTableVersions?.length ?? 0) > 0) return true;
  return (project.services?.length ?? 0) > 0;
};

export const getActivePriceTableVersions = (project?: Project | null): PriceTableVersion[] => {
  if (!project?.priceTableVersions?.length) return [];
  return project.priceTableVersions
    .filter(v => v.status === 'ACTIVE')
    .sort((a, b) => b.versionNumber - a.versionNumber);
};

export const getLatestPriceTableVersion = (project?: Project | null): PriceTableVersion | null => {
  const active = getActivePriceTableVersions(project);
  if (active.length > 0) return active[0];
  if (!project?.priceTableVersions?.length) return null;
  return [...project.priceTableVersions].sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null;
};

export const getProjectPriceTableItemCount = (project?: Project | null): number => {
  if (!project) return 0;
  const latest = getLatestPriceTableVersion(project);
  if (latest) return latest.itemCount;
  if (project.latestPriceTableMeta) return project.latestPriceTableMeta.itemCount;
  return project.services?.length ?? 0;
};

/**
 * Encontra a versão ATIVA vigente para uma data de RDO (prioriza maior versionNumber em sobreposições internas).
 * Retorna null se a obra tem versões e a data não está coberta por nenhuma versão ativa (fora de vigência).
 */
export const resolveVersionForDate = (project: Project, dateStr?: string): PriceTableVersion | null => {
  const active = getActivePriceTableVersions(project);
  if (active.length === 0) return null;
  const iso = toIsoDate(dateStr);
  if (!iso) return null;
  return active.find(v => isIsoDateWithin(iso, v.effectiveStartDate, v.effectiveEndDate)) ?? null;
};

export interface ResolvedServicePrice {
  service: ServiceItem | undefined;
  version: PriceTableVersion | null;
  /** True quando a obra possui vigências definidas e a data do RDO está fora de todas elas. */
  outOfValidity: boolean;
}

const toServiceItem = (item: PriceTableServiceItem, version: PriceTableVersion): ServiceItem => ({
  code: item.code,
  scope: item.scope,
  unit: item.unit,
  value: item.value,
  startDate: version.effectiveStartDate,
  endDate: version.effectiveEndDate,
});

/**
 * Resolve o serviço/preço para um código na data de um RDO.
 * - Obra versionada: usa a versão ativa vigente na data; fora de vigência retorna undefined + outOfValidity=true.
 * - Obra legada (sem `priceTableVersions`): respeita startDate/endDate do item se existirem; sem datas vale para o contrato todo.
 */
export const resolveServiceForDate = (
  project: Project | undefined | null,
  code: string,
  dateStr?: string
): ResolvedServicePrice => {
  if (!project) return { service: undefined, version: null, outOfValidity: false };
  const cleanCode = code.trim();
  if (!cleanCode) return { service: undefined, version: null, outOfValidity: false };

  // Caminho versionado (fonte oficial)
  if ((project.priceTableVersions?.length ?? 0) > 0) {
    if (!dateStr) {
      const latest = getLatestPriceTableVersion(project);
      if (!latest) return { service: undefined, version: null, outOfValidity: true };
      const found = latest.items.find(i => i.code.trim() === cleanCode);
      return {
        service: found ? toServiceItem(found, latest) : undefined,
        version: latest,
        outOfValidity: false,
      };
    }

    const version = resolveVersionForDate(project, dateStr);
    if (!version) {
      return { service: undefined, version: null, outOfValidity: true };
    }
    const found = version.items.find(i => i.code.trim() === cleanCode);
    return {
      service: found ? toServiceItem(found, version) : undefined,
      version,
      outOfValidity: false,
    };
  }

  // Caminho legado (obras que ainda não fizeram nenhum upload versionado)
  const services = project.services ?? [];
  if (services.length === 0) return { service: undefined, version: null, outOfValidity: false };

  const matchingCode = services.filter(s => s.code.trim() === cleanCode);
  if (matchingCode.length === 0) return { service: undefined, version: null, outOfValidity: false };

  const iso = toIsoDate(dateStr);
  if (!iso) {
    return { service: matchingCode[matchingCode.length - 1], version: null, outOfValidity: false };
  }

  // Percorre do mais recente para o mais antigo para priorizar registros inseridos por último.
  for (let i = matchingCode.length - 1; i >= 0; i--) {
    const s = matchingCode[i];
    if (isIsoDateWithin(iso, toIsoDate(s.startDate) ?? undefined, toIsoDate(s.endDate) ?? undefined)) {
      return { service: s, version: null, outOfValidity: false };
    }
  }

  return { service: undefined, version: null, outOfValidity: true };
};

export interface RdoPricingEvaluation {
  total: number;
  version: PriceTableVersion | null;
  outOfValidity: boolean;
  missingCodes: string[];
}

/** Calcula o valor financeiro de um RDO na sua data, sinalizando se ficou fora da vigência de preços. */
export const evaluateRdoPricing = (rdo: RDOData, project?: Project | null): RdoPricingEvaluation => {
  if (!project || !hasProjectPriceTable(project)) {
    return { total: 0, version: null, outOfValidity: false, missingCodes: [] };
  }

  const isVersioned = (project.priceTableVersions?.length ?? 0) > 0;
  if (isVersioned) {
    const version = resolveVersionForDate(project, rdo.date);
    if (!version) {
      return { total: 0, version: null, outOfValidity: true, missingCodes: [] };
    }

    const byCode = new Map<string, PriceTableServiceItem>();
    for (const item of version.items) {
      byCode.set(item.code.trim(), item);
    }

    let total = 0;
    const missingCodes: string[] = [];
    for (const act of rdo.activities ?? []) {
      if (!act.code || !act.quantity) continue;
      const item = byCode.get(act.code.trim());
      if (item) {
        total += item.value * act.quantity;
      } else {
        missingCodes.push(act.code.trim());
      }
    }
    return { total, version, outOfValidity: false, missingCodes };
  }

  // Legado
  let total = 0;
  let anyOutOfValidity = false;
  const missingCodes: string[] = [];
  for (const act of rdo.activities ?? []) {
    if (!act.code || !act.quantity) continue;
    const resolved = resolveServiceForDate(project, act.code, rdo.date);
    if (resolved.service) {
      total += resolved.service.value * act.quantity;
    } else if (resolved.outOfValidity) {
      anyOutOfValidity = true;
    } else {
      missingCodes.push(act.code.trim());
    }
  }
  return { total, version: null, outOfValidity: anyOutOfValidity && total === 0, missingCodes };
};

/**
 * Retorna a lista deduplicada de serviços aplicável a uma data (para selects de edição de RDO).
 * Se a data estiver fora de vigência ou vazia, usa a versão mais recente ativa como catálogo de códigos.
 */
export const getServicesForDate = (project?: Project | null, dateStr?: string): ServiceItem[] => {
  if (!project) return [];

  if ((project.priceTableVersions?.length ?? 0) > 0) {
    const version = (dateStr ? resolveVersionForDate(project, dateStr) : null) ?? getLatestPriceTableVersion(project);
    if (!version) return [];
    return version.items.map(item => toServiceItem(item, version));
  }

  return getDeduplicatedProjectServices(project);
};

/**
 * Retorna cada código único da obra uma única vez (priorizando a versão ativa mais recente).
 * Usado pela IA do RDO Vale (antes de saber a data do PDF) para evitar códigos duplicados no prompt.
 */
export const getDeduplicatedProjectServices = (project?: Project | null): ServiceItem[] => {
  if (!project) return [];

  if ((project.priceTableVersions?.length ?? 0) > 0) {
    const byCode = new Map<string, ServiceItem>();
    const active = getActivePriceTableVersions(project); // mais recente primeiro
    for (const version of active) {
      for (const item of version.items) {
        const key = item.code.trim();
        if (!byCode.has(key)) {
          byCode.set(key, toServiceItem(item, version));
        }
      }
    }
    return Array.from(byCode.values());
  }

  const byCode = new Map<string, ServiceItem>();
  for (const s of project.services ?? []) {
    const key = s.code.trim();
    if (!key) continue;
    byCode.set(key, s);
  }
  return Array.from(byCode.values());
};

/**
 * Achata todas as versões ativas em `ServiceItem[]` (mais recentes primeiro) com suas vigências efetivas,
 * compatível com motores legados como Inteligência Contratual.
 */
export const flattenActiveVersionServices = (project?: Project | null): ServiceItem[] => {
  if (!project) return [];
  if ((project.priceTableVersions?.length ?? 0) > 0) {
    const active = getActivePriceTableVersions(project); // versionNumber DESC
    return active.flatMap(v => v.items.map(item => toServiceItem(item, v)));
  }
  return project.services ?? [];
};
