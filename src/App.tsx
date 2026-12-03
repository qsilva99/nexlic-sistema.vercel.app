import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { AlertTriangle, BellRing, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldAlert, X } from "lucide-react";
import { auth } from "./firebase";
import { getSupabaseClient, isSupabaseConfigured } from "./lib/supabaseClient";
import {
  buildAuditCsv,
  inferAuditMetadata,
  sanitizeAuditPayload,
  saveRichAuditMeta,
} from "./lib/auditUtils";
import {
  deduplicateOpportunities,
  evaluateOpportunityCompatibility,
} from "./lib/radarCompatibility";
import {
  BLOCKED_INACTIVE_USER_MESSAGE,
  deleteCertidaoInSupabase,
  deleteFinanceiroLancamentoInSupabase,
  deleteFinancialRecordInSupabase,
  deleteInventoryItemInSupabase,
  deleteOfferAnalysisInSupabase,
  deleteTenderInSupabase,
  deleteWarrantyInSupabase,
  downloadDocumentFromSupabaseStorage,
  fetchAllSupabaseProfiles,
  fetchAllSupabaseWorkspaceData,
  fetchBankConfigsFromSupabase,
  fetchCertidoesFromSupabase,
  fetchCompanyAndRadarConfigsFromSupabase,
  fetchFinanceiroLancamentosFromSupabase,
  fetchOfferAnalysesFromSupabase,
  fetchStoragePreviewObjectUrl,
  fetchUserProfileFromSupabase,
  fetchWarrantiesFromSupabase,
  insertAuditLogInSupabase,
  recordSupabaseLastAccess,
  seedLocalWorkspaceToSupabase,
  signOutFromSupabase,
  subscribeSupabaseRealtime,
  toggleSupabaseUserAtivo,
  updateSupabaseUserPassword,
  updateSupabaseUserProfile,
  uploadDocumentToSupabaseStorage,
  upsertBankAccountsInSupabase,
  upsertBankWebhookInSupabase,
  upsertCertidaoInSupabase,
  upsertCompanyConfigInSupabase,
  upsertFinanceiroLancamentoInSupabase,
  upsertFinancialRecordInSupabase,
  upsertInventoryItemInSupabase,
  upsertOfferAnalysisInSupabase,
  upsertRadarKeywordsInSupabase,
  upsertTenderInSupabase,
  upsertWarrantyInSupabase,
} from "./services/supabaseSync";
import { localEmissorAdapter, type EmissorNfeStatus } from "./services/emissorAdapter";
import {
  appendAuditLogInFirestore,
  createArpContractInFirestore,
  createFinancialRecordInFirestore,
  createInventoryItemInFirestore,
  createIssuedNfeInFirestore,
  createSupplierInFirestore,
  createTenderInFirestore,
  deleteArpContractInFirestore,
  deleteComplianceDocInFirestore,
  deleteInventoryItemInFirestore,
  deleteSupplierInFirestore,
  ensureWorkspaceInitialized,
  saveWorkspaceBillingGoal,
  saveWorkspaceCertificateMeta,
  saveWorkspaceCompany,
  saveWorkspaceGlobalParams,
  saveWorkspaceProfitGoal,
  subscribeWorkspace,
  updateArpContractInFirestore,
  updateComplianceCategoryInFirestore,
  updateComplianceValidityInFirestore,
  updateFinancialRecordInFirestore,
  updateFinancialStatusInFirestore,
  updateInventoryItemInFirestore,
  updateIssuedNfeInFirestore,
  updatePortalFeeInFirestore,
  updateSupplierInFirestore,
  updateTenderInFirestore,
  upsertComplianceDocInFirestore,
  type WorkspaceContext,
} from "./services/firestoreWorkspace";
import { AtasView, type PartialEmpenhoSubmitPayload } from "./components/AtasView";
import { AuditView } from "./components/AuditView";
import { AuthScreen } from "./components/AuthScreen";
import { BiddingRoomView } from "./components/BiddingRoomView";
import { CompanyView } from "./components/CompanyView";
import { ComplianceDocsView } from "./components/ComplianceDocsView";
import { DashboardView } from "./components/DashboardView";
import type { ExecutiveDrillDownTarget } from "./components/ExecutiveCharts";
import { FinanceView } from "./components/FinanceView";
import {
  InventoryView,
  type StockEntryPayload,
  type StockExitPayload,
  type StockReservePayload,
} from "./components/InventoryView";
import {
  AdAuditorModal,
  FullDossierModal,
  LegalDocModal,
  NewEditalModal,
  ProposalPdfModal,
  RejectApprovalModal,
  WhatsappApprovalModal,
  type LegalDocType,
  type ManualTenderDraft,
} from "./components/Modals";
import { NfeBillingView } from "./components/NfeBillingView";
import { OfferAnalyzerView } from "./components/OfferAnalyzerView";
import { PncpDetailModal } from "./components/PncpDetailModal";
import {
  PurchasesView,
  type EntryInvoicePayload,
  type ParsedBatchXmlInvoice,
  type SupplierAutoRegisterInfo,
} from "./components/PurchasesView";
import { RadarView } from "./components/RadarView";
import { Sidebar, TopHeader, type GlobalSearchItem } from "./components/Sidebar";
import { DailyDigestModal } from "./components/DailyDigestModal";
import { loadSavedCompetitors } from "./components/HomologatedPricesPanel";
import type { ConfirmedSpreadsheetImportPayload } from "./components/SpreadsheetImportModal";
import {
  buildDailyDigest,
  getDailyDigestLastShown,
  getTodayIsoLocal,
  isDailyDigestEnabled,
  markMentionAsRead,
  setDailyDigestEnabled,
  setDailyDigestLastShown,
  type DigestActionItem,
} from "./lib/dailyDigest";
import { NexlicIntelligenceView } from "./components/NexlicIntelligenceView";
import type { AssistantProposedAction } from "./lib/intelligenceContext";
import {
  SuppliersView,
  type CatalogMaterialSavePayload,
  type SupplierDraftProduct,
} from "./components/SuppliersView";
import { WorkspaceView } from "./components/WorkspaceView";
import { isSameAdminApprover } from "./components/PendingFinancialDeletionsPanel";
import {
  INITIAL_ARP_CONTRACTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_BANK_ACCOUNTS,
  INITIAL_BANK_WEBHOOK_CONFIG,
  INITIAL_COMPANY,
  INITIAL_COMPLIANCE_DOCS,
  INITIAL_FINANCEIRO_LANCAMENTOS,
  INITIAL_FINANCIAL_RECORDS,
  INITIAL_HOMOLOGATED_ATAS,
  INITIAL_INVENTORY,
  INITIAL_PORTAL_FEES,
  INITIAL_RADAR_OPPORTUNITIES,
  INITIAL_SUPPLIERS,
  INITIAL_TENDERS,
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
} from "./data/seed";
import type {
  ActiveRole,
  AnalysisSubTab,
  ArpContract,
  AuditLog,
  AuditModule,
  AuditOperation,
  BankAccountPJ,
  BankWebhookConfig,
  CompanyProfile,
  ComplianceDoc,
  ComplianceDocCategory,
  DigitalCertificateInfo,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  HomologatedAta,
  InventoryItem,
  InventoryMovement,
  IssuedNfe,
  OfferAnalysisRecord,
  PncpItemDetail,
  PortalFee,
  PricingHistoryEntry,
  RadarKeyword,
  RadarOpportunity,
  RadarWatchlist,
  RbacUser,
  ReceitaCnpjData,
  Supplier,
  SupplierQuoteOption,
  SupplierQuoteRequest,
  SupplierWarranty,
  TabId,
  Tender,
  TenderAttachment,
  TenderComment,
  TenderEmpenho,
  TenderItem,
  TenderRequirement,
  TenderTask,
  TenderTimelineEvent,
  ToastState,
} from "./types";

