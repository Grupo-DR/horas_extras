import { create } from 'zustand';
import { DailyPlan, ContractData } from '../../types';
import { applyDailyPlanChanges, diffDailyPlans, getDailyPlans } from '../../services/dailyPlanService';
import { FirestoreContractRepository } from '../repositories/FirestoreContractRepository';
import { applyRevenuePlanToMap, RevenueIndex } from '../../utils/revenuePlan';

const contractRepo = new FirestoreContractRepository();

interface PlanningState {
  dailyPlans: DailyPlan[];
  /** Dados de contrato com o budget/forecast do Financeiro aplicado (é o que as telas usam). */
  contractDataMap: Record<string, ContractData>;
  /** Como está gravado no banco. */
  storedContractDataMap: Record<string, ContractData>;
  revenuePlan: { index: RevenueIndex; projects: { id: string; name: string }[] } | null;
  actions: {
    /** Receita do Budget/Forecast vigentes (BigQuery) a aplicar nos períodos das obras. */
    setRevenuePlan: (index: RevenueIndex, projects: { id: string; name: string }[]) => void;
    setDailyPlans: (plans: DailyPlan[]) => void;
    setContractDataMap: (map: Record<string, ContractData>) => void;
    loadPlanningData: (projects: { id: string }[]) => Promise<void>;
    saveDailyPlans: (updated: DailyPlan[]) => Promise<void>;
    saveContractData: (data: ContractData) => Promise<void>;
  };
}

const effective = (stored: Record<string, ContractData>, plan: PlanningState['revenuePlan']) =>
  plan ? applyRevenuePlanToMap(stored, plan.projects, plan.index) : stored;

export const usePlanningStore = create<PlanningState>((set, get) => ({
  dailyPlans: [],
  contractDataMap: {},
  storedContractDataMap: {},
  revenuePlan: null,
  actions: {
    setDailyPlans: (dailyPlans) => set({ dailyPlans }),
    setContractDataMap: (map) => set(state => ({ storedContractDataMap: map, contractDataMap: effective(map, state.revenuePlan) })),
    setRevenuePlan: (index, projects) => set(state => {
      const revenuePlan = { index, projects };
      return { revenuePlan, contractDataMap: effective(state.storedContractDataMap, revenuePlan) };
    }),
    loadPlanningData: async (projects) => {
      const [dailyPlansList, contracts] = await Promise.all([getDailyPlans(), contractRepo.getAll()]);
      const projectIds = new Set(projects.map((p) => p.id));
      const cdMap: Record<string, ContractData> = {};
      for (const cd of contracts) {
        if (projectIds.has(cd.projectId)) cdMap[cd.projectId] = cd;
      }
      set(state => ({
        dailyPlans: dailyPlansList,
        storedContractDataMap: cdMap,
        contractDataMap: effective(cdMap, state.revenuePlan)
      }));
    },
    /** Grava no banco só o que mudou; o estado só muda se a gravação der certo. */
    saveDailyPlans: async (updated) => {
      await applyDailyPlanChanges(diffDailyPlans(get().dailyPlans, updated));
      set({ dailyPlans: updated });
    },
    saveContractData: async (data) => {
      await contractRepo.save(data);
      set((state) => {
        const stored = { ...state.storedContractDataMap, [data.projectId]: data };
        return { storedContractDataMap: stored, contractDataMap: effective(stored, state.revenuePlan) };
      });
    }
  }
}));

// Selectors
export const useDailyPlans = () => usePlanningStore((state) => state.dailyPlans);
export const useContractDataMap = () => usePlanningStore((state) => state.contractDataMap);
export const usePlanningActions = () => usePlanningStore((state) => state.actions);
