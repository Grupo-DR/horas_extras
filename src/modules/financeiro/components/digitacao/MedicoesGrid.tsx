import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Save, Search, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { AreaFin } from '../../lib/digitacao';
import { CcDigitacao, compararCcDr, ehSede, fmtValor } from '../../lib/digitacaoView';
import { MedicaoEnvio, MedicaoGravada, salvarMedicoes } from '../../services/finDigitacaoService';
import { CelulaValor } from './CelulaValor';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const GRADE = 'medicoes';

interface Props {
  ano: number;
  mesFoco: number;
  ccs: CcDigitacao[];
  gravadas: MedicaoGravada[];
  onSalvo: () => void;
  onAlteracoesChange: (pendentes: boolean) => void;
}

const chave = (ccDr: string, mes: number) => `${ccDr}|${mes}`;

export const MedicoesGrid: React.FC<Props> = ({ ano, mesFoco, ccs, gravadas, onSalvo, onAlteracoesChange }) => {
  const [edicoes, setEdicoes] = useState<Map<string, number | null>>(new Map());
  const [areas, setAreas] = useState<Map<string, AreaFin>>(new Map());
  const [busca, setBusca] = useState('');
  const [todos, setTodos] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Dados novos do servidor (outro ano ou depois de salvar): começa sem edições.
  useEffect(() => {
    setEdicoes(new Map());
    setAreas(new Map());
  }, [gravadas]);

  const base = useMemo(() => {
    const valores = new Map<string, number>();
    const area = new Map<string, AreaFin>();
    let ultima: { em: string; por: string | null } | null = null;
    for (const [mes, ccDr, , a, valor, , em, por] of gravadas) {
      valores.set(chave(ccDr, mes), valor);
      if (a && !area.has(ccDr)) area.set(ccDr, a);
      if (em && (!ultima || em > ultima.em)) ultima = { em, por };
    }
    return { valores, area, ultima };
  }, [gravadas]);

  const linhas = useMemo(() => {
    const porCc = new Map(ccs.map(c => [c.ccDr, c]));
    const comDados = new Set(gravadas.map(g => g[1]));
    const lista: CcDigitacao[] = ccs.filter(c => comDados.has(c.ccDr) || (todos ? true : c.ativo && !ehSede(c)));
    for (const g of gravadas) {
      if (!porCc.has(g[1]) && !lista.some(c => c.ccDr === g[1])) {
        lista.push({ ccDr: g[1], nome: null, ccTotvs: g[2], tipo: null, regional: null, ativo: false, areaPadrao: g[3] ?? 'Obras' });
      }
    }
    const termo = busca.trim().toLowerCase();
    return lista
      .filter(c => !termo || c.ccDr.toLowerCase().includes(termo) || (c.nome ?? '').toLowerCase().includes(termo))
      .sort((a, b) => compararCcDr(a.ccDr, b.ccDr));
  }, [ccs, gravadas, todos, busca]);

  const valorDe = (ccDr: string, mes: number): number | null => {
    const k = chave(ccDr, mes);
    return edicoes.has(k) ? edicoes.get(k)! : base.valores.get(k) ?? null;
  };
  const areaDe = (cc: CcDigitacao): AreaFin => areas.get(cc.ccDr) ?? base.area.get(cc.ccDr) ?? cc.areaPadrao;

  const pendentes = edicoes.size + areas.size;
  useEffect(() => onAlteracoesChange(pendentes > 0), [pendentes, onAlteracoesChange]);

  const editar = (ccDr: string, mes: number, valor: number | null) => {
    setEdicoes(prev => {
      const next = new Map(prev);
      const k = chave(ccDr, mes);
      if ((base.valores.get(k) ?? null) === valor) next.delete(k);
      else next.set(k, valor);
      return next;
    });
  };

  const trocarArea = (cc: CcDigitacao, area: AreaFin) => {
    setAreas(prev => {
      const next = new Map(prev);
      if ((base.area.get(cc.ccDr) ?? cc.areaPadrao) === area) next.delete(cc.ccDr);
      else next.set(cc.ccDr, area);
      return next;
    });
  };

  const colarBloco = (linha: number, coluna: number, bloco: (number | null)[][]) => {
    bloco.forEach((valores, i) => {
      const cc = linhas[linha + i];
      if (!cc) return;
      valores.forEach((v, j) => {
        const mes = coluna + j + 1;
        if (mes <= 12) editar(cc.ccDr, mes, v);
      });
    });
  };

  const salvar = async () => {
    const porCc = new Map(linhas.map(c => [c.ccDr, c]));
    for (const c of ccs) if (!porCc.has(c.ccDr)) porCc.set(c.ccDr, c);
    const envio = new Map<string, MedicaoEnvio>();
    const incluir = (ccDr: string, mes: number) => {
      const cc = porCc.get(ccDr);
      const gravada = gravadas.find(g => g[1] === ccDr);
      envio.set(chave(ccDr, mes), {
        mes,
        ccDr,
        ccTotvs: cc?.ccTotvs ?? gravada?.[2] ?? null,
        area: cc ? areaDe(cc) : areas.get(ccDr) ?? gravada?.[3] ?? 'Obras',
        valor: valorDe(ccDr, mes),
      });
    };
    for (const k of edicoes.keys()) {
      const [ccDr, mes] = k.split('|');
      incluir(ccDr, Number(mes));
    }
    // Troca de área regrava os meses preenchidos do CC (a área define as alíquotas dos impostos).
    for (const ccDr of areas.keys()) {
      for (let mes = 1; mes <= 12; mes++) if (valorDe(ccDr, mes) !== null) incluir(ccDr, mes);
    }
    if (envio.size === 0) return;
    setSalvando(true);
    try {
      const r = await salvarMedicoes(ano, [...envio.values()]);
      toast.success(`Medições de ${ano} salvas (${r.salvas} gravada(s)${r.apagadas ? `, ${r.apagadas} apagada(s)` : ''}).`);
      onSalvo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar as medições.');
    } finally {
      setSalvando(false);
    }
  };

  const totalMes = (mes: number) => linhas.reduce((s, c) => s + (valorDe(c.ccDr, mes) ?? 0), 0);
  const totalCc = (ccDr: string) => MESES.reduce((s, _m, i) => s + (valorDe(ccDr, i + 1) ?? 0), 0);
  const totalGeral = MESES.reduce((s, _m, i) => s + totalMes(i + 1), 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Medições de obra · {ano}</h2>
          <p className="text-xs text-slate-500">
            Valor medido por CC e mês. É a receita real do modo Medição; PIS, COFINS e ISS saem automáticos pela área do CC.
            {base.ultima && (
              <span className="text-slate-400">
                {' '}· Última alteração {new Date(base.ultima.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                {base.ultima.por ? ` por ${base.ultima.por}` : ''}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={todos} onChange={e => setTodos(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300" />
            Mostrar todos os CCs
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={busca}
              onChange={e => setBusca(e.target.value)}
              placeholder="Buscar CC ou obra"
              className="h-7 w-48 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0b1d4f] focus:bg-white focus:outline-none"
            />
          </div>
          {pendentes > 0 && (
            <button
              type="button"
              onClick={() => { setEdicoes(new Map()); setAreas(new Map()); }}
              disabled={salvando}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Undo2 className="h-3.5 w-3.5" /> Descartar
            </button>
          )}
          <button
            type="button"
            onClick={() => void salvar()}
            disabled={pendentes === 0 || salvando}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b1d4f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#132c70] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar{pendentes > 0 ? ` (${pendentes})` : ''}
          </button>
        </div>
      </div>

      <div className="max-h-[620px] overflow-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-20">
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
              <th className="sticky left-0 z-10 min-w-[220px] border-r border-slate-200 bg-slate-50 px-4 py-2.5">Centro de custo</th>
              <th className="px-2 py-2.5">Área</th>
              {MESES.map((m, i) => (
                <th key={m} className={`px-1.5 py-2.5 text-right ${i + 1 === mesFoco ? 'text-[#0b1d4f]' : ''}`}>{m}</th>
              ))}
              <th className="border-l border-slate-200 px-3 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {linhas.length === 0 && (
              <tr>
                <td colSpan={15} className="px-4 py-8 text-center text-xs text-slate-400">Nenhum centro de custo encontrado.</td>
              </tr>
            )}
            {linhas.map((cc, l) => (
              <tr key={cc.ccDr} className="hover:bg-slate-50/60">
                <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-1.5">
                  <p className="text-xs font-semibold tabular-nums text-slate-900">
                    {cc.ccDr}
                    {!cc.ativo && <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-500">inativo</span>}
                  </p>
                  <p className="max-w-[220px] truncate text-[11px] text-slate-500" title={cc.nome ?? undefined}>{cc.nome ?? '—'}</p>
                </td>
                <td className="px-2 py-1.5">
                  <select
                    value={areaDe(cc)}
                    onChange={e => trocarArea(cc, e.target.value as AreaFin)}
                    className={`h-7 rounded-md border px-1.5 text-xs ${areas.has(cc.ccDr) ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}
                  >
                    <option value="Obras">Obras</option>
                    <option value="Rental">Rental</option>
                  </select>
                </td>
                {MESES.map((m, i) => {
                  const mes = i + 1;
                  return (
                    <td key={m} className="px-1 py-1.5">
                      <CelulaValor
                        grade={GRADE}
                        linha={l}
                        coluna={i}
                        valor={valorDe(cc.ccDr, mes)}
                        alterado={edicoes.has(chave(cc.ccDr, mes))}
                        destaque={mes === mesFoco}
                        onChange={v => editar(cc.ccDr, mes, v)}
                        onColarBloco={colarBloco}
                      />
                    </td>
                  );
                })}
                <td className="whitespace-nowrap border-l border-slate-200 px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-slate-800">
                  {fmtValor(totalCc(cc.ccDr)) || '–'}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 z-20">
            <tr className="border-t-2 border-slate-300 bg-slate-100 text-xs font-bold text-slate-900">
              <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-4 py-2">Total</td>
              <td />
              {MESES.map((m, i) => (
                <td key={m} className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums">{fmtValor(totalMes(i + 1), 0) || '–'}</td>
              ))}
              <td className="whitespace-nowrap border-l border-slate-200 px-3 py-2 text-right tabular-nums">{fmtValor(totalGeral, 0) || '–'}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-400">
        Dica: Enter desce para o próximo CC; dá para colar um bloco copiado do Excel (vários CCs e meses) a partir de qualquer célula.
        Apagar o valor e salvar remove a medição.
      </p>
    </section>
  );
};
