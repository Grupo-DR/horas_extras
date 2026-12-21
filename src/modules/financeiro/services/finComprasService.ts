import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../../../../services/firebaseConfig';
import type { ComprasPayload } from '../lib/compras';
import type { HistoricoPreco, ProdutoPrecoRow } from '../lib/precos';

/** Pedidos de compra ligados ao razão (Cloud Function finCompras). `forcar` ignora o cache do servidor. */
export async function fetchCompras(forcar = false): Promise<ComprasPayload> {
  const fn = httpsCallable<{ forcar: boolean }, ComprasPayload>(getFunctions(app, 'us-central1'), 'finCompras', { timeout: 130_000 });
  return (await fn({ forcar })).data;
}

export interface CatalogoPrecos {
  geradoEm: string;
  catalogo: ProdutoPrecoRow[];
}

/** Catálogo de preços por produto (Cloud Function finComprasPrecos). */
export async function fetchCatalogoPrecos(forcar = false): Promise<CatalogoPrecos> {
  const fn = httpsCallable<{ forcar: boolean }, CatalogoPrecos>(getFunctions(app, 'us-central1'), 'finComprasPrecos', { timeout: 130_000 });
  return (await fn({ forcar })).data;
}

/** Histórico de compras de um produto do catálogo. */
export async function fetchHistoricoPreco(chave: string): Promise<HistoricoPreco> {
  const fn = httpsCallable<{ chave: string }, HistoricoPreco>(getFunctions(app, 'us-central1'), 'finComprasPrecos', { timeout: 130_000 });
  return (await fn({ chave })).data;
}
