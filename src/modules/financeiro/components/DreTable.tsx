import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, ReceiptText, Search } from 'lucide-react';
import { utils as xlsxUtils, writeFile as xlsxWriteFile } from 'xlsx';
import { toast } from 'sonner';
import {
  analiseVertical,
  ComparativoGerencial,
  DashboardGerencialSnapshot,
  DreCell,
  DreGerencialResult,
  DreGroupRow,
  FinConsultaPayload,
  fmtBrl,
  fmtDeltaPct,
  fmtPct,
  StatusTone,
} from '../lib/gerencialEngine';
import { fetchFinLancamentos, FinLancamento } from '../services/finConsultaService';
import { ContaDetalhe, LancamentosModal } from './LancamentosModal';

export const TONE_PILL: Record<StatusTone, string> = {
  blue: 'bg-blue-100/80 text-blue-800',
  green: 'bg-emerald-100/80 text-emerald-800',
  yellow: 'bg-amber-100/80 text-amber-800',
  red: 'bg-rose-100/80 text-rose-800',
  gray: 'bg-slate-100 text-slate-500',
};

// ─── Células da DRE ──────────────────────────────────────────────────────────

const PILL = 'inline-flex min-w-[46px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold';
const vazio = <span className="text-slate-300">–</span>;

const DreCellsFragment: React.FC<{
  cells: DreCell[];
  /** Linha de faturamento das mesmas colunas (base da análise vertical). */
  base: DreCell[];
  detalhado?: boolean;
  soReal?: boolean;
  isTotalRow?: boolean;
}> = ({ cells, base, detalhado, soReal, isTotalRow }) => (
  <>
    {cells.map((cell, idx) => {
      const isLast = idx === cells.length - 1;
      const colBg = isLast ? (isTotalRow ? 'bg-[#0b1d4f]/10' : 'bg-slate-50/70') : '';
      const td = 'whitespace-nowrap px-2.5 py-2 text-right text-xs tabular-nums';
      const realCls = isTotalRow ? 'font-bold text-slate-900' : 'font-medium text-slate-800';
      if (soReal) {
        return (
          <td key={idx} className={`border-l border-slate-200/70 ${td} ${realCls} ${colBg}`}>
            {fmtBrl(cell.real)}
          </td>
        );
      }
      const ratio = (
        <td className={`whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums ${colBg}`}>
          {cell.result !== null ? <span className={`${PILL} ${TONE_PILL[cell.tone]}`}>{fmtPct(cell.result, 0)}</span> : vazio}
        </td>
      );
      if (!detalhado) {
        return (
          <React.Fragment key={idx}>
            <td className={`border-l border-slate-200/70 ${td} text-slate-600 ${colBg}`}>{fmtBrl(cell.comp)}</td>
            <td className={`${td} ${realCls} ${colBg}`}>{fmtBrl(cell.real)}</td>
            {ratio}
          </React.Fragment>
        );
      }
      const av = analiseVertical(cell, base[idx]);
      return (
        <React.Fragment key={idx}>
          <td className={`border-l border-slate-200/70 ${td} text-slate-600 ${colBg}`}>{fmtBrl(cell.comp)}</td>
          <td className={`${td} ${realCls} ${colBg}`}>{fmtBrl(cell.real)}</td>
          <td className={`${td} font-medium ${av.difRsTone === 'red' ? 'text-rose-700' : av.difRsTone === 'green' ? 'text-emerald-700' : 'text-slate-400'} ${colBg}`}>
            {fmtBrl(av.difRs)}
          </td>
          <td className={`border-l border-slate-100 ${td} text-slate-500 ${colBg}`}>{fmtPct(av.compPct)}</td>
          <td className={`${td} text-slate-700 ${colBg}`}>{fmtPct(av.realPct)}</td>
          <td className={`whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums ${colBg}`}>
            {av.aderente === null ? vazio : (
              <span
                className={`${PILL} ${TONE_PILL[av.aderente ? 'green' : 'red']}`}
                title={`${av.aderente ? 'Aderente' : 'Não aderente'}: ${fmtPct(av.realPct)} do faturamento no real contra ${fmtPct(av.compPct)} previsto`}
              >
                {fmtDeltaPct(av.difPct)}
              </span>
            )}
          </td>
        </React.Fragment>
      );
    })}
  </>
);

