import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { CheckCircle2 } from "lucide-react";
import { auth, googleProvider } from "./firebase";
import {
  appendAuditLogInFirestore,
  createFinancialRecordInFirestore,
  createIssuedNfeInFirestore,
  createSupplierInFirestore,
  createTeamMemberInFirestore,
  createTenderInFirestore,
  deleteComplianceDocInFirestore,
  deleteSupplierInFirestore,
  deleteTeamMemberInFirestore,
  ensureWorkspaceInitialized,
  saveWorkspaceBillingGoal,
  saveWorkspaceCertificateMeta,
  saveWorkspaceCompany,
  subscribeWorkspace,
  updateComplianceValidityInFirestore,
  updateFinancialStatusInFirestore,
  updateIssuedNfeInFirestore,
  updatePortalFeeInFirestore,
  updateSupplierInFirestore,
  updateTenderInFirestore,
  upsertComplianceDocInFirestore,
  type WorkspaceContext,
} from "./services/firestoreWorkspace";
import { AtasView } from "./components/AtasView";
import { AuditView } from "./components/AuditView";
import { BiddingRoomView } from "./components/BiddingRoomView";
import { CompanyView } from "./components/CompanyView";
import { ComplianceDocsView } from "./components/ComplianceDocsView";
import { DashboardView } from "./components/DashboardView";
import { FinanceView } from "./components/FinanceView";
import {
  AdAuditorModal,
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
import { SuppliersView } from "./components/SuppliersView";
import { WorkspaceView } from "./components/WorkspaceView";
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_COMPANY,
  INITIAL_COMPLIANCE_DOCS,
  INITIAL_FINANCIAL_RECORDS,
  INITIAL_HOMOLOGATED_ATAS,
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
  AuditLog,
  CompanyProfile,
  ComplianceDoc,
  DigitalCertificateInfo,
  FinancialRecord,
  GlobalParams,
  HomologatedAta,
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
  // Optional Cloud Sync (Firebase Auth & Firestore Workspace Lifecycle)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [workspaceCtx, setWorkspaceCtx] = useState<WorkspaceContext | null>(null);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);

  // Automatic Admin Session (temporary passwordless startup)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<RbacUser>(INITIAL_USERS[0]);
  const activeRole: ActiveRole = "admin";
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const showToast = useCallback((message: string, type: ToastState["type"] = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Application states (hydrated locally at startup, live-synced with Firestore when cloud is connected)
  const [company, setCompany] = useState<CompanyProfile>(INITIAL_COMPANY);
  const [users, setUsers] = useState<RbacUser[]>(INITIAL_USERS);
  const [portalFees, setPortalFees] = useState<PortalFee[]>(INITIAL_PORTAL_FEES);
  const [complianceDocs, setComplianceDocs] = useState<ComplianceDoc[]>(INITIAL_COMPLIANCE_DOCS);
  const [suppliers, setSuppliers] = useState<Supplier[]>(INITIAL_SUPPLIERS);
  const [tenders, setTenders] = useState<Tender[]>(INITIAL_TENDERS);
  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>(
    INITIAL_FINANCIAL_RECORDS
  );
  const [issuedNfes, setIssuedNfes] = useState<IssuedNfe[]>([]);
  const [monthlyBillingGoal, setMonthlyBillingGoal] = useState<number>(50000);
  const [certificate, setCertificate] = useState<DigitalCertificateInfo | null>(null);
  const [homologatedAtas] = useState<HomologatedAta[]>(INITIAL_HOMOLOGATED_ATAS);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(INITIAL_AUDIT_LOGS);
  const [globalParams, setGlobalParams] = useState<GlobalParams>({
    defaultImposto: 6.0,
    defaultMargem: 18.0,
  });

  // Debounce timers for high-frequency text/numeric inputs
  const companySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tenderItemsTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const portalFeeTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const billingGoalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ensureAdminToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (authToken && !forceRefresh) return authToken;
    try {
      const res = await fetch("/api/auth/auto-admin", { method: "POST" });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: string; user?: RbacUser };
      if (data.token) {
        setAuthToken(data.token);
        if (data.user) setAuthUser(data.user);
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

  const initWorkspaceForUser = useCallback(
    async (user: User) => {
      try {
        const ctx = await ensureWorkspaceInitialized(user);
        setWorkspaceCtx(ctx);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro ao conectar ao banco de dados Firestore.",
          "error"
        );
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

  // Attach Firestore real-time listeners when cloud account is connected and initialized
  useEffect(() => {
    if (!firebaseUser || !workspaceCtx) return;
    const unsubscribe = subscribeWorkspace(workspaceCtx, {
      onWorkspaceMeta: (meta) => {
        setCompany(meta.company);
        setMonthlyBillingGoal(meta.monthlyBillingGoal);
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
      onError: (err) => setFatalFirestoreError(err),
    });
    return () => unsubscribe();
  }, [firebaseUser, workspaceCtx]);

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  const handleGoogleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast("Nuvem Google conectada! Sincronizando dados...");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Falha ao conectar conta Google.", "error");
    }
  };

  const handleGoogleSignOut = async () => {
    await signOut(auth).catch(() => {});
    setWorkspaceCtx(null);
    showToast("Nuvem desconectada. Operando em modo local.", "info");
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

    if (workspaceCtx) {
      const existingTimer = tenderItemsTimerRef.current.get(tenderId);
      if (existingTimer) clearTimeout(existingTimer);
      tenderItemsTimerRef.current.set(
        tenderId,
        setTimeout(() => {
          void updateTenderInFirestore(workspaceCtx, tenderId, { itens: nextItens }).catch((e) =>
            showToast(e instanceof Error ? e.message : "Erro ao atualizar item.", "error")
          );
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
    setTenders((prev) =>
      prev.map((t) => (t.id === selectedTender.id ? { ...t, itens: nextItens } : t))
    );
    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, selectedTender.id, { itens: nextItens }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao salvar margem.", "error")
      );
    }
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
      showToast("Edital analisado com IA e salvo no Firestore!");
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
    setTenders((prev) =>
      prev.map((t) => (t.id === tender.id ? { ...t, historicoLances: nextHistory } : t))
    );

    if (workspaceCtx) {
      void updateTenderInFirestore(workspaceCtx, tender.id, {
        historicoLances: nextHistory,
      }).catch((e) =>
        showToast(e instanceof Error ? e.message : "Erro ao registrar lance.", "error")
      );
    }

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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* TOAST */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium no-print ${
            toast.type === "error"
              ? "bg-rose-950 text-white border-rose-700"
              : toast.type === "info"
                ? "bg-slate-900 text-white border-slate-700"
                : "bg-emerald-950 text-white border-emerald-700"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}

      <TopHeader
        company={company}
        pendingCount={pendingApprovals.length}
        onGoToPending={() => setActiveTab("painel-financeiro")}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
        cloudConnected={Boolean(firebaseUser && workspaceCtx)}
        cloudEmail={firebaseUser?.email}
        onConnectCloud={() => void handleGoogleSignIn()}
        onDisconnectCloud={() => void handleGoogleSignOut()}
      />

      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        <Sidebar
          activeTab={activeTab}
          activeRole={activeRole}
          tendersCount={tenders.length}
          approvedForBiddingCount={approvedTendersForBidding.length}
          pendingCount={pendingApprovals.length}
          mobileMenuOpen={mobileMenuOpen}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            setMobileMenuOpen(false);
          }}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-x-hidden">
          {activeTab === "dashboard" && (
            <DashboardView
              tenders={tenders}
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
              company={company}
              batchMarginInput={batchMarginInput}
              batchTaxInput={batchTaxInput}
              onChangeBatchMargin={setBatchMarginInput}
              onChangeBatchTax={setBatchTaxInput}
              onApplyBatchMarginAndTax={handleApplyBatchMarginAndTax}
              onOpenNewTenderModal={() => setShowNewTenderModal(true)}
              onRequestApproval={(tender) => {
                setTenders((prev) =>
                  prev.map((t) =>
                    t.id === tender.id
                      ? { ...t, status: "Aguardando Aprovação Financeira" }
                      : t
                  )
                );
                if (workspaceCtx) {
                  void updateTenderInFirestore(workspaceCtx, tender.id, {
                    status: "Aguardando Aprovação Financeira",
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao atualizar status.", "error")
                  );
                }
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
              onOpenAuditorModal={(item) =>
                setAuditorModal({ open: true, item, adText: "", loading: false, result: null })
              }
              onUpdateItem={updateTenderItem}
              onUpdateEmpenho={(tenderId, patch: Partial<TenderEmpenho>) => {
                const current = tenders.find((t) => t.id === tenderId);
                if (!current) return;
                const nextEmpenho = { ...current.empenho, ...patch };
                setTenders((prev) =>
                  prev.map((t) => (t.id === tenderId ? { ...t, empenho: nextEmpenho } : t))
                );
                if (workspaceCtx) {
                  void updateTenderInFirestore(workspaceCtx, tenderId, {
                    empenho: nextEmpenho,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar empenho.", "error")
                  );
                }
              }}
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
              onUpdateItem={updateTenderItem}
              onQuickUndercut={handleQuickUndercut}
              onRegisterBidLog={handleRegisterBidLog}
              onUpdateDossieStatus={(tenderId, docId, status) => {
                const current = tenders.find((t) => t.id === tenderId);
                if (!current) return;
                const nextDossie = current.dossieDisputa.map((d) =>
                  d.id === docId ? { ...d, status } : d
                );
                setTenders((prev) =>
                  prev.map((t) =>
                    t.id === tenderId ? { ...t, dossieDisputa: nextDossie } : t
                  )
                );
                if (workspaceCtx) {
                  void updateTenderInFirestore(workspaceCtx, tenderId, {
                    dossieDisputa: nextDossie,
                  }).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar dossiê.", "error")
                  );
                }
              }}
              onNotifyToast={showToast}
            />
          )}

          {activeTab === "fornecedores" && (
            <SuppliersView
              suppliers={suppliers}
              onAddSupplier={(sup) => {
                const created: Supplier = {
                  ...sup,
                  id: `sup-${Date.now()}`,
                  produtos: [],
                  ocorrencias: [],
                };
                setSuppliers((prev) => [created, ...prev]);
                if (workspaceCtx) {
                  void createSupplierInFirestore(workspaceCtx, created).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar fornecedor.", "error")
                  );
                }
                logAudit("Fornecedores", `Cadastrou fornecedor ${sup.nomeFantasia}.`);
                showToast("Fornecedor cadastrado!");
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
              onAddProduct={(supId, nome, preco) => {
                const target = suppliers.find((s) => s.id === supId);
                if (!target) return;
                const nextProdutos = [
                  ...target.produtos,
                  {
                    id: `p-${Date.now()}`,
                    nome,
                    preco,
                    dataCotacao: new Date().toISOString().slice(0, 10),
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
                showToast("Preço salvo no catálogo do fornecedor!");
              }}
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

          {activeTab === "atas" && <AtasView atas={homologatedAtas} />}

          {activeTab === "compras-nfs" && (
            <PurchasesView
              tenders={tenders}
              financialRecords={financialRecords}
              defaultImposto={globalParams.defaultImposto}
              onLookupCnpj={handleLookupReceitaCnpj}
              onAddFinancialRecord={(record, supplierInfo?: SupplierAutoRegisterInfo) => {
                setFinancialRecords((prev) => [record, ...prev]);
                if (workspaceCtx) {
                  void createFinancialRecordInFirestore(workspaceCtx, record).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao salvar registro financeiro.", "error")
                  );
                }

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
                    record.itensCobertos && record.valorCompra > 0
                      ? {
                          id: `p-${Date.now()}`,
                          nome: `${record.itensCobertos.slice(0, 70)} (NF #${record.numeroNfCompra})`,
                          preco: record.valorCompra,
                          dataCotacao: record.dataRegistro,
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
                  record.numeroPregao,
                  `Registrou NF Compra #${record.numeroNfCompra} (${record.fornecedor}) e NF Venda #${record.numeroNfVenda}.`
                );
                showToast(
                  autoCreated
                    ? `NF salva e fornecedor "${record.fornecedor}" cadastrado automaticamente!`
                    : "Notas Fiscais de Entrada/Saída e custos salvos!"
                );
              }}
              onUpdateRecordStatus={(recordId, status) => {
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
              }}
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

                const finRec: FinancialRecord = {
                  id: `fin-nfe-${Date.now()}`,
                  licitacaoId: nfe.licitacaoId,
                  numeroPregao: nfe.numeroPregao || `NF-e ${nfe.numero}`,
                  orgao: nfe.destinatarioNome,
                  fornecedor: company.nomeFantasia,
                  itensCobertos: nfe.itens.map((i) => `${i.qtd}x ${i.descricao}`).join(", "),
                  garantiaMeses: 12,
                  numeroNfCompra: "-",
                  nfCompraNome: "Emissão Própria",
                  numeroNfVenda: nfe.numero,
                  nfVendaNome: `NFe_${nfe.numero}_Serie${nfe.serie}.xml`,
                  numeroEmpenho: nfe.numeroEmpenho,
                  valorVenda: nfe.valorTotal,
                  valorCompra: 0,
                  freteTotal: nfe.valorFrete,
                  custoParticipacao: 0,
                  impostosValor: nfe.valorImpostosEstimados,
                  statusRecebimento: "NF Emitida",
                  dataRegistro: nfe.dataEmissao.slice(0, 10),
                };
                setFinancialRecords((prev) => [finRec, ...prev]);
                if (workspaceCtx) {
                  void createFinancialRecordInFirestore(workspaceCtx, finRec).catch((e) =>
                    showToast(e instanceof Error ? e.message : "Erro ao lançar no faturamento.", "error")
                  );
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
              pendingApprovals={pendingApprovals}
              portalFees={portalFees}
              globalParams={globalParams}
              financialRecords={financialRecords}
              issuedNfes={issuedNfes}
              certificate={certificate}
              monthlyBillingGoal={monthlyBillingGoal}
              onUpdateBillingGoal={(nextGoal) => {
                setMonthlyBillingGoal(nextGoal);
                if (workspaceCtx) {
                  if (billingGoalTimerRef.current) clearTimeout(billingGoalTimerRef.current);
                  billingGoalTimerRef.current = setTimeout(() => {
                    void saveWorkspaceBillingGoal(workspaceCtx, nextGoal).catch((e) =>
                      showToast(e instanceof Error ? e.message : "Erro ao salvar meta.", "error")
                    );
                  }, 400);
                }
              }}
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
            />
          )}

          {activeTab === "perfil-usuarios" && (
            <CompanyView
              company={company}
              users={users}
              currentAuthUser={authUser}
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
            />
          )}

          {activeTab === "auditoria" && (
            <AuditView auditLogs={auditLogs} onExportCSV={handleExportAuditCSV} />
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
          logAudit("Aprovação Financeira", `Devolveu cotação solicitando ajuste: ${reason}`);
          setRejectModal({ open: false, tenderId: null });
          showToast("Cotação devolvida para ajuste.", "info");
        }}
      />

      <LegalDocModal
        open={legalModal.open}
        tender={selectedTender}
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
    </div>
  );
}
