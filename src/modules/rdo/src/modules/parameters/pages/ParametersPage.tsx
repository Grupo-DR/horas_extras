import React, { useEffect, useMemo, useState } from 'react';
import { Check, ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../../../../../contexts/AuthContext';
import { Badge, Button, PageHeader, RowMenu, SearchInput, TableCard, Td, Th } from '../../../../components/ui';
import { useCanWriteRdo } from '../../../../hooks/useCanWriteRdo';
import { OccurrenceClassification } from '../../../../types';
import { generateUUID } from '../../../../utils';
import {
  addClassification,
  classificationNameError,
  filterClassifications,
  removeClassification,
  renameClassification,
  sortClassifications,
} from '../../../../utils/occurrenceClassifications';
import { useParametersActions, useParametersStore } from '../../../stores/parametersStore';

/** Linha em edição: id null = nova classificação. */
interface Editing {
  id: string | null;
  name: string;
}

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const inputCls = 'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0b1d4f] focus:outline-none focus:ring-2 focus:ring-[#0b1d4f]/15';

/** Cadastros que valem para todas as obras. Por ora: classificações de ocorrência. */
export const ParametersPage: React.FC = () => {
  const { user } = useAuth();
  const canWrite = useCanWriteRdo();
  const { occurrenceClassifications: list, usingDefaults, updatedAt, updatedBy, loaded, loadError } = useParametersStore();
  const { loadParameters, saveOccurrenceClassifications } = useParametersActions();

  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loaded) loadParameters();
  }, [loaded, loadParameters]);

  const visible = useMemo(() => sortClassifications(filterClassifications(list, query)), [list, query]);
  const editError = editing ? classificationNameError(list, editing.name, editing.id ?? undefined) : null;

  const persist = async (next: OccurrenceClassification[], success: string) => {
    setSaving(true);
    try {
      await saveOccurrenceClassifications(next, user?.email || user?.name || 'desconhecido');
      toast.success(success);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const salvarEdicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || editError) return;
    const ok = editing.id
      ? await persist(renameClassification(list, editing.id, editing.name), 'Classificação alterada.')
      : await persist(addClassification(list, generateUUID(), editing.name), 'Classificação incluída.');
    if (ok) setEditing(null);
  };

  const excluir = async (c: OccurrenceClassification) => {
    if (!confirm(`Excluir a classificação "${c.name}"?\n\nOcorrências já lançadas nos RDOs mantêm o texto que têm.`)) return;
    await persist(removeClassification(list, c.id), 'Classificação excluída.');
  };

  const editForm = (
    <form onSubmit={salvarEdicao} className="flex items-start gap-2">
      <div className="flex-1">
        <input
          autoFocus
          value={editing?.name ?? ''}
          onChange={e => setEditing(ed => ed && { ...ed, name: e.target.value })}
          onKeyDown={e => e.key === 'Escape' && setEditing(null)}
          placeholder="Ex.: Atividade paralisada - Chuva"
          maxLength={150}
          className={inputCls}
          aria-label="Nome da classificação"
        />
        {editing?.name.trim() && editError && <p className="mt-1 text-xs text-rose-600">{editError}</p>}
      </div>
      <Button type="submit" variant="primary" icon={Check} disabled={!!editError || saving}>Salvar</Button>
      <Button variant="ghost" icon={X} onClick={() => setEditing(null)} disabled={saving}>Cancelar</Button>
    </form>
  );

  const rodape = usingDefaults
    ? 'Lista inicial do sistema. Fica gravada no banco na primeira alteração.'
    : updatedAt && `Última alteração em ${formatDateTime(updatedAt)}${updatedBy ? ` por ${updatedBy}` : ''}.`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Classificações de ocorrência"
        subtitle={`${list.length.toLocaleString('pt-BR')} classificações. São as opções do campo Classificação nas ocorrências do RDO, em todas as obras.`}
        actions={
          <>
            <SearchInput value={query} onChange={setQuery} placeholder="Buscar classificação" />
            {canWrite && (
              <Button variant="primary" icon={Plus} onClick={() => setEditing({ id: null, name: '' })} disabled={editing?.id === null}>
                Nova classificação
              </Button>
            )}
          </>
        }
      />

      {loadError && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          {loadError} Mostrando a lista inicial do sistema.
        </div>
      )}

      {editing?.id === null && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="mb-2 text-xs font-medium text-slate-700">Nova classificação</p>
          {editForm}
        </div>
      )}

      <TableCard footer={rodape || undefined}>
        <thead className="bg-slate-50">
          <tr>
            <Th className="w-12" align="right">#</Th>
            <Th>Classificação</Th>
            <Th align="right"><span className="sr-only">Ações</span></Th>
          </tr>
        </thead>
        <tbody>
          {visible.map((c, i) => (
            <tr key={c.id} className="hover:bg-slate-50">
              <Td align="right" className="w-12 tabular-nums text-slate-400">{i + 1}</Td>
              <Td className="text-slate-800">
                {editing?.id === c.id ? editForm : c.name}
              </Td>
              <Td align="right" className="w-10">
                {canWrite && editing?.id !== c.id && (
                  <RowMenu
                    label={`Ações de ${c.name}`}
                    actions={[
                      { label: 'Editar', icon: Pencil, onSelect: () => setEditing({ id: c.id, name: c.name }) },
                      { label: 'Excluir', icon: Trash2, tone: 'danger', onSelect: () => excluir(c) },
                    ]}
                  />
                )}
              </Td>
            </tr>
          ))}
          {visible.length === 0 && (
            <tr>
              <Td colSpan={3} className="py-10 text-center text-slate-500">
                <ListChecks className="mx-auto mb-2 h-5 w-5 text-slate-400" strokeWidth={1.75} />
                {query ? `Nenhuma classificação com "${query}".` : 'Nenhuma classificação cadastrada.'}
              </Td>
            </tr>
          )}
        </tbody>
      </TableCard>

      {!canWrite && <Badge>Somente leitura: o cadastro é alterado por Gerente ou Administrador do RDO Online.</Badge>}
    </div>
  );
};
