import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Activity,
  Building2,
  Calculator,
  Check,
  Cloud,
  Copy,
  Database,
  DatabaseBackup,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSignature,
  FolderCheck,
  Globe,
  ImagePlus,
  Info,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserCheck,
  Users,
  UserX,
  X,
} from "lucide-react";
import {
  SUPABASE_SETUP_SQL,
  clearSupabaseConfig,
  getSupabaseConfig,
  saveSupabaseConfig,
} from "../lib/supabaseClient";
import { enrichAuditLog } from "../lib/auditUtils";
import { getSupabaseClient } from "../lib/supabaseClient";
import {
  BRAZIL_UF_LIST,
  CONTADOR_VALIDATION_NOTICE,
  createDefaultTaxRateTable,
  resolveEffectiveTaxConfig,
} from "../lib/taxEngine";
import type {
  ActiveRole,
  AuditLog,
  CompanyPortalConnection,
  CompanyProfile,
  CompanyTaxConfig,
  ComplianceDoc,
  ComplianceDocCategory,
  EmpresaOption,
  GlobalParams,
  LegalRepresentative,
  PortalAuthType,
  RbacUser,
  ReceitaCnpjData,
  SimplesAnexo,
  SimplesFaixa,
  TaxRegimeType,
} from "../types";
import { BrandLogo } from "./BrandLogo";
import { ComplianceDocsView } from "./ComplianceDocsView";

type CompanySubTab =
  | "dados-representantes"
  | "tributos-bdi"
  | "dossie-habilitacao"
  | "equipe-auditoria";

interface CompanyViewProps {
  company: CompanyProfile;
  currentAuthUser: RbacUser;
  activeRole?: ActiveRole;
  globalParams?: GlobalParams;
  complianceDocs?: ComplianceDoc[];
  auditLogs?: AuditLog[];
  supabaseConnected?: boolean;
  supabaseUserEmail?: string | null;
  supabaseProfiles?: RbacUser[];
  loadingSupabaseProfiles?: boolean;
  onRefreshSupabaseProfiles?: () => Promise<void>;
  onToggleSupabaseUserAtivo?: (userId: string, currentAtivo: boolean) => Promise<void>;
  onUpdateSupabaseUserProfile?: (
    userId: string,
    patch: { nome: string; cargo: string; role?: ActiveRole }
  ) => Promise<void>;
  onUpdateOwnPassword?: (newPassword: string) => Promise<void>;
  onSyncLocalToSupabase?: () => Promise<void>;
  onOpenSupabaseAuth?: () => void;
  onUpdateCompany: (patch: Partial<CompanyProfile>) => void;
  onUpdateGlobalParams?: (patch: Partial<GlobalParams>) => void;
  onUpdateDocValidity?: (docId: string, validade: string) => void;
  onUpdateDocEmission?: (docId: string, emissao: string) => void;
  onUpdateDocCategory?: (docId: string, categoria: ComplianceDocCategory) => void;
  onAttachAndReadDoc?: (
    docId: string | null,
    file: File,
    categoria?: ComplianceDocCategory
  ) => Promise<void>;
  onDeleteDoc?: (docId: string) => void;
  onDownloadStorageFile?: (path: string, fileName: string) => Promise<void>;
  onPreviewStorageFile?: (path: string) => Promise<{ url: string; mimeType: string }>;
  lastBackupAt?: string | null;
  onExportFullBackup?: () => void;
  dailyDigestEnabled?: boolean;
  onToggleDailyDigestEnabled?: (enabled: boolean) => void;
  empresas?: EmpresaOption[];
  activeEmpresaId?: string;
  onSwitchEmpresa?: (empresaId: string) => Promise<void>;
  onCreateEmpresa?: (draft: {
    nome: string;
    razaoSocial?: string;
    cnpj?: string;
  }) => Promise<EmpresaOption>;
  onLookupCnpj?: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

async function processImageFile(file: File, maxWidth = 560, maxHeight = 260): Promise<string> {
  const isSvg = file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg");
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo selecionado."));
    reader.readAsDataURL(file);
  });

  if (isSvg) {
    if (rawDataUrl.length > 220000) {
      throw new Error("Arquivo SVG excede 200 KB. Envie uma versão otimizada.");
    }
    return rawDataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Arquivo de imagem inválido."));
    el.src = rawDataUrl;
  });

  const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
  const targetW = Math.max(1, Math.round(img.width * ratio));
  const targetH = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return rawDataUrl;

  ctx.drawImage(img, 0, 0, targetW, targetH);

  const pngUrl = canvas.toDataURL("image/png");
  if (pngUrl.length <= 220000) return pngUrl;

  const webpUrl = canvas.toDataURL("image/webp", 0.88);
  if (webpUrl.length <= 220000) return webpUrl;

  return canvas.toDataURL("image/jpeg", 0.85);
}

const DEFAULT_REPS: LegalRepresentative[] = [
  {
    id: "rep-1",
    nome: "Marcleidson Cruz",
    cpf: "",
    rg: "",
    cargo: "Sócio-Administrador",
    principal: true,
  },
  {
    id: "rep-2",
    nome: "Geovane",
    cpf: "",
    rg: "",
    cargo: "Sócio-Administrador",
    principal: false,
  },
];