export default function App() {
  // Optional Cloud Sync (Firebase Firestore & Supabase Auth/Realtime/Storage)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [workspaceCtx, setWorkspaceCtx] = useState<WorkspaceContext | null>(null);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);

  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [supabaseRealtimeConnected, setSupabaseRealtimeConnected] = useState(false);
  const [supabaseConfigRevision, setSupabaseConfigRevision] = useState(0);
  const [supabaseProfiles, setSupabaseProfiles] = useState<RbacUser[]>([]);
  const [loadingSupabaseProfiles, setLoadingSupabaseProfiles] = useState(false);
  const [authBlockedError, setAuthBlockedError] = useState<string | null>(null);
  const [serverMissingSecrets, setServerMissingSecrets] = useState<boolean>(
    () => !isSupabaseConfigured()
  );

  const [authUser, setAuthUser] = useState<RbacUser>({
    id: "",
    nome: "Sessão não iniciada",
    email: "",
    whatsapp: "",
    cargo: "",
    role: "tecnico",
    isDefaultApprover: false,
    ativo: false,
  });
  const [activeRole, setActiveRole] = useState<ActiveRole>("tecnico");
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(true);
  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);
  const [modalNewPassword, setModalNewPassword] = useState("");
  const [modalConfirmPassword, setModalConfirmPassword] = useState("");
  const [modalShowPassword, setModalShowPassword] = useState(false);
  const [modalUpdatingPassword, setModalUpdatingPassword] = useState(false);
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const [partnerDeletionAlert, setPartnerDeletionAlert] = useState<{
    id: string;
    variant: "pending" | "completed";
    title: string;
    message: string;
  } | null>(null);
  const showToast = useCallback((message: string, type: ToastState["type"] = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  }, []);

  const [dailyDigestOpen, setDailyDigestOpen] = useState(false);
  const [dailyDigestEnabledState, setDailyDigestEnabledState] = useState(true);
  const [teamMentionsRevision, setTeamMentionsRevision] = useState(0);
  const dailyDigestCheckedKeysRef = useRef<Set<string>>(new Set());

  // Application states (hydrated locally at startup, live-synced with Supabase / Firestore when cloud is connected)
  const [company, setCompany] = useState<CompanyProfile>(INITIAL_COMPANY);
  const [users, setUsers] = useState<RbacUser[]>(INITIAL_USERS);
  const [portalFees, setPortalFees] = useState<PortalFee[]>(INITIAL_PORTAL_FEES);
  const [complianceDocs, setComplianceDocs] = useState<ComplianceDoc[]>(() =>
    ensureMandatoryComplianceDocs(INITIAL_COMPLIANCE_DOCS)
  );
  const [suppliers, setSuppliers] = useState<Supplier[]>(INITIAL_SUPPLIERS);
  const [inventory, setInventory] = useState<InventoryItem[]>(INITIAL_INVENTORY);
  const [tenders, setTenders] = useState<Tender[]>(INITIAL_TENDERS);
  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>(
    INITIAL_FINANCIAL_RECORDS
  );
  const [financeiroLancamentos, setFinanceiroLancamentos] = useState<FinanceiroLancamento[]>(
    INITIAL_FINANCEIRO_LANCAMENTOS
  );
  const [bankAccounts, setBankAccounts] = useState<BankAccountPJ[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_bank_accounts_pj");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed as BankAccountPJ[];
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_BANK_ACCOUNTS;
  });
  const [bankWebhookConfig, setBankWebhookConfig] = useState<BankWebhookConfig>(() => {
    try {
      const raw = localStorage.getItem("nexlic_bank_webhook_pj");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed as BankWebhookConfig;
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_BANK_WEBHOOK_CONFIG;
  });
  const [issuedNfes, setIssuedNfes] = useState<IssuedNfe[]>([]);
  const [monthlyBillingGoal, setMonthlyBillingGoal] = useState<number>(50000);
  const [monthlyProfitGoal, setMonthlyProfitGoal] = useState<number>(12000);
  const [certificate, setCertificate] = useState<DigitalCertificateInfo | null>(null);
  const [homologatedAtas] = useState<HomologatedAta[]>(INITIAL_HOMOLOGATED_ATAS);
  const [arpContracts, setArpContracts] = useState<ArpContract[]>(INITIAL_ARP_CONTRACTS);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(INITIAL_AUDIT_LOGS);
  const [warranties, setWarranties] = useState<SupplierWarranty[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_garantias_vendas");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as SupplierWarranty[];
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [globalParams, setGlobalParams] = useState<GlobalParams>(() => {
    try {
      const raw = localStorage.getItem("nexlic_global_params");
      if (raw) {
        const parsed = JSON.parse(raw);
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
          };
        }
      }
    } catch {
      // ignore
    }
    return { defaultImposto: 6.0, defaultMargem: 18.0, nfeCancelamentoPrazoHoras: 24 };
  });
  const [offerAnalyses, setOfferAnalyses] = useState<OfferAnalysisRecord[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_offer_analyses");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as OfferAnalysisRecord[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem("nexlic_last_backup_at");
    } catch {
      return null;
    }
  });
  const [inactivityModalOpen, setInactivityModalOpen] = useState(false);
  const [inactivitySecondsLeft, setInactivitySecondsLeft] = useState(120);

  // Debounce timers & mutable refs for async cloud mirrors
  const companySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const globalParamsSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tenderItemsTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const portalFeeTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const billingGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profitGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const missingTablesToastShownRef = useRef(false);
  const supabaseUserIdRef = useRef<string | undefined>(undefined);
  supabaseUserIdRef.current = supabaseUser?.id;
  const supabaseUserRef = useRef<SupabaseUser | null>(supabaseUser);
  supabaseUserRef.current = supabaseUser;
  const authUserRef = useRef<RbacUser>(authUser);
  authUserRef.current = authUser;
  const activeRoleRef = useRef<ActiveRole>(activeRole);
  activeRoleRef.current = activeRole;
  const financeiroLancamentosMapRef = useRef<Map<string, FinanceiroLancamento>>(new Map());
  const shownDeletionAlertSignaturesRef = useRef<Set<string>>(new Set());
  const locallyDeletedLancamentoIdsRef = useRef<Set<string>>(new Set());
  const tendersRef = useRef<Tender[]>(tenders);
  tendersRef.current = tenders;
  const companyRef = useRef<CompanyProfile>(company);
  companyRef.current = company;
  const globalParamsRef = useRef<GlobalParams>(globalParams);
  globalParamsRef.current = globalParams;

  useEffect(() => {
    const map = new Map<string, FinanceiroLancamento>();
    for (const item of financeiroLancamentos) {
      map.set(item.id, item);
    }
    financeiroLancamentosMapRef.current = map;
  }, [financeiroLancamentos]);

  const evaluatePartnerDeletionAlertForRow = useCallback((row: FinanceiroLancamento) => {
    if (activeRoleRef.current !== "admin") return;
    if (!row.exclusao_solicitada) return;
    const approvals = Array.isArray(row.aprovacoes_exclusao) ? row.aprovacoes_exclusao : [];
    if (approvals.length !== 1) return;

    const firstApprover = approvals[0];
    const curId = supabaseUserRef.current?.id || authUserRef.current?.id || "";
    const curName = authUserRef.current?.nome || "";
    const curEmail = supabaseUserRef.current?.email || authUserRef.current?.email || "";

    if (isSameAdminApprover(firstApprover, curId, curName, curEmail)) {
      return;
    }

    const signature = `${row.id}-approval-1`;
    if (shownDeletionAlertSignaturesRef.current.has(signature)) return;
    shownDeletionAlertSignaturesRef.current.add(signature);

    setPartnerDeletionAlert({
      id: signature,
      variant: "pending",
      title: "Aprovação pendente para você",
      message: `${firstApprover.nome} aprovou a exclusão de "${row.descricao}" (${formatCurrency(
        row.valor
      )}). Falta sua aprovação (1/2).`,
    });
    playSoftAlertBeep();
  }, []);

  useEffect(() => {
    if (activeRole !== "admin") return;
    for (const entry of financeiroLancamentos) {
      if (entry.exclusao_solicitada) {
        evaluatePartnerDeletionAlertForRow(entry);
      }
    }
  }, [
    financeiroLancamentos,
    activeRole,
    supabaseUser?.id,
    authUser.id,
    authUser.nome,
    authUser.email,
    evaluatePartnerDeletionAlertForRow,
  ]);

  const mirrorTenderToSupabase = useCallback(
    (tender: Tender) => {
      if (!supabaseUserIdRef.current) return;
      void upsertTenderInSupabase(tender, supabaseUserIdRef.current).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao sincronizar licitação no Supabase.", "error")
      );
    },
    [showToast]
  );

  const mirrorInventoryToSupabase = useCallback(
    (item: InventoryItem) => {
      if (!supabaseUserIdRef.current) return;
      void upsertInventoryItemInSupabase(item, supabaseUserIdRef.current).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao sincronizar estoque no Supabase.", "error")
      );
    },
    [showToast]
  );

  const mirrorFinancialToSupabase = useCallback(
    (rec: FinancialRecord) => {
      if (!supabaseUserIdRef.current) return;
      void upsertFinancialRecordInSupabase(rec, supabaseUserIdRef.current).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao sincronizar nota fiscal no Supabase.", "error")
      );
    },
    [showToast]
  );

  const mirrorFinanceiroLancamentoToSupabase = useCallback(
    (entry: FinanceiroLancamento) => {
      if (!supabaseUserIdRef.current) return;
      void upsertFinanceiroLancamentoInSupabase(entry).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao sincronizar lançamento financeiro no Supabase.",
          "error"
        )
      );
    },
    [showToast]
  );

  const latestAuthHeaderRef = useRef<Record<string, string>>({});

  const forceReturnToLogin = useCallback(
    (reasonMessage?: string) => {
      latestAuthHeaderRef.current = {};
      setSupabaseUser(null);
      setSupabaseRealtimeConnected(false);
      setSupabaseProfiles([]);
      setShowAuthScreen(true);
      if (reasonMessage) {
        setAuthBlockedError(reasonMessage);
        showToast(reasonMessage, "error");
      }
    },
    [showToast]
  );

  const getApiAuthHeaders = useCallback(
    async (forceRefresh = false): Promise<Record<string, string>> => {
      const client = getSupabaseClient();
      if (!client) {
        setServerMissingSecrets(true);
        forceReturnToLogin("Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets");
        return {};
      }
      try {
        const { data } = await client.auth.getSession();
        let session = data.session;

        const expiresSoon =
          !session?.access_token ||
          (typeof session.expires_at === "number" &&
            session.expires_at * 1000 <= Date.now() + 60_000);

        if (forceRefresh || expiresSoon) {
          const refreshed = await client.auth.refreshSession();
          if (!refreshed.error && refreshed.data.session?.access_token) {
            session = refreshed.data.session;
          } else if (forceRefresh || !session?.access_token) {
            session = null;
          }
        }

        if (session?.access_token) {
          const hdrs = { Authorization: `Bearer ${session.access_token}` };
          latestAuthHeaderRef.current = hdrs;
          return hdrs;
        }
      } catch {
        // Sem sessão ativa — redireciona para tela de login
      }
      forceReturnToLogin("Sua sessão expirou ou não foi iniciada. Faça login novamente no Supabase.");
      return {};
    },
    [forceReturnToLogin]
  );

  const apiFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response> => {
      const authHeaders = await getApiAuthHeaders(false);
      if (!authHeaders.Authorization) {
        throw new Error("Sessão Supabase necessária. Faça login novamente.");
      }

      const withAuthHeaders = (bearer: string): Headers => {
        const merged = new Headers(init.headers || {});
        merged.set("Authorization", bearer);
        return merged;
      };

      let response = await fetch(input, {
        ...init,
        headers: withAuthHeaders(authHeaders.Authorization),
      });

      if (response.status === 401) {
        const refreshed = await getApiAuthHeaders(true);
        if (refreshed.Authorization) {
          response = await fetch(input, {
            ...init,
            headers: withAuthHeaders(refreshed.Authorization),
          });
        }
        if (response.status === 401) {
          await signOutFromSupabase().catch(() => {});
          forceReturnToLogin("Sessão Supabase expirada ou inválida. Faça login novamente.");
          return response;
        }
      }

      if (response.status === 503) {
        const payload = (await response.clone().json().catch(() => ({}))) as { error?: string };
        if (
          payload?.error &&
          (payload.error.includes("VITE_SUPABASE_URL") ||
            payload.error.includes("VITE_SUPABASE_ANON_KEY"))
        ) {
          setServerMissingSecrets(true);
          showToast("Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets", "error");
        }
      }

      return response;
    },
    [getApiAuthHeaders, forceReturnToLogin, showToast]
  );

  useEffect(() => {
    let active = true;
    void fetch("/api/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { supabaseAuthConfigured?: boolean; message?: string } | null) => {
        if (!active || !data) return;
        if (data.supabaseAuthConfigured === false) {
          setServerMissingSecrets(true);
          const msg =
            data.message || "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets";
          setAuthBlockedError((prev) => prev || msg);
          showToast(msg, "error");
        } else if (isSupabaseConfigured()) {
          setServerMissingSecrets(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [supabaseConfigRevision, showToast]);

  useEffect(() => {
    if (!supabaseUser) {
      latestAuthHeaderRef.current = {};
      return;
    }
    const client = getSupabaseClient();
    if (!client) return;
    void client.auth.getSession().then(({ data }) => {
      if (data.session?.access_token) {
        latestAuthHeaderRef.current = {
          Authorization: `Bearer ${data.session.access_token}`,
        };
      }
    });
  }, [supabaseUser]);

  const getPncpAuthHeaders = useCallback(
    async (forceRefresh = false): Promise<Record<string, string>> => {
      return getApiAuthHeaders(forceRefresh);
    },
    [getApiAuthHeaders]
  );

  // RBAC route guard based on activeRole from perfis_usuarios
  useEffect(() => {
    if (
      activeRole === "tecnico" &&
      ["painel-financeiro", "faturamento-nfe", "compras-nfs", "perfil-usuarios", "auditoria"].includes(
        activeTab
      )
    ) {
      logAudit("Segurança RBAC", `Tentativa bloqueada de acesso ao módulo "${activeTab}" pelo perfil Técnico.`, {
        modulo: "Autenticação",
        operacao: "SYSTEM",
        registro_id: activeTab,
        resultado: "bloqueado",
      });
      setActiveTab("dashboard");
    } else if (activeRole === "financeiro" && activeTab === "auditoria") {
      logAudit("Segurança RBAC", `Tentativa bloqueada de acesso à Auditoria pelo perfil Financeiro.`, {
        modulo: "Autenticação",
        operacao: "SYSTEM",
        registro_id: "auditoria",
        resultado: "bloqueado",
      });
      setActiveTab("dashboard");
    }
  }, [activeRole, activeTab]);

  const refreshSupabaseProfiles = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !supabaseUserIdRef.current) return;
    setLoadingSupabaseProfiles(true);
    try {
      const list = await fetchAllSupabaseProfiles(client);
      setSupabaseProfiles(list);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro ao listar usuários em perfis_usuarios.",
        "error"
      );
    } finally {
      setLoadingSupabaseProfiles(false);
    }
  }, [showToast]);

  // Supabase Auth session + perfis_usuarios RBAC profile listener
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setSupabaseUser(null);
      setSupabaseRealtimeConnected(false);
      setSupabaseProfiles([]);
      setShowAuthScreen(true);
      setServerMissingSecrets(true);
      setAuthBlockedError("Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets");
      return;
    }

    let active = true;
    void client.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const sessionUser = data.session?.user ?? null;
      if (!sessionUser) {
        setSupabaseUser(null);
        setShowAuthScreen(true);
        return;
      }
      try {
        const profile = await fetchUserProfileFromSupabase(client, sessionUser);
        if (!active) return;
        void recordSupabaseLastAccess(client, sessionUser.id);
        setAuthBlockedError(null);
        setSupabaseUser(sessionUser);
        setAuthUser(profile);
        setActiveRole(profile.role);
        setShowAuthScreen(false);
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : "Erro ao consultar perfis_usuarios.";
        setSupabaseUser(null);
        setSupabaseRealtimeConnected(false);
        setShowAuthScreen(true);
        setAuthBlockedError(msg);
        showToast(msg, "error");
      }
    });

    const { data: authSub } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const sessionUser = session?.user ?? null;
      if (sessionUser) {
        void fetchUserProfileFromSupabase(client, sessionUser)
          .then((profile) => {
            if (!active) return;
            if (event === "SIGNED_IN" || event === "USER_UPDATED") {
              void recordSupabaseLastAccess(client, sessionUser.id);
            }
            setAuthBlockedError(null);
            setSupabaseUser(sessionUser);
            setAuthUser(profile);
            setActiveRole(profile.role);
            setShowAuthScreen(false);
            if (event === "PASSWORD_RECOVERY") {
              setModalNewPassword("");
              setModalConfirmPassword("");
              setModalPasswordError(null);
              setChangePasswordModalOpen(true);
              if (window.location.hash || window.location.search.includes("code=")) {
                window.history.replaceState({}, document.title, window.location.pathname);
              }
              showToast("Link de recuperação validado! Defina sua nova senha abaixo.", "info");
            }
          })
          .catch((err) => {
            if (!active) return;
            const msg =
              err instanceof Error ? err.message : BLOCKED_INACTIVE_USER_MESSAGE;
            setSupabaseUser(null);
            setSupabaseRealtimeConnected(false);
            setShowAuthScreen(true);
            setAuthBlockedError(msg);
          });
      } else {
        latestAuthHeaderRef.current = {};
        setSupabaseUser(null);
        setSupabaseRealtimeConnected(false);
        setSupabaseProfiles([]);
        setActiveRole("tecnico");
        setShowAuthScreen(true);
      }
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [supabaseConfigRevision, showToast]);

  // Supabase Initial Fetch + Realtime postgres_changes Subscription
  useEffect(() => {
    if (!supabaseUser) {
      setSupabaseRealtimeConnected(false);
      return;
    }
    const client = getSupabaseClient();
    if (!client) return;

    let active = true;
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
            `Tabelas ausentes no Supabase (${cloud.missingTables.join(", ")}). Operando com fallback local seguro.`,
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

    void refreshSupabaseProfiles();

    void fetchFinanceiroLancamentosFromSupabase(client)
      .then((rows) => {
        if (!active) return;
        setFinanceiroLancamentos(rows);
      })
      .catch(() => {
        // Table financeiro_lancamentos may not exist yet before SQL migration
      });

    void fetchOfferAnalysesFromSupabase(client)
      .then((rows) => {
        if (!active || rows.length === 0) return;
        setOfferAnalyses(rows);
        try {
          localStorage.setItem("nexlic_offer_analyses", JSON.stringify(rows));
        } catch {
          // ignore
        }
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

    void fetchBankConfigsFromSupabase(client)
      .then(({ accounts, webhook }) => {
        if (!active) return;
        if (accounts && accounts.length > 0) {
          setBankAccounts(accounts);
          try {
            localStorage.setItem("nexlic_bank_accounts_pj", JSON.stringify(accounts));
          } catch {
            // ignore
          }
        }
        if (webhook) {
          setBankWebhookConfig(webhook);
          try {
            localStorage.setItem("nexlic_bank_webhook_pj", JSON.stringify(webhook));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});

    void fetchCompanyAndRadarConfigsFromSupabase(client)
      .then(({ company: cloudCompany, globalParams: cloudParams, radarKeywords: cloudKws }) => {
        if (!active) return;
        if (cloudCompany) {
          setCompany(cloudCompany);
        }
        if (cloudParams) {
          setGlobalParams((prev) => ({ ...prev, ...cloudParams }));
          setBatchMarginInput(cloudParams.defaultMargem);
          setBatchTaxInput(cloudParams.defaultImposto);
        }
        if (cloudKws) {
          setRadarKeywords(cloudKws);
          try {
            localStorage.setItem("nexlic_radar_keywords", JSON.stringify(cloudKws));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});

    void fetchWarrantiesFromSupabase(client)
      .then((rows) => {
        if (!active || rows === null) return;
        setWarranties(rows);
        try {
          localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(rows));
        } catch {
          // ignore
        }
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
        try {
          localStorage.setItem("nexlic_radar_keywords", JSON.stringify(kws));
        } catch {
          // ignore
        }
      },
      onWarrantyChange: (eventType, row, deletedId) => {
        if (eventType === "DELETE" && deletedId) {
          setWarranties((prev) => {
            const next = prev.filter((w) => w.id !== deletedId);
            try {
              localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
          return;
        }
        if (row) {
          setWarranties((prev) => {
            const exists = prev.some((w) => w.id === row.id);
            const next = exists ? prev.map((w) => (w.id === row.id ? row : w)) : [row, ...prev];
            try {
              localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(next));
            } catch {
              // ignore
            }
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
            try {
              localStorage.setItem("nexlic_offer_analyses", JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
          return;
        }
        if (row) {
          setOfferAnalyses((prev) => {
            const exists = prev.some((a) => a.id === row.id);
            const next = exists ? prev.map((a) => (a.id === row.id ? row : a)) : [row, ...prev];
            try {
              localStorage.setItem("nexlic_offer_analyses", JSON.stringify(next));
            } catch {
              // ignore
            }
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
            void signOutFromSupabase().catch(() => {});
            setSupabaseUser(null);
            setSupabaseRealtimeConnected(false);
            setAuthBlockedError(BLOCKED_INACTIVE_USER_MESSAGE);
            setShowAuthScreen(true);
            showToast(BLOCKED_INACTIVE_USER_MESSAGE, "error");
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
  }, [supabaseUser, showToast, refreshSupabaseProfiles]);

  useEffect(() => {
    if (activeTab === "perfil-usuarios" && supabaseUser) {
      void refreshSupabaseProfiles();
    }
  }, [activeTab, supabaseUser, refreshSupabaseProfiles]);

  const initWorkspaceForUser = useCallback(
    async (user: User) => {
      try {
        const ctx = await ensureWorkspaceInitialized(user);
        setWorkspaceCtx(ctx);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Erro ao conectar ao banco de dados Firestore.";
        showToast(msg, "error");
      }
    },
    [showToast]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        void initWorkspaceForUser(user);
      } else {
        setWorkspaceCtx(null);
      }
    });
    return () => unsub();
  }, [initWorkspaceForUser]);

  // Attach Firestore real-time listeners when Firebase account is connected and initialized
  useEffect(() => {
    if (!firebaseUser || !workspaceCtx) return;
    const unsubscribe = subscribeWorkspace(workspaceCtx, {
      onWorkspaceMeta: (meta) => {
        setCompany(meta.company);
        setMonthlyBillingGoal(meta.monthlyBillingGoal);
        setMonthlyProfitGoal(meta.monthlyProfitGoal);
        setGlobalParams(meta.globalParams);
        setCertificate(meta.certificateMeta);
      },
      onTenders: (rows) => setTenders(rows),
      onSuppliers: (rows) => setSuppliers(rows),
      onComplianceDocs: (rows) => setComplianceDocs(ensureMandatoryComplianceDocs(rows)),
      onFinancialRecords: (rows) => setFinancialRecords(rows),
      onIssuedNfes: (rows) => setIssuedNfes(rows),
      onPortalFees: (rows) => {
        if (rows.length > 0) setPortalFees(rows);
      },
      onTeamMembers: (rows) => setUsers(rows.length > 0 ? rows : INITIAL_USERS),
      onAuditLogs: (rows) => setAuditLogs(rows),
      onInventory: (rows) => setInventory(rows),
      onArpContracts: (rows) => setArpContracts(rows),
      onError: (err) => setFatalFirestoreError(err),
    });
    return () => unsubscribe();
  }, [firebaseUser, workspaceCtx]);

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  const handleSupabaseSignOut = useCallback(async (reasonMessage?: string) => {
    setInactivityModalOpen(false);
    latestAuthHeaderRef.current = {};
    if (supabaseUserRef.current) {
      const logoutEntry: AuditLog = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        user: authUser?.nome || supabaseUserRef.current.email || "Usuário",
        role: activeRole,
        process: "Autenticação Supabase",
        action: reasonMessage
          ? `Sessão encerrada (${reasonMessage}).`
          : "Encerrou a sessão manualmente com segurança.",
        modulo: "Autenticação",
        operacao: "LOGOUT",
        registro_id: supabaseUserRef.current.id,
        origem: "web",
        resultado: "sucesso",
      };
      saveRichAuditMeta(logoutEntry);
      setAuditLogs((prev) => [logoutEntry, ...prev]);
      if (supabaseUserIdRef.current) {
        void insertAuditLogInSupabase(logoutEntry, supabaseUserIdRef.current).catch(() => {});
      }
      await signOutFromSupabase().catch(() => {});
      setSupabaseUser(null);
      setSupabaseRealtimeConnected(false);
      setSupabaseProfiles([]);
      setAuthUser({
        id: "",
        nome: "Sessão não iniciada",
        email: "",
        whatsapp: "",
        cargo: "",
        role: "tecnico",
        isDefaultApprover: false,
        ativo: false,
      });
      setActiveRole("tecnico");
      setShowAuthScreen(true);
      showToast(reasonMessage || "Sessão Supabase encerrada.", "info");
    } else {
      setSupabaseProfiles([]);
      setActiveRole("tecnico");
      setShowAuthScreen(true);
    }
  }, [showToast, authUser?.nome, activeRole]);

  const logAudit = (
    processName: string,
    actionDesc: string,
    meta?: {
      modulo?: AuditModule;
      operacao?: AuditOperation;
      registro_id?: string;
      antes?: Record<string, unknown> | null;
      depois?: Record<string, unknown> | null;
      origem?: AuditLog["origem"];
      resultado?: AuditLog["resultado"];
    }
  ) => {
    const inferred = inferAuditMetadata(processName, actionDesc);
    const entry: AuditLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      user: authUser?.nome || firebaseUser?.displayName || "Administrador",
      role: activeRole,
      process: processName,
      action: actionDesc,
      modulo: meta?.modulo || inferred.modulo,
      operacao: meta?.operacao || inferred.operacao,
      registro_id: meta?.registro_id,
      antes: meta?.antes !== undefined ? sanitizeAuditPayload(meta.antes) : undefined,
      depois: meta?.depois !== undefined ? sanitizeAuditPayload(meta.depois) : undefined,
      origem: meta?.origem || "web",
      resultado: meta?.resultado || inferred.resultado,
    };
    saveRichAuditMeta(entry);
    setAuditLogs((prev) => [entry, ...prev]);
    if (workspaceCtx) {
      void appendAuditLogInFirestore(workspaceCtx, entry).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao gravar auditoria.", "error")
      );
    }
    if (supabaseUserIdRef.current) {
      void insertAuditLogInSupabase(entry, supabaseUserIdRef.current).catch(() => {});
    }
  };

  // Dashboard & Radar states
  const [urgentFilter, setUrgentFilter] = useState(false);
  const [radarMinVal, setRadarMinVal] = useState("");
  const [radarMaxVal, setRadarMaxVal] = useState("");
  const [radarUf, setRadarUf] = useState("TODOS");
  const [radarMunicipio, setRadarMunicipio] = useState<{ nome: string; ibge: string } | null>(null);
  const [radarPortalFilter, setRadarPortalFilter] = useState("TODOS");
  const [radarModalidade, setRadarModalidade] = useState("8");
  const [radarNiche, setRadarNiche] = useState("TODOS");
  const [radarKeyword, setRadarKeyword] = useState("");
  const [radarOrgao, setRadarOrgao] = useState("");
  const [radarPubStart, setRadarPubStart] = useState("");
  const [radarPubEnd, setRadarPubEnd] = useState("");
  const [radarDeadlineFilter, setRadarDeadlineFilter] = useState("TODAS");
  const [radarApiSource, setRadarApiSource] = useState("API Oficial PNCP (pncp.gov.br)");
  const [lastConsultedAt, setLastConsultedAt] = useState("");
  const [radarFavorites, setRadarFavorites] = useState<RadarOpportunity[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_radar_favorites_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as RadarOpportunity[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [radarWatchlists, setRadarWatchlists] = useState<RadarWatchlist[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_radar_watchlists_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as RadarWatchlist[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [radarAlertSound, setRadarAlertSound] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem("nexlic_radar_alert_prefs_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { sound?: boolean };
        return Boolean(parsed.sound);
      }
    } catch {
      // ignore
    }
    return false;
  });
  const [radarAlertHighMatchOnly, setRadarAlertHighMatchOnly] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem("nexlic_radar_alert_prefs_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { highMatchOnly?: boolean };
        return Boolean(parsed.highMatchOnly);
      }
    } catch {
      // ignore
    }
    return false;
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
  const [externalImportOpen, setExternalImportOpen] = useState(false);
  const [radarKeywords, setRadarKeywords] = useState<RadarKeyword[]>(() => {
    try {
      const raw = localStorage.getItem("nexlic_radar_keywords");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as RadarKeyword[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [autoRefreshMinutes, setAutoRefreshMinutes] = useState<number>(0);
  const [nextScanSecondsLeft, setNextScanSecondsLeft] = useState<number>(0);
  const [lastScanTimeLabel, setLastScanTimeLabel] = useState<string>("");
  const seenRadarIdsRef = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem("nexlic_radar_seen_ids");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return new Set(parsed.map(String));
        }
      } catch {
        // ignore
      }
      return new Set<string>();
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

  // Analisador / Cotação states
  const [selectedTenderId, setSelectedTenderId] = useState<string>("");
  const [analysisSubTab, setAnalysisSubTab] = useState<AnalysisSubTab>("cotacao");
  const [batchMarginInput, setBatchMarginInput] = useState(globalParams.defaultMargem);
  const [batchTaxInput, setBatchTaxInput] = useState(globalParams.defaultImposto);

  // Drill-down filter triggers from Dashboard Executivo
  const [financeFilterTrigger, setFinanceFilterTrigger] = useState<{
    key: number;
    subTab?: "fluxo-caixa" | "banco-conciliacao" | "dre-taxas";
    lancamentoFilter?: "TODOS" | "PAGAR" | "RECEBER" | "PENDENTE_CONCILIACAO" | "CONCILIADOS";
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
    [activeRole]
  );

  const [showNewTenderModal, setShowNewTenderModal] = useState(false);
  const [newEditalText, setNewEditalText] = useState("");
  const [newEditalPortal, setNewEditalPortal] = useState("Compras.gov.br");
  const [newEditalPdf, setNewEditalPdf] = useState<{ base64: string; name: string }>({
    base64: "",
    name: "",
  });
  const [analyzingEdital, setAnalyzingEdital] = useState(false);

  // Auto-logout por inatividade (30 min = 1800s; aviso em 28 min = 1680s; pausa em operações longas)
  const isBusyRef = useRef(false);
  isBusyRef.current = radarLoading || analyzingEdital || Boolean(batchLoadingProgress);
  const signOutRef = useRef(handleSupabaseSignOut);
  signOutRef.current = handleSupabaseSignOut;

  const resetInactivityClock = useCallback(() => {
    try {
      localStorage.setItem("nexlic_last_activity", String(Date.now()));
    } catch {
      // ignore
    }
    setInactivityModalOpen(false);
    setInactivitySecondsLeft(120);
  }, []);

  useEffect(() => {
    if (!supabaseUser) {
      setInactivityModalOpen(false);
      return;
    }

    const INACTIVITY_WARN_MS = 28 * 60 * 1000;
    const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
    let lastPing = Date.now();
    try {
      localStorage.setItem("nexlic_last_activity", String(lastPing));
    } catch {
      // ignore
    }

    const handleUserActivity = () => {
      const now = Date.now();
      if (now - lastPing < 4000) return;
      lastPing = now;
      try {
        localStorage.setItem("nexlic_last_activity", String(now));
      } catch {
        // ignore
      }
      setInactivityModalOpen(false);
    };

    const handleStorageSync = (ev: StorageEvent) => {
      if (ev.key === "nexlic_last_activity" && ev.newValue) {
        setInactivityModalOpen(false);
      }
    };

    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((evt) => window.addEventListener(evt, handleUserActivity, { passive: true }));
    window.addEventListener("storage", handleStorageSync);

    const interval = setInterval(() => {
      if (isBusyRef.current) {
        const nowStr = String(Date.now());
        try {
          localStorage.setItem("nexlic_last_activity", nowStr);
        } catch {
          // ignore
        }
        return;
      }
      let lastAct = lastPing;
      try {
        const stored = Number(localStorage.getItem("nexlic_last_activity"));
        if (Number.isFinite(stored) && stored > 0) lastAct = stored;
      } catch {
        // ignore
      }
      const elapsed = Date.now() - lastAct;
      if (elapsed >= INACTIVITY_LIMIT_MS) {
        setInactivityModalOpen(false);
        void signOutRef.current("Sessão encerrada por inatividade.");
      } else if (elapsed >= INACTIVITY_WARN_MS) {
        const secs = Math.max(0, Math.ceil((INACTIVITY_LIMIT_MS - elapsed) / 1000));
        setInactivitySecondsLeft(secs);
        setInactivityModalOpen(true);
      } else {
        setInactivityModalOpen(false);
      }
    }, 1000);

    return () => {
      clearInterval(interval);
      events.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
      window.removeEventListener("storage", handleStorageSync);
    };
  }, [supabaseUser]);

  const [auditorModal, setAuditorModal] = useState<{
    open: boolean;
    item: TenderItem | null;
    adText: string;
    loading: boolean;
    result: string | null;
  }>({ open: false, item: null, adText: "", loading: false, result: null });

  const [approvalWhatsappModal, setApprovalWhatsappModal] = useState<{
    open: boolean;
    tender: Tender | null;
  }>({ open: false, tender: null });

  const [proposalModal, setProposalModal] = useState({ open: false, validadeDias: 60 });
  const [legalModal, setLegalModal] = useState<{
    open: boolean;
    docType: LegalDocType;
    motivo: string;
    generatedText: string;
  }>({
    open: false,
    docType: "esclarecimento",
    motivo: "Especificação técnica ou prazo de entrega no Termo de Referência",
    generatedText: "",
  });

  const [rejectModal, setRejectModal] = useState<{ open: boolean; tenderId: string | null }>({
    open: false,
    tenderId: null,
  });
  const [fullDossierOpen, setFullDossierOpen] = useState(false);

  // Bidding Room states
  const approvedTendersForBidding = useMemo(
    () => tenders.filter((t) => t.status === "Aprovado para Disputa"),
    [tenders]
  );
  const [biddingTenderId, setBiddingTenderId] = useState<string>("");

  const activeBiddingTender = useMemo(
    () => tenders.find((t) => t.id === biddingTenderId) || tenders[0] || null,
    [tenders, biddingTenderId]
  );

  const selectedTender = useMemo(
    () => tenders.find((t) => t.id === selectedTenderId) || tenders[0] || null,
    [tenders, selectedTenderId]
  );

  const activePortalFee = useMemo(
    () => getPortalFeeConfig(selectedTender?.portal, portalFees),
    [selectedTender?.portal, portalFees]
  );

  const pendingApprovals = useMemo(
    () => tenders.filter((t) => t.status === "Aguardando Aprovação Financeira"),
    [tenders]
  );

  const lowStockCount = useMemo(
    () =>
      inventory.filter((item) => {
        const reserved = (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        const disponivel = Math.max(0, (Number(item.quantidadeAtual) || 0) - reserved);
        return disponivel <= (Number(item.estoqueMinimo) || 0);
      }).length,
    [inventory]
  );

  const expiringArpCount = useMemo(() => {
    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return arpContracts.filter((c) => {
      if (c.status !== "Vigente" && c.status !== "Renovada") return false;
      const parts = (c.dataVigenciaFim || "").slice(0, 10).split("-");
      if (parts.length !== 3) return false;
      const targetMs = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
      const daysLeft = Math.round((targetMs - todayMs) / 86400000);
      return daysLeft <= 30;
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

  const currentActorName = authUser?.nome || firebaseUser?.displayName || "Administrador";

  // Goals, Tender Outcomes, Accounts Receivable & ARP Contracts Handlers
  const handleUpdateBillingGoal = (nextGoal: number) => {
    setMonthlyBillingGoal(nextGoal);
    if (workspaceCtx) {
      if (billingGoalTimerRef.current) clearTimeout(billingGoalTimerRef.current);
      billingGoalTimerRef.current = setTimeout(() => {
        void saveWorkspaceBillingGoal(workspaceCtx, nextGoal).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao salvar meta de faturamento.", "error")
        );
      }, 400);
    }
  };

  const handleUpdateProfitGoal = (nextGoal: number) => {
    setMonthlyProfitGoal(nextGoal);
    if (workspaceCtx) {
      if (profitGoalTimerRef.current) clearTimeout(profitGoalTimerRef.current);
      profitGoalTimerRef.current = setTimeout(() => {
        void saveWorkspaceProfitGoal(workspaceCtx, nextGoal).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao salvar meta de lucro.", "error")
        );
      }, 400);
    }
  };

  const handleUpdateTenderResult = (
    tenderId: string,
    resultado: string,
    valorFinalVencedor?: number
  ) => {
    const target = tenders.find((t) => t.id === tenderId);
    if (!target) return;
    const nextValor =
      valorFinalVencedor !== undefined ? Number(valorFinalVencedor) || 0 : target.valorFinalVencedor;
    const updatedTender: Tender = { ...target, resultado, valorFinalVencedor: nextValor };

    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? updatedTender : t))
    );
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, {
        resultado,
        valorFinalVencedor: nextValor,
      }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao atualizar resultado.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    logAudit(
      target.numeroPregao,
      `Atualizou resultado da licitação para "${resultado}"${
        nextValor > 0 ? ` (${formatCurrency(nextValor)})` : ""
      }.`,
      {
        modulo: "Licitações",
        operacao: "STATUS",
        registro_id: target.id,
        antes: { resultado: target.resultado, valorFinalVencedor: target.valorFinalVencedor },
        depois: { resultado, valorFinalVencedor: nextValor },
      }
    );
    showToast(`Resultado atualizado para "${resultado}"!`);
  };

  const handleDeleteTender = (tenderId: string) => {
    const target = tenders.find((t) => t.id === tenderId);
    if (!target) return;
    const remaining = tenders.filter((t) => t.id !== tenderId);
    setTenders(remaining);
    if (selectedTenderId === tenderId) {
      setSelectedTenderId(remaining[0]?.id || "");
    }
    if (biddingTenderId === tenderId) {
      setBiddingTenderId(remaining[0]?.id || "");
    }
    if (supabaseUserIdRef.current) {
      void deleteTenderInSupabase(tenderId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir licitação no Supabase.", "error")
      );
    }
    logAudit(target.numeroPregao, `Excluiu o processo licitatório ${target.numeroPregao}.`, {
      modulo: "Licitações",
      operacao: "DELETE",
      registro_id: target.id,
      antes: {
        numeroPregao: target.numeroPregao,
        orgao: target.orgao,
        status: target.status,
        valorEstimado: target.valorEstimado,
      },
      depois: null,
    });
    showToast(`Licitação "${target.numeroPregao}" removida.`, "info");
  };

  const handleUpdateReceivable = (
    recordId: string,
    patch: Partial<Pick<FinancialRecord, "statusRecebimento" | "dataEntregaAtesto" | "prazoPagamentoDias">>
  ) => {
    const target = financialRecords.find((r) => r.id === recordId);
    const updatedRec = target ? { ...target, ...patch } : null;
    setFinancialRecords((prev) =>
      prev.map((r) => (r.id === recordId ? { ...r, ...patch } : r))
    );
    if (workspaceCtx) {
      void updateFinancialRecordInFirestore(workspaceCtx, recordId, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao atualizar recebimento.", "error")
      );
    }
    if (updatedRec) {
      mirrorFinancialToSupabase(updatedRec);
    }
    if (patch.statusRecebimento === "Pago" && target) {
      logAudit(
        target.numeroPregao,
        `Confirmou pagamento/liquidação da NF #${target.numeroNfVenda} (${formatCurrency(
          target.valorVenda
        )}).`
      );
      showToast(`Recebimento de ${formatCurrency(target.valorVenda)} marcado como Pago/Liquidado!`);
    } else if (patch.dataEntregaAtesto) {
      showToast("Data de atesto/entrega atualizada!");
    }
  };

  const handleSaveFinanceiroLancamento = (
    entry: FinanceiroLancamento,
    isEditing: boolean
  ) => {
    setFinanceiroLancamentos((prev) =>
      isEditing ? prev.map((l) => (l.id === entry.id ? entry : l)) : [entry, ...prev]
    );
    mirrorFinanceiroLancamentoToSupabase(entry);
    logAudit(
      entry.numeroPregao || "Financeiro",
      `${isEditing ? "Atualizou" : "Registrou"} ${
        entry.tipo === "pagar" ? "Conta a Pagar" : "Conta a Receber"
      }: "${entry.descricao}" (${formatCurrency(entry.valor)})${
        entry.conciliadoBancario ? " • Conciliado no extrato" : ""
      }.`
    );
    showToast(
      isEditing
        ? "Lançamento financeiro atualizado!"
        : `${entry.tipo === "pagar" ? "Conta a pagar" : "Conta a receber"} registrada!`
    );
  };

  const handleRequestLancamentoDeletion = (entry: FinanceiroLancamento, motivo: string) => {
    const actorId = supabaseUser?.id || authUser.id || authUser.email || authUser.nome;
    const actorLabel = authUser.email ? `${authUser.nome} (${authUser.email})` : authUser.nome;
    const updated: FinanceiroLancamento = {
      ...entry,
      exclusao_solicitada: true,
      motivo_exclusao: motivo.trim(),
      solicitado_por: actorLabel,
      solicitado_por_id: actorId,
      solicitado_em: new Date().toISOString(),
      aprovacoes_exclusao: [],
      atualizadoEm: new Date().toISOString(),
    };
    setFinanceiroLancamentos((prev) => prev.map((l) => (l.id === entry.id ? updated : l)));
    mirrorFinanceiroLancamentoToSupabase(updated);
    logAudit(
      entry.numeroPregao || "Financeiro",
      `Solicitou exclusão de "${entry.descricao}" (${formatCurrency(
        entry.valor
      )}). Motivo: ${motivo.trim()}. Aguardando aprovação de 2 Sócios Admin (0/2).`
    );
    showToast("Solicitação de exclusão enviada para aprovação dos 2 Sócios Administradores (0/2)!");
  };

  const handleApproveLancamentoDeletion = (entry: FinanceiroLancamento) => {
    if (activeRole !== "admin") {
      showToast("Apenas Sócios Administradores podem aprovar exclusões financeiras.", "error");
      return;
    }

    const actorId = supabaseUser?.id || authUser.id || authUser.email || authUser.nome || "admin";
    const actorName = authUser.nome || "Sócio Administrador";
    const actorEmail = supabaseUser?.email || authUser.email;
    const currentApprovals = Array.isArray(entry.aprovacoes_exclusao)
      ? entry.aprovacoes_exclusao
      : [];

    if (
      currentApprovals.some((ap) =>
        isSameAdminApprover(ap, actorId, actorName, actorEmail)
      )
    ) {
      showToast(
        "Você já registrou sua aprovação (1/2). Aguarde o outro Sócio Administrador.",
        "info"
      );
      return;
    }

    const nextApprovals = [
      ...currentApprovals,
      {
        userId: actorId,
        nome: actorName,
        email: actorEmail,
        aprovadoEm: new Date().toISOString(),
      },
    ];

    if (nextApprovals.length < 2) {
      shownDeletionAlertSignaturesRef.current.add(`${entry.id}-approval-1`);
      const updated: FinanceiroLancamento = {
        ...entry,
        exclusao_solicitada: true,
        aprovacoes_exclusao: nextApprovals,
        atualizadoEm: new Date().toISOString(),
      };
      setFinanceiroLancamentos((prev) => prev.map((l) => (l.id === entry.id ? updated : l)));
      mirrorFinanceiroLancamentoToSupabase(updated);
      logAudit(
        entry.numeroPregao || "Financeiro",
        `Aprovou exclusão financeira (1/2) de "${entry.descricao}" (${formatCurrency(
          entry.valor
        )}). Aguardando o segundo Sócio Administrador.`
      );
      showToast("Aprovação 1/2 registrada! Aguardando aprovação do outro Sócio Admin.");
      return;
    }

    // 2/2 aprovações atingidas -> exclusão definitiva
    shownDeletionAlertSignaturesRef.current.add(`${entry.id}-deleted-2`);
    locallyDeletedLancamentoIdsRef.current.add(entry.id);
    setFinanceiroLancamentos((prev) => prev.filter((l) => l.id !== entry.id));
    if (supabaseUserIdRef.current) {
      void deleteFinanceiroLancamentoInSupabase(entry.id).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao excluir lançamento financeiro no Supabase.",
          "error"
        )
      );
    }
    const approverNames = nextApprovals.map((a) => a.nome).join(" e ");
    logAudit(
      entry.numeroPregao || "Financeiro",
      `Exclusão financeira concluída (2/2) de "${entry.descricao}" (${formatCurrency(
        entry.valor
      )}). Solicitante: ${entry.solicitado_por || "-"}. Aprovado por: ${approverNames}.`
    );
    showToast(
      `Exclusão financeira concluída (2/2)! Aprovado por ${approverNames}.`
    );
  };

  const handleRejectLancamentoDeletion = (entry: FinanceiroLancamento) => {
    if (activeRole !== "admin") {
      showToast("Apenas Sócios Administradores podem rejeitar solicitações.", "error");
      return;
    }
    const updated: FinanceiroLancamento = {
      ...entry,
      exclusao_solicitada: false,
      motivo_exclusao: undefined,
      solicitado_por: undefined,
      solicitado_por_id: undefined,
      solicitado_em: undefined,
      aprovacoes_exclusao: [],
      atualizadoEm: new Date().toISOString(),
    };
    setFinanceiroLancamentos((prev) => prev.map((l) => (l.id === entry.id ? updated : l)));
    mirrorFinanceiroLancamentoToSupabase(updated);
    logAudit(
      entry.numeroPregao || "Financeiro",
      `Rejeitou solicitação de exclusão de "${entry.descricao}" (${formatCurrency(
        entry.valor
      )}). Lançamento mantido.`
    );
    showToast("Solicitação de exclusão rejeitada. Lançamento mantido.", "info");
  };

  const handleSaveBankAccounts = (next: BankAccountPJ[]) => {
    setBankAccounts(next);
    try {
      localStorage.setItem("nexlic_bank_accounts_pj", JSON.stringify(next));
    } catch {
      // ignore
    }
    if (supabaseUserIdRef.current) {
      void upsertBankAccountsInSupabase(next).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar contas bancárias no Supabase.", "error")
      );
    }
    logAudit("Integração Bancária", `Atualizou cadastro de Contas Bancárias PJ (${next.length}).`);
    showToast("Contas bancárias PJ atualizadas!");
  };

  const handleSaveBankWebhookConfig = (cfg: BankWebhookConfig) => {
    setBankWebhookConfig(cfg);
    try {
      localStorage.setItem("nexlic_bank_webhook_pj", JSON.stringify(cfg));
    } catch {
      // ignore
    }
    if (supabaseUserIdRef.current) {
      void upsertBankWebhookInSupabase(cfg).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar Webhook no Supabase.", "error")
      );
    }
    logAudit(
      "Webhook Bancário",
      `Salvou configuração API/Webhook (${cfg.banco} • ${cfg.ambiente}).`
    );
    showToast("Configuração de Webhook / API Bancária salva!");
  };

  const handleRegisterWarranty = useCallback(
    (payload: Omit<SupplierWarranty, "id">) => {
      const created: SupplierWarranty = {
        ...payload,
        id: `gar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        criadoEm: new Date().toISOString(),
      };
      setWarranties((prev) => {
        const next = [created, ...prev];
        try {
          localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (supabaseUserIdRef.current) {
        void upsertWarrantyInSupabase(created).catch(() => {});
      }
      logAudit(
        created.numeroPregao || "Garantias",
        `Registrou garantia de fornecedor (${created.prazoValor} ${created.prazoUnidade} até ${created.dataFim}) para "${created.itemDescricao}" (${created.fornecedor}).`
      );
      showToast(`Garantia de ${created.prazoValor} ${created.prazoUnidade} registrada até ${created.dataFim}!`);
    },
    [showToast]
  );

  const handleDeleteWarranty = useCallback(
    (id: string) => {
      const target = warranties.find((w) => w.id === id);
      setWarranties((prev) => {
        const next = prev.filter((w) => w.id !== id);
        try {
          localStorage.setItem("nexlic_garantias_vendas", JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (supabaseUserIdRef.current) {
        void deleteWarrantyInSupabase(id).catch(() => {});
      }
      logAudit(
        target?.numeroPregao || "Garantias",
        `Excluiu registro de garantia "${target?.itemDescricao || id}".`
      );
      showToast("Registro de garantia removido.", "info");
    },
    [warranties, showToast]
  );

  const persistRadarKeywords = (next: RadarKeyword[]) => {
    try {
      localStorage.setItem("nexlic_radar_keywords", JSON.stringify(next));
    } catch {
      // ignore
    }
    if (supabaseUserIdRef.current) {
      void upsertRadarKeywordsInSupabase(next).catch(() => {});
    }
  };

  const handleAddRadarKeyword = (termo: string, categoria?: string) => {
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
  };

  const handleToggleRadarKeyword = (id: string) => {
    const next = radarKeywords.map((k) => (k.id === id ? { ...k, ativo: !k.ativo } : k));
    setRadarKeywords(next);
    persistRadarKeywords(next);
  };

  const handleDeleteRadarKeyword = (id: string) => {
    const next = radarKeywords.filter((k) => k.id !== id);
    setRadarKeywords(next);
    persistRadarKeywords(next);
    showToast("Palavra-chave removida.", "info");
  };

  const handleToggleFavoriteRadar = (op: RadarOpportunity) => {
    const key = String(op.numeroControlePNCP || op.id).trim().toUpperCase();
    setRadarFavorites((prev) => {
      const exists = prev.some(
        (item) => String(item.numeroControlePNCP || item.id).trim().toUpperCase() === key
      );
      const next = exists
        ? prev.filter(
            (item) => String(item.numeroControlePNCP || item.id).trim().toUpperCase() !== key
          )
        : deduplicateOpportunities([op, ...prev]);
      try {
        localStorage.setItem("nexlic_radar_favorites_v1", JSON.stringify(next));
      } catch {
        // ignore
      }
      showToast(
        exists ? "Oportunidade removida dos Favoritos." : "Oportunidade salva nos Favoritos!",
        exists ? "info" : "success"
      );
      return next;
    });
  };

  const handleSaveRadarWatchlist = (nome: string) => {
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
      minVal: radarMinVal,
      maxVal: radarMaxVal,
      pubStart: radarPubStart || undefined,
      pubEnd: radarPubEnd || undefined,
      deadlineFilter: radarDeadlineFilter,
      criadoEm: new Date().toISOString(),
    };
    setRadarWatchlists((prev) => {
      const next = [wl, ...prev];
      try {
        localStorage.setItem("nexlic_radar_watchlists_v1", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    showToast(`Watchlist "${clean}" salva!`);
  };

  const handleDeleteRadarWatchlist = (id: string) => {
    setRadarWatchlists((prev) => {
      const next = prev.filter((w) => w.id !== id);
      try {
        localStorage.setItem("nexlic_radar_watchlists_v1", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    showToast("Watchlist removida.", "info");
  };

  const persistAlertPrefs = (sound: boolean, highMatchOnly: boolean) => {
    try {
      localStorage.setItem(
        "nexlic_radar_alert_prefs_v1",
        JSON.stringify({ sound, highMatchOnly })
      );
    } catch {
      // ignore
    }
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

  const handleUpdateGlobalParams = (patch: Partial<GlobalParams>) => {
    const next: GlobalParams = {
      ...globalParams,
      ...patch,
      defaultImposto:
        patch.defaultImposto !== undefined
          ? Math.max(0, Number(patch.defaultImposto) || 0)
          : globalParams.defaultImposto,
      defaultMargem:
        patch.defaultMargem !== undefined
          ? Math.max(0, Number(patch.defaultMargem) || 0)
          : globalParams.defaultMargem,
      nfeCancelamentoPrazoHoras:
        patch.nfeCancelamentoPrazoHoras !== undefined
          ? Math.max(1, Number(patch.nfeCancelamentoPrazoHoras) || 24)
          : globalParams.nfeCancelamentoPrazoHoras ?? 24,
    };
    setGlobalParams(next);
    setBatchTaxInput(next.defaultImposto);
    setBatchMarginInput(next.defaultMargem);
    try {
      localStorage.setItem("nexlic_global_params", JSON.stringify(next));
    } catch {
      // ignore
    }
    if (globalParamsSaveTimerRef.current) clearTimeout(globalParamsSaveTimerRef.current);
    globalParamsSaveTimerRef.current = setTimeout(() => {
      if (workspaceCtx) {
        void saveWorkspaceGlobalParams(workspaceCtx, next).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao salvar parâmetros.", "error")
        );
      }
      if (supabaseUserIdRef.current) {
        void upsertCompanyConfigInSupabase(companyRef.current, next).catch(() => {});
      }
    }, 450);
  };

  const handleCreateArpContract = (contract: ArpContract) => {
    setArpContracts((prev) => [contract, ...prev]);
    if (workspaceCtx) {
      void createArpContractInFirestore(workspaceCtx, contract).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar Ata ARP.", "error")
      );
    }
    logAudit(
      contract.numeroAta,
      `Cadastrou Ata de Registro de Preços "${contract.numeroAta}" (${contract.orgao}) com ${contract.itens.length} item(ns).`
    );
    showToast(`Ata "${contract.numeroAta}" cadastrada e vigente!`);
  };

  const handleDeleteArpContract = (contractId: string) => {
    const target = arpContracts.find((c) => c.id === contractId);
    setArpContracts((prev) => prev.filter((c) => c.id !== contractId));
    if (workspaceCtx) {
      void deleteArpContractInFirestore(workspaceCtx, contractId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir Ata ARP.", "error")
      );
    }
    logAudit("Atas & Contratos", `Excluiu Ata ${target?.numeroAta || contractId}.`);
    showToast("Ata / Contrato removido.", "info");
  };

  const handleRegisterPartialEmpenho = (payload: PartialEmpenhoSubmitPayload) => {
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

    setArpContracts((prev) =>
      prev.map((c) =>
        c.id === target.id
          ? {
              ...c,
              itens: nextItens,
              empenhosParciais: nextEmpenhos,
              status: nextStatus,
            }
          : c
      )
    );

    if (workspaceCtx) {
      void updateArpContractInFirestore(workspaceCtx, target.id, {
        itens: nextItens,
        empenhosParciais: nextEmpenhos,
        status: nextStatus,
      }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao abater saldo da Ata.", "error")
      );
    }

    let stockDeductedNames: string[] = [];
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
          const deductQty = Math.min(Number(empIt.qtd) || 0, Number(matched.quantidadeAtual) || 0);
          if (deductQty > 0) {
            const newQty = Math.max(0, (Number(matched.quantidadeAtual) || 0) - deductQty);
            let nextReservas = [...(matched.reservas || [])];
            let totalRes = nextReservas.reduce((acc, r) => acc + r.qtd, 0);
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
            if (workspaceCtx) {
              void updateInventoryItemInFirestore(workspaceCtx, invId, {
                quantidadeAtual: itemToSave.quantidadeAtual,
                reservas: itemToSave.reservas,
                ultimaAtualizacao: itemToSave.ultimaAtualizacao,
                movimentacoes: itemToSave.movimentacoes,
              }).catch((e) =>
                showToast(e instanceof Error ? e.message : "Erro ao abater estoque.", "error")
              );
            }
            mirrorInventoryToSupabase(itemToSave);
          }
        }
      }
    }

    logAudit(
      target.numeroAta,
      `Registrou Empenho Parcial #${payload.empenho.numeroEmpenho} (${formatCurrency(
        payload.empenho.valorTotal
      )})${
        stockDeductedNames.length > 0
          ? ` com baixa automática no Estoque: ${stockDeductedNames.join(", ")}`
          : ""
      }.`
    );
    showToast(
      stockDeductedNames.length > 0
        ? `Empenho ${payload.empenho.numeroEmpenho} registrado com baixa automática no Estoque!`
        : `Empenho parcial ${payload.empenho.numeroEmpenho} abatido do saldo da Ata!`
    );
  };

  const handleLogReequilibrio = (contract: ArpContract, itemDesc: string, newPrice: number) => {
    logAudit(
      contract.numeroAta,
      `Gerou minuta de Reequilíbrio Econômico-Financeiro (Lei 14.133/2021) para "${itemDesc}" — Preço pleiteado: ${formatCurrency(
        newPrice
      )}.`
    );
    showToast("Minuta de Reequilíbrio Econômico-Financeiro registrada na auditoria!");
  };

  // Inventory ("Estoque") Handlers
  const handleSaveInventoryItem = (
    itemData: Omit<InventoryItem, "id" | "ultimaAtualizacao" | "reservas" | "movimentacoes">,
    editingId?: string
  ) => {
    const nowIso = new Date().toISOString();
    if (editingId) {
      const existing = inventory.find((it) => it.id === editingId);
      if (!existing) return;
      const updated: InventoryItem = {
        ...existing,
        ...itemData,
        ultimaAtualizacao: nowIso,
      };
      setInventory((prev) => prev.map((it) => (it.id === editingId ? updated : it)));
      if (workspaceCtx) {
        void updateInventoryItemInFirestore(workspaceCtx, editingId, {
          ...itemData,
          ultimaAtualizacao: nowIso,
        }).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao atualizar item.", "error")
        );
      }
      mirrorInventoryToSupabase(updated);
      logAudit("Estoque", `Atualizou cadastro do material ${itemData.sku} (${itemData.nome}).`);
      showToast("Item do estoque atualizado!");
    } else {
      const created: InventoryItem = {
        id: `inv-${Date.now()}`,
        ...itemData,
        ultimaAtualizacao: nowIso,
        reservas: [],
        movimentacoes:
          itemData.quantidadeAtual > 0
            ? [
                {
                  id: `mov-${Date.now()}`,
                  tipo: "entrada",
                  motivo: "Saldo Inicial de Cadastro",
                  qtd: itemData.quantidadeAtual,
                  custoUnitario: itemData.custoMedioUnitario,
                  nfCompra: itemData.nfCompra,
                  licitacaoId: itemData.licitacaoId,
                  numeroPregao: itemData.numeroPregao,
                  usuario: currentActorName,
                  data: nowIso,
                },
              ]
            : [],
      };
      setInventory((prev) => [created, ...prev]);
      if (workspaceCtx) {
        void createInventoryItemInFirestore(workspaceCtx, created).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao cadastrar item.", "error")
        );
      }
      mirrorInventoryToSupabase(created);
      logAudit(
        "Estoque",
        `Cadastrou "${created.nome}" (SKU ${created.sku}) com ${created.quantidadeAtual} ${created.unidade}.`
      );
      showToast("Item cadastrado no estoque!");
    }
  };

  const handleDeleteInventoryItem = (itemId: string) => {
    const target = inventory.find((it) => it.id === itemId);
    setInventory((prev) => prev.filter((it) => it.id !== itemId));
    if (workspaceCtx) {
      void deleteInventoryItemInFirestore(workspaceCtx, itemId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir item.", "error")
      );
    }
    if (supabaseUserIdRef.current) {
      void deleteInventoryItemInSupabase(itemId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir item no Supabase.", "error")
      );
    }
    logAudit("Estoque", `Excluiu o material ${target?.nome || itemId} do estoque.`, {
      modulo: "Estoque",
      operacao: "DELETE",
      registro_id: itemId,
      antes: target
        ? {
            sku: target.sku,
            nome: target.nome,
            quantidadeAtual: target.quantidadeAtual,
            custoMedioUnitario: target.custoMedioUnitario,
          }
        : null,
      depois: null,
    });
    showToast("Item removido do estoque.", "info");
  };

  const handleStockEntry = (payload: StockEntryPayload) => {
    const target = inventory.find((it) => it.id === payload.itemId);
    if (!target || payload.qtd <= 0) return;

    const nowIso = new Date().toISOString();
    const oldQty = Number(target.quantidadeAtual) || 0;
    const oldCost = Number(target.custoMedioUnitario) || 0;
    const addQty = Number(payload.qtd) || 0;
    const newQty = oldQty + addQty;
    const entryCost =
      payload.custoUnitario !== undefined && payload.custoUnitario > 0
        ? Number(payload.custoUnitario)
        : oldCost;
    const nextAvgCost =
      newQty > 0 ? Number(((oldQty * oldCost + addQty * entryCost) / newQty).toFixed(2)) : oldCost;

    const linkedTender = payload.licitacaoId
      ? tenders.find((t) => t.id === payload.licitacaoId)
      : undefined;

    const mov: InventoryMovement = {
      id: `mov-${Date.now()}`,
      tipo: "entrada",
      motivo: payload.motivo,
      qtd: addQty,
      custoUnitario: entryCost,
      nfCompra: payload.nfCompra,
      licitacaoId: linkedTender?.id,
      numeroPregao: linkedTender?.numeroPregao,
      usuario: currentActorName,
      data: nowIso,
      observacao: payload.observacao,
    };

    const nextMovs = [mov, ...(target.movimentacoes || [])].slice(0, 200);
    const patch: Partial<InventoryItem> = {
      quantidadeAtual: newQty,
      custoMedioUnitario: nextAvgCost,
      nfCompra: payload.nfCompra || target.nfCompra,
      ultimaAtualizacao: nowIso,
      movimentacoes: nextMovs,
    };
    const updatedItem: InventoryItem = { ...target, ...patch };

    setInventory((prev) =>
      prev.map((it) => (it.id === target.id ? updatedItem : it))
    );
    if (workspaceCtx) {
      void updateInventoryItemInFirestore(workspaceCtx, target.id, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao registrar entrada.", "error")
      );
    }
    mirrorInventoryToSupabase(updatedItem);

    logAudit(
      "Estoque • Entrada",
      `+${addQty} ${target.unidade} de "${target.nome}" (${payload.motivo}). Novo saldo: ${newQty} ${target.unidade}.`
    );
    showToast(`Entrada de +${addQty} ${target.unidade} registrada!`);
  };

  const handleStockExit = (payload: StockExitPayload) => {
    const target = inventory.find((it) => it.id === payload.itemId);
    if (!target || payload.qtd <= 0) return;

    const deductQty = Math.min(Number(payload.qtd) || 0, Number(target.quantidadeAtual) || 0);
    if (deductQty <= 0) {
      showToast("Saldo físico insuficiente para dar baixa.", "error");
      return;
    }

    const nowIso = new Date().toISOString();
    const newQty = Math.max(0, (Number(target.quantidadeAtual) || 0) - deductQty);
    const linkedTender = payload.licitacaoId
      ? tenders.find((t) => t.id === payload.licitacaoId)
      : undefined;

    let nextReservas = [...(target.reservas || [])];
    if (payload.consumirReserva && payload.licitacaoId) {
      let remainingToRelease = deductQty;
      nextReservas = nextReservas
        .map((r) => {
          if (r.licitacaoId !== payload.licitacaoId || remainingToRelease <= 0) return r;
          const used = Math.min(r.qtd, remainingToRelease);
          remainingToRelease -= used;
          return { ...r, qtd: r.qtd - used };
        })
        .filter((r) => r.qtd > 0);
    } else {
      // Ensure total reserved never exceeds physical quantity
      let totalRes = nextReservas.reduce((acc, r) => acc + r.qtd, 0);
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
    }

    const mov: InventoryMovement = {
      id: `mov-${Date.now()}`,
      tipo: "saida",
      motivo: payload.motivo,
      qtd: deductQty,
      licitacaoId: linkedTender?.id,
      numeroPregao: linkedTender?.numeroPregao,
      usuario: currentActorName,
      data: nowIso,
      observacao: payload.observacao,
    };

    const nextMovs = [mov, ...(target.movimentacoes || [])].slice(0, 200);
    const patch: Partial<InventoryItem> = {
      quantidadeAtual: newQty,
      reservas: nextReservas,
      ultimaAtualizacao: nowIso,
      movimentacoes: nextMovs,
    };
    const updatedItem: InventoryItem = { ...target, ...patch };

    setInventory((prev) =>
      prev.map((it) => (it.id === target.id ? updatedItem : it))
    );
    if (workspaceCtx) {
      void updateInventoryItemInFirestore(workspaceCtx, target.id, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao registrar baixa.", "error")
      );
    }
    mirrorInventoryToSupabase(updatedItem);

    logAudit(
      linkedTender?.numeroPregao || "Estoque • Saída",
      `-${deductQty} ${target.unidade} de "${target.nome}" (${payload.motivo}). Saldo atual: ${newQty} ${target.unidade}.`
    );
    showToast(`Baixa de -${deductQty} ${target.unidade} registrada!`);
  };

  const handleReserveStock = (payload: StockReservePayload) => {
    const target = inventory.find((it) => it.id === payload.itemId);
    const tender = tenders.find((t) => t.id === payload.licitacaoId);
    if (!target || !tender || payload.qtd <= 0) return;

    const reservedTotal = (target.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
    const available = Math.max(0, (Number(target.quantidadeAtual) || 0) - reservedTotal);
    const reserveQty = Math.min(Number(payload.qtd) || 0, available);
    if (reserveQty <= 0) {
      showToast("Não há saldo disponível para reserva neste material.", "error");
      return;
    }

    const nowIso = new Date().toISOString();
    const existingIdx = (target.reservas || []).findIndex(
      (r) => r.licitacaoId === tender.id
    );
    const nextReservas = [...(target.reservas || [])];
    if (existingIdx >= 0) {
      nextReservas[existingIdx] = {
        ...nextReservas[existingIdx],
        qtd: nextReservas[existingIdx].qtd + reserveQty,
        dataReserva: nowIso.slice(0, 10),
        observacao: payload.observacao || nextReservas[existingIdx].observacao,
      };
    } else {
      nextReservas.push({
        id: `res-${Date.now()}`,
        licitacaoId: tender.id,
        numeroPregao: tender.numeroPregao,
        orgao: tender.orgao,
        qtd: reserveQty,
        dataReserva: nowIso.slice(0, 10),
        observacao: payload.observacao,
      });
    }

    const mov: InventoryMovement = {
      id: `mov-${Date.now()}`,
      tipo: "reserva",
      motivo: "Reserva para Licitação",
      qtd: reserveQty,
      licitacaoId: tender.id,
      numeroPregao: tender.numeroPregao,
      usuario: currentActorName,
      data: nowIso,
      observacao: payload.observacao,
    };

    const patch: Partial<InventoryItem> = {
      reservas: nextReservas,
      ultimaAtualizacao: nowIso,
      movimentacoes: [mov, ...(target.movimentacoes || [])].slice(0, 200),
    };
    const updatedItem: InventoryItem = { ...target, ...patch };

    setInventory((prev) =>
      prev.map((it) => (it.id === target.id ? updatedItem : it))
    );
    if (workspaceCtx) {
      void updateInventoryItemInFirestore(workspaceCtx, target.id, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao reservar estoque.", "error")
      );
    }
    mirrorInventoryToSupabase(updatedItem);

    logAudit(
      tender.numeroPregao,
      `Reservou ${reserveQty} ${target.unidade} de "${target.nome}" no estoque para esta disputa.`
    );
    showToast(`${reserveQty} ${target.unidade} reservado(s) para ${tender.numeroPregao}!`);
  };

  const handleReleaseReservation = (itemId: string, reservationId: string) => {
    const target = inventory.find((it) => it.id === itemId);
    if (!target) return;
    const resObj = (target.reservas || []).find((r) => r.id === reservationId);
    if (!resObj) return;

    const nowIso = new Date().toISOString();
    const nextReservas = (target.reservas || []).filter((r) => r.id !== reservationId);
    const mov: InventoryMovement = {
      id: `mov-${Date.now()}`,
      tipo: "liberacao",
      motivo: "Liberação de Reserva",
      qtd: resObj.qtd,
      licitacaoId: resObj.licitacaoId,
      numeroPregao: resObj.numeroPregao,
      usuario: currentActorName,
      data: nowIso,
      observacao: "Reserva devolvida ao saldo disponível",
    };

    const patch: Partial<InventoryItem> = {
      reservas: nextReservas,
      ultimaAtualizacao: nowIso,
      movimentacoes: [mov, ...(target.movimentacoes || [])].slice(0, 200),
    };
    const updatedItem: InventoryItem = { ...target, ...patch };

    setInventory((prev) =>
      prev.map((it) => (it.id === target.id ? updatedItem : it))
    );
    if (workspaceCtx) {
      void updateInventoryItemInFirestore(workspaceCtx, target.id, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao liberar reserva.", "error")
      );
    }
    mirrorInventoryToSupabase(updatedItem);

    logAudit(
      resObj.numeroPregao,
      `Liberou reserva de ${resObj.qtd} ${target.unidade} de "${target.nome}" para saldo livre.`
    );
    showToast("Reserva liberada para o saldo disponível!", "info");
  };

  const handleSaveCatalogMaterial = (payload: CatalogMaterialSavePayload) => {
    const today = new Date().toISOString().slice(0, 10);
    const matchKey = (payload.originalMaterialKey || payload.nome).trim().toLowerCase();
    const updatedSuppliers: Supplier[] = [];

    const nextList = suppliers.map((sup) => {
      const isSelected = payload.supplierIds.includes(sup.id);
      const existingMatchIdx = (sup.produtos || []).findIndex(
        (p) => p.nome.trim().toLowerCase() === matchKey || p.nome.trim().toLowerCase() === payload.nome.trim().toLowerCase()
      );

      let nextProdutos = [...(sup.produtos || [])];
      let changed = false;

      if (isSelected) {
        const chosenPrice = payload.perSupplierPrices?.[sup.id] ?? payload.preco;
        const entry = {
          id: existingMatchIdx >= 0 ? nextProdutos[existingMatchIdx].id : `p-${Date.now()}-${sup.id.slice(-4)}`,
          nome: payload.nome,
          sku: payload.sku,
          unidade: payload.unidade,
          categoria: payload.categoria,
          prazoEntrega: payload.prazoEntrega,
          preco: Number(chosenPrice) || 0,
          dataCotacao: today,
          link: payload.link,
        };
        if (existingMatchIdx >= 0) {
          nextProdutos[existingMatchIdx] = entry;
        } else {
          nextProdutos = [entry, ...nextProdutos];
        }
        changed = true;
      } else if (payload.originalMaterialKey && existingMatchIdx >= 0) {
        nextProdutos = nextProdutos.filter((_, idx) => idx !== existingMatchIdx);
        changed = true;
      }

      if (changed) {
        const updatedSup = { ...sup, produtos: nextProdutos };
        updatedSuppliers.push(updatedSup);
        return updatedSup;
      }
      return sup;
    });

    setSuppliers(nextList);
    if (workspaceCtx) {
      for (const sup of updatedSuppliers) {
        void updateSupplierInFirestore(workspaceCtx, sup.id, {
          produtos: sup.produtos,
        }).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao sincronizar catálogo.", "error")
        );
      }
    }

    logAudit(
      "Catálogo de Materiais",
      `Vinculou "${payload.nome}" (${payload.unidade}) a ${payload.supplierIds.length} fornecedor(es).`
    );
    showToast(`Material "${payload.nome}" salvo e disponível com 1 clique na Cotação!`);
  };

  // Radar PNCP Search (Servidor + PNCP Direto + AllOrigins CORS Fallback + Contingência sem trava de valor)
  const markRadarSeenAndComputeNew = (list: RadarOpportunity[]) => {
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
      new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    );
    try {
      const compact = Array.from(seenSet).slice(-500);
      seenRadarIdsRef.current = new Set(compact);
      localStorage.setItem("nexlic_radar_seen_ids", JSON.stringify(compact));
    } catch {
      // ignore
    }
    return freshIds;
  };

  const handleSearchPNCP = async (overrides?: {
    minVal?: string;
    maxVal?: string;
    uf?: string;
    portal?: string;
    modalidade?: string;
    niche?: string;
    keyword?: string;
    orgao?: string;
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
    const pubStartVal = (overrides?.pubStart ?? radarPubStart).trim();
    const pubEndVal = (overrides?.pubEnd ?? radarPubEnd).trim();
    const munVal =
      overrides && "municipio" in overrides ? overrides.municipio ?? null : radarMunicipio;
    const targetPage = Math.max(1, Number(overrides?.page ?? 1));
    const appendMode = Boolean(overrides?.appendMode);

    const filterSig = `${minStr}|${maxStr}|${ufVal}|${munVal?.ibge || ""}|${portalVal}|${modVal}|${nicheVal}|${kwVal}|${orgaoVal}|${pubStartVal}|${pubEndVal}`;
    const cacheKey = `${filterSig}#p${targetPage}`;

    if (overrides?.useCache && !appendMode) {
      const cached = radarCacheRef.current.get(cacheKey);
      if (cached) {
        setRadarPage(targetPage);
        setRadarTotalPages(cached.totalPages);
        setRadarTotalRecords(cached.totalRecords);
        setRadarOpportunities(cached.opportunities);
        setRadarStatusBanner({ mode: cached.mode, text: cached.text });
        return { totalPages: cached.totalPages, totalRecords: cached.totalRecords, fetchedCount: cached.opportunities.length };
      }
    }

    if (!appendMode && targetPage === 1 && !overrides?.useCache) {
      radarCacheRef.current.clear();
    }

    const normCity = (t: string) =>
      t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const matchCity = (cityName: string) =>
      !munVal || ufVal === "TODOS" || normCity(cityName) === normCity(munVal.nome);

    const parsedMin = minStr !== "" && Number.isFinite(Number(minStr)) && Number(minStr) > 0 ? Number(minStr) : null;
    const parsedMax = maxStr !== "" && Number.isFinite(Number(maxStr)) && Number(maxStr) > 0 ? Number(maxStr) : null;

    const triggerNewOpportunityAlerts = (ops: RadarOpportunity[], freshIds: string[]) => {
      if (freshIds.length === 0) return { notifyCount: 0, shouldToast: false };
      const freshSet = new Set(freshIds);
      const activeKws = radarKeywords.filter((k) => k.ativo);
      const relevantFresh = radarAlertHighMatchOnly
        ? ops.filter((op) => {
            if (!freshSet.has(op.id)) return false;
            const c = evaluateOpportunityCompatibility(op, inventory, suppliers, activeKws, portalFees);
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

    setRadarLoading(true);
    try {
      // 1) Tenta Proxy Autenticado do Servidor quando disponível
      const qs = new URLSearchParams({
        uf: ufVal,
        modalidade: modVal,
        portal: portalVal,
        niche: nicheVal,
        keyword: kwVal,
        pagina: String(targetPage),
        tamanhoPagina: String(radarPageSize),
      });
      if (munVal && ufVal !== "TODOS") qs.set("codigoMunicipioIbge", munVal.ibge);
      if (parsedMin !== null) qs.set("minValue", String(parsedMin));
      if (parsedMax !== null) qs.set("maxValue", String(parsedMax));
      if (orgaoVal) qs.set("orgao", orgaoVal);
      if (pubStartVal) qs.set("dataInicial", pubStartVal.replace(/-/g, ""));
      if (pubEndVal) qs.set("dataFinal", pubEndVal.replace(/-/g, ""));

      try {
        const res = await apiFetch(`/api/pncp/opportunities?${qs.toString()}`, {
          signal: overrides?.signal,
        });
        if (res.status === 401 || res.status === 403) {
          return { totalPages: 1, totalRecords: 0, fetchedCount: 0 };
        }
        if (res.ok) {
          const data = (await res.json()) as {
            source: string;
            apiSource?: string;
            consultedAt?: string;
            opportunities: RadarOpportunity[];
            page?: number;
            totalPages?: number;
            totalRecords?: number;
          };
          if (data.source === "live" && Array.isArray(data.opportunities)) {
            setRadarApiSource(data.apiSource || "API Oficial PNCP (pncp.gov.br)");
            setLastConsultedAt(data.consultedAt || new Date().toISOString());

            const filteredOps = deduplicateOpportunities(
              data.opportunities.filter((o) => matchCity(String(o.municipio || "")))
            );
            const totalPgs = Math.max(1, Number(data.totalPages) || 1);
            const totalRecs = Math.max(
              filteredOps.length,
              Number(data.totalRecords) || filteredOps.length
            );
            setRadarPage(targetPage);
            setRadarTotalPages(totalPgs);
            setRadarTotalRecords(totalRecs);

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
          return { totalPages: 1, totalRecords: 0, fetchedCount: 0 };
        }
        // Segue para consulta direta PNCP / AllOrigins
      }

      // 2) Consulta direta na API pública do PNCP + fallback automático via AllOrigins CORS
      const today = new Date();
      const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const fmtDate = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
      const startYmd = pubStartVal ? pubStartVal.replace(/-/g, "") : fmtDate(sevenDaysAgo);
      const endYmd = pubEndVal ? pubEndVal.replace(/-/g, "") : fmtDate(today);
      const dataIniParam = startYmd <= endYmd ? startYmd : endYmd;
      const dataFimParam = startYmd <= endYmd ? endYmd : startYmd;
      const ufParam = ufVal && ufVal !== "TODOS" ? `&uf=${encodeURIComponent(ufVal)}` : "";
      const modCodes = modVal === "TODOS" ? ["8", "6"] : [modVal || "8"];

      const classifyClientCategory = (texto: string): string => {
        const t = texto.toLowerCase();
        if (/(computador|notebook|monitor|ssd|impressora|mouse|teclado|ti|inform|eletr[oô]n|toner)/.test(t)) {
          return "Eletrônicos / Informática";
        }
        if (/(limpeza|higiene|detergente|desinfetante|papel higi[eê]nico|sab[aã]o|vassoura|saco de lixo)/.test(t)) {
          return "Material de Limpeza";
        }
        if (/(escrit[oó]rio|papel a4|caneta|pasta|grampeador|caderno|envelope|expediente)/.test(t)) {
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

      const fetchPncpDirectOrProxy = async (code: string): Promise<{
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
            // CORS bloqueado no navegador — tenta proxy público AllOrigins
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

      const settled = await Promise.allSettled(modCodes.map((c) => fetchPncpDirectOrProxy(c)));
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
            const key = String(row.numeroControlePNCP || `${row.anoCompra}-${row.sequencialCompra}`);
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
            dataPublicacaoPncp: c.dataPublicacaoPncp ? String(c.dataPublicacaoPncp) : undefined,
            dataAberturaProposta: c.dataAberturaProposta ? String(c.dataAberturaProposta) : undefined,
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
          const matchKw =
            !kwVal ||
            item.objeto.toLowerCase().includes(kwVal) ||
            item.orgao.toLowerCase().includes(kwVal);
          const matchOrgao =
            !orgaoVal ||
            item.orgao.toLowerCase().includes(orgaoVal) ||
            item.cnpjOrgao.toLowerCase().includes(orgaoVal) ||
            (item.unidadeNome || "").toLowerCase().includes(orgaoVal);
          return matchPortal && matchNiche && matchKw && matchOrgao && matchCity(item.municipio);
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
      return { totalPages: maxTotalPages, totalRecords: finalTotalRecords, fetchedCount: dedupedLive.length };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { totalPages: radarTotalPages, totalRecords: radarTotalRecords, fetchedCount: 0 };
      }
      if (!appendMode) {
        const filtered = deduplicateOpportunities(
          INITIAL_RADAR_OPPORTUNITIES.filter((op) => {
            const matchMin = parsedMin === null || op.valorEstimado >= parsedMin;
            const matchMax = parsedMax === null || op.valorEstimado <= parsedMax;
            const matchUf = ufVal === "TODOS" || op.uf === ufVal;
            const matchPortal = portalVal === "TODOS" || op.portal === portalVal;
            const matchNiche = nicheVal === "TODOS" || op.categoria === nicheVal;
            const matchKw =
              !kwVal ||
              op.objeto.toLowerCase().includes(kwVal) ||
              op.orgao.toLowerCase().includes(kwVal);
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
      setRadarLoading(false);
    }
  };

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
    const controller = new AbortController();
    radarAbortRef.current = controller;
    const startPage = radarPage + 1;
    const totalToFetch = maxPagesToLoad - startPage + 1;
    setBatchLoadingProgress({ current: 0, total: totalToFetch });

    try {
      let step = 0;
      for (let p = startPage; p <= maxPagesToLoad; p += 1) {
        if (controller.signal.aborted) break;
        step += 1;
        setBatchLoadingProgress({ current: step, total: totalToFetch });
        await handleSearchPNCP({
          page: p,
          appendMode: true,
          silent: true,
          signal: controller.signal,
        });
      }
      if (!controller.signal.aborted) {
        showToast(`Carregamento em lote concluído até a página ${maxPagesToLoad}!`);
      }
    } finally {
      radarAbortRef.current = null;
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

  const handleClearRadarFilters = () => {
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
    setRadarPubStart("");
    setRadarPubEnd("");
    setRadarDeadlineFilter("TODAS");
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
      minVal: wl.minVal,
      maxVal: wl.maxVal,
      pubStart: wl.pubStart || "",
      pubEnd: wl.pubEnd || "",
      municipio: null,
      page: 1,
    });
    showToast(`Watchlist "${wl.nome}" aplicada! Consultando PNCP...`, "info");
  };

  const handleImportRadarWithItems = (
    op: RadarOpportunity,
    fetchedItems: PncpItemDetail[]
  ) => {
    const newId = `lic-${Date.now()}`;
    const exactUrl = buildExactPncpUrl(
      op.numeroControlePNCP,
      op.cnpjOrgao,
      op.anoCompra,
      op.sequencialCompra
    );
    const mappedItems: TenderItem[] =
      fetchedItems.length > 0
        ? fetchedItems.map((fi, idx) => ({
            id: `it-${Date.now()}-${idx}`,
            numero: Number(fi.numeroItem) || idx + 1,
            descricao: fi.descricao || op.objeto,
            unidade: fi.unidadeMedida || "UN",
            qtd: Math.max(1, Number(fi.quantidade) || 1),
            valorRef: Math.max(0, Number(fi.valorUnitarioEstimado) || 0),
            termoBusca: (fi.descricao || op.objeto).split(" ").slice(0, 6).join(" "),
            custoFornecedor: 0,
            frete: 0,
            impostoPerc: globalParams.defaultImposto,
            margemPerc: globalParams.defaultMargem,
            marcaModelo: "",
            concorrenteAtual: 0,
            meuLanceAtual: 0,
          }))
        : op.itensSugeridos && op.itensSugeridos.length > 0
          ? op.itensSugeridos.map((it, idx) => ({
              ...it,
              id: `it-${Date.now()}-${idx}`,
              concorrenteAtual: 0,
              meuLanceAtual: 0,
            }))
          : [
              {
                id: `it-${Date.now()}-1`,
                numero: 1,
                descricao: op.objeto,
                unidade: "UN",
                qtd: 1,
                valorRef: op.valorEstimado,
                termoBusca: op.objeto.split(" ").slice(0, 6).join(" "),
                custoFornecedor: 0,
                frete: 0,
                impostoPerc: globalParams.defaultImposto,
                margemPerc: globalParams.defaultMargem,
                marcaModelo: "",
                concorrenteAtual: 0,
                meuLanceAtual: 0,
              },
            ];

    const newTender: Tender = {
      id: newId,
      orgao: op.orgao,
      numeroPregao: `${op.modalidade} (${op.numeroControlePNCP?.slice(-9) || "PNCP"})`,
      portal: op.portal || "Compras.gov.br",
      linkDisputa: sanitizeHttpUrl(op.linkPncp) || exactUrl,
      objeto: op.objeto,
      dataSessao: op.dataEncerramento,
      prazoImpugnacao: op.dataEncerramento,
      valorEstimado: op.valorEstimado,
      categoria: op.categoria,
      criterioJulgamento: "Menor Preço por Item",
      status: "Em Cotação",
      resultado: "Em Andamento",
      valorFinalVencedor: 0,
      observacaoFinanceiro: "",
      aprovadoPor: "",
      dataAprovacao: "",
      empenho: {
        numero: "",
        dataRecebimento: "",
        prazoEntregaDias: 10,
        qtdConferida: "",
        valorConferido: 0,
        statusExecucao: "Aguardando Empenho",
      },
      dossieDisputa: [
        { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
        { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
        { id: `dd-${Date.now()}-3`, nome: "Declarações Lei 14.133/2021 & ME/EPP", status: "Anexado" },
      ],
      historicoLances: [],
      riscos: {
        qualificacaoTecnica:
          "Regularidade fiscal Federal, FGTS, CNDT e habilitação conforme instrumento convocatório.",
        amostras: "Informar marca e modelo exatos na proposta.",
        entregaGarantia: `Entrega em ${op.municipio || "Local do Órgão"}/${
          op.uf || "BR"
        }. Garantia legal mínima de 90 dias.`,
        alertasCriticos: `Conferir regras específicas do portal ${
          op.portal || "Compras.gov.br"
        } e frete CIF.`,
      },
      itens: mappedItems,
    };

    setTenders((prev) => [newTender, ...prev]);
    if (workspaceCtx) {
      void createTenderInFirestore(workspaceCtx, newTender).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar licitação.", "error")
      );
    }
    mirrorTenderToSupabase(newTender);
    setSelectedRadarOpportunity(null);
    setSelectedTenderId(newId);
    setBiddingTenderId(newId);
    setAnalysisSubTab("cotacao");
    setActiveTab("analisador");
    logAudit(
      newTender.numeroPregao,
      `Importou oportunidade do PNCP (${newTender.orgao}) com ${mappedItems.length} item(ns) para cotação.`
    );
    showToast(
      `Edital importado com ${mappedItems.length} item(ns) e salvo na nuvem!`
    );
  };

  const handleImportRadarToTender = (op: RadarOpportunity) => {
    handleImportRadarWithItems(op, []);
  };

  const updateTenderItem = (
    tenderId: string,
    itemId: string,
    field: keyof TenderItem,
    value: number | string | SupplierQuoteOption[] | PricingHistoryEntry[]
  ) => {
    const targetTender = tenders.find((t) => t.id === tenderId);
    if (!targetTender) return;
    const nextItens = targetTender.itens.map((it) =>
      it.id === itemId ? { ...it, [field]: value } : it
    );
    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? { ...t, itens: nextItens } : t))
    );

    if (workspaceCtx || supabaseUserIdRef.current) {
      const existingTimer = tenderItemsTimerRef.current.get(tenderId);
      if (existingTimer) clearTimeout(existingTimer);
      tenderItemsTimerRef.current.set(
        tenderId,
        setTimeout(() => {
          if (workspaceCtx) {
            void updateTenderInFirestore(workspaceCtx, tenderId, { itens: nextItens }).catch((e) =>
              showToast(e instanceof Error ? e.message : "Erro ao atualizar item.", "error")
            );
          }
          const latest = tendersRef.current.find((t) => t.id === tenderId);
          if (latest) {
            mirrorTenderToSupabase({ ...latest, itens: nextItens });
          }
        }, 350)
      );
    }
  };

  const handleApplyBatchMarginAndTax = () => {
    if (!selectedTender) return;
    const nextItens = selectedTender.itens.map((it) => ({
      ...it,
      margemPerc: Number(batchMarginInput),
      impostoPerc: Number(batchTaxInput),
    }));
    const updatedTender: Tender = { ...selectedTender, itens: nextItens };
    setTenders((prev) =>
      prev.map((t) => (t.id === selectedTender.id ? updatedTender : t))
    );
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, selectedTender.id, { itens: nextItens }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar margem.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    logAudit(
      selectedTender.numeroPregao,
      `Aplicou margem global de ${batchMarginInput}% e imposto de ${batchTaxInput}% em todos os itens.`
    );
    showToast(
      `Margem de ${batchMarginInput}% e imposto de ${batchTaxInput}% aplicados e salvos!`
    );
  };

  const handleAnalyzeEditalWithAI = async (linkDisputa?: string) => {
    if (!newEditalText.trim() && !newEditalPdf.base64) {
      showToast("Cole o texto do edital ou anexe um arquivo PDF primeiro.", "error");
      return;
    }
    setAnalyzingEdital(true);
    try {
      const response = await apiFetch("/api/analyze-bid", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          editalText: newEditalText,
          portal: newEditalPortal,
          pdfBase64: newEditalPdf.base64 || undefined,
          defaultImposto: globalParams.defaultImposto,
          defaultMargem: globalParams.defaultMargem,
        }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        if (response.status === 401) {
          throw new Error("Sessão expirada. Entre novamente no Supabase Auth.");
        }
        if (response.status === 503) {
          throw new Error(
            (err as { error?: string }).error ||
              "Serviço de IA indisponível no servidor (verifique GEMINI_API_KEY)."
          );
        }
        throw new Error((err as { error?: string }).error || "Falha na análise IA");
      }
      const parsed = (await response.json()) as {
        orgao: string;
        numeroPregao: string;
        objeto: string;
        valorEstimado: number;
        criterioJulgamento: string;
        riscos: Tender["riscos"];
        itens: TenderItem[];
      };

      const newId = `lic-${Date.now()}`;
      const created: Tender = {
        id: newId,
        orgao: parsed.orgao || "Órgão Licitante",
        numeroPregao: parsed.numeroPregao || "Dispensa / Pregão",
        portal: newEditalPortal,
        linkDisputa: sanitizeHttpUrl(linkDisputa) || "",
        objeto: parsed.objeto || "Objeto extraído do edital",
        dataSessao: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        prazoImpugnacao: new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
        valorEstimado: Number(parsed.valorEstimado) || 0,
        criterioJulgamento: parsed.criterioJulgamento || "Menor Preço por Item",
        status: "Em Cotação",
        resultado: "Em Andamento",
        valorFinalVencedor: 0,
        observacaoFinanceiro: "",
        aprovadoPor: "",
        dataAprovacao: "",
        empenho: {
          numero: "",
          dataRecebimento: "",
          prazoEntregaDias: 10,
          qtdConferida: "",
          valorConferido: 0,
          statusExecucao: "Aguardando Empenho",
        },
        dossieDisputa: [
          { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
          { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
          { id: `dd-${Date.now()}-3`, nome: "Declarações Lei 14.133/2021", status: "Anexado" },
        ],
        historicoLances: [],
        riscos: parsed.riscos,
        itens: parsed.itens || [],
      };

      setTenders((prev) => [created, ...prev]);
      if (workspaceCtx) {
        await createTenderInFirestore(workspaceCtx, created);
      }
      mirrorTenderToSupabase(created);
      setSelectedTenderId(newId);
      setBiddingTenderId(newId);
      setShowNewTenderModal(false);
      setExternalImportOpen(false);
      setNewEditalText("");
      setNewEditalPdf({ base64: "", name: "" });
      setAnalysisSubTab("cotacao");
      setActiveTab("analisador");
      logAudit(
        created.numeroPregao,
        `Analisou edital via IA e extraiu ${created.itens.length} itens.`
      );
      showToast("Edital analisado com IA e salvo!");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao processar edital com IA.";
      showToast(msg, "error");
    } finally {
      setAnalyzingEdital(false);
    }
  };

  const handleCreateManualTender = (draft: ManualTenderDraft) => {
    const newId = `lic-${Date.now()}`;
    const items: TenderItem[] = draft.itens.map((it, idx) => ({
      id: `it-${Date.now()}-${idx}`,
      numero: idx + 1,
      descricao: it.descricao,
      unidade: it.unidade || "UN",
      qtd: Math.max(1, Number(it.qtd) || 1),
      valorRef: Math.max(0, Number(it.valorRef) || 0),
      termoBusca: it.descricao.split(" ").slice(0, 6).join(" "),
      custoFornecedor: Math.max(0, Number(it.custoFornecedor) || 0),
      frete: Math.max(0, Number(it.frete) || 0),
      impostoPerc: Math.max(0, Number(it.impostoPerc) ?? globalParams.defaultImposto),
      margemPerc: Math.max(0, Number(it.margemPerc) ?? globalParams.defaultMargem),
      marcaModelo: "",
      concorrenteAtual: 0,
      meuLanceAtual: 0,
    }));
    const valorEstimado = items.reduce(
      (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.valorRef) || 0),
      0
    );
    const created: Tender = {
      id: newId,
      orgao: draft.orgao,
      numeroPregao: draft.numeroPregao,
      portal: draft.portal || "Compras.gov.br",
      linkDisputa: sanitizeHttpUrl(draft.linkDisputa) || "",
      objeto: draft.objeto,
      dataSessao: draft.dataSessao || new Date().toISOString(),
      prazoImpugnacao: draft.dataSessao || new Date().toISOString(),
      valorEstimado,
      criterioJulgamento: "Menor Preço por Item",
      status: "Em Cotação",
      resultado: "Em Andamento",
      valorFinalVencedor: 0,
      observacaoFinanceiro: "",
      aprovadoPor: "",
      dataAprovacao: "",
      empenho: {
        numero: "",
        dataRecebimento: "",
        prazoEntregaDias: 10,
        qtdConferida: "",
        valorConferido: 0,
        statusExecucao: "Aguardando Empenho",
      },
      dossieDisputa: [
        { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
        { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
        { id: `dd-${Date.now()}-3`, nome: "Declarações Lei 14.133/2021 & ME/EPP", status: "Anexado" },
      ],
      historicoLances: [],
      riscos: {
        qualificacaoTecnica: "Conferir exigências de habilitação do edital.",
        amostras: "Informar marca/modelo na proposta comercial.",
        entregaGarantia: "Verificar prazo e endereço de entrega no Termo de Referência.",
        alertasCriticos: `Conferir regras do portal ${draft.portal || "Compras.gov.br"} e custos de frete.`,
      },
      itens: items,
    };

    setTenders((prev) => [created, ...prev]);
    if (workspaceCtx) {
      void createTenderInFirestore(workspaceCtx, created).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar pregão.", "error")
      );
    }
    mirrorTenderToSupabase(created);
    setSelectedTenderId(newId);
    setBiddingTenderId(newId);
    setShowNewTenderModal(false);
    setExternalImportOpen(false);
    logAudit(
      created.numeroPregao,
      `Cadastrou manualmente o pregão ${created.numeroPregao} (${created.orgao} • ${created.portal}) com ${items.length} item(ns).`
    );
    showToast(`Pregão "${created.numeroPregao}" cadastrado e pronto para disputa!`);
  };

  const handleUpdateTenderMeta = (
    tenderId: string,
    patch: Partial<
      Pick<Tender, "numeroPregao" | "orgao" | "portal" | "linkDisputa" | "dataSessao" | "objeto">
    >
  ) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const updatedTender: Tender = { ...target, ...patch };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    const timerKey = `meta-${tenderId}`;
    const existingTimer = tenderItemsTimerRef.current.get(timerKey);
    if (existingTimer) clearTimeout(existingTimer);
    tenderItemsTimerRef.current.set(
      timerKey,
      setTimeout(() => {
        if (workspaceCtx) {
          void updateTenderInFirestore(workspaceCtx, tenderId, patch).catch((e) =>
            showToast(e instanceof Error ? e.message : "Erro ao atualizar licitação.", "error")
          );
        }
        const latest = tendersRef.current.find((t) => t.id === tenderId);
        if (latest) {
          mirrorTenderToSupabase(latest);
        }
      }, 350)
    );
  };

  const handleAddTenderItem = (tenderId: string) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const nextNum =
      target.itens.length > 0
        ? Math.max(...target.itens.map((it) => Number(it.numero) || 0)) + 1
        : 1;
    const newItem: TenderItem = {
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      numero: nextNum,
      descricao: `Item ${nextNum} — Especificação do Edital`,
      unidade: "UN",
      qtd: 1,
      valorRef: 0,
      termoBusca: "",
      custoFornecedor: 0,
      frete: 0,
      impostoPerc: globalParams.defaultImposto,
      margemPerc: globalParams.defaultMargem,
      marcaModelo: "",
      concorrenteAtual: 0,
      meuLanceAtual: 0,
    };
    const nextItens = [...target.itens, newItem];
    const updatedTender: Tender = { ...target, itens: nextItens };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, { itens: nextItens }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao adicionar item.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    showToast(`Item #${nextNum} adicionado ao pregão!`);
  };

  const handleRemoveTenderItem = (tenderId: string, itemId: string) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const nextItens = target.itens
      .filter((it) => it.id !== itemId)
      .map((it, idx) => ({ ...it, numero: idx + 1 }));
    const updatedTender: Tender = { ...target, itens: nextItens };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, { itens: nextItens }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao remover item.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    showToast("Item removido do pregão.", "info");
  };

  const handleRunAdAuditor = async () => {
    if (!auditorModal.adText.trim() || !auditorModal.item) return;
    setAuditorModal((prev) => ({ ...prev, loading: true, result: null }));
    try {
      const res = await apiFetch("/api/audit-ad", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          itemDescription: auditorModal.item.descricao,
          adText: auditorModal.adText,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(
          res.status === 401
            ? "Sessão expirada. Faça login novamente no Supabase Auth."
            : (err as { error?: string }).error || "Falha ao auditar anúncio"
        );
      }
      const data = (await res.json()) as { verdict: string; explanation: string };
      setAuditorModal((prev) => ({
        ...prev,
        loading: false,
        result: `[${data.verdict}]\n${data.explanation}`,
      }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erro ao auditar compatibilidade.";
      setAuditorModal((prev) => ({ ...prev, loading: false, result: `Erro: ${msg}` }));
    }
  };

  const generateLegalDocumentText = (
    type: LegalDocType,
    motivo: string,
    tenderOverride?: Tender
  ): string => {
    const targetTender = tenderOverride || selectedTender;
    if (!targetTender) return "";
    const hoje = new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
    const principalRep =
      company.sociosRepresentantes?.find((r) => r.principal) ||
      company.sociosRepresentantes?.[0];
    const repNome = principalRep?.nome || company.representante;
    const repCpf = principalRep?.cpf || company.cpfRepresentante;
    const repCargo = principalRep?.cargo || company.cargoRepresentante;

    if (type === "esclarecimento" || type === "impugnacao") {
      const titulo =
        type === "impugnacao"
          ? "IMPUGNAÇÃO AO EDITAL / AVISO DE CONTRATAÇÃO DIRETA"
          : "PEDIDO DE ESCLARECIMENTO";
      return (
        `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / PREGOEIRO(A) DO(A) ${targetTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${targetTender.numeroPregao}\n` +
        `Objeto: ${targetTender.objeto}\n\n` +
        `${company.razaoSocial}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${company.cnpj}, com sede na ${company.endereco}, vem, tempestivamente, com fulcro no art. 164 da Lei nº 14.133/2021, apresentar o presente\n\n` +
        `${titulo}\n\n` +
        `1. DOS FATOS E FUNDAMENTOS\n` +
        `Ao analisar as condições do instrumento convocatório em epígrafe, verificou-se a seguinte questão que demanda esclarecimento/retificação para garantir a ampla competitividade e a seleção da proposta mais vantajosa (art. 11 da Lei nº 14.133/2021):\n` +
        `• Ponto Questionado: ${motivo}.\n\n` +
        `2. DO PEDIDO\n` +
        `Diante do exposto, requer o recebimento e acolhimento da presente manifestação, esclarecendo ou retificando o Termo de Referência antes da abertura da sessão pública.\n\n` +
        `Nestes termos, pede deferimento.\n` +
        `${hoje}.\n\n` +
        `_____________________________________________________\n` +
        `${repNome} — ${repCargo}\n` +
        `${company.razaoSocial} | CNPJ: ${company.cnpj}`
      );
    }

    if (type === "recurso") {
      return (
        `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / AUTORIDADE COMPETENTE DO(A) ${targetTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${targetTender.numeroPregao}\n\n` +
        `RAZÕES DE RECURSO ADMINISTRATIVO (Art. 165, I da Lei nº 14.133/2021)\n\n` +
        `Recorrente: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n\n` +
        `1. DA TEMPESTIVIDADE E SÍNTESE DOS FATOS\n` +
        `Manifestada tempestivamente a intenção de recorrer durante a sessão pública, apresenta-se as razões recursais em face da decisão que: ${motivo}.\n\n` +
        `2. DO DIREITO E DA VINCULAÇÃO AO EDITAL\n` +
        `Nos termos dos arts. 5º e 59 da Lei nº 14.133/2021, o julgamento deve observar estritamente os critérios objetivos do edital, devendo ser desclassificada a proposta que desconforme com as especificações técnicas exigidas ou que não comprove exequibilidade.\n\n` +
        `3. DO PEDIDO\n` +
        `Requer o provimento do presente recurso para reformar a decisão recorrida, prosseguindo-se com a convocação da proposta subsequente habilitada.\n\n` +
        `${hoje}.\n\n` +
        `_____________________________________________________\n` +
        `${repNome} — ${repCargo}\n` +
        `${company.razaoSocial} | CNPJ: ${company.cnpj}`
      );
    }

    if (type === "contrarrazoes") {
      return (
        `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / AUTORIDADE COMPETENTE DO(A) ${targetTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${targetTender.numeroPregao}\n` +
        `Objeto: ${targetTender.objeto}\n\n` +
        `CONTRARRAZÕES AO RECURSO ADMINISTRATIVO (Art. 165, § 4º da Lei nº 14.133/2021)\n\n` +
        `Recorrida: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n\n` +
        `1. DA TEMPESTIVIDADE E SÍNTESE DA DECISÃO RECORRIDA\n` +
        `Intimada para apresentar contrarrazões ao recurso administrativo interposto nos autos do processo em epígrafe, a empresa Recorrida vem demonstrar a plena legalidade da decisão que a declarou vencedora/habilitada, especialmente quanto ao ponto alegado: ${motivo}.\n\n` +
        `2. DO ATENDIMENTO INTEGRAL AO EDITAL E DA VANTAJOSIDADE\n` +
        `A proposta comercial e os documentos de habilitação apresentados pela Recorrida cumprem integralmente as especificações do Termo de Referência e os princípios da vinculação ao edital, isonomia e seleção da proposta mais vantajosa (arts. 5º e 11 da Lei nº 14.133/2021), sendo improcedentes as razões recursais.\n\n` +
        `3. DO PEDIDO\n` +
        `Diante do exposto, requer o total DESPROVIMENTO do recurso administrativo interposto, mantendo-se incólume a decisão do(a) Pregoeiro(a) / Agente de Contratação com a consequente adjudicação e homologação do certame.\n\n` +
        `${hoje}.\n\n` +
        `_____________________________________________________\n` +
        `${repNome} — ${repCargo}\n` +
        `${company.razaoSocial} | CNPJ: ${company.cnpj}`
      );
    }

    return (
      `DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021 E LC Nº 123/2006)\n\n` +
      `À(O): ${targetTender.orgao}\n` +
      `Processo: ${targetTender.numeroPregao}\n\n` +
      `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj}, sediada em ${company.endereco}, por intermédio de seu representante legal ${repNome}, CPF nº ${repCpf}, DECLARA, sob as penas da lei:\n\n` +
      `1. HABILITAÇÃO: Que atende plenamente aos requisitos de habilitação exigidos no instrumento convocatório, respondendo pela veracidade das informações prestadas (art. 63, I da Lei nº 14.133/2021);\n` +
      `2. INEXISTÊNCIA DE IMPEDIMENTO: Que não está impedida de licitar ou contratar com a Administração Pública e não possui fatos supervenientes impeditivos;\n` +
      `3. TRABALHO DE MENOR: Que não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 anos, salvo na condição de aprendiz a partir de 14 anos (art. 7º, XXXIII da CF/88);\n` +
      `4. RESERVA DE CARGOS: Que cumpre as exigências de reserva de cargos para pessoa com deficiência e para reabilitado da Previdência Social previstas em lei (art. 63, IV da Lei nº 14.133/2021);\n` +
      `5. PROPOSTA INDEPENDENTE E CUSTOS: Que sua proposta econômica compreende a integralidade dos custos para atendimento dos direitos trabalhistas e entrega total do objeto (art. 63, § 1º da Lei nº 14.133/2021);\n` +
      `6. ENQUADRAMENTO ME/EPP: Que se enquadra como ${company.enquadramento}, fazendo jus ao tratamento diferenciado da Lei Complementar nº 123/2006 e observando o limite de receita bruta do art. 4º, § 2º da Lei nº 14.133/2021.\n\n` +
      `${hoje}.\n\n` +
      `_____________________________________________________\n` +
      `${repNome} — ${repCargo}\n` +
      `${company.razaoSocial} | CNPJ: ${company.cnpj}`
    );
  };

  const handleQuickUndercut = (
    tender: Tender,
    item: TenderItem,
    mode: "0.01" | "0.5%" | "1%" | "0.10" | "0.50" | "1.00"
  ) => {
    const rival = Number(item.concorrenteAtual) || Number(item.valorRef) || 0;
    if (rival <= 0) {
      showToast(
        "Informe primeiro o valor do Melhor Lance Concorrente (ou Valor de Referência).",
        "info"
      );
      return;
    }
    let nextBid = rival;
    if (mode === "0.01") nextBid = Math.max(0.01, rival - 0.01);
    if (mode === "0.5%") nextBid = Math.max(0.01, rival * 0.995);
    if (mode === "1%") nextBid = Math.max(0.01, rival * 0.99);
    if (mode === "0.10") nextBid = Math.max(0.01, rival - 0.1);
    if (mode === "0.50") nextBid = Math.max(0.01, rival - 0.5);
    if (mode === "1.00") nextBid = Math.max(0.01, rival - 1.0);

    nextBid = Number(nextBid.toFixed(2));
    updateTenderItem(tender.id, item.id, "meuLanceAtual", nextBid);
  };

  const handleRegisterBidLog = (tender: Tender, item: TenderItem, isSafe: boolean) => {
    const bidVal = Number(item.meuLanceAtual) || 0;
    if (bidVal <= 0) return;

    const newEntry = {
      id: `hl-${Date.now()}`,
      itemNumero: item.numero,
      valor: bidVal,
      horario: new Date().toLocaleTimeString("pt-BR"),
      status: isSafe ? "Lance Seguro" : "Abaixo do Piso!",
    };

    const nextHistory = [newEntry, ...(tender.historicoLances || [])].slice(0, 100);
    const updatedTender: Tender = { ...tender, historicoLances: nextHistory };
    setTenders((prev) =>
      prev.map((t) => (t.id === tender.id ? updatedTender : t))
    );

    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tender.id, {
        historicoLances: nextHistory,
      }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao registrar lance.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);

    logAudit(
      tender.numeroPregao,
      `Registrou lance de ${formatCurrency(bidVal)} no Item #${item.numero} (${newEntry.status}).`
    );
    showToast(`Lance de ${formatCurrency(bidVal)} registrado no histórico da sessão!`);
  };

  const handleBatchApproveTenders = (idsToApprove: string[]) => {
    if (!idsToApprove || idsToApprove.length === 0) return;
    const approver = authUser?.nome || "Administrador";
    const approvedAt = new Date().toISOString();
    const obs = "Preços e margens aprovados para disputa.";

    setTenders((prev) =>
      prev.map((t) =>
        idsToApprove.includes(t.id)
          ? {
              ...t,
              status: "Aprovado para Disputa",
              aprovadoPor: approver,
              dataAprovacao: approvedAt,
              observacaoFinanceiro: obs,
            }
          : t
      )
    );

    if (workspaceCtx) {
      for (const id of idsToApprove) {
        void updateTenderInFirestore(workspaceCtx, id, {
          status: "Aprovado para Disputa",
          aprovadoPor: approver,
          dataAprovacao: approvedAt,
          observacaoFinanceiro: obs,
        }).catch((e) =>
          showToast(e instanceof Error ? e.message : "Erro ao aprovar cotação.", "error")
        );
      }
    }
    for (const t of tenders) {
      if (idsToApprove.includes(t.id)) {
        mirrorTenderToSupabase({
          ...t,
          status: "Aprovado para Disputa",
          aprovadoPor: approver,
          dataAprovacao: approvedAt,
          observacaoFinanceiro: obs,
        });
      }
    }

    logAudit(
      `Lote (${idsToApprove.length} licitações)`,
      `Aprovou ${idsToApprove.length} cotação(ões) em lote para disputa.`,
      {
        modulo: "Financeiro",
        operacao: "APPROVE",
        registro_id: idsToApprove.join(","),
        depois: { aprovados: idsToApprove, aprovadoPor: approver, dataAprovacao: approvedAt },
      }
    );
    showToast(`${idsToApprove.length} cotação(ões) aprovada(s) para disputa!`);
  };

  const handleExportAuditCSV = (logsToExport?: AuditLog[]) => {
    const dataset = logsToExport && logsToExport.length >= 0 ? logsToExport : auditLogs;
    const csvContent = buildAuditCsv(dataset, formatDate);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Relatorio_Auditoria_NEXLIC_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    logAudit(
      "Auditoria",
      `Exportou relatório de auditoria em CSV (${dataset.length} registro(s)).`,
      { modulo: "Empresa & Usuários", operacao: "EXPORT", registro_id: `csv-${dataset.length}` }
    );
    showToast(`Relatório de auditoria exportado em CSV (${dataset.length} registros)!`);
  };

  const handleLookupReceitaCnpj = async (cnpj: string): Promise<ReceitaCnpjData | null> => {
    // Aceita o CNPJ tradicional (14 números) e o novo alfanumérico (14 caracteres)
    const clean = cnpj.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    if (clean.length !== 14) {
      showToast("Informe um CNPJ com 14 caracteres para consultar a Receita Federal.", "error");
      return null;
    }
    const cnpjFmt = clean.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
    const stamp = new Date().toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });

    const mapOpenData = (d: Record<string, unknown>, fonte: string): ReceitaCnpjData => ({
      cnpj: cnpjFmt,
      razaoSocial: String(d.razao_social || ""),
      nomeFantasia: String(d.nome_fantasia || d.razao_social || ""),
      situacaoCadastral: String(d.descricao_situacao_cadastral || "DESCONHECIDA"),
      dataAbertura: String(d.data_inicio_atividade || ""),
      cnaePrincipal: `${String(d.cnae_fiscal || "")} - ${String(d.cnae_fiscal_descricao || "")}`.trim(),
      naturezaJuridica: String(d.natureza_juridica || ""),
      porte: String(d.porte || d.descricao_porte || ""),
      simplesNacional: typeof d.opcao_pelo_simples === "boolean" ? d.opcao_pelo_simples : null,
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
              qualificacao: s?.qualificacao_socio ? String(s.qualificacao_socio) : undefined,
            }))
            .filter((s) => Boolean(s.nome))
        : [],
      consultadoEm: new Date().toISOString(),
      fonte: `${fonte} • consultado em ${stamp}`,
    });

    const fetchJson = async (url: string, headers?: Record<string, string>) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json", ...(headers || {}) },
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        return { ok: res.ok, status: res.status, body };
      } finally {
        clearTimeout(timer);
      }
    };

    let notFound = false;

    // 1) BrasilAPI (dados abertos da Receita Federal) — direto do navegador
    try {
      const r = await fetchJson(`https://brasilapi.com.br/api/cnpj/v1/${clean}`);
      if (r.ok && r.body) {
        const data = mapOpenData(r.body, "Receita Federal (via BrasilAPI)");
        showToast(`Receita Federal: ${data.razaoSocial} (${data.situacaoCadastral})`);
        return data;
      }
      if (r.status === 400 || r.status === 404) notFound = true;
    } catch {
      // segue para o próximo serviço
    }

    // 2) Minha Receita (mesma base aberta da Receita) — alternativa
    try {
      const r = await fetchJson(`https://minhareceita.org/${clean}`);
      if (r.ok && r.body && r.body.razao_social) {
        const data = mapOpenData(r.body, "Receita Federal (via Minha Receita)");
        showToast(`Receita Federal: ${data.razaoSocial} (${data.situacaoCadastral})`);
        return data;
      }
      if (r.status === 400 || r.status === 404) notFound = true;
    } catch {
      // segue para o servidor, se existir
    }

    // 3) Servidor do app (só existe quando o app roda com server.ts, como no AI Studio)
    try {
      const res = await apiFetch(`/api/receita/cnpj/${clean}`);
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as ReceitaCnpjData | null;
        if (body) {
          showToast(`Receita Federal: ${body.razaoSocial} (${body.situacaoCadastral})`);
          return body;
        }
      }
    } catch {
      // sem servidor ou sessão expirada
    }

    showToast(
      notFound
        ? "CNPJ não encontrado na base aberta da Receita Federal. Confira os números."
        : "Não foi possível consultar a Receita agora (serviço instável ou sem internet). Tente novamente em instantes.",
      "error"
    );
    return null;
  };

  const handleUpdateComplianceValidity = (docId: string, validade: string) => {
    const existing = complianceDocs.find((d) => d.id === docId);
    const updated: ComplianceDoc | undefined = existing ? { ...existing, validade } : undefined;
    setComplianceDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, validade } : d))
    );
    if (workspaceCtx) {
      void updateComplianceValidityInFirestore(workspaceCtx, docId, validade).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao atualizar validade.", "error")
      );
    }
    if (supabaseUserIdRef.current && updated) {
      void upsertCertidaoInSupabase(updated).catch(() => {});
    }
  };

  const handleUpdateComplianceEmission = (docId: string, emissao: string) => {
    const existing = complianceDocs.find((d) => d.id === docId);
    const updated: ComplianceDoc | undefined = existing ? { ...existing, emissao } : undefined;
    setComplianceDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, emissao } : d))
    );
    if (workspaceCtx && updated) {
      void upsertComplianceDocInFirestore(workspaceCtx, updated, false).catch(() => {});
    }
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
    setComplianceDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, categoria } : d))
    );
    if (workspaceCtx) {
      void updateComplianceCategoryInFirestore(workspaceCtx, docId, categoria).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao atualizar categoria.", "error")
      );
    }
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
    if (workspaceCtx) {
      void deleteComplianceDocInFirestore(workspaceCtx, docId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir documento.", "error")
      );
    }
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
          // Segue com armazenamento local/Firestore/certidoes caso bucket ainda não exista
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
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fileBase64: dataUrl,
            mimeType,
            fileName: file.name,
            docName: targetDoc?.nome,
          }),
        });
        if (res.ok) {
          aiData = (await res.json().catch(() => null)) as AiCompliancePayload | null;
        } else {
          aiSkippedReason = "leitura automática por IA indisponível neste servidor";
        }
      } catch {
        aiSkippedReason = "anexado sem leitura automática por IA";
      }

      const todayIso = new Date().toISOString().slice(0, 10);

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
            (aiSkippedReason
              ? `Anexado (${aiSkippedReason}).`
              : "Arquivo anexado."),
        };
        setComplianceDocs((prev) =>
          ensureMandatoryComplianceDocs(prev.map((d) => (d.id === docId ? updatedDoc : d)))
        );
        if (workspaceCtx) {
          await upsertComplianceDocInFirestore(workspaceCtx, updatedDoc, false).catch(() => {});
        }
        if (supabaseUserIdRef.current) {
          await upsertCertidaoInSupabase(updatedDoc).catch(() => {});
        }
        logAudit(
          "Documentos",
          `Anexou ${file.name} em "${targetDoc.nome}"${
            updatedDoc.validade ? ` (validade: ${updatedDoc.validade})` : ""
          }.`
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
        if (workspaceCtx) {
          await upsertComplianceDocInFirestore(workspaceCtx, newDoc, true).catch(() => {});
        }
        if (supabaseUserIdRef.current) {
          await upsertCertidaoInSupabase(newDoc).catch(() => {});
        }
        logAudit(
          "Documentos",
          `Adicionou documento "${newDoc.nome}" (${newDoc.categoria})${
            newDoc.validade ? ` com validade ${newDoc.validade}` : ""
          }.`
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

  const handleInspectCertificate = async (
    pfxBase64: string,
    password: string,
    fileName: string
  ): Promise<boolean> => {
    try {
      const res = await apiFetch("/api/certificate/inspect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ pfxBase64, password, fileName }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        certificate?: DigitalCertificateInfo;
        error?: string;
      };
      if (!res.ok || !data.certificate) {
        showToast(
          res.status === 401
            ? "Sessão expirada. Entre novamente no Supabase Auth."
            : data.error || "Erro ao validar certificado A1.",
          "error"
        );
        return false;
      }
      setCertificate(data.certificate);
      if (workspaceCtx) {
        await saveWorkspaceCertificateMeta(workspaceCtx, data.certificate);
      }
      logAudit(
        "Certificado Digital",
        `Validou certificado A1 de ${data.certificate.titular} (${data.certificate.cnpjTitular}).`
      );
      showToast(`Certificado Digital validado: ${data.certificate.titular}`);
      return true;
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro de comunicação ao validar certificado.",
        "error"
      );
      return false;
    }
  };

  const handleRemoveCertificate = async (): Promise<void> => {
    try {
      await apiFetch("/api/certificate", {
        method: "DELETE",
      });
    } catch {
      return;
    }
    setCertificate(null);
    if (workspaceCtx) {
      await saveWorkspaceCertificateMeta(workspaceCtx, null).catch(() => {});
    }
    showToast("Certificado Digital removido.", "info");
  };



  const handleUploadDossieFile = async (tenderId: string, docId: string, file: File) => {
    const current = tenders.find((t) => t.id === tenderId);
    if (!current) return;
    try {
      const uploaded = await uploadDocumentToSupabaseStorage(
        file,
        `disputa/${tenderId}/${docId}`
      );
      const nextDossie = current.dossieDisputa.map((d) =>
        d.id === docId
          ? {
              ...d,
              status: "Anexado",
              arquivoNome: uploaded.fileName,
              arquivoPath: uploaded.path,
            }
          : d
      );
      const updatedTender: Tender = { ...current, dossieDisputa: nextDossie };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      if (workspaceCtx) {
        void updateTenderInFirestore(workspaceCtx, tenderId, { dossieDisputa: nextDossie }).catch(
          () => {}
        );
      }
      mirrorTenderToSupabase(updatedTender);
      logAudit(
        current.numeroPregao,
        `Anexou documento de disputa "${uploaded.fileName}" no bucket documentos-nfs.`
      );
      showToast(`Arquivo "${uploaded.fileName}" salvo no Supabase Storage!`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro ao enviar documento para o Supabase Storage.",
        "error"
      );
    }
  };

  const handleUploadNfToRecord = async (
    recordId: string,
    kind: "compra" | "venda",
    file: File
  ) => {
    const target = financialRecords.find((r) => r.id === recordId);
    if (!target) return;
    try {
      const folder = kind === "compra" ? `nfs-compra/${recordId}` : `nfs-venda/${recordId}`;
      const uploaded = await uploadDocumentToSupabaseStorage(file, folder);
      const patch: Partial<FinancialRecord> =
        kind === "compra"
          ? { nfCompraNome: uploaded.fileName, nfCompraPath: uploaded.path }
          : { nfVendaNome: uploaded.fileName, nfVendaPath: uploaded.path };
      const updatedRec: FinancialRecord = { ...target, ...patch };
      setFinancialRecords((prev) => prev.map((r) => (r.id === recordId ? updatedRec : r)));
      if (workspaceCtx) {
        void updateFinancialRecordInFirestore(workspaceCtx, recordId, patch).catch(() => {});
      }
      mirrorFinancialToSupabase(updatedRec);
      logAudit(
        target.numeroPregao,
        `Anexou ${kind === "compra" ? "NF de Compra" : "NF de Venda"} "${uploaded.fileName}" no Storage.`
      );
      showToast(`Arquivo "${uploaded.fileName}" salvo na nuvem!`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro ao anexar NF no Supabase Storage.",
        "error"
      );
    }
  };

  const handleDeleteFinancialRecord = (recordId: string) => {
    const target = financialRecords.find((r) => r.id === recordId);
    setFinancialRecords((prev) => prev.filter((r) => r.id !== recordId));
    if (supabaseUserIdRef.current) {
      void deleteFinancialRecordInSupabase(recordId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir NF no Supabase.", "error")
      );
    }
    logAudit(
      target?.numeroPregao || "Financeiro",
      `Removeu lançamento fiscal ${target?.numeroNfVenda || target?.numeroNfCompra || recordId}.`,
      {
        modulo: "Financeiro",
        operacao: "DELETE",
        registro_id: recordId,
        antes: target
          ? {
              numeroNfCompra: target.numeroNfCompra,
              numeroNfVenda: target.numeroNfVenda,
              fornecedor: target.fornecedor,
              valorCompra: target.valorCompra,
              valorVenda: target.valorVenda,
            }
          : null,
        depois: null,
      }
    );
    showToast("Lançamento fiscal removido.", "info");
  };

  const handleDownloadStorageFile = async (storagePath: string, fileName?: string) => {
    try {
      await downloadDocumentFromSupabaseStorage(storagePath, fileName);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro ao baixar arquivo do Supabase Storage.",
        "error"
      );
    }
  };

  const handlePreviewStorageFile = async (
    storagePath: string
  ): Promise<{ url: string; mimeType: string }> => {
    return await fetchStoragePreviewObjectUrl(storagePath);
  };

  const handleAssignResponsible = (
    tenderId: string,
    user: { id: string; nome: string; cargo: string }
  ) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const patch = {
      responsavel_id: user.id,
      responsavel_nome: user.nome,
      responsavel_cargo: user.cargo,
    };
    const updatedTender: Tender = { ...target, ...patch };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao atribuir responsável.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    logAudit(target.numeroPregao, `Atribuiu responsabilidade da licitação para ${user.nome} (${user.cargo}).`);
    showToast(`Responsável definido: ${user.nome}`);
  };

  const handleAssumeTender = (tenderId: string) => {
    handleAssignResponsible(tenderId, {
      id: supabaseUser?.id || authUser.id || "local-user",
      nome: currentActorName,
      cargo: authUser.cargo || activeRole,
    });
  };

  const handleUpdateTenderRequirements = (
    tenderId: string,
    requirements: TenderRequirement[]
  ) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const updated: Tender = { ...target, exigenciasEdital: requirements };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updated : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, {
        exigenciasEdital: requirements,
      }).catch(() => {});
    }
    mirrorTenderToSupabase(updated);
  };

  const handleExtractEditalRequirements = async (
    tender: Tender,
    editalText?: string,
    pdfBase64?: string
  ): Promise<void> => {
    try {
      if (editalText?.trim() || pdfBase64 || tender.objeto) {
        const res = await apiFetch("/api/tender/extract-requirements", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            editalText,
            pdfBase64,
            objeto: tender.objeto,
            orgao: tender.orgao,
            numeroPregao: tender.numeroPregao,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { exigencias?: TenderRequirement[] };
          if (Array.isArray(data.exigencias) && data.exigencias.length > 0) {
            handleUpdateTenderRequirements(tender.id, data.exigencias);
            logAudit(
              tender.numeroPregao,
              `Extraiu ${data.exigencias.length} exigência(s) de habilitação do edital via IA.`
            );
            showToast(`${data.exigencias.length} exigências extraídas do edital!`);
            return;
          }
        }
      }
      const fallbackReqs = getDefaultLei14133Requirements();
      handleUpdateTenderRequirements(tender.id, fallbackReqs);
      showToast("Checklist padrão Lei 14.133/2021 carregado (IA indisponível no momento).", "info");
    } catch {
      const fallbackReqs = getDefaultLei14133Requirements();
      handleUpdateTenderRequirements(tender.id, fallbackReqs);
      showToast("Checklist padrão Lei 14.133/2021 carregado.", "info");
    }
  };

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

  const handleSaveTenderQuoteRequests = (
    tenderId: string,
    quoteRequests: SupplierQuoteRequest[],
    auditDescription: string
  ) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const ev: TenderTimelineEvent = {
      id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tipo: "cotacao",
      titulo: auditDescription,
      usuario: currentActorName,
      perfil: activeRole,
      criadoEm: new Date().toISOString(),
    };
    const nextTimeline = [ev, ...(target.timelineEvents || [])].slice(0, 120);
    const updatedTender: Tender = {
      ...target,
      quoteRequests,
      timelineEvents: nextTimeline,
    };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, {
        quoteRequests,
        timelineEvents: nextTimeline,
      }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar pedidos de cotação.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    logAudit(target.numeroPregao, auditDescription, {
      modulo: "Licitações",
      operacao: "UPDATE",
      registro_id: tenderId,
    });
  };

  const handleApplyRfqSupplierQuote = (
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
  ) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const nextItens = target.itens.map((it) => {
      if (it.id !== itemId) return it;
      const existingQuotes = Array.isArray(it.cotacoes) ? it.cotacoes : [];
      const otherQuotes = existingQuotes.filter(
        (q) => q.fornecedor.trim().toLowerCase() !== quote.fornecedor.trim().toLowerCase()
      );
      const nextQuotes: SupplierQuoteOption[] = [
        {
          id: `qt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fornecedor: quote.fornecedor,
          whatsapp: quote.whatsapp || "",
          precoUnitario: quote.precoUnitario,
          frete: quote.frete,
          prazoEntrega: quote.prazoEntrega,
        },
        ...otherQuotes,
      ];
      return {
        ...it,
        custoFornecedor: quote.precoUnitario,
        frete: quote.frete,
        cotacoes: nextQuotes,
      };
    });
    const ev: TenderTimelineEvent = {
      id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tipo: "cotacao",
      titulo: auditDescription,
      usuario: currentActorName,
      perfil: activeRole,
      criadoEm: new Date().toISOString(),
    };
    const nextTimeline = [ev, ...(target.timelineEvents || [])].slice(0, 120);
    const updatedTender: Tender = {
      ...target,
      itens: nextItens,
      quoteRequests: updatedQuoteRequests,
      timelineEvents: nextTimeline,
    };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, {
        itens: nextItens,
        quoteRequests: updatedQuoteRequests,
        timelineEvents: nextTimeline,
      }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao aplicar cotação no item.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    logAudit(target.numeroPregao, auditDescription, {
      modulo: "Licitações",
      operacao: "UPDATE",
      registro_id: tenderId,
    });
  };

  const handleConfirmSpreadsheetImport = (
    payload: ConfirmedSpreadsheetImportPayload,
    tenderId?: string
  ) => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const supTarget = suppliers.find((s) => s.id === payload.supplier.id);
      if (supTarget) {
        const mergedProducts = [...(supTarget.produtos || [])];
        for (const entry of payload.catalogEntries) {
          const normEntryName = entry.nome.trim().toLowerCase();
          const existingIdx = mergedProducts.findIndex(
            (p) =>
              (entry.sku && p.sku && p.sku.toLowerCase() === entry.sku.toLowerCase()) ||
              p.nome.trim().toLowerCase() === normEntryName
          );
          const nextProd = {
            id: existingIdx >= 0 ? mergedProducts[existingIdx].id : `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            nome: entry.nome,
            sku: entry.sku,
            unidade: entry.unidade || "UN",
            categoria: supTarget.categoria,
            prazoEntrega: entry.prazoEntrega || supTarget.prazoEntrega,
            preco: entry.preco,
            dataCotacao: today,
          };
          if (existingIdx >= 0) {
            mergedProducts[existingIdx] = nextProd;
          } else {
            mergedProducts.unshift(nextProd);
          }
        }
        setSuppliers((prev) =>
          prev.map((s) => (s.id === supTarget.id ? { ...s, produtos: mergedProducts } : s))
        );
        if (workspaceCtx) {
          void updateSupplierInFirestore(workspaceCtx, supTarget.id, {
            produtos: mergedProducts,
          }).catch((e) =>
            showToast(e instanceof Error ? e.message : "Erro ao salvar catálogo.", "error")
          );
        }
      }

      if (tenderId && payload.tenderMatches.length > 0) {
        const tTarget = tendersRef.current.find((t) => t.id === tenderId);
        if (tTarget) {
          const matchByItem = new Map(payload.tenderMatches.map((m) => [m.itemId, m]));
          const supplierName = payload.supplier.nomeFantasia || payload.supplier.razaoSocial;
          const nextItens = tTarget.itens.map((it) => {
            const m = matchByItem.get(it.id);
            if (!m) return it;
            const existingQuotes = Array.isArray(it.cotacoes) ? it.cotacoes : [];
            const others = existingQuotes.filter(
              (q) => q.fornecedor.trim().toLowerCase() !== supplierName.trim().toLowerCase()
            );
            const nextQuotes: SupplierQuoteOption[] = [
              {
                id: `qt-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                fornecedor: supplierName,
                whatsapp: payload.supplier.whatsapp || "",
                precoUnitario: m.preco,
                frete: it.frete || 0,
                prazoEntrega: m.prazoEntrega || payload.supplier.prazoEntrega || "A combinar",
              },
              ...others,
            ];
            return {
              ...it,
              custoFornecedor: m.preco,
              cotacoes: nextQuotes,
            };
          });
          const ev: TenderTimelineEvent = {
            id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            tipo: "cotacao",
            titulo: `Planilha "${payload.fileName}" importada (${supplierName})`,
            detalhe: `${payload.tenderMatches.length} item(ns) da cotação preenchido(s) após confirmação`,
            usuario: currentActorName,
            perfil: activeRole,
            criadoEm: new Date().toISOString(),
          };
          const nextTimeline = [ev, ...(tTarget.timelineEvents || [])].slice(0, 120);
          const updatedTender: Tender = {
            ...tTarget,
            itens: nextItens,
            timelineEvents: nextTimeline,
          };
          setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
          if (workspaceCtx) {
            void updateTenderInFirestore(workspaceCtx, tenderId, {
              itens: nextItens,
              timelineEvents: nextTimeline,
            }).catch((e) =>
              showToast(e instanceof Error ? e.message : "Erro ao atualizar itens importados.", "error")
            );
          }
          mirrorTenderToSupabase(updatedTender);
        }
      }

      logAudit(
        "Planilha de Preços",
        `Importou ${payload.catalogEntries.length} preço(s) do fornecedor ${
          payload.supplier.nomeFantasia || payload.supplier.razaoSocial
        }${payload.tenderMatches.length > 0 ? ` e aplicou em ${payload.tenderMatches.length} item(ns) da licitação` : ""}.`,
        { modulo: "Fornecedores", operacao: "UPDATE" }
      );
      showToast(
        `Importação confirmada: ${payload.catalogEntries.length} item(ns) salvos no catálogo${
          payload.tenderMatches.length > 0 ? ` e ${payload.tenderMatches.length} custo(s) aplicados na licitação` : ""
        }!`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erro ao aplicar planilha importada.", "error");
    }
  };

  const handleUpdateTenderTeamData = (
    tenderId: string,
    patch: {
      tasks?: TenderTask[];
      comments?: TenderComment[];
      attachments?: TenderAttachment[];
      timelineEvents?: TenderTimelineEvent[];
    },
    auditDescription: string
  ) => {
    const target = tendersRef.current.find((t) => t.id === tenderId);
    if (!target) return;
    const updatedTender: Tender = {
      ...target,
      ...patch,
    };
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tenderId, patch).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar dados da equipe.", "error")
      );
    }
    mirrorTenderToSupabase(updatedTender);
    setTeamMentionsRevision((v) => v + 1);
    logAudit(target.numeroPregao, auditDescription, {
      modulo: "Licitações",
      operacao: "UPDATE",
      registro_id: tenderId,
    });
  };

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
    try {
      localStorage.setItem("nexlic_last_backup_at", nowIso);
    } catch {
      // ignore
    }
    logAudit("Backup Completo", "Exportou backup JSON completo do sistema (todos os módulos).", {
      modulo: "Sistema",
      operacao: "EXPORT",
      resultado: "sucesso",
    });
    showToast("Backup JSON completo de todos os módulos exportado com sucesso!");
  };

  const handleRegisterEntryInvoice = async (payload: EntryInvoicePayload) => {
    const nowIso = new Date().toISOString();
    const recId = `fin-ent-${Date.now()}`;
    const linkedTender = payload.licitacaoId
      ? tenders.find((t) => t.id === payload.licitacaoId)
      : undefined;

    let nfCompraNome = `NF_Entrada_${payload.numeroNf}.pdf`;
    let nfCompraPath: string | undefined;
    let boletoNome = payload.boletoFile?.name;
    let boletoPath: string | undefined;

    if (supabaseUserIdRef.current) {
      try {
        if (payload.nfFile) {
          const upNf = await uploadDocumentToSupabaseStorage(payload.nfFile, `nfs-compra/${recId}`);
          nfCompraNome = upNf.fileName;
          nfCompraPath = upNf.path;
        }
        if (payload.boletoFile) {
          const upBol = await uploadDocumentToSupabaseStorage(payload.boletoFile, `boletos/${recId}`);
          boletoNome = upBol.fileName;
          boletoPath = upBol.path;
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro ao enviar arquivos da entrada para Storage.",
          "error"
        );
      }
    }

    const totalProdutos = payload.itens.reduce(
      (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0),
      0
    );
    const totalCompra = totalProdutos + (Number(payload.freteTotal) || 0);

    const record: FinancialRecord = {
      id: recId,
      licitacaoId: linkedTender?.id || "",
      numeroPregao: linkedTender?.numeroPregao || `Entrada NF #${payload.numeroNf}`,
      orgao: linkedTender?.orgao || "Estoque / Compra Direta",
      fornecedor: payload.fornecedorNome,
      fornecedorCnpj: payload.fornecedorCnpj,
      itensCobertos: payload.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
      garantiaMeses: 12,
      numeroNfCompra: payload.numeroNf,
      nfCompraNome,
      nfCompraPath,
      numeroNfVenda: "-",
      nfVendaNome: "Entrada de Mercadoria",
      numeroEmpenho: linkedTender?.empenho?.numero || "-",
      valorVenda: 0,
      valorCompra: totalProdutos,
      freteTotal: Number(payload.freteTotal) || 0,
      custoParticipacao: 0,
      impostosValor: 0,
      statusRecebimento: "Entrada Registrada",
      dataRegistro: payload.dataEmissao || nowIso.slice(0, 10),
      dataEmissao: payload.dataEmissao,
      tipoRegistro: "entrada",
      formaPagamentoCompra: payload.formaPagamento,
      linhaDigitavelOuPix: payload.linhaDigitavelOuPix,
      dataVencimentoCompra: payload.dataVencimento,
      boletoNome,
      boletoPath,
      itensEntrada: payload.itens.map((i) => ({
        id: i.id,
        inventoryItemId: i.inventoryItemId,
        sku: i.sku,
        ncm: i.ncm,
        descricao: i.descricao,
        unidade: i.unidade,
        qtd: i.qtd,
        valorUnitario: i.valorUnitario,
        valorTotal: Number((i.qtd * i.valorUnitario).toFixed(2)),
      })),
    };

    setFinancialRecords((prev) => [record, ...prev]);
    if (workspaceCtx) {
      void createFinancialRecordInFirestore(workspaceCtx, record).catch(() => {});
    }
    mirrorFinancialToSupabase(record);

    // Atualiza ou cria itens no Estoque
    const invMap = new Map<string, InventoryItem>(inventory.map((it) => [it.id, { ...it }]));
    const touchedIds = new Set<string>();
    for (const line of payload.itens) {
      const addQty = Math.max(0, Number(line.qtd) || 0);
      if (addQty <= 0) continue;
      let match = line.inventoryItemId ? invMap.get(line.inventoryItemId) : undefined;
      if (!match && line.sku) {
        match = Array.from(invMap.values()).find(
          (i) => i.sku.trim().toLowerCase() === line.sku!.trim().toLowerCase()
        );
      }
      if (!match) {
        const normDesc = line.descricao.trim().toLowerCase();
        match = Array.from(invMap.values()).find((i) => i.nome.trim().toLowerCase() === normDesc);
      }
      if (match) {
        const oldQty = Number(match.quantidadeAtual) || 0;
        const oldCost = Number(match.custoMedioUnitario) || 0;
        const newQty = oldQty + addQty;
        const avgCost =
          newQty > 0
            ? Number(((oldQty * oldCost + addQty * line.valorUnitario) / newQty).toFixed(2))
            : line.valorUnitario;
        const mov: InventoryMovement = {
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          tipo: "entrada",
          motivo: `Entrada NF #${payload.numeroNf}`,
          qtd: addQty,
          custoUnitario: line.valorUnitario,
          nfCompra: payload.numeroNf,
          licitacaoId: linkedTender?.id,
          numeroPregao: linkedTender?.numeroPregao,
          usuario: currentActorName,
          data: nowIso,
          observacao: `Fornecedor: ${payload.fornecedorNome}`,
        };
        const updatedInv: InventoryItem = {
          ...match,
          quantidadeAtual: newQty,
          custoMedioUnitario: avgCost,
          ncm: line.ncm || match.ncm,
          nfCompra: payload.numeroNf,
          fornecedorNome: payload.fornecedorNome || match.fornecedorNome,
          ultimaAtualizacao: nowIso,
          movimentacoes: [mov, ...(match.movimentacoes || [])].slice(0, 200),
        };
        invMap.set(match.id, updatedInv);
        touchedIds.add(match.id);
      } else {
        const newId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const createdInv: InventoryItem = {
          id: newId,
          sku: line.sku || `SKU-${Date.now().toString().slice(-5)}`,
          ncm: line.ncm,
          nome: line.descricao,
          categoria: payload.fornecedorCategoria || "Geral / Suprimentos",
          unidade: line.unidade || "UN",
          localizacao: "Almoxarifado Principal",
          quantidadeAtual: addQty,
          estoqueMinimo: 2,
          custoMedioUnitario: Number(line.valorUnitario) || 0,
          nfCompra: payload.numeroNf,
          fornecedorNome: payload.fornecedorNome,
          ultimaAtualizacao: nowIso,
          reservas: [],
          movimentacoes: [
            {
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              tipo: "entrada",
              motivo: `Cadastro automático via NF #${payload.numeroNf}`,
              qtd: addQty,
              custoUnitario: line.valorUnitario,
              nfCompra: payload.numeroNf,
              usuario: currentActorName,
              data: nowIso,
            },
          ],
        };
        invMap.set(newId, createdInv);
        touchedIds.add(newId);
      }
    }
    if (touchedIds.size > 0) {
      setInventory(Array.from(invMap.values()));
      for (const invId of touchedIds) {
        const itemToSave = invMap.get(invId);
        if (!itemToSave) continue;
        if (workspaceCtx) {
          void createInventoryItemInFirestore(workspaceCtx, itemToSave).catch(() => {});
        }
        mirrorInventoryToSupabase(itemToSave);
      }
    }

    // Cria Conta a Pagar no Financeiro
    const pagarEntry: FinanceiroLancamento = {
      id: `fin-pagar-${Date.now()}`,
      tipo: "pagar",
      descricao: `NF Entrada #${payload.numeroNf} — ${payload.fornecedorNome}`,
      categoria: "Compra de Mercadorias / Estoque",
      contraparte: payload.fornecedorNome,
      documentoRef: `NF ${payload.numeroNf}`,
      licitacaoId: linkedTender?.id,
      numeroPregao: linkedTender?.numeroPregao,
      dataVencimento: payload.dataVencimento || nowIso.slice(0, 10),
      valor: Number(totalCompra.toFixed(2)),
      status: "Pendente",
      contaBancaria: bankAccounts[0]?.banco || "Conta Principal",
      formaPagamento: payload.formaPagamento,
      linhaDigitavelOuPix: payload.linhaDigitavelOuPix,
      boletoNome,
      boletoPath,
      conciliadoBancario: false,
      atualizadoEm: nowIso,
    };
    setFinanceiroLancamentos((prev) => [pagarEntry, ...prev]);
    mirrorFinanceiroLancamentoToSupabase(pagarEntry);

    logAudit(
      linkedTender?.numeroPregao || `NF #${payload.numeroNf}`,
      `Registrou entrada NF #${payload.numeroNf} (${payload.fornecedorNome}) — Estoque atualizado e Conta a Pagar criada.`
    );
    showToast(`NF Entrada #${payload.numeroNf} registrada no Estoque e Contas a Pagar!`);
  };

  const handleBatchImportEntryXmls = async (
    invoices: ParsedBatchXmlInvoice[]
  ): Promise<{ imported: number; skippedDuplicates: number }> => {
    const existingKeys = new Set(
      financialRecords
        .map((r) => (r.chaveAcessoNf || "").trim())
        .filter((k) => k.length > 0)
    );

    let imported = 0;
    let skippedDuplicates = 0;
    const nowIso = new Date().toISOString();

    const nextRecords: FinancialRecord[] = [];
    const nextLancamentos: FinanceiroLancamento[] = [];
    const invMap = new Map<string, InventoryItem>(inventory.map((it) => [it.id, { ...it }]));
    const touchedInvIds = new Set<string>();
    const currentSuppliers = [...suppliers];

    for (const inv of invoices) {
      const chave = (inv.chaveAcessoNf || "").trim();
      if (chave && existingKeys.has(chave)) {
        skippedDuplicates += 1;
        continue;
      }
      if (chave) existingKeys.add(chave);

      const recId = `fin-xml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let nfCompraPath: string | undefined;
      if (supabaseUserIdRef.current && inv.xmlFile) {
        try {
          const up = await uploadDocumentToSupabaseStorage(
            inv.xmlFile,
            `nfs-compra/${recId}`,
            inv.xmlFile.name
          );
          nfCompraPath = up.path;
        } catch {
          // Segue sem Storage
        }
      }

      const rec: FinancialRecord = {
        id: recId,
        licitacaoId: "",
        numeroPregao: `XML NF #${inv.numeroNf}`,
        orgao: "Importação XML em Lote",
        fornecedor: inv.fornecedorNome,
        fornecedorCnpj: inv.fornecedorCnpj,
        itensCobertos: inv.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
        garantiaMeses: 12,
        numeroNfCompra: inv.numeroNf,
        serieNf: inv.serieNf,
        chaveAcessoNf: chave || undefined,
        nfCompraNome: inv.xmlFile?.name || `NFe_${inv.numeroNf}.xml`,
        nfCompraPath,
        numeroNfVenda: "-",
        nfVendaNome: "Entrada XML",
        numeroEmpenho: "-",
        valorVenda: 0,
        valorCompra: inv.valorProdutos || inv.valorTotalNf,
        freteTotal: inv.freteTotal,
        custoParticipacao: 0,
        impostosValor: 0,
        statusRecebimento: "Entrada Registrada",
        dataRegistro: inv.dataEmissao || nowIso.slice(0, 10),
        dataEmissao: inv.dataEmissao,
        tipoRegistro: "entrada",
        itensEntrada: inv.itens.map((i) => ({
          id: i.id,
          inventoryItemId: i.inventoryItemId,
          sku: i.sku,
          ncm: i.ncm,
          descricao: i.descricao,
          unidade: i.unidade,
          qtd: i.qtd,
          valorUnitario: i.valorUnitario,
          valorTotal: Number((i.qtd * i.valorUnitario).toFixed(2)),
        })),
        duplicatas: inv.duplicatas,
      };
      nextRecords.push(rec);

      // Atualiza/insere estoque para cada item da NF
      for (const line of inv.itens) {
        const addQty = Math.max(0, Number(line.qtd) || 0);
        if (addQty <= 0) continue;
        let match = line.sku
          ? Array.from(invMap.values()).find(
              (i) => i.sku.trim().toLowerCase() === line.sku!.trim().toLowerCase()
            )
          : undefined;
        if (!match && line.ncm) {
          match = Array.from(invMap.values()).find(
            (i) =>
              (i.ncm || "").trim() === line.ncm!.trim() &&
              i.nome.trim().toLowerCase() === line.descricao.trim().toLowerCase()
          );
        }
        if (!match) {
          const normDesc = line.descricao.trim().toLowerCase();
          match = Array.from(invMap.values()).find((i) => i.nome.trim().toLowerCase() === normDesc);
        }
        if (match) {
          const oldQty = Number(match.quantidadeAtual) || 0;
          const oldCost = Number(match.custoMedioUnitario) || 0;
          const newQty = oldQty + addQty;
          const avgCost =
            newQty > 0
              ? Number(((oldQty * oldCost + addQty * line.valorUnitario) / newQty).toFixed(2))
              : line.valorUnitario;
          const mov: InventoryMovement = {
            id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            tipo: "entrada",
            motivo: `XML NF #${inv.numeroNf}`,
            qtd: addQty,
            custoUnitario: line.valorUnitario,
            nfCompra: inv.numeroNf,
            usuario: currentActorName,
            data: nowIso,
            observacao: `Fornecedor: ${inv.fornecedorNome}`,
          };
          invMap.set(match.id, {
            ...match,
            quantidadeAtual: newQty,
            custoMedioUnitario: avgCost,
            ncm: line.ncm || match.ncm,
            nfCompra: inv.numeroNf,
            fornecedorNome: inv.fornecedorNome || match.fornecedorNome,
            ultimaAtualizacao: nowIso,
            movimentacoes: [mov, ...(match.movimentacoes || [])].slice(0, 200),
          });
          touchedInvIds.add(match.id);
        } else {
          const newInvId = `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          invMap.set(newInvId, {
            id: newInvId,
            sku: line.sku || `SKU-${Date.now().toString().slice(-5)}`,
            ncm: line.ncm,
            nome: line.descricao,
            categoria: "Geral / Suprimentos",
            unidade: line.unidade || "UN",
            localizacao: "Almoxarifado Principal",
            quantidadeAtual: addQty,
            estoqueMinimo: 2,
            custoMedioUnitario: Number(line.valorUnitario) || 0,
            nfCompra: inv.numeroNf,
            fornecedorNome: inv.fornecedorNome,
            ultimaAtualizacao: nowIso,
            reservas: [],
            movimentacoes: [
              {
                id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                tipo: "entrada",
                motivo: `Importação XML NF #${inv.numeroNf}`,
                qtd: addQty,
                custoUnitario: line.valorUnitario,
                nfCompra: inv.numeroNf,
                usuario: currentActorName,
                data: nowIso,
              },
            ],
          });
          touchedInvIds.add(newInvId);
        }
      }

      // Auto-cadastra fornecedor caso não exista
      const cleanCnpj = (inv.fornecedorCnpj || "").replace(/\D/g, "");
      const hasSupplier = currentSuppliers.some(
        (s) =>
          (cleanCnpj && (s.cnpj || "").replace(/\D/g, "") === cleanCnpj) ||
          s.nomeFantasia.trim().toLowerCase() === inv.fornecedorNome.trim().toLowerCase()
      );
      if (!hasSupplier && inv.fornecedorNome.trim()) {
        const newSup: Supplier = {
          id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          razaoSocial: inv.fornecedorNome.trim(),
          nomeFantasia: inv.fornecedorNome.trim(),
          cnpj: inv.fornecedorCnpj || "",
          categoria: "Geral / Suprimentos",
          whatsapp: "",
          cidadeUf: inv.fornecedorCidadeUf || "Brasil",
          prazoEntrega: "Conforme NF",
          avaliacao: 5,
          produtos: [],
          ocorrencias: [],
        };
        currentSuppliers.unshift(newSup);
        if (workspaceCtx) {
          void createSupplierInFirestore(workspaceCtx, newSup).catch(() => {});
        }
      }

      // Cria Contas a Pagar por duplicata ou valor total
      if (inv.duplicatas && inv.duplicatas.length > 0) {
        for (const dup of inv.duplicatas) {
          nextLancamentos.push({
            id: `fin-dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            tipo: "pagar",
            descricao: `NF #${inv.numeroNf} (Dup ${dup.numero}) — ${inv.fornecedorNome}`,
            categoria: "Compra de Mercadorias / Estoque",
            contraparte: inv.fornecedorNome,
            documentoRef: `NF ${inv.numeroNf} / ${dup.numero}`,
            dataVencimento: dup.vencimento || inv.dataEmissao || nowIso.slice(0, 10),
            valor: Number(dup.valor) || 0,
            status: "Pendente",
            contaBancaria: bankAccounts[0]?.banco || "Conta Principal",
            formaPagamento: "Boleto Bancário",
            conciliadoBancario: false,
            atualizadoEm: nowIso,
          });
        }
      } else if (inv.valorTotalNf > 0) {
        nextLancamentos.push({
          id: `fin-xmlp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          tipo: "pagar",
          descricao: `NF Entrada #${inv.numeroNf} — ${inv.fornecedorNome}`,
          categoria: "Compra de Mercadorias / Estoque",
          contraparte: inv.fornecedorNome,
          documentoRef: `NF ${inv.numeroNf}`,
          dataVencimento: inv.dataEmissao || nowIso.slice(0, 10),
          valor: Number(inv.valorTotalNf) || 0,
          status: "Pendente",
          contaBancaria: bankAccounts[0]?.banco || "Conta Principal",
          formaPagamento: "Boleto Bancário",
          conciliadoBancario: false,
          atualizadoEm: nowIso,
        });
      }

      imported += 1;
    }

    if (nextRecords.length > 0) {
      setFinancialRecords((prev) => [...nextRecords, ...prev]);
      for (const r of nextRecords) {
        if (workspaceCtx) void createFinancialRecordInFirestore(workspaceCtx, r).catch(() => {});
        mirrorFinancialToSupabase(r);
      }
    }
    if (touchedInvIds.size > 0) {
      setInventory(Array.from(invMap.values()));
      for (const id of touchedInvIds) {
        const it = invMap.get(id);
        if (it) {
          if (workspaceCtx) void createInventoryItemInFirestore(workspaceCtx, it).catch(() => {});
          mirrorInventoryToSupabase(it);
        }
      }
    }
    setSuppliers(currentSuppliers);
    if (nextLancamentos.length > 0) {
      setFinanceiroLancamentos((prev) => [...nextLancamentos, ...prev]);
      for (const l of nextLancamentos) {
        mirrorFinanceiroLancamentoToSupabase(l);
      }
    }

    logAudit(
      "Importação XML em Lote",
      `Importou ${imported} XML(s) de NF-e de Entrada (${skippedDuplicates} duplicado(s) ignorado(s)).`
    );
    showToast(
      `XMLs processados: ${imported} importada(s), ${skippedDuplicates} duplicada(s) ignorada(s).`
    );
    return { imported, skippedDuplicates };
  };

  const handleSaveOfferAnalysis = (record: OfferAnalysisRecord) => {
    setOfferAnalyses((prev) => {
      const exists = prev.some((a) => a.id === record.id);
      const next = exists ? prev.map((a) => (a.id === record.id ? record : a)) : [record, ...prev];
      try {
        localStorage.setItem("nexlic_offer_analyses", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (supabaseUserIdRef.current) {
      void upsertOfferAnalysisInSupabase(record).catch(() => {});
    }
    logAudit("Analisador de Oferta", `Analisou oferta "${record.orgao}" — Veredito: ${record.veredito}.`);
  };

  const handleDeleteOfferAnalysis = (analysisId: string) => {
    if (activeRole !== "admin") {
      showToast("Apenas Administradores podem excluir análises salvas.", "error");
      return;
    }
    setOfferAnalyses((prev) => {
      const next = prev.filter((a) => a.id !== analysisId);
      try {
        localStorage.setItem("nexlic_offer_analyses", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (supabaseUserIdRef.current) {
      void deleteOfferAnalysisInSupabase(analysisId).catch(() => {});
    }
    showToast("Análise de oferta excluída.", "info");
  };

  const handleImportOfferAsTender = (analysis: OfferAnalysisRecord): string | null => {
    const newId = `lic-${Date.now()}`;
    const mappedItems: TenderItem[] =
      analysis.itens && analysis.itens.length > 0
        ? analysis.itens.map((it, idx) => ({
            id: `it-${Date.now()}-${idx}`,
            numero: Number(it.numero) || idx + 1,
            descricao: it.descricao || analysis.objeto,
            unidade: it.unidade || "UN",
            qtd: Math.max(1, Number(it.qtd) || 1),
            valorRef: Math.max(0, Number(it.valorUnitarioEstimado) || 0),
            termoBusca: (it.descricao || "").split(" ").slice(0, 6).join(" "),
            custoFornecedor: 0,
            frete: 0,
            impostoPerc: globalParams.defaultImposto,
            margemPerc: globalParams.defaultMargem,
            marcaModelo: it.marcaReferencia || "",
            concorrenteAtual: 0,
            meuLanceAtual: 0,
          }))
        : [
            {
              id: `it-${Date.now()}-1`,
              numero: 1,
              descricao: analysis.objeto,
              unidade: "UN",
              qtd: 1,
              valorRef: analysis.valorEstimado || 0,
              termoBusca: analysis.objeto.split(" ").slice(0, 6).join(" "),
              custoFornecedor: 0,
              frete: 0,
              impostoPerc: globalParams.defaultImposto,
              margemPerc: globalParams.defaultMargem,
              marcaModelo: "",
              concorrenteAtual: 0,
              meuLanceAtual: 0,
            },
          ];

    const mappedReqs: TenderRequirement[] =
      analysis.exigencias && analysis.exigencias.length > 0
        ? analysis.exigencias.map((ex, idx) => ({
            id: `req-${Date.now()}-${idx}`,
            categoria: ex.categoria,
            titulo: ex.titulo,
            descricao: ex.clausulaOuPagina ? `${ex.descricao} (${ex.clausulaOuPagina})` : ex.descricao,
            obrigatorio: ex.obrigatorio,
            documentoSugeridoId: ex.documentoSugeridoId,
          }))
        : getDefaultLei14133Requirements();

    const created: Tender = {
      id: newId,
      orgao: analysis.orgao,
      numeroPregao: analysis.numeroPregao || `Oferta ${analysis.pncpControl || newId.slice(-5)}`,
      portal: analysis.portalDisputa || "Compras.gov.br",
      linkDisputa: sanitizeHttpUrl(analysis.pncpUrl) || "",
      objeto: analysis.objeto,
      dataSessao: analysis.dataSessao || new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
      prazoImpugnacao: analysis.prazoImpugnacao || new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
      valorEstimado: Number(analysis.valorEstimado) || 0,
      criterioJulgamento: analysis.criterioJulgamento || "Menor Preço por Item",
      status: "Em Cotação",
      resultado: "Em Andamento",
      valorFinalVencedor: 0,
      observacaoFinanceiro: "",
      aprovadoPor: "",
      dataAprovacao: "",
      empenho: {
        numero: "",
        dataRecebimento: "",
        prazoEntregaDias: 10,
        qtdConferida: "",
        valorConferido: 0,
        statusExecucao: "Aguardando Empenho",
      },
      dossieDisputa: [
        { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
        { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
        { id: `dd-${Date.now()}-3`, nome: "Declarações Lei 14.133/2021 & ME/EPP", status: "Anexado" },
      ],
      historicoLances: [],
      riscos: {
        qualificacaoTecnica:
          analysis.exigencias?.map((e) => e.titulo).slice(0, 3).join("; ") ||
          "Verificar exigências do edital.",
        amostras: analysis.garantiasAmostrasMarcas || "Conferir marca/modelo exigidos.",
        entregaGarantia: `${analysis.localEntrega || ""} ${analysis.prazoEntrega || ""}`.trim() ||
          "Conferir Termo de Referência.",
        alertasCriticos: (analysis.riscos || []).join(" | ") || "Revisar prazos do certame.",
      },
      itens: mappedItems,
      exigenciasEdital: mappedReqs,
      responsavel_id: supabaseUser?.id || authUser.id,
      responsavel_nome: currentActorName,
      responsavel_cargo: authUser.cargo || activeRole,
    };

    setTenders((prev) => [created, ...prev]);
    if (workspaceCtx) {
      void createTenderInFirestore(workspaceCtx, created).catch(() => {});
    }
    mirrorTenderToSupabase(created);

    const updatedAnalysis: OfferAnalysisRecord = { ...analysis, importedTenderId: newId };
    handleSaveOfferAnalysis(updatedAnalysis);

    setSelectedTenderId(newId);
    setBiddingTenderId(newId);
    setAnalysisSubTab("cotacao");
    setActiveTab("analisador");
    logAudit(created.numeroPregao, `Importou oferta analisada (${created.orgao}) para Minhas Licitações.`);
    showToast(`Oferta importada para Minhas Licitações com ${mappedItems.length} item(ns)!`);
    return newId;
  };

  const handleExplainNfeRejection = async (input: {
    codigo?: string;
    mensagem: string;
    nfeNumero?: string;
    cfop?: string;
    ncm?: string;
  }) => {
    try {
      const res = await apiFetch("/api/nfe/explain-rejection", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          codigoRejeicao: input.codigo,
          mensagemRejeicao: input.mensagem,
          cfop: input.cfop,
          ncm: input.ncm,
          regimeTributario: company.regimeTributario,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(
          (err as { error?: string }).error || "Não foi possível diagnosticar a rejeição via IA.",
          "error"
        );
        return null;
      }
      return (await res.json()) as {
        causaProvavel: string;
        camposVerificar: string[];
        passosCorrecao: string[];
      };
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : "Falha de comunicação ao consultar diagnóstico de rejeição.",
        "error"
      );
      return null;
    }
  };

  const handleToggleSupabaseUserAtivo = async (userId: string, currentAtivo: boolean) => {
    if (activeRole !== "admin") {
      showToast("Apenas o Administrador pode alterar o status dos usuários.", "error");
      return;
    }
    if (userId === supabaseUser?.id && currentAtivo) {
      showToast("Você não pode marcar o próprio usuário logado como Vago / Inativo.", "error");
      return;
    }
    try {
      const updated = await toggleSupabaseUserAtivo(userId, !currentAtivo);
      setSupabaseProfiles((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p))
      );
      logAudit(
        "Usuários • Supabase",
        `${updated.ativo ? "Ativou acesso de" : "Marcou como Vago / Inativo:"} ${updated.nome} (${updated.email}).`,
        {
          modulo: "Empresa & Usuários",
          operacao: "STATUS",
          registro_id: updated.id,
          antes: { ativo: currentAtivo },
          depois: { ativo: updated.ativo, email: updated.email },
        }
      );
      showToast(
        updated.ativo
          ? `Acesso de ${updated.nome} ativado no Supabase!`
          : `${updated.nome} marcado como Vago / Inativo!`,
        updated.ativo ? "success" : "info"
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro ao atualizar status do usuário.",
        "error"
      );
    }
  };

  const handleUpdateSupabaseUserProfile = async (
    userId: string,
    patch: { nome: string; cargo: string; role?: ActiveRole }
  ) => {
    if (activeRole !== "admin") {
      logAudit(
        "Usuários • Supabase",
        `Tentativa bloqueada de alteração de perfil de usuário (${userId}).`,
        {
          modulo: "Empresa & Usuários",
          operacao: "UPDATE",
          registro_id: userId,
          resultado: "bloqueado",
        }
      );
      showToast("Apenas o Administrador pode editar os dados e perfis de usuários.", "error");
      return;
    }
    const prevProfile = supabaseProfiles.find((p) => p.id === userId);
    try {
      const updated = await updateSupabaseUserProfile(userId, patch);
      setSupabaseProfiles((prev) =>
        prev
          .map((p) => (p.id === updated.id ? updated : p))
          .sort((a, b) => a.nome.localeCompare(b.nome))
      );
      if (updated.id === supabaseUser?.id) {
        setAuthUser(updated);
        setActiveRole(updated.role);
      }
      logAudit(
        "Usuários • Supabase",
        `Editou perfil de ${updated.nome} (${updated.cargo} • ${updated.role}).`,
        {
          modulo: "Empresa & Usuários",
          operacao: "UPDATE",
          registro_id: updated.id,
          antes: prevProfile
            ? { nome: prevProfile.nome, cargo: prevProfile.cargo, role: prevProfile.role }
            : null,
          depois: { nome: updated.nome, cargo: updated.cargo, role: updated.role },
        }
      );
      showToast(`Dados de ${updated.nome} atualizados no Supabase!`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erro ao atualizar usuário em perfis_usuarios.",
        "error"
      );
    }
  };

  const handleUpdateOwnPassword = async (newPassword: string) => {
    await updateSupabaseUserPassword(newPassword);
    logAudit("Minha Conta", "Atualizou a própria senha de acesso no Supabase Auth.", {
      modulo: "Autenticação",
      operacao: "UPDATE",
      registro_id: supabaseUser?.id,
    });
    showToast("Senha atualizada no Supabase com sucesso!");
  };

  if (showAuthScreen || !supabaseUser) {
    return (
      <AuthScreen
        companyLogo={company.logoUrl}
        companyName={company.nomeFantasia || company.razaoSocial}
        initialError={authBlockedError}
        serverMissingSecrets={serverMissingSecrets}
        onSupabaseAuthenticated={(profile, user) => {
          setAuthBlockedError(null);
          setServerMissingSecrets(!isSupabaseConfigured());
          setSupabaseUser(user);
          setAuthUser(profile);
          setActiveRole(profile.role);
          setShowAuthScreen(false);
          setSupabaseConfigRevision((v) => v + 1);
          const loginEntry: AuditLog = {
            id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: new Date().toISOString(),
            user: profile.nome,
            role: profile.role,
            process: "Autenticação Supabase",
            action: `Autenticou sessão individual (${profile.email} • perfil ${profile.role}).`,
            modulo: "Autenticação",
            operacao: "LOGIN",
            registro_id: user.id,
            origem: "web",
            resultado: "sucesso",
          };
          saveRichAuditMeta(loginEntry);
          setAuditLogs((prev) => [loginEntry, ...prev]);
          void insertAuditLogInSupabase(loginEntry, user.id).catch(() => {});
          showToast(`Sessão iniciada como ${profile.nome} (${profile.role.toUpperCase()})!`);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex font-sans">
      {/* ALERTA IMEDIATO EM TEMPO REAL PARA OUTRO SÓCIO ADMINISTRADOR */}
      {partnerDeletionAlert && activeRole === "admin" && (
        <div
          className={`fixed top-4 right-4 z-50 max-w-md w-[calc(100%-2rem)] rounded-2xl shadow-2xl border-2 p-4 flex items-start gap-3 no-print ${
            partnerDeletionAlert.variant === "pending"
              ? "bg-amber-50 border-amber-400 text-amber-950"
              : "bg-emerald-50 border-emerald-400 text-emerald-950"
          }`}
        >
          <div
            className={`p-2 rounded-xl shrink-0 ${
              partnerDeletionAlert.variant === "pending"
                ? "bg-amber-200 text-amber-900"
                : "bg-emerald-200 text-emerald-900"
            }`}
          >
            {partnerDeletionAlert.variant === "pending" ? (
              <BellRing className="w-5 h-5 animate-bounce" />
            ) : (
              <ShieldAlert className="w-5 h-5" />
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-1.5 text-xs">
            <strong className="block text-sm font-extrabold">{partnerDeletionAlert.title}</strong>
            <p className="leading-relaxed">{partnerDeletionAlert.message}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {partnerDeletionAlert.variant === "pending" && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("painel-financeiro");
                    setPartnerDeletionAlert(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                >
                  Ir para Aprovação
                </button>
              )}
              <button
                type="button"
                onClick={() => setPartnerDeletionAlert(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
              >
                Dispensar
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPartnerDeletionAlert(null)}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
            aria-label="Fechar alerta"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TOAST */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium max-w-md no-print ${
            toast.type === "error"
              ? "bg-rose-950 text-white border-rose-700"
              : toast.type === "info"
                ? "bg-[#041128] text-white border-[#122B59]"
                : "bg-emerald-950 text-white border-emerald-700"
          }`}
        >
          {toast.type === "error" ? (
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#00D4AA] shrink-0" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-lg text-white/70 hover:text-white cursor-pointer shrink-0"
            aria-label="Fechar notificação"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Sidebar
        company={company}
        activeTab={activeTab}
        activeRole={activeRole}
        tendersCount={tenders.length}
        approvedForBiddingCount={approvedTendersForBidding.length}
        pendingCount={pendingApprovals.length}
        lowStockCount={lowStockCount}
        expiringArpCount={expiringArpCount}
        mobileMenuOpen={mobileMenuOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setMobileMenuOpen(false);
        }}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          activeTab={activeTab}
          activeRole={activeRole}
          authUser={authUser}
          company={company}
          pendingCount={pendingApprovals.length}
          onGoToPending={() => setActiveTab("painel-financeiro")}
          mobileMenuOpen={mobileMenuOpen}
          onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
          cloudConnected={Boolean(supabaseUser && supabaseRealtimeConnected)}
          cloudEmail={supabaseUser?.email}
          canChangePassword={Boolean(supabaseUser)}
          onOpenChangePassword={() => {
            setModalNewPassword("");
            setModalConfirmPassword("");
            setModalPasswordError(null);
            setChangePasswordModalOpen(true);
          }}
          onConnectCloud={() => setShowAuthScreen(true)}
          onDisconnectCloud={() => void handleSupabaseSignOut()}
          onSignOut={() => void handleSupabaseSignOut()}
          globalSearchItems={globalSearchItems}
          onSelectSearchItem={(item) => {
            if (item.tenderId) {
              setSelectedTenderId(item.tenderId);
              setBiddingTenderId(item.tenderId);
            }
            setActiveTab(item.tab);
            setMobileMenuOpen(false);
          }}
          dailyDigestCount={dailyDigestPayload.totalCount}
          onOpenDailyDigest={() => setDailyDigestOpen(true)}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto p-4 sm:p-6 lg:p-8 overflow-x-hidden">
          {activeTab === "dashboard" && (
            <DashboardView
              activeRole={activeRole}
              tenders={tenders}
              financialRecords={financialRecords}
              financeiroLancamentos={financeiroLancamentos}
              issuedNfes={issuedNfes}
              inventory={inventory}
              arpContracts={arpContracts}
              suppliersCount={suppliers.length}
              radarOpportunitiesCount={radarOpportunities.length}
              bankAccounts={bankAccounts}
              monthlyBillingGoal={monthlyBillingGoal}
              monthlyProfitGoal={monthlyProfitGoal}
              onUpdateBillingGoal={handleUpdateBillingGoal}
              onUpdateProfitGoal={handleUpdateProfitGoal}
              pendingApprovalsCount={pendingApprovals.length}
              approvedForBiddingCount={approvedTendersForBidding.length}
              complianceDocs={complianceDocs}
              urgentFilter={urgentFilter}
              onToggleUrgent={() => setUrgentFilter((prev) => !prev)}
              onOpenNewTenderModal={() => setShowNewTenderModal(true)}
              onOpenQuotation={(id) => {
                setSelectedTenderId(id);
                setAnalysisSubTab("cotacao");
                setActiveTab("analisador");
              }}
              onGoToBiddingRoom={(id) => {
                setBiddingTenderId(id);
                setActiveTab("sala-lances");
              }}
              onUpdateTenderResult={handleUpdateTenderResult}
              currentActorId={supabaseUser?.id || authUser.id || ""}
              currentActorName={authUser.nome}
              currentActorEmail={supabaseUser?.email || authUser.email}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : users}
              onAssignResponsible={handleAssignResponsible}
              onAssumeTender={handleAssumeTender}
              onApproveFinanceDeletion={handleApproveLancamentoDeletion}
              onRejectFinanceDeletion={handleRejectLancamentoDeletion}
              lastBackupAt={lastBackupAt}
              onTriggerFullBackup={handleExportFullBackup}
              onOpenDocuments={() => setActiveTab("documentos")}
              onDrillDown={handleDashboardDrillDown}
            />
          )}

          {activeTab === "radar" && (
            <RadarView
              opportunities={radarOpportunities}
              portalFees={portalFees}
              radarMinVal={radarMinVal}
              onChangeMinVal={setRadarMinVal}
              radarMaxVal={radarMaxVal}
              onChangeMaxVal={setRadarMaxVal}
              radarUf={radarUf}
              onChangeUf={setRadarUf}
              radarMunicipio={radarMunicipio}
              onChangeMunicipio={setRadarMunicipio}
              radarPortalFilter={radarPortalFilter}
              onChangePortalFilter={setRadarPortalFilter}
              radarModalidade={radarModalidade}
              onChangeModalidade={setRadarModalidade}
              radarNiche={radarNiche}
              onChangeNiche={setRadarNiche}
              radarKeyword={radarKeyword}
              onChangeKeyword={setRadarKeyword}
              radarOrgao={radarOrgao}
              onChangeOrgao={setRadarOrgao}
              radarPubStart={radarPubStart}
              onChangePubStart={setRadarPubStart}
              radarPubEnd={radarPubEnd}
              onChangePubEnd={setRadarPubEnd}
              radarDeadlineFilter={radarDeadlineFilter}
              onChangeDeadlineFilter={setRadarDeadlineFilter}
              radarLoading={radarLoading}
              radarStatusBanner={radarStatusBanner}
              onSearchPNCP={() => void handleSearchPNCP({ page: 1 })}
              onClearFilters={handleClearRadarFilters}
              onOpenExternalImport={() => {
                setNewEditalPortal("ComprasNet BA");
                setExternalImportOpen(true);
              }}
              onImportOpportunity={handleImportRadarToTender}
              radarKeywords={radarKeywords}
              onAddRadarKeyword={handleAddRadarKeyword}
              onToggleRadarKeyword={handleToggleRadarKeyword}
              onDeleteRadarKeyword={handleDeleteRadarKeyword}
              autoRefreshMinutes={autoRefreshMinutes}
              onChangeAutoRefreshMinutes={setAutoRefreshMinutes}
              nextScanSecondsLeft={nextScanSecondsLeft}
              lastScanTimeLabel={lastScanTimeLabel}
              newOpportunityIds={newOpportunityIds}
              onlyNewMatches={onlyNewMatches}
              onToggleOnlyNewMatches={setOnlyNewMatches}
              onSelectOpportunityDetail={(op) => setSelectedRadarOpportunity(op)}
              radarPage={radarPage}
              radarTotalPages={radarTotalPages}
              radarTotalRecords={radarTotalRecords}
              radarPageSize={radarPageSize}
              onGoToPage={handleRadarGoToPage}
              onLoadMorePages={handleRadarLoadMore}
              onLoadAllPages={() => void handleRadarLoadAll()}
              onCancelBatchLoad={handleCancelBatchLoad}
              batchLoadingProgress={batchLoadingProgress}
              inventory={inventory}
              suppliers={suppliers}
              favoriteOpportunities={radarFavorites}
              onToggleFavorite={handleToggleFavoriteRadar}
              watchlists={radarWatchlists}
              onSaveWatchlist={handleSaveRadarWatchlist}
              onApplyWatchlist={handleApplyRadarWatchlist}
              onDeleteWatchlist={handleDeleteRadarWatchlist}
              alertSoundEnabled={radarAlertSound}
              onToggleAlertSound={handleToggleRadarAlertSound}
              alertHighMatchOnly={radarAlertHighMatchOnly}
              onToggleAlertHighMatchOnly={handleToggleRadarAlertHighMatchOnly}
              apiSourceLabel={radarApiSource}
              lastConsultedAt={lastConsultedAt}
            />
          )}

          {activeTab === "analisador" && (
            <WorkspaceView
              tenders={tenders}
              selectedTender={selectedTender}
              onSelectTender={setSelectedTenderId}
              analysisSubTab={analysisSubTab}
              onSelectSubTab={setAnalysisSubTab}
              activeRole={activeRole}
              portalFees={portalFees}
              globalParams={globalParams}
              suppliers={suppliers}
              inventory={inventory}
              company={company}
              batchMarginInput={batchMarginInput}
              batchTaxInput={batchTaxInput}
              onChangeBatchMargin={setBatchMarginInput}
              onChangeBatchTax={setBatchTaxInput}
              onApplyBatchMarginAndTax={handleApplyBatchMarginAndTax}
              onOpenNewTenderModal={() => setShowNewTenderModal(true)}
              onRequestApproval={(tender) => {
                const updatedTender: Tender = {
                  ...tender,
                  status: "Aguardando Aprovação Financeira",
                };
                setTenders((prev) =>
                  prev.map((t) => (t.id === tender.id ? updatedTender : t))
                );
                if (workspaceCtx) {
                  void updateTenderInFirestore(workspaceCtx, tender.id, {
                    status: "Aguardando Aprovação Financeira",
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao atualizar status.", "error")
                  );
                }
                mirrorTenderToSupabase(updatedTender);
                setApprovalWhatsappModal({ open: true, tender });
                logAudit(tender.numeroPregao, "Solicitou aprovação financeira de preços.");
              }}
              onOpenLegalModal={() => {
                const defaultMotivo =
                  "Especificação técnica ou prazo de entrega no Termo de Referência";
                setLegalModal({
                  open: true,
                  docType: "esclarecimento",
                  motivo: defaultMotivo,
                  generatedText: generateLegalDocumentText("esclarecimento", defaultMotivo),
                });
              }}
              onOpenProposalModal={() => setProposalModal({ open: true, validadeDias: 60 })}
              onOpenFullDossier={() => setFullDossierOpen(true)}
              onOpenAuditorModal={(item) =>
                setAuditorModal({ open: true, item, adText: "", loading: false, result: null })
              }
              onUpdateTenderResult={handleUpdateTenderResult}
              onDeleteTender={handleDeleteTender}
              onGoToBiddingRoom={(id) => {
                setBiddingTenderId(id);
                setActiveTab("sala-lances");
              }}
              onUpdateItem={updateTenderItem}
              onUpdateEmpenho={(tenderId, patch: Partial<TenderEmpenho>) => {
                const current = tenders.find((t) => t.id === tenderId);
                if (!current) return;
                const nextEmpenho = { ...current.empenho, ...patch };
                const updatedTender: Tender = { ...current, empenho: nextEmpenho };
                setTenders((prev) =>
                  prev.map((t) => (t.id === tenderId ? updatedTender : t))
                );
                if (workspaceCtx) {
                  void updateTenderInFirestore(workspaceCtx, tenderId, {
                    empenho: nextEmpenho,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar empenho.", "error")
                  );
                }
                mirrorTenderToSupabase(updatedTender);
              }}
              onReserveStockForTender={(inventoryItemId, tenderId, qtd) =>
                handleReserveStock({
                  itemId: inventoryItemId,
                  licitacaoId: tenderId,
                  qtd,
                  observacao: "Reserva rápida direto da Cotação/Empenho",
                })
              }
              onDeductStockForEmpenho={(inventoryItemId, tender, qtd) =>
                handleStockExit({
                  itemId: inventoryItemId,
                  motivo: "Atendimento de Empenho / Entrega ao Órgão",
                  qtd,
                  licitacaoId: tender.id,
                  consumirReserva: true,
                  observacao: `Baixa automática na entrega (${tender.empenho?.numero || tender.numeroPregao})`,
                })
              }
              onRegisterWarranty={handleRegisterWarranty}
              onGenerateLegalDocText={(docType, tender, motivo) =>
                generateLegalDocumentText(docType, motivo, tender)
              }
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : users}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentUserName={currentActorName}
              onAssignResponsible={handleAssignResponsible}
              onAssumeTender={handleAssumeTender}
              complianceDocs={complianceDocs}
              onExtractEditalRequirements={handleExtractEditalRequirements}
              onUpdateTenderRequirements={handleUpdateTenderRequirements}
              onAttachComplianceDocFromTender={handleAttachAndReadComplianceDoc}
              onGoToComplianceDocs={() => setActiveTab("documentos")}
              apiFetch={apiFetch}
              onSaveQuoteRequests={handleSaveTenderQuoteRequests}
              onApplyRfqSupplierQuote={handleApplyRfqSupplierQuote}
              onConfirmSpreadsheetImport={handleConfirmSpreadsheetImport}
              onUpdateTenderTeamData={handleUpdateTenderTeamData}
              onDownloadStorageFile={handleDownloadStorageFile}
              onPreviewStorageFile={handlePreviewStorageFile}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "analisador-oferta" && (
            <OfferAnalyzerView
              tenders={tenders}
              financialRecords={financialRecords}
              activeRole={activeRole}
              currentUserName={currentActorName}
              analyses={offerAnalyses}
              complianceDocs={complianceDocs}
              inventory={inventory}
              suppliers={suppliers}
              getApiAuthHeaders={getApiAuthHeaders}
              apiFetch={apiFetch}
              onSaveAnalysis={handleSaveOfferAnalysis}
              onDeleteAnalysis={handleDeleteOfferAnalysis}
              onImportOfferAsTender={handleImportOfferAsTender}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "sala-lances" && (
            <BiddingRoomView
              tenders={tenders}
              activeTender={activeBiddingTender}
              onSelectTender={setBiddingTenderId}
              activeRole={activeRole}
              portalFees={portalFees}
              globalParams={globalParams}
              suppliers={suppliers}
              deliveryCity={company.endereco}
              supabaseConnected={Boolean(supabaseUser)}
              onOpenNewTenderModal={() => setShowNewTenderModal(true)}
              onOpenProposalModal={() => {
                if (activeBiddingTender) {
                  setSelectedTenderId(activeBiddingTender.id);
                }
                setProposalModal({ open: true, validadeDias: 60 });
              }}
              onUpdateTenderMeta={handleUpdateTenderMeta}
              onAddTenderItem={handleAddTenderItem}
              onRemoveTenderItem={handleRemoveTenderItem}
              onUpdateItem={updateTenderItem}
              onQuickUndercut={handleQuickUndercut}
              onRegisterBidLog={handleRegisterBidLog}
              onUpdateTenderResult={handleUpdateTenderResult}
              onUpdateDossieStatus={(tenderId, docId, status) => {
                const current = tenders.find((t) => t.id === tenderId);
                if (!current) return;
                const nextDossie = current.dossieDisputa.map((d) =>
                  d.id === docId ? { ...d, status } : d
                );
                const updatedTender: Tender = { ...current, dossieDisputa: nextDossie };
                setTenders((prev) =>
                  prev.map((t) => (t.id === tenderId ? updatedTender : t))
                );
                if (workspaceCtx) {
                  void updateTenderInFirestore(workspaceCtx, tenderId, {
                    dossieDisputa: nextDossie,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar dossiê.", "error")
                  );
                }
                mirrorTenderToSupabase(updatedTender);
              }}
              onUploadDossieFile={handleUploadDossieFile}
              onDownloadStorageFile={handleDownloadStorageFile}
              onDeleteTender={handleDeleteTender}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : users}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentUserName={currentActorName}
              onAssignResponsible={handleAssignResponsible}
              onAssumeTender={handleAssumeTender}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "fornecedores" && (
            <SuppliersView
              suppliers={suppliers}
              inventory={inventory}
              onAddSupplier={(sup, initialProducts?: SupplierDraftProduct[]) => {
                const today = new Date().toISOString().slice(0, 10);
                const created: Supplier = {
                  ...sup,
                  id: `sup-${Date.now()}`,
                  produtos: (initialProducts || []).map((ip, idx) => ({
                    id: `p-${Date.now()}-${idx}`,
                    nome: ip.nome,
                    sku: ip.sku,
                    unidade: ip.unidade,
                    categoria: ip.categoria || sup.categoria,
                    prazoEntrega: ip.prazoEntrega || sup.prazoEntrega,
                    preco: ip.preco,
                    dataCotacao: today,
                    link: ip.link,
                  })),
                  ocorrencias: [],
                };
                setSuppliers((prev) => [created, ...prev]);
                if (workspaceCtx) {
                  void createSupplierInFirestore(workspaceCtx, created).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar fornecedor.", "error")
                  );
                }
                logAudit(
                  "Fornecedores",
                  `Cadastrou fornecedor ${sup.nomeFantasia} com ${created.produtos.length} item(ns) no catálogo.`
                );
                showToast("Fornecedor cadastrado e pronto para cotação!");
              }}
              onUpdateSupplier={(supId, patch) => {
                setSuppliers((prev) =>
                  prev.map((s) => (s.id === supId ? { ...s, ...patch } : s))
                );
                if (workspaceCtx) {
                  void updateSupplierInFirestore(workspaceCtx, supId, patch).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao atualizar fornecedor.", "error")
                  );
                }
                logAudit("Fornecedores", `Atualizou dados do fornecedor ${supId}.`);
                showToast("Dados do fornecedor atualizados!");
              }}
              onDeleteSupplier={(supId) => {
                setSuppliers((prev) => prev.filter((s) => s.id !== supId));
                if (workspaceCtx) {
                  void deleteSupplierInFirestore(workspaceCtx, supId).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao excluir fornecedor.", "error")
                  );
                }
                logAudit("Fornecedores", `Removeu fornecedor ${supId}.`);
                showToast("Fornecedor excluído.", "info");
              }}
              onLookupCnpj={handleLookupReceitaCnpj}
              onAddProduct={(supId, product: SupplierDraftProduct) => {
                const target = suppliers.find((s) => s.id === supId);
                if (!target) return;
                const nextProdutos = [
                  ...target.produtos,
                  {
                    id: `p-${Date.now()}`,
                    nome: product.nome,
                    sku: product.sku,
                    unidade: product.unidade,
                    categoria: product.categoria || target.categoria,
                    prazoEntrega: product.prazoEntrega || target.prazoEntrega,
                    preco: product.preco,
                    dataCotacao: new Date().toISOString().slice(0, 10),
                    link: product.link,
                  },
                ];
                setSuppliers((prev) =>
                  prev.map((s) => (s.id === supId ? { ...s, produtos: nextProdutos } : s))
                );
                if (workspaceCtx) {
                  void updateSupplierInFirestore(workspaceCtx, supId, {
                    produtos: nextProdutos,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar produto.", "error")
                  );
                }
                showToast("Material salvo e disponível na Cotação!");
              }}
              onDeleteProduct={(supId, productId) => {
                const target = suppliers.find((s) => s.id === supId);
                if (!target) return;
                const nextProdutos = target.produtos.filter((p) => p.id !== productId);
                setSuppliers((prev) =>
                  prev.map((s) => (s.id === supId ? { ...s, produtos: nextProdutos } : s))
                );
                if (workspaceCtx) {
                  void updateSupplierInFirestore(workspaceCtx, supId, {
                    produtos: nextProdutos,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao remover item.", "error")
                  );
                }
                showToast("Material removido do fornecedor.", "info");
              }}
              onSaveCatalogMaterial={handleSaveCatalogMaterial}
              onAddIncident={(supId, tipo, obs) => {
                const target = suppliers.find((s) => s.id === supId);
                if (!target) return;
                const nextOcorrencias = [
                  ...(target.ocorrencias || []),
                  {
                    id: `oc-${Date.now()}`,
                    tipo,
                    data: new Date().toISOString().slice(0, 10),
                    edital: "Registro Interno",
                    observacao: obs,
                  },
                ];
                setSuppliers((prev) =>
                  prev.map((s) => (s.id === supId ? { ...s, ocorrencias: nextOcorrencias } : s))
                );
                if (workspaceCtx) {
                  void updateSupplierInFirestore(workspaceCtx, supId, {
                    ocorrencias: nextOcorrencias,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar ocorrência.", "error")
                  );
                }
                showToast("Ocorrência registrada no histórico do fornecedor.", "info");
              }}
              tenders={tenders}
              onConfirmSpreadsheetImport={handleConfirmSpreadsheetImport}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "estoque" && (
            <InventoryView
              inventory={inventory}
              tenders={tenders}
              onSaveItem={handleSaveInventoryItem}
              onDeleteItem={handleDeleteInventoryItem}
              onStockEntry={handleStockEntry}
              onStockExit={handleStockExit}
              onReserveStock={handleReserveStock}
              onReleaseReservation={handleReleaseReservation}
              onRegisterWarranty={handleRegisterWarranty}
              initialFilter={inventoryFilterTrigger}
            />
          )}

          {activeTab === "documentos" && (
            <ComplianceDocsView
              docs={complianceDocs}
              onUpdateValidity={handleUpdateComplianceValidity}
              onUpdateEmission={handleUpdateComplianceEmission}
              onUpdateCategory={handleUpdateComplianceCategory}
              onAttachAndReadDoc={handleAttachAndReadComplianceDoc}
              onDeleteDoc={handleDeleteComplianceDoc}
              onDownloadStorageFile={handleDownloadStorageFile}
              onPreviewStorageFile={handlePreviewStorageFile}
              initialFilter={docsFilterTrigger}
            />
          )}

          {activeTab === "atas" && (
            <AtasView
              company={company}
              atas={homologatedAtas}
              arpContracts={arpContracts}
              tenders={tenders}
              inventory={inventory}
              onCreateArpContract={handleCreateArpContract}
              onDeleteArpContract={handleDeleteArpContract}
              onRegisterPartialEmpenho={handleRegisterPartialEmpenho}
              onLogReequilibrio={handleLogReequilibrio}
              onNotifyToast={showToast}
              initialFilter={atasFilterTrigger}
            />
          )}

          {activeTab === "compras-nfs" && (
            <PurchasesView
              tenders={tenders}
              inventory={inventory}
              financialRecords={financialRecords}
              defaultImposto={globalParams.defaultImposto}
              supabaseConnected={Boolean(supabaseUser)}
              onRegisterEntryInvoice={handleRegisterEntryInvoice}
              onImportBatchXmlInvoices={handleBatchImportEntryXmls}
              onLookupCnpj={handleLookupReceitaCnpj}
              onRegisterWarranty={handleRegisterWarranty}
              onAddFinancialRecord={async (
                record,
                supplierInfo?: SupplierAutoRegisterInfo,
                files?: { compraFile?: File | null; vendaFile?: File | null }
              ) => {
                let enrichedRecord: FinancialRecord = { ...record };

                if (supabaseUserIdRef.current) {
                  try {
                    if (files?.compraFile) {
                      const upCompra = await uploadDocumentToSupabaseStorage(
                        files.compraFile,
                        `nfs-compra/${record.id}`
                      );
                      enrichedRecord = {
                        ...enrichedRecord,
                        nfCompraNome: upCompra.fileName,
                        nfCompraPath: upCompra.path,
                      };
                    }
                    if (files?.vendaFile) {
                      const upVenda = await uploadDocumentToSupabaseStorage(
                        files.vendaFile,
                        `nfs-venda/${record.id}`
                      );
                      enrichedRecord = {
                        ...enrichedRecord,
                        nfVendaNome: upVenda.fileName,
                        nfVendaPath: upVenda.path,
                      };
                    }
                  } catch (err) {
                    showToast(
                      err instanceof Error
                        ? err.message
                        : "Erro ao enviar arquivos das NFs para o Supabase Storage.",
                      "error"
                    );
                  }
                }

                setFinancialRecords((prev) => [enrichedRecord, ...prev]);
                if (workspaceCtx) {
                  void createFinancialRecordInFirestore(workspaceCtx, enrichedRecord).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar registro financeiro.", "error")
                  );
                }
                mirrorFinancialToSupabase(enrichedRecord);

                // Auto-register or update supplier when NF is inserted
                let autoCreated = false;
                if (supplierInfo?.nome?.trim()) {
                  const normCnpj = (supplierInfo.cnpj || "").replace(/\D/g, "");
                  const normName = supplierInfo.nome.trim().toLowerCase();

                  const existingSupplier = suppliers.find((s) => {
                    const sCnpj = (s.cnpj || "").replace(/\D/g, "");
                    if (normCnpj && sCnpj && sCnpj === normCnpj) return true;
                    return (
                      s.nomeFantasia.trim().toLowerCase() === normName ||
                      s.razaoSocial.trim().toLowerCase() === normName
                    );
                  });

                  const newProd =
                    enrichedRecord.itensCobertos && enrichedRecord.valorCompra > 0
                      ? {
                          id: `p-${Date.now()}`,
                          nome: `${enrichedRecord.itensCobertos.slice(0, 70)} (NF #${enrichedRecord.numeroNfCompra})`,
                          preco: enrichedRecord.valorCompra,
                          dataCotacao: enrichedRecord.dataRegistro,
                        }
                      : null;

                  if (existingSupplier) {
                    const updatedSupplier: Supplier = {
                      ...existingSupplier,
                      cnpj: existingSupplier.cnpj || supplierInfo.cnpj || "",
                      cidadeUf: existingSupplier.cidadeUf || supplierInfo.cidadeUf || "",
                      produtos: newProd
                        ? [newProd, ...existingSupplier.produtos]
                        : existingSupplier.produtos,
                    };
                    setSuppliers((prev) =>
                      prev.map((s) => (s.id === existingSupplier.id ? updatedSupplier : s))
                    );
                    if (workspaceCtx) {
                      void updateSupplierInFirestore(workspaceCtx, existingSupplier.id, {
                        cnpj: updatedSupplier.cnpj,
                        cidadeUf: updatedSupplier.cidadeUf,
                        produtos: updatedSupplier.produtos,
                      }).catch((e) =>
                        showToast(e instanceof Error ? e.message : "Erro ao atualizar fornecedor.", "error")
                      );
                    }
                  } else {
                    autoCreated = true;
                    const created: Supplier = {
                      id: `sup-${Date.now()}`,
                      razaoSocial: supplierInfo.nome.trim(),
                      nomeFantasia: supplierInfo.nome.trim(),
                      cnpj: supplierInfo.cnpj || "",
                      categoria: supplierInfo.categoria || "Geral / Suprimentos",
                      whatsapp: supplierInfo.telefone || "",
                      cidadeUf: supplierInfo.cidadeUf || "Brasil",
                      prazoEntrega: "Conforme NF",
                      avaliacao: 5,
                      produtos: newProd ? [newProd] : [],
                      ocorrencias: [],
                    };
                    setSuppliers((prev) => [created, ...prev]);
                    if (workspaceCtx) {
                      void createSupplierInFirestore(workspaceCtx, created).catch((e) =>
                        showToast(e instanceof Error ? e.message : "Erro ao cadastrar fornecedor.", "error")
                      );
                    }
                  }
                }

                logAudit(
                  enrichedRecord.numeroPregao,
                  `Registrou NF Compra #${enrichedRecord.numeroNfCompra} (${enrichedRecord.fornecedor}) e NF Venda #${enrichedRecord.numeroNfVenda}.`
                );
                showToast(
                  autoCreated
                    ? `NF salva e fornecedor "${enrichedRecord.fornecedor}" cadastrado automaticamente!`
                    : "Notas Fiscais de Entrada/Saída e custos salvos!"
                );
              }}
              onUpdateRecordStatus={(recordId, status) => {
                const target = financialRecords.find((r) => r.id === recordId);
                setFinancialRecords((prev) =>
                  prev.map((r) =>
                    r.id === recordId ? { ...r, statusRecebimento: status } : r
                  )
                );
                if (workspaceCtx) {
                  void updateFinancialStatusInFirestore(workspaceCtx, recordId, status).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao atualizar status.", "error")
                  );
                }
                if (target) {
                  mirrorFinancialToSupabase({ ...target, statusRecebimento: status });
                }
              }}
              onDeleteFinancialRecord={handleDeleteFinancialRecord}
              onUploadNfToRecord={handleUploadNfToRecord}
              onDownloadStorageFile={handleDownloadStorageFile}
            />
          )}

          {activeTab === "faturamento-nfe" && (
            <NfeBillingView
              company={company}
              tenders={tenders}
              inventory={inventory}
              financialRecords={financialRecords}
              globalParams={globalParams}
              activeRole={activeRole}
              certificate={certificate}
              issuedNfes={issuedNfes}
              onInspectCertificate={handleInspectCertificate}
              onRemoveCertificate={handleRemoveCertificate}
              onLookupCnpj={handleLookupReceitaCnpj}
              onRegisterWarranty={handleRegisterWarranty}
              onIssueNfe={(nfeDraft) => {
                const prepared = localEmissorAdapter.prepararEmissao({
                  draft: nfeDraft,
                  chaveAcesso: nfeDraft.chaveAcesso,
                  nowIso: nfeDraft.dataEmissao || new Date().toISOString(),
                });
                const finalNfe: IssuedNfe = {
                  ...prepared,
                  id: nfeDraft.id || prepared.id,
                  status: nfeDraft.status || prepared.status,
                };
                setIssuedNfes((prev) => [finalNfe, ...prev]);
                if (workspaceCtx) {
                  void createIssuedNfeInFirestore(workspaceCtx, finalNfe).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar NF-e.", "error")
                  );
                }

                // Baixa automática de Estoque para os itens vendidos na NF-e
                const nowIso = new Date().toISOString();
                const invMap = new Map<string, InventoryItem>(
                  inventory.map((it) => [it.id, { ...it }])
                );
                const touchedInvIds = new Set<string>();
                for (const line of finalNfe.itens) {
                  const qtySold = Math.max(0, Number(line.qtd) || 0);
                  if (qtySold <= 0) continue;
                  let match = line.inventoryItemId ? invMap.get(line.inventoryItemId) : undefined;
                  if (!match && line.codigo) {
                    match = Array.from(invMap.values()).find(
                      (i) => i.sku.trim().toLowerCase() === line.codigo.trim().toLowerCase()
                    );
                  }
                  if (!match) {
                    const normDesc = line.descricao.trim().toLowerCase();
                    match = Array.from(invMap.values()).find(
                      (i) => i.nome.trim().toLowerCase() === normDesc
                    );
                  }
                  if (match && (Number(match.quantidadeAtual) || 0) > 0) {
                    const deductQty = Math.min(qtySold, Number(match.quantidadeAtual) || 0);
                    if (deductQty > 0) {
                      const newQty = Math.max(0, (Number(match.quantidadeAtual) || 0) - deductQty);
                      const mov: InventoryMovement = {
                        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        tipo: "saida",
                        motivo: `Saída via NF-e #${finalNfe.numero}`,
                        qtd: deductQty,
                        licitacaoId: finalNfe.licitacaoId || undefined,
                        numeroPregao: finalNfe.numeroPregao || undefined,
                        usuario: currentActorName,
                        data: nowIso,
                        observacao: `Destinatário: ${finalNfe.destinatarioNome}`,
                      };
                      invMap.set(match.id, {
                        ...match,
                        quantidadeAtual: newQty,
                        ultimaAtualizacao: nowIso,
                        movimentacoes: [mov, ...(match.movimentacoes || [])].slice(0, 200),
                      });
                      touchedInvIds.add(match.id);
                    }
                  }
                }
                if (touchedInvIds.size > 0) {
                  setInventory(Array.from(invMap.values()));
                  for (const invId of touchedInvIds) {
                    const itemToSave = invMap.get(invId);
                    if (!itemToSave) continue;
                    if (workspaceCtx) {
                      void updateInventoryItemInFirestore(workspaceCtx, invId, {
                        quantidadeAtual: itemToSave.quantidadeAtual,
                        ultimaAtualizacao: itemToSave.ultimaAtualizacao,
                        movimentacoes: itemToSave.movimentacoes,
                      }).catch(() => {});
                    }
                    mirrorInventoryToSupabase(itemToSave);
                  }
                }

                const linkedTender = tenders.find((t) => t.id === finalNfe.licitacaoId);
                const finRecId = `fin-nfe-${Date.now()}`;
                const xmlFileName = `NFe_${finalNfe.numero}_Serie${finalNfe.serie}.xml`;
                const compraVinculada = finalNfe.itens.reduce(
                  (acc, i) => acc + (Number(i.custoCompraUnitario) || 0) * (Number(i.qtd) || 0),
                  0
                );
                const nfEntradaRefStr =
                  Array.from(
                    new Set(
                      finalNfe.itens
                        .map((i) => i.nfEntradaNumeroRef)
                        .filter((v): v is string => Boolean(v && v.trim()))
                    )
                  ).join(", ") || "-";

                const finRec: FinancialRecord = {
                  id: finRecId,
                  licitacaoId: finalNfe.licitacaoId,
                  numeroPregao: finalNfe.numeroPregao || `NF-e ${finalNfe.numero}`,
                  orgao: finalNfe.destinatarioNome,
                  fornecedor: company.nomeFantasia,
                  itensCobertos: finalNfe.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
                  garantiaMeses: 12,
                  numeroNfCompra: nfEntradaRefStr,
                  nfCompraNome:
                    nfEntradaRefStr !== "-"
                      ? `Vinculada NF Entrada #${nfEntradaRefStr}`
                      : "Emissão Própria",
                  numeroNfVenda: finalNfe.numero,
                  serieNf: finalNfe.serie,
                  chaveAcessoNf: finalNfe.chaveAcesso,
                  nfVendaNome: xmlFileName,
                  numeroEmpenho: finalNfe.numeroEmpenho,
                  valorVenda: finalNfe.valorTotal,
                  valorCompra: Number(compraVinculada.toFixed(2)),
                  freteTotal: finalNfe.valorFrete,
                  custoParticipacao: 0,
                  impostosValor: finalNfe.valorImpostosEstimados,
                  statusRecebimento: "NF Emitida",
                  dataRegistro: finalNfe.dataEmissao.slice(0, 10),
                  dataEmissao: finalNfe.dataEmissao.slice(0, 10),
                  dataEntregaAtesto: finalNfe.dataEmissao.slice(0, 10),
                  prazoPagamentoDias: 30,
                  categoria: linkedTender?.categoria,
                  tipoRegistro: "saida",
                  itensSaida: finalNfe.itens.map((i) => ({
                    id: i.id,
                    inventoryItemId: i.inventoryItemId,
                    sku: i.codigo,
                    ncm: i.ncm,
                    cfop: i.cfop,
                    descricao: i.descricao,
                    unidade: i.unidade,
                    qtd: i.qtd,
                    valorUnitario: i.valorUnitario,
                    valorTotal: Number((i.qtd * i.valorUnitario - i.desconto).toFixed(2)),
                  })),
                };
                setFinancialRecords((prev) => [finRec, ...prev]);
                if (workspaceCtx) {
                  void createFinancialRecordInFirestore(workspaceCtx, finRec).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao lançar no faturamento.", "error")
                  );
                }
                if (supabaseUserIdRef.current) {
                  const xmlBlob = new Blob([finalNfe.xmlContent], { type: "application/xml" });
                  void uploadDocumentToSupabaseStorage(xmlBlob, `nfs-venda/${finRecId}`, xmlFileName)
                    .then((uploaded) => {
                      const withPath: FinancialRecord = { ...finRec, nfVendaPath: uploaded.path };
                      setFinancialRecords((prev) =>
                        prev.map((r) => (r.id === finRecId ? withPath : r))
                      );
                      mirrorFinancialToSupabase(withPath);
                    })
                    .catch(() => {
                      mirrorFinancialToSupabase(finRec);
                    });
                }

                logAudit(
                  finalNfe.numeroPregao || `NF-e ${finalNfe.numero}`,
                  `Emitiu NF-e #${finalNfe.numero} (${finalNfe.destinatarioNome}) no valor de ${formatCurrency(
                    finalNfe.valorTotal
                  )}${touchedInvIds.size > 0 ? ` • Baixa automática em ${touchedInvIds.size} item(ns) do estoque` : ""}.`
                );
                showToast(`NF-e #${finalNfe.numero} emitida e registrada!`);
              }}
              onCancelNfe={(nfeId, motivo) => {
                const target = issuedNfes.find((n) => n.id === nfeId);
                if (!target) return;
                const result = localEmissorAdapter.registrarCancelamento({
                  nfe: target,
                  motivo: motivo || "Cancelamento solicitado via sistema NEXLIC.",
                  actorName: currentActorName,
                  prazoHoras: globalParams.nfeCancelamentoPrazoHoras ?? 24,
                });
                if (!result.ok || !result.updatedNfe) {
                  showToast(result.error || "Não foi possível cancelar a NF-e.", "error");
                  return;
                }
                const updatedNfe = result.updatedNfe;
                setIssuedNfes((prev) => prev.map((n) => (n.id === nfeId ? updatedNfe : n)));
                if (workspaceCtx) {
                  void updateIssuedNfeInFirestore(workspaceCtx, nfeId, {
                    status: updatedNfe.status,
                    motivoCancelamento: updatedNfe.motivoCancelamento,
                    canceladaEm: updatedNfe.canceladaEm,
                    canceladaPor: updatedNfe.canceladaPor,
                    statusManual: true,
                    atualizadoPor: updatedNfe.atualizadoPor,
                    atualizadoEm: updatedNfe.atualizadoEm,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao cancelar NF-e.", "error")
                  );
                }
                logAudit(
                  `NF-e #${target.numero}`,
                  `Cancelou NF-e #${target.numero}. Motivo: ${updatedNfe.motivoCancelamento}`,
                  {
                    modulo: "NF-e",
                    operacao: "CANCEL",
                    registro_id: nfeId,
                    antes: { status: target.status, valorTotal: target.valorTotal },
                    depois: {
                      status: updatedNfe.status,
                      motivoCancelamento: updatedNfe.motivoCancelamento,
                      canceladaEm: updatedNfe.canceladaEm,
                    },
                  }
                );
                showToast(`NF-e #${target.numero} cancelada com justificativa registrada.`, "info");
              }}
              onManualChangeNfeStatus={(nfeId, novoStatus: EmissorNfeStatus, details) => {
                const target = issuedNfes.find((n) => n.id === nfeId);
                if (!target) return;
                const updatedNfe = localEmissorAdapter.alterarStatusManual(
                  target,
                  novoStatus,
                  currentActorName,
                  details
                );
                setIssuedNfes((prev) => prev.map((n) => (n.id === nfeId ? updatedNfe : n)));
                if (workspaceCtx) {
                  void updateIssuedNfeInFirestore(workspaceCtx, nfeId, {
                    status: updatedNfe.status,
                    statusManual: true,
                    atualizadoPor: updatedNfe.atualizadoPor,
                    atualizadoEm: updatedNfe.atualizadoEm,
                    autorizadaEm: updatedNfe.autorizadaEm,
                    codigoRejeicao: updatedNfe.codigoRejeicao,
                    mensagemRejeicao: updatedNfe.mensagemRejeicao,
                  }).catch(() => {});
                }
                logAudit(
                  `NF-e #${target.numero}`,
                  `Alterou manualmente status da NF-e #${target.numero} para "${novoStatus}".`,
                  {
                    modulo: "NF-e",
                    operacao: "STATUS",
                    registro_id: nfeId,
                    antes: { status: target.status },
                    depois: {
                      status: updatedNfe.status,
                      statusManual: true,
                      codigoRejeicao: updatedNfe.codigoRejeicao,
                    },
                  }
                );
                showToast(`Status da NF-e #${target.numero} atualizado para "${novoStatus}".`);
              }}
              onExplainRejection={handleExplainNfeRejection}
              onAddCorrectionLetter={(nfeId, texto) => {
                setIssuedNfes((prev) =>
                  prev.map((n) => (n.id === nfeId ? { ...n, cartaCorrecao: texto } : n))
                );
                if (workspaceCtx) {
                  void updateIssuedNfeInFirestore(workspaceCtx, nfeId, { cartaCorrecao: texto }).catch(
                    (e) => showToast(e instanceof Error ? e.message : "Erro ao salvar CC-e.", "error")
                  );
                }
                logAudit("NF-e", `Registrou CC-e na NF-e ${nfeId}.`);
                showToast("Carta de Correção (CC-e) registrada!");
              }}
            />
          )}

          {activeTab === "painel-financeiro" && (
            <FinanceView
              activeRole={activeRole}
              company={company}
              tenders={tenders}
              pendingApprovals={pendingApprovals}
              portalFees={portalFees}
              globalParams={globalParams}
              financialRecords={financialRecords}
              financeiroLancamentos={financeiroLancamentos}
              bankAccounts={bankAccounts}
              bankWebhookConfig={bankWebhookConfig}
              supabaseConnected={Boolean(supabaseUser)}
              issuedNfes={issuedNfes}
              certificate={certificate}
              monthlyBillingGoal={monthlyBillingGoal}
              monthlyProfitGoal={monthlyProfitGoal}
              onUpdateBillingGoal={handleUpdateBillingGoal}
              onUpdateProfitGoal={handleUpdateProfitGoal}
              onUpdateReceivable={handleUpdateReceivable}
              onSaveFinanceiroLancamento={handleSaveFinanceiroLancamento}
              onRequestLancamentoDeletion={handleRequestLancamentoDeletion}
              onApproveLancamentoDeletion={handleApproveLancamentoDeletion}
              onRejectLancamentoDeletion={handleRejectLancamentoDeletion}
              currentActorId={supabaseUser?.id || authUser.id || ""}
              currentActorName={authUser.nome}
              currentActorEmail={supabaseUser?.email || authUser.email}
              onSaveBankAccounts={handleSaveBankAccounts}
              onSaveBankWebhookConfig={handleSaveBankWebhookConfig}
              apiFetch={apiFetch}
              onGoToNfeBilling={() => setActiveTab("faturamento-nfe")}
              onBatchApprove={handleBatchApproveTenders}
              onOpenQuotation={(id) => {
                setSelectedTenderId(id);
                setAnalysisSubTab("cotacao");
                setActiveTab("analisador");
              }}
              onOpenRejectModal={(tenderId) => setRejectModal({ open: true, tenderId })}
              onUpdatePortalFee={(id, patch: Partial<PortalFee>) => {
                setPortalFees((prev) =>
                  prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
                );
                if (workspaceCtx) {
                  const t = portalFeeTimerRef.current.get(id);
                  if (t) clearTimeout(t);
                  portalFeeTimerRef.current.set(
                    id,
                    setTimeout(() => {
                      void updatePortalFeeInFirestore(workspaceCtx, id, patch).catch((e) =>
                        showToast(e instanceof Error ? e.message : "Erro ao salvar taxa.", "error")
                      );
                    }, 350)
                  );
                }
              }}
              warranties={warranties}
              onDeleteWarranty={handleDeleteWarranty}
              onNotifyToast={showToast}
              initialFilter={financeFilterTrigger}
            />
          )}

          {activeTab === "perfil-usuarios" && (
            <CompanyView
              company={company}
              currentAuthUser={authUser}
              activeRole={activeRole}
              globalParams={globalParams}
              complianceDocs={complianceDocs}
              auditLogs={auditLogs}
              supabaseConnected={Boolean(supabaseUser)}
              supabaseUserEmail={supabaseUser?.email}
              supabaseProfiles={supabaseProfiles}
              loadingSupabaseProfiles={loadingSupabaseProfiles}
              onRefreshSupabaseProfiles={refreshSupabaseProfiles}
              onToggleSupabaseUserAtivo={handleToggleSupabaseUserAtivo}
              onUpdateSupabaseUserProfile={handleUpdateSupabaseUserProfile}
              onUpdateOwnPassword={handleUpdateOwnPassword}
              onOpenSupabaseAuth={() => setShowAuthScreen(true)}
              onSyncLocalToSupabase={async () => {
                await seedLocalWorkspaceToSupabase({
                  tenders,
                  inventory,
                  financialRecords,
                  financeiroLancamentos,
                  auditLogs,
                  userId: supabaseUser?.id,
                });
                showToast("Base local sincronizada com o Supabase!");
              }}
              onUpdateCompany={(patch) => {
                const nextCompany = { ...company, ...patch };
                setCompany(nextCompany);
                if (companySaveTimerRef.current) clearTimeout(companySaveTimerRef.current);
                companySaveTimerRef.current = setTimeout(() => {
                  if (workspaceCtx) {
                    void saveWorkspaceCompany(workspaceCtx, nextCompany).catch((e) =>
                      showToast(e instanceof Error ? e.message : "Erro ao salvar empresa.", "error")
                    );
                  }
                  if (supabaseUserIdRef.current) {
                    void upsertCompanyConfigInSupabase(nextCompany, globalParamsRef.current).catch(
                      () => {}
                    );
                  }
                }, 450);
              }}
              onUpdateGlobalParams={handleUpdateGlobalParams}
              onUpdateDocValidity={handleUpdateComplianceValidity}
              onUpdateDocEmission={handleUpdateComplianceEmission}
              onUpdateDocCategory={handleUpdateComplianceCategory}
              onAttachAndReadDoc={handleAttachAndReadComplianceDoc}
              onDeleteDoc={handleDeleteComplianceDoc}
              onDownloadStorageFile={handleDownloadStorageFile}
              onPreviewStorageFile={handlePreviewStorageFile}
              lastBackupAt={lastBackupAt}
              onExportFullBackup={handleExportFullBackup}
              dailyDigestEnabled={dailyDigestEnabledState}
              onToggleDailyDigestEnabled={handleToggleDailyDigestEnabled}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "auditoria" && (
            <AuditView company={company} auditLogs={auditLogs} onExportCSV={handleExportAuditCSV} />
          )}

          {activeTab === "inteligencia" && (
            <NexlicIntelligenceView
              activeRole={activeRole}
              company={company}
              tenders={tenders}
              inventory={inventory}
              suppliers={suppliers}
              complianceDocs={complianceDocs}
              arpContracts={arpContracts}
              financialRecords={financialRecords}
              financeiroLancamentos={financeiroLancamentos}
              issuedNfes={issuedNfes}
              bankAccounts={bankAccounts}
              globalParams={globalParams}
              portalFees={portalFees}
              auditLogs={activeRole === "admin" ? auditLogs : []}
              apiFetch={apiFetch}
              onLookupCnpj={handleLookupReceitaCnpj}
              onNotifyToast={showToast}
              onNavigate={(tab, tenderId) => {
                if (tenderId) {
                  setSelectedTenderId(tenderId);
                  setBiddingTenderId(tenderId);
                }
                setActiveTab(tab);
              }}
              onExecuteProposedAction={(action: AssistantProposedAction) => {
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
                  return { ok: true, message: `Navegando para o módulo solicitado.` };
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
                  handleBatchApproveTenders([target.id]);
                  return {
                    ok: true,
                    message: `Licitação ${target.numeroPregao} aprovada para disputa.`,
                  };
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
                  setTenders((prev) =>
                    prev.map((t) => (t.id === target.id ? updatedTender : t))
                  );
                  if (workspaceCtx) {
                    void updateTenderInFirestore(workspaceCtx, target.id, {
                      status: "Aguardando Aprovação Financeira",
                    }).catch(() => {});
                  }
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
                  return {
                    ok: true,
                    message: `${target.numeroPregao} enviada para aprovação financeira.`,
                  };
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
              }}
            />
          )}
        </main>
      </div>

      {/* MODAIS */}
      <PncpDetailModal
        opportunity={selectedRadarOpportunity}
        onClose={() => setSelectedRadarOpportunity(null)}
        onImportWithItems={handleImportRadarWithItems}
        getAuthHeaders={getPncpAuthHeaders}
        apiFetch={apiFetch}
        inventory={inventory}
        suppliers={suppliers}
      />

      <NewEditalModal
        open={showNewTenderModal || externalImportOpen}
        isExternalMode={externalImportOpen}
        portal={newEditalPortal}
        editalText={newEditalText}
        analyzing={analyzingEdital}
        defaultImposto={globalParams.defaultImposto}
        defaultMargem={globalParams.defaultMargem}
        onChangePortal={setNewEditalPortal}
        onChangeText={setNewEditalText}
        onSelectPdf={(base64, name) => setNewEditalPdf({ base64, name })}
        pdfName={newEditalPdf.name}
        onClose={() => {
          setShowNewTenderModal(false);
          setExternalImportOpen(false);
        }}
        onSubmit={handleAnalyzeEditalWithAI}
        onCreateManual={handleCreateManualTender}
      />

      <AdAuditorModal
        open={auditorModal.open}
        item={auditorModal.item}
        adText={auditorModal.adText}
        loading={auditorModal.loading}
        result={auditorModal.result}
        onChangeAdText={(v) => setAuditorModal((prev) => ({ ...prev, adText: v }))}
        onRunAudit={handleRunAdAuditor}
        onClose={() =>
          setAuditorModal({ open: false, item: null, adText: "", loading: false, result: null })
        }
      />

      <WhatsappApprovalModal
        open={approvalWhatsappModal.open}
        tender={approvalWhatsappModal.tender}
        users={users}
        company={company}
        onClose={() => setApprovalWhatsappModal({ open: false, tender: null })}
      />

      <RejectApprovalModal
        open={rejectModal.open}
        onClose={() => setRejectModal({ open: false, tenderId: null })}
        onConfirm={(reason) => {
          const targetId = rejectModal.tenderId;
          const targetTender = targetId ? tenders.find((t) => t.id === targetId) : undefined;
          setTenders((prev) =>
            prev.map((t) =>
              t.id === targetId
                ? { ...t, status: "Ajuste Solicitado", observacaoFinanceiro: reason }
                : t
            )
          );
          if (targetId && workspaceCtx) {
            void updateTenderInFirestore(workspaceCtx, targetId, {
              status: "Ajuste Solicitado",
              observacaoFinanceiro: reason,
            }).catch((e) =>
              showToast(e instanceof Error ? e.message : "Erro ao devolver cotação.", "error")
            );
          }
          if (targetTender) {
            mirrorTenderToSupabase({
              ...targetTender,
              status: "Ajuste Solicitado",
              observacaoFinanceiro: reason,
            });
          }
          logAudit("Aprovação Financeira", `Devolveu cotação solicitando ajuste: ${reason}`);
          setRejectModal({ open: false, tenderId: null });
          showToast("Cotação devolvida para ajuste.", "info");
        }}
      />

      <LegalDocModal
        open={legalModal.open}
        tender={selectedTender}
        company={company}
        docType={legalModal.docType}
        motivo={legalModal.motivo}
        generatedText={legalModal.generatedText}
        onSelectDocType={(docType) =>
          setLegalModal((prev) => ({
            ...prev,
            docType,
            generatedText: generateLegalDocumentText(docType, prev.motivo),
          }))
        }
        onChangeMotivo={(motivo) =>
          setLegalModal((prev) => ({
            ...prev,
            motivo,
            generatedText: generateLegalDocumentText(prev.docType, motivo),
          }))
        }
        onChangeText={(generatedText) =>
          setLegalModal((prev) => ({ ...prev, generatedText }))
        }
        onCopy={(txt) => {
          navigator.clipboard?.writeText(txt);
          showToast("Texto jurídico copiado!");
        }}
        onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
      />

      <ProposalPdfModal
        open={proposalModal.open}
        tender={selectedTender}
        company={company}
        globalParams={globalParams}
        activePortalFee={activePortalFee}
        validadeDias={proposalModal.validadeDias}
        onChangeValidade={(days) =>
          setProposalModal((prev) => ({ ...prev, validadeDias: days }))
        }
        onUpdateMarcaModelo={(tenderId, itemId, marcaModelo) =>
          updateTenderItem(tenderId, itemId, "marcaModelo", marcaModelo)
        }
        onClose={() => setProposalModal({ open: false, validadeDias: 60 })}
      />

      <FullDossierModal
        open={fullDossierOpen}
        tender={selectedTender}
        company={company}
        activeRole={activeRole}
        globalParams={globalParams}
        activePortalFee={activePortalFee}
        financialRecords={financialRecords}
        issuedNfes={issuedNfes}
        onCopy={(txt) => {
          navigator.clipboard?.writeText(txt);
          showToast("Dossiê consolidado copiado para a área de transferência!");
        }}
        onClose={() => setFullDossierOpen(false)}
      />

      {changePasswordModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 text-[#00D4AA]" />
                <div>
                  <h3 className="text-sm font-bold">Minha Conta • Alterar Senha</h3>
                  <p className="text-[11px] text-slate-300 truncate max-w-[260px]">
                    {supabaseUser?.email || authUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChangePasswordModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setModalPasswordError(null);
                if (modalNewPassword.length < 6) {
                  setModalPasswordError("A nova senha deve ter pelo menos 6 caracteres.");
                  return;
                }
                if (modalNewPassword !== modalConfirmPassword) {
                  setModalPasswordError("A confirmação não confere com a nova senha.");
                  return;
                }
                setModalUpdatingPassword(true);
                try {
                  await handleUpdateOwnPassword(modalNewPassword);
                  setModalNewPassword("");
                  setModalConfirmPassword("");
                  setChangePasswordModalOpen(false);
                } catch (err) {
                  setModalPasswordError(
                    err instanceof Error
                      ? err.message
                      : "Não foi possível atualizar a senha no Supabase."
                  );
                } finally {
                  setModalUpdatingPassword(false);
                }
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nova Senha *</label>
                <div className="relative">
                  <input
                    type={modalShowPassword ? "text" : "password"}
                    required
                    minLength={6}
                    placeholder="Mínimo 6 caracteres"
                    value={modalNewPassword}
                    onChange={(e) => setModalNewPassword(e.target.value)}
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setModalShowPassword((prev) => !prev)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Mostrar ou ocultar senha"
                  >
                    {modalShowPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Confirmar Nova Senha *
                </label>
                <input
                  type={modalShowPassword ? "text" : "password"}
                  required
                  minLength={6}
                  placeholder="Repita a nova senha"
                  value={modalConfirmPassword}
                  onChange={(e) => setModalConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>

              {modalPasswordError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 font-semibold text-rose-800">
                  {modalPasswordError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setChangePasswordModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={modalUpdatingPassword}
                  className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {modalUpdatingPassword ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  {modalUpdatingPassword ? "Atualizando..." : "Salvar Nova Senha"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE AVISO DE INATIVIDADE (28 MINUTOS) */}
      {inactivityModalOpen && supabaseUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border-2 border-amber-400 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-amber-50 px-5 py-4 border-b border-amber-200 flex items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-200 text-amber-900 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-amber-950">
                  Sessão prestes a expirar por inatividade
                </h3>
                <p className="text-xs text-amber-800">
                  Desconexão automática em{" "}
                  <strong className="tabular-nums">
                    {Math.floor(inactivitySecondsLeft / 60)}:
                    {String(inactivitySecondsLeft % 60).padStart(2, "0")}
                  </strong>
                </p>
              </div>
            </div>
            <div className="p-5 space-y-4 text-xs text-slate-700">
              <p>
                Por segurança, o NEXLIC encerra sessões ociosas após 30 minutos sem interação.
                Clique abaixo para continuar trabalhando sem perder seus dados.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleSupabaseSignOut("Sessão encerrada pelo usuário.")}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Sair agora
                </button>
                <button
                  type="button"
                  onClick={resetInactivityClock}
                  className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                >
                  Continuar conectado
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CARTÃO DE RESUMO DIÁRIO (1º LOGIN DO DIA POR USUÁRIO) */}
      {dailyDigestOpen && !showAuthScreen && (
        <DailyDigestModal
          digest={dailyDigestPayload}
          activeRole={activeRole}
          userName={currentActorName}
          digestEnabled={dailyDigestEnabledState}
          onToggleDigestEnabled={handleToggleDailyDigestEnabled}
          onNavigateItem={handleNavigateDigestItem}
          onSnoozeLater={() => setDailyDigestOpen(false)}
          onDismissToday={() => {
            setDailyDigestLastShown(digestUserKey, getTodayIsoLocal());
            setDailyDigestOpen(false);
          }}
        />
      )}
    </div>
  );
}
