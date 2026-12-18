import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../../../../services/firebaseConfig';

export interface ConsultaAssistente {
  ferramenta: string;
  args: Record<string, unknown>;
  ok: boolean;
  resumo: string;
}

export interface MensagemAssistente {
  papel: 'usuario' | 'assistente';
  texto: string;
  em: string;
  consultas?: ConsultaAssistente[];
}

export interface ConversaResumo {
  id: string;
  titulo: string;
  atualizadoEm: string;
}

const fns = () => getFunctions(app, 'us-central1');

export async function perguntarAssistente(pergunta: string, conversaId: string | null) {
  const fn = httpsCallable<{ pergunta: string; conversaId?: string }, { conversaId: string; titulo: string; mensagem: MensagemAssistente }>(
    fns(), 'finAssistentePerguntar', { timeout: 310_000 }
  );
  return (await fn({ pergunta, ...(conversaId ? { conversaId } : {}) })).data;
}

export async function listarConversas() {
  const fn = httpsCallable<Record<string, never>, { conversas: ConversaResumo[] }>(fns(), 'finAssistenteConversas');
  return (await fn({})).data.conversas;
}

export async function abrirConversa(id: string) {
  const fn = httpsCallable<{ id: string }, { id: string; titulo: string; mensagens: MensagemAssistente[] }>(fns(), 'finAssistenteConversa');
  return (await fn({ id })).data;
}

export async function excluirConversa(id: string) {
  const fn = httpsCallable<{ id: string }, { ok: boolean }>(fns(), 'finAssistenteExcluir');
  await fn({ id });
}
