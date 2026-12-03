/**
 * Formulários da aba Seguros: contrato, apólice e endosso (janelas sobre a tela).
 * Cada um devolve o item pronto em onSubmit; quem chama grava a carteira.
 */
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { InsuranceContract, InsuranceEndorsement, InsurancePolicy } from '../../types';
import { generateUUID } from '../../utils';
import { parseMoney, parsePercentage } from '../../utils/insurance';
import { Button } from '../ui';

const inputCls = 'mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0b1d4f] focus:outline-none focus:ring-2 focus:ring-[#0b1d4f]/15';
const labelCls = 'block text-xs font-medium text-slate-700';

export const POLICY_TYPES = ['Risco Engenharia', 'RC Obras', 'RE+RC Obras', 'RE', 'Garantia'];

const moneyText = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const Field: React.FC<{ label: string; className?: string; children: React.ReactNode }> = ({ label, className, children }) => (
  <label className={`block ${className ?? ''}`}>
    <span className={labelCls}>{label}</span>
    {children}
  </label>
);

const Modal: React.FC<{
  title: string;
  error: string | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: React.ReactNode;
}> = ({ title, error, saving, onClose, onSubmit, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
    <form
      onSubmit={e => { e.preventDefault(); onSubmit(); }}
      className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-4 px-5 py-4">{children}</div>
      <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
        {error && <p className="mr-auto text-xs text-rose-600">{error}</p>}
        <Button onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </form>
  </div>
);

interface FormProps<T> {
  initial: T | null;
  onClose: () => void;
  /** Lança erro (mensagem) se não conseguir gravar. */
  onSubmit: (item: T) => Promise<void>;
}

/** Envolve o envio: trava o botão e mostra o erro sem fechar a janela. */
const useSubmit = <T,>(onSubmit: (item: T) => Promise<void>) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (build: () => T | string) => {
    const item = build();
    if (typeof item === 'string') { setError(item); return; }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, submit };
};

// ─── Contrato ────────────────────────────────────────────────────────────────

