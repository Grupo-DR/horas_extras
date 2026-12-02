/**
 * Saldo de contratos: tradução das medidas do Power BI "DRPBI06 - Saldo Contratos" (saldo_contratos.pbix)
 * para funções puras. Os nomes seguem as medidas do relatório.
 *
 * Fontes (documento da obra em construction_contracts):
 * - contrato: contractValue (Valor Inicial), contractStartDate (Data Início), contractEndDate (Data Fim Inicial);
 * - aditivos: addenda (valor assinado até a data; supressão entra negativa; prazo pela nova data fim);
 * - medições: monthlyEntries.measured; o mês de competência é o mês da data final do período.
 */
import { ContractAddendum, ContractData } from '../types';

export type SituacaoContrato =
  | 'Cadastro incompleto' | 'Sem medição' | 'Valor excedido' | 'Concluído' | 'Prazo vencido'
  | 'Adiantado' | 'No ritmo' | 'Atenção' | 'Atrasado';

export interface MedicaoMes {
  /** "AAAA-MM" */
  competencia: string;
  executado: number;
  acumulado: number;
  valorVigente: number;
  saldo: number;
  pctExecutado: number | null;
  pctPrazo: number | null;
  notas: string;
  /** Períodos do Planejamento que formam a medição do mês. */
  entryIds: string[];
}

export interface SaldoContrato {
  valorInicial: number;
  aditivosValor: number;
  valorVigente: number;
  executadoAcumulado: number;
  saldo: number;
  pctExecutado: number | null;
  pctSaldo: number | null;
  dataInicio: string | null;
  dataFimVigente: string | null;
  prazoTotalMeses: number | null;
  dataReferencia: string | null;
  mesesDecorridos: number;
  mesesRestantes: number | null;
  pctPrazo: number | null;
  /** % executado − % prazo, em pontos percentuais. */
  desvio: number | null;
  primeiraMedicao: string | null;
  ultimaMedicao: string | null;
  mediaMensal: number | null;
  mediaUltimos3: number | null;
  necessarioPorMes: number | null;
  projecaoMediaGeral: number | null;
  projecaoUltimos3: number | null;
  situacao: SituacaoContrato;
  medicoes: MedicaoMes[];
}

// ─── datas ("AAAA-MM-DD") ─────────────────────────────────────────────────────