export function CompanyView({
  company,
  currentAuthUser,
  activeRole = "admin",
  globalParams,
  complianceDocs = [],
  auditLogs = [],
  supabaseConnected = false,
  supabaseUserEmail,
  supabaseProfiles = [],
  loadingSupabaseProfiles = false,
  onRefreshSupabaseProfiles,
  onToggleSupabaseUserAtivo,
  onUpdateSupabaseUserProfile,
  onUpdateOwnPassword,
  onSyncLocalToSupabase,
  onOpenSupabaseAuth,
  onUpdateCompany,
  onUpdateGlobalParams,
  onUpdateDocValidity,
  onUpdateDocEmission,
  onUpdateDocCategory,
  onAttachAndReadDoc,
  onDeleteDoc,
  onDownloadStorageFile,
  onPreviewStorageFile,
  lastBackupAt,
  onExportFullBackup,
  dailyDigestEnabled = true,
  onToggleDailyDigestEnabled,
  empresas = [],
  activeEmpresaId,
  onSwitchEmpresa,
  onCreateEmpresa,
  onLookupCnpj,
  onNotifyToast,
}: CompanyViewProps) {
  const [subTab, setSubTab] = useState<CompanySubTab>("dados-representantes");
  const [lookingUpCompanyCnpj, setLookingUpCompanyCnpj] = useState(false);
  const [switchingEmpresa, setSwitchingEmpresa] = useState(false);
  const [newEmpresaOpen, setNewEmpresaOpen] = useState(false);
  const [newEmpresaNome, setNewEmpresaNome] = useState("");
  const [newEmpresaRazao, setNewEmpresaRazao] = useState("");
  const [newEmpresaCnpj, setNewEmpresaCnpj] = useState("");
  const [creatingEmpresa, setCreatingEmpresa] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingRepId, setUploadingRepId] = useState<string | null>(null);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState<{
    id: string;
    email: string;
    nome: string;
    cargo: string;
    role: ActiveRole;
  } | null>(null);
  const [savingProfileEdit, setSavingProfileEdit] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordStatusMsg, setPasswordStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const initialSbCfg = getSupabaseConfig();
  const [sbUrl, setSbUrl] = useState(initialSbCfg.url);
  const [sbKey, setSbKey] = useState(initialSbCfg.anonKey);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [auditSearch, setAuditSearch] = useState("");

  const reps = useMemo<LegalRepresentative[]>(() => {
    if (company.sociosRepresentantes && company.sociosRepresentantes.length > 0) {
      return company.sociosRepresentantes;
    }
    return DEFAULT_REPS;
  }, [company.sociosRepresentantes]);

  const syncRepsWithCompany = (nextReps: LegalRepresentative[]) => {
    const normalized = nextReps.some((r) => r.principal)
      ? nextReps
      : nextReps.map((r, idx) => ({ ...r, principal: idx === 0 }));
    const main = normalized.find((r) => r.principal) || normalized[0];
    onUpdateCompany({
      sociosRepresentantes: normalized,
      ...(main
        ? {
            representante: main.nome,
            cpfRepresentante: main.cpf,
            cargoRepresentante: main.cargo,
          }
        : {}),
    });
  };

  const handleUpdateRepField = (
    repId: string,
    field: keyof LegalRepresentative,
    value: string | boolean
  ) => {
    const next = reps.map((r) => {
      if (field === "principal" && value === true) {
        return { ...r, principal: r.id === repId };
      }
      if (r.id === repId) {
        return { ...r, [field]: value };
      }
      return r;
    });
    syncRepsWithCompany(next);
  };

  const handleAddRep = () => {
    const next: LegalRepresentative[] = [
      ...reps,
      {
        id: `rep-${Date.now()}`,
        nome: "",
        cpf: "",
        rg: "",
        cargo: "Sócio / Procurador",
        principal: reps.length === 0,
      },
    ];
    syncRepsWithCompany(next);
    onNotifyToast?.("Novo espaço de representante adicionado.", "info");
  };

  const handleRemoveRep = (repId: string) => {
    if (reps.length <= 1) {
      onNotifyToast?.("Mantenha ao menos um representante legal cadastrado.", "error");
      return;
    }
    const next = reps.filter((r) => r.id !== repId);
    syncRepsWithCompany(next);
  };

  const portalConnections = useMemo<CompanyPortalConnection[]>(
    () => company.portalConnections || [],
    [company.portalConnections]
  );

  const handleAddPortalConnection = (preset?: { portal: string; urlPortal: string }) => {
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `portal-${Date.now()}`;
    const newConn: CompanyPortalConnection = {
      id,
      portal: preset?.portal || "Compras.gov.br",
      ativo: true,
      tipoAutenticacao: "certificado_a1",
      operadorNome: company.representante || currentAuthUser.nome || "",
      cpfOperador: company.cpfRepresentante || "",
      validadeCertificado: "",
      urlPortal: preset?.urlPortal || "https://www.gov.br/compras",
      decrementoPadrao: 0.5,
      margemSegurancaPerc: 8,
      observacoes: "",
    };
    onUpdateCompany({ portalConnections: [...portalConnections, newConn] });
    onNotifyToast?.(`Conexão com ${newConn.portal} adicionada ao perfil da empresa.`, "success");
  };

  const handleUpdatePortalConnection = (
    connId: string,
    patch: Partial<CompanyPortalConnection>
  ) => {
    onUpdateCompany({
      portalConnections: portalConnections.map((c) => (c.id === connId ? { ...c, ...patch } : c)),
    });
  };

  const handleRemovePortalConnection = (connId: string) => {
    onUpdateCompany({
      portalConnections: portalConnections.filter((c) => c.id !== connId),
    });
    onNotifyToast?.("Conexão de portal removida.", "info");
  };

  const handleSignatureUpload = async (repId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingRepId(repId);
    try {
      const dataUrl = await processImageFile(file, 480, 160);
      handleUpdateRepField(repId, "assinaturaDataUrl", dataUrl);
      onNotifyToast?.("Assinatura digital anexada! Será exibida na Proposta Oficial PDF.");
    } catch (err) {
      onNotifyToast?.(
        err instanceof Error ? err.message : "Erro ao processar imagem da assinatura.",
        "error"
      );
    } finally {
      setUploadingRepId(null);
    }
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingLogo(true);
    try {
      const processedUrl = await processImageFile(file, 560, 260);
      onUpdateCompany({ logoUrl: processedUrl });
      onNotifyToast?.("Logotipo atualizado! Aplicado no sistema, login e PDFs.");
    } catch (err) {
      onNotifyToast?.(
        err instanceof Error ? err.message : "Falha ao processar a imagem da logo.",
        "error"
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveProfileEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProfile || !onUpdateSupabaseUserProfile) return;
    if (!editingProfile.nome.trim()) {
      onNotifyToast?.("Informe o nome do usuário.", "error");
      return;
    }
    setSavingProfileEdit(true);
    try {
      await onUpdateSupabaseUserProfile(editingProfile.id, {
        nome: editingProfile.nome,
        cargo: editingProfile.cargo,
        role: editingProfile.role,
      });
      setEditingProfile(null);
    } finally {
      setSavingProfileEdit(false);
    }
  };

  const resolvedTaxConfig = useMemo(
    () => resolveEffectiveTaxConfig(company, globalParams),
    [company, globalParams]
  );
  const [showTaxTableEditor, setShowTaxTableEditor] = useState(false);

  const commitTaxConfig = (nextTax: CompanyTaxConfig) => {
    const stamped: CompanyTaxConfig = {
      ...nextTax,
      atualizadoEm: new Date().toISOString(),
    };
    const nextRegimeLabel =
      stamped.regime === "Simples Nacional"
        ? `Simples Nacional (${stamped.simplesAnexo} • Faixa ${stamped.simplesFaixa})`
        : stamped.regime;
    onUpdateCompany({
      ufOrigem: stamped.ufOrigem,
      regimeTributario: nextRegimeLabel,
      taxConfig: stamped,
    });
    onUpdateGlobalParams?.({
      regimeTributario: nextRegimeLabel,
      taxConfig: stamped,
    });
  };

  const persistTaxConfigToSupabase = async (cfg: CompanyTaxConfig) => {
    const client = getSupabaseClient();
    if (!client || !activeEmpresaId) return;
    try {
      await client.from("empresa_config_tributaria").upsert({
        empresa_id: activeEmpresaId,
        regime_tributario: cfg.regime,
        simples_anexo: cfg.simplesAnexo,
        simples_faixa: cfg.simplesFaixa,
        uf_origem: cfg.ufOrigem,
        tabela_aliquotas: cfg.tabelaAliquotas,
        atualizado_por: currentAuthUser.nome,
        atualizado_em: new Date().toISOString(),
      });
    } catch {
      // Fallback local já salvo em globalParams e company
    }
  };

  const effectiveRegime =
    globalParams?.regimeTributario || company.regimeTributario || "Simples Nacional (Anexo I - Comércio)";
  const effectiveImposto = globalParams?.defaultImposto ?? 6.5;
  const effectiveMargem = globalParams?.defaultMargem ?? 18;
  const effectiveCustoFixo = globalParams?.custoFixoPerc ?? company.custoFixoPerc ?? 2.5;
  const bdiTotalEstimado = effectiveImposto + effectiveMargem + effectiveCustoFixo;

  const filteredAuditLogs = useMemo(() => {
    const term = auditSearch.trim().toLowerCase();
    const list = auditLogs.slice(0, 80);
    if (!term) return list;
    return list.filter(
      (log) =>
        log.user.toLowerCase().includes(term) ||
        log.process.toLowerCase().includes(term) ||
        log.action.toLowerCase().includes(term)
    );
  }, [auditLogs, auditSearch]);

  const subTabs: Array<{ id: CompanySubTab; label: string; icon: typeof Building2 }> = [
    { id: "dados-representantes", label: "1. Empresa & Representantes", icon: Building2 },
    { id: "tributos-bdi", label: "2. Parâmetros Tributários & BDI", icon: Calculator },
    { id: "dossie-habilitacao", label: "3. Dossiê & Atestados Técnicos", icon: FolderCheck },
    { id: "equipe-auditoria", label: "4. Equipe, Senha & Auditoria", icon: Users },
  ];

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
          Governança Corporativa • NEXLIC
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Empresa, Tributação, Dossiê & Equipe (RBAC)
        </h1>
        <p className="text-sm text-slate-600">
          Central de governança com dados oficiais, assinatura dos sócios, BDI padrão, acervo de
          habilitação e controle de acessos Supabase.
        </p>
      </div>

      {/* BARRA DE 4 SUB-ABAS */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200/90 shadow-xs">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                isActive
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? "text-[#00D4AA]" : "text-slate-500"}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1: DADOS DA EMPRESA & REPRESENTANTES */}
      {subTab === "dados-representantes" && (
        <div className="space-y-6">
          {/* MULTIEMPRESA: SELETOR DE EMPRESA ATIVA & CADASTRO (ADMIN) */}
          {(empresas.length > 0 || (activeRole === "admin" && onCreateEmpresa)) && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#0077FF]" />
                    <h2 className="text-sm font-bold text-slate-900">
                      Ambiente Multiempresa (tenant Supabase)
                    </h2>
                    {activeEmpresaId && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                        ID: {activeEmpresaId.slice(0, 8)}...
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    Alterne a empresa ativa para isolar licitações, financeiro, estoque, fornecedores
                    e configurações por <code className="font-mono">empresa_id</code>.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {empresas.length > 0 && onSwitchEmpresa && (
                    <select
                      aria-label="Selecionar empresa ativa"
                      disabled={switchingEmpresa}
                      value={activeEmpresaId || empresas[0]?.id || ""}
                      onChange={async (e) => {
                        const nextId = e.target.value;
                        if (!nextId || nextId === activeEmpresaId) return;
                        setSwitchingEmpresa(true);
                        try {
                          await onSwitchEmpresa(nextId);
                        } finally {
                          setSwitchingEmpresa(false);
                        }
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                    >
                      {empresas.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.nome}
                          {emp.cnpj ? ` • ${emp.cnpj}` : ""}
                        </option>
                      ))}
                    </select>
                  )}

                  {activeRole === "admin" && onCreateEmpresa && (
                    <button
                      type="button"
                      onClick={() => setNewEmpresaOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer transition"
                    >
                      {newEmpresaOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      {newEmpresaOpen ? "Fechar" : "Nova Empresa"}
                    </button>
                  )}
                </div>
              </div>

              {newEmpresaOpen && activeRole === "admin" && onCreateEmpresa && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newEmpresaNome.trim()) {
                      onNotifyToast?.("Informe o nome fantasia da nova empresa.", "error");
                      return;
                    }
                    setCreatingEmpresa(true);
                    try {
                      const created = await onCreateEmpresa({
                        nome: newEmpresaNome.trim(),
                        razaoSocial: newEmpresaRazao.trim() || undefined,
                        cnpj: newEmpresaCnpj.trim() || undefined,
                      });
                      setNewEmpresaNome("");
                      setNewEmpresaRazao("");
                      setNewEmpresaCnpj("");
                      setNewEmpresaOpen(false);
                      if (onSwitchEmpresa && created?.id) {
                        await onSwitchEmpresa(created.id);
                      }
                    } catch (err) {
                      onNotifyToast?.(
                        err instanceof Error ? err.message : "Erro ao cadastrar nova empresa.",
                        "error"
                      );
                    } finally {
                      setCreatingEmpresa(false);
                    }
                  }}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs"
                >
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Nome Fantasia *</label>
                    <input
                      type="text"
                      required
                      value={newEmpresaNome}
                      onChange={(e) => setNewEmpresaNome(e.target.value)}
                      placeholder="Ex.: Filial Salvador"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Razão Social</label>
                    <input
                      type="text"
                      value={newEmpresaRazao}
                      onChange={(e) => setNewEmpresaRazao(e.target.value)}
                      placeholder="Opcional"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">CNPJ</label>
                    <input
                      type="text"
                      value={newEmpresaCnpj}
                      onChange={(e) => setNewEmpresaCnpj(e.target.value)}
                      placeholder="00.000.000/0001-00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={creatingEmpresa}
                    className="px-4 py-2 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {creatingEmpresa ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {creatingEmpresa ? "Criando..." : "Criar e Ativar"}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* LOGOTIPO DA EMPRESA */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <div className="bg-[#041128] p-3.5 rounded-xl border border-[#132D5E] inline-flex items-center justify-center shrink-0">
                <BrandLogo
                  logoUrl={company.logoUrl}
                  companyName={company.nomeFantasia || company.razaoSocial}
                  surface="dark"
                />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900">
                  Logotipo Oficial da Empresa
                </h2>
                <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                  Exibida na tela de acesso, no menu lateral e no cabeçalho das Propostas
                  Comerciais, Declarações da Lei 14.133/2021 e Relatórios em PDF.
                </p>
                <p className="text-[11px] font-semibold text-slate-500">
                  {company.logoUrl
                    ? "Status: Logotipo personalizado salvo no perfil da empresa."
                    : "Status: Utilizando identidade visual padrão NEXLIC."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer transition">
                <ImagePlus className="w-4 h-4" />
                <span>{uploadingLogo ? "Processando..." : "Enviar Nova Logo"}</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.svg,.webp,image/png,image/jpeg,image/svg+xml,image/webp"
                  disabled={uploadingLogo}
                  onChange={(e) => void handleLogoUpload(e)}
                  className="hidden"
                />
              </label>

              {company.logoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateCompany({ logoUrl: "" });
                    onNotifyToast?.("Logotipo padrão NEXLIC restaurado.", "info");
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restaurar Padrão
                </button>
              )}
            </div>
          </div>

          {/* DADOS CADASTRAIS E BANCÁRIOS */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Dados Cadastrais, Fiscais & Bancários (Empenho)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Razão Social</label>
                <input
                  type="text"
                  value={company.razaoSocial}
                  onChange={(e) => onUpdateCompany({ razaoSocial: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Nome Fantasia</label>
                <input
                  type="text"
                  value={company.nomeFantasia}
                  onChange={(e) => onUpdateCompany({ nomeFantasia: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">CNPJ</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={company.cnpj}
                    onChange={(e) => onUpdateCompany({ cnpj: e.target.value })}
                    placeholder="00.000.000/0001-00"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                  {onLookupCnpj && (
                    <button
                      type="button"
                      disabled={lookingUpCompanyCnpj}
                      onClick={async () => {
                        setLookingUpCompanyCnpj(true);
                        try {
                          const data = await onLookupCnpj(company.cnpj);
                          if (!data) return;
                          const addrParts = [
                            data.logradouro,
                            data.numero,
                            data.bairro,
                            data.municipio ? `${data.municipio}/${data.uf || ""}` : data.uf,
                            data.cep ? `CEP ${data.cep}` : "",
                          ].filter(Boolean);
                          onUpdateCompany({
                            cnpj: data.cnpj || company.cnpj,
                            razaoSocial: data.razaoSocial || company.razaoSocial,
                            nomeFantasia: data.nomeFantasia || company.nomeFantasia,
                            endereco: addrParts.length > 0 ? addrParts.join(", ") : company.endereco,
                            email: data.email || company.email,
                            telefone: data.telefone || company.telefone,
                            enquadramento:
                              data.mei === true
                                ? "MEI"
                                : data.porte || company.enquadramento,
                          });
                        } finally {
                          setLookingUpCompanyCnpj(false);
                        }
                      }}
                      title="Consultar e preencher dados pela Receita Federal"
                      className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#005FCC] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {lookingUpCompanyCnpj ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Globe className="w-3.5 h-3.5" />
                      )}
                      {lookingUpCompanyCnpj ? "Buscando..." : "Consultar"}
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Inscrição Estadual (IE)</label>
                <input
                  type="text"
                  value={company.ie}
                  onChange={(e) => onUpdateCompany({ ie: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Inscrição Municipal (IM)</label>
                <input
                  type="text"
                  value={company.im}
                  onChange={(e) => onUpdateCompany({ im: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Enquadramento ME / EPP</label>
                <input
                  type="text"
                  value={company.enquadramento}
                  onChange={(e) => onUpdateCompany({ enquadramento: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Endereço Completo</label>
                <input
                  type="text"
                  value={company.endereco}
                  onChange={(e) => onUpdateCompany({ endereco: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">E-mail Corporativo</label>
                <input
                  type="email"
                  value={company.email}
                  onChange={(e) => onUpdateCompany({ email: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Telefone Fixo</label>
                <input
                  type="text"
                  value={company.telefone}
                  onChange={(e) => onUpdateCompany({ telefone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">WhatsApp de Alertas</label>
                <input
                  type="text"
                  value={company.whatsapp}
                  onChange={(e) => onUpdateCompany({ whatsapp: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Chave PIX (Recebimento)</label>
                <input
                  type="text"
                  value={company.pix}
                  onChange={(e) => onUpdateCompany({ pix: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Banco</label>
                <input
                  type="text"
                  value={company.banco}
                  onChange={(e) => onUpdateCompany({ banco: e.target.value })}
                  placeholder="Ex: Banco Inter / Banco do Brasil"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Agência</label>
                <input
                  type="text"
                  value={company.agencia}
                  onChange={(e) => onUpdateCompany({ agencia: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Conta Corrente</label>
                <input
                  type="text"
                  value={company.conta}
                  onChange={(e) => onUpdateCompany({ conta: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
            </div>
          </div>

          {/* SÓCIOS E REPRESENTANTES LEGAIS + ASSINATURA DIGITAL */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0077FF] flex items-center justify-center shrink-0">
                  <FileSignature className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Sócios & Representantes Legais (Assinatura em PDF)
                  </h2>
                  <p className="text-xs text-slate-500">
                    O representante marcado como <strong>Principal</strong> preenche automaticamente
                    as Propostas Comerciais e Declarações Unificadas da Lei 14.133/2021.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleAddRep}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Adicionar Sócio / Representante
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {reps.map((rep) => (
                <div
                  key={rep.id}
                  className={`p-4 rounded-xl border space-y-3 text-xs ${
                    rep.principal
                      ? "border-blue-300 bg-blue-50/40"
                      : "border-slate-200 bg-slate-50/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                      <input
                        type="radio"
                        name="principal-rep"
                        checked={Boolean(rep.principal)}
                        onChange={() => handleUpdateRepField(rep.id, "principal", true)}
                        className="accent-[#0077FF]"
                      />
                      <span>
                        {rep.principal ? "Representante Principal (Assina PDF)" : "Definir como Principal"}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRemoveRep(rep.id)}
                      className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                      title="Remover representante"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">Nome Completo</label>
                      <input
                        type="text"
                        value={rep.nome}
                        onChange={(e) => handleUpdateRepField(rep.id, "nome", e.target.value)}
                        placeholder="Ex: Marcleidson Cruz"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">Cargo / Função</label>
                      <input
                        type="text"
                        value={rep.cargo}
                        onChange={(e) => handleUpdateRepField(rep.id, "cargo", e.target.value)}
                        placeholder="Sócio-Administrador"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">CPF</label>
                      <input
                        type="text"
                        value={rep.cpf}
                        onChange={(e) => handleUpdateRepField(rep.id, "cpf", e.target.value)}
                        placeholder="000.000.000-00"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">RG / Órgão</label>
                      <input
                        type="text"
                        value={rep.rg || ""}
                        onChange={(e) => handleUpdateRepField(rep.id, "rg", e.target.value)}
                        placeholder="SSP/BA"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                      />
                    </div>
                  </div>

                  {/* ASSINATURA DIGITAL */}
                  <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {rep.assinaturaDataUrl ? (
                        <div className="h-12 px-3 rounded-lg bg-white border border-slate-200 flex items-center justify-center">
                          <img
                            src={rep.assinaturaDataUrl}
                            alt={`Assinatura ${rep.nome}`}
                            className="max-h-10 object-contain"
                          />
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Sem assinatura digital anexada (PNG/JPG fundo transparente recomendado).
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 font-bold text-slate-700 cursor-pointer">
                        <FileSignature className="w-3.5 h-3.5 text-[#0077FF]" />
                        <span>
                          {uploadingRepId === rep.id
                            ? "Processando..."
                            : rep.assinaturaDataUrl
                              ? "Trocar Assinatura"
                              : "Anexar Assinatura"}
                        </span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          disabled={uploadingRepId !== null}
                          onChange={(e) => void handleSignatureUpload(rep.id, e)}
                          className="hidden"
                        />
                      </label>
                      {rep.assinaturaDataUrl && (
                        <button
                          type="button"
                          onClick={() => handleUpdateRepField(rep.id, "assinaturaDataUrl", "")}
                          className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* CONEXÃO COM PORTAIS DE LICITAÇÃO */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#0077FF]" /> Conexão com Portais de Licitação
                </h2>
                <p className="text-xs text-slate-500">
                  Cadastre os portais onde a empresa opera, o preposto/operador autorizado, tipo de
                  autenticação e parâmetros padrão de lance para a Sala de Disputa e Chat com o Pregoeiro.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleAddPortalConnection()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Adicionar Portal
              </button>
            </div>

            {/* Atalhos rápidos dos 5 portais */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-bold text-slate-500 mr-1">Adicionar rápido:</span>
              {[
                { portal: "Compras.gov.br", urlPortal: "https://www.gov.br/compras" },
                { portal: "BLL Compras", urlPortal: "https://bllcompras.com" },
                { portal: "BNC", urlPortal: "https://bnc.org.br" },
                { portal: "Licitanet", urlPortal: "https://licitanet.com.br" },
                {
                  portal: "Portal de Compras Públicas",
                  urlPortal: "https://www.portaldecompraspublicas.com.br",
                },
              ].map((preset) => {
                const exists = portalConnections.some(
                  (c) => c.portal.toLowerCase() === preset.portal.toLowerCase()
                );
                return (
                  <button
                    key={preset.portal}
                    type="button"
                    disabled={exists}
                    onClick={() => handleAddPortalConnection(preset)}
                    className={`px-2.5 py-1 rounded-lg border font-bold transition ${
                      exists
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700 cursor-default"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-blue-50 hover:border-blue-300 cursor-pointer"
                    }`}
                  >
                    {exists ? `✓ ${preset.portal}` : `+ ${preset.portal}`}
                  </button>
                );
              })}
            </div>

            {portalConnections.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Nenhum portal configurado ainda. Use os botões acima para vincular{" "}
                <strong>Compras.gov.br</strong>, <strong>BLL</strong>, <strong>BNC</strong>,{" "}
                <strong>Licitanet</strong> ou <strong>Portal de Compras Públicas</strong>.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {portalConnections.map((conn) => (
                  <div
                    key={conn.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Link2 className="w-3.5 h-3.5 text-[#005FCC] shrink-0" />
                        <input
                          type="text"
                          value={conn.portal}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, { portal: e.target.value })
                          }
                          placeholder="Nome do Portal"
                          className="font-bold text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-300 w-44"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={conn.ativo}
                            onChange={(e) =>
                              handleUpdatePortalConnection(conn.id, { ativo: e.target.checked })
                            }
                            className="rounded border-slate-300 text-[#0077FF]"
                          />
                          <span className={conn.ativo ? "text-emerald-700" : "text-slate-500"}>
                            {conn.ativo ? "Ativo" : "Inativo"}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemovePortalConnection(conn.id)}
                          className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                          title="Remover conexão do portal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">
                          Operador / Preposto
                        </label>
                        <input
                          type="text"
                          value={conn.operadorNome}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, { operadorNome: e.target.value })
                          }
                          placeholder="Nome do operador na disputa"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">
                          Autenticação
                        </label>
                        <select
                          value={conn.tipoAutenticacao}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, {
                              tipoAutenticacao: e.target.value as PortalAuthType,
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          <option value="certificado_a1">Certificado Digital A1</option>
                          <option value="certificado_a3">Certificado Token A3</option>
                          <option value="govbr_senha">Gov.br (Prata/Ouro)</option>
                          <option value="acesso_portal">Usuário & Senha do Portal</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">
                          Validade do Certificado / Acesso
                        </label>
                        <input
                          type="date"
                          value={conn.validadeCertificado || ""}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, {
                              validadeCertificado: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">
                          URL de Acesso Rápido
                        </label>
                        <input
                          type="url"
                          value={conn.urlPortal || ""}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, { urlPortal: e.target.value })
                          }
                          placeholder="https://..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">
                          Decremento Padrão (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={0.01}
                          value={conn.decrementoPadrao ?? 0.5}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, {
                              decrementoPadrao: Math.max(0.01, Number(e.target.value) || 0.01),
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">
                          Margem de Segurança (%)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={60}
                          value={conn.margemSegurancaPerc ?? 8}
                          onChange={(e) =>
                            handleUpdatePortalConnection(conn.id, {
                              margemSegurancaPerc: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 2: PARÂMETROS TRIBUTÁRIOS & BDI */}
      {subTab === "tributos-bdi" && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0077FF] flex items-center justify-center shrink-0">
                <Calculator className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Parâmetros Tributários, Custo Fixo & Margem BDI Padrão
                </h2>
                <p className="text-xs text-slate-500">
                  Valores aplicados automaticamente no motor tributário, sala de lances e aderência do Radar.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowTaxTableEditor((prev) => !prev)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
            >
              {showTaxTableEditor
                ? "Ocultar Tabela de Alíquotas"
                : "Editar Tabela de Alíquotas (Contador)"}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-extrabold">Aviso de Validação Contábil Obrigatória</strong>
              <p className="mt-0.5 leading-relaxed">
                {resolvedTaxConfig.tabelaAliquotas.notaValidacaoContador || CONTADOR_VALIDATION_NOTICE}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Regime Tributário (Motor Fiscal)
              </label>
              <select
                value={resolvedTaxConfig.regime}
                onChange={(e) => {
                  const regime = e.target.value as TaxRegimeType;
                  commitTaxConfig({ ...resolvedTaxConfig, regime });
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="Simples Nacional">Simples Nacional</option>
                <option value="Lucro Presumido">Lucro Presumido</option>
                <option value="Lucro Real">Lucro Real</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                UF de Origem da Empresa
              </label>
              <select
                value={resolvedTaxConfig.ufOrigem}
                onChange={(e) =>
                  commitTaxConfig({ ...resolvedTaxConfig, ufOrigem: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-bold"
              >
                {BRAZIL_UF_LIST.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf} (ICMS interno {resolvedTaxConfig.tabelaAliquotas.icmsInternoPorUf[uf] ?? 18}%)
                  </option>
                ))}
              </select>
            </div>

            {resolvedTaxConfig.regime === "Simples Nacional" ? (
              <>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Anexo do Simples Nacional
                  </label>
                  <select
                    value={resolvedTaxConfig.simplesAnexo}
                    onChange={(e) =>
                      commitTaxConfig({
                        ...resolvedTaxConfig,
                        simplesAnexo: e.target.value as SimplesAnexo,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
                  >
                    <option value="Anexo I">Anexo I (Comércio)</option>
                    <option value="Anexo II">Anexo II (Indústria)</option>
                    <option value="Anexo III">Anexo III (Serviços)</option>
                    <option value="Anexo IV">Anexo IV (Serviços c/ CPP)</option>
                    <option value="Anexo V">Anexo V (Serviços Técnicos)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Faixa de Faturamento (1 a 6)
                  </label>
                  <select
                    value={resolvedTaxConfig.simplesFaixa}
                    onChange={(e) =>
                      commitTaxConfig({
                        ...resolvedTaxConfig,
                        simplesFaixa: Number(e.target.value) as SimplesFaixa,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-bold tabular-nums"
                  >
                    {([1, 2, 3, 4, 5, 6] as SimplesFaixa[]).map((fx) => {
                      const rate =
                        resolvedTaxConfig.tabelaAliquotas.simplesNacional[
                          resolvedTaxConfig.simplesAnexo
                        ]?.[fx] ?? 0;
                      return (
                        <option key={fx} value={fx}>
                          Faixa {fx} ({rate.toFixed(2)}% DAS editável)
                        </option>
                      );
                    })}
                  </select>
                </div>
              </>
            ) : (
              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Enquadramento / Descrição Fiscal
                </label>
                <input
                  type="text"
                  value={effectiveRegime}
                  onChange={(e) => {
                    onUpdateCompany({ regimeTributario: e.target.value });
                    onUpdateGlobalParams?.({ regimeTributario: e.target.value });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-semibold"
                />
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Alíquota de Imposto Padrão (%)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={45}
                value={effectiveImposto}
                onChange={(e) =>
                  onUpdateGlobalParams?.({ defaultImposto: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Margem Líquida Mínima (%)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={70}
                value={effectiveMargem}
                onChange={(e) =>
                  onUpdateGlobalParams?.({ defaultMargem: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Rateio de Custo Fixo / Adm (%)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={30}
                value={effectiveCustoFixo}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  onUpdateCompany({ custoFixoPerc: val });
                  onUpdateGlobalParams?.({ custoFixoPerc: val });
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Prazo Cancelamento NF-e (h)
              </label>
              <input
                type="number"
                step="1"
                min={1}
                max={720}
                value={globalParams?.nfeCancelamentoPrazoHoras ?? 24}
                onChange={(e) => {
                  const hrs = Math.max(1, Math.min(720, Number(e.target.value) || 24));
                  onUpdateGlobalParams?.({ nfeCancelamentoPrazoHoras: hrs });
                }}
                title="Prazo limite para cancelamento da NF-e na UF do emitente (padrão SEFAZ: 24 horas)"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Alerta Amarelo de Margem (%)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={40}
                value={globalParams?.alertaMargemMinimaPerc ?? 8}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(40, Number(e.target.value) || 0));
                  onUpdateGlobalParams?.({ alertaMargemMinimaPerc: val });
                }}
                title="Itens ou lances com margem efetiva abaixo deste percentual exibem alerta Amarelo de atenção"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            {showTaxTableEditor && (
              <div className="md:col-span-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                      Tabela Editável de Alíquotas Tributárias (Configurável pelo Contador)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Nenhuma alíquota é travada no código. Ajuste os valores de acordo com o regime e UF da empresa.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      commitTaxConfig({
                        ...resolvedTaxConfig,
                        tabelaAliquotas: createDefaultTaxRateTable(),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    Restaurar Tabela Padrão
                  </button>
                </div>

                {/* Alíquotas do Anexo selecionado no Simples Nacional */}
                <div className="space-y-1.5">
                  <span className="block font-bold text-slate-700">
                    Simples Nacional — {resolvedTaxConfig.simplesAnexo} (Faixas 1 a 6 em %)
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                    {([1, 2, 3, 4, 5, 6] as SimplesFaixa[]).map((fx) => (
                      <div key={fx}>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          Faixa {fx} (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={40}
                          value={
                            resolvedTaxConfig.tabelaAliquotas.simplesNacional[
                              resolvedTaxConfig.simplesAnexo
                            ][fx]
                          }
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            const nextTable = {
                              ...resolvedTaxConfig.tabelaAliquotas,
                              simplesNacional: {
                                ...resolvedTaxConfig.tabelaAliquotas.simplesNacional,
                                [resolvedTaxConfig.simplesAnexo]: {
                                  ...resolvedTaxConfig.tabelaAliquotas.simplesNacional[
                                    resolvedTaxConfig.simplesAnexo
                                  ],
                                  [fx]: val,
                                },
                              },
                            };
                            commitTaxConfig({
                              ...resolvedTaxConfig,
                              tabelaAliquotas: nextTable,
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Lucro Presumido & Lucro Real */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                  <div className="space-y-2">
                    <span className="block font-bold text-slate-700">Lucro Presumido (%)</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          ["pisPerc", "PIS %"],
                          ["cofinsPerc", "COFINS %"],
                          ["irpjEfetivoPerc", "IRPJ Ef. %"],
                          ["csllEfetivoPerc", "CSLL Ef. %"],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                            {label}
                          </label>
                          <input
                            type="number"
                            step="0.05"
                            min={0}
                            value={resolvedTaxConfig.tabelaAliquotas.lucroPresumido[field]}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              commitTaxConfig({
                                ...resolvedTaxConfig,
                                tabelaAliquotas: {
                                  ...resolvedTaxConfig.tabelaAliquotas,
                                  lucroPresumido: {
                                    ...resolvedTaxConfig.tabelaAliquotas.lucroPresumido,
                                    [field]: val,
                                  },
                                },
                              });
                            }}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="block font-bold text-slate-700">Lucro Real (%)</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          ["pisPerc", "PIS %"],
                          ["cofinsPerc", "COFINS %"],
                          ["creditoPisCofinsComprasPerc", "Créd. Compra %"],
                          ["irpjCsllEfetivoPerc", "IRPJ+CSLL %"],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                            {label}
                          </label>
                          <input
                            type="number"
                            step="0.05"
                            min={0}
                            value={resolvedTaxConfig.tabelaAliquotas.lucroReal[field]}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              commitTaxConfig({
                                ...resolvedTaxConfig,
                                tabelaAliquotas: {
                                  ...resolvedTaxConfig.tabelaAliquotas,
                                  lucroReal: {
                                    ...resolvedTaxConfig.tabelaAliquotas.lucroReal,
                                    [field]: val,
                                  },
                                },
                              });
                            }}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* ICMS, DIFAL, ST, ISS e Comissão */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      ICMS Interno {resolvedTaxConfig.ufOrigem} (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={35}
                      value={
                        resolvedTaxConfig.tabelaAliquotas.icmsInternoPorUf[
                          resolvedTaxConfig.ufOrigem
                        ] ?? 18
                      }
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        commitTaxConfig({
                          ...resolvedTaxConfig,
                          tabelaAliquotas: {
                            ...resolvedTaxConfig.tabelaAliquotas,
                            icmsInternoPorUf: {
                              ...resolvedTaxConfig.tabelaAliquotas.icmsInternoPorUf,
                              [resolvedTaxConfig.ufOrigem]: val,
                            },
                          },
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      Interest. S/SE→N/NE (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={
                        resolvedTaxConfig.tabelaAliquotas
                          .icmsInterestadualPadraoSulSudesteNorteNordeste
                      }
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        commitTaxConfig({
                          ...resolvedTaxConfig,
                          tabelaAliquotas: {
                            ...resolvedTaxConfig.tabelaAliquotas,
                            icmsInterestadualPadraoSulSudesteNorteNordeste: val,
                          },
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      Interest. Geral (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={resolvedTaxConfig.tabelaAliquotas.icmsInterestadualPadraoGeral}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        commitTaxConfig({
                          ...resolvedTaxConfig,
                          tabelaAliquotas: {
                            ...resolvedTaxConfig.tabelaAliquotas,
                            icmsInterestadualPadraoGeral: val,
                          },
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      MVA-ST Padrão (%)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min={0}
                      value={resolvedTaxConfig.tabelaAliquotas.mvaPadraoIcmsStPerc}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        commitTaxConfig({
                          ...resolvedTaxConfig,
                          tabelaAliquotas: {
                            ...resolvedTaxConfig.tabelaAliquotas,
                            mvaPadraoIcmsStPerc: val,
                          },
                        });
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      ISS / Comissão Padrão (%)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={10}
                        title="ISS Padrão (%)"
                        value={resolvedTaxConfig.tabelaAliquotas.issPadraoPerc}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          commitTaxConfig({
                            ...resolvedTaxConfig,
                            tabelaAliquotas: {
                              ...resolvedTaxConfig.tabelaAliquotas,
                              issPadraoPerc: val,
                            },
                          });
                        }}
                        className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                      />
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={25}
                        title="Comissão Padrão (%)"
                        value={resolvedTaxConfig.tabelaAliquotas.comissaoPadraoPerc}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          commitTaxConfig({
                            ...resolvedTaxConfig,
                            tabelaAliquotas: {
                              ...resolvedTaxConfig.tabelaAliquotas,
                              comissaoPadraoPerc: val,
                            },
                          });
                        }}
                        className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="md:col-span-4 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                  BDI Base Recomendado (Imposto + Margem + Fixo) • Origem {resolvedTaxConfig.ufOrigem}
                </p>
                <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                  {bdiTotalEstimado.toFixed(1)}%{" "}
                  <span className="text-xs font-medium text-slate-500">
                    sobre o preço de venda ({resolvedTaxConfig.regime})
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  commitTaxConfig(resolvedTaxConfig);
                  void persistTaxConfigToSupabase(resolvedTaxConfig);
                  onUpdateGlobalParams?.({
                    regimeTributario: effectiveRegime,
                    defaultImposto: effectiveImposto,
                    defaultMargem: effectiveMargem,
                    custoFixoPerc: effectiveCustoFixo,
                    nfeCancelamentoPrazoHoras: globalParams?.nfeCancelamentoPrazoHoras ?? 24,
                    alertaMargemMinimaPerc: globalParams?.alertaMargemMinimaPerc ?? 8,
                    taxConfig: resolvedTaxConfig,
                  });
                  onNotifyToast?.("Parâmetros tributários, tabela de alíquotas e BDI salvos!");
                }}
                className="px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
              >
                Salvar Parâmetros BDI & Tributação
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ABA 3: DOSSIÊ DE HABILITAÇÃO & ATESTADOS TÉCNICOS */}
      {subTab === "dossie-habilitacao" && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs">
          {onUpdateDocValidity && onAttachAndReadDoc && onDeleteDoc ? (
            <ComplianceDocsView
              compactEmbedded
              docs={complianceDocs}
              onUpdateValidity={onUpdateDocValidity}
              onUpdateEmission={onUpdateDocEmission}
              onUpdateCategory={onUpdateDocCategory}
              onAttachAndReadDoc={onAttachAndReadDoc}
              onDeleteDoc={onDeleteDoc}
              onDownloadStorageFile={onDownloadStorageFile}
              onPreviewStorageFile={onPreviewStorageFile}
            />
          ) : (
            <p className="text-xs text-slate-500">
              Módulo de documentos disponível na aba Documentos & Habilitação.
            </p>
          )}
        </div>
      )}

      {/* ABA 4: EQUIPE, CARGOS VAGOS, SENHA, SUPABASE & AUDITORIA */}
      {subTab === "equipe-auditoria" && (
        <div className="space-y-6">
          {/* MINHA CONTA — ALTERAR PRÓPRIA SENHA */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0077FF] flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Minha Conta • Alterar Senha
                  </h3>
                  <p className="text-xs text-slate-500">
                    Usuário logado:{" "}
                    <strong className="text-slate-700">
                      {currentAuthUser.nome} ({supabaseUserEmail || currentAuthUser.email})
                    </strong>
                  </p>
                </div>
              </div>
            </div>

            {!supabaseConnected ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Entre com sua conta Supabase para atualizar sua senha diretamente na nuvem.
                </span>
                {onOpenSupabaseAuth && (
                  <button
                    type="button"
                    onClick={onOpenSupabaseAuth}
                    className="px-3 py-1.5 rounded-lg bg-[#041128] text-white font-bold cursor-pointer"
                  >
                    Entrar no Supabase
                  </button>
                )}
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPasswordStatusMsg(null);
                  if (newPassword.length < 6) {
                    setPasswordStatusMsg({
                      type: "error",
                      text: "A nova senha deve ter pelo menos 6 caracteres.",
                    });
                    return;
                  }
                  if (newPassword !== confirmPassword) {
                    setPasswordStatusMsg({
                      type: "error",
                      text: "A confirmação não confere com a nova senha digitada.",
                    });
                    return;
                  }
                  if (!onUpdateOwnPassword) return;
                  setUpdatingPassword(true);
                  try {
                    await onUpdateOwnPassword(newPassword);
                    setNewPassword("");
                    setConfirmPassword("");
                    setPasswordStatusMsg({
                      type: "success",
                      text: "Senha atualizada no Supabase com sucesso!",
                    });
                  } catch (err) {
                    setPasswordStatusMsg({
                      type: "error",
                      text:
                        err instanceof Error
                          ? err.message
                          : "Não foi possível atualizar a senha no Supabase.",
                    });
                  } finally {
                    setUpdatingPassword(false);
                  }
                }}
                className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs"
              >
                <div className="md:col-span-4">
                  <label className="block font-bold text-slate-600 mb-1">Nova Senha *</label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="Mínimo 6 caracteres"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Mostrar ou ocultar senha"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="md:col-span-4">
                  <label className="block font-bold text-slate-600 mb-1">
                    Confirmar Nova Senha *
                  </label>
                  <input
                    type={showNewPassword ? "text" : "password"}
                    required
                    minLength={6}
                    placeholder="Repita a nova senha"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>

                <div className="md:col-span-4">
                  <button
                    type="submit"
                    disabled={updatingPassword}
                    className="w-full md:w-auto px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {updatingPassword ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5" />
                    )}
                    {updatingPassword ? "Atualizando..." : "Salvar Nova Senha"}
                  </button>
                </div>

                {passwordStatusMsg && (
                  <div
                    className={`md:col-span-12 p-3 rounded-xl border text-xs font-semibold ${
                      passwordStatusMsg.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : "bg-rose-50 border-rose-200 text-rose-800"
                    }`}
                  >
                    {passwordStatusMsg.text}
                  </div>
                )}
              </form>
            )}

            {onToggleDailyDigestEnabled && (
              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-slate-800">
                    Resumo Diário no 1º Login do Dia
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Exibe automaticamente sessões de hoje/amanhã, certidões vencendo, tarefas e
                    oportunidades ao entrar.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dailyDigestEnabled}
                    onChange={(e) => onToggleDailyDigestEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-[#0077FF]"
                  />
                  {dailyDigestEnabled ? "Ativado" : "Desativado"}
                </label>
              </div>
            )}
          </div>

          {/* GESTÃO DE USUÁRIOS & CARGOS (SUPABASE perfis_usuarios) */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0077FF]" />
                  <h3 className="text-base font-bold text-slate-900">
                    Controle de Acesso & Cargos (Supabase • perfis_usuarios)
                  </h3>
                  {supabaseConnected && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800">
                      {supabaseProfiles.filter((p) => p.ativo === true).length} ativo(s) /{" "}
                      {supabaseProfiles.length} registro(s)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gerencie os perfis autenticados no Supabase. Usuários marcados como{" "}
                  <strong>Vago / Inativo</strong> têm o login bloqueado automaticamente.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {supabaseConnected && onRefreshSupabaseProfiles && (
                  <button
                    type="button"
                    disabled={loadingSupabaseProfiles}
                    onClick={() => void onRefreshSupabaseProfiles()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#0077FF] ${
                        loadingSupabaseProfiles ? "animate-spin" : ""
                      }`}
                    />
                    {loadingSupabaseProfiles ? "Carregando..." : "Atualizar Lista"}
                  </button>
                )}
              </div>
            </div>

            {!supabaseConnected ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                <span>
                  Conecte-se com sua conta Supabase para visualizar todos os registros de{" "}
                  <code className="font-mono font-bold">perfis_usuarios</code> e alternar status{" "}
                  <strong>Ativo</strong> / <strong>Vago / Inativo</strong>.
                </span>
                {onOpenSupabaseAuth && (
                  <button
                    type="button"
                    onClick={onOpenSupabaseAuth}
                    className="px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                  >
                    Entrar no Supabase
                  </button>
                )}
              </div>
            ) : loadingSupabaseProfiles && supabaseProfiles.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#0077FF]" />
                Consultando tabela perfis_usuarios no Supabase...
              </div>
            ) : supabaseProfiles.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
                Nenhum registro retornado na tabela{" "}
                <code className="font-mono font-bold">perfis_usuarios</code>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[820px]">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="p-3">Nome</th>
                      <th className="p-3">Cargo</th>
                      <th className="p-3">Perfil</th>
                      <th className="p-3">E-mail</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Criado em</th>
                      <th className="p-3">Último Acesso</th>
                      <th className="p-3 text-right">Ação do Administrador</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {supabaseProfiles.map((u) => {
                      const isAtivo = u.ativo === true;
                      const isSelf = u.id === currentAuthUser.id;
                      const isUpdating = togglingUserId === u.id;
                      const shortRole =
                        u.role === "admin"
                          ? "Admin"
                          : u.role === "financeiro"
                            ? "Financeiro"
                            : "Técnico";
                      const roleBadgeStyle =
                        u.role === "admin"
                          ? "bg-[#041128] text-white"
                          : u.role === "financeiro"
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-blue-50 text-[#0062D6] border border-blue-200";
                      const formatStamp = (iso?: string) => {
                        if (!iso) return "—";
                        const d = new Date(iso);
                        return Number.isFinite(d.getTime())
                          ? d.toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—";
                      };

                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="p-3 font-bold text-slate-900">
                            {u.nome}
                            {isSelf && (
                              <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-[#0062D6] border border-blue-200">
                                Você
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-slate-700">{u.cargo || "-"}</td>
                          <td className="p-3">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-md text-[11px] font-bold ${roleBadgeStyle}`}
                            >
                              {shortRole}
                            </span>
                          </td>
                          <td className="p-3 text-slate-600">{u.email || "-"}</td>
                          <td className="p-3">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                                isAtivo
                                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                  : "bg-rose-50 text-rose-800 border border-rose-200"
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isAtivo ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                              />
                              {isAtivo ? "Ativo" : "Vago / Inativo"}
                            </span>
                          </td>
                          <td className="p-3 text-slate-500 tabular-nums whitespace-nowrap">
                            {formatStamp(u.createdAt)}
                          </td>
                          <td className="p-3 text-slate-500 tabular-nums whitespace-nowrap">
                            {formatStamp(u.ultimoAcesso)}
                          </td>
                          <td className="p-3 text-right">
                            {activeRole === "admin" ? (
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {onUpdateSupabaseUserProfile && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingProfile({
                                        id: u.id,
                                        email: u.email,
                                        nome: u.nome,
                                        cargo: u.cargo || "",
                                        role: u.role,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer"
                                    title="Editar nome, cargo e perfil no Supabase"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-[#0077FF]" />
                                    Editar
                                  </button>
                                )}
                                {onToggleSupabaseUserAtivo && (
                                  <button
                                    type="button"
                                    disabled={isUpdating || (isSelf && isAtivo)}
                                    title={
                                      isSelf && isAtivo
                                        ? "Você não pode inativar o próprio usuário logado."
                                        : isAtivo
                                          ? "Alterar status para Vago / Inativo no Supabase"
                                          : "Ativar acesso deste usuário no Supabase"
                                    }
                                    onClick={async () => {
                                      setTogglingUserId(u.id);
                                      try {
                                        await onToggleSupabaseUserAtivo(u.id, isAtivo);
                                      } finally {
                                        setTogglingUserId(null);
                                      }
                                    }}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-50 cursor-pointer ${
                                      isAtivo
                                        ? "bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200"
                                        : "bg-emerald-600 hover:bg-emerald-700 text-white"
                                    }`}
                                  >
                                    {isUpdating ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : isAtivo ? (
                                      <UserX className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserCheck className="w-3.5 h-3.5" />
                                    )}
                                    {isUpdating
                                      ? "Salvando..."
                                      : isAtivo
                                        ? "Marcar Vago / Inativo"
                                        : "Ativar Usuário"}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-semibold">
                                Somente Admin
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 flex items-start gap-3 text-xs text-sky-950">
              <Info className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <p className="font-bold text-slate-900">
                  Como cadastrar novos logins (Gestor Financeiro, Técnico ou Sócios):
                </p>
                <p className="text-slate-700">
                  Não existem senhas padrão, PINs fixos ou acesso sem autenticação no sistema.
                  Para criar um novo acesso, cadastre o e-mail no painel do Supabase em{" "}
                  <strong>Authentication &gt; Users</strong> (enviando convite/definição de senha) e
                  vincule o perfil em <code className="font-mono font-bold">perfis_usuarios</code>.
                </p>
              </div>
            </div>
          </div>

          {/* CONFIGURAÇÃO SUPABASE (NUVEM & TEMPO REAL) */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    supabaseConnected
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      Supabase • Banco em Nuvem, Realtime & Storage
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        supabaseConnected
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {supabaseConnected
                        ? "Nuvem Conectada (Tempo Real)"
                        : "Modo Local / Aguardando Supabase"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {supabaseConnected && supabaseUserEmail
                      ? `Autenticado como ${supabaseUserEmail} • Tabelas: licitacoes, estoque_itens, notas_fiscais, garantias_vendas, auditoria_logs • Bucket: documentos-nfs`
                      : "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para sincronizar licitações, estoque, NFs, garantias e arquivos em tempo real."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSql((prev) => !prev)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {showSql ? "Ocultar SQL" : "SQL das Tabelas & Bucket"}
                </button>
                {onOpenSupabaseAuth && (
                  <button
                    type="button"
                    onClick={onOpenSupabaseAuth}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5 text-[#00D4AA]" />
                    {supabaseConnected ? "Trocar Conta Supabase" : "Entrar no Supabase"}
                  </button>
                )}
                {supabaseConnected && onSyncLocalToSupabase && (
                  <button
                    type="button"
                    disabled={syncingSupabase}
                    onClick={async () => {
                      setSyncingSupabase(true);
                      try {
                        await onSyncLocalToSupabase();
                      } finally {
                        setSyncingSupabase(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    {syncingSupabase ? "Enviando..." : "Enviar Base Local → Supabase"}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs">
              <div className="md:col-span-5">
                <label className="block font-bold text-slate-600 mb-1">VITE_SUPABASE_URL</label>
                <input
                  type="url"
                  placeholder="https://seu-projeto.supabase.co"
                  value={sbUrl}
                  onChange={(e) => setSbUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div className="md:col-span-5">
                <label className="block font-bold text-slate-600 mb-1">VITE_SUPABASE_ANON_KEY</label>
                <input
                  type="password"
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  value={sbKey}
                  onChange={(e) => setSbKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>
              <div className="md:col-span-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      saveSupabaseConfig(sbUrl, sbKey);
                      onNotifyToast?.("Configuração Supabase salva! Faça login para sincronizar.");
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : "Erro ao salvar URL/Key.";
                      if (msg.includes("chave SECRETA")) {
                        setSbKey("");
                      }
                      onNotifyToast?.(msg, "error");
                    }
                  }}
                  className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  Salvar
                </button>
                {getSupabaseConfig().source === "local" && (
                  <button
                    type="button"
                    onClick={() => {
                      clearSupabaseConfig();
                      setSbUrl("");
                      setSbKey("");
                      onNotifyToast?.("Credenciais locais removidas.", "info");
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 font-bold cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
              </div>
            </div>

            {showSql && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Execute este script no SQL Editor do Supabase para criar tabelas, RLS, Realtime
                    e o bucket <code className="font-mono">documentos-nfs</code>:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(SUPABASE_SETUP_SQL);
                      setCopiedSql(true);
                      setTimeout(() => setCopiedSql(false), 2500);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] text-white text-xs font-bold cursor-pointer"
                  >
                    {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedSql ? "Copiado!" : "Copiar Script SQL"}
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] max-h-56 overflow-y-auto whitespace-pre-wrap">
                  {SUPABASE_SETUP_SQL}
                </pre>
              </div>
            )}
          </div>

          {/* BACKUP COMPLETO DO SISTEMA (VISÍVEL APENAS PARA ADMIN) */}
          {activeRole === "admin" && onExportFullBackup && (() => {
            const parsedTs = lastBackupAt ? new Date(lastBackupAt).getTime() : NaN;
            const daysSinceBackup = Number.isFinite(parsedTs)
              ? Math.floor((Date.now() - parsedTs) / 86400000)
              : null;
            const needsReminder = daysSinceBackup === null || daysSinceBackup >= 7;

            return (
              <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        needsReminder
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      <DatabaseBackup className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">
                          Backup Completo NEXLIC (Exclusivo Admin)
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            needsReminder
                              ? "bg-amber-100 text-amber-900 border border-amber-300"
                              : "bg-emerald-100 text-emerald-800 border border-emerald-200"
                          }`}
                        >
                          {daysSinceBackup === null
                            ? "Nenhum backup realizado ainda"
                            : daysSinceBackup === 0
                              ? "Backup realizado hoje"
                              : `Último backup há ${daysSinceBackup} dia(s)`}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        Exporta em 1 clique o arquivo JSON consolidado + planilhas CSV individuais de
                        Licitações, Financeiro, Estoque, Fornecedores, Notas Fiscais, Contratos/Atas
                        e Certidões.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onExportFullBackup}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold shadow-xs cursor-pointer shrink-0"
                  >
                    <Download className="w-4 h-4 text-[#00D4AA]" />
                    Exportar tudo (JSON + CSVs)
                  </button>
                </div>
              </div>
            );
          })()}

          {/* ÚLTIMAS AÇÕES REGISTRADAS (AUDITORIA) */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Últimas Ações Registradas (Auditoria de Governança)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Histórico imutável das movimentações operacionais, financeiras e de acesso.
                  </p>
                </div>
              </div>

              <input
                type="search"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filtrar por usuário, processo ou ação..."
                className="w-full sm:w-72 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
              />
            </div>

            {filteredAuditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Nenhuma ação registrada até o momento.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {filteredAuditLogs.map((rawLog) => {
                  const log = enrichAuditLog(rawLog);
                  return (
                  <div
                    key={log.id}
                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs hover:bg-slate-50"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">{log.user}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                          {log.role}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#005FCC] text-[10px] font-bold">
                          {log.modulo} · {log.operacao}
                        </span>
                        <span className="text-[#0062D6] font-semibold">{log.process}</span>
                      </div>
                      <p className="text-slate-600">{log.action}</p>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {log.timestamp}
                    </span>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE EDIÇÃO DE NOME / CARGO / PERFIL NO SUPABASE */}
      {editingProfile && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#00D4AA]" />
                <div>
                  <h4 className="text-sm font-bold">Editar Perfil no Supabase</h4>
                  <p className="text-[11px] text-slate-300 truncate max-w-[260px]">
                    {editingProfile.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfileEdit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  value={editingProfile.nome}
                  onChange={(e) =>
                    setEditingProfile((prev) => (prev ? { ...prev, nome: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Cargo / Função</label>
                <input
                  type="text"
                  placeholder="Ex: Gestor Financeiro, Analista de Licitações"
                  value={editingProfile.cargo}
                  onChange={(e) =>
                    setEditingProfile((prev) =>
                      prev ? { ...prev, cargo: e.target.value } : null
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Perfil RBAC</label>
                <select
                  value={editingProfile.role}
                  onChange={(e) =>
                    setEditingProfile((prev) =>
                      prev ? { ...prev, role: e.target.value as ActiveRole } : null
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="admin">Admin (Acesso Total)</option>
                  <option value="financeiro">Financeiro (Fluxo, DRE & Bancos)</option>
                  <option value="tecnico">Técnico (Radar, Cotações & Disputa)</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingProfile(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingProfileEdit}
                  className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-60 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingProfileEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {savingProfileEdit ? "Salvando..." : "Salvar Alterações"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
