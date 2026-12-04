import { collection, doc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { COLLECTIONS } from '../constants/firestoreCollections';
import { PriceTableVersion, Project } from '../../types';
import { PriceTableImportPlan, toVersionSummary } from '../../utils/priceTableVersioning';

/** Remove recursivamente propriedades undefined (o Firestore rejeita undefined). */
export const stripUndefined = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map(item => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
};

export class FirestorePriceTableRepository {
  async getAll(): Promise<PriceTableVersion[]> {
    const snapshot = await getDocs(collection(db, COLLECTIONS.PRICE_TABLE_VERSIONS));
    return snapshot.docs.map(d => d.data() as PriceTableVersion);
  }

  async getByProjectId(projectId: string): Promise<PriceTableVersion[]> {
    const q = query(
      collection(db, COLLECTIONS.PRICE_TABLE_VERSIONS),
      where('projectId', '==', projectId)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map(d => d.data() as PriceTableVersion)
      .sort((a, b) => b.versionNumber - a.versionNumber);
  }

  /**
   * Persiste atomicamente o plano de importação:
   * - nova versão (e versão legada, se criada)
   * - versões anteriores recortadas ou marcadas como substituídas
   * - resumo leve no documento da obra (sem duplicar itens em `construction_projects`)
   */
  async commitImportPlan(project: Project, plan: PriceTableImportPlan): Promise<void> {
    const batch = writeBatch(db);

    const newRef = doc(db, COLLECTIONS.PRICE_TABLE_VERSIONS, plan.newVersion.id);
    batch.set(newRef, stripUndefined(plan.newVersion));

    if (plan.createdLegacyVersion) {
      const legacyRef = doc(db, COLLECTIONS.PRICE_TABLE_VERSIONS, plan.createdLegacyVersion.id);
      batch.set(legacyRef, stripUndefined(plan.createdLegacyVersion));
    }

    for (const updated of plan.updatedVersions) {
      const updRef = doc(db, COLLECTIONS.PRICE_TABLE_VERSIONS, updated.id);
      batch.set(updRef, stripUndefined(updated));
    }

    const { priceTableVersions: _omitInMemory, ...persistedProject } = project;
    const projectPayload: Project = {
      ...persistedProject,
      services: [],
      latestPriceTableMeta: toVersionSummary(plan.newVersion),
      priceTableVersionCount: plan.allVersions.length,
    };

    const projectRef = doc(db, COLLECTIONS.PROJECTS, project.id);
    batch.set(projectRef, stripUndefined(projectPayload));

    await batch.commit();
  }

  async deleteByProjectId(projectId: string): Promise<void> {
    const versions = await this.getByProjectId(projectId);
    if (versions.length === 0) return;
    const batch = writeBatch(db);
    for (const v of versions) {
      batch.delete(doc(db, COLLECTIONS.PRICE_TABLE_VERSIONS, v.id));
    }
    await batch.commit();
  }
}