const ym = (iso: string) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) });
/** DATEDIFF(a, b, MONTH) do DAX: diferença de meses de calendário, ignorando o dia. */
export const diffMeses = (a: string, b: string) => { const A = ym(a); const B = ym(b); return (B.y - A.y) * 12 + (B.m - A.m); };
const fimDoMes = (competencia: string) => {
  const [y, m] = competencia.split('-').map(Number);
  return `${competencia}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};
const somaDias = (iso: string, dias: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const hojeIso = (hoje: Date) =>
  `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
const div = (a: number, b: number) => (b ? a / b : null);

// ─── contrato ─────────────────────────────────────────────────────────────────

/** Valor do aditivo com sinal: supressão sempre reduz, como a coluna calculada [Valor Aditivo]. */
export const valorDoAditivo = (a: ContractAddendum) =>
  a.type === 'SUPPRESSION' ? -Math.abs(a.addedValue ?? 0) : a.addedValue ?? 0;

const temPrazo = (a: ContractAddendum) => a.type === 'TIME' || a.type === 'TIME_AND_VALUE';

/** [Aditivos de Valor]: aditivos assinados até a data (sem data = todos). */
export const aditivosAte = (c: ContractData, ate?: string) =>
  (c.addenda ?? []).filter(a => !ate || a.approvedAt <= ate).reduce((s, a) => s + valorDoAditivo(a), 0);

/**
 * [Data Fim Vigente]: aplica os aditivos de prazo assinados até a data, em ordem de assinatura.
 * Usa a nova data fim do aditivo; nos aditivos antigos (só dias), soma os dias ao término anterior.
 */
export const dataFimVigente = (c: ContractData, ate?: string): string | null => {
  let fim = c.contractEndDate || null;
  const prazos = (c.addenda ?? []).filter(a => temPrazo(a) && (!ate || a.approvedAt <= ate))
    .sort((a, b) => a.approvedAt.localeCompare(b.approvedAt));
  for (const a of prazos) {
    if (a.newEndDate) fim = a.newEndDate;
    else if (fim && a.addedDays) fim = somaDias(fim, a.addedDays);
  }
  return fim;
};

/** Competência ("AAAA-MM") de um período de medição: o mês da data final (ou da inicial, se faltar). */
export const competenciaDoPeriodo = (e: { startDate: string; endDate: string }) => (e.endDate || e.startDate || '').slice(0, 7);

// ─── cálculo principal ────────────────────────────────────────────────────────

export const calcularSaldo = (c: ContractData, hoje: Date = new Date()): SaldoContrato => {
  const valorInicial = c.contractValue || 0;
  const dataInicio = c.contractStartDate || null;

  // Medições por mês de competência (períodos do mesmo mês são somados).
  const porMes = new Map<string, { executado: number; notas: string[]; ids: string[] }>();
  for (const e of c.monthlyEntries ?? []) {
    const comp = competenciaDoPeriodo(e);
    if (!/^\d{4}-\d{2}$/.test(comp) || !e.measured) continue;
    const it = porMes.get(comp) ?? { executado: 0, notas: [], ids: [] };
    it.executado += e.measured;
    if (e.notes) it.notas.push(e.notes);
    it.ids.push(e.id);
    porMes.set(comp, it);
  }
  const meses = [...porMes.keys()].sort();
  const primeiraMedicao = meses.length ? `${meses[0]}-01` : null;
  const ultimaMedicao = meses.length ? `${meses[meses.length - 1]}-01` : null;

  const aditivosValor = aditivosAte(c);
  const valorVigente = valorInicial + aditivosValor;
  const executadoAcumulado = meses.reduce((s, m) => s + porMes.get(m)!.executado, 0);
  const saldo = valorVigente - executadoAcumulado;
  const fimVig = dataFimVigente(c);

  const prazoTotal = dataInicio && fimVig ? Math.max(0, diffMeses(dataInicio, fimVig) + 1) : null;
  // [Data de Referência]: última medição, limitada ao período do contrato.
  const dataReferencia = !ultimaMedicao ? dataInicio
    : dataInicio && fimVig ? [fimVig, [dataInicio, ultimaMedicao].sort().pop()!].sort()[0] : ultimaMedicao;
  const mesesDecorridos = ultimaMedicao && dataInicio && dataReferencia ? Math.max(0, diffMeses(dataInicio, dataReferencia) + 1) : 0;
  const mesesRestantes = fimVig && dataReferencia ? Math.max(0, diffMeses(dataReferencia, fimVig)) : null;
  const pctExecutado = div(executadoAcumulado, valorVigente);
  const pctPrazo = prazoTotal ? mesesDecorridos / prazoTotal : null;
  const desvio = pctExecutado !== null && pctPrazo !== null ? (pctExecutado - pctPrazo) * 100 : null;

  const mediaMensal = mesesDecorridos ? executadoAcumulado / mesesDecorridos : null;
  const ult3 = meses.slice(-3);
  const mediaUltimos3 = ult3.length ? ult3.reduce((s, m) => s + porMes.get(m)!.executado, 0) / ult3.length : null;
  const necessarioPorMes = saldo > 0 && mesesRestantes ? saldo / mesesRestantes : null;
  const projecaoMediaGeral = mediaMensal !== null && mesesRestantes !== null ? executadoAcumulado + mediaMensal * mesesRestantes : null;
  const projecaoUltimos3 = mediaUltimos3 !== null && mesesRestantes !== null ? executadoAcumulado + mediaUltimos3 * mesesRestantes : null;

  // [Situação do Contrato] — mesma ordem e limites do Power BI.
  const situacao: SituacaoContrato =
    !valorVigente ? 'Cadastro incompleto'
    : !ultimaMedicao ? 'Sem medição'
    : saldo < -1 ? 'Valor excedido'
    : saldo <= 1 ? 'Concluído'
    : fimVig && fimVig < hojeIso(hoje) ? 'Prazo vencido'
    : desvio !== null && desvio >= 5 ? 'Adiantado'
    : desvio !== null && desvio >= -3 ? 'No ritmo'
    : desvio !== null && desvio >= -10 ? 'Atenção'
    : 'Atrasado';

  // Histórico por mês, com a posição do contrato em cada mês (aditivos assinados até o fim do mês).
  let acumulado = 0;
  const medicoes: MedicaoMes[] = meses.map(m => {
    const it = porMes.get(m)!;
    acumulado += it.executado;
    const vig = valorInicial + aditivosAte(c, fimDoMes(m));
    const fimMes = dataFimVigente(c, fimDoMes(m));
    const total = dataInicio && fimMes ? diffMeses(dataInicio, fimMes) + 1 : null;
    const dec = dataInicio && total ? Math.min(total, Math.max(0, diffMeses(dataInicio, `${m}-01`) + 1)) : null;
    return {
      competencia: m, executado: it.executado, acumulado, valorVigente: vig, saldo: vig - acumulado,
      pctExecutado: div(acumulado, vig), pctPrazo: total && dec !== null ? dec / total : null,
      notas: it.notas.join(' · '), entryIds: it.ids,
    };
  });

  return {
    valorInicial, aditivosValor, valorVigente, executadoAcumulado, saldo,
    pctExecutado, pctSaldo: div(saldo, valorVigente),
    dataInicio, dataFimVigente: fimVig, prazoTotalMeses: prazoTotal, dataReferencia,
    mesesDecorridos, mesesRestantes, pctPrazo, desvio,
    primeiraMedicao, ultimaMedicao,
    mediaMensal, mediaUltimos3, necessarioPorMes, projecaoMediaGeral, projecaoUltimos3,
    situacao, medicoes,
  };
};
