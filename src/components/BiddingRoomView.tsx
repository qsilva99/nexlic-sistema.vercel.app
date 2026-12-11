import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Award,
  BarChart3,
  BellRing,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCheck,
  Gavel,
  History,
  Link2,
  Loader2,
  MessageSquareWarning,
  Plus,
  Printer,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  Volume2,
  X,
} from "lucide-react";
import {
  INITIAL_COMPANY,
  PORTAL_LINKS,
  PORTAL_QUICK_SHORTCUTS,
  calcularPrecificacaoItem,
  formatCurrency,
  formatDate,
  getPortalFeeConfig,
  getUserBadgeTone,
  getUserInitials,
  playSoftAlertBeep,
  resolvePortalUrl,
  sanitizeHttpUrl,
} from "../data/seed";
import {
  DEFAULT_ITEM_BIDDING_STRATEGY,
  buildBidScenarios,
  buildTenderFeasibilityMemory,
  computeAutomatedBidSuggestion,
  simulateBidPrice,
  type PricingAlertOptions,
} from "../lib/pricingEngine";
import { parseDateSafe, toDatetimeLocalValue } from "../lib/dates";
import { getGuaranteeCostForTarget } from "../lib/financialGuarantees";
import { getSupabaseClient } from "../lib/supabaseClient";
import {
  BRAZIL_UF_LIST,
  inferUfFromText,
  resolveEffectiveTaxConfig,
} from "../lib/taxEngine";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  BiddingStrategyMode,
  CompanyProfile,
  ExecutedPortalBidLog,
  FinancialGuarantee,
  GlobalParams,
  ItemBiddingStrategy,
  PortalFee,
  PregoeiroChatMessage,
  PricingHistoryEntry,
  RbacUser,
  Supplier,
  SupplierQuoteOption,
  TaxOperationType,
  Tender,
  TenderItem,
} from "../types";
import { BidEstimatorPanel } from "./BidEstimatorPanel";
import { FeasibilityBreakdownPanel } from "./FeasibilityBreakdownPanel";
import { PregoeiroChatPanel } from "./PregoeiroChatPanel";
import { SupplierQuotesBlock } from "./SupplierQuotesBlock";

export type AuctionStep = "preparacao" | "cockpit" | "resultado";

