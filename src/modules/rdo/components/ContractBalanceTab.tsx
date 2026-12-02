import React, { useMemo, useState } from 'react';
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertTriangle, CalendarRange, CheckCircle2, ClipboardList, FilePlus2, Minus, Pencil, Plus, Receipt, Trash2, TrendingUp, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AddendumType, ContractAddendum, ContractData, MonthlyBudgetEntry, Project } from '../types';
import { formatMoney, formatMoneyCompact, generateUUID } from '../utils';
import { emptyContractData } from '../services/contractDataService';
import {
  calcularSaldo, competenciaDoPeriodo, dataFimVigente, diffMeses, SituacaoContrato, valorDoAditivo,
} from '../utils/contractBalance';
import { useCanWriteRdo } from '../hooks/useCanWriteRdo';
import { Badge, Button, EmptyState, RowMenu } from './ui';

interface ContractBalanceTabProps {
  project: Project;
  contractData: ContractData | null;
  onSave: (data: ContractData) => Promise<void>;
}

// ─── formatação ───────────────────────────────────────────────────────────────

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const compLabel = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(2, 4)}`;
const compLongo = (c: string) => `${MESES_LONGOS[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}`;
const isoToBr = (iso?: string | null) => (iso ? iso.split('-').reverse().join('/') : '–');
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toLocaleString('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const mi = formatMoneyCompact;
const eixo = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : `${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`);

/** Aceita "1.234,56", "1234,56" ou "1234.56". */
const parseNum = (s: string): number => {
  const t = s.trim();
  if (!t) return 0;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : NaN;
};
const numToInput = (v?: number) => (v ? String(Math.abs(v)).replace('.', ',') : '');

const SITUACAO: Record<SituacaoContrato, { tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral'; icon: React.ElementType }> = {
  'No ritmo': { tone: 'success', icon: CheckCircle2 },
  Adiantado: { tone: 'success', icon: CheckCircle2 },
  'Concluído': { tone: 'info', icon: CheckCircle2 },
  'Atenção': { tone: 'warning', icon: AlertTriangle },
  Atrasado: { tone: 'danger', icon: AlertTriangle },
  'Prazo vencido': { tone: 'danger', icon: AlertTriangle },
  'Valor excedido': { tone: 'danger', icon: AlertTriangle },
  'Sem medição': { tone: 'neutral', icon: Minus },
  'Cadastro incompleto': { tone: 'neutral', icon: Minus },
};

const TIPOS_ADITIVO: { id: AddendumType; label: string }[] = [
  { id: 'VALUE', label: 'Valor' },
  { id: 'TIME', label: 'Prazo' },
  { id: 'TIME_AND_VALUE', label: 'Valor e prazo' },
  { id: 'SUPPRESSION', label: 'Supressão' },
];
const tipoLabel = (t: AddendumType) => TIPOS_ADITIVO.find(x => x.id === t)?.label ?? t;

const inputCls = 'mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0b1d4f] focus:outline-none';
const labelCls = 'block text-xs font-medium text-slate-700';

// ─── peças visuais ────────────────────────────────────────────────────────────

const Barra: React.FC<{ valor: number | null; cor: string; trilho?: string }> = ({ valor, cor, trilho = 'bg-slate-100' }) => (
  <div className={`h-2 flex-1 overflow-hidden rounded-full ${trilho}`}>
    <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, (valor ?? 0) * 100))}%`, background: cor }} />
  </div>
);

// Cartões no estilo dos painéis HTML do Power BI (Contrato, Prazo, Ritmo).
const COR = { texto: '#13294b', rotulo: '#4a5a70', azul: '#1f6fe5', trilhoAzul: '#dbe6f5', cinza: '#8a9099', trilhoCinza: '#e3e6ea', laranja: '#f27a1a', trilhoLaranja: '#fde3cf' };

const Cartao: React.FC<{ titulo: string; icon: React.ElementType; children: React.ReactNode }> = ({ titulo, icon: Icon, children }) => (
  <section className="rounded-[10px] border border-[#e3e8f0] bg-white px-4 py-3.5">
    <h3 className="flex items-center gap-2 border-b border-[#e3e8f0] pb-2.5 text-lg font-bold" style={{ color: COR.texto }}>
      <Icon className="h-[22px] w-[22px] text-[#2a6fdb]" strokeWidth={1.8} /> {titulo}
    </h3>
    {children}
  </section>
);

