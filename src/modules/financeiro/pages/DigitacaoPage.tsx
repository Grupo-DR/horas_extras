import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { read, utils } from 'xlsx';
import { AlertTriangle, CalendarRange, FileSpreadsheet, Loader2, RefreshCw, Ruler, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { LeituraTabelasMedicoes, lerTabelasMedicoes } from '../lib/digitacao';
import { catalogoCcs } from '../lib/digitacaoView';
import { FinConsultaPayload } from '../lib/gerencialEngine';
import { DigitacaoDados, fetchDigitacao, importarHistorico } from '../services/finDigitacaoService';
import { MedicoesGrid } from '../components/digitacao/MedicoesGrid';
import { PrevisaoSemanalGrid } from '../components/digitacao/PrevisaoSemanalGrid';

type SubAba = 'MEDICOES' | 'PREVISAO';
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

interface Props {
  payload: FinConsultaPayload;
  podeImportar: boolean;
  /** Medições mudaram: a base do Financeiro (Real do modo Medição) precisa ser relida. */
  onBaseAlterada: () => void;
}

const resumoMeses = (linhas: { ano: number; mes: number }[]) => {
  if (linhas.length === 0) return '—';
  const am = linhas.map(l => l.ano * 100 + l.mes).sort((a, b) => a - b);
  const f = (v: number) => `${String(v % 100).padStart(2, '0')}/${Math.floor(v / 100)}`;
  return `${f(am[0])} a ${f(am[am.length - 1])} · ${new Set(am).size} mês(es)`;
};

export const DigitacaoPage: React.FC<Props> = ({ payload, podeImportar, onBaseAlterada }) => {
  const hoje = new Date();
  const [aba, setAba] = useState<SubAba>('MEDICOES');
  const [ano, setAno] = useState(hoje.getFullYear());
  const [mes, setMes] = useState(hoje.getMonth() + 1);
  const [dados, setDados] = useState<DigitacaoDados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const pendencias = useRef({ MEDICOES: false, PREVISAO: false });
  const [previa, setPrevia] = useState<{ arquivo: string; leitura: LeituraTabelasMedicoes } | null>(null);
  const [importando, setImportando] = useState(false);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const ccs = useMemo(() => catalogoCcs(payload), [payload]);
  const anos = useMemo(() => {
    const s = new Set([...payload.meta.anosDisponiveis, hoje.getFullYear(), hoje.getFullYear() + 1]);
    return [...s].sort((a, b) => b - a);
  }, [payload.meta.anosDisponiveis]); // eslint-disable-line react-hooks/exhaustive-deps

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await fetchDigitacao(ano, mes));
    } catch (err) {
      console.error('[DigitacaoPage] finDigitacaoListar', err);
      setErro(err instanceof Error ? err.message : 'Não foi possível carregar as medições e previsões.');
    } finally {
      setCarregando(false);
    }
  }, [ano, mes]);

  useEffect(() => { void carregar(); }, [carregar]);

  const temPendencia = () => pendencias.current.MEDICOES || pendencias.current.PREVISAO;
  const confirmarSaida = () => !temPendencia() || window.confirm('Há valores alterados e não salvos. Descartar?');
  const setPendMedicoes = useCallback((p: boolean) => { pendencias.current.MEDICOES = p; }, []);
  const setPendPrevisao = useCallback((p: boolean) => { pendencias.current.PREVISAO = p; }, []);

  useEffect(() => {
    const aviso = (e: BeforeUnloadEvent) => {
      if (temPendencia()) e.preventDefault();
    };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, []);

  const lerArquivo = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    try {
      const wb = read(await arquivo.arrayBuffer(), { type: 'array', dense: true });
      const abas = Object.fromEntries(
        wb.SheetNames.filter(n => /tbl_(medcao|semanal)/i.test(n)).map(n => [
          n,
          utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, defval: null, blankrows: true }),
        ])
      );
      const ccTotvs = new Map(ccs.filter(c => c.ccTotvs).map(c => [c.ccDr, c.ccTotvs!]));
      const leitura = lerTabelasMedicoes(abas, ccTotvs);
      if (leitura.medicoes.length + leitura.previsoes.length === 0) {
        toast.error(leitura.avisos[0] ?? 'Nenhuma medição ou previsão encontrada no arquivo.');
        return;
      }
      setPrevia({ arquivo: arquivo.name, leitura });
    } catch (err) {
      console.error('[DigitacaoPage] leitura do arquivo', err);
      toast.error('Não foi possível ler o arquivo. Use a planilha "Tabelas Medições.xlsm".');
    }
  };

  const confirmarImportacao = async () => {
    if (!previa) return;
    setImportando(true);
    try {
      const r = await importarHistorico(previa.leitura.medicoes, previa.leitura.previsoes);
      toast.success(`Histórico carregado: ${r.medicoes} medição(ões) em ${r.mesesMedicoes} mês(es) e ${r.previsoes} valor(es) de previsão em ${r.mesesPrevisoes} mês(es).`);
      setPrevia(null);
      await carregar();
      onBaseAlterada();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível carregar o histórico.');
    } finally {
      setImportando(false);
    }
  };

  const totalMedicoes = previa ? previa.leitura.medicoes.reduce((s, m) => s + m.valor, 0) : 0;

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {([
              ['MEDICOES', 'Medições', Ruler],
              ['PREVISAO', 'Previsão semanal', CalendarRange],
            ] as const).map(([id, rotulo, Icone]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === aba) return;
                  if (pendencias.current[aba] && !window.confirm('Há valores alterados e não salvos nesta aba. Descartar?')) return;
                  pendencias.current[aba] = false;
                  setAba(id);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  aba === id ? 'bg-white text-[#0b1d4f] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icone className="h-3.5 w-3.5" /> {rotulo}
              </button>
            ))}
          </div>
          <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            Ano
            <select
              value={ano}
              onChange={e => { if (confirmarSaida()) setAno(Number(e.target.value)); }}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800"
            >
              {anos.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            Mês
            <select
              value={mes}
              onChange={e => { if (confirmarSaida()) setMes(Number(e.target.value)); }}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800"
            >
              {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { if (confirmarSaida()) void carregar(); }}
            disabled={carregando}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${carregando ? 'animate-spin' : ''}`} /> Recarregar
          </button>
          {podeImportar && (
            <>
              <input
                ref={arquivoRef}
                type="file"
                accept=".xlsm,.xlsx"
                className="sr-only"
                onChange={e => { void lerArquivo(e.target.files?.[0]); e.target.value = ''; }}
              />
              <button
                type="button"
                onClick={() => arquivoRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                title="Carrega Tbl_Medcao e Tbl_Semanal da planilha Tabelas Medições.xlsm (substitui os meses do arquivo)"
              >
                <Upload className="h-3.5 w-3.5" /> Carregar histórico da planilha
              </button>
            </>
          )}
        </div>
      </section>

      {carregando && !dados ? (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5">
          <Loader2 className="h-5 w-5 animate-spin text-[#0b1d4f]" />
          <p className="text-sm font-semibold text-slate-800">Carregando medições e previsões...</p>
        </div>
      ) : erro ? (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-white p-5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="text-sm font-semibold text-slate-900">Não foi possível carregar a digitação</p>
            <p className="mt-1 text-xs text-slate-600">{erro}</p>
          </div>
        </div>
      ) : dados ? (
        <div className={carregando ? 'pointer-events-none opacity-60' : ''}>
          {aba === 'MEDICOES' ? (
            <MedicoesGrid
              ano={dados.ano}
              mesFoco={dados.mes}
              ccs={ccs}
              gravadas={dados.medicoes}
              onSalvo={() => { void carregar(); onBaseAlterada(); }}
              onAlteracoesChange={setPendMedicoes}
            />
          ) : (
            <PrevisaoSemanalGrid
              ano={dados.ano}
              mes={dados.mes}
              payload={payload}
              ccs={ccs}
              gravadas={dados.previsoes}
              razao={dados.razao}
              onSalvo={() => void carregar()}
              onAlteracoesChange={setPendPrevisao}
            />
          )}
        </div>
      ) : null}

      {previa && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Carregar histórico</h3>
                  <p className="text-xs text-slate-500">{previa.arquivo}</p>
                </div>
              </div>
              <button type="button" onClick={() => setPrevia(null)} disabled={importando} className="rounded-md p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4 text-xs text-slate-700">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="font-semibold text-slate-900">Medições (Tbl_Medcao)</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-[#0b1d4f]">{previa.leitura.medicoes.length}</p>
                  <p className="text-slate-500">{resumoMeses(previa.leitura.medicoes)}</p>
                  <p className="text-slate-500">Total R$ {totalMedicoes.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="font-semibold text-slate-900">Previsões (Tbl_Semanal)</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-[#0b1d4f]">{previa.leitura.previsoes.length}</p>
                  <p className="text-slate-500">{resumoMeses(previa.leitura.previsoes)}</p>
                  <p className="text-slate-500">Sem impostos (calculados pelo portal)</p>
                </div>
              </div>
              <p className="rounded-lg bg-amber-50 p-2.5 text-amber-800">
                Os meses presentes no arquivo serão <strong>substituídos</strong> nas duas tabelas, inclusive o que já tiver sido digitado no portal nesses meses.
              </p>
              {previa.leitura.avisos.length > 0 && (
                <ul className="max-h-28 list-disc space-y-0.5 overflow-y-auto pl-4 text-slate-500">
                  {previa.leitura.avisos.slice(0, 20).map((a, i) => <li key={i}>{a}</li>)}
                </ul>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button type="button" onClick={() => setPrevia(null)} disabled={importando} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmarImportacao()}
                disabled={importando}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b1d4f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#132c70] disabled:opacity-50"
              >
                {importando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Carregar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
