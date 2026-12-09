import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  ClipboardCopy,
  FileSearch,
  FileText,
  Gavel,
  Loader2,
  Lock,
  Package,
  Printer,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Warehouse,
  XCircle,
} from "lucide-react";
import { ROLE_LABELS, formatCurrency } from "../data/seed";
import {
  buildIntelligenceContextSnapshot,
  buildLocalDeterministicDiagnostic,
  type AssistantMessage,
  type AssistantProposedAction,
} from "../lib/intelligenceContext";
import { diffLocalDays, parseDateSafe, todayLocalISO, toLocalISO } from "../lib/dates";
import type {
  ActiveRole,
  ArpContract,
  AuditLog,
  BankAccountPJ,
  CompanyProfile,
  ComplianceDoc,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  IssuedNfe,
  PortalFee,
  ReceitaCnpjData,
  Supplier,
  TabId,
  Tender,
} from "../types";
import { BrandLogo } from "./BrandLogo";
import { HomologatedPricesPanel } from "./HomologatedPricesPanel";
import { NexlicDecisionPanel } from "./NexlicDecisionPanel";
import {
  AI_LONG_PROCESSING_HINT,
  checkAiHealth,
  safeParseApiResponse,
} from "../lib/safeApiFetch";
import { printElementById } from "../lib/printArea";
import type { PriceBankDataset } from "../lib/priceBank";
import type {
  ImportLocalPriceBankResult,
  PriceBankCloudStatus,
} from "../services/priceBankSync";
import type {
  DecisionAssessment,
  DecisionHumanHistoryEntry,
  DecisionWeights,
  OfferAnalysisRecord,
  PriceBankState,
} from "../types";

