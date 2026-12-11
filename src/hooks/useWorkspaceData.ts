import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { useAuth, type AuditMetaInput } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type { PartialEmpenhoSubmitPayload } from "../components/AtasView";
import type { ExecutiveDrillDownTarget } from "../components/ExecutiveCharts";
import { loadSavedCompetitors } from "../components/HomologatedPricesPanel";
import type { GlobalSearchItem } from "../components/Sidebar";
import { buildAuditCsv, sanitizeAuditPayload } from "../lib/auditUtils";
import { addLocalDays, diffLocalDays, toCompactYmd, todayLocalISO } from "../lib/dates";
import {
  DEFAULT_AUTOMATION_RULES,
  HUMAN_AUTHORIZATION_REQUIRED_ACTIONS,
  executeAutomationWorkflow,
  executePlaybookTrigger,
} from "../lib/automationEngine";
import {
  buildDailyDigest,
  getDailyDigestLastShown,
  getTodayIsoLocal,
  isDailyDigestEnabled,
  markMentionAsRead,
  setDailyDigestEnabled,
  type DigestActionItem,
} from "../lib/dailyDigest";
import {
  CORE_STORAGE_KEYS,
  deleteCoreTaskInSupabase,
  loadCoreErpFromSupabase,
  loadLocalJson,
  migrateLegacyTenderDataToCore,
  saveLocalJson,
  subscribeCoreErpRealtime,
  upsertAutomationRuleInSupabase,
  upsertCoreApprovalInSupabase,
  upsertCoreEventInSupabase,
  upsertCoreJobInSupabase,
  upsertCoreNotificationInSupabase,
  upsertCoreTaskInSupabase,
  upsertNotificationPrefsInSupabase,
  upsertRobotMonitorInSupabase,
} from "../lib/erpCoreSync";
import type { AssistantProposedAction } from "../lib/intelligenceContext";
import {
  buildConsolidatedPriceBank,
  loadPriceBankStateLocal,
  persistPriceBankStateLocal,
} from "../lib/priceBank";
import {
  deduplicateOpportunities,
  evaluateOpportunityCompatibility,
} from "../lib/radarCompatibility";
import {
  DEFAULT_NOTIFICATION_PREFS,
  buildMonitorListFromWorkspace,
} from "../lib/robotMonitor";
import { AI_SERVER_UNREACHABLE_MSG, safeParseApiResponse } from "../lib/safeApiFetch";
import { evaluateTenderComplianceGate } from "../lib/habilitacaoDossier";
import { getSupabaseClient } from "../lib/supabaseClient";
import {
  readTenantLocalJson,
  readTenantLocalRaw,
  writeTenantLocalJson,
} from "../lib/tenantStorage";
import {
  BLOCKED_INACTIVE_USER_MESSAGE,
  deleteArpContractInSupabase,
  deleteCertidaoInSupabase,
  downloadDocumentFromSupabaseStorage,
  fetchAllSupabaseWorkspaceData,
  fetchArpContractsFromSupabase,
  fetchBankConfigsFromSupabase,
  fetchCertidoesFromSupabase,
  fetchCompanyAndRadarConfigsFromSupabase,
  fetchDecisionWeightsFromSupabase,
  fetchEmpresaConfigRecordFromSupabase,
  fetchFinanceiroLancamentosFromSupabase,
  fetchIssuedNfesFromSupabase,
  fetchOfferAnalysesFromSupabase,
  fetchPortalFeesFromSupabase,
  fetchPriceBankStateFromSupabase,
  fetchRadarWatchlistsFromSupabase,
  fetchStoragePreviewObjectUrl,
  fetchSuppliersFromSupabase,
  fetchWarrantiesFromSupabase,
  seedLocalWorkspaceToSupabase,
  subscribeSupabaseRealtime,
  uploadDocumentToSupabaseStorage,
  upsertArpContractInSupabase,
  upsertCertidaoInSupabase,
  upsertCompanyConfigInSupabase,
  upsertDecisionWeightsInSupabase,
  upsertEmpresaConfigPatchInSupabase,
  upsertPortalFeeInSupabase,
  upsertPriceBankStateInSupabase,
  upsertRadarKeywordsInSupabase,
  upsertRadarWatchlistsInSupabase,
} from "../services/supabaseSync";
import {
  fetchPriceBankFromSupabaseNormalized,
  importLocalPriceBankToSupabase,
  syncPriceBankActionToSupabase,
  type ImportLocalPriceBankResult,
  type PriceBankCloudStatus,
} from "../services/priceBankSync";
import {
  dispatchCriticalExternalAlert,
  publishNotificationsBatch,
} from "../services/notificationHub";
import {
  fetchPlaybookExecutions,
  fetchPlaybookTemplates,
  loadPlaybookExecutionsLocal,
  loadPlaybookTemplatesLocal,
  migrateLegacyTeamMentionsToComments,
  recordPlaybookExecution,
  savePlaybookTemplate,
} from "../services/etapa1Sync";
import {
  INITIAL_ARP_CONTRACTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_COMPANY,
  INITIAL_COMPLIANCE_DOCS,
  INITIAL_HOMOLOGATED_ATAS,
  INITIAL_PORTAL_FEES,
  INITIAL_RADAR_OPPORTUNITIES,
  INITIAL_USERS,
  buildExactPncpUrl,
  detectarPortalProposta,
  ensureMandatoryComplianceDocs,
  formatCurrency,
  formatDate,
  getDefaultLei14133Requirements,
  getPortalFeeConfig,
  playSoftAlertBeep,
  sanitizeHttpUrl,
} from "../data/seed";
import type {
  AnalysisSubTab,
  ArpContract,
  AuditLog,
  AutomationRule,
  AutomationStageKey,
  AutomationWorkflowExecution,
  BankAccountPJ,
  BankWebhookConfig,
  CompanyProfile,
  CompanyTaxConfig,
  ComplianceDoc,
  ComplianceDocCategory,
  CoreApproval,
  CoreApprovalStatus,
  CoreEvent,
  CoreJob,
  CoreNotification,
  CoreTask,
  DecisionWeights,
  DigitalCertificateInfo,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  HomologatedAta,
  InventoryItem,
  InventoryMovement,
  IssuedNfe,
  NotificationChannelPrefs,
  OfferAnalysisRecord,
  PlaybookExecutionRecord,
  PlaybookTemplate,
  PlaybookTriggerKey,
  PortalFee,
  PriceBankState,
  RadarKeyword,
  RadarOpportunity,
  RadarWatchlist,
  RbacUser,
  ReceitaCnpjData,
  RobotMonitoredTender,
  Supplier,
  SupplierWarranty,
  TabId,
  TeamMentionNotification,
  Tender,
  TenderAttachment,
  TenderComment,
  TenderRequirement,
  TenderTask,
  UasgInfo,
} from "../types";
import type { StockReservePayload } from "../components/InventoryView";

export interface UseWorkspaceDataParams {
  companyRef: MutableRefObject<CompanyProfile>;
  globalParamsRef: MutableRefObject<GlobalParams>;
  selectedTenderId: string;
  setSelectedTenderId: React.Dispatch<React.SetStateAction<string>>;
  setBiddingTenderId: React.Dispatch<React.SetStateAction<string>>;
  setAnalysisSubTab: React.Dispatch<React.SetStateAction<AnalysisSubTab>>;
  setBatchMarginInput: React.Dispatch<React.SetStateAction<number>>;
  setBatchTaxInput: React.Dispatch<React.SetStateAction<number>>;
  tenders: Tender[];
  setTenders: React.Dispatch<React.SetStateAction<Tender[]>>;
  tendersRef: MutableRefObject<Tender[]>;
  selectedTender: Tender | null;
  offerAnalyses: OfferAnalysisRecord[];
  setOfferAnalyses: React.Dispatch<React.SetStateAction<OfferAnalysisRecord[]>>;
  mirrorTenderToSupabase: (tender: Tender) => void;
  handleBatchApproveTenders: (
    ids: string[],
    options?: {
      justificativaOverride?: string;
      gatePendencias?: Record<string, string[]>;
      cguStatus?: string;
    }
  ) => void;
  handleUpdateTenderResult: (
    tenderId: string,
    resultado: string,
    valorFinalVencedor?: number
  ) => void;
  handleUpdateTenderRequirements: (
    tenderId: string,
    requirements: TenderRequirement[]
  ) => void;
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  suppliers: Supplier[];
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  mirrorInventoryToSupabase: (item: InventoryItem) => void;
  handleReserveStock: (payload: StockReservePayload) => void;
  financialRecords: FinancialRecord[];
  setFinancialRecords: React.Dispatch<React.SetStateAction<FinancialRecord[]>>;
  financeiroLancamentos: FinanceiroLancamento[];
  setFinanceiroLancamentos: React.Dispatch<React.SetStateAction<FinanceiroLancamento[]>>;
  bankAccounts: BankAccountPJ[];
  setBankAccounts: React.Dispatch<React.SetStateAction<BankAccountPJ[]>>;
  bankWebhookConfig: BankWebhookConfig;
  setBankWebhookConfig: React.Dispatch<React.SetStateAction<BankWebhookConfig[] extends never ? never : BankWebhookConfig>>;
  issuedNfes: IssuedNfe[];
  setIssuedNfes: React.Dispatch<React.SetStateAction<IssuedNfe[]>>;
  monthlyBillingGoal: number;
  setMonthlyBillingGoal: React.Dispatch<React.SetStateAction<number>>;
  monthlyProfitGoal: number;
  setMonthlyProfitGoal: React.Dispatch<React.SetStateAction<number>>;
  certificate: DigitalCertificateInfo | null;
  setCertificate: React.Dispatch<React.SetStateAction<DigitalCertificateInfo | null>>;
  warranties: SupplierWarranty[];
  setWarranties: React.Dispatch<React.SetStateAction<SupplierWarranty[]>>;
  financeiroLancamentosMapRef: MutableRefObject<Map<string, FinanceiroLancamento>>;
  shownDeletionAlertSignaturesRef: MutableRefObject<Set<string>>;
  locallyDeletedLancamentoIdsRef: MutableRefObject<Set<string>>;
  evaluatePartnerDeletionAlertForRow: (row: FinanceiroLancamento) => void;
  setPartnerDeletionAlert: React.Dispatch<
    React.SetStateAction<{
      id: string;
      variant: "pending" | "completed";
      title: string;
      message: string;
    } | null>
  >;
}

