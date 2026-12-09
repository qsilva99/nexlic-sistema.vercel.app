import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { getSupabaseClient } from "../lib/supabaseClient";
import { beginLongAiCall, safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  EditalChatCitation,
  EditalChatMessage,
  OfferAnalysisRecord,
  PncpFileDetail,
  PncpItemDetail,
  RadarOpportunity,
  Tender,
} from "../types";

interface EditalAskCopilotProps {
  contextKey: string;
  licitacaoId?: string;
  analiseId?: string;
  numeroPregao?: string;
  orgao?: string;
  editalText?: string;
  pdfBase64?: string;
  analysisRecord?: OfferAnalysisRecord | null;
  pncpSummary?: RadarOpportunity | Record<string, unknown> | null;
  pncpItems?: PncpItemDetail[];
  pncpFiles?: PncpFileDetail[];
  tender?: Tender | null;
  currentUserName?: string;
  apiFetch?: (
    input: string,
    init?: RequestInit & { skipForceLogoutOn401?: boolean }
  ) => Promise<Response>;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

const QUICK_QUESTIONS = [
  "Qual é o prazo de entrega e local de recebimento?",
  "Há exigência de atestado de capacidade técnica ou quantitativo mínimo?",
  "Permite marca equivalente ou exige amostra prévia?",
  "Qual o prazo de garantia e assistência técnica exigido?",
  "Quais são as condições de pagamento e multas por atraso?",
];

function storageKey(contextKey: string): string {
  return `nexlic_edital_chat_v1:${contextKey || "default"}`;
}

function readLocalHistory(contextKey: string): EditalChatMessage[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(storageKey(contextKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EditalChatMessage[]) : [];
  } catch {
    return [];
  }
}

function writeLocalHistory(contextKey: string, list: EditalChatMessage[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(storageKey(contextKey), JSON.stringify(list.slice(-30)));
  } catch {
    // ignore storage quota errors
  }
}

export function EditalAskCopilot({
  contextKey,
  licitacaoId,
  analiseId,
  numeroPregao,
  orgao,
  editalText,
  pdfBase64,
  analysisRecord,
  pncpSummary,
  pncpItems,
  pncpFiles,
  tender,
  currentUserName = "Operador",
  apiFetch,
  onNotifyToast,
}: EditalAskCopilotProps) {
  const [messages, setMessages] = useState<EditalChatMessage[]>(() =>
    readLocalHistory(contextKey)
  );
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setMessages(readLocalHistory(contextKey));
    setErrorMsg("");

    const client = getSupabaseClient();
    if (!client || !contextKey) return;
    let mounted = true;
    void client
      .from("edital_chat_mensagens")
      .select("id, context_key, pergunta, resposta, citacoes, nao_consta, model_used, criado_por, created_at")
      .eq("context_key", contextKey)
      .order("created_at", { ascending: true })
      .limit(25)
      .then(({ data, error }) => {
        if (!mounted || error || !Array.isArray(data) || data.length === 0) return;
        const mapped: EditalChatMessage[] = data.map((row) => ({
          id: String(row.id),
          contextKey: String(row.context_key || contextKey),
          pergunta: String(row.pergunta || ""),
          resposta: String(row.resposta || ""),
          citacoes: Array.isArray(row.citacoes)
            ? (row.citacoes as EditalChatCitation[])
            : [],
          naoConsta: Boolean(row.nao_consta),
          modelUsed: row.model_used ? String(row.model_used) : undefined,
          criadoPor: String(row.criado_por || "Operador"),
          criadoEm: String(row.created_at || new Date().toISOString()),
        }));
        setMessages((prev) => {
          if (prev.length >= mapped.length) return prev;
          writeLocalHistory(contextKey, mapped);
          return mapped;
        });
      });

    return () => {
      mounted = false;
    };
  }, [contextKey]);

  const hasContextAvailable = useMemo(() => {
    return Boolean(
      (editalText && editalText.trim().length > 0) ||
        (pdfBase64 && pdfBase64.trim().length > 0) ||
        analysisRecord ||
        pncpSummary ||
        (pncpItems && pncpItems.length > 0) ||
        tender
    );
  }, [analysisRecord, editalText, pdfBase64, pncpItems, pncpSummary, tender]);

  const askEdital = async (rawQuestion: string) => {
    const cleanQ = rawQuestion.trim();
    if (cleanQ.length < 3) {
      setErrorMsg("Digite uma pergunta com pelo menos 3 caracteres.");
      return;
    }
    if (!hasContextAvailable) {
      setErrorMsg(
        "Anexe um PDF, cole o texto do edital ou carregue uma análise/ficha PNCP para perguntar."
      );
      return;
    }
    if (!apiFetch) {
      setErrorMsg("Sessão de API indisponível no momento.");
      return;
    }

    setLoading(true);
    setErrorMsg("");

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 70_000);
    const endLongAi = beginLongAiCall();
    try {
      const res = await apiFetch("/api/edital/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        skipForceLogoutOn401: true,
        body: JSON.stringify({
          question: cleanQ,
          contextKey,
          licitacaoId,
          analiseId,
          numeroPregao,
          orgao,
          editalText: editalText || undefined,
          pdfBase64: pdfBase64 || undefined,
          analysisRecord: analysisRecord || undefined,
          pncpSummary: pncpSummary || undefined,
          pncpItems: pncpItems && pncpItems.length > 0 ? pncpItems : undefined,
          pncpFiles: pncpFiles && pncpFiles.length > 0 ? pncpFiles : undefined,
          tender: tender || undefined,
          history: messages.slice(-6).map((m) => ({
            pergunta: m.pergunta,
            resposta: m.resposta,
          })),
        }),
      });

      const data = await safeParseApiResponse<{
        pergunta: string;
        resposta: string;
        citacoes?: EditalChatCitation[];
        naoConsta?: boolean;
        modelUsed?: string;
        error?: string;
      }>(res, { defaultError: "Falha ao consultar o Copiloto do Edital." });

      const entry: EditalChatMessage = {
        id: `edmsg-${crypto.randomUUID()}`,
        contextKey,
        pergunta: data.pergunta || cleanQ,
        resposta: data.resposta,
        citacoes: Array.isArray(data.citacoes) ? data.citacoes : [],
        naoConsta: Boolean(data.naoConsta),
        modelUsed: data.modelUsed,
        criadoPor: currentUserName,
        criadoEm: new Date().toISOString(),
      };

      setMessages((prev) => {
        const next = [...prev, entry];
        writeLocalHistory(contextKey, next);
        return next;
      });
      setQuestion("");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao processar pergunta no edital.";
      setErrorMsg(msg);
      onNotifyToast?.(msg, "error");
    } finally {
      window.clearTimeout(timeoutId);
      endLongAi();
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askEdital(question);
  };

  const handleClearHistory = () => {
    setMessages([]);
    writeLocalHistory(contextKey, []);
    onNotifyToast?.("Histórico local de perguntas limpo.", "info");
  };

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#041128] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#0077FF]" />
            Copiloto &ldquo;Pergunte ao Edital&rdquo; (Citações Exatas)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Respostas estritamente ancoradas no texto, PDF ou dados oficiais carregados — cita cláusula/página ou informa quando não consta.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleClearHistory}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Limpar histórico
          </button>
        )}
      </div>

      {/* Perguntas rápidas */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading || !hasContextAvailable}
            onClick={() => void askEdital(q)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-[11px] font-semibold text-slate-700 hover:text-[#005FCC] transition cursor-pointer disabled:opacity-50 text-left"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Histórico */}
      {messages.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-500 space-y-1">
          <MessageSquareText className="w-5 h-5 text-slate-400 mx-auto" />
          <p className="font-semibold text-slate-700">
            Faça uma pergunta sobre exigências, prazos, amostras, atestados ou garantia.
          </p>
          <p className="text-[11px]">
            {pdfBase64 || editalText
              ? "Documento completo carregado na memória para leitura com referência de cláusula/página."
              : "Usando resumo/itens disponíveis. Para respostas sobre cláusulas internas do TR, anexe o PDF ou cole o texto."}
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-bold text-[#041128]">
                  <span className="text-[#0077FF] mr-1.5">P:</span>
                  {msg.pergunta}
                </p>
                <span className="text-[10px] text-slate-400 whitespace-nowrap tabular-nums">
                  {msg.criadoPor}
                </span>
              </div>

              <div
                className={`rounded-lg border p-3 leading-relaxed ${
                  msg.naoConsta
                    ? "bg-amber-50 border-amber-200 text-amber-950"
                    : "bg-white border-slate-200 text-slate-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-bold text-[11px] uppercase tracking-wide text-slate-500">
                    {msg.naoConsta ? "Ausência Confirmada" : "Resposta Ancorada no Edital"}
                  </span>
                  {msg.naoConsta && (
                    <span className="px-2 py-0.5 rounded border border-amber-300 bg-amber-100 text-amber-900 font-bold text-[10px]">
                      Não consta no edital
                    </span>
                  )}
                </div>
                <p className="whitespace-pre-line">{msg.resposta}</p>
              </div>

              {msg.citacoes && msg.citacoes.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-[#005FCC]" />
                    Trechos e Cláusulas Citadas ({msg.citacoes.length})
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {msg.citacoes.map((cit, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-blue-200 bg-blue-50/50 p-2.5 text-[11px]"
                      >
                        <strong className="text-[#041128] block mb-0.5">
                          {cit.clausulaOuPagina}
                        </strong>
                        <p className="text-slate-700 italic">&ldquo;{cit.trecho}&rdquo;</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Form de pergunta */}
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2 text-xs">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
          placeholder="Pergunte sobre prazo de entrega, amostra, balanço, garantia, atestado..."
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
        />
        <button
          type="submit"
          disabled={loading || !question.trim() || !hasContextAvailable}
          className="px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-55 cursor-pointer whitespace-nowrap"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#00D4AA]" />
          ) : (
            <Send className="w-3.5 h-3.5 text-[#00D4AA]" />
          )}
          {loading ? "Consultando Edital..." : "Perguntar ao Edital"}
        </button>
      </form>
    </div>
  );
}
