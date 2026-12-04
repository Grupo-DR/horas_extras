import { describe, expect, it } from 'vitest';
import { PriceTableActor, PriceTableVersion, Project, RDOData } from '../types';
import {
  addDaysIso,
  detectPriceTableConflicts,
  evaluateRdoPricing,
  formatValidityPeriod,
  getDeduplicatedProjectServices,
  getServicesForDate,
  planPriceTableImport,
  resolveServiceForDate,
  resolveVersionForDate,
  toIsoDate,
} from './priceTableVersioning';

const ACTOR: PriceTableActor = {
  uid: 'user-1',
  name: 'Antonio Augusto',
  email: 'antonio@grupodr.com.br',
};

const makeVersion = (overrides: Partial<PriceTableVersion>): PriceTableVersion => ({
  id: 'v1',
  projectId: 'proj-1',
  versionNumber: 1,
  originType: 'ORIGINAL',
  fileName: 'pq_v1.xlsx',
  source: 'PQ Vale',
  applyMode: 'FROM_PERIOD',
  importedStartDate: '2026-01-01',
  importedEndDate: '2026-02-10',
  effectiveStartDate: '2026-01-01',
  effectiveEndDate: '2026-02-10',
  status: 'ACTIVE',
  importedAt: '2026-01-01T10:00:00.000Z',
  importedBy: ACTOR,
  itemCount: 2,
  items: [
    { code: '01.01', scope: 'Roçada', unit: 'm²', value: 10 },
    { code: '01.02', scope: 'Limpeza de valeta', unit: 'm', value: 25 },
  ],
  ...overrides,
});

const makeProject = (overrides: Partial<Project> = {}): Project => ({
  id: 'proj-1',
  name: '3044.02 - Obra Teste',
  createdAt: '2026-01-01T00:00:00.000Z',
  services: [],
  ...overrides,
});

const makeRdo = (date: string, activities: RDOData['activities']): RDOData => ({
  id: `rdo-${date}`,
  projectId: 'proj-1',
  teamId: 'team-1',
  date,
  workforce: [],
  equipment: [],
  activities,
  occurrences: [],
});

