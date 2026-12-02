import React, { useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { MonthlyBudgetEntry } from '../../types';
import { Button } from '../ui';

export type PeriodDraft = Pick<MonthlyBudgetEntry, 'name' | 'startDate' | 'endDate' | 'budget' | 'forecast'>;

interface PeriodFormModalProps {
  /** Período em edição; ausente = novo período. */
  initial?: PeriodDraft;
  /** Outros períodos da obra, para avisar sobreposição de datas. */
  others: PeriodDraft[];
  onSubmit: (draft: PeriodDraft) => Promise<void>;
  onClose: () => void;
}

const inputCls = 'mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0b1d4f] focus:outline-none';
const labelCls = 'block text-xs font-medium text-slate-700';

const toBr = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');
/** Nome padrão do período: "21/02 a 20/03". */
export const defaultPeriodName = (start: string, end: string) => (start && end ? `${toBr(start)} a ${toBr(end)}` : '');

/** Aceita "1.234,56", "1234,56" ou "1234.56"; vazio = 0. */
const parseMoney = (raw: string): number => {
  const t = raw.trim();
  if (!t) return 0;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : NaN;
};
const moneyToInput = (v?: number) => (v ? String(v).replace('.', ',') : '');

/** Cadastro do período de medição (início, fim, budget e forecast). */
export const PeriodFormModal: React.FC<PeriodFormModalProps> = ({ initial, others, onSubmit, onClose }) => {
  const [start, setStart] = useState(initial?.startDate ?? '');
  const [end, setEnd] = useState(initial?.endDate ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [budget, setBudget] = useState(moneyToInput(initial?.budget));
  const [forecast, setForecast] = useState(moneyToInput(initial?.forecast));
  const [saving, setSaving] = useState(false);

  const overlapping = start && end ? others.find(o => o.startDate <= end && o.endDate >= start) : undefined;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const budgetValue = parseMoney(budget);
    const forecastValue = parseMoney(forecast);
    if (!start || !end) return toast.error('Informe o início e o fim do período.');
    if (end < start) return toast.error('O fim do período é anterior ao início.');
    if (Number.isNaN(budgetValue) || Number.isNaN(forecastValue)) return toast.error('Confira os valores: use só algarismos, vírgula para centavos.');
    setSaving(true);
    try {
      await onSubmit({
        name: name.trim() || defaultPeriodName(start, end),
        startDate: start, endDate: end, budget: budgetValue, forecast: forecastValue,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="periodo-titulo">
      <form onSubmit={submit} className="w-full max-w-md rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 id="periodo-titulo" className="text-sm font-semibold text-slate-900">{initial ? 'Editar período de medição' : 'Novo período de medição'}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="grid grid-cols-2 gap-3">
            <label className={labelCls}>Início<input type="date" value={start} onChange={e => setStart(e.target.value)} className={inputCls} autoFocus /></label>
            <label className={labelCls}>Fim<input type="date" value={end} onChange={e => setEnd(e.target.value)} className={inputCls} /></label>
          </div>
          <label className={labelCls}>
            Nome <span className="font-normal text-slate-400">(opcional)</span>
            <input value={name} onChange={e => setName(e.target.value)} className={inputCls} maxLength={60} placeholder={defaultPeriodName(start, end) || 'Ex.: Medição 03'} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelCls}>Budget do período (R$)<input value={budget} onChange={e => setBudget(e.target.value)} inputMode="decimal" className={inputCls} placeholder="0,00" /></label>
            <label className={labelCls}>Forecast do período (R$)<input value={forecast} onChange={e => setForecast(e.target.value)} inputMode="decimal" className={inputCls} placeholder="0,00" /></label>
          </div>
          {overlapping && (
            <p className="text-xs text-amber-700">As datas se sobrepõem ao período "{overlapping.name}". Confira se não é o mesmo período.</p>
          )}
          <p className="text-xs text-slate-500">O período também aparece em Minhas Obras, na aba Financeiro da obra.</p>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <Button onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar período'}</Button>
        </div>
      </form>
    </div>
  );
};
