import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { withFirestoreError } from './firestoreErrors';
import { COLLECTIONS } from '../src/constants/firestoreCollections';
import { OccurrenceClassification, OccurrenceClassificationsDoc } from '../types';

const OCCURRENCE_CLASSIFICATIONS_ID = 'occurrence_classifications';

/** Lista gravada em Parâmetros; null enquanto ninguém gravou (vale a lista padrão). */
export const getOccurrenceClassifications = async (): Promise<OccurrenceClassificationsDoc | null> =>
  withFirestoreError('carregar as classificações de ocorrência', async () => {
    const snap = await getDoc(doc(db, COLLECTIONS.PARAMETERS, OCCURRENCE_CLASSIFICATIONS_ID));
    return snap.exists() ? (snap.data() as OccurrenceClassificationsDoc) : null;
  });

export const saveOccurrenceClassifications = async (
  items: OccurrenceClassification[],
  updatedBy: string
): Promise<OccurrenceClassificationsDoc> => {
  const saved: OccurrenceClassificationsDoc = { items, updatedAt: new Date().toISOString(), updatedBy };
  await withFirestoreError('salvar as classificações de ocorrência', () =>
    setDoc(doc(db, COLLECTIONS.PARAMETERS, OCCURRENCE_CLASSIFICATIONS_ID), saved)
  );
  return saved;
};
