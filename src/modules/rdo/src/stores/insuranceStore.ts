import { create } from 'zustand';
import { InsuranceContract } from '../../types';
import { getInsurancePortfolio, saveInsurancePortfolio } from '../../services/insuranceService';

interface InsuranceState {
  contracts: InsuranceContract[];
  updatedAt: string | null;
  updatedBy: string | null;
  loaded: boolean;
  loadError: string | null;
  actions: {
    load: () => Promise<void>;
    /** Grava a carteira inteira (documento único). */
    save: (contracts: InsuranceContract[], user: string) => Promise<void>;
  };
}

export const useInsuranceStore = create<InsuranceState>((set) => ({
  contracts: [],
  updatedAt: null,
  updatedBy: null,
  loaded: false,
  loadError: null,
  actions: {
    load: async () => {
      try {
        const doc = await getInsurancePortfolio();
        set({ contracts: doc?.contracts ?? [], updatedAt: doc?.updatedAt ?? null, updatedBy: doc?.updatedBy ?? null, loaded: true, loadError: null });
      } catch (err) {
        set({ loaded: true, loadError: err instanceof Error ? err.message : String(err) });
      }
    },
    save: async (contracts, user) => {
      const doc = await saveInsurancePortfolio(contracts, user);
      set({ contracts: doc.contracts, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy, loadError: null });
    },
  },
}));