interface NexlicIntelligenceViewProps {
  activeRole: ActiveRole;
  currentUserName?: string;
  company: CompanyProfile;
  tenders: Tender[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  complianceDocs: ComplianceDoc[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  financeiroLancamentos: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
  bankAccounts: BankAccountPJ[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  auditLogs?: AuditLog[];
  offerAnalyses?: OfferAnalysisRecord[];
  priceBank?: PriceBankDataset;
  priceBankState?: PriceBankState;
  priceBankCloudStatus?: PriceBankCloudStatus;
  onImportLocalPriceBank?: () => Promise<ImportLocalPriceBankResult>;
  onUpdatePriceBankState?: (next: PriceBankState) => void;
  onSaveDecisionWeights?: (weights: DecisionWeights) => void;
  onSaveTenderDecisionAssessment?: (
    tenderId: string,
    assessment: DecisionAssessment,
    humanEntry?: DecisionHumanHistoryEntry
  ) => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onLookupCnpj?: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onNavigate: (tab: TabId, tenderId?: string) => void;
  onExecuteProposedAction: (action: AssistantProposedAction) => { ok: boolean; message: string };
  onNotifyToast?: (msg: string, type?: "success" | "info" | "error") => void;
}

interface PromptPreset {
  id: string;
  label: string;
  prompt: string;
  reportMode?: boolean;
  financeOnly?: boolean;
  adminOnly?: boolean;
}

const PROMPT_PRESETS: PromptPreset[] = [
  {
    id: "resumo-72h",
    label: "Resumo Executivo (72h)",
    prompt:
      "Gere um resumo executivo das sessões das próximas 72 horas, licitações em andamento, certidões críticas e gargalos imediatos.",
    reportMode: true,
  },
  {
    id: "habilitacao",
    label: "Riscos de Habilitação",
    prompt:
      "Analise todas as certidões e documentos de habilitação vencidos ou vencendo nos próximos 15 dias e aponte riscos para os processos ativos.",
    reportMode: false,
  },
  {
    id: "estoque-compras",
    label: "Ruptura de Estoque",
    prompt:
      "Quais itens do estoque estão em nível crítico ou abaixo do mínimo e quais fornecedores cadastrados podem atender reposição?",
    reportMode: false,
  },
  {
    id: "financeiro-fluxo",
    label: "Diagnóstico Financeiro & NF-es",
    prompt:
      "Produza um relatório financeiro consolidado sobre contas a pagar pendentes, recebíveis em aberto, saldos bancários e status das NF-es emitidas.",
    reportMode: true,
    financeOnly: true,
  },
  {
    id: "auditoria-governanca",
    label: "Relatório de Governança",
    prompt:
      "Resuma os eventos recentes de auditoria, tentativas bloqueadas ou negadas e recomendações de segurança operacional.",
    reportMode: true,
    adminOnly: true,
  },
];

const SEVERITY_STYLE: Record<"ok" | "atencao" | "critico", string> = {
  ok: "bg-emerald-50 border-emerald-200 text-emerald-800",
  atencao: "bg-amber-50 border-amber-200 text-amber-800",
  critico: "bg-rose-50 border-rose-200 text-rose-800",
};

export function NexlicIntelligenceView({
  activeRole,
  currentUserName = "Usuário NEXLIC",
  company,
  tenders,
  inventory,
  suppliers,
  complianceDocs,
  arpContracts,
  financialRecords,
  financeiroLancamentos,
  issuedNfes,
  bankAccounts,
  globalParams,
  portalFees,
  auditLogs = [],
  offerAnalyses = [],
  priceBank,
  priceBankState,
  priceBankCloudStatus,
  onImportLocalPriceBank,
  onUpdatePriceBankState,
  onSaveDecisionWeights,
  onSaveTenderDecisionAssessment,
  apiFetch,
  onLookupCnpj,
  onNavigate,
  onExecuteProposedAction,
  onNotifyToast,
}: NexlicIntelligenceViewProps) {
  const canViewFinance = activeRole === "admin" || activeRole === "financeiro";
  const isAdmin = activeRole === "admin";

  const [intelSubTab, setIntelSubTab] = useState<"consultor" | "homologados" | "decisao">("consultor");
  const [promptInput, setPromptInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string>("resumo-72h");
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [activePrintableReport, setActivePrintableReport] = useState<AssistantMessage | null>(null);
  const [aiKeyErrorBanner, setAiKeyErrorBanner] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void checkAiHealth().then((health) => {
      if (!active || !health.online) return;
      if (!health.aiConfigured || health.geminiReachable === false) {
        setAiKeyErrorBanner(
          health.geminiError ||
            "Chave GEMINI_API_KEY ausente, inválida ou sem permissão no servidor. Verifique Settings > Secrets e reinicie o servidor."
        );
      } else {
        setAiKeyErrorBanner(null);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const urgentTenders = useMemo(
    () =>
      tenders.filter((t) => {
        const dt = parseDateSafe(t.dataSessao)?.getTime() ?? NaN;
        if (!Number.isFinite(dt)) return false;
        const diffHours = (dt - Date.now()) / 3600000;
        return diffHours >= 0 && diffHours <= 72;
      }),
    [tenders]
  );

  const lowStockItems = useMemo(
    () =>
      inventory.filter((it) => {
        const reserved = (it.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        return (
          Math.max(0, (Number(it.quantidadeAtual) || 0) - reserved) <= (Number(it.estoqueMinimo) || 0)
        );
      }),
    [inventory]
  );

  const expiredOrExpiringDocs = useMemo(() => {
    const todayIso = todayLocalISO();
    return complianceDocs.filter((doc) => {
      if (!doc.validade) return true;
      const days = diffLocalDays(toLocalISO(doc.validade), todayIso);
      if (days === null) return true;
      return days <= 15;
    });
  }, [complianceDocs]);

  const totalPendingPayables = canViewFinance
    ? financeiroLancamentos
        .filter(
          (l) =>
            l.tipo === "pagar" &&
            (l.status === "Pendente" || l.status === "Pendente de conciliação")
        )
        .reduce((acc, l) => acc + (Number(l.valor) || 0), 0)
    : 0;

  const totalPendingReceivables = canViewFinance
    ? financialRecords
        .filter((r) => r.statusRecebimento !== "Pago")
        .reduce((acc, r) => acc + (Number(r.valorVenda) || 0), 0)
    : 0;

  const visiblePresets = useMemo(
    () =>
      PROMPT_PRESETS.filter((p) => {
        if (p.financeOnly && !canViewFinance) return false;
        if (p.adminOnly && !isAdmin) return false;
        return true;
      }),
    [canViewFinance, isAdmin]
  );

  const contextSnapshot = useMemo(
    () =>
      buildIntelligenceContextSnapshot({
        activeRole,
        company,
        tenders,
        inventory,
        suppliers,
        complianceDocs,
        arpContracts,
        financialRecords,
        financeiroLancamentos,
        issuedNfes,
        bankAccounts,
        globalParams,
        portalFees,
        auditLogs: isAdmin ? auditLogs : [],
      }),
    [
      activeRole,
      company,
      tenders,
      inventory,
      suppliers,
      complianceDocs,
      arpContracts,
      financialRecords,
      financeiroLancamentos,
      issuedNfes,
      bankAccounts,
      globalParams,
      portalFees,
      isAdmin,
      auditLogs,
    ]
  );

  const sendQuery = async (rawPrompt: string, reportMode = false) => {
    const clean = rawPrompt.trim();
    if (!clean || loading) return;

    const userMsg: AssistantMessage = {
      id: `usr-${Date.now()}`,
      role: "user",
      text: clean,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setPromptInput("");
    setLoading(true);

    try {
      const response = await apiFetch("/api/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: clean,
          reportMode,
          messages: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          context: contextSnapshot,
        }),
      });

      const payload = await safeParseApiResponse<Record<string, unknown>>(response, {
        requiredFields: ["answer"],
        defaultError: "Falha no servidor de IA.",
      });

      const assistantMsg: AssistantMessage = {
        id: `ast-${Date.now()}`,
        role: "assistant",
        createdAt: new Date().toISOString(),
        text: String(payload.answer || "Consulta concluída."),
        reportTitle: payload.reportTitle ? String(payload.reportTitle) : undefined,
        highlights: Array.isArray(payload.highlights)
          ? (payload.highlights as AssistantMessage["highlights"])
          : [],
        missingData: Array.isArray(payload.missingData)
          ? (payload.missingData as string[])
          : [],
        recommendedNavigations: Array.isArray(payload.recommendedNavigations)
          ? (payload.recommendedNavigations as AssistantMessage["recommendedNavigations"])
          : [],
        proposedAction:
          payload.proposedAction && typeof payload.proposedAction === "object"
            ? (payload.proposedAction as AssistantProposedAction)
            : undefined,
        actionStatus:
          payload.proposedAction && typeof payload.proposedAction === "object"
            ? "pending"
            : undefined,
        sourceMode: "gemini",
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setAiKeyErrorBanner(null);
      if (reportMode || assistantMsg.reportTitle) {
        setActivePrintableReport(assistantMsg);
      }
    } catch (err) {
      const errorReason = err instanceof Error ? err.message : "sem conexão com servidor";
      if (
        /gemini_api_key|api_key_invalid|permission_denied|inválida|sem permissão|\b401\b|\b403\b/i.test(
          errorReason
        )
      ) {
        setAiKeyErrorBanner(errorReason);
      }
      onNotifyToast?.(`${errorReason} Diagnóstico local gerado com segurança.`, "error");
      const fallback = buildLocalDeterministicDiagnostic(
        clean,
        contextSnapshot,
        errorReason
      );
      const assistantMsg: AssistantMessage = {
        id: `ast-${Date.now()}`,
        role: "assistant",
        createdAt: new Date().toISOString(),
        ...fallback,
        actionStatus: fallback.proposedAction ? "pending" : undefined,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (reportMode || assistantMsg.reportTitle) {
        setActivePrintableReport(assistantMsg);
      }
    } finally {
      setLoading(false);
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
    }
  };

  const handleCopyText = async (msg: AssistantMessage) => {
    const header = msg.reportTitle ? `${msg.reportTitle}\n${"=".repeat(msg.reportTitle.length)}\n\n` : "";
    const missingBlock =
      msg.missingData && msg.missingData.length > 0
        ? `\n\nDados não localizados no contexto:\n- ${msg.missingData.join("\n- ")}`
        : "";
    const fullText = `${header}${msg.text}${missingBlock}`;
    try {
      await navigator.clipboard.writeText(fullText);
      onNotifyToast?.("Conteúdo copiado para a área de transferência!", "success");
    } catch {
      onNotifyToast?.("Não foi possível copiar automaticamente neste navegador.", "error");
    }
  };

  const handlePrintReport = (msg: AssistantMessage) => {
    setActivePrintableReport(msg);
    setTimeout(
      () =>
        printElementById(
          "intelligence-printable-report",
          msg.reportTitle || "Relatório NEXLIC Inteligência"
        ),
      120
    );
  };

  const handleConfirmAction = (msgId: string, action: AssistantProposedAction) => {
    const result = onExecuteProposedAction(action);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, actionStatus: result.ok ? "executed" : "pending" } : m
      )
    );
    onNotifyToast?.(result.message, result.ok ? "success" : "error");
  };

  const handleCancelAction = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, actionStatus: "cancelled" } : m))
    );
    onNotifyToast?.("Ação sugerida cancelada pelo usuário.", "info");
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Institucional */}
      <div className="bg-[#041128] text-white rounded-2xl border border-[#132D5E] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm print:hidden">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0077FF]/20 border border-[#0077FF]/40 text-[#66B2FF] text-[11px] font-bold uppercase tracking-wider">
            <BrainCircuit className="w-3.5 h-3.5" />
            NEXLIC Inteligência • Consultor RBAC em Tempo Real
          </div>
          <h1 className="text-xl font-extrabold tracking-tight">
            Central Analítica com Controle Estrito por Perfil ({ROLE_LABELS[activeRole].title})
          </h1>
          <p className="text-xs text-slate-300 max-w-2xl">
            Consultas em linguagem natural, relatórios executivos e preparação assistida de ações
            sobre os dados reais autorizados para o seu perfil, com confirmação explícita antes de
            qualquer alteração.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate("analisador-oferta")}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSearch className="w-4 h-4" />
            Analisar Oferta/Edital
          </button>
          <button
            type="button"
            onClick={() => onNavigate("radar")}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0A2048] hover:bg-[#122B59] border border-[#1E3B75] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4 text-[#00D4AA]" />
            Radar PNCP
          </button>
        </div>
      </div>

      {/* Sub-navegação da Inteligência */}
      <div className="flex flex-wrap gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setIntelSubTab("consultor")}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            intelSubTab === "consultor"
              ? "bg-[#041128] text-white"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
          }`}
        >
          Consultor & Diagnóstico RBAC
        </button>
        <button
          type="button"
          onClick={() => setIntelSubTab("homologados")}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            intelSubTab === "homologados"
              ? "bg-[#0077FF] text-white"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
          }`}
        >
          Banco de Preços &amp; PNCP
        </button>
        <button
          type="button"
          onClick={() => setIntelSubTab("decisao")}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            intelSubTab === "decisao"
              ? "bg-[#041128] text-white"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
          }`}
        >
          NEXLIC Decisão (Viabilidade)
        </button>
      </div>

      {intelSubTab === "homologados" ? (
        <HomologatedPricesPanel
          apiFetch={apiFetch}
          onLookupCnpj={onLookupCnpj}
          onNotifyToast={(msg, type) => onNotifyToast?.(msg, type)}
          activeRole={activeRole}
          currentUserName={currentUserName}
          priceBank={priceBank}
          priceBankState={priceBankState}
          priceBankCloudStatus={priceBankCloudStatus}
          onImportLocalPriceBank={onImportLocalPriceBank}
          onUpdatePriceBankState={onUpdatePriceBankState}
        />
      ) : intelSubTab === "decisao" ? (
        <NexlicDecisionPanel
          activeRole={activeRole}
          currentUserName={currentUserName}
          company={company}
          tenders={tenders}
          complianceDocs={complianceDocs}
          suppliers={suppliers}
          inventory={inventory}
          arpContracts={arpContracts}
          financialRecords={financialRecords}
          bankAccounts={bankAccounts}
          globalParams={globalParams}
          portalFees={portalFees}
          offerAnalyses={offerAnalyses}
          priceBank={priceBank}
          onSaveDecisionWeights={onSaveDecisionWeights}
          onSaveTenderDecisionAssessment={onSaveTenderDecisionAssessment}
          onNavigateToTender={(tid) => onNavigate("analisador", tid)}
          onNotifyToast={onNotifyToast}
        />
      ) : (
        <>
      {aiKeyErrorBanner && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-950 flex items-start gap-3 shadow-xs print:hidden"
        >
          <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <strong className="block font-extrabold">
              Serviço de IA Gemini indisponível neste servidor
            </strong>
            <p className="text-rose-900 leading-relaxed">{aiKeyErrorBanner}</p>
            <p className="text-[11px] text-rose-800">
              Confira <code className="font-mono font-bold">GEMINI_API_KEY</code> em{" "}
              <strong>Settings &gt; Secrets</strong>, salve sem espaços/aspas e reinicie o servidor.
              Enquanto isso, as consultas continuam com diagnóstico determinístico local.
            </p>
          </div>
        </div>
      )}

      {/* KPIs Reais Preservados */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 print:hidden">
        <button
          type="button"
          onClick={() => onNavigate("sala-lances")}
          className="text-left bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Sessões em até 72h</span>
            <Gavel className="w-4 h-4 text-[#0077FF]" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{urgentTenders.length}</p>
          <p className="text-[11px] text-slate-500">{tenders.length} processo(s) ativo(s) no total</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("documentos")}
          className="text-left bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Certidões Atenção (15d)</span>
            <ShieldCheck className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
            {expiredOrExpiringDocs.length}
          </p>
          <p className="text-[11px] text-slate-500">De {complianceDocs.length} documentos monitorados</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("estoque")}
          className="text-left bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Alertas de Estoque Baixo</span>
            <Warehouse className="w-4 h-4 text-[#0077FF]" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{lowStockItems.length}</p>
          <p className="text-[11px] text-slate-500">
            {suppliers.length} fornecedor(es) e {arpContracts.length} ARP(s)
          </p>
        </button>

        {canViewFinance ? (
          <button
            type="button"
            onClick={() => onNavigate("painel-financeiro")}
            className="text-left bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs space-y-2 cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>Recebíveis Abertos</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums">
              {formatCurrency(totalPendingReceivables)}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              A pagar pendente: {formatCurrency(totalPendingPayables)}
            </p>
          </button>
        ) : (
          <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>Escopo Financeiro</span>
              <Lock className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-sm font-bold text-slate-800">Restrito ao Perfil Financeiro/Admin</p>
            <p className="text-[11px] text-slate-500">
              Seu perfil Técnico consulta apenas licitações, estoque, fornecedores e certidões.
            </p>
          </div>
        )}
      </div>

      {/* Área Principal: Chat Interativo + Gerador de Relatórios */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 print:hidden">
        {/* Coluna Esquerda (2/3): Chat Interativo RBAC */}
        <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0077FF]" />
                Consultor Operacional e Executivo
              </h2>
              <p className="text-[11px] text-slate-500">
                Respostas baseadas apenas nos registros reais liberados para{" "}
                <span className="font-semibold text-slate-700">{ROLE_LABELS[activeRole].title}</span>.
              </p>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setActivePrintableReport(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar Conversa
              </button>
            )}
          </div>

          {/* Atalhos Rápidos por Perfil */}
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap gap-2 bg-white">
            {visiblePresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={loading}
                onClick={() => void sendQuery(preset.prompt, Boolean(preset.reportMode))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-[#0077FF]/5 hover:border-[#0077FF]/40 text-xs font-semibold text-slate-700 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3 h-3 text-[#0077FF]" />
                {preset.label}
              </button>
            ))}
          </div>

          {/* Histórico da Conversa */}
          <div className="flex-1 min-h-[340px] max-h-[540px] overflow-y-auto p-5 space-y-4 bg-slate-50/40">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#0077FF]/10 text-[#0077FF] flex items-center justify-center">
                  <BrainCircuit className="w-6 h-6" />
                </div>
                <div className="space-y-1 max-w-md">
                  <p className="text-sm font-bold text-slate-800">
                    Pronto para analisar sua operação em tempo real
                  </p>
                  <p className="text-xs text-slate-500">
                    Pergunte sobre prazos de pregões, certidões a vencer, ruptura de estoque,
                    {canViewFinance
                      ? " fluxo financeiro, NF-es emitidas ou peça para preparar uma ação."
                      : " fornecedores ou peça para preparar uma solicitação."}
                  </p>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "user" ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#041128] text-white px-4 py-3 text-xs leading-relaxed shadow-xs">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="w-full max-w-[95%] rounded-2xl rounded-bl-sm bg-white border border-slate-200 p-4 space-y-3 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0077FF] uppercase tracking-wider">
                            <BrainCircuit className="w-3.5 h-3.5" />
                            {msg.reportTitle || "Análise NEXLIC"}
                          </span>
                          {msg.sourceMode === "local" && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                              Diagnóstico Local
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyText(msg)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <ClipboardCopy className="w-3 h-3" />
                            Copiar
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintReport(msg)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            Imprimir
                          </button>
                        </div>
                      </div>

                      {msg.highlights && msg.highlights.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {msg.highlights.map((h, i) => (
                            <div
                              key={`${msg.id}-hl-${i}`}
                              className={`px-3 py-2 rounded-xl border text-xs ${
                                SEVERITY_STYLE[h.severity as "ok" | "atencao" | "critico"] ||
                                SEVERITY_STYLE.ok
                              }`}
                            >
                              <div className="text-[10px] font-bold uppercase opacity-80">
                                {h.label}
                              </div>
                              <div className="font-extrabold tabular-nums">{h.value}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                        {msg.text}
                      </div>

                      {msg.missingData && msg.missingData.length > 0 && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                          <p className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Dados ausentes ou protegidos não utilizados na resposta:
                          </p>
                          <ul className="list-disc pl-5 text-[11px] text-amber-800 space-y-0.5">
                            {msg.missingData.map((item, idx) => (
                              <li key={`${msg.id}-miss-${idx}`}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {msg.proposedAction && (
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-[#0077FF]/30 space-y-2.5">
                          <div className="flex items-start gap-2">
                            <ShieldAlert className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <p className="text-xs font-bold text-slate-900">
                                Ação Preparada (Aguarda sua Confirmação)
                              </p>
                              <p className="text-xs font-semibold text-[#0077FF]">
                                {msg.proposedAction.label}
                              </p>
                              <p className="text-[11px] text-slate-600">
                                {msg.proposedAction.description}
                              </p>
                            </div>
                          </div>

                          {msg.actionStatus === "executed" ? (
                            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              Ação confirmada e executada no sistema.
                            </div>
                          ) : msg.actionStatus === "cancelled" ? (
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                              <XCircle className="w-4 h-4" />
                              Ação cancelada pelo usuário.
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => handleConfirmAction(msg.id, msg.proposedAction!)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Confirmar e Executar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelAction(msg.id)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Cancelar
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {msg.recommendedNavigations && msg.recommendedNavigations.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {msg.recommendedNavigations.map((nav, idx) => (
                            <button
                              key={`${msg.id}-nav-${idx}`}
                              type="button"
                              onClick={() => onNavigate(nav.tab, nav.tenderId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-[#0077FF] hover:text-white text-[11px] font-semibold text-slate-700 transition cursor-pointer"
                            >
                              {nav.label}
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
            {loading && (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0077FF] bg-white border border-slate-200 rounded-xl px-4 py-3 w-fit">
                <Loader2 className="w-4 h-4 animate-spin" />
                {AI_LONG_PROCESSING_HINT}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Entrada de Pergunta */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuery(promptInput, false);
            }}
            className="p-4 border-t border-slate-200 bg-white flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder={
                canViewFinance
                  ? "Ex: Quais licitações vencem em 72h e qual o impacto nas certidões e recebíveis?"
                  : "Ex: Quais licitações vencem em 72h e quais certidões exigem renovação?"
              }
              disabled={loading}
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#0077FF] disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={loading || !promptInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Consultar IA
            </button>
          </form>
        </div>

        {/* Coluna Direita (1/3): Gerador de Relatórios + Último Relatório */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileText className="w-4 h-4 text-[#0077FF]" />
              Gerador de Relatórios Executivos
            </div>
            <p className="text-[11px] text-slate-500">
              Gera documento estruturado com dados reais do período atual, pronto para copiar ou
              imprimir em PDF institucional.
            </p>
            <div className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-600">
                Modelo de Relatório Autorizado
              </label>
              <select
                value={selectedReportId}
                onChange={(e) => setSelectedReportId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white"
              >
                {visiblePresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                const chosen =
                  visiblePresets.find((p) => p.id === selectedReportId) || visiblePresets[0];
                if (chosen) void sendQuery(chosen.prompt, true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              Gerar Relatório Agora
            </button>
          </div>

          {activePrintableReport && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  {activePrintableReport.reportTitle || "Relatório Pronto"}
                </h3>
                <span className="text-[10px] text-slate-400">
                  {new Date(activePrintableReport.createdAt).toLocaleTimeString("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <p className="text-xs text-slate-600 line-clamp-5 whitespace-pre-wrap">
                {activePrintableReport.text}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyText(activePrintableReport)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  Copiar Texto
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintReport(activePrintableReport)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir / PDF
                </button>
              </div>
            </div>
          )}

          {/* Pendências Reais Detectadas (Preservado) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <CheckCircle2 className="w-4 h-4 text-[#0077FF]" />
              Pendências Reais Detectadas
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#0077FF]" /> Fluxo de Licitações
                </span>
                <p className="text-slate-600">
                  {tenders.filter((t) => t.status === "Em Cotação").length} em cotação,{" "}
                  {tenders.filter((t) => t.status === "Aguardando Aprovação Financeira").length}{" "}
                  aguardando aprovação e{" "}
                  {tenders.filter((t) => t.status === "Aprovado para Disputa").length} prontas para
                  disputa.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Conformidade & Certidões
                </span>
                <p className="text-slate-600">
                  {expiredOrExpiringDocs.length === 0
                    ? "Todas as certidões monitoradas estão com validade superior a 15 dias."
                    : `${expiredOrExpiringDocs.length} documento(s) vencido(s) ou vencendo em até 15 dias exigem renovação.`}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Área Exclusiva de Impressão Institucional (PDF via Navegador) */}
      {activePrintableReport && (
        <div
          id="intelligence-printable-report"
          className="hidden print:block bg-white text-slate-900 p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-300 pb-4">
            <BrandLogo
              logoUrl={company.logoUrl}
              companyName={company.nomeFantasia || company.razaoSocial}
              surface="light"
            />
            <div className="text-right text-xs">
              <p className="font-extrabold text-slate-900">{company.razaoSocial}</p>
              <p className="text-slate-600">CNPJ: {company.cnpj}</p>
              <p className="text-slate-500">
                Gerado em {new Date(activePrintableReport.createdAt).toLocaleString("pt-BR")} • Perfil{" "}
                {ROLE_LABELS[activeRole].title}
              </p>
            </div>
          </div>

          <h2 className="text-lg font-extrabold text-slate-900">
            {activePrintableReport.reportTitle || "Relatório Analítico — NEXLIC Inteligência"}
          </h2>

          {activePrintableReport.highlights && activePrintableReport.highlights.length > 0 && (
            <div className="grid grid-cols-3 gap-3">
              {activePrintableReport.highlights.map((h, i) => (
                <div key={`print-hl-${i}`} className="border border-slate-300 rounded-lg p-2.5 text-xs">
                  <div className="text-[10px] font-bold uppercase text-slate-500">{h.label}</div>
                  <div className="font-extrabold text-slate-900 tabular-nums">{h.value}</div>
                </div>
              ))}
            </div>
          )}

          <div className="text-xs leading-relaxed whitespace-pre-wrap text-slate-800">
            {activePrintableReport.text}
          </div>

          {activePrintableReport.missingData && activePrintableReport.missingData.length > 0 && (
            <div className="border border-slate-300 rounded-lg p-3 text-xs space-y-1">
              <p className="font-bold text-slate-900">Observações de Dados Ausentes:</p>
              <ul className="list-disc pl-5 text-slate-700">
                {activePrintableReport.missingData.map((m, idx) => (
                  <li key={`print-miss-${idx}`}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
}
