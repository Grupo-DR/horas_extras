import { describe, expect, it } from 'vitest';
import { faixaAtraso, lerPedidosCompra, saldoAberto } from './pedidosCompra';

const CAB = [
  'Filial      ', 'Agrupamento', 'Fornecedor  ', 'Loja        ', 'Razao Social', 'Tipo Docto', 'Numero PC   ', 'Item        ',
  'Produto     ', 'Desc. Produto', 'Unidade     ', 'Quantidade  ', 'Prc Unitario', 'Vlr.Total   ', 'Vl. Desconto', 'Qtd.Entregue',
  'Descrição da moeda', 'DT Emissao  ', 'Dt. Entrega ', 'Cod.Comprad.', 'Resid. Elim.', 'Tipo Op     ', 'Controle Ap.', 'Taxa Moeda  ',
  'Centro de Custo',
];
const linha = (o: Partial<Record<string, unknown>>) => [
  '0101 - DR CONSTRUTORA E SERVICOS LTDA', o.agr ?? 'Por Produto ', '003492', '01', 'LAERCIO GAZONI   ', 'Pedido de Compras',
  o.pc ?? '033691', o.item ?? '0001', o.prod ?? 'SV0084   ', o.desc ?? '', 'UN', o.q ?? 2, o.pu ?? 100, o.vt ?? 200, 0, o.ent ?? 0,
  '1 - REAL', o.em ?? 45658, o.dt ?? 45700, '', o.res ?? ' ', '', o.ap ?? 'Liberado', 0, 'cc' in o ? o.cc : '304101   ',
];

describe('lerPedidosCompra', () => {
  it('lê itens, normaliza códigos, datas e CC', () => {
    const r = lerPedidosCompra([
      CAB,
      linha({}),
      linha({ item: '2', agr: 'Por Produto LOCACAO DE RADIOS', cc: null, res: 'S', ap: 'Bloqueado', em: '05/03/2026' }),
      ['Total geral', null],
      linha({}), // repetido
    ]);
    expect(r.itens).toHaveLength(2);
    expect(r.itens[0]).toMatchObject({
      filial: '0101', pedido: '033691', item: '0001', produto: 'SV0084', razaoSocial: 'LAERCIO GAZONI',
      emissao: '2025-01-01', entrega: '2025-02-12', centroCusto: '304101', residuoEliminado: false, aprovacao: 'Liberado',
    });
    expect(r.itens[1]).toMatchObject({ item: '0002', descricao: 'LOCACAO DE RADIOS', centroCusto: '', residuoEliminado: true, aprovacao: 'Bloqueado', emissao: '2026-03-05' });
    expect(r.avisos).toEqual(['Linha 5: item 033691/0001 repetido; ignorado.']);
    expect(r.filiais).toEqual(['0101']);
    expect([r.emissaoDe, r.emissaoAte]).toEqual(['2025-01-01', '2026-03-05']);
  });

  it('recusa arquivo sem as colunas obrigatórias', () => {
    expect(() => lerPedidosCompra([['Filial', 'Produto'], ['0101', 'X']])).toThrow(/Colunas obrigatórias/);
  });

  it('saldo em aberto e faixas de atraso', () => {
    expect(saldoAberto({ quantidade: 10, qtdEntregue: 4, precoUnitario: 2.5, residuoEliminado: false })).toBe(15);
    expect(saldoAberto({ quantidade: 10, qtdEntregue: 4, precoUnitario: 2.5, residuoEliminado: true })).toBe(0);
    expect(saldoAberto({ quantidade: 1, qtdEntregue: 2, precoUnitario: 9, residuoEliminado: false })).toBe(0);
    expect(faixaAtraso('2026-12-20', '2026-12-18')).toBe('a_vencer');
    expect(faixaAtraso('2026-12-01', '2026-12-18')).toBe('ate_30');
    expect(faixaAtraso('2026-10-01', '2026-12-18')).toBe('de_31_a_90');
    expect(faixaAtraso('2026-01-01', '2026-12-18')).toBe('mais_90');
    expect(faixaAtraso(null, '2026-12-18')).toBe('sem_data');
  });
});
