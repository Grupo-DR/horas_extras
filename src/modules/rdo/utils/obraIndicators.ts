/**
 * Indicadores das obras (aba "Indicadores" do RDO Online): previsto acumulado × realizado acumulado
 * até o fim de um mês, por obra e consolidado.
 *
 * - Avanço financeiro: Curva S (R$ semanais da linha de base vigente × realizado).
 * - Mão de obra direta, indireta e equipamentos: homem/mês (ou equipamento/mês) acumulado.
 *   Previsto = histograma (monthlyPlan). Realizado = efetivo médio diário do mês nos RDOs,
 *   somado mês a mês — mesma média usada na Análise do Histograma.
 *
 * Funções puras; a tela só formata.
 */
import type { HistogramItem, RDOData, SCurveDoc, Team } from '../types';
import { buildWeeks } from './sCurve';
import { getRdoMonthKey, normalizeItemName } from './histogramUtils';
import { classificarFuncao } from './rdoCalendar';

export type IndicadorId = 'FINANCEIRO' | 'MOD' | 'MOI' | 'EQUIP';

export const INDICADORES: { id: IndicadorId; label: string; unidade: string }[] = [
  { id: 'FINANCEIRO', label: 'Avanço Financeiro', unidade: 'R$' },
  { id: 'MOD', label: 'Mão de Obra Direta', unidade: 'homem/mês' },
  { id: 'MOI', label: 'Mão de Obra Indireta', unidade: 'homem/mês' },
  { id: 'EQUIP', label: 'Equipamentos', unidade: 'equipamento/mês' },
];

export interface IndicadorValor {
  previsto: number;
  realizado: number;
  /** realizado / previsto − 1 (null sem previsto). */
  desvio: number | null;
  /** true = dentro do esperado; null = sem dados para avaliar. */
  ok: boolean | null;
  /** Há base para o indicador (curva S lançada ou histograma cadastrado). */
  temBase: boolean;
}

export type IndicadoresObra = Record<IndicadorId, IndicadorValor>;

export interface ObraIndicadoresRow {
  projectId: string;
  indicadores: IndicadoresObra;
}

/**
 * Regra do status: no financeiro, estar acima do previsto é bom; nos recursos (mão de obra e
 * equipamentos), ficar no previsto ou abaixo dele é bom (mesma produção com menos recurso).
 */
export const MAIOR_EH_MELHOR: Record<IndicadorId, boolean> = {
  FINANCEIRO: true, MOD: false, MOI: false, EQUIP: false,
};

export const avaliar = (id: IndicadorId, previsto: number, realizado: number, temBase: boolean): IndicadorValor => {
  const desvio = previsto > 0 ? realizado / previsto - 1 : null;
  let ok: boolean | null = null;
  if (temBase && previsto > 0) ok = MAIOR_EH_MELHOR[id] ? realizado >= previsto : realizado <= previsto;
  return { previsto, realizado, desvio, ok, temBase };
};

// ─── Avanço financeiro (Curva S) ─────────────────────────────────────────────

/** Previsto (linha de base vigente) e realizado acumulados em R$ nas semanas que começam até o fim do mês. */
export const financeiroAte = (curve: SCurveDoc | null | undefined, monthKey: string): { previsto: number; realizado: number; temBase: boolean } => {
  if (!curve || !curve.baselines?.length) return { previsto: 0, realizado: 0, temBase: false };
  const vigente = curve.baselines[curve.baselines.length - 1];
  const prev = vigente?.financeiro ?? {};
  const real = curve.realizado?.financeiro ?? {};
  let previsto = 0;
  let realizado = 0;
  let temPrevisto = false;
  for (const w of buildWeeks(curve.startWeek, curve.weekCount)) {
    const p = prev[w.key];
    if (typeof p === 'number' && Number.isFinite(p) && p !== 0) temPrevisto = true;
    if (w.key.slice(0, 7) > monthKey) continue;
    if (typeof p === 'number' && Number.isFinite(p)) previsto += p;
    const r = real[w.key];
    if (typeof r === 'number' && Number.isFinite(r)) realizado += r;
  }
  return { previsto, realizado, temBase: temPrevisto };
};

// ─── Recursos (histograma × RDOs) ────────────────────────────────────────────

type Recurso = 'MOD' | 'MOI' | 'EQUIP';

/** Total previsto acumulado por categoria até o mês (soma das quantidades mensais do histograma). */
export const recursosPrevistosAte = (histograms: HistogramItem[], monthKey: string): Record<Recurso, number> => {
  const out: Record<Recurso, number> = { MOD: 0, MOI: 0, EQUIP: 0 };
  for (const h of histograms) {
    const alvo: Recurso = h.category === 'EQUIPAMENTOS' ? 'EQUIP' : h.category === 'MAO_OBRA_INDIRETA' ? 'MOI' : 'MOD';
    for (const p of h.monthlyPlan ?? []) {
      if (p.monthKey <= monthKey) out[alvo] += Number(p.quantity) || 0;
    }
  }
  return out;
};

