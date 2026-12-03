import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronsDownUp, ChevronsUpDown, FilePlus2, FileSpreadsheet, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../../../../../contexts/AuthContext';
import { Badge, Button, EmptyState, PageHeader, RowMenu, SearchInput } from '../../../../components/ui';
import { ContractFormModal, EndorsementFormModal, PolicyFormModal } from '../../../../components/insurance/InsuranceForms';
import { InsuranceImportDialog } from '../../../../components/insurance/InsuranceImportDialog';
import { useCanWriteRdo } from '../../../../hooks/useCanWriteRdo';
import { InsuranceContract, InsuranceEndorsement, InsurancePolicy } from '../../../../types';
import { formatMoney } from '../../../../utils';
import {
  contractTotals,
  effectiveEndDate,
  EXPIRY_DAYS,
  expiryAlerts,
  ExpiryLevel,
  ExpiryStatus,
  mergeImportedContracts,
  policyPremiumTotal,
  policyStatus,
  summarizePortfolio,
  todayIso,
  updateContract,
  updatePolicy,
  upsertById,
  upsertEndorsement,
  worstStatus,
} from '../../../../utils/insurance';
import { useInsuranceStore } from '../../../stores/insuranceStore';

type Modal =
  | { kind: 'contract'; initial: InsuranceContract | null }
  | { kind: 'policy'; contract: InsuranceContract; initial: InsurancePolicy | null }
  | { kind: 'endorsement'; contract: InsuranceContract; policy: InsurancePolicy; initial: InsuranceEndorsement | null }
  | { kind: 'import' };

const TONE: Record<ExpiryLevel, 'danger' | 'warning' | 'success'> = { EXPIRED: 'danger', CRITICAL: 'danger', WARNING: 'warning', OK: 'success' };

const br = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '');
const pct = (n: number | null) => (n === null ? '—' : `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`);

const StatusBadge: React.FC<{ status: ExpiryStatus }> = ({ status }) => (
  <Badge tone={TONE[status.level]}>{status.label}</Badge>
);

const Kpi: React.FC<{ label: string; value: string; tone?: string; hint?: string }> = ({ label, value, tone = 'text-slate-900', hint }) => (
  <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
    <p className="text-xs text-slate-500">{label}</p>
    <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
    {hint && <p className="text-[11px] text-slate-400">{hint}</p>}
  </div>
);

/** Contratos com os detalhes encolhidos; lembrado neste navegador (é só conveniência). */
const COLLAPSED_KEY = 'drnexus.rdo.seguros.recolhidos';
const readCollapsed = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]'));
  } catch {
    return new Set();
  }
};
const writeCollapsed = (ids: Set<string>) => {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...ids]));
  } catch {
    // Sem armazenamento local: o estado vale só até recarregar a página.
  }
};