/** Duas colunas: valores à esquerda (38%), barras à direita, com divisória. */
const DuasColunas: React.FC<{ esquerda: React.ReactNode; direita: React.ReactNode }> = ({ esquerda, direita }) => (
  <div className="flex gap-4">
    <div className="min-w-0 shrink-0 basis-[38%] border-r border-[#e3e8f0] pr-3.5">{esquerda}</div>
    <div className="flex min-w-0 flex-1 flex-col gap-3.5 pt-2">{direita}</div>
  </div>
);

const Valor: React.FC<{ children: React.ReactNode; cor?: string; tamanho?: string }> = ({ children, cor, tamanho = 'text-[19px]' }) => (
  <span className={`whitespace-nowrap font-bold tabular-nums ${tamanho}`} style={{ color: cor ?? COR.texto }}>{children}</span>
);

const Rotulo: React.FC<{ children: React.ReactNode; forte?: boolean }> = ({ children, forte }) => (
  <span className={`text-[13px] ${forte ? 'font-semibold' : ''}`} style={{ color: forte ? COR.texto : COR.rotulo }}>{children}</span>
);

const Trilho: React.FC<{ valor: number | null; cor: string; trilho: string; altura?: string }> = ({ valor, cor, trilho, altura = 'h-3' }) => (
  <div className={`${altura} flex-1 overflow-hidden rounded-[3px]`} style={{ background: trilho }}>
    <div className="h-full" style={{ width: `${Math.min(100, Math.max(0, (valor ?? 0) * 100))}%`, background: cor }} />
  </div>
);

/** Linha do cartão Ritmo: rótulo à esquerda, valor (ou bloco) à direita. */
const LinhaRitmo: React.FC<{ children: React.ReactNode; ultima?: boolean }> = ({ children, ultima }) => (
  <div className={`flex items-center justify-between gap-2.5 py-[9px] ${ultima ? '' : 'border-b border-[#e9edf3]'}`}>{children}</div>
);

