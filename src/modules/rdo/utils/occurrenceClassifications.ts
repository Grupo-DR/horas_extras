/**
 * Cadastro das classificações de ocorrência (aba Parâmetros). Funções puras:
 * a tela só chama estas regras e grava o resultado.
 */
import { DEFAULT_OCCURRENCE_CLASSIFICATIONS } from '../src/constants/occurrenceClassifications';
import { OccurrenceClassification } from '../types';

/** Espaços repetidos viram um; pontas aparadas. */
export const cleanClassificationName = (name: string): string => name.replace(/\s+/g, ' ').trim();

/** Chave para achar repetidas: sem acento, caixa, espaços nem diferença entre hífen e travessão. */
export const classificationKey = (name: string): string =>
  cleanClassificationName(name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[–—]/g, '-')
    .toLowerCase();

export const defaultClassifications = (): OccurrenceClassification[] =>
  DEFAULT_OCCURRENCE_CLASSIFICATIONS.map((name, i) => ({ id: `padrao-${String(i + 1).padStart(3, '0')}`, name }));

export const sortClassifications = (list: OccurrenceClassification[]): OccurrenceClassification[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

/** Motivo para recusar o nome, ou null se pode gravar. `ignoreId` = o próprio item, ao editar. */
export const classificationNameError = (
  list: OccurrenceClassification[],
  name: string,
  ignoreId?: string
): string | null => {
  const clean = cleanClassificationName(name);
  if (!clean) return 'Informe o nome da classificação.';
  if (clean.length > 150) return 'Use no máximo 150 caracteres.';
  const key = classificationKey(clean);
  const twin = list.find(c => c.id !== ignoreId && classificationKey(c.name) === key);
  return twin ? `Já existe a classificação "${twin.name}".` : null;
};

export const addClassification = (list: OccurrenceClassification[], id: string, name: string): OccurrenceClassification[] =>
  [...list, { id, name: cleanClassificationName(name) }];

export const renameClassification = (list: OccurrenceClassification[], id: string, name: string): OccurrenceClassification[] =>
  list.map(c => (c.id === id ? { ...c, name: cleanClassificationName(name) } : c));

export const removeClassification = (list: OccurrenceClassification[], id: string): OccurrenceClassification[] =>
  list.filter(c => c.id !== id);

/** Busca sem acento e sem caixa. */
export const filterClassifications = (list: OccurrenceClassification[], query: string): OccurrenceClassification[] => {
  const q = classificationKey(query);
  return q ? list.filter(c => classificationKey(c.name).includes(q)) : list;
};