/** Categorias que têm histograma cadastrado (para saber se o indicador tem base). */
const recursosComBase = (histograms: HistogramItem[]): Record<Recurso, boolean> => {
  const out: Record<Recurso, boolean> = { MOD: false, MOI: false, EQUIP: false };
  for (const h of histograms) {
    const temQtd = (h.monthlyPlan ?? []).some(p => (Number(p.quantity) || 0) > 0);
    if (!temQtd) continue;
    out[h.category === 'EQUIPAMENTOS' ? 'EQUIP' : h.category === 'MAO_OBRA_INDIRETA' ? 'MOI' : 'MOD'] = true;
  }
  return out;
};

/**
 * MOD ou MOI de uma função do RDO: categoria do item do histograma com o mesmo nome; senão,
 * pela regra de nomes do calendário (supervisão e apoio = MOI).
 */
export const classificarMaoDeObra = (role: string, porNome: Map<string, 'MOD' | 'MOI'>): 'MOD' | 'MOI' =>
  porNome.get(normalizeItemName(role)) ?? classificarFuncao(role);

/**
 * Efetivo médio diário por mês e categoria: soma das quantidades do mês ÷ dias com RDO no mês.
 * Equivale a somar a média diária de cada função (cálculo da Análise do Histograma).
 */
export const recursosRealizadosPorMes = (rdos: RDOData[], histograms: HistogramItem[]): Map<string, Record<Recurso, number>> => {
  const porNome = new Map<string, 'MOD' | 'MOI'>();
  for (const h of histograms) {
    if (h.category === 'MAO_OBRA_DIRETA') porNome.set(h.normalizedName, 'MOD');
    else if (h.category === 'MAO_OBRA_INDIRETA') porNome.set(h.normalizedName, 'MOI');
  }
  const somas = new Map<string, { dias: Set<string>; MOD: number; MOI: number; EQUIP: number }>();
  for (const r of rdos) {
    const mes = getRdoMonthKey(r.date ?? '');
    if (!/^\d{4}-\d{2}$/.test(mes)) continue;
    let acc = somas.get(mes);
    if (!acc) { acc = { dias: new Set(), MOD: 0, MOI: 0, EQUIP: 0 }; somas.set(mes, acc); }
    acc.dias.add(r.date);
    for (const w of r.workforce ?? []) acc[classificarMaoDeObra(w.role ?? '', porNome)] += Number(w.count) || 0;
    for (const e of r.equipment ?? []) acc.EQUIP += Number(e.count) || 0;
  }
  const out = new Map<string, Record<Recurso, number>>();
  for (const [mes, acc] of somas) {
    const dias = acc.dias.size || 1;
    out.set(mes, { MOD: acc.MOD / dias, MOI: acc.MOI / dias, EQUIP: acc.EQUIP / dias });
  }
  return out;
};

export const recursosRealizadosAte = (porMes: Map<string, Record<Recurso, number>>, monthKey: string): Record<Recurso, number> => {
  const out: Record<Recurso, number> = { MOD: 0, MOI: 0, EQUIP: 0 };
  for (const [mes, v] of porMes) {
    if (mes > monthKey) continue;
    out.MOD += v.MOD; out.MOI += v.MOI; out.EQUIP += v.EQUIP;
  }
  return out;
};

// ─── Montagem por obra e consolidado ─────────────────────────────────────────

export interface IndicadoresInput {
  projectIds: string[];
  curves: Map<string, SCurveDoc>;
  histograms: Map<string, HistogramItem[]>;
  /** RDOs já agrupados por obra. */
  rdosPorObra: Map<string, RDOData[]>;
  monthKey: string;
}

/** RDOs agrupados por obra (o RDO aponta para a turma; a turma, para a obra). */
export const agruparRdosPorObra = (rdos: RDOData[], teams: Team[]): Map<string, RDOData[]> => {
  const obraDaTurma = new Map(teams.map(t => [t.id, t.projectId]));
  const out = new Map<string, RDOData[]>();
  for (const r of rdos) {
    const pid = obraDaTurma.get(r.teamId) ?? r.projectId;
    if (!pid) continue;
    const lista = out.get(pid);
    if (lista) lista.push(r); else out.set(pid, [r]);
  }
  return out;
};

