import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Download, Loader2, Search, X } from 'lucide-react';
import { utils as xlsxUtils, writeFile as xlsxWriteFile } from 'xlsx';
import { fmtBrl } from '../lib/gerencialEngine';
import { fetchFinLancamentos, FinLancamento } from '../services/finConsultaService';

export interface ContaDetalhe {
  conta: string;
  grupo: string;
  desc: string;
  /** Real da conta na DRE (coluna Total), para conferir com a soma dos lançamentos. */
  realDre: number | null;
}

interface LancamentosModalProps {
  alvo: ContaDetalhe;
  anos: number[];
  meses: number[];
  ccs: string[];
  semCc: boolean;
  /** cc_totvs → rótulo da obra (CC DR). */
  obraDoCc: Map<string, string>;
  onClose: () => void;
}

type Col = 'data' | 'obra' | 'tipo' | 'doc' | 'pessoa' | 'hist' | 'pedido' | 'valor';
const COLS: { key: Col; label: string; idx: number; right?: boolean }[] = [
  { key: 'data', label: 'Data', idx: 0 },
  { key: 'obra', label: 'Obra/CC', idx: 1 },
  { key: 'tipo', label: 'Tipo', idx: 3 },
  { key: 'doc', label: 'Documento', idx: 4 },
  { key: 'pessoa', label: 'Fornecedor/Cliente', idx: 5 },
  { key: 'hist', label: 'Histórico', idx: 6 },
  { key: 'pedido', label: 'Pedido', idx: 7 },
  { key: 'valor', label: 'Valor', idx: 8, right: true },
];

const dataBr = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return d ? `${d}/${m}/${y}` : iso;
};

/** Lançamentos (notas, razão e valores gerenciais) de uma conta do demonstrativo, com os filtros da tela. */
export const LancamentosModal: React.FC<LancamentosModalProps> = ({ alvo, anos, meses, ccs, semCc, obraDoCc, onClose }) => {
  const [linhas, setLinhas] = useState<FinLancamento[] | null>(null);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [sort, setSort] = useState<{ key: Col; dir: 'asc' | 'desc' }>({ key: 'data', dir: 'asc' });

  useEffect(() => {
    let vivo = true;
    setLinhas(null);
    setErro('');
    fetchFinLancamentos({ anos, meses, ccs, semCc, contas: [alvo.conta] })
      .then(l => { if (vivo) setLinhas(l); })
      .catch(e => { if (vivo) setErro(e instanceof Error ? e.message : String(e)); });
    return () => { vivo = false; };
  }, [alvo.conta, anos, meses, ccs, semCc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const obra = (cc: string) => obraDoCc.get(cc) ?? (cc || '(sem CC)');

  const visiveis = useMemo(() => {
    if (!linhas) return [];
    const q = busca.trim().toLowerCase();
    const filtradas = q
      ? linhas.filter(l => `${l[3]} ${l[4]} ${l[5]} ${l[6]} ${l[7]} ${obra(l[1])} ${dataBr(l[0])}`.toLowerCase().includes(q))
      : linhas;
    const col = COLS.find(c => c.key === sort.key)!;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtradas].sort((a, b) => {
      const va = col.key === 'obra' ? obra(a[1]) : a[col.idx];
      const vb = col.key === 'obra' ? obra(b[1]) : b[col.idx];
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linhas, busca, sort, obraDoCc]);

  const total = visiveis.reduce((s, l) => s + l[8], 0);
  const totalGeral = linhas?.reduce((s, l) => s + l[8], 0) ?? 0;
  const confere = linhas && alvo.realDre !== null ? Math.abs(totalGeral - alvo.realDre) < 1 : null;

  const clickSort = (key: Col) =>
    setSort(prev => (prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'valor' ? 'desc' : 'asc' }));

  const exportar = () => {
    const aoa: (string | number)[][] = [COLS.map(c => c.label)];
    for (const l of visiveis) aoa.push([dataBr(l[0]), obra(l[1]), l[3], l[4], l[5], l[6], l[7], l[8]]);
    aoa.push(['Total', '', '', '', '', '', '', total]);
    const ws = xlsxUtils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 11 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 36 }, { wch: 60 }, { wch: 12 }, { wch: 14 }];
    ws['!autofilter'] = { ref: xlsxUtils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 2, c: COLS.length - 1 } }) };
    const wb = xlsxUtils.book_new();
    xlsxUtils.book_append_sheet(wb, ws, 'Lançamentos');
    xlsxWriteFile(wb, `Lancamentos_${alvo.conta}.xlsx`);
  };

  // Portal no body: nenhum ancestral com transform/overflow recorta a janela.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Lançamentos da conta ${alvo.conta}`}
        className="flex max-h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-400">
              {[alvo.grupo, alvo.desc].filter(Boolean).join(' → ')}
            </p>
            <h3 className="font-mono text-base font-bold text-slate-900">{alvo.conta}</h3>
            <p className="text-xs text-slate-500">
              Lançamentos do Real (razão e valores gerenciais) com os filtros da tela
              {anos.length === 1 ? ` · ${anos[0]}` : ''}
              {meses.length > 0 ? ` · ${meses.length} mês(es)` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={busca}
                onChange={e => setBusca(e.target.value)}
                placeholder="Buscar fornecedor, documento..."
                className="h-8 w-60 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={exportar}
              disabled={!visiveis.length}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="min-h-[200px] flex-1 overflow-auto">
          {erro ? (
            <p className="px-5 py-10 text-center text-sm text-rose-700">Não foi possível buscar os lançamentos: {erro}</p>
          ) : !linhas ? (
            <p className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Buscando os lançamentos…
            </p>
          ) : linhas.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">Nenhum lançamento encontrado para esta conta com os filtros da tela.</p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {COLS.map(c => (
                    <th key={c.key} className={`whitespace-nowrap px-3 py-2 ${c.right ? 'text-right' : ''}`}>
                      <button
                        type="button"
                        onClick={() => clickSort(c.key)}
                        className={`inline-flex items-center gap-0.5 uppercase hover:text-slate-800 ${sort.key === c.key ? 'text-[#0b1d4f]' : ''}`}
                      >
                        {c.label}
                        {sort.key === c.key && (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {visiveis.map((l, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{dataBr(l[0])}</td>
                    <td className="whitespace-nowrap px-3 py-1.5" title={l[1]}>{obra(l[1])}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-slate-500">{l[3]}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{l[4]}</td>
                    <td className="max-w-[16rem] truncate px-3 py-1.5 font-medium text-slate-800" title={l[5]}>{l[5]}</td>
                    <td className="max-w-[24rem] truncate px-3 py-1.5 text-slate-500" title={l[6]}>{l[6]}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-slate-500">{l[7]}</td>
                    <td className={`whitespace-nowrap px-3 py-1.5 text-right font-medium tabular-nums ${l[8] < 0 ? 'text-slate-800' : 'text-emerald-700'}`}>
                      {fmtBrl(l[8])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {linhas && linhas.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600">
            <span>
              {visiveis.length.toLocaleString('pt-BR')} lançamento(s)
              {visiveis.length !== linhas.length && ` de ${linhas.length.toLocaleString('pt-BR')}`} · total{' '}
              <strong className="tabular-nums text-slate-900">{fmtBrl(total)}</strong>
            </span>
            {confere !== null && (
              <span className={confere ? 'text-emerald-700' : 'text-amber-700'}>
                {confere
                  ? 'Confere com o Real do demonstrativo.'
                  : `Real no demonstrativo: ${fmtBrl(alvo.realDre)} (diferença ${fmtBrl(totalGeral - (alvo.realDre ?? 0))}).`}
              </span>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
