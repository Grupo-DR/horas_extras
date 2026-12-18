import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Loader2,
  MessageSquarePlus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  abrirConversa,
  ConsultaAssistente,
  ConversaResumo,
  excluirConversa,
  listarConversas,
  MensagemAssistente,
  perguntarAssistente,
} from "../services/finAssistenteService";
import { GraficoAssistente } from "../components/GraficoAssistente";

const SUGESTOES = [
  "Quais contas tiveram os maiores desvios em relação ao Budget no centro de custo 3044.02?",
  "Qual foi o gasto com alimentação em outubro no centro de custo 3018.06? Quais os principais fornecedores?",
  "Qual o centro de custo mais ofensivo e qual desvio está provocando isso?",
  "Traga os 10 maiores fornecedores do ano, com um gráfico.",
];

const ROTULO_FERRAMENTA: Record<string, string> = {
  buscar_centros_custo: "Busca de centros de custo",
  buscar_contas: "Busca de contas",
  resultado_dre: "DRE",
  desvios_por_conta: "Desvios por conta",
  ranking_centros_custo: "Ranking de centros de custo",
  fornecedores: "Fornecedores",
  lancamentos: "Lançamentos do razão",
};

const ETAPAS_ESPERA = [
  "Entendendo a pergunta…",
  "Consultando a base financeira…",
  "Cruzando os números…",
  "Escrevendo a resposta…",
];

const fmtArgs = (args: Record<string, unknown>) =>
  Object.entries(args)
    .filter(
      ([, v]) =>
        v !== undefined &&
        v !== null &&
        !(Array.isArray(v) && v.length === 0) &&
        v !== "",
    )
    .map(
      ([k, v]) =>
        `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.join(", ") : String(v)}`,
    )
    .join(" · ");

