import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  BookmarkCheck,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  ExternalLink,
  FileArchive,
  FileCheck,
  FileSpreadsheet,
  Gavel,
  History,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Printer,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingDown,
  Truck,
  Upload,
  UserCheck,
  Warehouse,
} from "lucide-react";
import {
  calcularPrecificacaoItem,
  computeEmpenhoDeadlineInfo,
  computeWarrantyEndDate,
  ensureMandatoryComplianceDocs,
  formatCurrency,
  formatShortDate,
  getComplianceDocSemaphore,
  getDefaultLei14133Requirements,
  getPortalFeeConfig,
  getUserBadgeTone,
  getUserInitials,
  resolvePortalUrl,
  sanitizeHttpUrl,
  slugifyGoogle,
  slugifyML,
} from "../data/seed";
import {
  buildBidScenarios,
  compareSupplierQuotes,
  simulateBidPrice,
} from "../lib/pricingEngine";
import { exportTenderQuoteToExcel } from "../lib/spreadsheetImport";
import { parseLocalDateEndOfDay, todayLocalISO, toLocalISO } from "../lib/dates";
import { printElementById } from "../lib/printArea";
import {
  exportConsolidatedHabilitacaoZip,
  fetchComplianceSanctionsViaApi,
  type SanctionsCheckClientResult,
} from "../lib/habilitacaoDossier";
import type { PriceBankDataset } from "../lib/priceBank";
import type {
  ActiveRole,
  AnalysisSubTab,
  CompanyProfile,
  ComplianceDoc,
  GlobalParams,
  InventoryItem,
  ItemBiddingStrategy,
  PortalFee,
  PregoeiroChatMessage,
  PricingHistoryEntry,
  RbacUser,
  Supplier,
  SupplierQuoteOption,
  SupplierQuoteRequest,
  SupplierWarranty,
  Tender,
  TenderAttachment,
  TenderComment,
  TenderEmpenho,
  TenderItem,
  TenderRequirement,
  TenderRequirementCategory,
  TenderTask,
  TenderTimelineEvent,
  WarrantyUnit,
} from "../types";
import type { LegalDocType } from "./Modals";
import { PregoeiroChatPanel } from "./PregoeiroChatPanel";
import { SupplierQuotesBlock } from "./SupplierQuotesBlock";
import { SupplierRfqPanel, isRfqOverdue } from "./SupplierRfqPanel";
import {
  SpreadsheetImportModal,
  type ConfirmedSpreadsheetImportPayload,
} from "./SpreadsheetImportModal";
import { ItemHomologatedPricesModal } from "./HomologatedPricesPanel";
import { TenderTeamFilesTab } from "./TenderTeamFilesTab";
import { TenderStatusBadge } from "./StatusBadge";

interface LastPurchaseMatch {
  preco: number;
  data: string;
  fornecedor: string;
  produtoNome: string;
}

interface StockMatch {
  item: InventoryItem;
  fisico: number;
  reservadoTotal: number;
  reservadoEsteEdital: number;
  disponivel: number;
}

