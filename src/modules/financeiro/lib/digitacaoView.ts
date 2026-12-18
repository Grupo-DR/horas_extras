/**
 * Apoio da aba "Medições e Previsões": catálogo de CCs e valores de referência (Budget, Forecast,
 * Real) por grupo, tirados do payload de finConsulta. Funções puras.
 */
import { AreaFin, codigoDoGrupo } from './digitacao';
import { DASHBOARD_EXCLUDED_CCDR, FinConsultaPayload } from './gerencialEngine';

export interface CcDigitacao {
  ccDr: string;
  nome: string | null;
  /** CC Totvs principal (o primeiro ativo; sem ativo, o primeiro). */
  ccTotvs: string | null;
  tipo: string | null;
  regional: string | null;
  ativo: boolean;
  areaPadrao: AreaFin;
}

const ehAtivo = (s: string | null | undefined) => (s ?? '').trim().toUpperCase() === 'ATIVO';

export const compararCcDr = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true });

/** Um item por CC DR da dimensão (sem os CCs fora do dashboard, como o 9999). */
export const catalogoCcs = (payload: FinConsultaPayload): CcDigitacao[] => {
  const porCc = new Map<string, CcDigitacao>();
  for (const [cct, ccdr, tipo, reg, nome, status] of payload.cc) {
    if (!ccdr || DASHBOARD_EXCLUDED_CCDR.has(ccdr)) continue;
    const ativo = ehAtivo(status);
    const atual = porCc.get(ccdr);
    if (!atual) {
      porCc.set(ccdr, {
        ccDr: ccdr,
        nome: nome ?? null,
        ccTotvs: cct,
        tipo,
        regional: reg,
        ativo,
        areaPadrao: (tipo ?? '').toUpperCase().includes('RENTAL') ? 'Rental' : 'Obras',
      });
    } else if (ativo && !atual.ativo) {
      Object.assign(atual, { ativo: true, ccTotvs: cct, nome: nome ?? atual.nome, tipo: tipo ?? atual.tipo, regional: reg ?? atual.regional });
    }
  }
  return [...porCc.values()].sort((a, b) => compararCcDr(a.ccDr, b.ccDr));
};

export const ehSede = (cc: CcDigitacao) => (cc.regional ?? '').toUpperCase() === 'SEDE' || (cc.tipo ?? '').toUpperCase() === 'SEDE';

export type CenarioRef = 'budget' | 'forecast' | 'real';
/** Valores com sinal (receita +, impostos e custos −) por código de grupo ("00", "01", "02"...). */
export type ReferenciasGrupo = Record<CenarioRef, Record<string, number>>;

/**
 * Budget, Forecast e Real do CC DR no mês, por grupo. No Real, a receita é a medição (se houver;
 * senão, o faturamento do razão) e os impostos acompanham a mesma base.
 */
export const referenciasPrevisao = (payload: FinConsultaPayload, ccDr: string, anoMes: number): ReferenciasGrupo => {
  const ccIdx = new Set<number>();
  payload.cc.forEach((c, i) => { if (c[1] === ccDr) ccIdx.add(i); });
  const ref: ReferenciasGrupo = { budget: {}, forecast: {}, real: {} };
  const realFat: Record<string, number> = {};
  let medicao: number | null = null;
  let impMedicao: number | null = null;
  let impRazao: number | null = null;
  const somar = (alvo: Record<string, number>, g: string, v: number) => { alvo[g] = (alvo[g] ?? 0) + v; };

  const f = payload.fato;
  for (let i = 0; i < f.v.length; i++) {
    if (f.m[i] !== anoMes || !ccIdx.has(f.c[i])) continue;
    const conta = payload.conta[f.k[i]];
    if (!conta) continue;
    const tipo = conta[3];
    const v = f.v[i];
    const s = f.s[i];
    if (s === 1 || s === 2) {
      const alvo = s === 1 ? ref.budget : ref.forecast;
      if (tipo === 'Faturamento') somar(alvo, '00', v);
      else if (tipo === 'Impostos') somar(alvo, '01', v);
      else if (tipo === 'Despesa') {
        const g = codigoDoGrupo(conta[2]);
        if (g) somar(alvo, g, v);
      }
    } else if (s === 3) {
      if (tipo === 'Impostos') impMedicao = (impMedicao ?? 0) + v;
    } else if (s === 0) {
      if (tipo === 'Medição') medicao = (medicao ?? 0) + v;
      else if (tipo === 'Faturamento') somar(realFat, '00', v);
      else if (tipo === 'Impostos') impRazao = (impRazao ?? 0) + v;
      else if (tipo === 'Despesa') {
        const g = codigoDoGrupo(conta[2]);
        if (g) somar(ref.real, g, v);
      }
    }
  }
  if (medicao !== null) {
    ref.real['00'] = medicao;
    if (impMedicao !== null) ref.real['01'] = impMedicao;
  } else {
    if (realFat['00'] !== undefined) ref.real['00'] = realFat['00'];
    if (impRazao !== null) ref.real['01'] = impRazao;
  }
  return ref;
};

// ─── Valores digitados ───────────────────────────────────────────────────────

/** "1.234,56" / "1234.56" / "-10" → número; vazio → null; inválido → undefined. */
export const lerValorDigitado = (texto: string): number | null | undefined => {
  const s = texto.replace(/\s|R\$/g, '').trim();
  if (!s) return null;
  let norm = s;
  if (s.includes(',')) norm = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) norm = s.replace(/\./g, '');
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
};

export const fmtValor = (v: number | null | undefined, casas = 2): string =>
  v === null || v === undefined || !Number.isFinite(v)
    ? ''
    : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
