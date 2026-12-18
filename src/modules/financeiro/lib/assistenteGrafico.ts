/**
 * Gráficos do Assistente IA. A IA escreve na resposta um bloco
 *
 *   ```grafico
 *   {"tipo":"pizza","titulo":"...","unidade":"R$","series":["Gasto"],"dados":[{"rotulo":"A","valores":[123.45]}]}
 *   ```
 *
 * O servidor confere cada valor contra os números devolvidos pelas consultas daquela resposta (a IA só
 * pode copiar, nunca calcular ou estimar) e a tela desenha o bloco com recharts.
 *
 * Copiado para as Functions por functions/scripts/sync-shared.js.
 */

export type TipoGrafico = 'pizza' | 'barras' | 'barras_horizontais' | 'linha';

export interface GraficoSpec {
  tipo: TipoGrafico;
  titulo: string;
  unidade: 'R$' | '%' | '';
  series: string[];
  dados: { rotulo: string; valores: (number | null)[] }[];
}

const TIPOS: TipoGrafico[] = ['pizza', 'barras', 'barras_horizontais', 'linha'];
export const MAX_PONTOS = 40;
export const MAX_SERIES = 12;

/** Lê e normaliza o JSON de um bloco ```grafico. Devolve null se não for um gráfico utilizável. */
export const lerGrafico = (raw: string): GraficoSpec | null => {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const tipo = TIPOS.includes(o.tipo as TipoGrafico) ? (o.tipo as TipoGrafico) : null;
  if (!tipo || !Array.isArray(o.dados) || o.dados.length === 0) return null;
  const series = (Array.isArray(o.series) ? o.series : []).map(s => String(s ?? '').slice(0, 60)).slice(0, MAX_SERIES);
  const dados = (o.dados as unknown[]).slice(0, MAX_PONTOS).map(d => {
    const x = (d ?? {}) as Record<string, unknown>;
    const brutos = Array.isArray(x.valores) ? x.valores : x.valor !== undefined ? [x.valor] : [];
    return {
      rotulo: String(x.rotulo ?? '').slice(0, 80),
      valores: brutos.slice(0, MAX_SERIES).map(v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))),
    };
  });
  const nSeries = Math.max(1, series.length, ...dados.map(d => d.valores.length));
  if (tipo === 'pizza' && nSeries > 1) return null;
  while (series.length < nSeries) series.push(series.length === 0 ? 'Valor' : `Série ${series.length + 1}`);
  for (const d of dados) while (d.valores.length < nSeries) d.valores.push(null);
  if (dados.every(d => d.valores.every(v => v === null))) return null;
  const unidade = o.unidade === '%' ? '%' : o.unidade === '' ? '' : 'R$';
  return { tipo, titulo: String(o.titulo ?? '').slice(0, 120), unidade, series, dados };
};

const chaveNumero = (v: number) => Math.round(Math.abs(v) * 100);

/** Todos os números de um resultado de consulta (em centavos, sem sinal). */
export const coletarNumeros = (obj: unknown, acc: Set<number> = new Set()): Set<number> => {
  if (typeof obj === 'number' && Number.isFinite(obj)) acc.add(chaveNumero(obj));
  else if (Array.isArray(obj)) obj.forEach(v => coletarNumeros(v, acc));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach(v => coletarNumeros(v, acc));
  return acc;
};

const valorPermitido = (v: number, permitidos: Set<number>) => {
  const k = chaveNumero(v);
  return permitidos.has(k) || permitidos.has(k - 1) || permitidos.has(k + 1);
};

const RX_BLOCO = /```grafico[^\n]*\n([\s\S]*?)```/g;

/**
 * Confere os gráficos da resposta: cada valor tem de ter vindo de uma consulta desta resposta.
 * Gráfico válido volta normalizado; inválido vira um aviso no lugar.
 */
export const validarGraficos = (texto: string, permitidos: Set<number>) => {
  let aceitos = 0;
  const rejeitados: string[] = [];
  const saida = texto.replace(RX_BLOCO, (_, corpo: string) => {
    const g = lerGrafico(corpo.trim());
    if (!g) {
      rejeitados.push('formato inválido');
      return '> Não consegui montar o gráfico desta resposta. Peça de novo, se quiser.';
    }
    const fora = g.dados.flatMap(d => d.valores).filter((v): v is number => v !== null && !valorPermitido(v, permitidos));
    if (fora.length > 0) {
      rejeitados.push(`valores fora das consultas: ${fora.slice(0, 3).join(', ')}`);
      return '> Gráfico omitido: alguns valores não vieram das consultas desta resposta. Peça o gráfico de novo para eu buscar os dados.';
    }
    aceitos++;
    return '```grafico\n' + JSON.stringify(g) + '\n```';
  });
  return { texto: saida, aceitos, rejeitados };
};
