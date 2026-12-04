import { create } from 'zustand';
import {
  Accommodation,
  PriceTableActor,
  PriceTableApplyMode,
  PriceTableOriginType,
  PriceTableVersion,
  Project,
  ProjectCostItem,
  ProjectEquipment,
  RdoModelId,
} from '../../types';
import { FirestoreProjectRepository } from '../repositories/FirestoreProjectRepository';
import { FirestorePriceTableRepository } from '../repositories/FirestorePriceTableRepository';
import { generateUUID } from '../../utils';
import { isInvalidServiceCode, ParsedPriceTableFile } from '../../services/priceTableParser';
import { planPriceTableImport, toVersionSummary } from '../../utils/priceTableVersioning';

export { isInvalidServiceCode };

const projectRepo = new FirestoreProjectRepository();
const priceTableRepo = new FirestorePriceTableRepository();

/** Campos editáveis no cadastro da obra. */
export interface ProjectInput {
  name: string;
  regional: string;
  client: string;
  rdoModel: RdoModelId;
}

export interface ImportPriceTableVersionInput {
  projectId: string;
  parsedFile: ParsedPriceTableFile;
  originType: Exclude<PriceTableOriginType, 'LEGADO'>;
  referenceNote?: string;
  startDate?: string;
  endDate?: string;
  applyMode: PriceTableApplyMode;
  actor: PriceTableActor;
}

/** Resumo da importação versionada da tabela de preços. */
export interface ServicesImportResult {
  versionNumber: number;
  /** Modelo reconhecido e aba lida (ex.: "QQP VLI · aba QQP INFRA"). */
  source: string;
  imported: number;
  adjustedVersions: number;
}

