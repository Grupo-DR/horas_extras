import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  PriceTableActor,
  PriceTableApplyMode,
  PriceTableOriginType,
  Project,
} from '../../types';
import { ParsedPriceTableFile, parsePriceTableFile } from '../../services/priceTableParser';
import {
  detectPriceTableConflicts,
  formatValidityPeriod,
  hasProjectPriceTable,
  PRICE_TABLE_ORIGIN_LABELS,
  PriceTableConflict,
  UPLOADABLE_PRICE_TABLE_ORIGINS,
} from '../../utils/priceTableVersioning';
import { ImportPriceTableVersionInput } from '../../src/stores/projectStore';
import { Badge, Button } from '../ui';

interface PriceTableImportModalProps {
  project: Project;
  actor: PriceTableActor;
  onClose: () => void;
  onConfirmImport: (input: ImportPriceTableVersionInput) => Promise<void>;
}

const inputCls =
  'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:outline-none focus:ring-2 focus:ring-[#0b1d4f]/15';

export const PriceTableImportModal: React.FC<PriceTableImportModalProps> = ({
  project,
  actor,
  onClose,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasExistingTable = hasProjectPriceTable(project);
  const existingVersions = project.priceTableVersions ?? [];

  const earliestActiveStart = useMemo(() => {
    const starts = existingVersions
      .filter(v => v.status === 'ACTIVE' && v.effectiveStartDate)
      .map(v => v.effectiveStartDate!)
      .sort();
    return starts[0] ?? '';
  }, [existingVersions]);

  const [parsedFile, setParsedFile] = useState<ParsedPriceTableFile | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  const [originType, setOriginType] = useState<Exclude<PriceTableOriginType, 'LEGADO'>>(
    hasExistingTable ? 'REAJUSTE' : 'ORIGINAL'
  );
  const [referenceNote, setReferenceNote] = useState('');
  const [applyMode, setApplyMode] = useState<PriceTableApplyMode>('FROM_PERIOD');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [pendingConflicts, setPendingConflicts] = useState<PriceTableConflict[] | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const resetConflictGate = () => {
    setPendingConflicts(null);
    setValidationError(null);
  };

  const handleFileChange = async (file?: File) => {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    resetConflictGate();
    try {
      const parsed = await parsePriceTableFile(file);
      setParsedFile(parsed);
    } catch (err) {
      setParsedFile(null);
      setParseError(err instanceof Error ? err.message : 'Não foi possível ler a planilha.');
    } finally {
      setParsing(false);
    }
  };

  const handleApplyModeChange = (mode: PriceTableApplyMode) => {
    setApplyMode(mode);
    resetConflictGate();
    if (mode === 'ALL_HISTORY' && !startDate && earliestActiveStart) {
      setStartDate(earliestActiveStart);
    }
  };

  const validateForm = (): string | null => {
    if (!parsedFile) return 'Selecione uma planilha válida (.xlsx ou .xls) para continuar.';
    if (applyMode === 'FROM_PERIOD' && !startDate) {
      return 'Informe a data inicial de vigência para preservar o histórico.';
    }
    if (startDate && endDate && endDate < startDate) {
      return 'A data final de vigência não pode ser anterior à data inicial.';
    }
    return null;
  };

  const executeImport = async () => {
    if (!parsedFile) return;
    setSubmitting(true);
    setValidationError(null);
    try {
      await onConfirmImport({
        projectId: project.id,
        parsedFile,
        originType,
        referenceNote: referenceNote.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        applyMode,
        actor,
      });
      onClose();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Erro ao salvar a nova versão.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const error = validateForm();
    if (error) {
      setValidationError(error);
      return;
    }

    // Se ainda não passou pela confirmação de conflito, verifica sobreposições no modo preservar histórico.
    if (applyMode === 'FROM_PERIOD' && pendingConflicts === null) {
      const conflicts = detectPriceTableConflicts({
        existingVersions,
        legacyServices: project.services ?? [],
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        applyMode,
      });
      if (conflicts.length > 0) {
        setPendingConflicts(conflicts);
        return;
      }
    }

    await executeImport();
  };

  const activeVersionsCount =
    existingVersions.filter(v => v.status === 'ACTIVE').length ||
    (project.services?.length ? 1 : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-table-import-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h3 id="price-table-import-title" className="text-base font-semibold text-slate-900">
              {hasExistingTable ? 'Importar nova versão da tabela de preços' : 'Importar tabela de preços'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {project.name} · Importando como <span className="font-medium text-slate-700">{actor.name}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo */}
        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* 1. Arquivo */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              1. Planilha de preços (.xlsx / .xls)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={e => {
                const file = e.target.files?.[0];
                void handleFileChange(file);
                e.target.value = '';
              }}
            />
            {!parsedFile ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={parsing}
                className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-[#0b1d4f]/50 hover:bg-slate-100/70"
              >
                <Upload className="mb-2 h-5 w-5 text-slate-400" />
                <span className="text-sm font-medium text-slate-700">
                  {parsing ? 'Lendo planilha...' : 'Clique para selecionar a PQ Vale ou QQP VLI'}
                </span>
                <span className="mt-0.5 text-xs text-slate-500">
                  A vigência será aplicada a todos os itens desta planilha.
                </span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-700" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{parsedFile.fileName}</p>
                    <p className="text-xs text-emerald-800">
                      {parsedFile.source} · <strong>{parsedFile.items.length.toLocaleString('pt-BR')}</strong> serviço(s) válido(s)
                    </p>
                  </div>
                </div>
                <Button variant="secondary" onClick={() => fileInputRef.current?.click()} disabled={submitting}>
                  Trocar arquivo
                </Button>
              </div>
            )}
            {parseError && (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {parseError}
              </p>
            )}
          </div>

          {/* 2. Tipo / Origem e Referência */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pt-origin" className="mb-1.5 block text-xs font-medium text-slate-700">
                2. Origem dos preços
              </label>
              <select
                id="pt-origin"
                value={originType}
                onChange={e => {
                  setOriginType(e.target.value as Exclude<PriceTableOriginType, 'LEGADO'>);
                  resetConflictGate();
                }}
                className={inputCls}
              >
                {UPLOADABLE_PRICE_TABLE_ORIGINS.map(opt => (
                  <option key={opt} value={opt}>
                    {PRICE_TABLE_ORIGIN_LABELS[opt]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pt-note" className="mb-1.5 block text-xs font-medium text-slate-700">
                Referência / Observação <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                id="pt-note"
                type="text"
                value={referenceNote}
                onChange={e => setReferenceNote(e.target.value)}
                placeholder="Ex.: TA 02, Reajuste IPCA 2026"
                maxLength={120}
                className={inputCls}
              />
            </div>
          </div>

          {/* 3. Regra de histórico (quando já existe tabela na obra) */}
          {hasExistingTable && (
            <div>
              <span className="mb-2 block text-xs font-medium text-slate-700">
                3. Como aplicar em relação aos preços anteriores?
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label
                  className={`cursor-pointer rounded-xl border p-3.5 transition ${
                    applyMode === 'FROM_PERIOD'
                      ? 'border-[#0b1d4f] bg-[#0b1d4f]/[0.03] ring-1 ring-[#0b1d4f]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="applyMode"
                      value="FROM_PERIOD"
                      checked={applyMode === 'FROM_PERIOD'}
                      onChange={() => handleApplyModeChange('FROM_PERIOD')}
                      className="mt-0.5 accent-[#0b1d4f]"
                    />
                    <div>
                      <p className="text-sm font-medium text-slate-900">Valer a partir do período informado</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Preserva o histórico: RDOs anteriores continuam usando os valores antigos.
                      </p>
                    </div>
                  </div>
                </label>

                <label
                  className={`cursor-pointer rounded-xl border p-3.5 transition ${
                    applyMode === 'ALL_HISTORY'
                      ? 'border-[#0b1d4f] bg-[#0b1d4f]/[0.03] ring-1 ring-[#0b1d4f]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="applyMode"
                      value="ALL_HISTORY"
                      checked={applyMode === 'ALL_HISTORY'}
                      onChange={() => handleApplyModeChange('ALL_HISTORY')}
                      className="mt-0.5 accent-[#0b1d4f]"
                    />
                    <div>
                      <p className="text-sm font-medium text-slate-900">Alterar todo o histórico de preços</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Substitui {activeVersionsCount} versão(ões) ativa(s) em toda a obra (útil para correção).
                      </p>
                    </div>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* 4. Vigência */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700">
              {hasExistingTable ? '4.' : '3.'} Período de vigência
            </span>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pt-start" className="mb-1 block text-xs text-slate-500">
                  Data inicial {applyMode === 'FROM_PERIOD' ? '*' : '(vazio = desde o início)'}
                </label>
                <input
                  id="pt-start"
                  type="date"
                  value={startDate}
                  onChange={e => {
                    setStartDate(e.target.value);
                    resetConflictGate();
                  }}
                  required={applyMode === 'FROM_PERIOD'}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="pt-end" className="mb-1 block text-xs text-slate-500">
                  Data final <span className="text-slate-400">(opcional · vazio = em aberto)</span>
                </label>
                <input
                  id="pt-end"
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={e => {
                    setEndDate(e.target.value);
                    resetConflictGate();
                  }}
                  className={inputCls}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Vigência definida:{' '}
              <strong className="text-slate-700">
                {formatValidityPeriod(startDate || undefined, endDate || undefined)}
              </strong>
              . RDOs fora da vigência de qualquer versão ativa ficam com valor financeiro R$ 0,00.
            </p>
          </div>

          {/* Alerta de conflito de datas (exige confirmação explícita) */}
          {pendingConflicts && pendingConflicts.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-amber-950">
                      Conflito de datas detectado
                    </h4>
                    <Badge tone="warning">{pendingConflicts.length} versão(ões) afetada(s)</Badge>
                  </div>
                  <p className="mt-1 text-xs text-amber-900">
                    O período informado sobrepõe a vigência de versão(ões) já cadastrada(s). Confirme se deseja
                    aplicar o ajuste abaixo ou cancele para corrigir as datas:
                  </p>
                  <ul className="mt-2.5 space-y-1.5 text-xs text-amber-950">
                    {pendingConflicts.map(c => (
                      <li key={c.versionId} className="rounded-lg bg-white/80 px-3 py-2 ring-1 ring-amber-200">
                        {c.description}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {validationError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {validationError}
            </div>
          )}

          {/* Rodapé */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
            {pendingConflicts && pendingConflicts.length > 0 ? (
              <>
                <Button variant="secondary" onClick={onClose} disabled={submitting}>
                  Cancelar operação
                </Button>
                <Button variant="ghost" onClick={resetConflictGate} disabled={submitting}>
                  Ajustar datas
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  icon={CheckCircle2}
                  onClick={() => void executeImport()}
                  disabled={submitting}
                >
                  {submitting ? 'Salvando...' : 'Confirmar e aplicar ajuste'}
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={onClose} disabled={submitting}>
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" icon={Upload} disabled={submitting || parsing || !parsedFile}>
                  {submitting ? 'Importando...' : 'Importar versão'}
                </Button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
