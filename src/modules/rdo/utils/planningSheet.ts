/**
 * Planilha do planejamento: um período de medição (ex.: 21/02 a 20/03) dia a dia, com budget,
 * planejado e real (produção dos RDOs), e os saldos do real em relação ao planejado e ao budget.
 * Funções puras; a tela só formata.
 */
import { MonthlyBudgetEntry, Project, RDOData } from '../types';
import { calculateRDOTotal } from '../utils';
import { DiaGrade, isoDoRdo, semanasDoIntervalo } from './rdoCalendar';

/** De onde veio o budget mostrado: rateio por turma, total do período, ou nenhum cadastrado. */
export type FonteBudget = 'RATEIO' | 'PERIODO' | 'SEM_BUDGET';

export interface DiaPlanilha extends DiaGrade {
  diaUtil: boolean;
  budget: number;
  planejado: number;
  /** Produção dos RDOs do dia; null nos dias futuros. */
  real: number | null;
  rdos: number;
  /** real − planejado; null nos dias futuros. */
  saldoPlanejado: number | null;
  /** real − budget; null nos dias futuros. */
  saldoBudget: number | null;
}

export interface TotaisPlanilha {
  budget: number;
  planejado: number;
  real: number;
  /** Até hoje: real acumulado − planejado acumulado. */
  saldoPlanejado: number;
  /** Até hoje: real acumulado − budget acumulado. */
  saldoBudget: number;
}

export interface Planilha {
  /** Grade de semanas do período (dias fora do período com ativo = false). */
  semanas: DiaPlanilha[][];
  /** Só os dias do período, em ordem. */
  dias: DiaPlanilha[];
  budgetPeriodo: number;
  fonteBudget: FonteBudget;
  diasUteis: number;
  totais: TotaisPlanilha;
}

export interface EntradaPlanilha {
  periodo: Pick<MonthlyBudgetEntry, 'startDate' | 'endDate' | 'budget' | 'teamAllocations'>;
  /** Turmas consideradas (uma turma, ou todas as turmas da obra). */
  teamIds: string[];
  /** Todas as turmas da obra: sem rateio cadastrado, usa o budget total do período. */
  todasAsTurmas: boolean;
  /** Valor planejado de uma turma num dia (já com as edições ainda não salvas). */
  planejadoDe: (teamId: string, iso: string) => number;
  rdos: RDOData[];
  project: Project | null;
  hoje?: Date;
}

export const ehDiaUtil = (iso: string) => {
  const diaSemana = new Date(`${iso}T00:00:00`).getDay();
  return diaSemana !== 0 && diaSemana !== 6;
};

const isoDe = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Budget do período para as turmas consideradas, e de onde ele veio. */
export const budgetDoPeriodo = (
  periodo: EntradaPlanilha['periodo'], teamIds: string[], todasAsTurmas: boolean
): { valor: number; fonte: FonteBudget } => {
  const rateio = (periodo.teamAllocations ?? [])
    .filter(a => teamIds.includes(a.teamId))
    .reduce((s, a) => s + (a.budgetValue || 0), 0);
  if (rateio > 0) return { valor: rateio, fonte: 'RATEIO' };
  if (todasAsTurmas && periodo.budget > 0) return { valor: periodo.budget, fonte: 'PERIODO' };
  return { valor: 0, fonte: 'SEM_BUDGET' };
};

export const montarPlanilha = ({
  periodo, teamIds, todasAsTurmas, planejadoDe, rdos, project, hoje = new Date(),
}: EntradaPlanilha): Planilha => {
  const grade = semanasDoIntervalo(periodo.startDate, periodo.endDate);
  const diasDoPeriodo = grade.flat().filter(d => d.ativo);
  const diasUteis = diasDoPeriodo.filter(d => ehDiaUtil(d.iso)).length;
  const { valor: budgetPeriodo, fonte: fonteBudget } = budgetDoPeriodo(periodo, teamIds, todasAsTurmas);
  const budgetDiario = diasUteis ? budgetPeriodo / diasUteis : 0;
  const hojeIso = isoDe(hoje);

  const equipes = new Set(teamIds);
  const producaoPorDia = new Map<string, { valor: number; rdos: number }>();
  for (const rdo of rdos) {
    const iso = isoDoRdo(rdo);
    if (!iso || !equipes.has(rdo.teamId) || iso < periodo.startDate || iso > periodo.endDate) continue;
    const atual = producaoPorDia.get(iso) ?? { valor: 0, rdos: 0 };
    producaoPorDia.set(iso, { valor: atual.valor + calculateRDOTotal(rdo, project ?? undefined), rdos: atual.rdos + 1 });
  }

  const totais: TotaisPlanilha = { budget: 0, planejado: 0, real: 0, saldoPlanejado: 0, saldoBudget: 0 };
  const semanas = grade.map(semana => semana.map((dia): DiaPlanilha => {
    const diaUtil = ehDiaUtil(dia.iso);
    if (!dia.ativo) {
      return { ...dia, diaUtil, budget: 0, planejado: 0, real: null, rdos: 0, saldoPlanejado: null, saldoBudget: null };
    }
    const budget = diaUtil ? budgetDiario : 0;
    const planejado = teamIds.reduce((s, teamId) => s + planejadoDe(teamId, dia.iso), 0);
    const producao = producaoPorDia.get(dia.iso);
    const futuro = dia.iso > hojeIso && !producao;
    const real = futuro ? null : producao?.valor ?? 0;

    totais.budget += budget;
    totais.planejado += planejado;
    if (real !== null) {
      totais.real += real;
      totais.saldoPlanejado += real - planejado;
      totais.saldoBudget += real - budget;
    }
    return {
      ...dia, diaUtil, budget, planejado, real, rdos: producao?.rdos ?? 0,
      saldoPlanejado: real === null ? null : real - planejado,
      saldoBudget: real === null ? null : real - budget,
    };
  }));

  return {
    semanas,
    dias: semanas.flat().filter(d => d.ativo),
    budgetPeriodo,
    fonteBudget,
    diasUteis,
    totais,
  };
};