export const ContractFormModal: React.FC<FormProps<InsuranceContract>> = ({ initial, onClose, onSubmit }) => {
  const [f, setF] = useState({
    contract: initial?.contract ?? '',
    client: initial?.client ?? '',
    object: initial?.object ?? '',
    contractValue: moneyText(initial?.contractValue),
    budget: moneyText(initial?.budget),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(s => ({ ...s, [k]: e.target.value }));
  const { saving, error, submit } = useSubmit(onSubmit);

  const build = (): InsuranceContract | string => {
    if (!f.contract.trim()) return 'Informe o contrato.';
    const contractValue = parseMoney(f.contractValue);
    const budget = parseMoney(f.budget);
    if (f.contractValue.trim() && contractValue === null) return 'Valor do contrato inválido.';
    if (f.budget.trim() && budget === null) return 'Orçado inválido.';
    return {
      id: initial?.id ?? generateUUID(),
      contract: f.contract.trim(),
      client: f.client.trim(),
      object: f.object.trim(),
      contractValue: contractValue ?? 0,
      budget: budget ?? 0,
      policies: initial?.policies ?? [],
    };
  };

  return (
    <Modal title={initial ? 'Editar contrato' : 'Novo contrato'} error={error} saving={saving} onClose={onClose} onSubmit={() => submit(build)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Contrato"><input autoFocus className={inputCls} value={f.contract} onChange={set('contract')} placeholder="Ex.: CW61180" /></Field>
        <Field label="Cliente"><input className={inputCls} value={f.client} onChange={set('client')} /></Field>
        <Field label="Objeto" className="sm:col-span-2"><input className={inputCls} value={f.object} onChange={set('object')} /></Field>
        <Field label="Valor do contrato (R$)"><input className={inputCls} inputMode="decimal" value={f.contractValue} onChange={set('contractValue')} /></Field>
        <Field label="Orçado para seguros (R$)"><input className={inputCls} inputMode="decimal" value={f.budget} onChange={set('budget')} /></Field>
      </div>
    </Modal>
  );
};

// ─── Apólice ─────────────────────────────────────────────────────────────────

export const PolicyFormModal: React.FC<FormProps<InsurancePolicy> & { contractLabel: string }> = ({ initial, contractLabel, onClose, onSubmit }) => {
  const [f, setF] = useState({
    type: initial?.type ?? '',
    insurer: initial?.insurer ?? '',
    policyNumber: initial?.policyNumber ?? '',
    broker: initial?.broker ?? '',
    contactName: initial?.contact.name ?? '',
    contactEmail: initial?.contact.email ?? '',
    contactPhone: initial?.contact.phone ?? '',
    percentage: initial?.percentage === null || initial?.percentage === undefined ? '' : String(Math.round(initial.percentage * 10000) / 100).replace('.', ','),
    startDate: initial?.startDate ?? '',
    endDate: initial?.endDate ?? '',
    premium: moneyText(initial?.premium),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(s => ({ ...s, [k]: e.target.value }));
  const { saving, error, submit } = useSubmit(onSubmit);

  const build = (): InsurancePolicy | string => {
    if (!f.type.trim()) return 'Informe o tipo.';
    if (!f.insurer.trim()) return 'Informe a seguradora.';
    if (!f.startDate || !f.endDate) return 'Informe o início e o fim da vigência.';
    if (f.endDate < f.startDate) return 'O fim da vigência é antes do início.';
    const premium = parseMoney(f.premium);
    if (premium === null) return 'Informe o prêmio.';
    // Na tela o percentual é digitado como "10" (10%).
    const percentage = f.percentage.trim() ? parsePercentage(`${f.percentage}%`) : null;
    if (f.percentage.trim() && percentage === null) return 'Percentual inválido.';
    return {
      id: initial?.id ?? generateUUID(),
      type: f.type.trim(),
      insurer: f.insurer.trim(),
      policyNumber: f.policyNumber.trim(),
      broker: f.broker.trim(),
      contact: { name: f.contactName.trim(), email: f.contactEmail.trim(), phone: f.contactPhone.trim() },
      percentage,
      startDate: f.startDate,
      endDate: f.endDate,
      premium,
      endorsements: initial?.endorsements ?? [],
    };
  };

  return (
    <Modal title={`${initial ? 'Editar apólice' : 'Nova apólice'} · ${contractLabel}`} error={error} saving={saving} onClose={onClose} onSubmit={() => submit(build)}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Tipo">
          <input autoFocus className={inputCls} list="insurance-policy-types" value={f.type} onChange={set('type')} />
          <datalist id="insurance-policy-types">{POLICY_TYPES.map(t => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Seguradora"><input className={inputCls} value={f.insurer} onChange={set('insurer')} /></Field>
        <Field label="Nº da apólice"><input className={inputCls} value={f.policyNumber} onChange={set('policyNumber')} /></Field>
        <Field label="Início da vigência"><input type="date" className={inputCls} value={f.startDate} onChange={set('startDate')} /></Field>
        <Field label="Fim da vigência"><input type="date" className={inputCls} value={f.endDate} onChange={set('endDate')} /></Field>
        <Field label="Prêmio (R$)"><input className={inputCls} inputMode="decimal" value={f.premium} onChange={set('premium')} /></Field>
        <Field label="Percentual (%)"><input className={inputCls} inputMode="decimal" value={f.percentage} onChange={set('percentage')} placeholder="Ex.: 10" /></Field>
      </div>
      <p className="border-t border-slate-100 pt-3 text-xs font-medium uppercase tracking-wide text-slate-400">Corretora</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Corretora"><input className={inputCls} value={f.broker} onChange={set('broker')} /></Field>
        <Field label="Contato"><input className={inputCls} value={f.contactName} onChange={set('contactName')} /></Field>
        <Field label="E-mail"><input type="email" className={inputCls} value={f.contactEmail} onChange={set('contactEmail')} /></Field>
        <Field label="Telefone"><input className={inputCls} value={f.contactPhone} onChange={set('contactPhone')} /></Field>
      </div>
      {initial && initial.endorsements.length > 0 && (
        <p className="text-xs text-slate-500">
          O fim da vigência aqui é o original da apólice. As prorrogações ficam nos endossos.
        </p>
      )}
    </Modal>
  );
};

// ─── Endosso ─────────────────────────────────────────────────────────────────

export const EndorsementFormModal: React.FC<FormProps<InsuranceEndorsement> & { policyLabel: string; currentEnd: string }> = ({
  initial, policyLabel, currentEnd, onClose, onSubmit,
}) => {
  const [f, setF] = useState({
    newEndDate: initial?.newEndDate ?? '',
    premium: moneyText(initial?.premium),
    notes: initial?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(s => ({ ...s, [k]: e.target.value }));
  const { saving, error, submit } = useSubmit(onSubmit);

  const build = (): InsuranceEndorsement | string => {
    const premium = f.premium.trim() ? parseMoney(f.premium) : 0;
    if (premium === null) return 'Prêmio inválido.';
    if (!f.newEndDate && !premium) return 'Informe a nova data de fim ou o prêmio do endosso.';
    return {
      id: initial?.id ?? generateUUID(),
      ...(f.newEndDate && { newEndDate: f.newEndDate }),
      premium,
      ...(f.notes.trim() && { notes: f.notes.trim() }),
    };
  };

  return (
    <Modal title={`${initial ? 'Editar endosso' : 'Novo endosso'} · ${policyLabel}`} error={error} saving={saving} onClose={onClose} onSubmit={() => submit(build)}>
      <p className="text-xs text-slate-500">
        Vigência atual até <strong>{currentEnd.split('-').reverse().join('/')}</strong>. Para prorrogar, informe o novo fim; endosso só de valor fica sem data.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Novo fim da vigência"><input autoFocus type="date" className={inputCls} value={f.newEndDate} onChange={set('newEndDate')} /></Field>
        <Field label="Prêmio do endosso (R$)"><input className={inputCls} inputMode="decimal" value={f.premium} onChange={set('premium')} /></Field>
        <Field label="Observação" className="sm:col-span-2"><input className={inputCls} value={f.notes} onChange={set('notes')} placeholder="Ex.: prorrogação do prazo contratual" /></Field>
      </div>
    </Modal>
  );
};
