import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, BellRing, Eye, EyeOff, KeyRound, Loader2, ShieldAlert, X } from "lucide-react";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import {
  AtasView,
  ComplianceDocsView,
  CorporateDocsView,
  InventoryView,
  LogisticsDeliveriesView,
  ProductCatalogView,
  SuppliersView,
  WarrantiesAfterSalesView,
} from "./features/operations";
import {
  AgendaView,
  AuthScreen,
  AuditView,
  CnpjAnalysisView,
  CompanyView,
  ComplianceLgpdView,
  ConsolidatedGroupView,
  DailyDigestModal,
  DashboardView,
  GlobalCommandPalette,
  MobileBottomNav,
  RobotAutomationView,
  Sidebar,
  SystemCheckView,
  TaskNotificationCenterView,
  TeamPerformanceView,
  TopHeader,
  UpdatesView,
  type GlobalSearchItem,
} from "./features/governance";
import {
  CompetitiveIntelligenceView,
  loadSavedCompetitors,
  NexlicIntelligenceView,
  PriceBankLookupModal,
  StrategicGoalsView,
} from "./features/intelligence";
import {
  ExecutiveBiView,
  FinanceView,
  NfeBillingView,
  PurchasesView,
} from "./features/finance";
import { PncpDetailModal, RadarView } from "./features/radar";
import {
  AdAuditorModal,
  BiddingRoomView,
  FullDossierModal,
  IntegratedPipelineView,
  LegalDocModal,
  LegalProceduresView,
  NewEditalModal,
  OfferAnalyzerView,
  ProposalPdfModal,
  ProposalsMarginView,
  PublicOrgCrmView,
  RejectApprovalModal,
  RiskAnalysisView,
  WhatsappApprovalModal,
  WorkspaceView,
} from "./features/tenders";
import { useEnterpriseSuite } from "./hooks/useEnterpriseSuite";
import { useFinance } from "./hooks/useFinance";
import { useInventory } from "./hooks/useInventory";
import { useTenders } from "./hooks/useTenders";
import { useWorkspaceData } from "./hooks/useWorkspaceData";
import { INITIAL_COMPANY } from "./data/seed";
import {
  formatDailyDigestExternalText,
  getTodayIsoLocal,
  setDailyDigestLastShown,
} from "./lib/dailyDigest";
import { HUMAN_AUTHORIZATION_REQUIRED_ACTIONS } from "./lib/automationEngine";
import { upsertRobotMonitorInSupabase } from "./lib/erpCoreSync";
import { buildMonitorListFromWorkspace } from "./lib/robotMonitor";
import { uploadDocumentToSupabaseStorage } from "./services/supabaseSync";
import type {
  AutomationStageKey,
  CompanyProfile,
  GlobalParams,
  PlaybookTriggerKey,
  RadarOpportunity,
  TabId,
  Tender,
} from "./types";
import { useToast } from "./contexts/ToastContext";

