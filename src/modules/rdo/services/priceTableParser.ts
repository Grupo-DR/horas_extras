import { read, utils } from 'xlsx';
import { PriceTableServiceItem } from '../types';
import { isValePQ, parseValePQ } from './valePQParser';
import { isVliQQP, parseVliQQP } from './vliQQPParser';

/** Código vazio ou "undefined"/"null": item lixo de importação com colunas trocadas. */
export const isInvalidServiceCode = (code: unknown): boolean => {
  const c = String(code ?? '').trim().toLowerCase();
  return !c || c === 'undefined' || c === 'null';
};

export interface ParsedPriceTableFile {
  fileName: string;
  source: string;
  items: PriceTableServiceItem[];
}

/**
 * Lê um arquivo Excel (.xlsx/.xls) de tabela de preços (PQ Vale, QQP VLI ou modelo
 * padrão de 4 colunas: código, descrição, unidade, preço).
 * A vigência não vem da planilha: é informada no modal de importação e aplicada à versão inteira.
 */
export const parsePriceTableWorkbook = (arrayBuffer: ArrayBuffer, fileName: string): ParsedPriceTableFile => {
  const workbook = read(arrayBuffer);

  let rawItems: PriceTableServiceItem[] = [];
  let source = 'Modelo padrão';

  if (isValePQ(workbook)) {
    rawItems = parseValePQ(workbook).map(s => ({
      code: s.code.trim(),
      scope: s.scope.trim(),
      unit: s.unit.trim(),
      value: s.value,
    }));
    source = 'PQ Vale';
  } else if (isVliQQP(workbook)) {
    const qqp = parseVliQQP(workbook);
    rawItems = qqp.services.map(s => ({
      code: s.code.trim(),
      scope: s.scope.trim(),
      unit: s.unit.trim(),
      value: s.value,
    }));
    source = `QQP VLI · aba ${qqp.sheet}`;
  } else {
    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
    const jsonData = utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
    jsonData.forEach(row => {
      if (row.length < 4) return;
      const code = String(row[0] ?? '').trim();
      if (
        isInvalidServiceCode(code) ||
        ['código', 'codigo', 'code', 'item', 'cód. item'].includes(code.toLowerCase())
      ) {
        return;
      }
      const val = row[3];
      let numVal = 0;
      if (typeof val === 'number') numVal = val;
      else if (typeof val === 'string') {
        numVal = parseFloat(val.replace('R$', '').replace(/\./g, '').replace(',', '.').trim());
      }
      rawItems.push({
        code,
        scope: String(row[1] ?? '').trim(),
        unit: String(row[2] ?? '').trim(),
        value: Number.isFinite(numVal) ? numVal : 0,
      });
    });
    if (rawItems.length === 0) {
      throw new Error(
        'Formato não reconhecido. Use a PQ da Vale, o QQP da VLI ou planilha com código, descrição, unidade e preço (colunas A a D).'
      );
    }
  }

  // Remove códigos inválidos e deduplica mantendo a última ocorrência de cada código.
  const byCode = new Map<string, PriceTableServiceItem>();
  for (const item of rawItems) {
    if (isInvalidServiceCode(item.code)) continue;
    byCode.set(item.code.trim(), {
      code: item.code.trim(),
      scope: item.scope.trim(),
      unit: item.unit.trim(),
      value: Number.isFinite(item.value) ? item.value : 0,
    });
  }

  const items = Array.from(byCode.values());
  if (items.length === 0) {
    throw new Error('Nenhum serviço válido encontrado na planilha.');
  }

  return { fileName, source, items };
};

export const parsePriceTableFile = async (file: File): Promise<ParsedPriceTableFile> => {
  const arrayBuffer = await file.arrayBuffer();
  return parsePriceTableWorkbook(arrayBuffer, file.name);
};
