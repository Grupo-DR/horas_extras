import { create } from 'zustand';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../../services/firebase';
import { Project } from '../../types';
import { buildRevenueIndex, PlanKind, projectCc, RevenueIndex, RevenuePlanRow, RevenuePlanVersion } from '../../utils/revenuePlan';
import { usePlanningStore } from './planningStore';

interface RevenuePlanResponse {
  linhas: RevenuePlanRow[];
  versoes: RevenuePlanVersion[];
  /** Tipos sem nenhuma carga no lakehouse ainda. */
  semDados: PlanKind[];
}

interface RevenuePlanState {
  index: RevenueIndex;
  versions: RevenuePlanVersion[];
  missing: PlanKind[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  actions: {
    /** Busca a receita do Budget/Forecast vigentes das obras e aplica nos períodos. */
    load: (projects: Project[]) => Promise<void>;
  };
}

export const useRevenuePlanStore = create<RevenuePlanState>((set) => ({
  index: {},
  versions: [],
  missing: [],
  status: 'idle',
  error: null,
  actions: {
    load: async (projects) => {
      const ccs = [...new Set(projects.map(projectCc).filter(Boolean))];
      if (!ccs.length) return;
      set({ status: 'loading', error: null });
      try {
        const call = httpsCallable<{ ccs: string[] }, RevenuePlanResponse>(getFunctions(app, 'us-central1'), 'obrasReceitaPlano');
        const { data } = await call({ ccs });
        const index = buildRevenueIndex(data.linhas);
        set({ index, versions: data.versoes, missing: data.semDados, status: 'ready' });
        usePlanningStore.getState().actions.setRevenuePlan(index, projects);
      } catch (err) {
        // Sem o financeiro, as telas seguem com os valores digitados.
        console.error('[RDO] Budget/Forecast do Financeiro indisponível', err);
        set({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    },
  },
}));
