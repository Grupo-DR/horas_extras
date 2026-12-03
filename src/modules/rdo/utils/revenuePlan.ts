/**
 * Receita bruta do Budget e do Forecast vigentes (lakehouse financeiro) aplicada às obras.
 *
 * - A obra se liga ao financeiro pelo código do nome ("3018.05 - CW..." → CC DR "3018.05").
 * - O valor do mês vai para o período de medição que TERMINA naquele mês (21/02 a 20/03 → março).
 *   Se dois períodos terminam no mesmo mês, o valor é dividido entre eles.
 * - Mês sem valor no financeiro mantém o que foi digitado.
 */
import { ContractData, MonthlyBudgetEntry, Project } from '../types';
import { splitProjectName } from './projectSummary';

export type PlanKind = 'budget' | 'forecast';

export interface RevenuePlanRow {
  tipo: PlanKind;
  cc: string;
  /** "AAAA-MM" */
  competencia: string;
  valor: number;
}

export interface RevenuePlanVersion {
  tipo: PlanKind;
  ano: number;
  nome: string;
  tipoForecast: string | null;
  revisao: number | null;
}

/** cc → tipo → competência → valor */
export type RevenueIndex = Record<string, Record<PlanKind, Record<string, number>>>;

export const projectCc = (project: Pick<Project, 'name'>): string => splitProjectName(project.name).code;

export const buildRevenueIndex = (rows: RevenuePlanRow[]): RevenueIndex => {
  const index: RevenueIndex = {};
  rows.forEach(r => {
    const byCc = (index[r.cc] ??= { budget: {}, forecast: {} });
    byCc[r.tipo][r.competencia] = (byCc[r.tipo][r.competencia] ?? 0) + r.valor;
  });
  return index;
};

/** Receita do ano (soma dos meses) de um tipo; null se o financeiro não tem nada da obra nesse ano. */
export const yearRevenue = (index: RevenueIndex, cc: string, kind: PlanKind, year: number): number | null => {
  const months = Object.entries(index[cc]?.[kind] ?? {}).filter(([m]) => m.startsWith(`${year}-`));
  return months.length ? months.reduce((s, [, v]) => s + v, 0) : null;
};

const monthOf = (entry: MonthlyBudgetEntry) => (entry.endDate || '').slice(0, 7);

/** Valor do financeiro para o período, ou null (mês sem valor: vale o digitado). */
export const periodRevenue = (
  entries: MonthlyBudgetEntry[],
  entry: MonthlyBudgetEntry,
  byMonth: Record<string, number> | undefined
): number | null => {
  const month = monthOf(entry);
  if (!byMonth || !month || byMonth[month] === undefined) return null;
  const sharing = entries.filter(e => monthOf(e) === month).length;
  return byMonth[month] / sharing;
};

/** Períodos com budget e forecast do financeiro onde houver; marca a origem de cada valor. */
export const applyRevenuePlan = (data: ContractData, cc: string, index: RevenueIndex): ContractData => {
  const plan = index[cc];
  if (!plan) return data;
  return {
    ...data,
    monthlyEntries: data.monthlyEntries.map(e => {
      const budget = periodRevenue(data.monthlyEntries, e, plan.budget);
      const forecast = periodRevenue(data.monthlyEntries, e, plan.forecast);
      return {
        ...e,
        ...(budget !== null && { budget }),
        ...(forecast !== null && { forecast }),
        planSource: { budget: budget !== null, forecast: forecast !== null },
      };
    }),
  };
};

/** Aplica o financeiro em todas as obras carregadas. */
export const applyRevenuePlanToMap = (
  map: Record<string, ContractData>,
  projects: Pick<Project, 'id' | 'name'>[],
  index: RevenueIndex
): Record<string, ContractData> => {
  const ccById = new Map(projects.map(p => [p.id, projectCc(p)]));
  return Object.fromEntries(
    Object.entries(map).map(([id, cd]) => [id, ccById.has(id) ? applyRevenuePlan(cd, ccById.get(id)!, index) : cd])
  );
};

export const versionLabel = (v: RevenuePlanVersion): string =>
  v.tipo === 'budget'
    ? `Budget ${v.ano} · ${v.nome}`
    : `Forecast ${v.ano} · ${v.tipoForecast ?? v.nome}${v.revisao ? ` (rev. ${v.revisao})` : ''}`;
