import { describe, expect, it } from 'vitest';
import {
  chaveProduto,
  CompraPreco,
  CompraPrecoRow,
  compraValida,
  familiaDaDescricao,
  lerProduto,
  mediana,
  paraLinhaProduto,
  precosPorFornecedor,
  resumirProduto,
  seriePorMes,
} from './precos';

const compra = (emissao: string, preco: number, o: Partial<CompraPreco> = {}): CompraPreco => ({
  produto: 'EPI2430', pedido: '000001', item: '0001', emissao, fornecedor: '000100', fornecedorNome: 'SOVAN',
  preco, quantidade: 10, cc: '304101', aprovacao: 'Liberado', ...o,
});

describe('precos', () => {
  it('junta os tamanhos de um mesmo produto pela descrição', () => {
    const f = familiaDaDescricao('BOTINA COURO METATARSO C/ BICO N°35');
    expect(f).toBe('BOTINA COURO METATARSO C/BICO');
    expect(familiaDaDescricao('BOTINA COURO METATARSO C/BICO Nº40')).toBe(f);
    expect(familiaDaDescricao('BOTINA COURO METATARSO C/ BICO NAº36')).toBe(f);
    expect(familiaDaDescricao('CAMISA LARANJA TAM EXGG')).toBe('CAMISA LARANJA');
    expect(familiaDaDescricao('LUVA VAQUETA TAM 10')).toBe('LUVA VAQUETA');
    // Medidas que fazem parte do produto não são tamanho.
    expect(familiaDaDescricao('PARAFUSO 1/2 X 2')).toBe('PARAFUSO 1/2 X 2');
    expect(familiaDaDescricao('TELHA GALVANIZADA 3M X 1,10M')).toBe('TELHA GALVANIZADA 3M X 1,10M');
    expect(familiaDaDescricao('   ')).toBeNull();
    expect(chaveProduto('EPI2430', null)).toBe('P:EPI2430');
    expect(chaveProduto('EPI2430', 'BOTINA COURO METATARSO C/ BICO N°35')).toBe(`F:${f}`);
  });

  it('calcula último preço, mediana dos 12 meses anteriores e impacto', () => {
    const p = resumirProduto('F:BOTINA', 'BOTINA', 'UN', [
      compra('2025-01-10', 330),                // fora da janela de 12 meses
      compra('2026-02-01', 142),
      compra('2026-05-01', 149),
      compra('2026-08-01', 118, { fornecedor: '000200' }),
      compra('2026-11-20', 198, { produto: 'EPI2419' }),
      compra('2026-11-20', 369, { produto: 'EPI2408', fornecedor: '000300' }),
    ])!;
    expect(p.compras).toBe(6);
    expect(p.codigos).toEqual(['EPI2408', 'EPI2419', 'EPI2430']);
    expect(p.fornecedores).toBe(3);
    expect(p.ultima).toBe('2026-11-20');
    expect(p.ultimoPreco).toBe(283.5);          // mediana de 198 e 369
    expect(p.referencia).toBe(142);             // mediana de 142, 149, 118
    expect(p.variacao).toBeCloseTo(283.5 / 142 - 1, 4);
    expect(p.impactoAnual).toBeCloseTo((283.5 - 142) * 50, 2);
    expect(p.minimo12m).toBe(118);
    expect(p.maximo12m).toBe(369);
    expect(p.inconsistente).toBe(false);
    expect(lerProduto(paraLinhaProduto(p))).toEqual(p);
  });

  it('sem compras anteriores não há referência; dispersão alta marca inconsistência', () => {
    const unica = resumirProduto('P:X', 'X', 'UN', [compra('2026-01-01', 10)])!;
    expect(unica.referencia).toBeNull();
    expect(unica.variacao).toBeNull();
    expect(unica.impactoAnual).toBeNull();
    const fio = resumirProduto('P:MC0304', 'FIO', 'MT', [compra('2026-01-01', 2.3), compra('2026-03-01', 430)])!;
    expect(fio.inconsistente).toBe(true);
    expect(resumirProduto('P:Y', 'Y', 'UN', [])).toBeNull();
  });

  it('filtra compras que não entram na análise', () => {
    const base = { preco: 10, quantidade: 1, aprovacao: 'Liberado', residuoEliminado: false, entregue: 0 };
    expect(compraValida(base)).toBe(true);
    expect(compraValida({ ...base, aprovacao: 'Reprovado' })).toBe(false);
    expect(compraValida({ ...base, aprovacao: 'Bloqueado' })).toBe(true);
    expect(compraValida({ ...base, residuoEliminado: true })).toBe(false);
    expect(compraValida({ ...base, residuoEliminado: true, entregue: 1 })).toBe(true);
    expect(compraValida({ ...base, preco: 0 })).toBe(false);
  });

  it('monta série mensal e comparativo por fornecedor', () => {
    const rows: CompraPrecoRow[] = [
      ['000001', '0001', '2026-09-02', 0, 149, 10, '304101', 'Liberado', 0],
      ['000002', '0001', '2026-09-20', 1, 118, 5, null, 'Liberado', 0],
      ['000003', '0001', '2026-09-25', 0, 160, 5, null, 'Liberado', 0],
      ['000004', '0001', '2026-10-05', 2, 369, 2, null, 'Bloqueado', 0],
    ];
    expect(seriePorMes(rows)).toEqual([
      { anoMes: 202609, mediana: 149, minimo: 118, maximo: 160, compras: 3 },
      { anoMes: 202610, mediana: 369, minimo: 369, maximo: 369, compras: 1 },
    ]);
    const f = precosPorFornecedor(rows);
    expect(f.map(x => [x.fornecedor, x.mediana, x.ultimoPreco])).toEqual([[1, 118, 118], [0, 154.5, 160], [2, 369, 369]]);
    expect(mediana([])).toBeNull();
  });
});
