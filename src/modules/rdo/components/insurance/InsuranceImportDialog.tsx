import React, { useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import { read, utils } from 'xlsx';
import { InsuranceContract } from '../../types';
import { formatMoney, generateUUID } from '../../utils';
import { IMPORT_COLUMNS, InsuranceImportResult, parseInsuranceSheet, policyPremiumTotal } from '../../utils/insurance';
import { Badge, Button } from '../ui';

interface Props {
  current: InsuranceContract[];
  onClose: () => void;
  /** Grava a importação; lança erro com a mensagem se falhar. */
  onImport: (imported: InsuranceContract[]) => Promise<void>;
}

/** Importa a planilha de seguros com prévia: nada é gravado antes de confirmar. */
export const InsuranceImportDialog: React.FC<Props> = ({ current, onClose, onImport }) => {
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<InsuranceImportResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existing = new Set(current.map(c => c.contract.toLowerCase()));

  const readFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError(null);
    try {
      // Datas chegam como número serial do Excel (sem fuso), convertidas em parseInsuranceSheet.
      const wb = read(await file.arrayBuffer());
      const rows = utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      setResult(parseInsuranceSheet(rows, generateUUID));
    } catch {
      setResult(null);
      setError('Não foi possível ler o arquivo. Use a planilha .xlsx no modelo de seguros.');
    }
  };

  const confirmar = async () => {
    if (!result?.contracts.length) return;
    setSaving(true);
    setError(null);
    try {
      await onImport(result.contracts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível importar.');
    } finally {
      setSaving(false);
    }
  };

  const policies = result?.contracts.reduce((n, c) => n + c.policies.length, 0) ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Importar seguros">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Importar planilha de seguros</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-xs text-slate-500">
            Uma linha por apólice, com as colunas {Object.values(IMPORT_COLUMNS).join(', ')} e, se houver,
            "Endosso 1 - fim", "Endosso 1 - prêmio", "Endosso 2 - fim"... Contrato que já existe na carteira é substituído pelo da planilha.
          </p>

          <label className="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed border-slate-300 px-4 py-4 text-sm text-slate-600 hover:border-[#0b1d4f] hover:bg-slate-50">
            <FileSpreadsheet className="h-5 w-5 text-slate-400" strokeWidth={1.75} />
            {fileName || 'Clique para escolher a planilha (.xlsx)'}
            <input type="file" accept=".xlsx,.xls" onChange={readFile} className="sr-only" />
          </label>

          {result && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="info">{result.contracts.length} contrato(s)</Badge>
                <Badge tone="info">{policies} apólice(s)</Badge>
                {result.errors.length > 0 && <Badge tone="danger">{result.errors.length} linha(s) com problema</Badge>}
              </div>

              {result.errors.length > 0 && (
                <ul className="list-disc space-y-0.5 rounded-lg bg-rose-50 py-2 pl-8 pr-3 text-xs text-rose-700">
                  {result.errors.slice(0, 20).map(e => <li key={e}>{e}</li>)}
                </ul>
              )}

              {result.contracts.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Contrato</th>
                        <th className="px-3 py-2 font-medium">Cliente</th>
                        <th className="px-3 py-2 text-right font-medium">Apólices</th>
                        <th className="px-3 py-2 text-right font-medium">Endossos</th>
                        <th className="px-3 py-2 text-right font-medium">Prêmios</th>
                        <th className="px-3 py-2 font-medium" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.contracts.map(c => (
                        <tr key={c.id}>
                          <td className="px-3 py-2 font-medium text-slate-900">{c.contract}</td>
                          <td className="px-3 py-2 text-slate-600">{c.client}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{c.policies.length}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{c.policies.reduce((n, p) => n + p.endorsements.length, 0)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatMoney(c.policies.reduce((s, p) => s + policyPremiumTotal(p), 0))}</td>
                          <td className="px-3 py-2">
                            {existing.has(c.contract.toLowerCase()) ? <Badge tone="warning">substitui</Badge> : <Badge tone="success">novo</Badge>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
          {error && <p className="mr-auto text-xs text-rose-600">{error}</p>}
          <Button onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button variant="primary" onClick={confirmar} disabled={saving || !result?.contracts.length}>
            {saving ? 'Importando…' : `Importar ${result?.contracts.length ?? 0} contrato(s)`}
          </Button>
        </div>
      </div>
    </div>
  );
};
