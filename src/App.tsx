import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, X } from "lucide-react";
import { auth } from "./firebase";
import { getSupabaseClient, isSupabaseConfigured } from "./lib/supabaseClient";
import {
  BLOCKED_INACTIVE_USER_MESSAGE,
  deleteFinanceiroLancamentoInSupabase,
  deleteFinancialRecordInSupabase,
  deleteInventoryItemInSupabase,
  deleteTenderInSupabase,
  downloadDocumentFromSupabaseStorage,
  fetchAllSupabaseProfiles,
  fetchAllSupabaseWorkspaceData,
  fetchFinanceiroLancamentosFromSupabase,
  fetchUserProfileFromSupabase,
  insertAuditLogInSupabase,
  seedLocalWorkspaceToSupabase,
  signOutFromSupabase,
  subscribeSupabaseRealtime,
  toggleSupabaseUserAtivo,
  updateSupabaseUserPassword,
  uploadDocumentToSupabaseStorage,
  upsertFinanceiroLancamentoInSupabase,
  upsertFinancialRecordInSupabase,
  upsertInventoryItemInSupabase,
  upsertTenderInSupabase,
} from "./services/supabaseSync";
import {
  appendAuditLogInFirestore,
  createArpContractInFirestore,
  createFinancialRecordInFirestore,
  createInventoryItemInFirestore,
  createIssuedNfeInFirestore,
  createSupplierInFirestore,
  createTeamMemberInFirestore,
  createTenderInFirestore,
  deleteArpContractInFirestore,
  deleteComplianceDocInFirestore,
  deleteInventoryItemInFirestore,
  deleteSupplierInFirestore,
  deleteTeamMemberInFirestore,
  ensureWorkspaceInitialized,
  saveWorkspaceBillingGoal,
  saveWorkspaceCertificateMeta,
  saveWorkspaceCompany,
  saveWorkspaceProfitGoal,
  subscribeWorkspace,
  updateArpContractInFirestore,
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
} from "./components/Modals";
import { NfeBillingView } from "./components/NfeBillingView";
import { PurchasesView, type SupplierAutoRegisterInfo } from "./components/PurchasesView";
import { RadarView } from "./components/RadarView";
import { Sidebar, TopHeader } from "./components/Sidebar";
import {
  SuppliersView,
  type CatalogMaterialSavePayload,
  type SupplierDraftProduct,
} from "./components/SuppliersView";
import { WorkspaceView } from "./components/WorkspaceView";
import {
  INITIAL_ARP_CONTRACTS,
  INITIAL_AUDIT_LOGS,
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
  formatCurrency,
  formatDate,
  getPortalFeeConfig,
} from "./data/seed";
import type {
  ActiveRole,
  AnalysisSubTab,
  ArpContract,
  AuditLog,
  CompanyProfile,
  ComplianceDoc,
  DigitalCertificateInfo,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  HomologatedAta,
  InventoryItem,
  InventoryMovement,
  IssuedNfe,
  PortalFee,
  RadarOpportunity,
  RbacUser,
  ReceitaCnpjData,
  Supplier,
  TabId,
  Tender,
  TenderEmpenho,
  TenderItem,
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

  // Automatic Admin Session in Local Mode, or Supabase RBAC when authenticated
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<RbacUser>(INITIAL_USERS[0]);
  const [activeRole, setActiveRole] = useState<ActiveRole>("admin");
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(() => isSupabaseConfigured());
  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);
  const [modalNewPassword, setModalNewPassword] = useState("");
  const [modalConfirmPassword, setModalConfirmPassword] = useState("");
  const [modalShowPassword, setModalShowPassword] = useState(false);
  const [modalUpdatingPassword, setModalUpdatingPassword] = useState(false);
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const showToast = useCallback((message: string, type: ToastState["type"] = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Application states (hydrated locally at startup, live-synced with Supabase / Firestore when cloud is connected)
  const [company, setCompany] = useState<CompanyProfile>(INITIAL_COMPANY);
  const [users, setUsers] = useState<RbacUser[]>(INITIAL_USERS);
  const [portalFees, setPortalFees] = useState<PortalFee[]>(INITIAL_PORTAL_FEES);
  const [complianceDocs, setComplianceDocs] = useState<ComplianceDoc[]>(INITIAL_COMPLIANCE_DOCS);
  const [suppliers, setSuppliers] = useState<Supplier[]>(INITIAL_SUPPLIERS);
  const [inventory, setInventory] = useState<InventoryItem[]>(INITIAL_INVENTORY);
  const [tenders, setTenders] = useState<Tender[]>(INITIAL_TENDERS);
  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>(
    INITIAL_FINANCIAL_RECORDS
  );
  const [financeiroLancamentos, setFinanceiroLancamentos] = useState<FinanceiroLancamento[]>(
    INITIAL_FINANCEIRO_LANCAMENTOS
  );
  const [issuedNfes, setIssuedNfes] = useState<IssuedNfe[]>([]);
  const [monthlyBillingGoal, setMonthlyBillingGoal] = useState<number>(50000);
  const [monthlyProfitGoal, setMonthlyProfitGoal] = useState<number>(12000);
  const [certificate, setCertificate] = useState<DigitalCertificateInfo | null>(null);
  const [homologatedAtas] = useState<HomologatedAta[]>(INITIAL_HOMOLOGATED_ATAS);
  const [arpContracts, setArpContracts] = useState<ArpContract[]>(INITIAL_ARP_CONTRACTS);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(INITIAL_AUDIT_LOGS);
  const [globalParams, setGlobalParams] = useState<GlobalParams>({
    defaultImposto: 6.0,
    defaultMargem: 18.0,
  });

  // Debounce timers & mutable refs for async cloud mirrors
  const companySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tenderItemsTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const portalFeeTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const billingGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profitGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const supabaseUserIdRef = useRef<string | undefined>(undefined);
  supabaseUserIdRef.current = supabaseUser?.id;
  const tendersRef = useRef<Tender[]>(tenders);
  tendersRef.current = tenders;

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

  const ensureAdminToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (authToken && !forceRefresh) return authToken;
    try {
      const res = await fetch("/api/auth/auto-admin", { method: "POST" });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: string; user?: RbacUser };
      if (data.token) {
        setAuthToken(data.token);
        if (!supabaseUserIdRef.current && data.user) {
          setAuthUser(data.user);
        }
        return data.token;
      }
      return null;
    } catch {
      return null;
    }
  }, [authToken]);

  useEffect(() => {
    void ensureAdminToken();
  }, [ensureAdminToken]);

  // RBAC route guard based on activeRole from perfis_usuarios
  useEffect(() => {
    if (
      activeRole === "tecnico" &&
      ["painel-financeiro", "faturamento-nfe", "compras-nfs", "perfil-usuarios", "auditoria"].includes(
        activeTab
      )
    ) {
      setActiveTab("dashboard");
    } else if (activeRole === "financeiro" && activeTab === "auditoria") {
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
      return;
    }

    let active = true;
    void client.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const sessionUser = data.session?.user ?? null;
      if (!sessionUser) {
        setSupabaseUser(null);
        return;
      }
      try {
        const profile = await fetchUserProfileFromSupabase(client, sessionUser);
        if (!active) return;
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
        if (msg === BLOCKED_INACTIVE_USER_MESSAGE) {
          setAuthBlockedError(msg);
          setShowAuthScreen(true);
        }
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
            setAuthBlockedError(null);
            setSupabaseUser(sessionUser);
            setAuthUser(profile);
            setActiveRole(profile.role);
            if (event === "PASSWORD_RECOVERY") {
              setShowAuthScreen(false);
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
            if (msg === BLOCKED_INACTIVE_USER_MESSAGE) {
              setAuthBlockedError(msg);
              setShowAuthScreen(true);
            }
          });
      } else {
        setSupabaseUser(null);
        setSupabaseRealtimeConnected(false);
        setSupabaseProfiles([]);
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
        if (cloud.tenders.length > 0) {
          setTenders(cloud.tenders);
          setSelectedTenderId((prev) =>
            cloud.tenders.some((t) => t.id === prev) ? prev : cloud.tenders[0].id
          );
        }
        if (cloud.inventory.length > 0) {
          setInventory(cloud.inventory);
        }
        if (cloud.financialRecords.length > 0) {
          setFinancialRecords(cloud.financialRecords);
        }
        if (cloud.auditLogs.length > 0) {
          setAuditLogs(cloud.auditLogs);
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
        if (rows.length > 0) {
          setFinanceiroLancamentos(rows);
        }
      })
      .catch(() => {
        // Table financeiro_lancamentos may not exist yet before SQL migration
      });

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
          setFinanceiroLancamentos((prev) => prev.filter((l) => l.id !== deletedId));
          return;
        }
        if (row) {
          setFinanceiroLancamentos((prev) => {
            const exists = prev.some((l) => l.id === row.id);
            return exists ? prev.map((l) => (l.id === row.id ? row : l)) : [row, ...prev];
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
      onComplianceDocs: (rows) => setComplianceDocs(rows),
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

  const handleSupabaseSignOut = async () => {
    if (supabaseUser) {
      await signOutFromSupabase().catch(() => {});
      setSupabaseUser(null);
      setSupabaseRealtimeConnected(false);
      setAuthUser(INITIAL_USERS[0]);
      setActiveRole("admin");
      setShowAuthScreen(true);
      showToast("Sessão Supabase encerrada.", "info");
    } else {
      setShowAuthScreen(true);
    }
  };

  const logAudit = (processName: string, actionDesc: string) => {
    const entry: AuditLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      user: authUser?.nome || firebaseUser?.displayName || "Administrador",
      role: activeRole,
      process: processName,
      action: actionDesc,
    };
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
  const [radarMaxVal, setRadarMaxVal] = useState(6000);
  const [radarUf, setRadarUf] = useState("BA");
  const [radarPortalFilter, setRadarPortalFilter] = useState("TODOS");
  const [radarModalidade, setRadarModalidade] = useState("8");
  const [radarNiche, setRadarNiche] = useState("TODOS");
  const [radarKeyword, setRadarKeyword] = useState("");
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

  // Analisador / Cotação states
  const [selectedTenderId, setSelectedTenderId] = useState<string>(INITIAL_TENDERS[0].id);
  const [analysisSubTab, setAnalysisSubTab] = useState<AnalysisSubTab>("cotacao");
  const [batchMarginInput, setBatchMarginInput] = useState(globalParams.defaultMargem);
  const [batchTaxInput, setBatchTaxInput] = useState(globalParams.defaultImposto);

  const [showNewTenderModal, setShowNewTenderModal] = useState(false);
  const [newEditalText, setNewEditalText] = useState("");
  const [newEditalPortal, setNewEditalPortal] = useState("Compras.gov.br");
  const [newEditalPdf, setNewEditalPdf] = useState<{ base64: string; name: string }>({
    base64: "",
    name: "",
  });
  const [analyzingEdital, setAnalyzingEdital] = useState(false);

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
  const [biddingTenderId, setBiddingTenderId] = useState<string>(INITIAL_TENDERS[0].id);

  const activeBiddingTender = useMemo(
    () =>
      approvedTendersForBidding.find((t) => t.id === biddingTenderId) ||
      approvedTendersForBidding[0] ||
      null,
    [approvedTendersForBidding, biddingTenderId]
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
      }.`
    );
    showToast(`Resultado atualizado para "${resultado}"!`);
  };

  const handleDeleteTender = (tenderId: string) => {
    const target = tenders.find((t) => t.id === tenderId);
    if (!target) return;
    const remaining = tenders.filter((t) => t.id !== tenderId);
    setTenders(remaining);
    if (selectedTenderId === tenderId && remaining.length > 0) {
      setSelectedTenderId(remaining[0].id);
    }
    if (supabaseUserIdRef.current) {
      void deleteTenderInSupabase(tenderId).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao excluir licitação no Supabase.", "error")
      );
    }
    logAudit(target.numeroPregao, `Excluiu o processo licitatório ${target.numeroPregao}.`);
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

  const handleDeleteFinanceiroLancamento = (id: string) => {
    const target = financeiroLancamentos.find((l) => l.id === id);
    setFinanceiroLancamentos((prev) => prev.filter((l) => l.id !== id));
    if (supabaseUserIdRef.current) {
      void deleteFinanceiroLancamentoInSupabase(id).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao excluir lançamento financeiro no Supabase.",
          "error"
        )
      );
    }
    logAudit(
      target?.numeroPregao || "Financeiro",
      `Excluiu lançamento financeiro "${target?.descricao || id}".`
    );
    showToast("Lançamento financeiro removido.", "info");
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
    logAudit("Estoque", `Excluiu o material ${target?.nome || itemId} do estoque.`);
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

  // Handlers
  const handleSearchPNCP = async () => {
    const token = await ensureAdminToken();
    if (!token) return;
    setRadarLoading(true);
    try {
      const qs = new URLSearchParams({
        maxValue: String(radarMaxVal),
        uf: radarUf,
        modalidade: radarModalidade,
        portal: radarPortalFilter,
        niche: radarNiche,
        keyword: radarKeyword,
      });
      let res = await fetch(`/api/pncp/opportunities?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        const refreshed = await ensureAdminToken(true);
        if (refreshed) {
          res = await fetch(`/api/pncp/opportunities?${qs.toString()}`, {
            headers: { Authorization: `Bearer ${refreshed}` },
          });
        }
      }
      if (res.ok) {
        const data = (await res.json()) as {
          source: string;
          opportunities: RadarOpportunity[];
        };
        if (data.source === "live" && Array.isArray(data.opportunities) && data.opportunities.length > 0) {
          setRadarOpportunities(data.opportunities);
          setRadarStatusBanner({
            mode: "live",
            text: `Conectado ao vivo ao PNCP (via Servidor) • ${data.opportunities.length} oportunidades encontradas`,
          });
          showToast(`${data.opportunities.length} oportunidades reais carregadas do PNCP!`);
          setRadarLoading(false);
          return;
        }
      }
      throw new Error("Sem resultados ou contingência ativa");
    } catch {
      const filtered = INITIAL_RADAR_OPPORTUNITIES.filter((op) => {
        const matchVal = op.valorEstimado <= Number(radarMaxVal);
        const matchUf = radarUf === "TODOS" || op.uf === radarUf;
        const matchPortal = radarPortalFilter === "TODOS" || op.portal === radarPortalFilter;
        const matchNiche = radarNiche === "TODOS" || op.categoria === radarNiche;
        const matchKw =
          !radarKeyword.trim() || op.objeto.toLowerCase().includes(radarKeyword.toLowerCase());
        return matchVal && matchUf && matchPortal && matchNiche && matchKw;
      });
      setRadarOpportunities(filtered);
      setRadarStatusBanner({
        mode: "fallback",
        text: `Modo Curado / Contingência Ativo — Exibindo oportunidades filtradas até ${formatCurrency(
          radarMaxVal
        )}`,
      });
      showToast(`Varredura concluída: ${filtered.length} oportunidades compatíveis.`);
    } finally {
      setRadarLoading(false);
    }
  };

  const handleImportRadarToTender = (op: RadarOpportunity) => {
    const newId = `lic-${Date.now()}`;
    const newTender: Tender = {
      id: newId,
      orgao: op.orgao,
      numeroPregao: `${op.modalidade} (${op.numeroControlePNCP?.slice(-9) || "PNCP"})`,
      portal: op.portal || "Compras.gov.br",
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
          "Dispensa de baixo valor (Art. 75, II Lei 14.133/2021) - Regularidade fiscal Federal, FGTS e CNDT.",
        amostras: "Informar marca e modelo exatos na proposta.",
        entregaGarantia: `Entrega em ${op.municipio || "Local do Órgão"}/${
          op.uf || "BR"
        }. Garantia legal mínima de 90 dias.`,
        alertasCriticos: `Conferir regras específicas do portal ${
          op.portal || "Compras.gov.br"
        } e frete CIF.`,
      },
      itens:
        op.itensSugeridos && op.itensSugeridos.length > 0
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
            ],
    };

    setTenders((prev) => [newTender, ...prev]);
    if (workspaceCtx) {
      void createTenderInFirestore(workspaceCtx, newTender).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar licitação.", "error")
      );
    }
    mirrorTenderToSupabase(newTender);
    setSelectedTenderId(newId);
    setAnalysisSubTab("cotacao");
    setActiveTab("analisador");
    logAudit(
      newTender.numeroPregao,
      `Importou oportunidade de ${newTender.orgao} (${newTender.portal}) para cotação.`
    );
    showToast("Oportunidade importada e salva na nuvem!");
  };

  const updateTenderItem = (
    tenderId: string,
    itemId: string,
    field: keyof TenderItem,
    value: number | string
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

  const handleAnalyzeEditalWithAI = async () => {
    const token = await ensureAdminToken();
    if (!token) {
      showToast("Sessão com o servidor indisponível.", "error");
      return;
    }
    if (!newEditalText.trim() && !newEditalPdf.base64) {
      showToast("Cole o texto do edital, anexe um PDF ou carregue o exemplo primeiro.", "error");
      return;
    }
    setAnalyzingEdital(true);
    try {
      let response = await fetch("/api/analyze-bid", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          editalText: newEditalText,
          portal: newEditalPortal,
          pdfBase64: newEditalPdf.base64 || undefined,
          defaultImposto: globalParams.defaultImposto,
          defaultMargem: globalParams.defaultMargem,
        }),
      });
      if (response.status === 401) {
        const refreshed = await ensureAdminToken(true);
        if (refreshed) {
          response = await fetch("/api/analyze-bid", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${refreshed}`,
            },
            body: JSON.stringify({
              editalText: newEditalText,
              portal: newEditalPortal,
              pdfBase64: newEditalPdf.base64 || undefined,
              defaultImposto: globalParams.defaultImposto,
              defaultMargem: globalParams.defaultMargem,
            }),
          });
        }
      }
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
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

  const handleRunAdAuditor = async () => {
    const token = await ensureAdminToken();
    if (!token || !auditorModal.adText.trim() || !auditorModal.item) return;
    setAuditorModal((prev) => ({ ...prev, loading: true, result: null }));
    try {
      let res = await fetch("/api/audit-ad", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          itemDescription: auditorModal.item.descricao,
          adText: auditorModal.adText,
        }),
      });
      if (res.status === 401) {
        const refreshed = await ensureAdminToken(true);
        if (refreshed) {
          res = await fetch("/api/audit-ad", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${refreshed}`,
            },
            body: JSON.stringify({
              itemDescription: auditorModal.item.descricao,
              adText: auditorModal.adText,
            }),
          });
        }
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || "Falha ao auditar anúncio");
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

  const generateLegalDocumentText = (type: LegalDocType, motivo: string): string => {
    if (!selectedTender) return "";
    const hoje = new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

    if (type === "esclarecimento" || type === "impugnacao") {
      const titulo =
        type === "impugnacao"
          ? "IMPUGNAÇÃO AO EDITAL / AVISO DE CONTRATAÇÃO DIRETA"
          : "PEDIDO DE ESCLARECIMENTO";
      return (
        `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / PREGOEIRO(A) DO(A) ${selectedTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${selectedTender.numeroPregao}\n` +
        `Objeto: ${selectedTender.objeto}\n\n` +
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
        `${company.representante} — ${company.cargoRepresentante}\n` +
        `${company.razaoSocial} | CNPJ: ${company.cnpj}`
      );
    }

    if (type === "recurso") {
      return (
        `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / AUTORIDADE COMPETENTE DO(A) ${selectedTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${selectedTender.numeroPregao}\n\n` +
        `RAZÕES DE RECURSO ADMINISTRATIVO (Art. 165, I da Lei nº 14.133/2021)\n\n` +
        `Recorrente: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n\n` +
        `1. DA TEMPESTIVIDADE E SÍNTESE DOS FATOS\n` +
        `Manifestada tempestivamente a intenção de recorrer durante a sessão pública, apresenta-se as razões recursais em face da decisão que: ${motivo}.\n\n` +
        `2. DO DIREITO E DA VINCULAÇÃO AO EDITAL\n` +
        `Nos termos dos arts. 5º e 59 da Lei nº 14.133/2021, o julgamento deve observar estritamente os critérios objetivos do edital, devendo ser desclassificada a proposta que desconforme com as especificações técnicas exigidas ou que não comprove exequibilidade.\n\n` +
        `3. DO PEDIDO\n` +
        `Requer o provimento do presente recurso para reformar a decisão recorrida, prosseguindo-se com a convocação da proposta subsequente habilitada.\n\n` +
        `${hoje}.\n` +
        `${company.representante} — ${company.razaoSocial}`
      );
    }

    return (
      `DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021 E LC Nº 123/2006)\n\n` +
      `À(O): ${selectedTender.orgao}\n` +
      `Processo: ${selectedTender.numeroPregao}\n\n` +
      `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj}, sediada em ${company.endereco}, por intermédio de seu representante legal ${company.representante}, CPF nº ${company.cpfRepresentante}, DECLARA, sob as penas da lei:\n\n` +
      `1. HABILITAÇÃO: Que atende plenamente aos requisitos de habilitação exigidos no instrumento convocatório, respondendo pela veracidade das informações prestadas (art. 63, I da Lei nº 14.133/2021);\n` +
      `2. INEXISTÊNCIA DE IMPEDIMENTO: Que não está impedida de licitar ou contratar com a Administração Pública e não possui fatos supervenientes impeditivos;\n` +
      `3. TRABALHO DE MENOR: Que não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 anos, salvo na condição de aprendiz a partir de 14 anos (art. 7º, XXXIII da CF/88);\n` +
      `4. RESERVA DE CARGOS: Que cumpre as exigências de reserva de cargos para pessoa com deficiência e para reabilitado da Previdência Social previstas em lei (art. 63, IV da Lei nº 14.133/2021);\n` +
      `5. PROPOSTA INDEPENDENTE E CUSTOS: Que sua proposta econômica compreende a integralidade dos custos para atendimento dos direitos trabalhistas e entrega total do objeto (art. 63, § 1º da Lei nº 14.133/2021);\n` +
      `6. ENQUADRAMENTO ME/EPP: Que se enquadra como ${company.enquadramento}, fazendo jus ao tratamento diferenciado da Lei Complementar nº 123/2006 e observando o limite de receita bruta do art. 4º, § 2º da Lei nº 14.133/2021.\n\n` +
      `${hoje}.\n\n` +
      `_____________________________________________________\n` +
      `${company.representante} — ${company.cargoRepresentante}\n` +
      `${company.razaoSocial} | CNPJ: ${company.cnpj}`
    );
  };

  const handleQuickUndercut = (
    tender: Tender,
    item: TenderItem,
    mode: "0.10" | "0.50" | "1.00" | "1%"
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
    if (mode === "0.10") nextBid = Math.max(0.01, rival - 0.1);
    if (mode === "0.50") nextBid = Math.max(0.01, rival - 0.5);
    if (mode === "1.00") nextBid = Math.max(0.01, rival - 1.0);
    if (mode === "1%") nextBid = Math.max(0.01, rival * 0.99);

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
      `Aprovou ${idsToApprove.length} cotação(ões) em lote para disputa.`
    );
    showToast(`${idsToApprove.length} cotação(ões) aprovada(s) para disputa!`);
  };

  const handleExportAuditCSV = () => {
    const header = "Data_Hora;Usuario;Perfil;Processo;Acao\n";
    const rows = auditLogs
      .map((l) => `${formatDate(l.timestamp)};${l.user};${l.role};${l.process};${l.action}`)
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Relatorio_Auditoria_LicitPro_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Relatório de auditoria exportado em CSV!");
  };

  const handleLookupReceitaCnpj = async (cnpj: string): Promise<ReceitaCnpjData | null> => {
    const token = await ensureAdminToken();
    if (!token) return null;
    const clean = cnpj.replace(/\D/g, "");
    if (clean.length !== 14) {
      showToast("Informe um CNPJ com 14 dígitos para consultar a Receita Federal.", "error");
      return null;
    }
    try {
      const res = await fetch(`/api/receita/cnpj/${clean}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as ReceitaCnpjData & { error?: string };
      if (!res.ok) {
        showToast(data.error || "Não foi possível consultar o CNPJ na Receita Federal.", "error");
        return null;
      }
      showToast(`Receita Federal: ${data.razaoSocial} (${data.situacaoCadastral})`);
      return data;
    } catch {
      showToast("Falha de conexão com o serviço da Receita Federal.", "error");
      return null;
    }
  };

  const handleAttachAndReadComplianceDoc = async (docId: string | null, file: File): Promise<void> => {
    const token = await ensureAdminToken();
    if (!token) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast("Arquivo muito grande. Selecione um documento de até 10 MB.", "error");
      return;
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Falha ao ler arquivo."));
      reader.readAsDataURL(file);
    });

    const targetDoc = docId ? complianceDocs.find((d) => d.id === docId) : undefined;
    const mimeType = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png");

    try {
      const res = await fetch("/api/read-compliance-doc", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileBase64: dataUrl,
          mimeType,
          fileName: file.name,
          docName: targetDoc?.nome,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        nome?: string;
        orgaoEmissor?: string;
        emissao?: string;
        validade?: string;
        codigoAutenticacao?: string;
        observacao?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Não foi possível ler a validade do documento.");
      }

      if (docId && targetDoc) {
        const updatedDoc: ComplianceDoc = {
          ...targetDoc,
          emissao: data.emissao || targetDoc.emissao,
          validade: data.validade || targetDoc.validade,
          orgaoEmissor: data.orgaoEmissor || targetDoc.orgaoEmissor,
          arquivoNome: file.name,
          arquivoDataUrl: dataUrl,
          codigoAutenticacao: data.codigoAutenticacao || targetDoc.codigoAutenticacao,
          observacaoLeitura: data.observacao || "Lido automaticamente via IA.",
        };
        setComplianceDocs((prev) => prev.map((d) => (d.id === docId ? updatedDoc : d)));
        if (workspaceCtx) {
          await upsertComplianceDocInFirestore(workspaceCtx, updatedDoc, false);
        }
        logAudit("Documentos", `Anexou ${file.name} em "${targetDoc.nome}". Validade detectada: ${data.validade}.`);
      } else {
        const newDoc: ComplianceDoc = {
          id: `doc-${Date.now()}`,
          nome: data.nome || file.name,
          orgaoEmissor: data.orgaoEmissor || "Órgão Emissor",
          emissao: data.emissao || new Date().toISOString().slice(0, 10),
          validade: data.validade || new Date().toISOString().slice(0, 10),
          arquivoNome: file.name,
          arquivoDataUrl: dataUrl,
          codigoAutenticacao: data.codigoAutenticacao || "",
          observacaoLeitura: data.observacao || "Lido automaticamente via IA.",
        };
        setComplianceDocs((prev) => [newDoc, ...prev]);
        if (workspaceCtx) {
          await upsertComplianceDocInFirestore(workspaceCtx, newDoc, true);
        }
        logAudit("Documentos", `Adicionou documento "${newDoc.nome}" com validade ${newDoc.validade}.`);
      }

      showToast(`Documento lido e salvo! Validade: ${data.validade}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erro ao ler documento.", "error");
    }
  };

  const handleInspectCertificate = async (
    pfxBase64: string,
    password: string,
    fileName: string
  ): Promise<boolean> => {
    const token = await ensureAdminToken();
    if (!token) return false;
    try {
      const res = await fetch("/api/certificate/inspect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pfxBase64, password, fileName }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        certificate?: DigitalCertificateInfo;
        error?: string;
      };
      if (!res.ok || !data.certificate) {
        showToast(data.error || "Erro ao validar certificado A1.", "error");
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
    } catch {
      showToast("Erro de comunicação ao validar certificado.", "error");
      return false;
    }
  };

  const handleRemoveCertificate = async (): Promise<void> => {
    const token = await ensureAdminToken();
    if (token) {
      await fetch("/api/certificate", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setCertificate(null);
    if (workspaceCtx) {
      await saveWorkspaceCertificateMeta(workspaceCtx, null).catch(() => {});
    }
    showToast("Certificado Digital removido.", "info");
  };

  const handleCreateServerUser = async (payload: {
    nome: string;
    email: string;
    whatsapp: string;
    cargo: string;
    role: ActiveRole;
  }): Promise<boolean> => {
    const emailClean = payload.email.trim().toLowerCase();
    if (users.some((u) => u.email.toLowerCase() === emailClean)) {
      showToast("Já existe um membro cadastrado com este e-mail.", "error");
      return false;
    }
    const created: RbacUser = {
      id: `u-${Date.now()}`,
      nome: payload.nome.trim(),
      email: emailClean,
      whatsapp: payload.whatsapp.trim(),
      cargo: payload.cargo.trim() || "Administrador",
      role: "admin",
      isDefaultApprover: true,
    };

    try {
      setUsers((prev) => [...prev, created]);
      if (workspaceCtx) {
        await createTeamMemberInFirestore(workspaceCtx, created);
      }
      logAudit("Equipe", `Adicionou membro ${created.nome} (admin).`);
      showToast(`Membro ${created.nome} salvo!`);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erro ao cadastrar membro.", "error");
      return false;
    }
  };

  const handleDeleteServerUser = async (userId: string): Promise<void> => {
    try {
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (workspaceCtx) {
        await deleteTeamMemberInFirestore(workspaceCtx, userId);
      }
      logAudit("Equipe", `Removeu membro ${userId}.`);
      showToast("Membro removido com sucesso.", "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erro ao remover membro.", "error");
    }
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
      `Removeu lançamento fiscal ${target?.numeroNfVenda || target?.numeroNfCompra || recordId}.`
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
        `${updated.ativo ? "Ativou acesso de" : "Marcou como Vago / Inativo:"} ${updated.nome} (${updated.email}).`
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

  const handleUpdateOwnPassword = async (newPassword: string) => {
    await updateSupabaseUserPassword(newPassword);
    logAudit("Minha Conta", "Atualizou a própria senha de acesso no Supabase Auth.");
    showToast("Senha atualizada no Supabase com sucesso!");
  };

  if (showAuthScreen) {
    return (
      <AuthScreen
        companyLogo={company.logoUrl}
        companyName={company.nomeFantasia || company.razaoSocial}
        initialError={authBlockedError}
        onSupabaseAuthenticated={(profile) => {
          setAuthBlockedError(null);
          setAuthUser(profile);
          setActiveRole(profile.role);
          setShowAuthScreen(false);
          setSupabaseConfigRevision((v) => v + 1);
          showToast(`Sessão iniciada como ${profile.nome} (${profile.role.toUpperCase()})!`);
        }}
        onQuickEnter={() => {
          setAuthBlockedError(null);
          setShowAuthScreen(false);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex font-sans">
      {/* TOAST */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium no-print ${
            toast.type === "error"
              ? "bg-rose-950 text-white border-rose-700"
              : toast.type === "info"
                ? "bg-[#041128] text-white border-[#122B59]"
                : "bg-emerald-950 text-white border-emerald-700"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-[#00D4AA] shrink-0" />
          <span>{toast.message}</span>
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
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto p-4 sm:p-6 lg:p-8 overflow-x-hidden">
          {activeTab === "dashboard" && (
            <DashboardView
              activeRole={activeRole}
              tenders={tenders}
              financialRecords={financialRecords}
              issuedNfes={issuedNfes}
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
            />
          )}

          {activeTab === "radar" && (
            <RadarView
              opportunities={radarOpportunities}
              portalFees={portalFees}
              radarMaxVal={radarMaxVal}
              onChangeMaxVal={setRadarMaxVal}
              radarUf={radarUf}
              onChangeUf={setRadarUf}
              radarPortalFilter={radarPortalFilter}
              onChangePortalFilter={setRadarPortalFilter}
              radarModalidade={radarModalidade}
              onChangeModalidade={setRadarModalidade}
              radarNiche={radarNiche}
              onChangeNiche={setRadarNiche}
              radarKeyword={radarKeyword}
              onChangeKeyword={setRadarKeyword}
              radarLoading={radarLoading}
              radarStatusBanner={radarStatusBanner}
              onSearchPNCP={handleSearchPNCP}
              onOpenExternalImport={() => {
                setNewEditalPortal("ComprasNet BA");
                setExternalImportOpen(true);
              }}
              onImportOpportunity={handleImportRadarToTender}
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
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "sala-lances" && (
            <BiddingRoomView
              approvedTenders={approvedTendersForBidding}
              activeTender={activeBiddingTender}
              onSelectTender={setBiddingTenderId}
              activeRole={activeRole}
              portalFees={portalFees}
              globalParams={globalParams}
              supabaseConnected={Boolean(supabaseUser)}
              onUpdateItem={updateTenderItem}
              onQuickUndercut={handleQuickUndercut}
              onRegisterBidLog={handleRegisterBidLog}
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
            />
          )}

          {activeTab === "documentos" && (
            <ComplianceDocsView
              docs={complianceDocs}
              onUpdateValidity={(docId, validade) => {
                setComplianceDocs((prev) =>
                  prev.map((d) => (d.id === docId ? { ...d, validade } : d))
                );
                if (workspaceCtx) {
                  void updateComplianceValidityInFirestore(workspaceCtx, docId, validade).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao atualizar validade.", "error")
                  );
                }
              }}
              onAttachAndReadDoc={handleAttachAndReadComplianceDoc}
              onDeleteDoc={(docId) => {
                setComplianceDocs((prev) => prev.filter((d) => d.id !== docId));
                if (workspaceCtx) {
                  void deleteComplianceDocInFirestore(workspaceCtx, docId).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao excluir documento.", "error")
                  );
                }
                showToast("Documento removido.", "info");
              }}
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
            />
          )}

          {activeTab === "compras-nfs" && (
            <PurchasesView
              tenders={tenders}
              financialRecords={financialRecords}
              defaultImposto={globalParams.defaultImposto}
              supabaseConnected={Boolean(supabaseUser)}
              onLookupCnpj={handleLookupReceitaCnpj}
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
              certificate={certificate}
              issuedNfes={issuedNfes}
              onInspectCertificate={handleInspectCertificate}
              onRemoveCertificate={handleRemoveCertificate}
              onLookupCnpj={handleLookupReceitaCnpj}
              onIssueNfe={(nfe) => {
                setIssuedNfes((prev) => [nfe, ...prev]);
                if (workspaceCtx) {
                  void createIssuedNfeInFirestore(workspaceCtx, nfe).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar NF-e.", "error")
                  );
                }

                const linkedTender = tenders.find((t) => t.id === nfe.licitacaoId);
                const finRecId = `fin-nfe-${Date.now()}`;
                const xmlFileName = `NFe_${nfe.numero}_Serie${nfe.serie}.xml`;
                const finRec: FinancialRecord = {
                  id: finRecId,
                  licitacaoId: nfe.licitacaoId,
                  numeroPregao: nfe.numeroPregao || `NF-e ${nfe.numero}`,
                  orgao: nfe.destinatarioNome,
                  fornecedor: company.nomeFantasia,
                  itensCobertos: nfe.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
                  garantiaMeses: 12,
                  numeroNfCompra: "-",
                  nfCompraNome: "Emissão Própria",
                  numeroNfVenda: nfe.numero,
                  nfVendaNome: xmlFileName,
                  numeroEmpenho: nfe.numeroEmpenho,
                  valorVenda: nfe.valorTotal,
                  valorCompra: 0,
                  freteTotal: nfe.valorFrete,
                  custoParticipacao: 0,
                  impostosValor: nfe.valorImpostosEstimados,
                  statusRecebimento: "NF Emitida",
                  dataRegistro: nfe.dataEmissao.slice(0, 10),
                  dataEntregaAtesto: nfe.dataEmissao.slice(0, 10),
                  prazoPagamentoDias: 30,
                  categoria: linkedTender?.categoria,
                };
                setFinancialRecords((prev) => [finRec, ...prev]);
                if (workspaceCtx) {
                  void createFinancialRecordInFirestore(workspaceCtx, finRec).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao lançar no faturamento.", "error")
                  );
                }
                if (supabaseUserIdRef.current) {
                  const xmlBlob = new Blob([nfe.xmlContent], { type: "application/xml" });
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
                  nfe.numeroPregao || `NF-e ${nfe.numero}`,
                  `Emitiu NF-e #${nfe.numero} (${nfe.destinatarioNome}) no valor de ${formatCurrency(
                    nfe.valorTotal
                  )}.`
                );
                showToast(`NF-e #${nfe.numero} emitida e registrada!`);
              }}
              onCancelNfe={(nfeId) => {
                setIssuedNfes((prev) =>
                  prev.map((n) => (n.id === nfeId ? { ...n, status: "Cancelada" } : n))
                );
                if (workspaceCtx) {
                  void updateIssuedNfeInFirestore(workspaceCtx, nfeId, { status: "Cancelada" }).catch(
                    (e) => showToast(e instanceof Error ? e.message : "Erro ao cancelar NF-e.", "error")
                  );
                }
                logAudit("NF-e", `Cancelou NF-e ${nfeId}.`);
                showToast("NF-e marcada como Cancelada.", "info");
              }}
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
              company={company}
              tenders={tenders}
              pendingApprovals={pendingApprovals}
              portalFees={portalFees}
              globalParams={globalParams}
              financialRecords={financialRecords}
              financeiroLancamentos={financeiroLancamentos}
              supabaseConnected={Boolean(supabaseUser)}
              issuedNfes={issuedNfes}
              certificate={certificate}
              monthlyBillingGoal={monthlyBillingGoal}
              monthlyProfitGoal={monthlyProfitGoal}
              onUpdateBillingGoal={handleUpdateBillingGoal}
              onUpdateProfitGoal={handleUpdateProfitGoal}
              onUpdateReceivable={handleUpdateReceivable}
              onSaveFinanceiroLancamento={handleSaveFinanceiroLancamento}
              onDeleteFinanceiroLancamento={handleDeleteFinanceiroLancamento}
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
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "perfil-usuarios" && (
            <CompanyView
              company={company}
              users={users}
              currentAuthUser={authUser}
              activeRole={activeRole}
              supabaseConnected={Boolean(supabaseUser)}
              supabaseUserEmail={supabaseUser?.email}
              supabaseProfiles={supabaseProfiles}
              loadingSupabaseProfiles={loadingSupabaseProfiles}
              onRefreshSupabaseProfiles={refreshSupabaseProfiles}
              onToggleSupabaseUserAtivo={handleToggleSupabaseUserAtivo}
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
                if (workspaceCtx) {
                  if (companySaveTimerRef.current) clearTimeout(companySaveTimerRef.current);
                  companySaveTimerRef.current = setTimeout(() => {
                    void saveWorkspaceCompany(workspaceCtx, nextCompany).catch((e) =>
                      showToast(e instanceof Error ? e.message : "Erro ao salvar empresa.", "error")
                    );
                  }, 450);
                }
              }}
              onCreateUser={handleCreateServerUser}
              onDeleteUser={handleDeleteServerUser}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "auditoria" && (
            <AuditView company={company} auditLogs={auditLogs} onExportCSV={handleExportAuditCSV} />
          )}
        </main>
      </div>

      {/* MODAIS */}
      <NewEditalModal
        open={showNewTenderModal || externalImportOpen}
        isExternalMode={externalImportOpen}
        portal={newEditalPortal}
        editalText={newEditalText}
        analyzing={analyzingEdital}
        onChangePortal={setNewEditalPortal}
        onChangeText={setNewEditalText}
        onSelectPdf={(base64, name) => setNewEditalPdf({ base64, name })}
        pdfName={newEditalPdf.name}
        onClose={() => {
          setShowNewTenderModal(false);
          setExternalImportOpen(false);
        }}
        onSubmit={handleAnalyzeEditalWithAI}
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
    </div>
  );
}
