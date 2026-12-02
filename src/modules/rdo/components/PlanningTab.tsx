import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, CalendarRange, Pencil, Save } from 'lucide-react';
import { toast } from 'sonner';
import { ContractData, DailyPlan, MonthlyBudgetEntry, Project, RDOData, Team } from '../types';
import { formatMoneyCompact, generateUUID } from '../utils';
import { makePlanId } from '../services/dailyPlanService';
import { emptyContractData } from '../services/contractDataService';
import { montarPlanilha } from '../utils/planningSheet';
import { useCanWriteRdo } from '../hooks/useCanWriteRdo';
import { Button, EmptyState, PageHeader, Select } from './ui';
import { PeriodDraft, PeriodFormModal } from './planning/PeriodFormModal';
import { PlanningSheetTable } from './planning/PlanningSheetTable';
import { PlanningCalendar } from './planning/PlanningCalendar';

interface PlanningTabProps {
  projects: Project[];
  teams: Team[];
  rdos: RDOData[];
  dailyPlans: DailyPlan[];
  onSave: (plans: DailyPlan[]) => Promise<void>;
  contractDataMap: Record<string, ContractData>;
  onSaveContractData: (data: ContractData) => Promise<void>;
}

const ALL_TEAMS = 'ALL';
/** Chave das edições ainda não salvas: "<teamId>_<AAAA-MM-DD>". */
const editKey = (teamId: string, iso: string) => `${teamId}_${iso}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

/** Período que contém hoje; senão o mais recente. */
const defaultPeriodId = (periods: MonthlyBudgetEntry[]) => {
  const today = todayIso();
  return (periods.find(p => p.startDate <= today && p.endDate >= today) ?? periods[periods.length - 1])?.id ?? '';
};

const Indicador: React.FC<{ rotulo: string; valor: number; saldo?: boolean; dica?: string }> = ({ rotulo, valor, saldo, dica }) => (
  <div className="bg-white px-4 py-2.5" title={dica}>
    <div className="text-xs text-slate-500">{rotulo}</div>
    <div className={`text-lg font-semibold tabular-nums ${saldo ? (valor >= 0 ? 'text-emerald-700' : 'text-rose-600') : 'text-slate-900'}`}>
      {saldo && valor > 0 ? '+' : ''}{formatMoneyCompact(valor)}
    </div>
  </div>
);

/**
 * Planejamento diário: o período de medição dia a dia (tabela) e no calendário, com budget,
 * planejado por turma e o real vindo dos RDOs.
 */
export const PlanningTab: React.FC<PlanningTabProps> = ({
  projects, teams, rdos, dailyPlans, onSave, contractDataMap, onSaveContractData,
}) => {
  const canWrite = useCanWriteRdo();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [teamFilter, setTeamFilter] = useState(ALL_TEAMS);
  const [periodId, setPeriodId] = useState('');
  const [edits, setEdits] = useState<Map<string, number>>(new Map());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [periodModal, setPeriodModal] = useState<'NEW' | 'EDIT' | null>(null);
  const [saving, setSaving] = useState(false);

  const project = projects.find(p => p.id === projectId) ?? null;
  const contractData = contractDataMap[projectId] ?? null;
  const periods = useMemo(
    () => [...(contractData?.monthlyEntries ?? [])].filter(p => p.startDate && p.endDate).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [contractData]
  );
  const period = periods.find(p => p.id === periodId) ?? null;
  const projectTeams = useMemo(() => teams.filter(t => t.projectId === projectId), [teams, projectId]);
  const teamIds = useMemo(
    () => (teamFilter === ALL_TEAMS ? projectTeams.map(t => t.id) : [teamFilter]),
    [teamFilter, projectTeams]
  );
  const selectedTeam = projectTeams.find(t => t.id === teamFilter) ?? null;

  // Ao trocar de obra (ou ao carregar os períodos), abre no período de hoje.
  useEffect(() => {
    if (!periods.some(p => p.id === periodId)) setPeriodId(defaultPeriodId(periods));
  }, [periods, periodId]);

  const savedPlan = useCallback(
    (teamId: string, iso: string) => dailyPlans.find(p => p.id === makePlanId(projectId, teamId, iso))?.value ?? 0,
    [dailyPlans, projectId]
  );
  const plannedValue = useCallback(
    (teamId: string, iso: string) => edits.get(editKey(teamId, iso)) ?? savedPlan(teamId, iso),
    [edits, savedPlan]
  );

  const sheet = useMemo(
    () => period && montarPlanilha({
      periodo: period, teamIds, todasAsTurmas: teamFilter === ALL_TEAMS, planejadoDe: plannedValue, rdos, project,
    }),
    [period, teamIds, teamFilter, plannedValue, rdos, project]
  );

  const editedDays = useMemo(
    () => new Set(selectedTeam ? [...edits.keys()].filter(k => k.startsWith(`${selectedTeam.id}_`)).map(k => k.slice(selectedTeam.id.length + 1)) : []),
    [edits, selectedTeam]
  );

  // ── ações ─────────────────────────────────────────────────────────────────
  /** Troca de contexto (obra, turma, período) avisando se há planejado não salvo. */
  const guardUnsaved = (change: () => void) => {
    if (edits.size && !confirm('Há valores planejados não salvos. Descartar?')) return;
    setEdits(new Map());
    setSelectedDay(null);
    change();
  };

  const changePlanned = (iso: string, value: number) => {
    if (!selectedTeam) return;
    const key = editKey(selectedTeam.id, iso);
    setEdits(prev => {
      const next = new Map(prev);
      if (value === savedPlan(selectedTeam.id, iso)) next.delete(key);
      else next.set(key, value);
      return next;
    });
  };

  const savePlans = async () => {
    const now = new Date().toISOString();
    const byId = new Map(dailyPlans.map(p => [p.id, p]));
    edits.forEach((value, key) => {
      const [teamId, date] = [key.slice(0, key.lastIndexOf('_')), key.slice(key.lastIndexOf('_') + 1)];
      const id = makePlanId(projectId, teamId, date);
      byId.set(id, { id, projectId, teamId, date, value, updatedAt: now });
    });
    setSaving(true);
    try {
      await onSave([...byId.values()]);
      setEdits(new Map());
      toast.success('Planejamento salvo.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar o planejamento.');
    } finally {
      setSaving(false);
    }
  };

  const saveContract = (monthlyEntries: MonthlyBudgetEntry[]) =>
    onSaveContractData({ ...(contractData ?? emptyContractData(projectId)), monthlyEntries, updatedAt: new Date().toISOString() });

  const savePeriod = async (draft: PeriodDraft) => {
    const current = periodModal === 'EDIT' ? period : null;
    const entry: MonthlyBudgetEntry = current ? { ...current, ...draft } : { id: generateUUID(), measured: 0, ...draft };
    const others = (contractData?.monthlyEntries ?? []).filter(e => e.id !== entry.id);
    try {
      await saveContract([...others, entry].sort((a, b) => a.startDate.localeCompare(b.startDate)));
      setPeriodId(entry.id);
      setPeriodModal(null);
      toast.success(current ? 'Período atualizado.' : 'Período criado.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar o período.');
    }
  };

  /** Rateio do budget/forecast do período para a turma escolhida. */
  const saveAllocation = async (field: 'budgetValue' | 'forecastValue', value: number) => {
    if (!period || !selectedTeam) return;
    const allocations = period.teamAllocations ?? [];
    const exists = allocations.some(a => a.teamId === selectedTeam.id);
    const teamAllocations = exists
      ? allocations.map(a => (a.teamId === selectedTeam.id ? { ...a, [field]: value } : a))
      : [...allocations, { teamId: selectedTeam.id, budgetPct: 0, forecastPct: 0, [field]: value }];
    try {
      await saveContract((contractData?.monthlyEntries ?? []).map(e => (e.id === period.id ? { ...e, teamAllocations } : e)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar o rateio.');
    }
  };

  // ── render ────────────────────────────────────────────────────────────────
  const allocation = selectedTeam ? period?.teamAllocations?.find(a => a.teamId === selectedTeam.id) : undefined;
  const periodLabel = (p: MonthlyBudgetEntry) => `${p.name} · ${p.startDate.split('-').reverse().join('/')} a ${p.endDate.split('-').reverse().join('/')}`;

  const content = (() => {
    if (!project) return <EmptyState icon={CalendarRange} title="Nenhuma obra cadastrada" description="Cadastre obras e turmas em Minhas Obras antes de planejar." />;
    if (projectTeams.length === 0) return <EmptyState icon={CalendarRange} title="Obra sem turmas" description="Cadastre as turmas da obra em Minhas Obras para planejar a produção diária." />;
    if (!period || !sheet) {
      return (
        <EmptyState
          icon={CalendarPlus}
          title="Nenhum período de medição"
          description="Informe o início e o fim do período de medição (ex.: 21/02 a 20/03) para montar a tabela dos dias."
          action={canWrite ? <Button variant="primary" icon={CalendarPlus} onClick={() => setPeriodModal('NEW')}>Novo período</Button> : undefined}
        />
      );
    }
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-5">
          <Indicador rotulo="Budget do período" valor={sheet.budgetPeriodo}
            dica={sheet.fonteBudget === 'RATEIO' ? 'Rateio por turma' : sheet.fonteBudget === 'PERIODO' ? 'Budget total do período (sem rateio por turma)' : 'Sem budget cadastrado'} />
          <Indicador rotulo="Planejado" valor={sheet.totais.planejado} />
          <Indicador rotulo="Real até hoje" valor={sheet.totais.real} />
          <Indicador rotulo="Saldo x planejado" valor={sheet.totais.saldoPlanejado} saldo dica="Até hoje: real − planejado" />
          <Indicador rotulo="Saldo x budget" valor={sheet.totais.saldoBudget} saldo dica="Até hoje: real − budget" />
        </div>

        {selectedTeam && canWrite && (
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="mr-2 self-center text-slate-600">Rateio da turma <strong className="text-slate-900">{selectedTeam.name}</strong> no período:</span>
            {(['budgetValue', 'forecastValue'] as const).map(field => (
              <label key={`${period.id}_${selectedTeam.id}_${field}`} className="text-xs text-slate-600">
                {field === 'budgetValue' ? 'Budget (R$)' : 'Forecast (R$)'}
                <input
                  defaultValue={allocation?.[field] ? allocation[field]!.toLocaleString('pt-BR') : ''}
                  onBlur={e => {
                    const value = Number(e.target.value.replace(/\./g, '').replace(',', '.')) || 0;
                    if (value !== (allocation?.[field] ?? 0)) saveAllocation(field, value);
                  }}
                  inputMode="decimal"
                  placeholder="0"
                  className="mt-1 block h-8 w-36 rounded-md border border-slate-300 px-2 text-right text-sm tabular-nums focus:border-[#0b1d4f] focus:outline-none"
                />
              </label>
            ))}
            {sheet.fonteBudget === 'SEM_BUDGET' && <span className="self-center text-xs text-amber-700">Sem rateio: a coluna Budget fica vazia para esta turma.</span>}
          </div>
        )}

        <div className="grid items-start gap-4 xl:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <PlanningSheetTable
              planilha={sheet}
              editavel={!!selectedTeam && canWrite}
              diasAlterados={editedDays}
              onPlanejadoChange={changePlanned}
              selecionado={selectedDay}
              onSelecionar={setSelectedDay}
            />
            {!selectedTeam && canWrite && (
              <p className="text-xs text-slate-500">Em "Todas as turmas" o planejado é a soma das turmas. Escolha uma turma para lançar o planejado.</p>
            )}
          </div>
          <PlanningCalendar planilha={sheet} selecionado={selectedDay} onSelecionar={setSelectedDay} />
        </div>
      </div>
    );
  })();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Planejamento"
        subtitle="Período de medição dia a dia: budget, planejado por turma e o real dos RDOs."
        actions={canWrite && edits.size > 0 && (
          <Button variant="primary" icon={Save} onClick={savePlans} disabled={saving}>
            {saving ? 'Salvando…' : `Salvar planejamento (${edits.size})`}
          </Button>
        )}
      />

      <div className="flex flex-wrap items-end gap-3">
        <Select label="Obra" value={projectId} onChange={e => { const v = e.target.value; guardUnsaved(() => { setProjectId(v); setTeamFilter(ALL_TEAMS); setPeriodId(''); }); }}>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select label="Turma" value={teamFilter} onChange={e => { const v = e.target.value; guardUnsaved(() => setTeamFilter(v)); }}>
          <option value={ALL_TEAMS}>Todas as turmas</option>
          {projectTeams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        {periods.length > 0 && (
          <Select label="Período de medição" value={periodId} onChange={e => { const v = e.target.value; guardUnsaved(() => setPeriodId(v)); }}>
            {periods.map(p => <option key={p.id} value={p.id}>{periodLabel(p)}</option>)}
          </Select>
        )}
        {canWrite && project && projectTeams.length > 0 && (
          <div className="flex gap-2">
            {period && <Button icon={Pencil} onClick={() => setPeriodModal('EDIT')}>Editar período</Button>}
            <Button icon={CalendarPlus} onClick={() => setPeriodModal('NEW')}>Novo período</Button>
          </div>
        )}
      </div>

      {content}

      {periodModal && (
        <PeriodFormModal
          initial={periodModal === 'EDIT' && period ? period : undefined}
          others={periods.filter(p => periodModal === 'NEW' || p.id !== period?.id)}
          onSubmit={savePeriod}
          onClose={() => setPeriodModal(null)}
        />
      )}
    </div>
  );
};
