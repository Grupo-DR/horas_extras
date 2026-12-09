import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../../../../services/firebaseConfig';
import type { FinConsultaPayload } from '../lib/gerencialEngine';

interface CacheEntry {
  payload: FinConsultaPayload;
  fetchedAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos em memória
let cache: CacheEntry | null = null;
let inflight: Promise<FinConsultaPayload> | null = null;

/**
 * Busca a base agregada do lakehouse financeiro (`fin_bronze`) via Cloud Function `finConsulta`.
 * Usa cache em memória de 5 min para evitar releituras repetidas durante navegação entre abas.
 */
export async function fetchFinConsulta(forceRefresh = false): Promise<FinConsultaPayload> {
  if (!forceRefresh && cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.payload;
  }
  if (!forceRefresh && inflight) {
    return inflight;
  }

  const fn = httpsCallable<Record<string, never>, FinConsultaPayload>(
    getFunctions(app, 'us-central1'),
    'finConsulta'
  );

  inflight = fn({})
    .then(res => {
      const payload = res.data;
      cache = { payload, fetchedAt: Date.now() };
      return payload;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export function clearFinConsultaCache(): void {
  cache = null;
}

/** [data AAAA-MM-DD, ccTotvs, conta, tipo, documento, fornecedor/cliente, descrição, pedido, valor] */
export type FinLancamento = [string, string, string, string, string, string, string, string, number];

export interface FinLancamentosParams {
  anos: number[];
  meses: number[];
  ccs: string[];
  semCc: boolean;
  /** Só estas contas (vazio/ausente = todas). */
  contas?: string[];
}

const LANC_TTL_MS = 5 * 60 * 1000;
const lancCache = new Map<string, { at: number; promise: Promise<FinLancamento[]> }>();

/**
 * Lançamentos do Real (razão + valores gerenciais): exportação detalhada da DRE e detalhe de uma conta.
 * Guarda 5 min em memória por filtro, para reabrir a mesma conta sem nova consulta.
 */
export async function fetchFinLancamentos(params: FinLancamentosParams): Promise<FinLancamento[]> {
  const contas = params.contas?.length ? [...params.contas].sort() : undefined;
  const key = JSON.stringify({ ...params, ccs: [...params.ccs].sort(), contas });
  const hit = lancCache.get(key);
  if (hit && Date.now() - hit.at < LANC_TTL_MS) return hit.promise;

  const fn = httpsCallable<FinLancamentosParams, { linhas: FinLancamento[] }>(
    getFunctions(app, 'us-central1'),
    'finLancamentos',
    { timeout: 130_000 }
  );
  const promise = fn({ ...params, contas }).then(res => {
    // Versão antiga da função ignora o filtro de contas: filtra aqui também.
    const alvo = contas ? new Set(contas) : null;
    return alvo ? res.data.linhas.filter(l => alvo.has(l[2])) : res.data.linhas;
  });
  lancCache.set(key, { at: Date.now(), promise });
  promise.catch(() => lancCache.delete(key));
  return promise;
}
