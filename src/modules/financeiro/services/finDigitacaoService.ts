import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../../../../services/firebaseConfig';
import type { AreaFin, LinhaMedicao, LinhaPrevisao } from '../lib/digitacao';

/** [mes, ccDr, ccTotvs, area, valor, origem, atualizadoEm, atualizadoPor] */
export type MedicaoGravada = [number, string, string | null, AreaFin | null, number, string | null, string | null, string | null];
/** [etapa, ccDr, ccTotvs, area, grupo, valor (receita +, custos −), origem, atualizadoEm, atualizadoPor] */
export type PrevisaoGravada = [number, string, string | null, AreaFin | null, string, number, string | null, string | null, string | null];
/** [ccDr, mes, faturamento, impostos (negativos)] do razão no ano. */
export type RazaoFatImp = [string, number, number, number];

export interface DigitacaoDados {
  ano: number;
  mes: number;
  medicoes: MedicaoGravada[];
  previsoes: PrevisaoGravada[];
  razao: RazaoFatImp[];
}

export interface MedicaoEnvio {
  mes: number;
  ccDr: string;
  ccTotvs: string | null;
  area: AreaFin;
  valor: number | null;
}

export interface PrevisaoEnvio {
  etapa: number;
  ccDr: string;
  ccTotvs: string | null;
  area: AreaFin;
  grupo: string;
  /** Já com sinal: receita +, custos −. Null apaga. */
  valor: number | null;
}

const fns = () => getFunctions(app, 'us-central1');

export async function fetchDigitacao(ano: number, mes: number): Promise<DigitacaoDados> {
  const fn = httpsCallable<{ ano: number; mes: number }, DigitacaoDados>(fns(), 'finDigitacaoListar', { timeout: 70_000 });
  return (await fn({ ano, mes })).data;
}

export async function salvarMedicoes(ano: number, linhas: MedicaoEnvio[]) {
  const fn = httpsCallable<{ ano: number; linhas: MedicaoEnvio[] }, { salvas: number; apagadas: number }>(
    fns(), 'finMedicoesSalvar', { timeout: 130_000 }
  );
  return (await fn({ ano, linhas })).data;
}

export async function salvarPrevisao(ano: number, mes: number, linhas: PrevisaoEnvio[]) {
  const fn = httpsCallable<{ ano: number; mes: number; linhas: PrevisaoEnvio[] }, { salvas: number; apagadas: number }>(
    fns(), 'finPrevisaoSalvar', { timeout: 130_000 }
  );
  return (await fn({ ano, mes, linhas })).data;
}

export async function importarHistorico(medicoes: LinhaMedicao[], previsoes: LinhaPrevisao[]) {
  const fn = httpsCallable<
    { medicoes: LinhaMedicao[]; previsoes: LinhaPrevisao[] },
    { medicoes: number; previsoes: number; mesesMedicoes: number; mesesPrevisoes: number }
  >(fns(), 'finDigitacaoImportar', { timeout: 310_000 });
  return (await fn({ medicoes, previsoes })).data;
}
