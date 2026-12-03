import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { withFirestoreError } from './firestoreErrors';
import { COLLECTIONS } from '../src/constants/firestoreCollections';
import { InsuranceContract, InsurancePortfolioDoc } from '../types';

const PORTFOLIO_ID = 'portfolio';

/** Carteira de seguros; null enquanto nada foi gravado. */
export const getInsurancePortfolio = async (): Promise<InsurancePortfolioDoc | null> =>
  withFirestoreError('carregar os seguros', async () => {
    const snap = await getDoc(doc(db, COLLECTIONS.INSURANCE, PORTFOLIO_ID));
    return snap.exists() ? (snap.data() as InsurancePortfolioDoc) : null;
  });

/** Firestore não aceita undefined: some com os campos opcionais vazios antes de gravar. */
const withoutUndefined = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const saveInsurancePortfolio = async (contracts: InsuranceContract[], updatedBy: string): Promise<InsurancePortfolioDoc> => {
  const saved: InsurancePortfolioDoc = withoutUndefined({ contracts, updatedAt: new Date().toISOString(), updatedBy });
  await withFirestoreError('salvar os seguros', () => setDoc(doc(db, COLLECTIONS.INSURANCE, PORTFOLIO_ID), saved));
  return saved;
};
