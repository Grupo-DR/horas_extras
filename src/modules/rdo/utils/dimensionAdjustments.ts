/**
 * Ajustes das dimensões de recursos (Inteligência Contratual › Validação › Equivalências) sem
 * reimportar a planilha: aditivo de prazo e/ou de quantidade num item, e item novo (que pode
 * reaproveitar os valores de um item existente).
 *
 * Funções puras; a tela só monta o formulário e grava o resultado.
 */
import type { DimensionGroup, DimensionItem } from '../src/analytics/types/analyticsTypes';
import { normalizeItemName } from '../src/analytics/core/normalizer';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** "2026-08" → "Ago/2026" (mesmo rótulo do importador da planilha). */
export const rotuloMesDimensao = (monthKey: string): string => {
  const [y, m] = monthKey.split('-');
  return `${MESES[Number(m) - 1] ?? m}/${y}`;
};

/** Meses AAAA-MM de um intervalo de datas AAAA-MM-DD (inclusive). Vazio se o intervalo for inválido. */
export const mesesEntre = (inicio: string, fim: string): string[] => {
  if (!/^\d{4}-\d{2}/.test(inicio) || !/^\d{4}-\d{2}/.test(fim)) return [];
  const out: string[] = [];
  let [y, m] = inicio.slice(0, 7).split('-').map(Number);
  const fimKey = fim.slice(0, 7);
  for (let guard = 0; guard < 240; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > fimKey) break;
    out.push(key);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
};

/** Último dia do mês AAAA-MM, como AAAA-MM-DD. */
export const fimDoMes = (monthKey: string): string => {
  const [y, m] = monthKey.split('-').map(Number);
  return `${monthKey}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

/** Vigência efetiva do item: datas da planilha ou, na falta, o primeiro e o último mês do plano. */
export const vigenciaDoItem = (item: DimensionItem): { inicio: string; fim: string } => {
  const meses = (item.monthlyPlan ?? []).map(p => p.monthKey).filter(k => /^\d{4}-\d{2}$/.test(k)).sort();
  return {
    inicio: item.iStart || (meses.length ? `${meses[0]}-01` : ''),
    fim: item.iEnd || (meses.length ? fimDoMes(meses[meses.length - 1]) : ''),
  };
};

/** Quantidade do último mês do plano com quantidade maior que zero (valor reaproveitado no aditivo). */
export const ultimaQuantidade = (item: DimensionItem): number => {
  const plano = [...(item.monthlyPlan ?? [])].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  for (let i = plano.length - 1; i >= 0; i--) if ((Number(plano[i].quantity) || 0) > 0) return Number(plano[i].quantity);
  return 0;
};

export interface AditivoItem {
  /** Nova data de fim (AAAA-MM-DD). Igual ou depois do fim atual. */
  novoFim: string;
  /** Primeiro mês (AAAA-MM) que recebe a quantidade informada. */
  aPartirDe: string;
  /** Quantidade mensal a partir de `aPartirDe` até o novo fim. */
  quantidade: number;
  /** Custo unitário mensal; se omitido, mantém o atual. */
  custoMensal?: number;
}

/**
 * Aplica um aditivo ao item: estende a vigência até `novoFim` e grava `quantidade` em todos os
 * meses de `aPartirDe` até o novo fim. Os meses anteriores mantêm o plano atual.
 */
export const aditivarItem = (item: DimensionItem, aditivo: AditivoItem, agora = new Date().toISOString()): DimensionItem => {
  const { inicio, fim } = vigenciaDoItem(item);
  const novoFim = aditivo.novoFim > fim ? aditivo.novoFim : fim;
  const atual = new Map((item.monthlyPlan ?? []).map(p => [p.monthKey, Number(p.quantity) || 0]));
  const meses = mesesEntre(inicio || `${aditivo.aPartirDe}-01`, novoFim);
  const monthlyPlan = meses.map(monthKey => ({
    monthKey,
    monthLabel: rotuloMesDimensao(monthKey),
    quantity: monthKey >= aditivo.aPartirDe ? aditivo.quantidade : (atual.get(monthKey) ?? 0),
  }));
  const custo = aditivo.custoMensal ?? item.monthlyUnitCost;
  return {
    ...item,
    iEnd: novoFim,
    monthlyPlan,
    monthlyUnitCost: custo,
    hasMissingCost: !(custo > 0),
    ajustadoEm: agora,
  };
};

export interface NovoItemDimensao {
  nome: string;
  equivalenciaRdo: string;
  grupo: DimensionGroup;
  custoMensal: number;
  inicio: string;
  fim: string;
  quantidade: number;
}

/** Item novo, cadastrado na tela (origem MANUAL), com a mesma quantidade em todos os meses da vigência. */
export const criarItemDimensao = (dados: NovoItemDimensao, agora = new Date().toISOString()): DimensionItem => {
  const equivalencia = dados.equivalenciaRdo.trim();
  return {
    name: dados.nome.trim(),
    normalizedName: normalizeItemName(dados.nome),
    rdoEquivalent: equivalencia || undefined,
    rdoEquivalentNormalized: equivalencia ? normalizeItemName(equivalencia) : undefined,
    group: dados.grupo,
    monthlyUnitCost: dados.custoMensal,
    hasMissingCost: !(dados.custoMensal > 0),
    hasMissingGroup: false,
    monthlyPlan: mesesEntre(dados.inicio, dados.fim).map(monthKey => ({
      monthKey, monthLabel: rotuloMesDimensao(monthKey), quantity: dados.quantidade,
    })),
    iStart: dados.inicio,
    iEnd: dados.fim,
    origem: 'MANUAL',
    ajustadoEm: agora,
  };
};

/** Há itens criados ou aditivados na tela (reimportar a planilha apaga esses ajustes). */
export const temAjustesManuais = (items: DimensionItem[] | undefined): boolean =>
  (items ?? []).some(i => i.origem === 'MANUAL' || !!i.ajustadoEm);