function AppContent() {
  const { showToast } = useToast();
  const {
    supabaseUser,
    supabaseRealtimeConnected,
    supabaseProfiles,
    loadingSupabaseProfiles,
    refreshSupabaseProfiles,
    empresas,
    activeEmpresaId,
    switchEmpresa,
    createEmpresa,
    authUser,
    activeRole,
    currentActorName,
    showAuthScreen,
    setShowAuthScreen,
    authBlockedError,
    serverMissingSecrets,
    supabaseIssueBanner,
    dismissSupabaseIssueBanner,
    testSupabaseHealthAndClientConnection,
    clearLocalSupabaseAndUseServer,
    changePasswordModalOpen,
    setChangePasswordModalOpen,
    inactivityModalOpen,
    inactivitySecondsLeft,
    resetInactivityClock,
    setBusyFlag,
    getApiAuthHeaders,
    getPncpAuthHeaders,
    apiFetch,
    emitAuthAudit,
    handleSupabaseSignOut,
    handleSupabaseAuthenticated,
    handleToggleSupabaseUserAtivo,
    handleUpdateSupabaseUserProfile,
    handleUpdateOwnPassword,
  } = useAuth();

  // Refs de ponte para coordenação entre hooks de domínio sem dependências circulares
  const companyRef = useRef<CompanyProfile>(INITIAL_COMPANY);
  const globalParamsRef = useRef<GlobalParams>({
    defaultImposto: 6.0,
    defaultMargem: 18.0,
    nfeCancelamentoPrazoHoras: 24,
  });
  const tendersRef = useRef<Tender[]>([]);
  const triggerAutomationStageSafeRef = useRef<
    | ((
        stage: AutomationStageKey,
        tenderObj?: Tender,
        radarOp?: RadarOpportunity,
        forceActionAttempt?: (typeof HUMAN_AUTHORIZATION_REQUIRED_ACTIONS)[number]
      ) => void)
    | null
  >(null);
  const triggerPlaybookSafeRef = useRef<
    | ((
        trigger: PlaybookTriggerKey,
        ctx: {
          entityId: string;
          entityLabel: string;
          tenderId?: string;
          numeroPregao?: string;
        }
      ) => void)
    | null
  >(null);
  const syncRobotMonitorsRef = useRef<((nextTenders: Tender[]) => void) | null>(null);
  const migrateLegacyTenderDataRef = useRef<((updatedTender: Tender) => void) | null>(null);
  const onCloseRadarOpportunityRef = useRef<(() => void) | null>(null);
  const navigateTabRef = useRef<((tab: TabId) => void) | null>(null);
  const onTenderResultRecordedRef = useRef<((tender: Tender) => void) | null>(null);

  const inv = useInventory({ tendersRef });

  const fin = useFinance({
    tendersRef,
    companyRef,
    globalParamsRef,
    inventory: inv.inventory,
    setInventory: inv.setInventory,
    suppliers: inv.suppliers,
    setSuppliers: inv.setSuppliers,
    mirrorInventoryToSupabase: inv.mirrorInventoryToSupabase,
  });

  const tnd = useTenders({
    companyRef,
    globalParamsRef,
    suppliers: inv.suppliers,
    setSuppliers: inv.setSuppliers,
    triggerAutomationStageSafeRef,
    triggerPlaybookSafeRef,
    syncRobotMonitorsRef,
    migrateLegacyTenderDataRef,
    onCloseRadarOpportunity: () => onCloseRadarOpportunityRef.current?.(),
    onNavigateTab: (tab) => navigateTabRef.current?.(tab),
    onTenderResultRecorded: (tender) => onTenderResultRecordedRef.current?.(tender),
  });

  tendersRef.current = tnd.tenders;

  const ws = useWorkspaceData({
    companyRef,
    globalParamsRef,
    ...tnd,
    ...inv,
    ...fin,
  });

  const es = useEnterpriseSuite({
    onTriggerPlaybook: (trigger, ctx) => triggerPlaybookSafeRef.current?.(trigger, ctx),
  });

  const uploadEnterpriseAttachment = async (file: File, folder: string) => {
    try {
      const uploaded = await uploadDocumentToSupabaseStorage(
        file,
        `${activeEmpresaId}/${folder}`
      );
      return { storagePath: uploaded.path };
    } catch {
      return null;
    }
  };

  triggerAutomationStageSafeRef.current = ws.triggerAutomationStageSafe;
  triggerPlaybookSafeRef.current = ws.triggerPlaybookSafe;
  syncRobotMonitorsRef.current = ws.syncRobotMonitorsFromTenders;
  migrateLegacyTenderDataRef.current = ws.migrateTenderUpdateToCore;
  onCloseRadarOpportunityRef.current = () => ws.setSelectedRadarOpportunity(null);
  navigateTabRef.current = ws.setActiveTab;
  onTenderResultRecordedRef.current = (tender) => {
    es.upsertPostMortemFromTender(tender, ws.globalParams, ws.portalFees);
  };

  useEffect(() => {
    setBusyFlag(ws.radarLoading || Boolean(ws.batchLoadingProgress) || tnd.analyzingEdital);
  }, [ws.radarLoading, ws.batchLoadingProgress, tnd.analyzingEdital, setBusyFlag]);

  const enrichedGlobalSearchItems = useMemo<GlobalSearchItem[]>(() => {
    const items: GlobalSearchItem[] = [...ws.globalSearchItems];
    for (const p of es.suite.catalogProducts) {
      items.push({
        id: p.id,
        title: `${p.sku || p.codigoInterno || "CAT"} — ${p.nome}`,
        subtitle: `${p.categoria} • ${p.status}`,
        category: "Catálogo",
        tab: "catalogo-produtos",
      });
    }
    for (const org of es.suite.publicOrgs) {
      items.push({
        id: org.id,
        title: org.razaoSocial,
        subtitle: `${org.cnpj || "Sem CNPJ"} • ${org.municipio || ""}/${org.uf || ""}`,
        category: "Órgão Público",
        tab: "crm-orgaos",
      });
    }
    for (const pen of es.penalties) {
      items.push({
        id: pen.id,
        title: `Penalidade (${pen.tipo}) — ${pen.orgao}`,
        subtitle: `${pen.contratoRef || "Sem contrato"} • ${pen.status}`,
        category: "Penalidade",
        tab: "recursos-impugnacoes",
      });
    }
    for (const pm of es.disputePostMortems) {
      items.push({
        id: pm.id,
        title: `Pós-Mortem ${pm.numeroPregao} — ${pm.orgao}`,
        subtitle: `${pm.resultado} • ${pm.motivoPerda}`,
        category: "Pós-Mortem",
        tab: "inteligencia-competitiva",
      });
    }
    if (activeRole !== "tecnico") {
      for (const g of es.financialGuarantees) {
        items.push({
          id: g.id,
          title: `${g.tipo} — ${g.numeroPregao || g.orgao}`,
          subtitle: `${g.emissor || "Emissor N/I"} • ${g.apolice || g.status}`,
          category: "Garantia Financeira",
          tab: "atas",
        });
      }
    }
    return items;
  }, [
    activeRole,
    es.disputePostMortems,
    es.financialGuarantees,
    es.penalties,
    es.suite.catalogProducts,
    es.suite.publicOrgs,
    ws.globalSearchItems,
  ]);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  // Estado local do modal de alteração de senha
  const [modalNewPassword, setModalNewPassword] = useState("");
  const [modalConfirmPassword, setModalConfirmPassword] = useState("");
  const [modalShowPassword, setModalShowPassword] = useState(false);
  const [modalUpdatingPassword, setModalUpdatingPassword] = useState(false);
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null);

  if (showAuthScreen || !supabaseUser) {
    return (
      <AuthScreen
        companyLogo={ws.company.logoUrl}
        companyName={ws.company.nomeFantasia || ws.company.razaoSocial}
        initialError={authBlockedError}
        serverMissingSecrets={serverMissingSecrets}
        supabaseIssueBanner={supabaseIssueBanner}
        onTestServerAndBrowserConnection={testSupabaseHealthAndClientConnection}
        onClearLocalAndUseServer={clearLocalSupabaseAndUseServer}
        onSupabaseAuthenticated={handleSupabaseAuthenticated}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex font-sans">
      {/* ALERTA IMEDIATO EM TEMPO REAL PARA OUTRO SÓCIO ADMINISTRADOR */}
      {fin.partnerDeletionAlert && activeRole === "admin" && (
        <div
          className={`fixed top-4 right-4 z-50 max-w-md w-[calc(100%-2rem)] rounded-2xl shadow-2xl border-2 p-4 flex items-start gap-3 no-print ${
            fin.partnerDeletionAlert.variant === "pending"
              ? "bg-amber-50 border-amber-400 text-amber-950"
              : "bg-emerald-50 border-emerald-400 text-emerald-950"
          }`}
        >
          <div
            className={`p-2 rounded-xl shrink-0 ${
              fin.partnerDeletionAlert.variant === "pending"
                ? "bg-amber-200 text-amber-900"
                : "bg-emerald-200 text-emerald-900"
            }`}
          >
            {fin.partnerDeletionAlert.variant === "pending" ? (
              <BellRing className="w-5 h-5 animate-bounce" />
            ) : (
              <ShieldAlert className="w-5 h-5" />
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-1.5 text-xs">
            <strong className="block text-sm font-extrabold">
              {fin.partnerDeletionAlert.title}
            </strong>
            <p className="leading-relaxed">{fin.partnerDeletionAlert.message}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {fin.partnerDeletionAlert.variant === "pending" && (
                <button
                  type="button"
                  onClick={() => {
                    ws.setActiveTab("painel-financeiro");
                    fin.setPartnerDeletionAlert(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                >
                  Ir para Aprovação
                </button>
              )}
              <button
                type="button"
                onClick={() => fin.setPartnerDeletionAlert(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
              >
                Dispensar
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fin.setPartnerDeletionAlert(null)}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
            aria-label="Fechar alerta"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <Sidebar
        company={ws.company}
        activeTab={ws.activeTab}
        activeRole={activeRole}
        tendersCount={tnd.tenders.length}
        approvedForBiddingCount={tnd.approvedTendersForBidding.length}
        pendingCount={tnd.pendingApprovals.length}
        lowStockCount={inv.lowStockCount}
        expiringArpCount={ws.expiringArpCount}
        unreadNotificationsCount={ws.unreadCoreNotificationsCount}
        robotAlertsCount={ws.criticalRobotAlertsCount}
        mobileMenuOpen={ws.mobileMenuOpen}
        collapsed={ws.sidebarCollapsed}
        onToggleCollapse={() => ws.setSidebarCollapsed((prev) => !prev)}
        onCloseMobile={() => ws.setMobileMenuOpen(false)}
        onSelectTab={(tab) => {
          ws.setActiveTab(tab);
          ws.setMobileMenuOpen(false);
        }}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          activeTab={ws.activeTab}
          activeRole={activeRole}
          authUser={authUser}
          company={ws.company}
          pendingCount={tnd.pendingApprovals.length}
          onGoToPending={() => ws.setActiveTab("painel-financeiro")}
          mobileMenuOpen={ws.mobileMenuOpen}
          onToggleMobileMenu={() => ws.setMobileMenuOpen((prev) => !prev)}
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
          globalSearchItems={enrichedGlobalSearchItems}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onSelectSearchItem={(item) => {
            if (item.tenderId) {
              tnd.setSelectedTenderId(item.tenderId);
              tnd.setBiddingTenderId(item.tenderId);
            }
            ws.setActiveTab(item.tab);
            ws.setMobileMenuOpen(false);
          }}
          dailyDigestCount={ws.dailyDigestPayload.totalCount}
          onOpenDailyDigest={() => ws.setDailyDigestOpen(true)}
          unreadNotificationsCount={ws.unreadCoreNotificationsCount}
          onOpenNotifications={() => ws.setActiveTab("tarefas-notificacoes")}
          empresas={empresas}
          activeEmpresaId={activeEmpresaId}
          onSwitchEmpresa={switchEmpresa}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto p-4 sm:p-6 lg:p-8 pb-20 lg:pb-8 overflow-x-hidden">
          {supabaseIssueBanner && (
            <div className="mb-5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <strong className="block text-sm font-extrabold">
                    {supabaseIssueBanner.title} ({supabaseIssueBanner.code})
                  </strong>
                  <p className="leading-relaxed">{supabaseIssueBanner.message}</p>
                  <p className="text-[11px] text-amber-900">
                    {supabaseIssueBanner.kind === "project_mismatch"
                      ? "Sua sessão não foi encerrada para evitar loop. Alinhe as credenciais do navegador com o projeto do servidor ou remova credenciais locais."
                      : "Sua sessão permanece ativa. Peça ao administrador para corrigir VITE_SUPABASE_ANON_KEY nos Secrets do servidor e reiniciar o Express."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void testSupabaseHealthAndClientConnection()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 font-bold cursor-pointer"
                >
                  Testar conexão
                </button>
                <button
                  type="button"
                  onClick={clearLocalSupabaseAndUseServer}
                  className="px-3 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-950 text-white font-bold cursor-pointer"
                >
                  Remover credenciais deste navegador
                </button>
                <button
                  type="button"
                  onClick={dismissSupabaseIssueBanner}
                  className="p-1.5 rounded-lg text-amber-800 hover:bg-amber-200/60 cursor-pointer"
                  aria-label="Fechar aviso"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {ws.activeTab === "dashboard" && (
            <DashboardView
              activeRole={activeRole}
              tenders={tnd.tenders}
              financialRecords={fin.financialRecords}
              financeiroLancamentos={fin.financeiroLancamentos}
              issuedNfes={fin.issuedNfes}
              inventory={inv.inventory}
              arpContracts={ws.arpContracts}
              suppliersCount={inv.suppliers.length}
              radarOpportunitiesCount={ws.radarOpportunities.length}
              bankAccounts={fin.bankAccounts}
              monthlyBillingGoal={fin.monthlyBillingGoal}
              monthlyProfitGoal={fin.monthlyProfitGoal}
              onUpdateBillingGoal={fin.handleUpdateBillingGoal}
              onUpdateProfitGoal={fin.handleUpdateProfitGoal}
              pendingApprovalsCount={tnd.pendingApprovals.length}
              approvedForBiddingCount={tnd.approvedTendersForBidding.length}
              complianceDocs={ws.complianceDocs}
              urgentFilter={ws.urgentFilter}
              onToggleUrgent={() => ws.setUrgentFilter((prev) => !prev)}
              onOpenNewTenderModal={() => tnd.setShowNewTenderModal(true)}
              onOpenQuotation={(id) => {
                tnd.setSelectedTenderId(id);
                tnd.setAnalysisSubTab("cotacao");
                ws.setActiveTab("analisador");
              }}
              onGoToBiddingRoom={(id) => {
                tnd.setBiddingTenderId(id);
                ws.setActiveTab("sala-lances");
              }}
              onUpdateTenderResult={tnd.handleUpdateTenderResult}
              currentActorId={supabaseUser?.id || authUser.id || ""}
              currentActorName={authUser.nome}
              currentActorEmail={supabaseUser?.email || authUser.email}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              onAssignResponsible={tnd.handleAssignResponsible}
              onAssumeTender={tnd.handleAssumeTender}
              onApproveFinanceDeletion={fin.handleApproveLancamentoDeletion}
              onRejectFinanceDeletion={fin.handleRejectLancamentoDeletion}
              lastBackupAt={ws.lastBackupAt}
              onTriggerFullBackup={ws.handleExportFullBackup}
              onOpenDocuments={() => ws.setActiveTab("documentos")}
              onDrillDown={ws.handleDashboardDrillDown}
            />
          )}

          {ws.activeTab === "agenda" && (
            <AgendaView
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              currentActorName={currentActorName}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              tenders={tnd.tenders}
              complianceDocs={ws.complianceDocs}
              arpContracts={ws.arpContracts}
              logisticsDeliveries={es.suite.logisticsDeliveries}
              financeiroLancamentos={fin.financeiroLancamentos}
              financialRecords={fin.financialRecords}
              coreTasks={ws.coreTasks}
              penalties={es.penalties}
              financialGuarantees={activeRole === "tecnico" ? [] : es.financialGuarantees}
              hasSupabaseSession={Boolean(supabaseUser)}
              apiFetch={apiFetch}
              onAddTask={ws.handleCoreAddTask}
              onNavigateTab={(tab) => ws.setActiveTab(tab)}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "atualizacoes" && (
            <UpdatesView
              activeRole={activeRole}
              onSelectTab={(tab) => {
                ws.setActiveTab(tab);
                ws.setMobileMenuOpen(false);
              }}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "radar" && (
            <RadarView
              opportunities={ws.radarOpportunities}
              portalFees={ws.portalFees}
              radarMinVal={ws.radarMinVal}
              onChangeMinVal={ws.setRadarMinVal}
              radarMaxVal={ws.radarMaxVal}
              onChangeMaxVal={ws.setRadarMaxVal}
              radarUf={ws.radarUf}
              onChangeUf={ws.setRadarUf}
              radarMunicipio={ws.radarMunicipio}
              onChangeMunicipio={ws.setRadarMunicipio}
              radarPortalFilter={ws.radarPortalFilter}
              onChangePortalFilter={ws.setRadarPortalFilter}
              radarModalidade={ws.radarModalidade}
              onChangeModalidade={ws.setRadarModalidade}
              radarNiche={ws.radarNiche}
              onChangeNiche={ws.setRadarNiche}
              radarKeyword={ws.radarKeyword}
              onChangeKeyword={ws.setRadarKeyword}
              radarOrgao={ws.radarOrgao}
              onChangeOrgao={ws.setRadarOrgao}
              radarPubStart={ws.radarPubStart}
              onChangePubStart={ws.setRadarPubStart}
              radarPubEnd={ws.radarPubEnd}
              onChangePubEnd={ws.setRadarPubEnd}
              radarDeadlineFilter={ws.radarDeadlineFilter}
              onChangeDeadlineFilter={ws.setRadarDeadlineFilter}
              radarLoading={ws.radarLoading}
              radarStatusBanner={ws.radarStatusBanner}
              onSearchPNCP={() => void ws.handleSearchPNCP({ page: 1 })}
              onClearFilters={ws.handleClearRadarFilters}
              onOpenExternalImport={() => {
                tnd.setNewEditalPortal("ComprasNet BA");
                tnd.setExternalImportOpen(true);
              }}
              onImportOpportunity={tnd.handleImportRadarToTender}
              radarKeywords={ws.radarKeywords}
              onAddRadarKeyword={ws.handleAddRadarKeyword}
              onToggleRadarKeyword={ws.handleToggleRadarKeyword}
              onDeleteRadarKeyword={ws.handleDeleteRadarKeyword}
              autoRefreshMinutes={ws.autoRefreshMinutes}
              onChangeAutoRefreshMinutes={ws.setAutoRefreshMinutes}
              nextScanSecondsLeft={ws.nextScanSecondsLeft}
              lastScanTimeLabel={ws.lastScanTimeLabel}
              newOpportunityIds={ws.newOpportunityIds}
              onlyNewMatches={ws.onlyNewMatches}
              onToggleOnlyNewMatches={ws.setOnlyNewMatches}
              onSelectOpportunityDetail={(op) => ws.setSelectedRadarOpportunity(op)}
              radarPage={ws.radarPage}
              radarTotalPages={ws.radarTotalPages}
              radarTotalRecords={ws.radarTotalRecords}
              radarPageSize={ws.radarPageSize}
              onGoToPage={ws.handleRadarGoToPage}
              onLoadMorePages={ws.handleRadarLoadMore}
              onLoadAllPages={() => void ws.handleRadarLoadAll()}
              onCancelBatchLoad={ws.handleCancelBatchLoad}
              batchLoadingProgress={ws.batchLoadingProgress}
              inventory={inv.inventory}
              suppliers={inv.suppliers}
              favoriteOpportunities={ws.radarFavorites}
              onToggleFavorite={ws.handleToggleFavoriteRadar}
              watchlists={ws.radarWatchlists}
              onSaveWatchlist={ws.handleSaveRadarWatchlist}
              onApplyWatchlist={ws.handleApplyRadarWatchlist}
              onDeleteWatchlist={ws.handleDeleteRadarWatchlist}
              onToggleWatchlistDigest={ws.handleToggleWatchlistDigest}
              expandSynonyms={ws.radarExpandSynonyms}
              onToggleExpandSynonyms={ws.handleToggleRadarExpandSynonyms}
              alertSoundEnabled={ws.radarAlertSound}
              onToggleAlertSound={ws.handleToggleRadarAlertSound}
              alertHighMatchOnly={ws.radarAlertHighMatchOnly}
              onToggleAlertHighMatchOnly={ws.handleToggleRadarAlertHighMatchOnly}
              apiSourceLabel={ws.radarApiSource}
              lastConsultedAt={ws.lastConsultedAt}
              radarUasg={ws.radarUasg}
              onChangeUasg={ws.setRadarUasg}
              uasgInfo={ws.uasgInfo}
              uasgLoading={ws.uasgLoading}
              uasgLookupError={ws.uasgLookupError}
              onLookupUasg={(codigo) => void ws.resolveUasgInfo(codigo)}
              onSearchRadarWithOverrides={(opts) => {
                if (opts.uasg !== undefined) ws.setRadarUasg(opts.uasg);
                if (opts.orgao !== undefined) ws.setRadarOrgao(opts.orgao);
                if (opts.modalidade !== undefined) ws.setRadarModalidade(opts.modalidade);
                if (opts.pubStart !== undefined) ws.setRadarPubStart(opts.pubStart);
                if (opts.pubEnd !== undefined) ws.setRadarPubEnd(opts.pubEnd);
                void ws.handleSearchPNCP({ ...opts, page: 1 });
              }}
              onMonitorUasg={(codigo) => void ws.handleMonitorUasg(codigo)}
              onFilterByUasg={ws.handleFilterByUasg}
              onSearchMyUasgs={() => void ws.handleSearchMyUasgs()}
              uasgScanSummary={ws.uasgScanSummary}
              onNotifyToast={showToast}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              radarCnaeFilter={ws.radarCnaeFilter}
              onChangeCnaeFilter={ws.setRadarCnaeFilter}
              companyCnae={ws.company.cnaePrincipal}
              radarHistory={es.suite.radarHistory}
              apiFetch={apiFetch}
              activeEmpresaId={activeEmpresaId}
              activeRole={activeRole}
              company={ws.company}
              globalParams={ws.globalParams}
              complianceDocs={ws.complianceDocs}
              catalogProducts={es.suite.catalogProducts}
              priceBankDataset={ws.priceBankDataset}
              onUpdateGlobalParams={ws.handleUpdateGlobalParams}
              savedPublicOrgs={es.suite.publicOrgs}
              onFollowPublicOrg={(org, goToCrm) => {
                es.savePublicOrg(org);
                if (goToCrm) ws.setActiveTab("crm-orgaos");
              }}
            />
          )}

          {ws.activeTab === "analise-cnpj" && (
            <CnpjAnalysisView
              company={ws.company}
              suppliers={inv.suppliers}
              activeEmpresaId={activeEmpresaId}
              activeRole={activeRole}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentUserName={currentActorName}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "esteira-integrada" && (
            <IntegratedPipelineView
              activeRole={activeRole}
              tenders={tnd.tenders}
              complianceDocs={ws.complianceDocs}
              offerAnalyses={tnd.offerAnalyses}
              riskAssessments={es.suite.riskAssessments || []}
              marginSimulations={es.suite.marginSimulations || []}
              commercialProposals={es.suite.commercialProposals || []}
              legalProcedures={es.suite.legalProcedures}
              arpContracts={ws.arpContracts}
              logisticsDeliveries={es.suite.logisticsDeliveries}
              priceBankProducts={ws.priceBankDataset.products}
              onNavigateTab={(tab, tenderId) => {
                if (tenderId) {
                  tnd.setSelectedTenderId(tenderId);
                  tnd.setBiddingTenderId(tenderId);
                }
                ws.setActiveTab(tab);
              }}
              onMoveKanbanStage={tnd.handleMoveKanbanStage}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "gestao-risco" && (
            <RiskAnalysisView
              activeRole={activeRole}
              currentActorName={currentActorName}
              company={ws.company}
              tenders={tnd.tenders}
              complianceDocs={ws.complianceDocs}
              inventory={inv.inventory}
              globalParams={ws.globalParams}
              portalFees={ws.portalFees}
              offerAnalyses={tnd.offerAnalyses}
              savedAssessments={es.suite.riskAssessments || []}
              onSaveAssessment={es.saveRiskAssessment}
              onCreateTask={ws.handleCoreAddTask}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "propostas-margem" && (
            <ProposalsMarginView
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentActorName={currentActorName}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              company={ws.company}
              tenders={tnd.tenders}
              complianceDocs={ws.complianceDocs}
              globalParams={ws.globalParams}
              portalFees={ws.portalFees}
              marginSimulations={es.suite.marginSimulations || []}
              commercialProposals={es.suite.commercialProposals || []}
              financialGuarantees={activeRole === "tecnico" ? [] : es.financialGuarantees}
              apiFetch={apiFetch}
              onEmitAudit={emitAuthAudit}
              onSaveMarginSimulation={es.saveMarginSimulation}
              onDeleteMarginSimulation={es.deleteMarginSimulation}
              onSaveCommercialProposal={es.saveCommercialProposal}
              onDeleteCommercialProposal={es.deleteCommercialProposal}
              onOpenProposalModal={(tid) => {
                tnd.setSelectedTenderId(tid);
                tnd.setProposalModal({ open: true, validadeDias: 60 });
              }}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "analisador" && (
            <WorkspaceView
              tenders={tnd.tenders}
              selectedTender={tnd.selectedTender}
              onSelectTender={tnd.setSelectedTenderId}
              analysisSubTab={tnd.analysisSubTab}
              onSelectSubTab={tnd.setAnalysisSubTab}
              activeRole={activeRole}
              portalFees={ws.portalFees}
              globalParams={ws.globalParams}
              suppliers={inv.suppliers}
              inventory={inv.inventory}
              company={ws.company}
              batchMarginInput={tnd.batchMarginInput}
              batchTaxInput={tnd.batchTaxInput}
              onChangeBatchMargin={tnd.setBatchMarginInput}
              onChangeBatchTax={tnd.setBatchTaxInput}
              onApplyBatchMarginAndTax={tnd.handleApplyBatchMarginAndTax}
              onOpenNewTenderModal={() => tnd.setShowNewTenderModal(true)}
              onRequestApproval={tnd.handleRequestApproval}
              onOpenLegalModal={() => {
                const defaultMotivo =
                  "Especificação técnica ou prazo de entrega no Termo de Referência";
                tnd.setLegalModal({
                  open: true,
                  docType: "esclarecimento",
                  motivo: defaultMotivo,
                  generatedText: tnd.generateLegalDocumentText("esclarecimento", defaultMotivo),
                });
              }}
              onOpenProposalModal={() => tnd.setProposalModal({ open: true, validadeDias: 60 })}
              onOpenFullDossier={() => tnd.setFullDossierOpen(true)}
              onOpenAuditorModal={(item) =>
                tnd.setAuditorModal({ open: true, item, adText: "", loading: false, result: null })
              }
              onUpdateTenderResult={tnd.handleUpdateTenderResult}
              onDeleteTender={tnd.handleDeleteTender}
              onGoToBiddingRoom={(id) => {
                tnd.setBiddingTenderId(id);
                ws.setActiveTab("sala-lances");
              }}
              onUpdateItem={tnd.updateTenderItem}
              onUpdateEmpenho={tnd.handleUpdateEmpenho}
              onReserveStockForTender={(inventoryItemId, tenderId, qtd) =>
                inv.handleReserveStock({
                  itemId: inventoryItemId,
                  licitacaoId: tenderId,
                  qtd,
                  observacao: "Reserva rápida direto da Cotação/Empenho",
                })
              }
              onDeductStockForEmpenho={(inventoryItemId, tender, qtd) =>
                inv.handleStockExit({
                  itemId: inventoryItemId,
                  motivo: "Atendimento de Empenho / Entrega ao Órgão",
                  qtd,
                  licitacaoId: tender.id,
                  consumirReserva: true,
                  observacao: `Baixa automática na entrega (${tender.empenho?.numero || tender.numeroPregao})`,
                })
              }
              onRegisterWarranty={fin.handleRegisterWarranty}
              onGenerateLegalDocText={(docType, tender, motivo) =>
                tnd.generateLegalDocumentText(docType, motivo, tender)
              }
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentUserName={currentActorName}
              onAssignResponsible={tnd.handleAssignResponsible}
              onAssumeTender={tnd.handleAssumeTender}
              complianceDocs={ws.complianceDocs}
              onExtractEditalRequirements={tnd.handleExtractEditalRequirements}
              onUpdateTenderRequirements={tnd.handleUpdateTenderRequirements}
              onAttachComplianceDocFromTender={ws.handleAttachAndReadComplianceDoc}
              onGoToComplianceDocs={() => ws.setActiveTab("documentos")}
              apiFetch={apiFetch}
              onSaveQuoteRequests={tnd.handleSaveTenderQuoteRequests}
              onApplyRfqSupplierQuote={tnd.handleApplyRfqSupplierQuote}
              onConfirmSpreadsheetImport={tnd.handleConfirmSpreadsheetImport}
              onUpdateTenderTeamData={tnd.handleUpdateTenderTeamData}
              onDownloadStorageFile={ws.handleDownloadStorageFile}
              onPreviewStorageFile={ws.handlePreviewStorageFile}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              priceBank={ws.priceBankDataset}
              autoOpenRfqTenderId={tnd.pendingRfqPipelineTenderId}
              onConsumeAutoOpenRfq={() => tnd.setPendingRfqPipelineTenderId(null)}
              activeEmpresaId={activeEmpresaId}
              onSavePregoeiroChat={(tid, nextChat) =>
                tnd.handleUpdateTenderMeta(tid, { pregoeiroChat: nextChat })
              }
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "analisador-oferta" && (
            <OfferAnalyzerView
              tenders={tnd.tenders}
              financialRecords={fin.financialRecords}
              activeRole={activeRole}
              currentUserName={currentActorName}
              analyses={tnd.offerAnalyses}
              complianceDocs={ws.complianceDocs}
              inventory={inv.inventory}
              suppliers={inv.suppliers}
              getApiAuthHeaders={getApiAuthHeaders}
              apiFetch={apiFetch}
              onSaveAnalysis={tnd.handleSaveOfferAnalysis}
              onDeleteAnalysis={tnd.handleDeleteOfferAnalysis}
              onImportOfferAsTender={tnd.handleImportOfferAsTender}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "sala-lances" && (
            <BiddingRoomView
              tenders={tnd.tenders}
              activeTender={tnd.activeBiddingTender}
              onSelectTender={tnd.setBiddingTenderId}
              activeRole={activeRole}
              portalFees={ws.portalFees}
              globalParams={ws.globalParams}
              company={ws.company}
              suppliers={inv.suppliers}
              financialGuarantees={activeRole === "tecnico" ? [] : es.financialGuarantees}
              deliveryCity={ws.company.endereco}
              supabaseConnected={Boolean(supabaseUser)}
              onOpenNewTenderModal={() => tnd.setShowNewTenderModal(true)}
              onOpenProposalModal={() => {
                if (tnd.activeBiddingTender) {
                  tnd.setSelectedTenderId(tnd.activeBiddingTender.id);
                }
                tnd.setProposalModal({ open: true, validadeDias: 60 });
              }}
              onUpdateTenderMeta={tnd.handleUpdateTenderMeta}
              onAddTenderItem={tnd.handleAddTenderItem}
              onRemoveTenderItem={tnd.handleRemoveTenderItem}
              onUpdateItem={tnd.updateTenderItem}
              onQuickUndercut={tnd.handleQuickUndercut}
              onRegisterBidLog={tnd.handleRegisterBidLog}
              onUpdateTenderResult={tnd.handleUpdateTenderResult}
              onUpdateDossieStatus={tnd.handleUpdateDossieStatus}
              onUploadDossieFile={tnd.handleUploadDossieFile}
              onDownloadStorageFile={ws.handleDownloadStorageFile}
              onDeleteTender={tnd.handleDeleteTender}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentUserName={currentActorName}
              onAssignResponsible={tnd.handleAssignResponsible}
              onAssumeTender={tnd.handleAssumeTender}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              activeEmpresaId={activeEmpresaId}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "fornecedores" && (
            <SuppliersView
              suppliers={inv.suppliers}
              inventory={inv.inventory}
              onAddSupplier={inv.handleAddSupplier}
              onUpdateSupplier={inv.handleUpdateSupplier}
              onDeleteSupplier={inv.handleDeleteSupplier}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
              onAddProduct={inv.handleAddProductToSupplier}
              onDeleteProduct={inv.handleDeleteProductFromSupplier}
              onSaveCatalogMaterial={inv.handleSaveCatalogMaterial}
              onAddIncident={inv.handleAddSupplierIncident}
              tenders={tnd.tenders}
              onConfirmSpreadsheetImport={tnd.handleConfirmSpreadsheetImport}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "estoque" && (
            <InventoryView
              inventory={inv.inventory}
              tenders={tnd.tenders}
              onSaveItem={inv.handleSaveInventoryItem}
              onDeleteItem={inv.handleDeleteInventoryItem}
              onStockEntry={inv.handleStockEntry}
              onStockExit={inv.handleStockExit}
              onReserveStock={inv.handleReserveStock}
              onReleaseReservation={inv.handleReleaseReservation}
              onRegisterWarranty={fin.handleRegisterWarranty}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              initialFilter={ws.inventoryFilterTrigger}
            />
          )}

          {ws.activeTab === "documentos" && (
            <ComplianceDocsView
              docs={ws.complianceDocs}
              onUpdateValidity={ws.handleUpdateComplianceValidity}
              onUpdateEmission={ws.handleUpdateComplianceEmission}
              onUpdateCategory={ws.handleUpdateComplianceCategory}
              onAttachAndReadDoc={ws.handleAttachAndReadComplianceDoc}
              onDeleteDoc={ws.handleDeleteComplianceDoc}
              onDownloadStorageFile={ws.handleDownloadStorageFile}
              onPreviewStorageFile={ws.handlePreviewStorageFile}
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              currentActorName={currentActorName}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
              initialFilter={ws.docsFilterTrigger}
            />
          )}

          {ws.activeTab === "atas" && (
            <AtasView
              company={ws.company}
              atas={ws.homologatedAtas}
              arpContracts={ws.arpContracts}
              tenders={tnd.tenders}
              inventory={inv.inventory}
              onCreateArpContract={ws.handleCreateArpContract}
              onUpdateArpContract={ws.handleUpdateArpContract}
              onDeleteArpContract={ws.handleDeleteArpContract}
              onRegisterPartialEmpenho={ws.handleRegisterPartialEmpenho}
              onLogReequilibrio={ws.handleLogReequilibrio}
              onNotifyToast={showToast}
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              currentActorName={currentActorName}
              currentUserId={supabaseUser?.id || authUser.id || ""}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              apiFetch={apiFetch}
              financialGuarantees={activeRole === "tecnico" ? [] : es.financialGuarantees}
              onSaveFinancialGuarantee={es.saveFinancialGuarantee}
              onDeleteFinancialGuarantee={es.deleteFinancialGuarantee}
              initialFilter={ws.atasFilterTrigger}
            />
          )}

          {ws.activeTab === "compras-nfs" && (
            <PurchasesView
              tenders={tnd.tenders}
              inventory={inv.inventory}
              financialRecords={fin.financialRecords}
              defaultImposto={ws.globalParams.defaultImposto}
              supabaseConnected={Boolean(supabaseUser)}
              onRegisterEntryInvoice={fin.handleRegisterEntryInvoice}
              onImportBatchXmlInvoices={fin.handleBatchImportEntryXmls}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
              onRegisterWarranty={fin.handleRegisterWarranty}
              onAddFinancialRecord={fin.handleAddPurchaseRecord}
              onUpdateRecordStatus={fin.handleUpdateFinancialRecordStatus}
              onDeleteFinancialRecord={fin.handleDeleteFinancialRecord}
              onUploadNfToRecord={fin.handleUploadNfToRecord}
              onDownloadStorageFile={ws.handleDownloadStorageFile}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
            />
          )}

          {ws.activeTab === "faturamento-nfe" && (
            <NfeBillingView
              company={ws.company}
              tenders={tnd.tenders}
              inventory={inv.inventory}
              financialRecords={fin.financialRecords}
              globalParams={ws.globalParams}
              activeRole={activeRole}
              certificate={fin.certificate}
              issuedNfes={fin.issuedNfes}
              onInspectCertificate={fin.handleInspectCertificate}
              onRemoveCertificate={fin.handleRemoveCertificate}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
              onRegisterWarranty={fin.handleRegisterWarranty}
              onIssueNfe={fin.handleIssueNfe}
              onCancelNfe={fin.handleCancelNfe}
              onManualChangeNfeStatus={fin.handleManualChangeNfeStatus}
              onExplainRejection={fin.handleExplainNfeRejection}
              onAddCorrectionLetter={fin.handleAddCorrectionLetter}
            />
          )}

          {ws.activeTab === "painel-financeiro" && (
            <FinanceView
              activeRole={activeRole}
              company={ws.company}
              tenders={tnd.tenders}
              pendingApprovals={tnd.pendingApprovals}
              portalFees={ws.portalFees}
              globalParams={ws.globalParams}
              financialRecords={fin.financialRecords}
              financeiroLancamentos={fin.financeiroLancamentos}
              bankAccounts={fin.bankAccounts}
              bankWebhookConfig={fin.bankWebhookConfig}
              supabaseConnected={Boolean(supabaseUser)}
              issuedNfes={fin.issuedNfes}
              certificate={fin.certificate}
              monthlyBillingGoal={fin.monthlyBillingGoal}
              monthlyProfitGoal={fin.monthlyProfitGoal}
              onUpdateBillingGoal={fin.handleUpdateBillingGoal}
              onUpdateProfitGoal={fin.handleUpdateProfitGoal}
              onUpdateReceivable={fin.handleUpdateReceivable}
              onSaveFinanceiroLancamento={fin.handleSaveFinanceiroLancamento}
              onRequestLancamentoDeletion={fin.handleRequestLancamentoDeletion}
              onApproveLancamentoDeletion={fin.handleApproveLancamentoDeletion}
              onRejectLancamentoDeletion={fin.handleRejectLancamentoDeletion}
              currentActorId={supabaseUser?.id || authUser.id || ""}
              currentActorName={authUser.nome}
              currentActorEmail={supabaseUser?.email || authUser.email}
              onSaveBankAccounts={fin.handleSaveBankAccounts}
              onSaveBankWebhookConfig={fin.handleSaveBankWebhookConfig}
              apiFetch={apiFetch}
              onGoToNfeBilling={() => ws.setActiveTab("faturamento-nfe")}
              onBatchApprove={tnd.handleBatchApproveTenders}
              onOpenQuotation={(id) => {
                tnd.setSelectedTenderId(id);
                tnd.setAnalysisSubTab("cotacao");
                ws.setActiveTab("analisador");
              }}
              onOpenRejectModal={(tenderId) => tnd.setRejectModal({ open: true, tenderId })}
              onUpdatePortalFee={ws.handleUpdatePortalFee}
              warranties={fin.warranties}
              onDeleteWarranty={fin.handleDeleteWarranty}
              onOpenPriceBankLookup={(q) =>
                ws.setPriceBankLookupModal({ open: true, initialQuery: q || "" })
              }
              complianceDocs={ws.complianceDocs}
              onOpenComplianceExigencias={(tenderId) => {
                tnd.setSelectedTenderId(tenderId);
                tnd.setAnalysisSubTab("exigencias");
                ws.setActiveTab("analisador");
              }}
              arpContracts={ws.arpContracts}
              financialGuarantees={activeRole === "tecnico" ? [] : es.financialGuarantees}
              onNotifyToast={showToast}
              initialFilter={ws.financeFilterTrigger}
            />
          )}

          {ws.activeTab === "perfil-usuarios" && (
            <CompanyView
              company={ws.company}
              currentAuthUser={authUser}
              activeRole={activeRole}
              globalParams={ws.globalParams}
              complianceDocs={ws.complianceDocs}
              auditLogs={ws.auditLogs}
              supabaseConnected={Boolean(supabaseUser)}
              supabaseUserEmail={supabaseUser?.email}
              supabaseProfiles={supabaseProfiles}
              loadingSupabaseProfiles={loadingSupabaseProfiles}
              onRefreshSupabaseProfiles={refreshSupabaseProfiles}
              onToggleSupabaseUserAtivo={handleToggleSupabaseUserAtivo}
              onUpdateSupabaseUserProfile={handleUpdateSupabaseUserProfile}
              onUpdateOwnPassword={handleUpdateOwnPassword}
              onOpenSupabaseAuth={() => setShowAuthScreen(true)}
              onSyncLocalToSupabase={ws.handleSyncLocalToSupabase}
              onUpdateCompany={ws.handleUpdateCompany}
              onUpdateGlobalParams={ws.handleUpdateGlobalParams}
              onUpdateDocValidity={ws.handleUpdateComplianceValidity}
              onUpdateDocEmission={ws.handleUpdateComplianceEmission}
              onUpdateDocCategory={ws.handleUpdateComplianceCategory}
              onAttachAndReadDoc={ws.handleAttachAndReadComplianceDoc}
              onDeleteDoc={ws.handleDeleteComplianceDoc}
              onDownloadStorageFile={ws.handleDownloadStorageFile}
              onPreviewStorageFile={ws.handlePreviewStorageFile}
              lastBackupAt={ws.lastBackupAt}
              onExportFullBackup={ws.handleExportFullBackup}
              dailyDigestEnabled={ws.dailyDigestEnabledState}
              onToggleDailyDigestEnabled={ws.handleToggleDailyDigestEnabled}
              empresas={empresas}
              activeEmpresaId={activeEmpresaId}
              onSwitchEmpresa={switchEmpresa}
              onCreateEmpresa={createEmpresa}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "auditoria" && (
            <AuditView
              company={ws.company}
              auditLogs={ws.auditLogs}
              onExportCSV={ws.handleExportAuditCSV}
            />
          )}

          {ws.activeTab === "verificacao-sistema" && activeRole === "admin" && (
            <SystemCheckView
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "tarefas-notificacoes" && (
            <TaskNotificationCenterView
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              authUser={authUser}
              users={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              tenders={tnd.tenders}
              tasks={ws.coreTasks}
              notifications={ws.coreNotifications}
              approvals={ws.coreApprovals}
              prefs={ws.notificationPrefs}
              onAddTask={ws.handleCoreAddTask}
              onUpdateTask={ws.handleCoreUpdateTask}
              onAddTaskComment={ws.handleCoreAddTaskComment}
              onAddTaskAttachmentMeta={ws.handleCoreAddTaskAttachmentMeta}
              onDeleteTask={ws.handleCoreDeleteTask}
              onMarkNotificationRead={ws.handleCoreMarkNotificationRead}
              onResolveNotification={ws.handleCoreResolveNotification}
              onMarkAllNotificationsRead={ws.handleCoreMarkAllNotificationsRead}
              onSaveNotificationPrefs={ws.handleCoreSaveNotificationPrefs}
              onDecideApproval={ws.handleCoreDecideApproval}
              onOpenTender={(tid) => {
                tnd.setSelectedTenderId(tid);
                ws.setActiveTab("analisador");
              }}
              apiFetch={apiFetch}
              onBuildDailyDigestSummary={() => {
                const formatted = formatDailyDigestExternalText(ws.dailyDigestPayload);
                return {
                  dateIso: ws.dailyDigestPayload.dateIso,
                  title: formatted.title,
                  message: formatted.message,
                };
              }}
              onNotify={showToast}
            />
          )}

          {ws.activeTab === "robo-automacoes" && (
            <RobotAutomationView
              activeRole={activeRole}
              authUser={authUser}
              tenders={tnd.tenders}
              monitors={ws.robotMonitors}
              events={ws.coreEvents}
              jobs={ws.coreJobs}
              rules={ws.automationRules}
              executions={ws.automationExecutions}
              approvals={ws.coreApprovals}
              prefs={ws.notificationPrefs}
              getAuthHeaders={() => getApiAuthHeaders(false)}
              onSyncMonitorList={() => {
                const next = buildMonitorListFromWorkspace(
                  tnd.tenders,
                  ws.radarFavorites,
                  ws.arpContracts,
                  ws.robotMonitors
                );
                ws.setRobotMonitors(next);
                for (const m of next) void upsertRobotMonitorInSupabase(m);
                showToast(`${next.length} processo(s) sincronizado(s) na fila do Robô!`);
              }}
              onUpdateMonitor={(m) => {
                ws.setRobotMonitors((prev) => prev.map((x) => (x.id === m.id ? m : x)));
                void upsertRobotMonitorInSupabase(m);
              }}
              onAddManualMonitor={(m) => {
                ws.setRobotMonitors((prev) => [m, ...prev]);
                void upsertRobotMonitorInSupabase(m);
                showToast(`Monitoramento "${m.numeroPregao}" adicionado!`);
              }}
              onRecordRobotDetection={ws.handleCoreRecordRobotDetection}
              onRetryJob={ws.handleCoreRetryJob}
              onToggleMuteTender={ws.handleCoreToggleMuteTender}
              onUpdateRule={ws.handleCoreUpdateRule}
              onRunAutomationStage={(stage, tid) => {
                const tenderTarget = tnd.tenders.find((t) => t.id === tid);
                ws.triggerAutomationStageSafe(stage, tenderTarget);
                showToast("Workflow do estágio executado e registrado.");
              }}
              onTestHumanGate={(action, tid) => {
                const tenderTarget = tnd.tenders.find((t) => t.id === tid);
                ws.triggerAutomationStageSafe(
                  "entrega_faturamento",
                  tenderTarget,
                  undefined,
                  action
                );
                showToast(
                  `Bloqueio de autorização humana testado para "${action.replace(/_/g, " ")}"!`,
                  "info"
                );
              }}
              playbookTemplates={ws.playbookTemplates}
              playbookExecutions={ws.playbookExecutions}
              onSavePlaybookTemplate={ws.handleSavePlaybookTemplate}
              onRunPlaybook={(trigger, entityLabel, tenderId) =>
                ws.triggerPlaybookSafe(
                  trigger,
                  {
                    entityId: tenderId || `manual-${Date.now()}`,
                    entityLabel,
                    tenderId,
                    numeroPregao: tnd.tenders.find((t) => t.id === tenderId)?.numeroPregao,
                  },
                  true
                )
              }
              onNotify={showToast}
            />
          )}

          {ws.activeTab === "inteligencia" && (
            <NexlicIntelligenceView
              activeRole={activeRole}
              company={ws.company}
              tenders={tnd.tenders}
              inventory={inv.inventory}
              suppliers={inv.suppliers}
              complianceDocs={ws.complianceDocs}
              arpContracts={ws.arpContracts}
              financialRecords={fin.financialRecords}
              financeiroLancamentos={fin.financeiroLancamentos}
              issuedNfes={fin.issuedNfes}
              bankAccounts={fin.bankAccounts}
              globalParams={ws.globalParams}
              portalFees={ws.portalFees}
              auditLogs={activeRole === "admin" ? ws.auditLogs : []}
              apiFetch={apiFetch}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
              currentUserName={currentActorName}
              offerAnalyses={tnd.offerAnalyses}
              priceBank={ws.priceBankDataset}
              priceBankState={ws.priceBankState}
              priceBankCloudStatus={ws.priceBankCloudStatus}
              onImportLocalPriceBank={ws.handleImportLocalPriceBankToCloud}
              onUpdatePriceBankState={ws.handleUpdatePriceBankState}
              onSaveDecisionWeights={ws.handleSaveDecisionWeights}
              onSaveTenderDecisionAssessment={tnd.handleSaveTenderDecisionAssessment}
              onNotifyToast={showToast}
              onNavigate={(tab, tenderId) => {
                if (tenderId) {
                  tnd.setSelectedTenderId(tenderId);
                  tnd.setBiddingTenderId(tenderId);
                }
                ws.setActiveTab(tab);
              }}
              onExecuteProposedAction={ws.executeIntelligenceAction}
            />
          )}

          {ws.activeTab === "crm-orgaos" && (
            <PublicOrgCrmView
              activeRole={activeRole}
              currentActorName={currentActorName}
              savedOrgs={es.suite.publicOrgs}
              tenders={tnd.tenders}
              arpContracts={ws.arpContracts}
              financialRecords={fin.financialRecords}
              issuedNfes={fin.issuedNfes}
              radarOpportunities={ws.radarOpportunities}
              penalties={es.penalties}
              onSaveOrg={es.savePublicOrg}
              onDeleteOrg={es.deletePublicOrg}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
              onNavigateTab={(tab, tenderId) => {
                if (tenderId) {
                  tnd.setSelectedTenderId(tenderId);
                  tnd.setBiddingTenderId(tenderId);
                }
                ws.setActiveTab(tab);
              }}
              apiFetch={apiFetch}
            />
          )}

          {ws.activeTab === "recursos-impugnacoes" && (
            <LegalProceduresView
              activeRole={activeRole}
              currentActorName={currentActorName}
              company={ws.company}
              tenders={tnd.tenders}
              procedures={es.suite.legalProcedures}
              penalties={es.penalties}
              onSaveProcedure={es.saveLegalProcedure}
              onDeleteProcedure={es.deleteLegalProcedure}
              onSavePenalty={es.savePenalty}
              onDeletePenalty={es.deletePenalty}
              onCreateTask={ws.handleCoreAddTask}
              onUploadAttachment={uploadEnterpriseAttachment}
              onNavigateTab={(tab, tenderId) => {
                if (tenderId) {
                  tnd.setSelectedTenderId(tenderId);
                }
                ws.setActiveTab(tab);
              }}
              apiFetch={apiFetch}
            />
          )}

          {ws.activeTab === "inteligencia-competitiva" && (
            <CompetitiveIntelligenceView
              activeRole={activeRole}
              tenders={tnd.tenders}
              savedCompetitors={loadSavedCompetitors()}
              customOutcomes={es.suite.competitiveOutcomes}
              postMortems={es.disputePostMortems}
              globalParams={ws.globalParams}
              portalFees={ws.portalFees}
              onSaveOutcome={es.saveCompetitiveOutcome}
              onDeleteOutcome={es.deleteCompetitiveOutcome}
              onSavePostMortem={es.saveDisputePostMortem}
              onDeletePostMortem={es.deleteDisputePostMortem}
              onLookupCnpj={ws.handleLookupReceitaCnpj}
            />
          )}

          {ws.activeTab === "catalogo-produtos" && (
            <ProductCatalogView
              activeRole={activeRole}
              currentActorName={currentActorName}
              customProducts={es.suite.catalogProducts}
              inventory={inv.inventory}
              suppliers={inv.suppliers}
              priceBank={ws.priceBankDataset}
              tenders={tnd.tenders}
              onSaveProduct={es.saveCatalogProduct}
              onDeleteProduct={es.deleteCatalogProduct}
              onImportProducts={es.importCatalogProducts}
              apiFetch={apiFetch}
            />
          )}

          {ws.activeTab === "logistica-entregas" && (
            <LogisticsDeliveriesView
              activeRole={activeRole}
              currentActorName={currentActorName}
              deliveries={es.suite.logisticsDeliveries}
              arpContracts={ws.arpContracts}
              tenders={tnd.tenders}
              issuedNfes={fin.issuedNfes}
              onSaveDelivery={es.saveLogisticsDelivery}
              onDeleteDelivery={es.deleteLogisticsDelivery}
              onUploadProof={uploadEnterpriseAttachment}
              onRegisterWarranty={fin.handleRegisterWarranty}
              onNavigateTab={(tab) => ws.setActiveTab(tab)}
            />
          )}

          {ws.activeTab === "garantias-pos-venda" && (
            <WarrantiesAfterSalesView
              activeRole={activeRole}
              currentActorName={currentActorName}
              warranties={fin.warranties}
              warrantyTickets={es.suite.warrantyTickets}
              warrantySerialMeta={es.suite.warrantySerialMeta}
              deliveries={es.suite.logisticsDeliveries}
              onRegisterWarranty={fin.handleRegisterWarranty}
              onDeleteWarranty={fin.handleDeleteWarranty}
              onSaveSerialMeta={es.saveWarrantySerialMeta}
              onSaveTicket={es.saveWarrantyTicket}
              onDeleteTicket={es.deleteWarrantyTicket}
            />
          )}

          {ws.activeTab === "documentos-internos" && (
            <CorporateDocsView
              activeRole={activeRole}
              activeEmpresaId={activeEmpresaId}
              currentActorName={currentActorName}
              currentUserId={supabaseUser?.id || authUser.id}
              teamUsers={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
              company={ws.company}
              tenders={tnd.tenders}
              complianceDocs={ws.complianceDocs}
              corporateDocs={es.suite.corporateDocs}
              onSaveDoc={es.saveCorporateDoc}
              onDeleteDoc={es.deleteCorporateDoc}
              onNavigateTab={(tab) => ws.setActiveTab(tab)}
            />
          )}

          {ws.activeTab === "desempenho-equipe" && (
            <TeamPerformanceView
              activeRole={activeRole}
              currentActorName={currentActorName}
              users={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              tenders={tnd.tenders}
              tasks={ws.coreTasks}
              auditLogs={ws.auditLogs}
              legalProcedures={es.suite.legalProcedures}
              corporateDocs={es.suite.corporateDocs}
            />
          )}

          {ws.activeTab === "metas-estrategicas" && (
            <StrategicGoalsView
              activeRole={activeRole}
              currentActorName={currentActorName}
              tenders={tnd.tenders}
              radarOpportunitiesCount={ws.radarOpportunities.length}
              financialRecords={fin.financialRecords}
              financeiroLancamentos={fin.financeiroLancamentos}
              issuedNfes={fin.issuedNfes}
              inventory={inv.inventory}
              suppliers={inv.suppliers}
              deliveries={es.suite.logisticsDeliveries}
              tasks={ws.coreTasks}
              goals={es.suite.strategicGoals}
              monthlyBillingGoal={fin.monthlyBillingGoal}
              monthlyProfitGoal={fin.monthlyProfitGoal}
              onSaveGoal={es.saveStrategicGoal}
              onDeleteGoal={es.deleteStrategicGoal}
              apiFetch={apiFetch}
            />
          )}

          {ws.activeTab === "bi-executivo" && (
            <ExecutiveBiView
              activeRole={activeRole}
              company={ws.company}
              tenders={tnd.tenders}
              arpContracts={ws.arpContracts}
              financialRecords={fin.financialRecords}
              issuedNfes={fin.issuedNfes}
              users={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "compliance-lgpd" && (
            <ComplianceLgpdView
              activeRole={activeRole}
              company={ws.company}
              complianceDocs={ws.complianceDocs}
              auditLogs={ws.auditLogs}
              sanctionsChecks={es.suite.sanctionsChecks || []}
              lgpdConfig={
                es.suite.lgpdConfig || {
                  encarregadoDpo: ws.company.representante || "",
                  emailDpo: ws.company.email || "",
                  retencaoDiasLogs: 365,
                  retencaoDiasPropostas: 1825,
                  anonimizarDadosPessoaisExport: false,
                }
              }
              onSaveSanctionCheck={es.saveSanctionCheck}
              onSaveLgpdConfig={es.saveLgpdConfig}
              onNavigateTab={(tab) => ws.setActiveTab(tab)}
              apiFetch={apiFetch}
              onNotifyToast={showToast}
            />
          )}

          {ws.activeTab === "consolidado-grupo" && (
            <ConsolidatedGroupView
              activeRole={activeRole}
              empresas={empresas}
              activeEmpresaId={activeEmpresaId}
              onSwitchEmpresa={switchEmpresa}
              onNavigateTab={(tab) => ws.setActiveTab(tab)}
            />
          )}
        </main>
      </div>

      <MobileBottomNav
        activeTab={ws.activeTab}
        onSelectTab={(tab) => {
          ws.setActiveTab(tab);
          ws.setMobileMenuOpen(false);
        }}
        onOpenMenu={() => ws.setMobileMenuOpen(true)}
      />

      {/* MODAIS */}
      <PncpDetailModal
        opportunity={ws.selectedRadarOpportunity}
        onClose={() => ws.setSelectedRadarOpportunity(null)}
        onImportWithItems={tnd.handleImportRadarWithItems}
        onPrepareRfqPipeline={tnd.handlePrepareEditalRfqPipeline}
        getAuthHeaders={getPncpAuthHeaders}
        apiFetch={apiFetch}
        inventory={inv.inventory}
        suppliers={inv.suppliers}
        currentUserName={currentActorName}
      />

      <NewEditalModal
        open={tnd.showNewTenderModal || tnd.externalImportOpen}
        isExternalMode={tnd.externalImportOpen}
        portal={tnd.newEditalPortal}
        editalText={tnd.newEditalText}
        analyzing={tnd.analyzingEdital}
        defaultImposto={ws.globalParams.defaultImposto}
        defaultMargem={ws.globalParams.defaultMargem}
        onChangePortal={tnd.setNewEditalPortal}
        onChangeText={tnd.setNewEditalText}
        onSelectPdf={(base64, name) => tnd.setNewEditalPdf({ base64, name })}
        pdfName={tnd.newEditalPdf.name}
        onClose={() => {
          tnd.setShowNewTenderModal(false);
          tnd.setExternalImportOpen(false);
        }}
        onSubmit={tnd.handleAnalyzeEditalWithAI}
        onCreateManual={tnd.handleCreateManualTender}
      />

      <AdAuditorModal
        open={tnd.auditorModal.open}
        item={tnd.auditorModal.item}
        adText={tnd.auditorModal.adText}
        loading={tnd.auditorModal.loading}
        result={tnd.auditorModal.result}
        onChangeAdText={(v) => tnd.setAuditorModal((prev) => ({ ...prev, adText: v }))}
        onRunAudit={tnd.handleRunAdAuditor}
        onClose={() =>
          tnd.setAuditorModal({ open: false, item: null, adText: "", loading: false, result: null })
        }
      />

      <WhatsappApprovalModal
        open={tnd.approvalWhatsappModal.open}
        tender={tnd.approvalWhatsappModal.tender}
        users={supabaseProfiles.length > 0 ? supabaseProfiles : ws.users}
        company={ws.company}
        onClose={() => tnd.setApprovalWhatsappModal({ open: false, tender: null })}
      />

      <RejectApprovalModal
        open={tnd.rejectModal.open}
        onClose={() => tnd.setRejectModal({ open: false, tenderId: null })}
        onConfirm={tnd.handleRejectApprovalConfirm}
      />

      <LegalDocModal
        open={tnd.legalModal.open}
        tender={tnd.selectedTender}
        company={ws.company}
        docType={tnd.legalModal.docType}
        motivo={tnd.legalModal.motivo}
        generatedText={tnd.legalModal.generatedText}
        onSelectDocType={(docType) =>
          tnd.setLegalModal((prev) => ({
            ...prev,
            docType,
            generatedText: tnd.generateLegalDocumentText(docType, prev.motivo),
          }))
        }
        onChangeMotivo={(motivo) =>
          tnd.setLegalModal((prev) => ({
            ...prev,
            motivo,
            generatedText: tnd.generateLegalDocumentText(prev.docType, motivo),
          }))
        }
        onChangeText={(generatedText) =>
          tnd.setLegalModal((prev) => ({ ...prev, generatedText }))
        }
        onCopy={(txt) => {
          navigator.clipboard?.writeText(txt);
          showToast("Texto jurídico copiado!");
        }}
        onClose={() => tnd.setLegalModal((prev) => ({ ...prev, open: false }))}
      />

      <ProposalPdfModal
        open={tnd.proposalModal.open}
        tender={tnd.selectedTender}
        company={ws.company}
        globalParams={ws.globalParams}
        activePortalFee={ws.activePortalFee}
        validadeDias={tnd.proposalModal.validadeDias}
        onChangeValidade={(days) =>
          tnd.setProposalModal((prev) => ({ ...prev, validadeDias: days }))
        }
        onUpdateMarcaModelo={(tenderId, itemId, marcaModelo) =>
          tnd.updateTenderItem(tenderId, itemId, "marcaModelo", marcaModelo)
        }
        onClose={() => tnd.setProposalModal({ open: false, validadeDias: 60 })}
      />

      <FullDossierModal
        open={tnd.fullDossierOpen}
        tender={tnd.selectedTender}
        company={ws.company}
        activeRole={activeRole}
        globalParams={ws.globalParams}
        activePortalFee={ws.activePortalFee}
        financialRecords={fin.financialRecords}
        issuedNfes={fin.issuedNfes}
        onCopy={(txt) => {
          navigator.clipboard?.writeText(txt);
          showToast("Dossiê consolidado copiado para a área de transferência!");
        }}
        onClose={() => tnd.setFullDossierOpen(false)}
      />

      {ws.priceBankLookupModal.open && (
        <PriceBankLookupModal
          dataset={ws.priceBankDataset}
          activeRole={activeRole}
          initialSearchTerm={ws.priceBankLookupModal.initialQuery || ""}
          onClose={() => ws.setPriceBankLookupModal({ open: false, initialQuery: "" })}
        />
      )}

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
      {ws.dailyDigestOpen && !showAuthScreen && (
        <DailyDigestModal
          digest={ws.dailyDigestPayload}
          activeRole={activeRole}
          userName={currentActorName}
          digestEnabled={ws.dailyDigestEnabledState}
          onToggleDigestEnabled={ws.handleToggleDailyDigestEnabled}
          onNavigateItem={ws.handleNavigateDigestItem}
          onSnoozeLater={() => ws.setDailyDigestOpen(false)}
          onDismissToday={() => {
            setDailyDigestLastShown(ws.digestUserKey, getTodayIsoLocal());
            ws.setDailyDigestOpen(false);
          }}
        />
      )}

      {/* BUSCA GLOBAL RÁPIDA (CTRL+K / CMD+K) */}
      <GlobalCommandPalette
        open={commandPaletteOpen}
        activeRole={activeRole}
        localItems={enrichedGlobalSearchItems}
        apiFetch={apiFetch}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigateTab={(tab) => {
          ws.setActiveTab(tab);
          ws.setMobileMenuOpen(false);
        }}
        onSelectItem={(item) => {
          if (item.tenderId) {
            tnd.setSelectedTenderId(item.tenderId);
            tnd.setBiddingTenderId(item.tenderId);
          }
          ws.setActiveTab(item.tab);
          ws.setMobileMenuOpen(false);
        }}
      />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