export const calcularIndicadoresObra = (
  curve: SCurveDoc | undefined,
  histograms: HistogramItem[],
  rdos: RDOData[],
  monthKey: string,
): IndicadoresObra => {
  const fin = financeiroAte(curve, monthKey);
  const prev = recursosPrevistosAte(histograms, monthKey);
  const base = recursosComBase(histograms);
  const real = recursosRealizadosAte(recursosRealizadosPorMes(rdos, histograms), monthKey);
  return {
    FINANCEIRO: avaliar('FINANCEIRO', fin.previsto, fin.realizado, fin.temBase),
    MOD: avaliar('MOD', prev.MOD, real.MOD, base.MOD),
    MOI: avaliar('MOI', prev.MOI, real.MOI, base.MOI),
    EQUIP: avaliar('EQUIP', prev.EQUIP, real.EQUIP, base.EQUIP),
  };
};

export const calcularIndicadores = (input: IndicadoresInput): { obras: ObraIndicadoresRow[]; consolidado: IndicadoresObra } => {
  const obras = input.projectIds.map(projectId => ({
    projectId,
    indicadores: calcularIndicadoresObra(
      input.curves.get(projectId),
      input.histograms.get(projectId) ?? [],
      input.rdosPorObra.get(projectId) ?? [],
      input.monthKey,
    ),
  }));
  return { obras, consolidado: consolidar(obras) };
};

/** Soma só as obras que têm base para o indicador (sem curva/histograma, o realizado não tem com o que comparar). */
export const consolidar = (obras: ObraIndicadoresRow[]): IndicadoresObra => {
  const out = {} as IndicadoresObra;
  for (const { id } of INDICADORES) {
    let previsto = 0;
    let realizado = 0;
    let temBase = false;
    for (const o of obras) {
      const v = o.indicadores[id];
      if (!v.temBase) continue;
      temBase = true;
      previsto += v.previsto;
      realizado += v.realizado;
    }
    out[id] = avaliar(id, previsto, realizado, temBase);
  }
  return out;
};

// ─── Meses e textos ──────────────────────────────────────────────────────────

/** Meses disponíveis: da primeira semana/mês com dado até o último, em ordem. */
export const mesesDisponiveis = (curves: SCurveDoc[], histograms: HistogramItem[], rdos: RDOData[]): string[] => {
  const set = new Set<string>();
  for (const c of curves) for (const w of buildWeeks(c.startWeek, c.weekCount)) set.add(w.key.slice(0, 7));
  for (const h of histograms) for (const p of h.monthlyPlan ?? []) if (/^\d{4}-\d{2}$/.test(p.monthKey)) set.add(p.monthKey);
  for (const r of rdos) { const m = getRdoMonthKey(r.date ?? ''); if (/^\d{4}-\d{2}$/.test(m)) set.add(m); }
  return [...set].sort();
};

/** Mês padrão: o mês corrente, se houver dado; senão o último mês com dado antes dele; senão o primeiro. */
export const mesPadrao = (meses: string[], hoje: Date = new Date()): string => {
  if (!meses.length) return '';
  const atual = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  const anteriores = meses.filter(m => m <= atual);
  return anteriores.length ? anteriores[anteriores.length - 1] : meses[0];
};

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const rotuloMes = (monthKey: string): string => {
  const [y, m] = monthKey.split('-');
  return `${MESES[Number(m) - 1] ?? m}/${y}`;
};

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const pct2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatarValor = (id: IndicadorId, v: number): string =>
  id === 'FINANCEIRO' ? brl.format(v) : num0.format(v);

export const formatarDesvio = (desvio: number | null): string =>
  desvio === null ? '—' : `${desvio > 0 ? '+' : desvio < 0 ? '−' : ''}${pct2.format(Math.abs(desvio) * 100)}%`;

/** Texto da coluna "Análise", no formato do relatório de indicadores. */
export const textoAnalise = (id: IndicadorId, v: IndicadorValor): string => {
  if (!v.temBase) {
    return id === 'FINANCEIRO'
      ? 'Sem Curva S financeira lançada.'
      : 'Sem histograma cadastrado para esta categoria.';
  }
  const unidade = INDICADORES.find(i => i.id === id)?.unidade ?? '';
  const sufixo = id === 'FINANCEIRO' ? '' : ` ${unidade}`;
  const valores = `Previsto Acumulado ${formatarValor(id, v.previsto)}${sufixo} e Realizado Acumulado ${formatarValor(id, v.realizado)}${sufixo}.`;
  if (v.desvio === null) return `Sem previsto até o mês. ${valores}`;
  const abs = pct2.format(Math.abs(v.desvio) * 100);
  const lado = Math.abs(v.desvio) < 0.00005 ? 'Igual ao previsto.' : `${abs}% ${v.desvio > 0 ? 'acima' : 'abaixo'} do previsto.`;
  return `${lado} ${valores}`;
};
