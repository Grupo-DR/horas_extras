import { describe, expect, it } from 'vitest';
import { utils } from 'xlsx';
import { isVliQQP, parseVliQQP } from './vliQQPParser';
import { isInvalidServiceCode } from '../src/stores/projectStore';

const header = ['', '', 'ITEM', 'CODIGO SAP', 'DESCRIÇÃO', 'UNID.', 'QUANTIDADE', 'PREÇO UNITÁRIO (R$)', 'PREÇO TOTAL (R$)'];
const top = [['', '', 'ÁREA SOLICITANTE:', '', 'PCM DE VP'], ['', '', 'OBJETO CONTRATUAL:'], header];

const quadro = (withQty: boolean, withPrice = true) => [
  ...top,
  ['', '', 'ITENS INICIAIS'],
  ['', '', 1, 'S.VPI-00001', 'MOBILIZACAO INICIAL', 'VB', withQty ? 1 : '', withPrice ? 504725.575 : ''],
  ['', '', 2, 'S.PT-01373', 'DESMOBILIZACAO', 'VB', withQty ? 1 : '', withPrice ? 0 : ''],
  ['', '', 'PROJETO VIA LIMPA'],
  ['', '', 9, 'S.VPI-00001', 'MOBILIZACAO - VIA LIMPA ESCOPO LEVE', 'VB', withQty ? 1 : '', withPrice ? 61515.1 : ''],
  ['', '', 11, 'S.VP-01612 ', 'VIA LIMPA  ESCOPO LEVE', 'KM', withQty ? 72 : '', withPrice ? 34784.08 : ''],
  ['', '', 44, 'S.VPC-00357', 'ESCAVAR SOLO MEC', 'M3', withQty ? 304.245 : '', withPrice ? 54.16 : ''],
  ['', '', 'VALOR TOTAL DO CONTRATO', '', '', '', '', 1839858.4, 45169999.99],
];

const workbook = () => {
  const wb = utils.book_new();
  utils.book_append_sheet(wb, utils.aoa_to_sheet(quadro(false)), 'QQP INFRA (2)');
  utils.book_append_sheet(wb, utils.aoa_to_sheet(quadro(true)), 'QQP INFRA');
  utils.book_append_sheet(wb, utils.aoa_to_sheet(quadro(true, false)), 'ALTERNATIVA - VIA LIMPA');
  return wb;
};

describe('QQP da VLI', () => {
  it('reconhece pelo cabeçalho CODIGO SAP, em qualquer coluna', () => {
    expect(isVliQQP(workbook())).toBe(true);
    const outro = utils.book_new();
    utils.book_append_sheet(outro, utils.aoa_to_sheet([['Código', 'Escopo', 'Unidade', 'Valor']]), 'Plan1');
    expect(isVliQQP(outro)).toBe(false);
  });

  it('usa a aba preenchida, o código SAP como código e o item quando o código se repete', () => {
    const { sheet, services } = parseVliQQP(workbook());
    expect(sheet).toBe('QQP INFRA');
    expect(services).toEqual([
      { code: 'S.VPI-00001/1', scope: '1 · MOBILIZACAO INICIAL', unit: 'VB', value: 504725.575 },
      { code: 'S.PT-01373', scope: '2 · DESMOBILIZACAO', unit: 'VB', value: 0 },
      { code: 'S.VPI-00001/9', scope: '9 · MOBILIZACAO - VIA LIMPA ESCOPO LEVE', unit: 'VB', value: 61515.1 },
      { code: 'S.VP-01612', scope: '11 · VIA LIMPA ESCOPO LEVE', unit: 'KM', value: 34784.08 },
      { code: 'S.VPC-00357', scope: '44 · ESCAVAR SOLO MEC', unit: 'M3', value: 54.16 },
    ]);
  });

  it('marca como inválidos os códigos de importações com colunas trocadas', () => {
    expect(['', 'undefined', ' null ', undefined].every(isInvalidServiceCode)).toBe(true);
    expect(isInvalidServiceCode('S.VPC-00357')).toBe(false);
  });
});
