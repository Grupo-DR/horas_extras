import { describe, expect, it } from 'vitest';
import { utils, write } from 'xlsx';
import { isInvalidServiceCode, parsePriceTableWorkbook } from './priceTableParser';

const workbookBuffer = (rows: unknown[][], sheetName = 'Tabela'): ArrayBuffer => {
  const ws = utils.aoa_to_sheet(rows);
  const wb = utils.book_new();
  utils.book_append_sheet(wb, ws, sheetName);
  const out = write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
};

describe('priceTableParser', () => {
  it('flags invalid service codes correctly', () => {
    expect(isInvalidServiceCode('')).toBe(true);
    expect(isInvalidServiceCode('   ')).toBe(true);
    expect(isInvalidServiceCode('undefined')).toBe(true);
    expect(isInvalidServiceCode('null')).toBe(true);
    expect(isInvalidServiceCode('01.01')).toBe(false);
  });

  it('parses standard 4-column table, ignores headers/invalid codes and deduplicates by code', () => {
    const buf = workbookBuffer([
      ['Código', 'Descrição', 'Unid.', 'Preço'],
      ['01.01', 'Roçada manual', 'm²', 'R$ 12,50'],
      ['undefined', 'Lixo', 'un', 99],
      ['01.02', 'Limpeza de valeta', 'm', 35.4],
      ['01.01', 'Roçada manual revisada', 'm²', 15],
    ]);

    const parsed = parsePriceTableWorkbook(buf, 'tabela_teste.xlsx');
    expect(parsed.fileName).toBe('tabela_teste.xlsx');
    expect(parsed.source).toBe('Modelo padrão');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.find(i => i.code === '01.01')).toEqual({
      code: '01.01',
      scope: 'Roçada manual revisada',
      unit: 'm²',
      value: 15,
    });
    expect(parsed.items.find(i => i.code === '01.02')?.value).toBe(35.4);
  });

  it('throws clear error when workbook has no recognizable services', () => {
    const buf = workbookBuffer([['Apenas texto sem colunas suficientes']]);
    expect(() => parsePriceTableWorkbook(buf, 'invalido.xlsx')).toThrow(/Formato não reconhecido/i);
  });
});
