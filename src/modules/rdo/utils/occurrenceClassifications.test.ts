import { describe, expect, it } from 'vitest';
import {
  addClassification,
  classificationNameError,
  defaultClassifications,
  filterClassifications,
  removeClassification,
  renameClassification,
  sortClassifications,
} from './occurrenceClassifications';

describe('classificações de ocorrência', () => {
  it('lista padrão sem nomes repetidos e sem espaços sobrando', () => {
    const list = defaultClassifications();
    expect(list).toHaveLength(91);
    list.forEach(c => expect(classificationNameError(list, c.name, c.id)).toBeNull());
    expect(new Set(list.map(c => c.id)).size).toBe(list.length);
  });

  it('recusa nome vazio e repetido (sem acento, caixa, espaços ou travessão)', () => {
    const list = [{ id: 'a', name: 'Atividade paralisada – Chuva' }];
    expect(classificationNameError(list, '   ')).toMatch(/Informe/);
    expect(classificationNameError(list, 'atividade  PARALISADA - chuva')).toMatch(/Já existe/);
    expect(classificationNameError(list, 'Atividade paralisada – Chuva', 'a')).toBeNull();
    expect(classificationNameError(list, 'Condições geológicas')).toBeNull();
  });

  it('inclui, renomeia, exclui, ordena e busca', () => {
    let list = addClassification([], '1', '  Furto   de cabos ');
    list = addClassification(list, '2', 'Ausência de EPI');
    expect(list[0].name).toBe('Furto de cabos');
    list = renameClassification(list, '1', 'Furto de cabos (Contratante)');
    expect(sortClassifications(list).map(c => c.name)).toEqual(['Ausência de EPI', 'Furto de cabos (Contratante)']);
    expect(filterClassifications(list, 'ausencia').map(c => c.id)).toEqual(['2']);
    expect(removeClassification(list, '2').map(c => c.id)).toEqual(['1']);
  });
});