describe('priceTableVersioning', () => {
  it('converts dates safely and adds days in UTC without DST drift', () => {
    expect(toIsoDate('05/02/2026')).toBe('2026-02-05');
    expect(toIsoDate('2026-02-05')).toBe('2026-02-05');
    expect(addDaysIso('2026-02-01', -1)).toBe('2026-01-31');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysIso('2024-03-01', -1)).toBe('2024-02-29');
    expect(formatValidityPeriod('2026-01-01', '2026-02-10')).toBe('01/01/2026 a 10/02/2026');
    expect(formatValidityPeriod('2026-02-11', undefined)).toBe('A partir de 11/02/2026');
    expect(formatValidityPeriod(undefined, undefined)).toBe('Contrato todo');
  });

  it('preserves history when a non-overlapping v2 starts after v1 ends', () => {
    const v1 = makeVersion({});
    const conflicts = detectPriceTableConflicts({
      existingVersions: [v1],
      startDate: '2026-02-11',
      endDate: undefined,
      applyMode: 'FROM_PERIOD',
    });
    expect(conflicts).toHaveLength(0);

    const plan = planPriceTableImport({
      projectId: 'proj-1',
      existingVersions: [v1],
      newVersionId: 'v2',
      originType: 'REAJUSTE',
      referenceNote: 'IPCA 2026',
      fileName: 'pq_v2.xlsx',
      source: 'PQ Vale',
      startDate: '2026-02-11',
      applyMode: 'FROM_PERIOD',
      items: [{ code: '01.01', scope: 'Roçada', unit: 'm²', value: 12 }],
      actor: ACTOR,
      nowIso: '2026-02-11T09:00:00.000Z',
    });

    expect(plan.conflicts).toHaveLength(0);
    expect(plan.updatedVersions).toHaveLength(0);
    expect(plan.newVersion.versionNumber).toBe(2);

    const project = makeProject({ priceTableVersions: plan.allVersions });

    // RDO em 10/02/2026 usa v1 (R$ 10)
    const oldEval = evaluateRdoPricing(makeRdo('10/02/2026', [{ description: 'Roçada', status: 'DONE', code: '01.01', quantity: 5 }]), project);
    expect(oldEval.total).toBe(50);
    expect(oldEval.version?.versionNumber).toBe(1);
    expect(oldEval.outOfValidity).toBe(false);

    // RDO em 11/02/2026 usa v2 (R$ 12)
    const newEval = evaluateRdoPricing(makeRdo('11/02/2026', [{ description: 'Roçada', status: 'DONE', code: '01.01', quantity: 5 }]), project);
    expect(newEval.total).toBe(60);
    expect(newEval.version?.versionNumber).toBe(2);
    expect(newEval.outOfValidity).toBe(false);
  });

  it('detects overlap and trims v1 effectiveEndDate while keeping importedEndDate for audit', () => {
    const v1 = makeVersion({ effectiveStartDate: '2026-01-01', effectiveEndDate: '2026-02-10' });

    const conflicts = detectPriceTableConflicts({
      existingVersions: [v1],
      startDate: '2026-02-05',
      endDate: '2026-12-31',
      applyMode: 'FROM_PERIOD',
    });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].action).toBe('TRIM_END');
    expect(conflicts[0].resultingEndDate).toBe('2026-02-04');

    const plan = planPriceTableImport({
      projectId: 'proj-1',
      existingVersions: [v1],
      newVersionId: 'v2',
      originType: 'ADITIVO',
      referenceNote: 'TA 01',
      fileName: 'pq_ta01.xlsx',
      source: 'PQ Vale',
      startDate: '2026-02-05',
      endDate: '2026-12-31',
      applyMode: 'FROM_PERIOD',
      items: [{ code: '01.01', scope: 'Roçada', unit: 'm²', value: 15 }],
      actor: ACTOR,
    });

    const trimmedV1 = plan.allVersions.find(v => v.id === 'v1')!;
    expect(trimmedV1.importedEndDate).toBe('2026-02-10'); // auditoria intacta
    expect(trimmedV1.effectiveEndDate).toBe('2026-02-04'); // vigência efetiva recortada
    expect(trimmedV1.status).toBe('ACTIVE');

    const project = makeProject({ priceTableVersions: plan.allVersions });
    expect(resolveServiceForDate(project, '01.01', '04/02/2026').service?.value).toBe(10);
    expect(resolveServiceForDate(project, '01.01', '05/02/2026').service?.value).toBe(15);
  });

  it('supersedes v1 when v2 completely covers v1 or when ALL_HISTORY is selected', () => {
    const v1 = makeVersion({ effectiveStartDate: '2026-01-01', effectiveEndDate: '2026-02-10' });

    const planAll = planPriceTableImport({
      projectId: 'proj-1',
      existingVersions: [v1],
      newVersionId: 'v2',
      originType: 'ORIGINAL',
      fileName: 'pq_corrigida.xlsx',
      source: 'PQ Vale',
      startDate: '2026-01-01',
      applyMode: 'ALL_HISTORY',
      items: [{ code: '01.01', scope: 'Roçada', unit: 'm²', value: 18 }],
      actor: ACTOR,
    });

    const supersededV1 = planAll.allVersions.find(v => v.id === 'v1')!;
    expect(supersededV1.status).toBe('SUPERSEDED');
    expect(supersededV1.supersededByVersionId).toBe('v2');

    const project = makeProject({ priceTableVersions: planAll.allVersions });
    expect(resolveServiceForDate(project, '01.01', '15/01/2026').service?.value).toBe(18);
  });

  it('zeros RDO outside any active validity window and marks outOfValidity=true', () => {
    const v1 = makeVersion({ effectiveStartDate: '2026-01-10', effectiveEndDate: '2026-02-10' });
    const project = makeProject({ priceTableVersions: [v1] });

    const before = evaluateRdoPricing(makeRdo('05/01/2026', [{ description: 'Roçada', status: 'DONE', code: '01.01', quantity: 10 }]), project);
    expect(before.total).toBe(0);
    expect(before.outOfValidity).toBe(true);
    expect(before.version).toBeNull();

    const after = evaluateRdoPricing(makeRdo('15/02/2026', [{ description: 'Roçada', status: 'DONE', code: '01.01', quantity: 10 }]), project);
    expect(after.total).toBe(0);
    expect(after.outOfValidity).toBe(true);
  });

  it('handles PRECEDENCE_INSIDE when a new short period sits inside an existing version', () => {
    const v1 = makeVersion({ effectiveStartDate: '2026-01-01', effectiveEndDate: '2026-12-31' });
    const plan = planPriceTableImport({
      projectId: 'proj-1',
      existingVersions: [v1],
      newVersionId: 'v2',
      originType: 'ADITIVO',
      fileName: 'especial.xlsx',
      source: 'PQ Vale',
      startDate: '2026-03-01',
      endDate: '2026-03-15',
      applyMode: 'FROM_PERIOD',
      items: [{ code: '01.01', scope: 'Roçada', unit: 'm²', value: 20 }],
      actor: ACTOR,
    });

    expect(plan.conflicts[0].action).toBe('PRECEDENCE_INSIDE');
    const project = makeProject({ priceTableVersions: plan.allVersions });
    expect(resolveVersionForDate(project, '28/02/2026')?.versionNumber).toBe(1);
    expect(resolveVersionForDate(project, '10/03/2026')?.versionNumber).toBe(2);
    expect(resolveVersionForDate(project, '16/03/2026')?.versionNumber).toBe(1);
    expect(resolveServiceForDate(project, '01.01', '10/03/2026').service?.value).toBe(20);
    expect(resolveServiceForDate(project, '01.01', '20/03/2026').service?.value).toBe(10);
  });

  it('migrates legacy project.services smoothly when first versioned table is uploaded', () => {
    const legacyServices = [{ code: '01.01', scope: 'Roçada', unit: 'm²', value: 8 }];
    const legacyProject = makeProject({ services: legacyServices });

    // Antes do upload versionado, obra legada continua valorizando normalmente (contrato todo)
    const beforeUpload = evaluateRdoPricing(
      makeRdo('10/01/2026', [{ description: 'Roçada', status: 'DONE', code: '01.01', quantity: 10 }]),
      legacyProject
    );
    expect(beforeUpload.total).toBe(80);
    expect(beforeUpload.outOfValidity).toBe(false);

    // Ao subir nova tabela a partir de 01/02/2026, cria v1 Legado encerrada em 31/01/2026 e v2 a partir de 01/02/2026
    const plan = planPriceTableImport({
      projectId: 'proj-1',
      existingVersions: [],
      legacyServices,
      newVersionId: 'v2',
      legacyVersionId: 'v1-legacy',
      originType: 'REAJUSTE',
      fileName: 'pq_reajuste.xlsx',
      source: 'PQ Vale',
      startDate: '2026-02-01',
      applyMode: 'FROM_PERIOD',
      items: [{ code: '01.01', scope: 'Roçada', unit: 'm²', value: 11 }],
      actor: ACTOR,
    });

    expect(plan.createdLegacyVersion?.versionNumber).toBe(1);
    expect(plan.createdLegacyVersion?.effectiveEndDate).toBe('2026-01-31');
    expect(plan.newVersion.versionNumber).toBe(2);

    const updatedProject = makeProject({ priceTableVersions: plan.allVersions });
    expect(resolveServiceForDate(updatedProject, '01.01', '15/01/2026').service?.value).toBe(8);
    expect(resolveServiceForDate(updatedProject, '01.01', '01/02/2026').service?.value).toBe(11);
  });

  it('deduplicates codes for AI prompts and returns date-scoped services for RDO editing', () => {
    const v1 = makeVersion({
      versionNumber: 1,
      effectiveStartDate: '2026-01-01',
      effectiveEndDate: '2026-01-31',
      items: [
        { code: '01.01', scope: 'Roçada v1', unit: 'm²', value: 10 },
        { code: '01.02', scope: 'Item só v1', unit: 'm', value: 25 },
      ],
    });
    const v2 = makeVersion({
      id: 'v2',
      versionNumber: 2,
      effectiveStartDate: '2026-02-01',
      effectiveEndDate: undefined,
      items: [
        { code: '01.01', scope: 'Roçada v2', unit: 'm²', value: 14 },
        { code: '01.03', scope: 'Item novo v2', unit: 'un', value: 50 },
      ],
    });

    const project = makeProject({ priceTableVersions: [v2, v1] });
    const dedup = getDeduplicatedProjectServices(project);
    expect(dedup.map(s => s.code).sort()).toEqual(['01.01', '01.02', '01.03']);
    expect(dedup.find(s => s.code === '01.01')?.scope).toBe('Roçada v2');

    const janServices = getServicesForDate(project, '15/01/2026');
    expect(janServices.map(s => s.code)).toEqual(['01.01', '01.02']);
    const febServices = getServicesForDate(project, '15/02/2026');
    expect(febServices.map(s => s.code)).toEqual(['01.01', '01.03']);
  });
});
