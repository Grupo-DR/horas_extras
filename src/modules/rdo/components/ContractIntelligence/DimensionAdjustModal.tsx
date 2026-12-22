/**
 * Formulário de ajuste das dimensões de recursos, aberto da tabela de equivalências (aba Validação):
 * - Aditivo num item: mais prazo (nova data de fim) e/ou mais recurso (nova quantidade mensal a
 *   partir de um mês), reaproveitando a última quantidade e o custo do item.
 * - Novo recurso: item cadastrado na tela, podendo copiar os valores de um item existente.
 */
import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '../ui';
import type { DimensionGroup, DimensionItem } from '../../src/analytics/types/analyticsTypes';
import {
  aditivarItem, criarItemDimensao, mesesEntre, rotuloMesDimensao, ultimaQuantidade, vigenciaDoItem,
} from '../../utils/dimensionAdjustments';

export type DimensionAdjustTarget = { kind: 'aditivo'; index: number } | { kind: 'novo' };

interface Props {
  items: DimensionItem[];
  target: DimensionAdjustTarget;
  onClose: () => void;
  /** Recebe a lista completa de itens já ajustada; deve gravar e recarregar. */
  onSave: (items: DimensionItem[]) => Promise<void>;
}

const GRUPOS: { value: DimensionGroup; label: string }[] = [
  { value: 'MOD', label: 'MOD (Direta)' },
  { value: 'MOI', label: 'MOI (Indireta)' },
  { value: 'EQUIP', label: 'Equipamentos' },
  { value: 'MATERIAL', label: 'Materiais' },
];

const input = 'w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500';
const label = 'mb-1 block text-xs font-medium text-slate-600';

const parseNum = (v: string): number => {
  const t = v.trim();
  if (!t) return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};
