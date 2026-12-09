import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { withFirestoreError } from './firestoreErrors';
import { COLLECTIONS } from '../src/constants/firestoreCollections';
import { SCurveDoc } from '../types';

/** Curva S da obra (Document ID = projectId); null se ainda não foi criada. */
export const getSCurve = async (projectId: string): Promise<SCurveDoc | null> =>
  withFirestoreError('carregar a Curva S', async () => {
    const snap = await getDoc(doc(db, COLLECTIONS.S_CURVES, projectId));
    return snap.exists() ? (snap.data() as SCurveDoc) : null;
  });

/** Todas as Curvas S (aba Indicadores, consolidado das obras). */
export const getAllSCurves = async (): Promise<SCurveDoc[]> =>
  withFirestoreError('carregar as Curvas S', async () => {
    const snap = await getDocs(collection(db, COLLECTIONS.S_CURVES));
    return snap.docs.map(d => ({ ...(d.data() as SCurveDoc), projectId: (d.data() as SCurveDoc).projectId || d.id }));
  });

export const saveSCurve = async (curve: SCurveDoc): Promise<SCurveDoc> => {
  const saved = { ...curve, updatedAt: new Date().toISOString() };
  await withFirestoreError('salvar a Curva S', () => setDoc(doc(db, COLLECTIONS.S_CURVES, curve.projectId), saved));
  return saved;
};
