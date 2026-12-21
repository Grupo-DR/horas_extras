import { describe, expect, it } from 'vitest';
import {
  aceitaCc,
  aceitaFornecedor,
  agrupar,
  comprometidoPorCc,
  concentracao,
  descricaoDoRazao,
  diasAtraso,
  digitosCc,
  ehRegularizacao,
  faixaDoAtraso,
  ItemAbertoRow,
  lerAberto,
  parteRelacionada,
  resumirComprometido,
} from './compras';

const linha = (o: Partial<{ pedido: string; entrega: string | null; saldo: number; aprovacao: string; cc: number }>): ItemAbertoRow => [
  o.pedido ?? '000001', '0001', '2026-10-01', o.entrega === undefined ? '2026-12-01' : o.entrega, 0, 'SV0001', null, 'UN',
  1, 100, o.saldo ?? 100, o.aprovacao ?? 'Liberado', o.cc ?? 0, -1, 0, 1,
];

describe('compras', () => {
  it('reconhece as empresas do grupo pelo nome', () => {
    expect(parteRelacionada('DR RENTAL LTDA')).toBe(true);
    expect(parteRelacionada('RD PARTICIPACAO E NEGOCIOS LTDA')).toBe(true);
    expect(parteRelacionada('RD Participação e Negócios')).toBe(true);
    expect(parteRelacionada('LOCALIZA RENT A CAR S/A')).toBe(false);
    expect(parteRelacionada('ADR RENTAL')).toBe(false);
  });

  it('normaliza descrição do razão e dígitos do CC', () => {
    expect(descricaoDoRazao('COMPRA LOCACAO DE VEICULOS LEVES')).toBe('LOCACAO DE VEICULOS LEVES');
    expect(descricaoDoRazao('  ')).toBeNull();
    expect(digitosCc('3.0.4.101')).toBe('304101');
    expect(digitosCc(null)).toBe('');
  });

  it('classifica o atraso pela entrega prevista', () => {
    expect(diasAtraso('2026-12-10', '2026-12-20')).toBe(10);
    expect(faixaDoAtraso(diasAtraso('2026-12-25', '2026-12-20'))).toBe('a_vencer');
    expect(faixaDoAtraso(diasAtraso('2026-12-20', '2026-12-20'))).toBe('a_vencer');
    expect(faixaDoAtraso(30)).toBe('ate_30');
    expect(faixaDoAtraso(31)).toBe('de_31_a_90');
    expect(faixaDoAtraso(91)).toBe('mais_90');
    expect(faixaDoAtraso(diasAtraso(null, '2026-12-20'))).toBe('sem_data');
  });

  it('marca regularização só com entrega 2+ dias antes da emissão', () => {
    expect(ehRegularizacao('2026-04-01', '2026-03-31')).toBe(false);
    expect(ehRegularizacao('2026-04-01', '2026-03-30')).toBe(true);
    expect(ehRegularizacao('2026-04-01', '2026-04-05')).toBe(false);
    expect(ehRegularizacao('2026-04-01', null)).toBe(false);
  });

  it('resume o comprometido por faixa, aprovação e CC', () => {
    const itens = [
      linha({ pedido: '000001', entrega: '2027-01-10', saldo: 100 }),
      linha({ pedido: '000001', entrega: '2026-12-01', saldo: 50, aprovacao: 'Bloqueado' }),
      linha({ pedido: '000002', entrega: '2026-06-01', saldo: 300, cc: -1 }),
      linha({ pedido: '000003', entrega: null, saldo: 25, cc: 1 }),
    ].map(lerAberto);
    const r = resumirComprometido(itens, '2026-12-20');
    expect(r.saldo).toBe(475);
    expect(r.pedidos).toBe(3);
    expect(r.porFaixa).toEqual({ a_vencer: 100, ate_30: 50, de_31_a_90: 0, mais_90: 300, sem_data: 25 });
    expect(r.porAprovacao).toEqual({ Liberado: 425, Bloqueado: 50 });
    expect(r.semCc).toBe(300);

    const porCc = comprometidoPorCc(itens, '2026-12-20');
    expect(porCc.map(c => [c.cc, c.saldo, c.pedidos])).toEqual([[-1, 300, 1], [0, 150, 1], [1, 25, 1]]);
  });

  it('agrupa, mede concentração e aplica filtros', () => {
    const g = agrupar([{ k: 'a', v: 1 }, { k: 'b', v: 5 }, { k: 'a', v: 3 }], x => x.k, x => x.v);
    expect(g).toEqual([{ chave: 'b', valor: 5, qtd: 1 }, { chave: 'a', valor: 4, qtd: 2 }]);
    expect(concentracao(g, 1)).toBeCloseTo(5 / 9);
    expect(concentracao([], 3)).toBe(0);
    expect(aceitaCc(3, [])).toBe(true);
    expect(aceitaCc(-1, [2, 3])).toBe(false);
    const grupo = { codigo: '1', nome: 'DR RENTAL', parteRelacionada: true };
    expect(aceitaFornecedor(grupo, 'todos')).toBe(true);
    expect(aceitaFornecedor(grupo, 'terceiros')).toBe(false);
    expect(aceitaFornecedor(grupo, 'partes')).toBe(true);
    expect(aceitaFornecedor(undefined, 'terceiros')).toBe(true);
  });
});
