import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileSearch,
  FileText,
  GitCompare,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Package,
  Printer,
  Quote,
  RotateCcw,
  ScanText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import { EditalAskCopilot } from "./EditalAskCopilot";
import { extractReadableTextFromUploadFile } from "../lib/docxTextReader";
import {
  compareEditalVsPortalDescriptions,
  evaluateEditalCrossCheck,
} from "../lib/editalCrossCheck";
import { printElementById } from "../lib/printArea";
import {
  AI_LONG_PROCESSING_HINT,
  beginLongAiCall,
  safeParseApiResponse,
} from "../lib/safeApiFetch";
import type {
  ActiveRole,
  ComplianceDoc,
  EditalPortalDivergenceRow,
  FinancialRecord,
  InventoryItem,
  OfferAnalysisRecord,
  OfferAnalysisVerdict,
  RankedEditalLot,
  Supplier,
  Tender,
} from "../types";

type AnalyzerActionMode = "completa" | "resumo" | "viabilidade" | "checklist";

interface OfferAnalyzerViewProps {
  tenders: Tender[];
  financialRecords: FinancialRecord[];
  activeRole: ActiveRole;
  currentUserName: string;
  analyses: OfferAnalysisRecord[];
  complianceDocs?: ComplianceDoc[];
  inventory?: InventoryItem[];
  suppliers?: Supplier[];
  getApiAuthHeaders: (forceRefresh?: boolean) => Promise<Record<string, string>>;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onSaveAnalysis: (record: OfferAnalysisRecord) => Promise<void> | void;
  onDeleteAnalysis: (analysisId: string) => Promise<void> | void;
  onImportOfferAsTender: (analysis: OfferAnalysisRecord) => Promise<string | null> | string | null;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  onNotifyToast?: (message: string, type: "success" | "error" | "info") => void;
}

function tokenizePortuguese(text: string): Set<string> {
  const stopwords = new Set([
    "de",
    "da",
    "do",
    "dos",
    "das",
    "para",
    "com",
    "sem",
    "por",
    "em",
    "no",
    "na",
    "nos",
    "nas",
    "e",
    "ou",
    "a",
    "o",
    "as",
    "os",
    "um",
    "uma",
    "ao",
    "aos",
    "aquisicao",
    "fornecimento",
    "contratacao",
    "registro",
    "preco",
    "precos",
    "prefeitura",
    "municipal",
    "secretaria",
  ]);
  const clean = (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopwords.has(w));
  return new Set(clean);
}

function computeSimilarityPercent(aText: string, bText: string): number {
  const a = tokenizePortuguese(aText);
  const b = tokenizePortuguese(bText);
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter += 1;
  }
  const union = a.size + b.size - inter;
  if (union <= 0) return 0;
  return Math.round((inter / union) * 100);
}

function getVerdictStyle(verdict: OfferAnalysisVerdict) {
  if (verdict === "SIM") {
    return {
      container: "bg-emerald-50 border-emerald-300 text-emerald-950",
      badge: "bg-emerald-600 text-white",
    };
  }
  if (verdict === "NÃO RECOMENDADO") {
    return {
      container: "bg-rose-50 border-rose-300 text-rose-950",
      badge: "bg-rose-600 text-white",
    };
  }
  return {
    container: "bg-amber-50 border-amber-300 text-amber-950",
    badge: "bg-amber-600 text-white",
  };
}