export function useWorkspaceData(params: UseWorkspaceDataParams) {
  const {
    companyRef,
    globalParamsRef,
    selectedTenderId,
    setSelectedTenderId,
    setBiddingTenderId,
    setAnalysisSubTab,
    setBatchMarginInput,
    setBatchTaxInput,
    tenders,
    setTenders,
    tendersRef,
    selectedTender,
    offerAnalyses,
    setOfferAnalyses,
    mirrorTenderToSupabase,
    handleBatchApproveTenders,
    handleUpdateTenderResult,
    handleUpdateTenderRequirements,
    inventory,
    setInventory,
    suppliers,
    setSuppliers,
    mirrorInventoryToSupabase,
    handleReserveStock,
    financialRecords,
    setFinancialRecords,
    financeiroLancamentos,
    setFinanceiroLancamentos,
    bankAccounts,
    setBankAccounts,
    bankWebhookConfig,
    setBankWebhookConfig,
    issuedNfes,
    setIssuedNfes,
    monthlyBillingGoal,
    setMonthlyBillingGoal,
    monthlyProfitGoal,
    setMonthlyProfitGoal,
    certificate,
    setCertificate,
    warranties,
    setWarranties,
    financeiroLancamentosMapRef,
    shownDeletionAlertSignaturesRef,
    locallyDeletedLancamentoIdsRef,
    evaluatePartnerDeletionAlertForRow,
    setPartnerDeletionAlert,
  } = params;

  const {
    supabaseUser,
    supabaseUserIdRef,
    authUser,
    activeRole,
    activeRoleRef,
    currentActorName,
    activeEmpresaId,
    supabaseProfiles,
    setSupabaseProfiles,
    setSupabaseRealtimeConnected,
    refreshEmpresas,
    refreshSupabaseProfiles,
    showAuthScreen,
    apiFetch,
    forceReturnToLogin,
    registerAuditAppender,
    emitAuthAudit,
  } = useAuth();
  const { showToast } = useToast();

  // Navigation & Layout
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Governance & Configuration State
  const [company, setCompany] = useState<CompanyProfile>(INITIAL_COMPANY);
  companyRef.current = company;

  const [users] = useState<RbacUser[]>(INITIAL_USERS);
  const [portalFees, setPortalFees] = useState<PortalFee[]>(INITIAL_PORTAL_FEES);
  const [complianceDocs, setComplianceDocs] = useState<ComplianceDoc[]>(() =>
    ensureMandatoryComplianceDocs(INITIAL_COMPLIANCE_DOCS)
  );
  const [homologatedAtas] = useState<HomologatedAta[]>(INITIAL_HOMOLOGATED_ATAS);
  const [arpContracts, setArpContracts] = useState<ArpContract[]>(INITIAL_ARP_CONTRACTS);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(INITIAL_AUDIT_LOGS);
  const [globalParams, setGlobalParams] = useState<GlobalParams>(() => {
    const parsed = readTenantLocalJson<Record<string, unknown> | null>(
      "nexlic_global_params",
      null,
      activeEmpresaId
    );
    if (parsed && typeof parsed === "object") {
      return {
        defaultImposto: Number(parsed.defaultImposto) || 6.0,
        defaultMargem: Number(parsed.defaultMargem) || 18.0,
        regimeTributario: parsed.regimeTributario ? String(parsed.regimeTributario) : undefined,
        custoFixoPerc:
          parsed.custoFixoPerc !== undefined ? Number(parsed.custoFixoPerc) || 0 : undefined,
        nfeCancelamentoPrazoHoras: Number(parsed.nfeCancelamentoPrazoHoras) || 24,
        alertaMargemMinimaPerc:
          parsed.alertaMargemMinimaPerc !== undefined
            ? Number(parsed.alertaMargemMinimaPerc) || 0
            : undefined,
        decisionWeights: parsed.decisionWeights as DecisionWeights | undefined,
      };
    }
    return { defaultImposto: 6.0, defaultMargem: 18.0, nfeCancelamentoPrazoHoras: 24 };
  });
  globalParamsRef.current = globalParams;

  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() =>
    readTenantLocalRaw("nexlic_last_backup_at", activeEmpresaId)
  );

  // Core ERP State
  const [coreEvents, setCoreEvents] = useState<CoreEvent[]>(() =>
    loadLocalJson<CoreEvent[]>(CORE_STORAGE_KEYS.events, [], activeEmpresaId)
  );
  const [coreTasks, setCoreTasks] = useState<CoreTask[]>(() =>
    loadLocalJson<CoreTask[]>(CORE_STORAGE_KEYS.tasks, [], activeEmpresaId)
  );
  const [coreNotifications, setCoreNotifications] = useState<CoreNotification[]>(() =>
    loadLocalJson<CoreNotification[]>(CORE_STORAGE_KEYS.notifications, [], activeEmpresaId)
  );
  const [coreApprovals, setCoreApprovals] = useState<CoreApproval[]>(() =>
    loadLocalJson<CoreApproval[]>(CORE_STORAGE_KEYS.approvals, [], activeEmpresaId)
  );
  const [coreJobs, setCoreJobs] = useState<CoreJob[]>(() =>
    loadLocalJson<CoreJob[]>(CORE_STORAGE_KEYS.jobs, [], activeEmpresaId)
  );
  const [robotMonitors, setRobotMonitors] = useState<RobotMonitoredTender[]>(() =>
    loadLocalJson<RobotMonitoredTender[]>(CORE_STORAGE_KEYS.monitors, [], activeEmpresaId)
  );
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>(() =>
    loadLocalJson<AutomationRule[]>(
      CORE_STORAGE_KEYS.rules,
      DEFAULT_AUTOMATION_RULES,
      activeEmpresaId
    )
  );
  const [automationExecutions, setAutomationExecutions] = useState<
    AutomationWorkflowExecution[]
  >(() =>
    loadLocalJson<AutomationWorkflowExecution[]>(CORE_STORAGE_KEYS.executions, [], activeEmpresaId)
  );
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationChannelPrefs>(() =>
    loadLocalJson<NotificationChannelPrefs>(
      CORE_STORAGE_KEYS.notifPrefs,
      DEFAULT_NOTIFICATION_PREFS,
      activeEmpresaId
    )
  );
  const [playbookTemplates, setPlaybookTemplates] = useState<PlaybookTemplate[]>(() =>
    loadPlaybookTemplatesLocal(activeEmpresaId)
  );
  const [playbookExecutions, setPlaybookExecutions] = useState<PlaybookExecutionRecord[]>(() =>
    loadPlaybookExecutionsLocal(activeEmpresaId)
  );
  const playbookTemplatesRef = useRef<PlaybookTemplate[]>(playbookTemplates);
  playbookTemplatesRef.current = playbookTemplates;
  const playbookExecutionsRef = useRef<PlaybookExecutionRecord[]>(playbookExecutions);
  playbookExecutionsRef.current = playbookExecutions;
  const coreTasksRef = useRef<CoreTask[]>(coreTasks);
  coreTasksRef.current = coreTasks;

  // Daily Digest
  const [dailyDigestOpen, setDailyDigestOpen] = useState(false);
  const [dailyDigestEnabledState, setDailyDigestEnabledState] = useState(true);
  const [teamMentionsRevision, setTeamMentionsRevision] = useState(0);
  const dailyDigestCheckedKeysRef = useRef<Set<string>>(new Set());

  // Radar & Price Bank States
  const [urgentFilter, setUrgentFilter] = useState(false);
  const [radarMinVal, setRadarMinVal] = useState("");
  const [radarMaxVal, setRadarMaxVal] = useState("");
  const [radarUf, setRadarUf] = useState("TODOS");
  const [radarMunicipio, setRadarMunicipio] = useState<{
    nome: string;
    ibge: string;
  } | null>(null);
  const [radarPortalFilter, setRadarPortalFilter] = useState("TODOS");
  const [radarModalidade, setRadarModalidade] = useState("8");
  const [radarNiche, setRadarNiche] = useState("TODOS");
  const [radarKeyword, setRadarKeyword] = useState("");
  const [radarOrgao, setRadarOrgao] = useState("");
  const [radarUasg, setRadarUasg] = useState("");
  const [uasgInfo, setUasgInfo] = useState<UasgInfo | null>(null);
  const [uasgLoading, setUasgLoading] = useState(false);
  const [uasgLookupError, setUasgLookupError] = useState("");
  const [uasgScanSummary, setUasgScanSummary] = useState<{
    pagesScanned: number;
    daysWindow: number;
    totalMatches: number;
    hasMorePages?: boolean;
  } | null>(null);
  const [radarCnaeFilter, setRadarCnaeFilter] = useState("");
  const [radarPubStart, setRadarPubStart] = useState("");
  const [radarPubEnd, setRadarPubEnd] = useState("");
  const [radarDeadlineFilter, setRadarDeadlineFilter] = useState("TODAS");
  const [radarApiSource, setRadarApiSource] = useState("API Oficial PNCP (pncp.gov.br)");
  const [lastConsultedAt, setLastConsultedAt] = useState("");
  const [priceBankState, setPriceBankState] = useState<PriceBankState>(() =>
    loadPriceBankStateLocal(activeEmpresaId)
  );
  const priceBankStateRef = useRef<PriceBankState>(priceBankState);
  priceBankStateRef.current = priceBankState;
  const normalizedPriceBankLoadedRef = useRef(false);
  const [priceBankCloudStatus, setPriceBankCloudStatus] = useState<PriceBankCloudStatus>("offline");
  const [priceBankLookupModal, setPriceBankLookupModal] = useState<{
    open: boolean;
    initialQuery?: string;
  }>({ open: false, initialQuery: "" });

  const [radarFavorites, setRadarFavorites] = useState<RadarOpportunity[]>(() => {
    const parsed = readTenantLocalJson<RadarOpportunity[]>(
      "nexlic_radar_favorites_v1",
      [],
      activeEmpresaId
    );
    return Array.isArray(parsed) ? parsed : [];
  });
  const [radarWatchlists, setRadarWatchlists] = useState<RadarWatchlist[]>(() => {
    const parsed = readTenantLocalJson<RadarWatchlist[]>(
      "nexlic_radar_watchlists_v1",
      [],
      activeEmpresaId
    );
    return Array.isArray(parsed) ? parsed : [];
  });
  const [radarExpandSynonyms, setRadarExpandSynonyms] = useState<boolean>(() => {
    const parsed = readTenantLocalJson<boolean>(
      "nexlic_radar_expand_synonyms_v1",
      true,
      activeEmpresaId
    );
    return typeof parsed === "boolean" ? parsed : true;
  });
  const [radarAlertSound, setRadarAlertSound] = useState<boolean>(() => {
    const parsed = readTenantLocalJson<{ sound?: boolean }>(
      "nexlic_radar_alert_prefs_v1",
      {},
      activeEmpresaId
    );
    return Boolean(parsed?.sound);
  });
  const [radarAlertHighMatchOnly, setRadarAlertHighMatchOnly] = useState<boolean>(() => {
    const parsed = readTenantLocalJson<{ highMatchOnly?: boolean }>(
      "nexlic_radar_alert_prefs_v1",
      {},
      activeEmpresaId
    );
    return Boolean(parsed?.highMatchOnly);
  });
  const [radarOpportunities, setRadarOpportunities] = useState<RadarOpportunity[]>(
    INITIAL_RADAR_OPPORTUNITIES
  );
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarStatusBanner, setRadarStatusBanner] = useState<{
    mode: "ready" | "live" | "fallback";
    text: string;
  }>({
    mode: "ready",
    text: "Pronto para consulta ao vivo na API Oficial PNCP (Lei 14.133/2021)",
  });
  const [radarKeywords, setRadarKeywords] = useState<RadarKeyword[]>(() => {
    const parsed = readTenantLocalJson<RadarKeyword[]>(
      "nexlic_radar_keywords",
      [],
      activeEmpresaId
    );
    return Array.isArray(parsed) ? parsed : [];
  });
  const [autoRefreshMinutes, setAutoRefreshMinutes] = useState<number>(0);
  const [nextScanSecondsLeft, setNextScanSecondsLeft] = useState<number>(0);
  const [lastScanTimeLabel, setLastScanTimeLabel] = useState<string>("");
  const seenRadarIdsRef = useRef<Set<string>>(
    (() => {
      const parsed = readTenantLocalJson<string[]>(
        "nexlic_radar_seen_ids",
        [],
        activeEmpresaId
      );
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set<string>();
    })()
  );
  const [newOpportunityIds, setNewOpportunityIds] = useState<string[]>([]);
  const [onlyNewMatches, setOnlyNewMatches] = useState<boolean>(false);
  const [selectedRadarOpportunity, setSelectedRadarOpportunity] =
    useState<RadarOpportunity | null>(null);
  const [radarPage, setRadarPage] = useState(1);
  const [radarTotalPages, setRadarTotalPages] = useState(1);
  const [radarTotalRecords, setRadarTotalRecords] = useState(0);
  const radarPageSize = 50;
  const [batchLoadingProgress, setBatchLoadingProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  // Drill-down triggers from Dashboard
  const [financeFilterTrigger, setFinanceFilterTrigger] = useState<{
    key: number;
    subTab?: "fluxo-caixa" | "banco-conciliacao" | "dre-taxas";
    lancamentoFilter?:
      | "TODOS"
      | "PAGAR"
      | "RECEBER"
      | "PENDENTE_CONCILIACAO"
      | "CONCILIADOS";
    payableFilter?: "TODOS" | "Pago" | "Atrasado" | "Vence Hoje" | "A Vencer";
    receivableFilter?: "TODOS" | "Recebido" | "Em Atraso" | "Aguardando Órgão";
    search?: string;
  } | null>(null);
  const [inventoryFilterTrigger, setInventoryFilterTrigger] = useState<{
    key: number;
    lowStockOnly?: boolean;
    categoryFilter?: string;
    searchTerm?: string;
  } | null>(null);
  const [docsFilterTrigger, setDocsFilterTrigger] = useState<{
    key: number;
    category?: "Todas" | ComplianceDocCategory;
  } | null>(null);
  const [atasFilterTrigger, setAtasFilterTrigger] = useState<{
    key: number;
    subView?: "arp" | "radar-atas";
  } | null>(null);

  // Timers & Cache Refs
  const companySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const globalParamsSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const portalFeeTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const missingTablesToastShownRef = useRef(false);
  const radarAbortRef = useRef<AbortController | null>(null);
  const radarCacheRef = useRef<
    Map<
      string,
      {
        opportunities: RadarOpportunity[];
        totalPages: number;
        totalRecords: number;
        mode: "live" | "fallback";
        text: string;
      }
    >
  >(new Map());

  // Wire AuthContext audit appender to workspace auditLogs state
  useEffect(() => {
    registerAuditAppender((entry) => {
      setAuditLogs((prev) => [entry, ...prev].slice(0, 300));
    });
  }, [registerAuditAppender]);

  const logAudit = useCallback(
    (processName: string, actionDesc: string, meta?: AuditMetaInput) => {
      emitAuthAudit(processName, actionDesc, meta);
    },
    [emitAuthAudit]
  );

  // RBAC route guard based on activeRole from perfis_usuarios
  useEffect(() => {
    if (
      activeRole === "tecnico" &&
      [
        "painel-financeiro",
        "faturamento-nfe",
        "compras-nfs",
        "perfil-usuarios",
        "auditoria",
      ].includes(activeTab)
    ) {
      logAudit(
        "Segurança RBAC",
        `Tentativa bloqueada de acesso ao módulo "${activeTab}" pelo perfil Técnico.`,
        {
          modulo: "Autenticação",
          operacao: "SYSTEM",
          registro_id: activeTab,
          resultado: "bloqueado",
        }
      );
      setActiveTab("dashboard");
    } else if (activeRole === "financeiro" && activeTab === "auditoria") {
      logAudit(
        "Segurança RBAC",
        "Tentativa bloqueada de acesso à Auditoria pelo perfil Financeiro.",
        {
          modulo: "Autenticação",
          operacao: "SYSTEM",
          registro_id: "auditoria",
          resultado: "bloqueado",
        }
      );
      setActiveTab("dashboard");
    } else if (activeRole !== "admin" && activeTab === "verificacao-sistema") {
      logAudit(
        "Segurança RBAC",
        `Tentativa bloqueada de acesso à Verificação do Sistema pelo perfil ${activeRole}.`,
        {
          modulo: "Autenticação",
          operacao: "SYSTEM",
          registro_id: "verificacao-sistema",
          resultado: "bloqueado",
        }
      );
      setActiveTab("dashboard");
    }
  }, [activeRole, activeTab, logAudit]);

  // Refresh profiles whenever Governance tab is opened
  useEffect(() => {
    if (activeTab === "perfil-usuarios" && supabaseUser) {
      void refreshSupabaseProfiles();
    }
  }, [activeTab, supabaseUser, refreshSupabaseProfiles]);

  // Isolamento estrito Multiempresa (M15): re-hidrata caches locais da empresa ativa na troca de tenant
  const lastTenantIdRef = useRef<string>(activeEmpresaId);
  useEffect(() => {
    if (lastTenantIdRef.current === activeEmpresaId) return;
    lastTenantIdRef.current = activeEmpresaId;

    setTenders([]);
    setInventory([]);
    setFinancialRecords([]);
    setFinanceiroLancamentos([]);
    setOfferAnalyses(readTenantLocalJson("nexlic_offer_analyses", [], activeEmpresaId));
    setBankAccounts(readTenantLocalJson("nexlic_bank_accounts_pj", [], activeEmpresaId));
    setBankWebhookConfig(
      readTenantLocalJson(
        "nexlic_bank_webhook_pj",
        {
          banco: "Banco do Brasil / Sicoob",
          ambiente: "sandbox",
          clientId: "",
          webhookUrl: "",
          eventos: {
            pixRecebido: true,
            boletoLiquidado: true,
            extratoAutomatico: false,
          },
          ativo: false,
          toleranciaValor: 0.05,
        },
        activeEmpresaId
      )
    );
    setWarranties(readTenantLocalJson("nexlic_garantias_vendas", [], activeEmpresaId));
    setArpContracts([]);
    setSuppliers([]);
    setIssuedNfes([]);
    setAuditLogs([]);
    setComplianceDocs(ensureMandatoryComplianceDocs(INITIAL_COMPLIANCE_DOCS));
    setLastBackupAt(readTenantLocalRaw("nexlic_last_backup_at", activeEmpresaId));

    const nextParams = readTenantLocalJson<Record<string, unknown> | null>(
      "nexlic_global_params",
      null,
      activeEmpresaId
    );
    setGlobalParams(
      nextParams
        ? {
            defaultImposto: Number(nextParams.defaultImposto) || 6.0,
            defaultMargem: Number(nextParams.defaultMargem) || 18.0,
            regimeTributario: nextParams.regimeTributario
              ? String(nextParams.regimeTributario)
              : undefined,
            custoFixoPerc:
              nextParams.custoFixoPerc !== undefined
                ? Number(nextParams.custoFixoPerc) || 0
                : undefined,
            nfeCancelamentoPrazoHoras: Number(nextParams.nfeCancelamentoPrazoHoras) || 24,
            alertaMargemMinimaPerc:
              nextParams.alertaMargemMinimaPerc !== undefined
                ? Number(nextParams.alertaMargemMinimaPerc) || 0
                : undefined,
            decisionWeights: nextParams.decisionWeights as DecisionWeights | undefined,
            taxConfig: nextParams.taxConfig as CompanyTaxConfig | undefined,
            radarAdherenceAlertThreshold:
              nextParams.radarAdherenceAlertThreshold !== undefined
                ? Number(nextParams.radarAdherenceAlertThreshold) || 70
                : undefined,
          }
        : { defaultImposto: 6.0, defaultMargem: 18.0, nfeCancelamentoPrazoHoras: 24 }
    );

    const nextPb = loadPriceBankStateLocal(activeEmpresaId);
    setPriceBankState(nextPb);
    priceBankStateRef.current = nextPb;

    setRadarFavorites(readTenantLocalJson("nexlic_radar_favorites_v1", [], activeEmpresaId));
    setRadarWatchlists(readTenantLocalJson("nexlic_radar_watchlists_v1", [], activeEmpresaId));
    setRadarKeywords(readTenantLocalJson("nexlic_radar_keywords", [], activeEmpresaId));
    const seenArr = readTenantLocalJson<string[]>("nexlic_radar_seen_ids", [], activeEmpresaId);
    seenRadarIdsRef.current = new Set(Array.isArray(seenArr) ? seenArr.map(String) : []);
    const alertPrefs = readTenantLocalJson<{ sound?: boolean; highMatchOnly?: boolean }>(
      "nexlic_radar_alert_prefs_v1",
      {},
      activeEmpresaId
    );
    setRadarAlertSound(Boolean(alertPrefs?.sound));
    setRadarAlertHighMatchOnly(Boolean(alertPrefs?.highMatchOnly));

    setCoreEvents(loadLocalJson<CoreEvent[]>(CORE_STORAGE_KEYS.events, [], activeEmpresaId));
    setCoreTasks(loadLocalJson<CoreTask[]>(CORE_STORAGE_KEYS.tasks, [], activeEmpresaId));
    setCoreNotifications(
      loadLocalJson<CoreNotification[]>(CORE_STORAGE_KEYS.notifications, [], activeEmpresaId)
    );
    setCoreApprovals(
      loadLocalJson<CoreApproval[]>(CORE_STORAGE_KEYS.approvals, [], activeEmpresaId)
    );
    setCoreJobs(loadLocalJson<CoreJob[]>(CORE_STORAGE_KEYS.jobs, [], activeEmpresaId));
    setRobotMonitors(
      loadLocalJson<RobotMonitoredTender[]>(CORE_STORAGE_KEYS.monitors, [], activeEmpresaId)
    );
    setAutomationRules(
      loadLocalJson<AutomationRule[]>(
        CORE_STORAGE_KEYS.rules,
        DEFAULT_AUTOMATION_RULES,
        activeEmpresaId
      )
    );
    setAutomationExecutions(
      loadLocalJson<AutomationWorkflowExecution[]>(
        CORE_STORAGE_KEYS.executions,
        [],
        activeEmpresaId
      )
    );
    setNotificationPrefs(
      loadLocalJson<NotificationChannelPrefs>(
        CORE_STORAGE_KEYS.notifPrefs,
        DEFAULT_NOTIFICATION_PREFS,
        activeEmpresaId
      )
    );
    setPlaybookTemplates(loadPlaybookTemplatesLocal(activeEmpresaId));
    setPlaybookExecutions(loadPlaybookExecutionsLocal(activeEmpresaId));
  }, [
    activeEmpresaId,
    setBankAccounts,
    setBankWebhookConfig,
    setBiddingTenderId,
    setFinancialRecords,
    setFinanceiroLancamentos,
    setInventory,
    setIssuedNfes,
    setOfferAnalyses,
    setSelectedTenderId,
    setSuppliers,
    setTenders,
    setWarranties,
  ]);

  // Supabase Official Hydration + Realtime postgres_changes (Scoped by supabaseUser + activeEmpresaId)
  useEffect(() => {
    if (!supabaseUser) {
      setSupabaseRealtimeConnected(false);
      setPriceBankCloudStatus("offline");
      normalizedPriceBankLoadedRef.current = false;
      return;
    }
    const client = getSupabaseClient();
    if (!client) return;

    let active = true;
    normalizedPriceBankLoadedRef.current = false;

    void refreshEmpresas();
    void refreshSupabaseProfiles();

    void fetchAllSupabaseWorkspaceData(client)
      .then((cloud) => {
        if (!active) return;
        setTenders(cloud.tenders);
        setSelectedTenderId((prev) =>
          cloud.tenders.some((t) => t.id === prev) ? prev : cloud.tenders[0]?.id || ""
        );
        setBiddingTenderId((prev) =>
          cloud.tenders.some((t) => t.id === prev) ? prev : cloud.tenders[0]?.id || ""
        );
        setInventory(cloud.inventory);
        setFinancialRecords(cloud.financialRecords);
        setAuditLogs(cloud.auditLogs);
        if (cloud.missingTables.length > 0 && !missingTablesToastShownRef.current) {
          missingTablesToastShownRef.current = true;
          showToast(
            `Tabelas ausentes no Supabase (${cloud.missingTables.join(
              ", "
            )}). Operando com fallback local seguro.`,
            "info"
          );
        }
      })
      .catch((err) => {
        if (active) {
          showToast(
            err instanceof Error ? err.message : "Erro ao carregar dados do Supabase.",
            "error"
          );
        }
      });

    void fetchFinanceiroLancamentosFromSupabase(client)
      .then((rows) => {
        if (!active) return;
        setFinanceiroLancamentos(rows);
      })
      .catch(() => {});

    void fetchOfferAnalysesFromSupabase(client)
      .then((rows) => {
        if (!active || rows.length === 0) return;
        setOfferAnalyses(rows);
        writeTenantLocalJson("nexlic_offer_analyses", rows, activeEmpresaId);
      })
      .catch(() => {});

    void fetchCertidoesFromSupabase(client)
      .then((rows) => {
        if (!active || rows === null) return;
        setComplianceDocs((prev) => {
          const byId = new Map<string, ComplianceDoc>(prev.map((d) => [d.id, d]));
          for (const r of rows) {
            byId.set(r.id, r);
          }
          return ensureMandatoryComplianceDocs(Array.from(byId.values()));
        });
      })
      .catch(() => {});

    void fetchSuppliersFromSupabase(client)
      .then((rows) => {
        if (!active || !rows || rows.length === 0) return;
        setSuppliers(rows);
      })
      .catch(() => {});

    void fetchPortalFeesFromSupabase(client)
      .then((rows) => {
        if (!active || !rows || rows.length === 0) return;
        setPortalFees(rows);
      })
      .catch(() => {});

    void fetchArpContractsFromSupabase(client)
      .then((rows) => {
        if (!active || !rows) return;
        if (rows.length > 0) setArpContracts(rows);
      })
      .catch(() => {});

    void fetchIssuedNfesFromSupabase(client)
      .then((rows) => {
        if (!active || !rows) return;
        setIssuedNfes(rows);
      })
      .catch(() => {});

    void fetchBankConfigsFromSupabase(client)
      .then(({ accounts, webhook }) => {
        if (!active) return;
        if (accounts && accounts.length > 0) {
          setBankAccounts(accounts);
          writeTenantLocalJson("nexlic_bank_accounts_pj", accounts, activeEmpresaId);
        }
        if (webhook) {
          setBankWebhookConfig(webhook);
          writeTenantLocalJson("nexlic_bank_webhook_pj", webhook, activeEmpresaId);
        }
      })
      .catch(() => {});

    void fetchCompanyAndRadarConfigsFromSupabase(client)
      .then(({ company: cloudCompany, globalParams: cloudParams, radarKeywords: cloudKws }) => {
        if (!active) return;
        if (cloudCompany) setCompany(cloudCompany);
        if (cloudParams) {
          setGlobalParams((prev) => ({ ...prev, ...cloudParams }));
          setBatchMarginInput(cloudParams.defaultMargem);
          setBatchTaxInput(cloudParams.defaultImposto);
        }
        if (cloudKws) {
          setRadarKeywords(cloudKws);
          writeTenantLocalJson("nexlic_radar_keywords", cloudKws, activeEmpresaId);
        }
      })
      .catch(() => {});

    void fetchEmpresaConfigRecordFromSupabase(client)
      .then((cfg) => {
        if (!active || !cfg) return;
        if (cfg.company) setCompany(cfg.company);
        if (cfg.globalParams) {
          setGlobalParams((prev) => ({ ...prev, ...cfg.globalParams }));
          setBatchMarginInput(cfg.globalParams.defaultMargem);
          setBatchTaxInput(cfg.globalParams.defaultImposto);
        }
        if (cfg.monthlyBillingGoal !== undefined) setMonthlyBillingGoal(cfg.monthlyBillingGoal);
        if (cfg.monthlyProfitGoal !== undefined) setMonthlyProfitGoal(cfg.monthlyProfitGoal);
        if (cfg.radarKeywords) setRadarKeywords(cfg.radarKeywords);
        if (cfg.radarWatchlists) setRadarWatchlists(cfg.radarWatchlists);
        if (cfg.radarFavorites) setRadarFavorites(cfg.radarFavorites);
        if (cfg.priceBankState && !normalizedPriceBankLoadedRef.current) {
          setPriceBankState(cfg.priceBankState);
          priceBankStateRef.current = cfg.priceBankState;
          persistPriceBankStateLocal(cfg.priceBankState, activeEmpresaId);
        }
        if (cfg.decisionWeights) {
          setGlobalParams((prev) => ({ ...prev, decisionWeights: cfg.decisionWeights }));
        }
        if (cfg.bankWebhookConfig) setBankWebhookConfig(cfg.bankWebhookConfig);
        if (cfg.certificateMeta !== undefined) setCertificate(cfg.certificateMeta);
      })
      .catch(() => {});

    void fetchWarrantiesFromSupabase(client)
      .then((rows) => {
        if (!active || rows === null) return;
        setWarranties(rows);
        writeTenantLocalJson("nexlic_garantias_vendas", rows, activeEmpresaId);
      })
      .catch(() => {});

    void fetchRadarWatchlistsFromSupabase(client)
      .then((cloudWatchlists) => {
        if (!active || !cloudWatchlists) return;
        setRadarWatchlists(cloudWatchlists);
        writeTenantLocalJson("nexlic_radar_watchlists_v1", cloudWatchlists, activeEmpresaId);
      })
      .catch(() => {});

    void fetchPriceBankFromSupabaseNormalized(activeRole, activeEmpresaId, client)
      .then((normalizedBank) => {
        if (!active) return;
        if (normalizedBank) {
          normalizedPriceBankLoadedRef.current = true;
          setPriceBankState(normalizedBank);
          priceBankStateRef.current = normalizedBank;
          persistPriceBankStateLocal(normalizedBank, activeEmpresaId);
          setPriceBankCloudStatus("synced");
          return;
        }
        setPriceBankCloudStatus("fallback");
        void fetchPriceBankStateFromSupabase(client)
          .then((cloudBank) => {
            if (!active || !cloudBank || normalizedPriceBankLoadedRef.current) return;
            setPriceBankState(cloudBank);
            priceBankStateRef.current = cloudBank;
            persistPriceBankStateLocal(cloudBank, activeEmpresaId);
          })
          .catch(() => {});
      })
      .catch(() => {
        if (active) setPriceBankCloudStatus("error");
      });

    void fetchDecisionWeightsFromSupabase(client)
      .then((cloudWeights) => {
        if (!active || !cloudWeights) return;
        setGlobalParams((prev) => {
          const next = { ...prev, decisionWeights: cloudWeights };
          writeTenantLocalJson("nexlic_global_params", next, activeEmpresaId);
          return next;
        });
      })
      .catch(() => {});

    const unsubscribeRealtime = subscribeSupabaseRealtime(client, {
      onTenderChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setTenders((prev) => prev.filter((t) => t.id !== deletedId));
          return;
        }
        if (row) {
          setTenders((prev) => {
            const exists = prev.some((t) => t.id === row.id);
            return exists ? prev.map((t) => (t.id === row.id ? row : t)) : [row, ...prev];
          });
        }
      },
      onInventoryChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setInventory((prev) => prev.filter((it) => it.id !== deletedId));
          return;
        }
        if (row) {
          setInventory((prev) => {
            const exists = prev.some((it) => it.id === row.id);
            return exists ? prev.map((it) => (it.id === row.id ? row : it)) : [row, ...prev];
          });
        }
      },
      onFinancialChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setFinancialRecords((prev) => prev.filter((r) => r.id !== deletedId));
          return;
        }
        if (row) {
          setFinancialRecords((prev) => {
            const exists = prev.some((r) => r.id === row.id);
            return exists ? prev.map((r) => (r.id === row.id ? row : r)) : [row, ...prev];
          });
        }
      },
      onFinanceiroLancamentoChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          const cached = financeiroLancamentosMapRef.current.get(deletedId);
          setFinanceiroLancamentos((prev) => prev.filter((l) => l.id !== deletedId));
          if (
            activeRoleRef.current === "admin" &&
            !locallyDeletedLancamentoIdsRef.current.has(deletedId) &&
            cached?.exclusao_solicitada
          ) {
            const sig = `${deletedId}-deleted-2`;
            if (!shownDeletionAlertSignaturesRef.current.has(sig)) {
              shownDeletionAlertSignaturesRef.current.add(sig);
              setPartnerDeletionAlert({
                id: sig,
                variant: "completed",
                title: "Exclusão financeira concluída (2/2)",
                message: `"${cached.descricao}" (${formatCurrency(
                  cached.valor
                )}) foi removido após aprovação de ambos os sócios.`,
              });
              playSoftAlertBeep();
            }
          }
          return;
        }
        if (row) {
          setFinanceiroLancamentos((prev) => {
            const exists = prev.some((l) => l.id === row.id);
            return exists ? prev.map((l) => (l.id === row.id ? row : l)) : [row, ...prev];
          });
          evaluatePartnerDeletionAlertForRow(row);
        }
      },
      onBankAccountsSync: (accounts) => {
        if (accounts.length > 0) setBankAccounts(accounts);
      },
      onBankWebhookSync: (webhook) => {
        setBankWebhookConfig(webhook);
      },
      onCompanyProfileSync: (nextCompany, nextParams) => {
        setCompany(nextCompany);
        if (nextParams) {
          setGlobalParams(nextParams);
          setBatchMarginInput(nextParams.defaultMargem);
          setBatchTaxInput(nextParams.defaultImposto);
        }
      },
      onRadarKeywordsSync: (kws) => {
        setRadarKeywords(kws);
        writeTenantLocalJson("nexlic_radar_keywords", kws, activeEmpresaId);
      },
      onRadarWatchlistsSync: (wls) => {
        setRadarWatchlists(wls);
        writeTenantLocalJson("nexlic_radar_watchlists_v1", wls, activeEmpresaId);
      },
      onRadarFavoritesSync: (favs) => {
        setRadarFavorites(favs);
        writeTenantLocalJson("nexlic_radar_favorites_v1", favs, activeEmpresaId);
      },
      onGoalsSync: (billingGoal, profitGoal) => {
        if (billingGoal !== undefined) setMonthlyBillingGoal(billingGoal);
        if (profitGoal !== undefined) setMonthlyProfitGoal(profitGoal);
      },
      onCertificateMetaSync: (meta) => {
        setCertificate(meta);
      },
      onPriceBankSync: (nextBank) => {
        setPriceBankState(nextBank);
        persistPriceBankStateLocal(nextBank, activeEmpresaId);
      },
      onDecisionWeightsSync: (nextWeights) => {
        setGlobalParams((prev) => {
          const next = { ...prev, decisionWeights: nextWeights };
          writeTenantLocalJson("nexlic_global_params", next, activeEmpresaId);
          return next;
        });
      },
      onSupplierChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setSuppliers((prev) => prev.filter((s) => s.id !== deletedId));
          return;
        }
        if (row) {
          setSuppliers((prev) => {
            const exists = prev.some((s) => s.id === row.id);
            return exists ? prev.map((s) => (s.id === row.id ? row : s)) : [row, ...prev];
          });
        }
      },
      onPortalFeeChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setPortalFees((prev) => prev.filter((p) => p.id !== deletedId));
          return;
        }
        if (row) {
          setPortalFees((prev) => {
            const exists = prev.some((p) => p.id === row.id);
            return exists ? prev.map((p) => (p.id === row.id ? row : p)) : [row, ...prev];
          });
        }
      },
      onArpContractChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setArpContracts((prev) => prev.filter((a) => a.id !== deletedId));
          return;
        }
        if (row) {
          setArpContracts((prev) => {
            const exists = prev.some((a) => a.id === row.id);
            return exists ? prev.map((a) => (a.id === row.id ? row : a)) : [row, ...prev];
          });
        }
      },
      onIssuedNfeChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setIssuedNfes((prev) => prev.filter((n) => n.id !== deletedId));
          return;
        }
        if (row) {
          setIssuedNfes((prev) => {
            const exists = prev.some((n) => n.id === row.id);
            return exists ? prev.map((n) => (n.id === row.id ? row : n)) : [row, ...prev];
          });
        }
      },
      onWarrantyChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setWarranties((prev) => {
            const next = prev.filter((w) => w.id !== deletedId);
            writeTenantLocalJson("nexlic_garantias_vendas", next, activeEmpresaId);
            return next;
          });
          return;
        }
        if (row) {
          setWarranties((prev) => {
            const exists = prev.some((w) => w.id === row.id);
            const next = exists ? prev.map((w) => (w.id === row.id ? row : w)) : [row, ...prev];
            writeTenantLocalJson("nexlic_garantias_vendas", next, activeEmpresaId);
            return next;
          });
        }
      },
      onCertidaoChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setComplianceDocs((prev) =>
            ensureMandatoryComplianceDocs(prev.filter((d) => d.id !== deletedId))
          );
          return;
        }
        if (row) {
          setComplianceDocs((prev) => {
            const exists = prev.some((d) => d.id === row.id);
            const next = exists ? prev.map((d) => (d.id === row.id ? row : d)) : [row, ...prev];
            return ensureMandatoryComplianceDocs(next);
          });
        }
      },
      onOfferAnalysisChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          const cleanId = deletedId.replace(/^offer-analysis-/, "");
          setOfferAnalyses((prev) => {
            const next = prev.filter((a) => a.id !== cleanId && a.id !== deletedId);
            writeTenantLocalJson("nexlic_offer_analyses", next, activeEmpresaId);
            return next;
          });
          return;
        }
        if (row) {
          setOfferAnalyses((prev) => {
            const exists = prev.some((a) => a.id === row.id);
            const next = exists ? prev.map((a) => (a.id === row.id ? row : a)) : [row, ...prev];
            writeTenantLocalJson("nexlic_offer_analyses", next, activeEmpresaId);
            return next;
          });
        }
      },
      onAuditChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setAuditLogs((prev) => prev.filter((l) => l.id !== deletedId));
          return;
        }
        if (row) {
          setAuditLogs((prev) => {
            const filtered = prev.filter((l) => l.id !== row.id);
            return [row, ...filtered]
              .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
              .slice(0, 300);
          });
        }
      },
      onProfileChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setSupabaseProfiles((prev) => prev.filter((p) => p.id !== deletedId));
          return;
        }
        if (row) {
          setSupabaseProfiles((prev) => {
            const exists = prev.some((p) => p.id === row.id);
            const next = exists
              ? prev.map((p) => (p.id === row.id ? row : p))
              : [...prev, row];
            return [...next].sort((a, b) => a.nome.localeCompare(b.nome));
          });
          if (row.id === supabaseUser.id && row.ativo !== true) {
            forceReturnToLogin(BLOCKED_INACTIVE_USER_MESSAGE);
          }
        }
      },
      onStatusChange: (connected) => {
        if (active) setSupabaseRealtimeConnected(connected);
      },
    });

    return () => {
      active = false;
      unsubscribeRealtime();
    };
  }, [
    supabaseUser,
    activeEmpresaId,
    showToast,
    refreshEmpresas,
    refreshSupabaseProfiles,
    forceReturnToLogin,
    setTenders,
    setSelectedTenderId,
    setBiddingTenderId,
    setInventory,
    setFinancialRecords,
    setFinanceiroLancamentos,
    setOfferAnalyses,
    setSuppliers,
    setIssuedNfes,
    setBankAccounts,
    setBankWebhookConfig,
    setBatchMarginInput,
    setBatchTaxInput,
    setMonthlyBillingGoal,
    setMonthlyProfitGoal,
    setCertificate,
    setWarranties,
    financeiroLancamentosMapRef,
    shownDeletionAlertSignaturesRef,
    locallyDeletedLancamentoIdsRef,
    activeRoleRef,
    setPartnerDeletionAlert,
    evaluatePartnerDeletionAlertForRow,
    setSupabaseProfiles,
    setSupabaseRealtimeConnected,
  ]);

  // Derived Governance & Search Values
  const activePortalFee = useMemo(
    () => getPortalFeeConfig(selectedTender?.portal, portalFees),
    [selectedTender?.portal, portalFees]
  );

  const expiringArpCount = useMemo(() => {
    const todayIso = todayLocalISO();
    return arpContracts.filter((c) => {
      if (c.status !== "Vigente" && c.status !== "Renovada") return false;
      const daysLeft = diffLocalDays(c.dataVigenciaFim || "", todayIso);
      return daysLeft !== null && daysLeft <= 30;
    }).length;
  }, [arpContracts]);

  const globalSearchItems = useMemo<GlobalSearchItem[]>(() => {
    const items: GlobalSearchItem[] = [];
    for (const t of tenders) {
      items.push({
        id: t.id,
        title: `${t.numeroPregao} — ${t.orgao}`,
        subtitle: t.objeto || t.status,
        category: "Licitação",
        tab: t.status === "Aprovado para Disputa" ? "sala-lances" : "analisador",
        tenderId: t.id,
      });
    }
    for (const s of suppliers) {
      items.push({
        id: s.id,
        title: s.nomeFantasia || s.razaoSocial,
        subtitle: `${s.cnpj || "Sem CNPJ"} • ${s.categoria}`,
        category: "Fornecedor",
        tab: "fornecedores",
      });
    }
    for (const it of inventory) {
      items.push({
        id: it.id,
        title: `${it.sku} — ${it.nome}`,
        subtitle: `${it.quantidadeAtual} ${it.unidade} • ${it.categoria}`,
        category: "Estoque",
        tab: "estoque",
      });
    }
    for (const doc of complianceDocs) {
      items.push({
        id: doc.id,
        title: doc.nome,
        subtitle: `${doc.orgaoEmissor} • Validade: ${doc.validade || "Indeterminada"}`,
        category: "Documento",
        tab: "documentos",
      });
    }
    for (const arp of arpContracts) {
      items.push({
        id: arp.id,
        title: `${arp.numeroAta} — ${arp.orgao}`,
        subtitle: `${arp.objeto} • ${arp.status}`,
        category: "Ata / Contrato",
        tab: "atas",
      });
    }
    if (activeRole === "admin" || activeRole === "financeiro") {
      for (const rec of financialRecords) {
        items.push({
          id: rec.id,
          title: `NF ${rec.numeroNfVenda || rec.numeroNfCompra || "-"} — ${rec.orgao}`,
          subtitle: `${rec.numeroPregao} • ${formatCurrency(rec.valorVenda || rec.valorCompra)}`,
          category: "Nota Fiscal",
          tab: "painel-financeiro",
        });
      }
      for (const lanc of financeiroLancamentos) {
        items.push({
          id: lanc.id,
          title: lanc.descricao,
          subtitle: `${lanc.contraparte} • ${formatCurrency(lanc.valor)} (${lanc.status})`,
          category: lanc.tipo === "pagar" ? "A Pagar" : "A Receber",
          tab: "painel-financeiro",
        });
      }
    }
    return items;
  }, [
    tenders,
    suppliers,
    inventory,
    complianceDocs,
    arpContracts,
    financialRecords,
    financeiroLancamentos,
    activeRole,
  ]);

  const handleDashboardDrillDown = useCallback(
    (target: ExecutiveDrillDownTarget) => {
      if (
        activeRole === "tecnico" &&
        (target.tab === "painel-financeiro" ||
          target.tab === "faturamento-nfe" ||
          target.tab === "compras-nfs" ||
          target.tab === "auditoria" ||
          target.tab === "perfil-usuarios")
      ) {
        return;
      }
      if (target.tenderId) {
        setSelectedTenderId(target.tenderId);
        setBiddingTenderId(target.tenderId);
      }
      if (target.subTab) {
        setAnalysisSubTab(target.subTab);
      }
      const key = Date.now();
      if (target.tab === "painel-financeiro") {
        setFinanceFilterTrigger({
          key,
          subTab: target.financeSubTab || "fluxo-caixa",
          lancamentoFilter: target.lancamentoFilter || "TODOS",
          payableFilter: target.payableFilter || "TODOS",
          receivableFilter: target.receivableFilter || "TODOS",
          search: target.search ?? "",
        });
      } else if (target.tab === "estoque") {
        setInventoryFilterTrigger({
          key,
          lowStockOnly: Boolean(target.inventoryLowStockOnly),
          searchTerm: target.search ?? "",
        });
      } else if (target.tab === "documentos" && target.docsCategory) {
        setDocsFilterTrigger({ key, category: target.docsCategory });
      } else if (target.tab === "atas" && target.atasSubView) {
        setAtasFilterTrigger({ key, subView: target.atasSubView });
      }
      setActiveTab(target.tab);
    },
    [activeRole, setAnalysisSubTab, setBiddingTenderId, setSelectedTenderId]
  );

  // =========================================================================
  // CORE ERP CENTRAL (eventos, tarefas, notificacoes, aprovacoes, jobs, robo, automacoes)
  // =========================================================================

  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.events, coreEvents.slice(0, 300), activeEmpresaId);
  }, [activeEmpresaId, coreEvents]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.tasks, coreTasks.slice(0, 300), activeEmpresaId);
  }, [activeEmpresaId, coreTasks]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.notifications, coreNotifications.slice(0, 300), activeEmpresaId);
  }, [activeEmpresaId, coreNotifications]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.approvals, coreApprovals.slice(0, 200), activeEmpresaId);
  }, [activeEmpresaId, coreApprovals]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.jobs, coreJobs.slice(0, 150), activeEmpresaId);
  }, [activeEmpresaId, coreJobs]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.monitors, robotMonitors.slice(0, 200), activeEmpresaId);
  }, [activeEmpresaId, robotMonitors]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.rules, automationRules, activeEmpresaId);
  }, [activeEmpresaId, automationRules]);
  useEffect(() => {
    saveLocalJson(
      CORE_STORAGE_KEYS.executions,
      automationExecutions.slice(0, 100),
      activeEmpresaId
    );
  }, [activeEmpresaId, automationExecutions]);
  useEffect(() => {
    saveLocalJson(CORE_STORAGE_KEYS.notifPrefs, notificationPrefs, activeEmpresaId);
  }, [activeEmpresaId, notificationPrefs]);

  useEffect(() => {
    if (tenders.length === 0) return;
    const mentions = readTenantLocalJson<TeamMentionNotification[]>(
      "nexlic_team_mentions_v1",
      [],
      activeEmpresaId
    );
    const res = migrateLegacyTenderDataToCore({
      tenders,
      teamMentions: mentions,
      existingTasks: coreTasks,
      existingEvents: coreEvents,
      existingNotifications: coreNotifications,
      existingApprovals: coreApprovals,
    });
    if (res.migratedCount > 0) {
      setCoreTasks(res.tasks);
      setCoreEvents(res.events);
      setCoreNotifications(res.notifications);
      setCoreApprovals(res.approvals);
    }
    setRobotMonitors((prev) =>
      buildMonitorListFromWorkspace(tenders, radarFavorites, arpContracts, prev)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenders.length, radarFavorites.length, arpContracts.length]);

  useEffect(() => {
    if (!supabaseUser?.id) return;
    let active = true;
    const loadCore = () => {
      void loadCoreErpFromSupabase(activeRole, supabaseUser.id).then((cloudCore) => {
        if (!active || !cloudCore) return;
        if (cloudCore.events && cloudCore.events.length > 0) setCoreEvents(cloudCore.events);
        if (cloudCore.tasks && cloudCore.tasks.length > 0) setCoreTasks(cloudCore.tasks);
        if (cloudCore.notifications && cloudCore.notifications.length > 0) {
          setCoreNotifications(cloudCore.notifications);
        }
        if (cloudCore.approvals && cloudCore.approvals.length > 0) {
          setCoreApprovals(cloudCore.approvals);
        }
        if (cloudCore.jobs && cloudCore.jobs.length > 0) setCoreJobs(cloudCore.jobs);
        if (cloudCore.monitors && cloudCore.monitors.length > 0) {
          setRobotMonitors(cloudCore.monitors);
        }
        if (cloudCore.rules && cloudCore.rules.length > 0) setAutomationRules(cloudCore.rules);
        if (cloudCore.prefs) setNotificationPrefs(cloudCore.prefs);
      });
      void fetchPlaybookTemplates(activeEmpresaId).then((tpls) => {
        if (active && tpls.length > 0) setPlaybookTemplates(tpls);
      });
      void fetchPlaybookExecutions(activeEmpresaId).then((execs) => {
        if (active) setPlaybookExecutions(execs);
      });
      void migrateLegacyTeamMentionsToComments(activeEmpresaId, activeRole);
    };
    loadCore();
    const unsub = subscribeCoreErpRealtime(loadCore);
    return () => {
      active = false;
      unsub();
    };
  }, [supabaseUser?.id, activeRole, activeEmpresaId]);

  const syncRobotMonitorsFromTenders = useCallback(
    (nextTenders: Tender[]) => {
      setRobotMonitors((prev) =>
        buildMonitorListFromWorkspace(nextTenders, radarFavorites, arpContracts, prev)
      );
    },
    [radarFavorites, arpContracts]
  );

  const migrateTenderUpdateToCore = useCallback(
    (updatedTender: Tender) => {
      setTeamMentionsRevision((v) => v + 1);
      const mig = migrateLegacyTenderDataToCore({
        tenders: [updatedTender],
        teamMentions: [],
        existingTasks: coreTasks,
        existingEvents: coreEvents,
        existingNotifications: coreNotifications,
        existingApprovals: coreApprovals,
      });
      if (mig.migratedCount > 0) {
        setCoreTasks(mig.tasks);
        setCoreEvents(mig.events);
        setCoreNotifications(mig.notifications);
        setCoreApprovals(mig.approvals);
      }
    },
    [coreTasks, coreEvents, coreNotifications, coreApprovals]
  );

  const triggerAutomationStageSafe = useCallback(
    (
      stage: AutomationStageKey,
      tenderObj?: Tender,
      radarOp?: RadarOpportunity,
      forceActionAttempt?: (typeof HUMAN_AUTHORIZATION_REQUIRED_ACTIONS)[number]
    ) => {
      try {
        const rule = automationRules.find((r) => r.estagio === stage);
        if (!rule || (!rule.ativa && !forceActionAttempt)) return;
        const out = executeAutomationWorkflow({
          stage,
          rule,
          tender: tenderObj,
          radarOp,
          inventory,
          suppliers,
          complianceDocs,
          priceBank: priceBankState,
          arpContracts,
          financialRecords,
          globalParams,
          company,
          portalFees,
          activeRole,
          actorName: currentActorName,
          existingTasks: coreTasks,
          existingApprovals: coreApprovals,
          existingExecutions: automationExecutions,
          idempotencyKey: forceActionAttempt
            ? `gate:${forceActionAttempt}:${tenderObj?.id || "avulso"}:${Date.now()}`
            : `${stage}:${tenderObj?.id || radarOp?.id || "avulso"}:${new Date()
                .toISOString()
                .slice(0, 13)}`,
          forceActionAttempt,
        });

        if (out.newTasks.length > 0) {
          setCoreTasks((prev) => [...out.newTasks, ...prev]);
          for (const t of out.newTasks) void upsertCoreTaskInSupabase(t);
        }
        if (out.newApprovals.length > 0) {
          setCoreApprovals((prev) => [...out.newApprovals, ...prev]);
          for (const a of out.newApprovals) void upsertCoreApprovalInSupabase(a);
        }
        if (out.newEvents.length > 0) {
          setCoreEvents((prev) => [...out.newEvents, ...prev]);
          for (const e of out.newEvents) void upsertCoreEventInSupabase(e);
        }
        if (out.newNotifications.length > 0) {
          setCoreNotifications((prev) => [...out.newNotifications, ...prev]);
          for (const n of out.newNotifications) {
            void upsertCoreNotificationInSupabase(n);
            if (n.gravidade === "CRITICO") {
              void dispatchCriticalExternalAlert(apiFetch, {
                dedupKey: `core-notif:${n.id}`,
                modulo: n.categoria || "Automação",
                title: n.titulo,
                message: n.mensagem,
                numeroPregao: n.numeroPregao,
              });
            }
          }
        }
        setCoreJobs((prev) => [out.job, ...prev]);
        void upsertCoreJobInSupabase(out.job);
        setAutomationExecutions((prev) => [out.execution, ...prev]);
        setAutomationRules((prev) =>
          prev.map((r) =>
            r.id === rule.id
              ? {
                  ...r,
                  execucoesCount: r.execucoesCount + 1,
                  falhasCount:
                    r.falhasCount +
                    (out.execution.status === "parcial_com_falha" ? 1 : 0),
                }
              : r
          )
        );
        if (tenderObj && out.tenderPatch) {
          const merged = { ...tenderObj, ...out.tenderPatch };
          setTenders((prev) => prev.map((t) => (t.id === tenderObj.id ? merged : t)));
          mirrorTenderToSupabase(merged);
        }
      } catch (err) {
        console.warn("[Automação NEXLIC] Erro isolado ao acionar workflow:", err);
      }
    },
    [
      automationRules,
      inventory,
      suppliers,
      complianceDocs,
      priceBankState,
      arpContracts,
      financialRecords,
      globalParams,
      company,
      portalFees,
      activeRole,
      currentActorName,
      coreTasks,
      coreApprovals,
      automationExecutions,
      setTenders,
      mirrorTenderToSupabase,
    ]
  );

  const handleSavePlaybookTemplate = useCallback(
    (template: PlaybookTemplate) => {
      if (activeRole !== "admin") {
        showToast("Somente Administradores podem editar Playbooks.", "error");
        return;
      }
      const enriched: PlaybookTemplate = {
        ...template,
        empresaId: activeEmpresaId,
        atualizadoPor: currentActorName,
        atualizadoEm: new Date().toISOString(),
      };
      setPlaybookTemplates((prev) =>
        prev.some((p) => p.id === enriched.id || p.gatilho === enriched.gatilho)
          ? prev.map((p) =>
              p.id === enriched.id || p.gatilho === enriched.gatilho ? enriched : p
            )
          : [enriched, ...prev]
      );
      void savePlaybookTemplate(enriched).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar playbook.", "error")
      );
      logAudit(enriched.nome, `Atualizou playbook operacional (${enriched.itens.length} item(ns)).`, {
        modulo: "Playbooks",
        operacao: "UPDATE",
        registro_id: enriched.id,
      });
      showToast(`Playbook "${enriched.nome}" salvo!`);
    },
    [activeEmpresaId, activeRole, currentActorName, logAudit, showToast]
  );

  const triggerPlaybookSafe = useCallback(
    (
      trigger: PlaybookTriggerKey,
      ctx: {
        entityId: string;
        entityLabel: string;
        tenderId?: string;
        numeroPregao?: string;
        baseDateIso?: string;
      },
      allowRerun = false
    ) => {
      try {
        const out = executePlaybookTrigger({
          trigger,
          templates: playbookTemplatesRef.current,
          existingExecutions: playbookExecutionsRef.current,
          existingTasks: coreTasksRef.current,
          empresaId: activeEmpresaId,
          entityId: ctx.entityId,
          entityLabel: ctx.entityLabel,
          tenderId: ctx.tenderId,
          numeroPregao: ctx.numeroPregao,
          actorName: currentActorName || "Sistema NEXLIC",
          baseDateIso: ctx.baseDateIso,
          allowRerun,
        });
        if (out.skippedDuplicate) {
          if (allowRerun) {
            showToast("Este playbook já havia sido executado para esta entidade.", "info");
          }
          return;
        }
        if (out.newTasks.length > 0) {
          setCoreTasks((prev) => [...out.newTasks, ...prev]);
          for (const t of out.newTasks) void upsertCoreTaskInSupabase(t);
        }
        if (out.newEvent) {
          setCoreEvents((prev) => [out.newEvent!, ...prev]);
          void upsertCoreEventInSupabase(out.newEvent);
        }
        if (out.newNotification) {
          setCoreNotifications((prev) => [out.newNotification!, ...prev]);
          void upsertCoreNotificationInSupabase(out.newNotification);
          void publishNotificationsBatch(activeEmpresaId, [
            {
              dedupKey: `pb:${trigger}:${ctx.entityId}`,
              modulo: "playbooks",
              severidade:
                out.newNotification.gravidade === "CRITICO" ? "critical" : "warning",
              titulo: out.newNotification.titulo,
              mensagem: out.newNotification.mensagem,
              dados: {
                targetTab: "tarefas-notificacoes",
                entidadeTipo: "playbook",
                entidadeId: ctx.entityId,
                criadoPorNome: currentActorName,
              },
            },
          ]);
        }
        if (out.execution) {
          setPlaybookExecutions((prev) => [out.execution!, ...prev]);
          void recordPlaybookExecution(out.execution);
          logAudit(
            ctx.numeroPregao || "Playbooks",
            `Playbook "${out.templateUsed?.nome || trigger}" gerou ${out.newTasks.length} tarefa(s) para ${ctx.entityLabel}.`,
            { modulo: "Playbooks", operacao: "CREATE", registro_id: out.execution.id }
          );
        }
        if (allowRerun && out.newTasks.length > 0) {
          showToast(
            `Playbook executado: ${out.newTasks.length} tarefa(s) com prazos em dias úteis adicionadas!`
          );
        }
      } catch (err) {
        console.warn("[Playbooks NEXLIC] Erro isolado:", err);
      }
    },
    [activeEmpresaId, apiFetch, currentActorName, logAudit, showToast, supabaseUserIdRef]
  );

  // Company, GlobalParams, PortalFees & ARP Handlers (100% Supabase)
  const handleUpdateCompany = useCallback(
    (patch: Partial<CompanyProfile>) => {
      const nextCompany = { ...companyRef.current, ...patch };
      setCompany(nextCompany);
      if (companySaveTimerRef.current) clearTimeout(companySaveTimerRef.current);
      companySaveTimerRef.current = setTimeout(() => {
        if (supabaseUserIdRef.current) {
          void upsertEmpresaConfigPatchInSupabase({ company_profile: nextCompany }).catch(
            () => {}
          );
          void upsertCompanyConfigInSupabase(nextCompany, globalParamsRef.current).catch(
            () => {}
          );
        }
      }, 450);
    },
    [companyRef, globalParamsRef, supabaseUserIdRef]
  );

  const handleUpdateGlobalParams = useCallback(
    (patch: Partial<GlobalParams>) => {
      const cur = globalParamsRef.current;
      const next: GlobalParams = {
        ...cur,
        ...patch,
        defaultImposto:
          patch.defaultImposto !== undefined
            ? Math.max(0, Number(patch.defaultImposto) || 0)
            : cur.defaultImposto,
        defaultMargem:
          patch.defaultMargem !== undefined
            ? Math.max(0, Number(patch.defaultMargem) || 0)
            : cur.defaultMargem,
        nfeCancelamentoPrazoHoras:
          patch.nfeCancelamentoPrazoHoras !== undefined
            ? Math.max(1, Number(patch.nfeCancelamentoPrazoHoras) || 24)
            : cur.nfeCancelamentoPrazoHoras ?? 24,
      };
      setGlobalParams(next);
      setBatchTaxInput(next.defaultImposto);
      setBatchMarginInput(next.defaultMargem);
      writeTenantLocalJson("nexlic_global_params", next, activeEmpresaId);
      if (globalParamsSaveTimerRef.current) clearTimeout(globalParamsSaveTimerRef.current);
      globalParamsSaveTimerRef.current = setTimeout(() => {
        if (supabaseUserIdRef.current) {
          void upsertEmpresaConfigPatchInSupabase({ global_params: next }).catch(() => {});
          void upsertCompanyConfigInSupabase(companyRef.current, next).catch(() => {});
        }
      }, 450);
    },
    [activeEmpresaId, companyRef, globalParamsRef, setBatchMarginInput, setBatchTaxInput, supabaseUserIdRef]
  );

  const handleUpdatePortalFee = useCallback(
    (id: string, patch: Partial<PortalFee>) => {
      let updatedFee: PortalFee | null = null;
      setPortalFees((prev) =>
        prev.map((p) => {
          if (p.id === id) {
            updatedFee = { ...p, ...patch };
            return updatedFee;
          }
          return p;
        })
      );
      if (supabaseUserIdRef.current && updatedFee) {
        const feeToSave = updatedFee;
        const existingTimer = portalFeeTimerRef.current.get(id);
        if (existingTimer) clearTimeout(existingTimer);
        portalFeeTimerRef.current.set(
          id,
          setTimeout(() => {
            void upsertPortalFeeInSupabase(feeToSave).catch((e) =>
              showToast(e instanceof Error ? e.message : "Erro ao salvar taxa.", "error")
            );
          }, 350)
        );
      }
    },
    [showToast, supabaseUserIdRef]
  );

  const handleCreateArpContract = useCallback(
    (contract: ArpContract) => {
      setArpContracts((prev) => [contract, ...prev]);
      if (supabaseUserIdRef.current) {
        void upsertArpContractInSupabase(contract).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao salvar Ata ARP.", "error")
        );
      }
      const linkedTender = tendersRef.current.find(
        (t) => t.id === contract.licitacaoId || t.numeroPregao === contract.numeroPregao
      );
      if (linkedTender) {
        triggerAutomationStageSafe("contratacao_empenho", linkedTender);
      }
      triggerPlaybookSafe("ata_assinada", {
        entityId: contract.id,
        entityLabel: `Ata ${contract.numeroAta} (${contract.orgao})`,
        tenderId: linkedTender?.id || contract.licitacaoId,
        numeroPregao: contract.numeroPregao || contract.numeroAta,
      });
      logAudit(
        contract.numeroAta,
        `Cadastrou Ata de Registro de Preços "${contract.numeroAta}" (${contract.orgao}) com ${contract.itens.length} item(ns).`,
        { modulo: "Contratos", operacao: "CREATE", registro_id: contract.id }
      );
      showToast(`Ata "${contract.numeroAta}" cadastrada e vigente!`);
    },
    [logAudit, showToast, supabaseUserIdRef, tendersRef, triggerAutomationStageSafe, triggerPlaybookSafe]
  );

  const handleDeleteArpContract = useCallback(
    (contractId: string) => {
      const target = arpContracts.find((c) => c.id === contractId);
      setArpContracts((prev) => prev.filter((c) => c.id !== contractId));
      if (supabaseUserIdRef.current) {
        void deleteArpContractInSupabase(contractId).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao excluir Ata ARP.", "error")
        );
      }
      logAudit("Atas & Contratos", `Excluiu Ata ${target?.numeroAta || contractId}.`, {
        modulo: "Contratos",
        operacao: "DELETE",
        registro_id: contractId,
      });
      showToast("Ata / Contrato removido.", "info");
    },
    [arpContracts, logAudit, showToast, supabaseUserIdRef]
  );

  const handleUpdateArpContract = useCallback(
    (updated: ArpContract) => {
      setArpContracts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (supabaseUserIdRef.current) {
        void upsertArpContractInSupabase(updated).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao atualizar Contrato/ARP.", "error")
        );
      }
      logAudit(
        updated.numeroAta,
        `Atualizou instrumento contratual ${updated.numeroAta} (${updated.tipoInstrumento || "ARP"}).`,
        { modulo: "Contratos", operacao: "UPDATE", registro_id: updated.id }
      );
      showToast(`Instrumento "${updated.numeroAta}" atualizado!`);
    },
    [logAudit, showToast, supabaseUserIdRef]
  );

  const handleRegisterPartialEmpenho = useCallback(
    (payload: PartialEmpenhoSubmitPayload) => {
      const target = arpContracts.find((c) => c.id === payload.contractId);
      if (!target) return;

      const nextItens = target.itens.map((it) => {
        const empItem = payload.empenho.itens.find((e) => e.itemId === it.id);
        if (!empItem) return it;
        const nextQtdEmp = Math.min(
          Number(it.qtdRegistrada) || 0,
          (Number(it.qtdEmpenhada) || 0) + (Number(empItem.qtd) || 0)
        );
        return { ...it, qtdEmpenhada: nextQtdEmp };
      });

      const allConsumed = nextItens.every(
        (it) => (Number(it.qtdEmpenhada) || 0) >= (Number(it.qtdRegistrada) || 0)
      );
      const nextStatus: ArpContract["status"] = allConsumed ? "Encerrada" : target.status;
      const nextEmpenhos = [payload.empenho, ...(target.empenhosParciais || [])];
      const updatedContract: ArpContract = {
        ...target,
        itens: nextItens,
        empenhosParciais: nextEmpenhos,
        status: nextStatus,
      };

      setArpContracts((prev) =>
        prev.map((c) => (c.id === target.id ? updatedContract : c))
      );

      if (supabaseUserIdRef.current) {
        void upsertArpContractInSupabase(updatedContract).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao abater saldo da Ata.", "error")
        );
      }

      const stockDeductedNames: string[] = [];
      if (payload.baixarEstoque) {
        const nowIso = new Date().toISOString();
        const invMap = new Map<string, InventoryItem>(
          inventory.map((it) => [it.id, { ...it }])
        );
        const updatedInvIds = new Set<string>();

        for (const empIt of payload.empenho.itens) {
          const words = empIt.descricao
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9\s]/g, " ")
            .split(/\s+/)
            .filter((w) => w.length > 2);
          if (words.length === 0) continue;

          let matched: InventoryItem | null = null;
          for (const inv of invMap.values()) {
            const norm = `${inv.nome} ${inv.sku}`
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "");
            const hits = words.filter((w) => norm.includes(w));
            if (hits.length >= 2 || (words.length === 1 && hits.length === 1)) {
              matched = inv;
              break;
            }
          }

          if (matched && (Number(matched.quantidadeAtual) || 0) > 0) {
            const deductQty = Math.min(
              Number(empIt.qtd) || 0,
              Number(matched.quantidadeAtual) || 0
            );
            if (deductQty > 0) {
              const newQty = Math.max(0, (Number(matched.quantidadeAtual) || 0) - deductQty);
              let nextReservas = [...(matched.reservas || [])];
              const totalRes = nextReservas.reduce((acc, r) => acc + r.qtd, 0);
              if (totalRes > newQty) {
                let excess = totalRes - newQty;
                nextReservas = nextReservas
                  .map((r) => {
                    if (excess <= 0) return r;
                    const cut = Math.min(r.qtd, excess);
                    excess -= cut;
                    return { ...r, qtd: r.qtd - cut };
                  })
                  .filter((r) => r.qtd > 0);
              }
              const mov: InventoryMovement = {
                id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                tipo: "saida",
                motivo: "Atendimento de Empenho Parcial (ARP)",
                qtd: deductQty,
                licitacaoId: target.licitacaoId,
                numeroPregao: target.numeroAta,
                usuario: currentActorName,
                data: nowIso,
                observacao: `Empenho Parcial ${payload.empenho.numeroEmpenho} (${target.orgao})`,
              };
              const updatedInv: InventoryItem = {
                ...matched,
                quantidadeAtual: newQty,
                reservas: nextReservas,
                ultimaAtualizacao: nowIso,
                movimentacoes: [mov, ...(matched.movimentacoes || [])].slice(0, 200),
              };
              invMap.set(matched.id, updatedInv);
              updatedInvIds.add(matched.id);
              stockDeductedNames.push(`${deductQty} ${matched.unidade} de ${matched.nome}`);
            }
          }
        }

        if (updatedInvIds.size > 0) {
          setInventory(Array.from(invMap.values()));
          for (const invId of updatedInvIds) {
            const itemToSave = invMap.get(invId);
            if (itemToSave) {
              mirrorInventoryToSupabase(itemToSave);
            }
          }
        }
      }

      triggerPlaybookSafe("empenho_recebido", {
        entityId: `${target.id}:${payload.empenho.numeroEmpenho}`,
        entityLabel: `Empenho #${payload.empenho.numeroEmpenho} — Ata ${target.numeroAta}`,
        tenderId: target.licitacaoId,
        numeroPregao: target.numeroPregao || target.numeroAta,
      });
      logAudit(
        target.numeroAta,
        `Registrou Empenho Parcial #${payload.empenho.numeroEmpenho} (${formatCurrency(
          payload.empenho.valorTotal
        )})${
          stockDeductedNames.length > 0
            ? ` com baixa automática no Estoque: ${stockDeductedNames.join(", ")}`
            : ""
        }.`,
        { modulo: "Contratos", operacao: "UPDATE", registro_id: target.id }
      );
      showToast(
        stockDeductedNames.length > 0
          ? `Empenho ${payload.empenho.numeroEmpenho} registrado com baixa automática no Estoque!`
          : `Empenho parcial ${payload.empenho.numeroEmpenho} abatido do saldo da Ata!`
      );
    },
    [
      arpContracts,
      currentActorName,
      inventory,
      logAudit,
      mirrorInventoryToSupabase,
      setInventory,
      showToast,
      supabaseUserIdRef,
      triggerPlaybookSafe,
    ]
  );

  const handleLogReequilibrio = useCallback(
    (contract: ArpContract, itemDesc: string, newPrice: number) => {
      logAudit(
        contract.numeroAta,
        `Gerou minuta de Reequilíbrio Econômico-Financeiro (Lei 14.133/2021) para "${itemDesc}" — Preço pleiteado: ${formatCurrency(
          newPrice
        )}.`,
        { modulo: "Contratos", operacao: "UPDATE", registro_id: contract.id }
      );
      showToast("Minuta de Reequilíbrio Econômico-Financeiro registrada na auditoria!");
    },
    [logAudit, showToast]
  );

  // =========================================================================
  // RADAR PNCP (Keywords, Watchlists, Favorites, Search, Pagination, UASG)
  // =========================================================================

  const persistRadarKeywords = useCallback(
    (next: RadarKeyword[]) => {
      writeTenantLocalJson("nexlic_radar_keywords", next, activeEmpresaId);
      if (supabaseUserIdRef.current) {
        void upsertRadarKeywordsInSupabase(next).catch(() => {});
        void upsertEmpresaConfigPatchInSupabase({ radar_keywords: next }).catch(() => {});
      }
    },
    [activeEmpresaId, supabaseUserIdRef]
  );

  const handleAddRadarKeyword = useCallback(
    (termo: string, categoria?: string) => {
      const clean = termo.trim();
      if (!clean) return;
      const exists = radarKeywords.some((k) => k.termo.toLowerCase() === clean.toLowerCase());
      if (exists) {
        showToast(`A palavra-chave "${clean}" já está na sua lista de monitoramento.`, "info");
        return;
      }
      const created: RadarKeyword = {
        id: `kw-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        termo: clean,
        categoria: categoria?.trim() || undefined,
        ativo: true,
        criadoEm: new Date().toISOString(),
      };
      const next = [created, ...radarKeywords];
      setRadarKeywords(next);
      persistRadarKeywords(next);
      showToast(`Palavra-chave "${clean}" adicionada em O que Eu Vendo!`);
    },
    [persistRadarKeywords, radarKeywords, showToast]
  );

  const handleToggleRadarKeyword = useCallback(
    (id: string) => {
      const next = radarKeywords.map((k) => (k.id === id ? { ...k, ativo: !k.ativo } : k));
      setRadarKeywords(next);
      persistRadarKeywords(next);
    },
    [persistRadarKeywords, radarKeywords]
  );

  const handleDeleteRadarKeyword = useCallback(
    (id: string) => {
      const next = radarKeywords.filter((k) => k.id !== id);
      setRadarKeywords(next);
      persistRadarKeywords(next);
      showToast("Palavra-chave removida.", "info");
    },
    [persistRadarKeywords, radarKeywords, showToast]
  );

  const handleToggleFavoriteRadar = useCallback(
    (op: RadarOpportunity) => {
      const key = String(op.numeroControlePNCP || op.id)
        .trim()
        .toUpperCase();
      setRadarFavorites((prev) => {
        const exists = prev.some(
          (item) => String(item.numeroControlePNCP || item.id).trim().toUpperCase() === key
        );
        const next = exists
          ? prev.filter(
              (item) => String(item.numeroControlePNCP || item.id).trim().toUpperCase() !== key
            )
          : deduplicateOpportunities([op, ...prev]);
        writeTenantLocalJson("nexlic_radar_favorites_v1", next, activeEmpresaId);
        if (supabaseUserIdRef.current) {
          void upsertEmpresaConfigPatchInSupabase({ radar_favorites: next }).catch(() => {});
        }
        showToast(
          exists ? "Oportunidade removida dos Favoritos." : "Oportunidade salva nos Favoritos!",
          exists ? "info" : "success"
        );
        return next;
      });
    },
    [activeEmpresaId, showToast, supabaseUserIdRef]
  );

  const handleSaveRadarWatchlist = useCallback(
    (nome: string) => {
      const clean = nome.trim();
      if (!clean) return;
      const wl: RadarWatchlist = {
        id: `wl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        nome: clean,
        uf: radarUf,
        modalidade: radarModalidade,
        portal: radarPortalFilter,
        niche: radarNiche,
        keyword: radarKeyword,
        orgao: radarOrgao,
        uasg: radarUasg.trim() || undefined,
        minVal: radarMinVal,
        maxVal: radarMaxVal,
        pubStart: radarPubStart || undefined,
        pubEnd: radarPubEnd || undefined,
        deadlineFilter: radarDeadlineFilter,
        boletimDiarioAtivo: true,
        criadoEm: new Date().toISOString(),
      };
      setRadarWatchlists((prev) => {
        const next = [wl, ...prev];
        writeTenantLocalJson("nexlic_radar_watchlists_v1", next, activeEmpresaId);
        if (supabaseUserIdRef.current) {
          void upsertRadarWatchlistsInSupabase(next).catch(() => {});
          void upsertEmpresaConfigPatchInSupabase({ radar_watchlists: next }).catch(() => {});
        }
        return next;
      });
      showToast(`Watchlist "${clean}" salva e assinada no Boletim Diário!`);
    },
    [
      activeEmpresaId,
      radarDeadlineFilter,
      radarKeyword,
      radarMaxVal,
      radarMinVal,
      radarModalidade,
      radarNiche,
      radarOrgao,
      radarPortalFilter,
      radarPubEnd,
      radarPubStart,
      radarUasg,
      radarUf,
      showToast,
      supabaseUserIdRef,
    ]
  );

  const handleToggleWatchlistDigest = useCallback(
    (id: string) => {
      let enabledNow = true;
      setRadarWatchlists((prev) => {
        const next = prev.map((w) => {
          if (w.id !== id) return w;
          enabledNow = w.boletimDiarioAtivo === false;
          return { ...w, boletimDiarioAtivo: enabledNow };
        });
        writeTenantLocalJson("nexlic_radar_watchlists_v1", next, activeEmpresaId);
        if (supabaseUserIdRef.current) {
          void upsertRadarWatchlistsInSupabase(next).catch(() => {});
          void upsertEmpresaConfigPatchInSupabase({ radar_watchlists: next }).catch(() => {});
        }
        return next;
      });
      showToast(
        enabledNow
          ? "Watchlist ativada no Boletim Diário automático."
          : "Watchlist pausada no Boletim Diário.",
        "info"
      );
    },
    [activeEmpresaId, showToast, supabaseUserIdRef]
  );

  const handleToggleRadarExpandSynonyms = useCallback(
    (val: boolean) => {
      setRadarExpandSynonyms(val);
      writeTenantLocalJson("nexlic_radar_expand_synonyms_v1", val, activeEmpresaId);
    },
    [activeEmpresaId]
  );

  const handleDeleteRadarWatchlist = useCallback(
    (id: string) => {
      setRadarWatchlists((prev) => {
        const next = prev.filter((w) => w.id !== id);
        writeTenantLocalJson("nexlic_radar_watchlists_v1", next, activeEmpresaId);
        if (supabaseUserIdRef.current) {
          void upsertRadarWatchlistsInSupabase(next).catch(() => {});
          void upsertEmpresaConfigPatchInSupabase({ radar_watchlists: next }).catch(() => {});
        }
        return next;
      });
      showToast("Watchlist removida.", "info");
    },
    [activeEmpresaId, showToast, supabaseUserIdRef]
  );

  const persistAlertPrefs = (sound: boolean, highMatchOnly: boolean) => {
    writeTenantLocalJson(
      "nexlic_radar_alert_prefs_v1",
      { sound, highMatchOnly },
      activeEmpresaId
    );
  };

  const handleToggleRadarAlertSound = (val: boolean) => {
    setRadarAlertSound(val);
    persistAlertPrefs(val, radarAlertHighMatchOnly);
    if (val) {
      try {
        playSoftAlertBeep();
      } catch {
        // ignore audio policy block
      }
    }
  };

  const handleToggleRadarAlertHighMatchOnly = (val: boolean) => {
    setRadarAlertHighMatchOnly(val);
    persistAlertPrefs(radarAlertSound, val);
  };

  const markRadarSeenAndComputeNew = useCallback((list: RadarOpportunity[]) => {
    const seenSet = seenRadarIdsRef.current;
    const isInitialSeed = seenSet.size === 0;
    const freshIds: string[] = [];
    for (const op of list) {
      if (!seenSet.has(op.id)) {
        if (!isInitialSeed) freshIds.push(op.id);
        seenSet.add(op.id);
      }
    }
    setNewOpportunityIds(freshIds);
    setLastScanTimeLabel(
      new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    );
    const compact = Array.from(seenSet).slice(-500);
    seenRadarIdsRef.current = new Set(compact);
    writeTenantLocalJson("nexlic_radar_seen_ids", compact, activeEmpresaId);
    return freshIds;
  }, [activeEmpresaId]);

  const resolveUasgInfo = useCallback(
    async (codigoRaw: string, signal?: AbortSignal): Promise<UasgInfo | null> => {
      const clean = codigoRaw.replace(/\D/g, "");
      if (!clean) {
        setUasgInfo(null);
        setUasgLookupError("");
        return null;
      }
      const cleanKey = clean.replace(/^0+/, "") || clean;
      const currentKey = uasgInfo?.codigo
        ? uasgInfo.codigo.replace(/\D/g, "").replace(/^0+/, "") || uasgInfo.codigo
        : "";
      if (uasgInfo && currentKey === cleanKey) {
        return uasgInfo;
      }
      setUasgLoading(true);
      setUasgLookupError("");
      try {
        const res = await apiFetch(`/api/uasg/${encodeURIComponent(clean)}`, { signal });
        if (res.status === 404) {
          setUasgInfo(null);
          setUasgLookupError(
            `UASG ${clean} não localizada no Compras.gov.br (SIASG). Verifique os dígitos (com ou sem zero à esquerda) ou busque pelo nome/CNPJ do órgão.`
          );
          return null;
        }
        const parsed = await safeParseApiResponse<
          Partial<UasgInfo> & { uasg?: UasgInfo; error?: string }
        >(res, {
          defaultError: "Falha ao consultar UASG.",
        });
        const resolved: UasgInfo | null =
          parsed.uasg && parsed.uasg.codigo
            ? parsed.uasg
            : parsed.codigo
              ? {
                  codigo: String(parsed.codigo),
                  nome: String(parsed.nome || "Unidade Gestora"),
                  orgaoNome: String(parsed.orgaoNome || ""),
                  cnpj: String(parsed.cnpj || ""),
                  municipio: String(parsed.municipio || ""),
                  uf: String(parsed.uf || ""),
                  ativo: parsed.ativo !== false,
                }
              : null;
        if (!resolved) {
          setUasgInfo(null);
          setUasgLookupError(
            "Não foi possível consultar nome da UASG no SIASG agora (usando busca direta por código no PNCP)."
          );
          return null;
        }
        setUasgInfo(resolved);
        setUasgLookupError("");
        return resolved;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        setUasgInfo(null);
        const msg = err instanceof Error ? err.message : "";
        setUasgLookupError(
          msg && /não localizada/i.test(msg)
            ? `UASG ${clean} não localizada no Compras.gov.br (SIASG). Verifique os dígitos ou busque pelo nome/CNPJ do órgão.`
            : "Consulta SIASG indisponível no momento (usando filtro direto por UASG no PNCP)."
        );
        return null;
      } finally {
        setUasgLoading(false);
      }
    },
    [apiFetch, uasgInfo]
  );

  const handleSearchPNCP = useCallback(
    async (overrides?: {
      minVal?: string;
      maxVal?: string;
      uf?: string;
      portal?: string;
      modalidade?: string;
      niche?: string;
      keyword?: string;
      orgao?: string;
      uasg?: string;
      pubStart?: string;
      pubEnd?: string;
      municipio?: { nome: string; ibge: string } | null;
      silent?: boolean;
      page?: number;
      appendMode?: boolean;
      useCache?: boolean;
      signal?: AbortSignal;
    }) => {
      const minStr = (overrides?.minVal ?? radarMinVal).trim();
      const maxStr = (overrides?.maxVal ?? radarMaxVal).trim();
      const ufVal = (overrides?.uf ?? radarUf).trim().toUpperCase();
      const portalVal = overrides?.portal ?? radarPortalFilter;
      const modVal = overrides?.modalidade ?? radarModalidade;
      const nicheVal = overrides?.niche ?? radarNiche;
      const kwVal = (overrides?.keyword ?? radarKeyword).trim().toLowerCase();
      const orgaoVal = (overrides?.orgao ?? radarOrgao).trim().toLowerCase();
      const uasgDigits = (overrides && "uasg" in overrides ? overrides.uasg ?? "" : radarUasg)
        .replace(/\D/g, "")
        .trim();
      const uasgStripped = uasgDigits.replace(/^0+/, "");
      let pubStartVal = (overrides?.pubStart ?? radarPubStart).trim();
      let pubEndVal = (overrides?.pubEnd ?? radarPubEnd).trim();
      const munVal =
        overrides && "municipio" in overrides ? overrides.municipio ?? null : radarMunicipio;
      const targetPage = Math.max(1, Number(overrides?.page ?? 1));
      const appendMode = Boolean(overrides?.appendMode);

      if (uasgDigits && !pubStartVal && !pubEndVal) {
        const endIso = todayLocalISO();
        const startIso = addLocalDays(endIso, -30);
        pubStartVal = startIso;
        pubEndVal = endIso;
        setRadarPubStart(pubStartVal);
        setRadarPubEnd(pubEndVal);
      }

      const daysWindowCalc = (() => {
        if (!pubStartVal || !pubEndVal) return uasgDigits ? 30 : 7;
        const diff = diffLocalDays(pubEndVal, pubStartVal);
        if (diff === null) return 30;
        return Math.max(1, Math.abs(diff));
      })();

      const filterSig = `${minStr}|${maxStr}|${ufVal}|${munVal?.ibge || ""}|${portalVal}|${modVal}|${nicheVal}|${kwVal}|${orgaoVal}|${uasgDigits}|${pubStartVal}|${pubEndVal}`;
      const cacheKey = `${filterSig}#p${targetPage}`;

      if (overrides?.useCache && !appendMode) {
        const cached = radarCacheRef.current.get(cacheKey);
        if (cached) {
          setRadarPage(targetPage);
          setRadarTotalPages(cached.totalPages);
          setRadarTotalRecords(cached.totalRecords);
          setRadarOpportunities(cached.opportunities);
          setRadarStatusBanner({ mode: cached.mode, text: cached.text });
          return {
            totalPages: cached.totalPages,
            totalRecords: cached.totalRecords,
            fetchedCount: cached.opportunities.length,
          };
        }
      }

      if (!appendMode && targetPage === 1 && !overrides?.useCache) {
        radarCacheRef.current.clear();
      }
      if (!uasgDigits) {
        setUasgScanSummary(null);
      }

      const normCity = (t: string) =>
        t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
      const matchCity = (cityName: string) =>
        !munVal || ufVal === "TODOS" || normCity(cityName) === normCity(munVal.nome);
      const matchUasgCode = (itemUasg?: string) => {
        if (!uasgDigits) return true;
        const targetKey = uasgStripped || uasgDigits;
        const codeDigits = String(itemUasg || "").replace(/\D/g, "");
        const codeNorm = codeDigits.replace(/^0+/, "") || codeDigits;
        return Boolean(codeNorm && codeNorm === targetKey);
      };

      const parsedMin =
        minStr !== "" && Number.isFinite(Number(minStr)) && Number(minStr) > 0
          ? Number(minStr)
          : null;
      const parsedMax =
        maxStr !== "" && Number.isFinite(Number(maxStr)) && Number(maxStr) > 0
          ? Number(maxStr)
          : null;

      const triggerNewOpportunityAlerts = (ops: RadarOpportunity[], freshIds: string[]) => {
        if (freshIds.length === 0) return { notifyCount: 0, shouldToast: false };
        const freshSet = new Set(freshIds);
        const activeKws = radarKeywords.filter((k) => k.ativo);
        const relevantFresh = radarAlertHighMatchOnly
          ? ops.filter((op) => {
              if (!freshSet.has(op.id)) return false;
              const c = evaluateOpportunityCompatibility(
                op,
                inventory,
                suppliers,
                activeKws,
                portalFees
              );
              return c.level === "Alto" || c.matchedKeywords.length > 0;
            })
          : ops.filter((op) => freshSet.has(op.id));

        if (relevantFresh.length > 0 && radarAlertSound) {
          try {
            playSoftAlertBeep();
          } catch {
            // ignore
          }
        }
        return {
          notifyCount: relevantFresh.length,
          shouldToast: relevantFresh.length > 0,
        };
      };

      if (!appendMode && !overrides?.signal && radarAbortRef.current) {
        radarAbortRef.current.abort();
        radarAbortRef.current = null;
      }

      const sleepMs = (ms: number, signal?: AbortSignal) =>
        new Promise<void>((resolve, reject) => {
          if (signal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          const t = setTimeout(() => {
            if (signal && onAbort) signal.removeEventListener("abort", onAbort);
            resolve();
          }, ms);
          const onAbort = () => {
            clearTimeout(t);
            reject(new DOMException("Aborted", "AbortError"));
          };
          if (signal) signal.addEventListener("abort", onAbort, { once: true });
        });

      const localAbortController =
        !appendMode && !overrides?.signal ? new AbortController() : null;
      if (localAbortController) {
        radarAbortRef.current = localAbortController;
      }
      const activeSignal = overrides?.signal || localAbortController?.signal;

      setRadarLoading(true);
      try {
        let resolvedUasg: UasgInfo | null = null;
        if (uasgDigits) {
          resolvedUasg = await resolveUasgInfo(uasgDigits, activeSignal);
        }

        if (uasgDigits && !appendMode && targetPage === 1 && !overrides?.signal) {
          const controller = localAbortController || new AbortController();
          radarAbortRef.current = controller;
          const maxScanPages = 20;
          const effectiveUf = resolvedUasg?.uf && ufVal === "TODOS" ? resolvedUasg.uf : ufVal;
          const collected: RadarOpportunity[] = [];
          let pagesScanned = 0;
          let pagesSucceeded = 0;
          let failedPages = 0;
          let lastTotalPages = 1;
          let lastErrorMessage = "";

          const fetchUasgPageWithRetry = async (pageNum: number) => {
            const qs = new URLSearchParams({
              uf: effectiveUf,
              modalidade: modVal,
              portal: portalVal,
              niche: nicheVal,
              keyword: kwVal,
              uasg: uasgDigits,
              pagina: String(pageNum),
              tamanhoPagina: String(radarPageSize),
            });
            if (resolvedUasg?.cnpj) qs.set("cnpjOrgao", resolvedUasg.cnpj);
            if (munVal && effectiveUf !== "TODOS") qs.set("codigoMunicipioIbge", munVal.ibge);
            if (parsedMin !== null) qs.set("minValue", String(parsedMin));
            if (parsedMax !== null) qs.set("maxValue", String(parsedMax));
            if (orgaoVal) qs.set("orgao", orgaoVal);
            if (pubStartVal) qs.set("dataInicial", pubStartVal.replace(/-/g, ""));
            if (pubEndVal) qs.set("dataFinal", pubEndVal.replace(/-/g, ""));

            let lastErr: Error | null = null;
            for (let attempt = 1; attempt <= 3; attempt += 1) {
              if (controller.signal.aborted) {
                throw new DOMException("Aborted", "AbortError");
              }
              try {
                const res = await apiFetch(`/api/pncp/opportunities?${qs.toString()}`, {
                  signal: controller.signal,
                });
                const parsed = await safeParseApiResponse<{
                  source?: string;
                  apiSource?: string;
                  consultedAt?: string;
                  opportunities?: RadarOpportunity[];
                  totalPages?: number;
                  totalRecords?: number;
                }>(res, { defaultError: "Falha ao consultar PNCP por UASG." });
                if (parsed.source !== "live" || !Array.isArray(parsed.opportunities)) {
                  throw new Error("PNCP indisponível para a página solicitada.");
                }
                return parsed;
              } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") throw err;
                lastErr = err instanceof Error ? err : new Error("Falha temporária ao consultar UASG.");
                if (attempt < 3) {
                  await sleepMs(300 * attempt, controller.signal);
                }
              }
            }
            throw lastErr || new Error("Falha temporária ao consultar UASG.");
          };

          try {
            // Page 1 first to discover total pages
            setBatchLoadingProgress({ current: 1, total: maxScanPages });
            try {
              const firstParsed = await fetchUasgPageWithRetry(1);
              pagesScanned = 1;
              pagesSucceeded += 1;
              setRadarApiSource(firstParsed.apiSource || "API Oficial PNCP (pncp.gov.br)");
              setLastConsultedAt(firstParsed.consultedAt || new Date().toISOString());
              lastTotalPages = Math.max(1, Number(firstParsed.totalPages) || 1);
              const firstOps = (firstParsed.opportunities || []).filter(
                (o) => matchUasgCode(o.unidadeCodigo) && matchCity(String(o.municipio || ""))
              );
              collected.push(...firstOps);
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") throw err;
              pagesScanned = 1;
              failedPages += 1;
              lastErrorMessage = err instanceof Error ? err.message : "Falha na página 1.";
            }

            const totalToScan = Math.min(maxScanPages, Math.max(1, lastTotalPages));
            if (pagesSucceeded > 0 && totalToScan > 1 && !controller.signal.aborted) {
              setBatchLoadingProgress({ current: 1, total: totalToScan });
              const remainingPages: number[] = [];
              for (let p = 2; p <= totalToScan; p += 1) {
                remainingPages.push(p);
              }

              // Concurrency = 2 with 150ms spacing between pages
              const concurrency = 2;
              let cursor = 0;
              const runWorker = async () => {
                while (cursor < remainingPages.length && !controller.signal.aborted) {
                  const idx = cursor;
                  cursor += 1;
                  const p = remainingPages[idx];
                  if (idx > 0) {
                    await sleepMs(150, controller.signal);
                  }
                  if (controller.signal.aborted) break;
                  setBatchLoadingProgress({
                    current: Math.min(totalToScan, pagesScanned + 1),
                    total: totalToScan,
                  });
                  try {
                    const parsedPage = await fetchUasgPageWithRetry(p);
                    pagesScanned += 1;
                    pagesSucceeded += 1;
                    const pageOps = (parsedPage.opportunities || []).filter(
                      (o) => matchUasgCode(o.unidadeCodigo) && matchCity(String(o.municipio || ""))
                    );
                    collected.push(...pageOps);
                  } catch (err) {
                    if (err instanceof DOMException && err.name === "AbortError") throw err;
                    pagesScanned += 1;
                    failedPages += 1;
                    lastErrorMessage =
                      err instanceof Error ? err.message : `Falha temporária na página ${p}.`;
                  }
                }
              };
              await Promise.all(
                Array.from({ length: Math.min(concurrency, remainingPages.length) }, () =>
                  runWorker()
                )
              );
            }
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
              return {
                totalPages: radarTotalPages,
                totalRecords: radarTotalRecords,
                fetchedCount: 0,
              };
            }
          } finally {
            if (radarAbortRef.current === controller) {
              radarAbortRef.current = null;
            }
            setBatchLoadingProgress(null);
          }

          if (pagesSucceeded > 0 || collected.length > 0) {
            const deduped = deduplicateOpportunities(collected);
            const freshIds = markRadarSeenAndComputeNew(deduped);
            const alertInfo = triggerNewOpportunityAlerts(deduped, freshIds);
            setRadarPage(1);
            setRadarTotalPages(lastTotalPages);
            setRadarTotalRecords(deduped.length);
            const hasMorePages = lastTotalPages > pagesScanned || lastTotalPages > 20;
            setUasgScanSummary({
              pagesScanned,
              daysWindow: daysWindowCalc,
              totalMatches: deduped.length,
              hasMorePages,
            });
            const partialSuffix =
              failedPages > 0
                ? ` (aviso: ${failedPages} pág. falharam temporariamente; mantendo resultados coletados)`
                : "";
            const morePagesSuffix = hasMorePages
              ? ` · Há mais páginas no período (${lastTotalPages} pág. no PNCP — refine os filtros ou período)`
              : "";
            const bannerText =
              deduped.length > 0
                ? `UASG ${uasgDigits}: ${deduped.length} oportunidade(s) em ${pagesScanned} página(s) (últimos ${daysWindowCalc} dias)${morePagesSuffix}${partialSuffix}.`
                : resolvedUasg
                  ? `UASG ${resolvedUasg.codigo} (${resolvedUasg.nome}) localizada, porém sem publicações no PNCP nos últimos ${daysWindowCalc} dias (varredura em ${pagesScanned} página(s))${morePagesSuffix}${partialSuffix}.`
                  : `Nenhum resultado em ${pagesScanned} página(s) (últimos ${daysWindowCalc} dias) para a UASG ${uasgDigits}${morePagesSuffix}${partialSuffix}.`;
            setRadarOpportunities(deduped);
            setRadarStatusBanner({
              mode: failedPages > 0 ? "fallback" : "live",
              text: bannerText,
            });
            if (!overrides?.silent || alertInfo.shouldToast || failedPages > 0) {
              showToast(
                bannerText,
                failedPages > 0 ? "info" : deduped.length > 0 ? "success" : "info"
              );
            }
            return {
              totalPages: lastTotalPages,
              totalRecords: deduped.length,
              fetchedCount: deduped.length,
            };
          }

          if (failedPages > 0 && lastErrorMessage) {
            showToast(lastErrorMessage, "error");
            setRadarStatusBanner({ mode: "fallback", text: lastErrorMessage });
          }
        }

        const effectiveUfForReq =
          resolvedUasg?.uf && ufVal === "TODOS" ? resolvedUasg.uf : ufVal;
        const qs = new URLSearchParams({
          uf: effectiveUfForReq,
          modalidade: modVal,
          portal: portalVal,
          niche: nicheVal,
          keyword: kwVal,
          pagina: String(targetPage),
          tamanhoPagina: String(radarPageSize),
        });
        if (uasgDigits) qs.set("uasg", uasgDigits);
        if (resolvedUasg?.cnpj) qs.set("cnpjOrgao", resolvedUasg.cnpj);
        if (munVal && effectiveUfForReq !== "TODOS") qs.set("codigoMunicipioIbge", munVal.ibge);
        if (parsedMin !== null) qs.set("minValue", String(parsedMin));
        if (parsedMax !== null) qs.set("maxValue", String(parsedMax));
        if (orgaoVal) qs.set("orgao", orgaoVal);
        if (pubStartVal) qs.set("dataInicial", pubStartVal.replace(/-/g, ""));
        if (pubEndVal) qs.set("dataFinal", pubEndVal.replace(/-/g, ""));

        try {
          const res = await apiFetch(`/api/pncp/opportunities?${qs.toString()}`, {
            signal: activeSignal,
          });
          if (res.status === 401 || res.status === 403) {
            let errMsg = `Acesso não autorizado ao Radar PNCP (HTTP ${res.status}).`;
            try {
              const errBody = (await res.clone().json()) as { error?: unknown };
              if (typeof errBody?.error === "string" && errBody.error.trim()) {
                errMsg = errBody.error.trim();
              }
            } catch {
              // ignore non-JSON body
            }
            setRadarStatusBanner({ mode: "fallback", text: errMsg });
            showToast(errMsg, "error");
            return { totalPages: 1, totalRecords: 0, fetchedCount: 0 };
          }
          if (res.ok) {
            const data = await safeParseApiResponse<{
              source: string;
              apiSource?: string;
              consultedAt?: string;
              opportunities: RadarOpportunity[];
              page?: number;
              totalPages?: number;
              totalRecords?: number;
            }>(res, { defaultError: "Resposta inválida do Radar PNCP." });
            if (data && data.source === "live" && Array.isArray(data.opportunities)) {
              setRadarApiSource(data.apiSource || "API Oficial PNCP (pncp.gov.br)");
              setLastConsultedAt(data.consultedAt || new Date().toISOString());

              const filteredOps = deduplicateOpportunities(
                data.opportunities.filter(
                  (o) => matchUasgCode(o.unidadeCodigo) && matchCity(String(o.municipio || ""))
                )
              );
              const totalPgs = Math.max(1, Number(data.totalPages) || 1);
              const totalRecs = Math.max(
                filteredOps.length,
                Number(data.totalRecords) || filteredOps.length
              );
              setRadarPage(targetPage);
              setRadarTotalPages(totalPgs);
              setRadarTotalRecords(totalRecs);
              if (uasgDigits) {
                setUasgScanSummary({
                  pagesScanned: targetPage,
                  daysWindow: daysWindowCalc,
                  totalMatches: filteredOps.length,
                  hasMorePages: totalPgs > targetPage,
                });
              }

              let finalCount = filteredOps.length;
              if (appendMode) {
                setRadarOpportunities((prev) => {
                  const merged = deduplicateOpportunities([...prev, ...filteredOps]);
                  finalCount = merged.length;
                  return merged;
                });
                setRadarStatusBanner({
                  mode: "live",
                  text: `Conectado ao vivo ao PNCP • Página ${targetPage} de ${totalPgs} incorporada (${totalRecs} registros no PNCP)`,
                });
              } else {
                const freshIds = markRadarSeenAndComputeNew(filteredOps);
                const alertInfo = triggerNewOpportunityAlerts(filteredOps, freshIds);
                const bannerText = `Conectado ao vivo ao PNCP • Página ${targetPage}/${totalPgs} • ${filteredOps.length} oportunidade(s)${
                  freshIds.length > 0 ? ` • ${freshIds.length} NOVO(s)` : ""
                }`;
                radarCacheRef.current.set(cacheKey, {
                  opportunities: filteredOps,
                  totalPages: totalPgs,
                  totalRecords: totalRecs,
                  mode: "live",
                  text: bannerText,
                });
                setRadarOpportunities(filteredOps);
                setRadarStatusBanner({ mode: "live", text: bannerText });
                if (!overrides?.silent || alertInfo.shouldToast) {
                  showToast(
                    alertInfo.notifyCount > 0
                      ? `${alertInfo.notifyCount} nova(s) oportunidade(s) compatível(is) detectada(s) no PNCP!`
                      : filteredOps.length > 0
                        ? `${filteredOps.length} oportunidades reais carregadas do PNCP (pág. ${targetPage}/${totalPgs})!`
                        : "Busca concluída no PNCP: 0 resultados para os filtros selecionados.",
                    filteredOps.length > 0 ? "success" : "info"
                  );
                }
              }
              return { totalPages: totalPgs, totalRecords: totalRecs, fetchedCount: finalCount };
            }
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") throw err;
          if (err instanceof Error && err.message.includes("Sessão Supabase necessária")) {
            showToast(err.message, "error");
            setRadarStatusBanner({ mode: "fallback", text: err.message });
            return { totalPages: 1, totalRecords: 0, fetchedCount: 0 };
          }
        }

        const todayIso = todayLocalISO();
        const sevenDaysAgoIso = addLocalDays(todayIso, -7);
        const startYmd = pubStartVal ? pubStartVal.replace(/-/g, "") : toCompactYmd(sevenDaysAgoIso);
        const endYmd = pubEndVal ? pubEndVal.replace(/-/g, "") : toCompactYmd(todayIso);
        const dataIniParam = startYmd <= endYmd ? startYmd : endYmd;
        const dataFimParam = startYmd <= endYmd ? endYmd : startYmd;
        const ufParam = ufVal && ufVal !== "TODOS" ? `&uf=${encodeURIComponent(ufVal)}` : "";
        const modCodes = modVal === "TODOS" ? ["8", "6"] : [modVal || "8"];

        const classifyClientCategory = (texto: string): string => {
          const t = texto.toLowerCase();
          if (
            /(computador|notebook|monitor|ssd|impressora|mouse|teclado|ti|inform|eletr[oô]n|toner)/.test(
              t
            )
          ) {
            return "Eletrônicos / Informática";
          }
          if (
            /(limpeza|higiene|detergente|desinfetante|papel higi[eê]nico|sab[aã]o|vassoura|saco de lixo)/.test(
              t
            )
          ) {
            return "Material de Limpeza";
          }
          if (
            /(escrit[oó]rio|papel a4|caneta|pasta|grampeador|caderno|envelope|expediente)/.test(t)
          ) {
            return "Material de Escritório";
          }
          return "Geral / Suprimentos";
        };

        const detectClientPortal = (c: Record<string, unknown>): string => {
          const unidadeOrgao = (c.unidadeOrgao as Record<string, unknown>) || {};
          return detectarPortalProposta({
            sistemaOrigemNome: String(c.sistemaOrigemNome || ""),
            usuarioNome: String(c.usuarioNome || c.nomeSistemaOrigem || ""),
            objetoCompra: String(c.objetoCompra || ""),
            informacaoComplementar: String(c.informacaoComplementar || ""),
            linkSistemaOrigem: String(c.linkSistemaOrigem || ""),
            ufSigla: String(unidadeOrgao.ufSigla || ""),
          });
        };

        const fetchPncpDirectOrProxy = async (
          code: string
        ): Promise<{
          rows: Array<Record<string, unknown>>;
          totalPaginas: number;
          totalRegistros: number;
        }> => {
          const baseUrl = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${dataIniParam}&dataFinal=${dataFimParam}&codigoModalidadeContratacao=${encodeURIComponent(
            code
          )}${ufParam}&pagina=${targetPage}&tamanhoPagina=${radarPageSize}`;
          const urlCandidates =
            munVal && ufVal !== "TODOS"
              ? [`${baseUrl}&codigoMunicipioIbge=${encodeURIComponent(munVal.ibge)}`, baseUrl]
              : [baseUrl];

          let lastStatus = 0;
          for (const pncpUrl of urlCandidates) {
            try {
              const direct = await fetch(pncpUrl, {
                headers: { Accept: "application/json" },
                signal: overrides?.signal,
              });
              if (direct.ok) {
                const payload = (await direct.json()) as {
                  data?: Array<Record<string, unknown>>;
                  totalPaginas?: number;
                  totalRegistros?: number;
                };
                if (Array.isArray(payload.data)) {
                  return {
                    rows: payload.data,
                    totalPaginas: Number(payload.totalPaginas) || 1,
                    totalRegistros: Number(payload.totalRegistros) || payload.data.length,
                  };
                }
              } else {
                lastStatus = direct.status;
                continue;
              }
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") throw err;
            }

            try {
              const proxiedUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(pncpUrl)}`;
              const proxyRes = await fetch(proxiedUrl, {
                headers: { Accept: "application/json" },
                signal: overrides?.signal,
              });
              if (proxyRes.ok) {
                const payload = (await proxyRes.json()) as {
                  data?: Array<Record<string, unknown>>;
                  totalPaginas?: number;
                  totalRegistros?: number;
                };
                if (Array.isArray(payload.data)) {
                  return {
                    rows: payload.data,
                    totalPaginas: Number(payload.totalPaginas) || 1,
                    totalRegistros: Number(payload.totalRegistros) || payload.data.length,
                  };
                }
              } else {
                lastStatus = proxyRes.status;
              }
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") throw err;
            }
          }
          throw new Error(`PNCP / Proxy retornou status ${lastStatus || "desconhecido"}`);
        };

        const settled = await Promise.allSettled(
          modCodes.map((c) => fetchPncpDirectOrProxy(c))
        );
        if (overrides?.signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        if (settled.every((r) => r.status === "rejected")) {
          throw new Error("API pública PNCP temporariamente indisponível");
        }

        const rawRows: Array<Record<string, unknown>> = [];
        const seen = new Set<string>();
        let maxTotalPages = 1;
        let sumTotalRecords = 0;
        for (const r of settled) {
          if (r.status === "fulfilled") {
            maxTotalPages = Math.max(maxTotalPages, r.value.totalPaginas || 1);
            sumTotalRecords += r.value.totalRegistros || 0;
            for (const row of r.value.rows) {
              const key = String(
                row.numeroControlePNCP || `${row.anoCompra}-${row.sequencialCompra}`
              );
              if (!seen.has(key)) {
                seen.add(key);
                rawRows.push(row);
              }
            }
          }
        }

        const liveMapped: RadarOpportunity[] = rawRows
          .filter((c) => {
            const val = Number(c.valorTotalEstimado) || 0;
            if (parsedMin !== null && val < parsedMin) return false;
            if (parsedMax !== null && val > parsedMax) return false;
            return true;
          })
          .map((c, idx) => {
            const orgaoEntidade = (c.orgaoEntidade as Record<string, unknown>) || {};
            const unidadeOrgao = (c.unidadeOrgao as Record<string, unknown>) || {};
            const obj = String(c.objetoCompra || "Aquisição de materiais.");
            const cnpj = String(orgaoEntidade.cnpj || "");
            const ano = Number(c.anoCompra) || 2026;
            const seq = Number(c.sequencialCompra) || idx + 1;
            const numControle = String(c.numeroControlePNCP || `${cnpj}-1-${seq}/${ano}`);
            const safeOrigin = sanitizeHttpUrl(String(c.linkSistemaOrigem || "")) || undefined;
            return {
              id: String(c.numeroControlePNCP || `pncp-${idx}`),
              numeroControlePNCP: numControle,
              cnpjOrgao: cnpj,
              anoCompra: ano,
              sequencialCompra: seq,
              orgao: String(orgaoEntidade.razaoSocial || "Órgão Público"),
              uf: String(unidadeOrgao.ufSigla || (ufVal !== "TODOS" ? ufVal : "BR")),
              municipio: String(unidadeOrgao.municipioNome || "Município"),
              unidadeCodigo: String(unidadeOrgao.codigoUnidade || ""),
              unidadeNome: String(unidadeOrgao.nomeUnidade || ""),
              portal: detectClientPortal(c),
              modalidade: String(c.modalidadeNome || "Dispensa Eletrônica"),
              situacaoCompra: String(c.situacaoCompraNome || ""),
              sistemaOrigemNome: String(c.sistemaOrigemNome || c.usuarioNome || ""),
              objeto: obj,
              informacaoComplementar: String(c.informacaoComplementar || ""),
              categoria: classifyClientCategory(obj),
              valorEstimado: Number(c.valorTotalEstimado) || 0,
              dataPublicacaoPncp: c.dataPublicacaoPncp
                ? String(c.dataPublicacaoPncp)
                : undefined,
              dataAberturaProposta: c.dataAberturaProposta
                ? String(c.dataAberturaProposta)
                : undefined,
              dataEncerramento: c.dataEncerramentoProposta
                ? String(c.dataEncerramentoProposta)
                : new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
              linkPncp: buildExactPncpUrl(numControle, cnpj, ano, seq),
              linkSistemaOrigem: safeOrigin,
              itensSugeridos: [],
            };
          })
          .filter((item) => {
            const matchPortal = portalVal === "TODOS" || item.portal === portalVal;
            const matchNiche = nicheVal === "TODOS" || item.categoria === nicheVal;
            const matchKw = !kwVal || item.objeto.toLowerCase().includes(kwVal);
            const matchOrgao =
              !orgaoVal ||
              item.orgao.toLowerCase().includes(orgaoVal) ||
              item.cnpjOrgao.toLowerCase().includes(orgaoVal) ||
              (item.unidadeNome || "").toLowerCase().includes(orgaoVal);
            return (
              matchPortal &&
              matchNiche &&
              matchKw &&
              matchOrgao &&
              matchUasgCode(item.unidadeCodigo) &&
              matchCity(item.municipio)
            );
          });

        const dedupedLive = deduplicateOpportunities(liveMapped);
        const finalTotalRecords = Math.max(dedupedLive.length, sumTotalRecords);
        setRadarPage(targetPage);
        setRadarTotalPages(maxTotalPages);
        setRadarTotalRecords(finalTotalRecords);
        setRadarApiSource("API Pública PNCP (Consulta Direta)");
        setLastConsultedAt(new Date().toISOString());

        if (appendMode) {
          setRadarOpportunities((prev) => deduplicateOpportunities([...prev, ...dedupedLive]));
          setRadarStatusBanner({
            mode: "live",
            text: `Conectado ao vivo ao PNCP • Página ${targetPage}/${maxTotalPages} incorporada`,
          });
        } else {
          const freshIds = markRadarSeenAndComputeNew(dedupedLive);
          const alertInfo = triggerNewOpportunityAlerts(dedupedLive, freshIds);
          const bannerText = `Conectado ao vivo ao PNCP • Página ${targetPage}/${maxTotalPages} • ${dedupedLive.length} oportunidade(s)${
            freshIds.length > 0 ? ` • ${freshIds.length} NOVO(s)` : ""
          }`;
          radarCacheRef.current.set(cacheKey, {
            opportunities: dedupedLive,
            totalPages: maxTotalPages,
            totalRecords: finalTotalRecords,
            mode: "live",
            text: bannerText,
          });
          setRadarOpportunities(dedupedLive);
          setRadarStatusBanner({ mode: "live", text: bannerText });
          if (!overrides?.silent || alertInfo.shouldToast) {
            showToast(
              alertInfo.notifyCount > 0
                ? `${alertInfo.notifyCount} nova(s) oportunidade(s) encontrada(s) no PNCP!`
                : dedupedLive.length > 0
                  ? `${dedupedLive.length} oportunidades reais carregadas do PNCP (pág. ${targetPage}/${maxTotalPages})!`
                  : "Busca concluída: 0 oportunidades compatíveis com os filtros informados.",
              dedupedLive.length > 0 ? "success" : "info"
            );
          }
        }
        return {
          totalPages: maxTotalPages,
          totalRecords: finalTotalRecords,
          fetchedCount: dedupedLive.length,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return {
            totalPages: radarTotalPages,
            totalRecords: radarTotalRecords,
            fetchedCount: 0,
          };
        }
        if (!appendMode) {
          const filtered = deduplicateOpportunities(
            INITIAL_RADAR_OPPORTUNITIES.filter((op) => {
              const matchMin = parsedMin === null || op.valorEstimado >= parsedMin;
              const matchMax = parsedMax === null || op.valorEstimado <= parsedMax;
              const matchUf = ufVal === "TODOS" || op.uf === ufVal;
              const matchPortal = portalVal === "TODOS" || op.portal === portalVal;
              const matchNiche = nicheVal === "TODOS" || op.categoria === nicheVal;
              const matchKw = !kwVal || op.objeto.toLowerCase().includes(kwVal);
              const matchOrgao =
                !orgaoVal ||
                op.orgao.toLowerCase().includes(orgaoVal) ||
                op.cnpjOrgao.toLowerCase().includes(orgaoVal);
              return (
                matchMin &&
                matchMax &&
                matchUf &&
                matchPortal &&
                matchNiche &&
                matchKw &&
                matchOrgao &&
                matchUasgCode(op.unidadeCodigo) &&
                matchCity(op.municipio)
              );
            })
          );
          markRadarSeenAndComputeNew(filtered);
          setRadarPage(1);
          setRadarTotalPages(1);
          setRadarTotalRecords(filtered.length);
          setRadarOpportunities(filtered);
          setRadarApiSource("Base de Contingência Local (API PNCP instável)");
          setLastConsultedAt(new Date().toISOString());
          const rangeLabel =
            parsedMin !== null || parsedMax !== null
              ? ` (${parsedMin !== null ? `mín ${formatCurrency(parsedMin)}` : "sem mínimo"} até ${
                  parsedMax !== null ? formatCurrency(parsedMax) : "sem máximo"
                })`
              : " (sem restrição de valor)";
          setRadarStatusBanner({
            mode: "fallback",
            text: `Contingência Local Ativa (API PNCP instável) — ${filtered.length} oportunidade(s) compatível(is)${rangeLabel}`,
          });
          if (!overrides?.silent) {
            showToast(
              `API PNCP instável no momento. Exibindo ${filtered.length} oportunidades da base de contingência.`,
              "info"
            );
          }
        }
        return { totalPages: 1, totalRecords: 0, fetchedCount: 0 };
      } finally {
        if (localAbortController && radarAbortRef.current === localAbortController) {
          radarAbortRef.current = null;
        }
        setRadarLoading(false);
      }
    },
    [
      apiFetch,
      inventory,
      markRadarSeenAndComputeNew,
      portalFees,
      radarAlertHighMatchOnly,
      radarAlertSound,
      radarKeyword,
      radarKeywords,
      radarMaxVal,
      radarMinVal,
      radarModalidade,
      radarMunicipio,
      radarNiche,
      radarOrgao,
      radarPortalFilter,
      radarPubEnd,
      radarPubStart,
      radarTotalPages,
      radarTotalRecords,
      radarUasg,
      radarUf,
      resolveUasgInfo,
      showToast,
      suppliers,
    ]
  );

  const handleRadarGoToPage = (targetPage: number) => {
    const safePage = Math.max(1, Math.min(targetPage, Math.max(1, radarTotalPages)));
    void handleSearchPNCP({ page: safePage, useCache: true });
  };

  const handleRadarLoadMore = () => {
    if (radarPage >= radarTotalPages || radarLoading) return;
    void handleSearchPNCP({ page: radarPage + 1, appendMode: true, silent: true });
  };

  const handleCancelBatchLoad = () => {
    if (radarAbortRef.current) {
      radarAbortRef.current.abort();
      radarAbortRef.current = null;
    }
    setBatchLoadingProgress(null);
    showToast("Carregamento em lote cancelado.", "info");
  };

  const handleRadarLoadAll = async () => {
    if (radarLoading || batchLoadingProgress) return;
    const maxPagesToLoad = Math.min(20, Math.max(1, radarTotalPages));
    if (radarPage >= maxPagesToLoad) {
      showToast("Todas as páginas disponíveis (até 20 págs.) já foram carregadas.", "info");
      return;
    }
    if (radarAbortRef.current) {
      radarAbortRef.current.abort();
    }
    const controller = new AbortController();
    radarAbortRef.current = controller;
    const startPage = radarPage + 1;
    const pages: number[] = [];
    for (let p = startPage; p <= maxPagesToLoad; p += 1) pages.push(p);
    const totalToFetch = pages.length;
    setBatchLoadingProgress({ current: 0, total: totalToFetch });

    const sleepPage = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        if (controller.signal.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        const t = setTimeout(resolve, ms);
        controller.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true }
        );
      });

    let completed = 0;
    let failed = 0;
    try {
      let cursor = 0;
      const runBatchWorker = async () => {
        while (cursor < pages.length && !controller.signal.aborted) {
          const idx = cursor;
          cursor += 1;
          const p = pages[idx];
          if (idx > 0) await sleepPage(150);
          if (controller.signal.aborted) break;
          let ok = false;
          for (let attempt = 1; attempt <= 3 && !ok; attempt += 1) {
            try {
              const res = await handleSearchPNCP({
                page: p,
                appendMode: true,
                silent: true,
                signal: controller.signal,
              });
              if (res && res.fetchedCount >= 0) ok = true;
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") throw err;
              if (attempt < 3) await sleepPage(300 * attempt);
            }
          }
          if (!ok) failed += 1;
          completed += 1;
          setBatchLoadingProgress({ current: completed, total: totalToFetch });
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, pages.length) }, () => runBatchWorker()));
      if (!controller.signal.aborted) {
        if (failed > 0) {
          showToast(
            `Carregamento parcial até pág. ${maxPagesToLoad}: ${failed} pág(s) falharam temporariamente; dados coletados preservados.`,
            "info"
          );
        } else {
          showToast(`Carregamento em lote concluído até a página ${maxPagesToLoad}!`);
        }
      }
    } finally {
      if (radarAbortRef.current === controller) {
        radarAbortRef.current = null;
      }
      setBatchLoadingProgress(null);
    }
  };

  const handleSearchPncpRef = useRef(handleSearchPNCP);
  handleSearchPncpRef.current = handleSearchPNCP;

  useEffect(() => {
    if (autoRefreshMinutes <= 0 || showAuthScreen) {
      setNextScanSecondsLeft(0);
      return;
    }
    const intervalSeconds = autoRefreshMinutes * 60;
    setNextScanSecondsLeft(intervalSeconds);
    const timer = setInterval(() => {
      setNextScanSecondsLeft((prev) => {
        if (prev <= 1) {
          void handleSearchPncpRef.current({ silent: true, page: 1 });
          return intervalSeconds;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [autoRefreshMinutes, showAuthScreen]);

  const handleMonitorUasg = async (codigoRaw: string) => {
    const clean = codigoRaw.replace(/\D/g, "").trim();
    if (!clean) {
      showToast("Informe o código numérico da UASG para monitorar.", "info");
      return;
    }
    const normalizedClean = clean.replace(/^0+/, "") || clean;
    const existing = radarWatchlists.find(
      (w) =>
        w.uasg &&
        (w.uasg.replace(/\D/g, "").replace(/^0+/, "") || w.uasg.replace(/\D/g, "")) ===
          normalizedClean
    );
    if (existing) {
      showToast(`UASG ${clean} já está na sua lista de monitoramento.`, "info");
      return;
    }
    const uasgInfoKey = uasgInfo?.codigo
      ? uasgInfo.codigo.replace(/\D/g, "").replace(/^0+/, "") || uasgInfo.codigo
      : "";
    let resolvedName = uasgInfoKey === normalizedClean ? uasgInfo?.nome || "" : "";
    if (!resolvedName) {
      try {
        const info = await resolveUasgInfo(clean);
        if (info?.nome) resolvedName = info.nome;
      } catch {
        // segue com código
      }
    }
    const wl: RadarWatchlist = {
      id: `wl-uasg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      nome: resolvedName ? `UASG ${clean} — ${resolvedName.slice(0, 32)}` : `UASG ${clean}`,
      uf: "TODOS",
      modalidade: radarModalidade || "TODOS",
      portal: "TODOS",
      niche: "TODOS",
      keyword: "",
      orgao: "",
      uasg: clean,
      minVal: "",
      maxVal: "",
      deadlineFilter: "TODAS",
      boletimDiarioAtivo: true,
      criadoEm: new Date().toISOString(),
    };
    setRadarWatchlists((prev) => {
      const next = [wl, ...prev];
      writeTenantLocalJson("nexlic_radar_watchlists_v1", next, activeEmpresaId);
      if (supabaseUserIdRef.current) {
        void upsertRadarWatchlistsInSupabase(next).catch(() => {});
        void upsertEmpresaConfigPatchInSupabase({ radar_watchlists: next }).catch(() => {});
      }
      return next;
    });
    logAudit(
      "Radar • UASG",
      `Adicionou UASG ${clean}${resolvedName ? ` (${resolvedName})` : ""} ao monitoramento.`,
      {
        modulo: "Licitações",
        operacao: "CREATE",
        registro_id: clean,
      }
    );
    showToast(`UASG ${clean} adicionada ao monitoramento!`);
  };

  const handleFilterByUasg = (codigoRaw: string) => {
    const clean = codigoRaw.replace(/\D/g, "").trim();
    if (!clean) return;
    radarCacheRef.current.clear();
    setRadarUasg(clean);
    setRadarOrgao("");
    setRadarUf("TODOS");
    setRadarMunicipio(null);
    setRadarPage(1);
    const eIso = todayLocalISO();
    const sIso = addLocalDays(eIso, -30);
    setRadarPubStart(sIso);
    setRadarPubEnd(eIso);
    void handleSearchPNCP({
      uasg: clean,
      orgao: "",
      uf: "TODOS",
      municipio: null,
      pubStart: sIso,
      pubEnd: eIso,
      page: 1,
    });
  };

  const handleSearchMyUasgs = async () => {
    const monitored = radarWatchlists
      .map((w) => (w.uasg || "").replace(/\D/g, "").trim())
      .filter(Boolean);
    const uniqueCodes = Array.from(new Set(monitored));
    if (uniqueCodes.length === 0) {
      showToast("Nenhuma UASG monitorada salva ainda.", "info");
      return;
    }
    if (radarAbortRef.current) {
      radarAbortRef.current.abort();
    }
    const controller = new AbortController();
    radarAbortRef.current = controller;
    setRadarLoading(true);
    const todayIso = todayLocalISO();
    const sIso = radarPubStart || addLocalDays(todayIso, -30);
    const eIso = radarPubEnd || todayIso;
    const collected: RadarOpportunity[] = [];
    let completed = 0;
    let failedCount = 0;
    const sleepUasg = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        if (controller.signal.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        const t = setTimeout(resolve, ms);
        controller.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true }
        );
      });

    try {
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < uniqueCodes.length && !controller.signal.aborted) {
          const idx = cursor;
          cursor += 1;
          const code = uniqueCodes[idx];
          if (idx > 0) await sleepUasg(150);
          if (controller.signal.aborted) break;
          let success = false;
          for (let attempt = 1; attempt <= 3 && !success; attempt += 1) {
            try {
              const info = await resolveUasgInfo(code, controller.signal);
              const codeStripped = code.replace(/^0+/, "");
              const qs = new URLSearchParams({
                uf: info?.uf || "TODOS",
                modalidade: radarModalidade || "TODOS",
                portal: radarPortalFilter,
                niche: radarNiche,
                keyword: radarKeyword,
                uasg: code,
                dataInicial: sIso.replace(/-/g, ""),
                dataFinal: eIso.replace(/-/g, ""),
                pagina: "1",
                tamanhoPagina: String(radarPageSize),
              });
              if (info?.cnpj) qs.set("cnpjOrgao", info.cnpj);
              const res = await apiFetch(`/api/pncp/opportunities?${qs.toString()}`, {
                signal: controller.signal,
              });
              const parsed = await safeParseApiResponse<{
                source?: string;
                opportunities?: RadarOpportunity[];
              }>(res, { defaultError: "Falha ao buscar UASGs monitoradas." });
              if (Array.isArray(parsed.opportunities)) {
                for (const op of parsed.opportunities) {
                  const c = String(op.unidadeCodigo || "")
                    .replace(/\D/g, "")
                    .replace(/^0+/, "");
                  if (c === codeStripped) collected.push(op);
                }
              }
              success = true;
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") throw err;
              if (attempt < 3) await sleepUasg(300 * attempt);
            }
          }
          if (!success) failedCount += 1;
          completed += 1;
          setBatchLoadingProgress({ current: completed, total: uniqueCodes.length });
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, uniqueCodes.length) }, () => runWorker()));
      const deduped = deduplicateOpportunities(collected);
      setRadarPage(1);
      setRadarTotalPages(1);
      setRadarTotalRecords(deduped.length);
      setRadarOpportunities(deduped);
      const partialNote =
        failedCount > 0 ? ` (${failedCount} UASG(s) falharam temporariamente)` : "";
      const bannerText = `Minhas UASGs (${uniqueCodes.join(
        ", "
      )}): ${deduped.length} oportunidade(s) encontradas sem duplicatas${partialNote}.`;
      setRadarStatusBanner({ mode: failedCount > 0 ? "fallback" : "live", text: bannerText });
      showToast(bannerText, failedCount > 0 ? "info" : deduped.length > 0 ? "success" : "info");
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        const deduped = deduplicateOpportunities(collected);
        if (deduped.length > 0) {
          setRadarOpportunities(deduped);
          const msg = `Exibindo ${deduped.length} oportunidade(s) parciais de Minhas UASGs (${
            err instanceof Error ? err.message : "falha temporária"
          }).`;
          setRadarStatusBanner({ mode: "fallback", text: msg });
          showToast(msg, "info");
        } else {
          showToast(
            err instanceof Error ? err.message : "Erro ao buscar nas UASGs monitoradas.",
            "error"
          );
        }
      }
    } finally {
      if (radarAbortRef.current === controller) {
        radarAbortRef.current = null;
      }
      setBatchLoadingProgress(null);
      setRadarLoading(false);
    }
  };

  const handleClearRadarFilters = () => {
    if (radarAbortRef.current) {
      radarAbortRef.current.abort();
      radarAbortRef.current = null;
    }
    setBatchLoadingProgress(null);
    radarCacheRef.current.clear();
    setRadarMinVal("");
    setRadarMaxVal("");
    setRadarUf("TODOS");
    setRadarMunicipio(null);
    setRadarPortalFilter("TODOS");
    setRadarModalidade("8");
    setRadarNiche("TODOS");
    setRadarKeyword("");
    setRadarOrgao("");
    setRadarUasg("");
    setUasgInfo(null);
    setUasgLookupError("");
    setUasgScanSummary(null);
    setRadarPubStart("");
    setRadarPubEnd("");
    setRadarDeadlineFilter("TODAS");
    setRadarCnaeFilter("");
    setOnlyNewMatches(false);
    setRadarPage(1);
    void handleSearchPNCP({
      minVal: "",
      maxVal: "",
      uf: "TODOS",
      municipio: null,
      portal: "TODOS",
      modalidade: "8",
      niche: "TODOS",
      keyword: "",
      orgao: "",
      uasg: "",
      pubStart: "",
      pubEnd: "",
      page: 1,
    });
  };

  const handleApplyRadarWatchlist = (wl: RadarWatchlist) => {
    radarCacheRef.current.clear();
    setRadarUf(wl.uf);
    setRadarModalidade(wl.modalidade);
    setRadarPortalFilter(wl.portal);
    setRadarNiche(wl.niche);
    setRadarKeyword(wl.keyword);
    setRadarOrgao(wl.orgao);
    setRadarUasg(wl.uasg || "");
    setRadarMinVal(wl.minVal);
    setRadarMaxVal(wl.maxVal);
    setRadarPubStart(wl.pubStart || "");
    setRadarPubEnd(wl.pubEnd || "");
    setRadarDeadlineFilter(wl.deadlineFilter || "TODAS");
    setRadarMunicipio(null);
    setRadarPage(1);
    void handleSearchPNCP({
      uf: wl.uf,
      modalidade: wl.modalidade,
      portal: wl.portal,
      niche: wl.niche,
      keyword: wl.keyword,
      orgao: wl.orgao,
      uasg: wl.uasg || "",
      minVal: wl.minVal,
      maxVal: wl.maxVal,
      pubStart: wl.pubStart || "",
      pubEnd: wl.pubEnd || "",
      municipio: null,
      page: 1,
    });
    showToast(`Watchlist "${wl.nome}" aplicada! Consultando PNCP...`, "info");
  };

  // =========================================================================
  // COMPLIANCE DOCS, STORAGE, RECEITA CNPJ, AUDIT CSV & BACKUP
  // =========================================================================

  const handleExportAuditCSV = (logsToExport?: AuditLog[]) => {
    const dataset = logsToExport && logsToExport.length >= 0 ? logsToExport : auditLogs;
    const csvContent = buildAuditCsv(dataset, formatDate);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Relatorio_Auditoria_NEXLIC_${todayLocalISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    logAudit(
      "Auditoria",
      `Exportou relatório de auditoria em CSV (${dataset.length} registro(s)).`,
      {
        modulo: "Empresa & Usuários",
        operacao: "EXPORT",
        registro_id: `csv-${dataset.length}`,
      }
    );
    showToast(`Relatório de auditoria exportado em CSV (${dataset.length} registros)!`);
  };

  const handleLookupReceitaCnpj = useCallback(
    async (cnpj: string): Promise<ReceitaCnpjData | null> => {
      const clean = cnpj.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
      if (!/^[0-9A-Z]{14}$/.test(clean)) {
        showToast(
          "Informe um CNPJ válido com 14 caracteres para consultar a Receita Federal.",
          "error"
        );
        return null;
      }
      const cnpjFmt = clean.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
      const stamp = new Date().toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });

      // 1) Consulta prioritária via backend Express (/api/receita/cnpj/:cnpj):
      // possui cache (20 min), timeouts independentes e fallback entre 4 provedores sem problemas de CORS.
      let serverUnreachable = false;
      let serverErrorMessage: string | null = null;
      try {
        const res = await apiFetch(`/api/receita/cnpj/${clean}`);
        const body = await safeParseApiResponse<ReceitaCnpjData>(res, {
          requiredFields: ["razaoSocial"],
          defaultError: "Falha ao consultar CNPJ na Receita Federal via servidor.",
        });
        showToast(`Receita Federal: ${body.razaoSocial} (${body.situacaoCadastral})`);
        return body;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        serverErrorMessage = msg || null;
        serverUnreachable =
          msg === AI_SERVER_UNREACHABLE_MSG ||
          /failed to fetch|networkerror|load failed|fora do ar|sem backend/i.test(msg);
      }

      if (!serverUnreachable && serverErrorMessage) {
        showToast(serverErrorMessage, "error");
        return null;
      }

      // 2) Fallback direto no navegador apenas se o servidor Express estiver inacessível (ex.: preview estático)
      const mapOpenData = (d: Record<string, unknown>, fonte: string): ReceitaCnpjData => ({
        cnpj: cnpjFmt,
        razaoSocial: String(d.razao_social || ""),
        nomeFantasia: String(d.nome_fantasia || d.razao_social || ""),
        situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA"),
        dataAbertura: String(d.data_inicio_atividade || ""),
        cnaePrincipal: `${String(d.cnae_fiscal || "")} - ${String(
          d.cnae_fiscal_descricao || ""
        )}`.trim(),
        naturezaJuridica: String(d.natureza_juridica || ""),
        porte: String(d.porte || d.descricao_porte || ""),
        simplesNacional:
          typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
        mei: typeof d.opcao_pelo_mei === "boolean" ? d.opcao_pelo_mei : null,
        logradouro: String(d.logradouro || ""),
        numero: String(d.numero || ""),
        bairro: String(d.bairro || ""),
        municipio: String(d.municipio || ""),
        uf: String(d.uf || ""),
        cep: String(d.cep || ""),
        telefone: String(d.ddd_telefone_1 || ""),
        email: String(d.email || ""),
        socios: Array.isArray(d.qsa)
          ? (d.qsa as Array<Record<string, unknown>>)
              .map((s) => ({
                nome: String(s?.nome_socio || s?.nome || "").trim(),
                qualificacao: s?.qualificacao_socio
                  ? String(s.qualificacao_socio)
                  : undefined,
              }))
              .filter((s) => Boolean(s.nome))
          : [],
        consultadoEm: new Date().toISOString(),
        fonte: `${fonte} • consultado em ${stamp}`,
      });

      const fetchJson = async (url: string, headers?: Record<string, string>) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        try {
          const res = await fetch(url, {
            headers: { Accept: "application/json", ...(headers || {}) },
            signal: controller.signal,
          });
          const raw = await res.text().catch(() => "");
          let body: Record<string, unknown> | null = null;
          try {
            body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
          } catch {
            body = null;
          }
          return { ok: res.ok, status: res.status, body };
        } finally {
          clearTimeout(timer);
        }
      };

      let notFound = false;

      try {
        const r = await fetchJson(`https://brasilapi.com.br/api/cnpj/v1/${clean}`);
        if (r.ok && r.body && r.body.razao_social) {
          const data = mapOpenData(r.body, "Receita Federal (via BrasilAPI)");
          showToast(`Receita Federal: ${data.razaoSocial} (${data.situacaoCadastral})`);
          return data;
        }
        if (r.status === 400 || r.status === 404) notFound = true;
      } catch {
        // fallback next
      }

      try {
        const r = await fetchJson(`https://minhareceita.org/${clean}`);
        if (r.ok && r.body && r.body.razao_social) {
          const data = mapOpenData(r.body, "Receita Federal (via Minha Receita)");
          showToast(`Receita Federal: ${data.razaoSocial} (${data.situacaoCadastral})`);
          return data;
        }
        if (r.status === 400 || r.status === 404) notFound = true;
      } catch {
        // fallback next
      }

      if (/^\d{14}$/.test(clean)) {
        try {
          const r = await fetchJson(`https://publica.cnpj.ws/cnpj/${clean}`);
          if (r.ok && r.body && r.body.razao_social) {
            const est = (r.body.estabelecimento as Record<string, unknown>) || {};
            const atv = (est.atividade_principal as Record<string, unknown>) || {};
            const nat = (r.body.natureza_juridica as Record<string, unknown>) || {};
            const porteObj = (r.body.porte as Record<string, unknown>) || {};
            const cidadeObj = (est.cidade as Record<string, unknown>) || {};
            const estadoObj = (est.estado as Record<string, unknown>) || {};
            const data: ReceitaCnpjData = {
              cnpj: cnpjFmt,
              razaoSocial: String(r.body.razao_social || ""),
              nomeFantasia: String(est.nome_fantasia || r.body.razao_social || ""),
              situacaoCadastral: String(est.situacao_cadastral || "DESCONHECIDA"),
              dataAbertura: String(est.data_inicio_atividade || ""),
              cnaePrincipal: `${String(atv.subclasse || atv.id || "")} - ${String(atv.descricao || "")}`.trim(),
              naturezaJuridica: String(nat.descricao || ""),
              porte: String(porteObj.descricao || ""),
              simplesNacional: null,
              mei: null,
              logradouro: `${String(est.tipo_logradouro || "")} ${String(est.logradouro || "")}`.trim(),
              numero: String(est.numero || ""),
              bairro: String(est.bairro || ""),
              municipio: String(cidadeObj.nome || ""),
              uf: String(estadoObj.sigla || ""),
              cep: String(est.cep || ""),
              telefone: String(est.telefone1 || ""),
              email: String(est.email || ""),
              socios: [],
              consultadoEm: new Date().toISOString(),
              fonte: `Receita Federal (via CNPJ.ws) • consultado em ${stamp}`,
            };
            showToast(`Receita Federal: ${data.razaoSocial} (${data.situacaoCadastral})`);
            return data;
          }
          if (r.status === 400 || r.status === 404) notFound = true;
        } catch {
          // ignore
        }
      }

      showToast(
        notFound
          ? "CNPJ não encontrado na base aberta da Receita Federal. Confira os caracteres."
          : serverErrorMessage ||
              "Não foi possível consultar a Receita agora (serviço instável ou sem internet). Tente novamente em instantes.",
        "error"
      );
      return null;
    },
    [apiFetch, showToast]
  );

  const handleUpdateComplianceValidity = (docId: string, validade: string) => {
    const existing = complianceDocs.find((d) => d.id === docId);
    const updated: ComplianceDoc | undefined = existing ? { ...existing, validade } : undefined;
    setComplianceDocs((prev) => prev.map((d) => (d.id === docId ? { ...d, validade } : d)));
    if (supabaseUserIdRef.current && updated) {
      void upsertCertidaoInSupabase(updated).catch(() => {});
    }
  };

  const handleUpdateComplianceEmission = (docId: string, emissao: string) => {
    const existing = complianceDocs.find((d) => d.id === docId);
    const updated: ComplianceDoc | undefined = existing ? { ...existing, emissao } : undefined;
    setComplianceDocs((prev) => prev.map((d) => (d.id === docId ? { ...d, emissao } : d)));
    if (supabaseUserIdRef.current && updated) {
      void upsertCertidaoInSupabase(updated).catch(() => {});
    }
  };

  const handleUpdateComplianceCategory = (
    docId: string,
    categoria: ComplianceDocCategory
  ) => {
    const existing = complianceDocs.find((d) => d.id === docId);
    const updated: ComplianceDoc | undefined = existing ? { ...existing, categoria } : undefined;
    setComplianceDocs((prev) => prev.map((d) => (d.id === docId ? { ...d, categoria } : d)));
    if (supabaseUserIdRef.current && updated) {
      void upsertCertidaoInSupabase(updated).catch(() => {});
    }
    showToast(`Categoria atualizada para "${categoria}".`);
  };

  const handleDeleteComplianceDoc = (docId: string) => {
    const target = complianceDocs.find((d) => d.id === docId);
    setComplianceDocs((prev) =>
      ensureMandatoryComplianceDocs(prev.filter((d) => d.id !== docId))
    );
    if (supabaseUserIdRef.current) {
      void deleteCertidaoInSupabase(docId).catch(() => {});
    }
    logAudit(
      "Cofre de Habilitação",
      `Removeu o documento "${target?.nome || docId}" do cofre.`,
      {
        modulo: "Documentação",
        operacao: "DELETE",
        registro_id: docId,
        antes: target
          ? { nome: target.nome, categoria: target.categoria, validade: target.validade }
          : null,
        depois: null,
      }
    );
    showToast("Documento removido.", "info");
  };

  const handleAttachAndReadComplianceDoc = async (
    docId: string | null,
    file: File,
    categoria?: ComplianceDocCategory
  ): Promise<void> => {
    if (file.size > 10 * 1024 * 1024) {
      showToast("Arquivo muito grande. Selecione um documento de até 10 MB.", "error");
      return;
    }

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Falha ao ler arquivo."));
        reader.readAsDataURL(file);
      });

      let uploadedStoragePath: string | undefined;
      if (supabaseUserIdRef.current) {
        try {
          const up = await uploadDocumentToSupabaseStorage(
            file,
            `habilitacao/${docId || "novo"}`
          );
          uploadedStoragePath = up.path;
        } catch {
          // Segue sem storage se bucket ausente
        }
      }

      const targetDoc = docId ? complianceDocs.find((d) => d.id === docId) : undefined;
      const mimeType =
        file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png");

      type AiCompliancePayload = {
        nome?: string;
        orgaoEmissor?: string;
        emissao?: string;
        validade?: string;
        codigoAutenticacao?: string;
        observacao?: string;
      };
      let aiData: AiCompliancePayload | null = null;
      let aiSkippedReason: string | null = null;

      try {
        const res = await apiFetch("/api/read-compliance-doc", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileBase64: dataUrl,
            mimeType,
            fileName: file.name,
            docName: targetDoc?.nome,
          }),
        });
        aiData = await safeParseApiResponse<AiCompliancePayload>(res, {
          defaultError: "Leitura automática por IA indisponível neste servidor.",
        });
      } catch (aiErr) {
        aiSkippedReason =
          aiErr instanceof Error && aiErr.message
            ? aiErr.message
            : "anexado sem leitura automática por IA";
      }

      const todayIso = todayLocalISO();

      if (docId && targetDoc) {
        const updatedDoc: ComplianceDoc = {
          ...targetDoc,
          categoria: categoria || targetDoc.categoria || "Certidões Negativas",
          emissao: aiData?.emissao || targetDoc.emissao || todayIso,
          validade: aiData?.validade || targetDoc.validade,
          orgaoEmissor: aiData?.orgaoEmissor || targetDoc.orgaoEmissor,
          arquivoNome: file.name,
          arquivoDataUrl: dataUrl,
          arquivoPath: uploadedStoragePath || targetDoc.arquivoPath,
          codigoAutenticacao: aiData?.codigoAutenticacao || targetDoc.codigoAutenticacao,
          observacaoLeitura:
            aiData?.observacao ||
            (aiSkippedReason ? `Anexado (${aiSkippedReason}).` : "Arquivo anexado."),
        };
        setComplianceDocs((prev) =>
          ensureMandatoryComplianceDocs(prev.map((d) => (d.id === docId ? updatedDoc : d)))
        );
        if (supabaseUserIdRef.current) {
          await upsertCertidaoInSupabase(updatedDoc).catch(() => {});
        }
        logAudit(
          "Documentos",
          `Anexou ${file.name} em "${targetDoc.nome}"${
            updatedDoc.validade ? ` (validade: ${updatedDoc.validade})` : ""
          }.`,
          { modulo: "Documentação", operacao: "UPDATE", registro_id: docId }
        );
        showToast(
          aiData?.validade
            ? `Documento lido e salvo! Validade: ${aiData.validade}`
            : `Documento "${file.name}" anexado e salvo${
                uploadedStoragePath ? " na nuvem" : ""
              }!`
        );
      } else {
        const newDoc: ComplianceDoc = {
          id: `doc-${Date.now()}`,
          nome: aiData?.nome || file.name,
          categoria: categoria || "Certidões Negativas",
          orgaoEmissor: aiData?.orgaoEmissor || "Órgão Emissor",
          emissao: aiData?.emissao || todayIso,
          validade: aiData?.validade || "",
          arquivoNome: file.name,
          arquivoDataUrl: dataUrl,
          arquivoPath: uploadedStoragePath,
          codigoAutenticacao: aiData?.codigoAutenticacao || "",
          observacaoLeitura:
            aiData?.observacao ||
            (aiSkippedReason ? `Anexado (${aiSkippedReason}).` : "Arquivo anexado."),
        };
        setComplianceDocs((prev) => ensureMandatoryComplianceDocs([newDoc, ...prev]));
        if (supabaseUserIdRef.current) {
          await upsertCertidaoInSupabase(newDoc).catch(() => {});
        }
        logAudit(
          "Documentos",
          `Adicionou documento "${newDoc.nome}" (${newDoc.categoria})${
            newDoc.validade ? ` com validade ${newDoc.validade}` : ""
          }.`,
          { modulo: "Documentação", operacao: "CREATE", registro_id: newDoc.id }
        );
        showToast(
          aiData?.validade
            ? `Documento lido e salvo! Validade: ${aiData.validade}`
            : `Documento "${newDoc.nome}" salvo com sucesso!`
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erro ao anexar documento.", "error");
    }
  };

  const handleDownloadStorageFile = useCallback(
    async (storagePath: string, fileName?: string) => {
      try {
        await downloadDocumentFromSupabaseStorage(storagePath, fileName);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : "Erro ao baixar arquivo do Supabase Storage.",
          "error"
        );
      }
    },
    [showToast]
  );

  const handlePreviewStorageFile = useCallback(
    async (storagePath: string): Promise<{ url: string; mimeType: string }> => {
      return await fetchStoragePreviewObjectUrl(storagePath);
    },
    []
  );

  const handleExtractEditalRequirements = useCallback(
    async (tender: Tender, editalText?: string, pdfBase64?: string): Promise<void> => {
      if (!editalText?.trim() && !pdfBase64) {
        if (tender.exigenciasEdital && tender.exigenciasEdital.length > 0) {
          showToast(
            `Reutilizando ${tender.exigenciasEdital.length} exigência(s) já extraída(s) deste edital (sem nova chamada à IA).`,
            "info"
          );
          return;
        }
        const normPregao = tender.numeroPregao.trim().toLowerCase();
        const normOrgao = tender.orgao.trim().toLowerCase();
        const savedAnalysis = offerAnalyses.find(
          (a) =>
            (a.importedTenderId === tender.id ||
              (Boolean(a.numeroPregao) &&
                a.numeroPregao!.trim().toLowerCase() === normPregao &&
                a.orgao.trim().toLowerCase() === normOrgao)) &&
            Array.isArray(a.exigencias) &&
            a.exigencias.length > 0
        );
        if (savedAnalysis) {
          const mapped: TenderRequirement[] = savedAnalysis.exigencias.map((ex, idx) => ({
            id: `req-reused-${Date.now()}-${idx}`,
            categoria: ex.categoria,
            titulo: ex.titulo,
            descricao: ex.descricao,
            obrigatorio: ex.obrigatorio,
            documentoSugeridoId: ex.documentoSugeridoId,
          }));
          handleUpdateTenderRequirements(tender.id, mapped);
          logAudit(
            tender.numeroPregao,
            `Reutilizou ${mapped.length} exigência(s) já salva(s) do Analisador de Ofertas (sem chamar IA).`,
            { modulo: "Licitações", operacao: "UPDATE", registro_id: tender.id }
          );
          showToast(
            `Reutilizando ${mapped.length} exigência(s) já extraída(s) deste edital (sem nova chamada à IA).`,
            "info"
          );
          return;
        }
      }

      try {
        if (editalText?.trim() || pdfBase64 || tender.objeto) {
          const res = await apiFetch("/api/tender/extract-requirements", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              editalText,
              pdfBase64,
              objeto: tender.objeto,
              orgao: tender.orgao,
              numeroPregao: tender.numeroPregao,
            }),
          });
          const data = await safeParseApiResponse<{ exigencias?: TenderRequirement[] }>(res, {
            requiredFields: ["exigencias"],
            defaultError: "Não foi possível extrair exigências do edital.",
          });
          if (Array.isArray(data.exigencias) && data.exigencias.length > 0) {
            handleUpdateTenderRequirements(tender.id, data.exigencias);
            logAudit(
              tender.numeroPregao,
              `Extraiu ${data.exigencias.length} exigência(s) de habilitação do edital via IA.`,
              { modulo: "Licitações", operacao: "UPDATE", registro_id: tender.id }
            );
            showToast(`${data.exigencias.length} exigências extraídas do edital!`);
            return;
          }
        }
        const fallbackReqs = getDefaultLei14133Requirements();
        handleUpdateTenderRequirements(tender.id, fallbackReqs);
        showToast("Checklist padrão Lei 14.133/2021 carregado.", "info");
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro ao extrair exigências do edital.",
          "error"
        );
      }
    },
    [apiFetch, handleUpdateTenderRequirements, logAudit, offerAnalyses, showToast]
  );

  // Daily Digest
  const digestUserKey = supabaseUser?.id || authUser.id || authUser.email || activeRole;

  useEffect(() => {
    const enabled = isDailyDigestEnabled(digestUserKey);
    setDailyDigestEnabledState(enabled);
    if (showAuthScreen) return;
    if (!supabaseUser && !authUser.id) return;
    if (dailyDigestCheckedKeysRef.current.has(digestUserKey)) return;
    dailyDigestCheckedKeysRef.current.add(digestUserKey);

    const todayIso = getTodayIsoLocal();
    const lastShown = getDailyDigestLastShown(digestUserKey);
    if (enabled && lastShown !== todayIso) {
      setDailyDigestOpen(true);
    }
  }, [digestUserKey, showAuthScreen, supabaseUser, authUser.id]);

  const dailyDigestPayload = useMemo(
    () =>
      buildDailyDigest({
        activeRole,
        currentUserId: supabaseUser?.id || authUser.id || "",
        currentUserName: currentActorName,
        tenders,
        complianceDocs,
        radarOpportunities,
        radarKeywords,
        watchlists: radarWatchlists,
        expandSynonyms: radarExpandSynonyms,
        newRadarOpportunityIds: newOpportunityIds,
        financeiroLancamentos,
        issuedNfes,
        warranties,
        globalParams,
      }),
    [
      activeRole,
      supabaseUser?.id,
      authUser.id,
      currentActorName,
      tenders,
      complianceDocs,
      radarOpportunities,
      radarKeywords,
      radarWatchlists,
      radarExpandSynonyms,
      newOpportunityIds,
      financeiroLancamentos,
      issuedNfes,
      warranties,
      globalParams,
      teamMentionsRevision,
    ]
  );

  const handleToggleDailyDigestEnabled = (enabled: boolean) => {
    setDailyDigestEnabledState(enabled);
    setDailyDigestEnabled(digestUserKey, enabled);
    showToast(
      enabled
        ? "Resumo diário automático ativado para o 1º login do dia."
        : "Resumo diário automático desativado.",
      "info"
    );
  };

  const handleNavigateDigestItem = (item: DigestActionItem) => {
    if (item.mentionId) {
      markMentionAsRead(item.mentionId);
      setTeamMentionsRevision((v) => v + 1);
    }
    if (item.tenderId) {
      setSelectedTenderId(item.tenderId);
      setBiddingTenderId(item.tenderId);
    }
    if (item.analysisSubTab) {
      setAnalysisSubTab(item.analysisSubTab);
    }
    setActiveTab(item.targetTab);
    setDailyDigestOpen(false);
  };

  // Core ERP Handlers
  const handleCoreAddTask = (
    draft: Omit<CoreTask, "id" | "criadoEm" | "comentarios" | "anexos" | "historico">
  ) => {
    const nowIso = new Date().toISOString();
    const task: CoreTask = {
      ...draft,
      id: `tsk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      comentarios: [],
      anexos: [],
      historico: [
        {
          id: `hist-${Date.now()}`,
          dataHora: nowIso,
          usuario: currentActorName,
          acao: "Tarefa criada na Central de Tarefas",
        },
      ],
      criadoEm: nowIso,
    };
    setCoreTasks((prev) => [task, ...prev]);
    void upsertCoreTaskInSupabase(task);

    if (task.licitacaoId) {
      const targetTender = tendersRef.current.find((t) => t.id === task.licitacaoId);
      if (targetTender) {
        const legacyTask: TenderTask = {
          id: task.id,
          titulo: task.titulo,
          responsavelId: task.responsavelId,
          responsavelNome: task.responsavelNome,
          prazo: task.prazo,
          status: task.status === "bloqueado" ? "a fazer" : task.status,
          criadoPor: task.criadoPor,
          criadoEm: nowIso,
        };
        const nextTasks = [legacyTask, ...(targetTender.tasks || [])];
        const updatedTender = { ...targetTender, tasks: nextTasks };
        setTenders((prev) =>
          prev.map((t) => (t.id === targetTender.id ? updatedTender : t))
        );
        mirrorTenderToSupabase(updatedTender);
      }
    }
    showToast("Tarefa criada e sincronizada!");
  };

  const handleCoreUpdateTask = (
    taskId: string,
    patch: Partial<CoreTask>,
    historyNote?: string
  ) => {
    const nowIso = new Date().toISOString();
    let updatedTask: CoreTask | null = null;
    setCoreTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        updatedTask = {
          ...t,
          ...patch,
          atualizadoEm: nowIso,
          historico: historyNote
            ? [
                {
                  id: `hist-${Date.now()}`,
                  dataHora: nowIso,
                  usuario: currentActorName,
                  acao: historyNote,
                },
                ...t.historico,
              ]
            : t.historico,
        };
        return updatedTask;
      })
    );
    if (updatedTask) {
      const finalTask: CoreTask = updatedTask;
      void upsertCoreTaskInSupabase(finalTask);
      if (finalTask.licitacaoId && patch.status) {
        const targetTender = tendersRef.current.find((t) => t.id === finalTask.licitacaoId);
        if (targetTender?.tasks) {
          const nextTenderTasks = targetTender.tasks.map((lt) =>
            lt.id === finalTask.id
              ? {
                  ...lt,
                  status: finalTask.status === "bloqueado" ? "a fazer" : finalTask.status,
                  concluidoEm: finalTask.concluidoEm,
                }
              : lt
          );
          const merged = { ...targetTender, tasks: nextTenderTasks };
          setTenders((prev) => prev.map((t) => (t.id === targetTender.id ? merged : t)));
          mirrorTenderToSupabase(merged);
        }
      }
    }
  };

  const handleCoreAddTaskComment = (taskId: string, text: string) => {
    const nowIso = new Date().toISOString();
    const comment: TenderComment = {
      id: `cmt-${Date.now()}`,
      autorId: authUser.id || "local",
      autorNome: currentActorName,
      autorPerfil: activeRole,
      texto: text,
      criadoEm: nowIso,
    };
    const existing = coreTasks.find((t) => t.id === taskId);
    if (!existing) return;
    handleCoreUpdateTask(
      taskId,
      { comentarios: [...existing.comentarios, comment] },
      `Comentou: ${text.slice(0, 60)}`
    );
  };

  const handleCoreAddTaskAttachmentMeta = (taskId: string, fileName: string) => {
    const nowIso = new Date().toISOString();
    const att: TenderAttachment = {
      id: `att-${Date.now()}`,
      nome: fileName,
      categoria: "Outros",
      mimeType: "application/octet-stream",
      tamanhoBytes: 0,
      storagePath: `tarefas/${taskId}/${fileName}`,
      enviadoPor: currentActorName,
      enviadoEm: nowIso,
    };
    const existing = coreTasks.find((t) => t.id === taskId);
    if (!existing) return;
    handleCoreUpdateTask(
      taskId,
      { anexos: [...existing.anexos, att] },
      `Anexou referência "${fileName}"`
    );
  };

  const handleCoreDeleteTask = (taskId: string) => {
    setCoreTasks((prev) => prev.filter((t) => t.id !== taskId));
    void deleteCoreTaskInSupabase(taskId);
    showToast("Tarefa removida.", "info");
  };

  const handleCoreMarkNotificationRead = (notifId: string, read = true) => {
    setCoreNotifications((prev) =>
      prev.map((n) => {
        if (n.id !== notifId) return n;
        const next = { ...n, lida: read };
        void upsertCoreNotificationInSupabase(next);
        return next;
      })
    );
  };

  const handleCoreMarkAllNotificationsRead = () => {
    setCoreNotifications((prev) =>
      prev.map((n) => {
        if (n.lida) return n;
        const next = { ...n, lida: true };
        void upsertCoreNotificationInSupabase(next);
        return next;
      })
    );
    showToast("Notificações marcadas como lidas.", "info");
  };

  const handleCoreResolveNotification = (
    notifId: string,
    nota: string,
    responsavelNome?: string,
    prazo?: string
  ) => {
    const nowIso = new Date().toISOString();
    setCoreNotifications((prev) =>
      prev.map((n) => {
        if (n.id !== notifId) return n;
        const next: CoreNotification = {
          ...n,
          lida: true,
          resolvida: true,
          resolvidaPor: currentActorName,
          resolvidaEm: nowIso,
          resolucaoNota: nota,
          responsavelNome: responsavelNome || n.responsavelNome,
          prazo: prazo || n.prazo,
        };
        void upsertCoreNotificationInSupabase(next);
        return next;
      })
    );
    showToast("Notificação resolvida e arquivada no histórico.");
  };

  const handleCoreSaveNotificationPrefs = (next: NotificationChannelPrefs) => {
    setNotificationPrefs(next);
    if (supabaseUser?.id) {
      void upsertNotificationPrefsInSupabase(supabaseUser.id, next);
    }
  };

  const handleCoreToggleMuteTender = (licitacaoId: string) => {
    setNotificationPrefs((prev) => {
      const exists = prev.licitacoesSilenciadas.includes(licitacaoId);
      const next: NotificationChannelPrefs = {
        ...prev,
        licitacoesSilenciadas: exists
          ? prev.licitacoesSilenciadas.filter((x) => x !== licitacaoId)
          : [...prev.licitacoesSilenciadas, licitacaoId],
      };
      if (supabaseUser?.id) {
        void upsertNotificationPrefsInSupabase(supabaseUser.id, next);
      }
      showToast(
        exists
          ? "Alertas reativados para esta licitação."
          : "Licitação silenciada nas notificações.",
        "info"
      );
      return next;
    });
  };

  const handleCoreDecideApproval = (
    approvalId: string,
    status: Extract<CoreApprovalStatus, "aprovado" | "rejeitado">,
    justificativa: string
  ) => {
    const target = coreApprovals.find((a) => a.id === approvalId);
    if (!target) return;
    if (activeRole !== "admin" && !target.perfisPermitidos.includes(activeRole)) {
      showToast("Perfil sem permissão para decidir esta aprovação.", "error");
      return;
    }
    if (
      target.tipo === "exclusao_financeira" &&
      target.solicitadoPorNome.toLowerCase() === currentActorName.toLowerCase()
    ) {
      showToast(
        "Segregação RBAC: o solicitante não pode aprovar a própria exclusão financeira.",
        "error"
      );
      return;
    }
    const nowIso = new Date().toISOString();
    const updated: CoreApproval = {
      ...target,
      status,
      decididoPorId: authUser.id,
      decididoPorNome: currentActorName,
      decididoEm: nowIso,
      justificativa,
      atualizadoEm: nowIso,
    };
    setCoreApprovals((prev) => prev.map((a) => (a.id === approvalId ? updated : a)));
    void upsertCoreApprovalInSupabase(updated);

    const decisionEvent: CoreEvent = {
      id: `evt-apr-${Date.now()}`,
      licitacaoId: target.licitacaoId,
      numeroPregao: target.numeroPregao,
      origem: "manual",
      tipoEvento: status === "aprovado" ? "aprovacao_concedida" : "aprovacao_rejeitada",
      gravidade: status === "rejeitado" ? "IMPORTANTE" : "INFORMATIVO",
      titulo: `${status === "aprovado" ? "Aprovado" : "Rejeitado"}: ${target.titulo}`,
      detalhe: `Decisão humana por ${currentActorName}: ${justificativa}`,
      usuarioNome: currentActorName,
      usuarioPerfil: activeRole,
      visivelTecnico: target.tipo === "participacao",
      criadoEm: nowIso,
    };
    setCoreEvents((prev) => [decisionEvent, ...prev]);
    void upsertCoreEventInSupabase(decisionEvent);

    if (target.licitacaoId && target.tipo === "participacao" && status === "aprovado") {
      const linked = tendersRef.current.find((t) => t.id === target.licitacaoId);
      if (linked) triggerAutomationStageSafe("aprovacao_participacao", linked);
    }
    if (target.licitacaoId && target.tipo === "financeiro" && status === "aprovado") {
      const linked = tendersRef.current.find((t) => t.id === target.licitacaoId);
      if (linked) {
        const gate = evaluateTenderComplianceGate({
          tender: linked,
          complianceDocs,
        });
        if (!gate.passed) {
          if (justificativa.trim().length < 15) {
            showToast(
              `Trava de Compliance: ${gate.blockedCount} pendência(s) de habilitação (${gate.blockingReasons[0]}). Informe justificativa detalhada (>= 15 caracteres) ou regularize o Cofre antes de aprovar.`,
              "error"
            );
            return;
          }
          handleBatchApproveTenders([target.licitacaoId], {
            justificativaOverride: justificativa.trim(),
            gatePendencias: { [linked.id]: gate.blockingReasons },
          });
        } else {
          handleBatchApproveTenders([target.licitacaoId]);
        }
      } else {
        handleBatchApproveTenders([target.licitacaoId]);
      }
    }
    logAudit(
      target.numeroPregao || target.titulo,
      `Decidiu aprovação (${status}): ${justificativa}`,
      {
        modulo: target.tipo === "participacao" ? "Licitações" : "Financeiro",
        operacao: status === "aprovado" ? "APPROVE" : "REJECT",
        registro_id: target.id,
      }
    );
    showToast(
      `Aprovação ${status === "aprovado" ? "autorizada" : "rejeitada"} por ${currentActorName}.`
    );
  };

  const handleCoreRecordRobotDetection = ({
    monitor,
    event,
    notification,
    job,
  }: {
    monitor: RobotMonitoredTender;
    event?: CoreEvent;
    notification?: CoreNotification;
    job: CoreJob;
  }) => {
    setRobotMonitors((prev) => {
      const exists = prev.some((m) => m.id === monitor.id);
      return exists ? prev.map((m) => (m.id === monitor.id ? monitor : m)) : [monitor, ...prev];
    });
    void upsertRobotMonitorInSupabase(monitor);
    setCoreJobs((prev) => [job, ...prev]);
    void upsertCoreJobInSupabase(job);
    if (event) {
      setCoreEvents((prev) => [event, ...prev]);
      void upsertCoreEventInSupabase(event);
    }
    if (notification) {
      setCoreNotifications((prev) => [notification, ...prev]);
      void upsertCoreNotificationInSupabase(notification);
      if (notification.gravidade === "CRITICO") {
        void dispatchCriticalExternalAlert(apiFetch, {
          dedupKey: `robot-notif:${notification.id}`,
          modulo: notification.categoria || "Robô PNCP",
          title: notification.titulo,
          message: notification.mensagem,
          numeroPregao: notification.numeroPregao,
        });
      }
    }
  };

  const handleCoreRetryJob = (job: CoreJob) => {
    const nowIso = new Date().toISOString();
    const retried: CoreJob = {
      ...job,
      status: "concluido",
      tentativas: job.tentativas + 1,
      finalizadoEm: nowIso,
      erroDetalhe: undefined,
      resultado: { ...(job.resultado || {}), reprocessadoPor: currentActorName },
    };
    setCoreJobs((prev) => prev.map((j) => (j.id === job.id ? retried : j)));
    void upsertCoreJobInSupabase(retried);
    showToast("Job reprocessado na fila.", "success");
  };

  const handleCoreUpdateRule = (rule: AutomationRule) => {
    setAutomationRules((prev) => prev.map((r) => (r.id === rule.id ? rule : r)));
    void upsertAutomationRuleInSupabase(rule);
  };

  const unreadCoreNotificationsCount = useMemo(
    () =>
      coreNotifications.filter(
        (n) => (activeRole !== "tecnico" || n.visivelTecnico) && !n.lida && !n.resolvida
      ).length,
    [coreNotifications, activeRole]
  );

  const criticalRobotAlertsCount = useMemo(
    () =>
      coreNotifications.filter(
        (n) =>
          !n.resolvida &&
          n.gravidade === "CRITICO" &&
          (activeRole !== "tecnico" || n.visivelTecnico)
      ).length,
    [coreNotifications, activeRole]
  );

  // Backup Completo JSON (Admin Only)
  const handleExportFullBackup = () => {
    if (activeRole !== "admin") {
      logAudit("Backup Completo", "Tentativa bloqueada de exportar tudo sem perfil Admin.", {
        modulo: "Sistema",
        operacao: "EXPORT",
        resultado: "bloqueado",
      });
      showToast("Apenas o Administrador pode executar Exportar tudo.", "error");
      return;
    }
    const nowIso = new Date().toISOString();
    const safeUsers = (supabaseProfiles.length > 0 ? supabaseProfiles : users).map((u) => ({
      id: u.id,
      nome: u.nome,
      email: u.email,
      cargo: u.cargo,
      role: u.role,
      ativo: u.ativo !== false,
      ultimoAcesso: u.ultimoAcesso,
      createdAt: u.createdAt,
    }));
    const snapshot = {
      exportedAt: nowIso,
      system: "NEXLIC",
      empresaId: activeEmpresaId,
      exportedBy: currentActorName,
      company,
      globalParams,
      portalFees,
      users: safeUsers,
      tenders,
      suppliers,
      inventory,
      complianceDocs,
      financialRecords,
      financeiroLancamentos,
      bankAccounts,
      bankWebhookConfig: {
        ...bankWebhookConfig,
        clientId: bankWebhookConfig.clientId ? "[PROTEGIDO]" : "",
      },
      issuedNfes,
      arpContracts,
      warranties,
      offerAnalyses,
      radarKeywords,
      radarWatchlists,
      savedCompetitors: loadSavedCompetitors(),
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Backup_NEXLIC_${nowIso.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    setLastBackupAt(nowIso);
    writeTenantLocalJson("nexlic_last_backup_at", nowIso, activeEmpresaId);
    logAudit(
      "Backup Completo",
      "Exportou backup JSON completo do sistema (todos os módulos).",
      { modulo: "Sistema", operacao: "EXPORT", resultado: "sucesso" }
    );
    showToast("Backup JSON completo de todos os módulos exportado com sucesso!");
  };

  // Price Bank & Decision Weights
  const priceBankDataset = useMemo(
    () =>
      buildConsolidatedPriceBank({
        activeRole,
        suppliers,
        tenders,
        offerAnalyses,
        homologatedAtas,
        radarOpportunities,
        financialRecords,
        inventory,
        arpContracts,
        state: priceBankState,
      }),
    [
      activeRole,
      suppliers,
      tenders,
      offerAnalyses,
      homologatedAtas,
      radarOpportunities,
      financialRecords,
      inventory,
      arpContracts,
      priceBankState,
    ]
  );

  const handleUpdatePriceBankState = (next: PriceBankState) => {
    const prev = priceBankStateRef.current;
    priceBankStateRef.current = next;
    setPriceBankState(next);
    persistPriceBankStateLocal(next, activeEmpresaId);
    if (supabaseUserIdRef.current) {
      void syncPriceBankActionToSupabase({
        prevState: prev,
        nextState: next,
        activeRole,
        actorName: currentActorName,
        actorId: supabaseUserIdRef.current || undefined,
        empresaId: activeEmpresaId,
      }).then((res) => {
        if (res.ok) {
          normalizedPriceBankLoadedRef.current = true;
          setPriceBankCloudStatus("synced");
        } else if (res.skipped) {
          setPriceBankCloudStatus("fallback");
          void upsertPriceBankStateInSupabase(next).catch(() => {});
          void upsertEmpresaConfigPatchInSupabase({ price_bank_state: next }).catch(() => {});
        } else if (res.error) {
          setPriceBankCloudStatus("error");
          showToast(`Falha ao gravar Banco de Preços no Supabase: ${res.error}`, "error");
        }
      });
    }
    logAudit(
      "Banco de Preços",
      "Atualizou registros ou validações no Banco de Preços Inteligente.",
      { modulo: "Sistema", operacao: "UPDATE" }
    );
  };

  const handleImportLocalPriceBankToCloud = useCallback(async (): Promise<ImportLocalPriceBankResult> => {
    const result = await importLocalPriceBankToSupabase({
      activeRole,
      actorName: currentActorName,
      actorId: supabaseUserIdRef.current || undefined,
      empresaId: activeEmpresaId,
    });
    const refreshed = await fetchPriceBankFromSupabaseNormalized(activeRole, activeEmpresaId);
    if (refreshed) {
      normalizedPriceBankLoadedRef.current = true;
      priceBankStateRef.current = refreshed;
      setPriceBankState(refreshed);
      persistPriceBankStateLocal(refreshed, activeEmpresaId);
      setPriceBankCloudStatus("synced");
    }
    logAudit(
      "Banco de Preços",
      `Importou dados locais para a nuvem (${result.importedRecords} novo(s), ${result.alreadySynced} já sincronizado(s)).`,
      { modulo: "Sistema", operacao: "CREATE" }
    );
    return result;
  }, [activeEmpresaId, activeRole, currentActorName, logAudit, supabaseUserIdRef]);

  const handleSaveDecisionWeights = (weights: DecisionWeights) => {
    if (activeRole !== "admin") {
      showToast("Apenas o Administrador pode alterar os pesos do NEXLIC Decisão.", "error");
      return;
    }
    handleUpdateGlobalParams({ decisionWeights: weights });
    if (supabaseUserIdRef.current) {
      void upsertDecisionWeightsInSupabase(weights).catch(() => {});
      void upsertEmpresaConfigPatchInSupabase({ decision_weights: weights }).catch(() => {});
    }
    logAudit("NEXLIC Decisão", "Atualizou os pesos dos critérios do motor NEXLIC Decisão.", {
      modulo: "Sistema",
      operacao: "UPDATE",
    });
    showToast("Pesos do NEXLIC Decisão atualizados e salvos!");
  };

  const handleSyncLocalToSupabase = useCallback(async () => {
    await seedLocalWorkspaceToSupabase({
      tenders,
      inventory,
      financialRecords,
      financeiroLancamentos,
      auditLogs,
      userId: supabaseUser?.id,
    });
    showToast("Base local sincronizada com o Supabase!");
  }, [tenders, inventory, financialRecords, financeiroLancamentos, auditLogs, supabaseUser?.id, showToast]);

  // Assistant Proposed Actions Execution
  const executeIntelligenceAction = useCallback(
    (action: AssistantProposedAction): { ok: boolean; message: string } => {
      if (!action.requiresConfirmation) {
        return { ok: false, message: "Ação bloqueada: exige confirmação explícita." };
      }

      if (action.type === "navigate") {
        const targetTab = action.targetTab || "dashboard";
        if (action.tenderId) {
          setSelectedTenderId(action.tenderId);
          setBiddingTenderId(action.tenderId);
        }
        setActiveTab(targetTab);
        logAudit("NEXLIC Inteligência", `Navegou para "${targetTab}" via ação assistida.`, {
          modulo: "Sistema",
          operacao: "STATUS",
          registro_id: action.tenderId || targetTab,
        });
        return { ok: true, message: "Navegando para o módulo solicitado." };
      }

      if (action.type === "approve_tender") {
        if (activeRole === "tecnico") {
          logAudit(
            "NEXLIC Inteligência",
            "Bloqueio RBAC: perfil Técnico tentou aprovar cotação via assistente.",
            { modulo: "Financeiro", operacao: "APPROVE", resultado: "bloqueado" }
          );
          return {
            ok: false,
            message: "Somente Financeiro ou Administrador podem aprovar cotações.",
          };
        }
        const target =
          tenders.find((t) => t.id === action.tenderId) ||
          tenders.find((t) => t.numeroPregao === action.numeroPregao);
        if (!target) {
          return { ok: false, message: "Licitação não localizada para aprovação." };
        }
        const gate = evaluateTenderComplianceGate({
          tender: target,
          complianceDocs,
        });
        if (!gate.passed) {
          return {
            ok: false,
            message: `Trava de Compliance bloqueou a aprovação automática (${gate.blockedCount} pendência(s)): ${gate.blockingReasons.slice(0, 2).join(" | ")}. Revise no Financeiro ou em Analisador > Exigências.`,
          };
        }
        handleBatchApproveTenders([target.id]);
        return { ok: true, message: `Licitação ${target.numeroPregao} aprovada para disputa.` };
      }

      if (action.type === "request_approval") {
        const target =
          tenders.find((t) => t.id === action.tenderId) ||
          tenders.find((t) => t.numeroPregao === action.numeroPregao);
        if (!target) {
          return { ok: false, message: "Licitação não localizada." };
        }
        const updatedTender: Tender = {
          ...target,
          status: "Aguardando Aprovação Financeira",
        };
        setTenders((prev) => prev.map((t) => (t.id === target.id ? updatedTender : t)));
        mirrorTenderToSupabase(updatedTender);
        logAudit(
          target.numeroPregao,
          "Enviou cotação para aprovação financeira via NEXLIC Inteligência.",
          {
            modulo: "Licitações",
            operacao: "STATUS",
            registro_id: target.id,
            antes: { status: target.status },
            depois: { status: "Aguardando Aprovação Financeira" },
          }
        );
        return { ok: true, message: `${target.numeroPregao} enviada para aprovação financeira.` };
      }

      if (action.type === "update_tender_result") {
        const target =
          tenders.find((t) => t.id === action.tenderId) ||
          tenders.find((t) => t.numeroPregao === action.numeroPregao);
        if (!target || !action.resultado) {
          return { ok: false, message: "Licitação ou resultado inválido." };
        }
        handleUpdateTenderResult(target.id, action.resultado);
        return {
          ok: true,
          message: `Resultado de ${target.numeroPregao} atualizado para "${action.resultado}".`,
        };
      }

      if (action.type === "reserve_stock") {
        const tender =
          tenders.find((t) => t.id === action.tenderId) ||
          tenders.find((t) => t.numeroPregao === action.numeroPregao);
        const invItem = inventory.find((i) => i.id === action.inventoryItemId);
        const qty = Number(action.reserveQty) || 0;
        if (!tender || !invItem || qty <= 0) {
          return {
            ok: false,
            message: "Dados insuficientes de estoque ou licitação para reserva.",
          };
        }
        handleReserveStock({
          itemId: invItem.id,
          licitacaoId: tender.id,
          qtd: qty,
          observacao: "Reserva confirmada via NEXLIC Inteligência",
        });
        return {
          ok: true,
          message: `Reserva de ${qty} ${invItem.unidade} (${invItem.nome}) registrada para ${tender.numeroPregao}.`,
        };
      }

      return { ok: false, message: "Tipo de ação não suportado." };
    },
    [
      activeRole,
      handleBatchApproveTenders,
      handleReserveStock,
      handleUpdateTenderResult,
      inventory,
      logAudit,
      mirrorTenderToSupabase,
      setBiddingTenderId,
      setSelectedTenderId,
      setTenders,
      tenders,
    ]
  );

  // suppress unused selectedTenderId lint when only selectedTender is needed
  void selectedTenderId;
  void sanitizeAuditPayload;
  void certificate;

  return {
    activeTab,
    setActiveTab,
    mobileMenuOpen,
    setMobileMenuOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    company,
    setCompany,
    users,
    portalFees,
    setPortalFees,
    complianceDocs,
    setComplianceDocs,
    homologatedAtas,
    arpContracts,
    setArpContracts,
    auditLogs,
    setAuditLogs,
    globalParams,
    setGlobalParams,
    lastBackupAt,
    coreEvents,
    setCoreEvents,
    coreTasks,
    setCoreTasks,
    coreNotifications,
    setCoreNotifications,
    coreApprovals,
    setCoreApprovals,
    coreJobs,
    setCoreJobs,
    robotMonitors,
    setRobotMonitors,
    automationRules,
    setAutomationRules,
    automationExecutions,
    setAutomationExecutions,
    notificationPrefs,
    setNotificationPrefs,
    playbookTemplates,
    playbookExecutions,
    handleSavePlaybookTemplate,
    triggerPlaybookSafe,
    dailyDigestOpen,
    setDailyDigestOpen,
    dailyDigestEnabledState,
    dailyDigestPayload,
    digestUserKey,
    handleToggleDailyDigestEnabled,
    handleNavigateDigestItem,
    urgentFilter,
    setUrgentFilter,
    radarMinVal,
    setRadarMinVal,
    radarMaxVal,
    setRadarMaxVal,
    radarUf,
    setRadarUf,
    radarMunicipio,
    setRadarMunicipio,
    radarPortalFilter,
    setRadarPortalFilter,
    radarModalidade,
    setRadarModalidade,
    radarNiche,
    setRadarNiche,
    radarKeyword,
    setRadarKeyword,
    radarOrgao,
    setRadarOrgao,
    radarUasg,
    setRadarUasg,
    uasgInfo,
    uasgLoading,
    uasgLookupError,
    uasgScanSummary,
    radarPubStart,
    setRadarPubStart,
    radarPubEnd,
    setRadarPubEnd,
    radarDeadlineFilter,
    setRadarDeadlineFilter,
    radarCnaeFilter,
    setRadarCnaeFilter,
    radarApiSource,
    lastConsultedAt,
    priceBankState,
    priceBankCloudStatus,
    priceBankDataset,
    priceBankLookupModal,
    setPriceBankLookupModal,
    radarFavorites,
    radarWatchlists,
    radarExpandSynonyms,
    radarAlertSound,
    radarAlertHighMatchOnly,
    radarOpportunities,
    radarLoading,
    radarStatusBanner,
    radarKeywords,
    autoRefreshMinutes,
    setAutoRefreshMinutes,
    nextScanSecondsLeft,
    lastScanTimeLabel,
    newOpportunityIds,
    onlyNewMatches,
    setOnlyNewMatches,
    selectedRadarOpportunity,
    setSelectedRadarOpportunity,
    radarPage,
    radarTotalPages,
    radarTotalRecords,
    radarPageSize,
    batchLoadingProgress,
    financeFilterTrigger,
    inventoryFilterTrigger,
    docsFilterTrigger,
    atasFilterTrigger,
    activePortalFee,
    expiringArpCount,
    globalSearchItems,
    unreadCoreNotificationsCount,
    criticalRobotAlertsCount,
    logAudit,
    handleDashboardDrillDown,
    triggerAutomationStageSafe,
    syncRobotMonitorsFromTenders,
    migrateTenderUpdateToCore,
    handleUpdateCompany,
    handleUpdateGlobalParams,
    handleUpdatePortalFee,
    handleCreateArpContract,
    handleUpdateArpContract,
    handleDeleteArpContract,
    handleRegisterPartialEmpenho,
    handleLogReequilibrio,
    handleAddRadarKeyword,
    handleToggleRadarKeyword,
    handleDeleteRadarKeyword,
    handleToggleFavoriteRadar,
    handleSaveRadarWatchlist,
    handleToggleWatchlistDigest,
    handleToggleRadarExpandSynonyms,
    handleDeleteRadarWatchlist,
    handleToggleRadarAlertSound,
    handleToggleRadarAlertHighMatchOnly,
    handleSearchPNCP,
    handleRadarGoToPage,
    handleRadarLoadMore,
    handleCancelBatchLoad,
    handleRadarLoadAll,
    handleMonitorUasg,
    handleFilterByUasg,
    handleSearchMyUasgs,
    resolveUasgInfo,
    handleClearRadarFilters,
    handleApplyRadarWatchlist,
    handleExportAuditCSV,
    handleLookupReceitaCnpj,
    handleUpdateComplianceValidity,
    handleUpdateComplianceEmission,
    handleUpdateComplianceCategory,
    handleDeleteComplianceDoc,
    handleAttachAndReadComplianceDoc,
    handleDownloadStorageFile,
    handlePreviewStorageFile,
    handleExtractEditalRequirements,
    handleCoreAddTask,
    handleCoreUpdateTask,
    handleCoreAddTaskComment,
    handleCoreAddTaskAttachmentMeta,
    handleCoreDeleteTask,
    handleCoreMarkNotificationRead,
    handleCoreMarkAllNotificationsRead,
    handleCoreResolveNotification,
    handleCoreSaveNotificationPrefs,
    handleCoreToggleMuteTender,
    handleCoreDecideApproval,
    handleCoreRecordRobotDetection,
    handleCoreRetryJob,
    handleCoreUpdateRule,
    handleExportFullBackup,
    handleUpdatePriceBankState,
    handleImportLocalPriceBankToCloud,
    handleSaveDecisionWeights,
    handleSyncLocalToSupabase,
    executeIntelligenceAction,
  };
}