/** Seguros dos contratos: apólices, endossos, orçado × realizado e alerta de vencimento. */
export const InsurancePage: React.FC = () => {
  const { user } = useAuth();
  const canWrite = useCanWriteRdo();
  const { contracts, updatedAt, updatedBy, loaded, loadError, actions } = useInsuranceStore();
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed);
  const today = todayIso();

  const changeCollapsed = (next: Set<string>) => {
    setCollapsed(next);
    writeCollapsed(next);
  };
  const toggleContract = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    changeCollapsed(next);
  };

  useEffect(() => {
    if (!loaded) actions.load();
  }, [loaded, actions]);

  const summary = useMemo(() => summarizePortfolio(contracts, today), [contracts, today]);
  const alerts = useMemo(() => expiryAlerts(contracts, today), [contracts, today]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (c: InsuranceContract) =>
      !q ||
      [c.contract, c.client, c.object, ...c.policies.flatMap(p => [p.insurer, p.policyNumber, p.type, p.broker])]
        .some(v => v.toLowerCase().includes(q));
    return contracts.filter(match);
  }, [contracts, query]);

  /** Grava a carteira inteira; lança erro para o formulário mostrar. */
  const persist = (next: InsuranceContract[]) => actions.save(next, user?.email || user?.name || 'desconhecido');

  const submitAndClose = async (next: InsuranceContract[], message: string) => {
    await persist(next);
    setModal(null);
    toast.success(message);
  };

  const remove = async (next: InsuranceContract[], question: string, message: string) => {
    if (!confirm(question)) return;
    try {
      await persist(next);
      toast.success(message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível excluir.');
    }
  };

  const allCollapsed = contracts.length > 0 && contracts.every(c => collapsed.has(c.id));
  const toggleAll = (
    <Button
      icon={allCollapsed ? ChevronsUpDown : ChevronsDownUp}
      onClick={() => changeCollapsed(allCollapsed ? new Set() : new Set(contracts.map(c => c.id)))}
      disabled={contracts.length === 0}
    >
      {allCollapsed ? 'Abrir todos' : 'Encolher todos'}
    </Button>
  );

  const headerActions = canWrite ? (
    <>
      <SearchInput value={query} onChange={setQuery} placeholder="Buscar contrato, seguradora, apólice" />
      {toggleAll}
      <Button icon={FileSpreadsheet} onClick={() => setModal({ kind: 'import' })}>Importar planilha</Button>
      <Button variant="primary" icon={Plus} onClick={() => setModal({ kind: 'contract', initial: null })}>Novo contrato</Button>
    </>
  ) : (
    <>
      <SearchInput value={query} onChange={setQuery} placeholder="Buscar contrato, seguradora, apólice" />
      {toggleAll}
    </>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Seguros"
        subtitle={`${summary.contracts} contrato(s) · ${summary.policies} apólice(s). Alerta de vencimento em até ${EXPIRY_DAYS.warning} dias.`}
        actions={headerActions}
      />

      {loadError && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">{loadError}</div>
      )}

      {loaded && contracts.length === 0 && !loadError ? (
        <EmptyState
          icon={ShieldCheck}
          title="Nenhum seguro cadastrado"
          description="Importe a planilha de seguros vigentes ou cadastre os contratos e as apólices um a um."
          action={canWrite ? <Button variant="primary" icon={FileSpreadsheet} onClick={() => setModal({ kind: 'import' })}>Importar planilha</Button> : undefined}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Vencidas" value={String(summary.byLevel.EXPIRED)} tone={summary.byLevel.EXPIRED ? 'text-rose-600' : 'text-slate-900'} />
            <Kpi label={`Vencem em até ${EXPIRY_DAYS.critical} dias`} value={String(summary.byLevel.CRITICAL)} tone={summary.byLevel.CRITICAL ? 'text-rose-600' : 'text-slate-900'} />
            <Kpi label={`Vencem em até ${EXPIRY_DAYS.warning} dias`} value={String(summary.byLevel.WARNING)} tone={summary.byLevel.WARNING ? 'text-amber-600' : 'text-slate-900'} />
            <Kpi label="Orçado" value={formatMoney(summary.budget)} />
            <Kpi label="Realizado" value={formatMoney(summary.realized)} hint="prêmios das apólices e endossos" />
            <Kpi label="Saldo" value={formatMoney(summary.balance)} tone={summary.balance < 0 ? 'text-rose-600' : 'text-emerald-700'} />
          </div>

          {alerts.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4" /> Vencimentos próximos
              </h3>
              <ul className="space-y-1.5 text-sm">
                {alerts.map(a => (
                  <li key={a.policy.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <StatusBadge status={a.status} />
                    <span className="font-medium text-slate-900">{a.contract.contract}</span>
                    <span className="text-slate-600">{a.policy.type} · {a.policy.insurer} · fim {br(a.endDate)}</span>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => setModal({ kind: 'endorsement', contract: a.contract, policy: a.policy, initial: null })}
                        className="text-xs font-medium text-[#0b1d4f] underline-offset-2 hover:underline"
                      >
                        Lançar endosso
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {visible.map(c => (
            <ContractCard
              key={c.id}
              contract={c}
              today={today}
              canWrite={canWrite}
              collapsed={collapsed.has(c.id)}
              onToggle={() => toggleContract(c.id)}
              onEdit={() => setModal({ kind: 'contract', initial: c })}
              onDelete={() => remove(contracts.filter(x => x.id !== c.id), `Excluir o contrato ${c.contract} e suas ${c.policies.length} apólice(s)?`, 'Contrato excluído.')}
              onNewPolicy={() => setModal({ kind: 'policy', contract: c, initial: null })}
              onEditPolicy={p => setModal({ kind: 'policy', contract: c, initial: p })}
              onDeletePolicy={p => remove(
                updateContract(contracts, c.id, x => ({ ...x, policies: x.policies.filter(y => y.id !== p.id) })),
                `Excluir a apólice ${p.type} (${p.insurer}) e seus endossos?`,
                'Apólice excluída.'
              )}
              onNewEndorsement={p => setModal({ kind: 'endorsement', contract: c, policy: p, initial: null })}
              onEditEndorsement={(p, e) => setModal({ kind: 'endorsement', contract: c, policy: p, initial: e })}
              onDeleteEndorsement={(p, e) => remove(
                updatePolicy(contracts, c.id, p.id, x => ({ ...x, endorsements: x.endorsements.filter(y => y.id !== e.id) })),
                'Excluir este endosso?',
                'Endosso excluído.'
              )}
            />
          ))}
          {visible.length === 0 && query && <p className="py-8 text-center text-sm text-slate-500">Nada encontrado para "{query}".</p>}

          {updatedAt && (
            <p className="text-xs text-slate-400">
              Última alteração em {new Date(updatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{updatedBy ? ` por ${updatedBy}` : ''}.
            </p>
          )}
        </>
      )}

      {modal?.kind === 'contract' && (
        <ContractFormModal
          initial={modal.initial}
          onClose={() => setModal(null)}
          onSubmit={c => submitAndClose(upsertById(contracts, c), modal.initial ? 'Contrato alterado.' : 'Contrato incluído.')}
        />
      )}
      {modal?.kind === 'policy' && (
        <PolicyFormModal
          initial={modal.initial}
          contractLabel={modal.contract.contract}
          onClose={() => setModal(null)}
          onSubmit={p => submitAndClose(
            updateContract(contracts, modal.contract.id, x => ({ ...x, policies: upsertById(x.policies, p) })),
            modal.initial ? 'Apólice alterada.' : 'Apólice incluída.'
          )}
        />
      )}
      {modal?.kind === 'endorsement' && (
        <EndorsementFormModal
          initial={modal.initial}
          policyLabel={`${modal.policy.type} · ${modal.policy.insurer}`}
          currentEnd={effectiveEndDate(modal.policy)}
          onClose={() => setModal(null)}
          onSubmit={e => submitAndClose(
            updatePolicy(contracts, modal.contract.id, modal.policy.id, p => upsertEndorsement(p, e)),
            modal.initial ? 'Endosso alterado.' : 'Endosso incluído.'
          )}
        />
      )}
      {modal?.kind === 'import' && (
        <InsuranceImportDialog
          current={contracts}
          onClose={() => setModal(null)}
          onImport={async imported => {
            const m = mergeImportedContracts(contracts, imported);
            await submitAndClose(m.contracts, `${m.added} contrato(s) novo(s), ${m.replaced} substituído(s).`);
          }}
        />
      )}
    </div>
  );
};

// ─── Cartão do contrato ──────────────────────────────────────────────────────

interface ContractCardProps {
  contract: InsuranceContract;
  today: string;
  canWrite: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onNewPolicy: () => void;
  onEditPolicy: (p: InsurancePolicy) => void;
  onDeletePolicy: (p: InsurancePolicy) => void;
  onNewEndorsement: (p: InsurancePolicy) => void;
  onEditEndorsement: (p: InsurancePolicy, e: InsuranceEndorsement) => void;
  onDeleteEndorsement: (p: InsurancePolicy, e: InsuranceEndorsement) => void;
}

const Metric: React.FC<{ label: string; value: number; tone?: string }> = ({ label, value, tone = 'text-slate-900' }) => (
  <div className="text-right">
    <p className="text-[11px] text-slate-500">{label}</p>
    <p className={`text-sm font-semibold tabular-nums ${tone}`}>{formatMoney(value)}</p>
  </div>
);

const ContractCard: React.FC<ContractCardProps> = ({
  contract: c, today, canWrite, collapsed, onToggle, onEdit, onDelete, onNewPolicy, onEditPolicy, onDeletePolicy,
  onNewEndorsement, onEditEndorsement, onDeleteEndorsement,
}) => {
  const totals = contractTotals(c);
  const worst = worstStatus(c.policies.map(p => policyStatus(p, today)));

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className={`flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center ${collapsed ? '' : 'border-b border-slate-200'}`}>
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Mostrar apólices de ${c.contract}` : `Encolher ${c.contract}`}
            title={collapsed ? 'Mostrar apólices' : 'Encolher'}
            className="mt-0.5 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1d4f]/30"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
          </button>
          <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onToggle} className="text-base font-semibold text-slate-900 hover:text-[#0b1d4f]">{c.contract}</button>
            {c.client && <Badge>{c.client}</Badge>}
            {worst && worst.level !== 'OK' && <StatusBadge status={worst} />}
          </div>
          {c.object && <p className="mt-0.5 truncate text-sm text-slate-500" title={c.object}>{c.object}</p>}
          {collapsed && (
            <p className="mt-0.5 text-xs text-slate-400">
              {c.policies.length} apólice(s){c.policies.length > 0 && ` · ${[...new Set(c.policies.map(p => p.type))].join(', ')}`}
            </p>
          )}
          </div>
        </div>
        <div className="flex items-center gap-6">
          <Metric label="Valor do contrato" value={c.contractValue} />
          <Metric label="Orçado" value={totals.budget} />
          <Metric label="Realizado" value={totals.realized} />
          <Metric label="Saldo" value={totals.balance} tone={totals.balance < 0 ? 'text-rose-600' : 'text-emerald-700'} />
          {canWrite && (
            <RowMenu
              label={`Ações do contrato ${c.contract}`}
              actions={[
                { label: 'Nova apólice', icon: FilePlus2, onSelect: onNewPolicy },
                { label: 'Editar contrato', icon: Pencil, onSelect: onEdit },
                { label: 'Excluir contrato', icon: Trash2, tone: 'danger', onSelect: onDelete },
              ]}
            />
          )}
        </div>
      </div>

      {collapsed ? null : c.policies.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">
          Nenhuma apólice.{' '}
          {canWrite && <button type="button" onClick={onNewPolicy} className="font-medium text-[#0b1d4f] hover:underline">Cadastrar apólice</button>}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Tipo</th>
                <th className="px-3 py-2 font-medium">Seguradora · apólice</th>
                <th className="px-3 py-2 font-medium">Corretora · contato</th>
                <th className="px-3 py-2 text-right font-medium">%</th>
                <th className="px-3 py-2 font-medium">Vigência</th>
                <th className="px-3 py-2 text-right font-medium">Prêmio</th>
                <th className="px-3 py-2 font-medium">Situação</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {c.policies.map(p => {
                const end = effectiveEndDate(p);
                return (
                  <React.Fragment key={p.id}>
                    <tr className="align-top hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{p.type}</td>
                      <td className="px-3 py-2.5">
                        <div className="text-slate-800">{p.insurer}</div>
                        <div className="text-xs text-slate-500">{p.policyNumber || '—'}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-slate-800">{p.broker || '—'}{p.contact.name && <span className="text-slate-500"> · {p.contact.name}</span>}</div>
                        <div className="text-xs text-slate-500">
                          {p.contact.email && <a href={`mailto:${p.contact.email}`} className="hover:text-[#0b1d4f] hover:underline">{p.contact.email}</a>}
                          {p.contact.email && p.contact.phone && ' · '}
                          {p.contact.phone}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{pct(p.percentage)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700">
                        {br(p.startDate)} a {br(end)}
                        {end !== p.endDate && <div className="text-xs text-slate-400">original até {br(p.endDate)}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                        <div className="font-medium text-slate-900">{formatMoney(policyPremiumTotal(p))}</div>
                        {p.endorsements.length > 0 && <div className="text-xs text-slate-400">apólice {formatMoney(p.premium)}</div>}
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={policyStatus(p, today)} /></td>
                      <td className="px-2 py-2">
                        {canWrite && (
                          <RowMenu
                            label={`Ações da apólice ${p.type}`}
                            actions={[
                              { label: 'Novo endosso', icon: FilePlus2, onSelect: () => onNewEndorsement(p) },
                              { label: 'Editar apólice', icon: Pencil, onSelect: () => onEditPolicy(p) },
                              { label: 'Excluir apólice', icon: Trash2, tone: 'danger', onSelect: () => onDeletePolicy(p) },
                            ]}
                          />
                        )}
                      </td>
                    </tr>
                    {p.endorsements.map((e, i) => (
                      <tr key={e.id} className="bg-slate-50/50 text-xs text-slate-600">
                        <td className="py-1.5 pl-8 pr-3" colSpan={4}>
                          Endosso {i + 1}{e.notes && <span className="text-slate-400"> · {e.notes}</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{e.newEndDate ? `prorroga até ${br(e.newEndDate)}` : 'só valor'}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{formatMoney(e.premium)}</td>
                        <td />
                        <td className="px-2 py-1">
                          {canWrite && (
                            <RowMenu
                              label={`Ações do endosso ${i + 1}`}
                              actions={[
                                { label: 'Editar endosso', icon: Pencil, onSelect: () => onEditEndorsement(p, e) },
                                { label: 'Excluir endosso', icon: Trash2, tone: 'danger', onSelect: () => onDeleteEndorsement(p, e) },
                              ]}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