interface WorkspaceViewProps {
  tenders: Tender[];
  selectedTender: Tender | null;
  onSelectTender: (id: string) => void;
  analysisSubTab: AnalysisSubTab;
  onSelectSubTab: (tab: AnalysisSubTab) => void;
  activeRole: ActiveRole;
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  suppliers: Supplier[];
  inventory: InventoryItem[];
  company: CompanyProfile;
  batchMarginInput: number;
  batchTaxInput: number;
  onChangeBatchMargin: (v: number) => void;
  onChangeBatchTax: (v: number) => void;
  onApplyBatchMarginAndTax: () => void;
  onOpenNewTenderModal: () => void;
  onRequestApproval: (tender: Tender) => void;
  onOpenLegalModal: () => void;
  onOpenProposalModal: () => void;
  onOpenFullDossier: () => void;
  onOpenAuditorModal: (item: TenderItem) => void;
  onUpdateTenderResult: (tenderId: string, resultado: string, valorFinalVencedor?: number) => void;
  onDeleteTender?: (tenderId: string) => void;
  onGoToBiddingRoom?: (tenderId: string) => void;
  onUpdateItem: (
    tenderId: string,
    itemId: string,
    field: keyof TenderItem,
    value: number | string | SupplierQuoteOption[] | PricingHistoryEntry[] | ItemBiddingStrategy
  ) => void;
  activeEmpresaId?: string;
  onSavePregoeiroChat?: (tenderId: string, nextChat: PregoeiroChatMessage[]) => void;
  onUpdateEmpenho: (tenderId: string, patch: Partial<TenderEmpenho>) => void;
  onReserveStockForTender: (inventoryItemId: string, tenderId: string, qtd: number) => void;
  onDeductStockForEmpenho: (inventoryItemId: string, tender: Tender, qtd: number) => void;
  onRegisterWarranty?: (w: Omit<SupplierWarranty, "id">) => void;
  onGenerateLegalDocText?: (docType: LegalDocType, tender: Tender, motivo: string) => string;
  teamUsers?: RbacUser[];
  currentUserId?: string;
  currentUserName?: string;
  onAssignResponsible?: (
    tenderId: string,
    user: { id: string; nome: string; cargo: string }
  ) => void;
  onAssumeTender?: (tenderId: string) => void;
  complianceDocs?: ComplianceDoc[];
  onExtractEditalRequirements?: (
    tender: Tender,
    editalText?: string,
    pdfBase64?: string
  ) => Promise<void>;
  onUpdateTenderRequirements?: (tenderId: string, requirements: TenderRequirement[]) => void;
  onAttachComplianceDocFromTender?: (docId: string | null, file: File) => Promise<void>;
  onGoToComplianceDocs?: () => void;
  apiFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  onSaveQuoteRequests?: (
    tenderId: string,
    quoteRequests: SupplierQuoteRequest[],
    auditDescription: string
  ) => void;
  onApplyRfqSupplierQuote?: (
    tenderId: string,
    itemId: string,
    quote: {
      fornecedor: string;
      whatsapp?: string;
      precoUnitario: number;
      frete: number;
      prazoEntrega: string;
    },
    updatedQuoteRequests: SupplierQuoteRequest[],
    auditDescription: string
  ) => void;
  onConfirmSpreadsheetImport?: (
    payload: ConfirmedSpreadsheetImportPayload,
    tenderId?: string
  ) => void;
  onUpdateTenderTeamData?: (
    tenderId: string,
    patch: {
      tasks?: TenderTask[];
      comments?: TenderComment[];
      attachments?: TenderAttachment[];
      timelineEvents?: TenderTimelineEvent[];
    },
    auditDescription: string
  ) => void;
  onDownloadStorageFile?: (storagePath: string, fileName?: string) => Promise<void>;
  onPreviewStorageFile?: (storagePath: string) => Promise<{ url: string; mimeType: string }>;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  priceBank?: PriceBankDataset | null;
  autoOpenRfqTenderId?: string | null;
  onConsumeAutoOpenRfq?: () => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function WorkspaceView({
  tenders,
  selectedTender,
  onSelectTender,
  analysisSubTab,
  onSelectSubTab,
  activeRole,
  portalFees,
  globalParams,
  suppliers,
  inventory,
  company,
  batchMarginInput,
  batchTaxInput,
  onChangeBatchMargin,
  onChangeBatchTax,
  onApplyBatchMarginAndTax,
  onOpenNewTenderModal,
  onRequestApproval,
  onOpenLegalModal,
  onOpenProposalModal,
  onOpenFullDossier,
  onOpenAuditorModal,
  onUpdateTenderResult,
  onDeleteTender,
  onGoToBiddingRoom,
  onUpdateItem,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  onSavePregoeiroChat,
  onUpdateEmpenho,
  onReserveStockForTender,
  onDeductStockForEmpenho,
  onRegisterWarranty,
  onGenerateLegalDocText,
  teamUsers = [],
  currentUserId = "",
  currentUserName = "",
  onAssignResponsible,
  onAssumeTender,
  complianceDocs = [],
  onExtractEditalRequirements,
  onUpdateTenderRequirements,
  onAttachComplianceDocFromTender,
  onGoToComplianceDocs,
  apiFetch,
  onSaveQuoteRequests,
  onApplyRfqSupplierQuote,
  onConfirmSpreadsheetImport,
  onUpdateTenderTeamData,
  onDownloadStorageFile,
  onPreviewStorageFile,
  onOpenPriceBankLookup,
  priceBank,
  autoOpenRfqTenderId,
  onConsumeAutoOpenRfq,
  onNotifyToast,
}: WorkspaceViewProps) {
  const activePortalFee = getPortalFeeConfig(selectedTender?.portal, portalFees);
  const directRoomUrl = selectedTender
    ? resolvePortalUrl(selectedTender.portal, selectedTender.linkDisputa)
    : null;
  const hasCustomRoomLink = Boolean(sanitizeHttpUrl(selectedTender?.linkDisputa));

  const [pieceType, setPieceType] = useState<LegalDocType>("esclarecimento");
  const [pieceMotivo, setPieceMotivo] = useState("");
  const [pieceText, setPieceText] = useState("");
  const [pendingDeleteTender, setPendingDeleteTender] = useState<Tender | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string>("TODAS");
  const [extractingReqs, setExtractingReqs] = useState(false);
  const [reqSourceText, setReqSourceText] = useState("");
  const [uploadingReqDocId, setUploadingReqDocId] = useState<string | null>(null);
  const [exportingDossierZip, setExportingDossierZip] = useState(false);
  const [checkingSanctions, setCheckingSanctions] = useState(false);
  const [sanctionsResult, setSanctionsResult] = useState<SanctionsCheckClientResult | null>(null);
  const [newReqCategory, setNewReqCategory] = useState<TenderRequirementCategory>(
    "Qualificação Técnica"
  );
  const [newReqTitle, setNewReqTitle] = useState("");
  const [newReqDesc, setNewReqDesc] = useState("");
  const [expandedPricingItemId, setExpandedPricingItemId] = useState<string | null>(null);
  const [simBidValues, setSimBidValues] = useState<Record<string, number>>({});
  const [historyNoteInput, setHistoryNoteInput] = useState<Record<string, string>>({});
  const [rfqModalState, setRfqModalState] = useState<{
    open: boolean;
    view: "request" | "responses";
    autoSelectCompatible?: boolean;
  }>({ open: false, view: "request" });

  useEffect(() => {
    if (selectedTender && autoOpenRfqTenderId && selectedTender.id === autoOpenRfqTenderId) {
      setRfqModalState({ open: true, view: "request", autoSelectCompatible: true });
      onConsumeAutoOpenRfq?.();
    }
  }, [selectedTender, autoOpenRfqTenderId, onConsumeAutoOpenRfq]);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [homologatedItemModal, setHomologatedItemModal] = useState<TenderItem | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<{
    fileName: string;
    url: string;
    mimeType: string;
  } | null>(null);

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

  const [hasEmpenhoWarranty, setHasEmpenhoWarranty] = useState(false);
  const [empWarFornecedor, setEmpWarFornecedor] = useState("");
  const [empWarValor, setEmpWarValor] = useState(12);
  const [empWarUnidade, setEmpWarUnidade] = useState<WarrantyUnit>("Meses");
  const [empWarInicio, setEmpWarInicio] = useState(() => todayLocalISO());

  const buildFallbackPiece = (t: Tender, type: LegalDocType, motivoStr: string): string => {
    if (onGenerateLegalDocText) {
      return onGenerateLegalDocText(type, t, motivoStr);
    }
    const rep =
      company.sociosRepresentantes?.find((r) => r.principal) ||
      company.sociosRepresentantes?.[0];
    const repNome = rep?.nome || company.representante || "Representante Legal";
    const repCpf = rep?.cpf || company.cpfRepresentante || "-";
    const repCargo = rep?.cargo || company.cargoRepresentante || "Sócio-Administrador";
    const titleMap: Record<LegalDocType, string> = {
      esclarecimento: "PEDIDO DE ESCLARECIMENTO AO EDITAL",
      impugnacao: "IMPUGNAÇÃO ADMINISTRATIVA AO EDITAL",
      recurso: "RAZÕES DE RECURSO ADMINISTRATIVO",
      contrarrazoes: "CONTRARRAZÕES DE RECURSO ADMINISTRATIVO",
      declaracoes: "DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021)",
    };
    return `ILUSTRÍSSIMO(A) SENHOR(A) PREGOEIRO(A) / AGENTE DE CONTRATAÇÃO DO(A) ${t.orgao}\n\nRef.: ${t.numeroPregao} (${t.portal})\nAssunto: ${titleMap[type]}\n\nA empresa ${company.razaoSocial}, inscrita no CNPJ sob nº ${company.cnpj || "______________"}, sediada em ${company.endereco || "-"}, por seu representante legal ${repNome} (${repCargo}, CPF ${repCpf}), vem respeitosamente apresentar:\n\n${motivoStr.trim() || "[Descreva aqui os fatos, cláusulas do edital e fundamentos jurídicos aplicáveis nos termos da Lei nº 14.133/2021.]"}\n\nDiante do exposto, requer o recebimento e provimento do presente pleito.\n\nNestes termos, pede deferimento.\n${new Date().toLocaleDateString("pt-BR")}\n\n________________________________________\n${repNome} — ${company.razaoSocial}`;
  };

  useEffect(() => {
    if (selectedTender) {
      setPieceText(buildFallbackPiece(selectedTender, pieceType, pieceMotivo));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTender?.id, pieceType, pieceMotivo]);

  const findLastPurchasePrice = (itemDescription: string): LastPurchaseMatch | null => {
    if (!itemDescription) return null;
    const words = itemDescription
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    if (words.length === 0) return null;

    for (const sup of suppliers) {
      for (const prod of sup.produtos) {
        const pLower = prod.nome.toLowerCase();
        const matches = words.filter((w) => pLower.includes(w));
        if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
          return {
            preco: prod.preco,
            data: prod.dataCotacao,
            fornecedor: sup.nomeFantasia,
            produtoNome: prod.nome,
          };
        }
      }
    }
    return null;
  };

  const findStockMatch = (itemDescription: string): StockMatch | null => {
    if (!itemDescription || !inventory || inventory.length === 0) return null;
    const words = itemDescription
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (words.length === 0) return null;

    for (const inv of inventory) {
      const invNorm = `${inv.nome} ${inv.sku}`
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      const matches = words.filter((w) => invNorm.includes(w));
      if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
        const fisico = Number(inv.quantidadeAtual) || 0;
        const reservadoTotal = (inv.reservas || []).reduce(
          (acc, r) => acc + (Number(r.qtd) || 0),
          0
        );
        const reservadoEsteEdital = (inv.reservas || [])
          .filter((r) => r.licitacaoId === selectedTender?.id)
          .reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        const disponivel = Math.max(0, fisico - reservadoTotal);
        return {
          item: inv,
          fisico,
          reservadoTotal,
          reservadoEsteEdital,
          disponivel,
        };
      }
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Operacional & Precificação
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Analisador de Editais & Cotação Rápida
          </h1>
          <p className="text-sm text-slate-600">
            Cotação item a item com histórico de compras, pesquisa ML/Google, auditoria IA e
            Proposta Comercial.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewTenderModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" /> Analisar Novo Edital (IA)
        </button>
      </div>

      {/* SELETOR DE LICITAÇÕES */}
      {tenders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3 shadow-xs">
          <p className="text-sm font-bold text-slate-800">
            Nenhum processo licitatório cadastrado ainda.
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Cadastre manualmente um pregão com o link direto da sala de disputa, envie um edital
            para extração automática por IA ou importe uma oportunidade real do Radar PNCP.
          </p>
          <button
            type="button"
            onClick={onOpenNewTenderModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Registrar / Analisar Primeiro Edital
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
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

          <div className="flex gap-2.5 overflow-x-auto pb-2">
            {filteredTenders.map((t) => {
              const isSelected = selectedTender?.id === t.id;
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
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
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
                    {t.orgao.slice(0, 28)} • {t.portal}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selectedTender && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs max-w-full overflow-x-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 min-w-0">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <TenderStatusBadge status={selectedTender.status} />
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
                    Portal: {selectedTender.portal}
                  </span>
                  {selectedTender.responsavel_nome && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                        getUserBadgeTone(
                          selectedTender.responsavel_id || selectedTender.responsavel_nome
                        ).badge
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center ${
                          getUserBadgeTone(
                            selectedTender.responsavel_id || selectedTender.responsavel_nome
                          ).avatar
                        }`}
                      >
                        {getUserInitials(selectedTender.responsavel_nome)}
                      </span>
                      Resp.: {selectedTender.responsavel_nome}
                    </span>
                  )}
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 break-words line-clamp-2">
                  {selectedTender.numeroPregao} — {selectedTender.orgao}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed break-words">
                  {selectedTender.objeto}
                </p>
                {selectedTender.observacaoFinanceiro && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 inline-block mt-1 break-words">
                    <strong>Parecer Financeiro:</strong> {selectedTender.observacaoFinanceiro}
                  </p>
                )}

                {/* RESPONSÁVEL & ASSUMIR LICITAÇÃO */}
                {(onAssignResponsible || onAssumeTender) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
                    {onAssignResponsible && (
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-bold text-slate-600">Responsável:</span>
                        <select
                          value={selectedTender.responsavel_id || ""}
                          onChange={(e) => {
                            const chosen = activeTeamMembers.find(
                              (u) => u.id === e.target.value
                            );
                            if (chosen) {
                              onAssignResponsible(selectedTender.id, {
                                id: chosen.id,
                                nome: chosen.nome,
                                cargo: chosen.cargo,
                              });
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
                        >
                          <option value="">
                            {selectedTender.responsavel_nome
                              ? `${selectedTender.responsavel_nome} (Atual)`
                              : "Sem responsável definido"}
                          </option>
                          {activeTeamMembers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.nome} ({u.cargo})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {onAssumeTender && (
                      <button
                        type="button"
                        onClick={() => onAssumeTender(selectedTender.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Assumir esta licitação
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:max-w-[54%] xl:max-w-[56%] lg:justify-end min-w-0">
                {onGoToBiddingRoom && (
                  <button
                    type="button"
                    onClick={() => onGoToBiddingRoom(selectedTender.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Gavel className="w-4 h-4 shrink-0" /> Ir para Cockpit (Sala de Disputa)
                  </button>
                )}

                {directRoomUrl && (
                  <a
                    href={directRoomUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                      hasCustomRoomLink
                        ? "bg-blue-50 text-[#0062D6] border-blue-200 hover:bg-blue-100"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <Link2 className="w-4 h-4 shrink-0" />
                    {hasCustomRoomLink ? "Link Direto da Sala" : `Abrir ${selectedTender.portal}`}
                  </a>
                )}

                {(selectedTender.status === "Em Cotação" ||
                  selectedTender.status === "Ajuste Solicitado") && (
                  <button
                    type="button"
                    onClick={() => onRequestApproval(selectedTender)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-4 h-4 shrink-0" /> Solicitar Aprovação
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenLegalModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Scale className="w-4 h-4 text-[#0077FF] shrink-0" /> Peças Jurídicas & Declarações
                </button>

                {selectedTender.status === "Aprovado para Disputa" || activeRole === "admin" ? (
                  <button
                    type="button"
                    onClick={onOpenProposalModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4 shrink-0" /> Gerar Proposta & Declarações (PDF)
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold whitespace-nowrap">
                    <Lock className="w-3.5 h-3.5 shrink-0" /> Proposta Aguardando Financeiro
                  </span>
                )}

                <button
                  type="button"
                  onClick={onOpenFullDossier}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <FileArchive className="w-4 h-4 text-[#00D4AA] shrink-0" /> Exportar Dossiê Completo
                </button>

                {onDeleteTender && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setPendingDeleteTender(selectedTender);
                    }}
                    title="Excluir licitação"
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" /> Excluir
                  </button>
                )}
              </div>
            </div>

            {activeRole !== "tecnico" && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-600">Resultado:</span>
                  <select
                    value={selectedTender.resultado || "Em Andamento"}
                    onChange={(e) =>
                      onUpdateTenderResult(
                        selectedTender.id,
                        e.target.value,
                        selectedTender.valorFinalVencedor
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-800"
                  >
                    <option value="Em Andamento">Em Andamento</option>
                    <option value="Em Disputa">Em Disputa</option>
                    <option value="Aguardando Convocação">Aguardando Convocação</option>
                    <option value="Ganho / Homologado">Ganho / Homologado</option>
                    <option value="Em Recurso">Em Recurso</option>
                    <option value="Perdido / Desclassificado">Perdido / Desclassificado</option>
                    <option value="Vencida">Vencida</option>
                    <option value="Perdida">Perdida</option>
                    <option value="Deserta / Cancelada">Deserta / Cancelada</option>
                  </select>
                </div>
                {(selectedTender.resultado === "Vencida" ||
                  selectedTender.resultado === "Ganho / Homologado") && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-emerald-800">Valor Adjudicado (R$):</span>
                    <input
                      type="number"
                      step="0.01"
                      value={selectedTender.valorFinalVencedor || 0}
                      onChange={(e) =>
                        onUpdateTenderResult(
                          selectedTender.id,
                          selectedTender.resultado || "Ganho / Homologado",
                          Number(e.target.value) || 0
                        )
                      }
                      className="w-32 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-bold text-emerald-800 tabular-nums"
                    />
                  </div>
                )}
              </div>
            )}

            {/* ALERTA DE CUSTO DE PARTICIPAÇÃO DA PLATAFORMA */}
            <div
              className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                activePortalFee.tipo === "isento"
                  ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                  : "bg-amber-50 border-amber-300 text-amber-950"
              }`}
            >
              <span className="font-semibold flex items-center gap-2">
                {activePortalFee.tipo === "isento" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>
                  <strong>Regra da Plataforma ({selectedTender.portal}):</strong>{" "}
                  {activePortalFee.label}.
                  {activePortalFee.tipo !== "isento" &&
                    " Esse custo já está embutido automaticamente no Preço Mínimo de Lance."}
                </span>
              </span>
            </div>

            {/* SUB-ABAS */}
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { id: "cotacao" as AnalysisSubTab, label: `Tabela de Cotação (${selectedTender.itens.length})` },
                { id: "exigencias" as AnalysisSubTab, label: `Exigências do Edital (${(selectedTender.exigenciasEdital || []).length})` },
                { id: "empenho" as AnalysisSubTab, label: "Entregas & Empenhos" },
                { id: "riscos" as AnalysisSubTab, label: "Riscos & Habilitação" },
                { id: "pecas-recursos" as AnalysisSubTab, label: "Peças & Recursos" },
                {
                  id: "equipe-arquivos" as AnalysisSubTab,
                  label: `Equipe & Arquivos (${(selectedTender.tasks || []).length + (selectedTender.comments || []).length + (selectedTender.attachments || []).length})`,
                },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectSubTab(st.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    analysisSubTab === st.id
                      ? "bg-[#041128] text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* SUB-ABA: TABELA DE COTAÇÃO (RESPONSIVA DESKTOP + MOBILE) */}
          {analysisSubTab === "cotacao" &&
            (() => {
              const pricingOpts = {
                alertaMargemMinimaPerc: globalParams.alertaMargemMinimaPerc,
              };
              const itemCalcs = selectedTender.itens.map((it) => ({
                item: it,
                calc: calcularPrecificacaoItem(
                  it,
                  globalParams.defaultImposto,
                  globalParams.defaultMargem,
                  activeRole,
                  activePortalFee,
                  selectedTender.itens.length,
                  pricingOpts
                ),
              }));
              const totalRefEdital = itemCalcs.reduce(
                (s, x) => s + (Number(x.item.valorRef) || 0) * (Number(x.item.qtd) || 1),
                0
              );
              const totalMinLance = itemCalcs.reduce((s, x) => s + x.calc.precoMinimoTotal, 0);
              const totalLucroEst = itemCalcs.reduce((s, x) => s + x.calc.lucroTotal, 0);
              const countVerde = itemCalcs.filter(
                (x) => x.calc.viabilitySemaphore === "verde"
              ).length;
              const countAmarelo = itemCalcs.filter(
                (x) => x.calc.viabilitySemaphore === "amarelo"
              ).length;
              const countVermelho = itemCalcs.filter(
                (x) => x.calc.viabilitySemaphore === "vermelho"
              ).length;
              const empresaCustoFixoPerc = Number(globalParams.custoFixoPerc) || 0;

              const renderSemaphoreBadge = (calc: ReturnType<typeof calcularPrecificacaoItem>) => {
                const status = calc.viabilitySemaphore || "verde";
                if (status === "vermelho") {
                  return (
                    <span
                      title={calc.viabilityReason}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-bold whitespace-nowrap"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                      Inviável / Acima
                    </span>
                  );
                }
                if (status === "amarelo") {
                  return (
                    <span
                      title={calc.viabilityReason}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold whitespace-nowrap"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      Atenção
                    </span>
                  );
                }
                return (
                  <span
                    title={calc.viabilityReason}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold whitespace-nowrap"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                    Viável
                  </span>
                );
              };

              const handleSavePricingSnapshot = (
                item: TenderItem,
                calc: ReturnType<typeof calcularPrecificacaoItem>
              ) => {
                const entry: PricingHistoryEntry = {
                  id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  timestamp: new Date().toISOString(),
                  usuario: currentUserName || activeRole,
                  custoBaseUnitario: Number(calc.custoBaseUnitario.toFixed(2)),
                  impostoPerc: calc.impostoPerc,
                  margemPerc: calc.margemPerc,
                  despesaOperacionalPerc: calc.despesaOperacionalPerc || 0,
                  precoMinimoUnitario: Number(calc.precoMinimoUnitario.toFixed(2)),
                  motivo: (historyNoteInput[item.id] || "").trim() || "Revisão de precificação",
                };
                const nextHist = [entry, ...(item.historicoPrecificacao || [])].slice(0, 30);
                onUpdateItem(selectedTender.id, item.id, "historicoPrecificacao", nextHist);
                setHistoryNoteInput((prev) => ({ ...prev, [item.id]: "" }));
                onNotifyToast(`Snapshot de precificação salvo no Item #${item.numero}!`);
              };

              const renderExpandedPricingTools = (
                item: TenderItem,
                calc: ReturnType<typeof calcularPrecificacaoItem>,
                isLocked: boolean
              ) => {
                if (expandedPricingItemId !== item.id) return null;
                const currentSimBid =
                  simBidValues[item.id] ??
                  Number(
                    (
                      (Number(item.meuLanceAtual) > 0
                        ? Number(item.meuLanceAtual)
                        : calc.precoMinimoUnitario) || 0
                    ).toFixed(2)
                  );
                const sim = simulateBidPrice(
                  item,
                  currentSimBid,
                  globalParams.defaultImposto,
                  globalParams.defaultMargem,
                  activeRole,
                  activePortalFee,
                  selectedTender.itens.length,
                  pricingOpts
                );
                const scenarios = buildBidScenarios(
                  item,
                  globalParams.defaultImposto,
                  globalParams.defaultMargem,
                  activeRole,
                  activePortalFee,
                  selectedTender.itens.length,
                  pricingOpts
                );
                const quoteComparison = compareSupplierQuotes(
                  item,
                  suppliers,
                  globalParams.defaultImposto,
                  globalParams.defaultMargem,
                  activeRole,
                  activePortalFee,
                  selectedTender.itens.length
                );

                return (
                  <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4 text-xs">
                    {/* 1. CUSTOS DETALHADOS & BREAK-EVEN */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Calculator className="w-3.5 h-3.5 text-[#0077FF]" />
                          Composição Detalhada de Custos (Item #{item.numero})
                        </span>
                        <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                          Ponto de Equilíbrio (Zero a Zero):{" "}
                          <strong className="text-slate-900">
                            {formatCurrency(calc.breakEvenUnitario ?? calc.custoBaseUnitario)}
                          </strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Seguro Unitário (R$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={isLocked}
                            value={item.seguroUnitario ?? 0}
                            onChange={(e) =>
                              onUpdateItem(
                                selectedTender.id,
                                item.id,
                                "seguroUnitario",
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Embalagem / Entrega Adic. (R$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={isLocked}
                            value={item.custoEntregaAdicional ?? 0}
                            onChange={(e) =>
                              onUpdateItem(
                                selectedTender.id,
                                item.id,
                                "custoEntregaAdicional",
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold tabular-nums"
                          />
                        </div>
                        {activeRole !== "tecnico" && (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Despesa Operacional / Fixa (%)
                            </label>
                            <div className="flex gap-1.5">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="35"
                                value={item.despesaOperacionalPerc ?? 0}
                                onChange={(e) =>
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "despesaOperacionalPerc",
                                    Math.max(0, Number(e.target.value) || 0)
                                  )
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold tabular-nums"
                              />
                              {empresaCustoFixoPerc > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "despesaOperacionalPerc",
                                      empresaCustoFixoPerc
                                    )
                                  }
                                  className="px-2 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                                  title={`Aplicar taxa fixa padrão da empresa (${empresaCustoFixoPerc}%)`}
                                >
                                  Usar {empresaCustoFixoPerc}%
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-slate-700">
                        <span>
                          Custo Base: <strong>{formatCurrency(calc.custoBaseUnitario)}</strong>
                        </span>
                        {activeRole !== "tecnico" && (
                          <>
                            <span>
                              Impostos ({calc.impostoPerc}%):{" "}
                              <strong>{formatCurrency(calc.impostoValorUnitario || 0)}</strong>
                            </span>
                            <span>
                              Taxa Portal ({calc.portalPerc}%):{" "}
                              <strong>{formatCurrency(calc.portalValorUnitario || 0)}</strong>
                            </span>
                            {(calc.despesaOperacionalPerc || 0) > 0 && (
                              <span>
                                Desp. Operac. ({calc.despesaOperacionalPerc}%):{" "}
                                <strong>
                                  {formatCurrency(calc.despesaOperacionalValorUnitario || 0)}
                                </strong>
                              </span>
                            )}
                          </>
                        )}
                        <span className="text-slate-600">· {calc.viabilityReason}</span>
                      </div>
                    </div>

                    {/* 2. SIMULADOR DE CENÁRIOS E LANCE (ADMIN / FINANCEIRO) */}
                    {activeRole !== "tecnico" && (
                      <div className="p-3.5 rounded-xl bg-white border border-blue-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 flex items-center gap-1.5">
                            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0077FF]" />
                            Simulador de Cenários & Rentabilidade de Lance
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {scenarios.map((sc) => (
                              <button
                                key={sc.id}
                                type="button"
                                onClick={() =>
                                  setSimBidValues((prev) => ({
                                    ...prev,
                                    [item.id]: sc.precoUnitario,
                                  }))
                                }
                                title={sc.descricao}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold tabular-nums cursor-pointer whitespace-nowrap shrink-0 transition ${
                                  Math.abs(currentSimBid - sc.precoUnitario) < 0.01
                                    ? "bg-[#041128] text-white border-[#041128]"
                                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50"
                                }`}
                              >
                                {sc.label}: {formatCurrency(sc.precoUnitario)}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                          <div className="md:col-span-5 space-y-1.5">
                            <label className="block text-[11px] font-bold text-slate-600">
                              Simular Preço de Lance Unitário (R$)
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={currentSimBid}
                                onChange={(e) =>
                                  setSimBidValues((prev) => ({
                                    ...prev,
                                    [item.id]: Math.max(0, Number(e.target.value) || 0),
                                  }))
                                }
                                className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold tabular-nums bg-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "meuLanceAtual",
                                    currentSimBid
                                  );
                                  onNotifyToast(
                                    `Lance simulado (${formatCurrency(currentSimBid)}) salvo como lance-alvo do Item #${item.numero}!`
                                  );
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Fixar como Lance-Alvo
                              </button>
                            </div>
                          </div>

                          <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                              <span className="block text-[10px] font-bold text-slate-500">
                                Margem Efetiva
                              </span>
                              <strong
                                className={`text-sm font-extrabold ${
                                  sim.viabilitySemaphore === "vermelho"
                                    ? "text-rose-700"
                                    : sim.viabilitySemaphore === "amarelo"
                                      ? "text-amber-700"
                                      : "text-emerald-700"
                                }`}
                              >
                                {sim.margemEfetivaPerc.toFixed(1)}%
                              </strong>
                            </div>
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                              <span className="block text-[10px] font-bold text-slate-500">
                                Lucro Total ({item.qtd}x)
                              </span>
                              <strong
                                className={`text-sm font-extrabold ${
                                  sim.lucroTotal > 0 ? "text-emerald-700" : "text-rose-700"
                                }`}
                              >
                                {formatCurrency(sim.lucroTotal)}
                              </strong>
                            </div>
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                              <span className="block text-[10px] font-bold text-slate-500">
                                Desconto s/ Edital
                              </span>
                              <strong className="text-sm font-extrabold text-slate-800">
                                {sim.descontoSobreEditalPerc !== null
                                  ? `${sim.descontoSobreEditalPerc.toFixed(1)}%`
                                  : "N/D"}
                              </strong>
                            </div>
                            <div
                              className={`p-2 rounded-lg border ${
                                sim.viabilitySemaphore === "vermelho"
                                  ? "bg-rose-50 border-rose-200 text-rose-800"
                                  : sim.viabilitySemaphore === "amarelo"
                                    ? "bg-amber-50 border-amber-200 text-amber-900"
                                    : "bg-emerald-50 border-emerald-200 text-emerald-800"
                              }`}
                            >
                              <span className="block text-[10px] font-bold uppercase">
                                Viabilidade
                              </span>
                              <strong className="text-xs font-extrabold uppercase">
                                {sim.viabilitySemaphore}
                              </strong>
                            </div>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-600">{sim.viabilityReason}</p>
                      </div>
                    )}

                    {/* 3. COMPARADOR DE FORNECEDORES (COTAÇÕES + CATÁLOGO) */}
                    {quoteComparison.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                        <span className="font-bold text-slate-900 block">
                          Comparativo Automático de Fornecedores (Cotações + Catálogo)
                        </span>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] min-w-[540px]">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="p-2 font-bold">Fornecedor</th>
                                <th className="p-2 font-bold text-right">Custo + Frete</th>
                                <th className="p-2 font-bold text-right">Preço Mín. Resultante</th>
                                <th className="p-2 font-bold text-right">Economia</th>
                                <th className="p-2 font-bold text-right">Ação</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                              {quoteComparison.map((row) => (
                                <tr key={row.id} className={row.isMelhorCusto ? "bg-emerald-50/50" : ""}>
                                  <td className="p-2">
                                    <span className="font-bold text-slate-900">{row.fornecedor}</span>
                                    <span className="ml-1.5 text-[10px] text-slate-500">
                                      ({row.origem === "cotacao-item" ? "Cotado" : "Catálogo"} ·{" "}
                                      {row.prazoEntrega})
                                    </span>
                                    {row.isMelhorCusto && (
                                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold">
                                        Melhor
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2 text-right font-bold text-slate-900">
                                    {formatCurrency(row.custoLandedUnitario)}
                                  </td>
                                  <td className="p-2 text-right font-bold text-[#005FCC]">
                                    {formatCurrency(row.precoMinimoResultante)}
                                  </td>
                                  <td
                                    className={`p-2 text-right font-bold ${
                                      row.economiaVsCustoAtual > 0
                                        ? "text-emerald-700"
                                        : row.economiaVsCustoAtual < 0
                                          ? "text-rose-700"
                                          : "text-slate-400"
                                    }`}
                                  >
                                    {row.economiaVsCustoAtual > 0
                                      ? `-${formatCurrency(row.economiaVsCustoAtual)}`
                                      : row.economiaVsCustoAtual < 0
                                        ? `+${formatCurrency(Math.abs(row.economiaVsCustoAtual))}`
                                        : "Atual"}
                                  </td>
                                  <td className="p-2 text-right">
                                    {!isLocked && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onUpdateItem(
                                            selectedTender.id,
                                            item.id,
                                            "custoFornecedor",
                                            row.precoUnitario
                                          );
                                          onUpdateItem(
                                            selectedTender.id,
                                            item.id,
                                            "frete",
                                            row.frete
                                          );
                                          onNotifyToast(
                                            `Custo de ${row.fornecedor} aplicado (${formatCurrency(
                                              row.custoLandedUnitario
                                            )} landed)!`
                                          );
                                        }}
                                        className="px-2 py-1 rounded bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                                      >
                                        Aplicar
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* 4. HISTÓRICO DE ALTERAÇÕES DE PRECIFICAÇÃO */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-slate-600" />
                          Histórico de Precificação do Item (
                          {(item.historicoPrecificacao || []).length})
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={historyNoteInput[item.id] || ""}
                            onChange={(e) =>
                              setHistoryNoteInput((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            placeholder="Motivo / observação (opcional)"
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-[11px] bg-white w-48"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePricingSnapshot(item, calc)}
                            className="px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Registrar Snapshot
                          </button>
                        </div>
                      </div>

                      {(item.historicoPrecificacao || []).length > 0 ? (
                        <div className="space-y-1 max-h-36 overflow-y-auto tabular-nums text-[11px]">
                          {(item.historicoPrecificacao || []).map((hist) => (
                            <div
                              key={hist.id}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                            >
                              <span>
                                <strong>{hist.usuario}</strong> · {hist.motivo || "Alteração"} ·{" "}
                                <span className="text-slate-500">
                                  {new Date(hist.timestamp).toLocaleString("pt-BR")}
                                </span>
                              </span>
                              <span>
                                Base: <strong>{formatCurrency(hist.custoBaseUnitario)}</strong> ·
                                Margem: <strong>{hist.margemPerc}%</strong> · Mín:{" "}
                                <strong className="text-[#005FCC]">
                                  {formatCurrency(hist.precoMinimoUnitario)}
                                </strong>
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          Nenhum snapshot registrado ainda para este item.
                        </p>
                      )}
                    </div>
                  </div>
                );
              };

              return (
            <div className="p-4 sm:p-6 space-y-5">
              {/* RESUMO EXECUTIVO DE PRECIFICAÇÃO & SEMÁFORO DA LICITAÇÃO */}
              <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                  <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">
                      Ref. Total Edital
                    </span>
                    <strong className="text-sm font-extrabold text-slate-900">
                      {formatCurrency(totalRefEdital)}
                    </strong>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-blue-50/70 border border-blue-200">
                    <span className="block text-[10px] font-bold text-[#005FCC] uppercase">
                      Preço Mín. Global
                    </span>
                    <strong className="text-sm font-extrabold text-[#041128]">
                      {formatCurrency(totalMinLance)}
                    </strong>
                  </div>
                  {activeRole !== "tecnico" && (
                    <div className="px-3 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200">
                      <span className="block text-[10px] font-bold text-emerald-800 uppercase">
                        Lucro Estimado Total
                      </span>
                      <strong className="text-sm font-extrabold text-emerald-700">
                        {formatCurrency(totalLucroEst)}
                      </strong>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 tabular-nums">
                    Verde: {countVerde}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 tabular-nums">
                    Atenção: {countAmarelo}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 tabular-nums">
                    Inviável: {countVermelho}
                  </span>
                </div>
              </div>

              {/* BARRA DE COTAÇÃO COM FORNECEDORES, PLANILHA E EXCEL */}
              {(() => {
                const rfqList = selectedTender.quoteRequests || [];
                const overdueRfqs = rfqList.filter((r) => isRfqOverdue(r));
                return (
                  <div className="space-y-2">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setRfqModalState({
                              open: true,
                              view: "request",
                              autoSelectCompatible: true,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5 text-[#00A3FF]" />
                          Preparar Cotação do Edital (Banco + Lote)
                        </button>
                        <button
                          type="button"
                          onClick={() => setRfqModalState({ open: true, view: "responses" })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[#0077FF]" />
                          Respostas ({rfqList.length})
                          {overdueRfqs.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px]">
                              {overdueRfqs.length} vencida(s)
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportSheetOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-emerald-600" />
                          Importar planilha de preços
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          try {
                            exportTenderQuoteToExcel(
                              selectedTender,
                              activePortalFee,
                              globalParams,
                              activeRole
                            );
                            onNotifyToast("Cotação exportada em Excel (.xlsx)!");
                          } catch (err) {
                            onNotifyToast(
                              err instanceof Error ? err.message : "Erro ao exportar Excel.",
                              "error"
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Exportar cotação em Excel
                      </button>

                      {onOpenPriceBankLookup && (
                        <button
                          type="button"
                          onClick={() => onOpenPriceBankLookup(selectedTender.itens?.[0]?.descricao || selectedTender.objeto || "")}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5 text-[#0077FF]" />
                          Consultar Banco de Preços
                        </button>
                      )}
                    </div>

                    {overdueRfqs.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          Prazo de resposta vencido sem retorno para:{" "}
                          <strong>{overdueRfqs.map((r) => r.supplierName).join(", ")}</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => setRfqModalState({ open: true, view: "responses" })}
                          className="font-bold underline cursor-pointer"
                        >
                          Abrir Respostas
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {activeRole !== "tecnico" && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="text-xs text-slate-700">
                    <span className="font-bold text-slate-900 block">
                      Ajuste de Margem & Imposto em Lote (Todos os Itens)
                    </span>
                    <span>
                      Defina um percentual único para recalcular toda a tabela instantaneamente:
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-700">Imposto %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchTaxInput}
                        onChange={(e) => onChangeBatchTax(Number(e.target.value))}
                        className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-emerald-900">Margem Lucro %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchMarginInput}
                        onChange={(e) => onChangeBatchMargin(Number(e.target.value))}
                        className="w-20 px-2.5 py-2 rounded-lg border border-emerald-400 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onApplyBatchMarginAndTax}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Aplicar a Todos os Itens
                    </button>
                  </div>
                </div>
              )}

              {/* MOBILE CARD LAYOUT (<md) */}
              <div className="md:hidden space-y-4">
                {selectedTender.itens.map((item) => {
                  const calc = calcularPrecificacaoItem(
                    item,
                    globalParams.defaultImposto,
                    globalParams.defaultMargem,
                    activeRole,
                    activePortalFee,
                    selectedTender.itens.length,
                    pricingOpts
                  );
                  const lastPurchase = findLastPurchasePrice(item.descricao);
                  const stockMatch = findStockMatch(item.descricao);
                  const isLocked =
                    activeRole === "tecnico" &&
                    selectedTender.status === "Aguardando Aprovação Financeira";
                  const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                  const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                    item.termoBusca
                  )}`;

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <span className="px-2 py-0.5 rounded bg-[#041128] text-white text-xs font-bold tabular-nums">
                          Item #{item.numero} • {item.qtd} {item.unidade}
                        </span>
                        <span className="text-xs font-bold text-slate-600 tabular-nums">
                          Ref. Edital: {formatCurrency(item.valorRef)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-800 leading-relaxed font-medium">
                        {item.descricao}
                      </p>

                      {lastPurchase && (
                        <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-800">
                            <strong>Catálogo / Última compra:</strong>{" "}
                            {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor})
                          </span>
                          {!isLocked && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "custoFornecedor",
                                  lastPurchase.preco
                                );
                                onNotifyToast(
                                  `Custo atualizado para ${formatCurrency(lastPurchase.preco)}`
                                );
                              }}
                              className="px-2.5 py-1 rounded bg-[#0077FF] text-white font-bold shrink-0"
                            >
                              Usar
                            </button>
                          )}
                        </div>
                      )}

                      {stockMatch && (
                        <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-200 flex flex-col gap-2 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-emerald-950 font-semibold flex items-center gap-1.5">
                              <Warehouse className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span>
                                <strong>Estoque ({stockMatch.item.sku}):</strong>{" "}
                                {stockMatch.disponivel} {stockMatch.item.unidade} disp. · Custo{" "}
                                {formatCurrency(stockMatch.item.custoMedioUnitario)}
                              </span>
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "custoFornecedor",
                                    stockMatch.item.custoMedioUnitario
                                  );
                                  onNotifyToast(
                                    `Custo do estoque aplicado (${formatCurrency(
                                      stockMatch.item.custoMedioUnitario
                                    )})!`
                                  );
                                }}
                                className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold"
                              >
                                Usar custo do estoque
                              </button>
                            )}
                            {stockMatch.disponivel > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onReserveStockForTender(
                                    stockMatch.item.id,
                                    selectedTender.id,
                                    Math.min(item.qtd, stockMatch.disponivel)
                                  )
                                }
                                className="px-2.5 py-1 rounded bg-[#041128] text-white font-bold"
                              >
                                {stockMatch.reservadoEsteEdital > 0
                                  ? `✓ ${stockMatch.reservadoEsteEdital} reservado(s) (+)`
                                  : `Reservar ${Math.min(item.qtd, stockMatch.disponivel)}`}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={mlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-300 text-slate-900 font-bold text-[11px]"
                        >
                          <ExternalLink className="w-3 h-3" /> Mercado Livre
                        </a>
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#0062D6] border border-blue-200 font-bold text-[11px]"
                        >
                          <Search className="w-3 h-3" /> Google
                        </a>
                        <button
                          type="button"
                          onClick={() => onOpenAuditorModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#041128] text-white font-bold text-[11px]"
                        >
                          <Sparkles className="w-3 h-3 text-[#00D4AA]" /> Auditar
                        </button>
                        {apiFetch && (
                          <button
                            type="button"
                            onClick={() => setHomologatedItemModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold text-[11px]"
                          >
                            <TrendingDown className="w-3 h-3" /> Preços Homologados
                          </button>
                        )}
                      </div>

                      <SupplierQuotesBlock
                        item={item}
                        suppliers={suppliers}
                        deliveryCity={selectedTender.riscos?.entregaGarantia || company.endereco}
                        disabled={isLocked}
                        onUpdateQuotes={(quotes) =>
                          onUpdateItem(selectedTender.id, item.id, "cotacoes", quotes)
                        }
                        onApplyQuote={(precoUnit, freteVal, forn) => {
                          onUpdateItem(selectedTender.id, item.id, "custoFornecedor", precoUnit);
                          onUpdateItem(selectedTender.id, item.id, "frete", freteVal);
                          onNotifyToast(
                            `Cotação de ${forn} aplicada (${formatCurrency(precoUnit)} + ${formatCurrency(freteVal)} frete)!`
                          );
                        }}
                      />

                      <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Custo Unit. (R$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            disabled={isLocked}
                            value={item.custoFornecedor}
                            onChange={(e) =>
                              onUpdateItem(
                                selectedTender.id,
                                item.id,
                                "custoFornecedor",
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-bold text-slate-900 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Frete Unit. (R$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            disabled={isLocked}
                            value={item.frete}
                            onChange={(e) =>
                              onUpdateItem(
                                selectedTender.id,
                                item.id,
                                "frete",
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-semibold text-slate-900 tabular-nums"
                          />
                        </div>
                        {activeRole !== "tecnico" && (
                          <>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                Imposto %
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={item.impostoPerc ?? globalParams.defaultImposto}
                                onChange={(e) =>
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "impostoPerc",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-semibold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                                Margem %
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={item.margemPerc ?? globalParams.defaultMargem}
                                onChange={(e) =>
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "margemPerc",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full px-2.5 py-2 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                              />
                            </div>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                        <div className="p-2.5 rounded-lg bg-blue-50/80 border border-blue-100">
                          <div className="flex items-center justify-between gap-1">
                            <span className="block text-[10px] font-bold uppercase text-[#0062D6]">
                              Preço Mín. Lance
                            </span>
                            {renderSemaphoreBadge(calc)}
                          </div>
                          <span
                            className={`text-sm font-extrabold ${
                              calc.acimaDoEdital ? "text-rose-600" : "text-[#041128]"
                            }`}
                          >
                            {formatCurrency(calc.precoMinimoUnitario)}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            Total: {formatCurrency(calc.precoMinimoTotal)}
                          </span>
                        </div>
                        {activeRole !== "tecnico" && (
                          <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-100 text-right">
                            <span className="block text-[10px] font-bold uppercase text-emerald-700">
                              Lucro Líq. Est.
                            </span>
                            <span className="text-sm font-extrabold text-emerald-700">
                              {formatCurrency(calc.lucroTotal)}
                            </span>
                            <span className="block text-[10px] text-emerald-700">
                              ({calc.margemPerc}% líq.)
                            </span>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPricingItemId((prev) => (prev === item.id ? null : item.id))
                        }
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-bold cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[#0077FF]" />
                        {expandedPricingItemId === item.id
                          ? "Ocultar Custos, Simulador & Histórico"
                          : "Custos, Simulador & Histórico"}
                        {expandedPricingItemId === item.id ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {renderExpandedPricingTools(item, calc, isLocked)}
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP SPREADSHEET TABLE (md+) */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[1040px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                      <th className="p-3.5 font-bold w-12">Item</th>
                      <th className="p-3.5 font-bold w-80">
                        Especificação, Última Compra & Pesquisa
                      </th>
                      <th className="p-3.5 font-bold text-center w-20">Qtd</th>
                      <th className="p-3.5 font-bold text-right w-28">Ref. Edital</th>
                      <th className="p-3.5 font-bold w-32">Custo Unit. (R$)</th>
                      <th className="p-3.5 font-bold w-28">Frete Unit. (R$)</th>
                      {activeRole !== "tecnico" && (
                        <>
                          <th className="p-3.5 font-bold w-24">Imposto %</th>
                          <th className="p-3.5 font-bold w-24">Margem %</th>
                        </>
                      )}
                      <th className="p-3.5 font-bold text-right w-36 bg-blue-50/70 text-[#041128]">
                        Preço Mín. Lance
                      </th>
                      {activeRole !== "tecnico" && (
                        <th className="p-3.5 font-bold text-right w-32 bg-emerald-50/70 text-emerald-900">
                          Lucro Líq. Est.
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {selectedTender.itens.map((item) => {
                      const calc = calcularPrecificacaoItem(
                        item,
                        globalParams.defaultImposto,
                        globalParams.defaultMargem,
                        activeRole,
                        activePortalFee,
                        selectedTender.itens.length,
                        pricingOpts
                      );
                      const lastPurchase = findLastPurchasePrice(item.descricao);
                      const stockMatch = findStockMatch(item.descricao);
                      const isLocked =
                        activeRole === "tecnico" &&
                        selectedTender.status === "Aguardando Aprovação Financeira";
                      const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                      const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                        item.termoBusca
                      )}`;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                          <td className="p-3.5 font-bold text-slate-800 tabular-nums">
                            #{item.numero}
                          </td>
                          <td className="p-3.5 space-y-2">
                            <p className="text-slate-800 font-medium leading-relaxed">
                              {item.descricao}
                            </p>

                            {lastPurchase && (
                              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-slate-800">
                                  <strong>Catálogo / Última compra:</strong>{" "}
                                  {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor} em{" "}
                                  {formatShortDate(lastPurchase.data)})
                                </span>
                                {!isLocked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "custoFornecedor",
                                        lastPurchase.preco
                                      );
                                      onNotifyToast(
                                        `Custo atualizado para ${formatCurrency(lastPurchase.preco)}`
                                      );
                                    }}
                                    className="px-2 py-0.5 rounded bg-[#0077FF] text-white font-bold shrink-0 hover:bg-[#0062D6] cursor-pointer"
                                  >
                                    Usar custo
                                  </button>
                                )}
                              </div>
                            )}

                            {stockMatch && (
                              <div className="p-2 rounded-lg bg-emerald-50/80 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="text-emerald-950 flex items-center gap-1.5">
                                  <Warehouse className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  <span>
                                    <strong>Estoque ({stockMatch.item.sku}):</strong>{" "}
                                    <span className="tabular-nums font-bold">
                                      {stockMatch.disponivel} {stockMatch.item.unidade} disp.
                                    </span>{" "}
                                    ({stockMatch.fisico} físico) · Custo médio{" "}
                                    <strong className="tabular-nums">
                                      {formatCurrency(stockMatch.item.custoMedioUnitario)}
                                    </strong>
                                  </span>
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUpdateItem(
                                          selectedTender.id,
                                          item.id,
                                          "custoFornecedor",
                                          stockMatch.item.custoMedioUnitario
                                        );
                                        onNotifyToast(
                                          `Custo médio do estoque aplicado (${formatCurrency(
                                            stockMatch.item.custoMedioUnitario
                                          )})!`
                                        );
                                      }}
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                    >
                                      Usar custo estoque
                                    </button>
                                  )}
                                  {stockMatch.disponivel > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onReserveStockForTender(
                                          stockMatch.item.id,
                                          selectedTender.id,
                                          Math.min(item.qtd, stockMatch.disponivel)
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                                    >
                                      <BookmarkCheck className="w-3 h-3 text-[#00D4AA]" />
                                      {stockMatch.reservadoEsteEdital > 0
                                        ? `${stockMatch.reservadoEsteEdital} reserv. (+)`
                                        : `Reservar (${Math.min(item.qtd, stockMatch.disponivel)})`}
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={mlUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-300 hover:bg-amber-400 text-slate-900 font-bold text-[11px] whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" /> Mercado Livre
                              </a>
                              <a
                                href={googleUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0062D6] border border-blue-200 font-bold text-[11px] whitespace-nowrap"
                              >
                                <Search className="w-3 h-3" /> Google Shopping
                              </a>
                              <button
                                type="button"
                                onClick={() => onOpenAuditorModal(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold text-[11px] cursor-pointer whitespace-nowrap"
                              >
                                <Sparkles className="w-3 h-3 text-[#00D4AA]" /> Conferir Anúncio
                              </button>
                              {apiFetch && (
                                <button
                                  type="button"
                                  onClick={() => setHomologatedItemModal(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                                >
                                  <TrendingDown className="w-3 h-3" /> Ver preços homologados semelhantes
                                </button>
                              )}
                            </div>

                            {inventory.length > 0 && !isLocked && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <select
                                  defaultValue=""
                                  onChange={(e) => {
                                    const chosen = inventory.find((inv) => inv.id === e.target.value);
                                    if (!chosen) return;
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "custoFornecedor",
                                      Number(chosen.custoMedioUnitario) || 0
                                    );
                                    if (chosen.unidade) {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "unidade",
                                        chosen.unidade
                                      );
                                    }
                                    if (chosen.nome && !item.marcaModelo) {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "marcaModelo",
                                        chosen.nome.slice(0, 40)
                                      );
                                    }
                                    onNotifyToast(
                                      `Produto "${chosen.nome}" aplicado (Custo ${formatCurrency(
                                        chosen.custoMedioUnitario
                                      )}).`
                                    );
                                    e.target.value = "";
                                  }}
                                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 max-w-full"
                                >
                                  <option value="">
                                    Auto-preencher do Catálogo / Estoque ({inventory.length})...
                                  </option>
                                  {inventory.map((inv) => (
                                    <option key={inv.id} value={inv.id}>
                                      {inv.sku} — {inv.nome} ({formatCurrency(inv.custoMedioUnitario)})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            <SupplierQuotesBlock
                              item={item}
                              suppliers={suppliers}
                              deliveryCity={selectedTender.riscos?.entregaGarantia || company.endereco}
                              disabled={isLocked}
                              onUpdateQuotes={(quotes) =>
                                onUpdateItem(selectedTender.id, item.id, "cotacoes", quotes)
                              }
                              onApplyQuote={(precoUnit, freteVal, forn) => {
                                onUpdateItem(selectedTender.id, item.id, "custoFornecedor", precoUnit);
                                onUpdateItem(selectedTender.id, item.id, "frete", freteVal);
                                onNotifyToast(
                                  `Cotação de ${forn} aplicada (${formatCurrency(precoUnit)} + ${formatCurrency(freteVal)} frete)!`
                                );
                              }}
                            />

                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              {renderSemaphoreBadge(calc)}
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPricingItemId((prev) =>
                                    prev === item.id ? null : item.id
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                <SlidersHorizontal className="w-3 h-3 text-[#0077FF]" />
                                {expandedPricingItemId === item.id
                                  ? "Ocultar Simulador & Custos"
                                  : "Custos, Simulador & Histórico"}
                              </button>
                            </div>
                            {renderExpandedPricingTools(item, calc, isLocked)}
                          </td>
                          <td className="p-3.5 text-center font-semibold tabular-nums">
                            {item.qtd} <span className="text-slate-400">{item.unidade}</span>
                          </td>
                          <td className="p-3.5 text-right font-semibold text-slate-600 tabular-nums">
                            {formatCurrency(item.valorRef)}
                          </td>
                          <td className="p-3.5">
                            <input
                              type="number"
                              step="0.01"
                              disabled={isLocked}
                              value={item.custoFornecedor}
                              onChange={(e) =>
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "custoFornecedor",
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-slate-900 disabled:bg-slate-100 tabular-nums"
                            />
                          </td>
                          <td className="p-3.5">
                            <input
                              type="number"
                              step="0.01"
                              disabled={isLocked}
                              value={item.frete}
                              onChange={(e) =>
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "frete",
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-900 disabled:bg-slate-100 tabular-nums"
                            />
                          </td>

                          {activeRole !== "tecnico" && (
                            <>
                              <td className="p-3.5">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.impostoPerc ?? globalParams.defaultImposto}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "impostoPerc",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold tabular-nums"
                                />
                              </td>
                              <td className="p-3.5">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.margemPerc ?? globalParams.defaultMargem}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "margemPerc",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                                />
                              </td>
                            </>
                          )}

                          <td className="p-3.5 text-right bg-blue-50/40 tabular-nums">
                            <div
                              className={`font-extrabold text-sm ${
                                calc.acimaDoEdital ? "text-rose-600" : "text-[#041128]"
                              }`}
                            >
                              {formatCurrency(calc.precoMinimoUnitario)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Total: {formatCurrency(calc.precoMinimoTotal)}
                            </div>
                            {calc.acimaDoEdital && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                Acima do Edital
                              </span>
                            )}
                            {calc.riscoInexequibilidade && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                Alerta Exequibilidade
                              </span>
                            )}
                          </td>

                          {activeRole !== "tecnico" && (
                            <td className="p-3.5 text-right bg-emerald-50/40 tabular-nums">
                              <div className="font-extrabold text-sm text-emerald-700">
                                {formatCurrency(calc.lucroTotal)}
                              </div>
                              <div className="text-[11px] text-emerald-600 font-semibold">
                                ({calc.margemPerc}% líq.)
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
              );
            })()}

          {/* SUB-ABA: ENTREGAS & EMPENHOS (LOGÍSTICA EM 5 ETAPAS + PRAZO + RASTREIO) */}
          {analysisSubTab === "empenho" &&
            (() => {
              const empenhoStages = [
                "Empenho Recebido",
                "Comprado do Fornecedor",
                "Em Trânsito",
                "Entregue & Atestado",
                "Faturado",
              ];
              const currentStage = selectedTender.empenho?.statusExecucao || "Empenho Recebido";
              const deadlineInfo = computeEmpenhoDeadlineInfo(
                selectedTender.empenho?.dataRecebimento,
                selectedTender.empenho?.prazoEntregaDias,
                currentStage
              );

              return (
                <div className="p-4 sm:p-6 space-y-5">
                  {/* Barra Visual de 5 Etapas */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#041128] uppercase tracking-wider flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-[#005FCC]" /> Fluxo Logístico da Entrega (5 Etapas)
                      </span>
                      {deadlineInfo.hasSchedule && (
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                            deadlineInfo.isCompleted
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : deadlineInfo.isUrgent
                                ? "bg-rose-600 text-white"
                                : "bg-blue-50 text-[#005FCC] border border-blue-200"
                          }`}
                        >
                          {deadlineInfo.isCompleted
                            ? `Concluído · Limite era ${formatShortDate(deadlineInfo.deadlineDateStr)}`
                            : deadlineInfo.isOverdue
                              ? `ATRASADO há ${Math.abs(deadlineInfo.daysRemaining || 0)} dia(s)! (Limite ${formatShortDate(deadlineInfo.deadlineDateStr)})`
                              : `Faltam ${deadlineInfo.daysRemaining} dia(s) p/ entrega (Limite ${formatShortDate(deadlineInfo.deadlineDateStr)})`}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {empenhoStages.map((stage, idx) => {
                        const activeIdx = empenhoStages.indexOf(currentStage);
                        const isCurrent = currentStage === stage;
                        const isPassed = activeIdx >= 0 && idx < activeIdx;
                        return (
                          <button
                            key={stage}
                            type="button"
                            onClick={() =>
                              onUpdateEmpenho(selectedTender.id, { statusExecucao: stage })
                            }
                            className={`px-3 py-2 rounded-xl border text-left text-[11px] font-bold transition cursor-pointer ${
                              isCurrent
                                ? "bg-[#041128] text-white border-[#041128] shadow-xs"
                                : isPassed
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            <span className="block text-[10px] opacity-75">Etapa {idx + 1}</span>
                            <span className="block truncate">{stage}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Número da Nota de Empenho (NE)
                      </label>
                      <input
                        type="text"
                        value={selectedTender.empenho?.numero || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { numero: e.target.value })
                        }
                        placeholder="Ex: NE-2026/001489"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Data Recebimento do Empenho
                      </label>
                      <input
                        type="date"
                        value={selectedTender.empenho?.dataRecebimento || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { dataRecebimento: e.target.value })
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Prazo de Entrega (dias)
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={selectedTender.empenho?.prazoEntregaDias || 10}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, {
                            prazoEntregaDias: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Transportadora
                      </label>
                      <input
                        type="text"
                        value={selectedTender.empenho?.transportadora || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { transportadora: e.target.value })
                        }
                        placeholder="Ex: Correios, Jadlog, Própria"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Código de Rastreio
                      </label>
                      <input
                        type="text"
                        value={selectedTender.empenho?.codigoRastreio || ""}
                        onChange={(e) =>
                          onUpdateEmpenho(selectedTender.id, { codigoRastreio: e.target.value })
                        }
                        placeholder="Ex: BR123456789XX"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* REGISTRO OPCIONAL DE GARANTIA NA ENTREGA */}
                  {onRegisterWarranty && (
                    <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 font-bold text-[#041128] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={hasEmpenhoWarranty}
                            onChange={(e) => setHasEmpenhoWarranty(e.target.checked)}
                            className="rounded border-slate-300"
                          />
                          <ShieldCheck className="w-4 h-4 text-[#005FCC]" />
                          Possui garantia do fornecedor nesta entrega?
                        </label>
                        {selectedTender.empenho?.garantiaRegistrada && (
                          <span className="text-[11px] font-bold text-emerald-700">
                            ✓ Garantia já registrada no monitor financeiro
                          </span>
                        )}
                      </div>

                      {hasEmpenhoWarranty && (
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end pt-1">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Fornecedor / Fabricante
                            </label>
                            <input
                              type="text"
                              value={empWarFornecedor}
                              onChange={(e) => setEmpWarFornecedor(e.target.value)}
                              placeholder="Nome do fornecedor"
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Prazo
                            </label>
                            <div className="flex gap-1">
                              <input
                                type="number"
                                min="1"
                                value={empWarValor}
                                onChange={(e) =>
                                  setEmpWarValor(Math.max(1, Number(e.target.value) || 1))
                                }
                                className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold tabular-nums"
                              />
                              <select
                                value={empWarUnidade}
                                onChange={(e) =>
                                  setEmpWarUnidade(e.target.value as WarrantyUnit)
                                }
                                className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                              >
                                <option value="Meses">Meses</option>
                                <option value="Dias">Dias</option>
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              Data de Início
                            </label>
                            <input
                              type="date"
                              value={empWarInicio}
                              onChange={(e) => setEmpWarInicio(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const end = computeWarrantyEndDate(
                                empWarInicio,
                                empWarValor,
                                empWarUnidade
                              );
                              onRegisterWarranty({
                                itemDescricao: selectedTender.objeto.slice(0, 120),
                                fornecedor: empWarFornecedor.trim() || "Fornecedor do Empenho",
                                numeroPregao: selectedTender.numeroPregao,
                                orgao: selectedTender.orgao,
                                numeroNf: selectedTender.empenho?.numero || "",
                                origemTipo: "empenho",
                                origemId: selectedTender.id,
                                dataInicio: empWarInicio,
                                prazoValor: empWarValor,
                                prazoUnidade: empWarUnidade,
                                dataFim: end,
                              });
                              onUpdateEmpenho(selectedTender.id, { garantiaRegistrada: true });
                              setHasEmpenhoWarranty(false);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold text-xs cursor-pointer"
                          >
                            Registrar Garantia
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ATENDIMENTO PELO ESTOQUE PRÓPRIO (BAIXA NA ENTREGA) */}
                  <div className="p-4 sm:p-5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Warehouse className="w-4 h-4 text-emerald-700" />
                        <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                          Atendimento pelo Estoque Próprio (Pronta Entrega & Baixa)
                        </span>
                      </div>
                      <span className="text-[11px] text-emerald-800 font-semibold">
                        Dê baixa direta no estoque quando entregar itens deste empenho ao órgão
                      </span>
                    </div>

                    <div className="space-y-2">
                      {selectedTender.itens.map((it) => {
                        const match = findStockMatch(it.descricao);
                        if (!match) {
                          return (
                            <div
                              key={it.id}
                              className="p-3 rounded-xl bg-white/80 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <span className="text-slate-700">
                                <strong>Item #{it.numero}:</strong> {it.qtd} {it.unidade} —{" "}
                                {it.descricao.slice(0, 75)}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                Sem item correspondente no Estoque (comprar do fornecedor)
                              </span>
                            </div>
                          );
                        }

                        const qtyToDeduct = Math.min(it.qtd, match.fisico);
                        return (
                          <div
                            key={it.id}
                            className="p-3 rounded-xl bg-white border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="font-bold text-slate-900">
                                Item #{it.numero} ({it.qtd} {it.unidade}) ↔ Estoque:{" "}
                                <span className="text-[#0062D6]">{match.item.sku}</span> ·{" "}
                                {match.item.nome}
                              </div>
                              <div className="text-[11px] text-slate-600 tabular-nums">
                                Saldo físico: <strong>{match.fisico}</strong> · Reservado p/ este
                                edital:{" "}
                                <strong className="text-indigo-700">
                                  {match.reservadoEsteEdital}
                                </strong>{" "}
                                · Disponível:{" "}
                                <strong className="text-emerald-700">{match.disponivel}</strong> ·
                                Custo médio:{" "}
                                <strong>{formatCurrency(match.item.custoMedioUnitario)}</strong>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {match.disponivel > 0 && match.reservadoEsteEdital < it.qtd && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReserveStockForTender(
                                      match.item.id,
                                      selectedTender.id,
                                      Math.min(it.qtd - match.reservadoEsteEdital, match.disponivel)
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold text-[11px] cursor-pointer"
                                >
                                  <BookmarkCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Reservar
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={qtyToDeduct <= 0}
                                onClick={() =>
                                  onDeductStockForEmpenho(match.item.id, selectedTender, qtyToDeduct)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                              >
                                <ArrowDownCircle className="w-3.5 h-3.5" /> Dar Baixa na Entrega (-
                                {qtyToDeduct})
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Resumo de Pedido de Compra para Enviar ao Fornecedor
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const txt =
                            `PEDIDO DE COMPRA - ${company.razaoSocial}\nRef. Licitação: ${selectedTender.numeroPregao} (${selectedTender.orgao})\n` +
                            selectedTender.itens
                              .map(
                                (it) =>
                                  `• Item ${it.numero}: ${it.qtd} ${it.unidade} - ${it.descricao} (Marca: ${
                                    it.marcaModelo || "Conforme cotado"
                                  })`
                              )
                              .join("\n");
                          navigator.clipboard?.writeText(txt);
                          onNotifyToast("Resumo do pedido copiado para enviar ao fornecedor!");
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copiar Pedido ao Fornecedor
                      </button>
                    </div>
                    <p className="text-xs text-slate-600">
                      Confira se a quantidade, marca e valor unitário da Nota de Empenho batem 100%
                      com a proposta antes de faturar.
                    </p>
                  </div>
                </div>
              );
            })()}

          {/* SUB-ABA: EXIGÊNCIAS DO EDITAL (CHECKLIST & COFRE) */}
          {analysisSubTab === "exigencias" &&
            (() => {
              const vaultDocs = ensureMandatoryComplianceDocs(complianceDocs);
              const reqs: TenderRequirement[] =
                selectedTender.exigenciasEdital && selectedTender.exigenciasEdital.length > 0
                  ? selectedTender.exigenciasEdital
                  : getDefaultLei14133Requirements();
              const sessionDateStr = toLocalISO(selectedTender.dataSessao);
              const sessionTimeMs =
                parseLocalDateEndOfDay(sessionDateStr)?.getTime() ?? Date.now();

              const normalizeStr = (s: string) =>
                s
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "");

              const matchVaultDoc = (req: TenderRequirement): ComplianceDoc | undefined => {
                if (req.documentoSugeridoId) {
                  const direct = vaultDocs.find((d) => d.id === req.documentoSugeridoId);
                  if (direct) return direct;
                }
                const target = normalizeStr(`${req.titulo} ${req.descricao}`);
                if (target.includes("fgts") || target.includes("crf")) {
                  return vaultDocs.find((d) => d.id === "fixed-doc-fgts");
                }
                if (target.includes("trabalhista") || target.includes("cndt")) {
                  return vaultDocs.find((d) => d.id === "fixed-doc-cndt");
                }
                if (
                  target.includes("federal") ||
                  target.includes("pgfn") ||
                  target.includes("receita") ||
                  target.includes("inss")
                ) {
                  return vaultDocs.find((d) => d.id === "fixed-doc-federal");
                }
                if (target.includes("estadual") || target.includes("icms") || target.includes("sefaz")) {
                  return vaultDocs.find((d) => d.id === "fixed-doc-estadual-ba");
                }
                if (target.includes("municipal") || target.includes("iss") || target.includes("mobiliaria")) {
                  return vaultDocs.find((d) => d.id === "fixed-doc-municipal");
                }
                if (
                  target.includes("contrato social") ||
                  target.includes("cartao cnpj") ||
                  target.includes("ato constitutivo") ||
                  req.categoria === "Habilitação Jurídica"
                ) {
                  return vaultDocs.find((d) => d.id === "fixed-doc-contrato-cnpj");
                }
                const words = target
                  .replace(/[^a-z0-9\s]/g, " ")
                  .split(/\s+/)
                  .filter((w) => w.length > 3);
                return vaultDocs.find((d) => {
                  const dn = normalizeStr(`${d.nome} ${d.orgaoEmissor}`);
                  const hits = words.filter((w) => dn.includes(w));
                  return hits.length >= 2;
                });
              };

              const evalReq = (req: TenderRequirement) => {
                const doc = matchVaultDoc(req);
                const sem = doc ? getComplianceDocSemaphore(doc) : null;
                if (!doc || !sem?.hasFile) {
                  return {
                    status: "missing" as const,
                    label: "❌ Não temos",
                    badgeClass: "bg-rose-100 text-rose-800 border-rose-300",
                    doc,
                  };
                }
                if (doc.validade) {
                  const valMs = parseLocalDateEndOfDay(toLocalISO(doc.validade))?.getTime() ?? NaN;
                  if (Number.isFinite(valMs)) {
                    if (valMs < Date.now() || valMs < sessionTimeMs) {
                      return {
                        status: "expiring" as const,
                        label: "⚠️ Vence antes/na sessão",
                        badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
                        doc,
                      };
                    }
                  }
                }
                return {
                  status: "ok" as const,
                  label: "✅ Atende",
                  badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
                  doc,
                };
              };

              const evaluations = reqs.map((r) => ({ req: r, evalRes: evalReq(r) }));
              const aptosCount = evaluations.filter((e) => e.evalRes.status === "ok").length;
              const criticalRisks = evaluations.filter(
                (e) => e.req.obrigatorio && e.evalRes.status !== "ok"
              );
              const categories: TenderRequirementCategory[] = [
                "Habilitação Jurídica",
                "Fiscal, Social e Trabalhista",
                "Qualificação Técnica",
                "Qualificação Econômico-Financeira",
              ];

              return (
                <div className="p-4 sm:p-6 space-y-5 text-xs">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">
                          Checklist de Habilitação vs. Cofre da Empresa
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-md font-extrabold tabular-nums border ${
                            aptosCount === reqs.length
                              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                              : "bg-amber-100 text-amber-900 border-amber-200"
                          }`}
                        >
                          Aptos: {aptosCount} de {reqs.length}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        Cruzamento automático com validade verificada para a data da sessão (
                        <strong>{formatShortDate(selectedTender.dataSessao) || "Não definida"}</strong>).
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onExtractEditalRequirements && (
                        <button
                          type="button"
                          disabled={extractingReqs}
                          onClick={async () => {
                            setExtractingReqs(true);
                            try {
                              await onExtractEditalRequirements(
                                selectedTender,
                                reqSourceText.trim() || undefined
                              );
                            } finally {
                              setExtractingReqs(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white font-bold cursor-pointer"
                        >
                          {extractingReqs ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Sparkles className="w-4 h-4" />
                          )}
                          {extractingReqs ? "Extraindo..." : "Extrair Exigências via IA"}
                        </button>
                      )}
                      {apiFetch && (
                        <button
                          type="button"
                          disabled={checkingSanctions}
                          onClick={async () => {
                            setCheckingSanctions(true);
                            try {
                              const res = await fetchComplianceSanctionsViaApi(apiFetch, company.cnpj);
                              setSanctionsResult(res);
                              onNotifyToast(
                                res.mensagem,
                                res.status === "ok" && !res.impedimentoEncontrado
                                  ? "success"
                                  : res.status === "needs_credentials"
                                    ? "info"
                                    : "error"
                              );
                            } finally {
                              setCheckingSanctions(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 font-bold cursor-pointer"
                        >
                          {checkingSanctions ? (
                            <Loader2 className="w-4 h-4 animate-spin text-[#0077FF]" />
                          ) : (
                            <ShieldCheck className="w-4 h-4 text-[#0077FF]" />
                          )}
                          Consultar CEIS/CNEP (CGU)
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={exportingDossierZip}
                        onClick={async () => {
                          setExportingDossierZip(true);
                          try {
                            const res = await exportConsolidatedHabilitacaoZip({
                              tender: selectedTender,
                              company,
                              complianceDocs,
                              sanctionsCheck: sanctionsResult,
                            });
                            onNotifyToast(
                              `Dossiê ${res.fileName} gerado com ${res.includedCount} arquivo(s) (${res.missingDocs.length} pendência(s) no checklist).`,
                              res.skippedDownloads.length > 0 ? "info" : "success"
                            );
                          } catch (err) {
                            onNotifyToast(
                              err instanceof Error
                                ? `Falha ao gerar ZIP: ${err.message}`
                                : "Não foi possível gerar o Dossiê Consolidado (.ZIP).",
                              "error"
                            );
                          } finally {
                            setExportingDossierZip(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold cursor-pointer"
                      >
                        {exportingDossierZip ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <FileArchive className="w-4 h-4" />
                        )}
                        {exportingDossierZip
                          ? "Compactando ZIP..."
                          : "Baixar Dossiê Consolidado (.ZIP)"}
                      </button>
                      {onGoToComplianceDocs && (
                        <button
                          type="button"
                          onClick={onGoToComplianceDocs}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                        >
                          <FileCheck className="w-4 h-4 text-[#0077FF]" /> Abrir Cofre Completo
                        </button>
                      )}
                    </div>
                  </div>

                  {sanctionsResult && (
                    <div
                      className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 ${
                        sanctionsResult.status === "ok" && !sanctionsResult.impedimentoEncontrado
                          ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                          : sanctionsResult.status === "needs_credentials"
                            ? "bg-amber-50 border-amber-300 text-amber-950"
                            : "bg-rose-50 border-rose-300 text-rose-950"
                      }`}
                    >
                      <div className="space-y-0.5">
                        <strong className="block font-bold">
                          {sanctionsResult.fonte} — CNPJ {sanctionsResult.cnpj || "-"}
                        </strong>
                        <p className="text-[11px] leading-relaxed">{sanctionsResult.mensagem}</p>
                      </div>
                      {sanctionsResult.status === "needs_credentials" && (
                        <a
                          href="https://portaldatransparencia.gov.br/sancoes/consulta?cadastro=1%2C2"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Portal CGU
                        </a>
                      )}
                    </div>
                  )}

                  {criticalRisks.length > 0 && (
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 flex items-start gap-2.5">
                      <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block text-xs sm:text-sm">
                          Risco de Inabilitação: {criticalRisks.length} documento(s) obrigatório(s)
                          pendente(s) ou com validade insuficiente para a sessão!
                        </strong>
                        <span className="text-[11px] text-rose-800">
                          Regularize os itens abaixo antes do envio da proposta/habilitação no portal.
                        </span>
                      </div>
                    </div>
                  )}

                  {onExtractEditalRequirements && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={reqSourceText}
                        onChange={(e) => setReqSourceText(e.target.value)}
                        placeholder="(Opcional) Cole aqui a cláusula de habilitação do edital antes de clicar em Extrair via IA..."
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                      />
                    </div>
                  )}

                  {/* LISTAGEM POR CATEGORIA */}
                  <div className="space-y-4">
                    {categories.map((cat) => {
                      const catItems = evaluations.filter((e) => e.req.categoria === cat);
                      if (catItems.length === 0) return null;
                      return (
                        <div
                          key={cat}
                          className="border border-slate-200 rounded-2xl overflow-hidden bg-white"
                        >
                          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                            <span className="font-extrabold text-slate-800 uppercase tracking-wide text-[11px]">
                              {cat}
                            </span>
                            <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                              {catItems.filter((x) => x.evalRes.status === "ok").length}/
                              {catItems.length} ok
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {catItems.map(({ req, evalRes }) => (
                              <div
                                key={req.id}
                                className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                              >
                                <div className="space-y-0.5 min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-slate-900">{req.titulo}</span>
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${evalRes.badgeClass}`}
                                    >
                                      {evalRes.label}
                                    </span>
                                    {req.obrigatorio ? (
                                      <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded">
                                        Obrigatório
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                        Se exigido
                                      </span>
                                    )}
                                  </div>
                                  {req.descricao && (
                                    <p className="text-[11px] text-slate-600">{req.descricao}</p>
                                  )}
                                  {evalRes.doc && (
                                    <p className="text-[11px] text-slate-500 tabular-nums">
                                      Vínculo Cofre: <strong>{evalRes.doc.nome}</strong> · Validade:{" "}
                                      <strong>{evalRes.doc.validade || "Permanente"}</strong>
                                    </p>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {onAttachComplianceDocFromTender && (
                                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer">
                                      {uploadingReqDocId === req.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Upload className="w-3.5 h-3.5" />
                                      )}
                                      <span>
                                        {uploadingReqDocId === req.id
                                          ? "Enviando..."
                                          : evalRes.status === "ok"
                                            ? "Atualizar doc"
                                            : "Enviar documento"}
                                      </span>
                                      <input
                                        type="file"
                                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                                        disabled={uploadingReqDocId !== null}
                                        onChange={async (e) => {
                                          const f = e.target.files?.[0];
                                          e.target.value = "";
                                          if (!f) return;
                                          setUploadingReqDocId(req.id);
                                          try {
                                            await onAttachComplianceDocFromTender(
                                              evalRes.doc?.id || req.documentoSugeridoId || null,
                                              f
                                            );
                                          } finally {
                                            setUploadingReqDocId(null);
                                          }
                                        }}
                                        className="hidden"
                                      />
                                    </label>
                                  )}
                                  {onUpdateTenderRequirements && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onUpdateTenderRequirements(
                                          selectedTender.id,
                                          reqs.filter((r) => r.id !== req.id)
                                        )
                                      }
                                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Remover exigência"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* ADICIONAR EXIGÊNCIA MANUAL */}
                  {onUpdateTenderRequirements && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <span className="font-bold text-slate-800 block">
                        + Adicionar exigência específica do edital manualmente
                      </span>
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                        <select
                          value={newReqCategory}
                          onChange={(e) =>
                            setNewReqCategory(e.target.value as TenderRequirementCategory)
                          }
                          className="md:col-span-3 px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          {categories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={newReqTitle}
                          onChange={(e) => setNewReqTitle(e.target.value)}
                          placeholder="Ex: Atestado de capacidade >= 50%"
                          className="md:col-span-4 px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          type="text"
                          value={newReqDesc}
                          onChange={(e) => setNewReqDesc(e.target.value)}
                          placeholder="Detalhe / cláusula do edital"
                          className="md:col-span-3 px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!newReqTitle.trim()) return;
                            const nextReq: TenderRequirement = {
                              id: `req-${Date.now()}`,
                              categoria: newReqCategory,
                              titulo: newReqTitle.trim(),
                              descricao: newReqDesc.trim(),
                              obrigatorio: true,
                            };
                            onUpdateTenderRequirements(selectedTender.id, [...reqs, nextReq]);
                            setNewReqTitle("");
                            setNewReqDesc("");
                          }}
                          className="md:col-span-2 px-3 py-2 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                        >
                          Adicionar
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 bg-amber-50/70 border border-amber-200 rounded-xl px-3.5 py-2">
                    <strong>Aviso:</strong> Conferência automatizada de apoio conforme Lei 14.133/2021. Sempre confira o texto integral do edital publicado antes de submeter a documentação no portal.
                  </p>
                </div>
              );
            })()}

          {/* SUB-ABA: RISCOS */}
          {analysisSubTab === "riscos" && (
            <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                <strong className="block text-[#041128] uppercase mb-1">
                  Qualificação Técnica
                </strong>
                <p className="text-slate-700">{selectedTender.riscos?.qualificacaoTecnica}</p>
              </div>
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200">
                <strong className="block text-indigo-950 uppercase mb-1">Amostras & Marcas</strong>
                <p className="text-slate-700">{selectedTender.riscos?.amostras}</p>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <strong className="block text-emerald-900 uppercase mb-1">Entrega & Garantia</strong>
                <p className="text-slate-700">{selectedTender.riscos?.entregaGarantia}</p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <strong className="block text-amber-950 uppercase mb-1">Alertas Críticos</strong>
                <p className="text-slate-800 font-semibold">
                  {selectedTender.riscos?.alertasCriticos}
                </p>
              </div>
            </div>
          )}

          {/* SUB-ABA: PEÇAS & RECURSOS (ESCLARECIMENTO, IMPUGNAÇÃO, RECURSO, CONTRARRAZÕES) */}
          {analysisSubTab === "pecas-recursos" && (
            <div className="p-4 sm:p-6 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "esclarecimento", label: "Pedido de Esclarecimento" },
                      { id: "impugnacao", label: "Impugnação ao Edital" },
                      { id: "recurso", label: "Razões de Recurso" },
                      { id: "contrarrazoes", label: "Contrarrazões" },
                    ] as Array<{ id: LegalDocType; label: string }>
                  ).map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setPieceType(pt.id)}
                      className={`px-3.5 py-2 rounded-xl font-bold transition cursor-pointer ${
                        pieceType === pt.id
                          ? "bg-[#041128] text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {pt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(pieceText);
                      onNotifyToast("Peça jurídica copiada para a área de transferência!");
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar Texto
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      printElementById(
                        "printable-area",
                        `Peça Jurídica — ${selectedTender.numeroPregao}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Imprimir / Salvar PDF
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={pieceMotivo}
                onChange={(e) => setPieceMotivo(e.target.value)}
                placeholder="Descreva o ponto do edital, exigência técnica, desclassificação ou argumento principal..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs"
              />

              <div id="printable-area" className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#041128] uppercase">{company.razaoSocial}</strong>
                    <span className="text-slate-500 ml-2">CNPJ: {company.cnpj || "-"}</span>
                  </div>
                  <span className="font-bold text-[#005FCC]">
                    {selectedTender.numeroPregao} · {selectedTender.orgao}
                  </span>
                </div>
                <textarea
                  rows={14}
                  value={pieceText}
                  onChange={(e) => setPieceText(e.target.value)}
                  className="w-full p-4 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none print:hidden"
                />
                <pre className="hidden print:block p-6 font-serif text-xs leading-relaxed text-slate-900 whitespace-pre-wrap">
                  {pieceText}
                </pre>
              </div>

              {onSavePregoeiroChat && (
                <div className="pt-2">
                  <PregoeiroChatPanel
                    tender={selectedTender}
                    company={company}
                    activeEmpresaId={activeEmpresaId}
                    currentUserId={currentUserId}
                    currentUserName={currentUserName || "Equipe"}
                    onSavePregoeiroChat={onSavePregoeiroChat}
                    onNotifyToast={onNotifyToast}
                  />
                </div>
              )}
            </div>
          )}
          {/* SUB-ABA: EQUIPE & ARQUIVOS */}
          {analysisSubTab === "equipe-arquivos" && (
            <div className="p-4 sm:p-6">
              <TenderTeamFilesTab
                tender={selectedTender}
                activeRole={activeRole}
                activeEmpresaId={activeEmpresaId}
                teamUsers={teamUsers}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                apiFetch={apiFetch}
                onUpdateTenderTeamData={(tenderId, patch, auditDesc) => {
                  onUpdateTenderTeamData?.(tenderId, patch, auditDesc);
                }}
                onDownloadStorageFile={(storagePath, fallbackName) => {
                  void onDownloadStorageFile?.(storagePath, fallbackName);
                }}
                onPreviewStorageFile={(storagePath, fileName) => {
                  if (!onPreviewStorageFile) return;
                  void onPreviewStorageFile(storagePath)
                    .then((res) => {
                      setAttachmentPreview({
                        fileName,
                        url: res.url,
                        mimeType: res.mimeType,
                      });
                    })
                    .catch((err) => {
                      onNotifyToast(
                        err instanceof Error ? err.message : "Erro ao visualizar anexo.",
                        "error"
                      );
                    });
                }}
                onNotifyToast={onNotifyToast}
              />
            </div>
          )}
        </div>
      )}

      {/* MODAIS DA COTAÇÃO, PLANILHA, PREÇOS HOMOLOGADOS E ANEXOS */}
      {selectedTender && rfqModalState.open && (
        <SupplierRfqPanel
          tender={selectedTender}
          suppliers={suppliers}
          company={company}
          priceBank={priceBank}
          inventory={inventory}
          autoSelectCompatible={rfqModalState.autoSelectCompatible}
          currentUserName={currentUserName}
          initialView={rfqModalState.view}
          onClose={() => setRfqModalState((prev) => ({ ...prev, open: false }))}
          onSaveQuoteRequests={(tenderId, nextRequests, auditDesc) => {
            onSaveQuoteRequests?.(tenderId, nextRequests, auditDesc);
          }}
          onApplySupplierToItem={(tenderId, itemId, quote, nextRequests, auditDesc) => {
            onApplyRfqSupplierQuote?.(tenderId, itemId, quote, nextRequests, auditDesc);
          }}
          onNotifyToast={onNotifyToast}
        />
      )}

      {selectedTender && importSheetOpen && (
        <SpreadsheetImportModal
          suppliers={suppliers}
          tender={selectedTender}
          onClose={() => setImportSheetOpen(false)}
          onConfirmImport={(payload) => {
            onConfirmSpreadsheetImport?.(payload, selectedTender.id);
          }}
          onNotifyToast={onNotifyToast}
        />
      )}

      {selectedTender && homologatedItemModal && apiFetch && (
        <ItemHomologatedPricesModal
          item={homologatedItemModal}
          activeRole={activeRole}
          calculatedMinUnitPrice={
            calcularPrecificacaoItem(
              homologatedItemModal,
              globalParams.defaultImposto,
              globalParams.defaultMargem,
              activeRole,
              activePortalFee,
              selectedTender.itens.length
            ).precoMinimoUnitario
          }
          apiFetch={apiFetch}
          onClose={() => setHomologatedItemModal(null)}
        />
      )}

      {attachmentPreview && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (attachmentPreview.url.startsWith("blob:")) {
              URL.revokeObjectURL(attachmentPreview.url);
            }
            setAttachmentPreview(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl h-[82vh] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#041128] text-white flex items-center justify-between">
              <span className="text-xs font-bold truncate">{attachmentPreview.fileName}</span>
              <button
                type="button"
                onClick={() => {
                  if (attachmentPreview.url.startsWith("blob:")) {
                    URL.revokeObjectURL(attachmentPreview.url);
                  }
                  setAttachmentPreview(null);
                }}
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="flex-1 bg-slate-100 overflow-hidden flex items-center justify-center">
              {attachmentPreview.mimeType.startsWith("image/") ? (
                <img
                  src={attachmentPreview.url}
                  alt={attachmentPreview.fileName}
                  className="max-w-full max-h-full object-contain"
                />
              ) : (
                <iframe
                  src={attachmentPreview.url}
                  title={attachmentPreview.fileName}
                  className="w-full h-full border-0"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DE LICITAÇÃO */}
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
                ×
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