const fmtNum = (n: number) => (Number.isFinite(n) ? String(n).replace('.', ',') : '');
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const DimensionAdjustModal: React.FC<Props> = ({ items, target, onClose, onSave }) => {
  const item = target.kind === 'aditivo' ? items[target.index] : undefined;
  const vig = item ? vigenciaDoItem(item) : { inicio: '', fim: '' };

  // Aditivo
  const proximoMes = vig.fim ? mesesEntre(vig.fim, `${Number(vig.fim.slice(0, 4)) + 1}-12-31`)[1] ?? '' : '';
  const [novoFim, setNovoFim] = useState(vig.fim);
  const [aPartirDe, setAPartirDe] = useState(proximoMes);
  const [quantidade, setQuantidade] = useState(item ? fmtNum(ultimaQuantidade(item)) : '1');
  const [custo, setCusto] = useState(item ? fmtNum(item.monthlyUnitCost) : '');

  // Novo recurso
  const [copiarDe, setCopiarDe] = useState('');
  const [nome, setNome] = useState('');
  const [equivalencia, setEquivalencia] = useState('');
  const [grupo, setGrupo] = useState<DimensionGroup>('MOD');
  const [inicio, setInicio] = useState('');
  const [fim, setFim] = useState('');

  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState('');

  const reaproveitar = (idx: string) => {
    setCopiarDe(idx);
    const base = items[Number(idx)];
    if (!base) return;
    const v = vigenciaDoItem(base);
    setGrupo(base.group === 'OTHER' ? 'MOD' : base.group);
    setCusto(fmtNum(base.monthlyUnitCost));
    setQuantidade(fmtNum(ultimaQuantidade(base) || 1));
    setInicio(v.inicio);
    setFim(v.fim);
    if (!nome.trim()) setNome(base.name);
    if (!equivalencia.trim()) setEquivalencia(base.rdoEquivalent ?? '');
  };

  /** Meses que o aditivo grava, para o resumo antes de salvar. */
  const mesesAditivo = useMemo(
    () => (item && aPartirDe && novoFim ? mesesEntre(`${aPartirDe}-01`, novoFim) : []),
    [item, aPartirDe, novoFim],
  );
  const opcoesAPartirDe = useMemo(
    () => (vig.inicio && novoFim ? mesesEntre(vig.inicio, novoFim) : []),
    [vig.inicio, novoFim],
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    const qtd = parseNum(quantidade);
    const custoNum = custo.trim() ? parseNum(custo) : 0;
    if (!Number.isFinite(qtd) || qtd < 0) return setErro('Informe a quantidade mensal (0 ou mais).');
    if (!Number.isFinite(custoNum) || custoNum < 0) return setErro('Custo mensal inválido.');

    let next: DimensionItem[];
    if (item && target.kind === 'aditivo') {
      if (!novoFim || novoFim < vig.fim) return setErro(`A nova data de fim não pode ser antes do fim atual (${vig.fim.split('-').reverse().join('/')}).`);
      if (!aPartirDe) return setErro('Escolha a partir de qual mês vale a quantidade.');
      if (`${aPartirDe}-01` > novoFim) return setErro('O mês inicial da quantidade é depois da data de fim. Aumente o prazo ou escolha um mês anterior.');
      next = items.map((it, i) => (i === target.index ? aditivarItem(it, { novoFim, aPartirDe, quantidade: qtd, custoMensal: custoNum }) : it));
    } else {
      if (!nome.trim()) return setErro('Informe o nome do recurso.');
      if (!inicio || !fim || fim < inicio) return setErro('Informe o início e o fim da vigência (fim depois do início).');
      const novo = criarItemDimensao({ nome, equivalenciaRdo: equivalencia, grupo, custoMensal: custoNum, inicio, fim, quantidade: qtd });
      const chave = novo.rdoEquivalentNormalized ?? novo.normalizedName;
      if (items.some(it => (it.rdoEquivalentNormalized ?? it.normalizedName) === chave && it.group === novo.group)) {
        return setErro('Já existe um recurso com essa equivalência no mesmo grupo. Use o aditivo nele.');
      }
      next = [...items, novo];
    }

    setSaving(true);
    try {
      await onSave(next);
      onClose();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const titulo = item ? `Aditivo · ${item.name}` : 'Novo recurso';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={titulo}>
      <form onSubmit={submit} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">{titulo}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar"><X className="h-4 w-4" /></button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {item ? (
            <>
              <p className="text-xs text-slate-500">
                Vigência atual {vig.inicio.split('-').reverse().join('/') || '—'} a {vig.fim.split('-').reverse().join('/') || '—'} ·
                última quantidade {fmtNum(ultimaQuantidade(item)) || '0'} · {brl.format(item.monthlyUnitCost || 0)}/mês
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={label} htmlFor="adj-fim">Nova data de fim (mais prazo)</label>
                  <input id="adj-fim" type="date" className={input} value={novoFim} min={vig.fim} onChange={e => setNovoFim(e.target.value)} />
                </div>
                <div>
                  <label className={label} htmlFor="adj-desde">Quantidade vale a partir de</label>
                  <select id="adj-desde" className={input} value={aPartirDe} onChange={e => setAPartirDe(e.target.value)}>
                    {!opcoesAPartirDe.includes(aPartirDe) && aPartirDe && <option value={aPartirDe}>{rotuloMesDimensao(aPartirDe)}</option>}
                    {opcoesAPartirDe.map(m => <option key={m} value={m}>{rotuloMesDimensao(m)}</option>)}
                  </select>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className={label} htmlFor="adj-copiar">Reaproveitar valores de</label>
                <select id="adj-copiar" className={input} value={copiarDe} onChange={e => reaproveitar(e.target.value)}>
                  <option value="">Não copiar (preencher tudo)</option>
                  {items.map((it, i) => <option key={i} value={i}>{it.name}{it.rdoEquivalent ? ` → ${it.rdoEquivalent}` : ''}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={label} htmlFor="adj-nome">Item padrão</label>
                  <input id="adj-nome" className={input} value={nome} onChange={e => setNome(e.target.value)} />
                </div>
                <div>
                  <label className={label} htmlFor="adj-eq">Equivalência no RDO</label>
                  <input id="adj-eq" className={input} value={equivalencia} onChange={e => setEquivalencia(e.target.value)} placeholder="Nome como aparece no RDO" />
                </div>
                <div>
                  <label className={label} htmlFor="adj-grupo">Grupo</label>
                  <select id="adj-grupo" className={input} value={grupo} onChange={e => setGrupo(e.target.value as DimensionGroup)}>
                    {GRUPOS.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
                  </select>
                </div>
                <div />
                <div>
                  <label className={label} htmlFor="adj-ini">Início da vigência</label>
                  <input id="adj-ini" type="date" className={input} value={inicio} onChange={e => setInicio(e.target.value)} />
                </div>
                <div>
                  <label className={label} htmlFor="adj-fim2">Fim da vigência</label>
                  <input id="adj-fim2" type="date" className={input} value={fim} min={inicio} onChange={e => setFim(e.target.value)} />
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="adj-qtd">Quantidade mensal{item ? ' (mais recurso)' : ''}</label>
              <input id="adj-qtd" inputMode="decimal" className={input} value={quantidade} onChange={e => setQuantidade(e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="adj-custo">Custo unitário mensal (R$)</label>
              <input id="adj-custo" inputMode="decimal" className={input} value={custo} onChange={e => setCusto(e.target.value)} placeholder="0,00" />
            </div>
          </div>

          {item && mesesAditivo.length > 0 && (
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Grava {quantidade || '0'} por mês em {mesesAditivo.length} mês(es): {rotuloMesDimensao(mesesAditivo[0])}
              {mesesAditivo.length > 1 ? ` a ${rotuloMesDimensao(mesesAditivo[mesesAditivo.length - 1])}` : ''}. Os meses anteriores ficam como estão.
            </p>
          )}
          <p className="text-[11px] text-slate-400">Reimportar a planilha de dimensões substitui estes ajustes.</p>
          {erro && <p className="text-sm text-red-600" role="alert">{erro}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <Button type="button" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </form>
    </div>
  );
};