const Consultas: React.FC<{ consultas: ConsultaAssistente[] }> = ({
  consultas,
}) => {
  const [aberto, setAberto] = useState(false);
  if (consultas.length === 0) return null;
  return (
    <div className="mt-3 border-t border-slate-100 pt-2">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
      >
        {aberto ? (
          <ChevronDown className="h-3 w-3" />
        ) : (
          <ChevronRight className="h-3 w-3" />
        )}
        <Database className="h-3 w-3" /> Como cheguei aqui ({consultas.length}{" "}
        consulta{consultas.length > 1 ? "s" : ""})
      </button>
      {aberto && (
        <ol className="mt-1.5 space-y-1 pl-4 text-[11px] text-slate-500">
          {consultas.map((c, i) => (
            <li key={i} className="list-decimal">
              <span
                className={`font-semibold ${c.ok ? "text-slate-700" : "text-rose-600"}`}
              >
                {ROTULO_FERRAMENTA[c.ferramenta] ?? c.ferramenta}
              </span>
              {fmtArgs(c.args) && <span> — {fmtArgs(c.args)}</span>}
              <span className="text-slate-400"> → {c.resumo}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

/** Nas tabelas o texto pode quebrar linha, mas "R$ 1.234,56" e "-12,3 %" ficam inteiros. */
const semQuebraNoValor = (children: React.ReactNode): React.ReactNode =>
  React.Children.map(children, (c) =>
    typeof c === "string"
      ? c
          .replace(/(R\$|-|−)\s+(?=[\d(R])/g, "$1\u00a0")
          .replace(/\s+%/g, "\u00a0%")
      : c,
  );

// Fora do componente: com objetos/funções novos a cada render, o react-markdown recriaria os elementos
// (e o gráfico recomeçaria a animação a cada tecla digitada no campo de pergunta).
const PLUGINS_MD = [remarkGfm];
const COMPONENTES_MD: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="mb-2 list-disc space-y-0.5 pl-5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 list-decimal space-y-0.5 pl-5">{children}</ol>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-slate-900">{children}</strong>
  ),
  h1: ({ children }) => (
    <h3 className="mb-1.5 mt-2 text-sm font-bold text-slate-900">{children}</h3>
  ),
  h2: ({ children }) => (
    <h3 className="mb-1.5 mt-2 text-sm font-bold text-slate-900">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mb-1 mt-2 text-[13px] font-bold text-slate-900">
      {children}
    </h4>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-t border-slate-100 px-2.5 py-1.5 align-top tabular-nums">
      {semQuebraNoValor(children)}
    </td>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    if (className?.includes("language-grafico"))
      return <GraficoAssistente json={String(children ?? "")} />;
    if (className)
      return (
        <pre className="my-2 overflow-x-auto rounded-lg bg-slate-50 p-3 font-mono text-[12px] text-slate-700">
          <code>{children}</code>
        </pre>
      );
    return (
      <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px]">
        {children}
      </code>
    );
  },
};

/** Memo: as respostas já exibidas não se redesenham enquanto o usuário digita. */
const Markdown = React.memo<{ texto: string }>(({ texto }) => (
  <div className="text-[13px] leading-relaxed text-slate-800">
    <ReactMarkdown remarkPlugins={PLUGINS_MD} components={COMPONENTES_MD}>
      {texto}
    </ReactMarkdown>
  </div>
));
Markdown.displayName = "Markdown";

/** Assistente IA do Financeiro: chat que consulta o lakehouse por ferramentas (sem SQL livre). */
export const AssistentePage: React.FC = () => {
  const [conversas, setConversas] = useState<ConversaResumo[]>([]);
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<MensagemAssistente[]>([]);
  const [pergunta, setPergunta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [etapa, setEtapa] = useState(0);
  const [carregandoConversa, setCarregandoConversa] = useState(false);
  const [copiado, setCopiado] = useState<number | null>(null);
  const fimRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);

  const recarregarLista = useCallback(async () => {
    try {
      setConversas(await listarConversas());
    } catch (err) {
      console.error("[Assistente] listar conversas", err);
    }
  }, []);

  useEffect(() => {
    void recarregarLista();
  }, [recarregarLista]);
  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensagens, enviando]);
  useEffect(() => {
    if (!enviando) return;
    setEtapa(0);
    const t = setInterval(
      () => setEtapa((e) => Math.min(e + 1, ETAPAS_ESPERA.length - 1)),
      6000,
    );
    return () => clearInterval(t);
  }, [enviando]);

  const novaConversa = () => {
    if (enviando) return;
    setConversaId(null);
    setMensagens([]);
    campoRef.current?.focus();
  };

  const abrir = async (id: string) => {
    if (enviando || id === conversaId) return;
    setCarregandoConversa(true);
    try {
      const c = await abrirConversa(id);
      setConversaId(c.id);
      setMensagens(c.mensagens);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Não foi possível abrir a conversa.",
      );
    } finally {
      setCarregandoConversa(false);
    }
  };

  const excluir = async (id: string) => {
    if (!window.confirm("Apagar esta conversa?")) return;
    try {
      await excluirConversa(id);
      if (id === conversaId) novaConversa();
      setConversas((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Não foi possível apagar.",
      );
    }
  };

  const enviar = async (texto?: string) => {
    const q = (texto ?? pergunta).trim();
    if (!q || enviando) return;
    setPergunta("");
    setMensagens((prev) => [
      ...prev,
      { papel: "usuario", texto: q, em: new Date().toISOString() },
    ]);
    setEnviando(true);
    try {
      const r = await perguntarAssistente(q, conversaId);
      setConversaId(r.conversaId);
      setMensagens((prev) => [...prev, r.mensagem]);
      void recarregarLista();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Não foi possível falar com o Assistente.";
      setMensagens((prev) => [
        ...prev,
        {
          papel: "assistente",
          texto: `⚠️ ${msg}`,
          em: new Date().toISOString(),
        },
      ]);
    } finally {
      setEnviando(false);
      campoRef.current?.focus();
    }
  };

  const copiar = async (i: number, texto: string) => {
    await navigator.clipboard.writeText(texto);
    setCopiado(i);
    setTimeout(() => setCopiado(null), 1500);
  };

  return (
    <div className="flex h-[calc(100vh-125px)] min-h-[520px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Conversas */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 md:flex">
        <div className="p-3">
          <button
            type="button"
            onClick={novaConversa}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0b1d4f] px-3 py-2 text-xs font-semibold text-white hover:bg-[#132c70]"
          >
            <MessageSquarePlus className="h-4 w-4" /> Nova conversa
          </button>
        </div>
        <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          {conversas.length === 0 && (
            <p className="px-2 py-4 text-center text-[11px] text-slate-400">
              Nenhuma conversa ainda.
            </p>
          )}
          {conversas.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs ${c.id === conversaId ? "bg-white font-semibold text-[#0b1d4f] shadow-sm" : "text-slate-600 hover:bg-white/80"}`}
            >
              <button
                type="button"
                onClick={() => void abrir(c.id)}
                className="min-w-0 flex-1 truncate text-left"
                title={c.titulo}
              >
                {c.titulo}
              </button>
              <button
                type="button"
                onClick={() => void excluir(c.id)}
                className="shrink-0 rounded p-0.5 text-slate-300 opacity-0 hover:text-rose-600 group-hover:opacity-100"
                title="Apagar conversa"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Chat */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-8">
          {carregandoConversa ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            </div>
          ) : mensagens.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0b1d4f] to-blue-600 text-white">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Assistente Financeiro
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Pergunte sobre resultado, desvios, centros de custo, contas e
                fornecedores. As respostas usam os mesmos números das telas do
                Financeiro, e cada uma mostra as consultas feitas.
              </p>
              <div className="mt-5 grid w-full gap-2 sm:grid-cols-2">
                {SUGESTOES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void enviar(s)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-xs text-slate-700 transition hover:border-[#0b1d4f]/40 hover:bg-blue-50/40"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-6xl space-y-5">
              {mensagens.map((m, i) =>
                m.papel === "usuario" ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#0b1d4f] px-4 py-2.5 text-[13px] text-white">
                      {m.texto}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="flex gap-3">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#0b1d4f]">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div className="group min-w-0 flex-1">
                      <Markdown texto={m.texto} />
                      <Consultas consultas={m.consultas ?? []} />
                      <button
                        type="button"
                        onClick={() => void copiar(i, m.texto)}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400 opacity-0 transition hover:text-slate-700 group-hover:opacity-100"
                      >
                        {copiado === i ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}{" "}
                        {copiado === i ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  </div>
                ),
              )}
              {enviando && (
                <div className="flex gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#0b1d4f]">
                    <Bot className="h-4 w-4" />
                  </div>
                  <p className="inline-flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />{" "}
                    {ETAPAS_ESPERA[etapa]}
                  </p>
                </div>
              )}
              <div ref={fimRef} />
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-6xl items-end gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-2 shadow-sm focus-within:border-[#0b1d4f] focus-within:ring-1 focus-within:ring-[#0b1d4f]/20">
            <textarea
              ref={campoRef}
              value={pergunta}
              onChange={(e) => setPergunta(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void enviar();
                }
              }}
              rows={Math.min(6, Math.max(1, pergunta.split("\n").length))}
              placeholder="Pergunte sobre o resultado, um centro de custo, uma conta ou um fornecedor…"
              className="max-h-40 flex-1 resize-none bg-transparent py-1 text-[13px] text-slate-800 outline-none placeholder:text-slate-400"
              disabled={enviando}
            />
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={!pergunta.trim() || enviando}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0b1d4f] text-white hover:bg-[#132c70] disabled:opacity-30"
              title="Enviar (Enter)"
            >
              {enviando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className="h-4 w-4" />
              )}
            </button>
          </div>
          <p className="mx-auto mt-1.5 max-w-6xl text-center text-[10px] text-slate-400">
            A IA pode errar na interpretação da pergunta: confira os filtros em
            "Como cheguei aqui". Shift+Enter quebra a linha.
          </p>
        </div>
      </section>
    </div>
  );
};
