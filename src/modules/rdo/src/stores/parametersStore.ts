import { create } from 'zustand';
import { OccurrenceClassification } from '../../types';
import { getOccurrenceClassifications, saveOccurrenceClassifications } from '../../services/parametersService';
import { defaultClassifications } from '../../utils/occurrenceClassifications';

interface ParametersState {
  occurrenceClassifications: OccurrenceClassification[];
  /** Ainda vale a lista padrão (nada gravado no banco). */
  usingDefaults: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  loaded: boolean;
  loadError: string | null;
  actions: {
    loadParameters: () => Promise<void>;
    saveOccurrenceClassifications: (items: OccurrenceClassification[], user: string) => Promise<void>;
  };
}

export const useParametersStore = create<ParametersState>((set) => ({
  occurrenceClassifications: defaultClassifications(),
  usingDefaults: true,
  updatedAt: null,
  updatedBy: null,
  loaded: false,
  loadError: null,
  actions: {
    loadParameters: async () => {
      try {
        const saved = await getOccurrenceClassifications();
        set(saved
          ? { occurrenceClassifications: saved.items, usingDefaults: false, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy, loaded: true, loadError: null }
          : { occurrenceClassifications: defaultClassifications(), usingDefaults: true, updatedAt: null, updatedBy: null, loaded: true, loadError: null });
      } catch (err) {
        // Sem leitura do banco, a tela segue com a lista padrão e avisa.
        set({ loaded: true, loadError: err instanceof Error ? err.message : String(err) });
      }
    },
    saveOccurrenceClassifications: async (items, user) => {
      const saved = await saveOccurrenceClassifications(items, user);
      set({ occurrenceClassifications: saved.items, usingDefaults: false, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy, loadError: null });
    },
  },
}));

export const useParametersActions = () => useParametersStore((s) => s.actions);
