import { create } from 'zustand';
import { Accommodation, Project, ProjectCostItem, ProjectEquipment, RdoModelId, ServiceItem } from '../../types';
import { FirestoreProjectRepository } from '../repositories/FirestoreProjectRepository';
import { generateUUID, parseExcelDate } from '../../utils';
import { read, utils } from 'xlsx';
import { isValePQ, parseValePQ } from '../../services/valePQParser';
import { isVliQQP, parseVliQQP } from '../../services/vliQQPParser';

const projectRepo = new FirestoreProjectRepository();

/** Campos editáveis no cadastro da obra. */
export interface ProjectInput {
  name: string;
  regional: string;
  client: string;
  rdoModel: RdoModelId;
}

/** Resumo da importação da tabela de preços. */
export interface ServicesImportResult {
  /** Modelo reconhecido e aba lida (ex.: "QQP VLI · aba QQP INFRA"). */
  source: string;
  imported: number;
  /** Itens sem código (de importações antigas com formato não reconhecido) removidos. */
  removedInvalid: number;
}

/** Código vazio ou "undefined"/"null": item lixo de importação com colunas trocadas. */
export const isInvalidServiceCode = (code: unknown): boolean => {
  const c = String(code ?? '').trim().toLowerCase();
  return !c || c === 'undefined' || c === 'null';
};

interface ProjectState {
  projects: Project[];
  selectedProject: Project | null;
  actions: {
    setProjects: (projects: Project[]) => void;
    setSelectedProject: (project: Project | null) => void;
    loadProjects: () => Promise<Project[]>;
    saveProject: (input: ProjectInput, isEditMode: boolean, editingItemId: string | null) => Promise<void>;
    deleteProject: (id: string) => Promise<void>;
    handleServicesUpload: (file: File) => Promise<ServicesImportResult>;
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
      const projectsList = await projectRepo.getAll();
      set({ projects: projectsList });
      return projectsList;
    },
    saveProject: async ({ name, regional, client, rdoModel }, isEditMode, editingItemId) => {
      const { projects } = get();
      if (!name.trim()) return;

      if (isEditMode && editingItemId) {
        const updatedProjects = projects.map(p =>
          p.id === editingItemId ? {
            ...p,
            name,
            regional,
            client: client.trim() || undefined,
            rdoModel
          } : p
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
          services: []
        };
        await projectRepo.save(newProject);
        set({ projects: [newProject, ...projects] });
      }
    },
    deleteProject: async (id) => {
      const { projects } = get();
      await projectRepo.delete(id);
      set({ projects: projects.filter(p => p.id !== id) });
      if (get().selectedProject?.id === id) {
        set({ selectedProject: null });
      }
    },
    handleServicesUpload: async (file) => {
      const selected = get().selectedProject;
      if (!file || !selected) throw new Error('Nenhuma obra selecionada.');

      const arrayBuffer = await file.arrayBuffer();
      const workbook = read(arrayBuffer);

      // PQ da Vale e QQP da VLI têm layout próprio; as demais seguem o modelo padrão
      // (código, escopo, unidade, valor, início, fim) na primeira aba, a partir da coluna A.
      let newServices: ServiceItem[] = [];
      let source = 'Modelo padrão';
      if (isValePQ(workbook)) {
        newServices = parseValePQ(workbook);
        source = 'PQ Vale';
      } else if (isVliQQP(workbook)) {
        const qqp = parseVliQQP(workbook);
        newServices = qqp.services;
        source = `QQP VLI · aba ${qqp.sheet}`;
      } else {
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
        jsonData.forEach((row) => {
          if (row.length < 4) return;
          const code = String(row[0] ?? '').trim();
          if (isInvalidServiceCode(code) || ['código', 'codigo', 'code', 'item', 'cód. item'].includes(code.toLowerCase())) return;
          const val = row[3];
          let numVal = 0;
          if (typeof val === 'number') numVal = val;
          else if (typeof val === 'string') {
            numVal = parseFloat(val.replace('R$', '').replace(/\./g, '').replace(',', '.').trim());
          }
          newServices.push({
            code,
            scope: String(row[1] ?? ''),
            unit: String(row[2] ?? ''),
            value: numVal || 0,
            startDate: row[4] ? parseExcelDate(row[4]) : undefined,
            endDate: row[5] ? parseExcelDate(row[5]) : undefined,
          });
        });
        if (newServices.length === 0) {
          throw new Error('formato não reconhecido. Use a PQ da Vale, o QQP da VLI ou o modelo padrão (código, escopo, unidade, valor na coluna A em diante).');
        }
      }

      // Merge new services with existing ones.
      // If a service with same code, startDate and endDate exists, overwrite it.
      // Otherwise, keep both.
      const existingServices = selected.services || [];
      const services = existingServices.filter(s => !isInvalidServiceCode(s.code));
      const removedInvalid = existingServices.length - services.length;

      newServices.forEach(newS => {
        const index = services.findIndex(s => s.code === newS.code && s.startDate === newS.startDate && s.endDate === newS.endDate);
        if (index >= 0) {
          services[index] = newS;
        } else {
          services.push(newS);
        }
      });

      const updatedProject = { ...selected, services };
      const updatedProjects = get().projects.map(p => p.id === selected.id ? updatedProject : p);

      await projectRepo.update(updatedProject);
      set({ 
        projects: updatedProjects,
        selectedProject: updatedProject
      });
      return { source, imported: newServices.length, removedInvalid };
    },
    saveAccommodations: async (accommodations) => {
      const selected = get().selectedProject;
      if (!selected) return;
      const updatedProject = { ...selected, accommodations };
      await projectRepo.update(updatedProject);
      set({
        projects: get().projects.map(p => p.id === selected.id ? updatedProject : p),
        selectedProject: updatedProject,
      });
    },
    saveEquipmentAssets: async (equipmentAssets) => {
      const selected = get().selectedProject;
      if (!selected) return;
      const updatedProject = { ...selected, equipmentAssets };
      await projectRepo.update(updatedProject);
      set({
        projects: get().projects.map(p => p.id === selected.id ? updatedProject : p),
        selectedProject: updatedProject,
      });
    },
    saveCostItems: async (costItems) => {
      const selected = get().selectedProject;
      if (!selected) return;
      const updatedProject = { ...selected, costItems };
      await projectRepo.update(updatedProject);
      set({
        projects: get().projects.map(p => p.id === selected.id ? updatedProject : p),
        selectedProject: updatedProject,
      });
    }
  }
}));

// Selectors
export const useProjectsList = () => useProjectStore((state) => state.projects);
export const useSelectedProject = () => useProjectStore((state) => state.selectedProject);
export const useProjectActions = () => useProjectStore((state) => state.actions);