interface DreTableProps {
  titulo: string;
  subtitulo?: React.ReactNode;
  snapshot: DashboardGerencialSnapshot;
  /** Demonstrativo a renderizar (padrão: `snapshot.dre`). Ex.: `snapshot.dreMensal` para visão mês a mês. */
  dre?: DreGerencialResult;
  payload: FinConsultaPayload;
  tipo: ComparativoGerencial;
  anos: number[];
  meses: number[];
  /** Prefixo do arquivo exportado. */
  arquivo: string;
  /** Índices de dre.columns a mostrar (padrão: todas). O último mostrado é tratado como Total. */
  colunas?: number[];
  /**
   * Mostra a análise vertical: % de cada linha sobre o faturamento, diferença em R$ e aderência
   * (diferença entre a participação real e a prevista), com filtro "só não aderentes".
   */
  detalhado?: boolean;
  /** Exibe alternador "Completo | Só Real" para facilitar leitura quando há muitas colunas (ex.: 12 meses). */
  permitirModoCompacto?: boolean;
}

/**
 * Demonstrativo Grupo → Descrição → Conta com busca, expandir/recolher e exportação para Excel
 * com os lançamentos do Real. Usado na Visão Gerencial e na tela de Centros de Custo.
 */
export const DreTable: React.FC<DreTableProps> = ({
  titulo,
  subtitulo,
  snapshot,
  dre,
  payload,
  tipo,
  anos,
  meses,
  arquivo,
  colunas,
  detalhado = false,
  permitirModoCompacto = false,
}) => {
  const dreData = dre ?? snapshot.dre;
  const [dreSearch, setDreSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [expandedDescs, setExpandedDescs] = useState<Set<string>>(new Set());
  const [soReal, setSoReal] = useState(false);

  const modoSoReal = permitirModoCompacto && !detalhado && soReal;

  const visiveis = useMemo(
    () => colunas ?? dreData.columns.map((_, i) => i),
    [colunas, dreData.columns]
  );
  const colunasVisiveis = visiveis.map(i => dreData.columns[i]);
  const so = (cells: DreCell[]) => visiveis.map(i => cells[i]);
  const baseVisivel = so(dreData.kpiCells);
  const largura = modoSoReal ? 1 : detalhado ? 6 : 3;
  const posReal = modoSoReal ? 0 : 1;

  // Aderência pela última coluna mostrada (Total): linha não aderente = participação real pior que a prevista.
  const ultima = visiveis[visiveis.length - 1];
  const naoAderente = (cells: DreCell[]) =>
    analiseVertical(cells[ultima], dreData.kpiCells[ultima]).aderente === false;
  const [soNaoAderentes, setSoNaoAderentes] = useState(false);
  const [contaAberta, setContaAberta] = useState<ContaDetalhe | null>(null);
  const obraDoCc = useMemo(() => new Map(payload.cc.map(([cct, ccdr]) => [cct, ccdr || cct])), [payload.cc]);

  const contagemAderencia = useMemo(() => {
    let sim = 0;
    let nao = 0;
    for (const g of dreData.groups) {
      for (const d of g.descs) {
        const a = analiseVertical(d.cells[ultima], dreData.kpiCells[ultima]).aderente;
        if (a === true) sim++;
        else if (a === false) nao++;
      }
    }
    return { sim, nao };
  }, [dreData, ultima]);

  // Filtro de busca na DRE
  const filteredDreGroups = useMemo<DreGroupRow[]>(() => {
    const q = dreSearch.trim().toLowerCase();
    let grupos = dreData.groups;
    if (detalhado && soNaoAderentes) {
      grupos = grupos
        .map(g => {
          const descs = g.descs
            .map(d => {
              const contas = d.contas.filter(c => naoAderente(c.cells));
              return naoAderente(d.cells) || contas.length > 0 ? { ...d, contas } : null;
            })
            .filter((d): d is NonNullable<typeof d> => d !== null);
          return naoAderente(g.cells) || descs.length > 0 ? { ...g, descs } : null;
        })
        .filter((g): g is DreGroupRow => g !== null);
    }
    if (!q) return grupos;
    return grupos
      .map(g => {
        if (g.grupo.toLowerCase().includes(q)) return g;
        const descs = g.descs
          .map(d => {
            if (d.desc.toLowerCase().includes(q)) return d;
            const contas = d.contas.filter(c => c.conta.toLowerCase().includes(q));
            return contas.length > 0 ? { ...d, contas } : null;
          })
          .filter((d): d is NonNullable<typeof d> => d !== null);
        return descs.length > 0 ? { ...g, descs } : null;
      })
      .filter((g): g is DreGroupRow => g !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dreData, dreSearch, detalhado, soNaoAderentes, ultima]);

  const isSearchingDre = dreSearch.trim().length > 0 || (detalhado && soNaoAderentes);

  const toggleGroup = (grupo: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(grupo)) next.delete(grupo);
      else next.add(grupo);
      return next;
    });
  };

  const toggleDesc = (key: string) => {
    setExpandedDescs(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAllDre = () => {
    const gSet = new Set<string>();
    const dSet = new Set<string>();
    for (const g of dreData.groups) {
      gSet.add(g.grupo);
      for (const d of g.descs) dSet.add(`${g.grupo}||${d.desc}`);
    }
    setExpandedGroups(gSet);
    setExpandedDescs(dSet);
  };

  const collapseAllDre = () => {
    setExpandedGroups(new Set());
    setExpandedDescs(new Set());
  };

  // Exportação da DRE para Excel (.xlsx)
  const [exportando, setExportando] = useState(false);

  /**
   * Excel em níveis (botões +/− do Excel): Grupo → Descrição → Conta → Lançamentos.
   * Os lançamentos (razão + valores gerenciais, só do Real) vêm do servidor com os filtros da tela;
   * o valor de cada um cai na coluna Real da regional dele e no Total. Budget/Forecast não têm notas.
   */
  const exportDreExcel = async () => {
    if (exportando) return;
    setExportando(true);
    const aviso = toast.loading('Buscando os lançamentos para o Excel…');
    try {
      const { kpiLabel, kpiCells, kpiContas, groups, totalCells, meses: mesesCols } = dreData;
      const columns = visiveis.map(i => dreData.columns[i]);
      const { ccs, semCc, colunaPorCc } = snapshot.exportacao;
      const lancamentos = await fetchFinLancamentos({ anos, meses, ccs, semCc });

      const porConta = new Map<string, FinLancamento[]>();
      lancamentos.forEach(l => {
        const lista = porConta.get(l[2]);
        if (lista) lista.push(l);
        else porConta.set(l[2], [l]);
      });

      const DETALHE = ['Data', 'Obra/CC', 'Tipo', 'Documento', 'Fornecedor/Cliente', 'Histórico', 'Pedido'];
      const header1: string[] = ['Nível', 'Grupo', 'Descrição', 'Conta', ...DETALHE];
      const header2: string[] = header1.map(() => '');
      for (const col of columns) {
        if (modoSoReal) {
          header1.push(col);
          header2.push('Real');
        } else if (detalhado) {
          header1.push(col, '', '', '', '', '');
          header2.push(tipo, 'Real', `Dif. R$ (Real − ${tipo})`, `% Fat. ${tipo}`, '% Fat. Real', '% Fat. Desvio');
        } else {
          header1.push(col, '', '');
          header2.push(tipo, 'Real', '% Resultado');
        }
      }
      const vazioDetalhe = DETALHE.map(() => '');
      const totalIdx = columns.length - 1;

      const pct = (v: number | null) => (v !== null ? Number((v * 100).toFixed(2)) : '');
      const rowValues = (cells: DreCell[]): (number | string)[] => {
        const out: (number | string)[] = [];
        visiveis.forEach((i, pos) => {
          const c = cells[i];
          if (modoSoReal) {
            out.push(c.real ?? '');
          } else if (detalhado) {
            const av = analiseVertical(c, baseVisivel[pos]);
            out.push(c.comp ?? '', c.real ?? '', av.difRs ?? '', pct(av.compPct), pct(av.realPct), pct(av.difPct));
          } else {
            out.push(c.comp ?? '', c.real ?? '', pct(c.result));
          }
        });
        return out;
      };

      const aoa: (string | number)[][] = [header1, header2];
      const niveis: (number | null)[] = [null, null];
      const push = (row: (string | number)[], nivel: number) => {
        aoa.push(row);
        niveis.push(nivel);
      };

      const pushLancamentos = (grupo: string, desc: string, conta: string, nivel: number) => {
        for (const l of porConta.get(conta) ?? []) {
          const [data, cc, , tipoLanc, doc, pessoa, historico, pedido, valor] = l;
          const valores: (number | string)[] = columns.flatMap(() => Array<string>(largura).fill(''));
          const col = mesesCols
            ? (() => {
                const mesLanc = Number(data.slice(5, 7));
                const idxMes = mesesCols.indexOf(mesLanc);
                return idxMes >= 0 ? idxMes : null;
              })()
            : (colunaPorCc[cc] ?? null);
          const pos = col === null ? -1 : visiveis.indexOf(col);
          if (pos >= 0 && pos !== totalIdx) valores[pos * largura + posReal] = valor;
          valores[totalIdx * largura + posReal] = valor;
          const [y, m, d] = data.split('-');
          push(
            ['Lançamento', grupo, desc, conta, d ? `${d}/${m}/${y}` : data, obraDoCc.get(cc) ?? (cc || '(sem CC)'), tipoLanc, doc, pessoa, historico, pedido, ...valores],
            nivel
          );
        }
      };

      push(['Indicador', kpiLabel, '', '', ...vazioDetalhe, ...rowValues(kpiCells)], 0);
      for (const k of kpiContas) {
        push(['Conta', kpiLabel, '', k.conta, ...vazioDetalhe, ...rowValues(k.cells)], 1);
        pushLancamentos(kpiLabel, '', k.conta, 2);
      }

      for (const g of groups) {
        push(['Grupo', g.grupo, '', '', ...vazioDetalhe, ...rowValues(g.cells)], 0);
        for (const d of g.descs) {
          push(['Descrição', g.grupo, d.desc, '', ...vazioDetalhe, ...rowValues(d.cells)], 1);
          for (const k of d.contas) {
            push(['Conta', g.grupo, d.desc, k.conta, ...vazioDetalhe, ...rowValues(k.cells)], 2);
            pushLancamentos(g.grupo, d.desc, k.conta, 3);
          }
        }
      }
      push(['Total', 'Total Gerencial', '', '', ...vazioDetalhe, ...rowValues(totalCells)], 0);

      const ws = xlsxUtils.aoa_to_sheet(aoa);
      // Níveis do Excel com o resumo ACIMA do detalhe; lançamentos começam recolhidos.
      ws['!outline'] = { above: true };
      ws['!rows'] = aoa.map((row, i) => {
        const nivel = niveis[i];
        if (!nivel) return {};
        return row[0] === 'Lançamento' ? { level: nivel, hidden: true } : { level: nivel };
      });
      ws['!cols'] = [
        { wch: 11 }, { wch: 34 }, { wch: 30 }, { wch: 18 },
        { wch: 11 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 36 }, { wch: 48 }, { wch: 12 },
      ];
      ws['!autofilter'] = { ref: xlsxUtils.encode_range({ s: { r: 1, c: 0 }, e: { r: aoa.length - 1, c: header1.length - 1 } }) };

      const wb = xlsxUtils.book_new();
      xlsxUtils.book_append_sheet(wb, ws, 'Demonstrativos Gerenciais');
      const anoTag = anos.length === 1 ? String(anos[0]) : 'Todos';
      xlsxWriteFile(wb, `${arquivo}_${anoTag}_${tipo}.xlsx`);
      toast.success(`Excel gerado com ${lancamentos.length.toLocaleString('pt-BR')} lançamentos.`, { id: aviso });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Não foi possível exportar: ${msg}`, { id: aviso });
    } finally {
      setExportando(false);
    }
  };

  return (
            <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {titulo}
            </h2>
            <p className="text-xs text-slate-500">
              {subtitulo ?? (
                <>
                  Comparativo <strong>{tipo}</strong> × Real · clique nas linhas para expandir Grupo → Descrição → Conta e
                  na conta para ver os lançamentos
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {permitirModoCompacto && !detalhado && (
              <div className="inline-flex h-8 items-center rounded-lg bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setSoReal(false)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    !soReal ? 'bg-white text-[#0b1d4f] shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tipo} × Real
                </button>
                <button
                  type="button"
                  onClick={() => setSoReal(true)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    soReal ? 'bg-white text-[#0b1d4f] shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Só Real
                </button>
              </div>
            )}
            {detalhado && (
              <>
                <span className="text-[11px] text-slate-500" title="Contagem por Descrição, na coluna Total">
                  <strong className="text-emerald-700">{contagemAderencia.sim}</strong> aderentes ·{' '}
                  <strong className="text-rose-700">{contagemAderencia.nao}</strong> não aderentes
                </span>
                <button
                  type="button"
                  onClick={() => setSoNaoAderentes(v => !v)}
                  aria-pressed={soNaoAderentes}
                  className={`h-8 rounded-lg border px-2.5 text-xs font-medium transition ${
                    soNaoAderentes
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  Só não aderentes
                </button>
              </>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={dreSearch}
                onChange={e => setDreSearch(e.target.value)}
                placeholder="Buscar grupo ou conta..."
                className="h-8 w-52 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={expandAllDre}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              Expandir tudo
            </button>
            <button
              type="button"
              onClick={collapseAllDre}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              Recolher
            </button>
            <button
              type="button"
              onClick={() => void exportDreExcel()}
              disabled={exportando}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0b1d4f] px-3 text-xs font-semibold text-white transition hover:bg-[#132c70] disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              {exportando ? 'Exportando…' : 'Exportar Excel'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <th
                  rowSpan={2}
                  className="sticky left-0 z-10 min-w-[260px] border-r border-slate-200 bg-slate-50 px-4 py-2.5"
                >
                  Grupo / Descrição / Conta
                </th>
                {colunasVisiveis.map((col, idx) => {
                  const isTotal = idx === colunasVisiveis.length - 1;
                  return (
                    <th
                      key={col}
                      colSpan={largura}
                      className={`border-l border-slate-200 px-3 py-2 text-center ${
                        isTotal ? 'bg-[#0b1d4f] text-white' : ''
                      }`}
                    >
                      {col}
                    </th>
                  );
                })}
              </tr>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {colunasVisiveis.map((col, idx) => {
                  const isTotal = idx === colunasVisiveis.length - 1;
                  const bg = isTotal ? 'bg-slate-100 text-slate-600' : '';
                  if (modoSoReal) {
                    return (
                      <th key={col} className={`border-l border-slate-200 px-2.5 py-1.5 text-right ${bg}`}>
                        Real
                      </th>
                    );
                  }
                  return (
                    <React.Fragment key={col}>
                      <th className={`border-l border-slate-200 px-2.5 py-1.5 text-right ${bg}`}>
                        {tipo}
                      </th>
                      <th className={`px-2.5 py-1.5 text-right ${bg}`}>Real</th>
                      {detalhado ? (
                        <>
                          <th className={`px-2.5 py-1.5 text-right ${bg}`} title={`Real − ${tipo} (positivo = favorável)`}>Dif. R$</th>
                          <th className={`border-l border-slate-100 px-2.5 py-1.5 text-right ${bg}`} title={`% do faturamento no ${tipo}`}>% Fat. {tipo}</th>
                          <th className={`px-2.5 py-1.5 text-right ${bg}`} title="% do faturamento no Real">% Fat. Real</th>
                          <th className={`px-2 py-1.5 text-right ${bg}`} title="% do faturamento no Real − % no previsto. Verde = aderente (igual ou melhor que o previsto).">
                            % Fat. Desvio
                          </th>
                        </>
                      ) : (
                        <th className={`px-2 py-1.5 text-right ${bg}`} title={`Real ÷ ${tipo}`}>%</th>
                      )}
                    </React.Fragment>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {/* Linha KPI de Receita Bruta / Medição */}
              <tr className="bg-blue-50/50 font-semibold">
                <td className="sticky left-0 z-10 border-r border-slate-200 bg-blue-50/90 px-4 py-2.5 text-xs font-bold text-[#0b1d4f]">
                  {dreData.kpiLabel}
                </td>
                <DreCellsFragment cells={so(dreData.kpiCells)} base={baseVisivel} detalhado={detalhado} soReal={modoSoReal} isTotalRow />
              </tr>

              {/* Grupos -> Descrições -> Contas */}
              {filteredDreGroups.length === 0 ? (
                <tr>
                  <td
                    colSpan={1 + colunasVisiveis.length * largura}
                    className="px-4 py-8 text-center text-xs text-slate-400"
                  >
                    Nenhuma conta encontrada para os filtros atuais.
                  </td>
                </tr>
              ) : (
                filteredDreGroups.map(group => {
                  const groupOpen = isSearchingDre || expandedGroups.has(group.grupo);
                  return (
                    <React.Fragment key={group.grupo}>
                      <tr
                        onClick={() => toggleGroup(group.grupo)}
                        className="cursor-pointer bg-slate-50/60 transition hover:bg-slate-100/80"
                      >
                        <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/95 px-4 py-2 text-xs font-bold text-slate-800">
                          <div className="flex items-center gap-1.5">
                            {groupOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            )}
                            <span className="truncate" title={group.grupo}>
                              {group.grupo}
                            </span>
                            <span className="ml-auto text-[10px] font-medium text-slate-400">
                              {group.descs.length}
                            </span>
                          </div>
                        </td>
                        <DreCellsFragment cells={so(group.cells)} base={baseVisivel} detalhado={detalhado} soReal={modoSoReal} />
                      </tr>

                      {groupOpen &&
                        group.descs.map(desc => {
                          const descKey = `${group.grupo}||${desc.desc}`;
                          const descOpen = isSearchingDre || expandedDescs.has(descKey);
                          return (
                            <React.Fragment key={descKey}>
                              <tr
                                onClick={() => toggleDesc(descKey)}
                                className="cursor-pointer bg-white transition hover:bg-slate-50"
                              >
                                <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-1.5 pl-8 pr-4 text-xs font-medium text-slate-700">
                                  <div className="flex items-center gap-1.5">
                                    {descOpen ? (
                                      <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                                    ) : (
                                      <ChevronRight className="h-3 w-3 shrink-0 text-slate-300" />
                                    )}
                                    <span className="truncate" title={desc.desc}>
                                      {desc.desc}
                                    </span>
                                  </div>
                                </td>
                                <DreCellsFragment cells={so(desc.cells)} base={baseVisivel} detalhado={detalhado} soReal={modoSoReal} />
                              </tr>

                              {descOpen &&
                                desc.contas.map(conta => (
                                  <tr
                                    key={`${descKey}||${conta.conta}`}
                                    onClick={() =>
                                      setContaAberta({ conta: conta.conta, grupo: group.grupo, desc: desc.desc, realDre: conta.cells[ultima]?.real ?? null })
                                    }
                                    title="Clique para ver os lançamentos desta conta"
                                    className="group/conta cursor-pointer bg-white transition hover:bg-blue-50/60"
                                  >
                                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-1.5 pl-14 pr-4 font-mono text-[11px] text-slate-500 group-hover/conta:bg-blue-50 group-hover/conta:text-[#0b1d4f]">
                                      <span className="inline-flex items-center gap-1.5">
                                        {conta.conta}
                                        <ReceiptText className="h-3 w-3 opacity-0 transition group-hover/conta:opacity-100" aria-hidden="true" />
                                      </span>
                                    </td>
                                    <DreCellsFragment cells={so(conta.cells)} base={baseVisivel} detalhado={detalhado} soReal={modoSoReal} />
                                  </tr>
                                ))}
                            </React.Fragment>
                          );
                        })}
                    </React.Fragment>
                  );
                })
              )}

              {/* Linha Total Geral */}
              <tr className="border-t-2 border-slate-300 bg-slate-100/90 font-bold">
                <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-900">
                  Total Gerencial
                </td>
                <DreCellsFragment cells={so(dreData.totalCells)} base={baseVisivel} detalhado={detalhado} soReal={modoSoReal} isTotalRow />
              </tr>
            </tbody>
          </table>
        </div>
        {contaAberta && (
          <LancamentosModal
            alvo={contaAberta}
            anos={anos}
            meses={meses}
            ccs={snapshot.exportacao.ccs}
            semCc={snapshot.exportacao.semCc}
            obraDoCc={obraDoCc}
            onClose={() => setContaAberta(null)}
          />
        )}
      </section>
  );
};