export function OfferAnalyzerView({
  tenders,
  financialRecords,
  activeRole,
  currentUserName,
  analyses,
  complianceDocs = [],
  inventory = [],
  suppliers = [],
  getApiAuthHeaders,
  apiFetch,
  onSaveAnalysis,
  onDeleteAnalysis,
  onImportOfferAsTender,
  onOpenPriceBankLookup,
  onNotifyToast,
}: OfferAnalyzerViewProps) {
  const [sourceMode, setSourceMode] = useState<"texto" | "pdf" | "pncp">("texto");
  const [rawText, setRawText] = useState("");
  const [pdfFileName, setPdfFileName] = useState("");
  const [pdfBase64, setPdfBase64] = useState("");
  const [imageBase64, setImageBase64] = useState("");
  const [uploadMimeType, setUploadMimeType] = useState("");
  const [pncpInput, setPncpInput] = useState("");
  const [pncpPreview, setPncpPreview] = useState<{
    numeroControlePNCP: string;
    orgao: string;
    uf: string;
    municipio: string;
    objeto: string;
    modalidade: string;
    valorEstimado: number;
    dataSessao: string;
    linkPncp: string;
    itens: Array<{
      numero: number;
      descricao: string;
      unidade: string;
      qtd: number;
      valorUnitarioEstimado: number;
      valorTotalEstimado: number;
    }>;
  } | null>(null);
  const [loadingPncp, setLoadingPncp] = useState(false);
  const [pdfReading, setPdfReading] = useState(false);
  const [analyzingMode, setAnalyzingMode] = useState<AnalyzerActionMode | null>(null);
  const [lastAttemptedMode, setLastAttemptedMode] = useState<AnalyzerActionMode>("completa");
  const [jobProgress, setJobProgress] = useState<{
    stage: string;
    progressPct: number;
    detailMessage?: string;
  } | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [activeAnalysis, setActiveAnalysis] = useState<OfferAnalysisRecord | null>(
    analyses[0] || null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forceReanalyze, setForceReanalyze] = useState(false);
  const [portalCompareText, setPortalCompareText] = useState("");
  const [aiCompareLoading, setAiCompareLoading] = useState(false);
  const [customDivergenceRows, setCustomDivergenceRows] = useState<
    EditalPortalDivergenceRow[] | null
  >(null);

  useEffect(() => {
    setCustomDivergenceRows(null);
  }, [activeAnalysis?.id]);

  const pollAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      pollAbortRef.current?.abort();
    };
  }, []);

  // Filtros do Histórico
  const [historySearch, setHistorySearch] = useState("");
  const [historyVerdictFilter, setHistoryVerdictFilter] = useState<"TODOS" | OfferAnalysisVerdict>(
    "TODOS"
  );

  const canViewFinancial = activeRole !== "tecnico";
  const analyzing = analyzingMode !== null;

  const formatAnalyzerError = (err: unknown, fallbackMsg: string): string => {
    if (err instanceof DOMException && err.name === "AbortError") {
      return "O envio ou a análise excedeu o tempo esperado ou foi interrompido. Tente novamente ou divida o PDF em partes menores.";
    }
    const raw = err instanceof Error ? err.message : String(err || "");
    if (!raw.trim()) return fallbackMsg;
    if (/failed to fetch|networkerror|load failed/i.test(raw)) {
      return "Falha de comunicação com o servidor ao enviar ou acompanhar o edital. Verifique sua conexão e tente novamente.";
    }
    return raw;
  };

  const handlePdfUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size <= 0) {
      setErrorMsg("O arquivo selecionado está vazio (0 bytes). Escolha um edital válido.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg("O arquivo do edital deve ter no máximo 10 MB. Envie um PDF menor ou cole apenas o texto principal.");
      return;
    }
    setErrorMsg(null);
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".docx") || lower.endsWith(".txt") || file.type === "text/plain") {
      setPdfReading(true);
      try {
        const extracted = await extractReadableTextFromUploadFile(file);
        if (!extracted || extracted.trim().length < 25) {
          setErrorMsg("Não foi possível extrair texto suficiente deste arquivo DOCX/TXT.");
          return;
        }
        setRawText(extracted);
        setPdfFileName(file.name);
        setPdfBase64("");
        setImageBase64("");
        setUploadMimeType("");
        setSourceMode("texto");
        onNotifyToast?.(`Texto extraído de "${file.name}" e carregado para análise.`, "success");
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Falha ao ler arquivo DOCX/TXT.");
      } finally {
        setPdfReading(false);
      }
      return;
    }

    const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
    const isImage =
      file.type.startsWith("image/") ||
      lower.endsWith(".png") ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".webp");

    if (!isPdf && !isImage) {
      setErrorMsg("Tipo de arquivo não suportado. Envie PDF, PNG, JPG, WEBP, DOCX ou TXT.");
      return;
    }

    setPdfReading(true);
    setPdfFileName(file.name);
    setPdfBase64("");
    setImageBase64("");
    const inferredMime =
      file.type ||
      (lower.endsWith(".png")
        ? "image/png"
        : lower.endsWith(".webp")
          ? "image/webp"
          : isImage
            ? "image/jpeg"
            : "application/pdf");
    setUploadMimeType(inferredMime);

    const reader = new FileReader();
    reader.onload = () => {
      const encoded = typeof reader.result === "string" ? reader.result : "";
      setPdfReading(false);
      if (!encoded || !encoded.includes(",")) {
        setPdfFileName("");
        setPdfBase64("");
        setImageBase64("");
        setErrorMsg("Não foi possível ler o conteúdo do arquivo selecionado. Tente reexportar o arquivo.");
        return;
      }
      if (isImage) {
        setImageBase64(encoded);
      } else {
        setPdfBase64(encoded);
      }
    };
    reader.onerror = () => {
      setPdfReading(false);
      setPdfFileName("");
      setPdfBase64("");
      setImageBase64("");
      setErrorMsg("Falha ao ler o arquivo do dispositivo. Verifique permissões ou se o arquivo não está corrompido.");
    };
    reader.onabort = () => {
      setPdfReading(false);
      setPdfFileName("");
      setPdfBase64("");
      setImageBase64("");
      setErrorMsg("A leitura do arquivo foi interrompida.");
    };
    reader.readAsDataURL(file);
  };

  const doApiFetch = async (url: string, init: RequestInit = {}) => {
    if (apiFetch) return apiFetch(url, init);
    const headers = await getApiAuthHeaders(false);
    if (!headers.Authorization) {
      throw new Error("Sessão Supabase expirada. Faça login novamente.");
    }
    return fetch(url, {
      ...init,
      headers: { ...(init.headers || {}), ...headers },
    });
  };

  const handleFetchPncpSummary = async () => {
    if (!pncpInput.trim()) return;
    setLoadingPncp(true);
    setErrorMsg(null);
    try {
      const resp = await doApiFetch(
        `/api/pncp/purchase-summary?q=${encodeURIComponent(pncpInput.trim())}`
      );
      const parsed = await safeParseApiResponse<NonNullable<typeof pncpPreview>>(resp, {
        defaultError: "Falha ao consultar PNCP.",
      });
      setPncpPreview(parsed);
    } catch (err) {
      setErrorMsg(formatAnalyzerError(err, "Erro ao consultar PNCP."));
    } finally {
      setLoadingPncp(false);
    }
  };

  const runAnalysisWithMode = async (mode: AnalyzerActionMode) => {
    setErrorMsg(null);

    if (pdfReading) {
      setErrorMsg("Aguarde concluir o carregamento do arquivo PDF antes de analisar.");
      return;
    }

    const hasInputForMode =
      (sourceMode === "texto" && rawText.trim().length >= 25) ||
      (sourceMode === "pdf" && Boolean(pdfBase64 || imageBase64)) ||
      (sourceMode === "pncp" && Boolean(pncpInput.trim()));

    if (!hasInputForMode) {
      if (sourceMode === "texto") {
        setErrorMsg("Cole pelo menos um trecho descritivo do edital ou aviso de contratação (mín. 25 caracteres).");
      } else if (sourceMode === "pdf") {
        setErrorMsg("Selecione um PDF (inclusive escaneado) ou imagem (PNG/JPG/WEBP) do edital antes de analisar.");
      } else {
        setErrorMsg("Informe o link do PNCP ou o número de controle PNCP.");
      }
      return;
    }

    // Reutiliza extração/análise já salva no histórico quando disponível (sem chamar a IA novamente)
    if (!forceReanalyze) {
      const normalizedControl = (pncpPreview?.numeroControlePNCP || pncpInput).trim().toLowerCase();
      const reusable = analyses.find((saved) => {
        const modeCompatible =
          saved.actionMode === mode ||
          saved.actionMode === "completa" ||
          (mode === "checklist" && saved.exigencias.length > 0);
        if (!modeCompatible) return false;
        if (sourceMode === "pncp" && normalizedControl) {
          return (
            (saved.pncpControl && saved.pncpControl.trim().toLowerCase() === normalizedControl) ||
            (saved.pncpUrl && saved.pncpUrl.trim().toLowerCase() === normalizedControl)
          );
        }
        if (sourceMode === "texto" && pncpPreview?.objeto) {
          return saved.objeto.trim().toLowerCase() === pncpPreview.objeto.trim().toLowerCase();
        }
        if (sourceMode === "pdf" && pdfFileName) {
          return saved.numeroPregao === pdfFileName && saved.sourceType === "pdf";
        }
        return false;
      });
      if (reusable) {
        setActiveAnalysis(reusable);
        onNotifyToast?.(
          "Reutilizando extração/análise já salva anteriormente (sem nova chamada à IA).",
          "info"
        );
        return;
      }
    }

    setLastAttemptedMode(mode);
    setAnalyzingMode(mode);
    setJobProgress({
      stage: sourceMode === "pdf" ? "lendo PDF" : "analisando",
      progressPct: 8,
      detailMessage:
        sourceMode === "pdf"
          ? "Enviando PDF e iniciando leitura no servidor..."
          : "Iniciando análise do edital com IA...",
    });

    pollAbortRef.current?.abort();
    const jobController = new AbortController();
    pollAbortRef.current = jobController;
    const endLongAi = beginLongAiCall();

    try {
      let summary = pncpPreview;

      if (sourceMode === "pncp" && !summary) {
        const sumResp = await doApiFetch(
          `/api/pncp/purchase-summary?q=${encodeURIComponent(pncpInput.trim())}`
        );
        const sumParsed = await safeParseApiResponse<NonNullable<typeof pncpPreview>>(sumResp, {
          defaultError: "Não foi possível carregar dados do PNCP.",
        });
        summary = sumParsed;
        setPncpPreview(sumParsed);
      }

      // Contexto operacional resumido (sem segredos ou dados financeiros sensíveis)
      const companyContextSummary = {
        estoqueCategorias: Array.from(new Set(inventory.map((i) => i.categoria))).slice(0, 12),
        estoqueItensAmostra: inventory.slice(0, 35).map((i) => ({
          sku: i.sku,
          nome: i.nome,
          qtd: i.quantidadeAtual,
          unidade: i.unidade,
        })),
        fornecedoresAmostra: suppliers.slice(0, 20).map((s) => ({
          nome: s.nomeFantasia || s.razaoSocial,
          categoria: s.categoria,
          produtos: (s.produtos || []).slice(0, 8).map((p) => p.nome),
        })),
        documentosCofre: complianceDocs.map((d) => ({
          nome: d.nome,
          categoria: d.categoria,
          validade: d.validade || "Sem validade",
          temArquivo: Boolean(d.arquivoNome || d.arquivoPath || d.arquivoDataUrl),
        })),
      };

      const payload =
        sourceMode === "pncp"
          ? {
              sourceType: "pncp",
              actionMode: mode,
              pncpSummary: summary,
              texto: rawText.trim() || undefined,
              companyContextSummary,
            }
          : sourceMode === "pdf"
            ? imageBase64
              ? {
                  sourceType: "imagem",
                  actionMode: mode,
                  imageBase64,
                  imageMimeType: uploadMimeType || "image/png",
                  fileName: pdfFileName,
                  companyContextSummary,
                }
              : {
                  sourceType: "pdf",
                  actionMode: mode,
                  pdfBase64,
                  fileName: pdfFileName,
                  companyContextSummary,
                }
            : {
                sourceType: "texto",
                actionMode: mode,
                texto: rawText.trim(),
                companyContextSummary,
              };

      const startTimer = window.setTimeout(() => jobController.abort(), 60_000);
      let resp: Response;
      try {
        resp = await doApiFetch("/api/offer-analyzer/analyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: jobController.signal,
        });
      } finally {
        window.clearTimeout(startTimer);
      }

      const initialParsed = await safeParseApiResponse<{
        jobId?: string;
        status?: "queued" | "running" | "completed" | "failed";
        stage?: string;
        progressPct?: number;
        detailMessage?: string;
        analysis?: Record<string, unknown>;
        error?: string;
      }>(resp, {
        defaultError: "Falha ao iniciar análise do edital no servidor de IA.",
      });

      let resolvedAnalysis = initialParsed.analysis;

      if (!resolvedAnalysis && initialParsed.jobId) {
        const jobId = initialParsed.jobId;
        const pollDeadline = Date.now() + 5 * 60 * 1000;
        let transientPollErrors = 0;

        setJobProgress({
          stage: initialParsed.stage || "lendo PDF",
          progressPct: Number(initialParsed.progressPct) || 12,
          detailMessage: initialParsed.detailMessage || "Processando análise em segundo plano...",
        });

        while (!resolvedAnalysis) {
          if (jobController.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }
          if (Date.now() > pollDeadline) {
            throw new Error(
              "A análise do edital excedeu 5 minutos em fila. Tente dividir o PDF ou enviar apenas o Termo de Referência."
            );
          }

          await new Promise<void>((resolve, reject) => {
            const t = window.setTimeout(() => {
              jobController.signal.removeEventListener("abort", onAbort);
              resolve();
            }, 2500);
            const onAbort = () => {
              window.clearTimeout(t);
              reject(new DOMException("Aborted", "AbortError"));
            };
            jobController.signal.addEventListener("abort", onAbort, { once: true });
          });

          let statusResp: Response;
          try {
            statusResp = await doApiFetch(`/api/ai/jobs/${encodeURIComponent(jobId)}`, {
              signal: jobController.signal,
            });
          } catch (netErr) {
            if (netErr instanceof DOMException && netErr.name === "AbortError") throw netErr;
            transientPollErrors += 1;
            if (transientPollErrors >= 4) {
              throw netErr;
            }
            continue;
          }

          if (statusResp.status >= 500 && transientPollErrors < 3) {
            transientPollErrors += 1;
            continue;
          }
          transientPollErrors = 0;

          const statusParsed = await safeParseApiResponse<{
            jobId: string;
            status: "queued" | "running" | "completed" | "failed";
            stage?: string;
            progressPct?: number;
            detailMessage?: string;
            analysis?: Record<string, unknown>;
            error?: string;
          }>(statusResp, {
            defaultError: "Falha ao consultar o andamento da análise no servidor.",
          });

          setJobProgress({
            stage: statusParsed.stage || "analisando",
            progressPct: Number(statusParsed.progressPct) || 40,
            detailMessage: statusParsed.detailMessage,
          });

          if (statusParsed.status === "failed") {
            throw new Error(statusParsed.error || "Não foi possível concluir a análise do edital.");
          }
          if (statusParsed.status === "completed") {
            resolvedAnalysis = statusParsed.analysis;
            if (!resolvedAnalysis) {
              throw new Error("A IA concluiu o processamento, mas retornou resposta incompleta. Tente de novo.");
            }
          }
        }
      }

      if (!resolvedAnalysis) {
        throw new Error("A IA devolveu uma resposta incompleta. Tente de novo.");
      }

      const a = resolvedAnalysis;
      const resolvedSourceType: OfferAnalysisRecord["sourceType"] =
        sourceMode === "pdf" && imageBase64 ? "imagem" : sourceMode;
      const record: OfferAnalysisRecord = {
        id: `offer-${Date.now()}`,
        createdAt: new Date().toISOString(),
        createdBy: currentUserName,
        sourceType: resolvedSourceType,
        actionMode: mode,
        pncpControl: summary?.numeroControlePNCP,
        pncpUrl: summary?.linkPncp,
        numeroPregao: String(a.numeroPregao || summary?.numeroControlePNCP || "Análise Avulsa"),
        numeroProcesso: a.numeroProcesso ? String(a.numeroProcesso) : "",
        portalDisputa: a.portalDisputa ? String(a.portalDisputa) : "",
        orgao: String(a.orgao || summary?.orgao || "Órgão Público"),
        uf: String(a.uf || summary?.uf || ""),
        municipio: String(a.municipio || summary?.municipio || ""),
        objeto: String(a.objeto || summary?.objeto || ""),
        modalidade: String(a.modalidade || summary?.modalidade || "Pregão / Dispensa"),
        criterioJulgamento: String(a.criterioJulgamento || "Menor Preço por Item"),
        valorEstimado: Number(a.valorEstimado) || Number(summary?.valorEstimado) || 0,
        dataAberturaProposta: a.dataAberturaProposta ? String(a.dataAberturaProposta) : "",
        dataSessao: String(a.dataSessao || summary?.dataSessao || ""),
        prazoImpugnacao: a.prazoImpugnacao ? String(a.prazoImpugnacao) : "",
        localEntrega: a.localEntrega ? String(a.localEntrega) : "",
        prazoEntrega: a.prazoEntrega ? String(a.prazoEntrega) : "",
        condicoesPagamento: a.condicoesPagamento ? String(a.condicoesPagamento) : "",
        vigenciaContrato: a.vigenciaContrato ? String(a.vigenciaContrato) : "",
        penalidades: a.penalidades ? String(a.penalidades) : "",
        resumoExecutivo: a.resumoExecutivo ? String(a.resumoExecutivo) : "",
        itens: Array.isArray(a.itens) ? (a.itens as OfferAnalysisRecord["itens"]) : [],
        exigencias: Array.isArray(a.exigencias)
          ? (a.exigencias as OfferAnalysisRecord["exigencias"])
          : [],
        garantiasAmostrasMarcas: a.garantiasAmostrasMarcas
          ? String(a.garantiasAmostrasMarcas)
          : "",
        exclusividadeMeEpp: a.exclusividadeMeEpp ? String(a.exclusividadeMeEpp) : "",
        riscos: Array.isArray(a.riscos) ? a.riscos.map(String) : [],
        clausulasRestritivas: Array.isArray(a.clausulasRestritivas)
          ? a.clausulasRestritivas.map(String)
          : [],
        multasPenalidades: Array.isArray(a.multasPenalidades)
          ? a.multasPenalidades.map(String)
          : [],
        camposIncertos: Array.isArray(a.camposIncertos)
          ? a.camposIncertos.map((item) =>
              typeof item === "string"
                ? { campo: "Conferência", motivo: item }
                : {
                    campo: String((item as { campo?: unknown }).campo || "Campo"),
                    motivo: String((item as { motivo?: unknown }).motivo || ""),
                    trecho: (item as { trecho?: unknown }).trecho
                      ? String((item as { trecho?: unknown }).trecho)
                      : undefined,
                  }
            )
          : [],
        citacoesFonte: Array.isArray(a.citacoesFonte)
          ? (a.citacoesFonte as OfferAnalysisRecord["citacoesFonte"])
          : [],
        dadosAusentes: Array.isArray(a.dadosAusentes) ? a.dadosAusentes.map(String) : [],
        veredito:
          a.veredito === "SIM" || a.veredito === "NÃO RECOMENDADO"
            ? (a.veredito as OfferAnalysisVerdict)
            : "AVALIAR COM CAUTELA",
        justificativaVeredito: String(a.justificativaVeredito || ""),
        vereditoTriage:
          a.vereditoTriage === "SIM" || a.vereditoTriage === "NÃO"
            ? (a.vereditoTriage as "SIM" | "NÃO")
            : a.veredito === "SIM"
              ? "SIM"
              : a.veredito === "NÃO RECOMENDADO"
                ? "NÃO"
                : undefined,
        ocrApplied: Boolean(a.ocrApplied),
        lotesRanqueados: Array.isArray(a.lotesRanqueados)
          ? (a.lotesRanqueados as RankedEditalLot[])
          : undefined,
        comparacaoPortal: Array.isArray(a.comparacaoPortal)
          ? (a.comparacaoPortal as EditalPortalDivergenceRow[])
          : undefined,
      };

      setActiveAnalysis(record);
      await onSaveAnalysis(record);
      const labelMap: Record<AnalyzerActionMode, string> = {
        completa: "Análise completa concluída e salva no histórico!",
        resumo: "Resumo estruturado do edital gerado e salvo!",
        viabilidade: "Análise de viabilidade cruzada concluída e salva!",
        checklist: "Checklist de habilitação extraído e cruzado com o Cofre!",
      };
      onNotifyToast?.(labelMap[mode], "success");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError" && pollAbortRef.current !== jobController) {
        return;
      }
      const msg = formatAnalyzerError(err, "Erro inesperado ao analisar oferta.");
      setErrorMsg(msg);
      onNotifyToast?.(msg, "error");
    } finally {
      endLongAi();
      if (pollAbortRef.current === jobController) {
        pollAbortRef.current = null;
      }
      setJobProgress(null);
      setAnalyzingMode(null);
    }
  };

  const handleRunAnalysis = async (e: FormEvent) => {
    e.preventDefault();
    await runAnalysisWithMode("completa");
  };

  // Cruzamento determinístico da análise ativa com Cofre Documental, Estoque e Fornecedores
  const crossCheck = useMemo(() => {
    if (!activeAnalysis) return null;
    return evaluateEditalCrossCheck(
      activeAnalysis.exigencias || [],
      activeAnalysis.itens || [],
      complianceDocs,
      inventory,
      suppliers,
      activeAnalysis.dataSessao
    );
  }, [activeAnalysis, complianceDocs, inventory, suppliers]);

  // Comparador de Similaridade vs licitações já cadastradas
  const similarTenders = useMemo(() => {
    if (!activeAnalysis) return [];
    const targetCorpus = `${activeAnalysis.objeto} ${activeAnalysis.itens
      .map((i) => i.descricao)
      .join(" ")}`;

    return tenders
      .map((t) => {
        const tenderCorpus = `${t.objeto} ${t.itens.map((i) => i.descricao).join(" ")}`;
        const score = computeSimilarityPercent(targetCorpus, tenderCorpus);
        const fin = canViewFinancial
          ? financialRecords.filter((f) => f.licitacaoId === t.id)
          : [];
        const totalVenda = fin.reduce((acc, r) => acc + (Number(r.valorVenda) || 0), 0);
        const totalCompra = fin.reduce(
          (acc, r) => acc + (Number(r.valorCompra) || 0) + (Number(r.freteTotal) || 0),
          0
        );
        const lucroReal = totalVenda > 0 ? totalVenda - totalCompra : 0;
        const unitBids = t.itens
          .map((i) => Number(i.meuLanceAtual) || Number(i.valorRef) || 0)
          .filter((v) => v > 0);
        const avgUnitBid =
          unitBids.length > 0 ? unitBids.reduce((a, b) => a + b, 0) / unitBids.length : 0;
        return {
          tender: t,
          similarity: score,
          lucroReal,
          avgUnitBid,
        };
      })
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 3);
  }, [activeAnalysis, tenders, financialRecords, canViewFinancial]);

  const suggestedPriceComparison = useMemo(() => {
    if (!activeAnalysis || similarTenders.length === 0) return null;
    const matchedBids = similarTenders
      .filter((s) => s.avgUnitBid > 0)
      .map((s) => s.avgUnitBid);
    if (matchedBids.length === 0) return null;
    const avgPast = matchedBids.reduce((a, b) => a + b, 0) / matchedBids.length;
    const suggestedRef = Number((avgPast * 1.03).toFixed(2));
    const minBid = Number((avgPast * 0.94).toFixed(2));
    return { avgPast, suggestedRef, minBid };
  }, [activeAnalysis, similarTenders]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return analyses.filter((item) => {
      if (historyVerdictFilter !== "TODOS" && item.veredito !== historyVerdictFilter) return false;
      if (!q) return true;
      return (
        item.orgao.toLowerCase().includes(q) ||
        (item.numeroPregao || "").toLowerCase().includes(q) ||
        item.objeto.toLowerCase().includes(q)
      );
    });
  }, [analyses, historySearch, historyVerdictFilter]);

  const handleImportClick = async (record: OfferAnalysisRecord) => {
    setImportingId(record.id);
    try {
      const tenderId = await onImportOfferAsTender(record);
      if (tenderId) {
        const updated: OfferAnalysisRecord = { ...record, importedTenderId: tenderId };
        setActiveAnalysis(updated);
        await onSaveAnalysis(updated);
      }
    } finally {
      setImportingId(null);
    }
  };

  const handleExportDossierTxt = (record: OfferAnalysisRecord) => {
    const lines: string[] = [
      "NEXLIC — PARECER TÉCNICO E CHECKLIST DO EDITAL",
      `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
      `Órgão: ${record.orgao}`,
      `Edital / Pregão: ${record.numeroPregao || "Não informado"}`,
      `Processo: ${record.numeroProcesso || "Não informado"}`,
      `Portal: ${record.portalDisputa || "Não informado"}`,
      `Modalidade: ${record.modalidade}`,
      `Critério de Julgamento: ${record.criterioJulgamento}`,
      `Valor Estimado: ${record.valorEstimado > 0 ? formatCurrency(record.valorEstimado) : "Não informado"}`,
      `Sessão Pública: ${record.dataSessao || "Não informada"}`,
      `Prazo Impugnação: ${record.prazoImpugnacao || "Não informado"}`,
      `Local / Prazo Entrega: ${record.localEntrega || "-"} / ${record.prazoEntrega || "-"}`,
      `Condições de Pagamento: ${record.condicoesPagamento || "Não informado"}`,
      `Vigência: ${record.vigenciaContrato || "Não informada"}`,
      "",
      `VEREDITO: ${record.veredito}`,
      `JUSTIFICATIVA: ${record.justificativaVeredito}`,
      "",
      "RESUMO EXECUTIVO:",
      record.resumoExecutivo || record.objeto,
      "",
      "EXIGÊNCIAS DE HABILITAÇÃO:",
      ...(crossCheck
        ? crossCheck.docsEvaluation.map(
            (d, i) =>
              `${i + 1}. [${d.label}] ${d.req.categoria} — ${d.req.titulo}: ${d.req.descricao}${
                d.req.clausulaOuPagina ? ` (${d.req.clausulaOuPagina})` : ""
              }`
          )
        : record.exigencias.map(
            (ex, i) => `${i + 1}. ${ex.categoria} — ${ex.titulo}: ${ex.descricao}`
          )),
      "",
      "RISCOS IDENTIFICADOS:",
      ...(record.riscos.length > 0 ? record.riscos.map((r) => `- ${r}`) : ["- Nenhum"]),
      "",
      "DADOS AUSENTES NO DOCUMENTO ENVIADO:",
      ...(record.dadosAusentes && record.dadosAusentes.length > 0
        ? record.dadosAusentes.map((da) => `- ${da}`)
        : ["- Todos os campos principais localizados."]),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `parecer-edital-${(record.numeroPregao || record.id).replace(/[^a-zA-Z0-9-_]/g, "_")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onNotifyToast?.("Parecer técnico exportado em TXT!", "success");
  };

  const renderFieldValue = (val?: string) =>
    val && val.trim() ? (
      <span className="text-slate-900 font-semibold">{val}</span>
    ) : (
      <span className="text-slate-400 italic">Não informado no edital</span>
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#005FCC]">
            Triagem Inteligente · Editais, PDF & PNCP
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
            Analisador de Editais Avançado
          </h1>
          <p className="text-sm text-slate-600">
            Extraia os 18 campos estruturados com citações do texto, gere o checklist de habilitação
            cruzado com seu Cofre Documental e avalie a viabilidade real com estoque e fornecedores.
          </p>
        </div>

        {onOpenPriceBankLookup && (
          <button
            type="button"
            onClick={() => onOpenPriceBankLookup(activeAnalysis?.objeto || pncpPreview?.objeto || "")}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs cursor-pointer shrink-0"
          >
            <Database className="w-4 h-4 text-[#0077FF]" /> Consultar Banco de Preços
          </button>
        )}
      </div>

      {/* ENTRADA DA OFERTA + 4 AÇÕES EXPLÍCITAS */}
      <form
        onSubmit={handleRunAnalysis}
        className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSourceMode("texto")}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer whitespace-nowrap shrink-0 ${
              sourceMode === "texto"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-slate-50 text-slate-700 border-slate-300"
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Colar Texto / Aviso
          </button>
          <button
            type="button"
            onClick={() => setSourceMode("pdf")}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer whitespace-nowrap shrink-0 ${
              sourceMode === "pdf"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-slate-50 text-slate-700 border-slate-300"
            }`}
          >
            <Upload className="w-3.5 h-3.5" /> Enviar PDF / Imagem / DOCX
          </button>
          <button
            type="button"
            onClick={() => setSourceMode("pncp")}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer whitespace-nowrap shrink-0 ${
              sourceMode === "pncp"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-slate-50 text-slate-700 border-slate-300"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" /> Link ou Controle PNCP
          </button>
        </div>

        {sourceMode === "texto" && (
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Texto do Edital, Termo de Referência ou Aviso de Dispensa *
            </label>
            <textarea
              rows={6}
              placeholder="Cole aqui o texto do edital (objeto, itens, prazos, exigências de habilitação, atestados, pagamento, penalidades, local de entrega...)"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs leading-relaxed"
            />
          </div>
        )}

        {sourceMode === "pdf" && (
          <div className="space-y-2">
            <label className="block p-5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-center cursor-pointer space-y-1">
              <div className="flex items-center justify-center gap-2 text-[#005FCC]">
                <Upload className="w-6 h-6" />
                <ImageIcon className="w-5 h-5 text-slate-500" />
              </div>
              <span className="block text-xs font-bold text-slate-800">
                {pdfReading
                  ? `Carregando "${pdfFileName}"...`
                  : pdfFileName ||
                    "Clique para enviar PDF (inclusive escaneado c/ OCR), Imagem (PNG/JPG/WEBP), DOCX ou TXT (máx. 10 MB)"}
              </span>
              <input
                type="file"
                accept="application/pdf,.pdf,.docx,.txt,text/plain,image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                onChange={(e) => void handlePdfUpload(e)}
                className="hidden"
              />
            </label>
          </div>
        )}

        {sourceMode === "pncp" && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2 text-xs">
              <input
                type="text"
                placeholder="Ex: https://pncp.gov.br/app/editais/12345678000190/2026/45 ou 12345678000190-1-000045/2026"
                value={pncpInput}
                onChange={(e) => setPncpInput(e.target.value)}
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300"
              />
              <button
                type="button"
                disabled={loadingPncp || !pncpInput.trim()}
                onClick={() => void handleFetchPncpSummary()}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loadingPncp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSearch className="w-3.5 h-3.5" />
                )}
                Pré-carregar PNCP
              </button>
            </div>
            {pncpPreview && (
              <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs space-y-1">
                <strong className="text-slate-900 block">
                  {pncpPreview.orgao} ({pncpPreview.municipio}/{pncpPreview.uf})
                </strong>
                <p className="text-slate-700">{pncpPreview.objeto}</p>
                <p className="text-[11px] font-bold text-[#005FCC] tabular-nums">
                  Estimado: {formatCurrency(pncpPreview.valorEstimado)} · {pncpPreview.itens.length}{" "}
                  item(ns) no PNCP
                </p>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex flex-wrap items-center justify-between gap-2">
            <span className="flex-1 min-w-[200px]">{errorMsg}</span>
            <button
              type="button"
              disabled={analyzing || pdfReading}
              onClick={() => void runAnalysisWithMode(lastAttemptedMode)}
              className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Tentar de novo
            </button>
          </div>
        )}

        {analyzing && (
          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-[#005FCC] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-bold">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>
                  Etapa: {jobProgress?.stage ? jobProgress.stage.toUpperCase() : "ANALISANDO"}
                  {jobProgress?.detailMessage ? ` — ${jobProgress.detailMessage}` : ""}
                </span>
              </span>
              {jobProgress && (
                <span className="tabular-nums font-extrabold">{jobProgress.progressPct}%</span>
              )}
            </div>
            {jobProgress && (
              <div className="w-full h-1.5 rounded-full bg-blue-100 overflow-hidden">
                <div
                  className="h-full bg-[#0077FF] transition-all duration-500"
                  style={{ width: `${Math.max(5, Math.min(100, jobProgress.progressPct))}%` }}
                />
              </div>
            )}
            <p className="text-[11px] font-medium text-blue-800/80">{AI_LONG_PROCESSING_HINT}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={forceReanalyze}
              onChange={(e) => setForceReanalyze(e.target.checked)}
              className="rounded border-slate-300"
            />
            Forçar nova análise com IA (ignorar análise já salva)
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={analyzing || pdfReading}
            onClick={() => void runAnalysisWithMode("resumo")}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            {analyzingMode === "resumo" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-[#005FCC]" />
            )}
            RESUMIR EDITAL
          </button>

          <button
            type="button"
            disabled={analyzing || pdfReading}
            onClick={() => void runAnalysisWithMode("viabilidade")}
            className="px-4 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            {analyzingMode === "viabilidade" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            )}
            ANALISAR VIABILIDADE DE PARTICIPAÇÃO
          </button>

          <button
            type="button"
            disabled={analyzing || pdfReading}
            onClick={() => void runAnalysisWithMode("checklist")}
            className="px-4 py-2.5 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-[#041128] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            {analyzingMode === "checklist" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ClipboardCheck className="w-3.5 h-3.5 text-[#005FCC]" />
            )}
            GERAR CHECKLIST DE HABILITAÇÃO
          </button>

          <button
            type="submit"
            disabled={analyzing || pdfReading}
            className="px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            {analyzingMode === "completa" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {analyzing ? "Processando Edital..." : "Analisar Edital Completo"}
          </button>
          </div>
        </div>
      </form>

      {/* RESULTADO DA ANÁLISE ATIVA */}
      {activeAnalysis && (
        <div id="offer-analyzer-printable" className="space-y-5">
          {(() => {
            const vStyle = getVerdictStyle(activeAnalysis.veredito);
            return (
              <div className={`p-5 rounded-2xl border space-y-3 ${vStyle.container}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-3 py-1 rounded-lg text-xs font-extrabold ${vStyle.badge}`}>
                      Veredito: {activeAnalysis.veredito}
                    </span>
                    {activeAnalysis.vereditoTriage && (
                      <span
                        className={`px-2.5 py-1 rounded-lg border text-xs font-extrabold ${
                          activeAnalysis.vereditoTriage === "SIM"
                            ? "bg-emerald-100 border-emerald-300 text-emerald-900"
                            : "bg-rose-100 border-rose-300 text-rose-900"
                        }`}
                      >
                        Triagem Ampla: {activeAnalysis.vereditoTriage}
                      </span>
                    )}
                    {activeAnalysis.ocrApplied && (
                      <span className="px-2.5 py-1 rounded-lg bg-blue-100 border border-blue-300 text-[#005FCC] text-xs font-bold inline-flex items-center gap-1">
                        <ScanText className="w-3.5 h-3.5" /> OCR Multimodal aplicado
                      </span>
                    )}
                    <span className="px-2.5 py-1 rounded-lg bg-white/80 border border-slate-200 text-xs font-bold text-slate-800">
                      {activeAnalysis.modalidade}
                    </span>
                    {activeAnalysis.actionMode && (
                      <span className="text-xs font-semibold text-slate-700">
                        Modo: {activeAnalysis.actionMode.toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => handleExportDossierTxt(activeAnalysis)}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> Exportar Parecer (.txt)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        printElementById(
                          "offer-analyzer-printable",
                          `Parecer Analisador de Ofertas — ${activeAnalysis.numeroPregao}`
                        )
                      }
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5" /> Imprimir / PDF
                    </button>
                    <button
                      type="button"
                      disabled={importingId === activeAnalysis.id}
                      onClick={() => void handleImportClick(activeAnalysis)}
                      className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {importingId === activeAnalysis.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowRight className="w-3.5 h-3.5 text-[#00D4AA]" />
                      )}
                      {activeAnalysis.importedTenderId
                        ? "Reabrir nas Minhas Licitações"
                        : "Importar para Minhas Licitações"}
                    </button>
                  </div>
                </div>

                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 break-words">
                  {activeAnalysis.orgao} — {activeAnalysis.numeroPregao}
                </h2>
                <p className="text-xs leading-relaxed">{activeAnalysis.justificativaVeredito}</p>
              </div>
            );
          })()}

          {/* PRONTIDÃO REAL DA EMPRESA (COFRE + ESTOQUE + FORNECEDORES) */}
          {crossCheck && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <span className="text-slate-500 font-semibold block">
                    Prontidão Documental (Cofre)
                  </span>
                  <strong className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {crossCheck.docsOk} / {crossCheck.docsTotal} ({crossCheck.readinessPercent}%)
                  </strong>
                  <span className="text-[11px] text-slate-500 block">
                    {crossCheck.mandatoryPendingCount > 0
                      ? `${crossCheck.mandatoryPendingCount} obrigatória(s) pendente(s)/vencendo`
                      : "Documentação obrigatória regularizada"}
                  </span>
                </div>
                <ShieldCheck
                  className={`w-7 h-7 shrink-0 ${
                    crossCheck.mandatoryPendingCount === 0 ? "text-emerald-600" : "text-amber-600"
                  }`}
                />
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <span className="text-slate-500 font-semibold block">
                    Itens no Estoque Local
                  </span>
                  <strong className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {crossCheck.itemsWithStockCount} / {activeAnalysis.itens.length}
                  </strong>
                  <span className="text-[11px] text-slate-500 block">
                    Correspondência automática por descrição/SKU
                  </span>
                </div>
                <Package className="w-7 h-7 shrink-0 text-[#005FCC]" />
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <span className="text-slate-500 font-semibold block">
                    Cobertura de Fornecedores
                  </span>
                  <strong className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {crossCheck.itemsWithSupplierCount} / {activeAnalysis.itens.length}
                  </strong>
                  <span className="text-[11px] text-slate-500 block">
                    Itens localizados em catálogos cadastrados
                  </span>
                </div>
                <Sparkles className="w-7 h-7 shrink-0 text-emerald-600" />
              </div>
            </div>
          )}

          {/* RESUMO EXECUTIVO + DADOS AUSENTES */}
          {(activeAnalysis.resumoExecutivo ||
            (activeAnalysis.dadosAusentes && activeAnalysis.dadosAusentes.length > 0)) && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              {activeAnalysis.resumoExecutivo && (
                <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Resumo Executivo do Edital
                  </h3>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                    {activeAnalysis.resumoExecutivo}
                  </p>
                </div>
              )}

              {activeAnalysis.dadosAusentes && activeAnalysis.dadosAusentes.length > 0 && (
                <div className="bg-amber-50/70 p-5 rounded-2xl border border-amber-200 space-y-2">
                  <h3 className="text-sm font-bold text-amber-950 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Dados Ausentes / Não Localizados
                  </h3>
                  <p className="text-[11px] text-amber-900">
                    Os campos abaixo não constam de forma clara no documento enviado e exigem
                    conferência manual no edital completo:
                  </p>
                  <ul className="space-y-1 text-amber-950 list-disc pl-4">
                    {activeAnalysis.dadosAusentes.map((da, idx) => (
                      <li key={idx}>{da}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* LOTES RANQUEADOS POR ADERÊNCIA E PRIORIDADE */}
          {activeAnalysis.lotesRanqueados && activeAnalysis.lotesRanqueados.length > 0 && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#005FCC]" />
                  Lotes / Grupos Ranqueados na Triagem ({activeAnalysis.lotesRanqueados.length})
                </h3>
                <span className="text-[11px] font-semibold text-slate-500">
                  Priorização automática para foco comercial
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeAnalysis.lotesRanqueados.map((lote, idx) => {
                  const prioCls =
                    lote.prioridade === "Alta"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : lote.prioridade === "Média"
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-slate-100 border-slate-200 text-slate-600";
                  return (
                    <div
                      key={`${lote.loteNumero}-${idx}`}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-slate-900">Lote {lote.loteNumero}</strong>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${prioCls}`}>
                          Prioridade {lote.prioridade} · {lote.aderenciaPerc}%
                        </span>
                      </div>
                      <p className="font-semibold text-slate-800">{lote.titulo}</p>
                      <p className="text-[11px] text-slate-600">{lote.motivo}</p>
                      <div className="pt-1 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                        <span>{lote.itensCount} item(ns)</span>
                        <strong className="text-slate-900">
                          {lote.valorEstimado > 0 ? formatCurrency(lote.valorEstimado) : "N/I"}
                        </strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* FICHA COMPLETA — 18 CAMPOS ESTRUTURADOS */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Ficha Técnica Estruturada do Edital (18 Campos)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">1. Órgão Licitante</span>
                {renderFieldValue(activeAnalysis.orgao)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">2. Edital / Pregão / Dispensa</span>
                {renderFieldValue(activeAnalysis.numeroPregao)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">3. Processo Administrativo</span>
                {renderFieldValue(activeAnalysis.numeroProcesso)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">4. Portal de Disputa</span>
                {renderFieldValue(activeAnalysis.portalDisputa)}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">5. Município / UF</span>
                {renderFieldValue(
                  [activeAnalysis.municipio, activeAnalysis.uf].filter(Boolean).join("/")
                )}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">6. Modalidade</span>
                {renderFieldValue(activeAnalysis.modalidade)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">7. Critério de Julgamento</span>
                {renderFieldValue(activeAnalysis.criterioJulgamento)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">8. Valor Estimado Global</span>
                <strong className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {activeAnalysis.valorEstimado > 0
                    ? formatCurrency(activeAnalysis.valorEstimado)
                    : "Sigiloso / Não informado"}
                </strong>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 tabular-nums">
                <span className="text-slate-500 block">9. Abertura das Propostas</span>
                {renderFieldValue(activeAnalysis.dataAberturaProposta)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 tabular-nums">
                <span className="text-slate-500 block">10. Sessão Pública</span>
                {renderFieldValue(activeAnalysis.dataSessao)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 tabular-nums">
                <span className="text-slate-500 block">11. Prazo de Impugnação</span>
                {renderFieldValue(activeAnalysis.prazoImpugnacao)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">12. Benefício ME/EPP</span>
                {renderFieldValue(activeAnalysis.exclusividadeMeEpp)}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">13. Local de Entrega</span>
                {renderFieldValue(activeAnalysis.localEntrega)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">14. Prazo de Entrega</span>
                {renderFieldValue(activeAnalysis.prazoEntrega)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">15. Condições de Pagamento</span>
                {renderFieldValue(activeAnalysis.condicoesPagamento)}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">16. Vigência Contratual / Ata</span>
                {renderFieldValue(activeAnalysis.vigenciaContrato)}
              </div>

              <div className="sm:col-span-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">17. Garantias, Amostras & Marcas</span>
                {renderFieldValue(activeAnalysis.garantiasAmostrasMarcas)}
              </div>
              <div className="sm:col-span-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">18. Sanções e Penalidades</span>
                {renderFieldValue(activeAnalysis.penalidades)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <span className="text-slate-500 font-semibold block mb-1">Objeto Completo</span>
              <p className="text-slate-800 leading-relaxed">{activeAnalysis.objeto}</p>
            </div>
          </div>

          {/* PONTOS DE ATENÇÃO E RISCOS */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2 text-xs">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              Pontos de Atenção & Riscos ({activeAnalysis.riscos.length})
            </h3>
            {activeAnalysis.riscos.length === 0 ? (
              <p className="text-slate-500">Nenhum risco crítico identificado na triagem.</p>
            ) : (
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeAnalysis.riscos.map((r, idx) => (
                  <li
                    key={idx}
                    className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-medium"
                  >
                    {r}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* CLÁUSULAS RESTRITIVAS, MULTAS/PENALIDADES & CAMPOS INCERTOS */}
          {((activeAnalysis.clausulasRestritivas && activeAnalysis.clausulasRestritivas.length > 0) ||
            (activeAnalysis.multasPenalidades && activeAnalysis.multasPenalidades.length > 0) ||
            (activeAnalysis.camposIncertos && activeAnalysis.camposIncertos.length > 0)) && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="bg-white p-4 rounded-2xl border border-rose-200 space-y-2">
                <h4 className="font-bold text-rose-900 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  Cláusulas Restritivas / Impugnáveis ({activeAnalysis.clausulasRestritivas?.length || 0})
                </h4>
                {activeAnalysis.clausulasRestritivas && activeAnalysis.clausulasRestritivas.length > 0 ? (
                  <ul className="space-y-1.5 list-disc pl-4 text-rose-950">
                    {activeAnalysis.clausulasRestritivas.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">Nenhuma cláusula restritiva destacada.</p>
                )}
              </div>

              <div className="bg-white p-4 rounded-2xl border border-amber-200 space-y-2">
                <h4 className="font-bold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Multas e Penalidades ({activeAnalysis.multasPenalidades?.length || 0})
                </h4>
                {activeAnalysis.multasPenalidades && activeAnalysis.multasPenalidades.length > 0 ? (
                  <ul className="space-y-1.5 list-disc pl-4 text-amber-950">
                    {activeAnalysis.multasPenalidades.map((m, idx) => (
                      <li key={idx}>{m}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">Nenhuma penalidade específica isolada.</p>
                )}
              </div>

              <div className="bg-white p-4 rounded-2xl border border-blue-200 space-y-2">
                <h4 className="font-bold text-[#041128] flex items-center gap-1.5">
                  <FileSearch className="w-4 h-4 text-[#005FCC]" />
                  Campos Incertos (Conferência Humana) ({activeAnalysis.camposIncertos?.length || 0})
                </h4>
                {activeAnalysis.camposIncertos && activeAnalysis.camposIncertos.length > 0 ? (
                  <ul className="space-y-1.5 list-disc pl-4 text-slate-700">
                    {activeAnalysis.camposIncertos.map((ci, idx) => (
                      <li key={idx}>
                        <strong className="text-slate-900">{ci.campo}:</strong> {ci.motivo}
                        {ci.trecho ? (
                          <span className="block text-[11px] text-slate-500">
                            Trecho: &ldquo;{ci.trecho}&rdquo;
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">Sem campos sinalizados como incertos.</p>
                )}
              </div>
            </div>
          )}

          {/* ITENS EXTRAÍDOS COM CRUZAMENTO DE ESTOQUE & FORNECEDORES */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Itens Identificados & Cobertura Operacional ({activeAnalysis.itens.length})
            </h3>
            {activeAnalysis.itens.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhum item estruturado retornado.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[740px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Descrição & Cobertura (Estoque / Fornecedor)</th>
                      <th className="p-2.5">UN</th>
                      <th className="p-2.5 text-right">Qtd</th>
                      <th className="p-2.5 text-right">V. Unit Est.</th>
                      <th className="p-2.5 text-right">Total Est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(crossCheck?.itemsEvaluation || []).map(
                      ({ item: it, matchedInventory, matchedSupplier }) => (
                        <tr key={it.numero}>
                          <td className="p-2.5 font-bold tabular-nums">{it.numero}</td>
                          <td className="p-2.5">
                            <p className="font-medium text-slate-800">{it.descricao}</p>
                            {matchedInventory && (
                              <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                                Estoque: {matchedInventory.nome} ({matchedInventory.disponivel}{" "}
                                {matchedInventory.unidade} disp.)
                              </p>
                            )}
                            {matchedSupplier && (
                              <p className="text-[11px] font-semibold text-[#005FCC] mt-0.5">
                                Fornecedor: {matchedSupplier.supplierName} ({matchedSupplier.productName}
                                {matchedSupplier.precoReferencia > 0
                                  ? ` · Ref. ${formatCurrency(matchedSupplier.precoReferencia)}`
                                  : ""}
                                )
                              </p>
                            )}
                          </td>
                          <td className="p-2.5">{it.unidade}</td>
                          <td className="p-2.5 text-right tabular-nums">{it.qtd}</td>
                          <td className="p-2.5 text-right tabular-nums">
                            {formatCurrency(it.valorUnitarioEstimado)}
                          </td>
                          <td className="p-2.5 text-right font-bold tabular-nums">
                            {formatCurrency(it.valorTotalEstimado)}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* COMPARADOR LADO A LADO: DIVERGÊNCIA EDITAL × PORTAL (NOTA 1 A 5) */}
          {(() => {
            const pastedPortalItems = portalCompareText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean)
              .map((line, idx) => {
                const m = /^(\d+)[\s).:-]+(.+)$/.exec(line);
                return {
                  itemNumero: m ? Number(m[1]) : idx + 1,
                  descricao: m ? m[2].trim() : line,
                };
              });
            const portalItemsFromPreview =
              pncpPreview && pncpPreview.itens.length > 0
                ? pncpPreview.itens.map((it) => ({
                    itemNumero: it.numero,
                    descricao: it.descricao,
                    unidade: it.unidade,
                    qtd: it.qtd,
                  }))
                : [];
            const portalInputs =
              pastedPortalItems.length > 0 ? pastedPortalItems : portalItemsFromPreview;
            const editalInputs = (activeAnalysis.itens || []).map((it) => ({
              itemNumero: it.numero,
              descricao: it.descricao,
              unidade: it.unidade,
              qtd: it.qtd,
            }));
            const rows: EditalPortalDivergenceRow[] =
              customDivergenceRows ||
              (portalInputs.length > 0 && editalInputs.length > 0
                ? compareEditalVsPortalDescriptions(editalInputs, portalInputs)
                : activeAnalysis.comparacaoPortal || []);

            const criticalRows = rows.filter((r) => r.notaDivergencia >= 3).length;

            const handleRunAiPortalCompare = async () => {
              if (!editalInputs.length || !portalInputs.length) {
                onNotifyToast?.(
                  "Informe ou pré-carregue os itens publicados no Portal para comparar com o Edital.",
                  "info"
                );
                return;
              }
              setAiCompareLoading(true);
              try {
                const resp = await doApiFetch("/api/ai/edital-portal-compare", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    editalItems: editalInputs,
                    portalItems: portalInputs,
                  }),
                });
                const parsed = await safeParseApiResponse<{
                  rows?: EditalPortalDivergenceRow[];
                }>(resp, { defaultError: "Falha ao comparar Edital × Portal com IA." });
                if (Array.isArray(parsed.rows)) {
                  setCustomDivergenceRows(parsed.rows);
                  onNotifyToast?.("Comparação Edital × Portal concluída!", "success");
                }
              } catch (err) {
                onNotifyToast?.(
                  err instanceof Error ? err.message : "Erro ao comparar com IA.",
                  "error"
                );
              } finally {
                setAiCompareLoading(false);
              }
            };

            return (
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <GitCompare className="w-4 h-4 text-[#005FCC]" />
                      Comparador &ldquo;Divergência Edital × Portal&rdquo; (Nota 1 a 5 Lado a Lado)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Confronta a descrição oficial do Edital/TR contra o texto publicado no Portal (PNCP/Compras.gov).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiCompareLoading || editalInputs.length === 0 || portalInputs.length === 0}
                    onClick={() => void handleRunAiPortalCompare()}
                    className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-[#005FCC] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {aiCompareLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Refinar Comparação com IA
                  </button>
                </div>

                {portalItemsFromPreview.length === 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Cole os itens publicados no Portal (PNCP / Compras.gov / BLL) — 1 item por linha:
                    </label>
                    <textarea
                      rows={3}
                      value={portalCompareText}
                      onChange={(e) => {
                        setCustomDivergenceRows(null);
                        setPortalCompareText(e.target.value);
                      }}
                      placeholder={"Ex:\n1 - Papel A4 pacote 500fl\n2 - Caneta azul"}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs"
                    />
                  </div>
                )}

                {criticalRows > 0 && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      Regra de ouro: cote pela descrição do Edital ({criticalRows} item(ns) com divergência nota 3 a 5).
                    </span>
                  </div>
                )}

                {rows.length === 0 ? (
                  <p className="text-slate-500">
                    Carregue um link PNCP ou cole acima a lista do Portal para visualizar o comparativo nota 1 a 5 lado a lado.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs min-w-[700px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="p-2.5 w-14">Item</th>
                          <th className="p-2.5">Descrição Oficial do Edital/TR</th>
                          <th className="p-2.5">Descrição Publicada no Portal</th>
                          <th className="p-2.5 w-24 text-center">Nota (1–5)</th>
                          <th className="p-2.5">Recomendação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rows.map((row) => {
                          const badgeCls =
                            row.notaDivergencia >= 4
                              ? "bg-rose-100 text-rose-900 border-rose-300"
                              : row.notaDivergencia === 3
                                ? "bg-amber-100 text-amber-900 border-amber-300"
                                : row.notaDivergencia === 2
                                  ? "bg-blue-50 text-[#005FCC] border-blue-200"
                                  : "bg-emerald-50 text-emerald-800 border-emerald-200";
                          return (
                            <tr key={`${row.itemNumero}-${row.descricaoEdital.slice(0, 12)}`}>
                              <td className="p-2.5 font-bold tabular-nums">#{row.itemNumero}</td>
                              <td className="p-2.5 text-slate-800 align-top">{row.descricaoEdital}</td>
                              <td className="p-2.5 text-slate-600 align-top">{row.descricaoPortal}</td>
                              <td className="p-2.5 text-center align-top">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded border font-extrabold tabular-nums ${badgeCls}`}
                                >
                                  Nota {row.notaDivergencia}/5
                                </span>
                              </td>
                              <td className="p-2.5 align-top space-y-1">
                                {row.alertaRegraOuro && (
                                  <strong className="block text-amber-900">
                                    Regra de ouro: cote pela descrição do Edital
                                  </strong>
                                )}
                                <p className="text-slate-600">{row.recomendacao}</p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {/* CHECKLIST DE HABILITAÇÃO CRUZADO COM O COFRE */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#005FCC]" />
                Checklist de Habilitação vs. Cofre da Empresa ({activeAnalysis.exigencias.length})
              </h3>
              {crossCheck && (
                <span className="text-xs font-bold text-slate-700 tabular-nums">
                  {crossCheck.docsOk} atende(m) · {crossCheck.docsExpiring} vencendo ·{" "}
                  {crossCheck.docsMissing} pendente(s)
                </span>
              )}
            </div>

            {activeAnalysis.exigencias.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nenhuma exigência específica extraída. Clique em &quot;GERAR CHECKLIST DE HABILITAÇÃO&quot;.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {(crossCheck?.docsEvaluation || []).map(({ req, status, label, matchedDoc }, idx) => {
                  const statusClass =
                    status === "ok"
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : status === "expiring"
                        ? "bg-amber-50 text-amber-900 border-amber-300"
                        : "bg-rose-50 text-rose-800 border-rose-200";
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#005FCC]">
                          {req.categoria}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded border font-bold text-[10px] ${statusClass}`}>
                            {label}
                          </span>
                          <span
                            className={`text-[10px] font-bold ${
                              req.obrigatorio ? "text-rose-700" : "text-slate-500"
                            }`}
                          >
                            {req.obrigatorio ? "Obrigatório" : "Opcional"}
                          </span>
                        </div>
                      </div>
                      <strong className="block text-slate-900">{req.titulo}</strong>
                      <p className="text-slate-600">{req.descricao}</p>
                      {(req.clausulaOuPagina || matchedDoc) && (
                        <p className="text-[11px] text-slate-500">
                          {req.clausulaOuPagina ? `Ref.: ${req.clausulaOuPagina}` : ""}
                          {req.clausulaOuPagina && matchedDoc ? " · " : ""}
                          {matchedDoc
                            ? `Cofre: ${matchedDoc.nome}${
                                matchedDoc.validade ? ` (Val. ${matchedDoc.validade.slice(0, 10)})` : ""
                              }`
                            : ""}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* CITAÇÕES E TRECHOS DA FONTE */}
          {activeAnalysis.citacoesFonte && activeAnalysis.citacoesFonte.length > 0 && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Quote className="w-4 h-4 text-[#005FCC]" />
                Trechos e Cláusulas Citadas do Edital ({activeAnalysis.citacoesFonte.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeAnalysis.citacoesFonte.map((cit, idx) => (
                  <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-slate-900">{cit.campo}</strong>
                      {cit.paginaOuClausula && (
                        <span className="text-[11px] font-semibold text-[#005FCC]">
                          {cit.paginaOuClausula}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600 italic">&ldquo;{cit.trecho}&rdquo;</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* COPILOTO INTERATIVO: PERGUNTE AO EDITAL */}
          <EditalAskCopilot
            contextKey={activeAnalysis.id || `${activeAnalysis.orgao}-${activeAnalysis.numeroPregao}`}
            analiseId={activeAnalysis.id}
            numeroPregao={activeAnalysis.numeroPregao}
            orgao={activeAnalysis.orgao}
            editalText={rawText}
            pdfBase64={pdfBase64}
            analysisRecord={activeAnalysis}
            pncpSummary={pncpPreview}
            currentUserName={currentUserName}
            apiFetch={apiFetch}
            onNotifyToast={
              onNotifyToast ? (msg, type = "info") => onNotifyToast(msg, type) : undefined
            }
          />

          {/* COMPARADOR DE SIMILARIDADE COM LICITAÇÕES ANTERIORES */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <GitCompare className="w-4 h-4 text-[#005FCC]" />
                  Comparador de Similaridade (Histórico da Empresa)
                </h3>
                <p className="text-xs text-slate-500">
                  Compara esta oferta com as top 3 licitações mais próximas já cadastradas ou disputadas.
                </p>
              </div>
              {suggestedPriceComparison && (
                <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                  <span className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-[#005FCC] font-bold">
                    Lance de Referência Sugerido: {formatCurrency(suggestedPriceComparison.suggestedRef)}
                  </span>
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                    Lance Mínimo Histórico: {formatCurrency(suggestedPriceComparison.minBid)}
                  </span>
                </div>
              )}
            </div>

            {similarTenders.length === 0 ? (
              <p className="text-xs text-slate-500">
                Cadastre ao menos 1 licitação para habilitar a comparação histórica.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
                {similarTenders.map(({ tender, similarity, lucroReal, avgUnitBid }) => {
                  const isPriceHigher =
                    activeAnalysis.valorEstimado > 0 && tender.valorEstimado > 0
                      ? activeAnalysis.valorEstimado >= tender.valorEstimado
                      : true;
                  const won =
                    tender.resultado.toLowerCase().includes("ganh") ||
                    tender.resultado.toLowerCase().includes("venced");

                  return (
                    <div
                      key={tender.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded bg-[#041128] text-white font-extrabold tabular-nums">
                          {similarity}% similar
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold ${
                            won
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {tender.resultado || tender.status}
                        </span>
                      </div>
                      <strong className="block text-slate-900">
                        {tender.numeroPregao} — {tender.orgao}
                      </strong>
                      <p className="text-[11px] text-slate-600 line-clamp-2">{tender.objeto}</p>
                      <div className="pt-2 border-t border-slate-200 space-y-1 tabular-nums">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Estimado anterior:</span>
                          <strong className={isPriceHigher ? "text-emerald-700" : "text-amber-700"}>
                            {formatCurrency(tender.valorEstimado)}
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Média lance unitário:</span>
                          <strong>{avgUnitBid > 0 ? formatCurrency(avgUnitBid) : "-"}</strong>
                        </div>
                        {canViewFinancial && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Lucro real apurado:</span>
                            <strong className={lucroReal >= 0 ? "text-emerald-700" : "text-rose-700"}>
                              {lucroReal !== 0 ? formatCurrency(lucroReal) : "Sem faturamento"}
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* HISTÓRICO DE ANÁLISES SALVAS COM BUSCA E FILTRO */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <History className="w-4 h-4 text-[#005FCC]" />
            Histórico de Editais Analisados ({filteredHistory.length} de {analyses.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar órgão, nº ou objeto..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <select
              value={historyVerdictFilter}
              onChange={(e) =>
                setHistoryVerdictFilter(e.target.value as "TODOS" | OfferAnalysisVerdict)
              }
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="TODOS">Todos os Vereditos</option>
              <option value="SIM">Veredito: SIM</option>
              <option value="AVALIAR COM CAUTELA">Avaliar com Cautela</option>
              <option value="NÃO RECOMENDADO">Não Recomendado</option>
            </select>
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhuma análise encontrada para os filtros aplicados. Envie um edital, texto ou link PNCP acima.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {filteredHistory.map((item) => {
              const vStyle = getVerdictStyle(item.veredito);
              const isSelected = activeAnalysis?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-xl border transition space-y-2 ${
                    isSelected
                      ? "border-[#0077FF] ring-1 ring-blue-200 bg-blue-50/30"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${vStyle.badge}`}>
                      {item.veredito}
                    </span>
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      {new Date(item.createdAt).toLocaleDateString("pt-BR")}
                    </span>
                  </div>
                  <strong className="block text-slate-900 truncate">{item.orgao}</strong>
                  <p className="text-[11px] text-slate-600 line-clamp-2">{item.objeto}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setActiveAnalysis(item)}
                      className="text-[#005FCC] font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Abrir / Comparar
                    </button>
                    {activeRole === "admin" && (
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteAnalysis(item.id);
                          if (activeAnalysis?.id === item.id) setActiveAnalysis(null);
                        }}
                        title="Excluir análise (Admin)"
                        className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