const Modal: React.FC<{ titulo: string; onClose: () => void; onSubmit: (e: React.FormEvent) => void; saving: boolean; children: React.ReactNode }> = ({ titulo, onClose, onSubmit, saving, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={titulo}>
    <form onSubmit={onSubmit} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h3 className="text-sm font-semibold text-slate-900">{titulo}</h3>
        <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar"><X className="h-4 w-4" /></button>
      </div>
      <div className="space-y-4 px-5 py-4">{children}</div>
      <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <Button onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </form>
  </div>
);

// ─── formulários ──────────────────────────────────────────────────────────────

type Edicao =
  | { kind: 'contrato'; numero: string; valor: string; inicio: string; fim: string }
  | { kind: 'aditivo'; id: string | null; numero: string; tipo: AddendumType; assinatura: string; valor: string; novaFim: string; motivo: string }
  | { kind: 'medicao'; original: string | null; competencia: string; valor: string; notas: string };

export const ContractBalanceTab: React.FC<ContractBalanceTabProps> = ({ project, contractData, onSave }) => {
  const canWrite = useCanWriteRdo();
  const c = useMemo(() => contractData ?? emptyContractData(project.id), [contractData, project.id]);
  const r = useMemo(() => calcularSaldo(c), [c]);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [saving, setSaving] = useState(false);
  const temContrato = (c.contractValue || 0) > 0;

  const salvar = async (patch: Partial<ContractData>, msg: string) => {
    setSaving(true);
    try {
      await onSave({ ...c, ...patch, projectId: project.id, updatedAt: new Date().toISOString() });
      toast.success(msg);
      setEdicao(null);
    } catch (err) {
      toast.error(err instanceof Error ? `Não foi possível salvar: ${err.message}` : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  // ── ações ──────────────────────────────────────────────────────────────────
  const abrirContrato = () => setEdicao({
    kind: 'contrato', numero: c.contractNumber ?? '', valor: numToInput(c.contractValue),
    inicio: c.contractStartDate, fim: c.contractEndDate,
  });
  const abrirAditivo = (a?: ContractAddendum) => setEdicao(a ? {
    kind: 'aditivo', id: a.id, numero: a.number ?? '', tipo: a.type, assinatura: a.approvedAt,
    valor: numToInput(a.addedValue), novaFim: a.newEndDate ?? (a.addedDays ? dataFimVigente({ ...c, addenda: (c.addenda ?? []).filter(x => x.approvedAt <= a.approvedAt) }) ?? '' : ''),
    motivo: a.description,
  } : {
    kind: 'aditivo', id: null, numero: `TA ${String((c.addenda?.length ?? 0) + 1).padStart(2, '0')}`, tipo: 'VALUE',
    assinatura: new Date().toISOString().slice(0, 10), valor: '', novaFim: '', motivo: '',
  });
  const abrirMedicao = (comp?: string) => {
    const m = comp ? r.medicoes.find(x => x.competencia === comp) : undefined;
    const proxima = (() => {
      const ult = r.medicoes.at(-1)?.competencia;
      if (!ult) return (c.contractStartDate || new Date().toISOString()).slice(0, 7);
      const [y, mm] = ult.split('-').map(Number);
      return mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
    })();
    setEdicao({ kind: 'medicao', original: comp ?? null, competencia: comp ?? proxima, valor: m ? numToInput(m.executado) : '', notas: m?.notas ?? '' });
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!edicao) return;

    if (edicao.kind === 'contrato') {
      const valor = parseNum(edicao.valor);
      if (!valor || Number.isNaN(valor) || valor < 0) return toast.error('Informe o valor inicial do contrato.');
      if (!edicao.inicio || !edicao.fim) return toast.error('Informe o início e o término do contrato.');
      if (edicao.fim < edicao.inicio) return toast.error('O término é anterior ao início.');
      return salvar({ contractNumber: edicao.numero.trim() || undefined, contractValue: valor, contractStartDate: edicao.inicio, contractEndDate: edicao.fim }, 'Contrato salvo.');
    }

    if (edicao.kind === 'aditivo') {
      const prazo = edicao.tipo === 'TIME' || edicao.tipo === 'TIME_AND_VALUE';
      const comValor = edicao.tipo !== 'TIME';
      const valor = parseNum(edicao.valor);
      if (!edicao.assinatura) return toast.error('Informe a data de assinatura.');
      if (comValor && (!valor || Number.isNaN(valor))) return toast.error('Informe o valor do aditivo.');
      if (prazo && !edicao.novaFim) return toast.error('Informe a nova data de término.');
      // Dias acrescentados = nova data fim − término anterior (mantém o Planejamento coerente).
      const outros = (c.addenda ?? []).filter(a => a.id !== edicao.id);
      const fimAnterior = dataFimVigente({ ...c, addenda: outros.filter(a => a.approvedAt <= edicao.assinatura) });
      const dias = prazo && fimAnterior
        ? Math.round((new Date(`${edicao.novaFim}T00:00:00`).getTime() - new Date(`${fimAnterior}T00:00:00`).getTime()) / 86_400_000)
        : undefined;
      const anterior = (c.addenda ?? []).find(a => a.id === edicao.id);
      const item: ContractAddendum = {
        id: edicao.id ?? generateUUID(),
        type: edicao.tipo,
        number: edicao.numero.trim() || undefined,
        description: edicao.motivo.trim(),
        approvedAt: edicao.assinatura,
        addedValue: comValor ? (edicao.tipo === 'SUPPRESSION' ? -Math.abs(valor) : Math.abs(valor)) : undefined,
        addedDays: prazo ? dias : undefined,
        newEndDate: prazo ? edicao.novaFim : undefined,
        createdAt: anterior?.createdAt ?? new Date().toISOString(),
      };
      const addenda = edicao.id ? (c.addenda ?? []).map(a => (a.id === edicao.id ? item : a)) : [...(c.addenda ?? []), item];
      return salvar({ addenda: addenda.sort((a, b) => a.approvedAt.localeCompare(b.approvedAt)) }, edicao.id ? 'Aditivo atualizado.' : 'Aditivo cadastrado.');
    }

    // Medição: grava no período do Planejamento daquele mês (cria um período mensal se não houver).
    const valor = parseNum(edicao.valor);
    if (!/^\d{4}-\d{2}$/.test(edicao.competencia)) return toast.error('Escolha o mês de competência.');
    if (!valor || Number.isNaN(valor)) return toast.error('Informe o valor medido.');
    let entries = [...(c.monthlyEntries ?? [])];
    if (edicao.original && edicao.original !== edicao.competencia) {
      entries = limparMedicao(entries, edicao.original);
    }
    const doMes = entries.filter(e => competenciaDoPeriodo(e) === edicao.competencia);
    if (doMes.length > 1) {
      return toast.error(`${compLongo(edicao.competencia)} está dividido em ${doMes.length} períodos no Planejamento. Lance essa medição por lá.`);
    }
    if (doMes.length === 1) {
      entries = entries.map(e => (e.id === doMes[0].id ? { ...e, measured: valor, notes: edicao.notas.trim() || undefined } : e));
    } else {
      const [y, m] = edicao.competencia.split('-').map(Number);
      const novo: MonthlyBudgetEntry = {
        id: generateUUID(), name: compLongo(edicao.competencia),
        startDate: `${edicao.competencia}-01`, endDate: `${edicao.competencia}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`,
        budget: 0, forecast: 0, measured: valor, notes: edicao.notas.trim() || undefined,
      };
      entries = [...entries, novo].sort((a, b) => a.startDate.localeCompare(b.startDate));
    }
    return salvar({ monthlyEntries: entries }, `Medição de ${compLongo(edicao.competencia)} salva.`);
  };

  /** Zera a medição do mês; períodos que só tinham a medição (sem orçado/previsto) são removidos. */
  const limparMedicao = (entries: MonthlyBudgetEntry[], comp: string) => entries
    .map(e => (competenciaDoPeriodo(e) === comp ? { ...e, measured: 0, notes: undefined } : e))
    .filter(e => !(competenciaDoPeriodo(e) === comp && !e.budget && !e.forecast));

  const excluirMedicao = (comp: string) => {
    if (!confirm(`Excluir a medição de ${compLongo(comp)}?`)) return;
    salvar({ monthlyEntries: limparMedicao(c.monthlyEntries ?? [], comp) }, 'Medição excluída.');
  };
  const excluirAditivo = (a: ContractAddendum) => {
    if (!confirm(`Excluir o aditivo ${a.number ?? tipoLabel(a.type)}?`)) return;
    salvar({ addenda: (c.addenda ?? []).filter(x => x.id !== a.id) }, 'Aditivo excluído.');
  };

  // ── gráfico ────────────────────────────────────────────────────────────────
  const grafico = useMemo(() => {
    if (!temContrato || !c.contractStartDate) return [];
    const fim = r.dataFimVigente ?? c.contractEndDate;
    const ini = [c.contractStartDate.slice(0, 7), r.medicoes[0]?.competencia].filter(Boolean).sort()[0]!;
    const ate = [fim?.slice(0, 7), r.medicoes.at(-1)?.competencia].filter(Boolean).sort().pop()!;
    const total = r.prazoTotalMeses || 1;
    const porComp = new Map(r.medicoes.map(m => [m.competencia, m]));
    const ultima = r.medicoes.at(-1)?.competencia ?? '';
    const pontos: Record<string, number | string | null>[] = [];
    let acum: number | null = null;
    for (let m = ini, guard = 0; m <= ate && guard < 240; guard++) {
      const med = porComp.get(m);
      if (med) acum = med.acumulado;
      const dentro = !!ultima && m <= ultima && acum !== null;
      const vig = med?.valorVigente ?? (c.contractValue + (c.addenda ?? []).filter(a => a.approvedAt.slice(0, 7) <= m).reduce((s, a) => s + valorDoAditivo(a), 0));
      const dec = diffMeses(c.contractStartDate, `${m}-01`) + 1;
      pontos.push({
        mes: compLabel(m),
        executado: med?.executado ?? null,
        acumulado: dentro ? acum : null,
        saldo: dentro ? vig - (acum ?? 0) : null,
        vigente: vig,
        previsto: r.valorVigente * Math.min(1, Math.max(0, dec / total)),
      });
      const [y, mm] = m.split('-').map(Number);
      m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
    }
    return pontos;
  }, [c, r, temContrato]);

  // ── render ─────────────────────────────────────────────────────────────────
  const sit = SITUACAO[r.situacao];
  const acaoMedicao = canWrite && temContrato ? <Button variant="primary" icon={Plus} onClick={() => abrirMedicao()}>Lançar medição</Button> : null;

  const modais = edicao && (
    edicao.kind === 'contrato' ? (
      <Modal titulo="Dados do contrato" onClose={() => setEdicao(null)} onSubmit={submit} saving={saving}>
        <label className={labelCls}>Nº do contrato<input value={edicao.numero} onChange={e => setEdicao({ ...edicao, numero: e.target.value })} className={inputCls} maxLength={60} placeholder="Ex.: CW58778" autoFocus /></label>
        <label className={labelCls}>Valor inicial (R$)<input value={edicao.valor} onChange={e => setEdicao({ ...edicao, valor: e.target.value })} inputMode="decimal" className={inputCls} placeholder="0,00" /></label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelCls}>Início<input type="date" value={edicao.inicio} onChange={e => setEdicao({ ...edicao, inicio: e.target.value })} className={inputCls} /></label>
          <label className={labelCls}>Término inicial<input type="date" value={edicao.fim} onChange={e => setEdicao({ ...edicao, fim: e.target.value })} className={inputCls} /></label>
        </div>
        <p className="text-xs text-slate-500">Cliente e nome da obra vêm do cadastro da obra. Os mesmos dados aparecem na aba Financeiro da obra.</p>
      </Modal>
    ) : edicao.kind === 'aditivo' ? (
      <Modal titulo={edicao.id ? 'Editar aditivo' : 'Novo aditivo'} onClose={() => setEdicao(null)} onSubmit={submit} saving={saving}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelCls}>Nº do aditivo<input value={edicao.numero} onChange={e => setEdicao({ ...edicao, numero: e.target.value })} className={inputCls} maxLength={30} placeholder="TA 01" /></label>
          <label className={labelCls}>Data de assinatura<input type="date" value={edicao.assinatura} onChange={e => setEdicao({ ...edicao, assinatura: e.target.value })} className={inputCls} /></label>
        </div>
        <div>
          <span className={labelCls}>Tipo</span>
          <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 sm:grid-cols-4">
            {TIPOS_ADITIVO.map(t => (
              <button key={t.id} type="button" onClick={() => setEdicao({ ...edicao, tipo: t.id })}
                className={`rounded-md px-2 py-1.5 text-sm transition ${edicao.tipo === t.id ? 'bg-white font-medium text-[#0b1d4f] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {edicao.tipo !== 'TIME' && (
            <label className={labelCls}>{edicao.tipo === 'SUPPRESSION' ? 'Valor suprimido (R$)' : 'Valor aditivado (R$)'}
              <input value={edicao.valor} onChange={e => setEdicao({ ...edicao, valor: e.target.value })} inputMode="decimal" className={inputCls} placeholder="0,00" />
            </label>
          )}
          {(edicao.tipo === 'TIME' || edicao.tipo === 'TIME_AND_VALUE') && (
            <label className={labelCls}>Nova data de término<input type="date" value={edicao.novaFim} onChange={e => setEdicao({ ...edicao, novaFim: e.target.value })} className={inputCls} /></label>
          )}
        </div>
        <label className={labelCls}>Motivo / justificativa<input value={edicao.motivo} onChange={e => setEdicao({ ...edicao, motivo: e.target.value })} className={inputCls} maxLength={300} placeholder="Ex.: acréscimo de escopo" /></label>
        {edicao.tipo === 'SUPPRESSION' && <p className="text-xs text-slate-500">A supressão reduz o valor vigente do contrato.</p>}
      </Modal>
    ) : (
      <Modal titulo={edicao.original ? 'Editar medição' : 'Lançar medição'} onClose={() => setEdicao(null)} onSubmit={submit} saving={saving}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelCls}>Mês de competência<input type="month" value={edicao.competencia} onChange={e => setEdicao({ ...edicao, competencia: e.target.value })} className={inputCls} /></label>
          <label className={labelCls}>Valor medido no mês (R$)<input value={edicao.valor} onChange={e => setEdicao({ ...edicao, valor: e.target.value })} inputMode="decimal" className={inputCls} placeholder="0,00" autoFocus /></label>
        </div>
        <label className={labelCls}>Observações <span className="font-normal text-slate-400">(opcional)</span>
          <input value={edicao.notas} onChange={e => setEdicao({ ...edicao, notas: e.target.value })} className={inputCls} maxLength={200} placeholder="Ex.: medição provisória, inclui reajuste" />
        </label>
        {!edicao.original && r.medicoes.some(m => m.competencia === edicao.competencia) && (
          <p className="text-xs text-amber-700">Já existe medição em {compLongo(edicao.competencia)}: o valor será substituído.</p>
        )}
      </Modal>
    )
  );

  if (!temContrato) {
    return (
      <>
        <EmptyState
          icon={Receipt}
          title="Contrato não cadastrado"
          description="Cadastre o valor inicial, o início e o término do contrato. Depois lance as medições mensais e os aditivos para acompanhar o saldo, o prazo e o ritmo."
          action={canWrite ? <Button variant="primary" icon={FilePlus2} onClick={abrirContrato}>Cadastrar contrato</Button> : undefined}
        />
        {modais}
      </>
    );
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho do contrato e ações */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Saldo do contrato</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {c.contractNumber ? `Contrato ${c.contractNumber} · ` : ''}{project.client ? `${project.client} · ` : ''}
            {isoToBr(r.dataInicio)} a {isoToBr(r.dataFimVigente)}
            {r.ultimaMedicao && <> · última medição {compLabel(r.ultimaMedicao.slice(0, 7))}</>}
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <Button icon={Pencil} onClick={abrirContrato}>Editar contrato</Button>
            <Button icon={FilePlus2} onClick={() => abrirAditivo()}>Novo aditivo</Button>
            {acaoMedicao}
          </div>
        )}
      </div>

      {/* Indicadores */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Executado</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{mi(r.executadoAcumulado)}</div>
          <div className="mt-2 flex items-center gap-2"><Barra valor={r.pctExecutado} cor="#1f6fe5" /><span className="w-12 text-right text-xs font-medium tabular-nums text-slate-600">{pct(r.pctExecutado)}</span></div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Saldo do contrato</div>
          <div className={`mt-1 text-2xl font-semibold tabular-nums ${r.saldo < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{mi(r.saldo)}</div>
          <div className="mt-2 flex items-center gap-2"><Barra valor={r.pctSaldo} cor="#8a9099" /><span className="w-12 text-right text-xs font-medium tabular-nums text-slate-600">{pct(r.pctSaldo)}</span></div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Prazo decorrido</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{pct(r.pctPrazo)}</div>
          <div className="mt-2 flex items-center gap-2"><Barra valor={r.pctPrazo} cor="#f27a1a" trilho="bg-orange-50" /><span className="text-xs text-slate-500">{r.mesesDecorridos} de {r.prazoTotalMeses ?? '–'} meses</span></div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Situação</div>
          <div className="mt-2"><Badge tone={sit.tone}><sit.icon className="h-3.5 w-3.5" /> {r.situacao}</Badge></div>
          <div className="mt-2 text-xs text-slate-500">
            {r.desvio !== null ? `Execução ${r.desvio >= 0 ? '+' : ''}${r.desvio.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p. em relação ao prazo` : 'Sem medição para comparar com o prazo'}
          </div>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
        {/* Gráfico */}
        <section className="rounded-xl border border-slate-200 bg-white p-4" aria-label="Execução do contrato">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Execução mensal, acumulado e saldo</h3>
          {r.medicoes.length === 0 ? (
            <div className="flex h-72 flex-col items-center justify-center gap-3 text-sm text-slate-500">
              Nenhuma medição lançada ainda.
              {acaoMedicao}
            </div>
          ) : (
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={grafico} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} interval="preserveStartEnd" minTickGap={12} />
                  <YAxis tickFormatter={eixo} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={56} />
                  <Tooltip formatter={(v: number, nome: string) => [formatMoney(v), nome]} contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="executado" name="Executado no mês" fill="#1f6fe5" radius={[3, 3, 0, 0]} maxBarSize={26} />
                  <Line dataKey="acumulado" name="Executado acumulado" stroke="#0b1d4f" strokeWidth={2} dot={{ r: 3, fill: '#0b1d4f', strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls={false} />
                  <Line dataKey="saldo" name="Saldo do contrato" stroke="#8a9099" strokeWidth={2} dot={{ r: 3, fill: '#8a9099', strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls={false} />
                  <Line dataKey="vigente" name="Valor vigente" stroke="#13294b" strokeWidth={1.25} strokeDasharray="2 3" dot={{ r: 2.5, fill: '#fff', stroke: '#13294b', strokeWidth: 1.25, strokeDasharray: '0' }} activeDot={{ r: 4 }} type="stepAfter" />
                  <Line dataKey="previsto" name="Previsto linear" stroke="#f27a1a" strokeWidth={1.5} strokeDasharray="6 4" dot={{ r: 2.5, fill: '#fff', stroke: '#f27a1a', strokeWidth: 1.5, strokeDasharray: '0' }} activeDot={{ r: 4 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Histórico de medições */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Histórico de medições</h3>
            <span className="text-xs text-slate-500">{r.medicoes.length} {r.medicoes.length === 1 ? 'medição' : 'medições'}</span>
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Mês</th>
                  <th className="px-3 py-2 text-right font-medium">Executado mês</th>
                  <th className="px-3 py-2 text-right font-medium">Acumulado</th>
                  <th className="px-3 py-2 text-right font-medium">% exec.</th>
                  <th className="px-3 py-2 text-right font-medium">% prazo</th>
                  <th className="w-10 px-2" />
                </tr>
              </thead>
              <tbody>
                {[...r.medicoes].reverse().map(m => (
                  <tr key={m.competencia} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-2 font-medium text-slate-900">
                      {compLabel(m.competencia)}
                      {m.notas && <div className="text-xs font-normal text-slate-500">{m.notas}</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(m.executado)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{mi(m.acumulado)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${m.pctExecutado !== null && m.pctExecutado > 1 ? 'font-semibold text-rose-600' : ''}`}>{pct(m.pctExecutado)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{pct(m.pctPrazo)}</td>
                    <td className="px-2 py-2 text-right">
                      {canWrite && (
                        <RowMenu label={`Ações da medição de ${compLabel(m.competencia)}`} actions={[
                          { label: 'Editar', icon: Pencil, onSelect: () => abrirMedicao(m.competencia) },
                          { label: 'Excluir', icon: Trash2, tone: 'danger', onSelect: () => excluirMedicao(m.competencia) },
                        ]} />
                      )}
                    </td>
                  </tr>
                ))}
                {r.medicoes.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">Nenhuma medição lançada.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Aditivos */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Aditivos</h3>
            <span className="text-xs text-slate-500">{c.addenda?.length ?? 0} {(c.addenda?.length ?? 0) === 1 ? 'aditivo' : 'aditivos'}</span>
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Aditivo</th>
                  <th className="px-3 py-2 text-left font-medium">Assinatura</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                  <th className="px-3 py-2 text-left font-medium">Novo término</th>
                  <th className="w-10 px-2" />
                </tr>
              </thead>
              <tbody>
                {(c.addenda ?? []).map(a => (
                  <tr key={a.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-900">{a.number || '—'} <span className="ml-1 text-xs font-normal text-slate-500">{tipoLabel(a.type)}</span></div>
                      {a.description && <div className="text-xs text-slate-500">{a.description}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{isoToBr(a.approvedAt)}</td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${valorDoAditivo(a) < 0 ? 'text-rose-600' : ''}`}>{a.type === 'TIME' ? '—' : formatMoney(valorDoAditivo(a))}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {a.newEndDate ? isoToBr(a.newEndDate) : a.addedDays ? `+${a.addedDays} dias` : '—'}
                    </td>
                    <td className="px-2 py-2 text-right">
                      {canWrite && (
                        <RowMenu label={`Ações do aditivo ${a.number ?? ''}`} actions={[
                          { label: 'Editar', icon: Pencil, onSelect: () => abrirAditivo(a) },
                          { label: 'Excluir', icon: Trash2, tone: 'danger', onSelect: () => excluirAditivo(a) },
                        ]} />
                      )}
                    </td>
                  </tr>
                ))}
                {(c.addenda?.length ?? 0) === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">Nenhum aditivo cadastrado.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>

        {/* Painéis (estilo do Power BI) */}
        <div className="space-y-3">
          <Cartao titulo="Contrato" icon={ClipboardList}>
            <DuasColunas
              esquerda={[
                ['Valor Inicial', mi(r.valorInicial)],
                ['Aditivos de Valor', mi(r.aditivosValor)],
                ['Valor Vigente', mi(r.valorVigente)],
              ].map(([rot, val], i) => (
                <div key={rot} className={`flex flex-col gap-0.5 py-2 ${i < 2 ? 'border-b border-[#e9edf3]' : ''}`}>
                  <Rotulo>{rot}</Rotulo><Valor>{val}</Valor>
                </div>
              ))}
              direita={<>
                <div className="flex flex-col gap-1.5">
                  <Rotulo forte>Executado</Rotulo>
                  <Valor>{mi(r.executadoAcumulado)}</Valor>
                  <div className="flex items-center gap-2.5">
                    <Trilho valor={r.pctExecutado} cor={COR.azul} trilho={COR.trilhoAzul} />
                    <span className="min-w-[44px] text-right text-[13px] font-semibold tabular-nums" style={{ color: COR.azul }}>{pct(r.pctExecutado)}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Rotulo forte>Saldo Contrato</Rotulo>
                  <Valor cor={r.saldo < 0 ? '#d93a3a' : undefined}>{mi(r.saldo)}</Valor>
                  <div className="flex items-center gap-2.5">
                    <Trilho valor={r.pctSaldo} cor={COR.cinza} trilho={COR.trilhoCinza} />
                    <span className="min-w-[44px] text-right text-[13px] font-semibold tabular-nums text-[#6b7280]">{pct(r.pctSaldo)}</span>
                  </div>
                </div>
              </>}
            />
          </Cartao>

          <Cartao titulo="Prazo" icon={CalendarRange}>
            <DuasColunas
              esquerda={
                <div className="flex flex-col gap-4 pt-2.5">
                  <div className="flex flex-col gap-1"><Rotulo>Data Início</Rotulo><Valor>{isoToBr(r.dataInicio)}</Valor></div>
                  <div className="flex flex-col gap-1"><Rotulo>Data Fim Vigente</Rotulo><Valor>{isoToBr(r.dataFimVigente)}</Valor></div>
                </div>
              }
              direita={<>
                {([
                  ['Meses Decorridos', r.prazoTotalMeses ? String(r.mesesDecorridos) : '–', r.prazoTotalMeses ? r.mesesDecorridos / r.prazoTotalMeses : 0, COR.azul, COR.trilhoAzul],
                  ['Meses Restantes', r.mesesRestantes === null ? '–' : String(r.mesesRestantes), r.prazoTotalMeses && r.mesesRestantes !== null ? r.mesesRestantes / r.prazoTotalMeses : 0, COR.cinza, COR.trilhoCinza],
                  ['% Prazo Decorrido', pct(r.pctPrazo), r.pctPrazo, COR.laranja, COR.trilhoLaranja],
                ] as [string, string, number | null, string, string][]).map(([rot, val, frac, cor, trilho]) => (
                  <div key={rot} className="flex flex-col gap-1">
                    <Rotulo forte>{rot}</Rotulo>
                    <div className="flex items-center gap-3">
                      <span className="min-w-[34px]"><Valor>{val}</Valor></span>
                      <Trilho valor={frac} cor={cor} trilho={trilho} altura="h-3.5" />
                    </div>
                  </div>
                ))}
              </>}
            />
          </Cartao>

          <Cartao titulo="Ritmo" icon={TrendingUp}>
            {(() => {
              const acel = r.mediaUltimos3 !== null && r.mediaMensal ? r.mediaUltimos3 / r.mediaMensal - 1 : null;
              const acima = r.projecaoMediaGeral !== null && r.projecaoMediaGeral > r.valorVigente;
              return <>
                <LinhaRitmo><Rotulo>Média Mensal Realizada</Rotulo><Valor tamanho="text-base">{mi(r.mediaMensal)}</Valor></LinhaRitmo>
                <LinhaRitmo><Rotulo>Média Últimos 3 Meses</Rotulo><Valor tamanho="text-base">{mi(r.mediaUltimos3)}</Valor></LinhaRitmo>
                <LinhaRitmo><Rotulo>Necessário por Mês</Rotulo><Valor tamanho="text-base">{mi(r.necessarioPorMes)}</Valor></LinhaRitmo>
                <LinhaRitmo>
                  <div className="flex flex-col gap-0.5"><Rotulo>Projeção (ritmo médio)</Rotulo><Valor tamanho="text-lg">{mi(r.projecaoMediaGeral)}</Valor></div>
                  {r.projecaoMediaGeral !== null && (
                    <span title={acima ? 'Projeção acima do valor vigente' : 'Projeção dentro do valor vigente'}>
                      <svg width="30" height="22" viewBox="0 0 30 22" fill="none" stroke={acima ? '#f27a1a' : '#22a447'} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2 19l8-8 5 5 11-11" /><path d="M19 5h7v7" />
                      </svg>
                    </span>
                  )}
                </LinhaRitmo>
                <LinhaRitmo ultima>
                  <div className="flex flex-col gap-0.5"><Rotulo>Projeção (ritmo 3 meses)</Rotulo><Valor tamanho="text-lg">{mi(r.projecaoUltimos3)}</Valor></div>
                  {acel !== null && (
                    <span title="Média dos últimos 3 meses × média mensal geral" className="whitespace-nowrap text-[13px] font-bold" style={{ color: acel >= 0 ? '#1b8a3a' : '#d93a3a' }}>
                      {acel >= 0 ? '+' : '−'}{Math.abs(acel).toLocaleString('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </span>
                  )}
                </LinhaRitmo>
              </>;
            })()}
          </Cartao>
        </div>
      </div>


      {modais}
    </div>
  );
};