interface BiddingRoomViewProps {
  tenders: Tender[];
  activeTender: Tender | null;
  onSelectTender: (id: string) => void;
  activeRole: ActiveRole;
  activeEmpresaId?: string;
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  company?: CompanyProfile;
  suppliers?: Supplier[];
  financialGuarantees?: FinancialGuarantee[];
  deliveryCity?: string;
  supabaseConnected?: boolean;
  onOpenNewTenderModal: () => void;
  onOpenProposalModal?: () => void;
  onUpdateTenderMeta: (
    tenderId: string,
    patch: Partial<
      Pick<
        Tender,
        | "numeroPregao"
        | "orgao"
        | "portal"
        | "linkDisputa"
        | "dataSessao"
        | "objeto"
        | "executedPortalBids"
        | "pregoeiroChat"
      >
    >
  ) => void;
  onAddTenderItem: (tenderId: string) => void;
  onRemoveTenderItem: (tenderId: string, itemId: string) => void;
  onUpdateItem: (
    tenderId: string,
    itemId: string,
    field: keyof TenderItem,
    value:
      | number
      | string
      | SupplierQuoteOption[]
      | PricingHistoryEntry[]
      | ItemBiddingStrategy
  ) => void;
  onQuickUndercut: (
    tender: Tender,
    item: TenderItem,
    mode: "0.01" | "0.5%" | "1%" | "0.10" | "0.50" | "1.00"
  ) => void;
  onRegisterBidLog: (tender: Tender, item: TenderItem, isSafe: boolean) => void;
  onUpdateTenderResult: (
    tenderId: string,
    resultado: string,
    valorFinalVencedor?: number
  ) => void;
  onUpdateDossieStatus: (tenderId: string, docId: string, status: string) => void;
  onUploadDossieFile?: (tenderId: string, docId: string, file: File) => Promise<void>;
  onDownloadStorageFile?: (storagePath: string, fileName?: string) => Promise<void>;
  onDeleteTender?: (tenderId: string) => void;
  teamUsers?: RbacUser[];
  currentUserId?: string;
  currentUserName?: string;
  onAssignResponsible?: (
    tenderId: string,
    user: { id: string; nome: string; cargo: string }
  ) => void;
  onAssumeTender?: (tenderId: string) => void;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

interface OrganCompetitiveIntelPayload {
  orgao: string;
  cnpjOrgao: string;
  uasg: string;
  sampleSize: number;
  smallSampleWarning: boolean;
  avgDiscountPerc: number;
  medianDiscountPerc: number;
  similarObjectSampleSize: number;
  similarObjectAvgDiscountPerc: number;
  topWinners: Array<{
    nome: string;
    cnpj: string;
    wins: number;
    avgDiscountPerc: number;
    totalHomologado: number;
  }>;
  cached?: boolean;
  consultedAt: string;
}

export function BiddingRoomView({
  tenders,
  activeTender,
  onSelectTender,
  activeRole,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  portalFees,
  globalParams,
  company,
  suppliers = [],
  financialGuarantees = [],
  deliveryCity = "",
  supabaseConnected = false,
  onOpenNewTenderModal,
  onOpenProposalModal,
  onUpdateTenderMeta,
  onAddTenderItem,
  onRemoveTenderItem,
  onUpdateItem,
  onQuickUndercut,
  onRegisterBidLog,
  onUpdateTenderResult,
  onUpdateDossieStatus,
  onUploadDossieFile,
  onDownloadStorageFile,
  onDeleteTender,
  teamUsers = [],
  currentUserId = "",
  currentUserName = "",
  onAssignResponsible,
  onAssumeTender,
  onOpenPriceBankLookup,
  apiFetch,
  onNotifyToast,
}: BiddingRoomViewProps) {
  const [step, setStep] = useState<AuctionStep>("cockpit");
  const [uploadingDocId, setUploadingDocId] = useState<string | null>(null);
  const [pendingDeleteTender, setPendingDeleteTender] = useState<Tender | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string>("TODAS");
  const [expandedRobotItemId, setExpandedRobotItemId] = useState<string | null>(null);
  const [execDraftByItem, setExecDraftByItem] = useState<
    Record<string, { colocacao: string; observacao: string }>
  >({});

  const matchedPortalConnection = useMemo(() => {
    const connections = company?.portalConnections || [];
    const targetPortal = (activeTender?.portal || "").toLowerCase();
    return (
      connections.find((c) => c.ativo && targetPortal.includes(c.portal.toLowerCase())) ||
      connections.find((c) => c.ativo) ||
      null
    );
  }, [company?.portalConnections, activeTender?.portal]);

  const handleRecordExecutedPortalBid = async (
    tender: Tender,
    item: TenderItem,
    valorExecutado: number,
    travaRespeitada: boolean
  ) => {
    if (valorExecutado <= 0) {
      onNotifyToast("Informe um valor de lance válido antes de registrar.", "error");
      return;
    }
    const draft = execDraftByItem[item.id] || { colocacao: "1º Lugar", observacao: "" };
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `exec-${Date.now()}`;
    const entry: ExecutedPortalBidLog = {
      id,
      itemId: item.id,
      itemNumero: item.numero,
      valorExecutado,
      colocacaoAtual: draft.colocacao.trim() || "Em disputa",
      portal: tender.portal,
      horario: new Date().toISOString(),
      operador: matchedPortalConnection?.operadorNome || currentUserName || "Operador",
      observacao: draft.observacao.trim() || undefined,
      travaRespeitada,
    };

    const nextLogs = [entry, ...(tender.executedPortalBids || [])].slice(0, 80);
    onUpdateItem(tender.id, item.id, "meuLanceAtual", valorExecutado);
    onUpdateTenderMeta(tender.id, { executedPortalBids: nextLogs });
    onRegisterBidLog(tender, { ...item, meuLanceAtual: valorExecutado }, travaRespeitada);

    const client = getSupabaseClient();
    if (client) {
      try {
        await client.from("tender_portal_bidding_logs").insert({
          id: entry.id,
          empresa_id: activeEmpresaId,
          licitacao_id: tender.id,
          item_id: item.id,
          item_numero: item.numero,
          tipo_registro: "lance_executado",
          valor_executado: entry.valorExecutado,
          colocacao_atual: entry.colocacaoAtual,
          portal: entry.portal,
          mensagem: entry.observacao || `Lance executado Item #${item.numero}`,
          operador_nome: entry.operador,
          trava_respeitada: entry.travaRespeitada,
          registrado_em: entry.horario,
        });
      } catch {
        // Silencioso: persistência primária no Tender já concluída
      }
    }

    setExecDraftByItem((prev) => ({
      ...prev,
      [item.id]: { colocacao: draft.colocacao, observacao: "" },
    }));
    onNotifyToast(
      `Lance executado no portal (${formatCurrency(valorExecutado)} · ${entry.colocacaoAtual}) registrado!`,
      "success"
    );
  };

  const handleSavePregoeiroChat = (tenderId: string, nextChat: PregoeiroChatMessage[]) => {
    onUpdateTenderMeta(tenderId, { pregoeiroChat: nextChat });
  };

  const organIntelCacheRef = useRef<Record<string, OrganCompetitiveIntelPayload>>({});
  const [organIntelState, setOrganIntelState] = useState<{
    tenderId: string | null;
    loading: boolean;
    error: string | null;
    data: OrganCompetitiveIntelPayload | null;
  }>({ tenderId: null, loading: false, error: null, data: null });

  const loadOrganIntelligence = async (tender: Tender, forceRefresh = false) => {
    if (!apiFetch) return;
    if (!forceRefresh && organIntelCacheRef.current[tender.id]) {
      setOrganIntelState({
        tenderId: tender.id,
        loading: false,
        error: null,
        data: organIntelCacheRef.current[tender.id],
      });
      return;
    }

    const cnpjMatch = /(\d{14})/.exec(String(tender.linkDisputa || ""));
    const uasgMatch = /uasg[:\s#-]*(\d{5,6})/i.exec(`${tender.orgao} ${tender.numeroPregao}`);
    const ufGuess = inferUfFromText(tender.orgao, "");
    const qs = new URLSearchParams();
    if (cnpjMatch) qs.set("cnpjOrgao", cnpjMatch[1]);
    if (uasgMatch) qs.set("uasg", uasgMatch[1]);
    if (tender.orgao) qs.set("orgao", tender.orgao);
    if (ufGuess) qs.set("uf", ufGuess);
    if (tender.objeto) qs.set("objeto", tender.objeto.slice(0, 120));

    setOrganIntelState({ tenderId: tender.id, loading: true, error: null, data: null });
    try {
      const resp = await apiFetch(`/api/pncp/organ-intelligence?${qs.toString()}`);
      const data = await safeParseApiResponse<OrganCompetitiveIntelPayload>(resp, {
        defaultError: "Não foi possível consultar a inteligência competitiva deste órgão no PNCP.",
      });
      organIntelCacheRef.current[tender.id] = data;
      setOrganIntelState({
        tenderId: tender.id,
        loading: false,
        error: null,
        data,
      });
    } catch (err) {
      setOrganIntelState({
        tenderId: tender.id,
        loading: false,
        error: err instanceof Error ? err.message : "Erro ao consultar histórico do órgão.",
        data: null,
      });
    }
  };

  useEffect(() => {
    if (step !== "cockpit" || !activeTender || !apiFetch) return;
    if (organIntelCacheRef.current[activeTender.id]) {
      setOrganIntelState({
        tenderId: activeTender.id,
        loading: false,
        error: null,
        data: organIntelCacheRef.current[activeTender.id],
      });
      return;
    }
    void loadOrganIntelligence(activeTender, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, activeTender?.id]);

  const effectiveTaxConfig = resolveEffectiveTaxConfig(company, globalParams);
  const [simUfDestino, setSimUfDestino] = useState<string>(() =>
    inferUfFromText(activeTender?.orgao, effectiveTaxConfig.ufOrigem)
  );
  const [simTipoOperacao, setSimTipoOperacao] = useState<TaxOperationType>("mercadoria");
  const [simIcmsSt, setSimIcmsSt] = useState<boolean>(false);
  const [simComissaoPerc, setSimComissaoPerc] = useState<number>(
    effectiveTaxConfig.tabelaAliquotas.comissaoPadraoPerc || 0
  );
  const [useRealTaxEngine, setUseRealTaxEngine] = useState<boolean>(true);

  useEffect(() => {
    if (!activeTender) return;
    setSimUfDestino(inferUfFromText(activeTender.orgao, effectiveTaxConfig.ufOrigem));
  }, [activeTender?.id, activeTender?.orgao, effectiveTaxConfig.ufOrigem]);

  const feasibilityMemory = useMemo(() => {
    if (activeRole === "tecnico" || !activeTender) return null;
    const guaranteeCost = getGuaranteeCostForTarget(financialGuarantees, {
      licitacaoId: activeTender.id,
      numeroPregao: activeTender.numeroPregao,
    });
    const portalFeeCfg = getPortalFeeConfig(activeTender.portal, portalFees);
    return buildTenderFeasibilityMemory({
      tender: activeTender,
      defaultImposto: globalParams.defaultImposto,
      defaultMargem: globalParams.defaultMargem,
      portalFeeConfig: portalFeeCfg,
      custoFixoEmpresaPerc: Number(globalParams.custoFixoPerc) || 0,
      custoGarantiasTotal: guaranteeCost,
      pricingOptions: {
        alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc,
        taxConfig: effectiveTaxConfig,
        ufDestino: simUfDestino,
        tipoOperacao: simTipoOperacao,
        possuiIcmsSt: simIcmsSt,
        comissaoPerc: simComissaoPerc,
        useTaxEngine: useRealTaxEngine,
      },
    });
  }, [
    activeRole,
    activeTender,
    effectiveTaxConfig,
    financialGuarantees,
    globalParams.alertaMargemMinimaPerc,
    globalParams.custoFixoPerc,
    globalParams.defaultImposto,
    globalParams.defaultMargem,
    portalFees,
    simComissaoPerc,
    simIcmsSt,
    simTipoOperacao,
    simUfDestino,
    useRealTaxEngine,
  ]);

  const activeTeamMembers = teamUsers.filter((u) => u.ativo !== false);
  const filteredTenders = tenders.filter((t) => {
    if (ownerFilter === "TODAS") return true;
    if (ownerFilter === "MINHAS") {
      return (
        (currentUserId && t.responsavel_id === currentUserId) ||
        (currentUserName &&
          (t.responsavel_nome || "").trim().toLowerCase() ===
            currentUserName.trim().toLowerCase())
      );
    }
    if (ownerFilter === "SEM_RESPONSAVEL") {
      return !t.responsavel_id && !(t.responsavel_nome || "").trim();
    }
    return t.responsavel_id === ownerFilter || t.responsavel_nome === ownerFilter;
  });
  const [chatMonitorEnabled, setChatMonitorEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem("nexlic_chat_monitor_enabled") === "1";
    } catch {
      return false;
    }
  });
  const [chatMonitorSecondsLeft, setChatMonitorSecondsLeft] = useState<number>(15 * 60);
  const [lastChatAlertTime, setLastChatAlertTime] = useState<string>("");

  const monitoredTenders = tenders.filter(
    (t) =>
      t.resultado === "Em Disputa" ||
      t.resultado === "Aguardando Convocação"
  );

  const firePregoeiroChatAlert = (isManualTest = false) => {
    playSoftAlertBeep();
    const first = activeTender && monitoredTenders.some((m) => m.id === activeTender.id)
      ? activeTender
      : monitoredTenders[0];
    const label = first
      ? `${first.numeroPregao} (${first.portal})`
      : "Sessões em Disputa";
    const message = isManualTest
      ? `Teste de alerta ativo: acompanhe o chat do Pregoeiro em ${label}.`
      : `Lembrete 15 min: verifique o chat do Pregoeiro e possíveis convocações em ${label}!`;

    setLastChatAlertTime(
      new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    );
    onNotifyToast(message, "info");

    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") {
        try {
          new Notification("NEXLIC • Alerta de Chat do Pregoeiro", {
            body: message,
          });
        } catch {
          // ignore
        }
      }
    }
  };

  useEffect(() => {
    if (!chatMonitorEnabled || monitoredTenders.length === 0) return;
    const interval = setInterval(() => {
      setChatMonitorSecondsLeft((prev) => {
        if (prev <= 1) {
          firePregoeiroChatAlert(false);
          return 15 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatMonitorEnabled, monitoredTenders.length, activeTender?.id]);

  const handleToggleChatMonitor = async () => {
    const next = !chatMonitorEnabled;
    if (next && typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore
        }
      }
      playSoftAlertBeep();
      setChatMonitorSecondsLeft(15 * 60);
      onNotifyToast("Monitoramento sonoro/notificação a cada 15 min ativado!");
    } else if (!next) {
      onNotifyToast("Lembrete periódico de chat desativado.", "info");
    }
    setChatMonitorEnabled(next);
    try {
      localStorage.setItem("nexlic_chat_monitor_enabled", next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  const customLinkValid = sanitizeHttpUrl(activeTender?.linkDisputa);
  const directTargetUrl = resolvePortalUrl(activeTender?.portal, activeTender?.linkDisputa);

  const steps: Array<{ id: AuctionStep; number: string; title: string; subtitle: string }> = [
    {
      id: "preparacao",
      number: "1",
      title: "Registro & Preparação",
      subtitle: "Edital, Link da Sala & Custos",
    },
    {
      id: "cockpit",
      number: "2",
      title: "Cockpit de Disputa (Ao Vivo)",
      subtitle: "Portais, Lances & Semáforo",
    },
    {
      id: "resultado",
      number: "3",
      title: "Resultado & Homologação",
      subtitle: "Desfecho, Valor & Histórico",
    },
  ];

  const handleCopyBid = (val: number) => {
    if (!val || val <= 0) {
      onNotifyToast("Informe ou calcule um valor de lance antes de copiar.", "info");
      return;
    }
    const formatted = val.toFixed(2).replace(".", ",");
    navigator.clipboard?.writeText(formatted);
    onNotifyToast(`Valor R$ ${formatted} copiado! Cole (Ctrl+V) direto no portal.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200">
            Disputa ao Vivo • Cockpit NEXLIC
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Licitações & Sala de Disputa (3 Etapas)
          </h1>
          <p className="text-sm text-slate-600">
            Prepare o pregão com link direto, cubra concorrentes em tempo real com Semáforo de
            Segurança e registre a homologação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPriceBankLookup && (
            <button
              type="button"
              onClick={() => onOpenPriceBankLookup(activeTender?.itens?.[0]?.descricao || activeTender?.objeto || "")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
            >
              <Database className="w-4 h-4 text-[#0077FF]" /> Consultar Banco de Preços
            </button>
          )}
          <button
            type="button"
            onClick={onOpenNewTenderModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" /> Novo Pregão / Edital
          </button>
        </div>
      </div>

      {tenders.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-4 shadow-xs">
          <Gavel className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-bold text-slate-800 text-base">
              Nenhum pregão ou licitação cadastrada ainda
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Cadastre um edital manualmente com o link direto da sala de disputa ou importe uma
              oportunidade real pelo Radar PNCP.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenNewTenderModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Registrar Primeiro Pregão / Edital
          </button>
        </div>
      ) : (
        <>
          {/* FILTRO DE RESPONSÁVEL */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-600">Responsável:</span>
            <button
              type="button"
              onClick={() => setOwnerFilter("TODAS")}
              className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "TODAS"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Todas ({tenders.length})
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter("MINHAS")}
              className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "MINHAS"
                  ? "bg-[#0077FF] text-white border-[#0077FF]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Minhas licitações (
              {
                tenders.filter(
                  (t) =>
                    (currentUserId && t.responsavel_id === currentUserId) ||
                    (currentUserName &&
                      (t.responsavel_nome || "").trim().toLowerCase() ===
                        currentUserName.trim().toLowerCase())
                ).length
              }
              )
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter("SEM_RESPONSAVEL")}
              className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "SEM_RESPONSAVEL"
                  ? "bg-amber-500 text-white border-amber-500"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Sem responsável (
              {
                tenders.filter(
                  (t) => !t.responsavel_id && !(t.responsavel_nome || "").trim()
                ).length
              }
              )
            </button>
            {activeTeamMembers.map((member) => {
              const cnt = tenders.filter(
                (t) =>
                  t.responsavel_id === member.id ||
                  (t.responsavel_nome || "").trim().toLowerCase() ===
                    member.nome.trim().toLowerCase()
              ).length;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => setOwnerFilter(member.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                    ownerFilter === member.id
                      ? "bg-[#041128] text-white border-[#041128]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center ${
                      getUserBadgeTone(member.id || member.nome).avatar
                    }`}
                  >
                    {getUserInitials(member.nome)}
                  </span>
                  <span>
                    {member.nome.split(" ")[0]} ({cnt})
                  </span>
                </button>
              );
            })}
          </div>

          {/* SELETOR DO PREGÃO + STATUS RÁPIDO + RESPONSÁVEL + EXCLUIR */}
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0 max-w-full">
            <div className="flex gap-2 overflow-x-auto pb-1 flex-1 min-w-0">
              {filteredTenders.map((t) => {
                const isSelected = activeTender?.id === t.id;
                const respName = t.responsavel_nome || "";
                const tone = getUserBadgeTone(t.responsavel_id || respName);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectTender(t.id)}
                    className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition shrink-0 text-left cursor-pointer ${
                      isSelected
                        ? "bg-[#041128] text-white border-[#041128] shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="block">{t.numeroPregao}</span>
                      {respName && (
                        <span
                          title={`Responsável: ${respName}`}
                          className={`w-5 h-5 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center shrink-0 ${tone.avatar}`}
                        >
                          {getUserInitials(respName)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] font-normal block ${
                        isSelected ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      {t.portal} • {t.resultado || t.status}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeTender && (
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                {onAssignResponsible && (
                  <select
                    value={activeTender.responsavel_id || ""}
                    onChange={(e) => {
                      const chosen = activeTeamMembers.find((u) => u.id === e.target.value);
                      if (chosen) {
                        onAssignResponsible(activeTender.id, {
                          id: chosen.id,
                          nome: chosen.nome,
                          cargo: chosen.cargo,
                        });
                      }
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
                    title="Responsável pela licitação"
                  >
                    <option value="">
                      {activeTender.responsavel_nome
                        ? `Resp.: ${activeTender.responsavel_nome}`
                        : "Definir Responsável"}
                    </option>
                    {activeTeamMembers.map((u) => (
                      <option key={u.id} value={u.id}>
                        Resp.: {u.nome}
                      </option>
                    ))}
                  </select>
                )}

                {onAssumeTender && (
                  <button
                    type="button"
                    onClick={() => onAssumeTender(activeTender.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Assumir esta licitação
                  </button>
                )}

                <select
                  value={activeTender.resultado || "Em Andamento"}
                  onChange={(e) =>
                    onUpdateTenderResult(
                      activeTender.id,
                      e.target.value,
                      activeTender.valorFinalVencedor
                    )
                  }
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
                  title="Situação da Sessão"
                >
                  <option value="Em Andamento">Em Andamento</option>
                  <option value="Em Disputa">Em Disputa</option>
                  <option value="Aguardando Convocação">Aguardando Convocação</option>
                  <option value="Ganho / Homologado">Ganho / Homologado</option>
                  <option value="Em Recurso">Em Recurso</option>
                  <option value="Perdido / Desclassificado">Perdido / Desclassificado</option>
                </select>

                {onDeleteTender && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setPendingDeleteTender(activeTender);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                    title="Excluir esta licitação"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Excluir
                  </button>
                )}
              </div>
            )}
          </div>

          {/* PAINEL MONITOR DE CHAT DO PREGOEIRO (QUANDO EM DISPUTA / AGUARDANDO CONVOCAÇÃO) */}
          {monitoredTenders.length > 0 && (
            <div className="bg-amber-50/90 border border-amber-300 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-extrabold bg-amber-600 text-white uppercase">
                      <MessageSquareWarning className="w-3.5 h-3.5" />
                      Alerta de Chat & Acompanhamento (Pregoeiro)
                    </span>
                    <span className="text-xs font-bold text-amber-900">
                      {monitoredTenders.length} sessão(ões) ativa(s) em disputa/convocação
                    </span>
                  </div>
                  <p className="text-xs text-amber-950">
                    Monitore as mensagens do Pregoeiro para não perder convocações de anexo ou
                    reabertura de fase:{" "}
                    <strong>
                      {monitoredTenders.map((t) => `${t.numeroPregao} (${t.resultado || t.status})`).join(" • ")}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleChatMonitor()}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                      chatMonitorEnabled
                        ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                        : "bg-[#041128] hover:bg-[#0A2048] text-white"
                    }`}
                  >
                    <BellRing className={`w-3.5 h-3.5 ${chatMonitorEnabled ? "animate-pulse" : ""}`} />
                    {chatMonitorEnabled
                      ? `Alerta 15m Ativo (${String(Math.floor(chatMonitorSecondsLeft / 60)).padStart(2, "0")}:${String(
                          chatMonitorSecondsLeft % 60
                        ).padStart(2, "0")})`
                      : "Ativar Alerta Sonoro / Navegador (15 min)"}
                  </button>

                  <button
                    type="button"
                    onClick={() => firePregoeiroChatAlert(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-xs font-bold cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Testar Aviso
                  </button>

                  <a
                    href={directTargetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir Chat / Mensagens do Portal ↗
                  </a>
                </div>
              </div>

              <div className="bg-white/80 rounded-xl border border-amber-200 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <strong className="text-slate-900 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-[#0077FF]" />
                    Checklist de Notificações Push no App Oficial Compras.gov.br (Celular):
                  </strong>
                  <ol className="list-decimal list-inside text-slate-700 space-y-0.5 text-[11px]">
                    <li>Abra o app oficial <strong>Compras.gov.br</strong> (Gov.br) no celular.</li>
                    <li>Localize o pregão e toque em <strong>Favoritar / Acompanhar Compra</strong>.</li>
                    <li>Ative as <strong>Notificações Push</strong> do app para receber alertas instantâneos de mensagens do Pregoeiro.</li>
                  </ol>
                </div>
                {lastChatAlertTime && (
                  <span className="text-[11px] font-bold text-amber-900 shrink-0 tabular-nums">
                    Último aviso disparado às {lastChatAlertTime}
                  </span>
                )}
              </div>
            </div>
          )}

          {activeTender && (
            <>
              {/* BARRA DAS 3 ETAPAS VISUAIS */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {steps.map((s) => {
                  const active = step === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStep(s.id)}
                      className={`p-4 rounded-2xl border text-left transition flex items-center gap-3.5 cursor-pointer ${
                        active
                          ? "bg-[#041128] text-white border-[#041128] shadow-md"
                          : "bg-white text-slate-700 border-slate-200 hover:border-[#0077FF]/50 hover:bg-blue-50/30"
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-extrabold shrink-0 ${
                          active
                            ? "bg-[#0077FF] text-white"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {s.number}
                      </span>
                      <div className="min-w-0">
                        <span className="block text-xs sm:text-sm font-extrabold truncate">
                          {s.number}. {s.title}
                        </span>
                        <span
                          className={`block text-[11px] truncate ${
                            active ? "text-slate-300" : "text-slate-500"
                          }`}
                        >
                          {s.subtitle}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* ================================================================= */}
              {/* ETAPA 1: REGISTRO & PREPARAÇÃO                                    */}
              {/* ================================================================= */}
              {step === "preparacao" && (
                <div className="space-y-5">
                  <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">
                          1. Dados do Edital, Portal & Link Direto da Sala
                        </h2>
                        <p className="text-xs text-slate-500">
                          Configure o endereço direto da proposta/pregão para abrir com 1 clique no
                          Cockpit de Disputa.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {onOpenProposalModal && (
                          <button
                            type="button"
                            onClick={onOpenProposalModal}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
                          >
                            <Printer className="w-4 h-4 text-[#00D4AA]" /> Gerar Proposta & Declarações (PDF)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setStep("cockpit")}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                        >
                          <Rocket className="w-4 h-4" /> Ir para 2. Cockpit de Disputa
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Número do Edital / Pregão
                        </label>
                        <input
                          type="text"
                          value={activeTender.numeroPregao}
                          onChange={(e) =>
                            onUpdateTenderMeta(activeTender.id, { numeroPregao: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-slate-900"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Órgão Público</label>
                        <input
                          type="text"
                          value={activeTender.orgao}
                          onChange={(e) =>
                            onUpdateTenderMeta(activeTender.id, { orgao: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold text-slate-900"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Portal</label>
                        <select
                          value={activeTender.portal}
                          onChange={(e) =>
                            onUpdateTenderMeta(activeTender.id, { portal: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white"
                        >
                          {PORTAL_LINKS.map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 text-[#0077FF]" />
                          Link Direto da Proposta / Sala de Disputa (URL completa)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={activeTender.linkDisputa || ""}
                            onChange={(e) =>
                              onUpdateTenderMeta(activeTender.id, { linkDisputa: e.target.value })
                            }
                            placeholder="https://cnetmobile.estaleiro.serpro.gov.br/... ou URL específica do pregão"
                            className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                          />
                          {customLinkValid && (
                            <a
                              href={customLinkValid}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-blue-50 text-[#0062D6] border border-blue-200 font-bold shrink-0 hover:bg-blue-100"
                            >
                              Testar <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Data / Hora da Sessão
                        </label>
                        <input
                          type="datetime-local"
                          value={toDatetimeLocalValue(activeTender.dataSessao)}
                          onChange={(e) => {
                            if (!e.target.value) return;
                            onUpdateTenderMeta(activeTender.id, {
                              dataSessao: (parseDateSafe(e.target.value) || new Date()).toISOString(),
                            });
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300"
                        />
                      </div>

                      <div className="md:col-span-2 lg:col-span-3">
                        <label className="block font-bold text-slate-700 mb-1">
                          Objeto do Edital
                        </label>
                        <input
                          type="text"
                          value={activeTender.objeto}
                          onChange={(e) =>
                            onUpdateTenderMeta(activeTender.id, { objeto: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300"
                        />
                      </div>
                    </div>
                  </div>

                  {/* LISTA DE ITENS COM CUSTOS, FRETE, IMPOSTO E MARGEM */}
                  <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Itens da Licitação ({activeTender.itens.length}) — Custos, Frete, Impostos
                          & Margem Mínima
                        </h3>
                        <p className="text-xs text-slate-500">
                          Estes parâmetros alimentam em tempo real o Piso Seguro e o Semáforo no
                          Cockpit de Disputa.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddTenderItem(activeTender.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Adicionar Item
                      </button>
                    </div>

                    <div className="space-y-3">
                      {activeTender.itens.map((item) => {
                        const fee = getPortalFeeConfig(activeTender.portal, portalFees);
                        const calc = calcularPrecificacaoItem(
                          item,
                          globalParams.defaultImposto,
                          globalParams.defaultMargem,
                          activeRole,
                          fee,
                          activeTender.itens.length
                        );

                        return (
                          <div
                            key={item.id}
                            className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="px-2.5 py-0.5 rounded bg-[#041128] text-white font-bold">
                                Item #{item.numero}
                              </span>
                              <div className="flex items-center gap-3">
                                <span className="font-bold text-[#0062D6] tabular-nums">
                                  Piso Mínimo Desejado: {formatCurrency(calc.precoMinimoUnitario)}
                                </span>
                                {activeTender.itens.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => onRemoveTenderItem(activeTender.id, item.id)}
                                    className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                                    title="Remover item"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                              <div className="sm:col-span-6">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Descrição do Item
                                </label>
                                <input
                                  type="text"
                                  value={item.descricao}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "descricao",
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Unid.
                                </label>
                                <input
                                  type="text"
                                  value={item.unidade}
                                  onChange={(e) =>
                                    onUpdateItem(activeTender.id, item.id, "unidade", e.target.value)
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-center font-bold"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Qtd
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  value={item.qtd}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "qtd",
                                      Math.max(1, Number(e.target.value) || 1)
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white tabular-nums font-bold"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Ref. Edital (R$)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={item.valorRef}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "valorRef",
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white tabular-nums"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Custo Unitário (R$)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={item.custoFornecedor}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "custoFornecedor",
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Frete Unitário (R$)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={item.frete}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "frete",
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  Alíquota Imposto (%)
                                </label>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.impostoPerc ?? globalParams.defaultImposto}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "impostoPerc",
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                                  Margem Mín. Desejada (%)
                                </label>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.margemPerc ?? globalParams.defaultMargem}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "margemPerc",
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                                />
                              </div>
                            </div>

                            <SupplierQuotesBlock
                              item={item}
                              suppliers={suppliers}
                              deliveryCity={
                                activeTender.riscos?.entregaGarantia || deliveryCity
                              }
                              onUpdateQuotes={(quotes) =>
                                onUpdateItem(activeTender.id, item.id, "cotacoes", quotes)
                              }
                              onApplyQuote={(precoUnit, freteVal, forn) => {
                                onUpdateItem(
                                  activeTender.id,
                                  item.id,
                                  "custoFornecedor",
                                  precoUnit
                                );
                                onUpdateItem(activeTender.id, item.id, "frete", freteVal);
                                onNotifyToast(
                                  `Cotação de ${forn} aplicada (${formatCurrency(
                                    precoUnit
                                  )} + ${formatCurrency(freteVal)} frete)!`
                                );
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ================================================================= */}
              {/* ETAPA 2: COCKPIT DE DISPUTA (AO VIVO) + ATALHOS DIRETOS PORTAIS   */}
              {/* ================================================================= */}
              {step === "cockpit" && (
                <div className="space-y-5">
                  {/* BARRA DE ACESSO RÁPIDO ÀS PROPOSTAS NOS PORTAIS */}
                  <div className="bg-[#041128] text-white p-5 rounded-2xl border border-[#122B59] shadow-sm space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#0077FF]/20 text-[#66B2FF] border border-[#0077FF]/40">
                          Acesso Rápido às Propostas nos Portais
                        </span>
                        <h2 className="text-base sm:text-lg font-extrabold text-white">
                          {activeTender.numeroPregao} — {activeTender.orgao}
                        </h2>
                        <p className="text-xs text-slate-300">
                          Portal: <strong className="text-white">{activeTender.portal}</strong> •
                          Sessão: {formatDate(activeTender.dataSessao)}
                          {customLinkValid ? (
                            <span className="text-[#00D4AA] font-semibold">
                              {" "}
                              • Link direto da sala configurado
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              {" "}
                              • Sem URL específica (usando acesso direto do portal)
                            </span>
                          )}
                        </p>
                      </div>

                      <a
                        href={directTargetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#00D4AA] hover:bg-[#00be98] text-[#041128] text-xs sm:text-sm font-extrabold shadow-md transition shrink-0"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Ir Direto para Proposta / Sala do Edital ↗
                      </a>
                    </div>

                    {/* BOTÕES DE 1 CLIQUE PARA OS 5 PORTAIS OFICIAIS */}
                    <div className="pt-3 border-t border-white/10">
                      <span className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-2">
                        Atalhos Diretos aos Sites de Lances (Nova Aba):
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                        {PORTAL_QUICK_SHORTCUTS.map((portal) => {
                          const isCurrentPortal = activeTender.portal
                            .toLowerCase()
                            .includes(portal.matchKey);
                          return (
                            <a
                              key={portal.name}
                              href={portal.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition ${
                                isCurrentPortal
                                  ? "bg-[#0077FF] border-[#3395FF] text-white shadow-xs"
                                  : "bg-white/10 border-white/15 text-slate-100 hover:bg-white/20"
                              }`}
                            >
                              <span className="truncate">{portal.name}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {activeRole !== "tecnico" && (
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-end gap-3 text-xs">
                      <div className="min-w-[160px]">
                        <span className="block text-[10px] font-bold uppercase text-slate-500">
                          Regime Tributário Ativo
                        </span>
                        <strong className="text-slate-900">
                          {effectiveTaxConfig.regime} (Orig. {effectiveTaxConfig.ufOrigem})
                        </strong>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          UF Destino (Órgão)
                        </label>
                        <select
                          value={simUfDestino}
                          onChange={(e) => setSimUfDestino(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold"
                        >
                          {BRAZIL_UF_LIST.map((uf) => (
                            <option key={uf} value={uf}>
                              {uf} {uf !== effectiveTaxConfig.ufOrigem ? "(Interestadual/DIFAL)" : "(Interna)"}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Tipo Operação
                        </label>
                        <select
                          value={simTipoOperacao}
                          onChange={(e) => setSimTipoOperacao(e.target.value as TaxOperationType)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold"
                        >
                          <option value="mercadoria">Mercadoria (ICMS / DIFAL)</option>
                          <option value="servico">Serviço (ISS)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Comissão (%)
                        </label>
                        <input
                          type="number"
                          step="0.25"
                          min={0}
                          max={25}
                          value={simComissaoPerc}
                          onChange={(e) => setSimComissaoPerc(Math.max(0, Number(e.target.value) || 0))}
                          className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-bold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={simIcmsSt}
                          onChange={(e) => setSimIcmsSt(e.target.checked)}
                        />
                        ICMS-ST
                      </label>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 font-bold text-[#0062D6] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useRealTaxEngine}
                          onChange={(e) => setUseRealTaxEngine(e.target.checked)}
                        />
                        Simulador Tributário Real
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                    {/* COLUNA ESQUERDA (2/3): CALCULADORA DE LANCE EM TEMPO REAL */}
                    <div className="xl:col-span-2 space-y-4">
                      {activeTender.itens.map((item) => {
                        const fee = getPortalFeeConfig(activeTender.portal, portalFees);
                        const pricingOpts: PricingAlertOptions = {
                          alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc,
                          ...(activeRole !== "tecnico" && useRealTaxEngine
                            ? {
                                taxConfig: effectiveTaxConfig,
                                ufDestino: simUfDestino,
                                tipoOperacao: simTipoOperacao,
                                possuiIcmsSt: simIcmsSt,
                                comissaoPerc: simComissaoPerc,
                                useTaxEngine: true,
                              }
                            : {}),
                        };
                        const calc = calcularPrecificacaoItem(
                          item,
                          globalParams.defaultImposto,
                          globalParams.defaultMargem,
                          activeRole,
                          fee,
                          activeTender.itens.length,
                          pricingOpts
                        );

                        const meuLance = Number(item.meuLanceAtual) || 0;
                        const sim = simulateBidPrice(
                          item,
                          meuLance,
                          globalParams.defaultImposto,
                          globalParams.defaultMargem,
                          activeRole,
                          fee,
                          activeTender.itens.length,
                          pricingOpts
                        );
                        const scenarios = buildBidScenarios(
                          item,
                          globalParams.defaultImposto,
                          globalParams.defaultMargem,
                          activeRole,
                          fee,
                          activeTender.itens.length,
                          pricingOpts
                        );
                        const lucroUnitario = sim.lucroUnitario;
                        const lucroTotal = sim.lucroTotal;
                        const lucroPercVenda = sim.margemEfetivaPerc;
                        const isGreen = meuLance > 0 && sim.viabilitySemaphore === "verde";
                        const isYellow = meuLance > 0 && sim.viabilitySemaphore === "amarelo";
                        const isRed = meuLance > 0 && sim.viabilitySemaphore === "vermelho";
                        const breakEvenUnit = calc.breakEvenUnitario ?? calc.custoBaseUnitario;

                        return (
                          <div
                            key={item.id}
                            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-4"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-3">
                              <div className="space-y-1 max-w-xl">
                                <span className="inline-block px-2.5 py-0.5 rounded bg-slate-100 text-slate-800 text-xs font-bold tabular-nums">
                                  Item #{item.numero} • {item.qtd} {item.unidade}
                                  {item.valorRef > 0 && ` • Ref. Edital ${formatCurrency(item.valorRef)}`}
                                </span>
                                <p className="text-xs font-semibold text-slate-800 leading-relaxed">
                                  {item.descricao}
                                </p>
                              </div>

                              <div className="flex flex-wrap sm:flex-col items-end gap-1.5 shrink-0 tabular-nums">
                                <div className="bg-blue-50/90 px-3.5 py-2 rounded-xl border border-blue-200 text-right">
                                  <span className="block text-[10px] uppercase font-bold text-[#0062D6]">
                                    Meta Mínima ({calc.margemPerc}% líq.)
                                  </span>
                                  <span className="text-lg font-extrabold text-[#041128]">
                                    {formatCurrency(calc.precoMinimoUnitario)}
                                  </span>
                                </div>
                                <span className="text-[11px] font-semibold text-slate-500">
                                  Zero a zero (custo + imp.):{" "}
                                  <strong className="text-slate-700">
                                    {formatCurrency(breakEvenUnit)}
                                  </strong>
                                </span>
                              </div>
                            </div>

                            {/* CENÁRIOS RÁPIDOS DE ESTRATÉGIA */}
                            {activeRole !== "tecnico" && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="font-bold text-slate-500 uppercase">Cenários:</span>
                                {scenarios.map((sc) => (
                                  <button
                                    key={sc.id}
                                    type="button"
                                    onClick={() =>
                                      onUpdateItem(
                                        activeTender.id,
                                        item.id,
                                        "meuLanceAtual",
                                        sc.precoUnitario
                                      )
                                    }
                                    title={sc.descricao}
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-800 font-bold tabular-nums cursor-pointer transition"
                                  >
                                    {sc.label}: {formatCurrency(sc.precoUnitario)} (
                                    {sc.simulacao.margemEfetivaPerc.toFixed(1)}%)
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* ESTIMADOR DE LANCE VENCEDOR */}
                            <BidEstimatorPanel
                              empresaId={activeEmpresaId}
                              activeRole={activeRole}
                              itemDescricao={item.descricao}
                              orgao={activeTender.orgao}
                              uf={inferUfFromText(activeTender.orgao, "")}
                              quantidade={item.qtd || 1}
                              floorUnitPrice={activeRole !== "tecnico" ? breakEvenUnit : undefined}
                              referenceUnitPrice={item.valorRef > 0 ? item.valorRef : undefined}
                              targetBid={item.meuLanceAtual > 0 ? item.meuLanceAtual : undefined}
                              apiFetch={apiFetch}
                              onApplySuggestedBid={(val) =>
                                onUpdateItem(activeTender.id, item.id, "meuLanceAtual", val)
                              }
                              onNotifyToast={onNotifyToast}
                              compact
                            />

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                              {/* MENOR LANCE DO CONCORRENTE + REDUÇÃO RÁPIDA */}
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  Menor Lance Atual do Concorrente (R$ Unit.)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={item.concorrenteAtual || ""}
                                  placeholder="Digite o menor lance do concorrente..."
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "concorrenteAtual",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 tabular-nums"
                                />
                                <div className="grid grid-cols-3 gap-2">
                                  <button
                                    type="button"
                                    onClick={() => onQuickUndercut(activeTender, item, "0.01")}
                                    className="px-2.5 py-2 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold tabular-nums cursor-pointer"
                                  >
                                    - R$ 0,01
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onQuickUndercut(activeTender, item, "0.5%")}
                                    className="px-2.5 py-2 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold tabular-nums cursor-pointer"
                                  >
                                    - 0,5%
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onQuickUndercut(activeTender, item, "1%")}
                                    className="px-2.5 py-2 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold tabular-nums cursor-pointer"
                                  >
                                    - 1%
                                  </button>
                                </div>
                              </div>

                              {/* LANCE SUGERIDO + COPIAR (CTRL+V) + REGISTRAR */}
                              <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700">
                                  Lance Sugerido / Meu Lance (R$ Unit.)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={item.meuLanceAtual || ""}
                                  placeholder="Valor do seu lance..."
                                  onChange={(e) =>
                                    onUpdateItem(
                                      activeTender.id,
                                      item.id,
                                      "meuLanceAtual",
                                      Number(e.target.value)
                                    )
                                  }
                                  className={`w-full px-3.5 py-2.5 rounded-xl border-2 text-sm font-extrabold tabular-nums ${
                                    isRed
                                      ? "border-rose-500 bg-rose-50 text-rose-900"
                                      : isYellow
                                        ? "border-amber-500 bg-amber-50/60 text-amber-950"
                                        : "border-emerald-500 bg-emerald-50/30 text-emerald-950"
                                  }`}
                                />
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyBid(meuLance)}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5 text-[#0077FF]" />
                                    Copiar Valor (Ctrl+V)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onRegisterBidLog(activeTender, item, !isRed)}
                                    className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                                      isRed
                                        ? "bg-rose-600 hover:bg-rose-700"
                                        : "bg-emerald-600 hover:bg-emerald-700"
                                    }`}
                                  >
                                    {isRed ? "Registrar (Abaixo do Piso)" : "Registrar Lance"}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* MOTOR DO ROBÔ DE LANCES + TRAVA DE PISO + EXECUÇÃO NO PORTAL */}
                            {(() => {
                              const strategy: ItemBiddingStrategy = {
                                ...DEFAULT_ITEM_BIDDING_STRATEGY,
                                ...(matchedPortalConnection?.decrementoPadrao
                                  ? { decrementoValor: matchedPortalConnection.decrementoPadrao }
                                  : {}),
                                ...(item.biddingStrategy || {}),
                              };
                              const autoSuggestion = computeAutomatedBidSuggestion({
                                item,
                                strategy,
                                activeRole,
                                defaultTaxPerc: globalParams.defaultImposto,
                                defaultMarginPerc: globalParams.defaultMargem,
                                portalFee: fee,
                                totalItemsCount: activeTender.itens.length,
                              });
                              const isRobotExpanded = expandedRobotItemId === item.id;
                              const execDraft = execDraftByItem[item.id] || {
                                colocacao: "1º Lugar",
                                observacao: "",
                              };

                              const patchStrategy = (patch: Partial<ItemBiddingStrategy>) => {
                                onUpdateItem(activeTender.id, item.id, "biddingStrategy", {
                                  ...strategy,
                                  ...patch,
                                });
                              };

                              return (
                                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <Bot className="w-4 h-4 text-[#005FCC] shrink-0" />
                                      <strong className="text-slate-900">
                                        Próximo Lance Sugerido (Robô):{" "}
                                        <span className="text-sm font-extrabold text-[#005FCC] tabular-nums">
                                          {formatCurrency(autoSuggestion.suggestedUnitPrice)}/un
                                        </span>
                                      </strong>
                                      <span
                                        className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                                          autoSuggestion.travaAtivada
                                            ? "bg-amber-100 border-amber-300 text-amber-900"
                                            : !autoSuggestion.competitorBeatPossible &&
                                                (Number(item.concorrenteAtual) || 0) > 0
                                              ? "bg-rose-100 border-rose-300 text-rose-900"
                                              : "bg-emerald-100 border-emerald-300 text-emerald-800"
                                        }`}
                                      >
                                        {autoSuggestion.statusLabel}
                                      </span>
                                      {activeRole !== "tecnico" &&
                                        autoSuggestion.floorUnitPrice !== null && (
                                          <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                                            Piso rígido: {formatCurrency(autoSuggestion.floorUnitPrice)}
                                          </span>
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onUpdateItem(
                                            activeTender.id,
                                            item.id,
                                            "meuLanceAtual",
                                            autoSuggestion.suggestedUnitPrice
                                          )
                                        }
                                        className="px-2.5 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                                      >
                                        Aplicar Sugestão
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await navigator.clipboard.writeText(
                                              autoSuggestion.suggestedUnitPrice
                                                .toFixed(2)
                                                .replace(".", ",")
                                            );
                                            onNotifyToast(
                                              `Valor ${autoSuggestion.suggestedUnitPrice.toFixed(2).replace(".", ",")} copiado (pt-BR)!`,
                                              "success"
                                            );
                                          } catch {
                                            onNotifyToast("Falha ao copiar valor.", "error");
                                          }
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Copy className="w-3 h-3 text-[#005FCC]" /> Copiar Sugestão
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedRobotItemId((cur) =>
                                            cur === item.id ? null : item.id
                                          )
                                        }
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        Estratégia
                                        {isRobotExpanded ? (
                                          <ChevronUp className="w-3.5 h-3.5" />
                                        ) : (
                                          <ChevronDown className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>

                                  <p className="text-[11px] text-slate-600">{autoSuggestion.explanation}</p>

                                  {/* PONTE RÁPIDA: REGISTRAR LANCE EXECUTADO NO PORTAL */}
                                  <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
                                    <select
                                      value={execDraft.colocacao}
                                      onChange={(e) =>
                                        setExecDraftByItem((prev) => ({
                                          ...prev,
                                          [item.id]: { ...execDraft, colocacao: e.target.value },
                                        }))
                                      }
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                                    >
                                      <option value="1º Lugar">1º Lugar</option>
                                      <option value="Top 3">Top 3</option>
                                      <option value="Abaixo do Top 3">Abaixo do Top 3</option>
                                      <option value="Empate ME/EPP">Empate ME/EPP</option>
                                    </select>
                                    <input
                                      type="text"
                                      value={execDraft.observacao}
                                      onChange={(e) =>
                                        setExecDraftByItem((prev) => ({
                                          ...prev,
                                          [item.id]: { ...execDraft, observacao: e.target.value },
                                        }))
                                      }
                                      placeholder="Observação rápida da rodada (opcional)..."
                                      className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleRecordExecutedPortalBid(
                                          activeTender,
                                          item,
                                          meuLance > 0 ? meuLance : autoSuggestion.suggestedUnitPrice,
                                          !autoSuggestion.travaAtivada && !isRed
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5" /> Registrar Lance Executado
                                    </button>
                                  </div>

                                  {isRobotExpanded && (
                                    <div className="pt-3 border-t border-slate-200 space-y-3">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                        <div>
                                          <label className="block font-bold text-slate-600 mb-1">
                                            Modo da Estratégia
                                          </label>
                                          <select
                                            value={strategy.modo}
                                            onChange={(e) =>
                                              patchStrategy({
                                                modo: e.target.value as BiddingStrategyMode,
                                              })
                                            }
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                                          >
                                            <option value="cobrir_primeiro">Cobrir 1º Lugar</option>
                                            <option value="manter_top3">Manter no Top 3</option>
                                            <option value="agressivo_piso">Agressivo até Piso</option>
                                            <option value="manual_assistido">Manual Assistido</option>
                                          </select>
                                        </div>
                                        <div>
                                          <label className="block font-bold text-slate-600 mb-1">
                                            Tipo Decremento
                                          </label>
                                          <select
                                            value={strategy.decrementoTipo}
                                            onChange={(e) =>
                                              patchStrategy({
                                                decrementoTipo: e.target.value as "fixo" | "percentual",
                                              })
                                            }
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                                          >
                                            <option value="fixo">Fixo (R$)</option>
                                            <option value="percentual">Percentual (%)</option>
                                          </select>
                                        </div>
                                        <div>
                                          <label className="block font-bold text-slate-600 mb-1">
                                            Valor Decremento
                                          </label>
                                          <input
                                            type="number"
                                            step="0.01"
                                            min={0.01}
                                            value={strategy.decrementoValor}
                                            onChange={(e) =>
                                              patchStrategy({
                                                decrementoValor: Math.max(
                                                  0.01,
                                                  Number(e.target.value) || 0.01
                                                ),
                                              })
                                            }
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                                          />
                                        </div>
                                        <div>
                                          <label className="block font-bold text-slate-600 mb-1">
                                            Intervalo Reação (seg.)
                                          </label>
                                          <input
                                            type="number"
                                            min={1}
                                            value={strategy.intervaloSegundos}
                                            onChange={(e) =>
                                              patchStrategy({
                                                intervaloSegundos: Math.max(
                                                  1,
                                                  Number(e.target.value) || 5
                                                ),
                                              })
                                            }
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                                          />
                                        </div>
                                      </div>

                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="inline-flex items-center gap-1.5 font-bold text-slate-800 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={strategy.travaPisoAtiva}
                                            onChange={(e) =>
                                              patchStrategy({ travaPisoAtiva: e.target.checked })
                                            }
                                            className="rounded border-slate-300 text-[#0077FF]"
                                          />
                                          Trava Rígida de Piso Mínimo (impedir lance abaixo da margem segura)
                                        </label>

                                        {autoSuggestion.queueSteps.length > 0 && (
                                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                            <span className="font-bold text-slate-500">Fila robô:</span>
                                            {autoSuggestion.queueSteps.map((qs) => (
                                              <span
                                                key={qs.step}
                                                className={`px-2 py-0.5 rounded border tabular-nums font-bold ${
                                                  qs.atingePiso
                                                    ? "bg-amber-50 border-amber-300 text-amber-900"
                                                    : "bg-white border-slate-200 text-slate-700"
                                                }`}
                                              >
                                                #{qs.step}: {formatCurrency(qs.lanceUnitario)}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* LUCRO LÍQUIDO ESTIMADO & SEMÁFORO DE SEGURANÇA */}
                            {meuLance > 0 && (
                              <div className="space-y-2.5 pt-1">
                                {/* SEMÁFORO DE SEGURANÇA (VERDE / AMARELO / VERMELHO) */}
                                {isGreen && (
                                  <div className="p-3.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-950 flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                      <span className="w-3.5 h-3.5 rounded-full bg-emerald-600 ring-4 ring-emerald-200 shrink-0" />
                                      <span className="text-xs font-extrabold">
                                        SEMÁFORO VERDE — {sim.viabilityReason}
                                        {sim.descontoSobreEditalPerc !== null &&
                                          ` (Desconto ${sim.descontoSobreEditalPerc.toFixed(1)}% s/ edital)`}
                                      </span>
                                    </div>
                                    <span className="text-xs font-extrabold tabular-nums">
                                      Total do item: {formatCurrency(meuLance * item.qtd)}
                                    </span>
                                  </div>
                                )}

                                {isYellow && (
                                  <div className="p-3.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                      <span className="w-3.5 h-3.5 rounded-full bg-amber-500 ring-4 ring-amber-200 shrink-0" />
                                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                                        SEMÁFORO AMARELO — {sim.viabilityReason}
                                      </span>
                                    </div>
                                    <span className="text-xs font-extrabold tabular-nums">
                                      Total do item: {formatCurrency(meuLance * item.qtd)}
                                    </span>
                                  </div>
                                )}

                                {isRed && (
                                  <div className="p-3.5 rounded-xl bg-rose-600 text-white border border-rose-700 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                                    <div className="flex items-center gap-2.5">
                                      <span className="w-3.5 h-3.5 rounded-full bg-white ring-4 ring-rose-400 shrink-0" />
                                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                                        <AlertOctagon className="w-4 h-4 shrink-0" />
                                        {sim.abaixoDoBreakEven || sim.taxBreakdown?.isPrejuizo
                                          ? "Este lance gera prejuízo"
                                          : `SEMÁFORO VERMELHO — ${sim.viabilityReason}`}
                                      </span>
                                    </div>
                                    <span className="text-xs font-extrabold tabular-nums">
                                      Total do item: {formatCurrency(meuLance * item.qtd)}
                                    </span>
                                  </div>
                                )}

                                {/* CARD DE LUCRO LÍQUIDO ESTIMADO (R$ E %) */}
                                {activeRole !== "tecnico" && (
                                  <div className="space-y-2.5">
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
                                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                        <span className="block text-[10px] font-bold uppercase text-slate-500">
                                          Lucro Líq. Estimado (Unit.)
                                        </span>
                                        <strong
                                          className={`text-sm font-extrabold ${
                                            lucroUnitario > 0 ? "text-emerald-700" : "text-rose-700"
                                          }`}
                                        >
                                          {formatCurrency(lucroUnitario)}
                                        </strong>
                                      </div>
                                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                        <span className="block text-[10px] font-bold uppercase text-slate-500">
                                          Lucro Líq. Total ({item.qtd} {item.unidade})
                                        </span>
                                        <strong
                                          className={`text-sm font-extrabold ${
                                            lucroTotal > 0 ? "text-emerald-700" : "text-rose-700"
                                          }`}
                                        >
                                          {formatCurrency(lucroTotal)}
                                        </strong>
                                      </div>
                                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                        <span className="block text-[10px] font-bold uppercase text-slate-500">
                                          Margem Líquida Real (%)
                                        </span>
                                        <strong
                                          className={`text-sm font-extrabold ${
                                            isGreen
                                              ? "text-emerald-700"
                                              : isYellow
                                                ? "text-amber-700"
                                                : "text-rose-700"
                                          }`}
                                        >
                                          {lucroPercVenda.toFixed(1)}%
                                        </strong>
                                      </div>
                                    </div>

                                    {sim.taxBreakdown && (
                                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1 tabular-nums">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <strong className="text-slate-900">
                                            Composição Tributária ({sim.taxBreakdown.regime} •{" "}
                                            {sim.taxBreakdown.ufOrigem} → {sim.taxBreakdown.ufDestino})
                                          </strong>
                                          <span className="font-bold text-slate-800">
                                            Carga Efetiva: {sim.taxBreakdown.cargaTributariaEfetivaPerc.toFixed(2)}% (
                                            {formatCurrency(sim.taxBreakdown.cargaTributariaUnitario)}/un)
                                          </span>
                                        </div>
                                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-600">
                                          {sim.taxBreakdown.aliquotaSimplesOuFederalPerc > 0 && (
                                            <span>DAS/Base: {sim.taxBreakdown.aliquotaSimplesOuFederalPerc.toFixed(2)}%</span>
                                          )}
                                          {sim.taxBreakdown.icmsProprioPerc > 0 && (
                                            <span>ICMS Próprio: {sim.taxBreakdown.icmsProprioPerc.toFixed(2)}%</span>
                                          )}
                                          {sim.taxBreakdown.difalPerc > 0 && (
                                            <span className="font-bold text-amber-800">
                                              DIFAL: {sim.taxBreakdown.difalPerc.toFixed(2)}%
                                            </span>
                                          )}
                                          {sim.taxBreakdown.icmsStPerc > 0 && (
                                            <span>ICMS-ST: {sim.taxBreakdown.icmsStPerc.toFixed(2)}%</span>
                                          )}
                                          {sim.taxBreakdown.pisCofinsPerc > 0 && (
                                            <span>PIS/COFINS: {sim.taxBreakdown.pisCofinsPerc.toFixed(2)}%</span>
                                          )}
                                          {sim.taxBreakdown.issPerc > 0 && (
                                            <span>ISS: {sim.taxBreakdown.issPerc.toFixed(2)}%</span>
                                          )}
                                          {sim.taxBreakdown.irpjCsllPerc > 0 && (
                                            <span>IRPJ/CSLL: {sim.taxBreakdown.irpjCsllPerc.toFixed(2)}%</span>
                                          )}
                                          <span>Frete/Seg: {formatCurrency(sim.taxBreakdown.freteESeguroUnitario)}</span>
                                          <span>Portal: {formatCurrency(sim.taxBreakdown.taxaPortalUnitario)}</span>
                                          {sim.taxBreakdown.comissaoUnitario > 0 && (
                                            <span>Comissão: {formatCurrency(sim.taxBreakdown.comissaoUnitario)}</span>
                                          )}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* COLUNA DIREITA (1/3): INTELIGÊNCIA DO ÓRGÃO, DOSSIÊ & HISTÓRICO */}
                    <div className="space-y-4">
                      {apiFetch && (
                        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                              <BarChart3 className="w-4 h-4 text-[#0077FF]" /> Referência Competitiva do Órgão
                            </h3>
                            <button
                              type="button"
                              disabled={organIntelState.loading}
                              onClick={() => void loadOrganIntelligence(activeTender, true)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                              title="Atualizar histórico do órgão no PNCP"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${organIntelState.loading ? "animate-spin" : ""}`}
                              />
                              Atualizar
                            </button>
                          </div>

                          {organIntelState.loading && (
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-slate-600">
                              <Loader2 className="w-4 h-4 animate-spin text-[#0077FF]" />
                              Consultando contratos e atas homologadas deste órgão no PNCP...
                            </div>
                          )}

                          {!organIntelState.loading && organIntelState.error && (
                            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                              <strong className="block font-bold">Histórico PNCP indisponível agora</strong>
                              <p className="text-[11px]">{organIntelState.error}</p>
                            </div>
                          )}

                          {!organIntelState.loading &&
                            !organIntelState.error &&
                            organIntelState.data &&
                            organIntelState.tenderId === activeTender.id && (
                              <div className="space-y-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-bold tabular-nums">
                                    Amostra: {organIntelState.data.sampleSize} processo(s)
                                  </span>
                                  {organIntelState.data.smallSampleWarning && (
                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold inline-flex items-center gap-1">
                                      <AlertTriangle className="w-3 h-3" /> Amostra pequena (&lt; 5)
                                    </span>
                                  )}
                                  {organIntelState.data.cached && (
                                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0062D6] border border-blue-200 text-[10px] font-bold">
                                      Cache 24h
                                    </span>
                                  )}
                                </div>

                                <div className="grid grid-cols-2 gap-2 tabular-nums">
                                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                                      Desconto Médio Vencedor
                                    </span>
                                    <strong className="text-sm font-extrabold text-slate-900">
                                      {organIntelState.data.avgDiscountPerc > 0
                                        ? `${organIntelState.data.avgDiscountPerc.toFixed(1)}%`
                                        : "Sem base"}
                                    </strong>
                                  </div>
                                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                                      Objeto Similar ({organIntelState.data.similarObjectSampleSize})
                                    </span>
                                    <strong className="text-sm font-extrabold text-[#0062D6]">
                                      {organIntelState.data.similarObjectAvgDiscountPerc > 0
                                        ? `${organIntelState.data.similarObjectAvgDiscountPerc.toFixed(1)}%`
                                        : "N/D"}
                                    </strong>
                                  </div>
                                </div>

                                {organIntelState.data.topWinners.length > 0 ? (
                                  <div className="space-y-1.5">
                                    <span className="block text-[10px] font-bold uppercase text-slate-500">
                                      Vencedores Recorrentes no Órgão
                                    </span>
                                    <div className="space-y-1.5">
                                      {organIntelState.data.topWinners.slice(0, 4).map((w, idx) => (
                                        <div
                                          key={`${w.cnpj || w.nome}-${idx}`}
                                          className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                                        >
                                          <div className="min-w-0">
                                            <strong className="block text-[11px] text-slate-900 truncate">
                                              {w.nome}
                                            </strong>
                                            <span className="text-[10px] text-slate-500 tabular-nums">
                                              {w.wins} vitória(s) · {formatCurrency(w.totalHomologado)}
                                            </span>
                                          </div>
                                          {w.avgDiscountPerc > 0 && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] tabular-nums shrink-0">
                                              -{w.avgDiscountPerc.toFixed(1)}%
                                            </span>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-slate-500">
                                    Sem vencedores recentes identificados no PNCP para este órgão nos últimos 12 meses.
                                  </p>
                                )}
                              </div>
                            )}
                        </div>
                      )}

                      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <FileCheck className="w-4 h-4 text-[#0077FF]" /> Dossiê & Documentos da
                          Disputa
                        </h3>
                        <div className="space-y-2">
                          {(activeTender.dossieDisputa || []).map((doc) => (
                            <div
                              key={doc.id}
                              className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                            >
                              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                                <span className="font-medium text-slate-800">{doc.nome}</span>
                                <select
                                  value={doc.status}
                                  onChange={(e) =>
                                    onUpdateDossieStatus(activeTender.id, doc.id, e.target.value)
                                  }
                                  className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                                    doc.status === "Enviado no Portal"
                                      ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                      : doc.status === "Anexado"
                                        ? "bg-blue-100 text-blue-800 border-blue-300"
                                        : "bg-amber-100 text-amber-800 border-amber-300"
                                  }`}
                                >
                                  <option value="Pendente">Pendente</option>
                                  <option value="Anexado">Anexado</option>
                                  <option value="Enviado no Portal">Enviado no Portal</option>
                                </select>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                                <span className="text-[11px] text-slate-500 truncate max-w-[170px]">
                                  {doc.arquivoNome ||
                                    (supabaseConnected
                                      ? "Nenhum arquivo no bucket"
                                      : "Anexo local/Supabase")}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {doc.arquivoPath && onDownloadStorageFile && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onDownloadStorageFile(doc.arquivoPath!, doc.arquivoNome)
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold cursor-pointer"
                                    >
                                      <Download className="w-3 h-3" /> Baixar
                                    </button>
                                  )}
                                  {onUploadDossieFile && (
                                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-blue-50 text-[#0062D6] border border-blue-200 text-[10px] font-bold cursor-pointer">
                                      {uploadingDocId === doc.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Upload className="w-3 h-3" />
                                      )}
                                      {doc.arquivoNome ? "Trocar" : "Anexar"}
                                      <input
                                        type="file"
                                        accept=".pdf,.png,.jpg,.jpeg,.xml,.doc,.docx"
                                        className="hidden"
                                        onChange={async (e) => {
                                          const file = e.target.files?.[0];
                                          e.target.value = "";
                                          if (!file) return;
                                          setUploadingDocId(doc.id);
                                          try {
                                            await onUploadDossieFile(activeTender.id, doc.id, file);
                                          } finally {
                                            setUploadingDocId(null);
                                          }
                                        }}
                                      />
                                    </label>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* PORTAL CONECTADO & LANCES EXECUTADOS NO PORTAL */}
                      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <Link2 className="w-4 h-4 text-[#0077FF]" /> Ponte com o Portal
                          </h3>
                          <a
                            href={sanitizeHttpUrl(matchedPortalConnection?.urlPortal) || directTargetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041128] text-white font-bold text-[11px]"
                          >
                            Abrir Portal <ExternalLink className="w-3 h-3 text-[#00D4AA]" />
                          </a>
                        </div>
                        {matchedPortalConnection ? (
                          <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1">
                            <strong className="block text-slate-900">
                              {matchedPortalConnection.portal} · Operador:{" "}
                              {matchedPortalConnection.operadorNome || "Cadastrado"}
                            </strong>
                            <span className="text-[11px] text-slate-600 block">
                              Autenticação: {matchedPortalConnection.tipoAutenticacao.replace(/_/g, " ")}
                              {matchedPortalConnection.validadeCertificado
                                ? ` · Validade: ${matchedPortalConnection.validadeCertificado}`
                                : ""}
                            </span>
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            Configure o operador e certificado do portal em &ldquo;Configurações da Empresa → Portais de Licitação&rdquo;.
                          </p>
                        )}

                        {(activeTender.executedPortalBids || []).length > 0 && (
                          <div className="space-y-1.5 max-h-44 overflow-y-auto pt-1 border-t border-slate-100">
                            <span className="block text-[10px] font-bold uppercase text-slate-500">
                              Lances Executados no Portal ({activeTender.executedPortalBids?.length})
                            </span>
                            {(activeTender.executedPortalBids || []).slice(0, 8).map((eb) => (
                              <div
                                key={eb.id}
                                className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <strong className="text-slate-900 tabular-nums">
                                    Item #{eb.itemNumero} · {formatCurrency(eb.valorExecutado)}
                                  </strong>
                                  <span className="block text-[10px] text-slate-500 truncate">
                                    {eb.colocacaoAtual} · {eb.operador}
                                    {eb.observacao ? ` · ${eb.observacao}` : ""}
                                  </span>
                                </div>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                    eb.travaRespeitada
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-rose-100 text-rose-800"
                                  }`}
                                >
                                  {eb.travaRespeitada ? "Piso OK" : "Fora Piso"}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* CENTRAL DE CONTATO COM O PREGOEIRO */}
                      <PregoeiroChatPanel
                        tender={activeTender}
                        company={company || INITIAL_COMPANY}
                        activeEmpresaId={activeEmpresaId}
                        currentUserId={currentUserId}
                        currentUserName={currentUserName || "Operador"}
                        onSavePregoeiroChat={handleSavePregoeiroChat}
                        onNotifyToast={onNotifyToast}
                      />

                      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <History className="w-4 h-4 text-[#0077FF]" /> Histórico de Lances da
                          Sessão
                        </h3>
                        {(activeTender.historicoLances || []).length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Nenhum lance registrado nesta sessão ainda.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-64 overflow-y-auto">
                            {activeTender.historicoLances.map((hl) => (
                              <div
                                key={hl.id}
                                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <span className="font-bold text-slate-800 tabular-nums">
                                    Item #{hl.itemNumero} — {formatCurrency(hl.valor)}
                                  </span>
                                  <span className="block text-[11px] text-slate-500 tabular-nums">
                                    Horário: {hl.horario}
                                  </span>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    hl.status.includes("Seguro")
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-rose-100 text-rose-800"
                                  }`}
                                >
                                  {hl.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {activeRole !== "tecnico" && feasibilityMemory && (
                    <FeasibilityBreakdownPanel
                      activeRole={activeRole}
                      tender={activeTender}
                      company={company || INITIAL_COMPANY}
                      memory={feasibilityMemory}
                      cenarioNome="Lances Atuais — Sala de Disputa"
                      compact
                      onNotifyToast={onNotifyToast}
                    />
                  )}
                </div>
              )}

              {/* ================================================================= */}
              {/* ETAPA 3: RESULTADO & HOMOLOGAÇÃO                                  */}
              {/* ================================================================= */}
              {step === "resultado" && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-5">
                    <div className="border-b border-slate-100 pb-3">
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Award className="w-5 h-5 text-[#0077FF]" />
                        3. Resultado & Homologação do Processo
                      </h2>
                      <p className="text-xs text-slate-500">
                        Defina o desfecho oficial do pregão e o valor final vencedor para alimentar
                        os indicadores do Dashboard.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <span className="block text-xs font-bold text-slate-700">
                        Status Atual:{" "}
                        <strong className="text-[#041128]">
                          {activeTender.resultado || "Em Andamento"}
                        </strong>
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTenderResult(
                              activeTender.id,
                              "Em Disputa",
                              activeTender.valorFinalVencedor
                            )
                          }
                          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                            activeTender.resultado === "Em Disputa"
                              ? "bg-[#0077FF] text-white border-[#0062D6] shadow-xs"
                              : "bg-blue-50 text-[#005FCC] border-blue-200 hover:bg-blue-100"
                          }`}
                        >
                          <Gavel className="w-4 h-4" />
                          Em Disputa
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTenderResult(
                              activeTender.id,
                              "Aguardando Convocação",
                              activeTender.valorFinalVencedor
                            )
                          }
                          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                            activeTender.resultado === "Aguardando Convocação"
                              ? "bg-amber-600 text-white border-amber-700 shadow-xs"
                              : "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100"
                          }`}
                        >
                          <BellRing className="w-4 h-4" />
                          Aguardando Convocação
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTenderResult(
                              activeTender.id,
                              "Ganho / Homologado",
                              activeTender.valorFinalVencedor ||
                                activeTender.itens.reduce(
                                  (acc, it) =>
                                    acc +
                                    (Number(it.meuLanceAtual) || Number(it.valorRef) || 0) *
                                      (Number(it.qtd) || 1),
                                  0
                                )
                            )
                          }
                          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                            activeTender.resultado === "Ganho / Homologado" ||
                            activeTender.resultado === "Vencida"
                              ? "bg-emerald-600 text-white border-emerald-700 shadow-xs"
                              : "bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100"
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Ganho / Homologado
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTenderResult(
                              activeTender.id,
                              "Em Recurso",
                              activeTender.valorFinalVencedor
                            )
                          }
                          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                            activeTender.resultado === "Em Recurso"
                              ? "bg-amber-500 text-white border-amber-600 shadow-xs"
                              : "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100"
                          }`}
                        >
                          <ShieldAlert className="w-4 h-4" />
                          Em Recurso
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTenderResult(
                              activeTender.id,
                              "Perdido / Desclassificado",
                              activeTender.valorFinalVencedor
                            )
                          }
                          className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                            activeTender.resultado === "Perdido / Desclassificado" ||
                            activeTender.resultado === "Perdida"
                              ? "bg-rose-600 text-white border-rose-700 shadow-xs"
                              : "bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100"
                          }`}
                        >
                          <AlertOctagon className="w-4 h-4" />
                          Perdido / Desclassificado
                        </button>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="font-bold text-slate-700">
                          Valor Final Vencedor / Adjudicado (R$ Global)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const sum = activeTender.itens.reduce(
                              (acc, it) =>
                                acc +
                                (Number(it.meuLanceAtual) || Number(it.valorRef) || 0) *
                                  (Number(it.qtd) || 1),
                              0
                            );
                            onUpdateTenderResult(
                              activeTender.id,
                              activeTender.resultado || "Ganho / Homologado",
                              Number(sum.toFixed(2))
                            );
                          }}
                          className="text-[11px] font-bold text-[#0077FF] hover:underline cursor-pointer"
                        >
                          Calcular pelos lances atuais dos itens
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="number"
                          step="0.01"
                          value={activeTender.valorFinalVencedor || ""}
                          placeholder="0,00"
                          onChange={(e) =>
                            onUpdateTenderResult(
                              activeTender.id,
                              activeTender.resultado || "Em Andamento",
                              Number(e.target.value) || 0
                            )
                          }
                          className="flex-1 min-w-[180px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-extrabold text-emerald-800 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTenderResult(
                              activeTender.id,
                              "Em Andamento",
                              activeTender.valorFinalVencedor
                            )
                          }
                          className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          Voltar para Em Andamento
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-[#0077FF]" /> Histórico de Lances da
                      Sessão ({activeTender.historicoLances?.length || 0})
                    </h3>

                    {(activeTender.historicoLances || []).length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Nenhum lance foi registrado no Cockpit de Disputa ainda.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-80 overflow-y-auto">
                        {activeTender.historicoLances.map((hl) => (
                          <div
                            key={hl.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-800 tabular-nums">
                                Item #{hl.itemNumero} — {formatCurrency(hl.valor)}
                              </span>
                              <span className="block text-[11px] text-slate-500 tabular-nums">
                                Horário: {hl.horario}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                hl.status.includes("Seguro")
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {hl.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DE PREGÃO */}
      {pendingDeleteTender && onDeleteTender && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteTender(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-rose-950 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-300" />
                <h3 className="text-sm font-bold">Confirmar Exclusão de Licitação</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteTender(null)}
                className="p-1 rounded-lg text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 font-semibold leading-relaxed">
                Tem certeza que deseja excluir este registro?
              </p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <strong className="text-slate-900 block">{pendingDeleteTender.numeroPregao}</strong>
                <span className="text-slate-500">
                  {pendingDeleteTender.orgao} · {pendingDeleteTender.portal}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeleteTender(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTender(pendingDeleteTender.id);
                    setPendingDeleteTender(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Excluir Definitivamente
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