interface ProjectState {
  projects: Project[];
  selectedProject: Project | null;
  actions: {
    setProjects: (projects: Project[]) => void;
    setSelectedProject: (project: Project | null) => void;
    loadProjects: () => Promise<Project[]>;
    saveProject: (input: ProjectInput, isEditMode: boolean, editingItemId: string | null) => Promise<void>;
    deleteProject: (id: string) => Promise<void>;
    importPriceTableVersion: (input: ImportPriceTableVersionInput) => Promise<ServicesImportResult>;
    saveAccommodations: (accommodations: Accommodation[]) => Promise<void>;
    saveEquipmentAssets: (equipmentAssets: ProjectEquipment[]) => Promise<void>;
    saveCostItems: (costItems: ProjectCostItem[]) => Promise<void>;
  };
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  selectedProject: null,
  actions: {
    setProjects: (projects) => set({ projects }),
    setSelectedProject: (selectedProject) => set({ selectedProject }),
    loadProjects: async () => {
      const [projectsList, allVersions] = await Promise.all([
        projectRepo.getAll(),
        priceTableRepo.getAll().catch(err => {
          // Mantém o módulo funcional caso a regra de Firestore da nova coleção ainda não tenha sido publicada.
          console.warn('Não foi possível carregar versões da tabela de preços:', err);
          return [] as PriceTableVersion[];
        }),
      ]);

      const versionsByProject = new Map<string, PriceTableVersion[]>();
      for (const v of allVersions) {
        const list = versionsByProject.get(v.projectId) ?? [];
        list.push(v);
        versionsByProject.set(v.projectId, list);
      }

      const hydratedProjects = projectsList.map(project => {
        const versions = versionsByProject.get(project.id);
        if (!versions?.length) return project;
        const sorted = [...versions].sort((a, b) => b.versionNumber - a.versionNumber);
        return {
          ...project,
          priceTableVersions: sorted,
          latestPriceTableMeta: project.latestPriceTableMeta ?? toVersionSummary(sorted[0]),
          priceTableVersionCount: sorted.length,
        };
      });

      const currentSelected = get().selectedProject;
      const nextSelected = currentSelected
        ? hydratedProjects.find(p => p.id === currentSelected.id) ?? currentSelected
        : null;

      set({ projects: hydratedProjects, selectedProject: nextSelected });
      return hydratedProjects;
    },
    saveProject: async ({ name, regional, client, rdoModel }, isEditMode, editingItemId) => {
      const { projects } = get();
      if (!name.trim()) return;

      if (isEditMode && editingItemId) {
        const updatedProjects = projects.map(p =>
          p.id === editingItemId
            ? {
                ...p,
                name,
                regional,
                client: client.trim() || undefined,
                rdoModel,
              }
            : p
        );
        const projectToUpdate = updatedProjects.find(p => p.id === editingItemId);
        if (projectToUpdate) await projectRepo.update(projectToUpdate);
        set({ projects: updatedProjects });

        const currentSelected = get().selectedProject;
        if (currentSelected && currentSelected.id === editingItemId && projectToUpdate) {
          set({ selectedProject: projectToUpdate });
        }
      } else {
        const newProject: Project = {
          id: generateUUID(),
          name,
          regional,
          client: client.trim() || undefined,
          rdoModel,
          createdAt: new Date().toISOString(),
          services: [],
        };
        await projectRepo.save(newProject);
        set({ projects: [newProject, ...projects] });
      }
    },
    deleteProject: async (id) => {
      const { projects } = get();
      await Promise.all([
        projectRepo.delete(id),
        priceTableRepo.deleteByProjectId(id).catch(err => console.warn('Erro ao limpar versões da tabela:', err)),
      ]);
      set({ projects: projects.filter(p => p.id !== id) });
      if (get().selectedProject?.id === id) {
        set({ selectedProject: null });
      }
    },
    importPriceTableVersion: async (input) => {
      const { projects, selectedProject } = get();
      const target = projects.find(p => p.id === input.projectId) ?? (selectedProject?.id === input.projectId ? selectedProject : null);
      if (!target) throw new Error('Nenhuma obra selecionada.');

      const plan = planPriceTableImport({
        projectId: target.id,
        existingVersions: target.priceTableVersions ?? [],
        legacyServices: target.services ?? [],
        newVersionId: generateUUID(),
        legacyVersionId: generateUUID(),
        originType: input.originType,
        referenceNote: input.referenceNote,
        fileName: input.parsedFile.fileName,
        source: input.parsedFile.source,
        startDate: input.startDate,
        endDate: input.endDate,
        applyMode: input.applyMode,
        items: input.parsedFile.items,
        actor: input.actor,
      });

      await priceTableRepo.commitImportPlan(target, plan);

      const updatedProject: Project = {
        ...target,
        services: [],
        priceTableVersions: plan.allVersions,
        latestPriceTableMeta: toVersionSummary(plan.newVersion),
        priceTableVersionCount: plan.allVersions.length,
      };

      set({
        projects: projects.map(p => (p.id === target.id ? updatedProject : p)),
        selectedProject: selectedProject?.id === target.id ? updatedProject : selectedProject,
      });

      return {
        versionNumber: plan.newVersion.versionNumber,
        source: plan.newVersion.source,
        imported: plan.newVersion.itemCount,
        adjustedVersions: plan.updatedVersions.length + (plan.createdLegacyVersion ? 1 : 0),
      };
    },
    saveAccommodations: async (accommodations) => {
      const selected = get().selectedProject;
      if (!selected) return;
      const updatedProject = { ...selected, accommodations };
      await projectRepo.update(updatedProject);
      set({
        projects: get().projects.map(p => (p.id === selected.id ? updatedProject : p)),
        selectedProject: updatedProject,
      });
    },
    saveEquipmentAssets: async (equipmentAssets) => {
      const selected = get().selectedProject;
      if (!selected) return;
      const updatedProject = { ...selected, equipmentAssets };
      await projectRepo.update(updatedProject);
      set({
        projects: get().projects.map(p => (p.id === selected.id ? updatedProject : p)),
        selectedProject: updatedProject,
      });
    },
    saveCostItems: async (costItems) => {
      const selected = get().selectedProject;
      if (!selected) return;
      const updatedProject = { ...selected, costItems };
      await projectRepo.update(updatedProject);
      set({
        projects: get().projects.map(p => (p.id === selected.id ? updatedProject : p)),
        selectedProject: updatedProject,
      });
    },
  },
}));

// Selectors
export const useProjectsList = () => useProjectStore((state) => state.projects);
export const useSelectedProject = () => useProjectStore((state) => state.selectedProject);
export const useProjectActions = () => useProjectStore((state) => state.actions);
