import { describe, expect, it } from 'vitest';
import { coletarNumeros, lerGrafico, validarGraficos } from './assistenteGrafico';

const bloco = (o: unknown) => '```grafico\n' + JSON.stringify(o) + '\n```';
const consulta = {
  fornecedores: [
    { fornecedor: 'A', total: -455276.44, pct_do_filtro: 7.9 },
    { fornecedor: 'B', total: -374316, pct_do_filtro: 6.5 },
  ],
};

describe('assistenteGrafico', () => {
  it('lê e normaliza o JSON', () => {
    const g = lerGrafico(JSON.stringify({ tipo: 'barras', titulo: 'T', dados: [{ rotulo: 'x', valor: 10 }, { rotulo: 'y', valores: ['20'] }] }));
    expect(g).toEqual({ tipo: 'barras', titulo: 'T', unidade: 'R$', series: ['Valor'], dados: [{ rotulo: 'x', valores: [10] }, { rotulo: 'y', valores: [20] }] });
    expect(lerGrafico('{oops')).toBeNull();
    expect(lerGrafico(JSON.stringify({ tipo: 'radar', dados: [{ rotulo: 'x', valores: [1] }] }))).toBeNull();
    expect(lerGrafico(JSON.stringify({ tipo: 'pizza', dados: [{ rotulo: 'x', valores: [1, 2] }] }))).toBeNull();
  });

  it('aceita gráfico com valores copiados das consultas (sinal e 1 centavo de folga)', () => {
    const texto = `Abertura\n\n${bloco({ tipo: 'pizza', titulo: 'Top', series: ['Gasto'], dados: [{ rotulo: 'A', valores: [455276.44] }, { rotulo: 'B', valores: [-374316.01] }] })}\n\nFim`;
    const r = validarGraficos(texto, coletarNumeros(consulta));
    expect(r.aceitos).toBe(1);
    expect(r.rejeitados).toEqual([]);
    expect(r.texto).toContain('```grafico\n{"tipo":"pizza"');
    expect(r.texto.startsWith('Abertura')).toBe(true);
  });

  it('descarta gráfico com valor que não veio das consultas', () => {
    const texto = bloco({ tipo: 'barras', series: ['Gasto'], dados: [{ rotulo: 'A', valores: [455276.44] }, { rotulo: 'B', valores: [1178373.06] }] });
    const r = validarGraficos(texto, coletarNumeros(consulta));
    expect(r.aceitos).toBe(0);
    expect(r.rejeitados[0]).toContain('1178373.06');
    expect(r.texto).not.toContain('```grafico');
  });

  it('percentuais das consultas também valem', () => {
    const texto = bloco({ tipo: 'barras', unidade: '%', series: ['Participação'], dados: [{ rotulo: 'A', valores: [7.9] }, { rotulo: 'B', valores: [6.5] }] });
    expect(validarGraficos(texto, coletarNumeros(consulta)).aceitos).toBe(1);
  });
});
