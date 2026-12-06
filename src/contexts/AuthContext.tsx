import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import {
  clearSupabaseConfig,
  getActiveSupabaseProjectRef,
  getSupabaseClient,
  getSupabaseConfig,
  isSupabaseConfigured,
} from "../lib/supabaseClient";
import { testSupabaseConnection } from "../lib/supabaseDiagnostics";
import { inferAuditMetadata, sanitizeAuditPayload, saveRichAuditMeta } from "../lib/auditUtils";
import {
  createAuthTokenManager,
  createResilientApiFetch,
  type ForcedLogoutContext,
  type GetAuthHeadersResult,
} from "../lib/authResilience";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import {
  BLOCKED_INACTIVE_USER_MESSAGE,
  DEFAULT_EMPRESA_ID,
  ProfileLookupError,
  createEmpresaInSupabase,
  fetchAllSupabaseProfiles,
  fetchEmpresasFromSupabase,
  fetchUserProfileFromSupabase,
  getActiveEmpresaId,
  insertAuditLogInSupabase,
  recordSupabaseLastAccess,
  setActiveEmpresaId,
  signOutFromSupabase,
  switchActiveEmpresaInSupabase,
  toggleSupabaseUserAtivo,
  updateSupabaseUserPassword,
  updateSupabaseUserProfile,
} from "../services/supabaseSync";
import type {
  ActiveRole,
  AuditLog,
  AuditModule,
  AuditOperation,
  EmpresaOption,
  RbacUser,
} from "../types";
import { useToast } from "./ToastContext";

type AuditAppender = (entry: AuditLog) => void;

export interface AuditMetaInput {
  modulo?: AuditModule;
  operacao?: AuditOperation;
  registro_id?: string;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
  origem?: AuditLog["origem"];
  resultado?: AuditLog["resultado"];
}

export interface ApiFetchInit extends RequestInit {
  skipForceLogoutOn401?: boolean;
}

export interface SupabaseIssueState {
  kind: "server_config" | "project_mismatch";
  code: "SERVER_SUPABASE_CONFIG" | "PROJECT_MISMATCH";
  title: string;
  message: string;
  browserProjectRef?: string | null;
  serverProjectRef?: string | null;
  browserSource?: "local" | "env" | "none";
}

function isSystemCheckEndpoint(input: string): boolean {
  const normalized = String(input || "").trim().split("?")[0];
  return normalized === "/api/system-check" || normalized.startsWith("/api/system-check/");
}

function readCachedProfileForUser(userId: string): RbacUser | null {
  try {
    const raw = sessionStorage.getItem(`nexlic_last_profile_${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RbacUser;
    if (
      parsed &&
      parsed.id === userId &&
      (parsed.role === "admin" || parsed.role === "financeiro" || parsed.role === "tecnico")
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedProfileForUser(profile: RbacUser): void {
  if (!profile?.id) return;
  try {
    sessionStorage.setItem(`nexlic_last_profile_${profile.id}`, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

function clearCachedProfileForUser(userId?: string): void {
  if (!userId) return;
  try {
    sessionStorage.removeItem(`nexlic_last_profile_${userId}`);
  } catch {
    // ignore
  }
}

interface HealthSupabaseResponse {
  supabaseAuthConfigured?: boolean;
  supabaseProjectRef?: string | null;
  supabaseKeyDiagnostics?: {
    keyKind?: string;
    keyPrefix?: string;
    connection?: {
      status?: string;
      ok?: boolean;
      httpStatus?: number;
      message?: string;
    };
  };
  message?: string;
}

interface AuthContextValue {
  supabaseUser: SupabaseUser | null;
  supabaseRealtimeConnected: boolean;
  setSupabaseRealtimeConnected: (connected: boolean) => void;
  supabaseConfigRevision: number;
  bumpSupabaseConfigRevision: () => void;
  supabaseProfiles: RbacUser[];
  setSupabaseProfiles: React.Dispatch<React.SetStateAction<RbacUser[]>>;
  loadingSupabaseProfiles: boolean;
  refreshSupabaseProfiles: () => Promise<void>;
  empresas: EmpresaOption[];
  activeEmpresaId: string;
  refreshEmpresas: () => Promise<void>;
  switchEmpresa: (empresaId: string) => Promise<void>;
  createEmpresa: (draft: { nome: string; razaoSocial?: string; cnpj?: string }) => Promise<EmpresaOption>;
  authUser: RbacUser;
  setAuthUser: React.Dispatch<React.SetStateAction<RbacUser>>;
  activeRole: ActiveRole;
  setActiveRole: React.Dispatch<React.SetStateAction<ActiveRole>>;
  currentActorName: string;
  showAuthScreen: boolean;
  setShowAuthScreen: React.Dispatch<React.SetStateAction<boolean>>;
  authBlockedError: string | null;
  setAuthBlockedError: React.Dispatch<React.SetStateAction<string | null>>;
  serverMissingSecrets: boolean;
  setServerMissingSecrets: React.Dispatch<React.SetStateAction<boolean>>;
  supabaseIssueBanner: SupabaseIssueState | null;
  dismissSupabaseIssueBanner: () => void;
  testSupabaseHealthAndClientConnection: () => Promise<{ ok: boolean; summary: string }>;
  clearLocalSupabaseAndUseServer: () => void;
  changePasswordModalOpen: boolean;
  setChangePasswordModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  inactivityModalOpen: boolean;
  inactivitySecondsLeft: number;
  resetInactivityClock: () => void;
  setBusyFlag: (busy: boolean) => void;
  supabaseUserRef: MutableRefObject<SupabaseUser | null>;
  supabaseUserIdRef: MutableRefObject<string | undefined>;
  authUserRef: MutableRefObject<RbacUser>;
  activeRoleRef: MutableRefObject<ActiveRole>;
  getApiAuthHeaders: (
    forceRefresh?: boolean,
    options?: { skipForceLogout?: boolean }
  ) => Promise<Record<string, string>>;
  getPncpAuthHeaders: (forceRefresh?: boolean) => Promise<Record<string, string>>;
  apiFetch: (input: string, init?: ApiFetchInit) => Promise<Response>;
  forceReturnToLogin: (reasonMessage?: string, meta?: Partial<ForcedLogoutContext>) => void;
  handleSupabaseSignOut: (reasonMessage?: string) => Promise<void>;
  handleSupabaseAuthenticated: (profile: RbacUser, user: SupabaseUser) => void;
  handleToggleSupabaseUserAtivo: (userId: string, currentAtivo: boolean) => Promise<void>;
  handleUpdateSupabaseUserProfile: (
    userId: string,
    patch: { nome: string; cargo: string; role?: ActiveRole }
  ) => Promise<void>;
  handleUpdateOwnPassword: (newPassword: string) => Promise<void>;
  registerAuditAppender: (fn: AuditAppender) => void;
  emitAuthAudit: (processName: string, actionDesc: string, meta?: AuditMetaInput) => void;
}

const DEFAULT_AUTH_USER: RbacUser = {
  id: "",
  nome: "Sessão não iniciada",
  email: "",
  whatsapp: "",
  cargo: "",
  role: "tecnico",
  isDefaultApprover: false,
  ativo: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { showToast } = useToast();

  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [supabaseRealtimeConnected, setSupabaseRealtimeConnected] = useState(false);
  const [supabaseConfigRevision, setSupabaseConfigRevision] = useState(0);
  const [supabaseProfiles, setSupabaseProfiles] = useState<RbacUser[]>([]);
  const [loadingSupabaseProfiles, setLoadingSupabaseProfiles] = useState(false);
  const [empresas, setEmpresas] = useState<EmpresaOption[]>([
    {
      id: DEFAULT_EMPRESA_ID,
      nome: "Empresa Matriz (Padrão)",
      ativo: true,
    },
  ]);
  const [activeEmpresaId, setActiveEmpresaIdState] = useState<string>(() => getActiveEmpresaId());

  const [authUser, setAuthUser] = useState<RbacUser>(DEFAULT_AUTH_USER);
  const [activeRole, setActiveRole] = useState<ActiveRole>("tecnico");
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(true);
  const [authBlockedError, setAuthBlockedError] = useState<string | null>(null);
  const [serverMissingSecrets, setServerMissingSecrets] = useState<boolean>(
    () => !isSupabaseConfigured()
  );
  const [supabaseIssueBanner, setSupabaseIssueBanner] = useState<SupabaseIssueState | null>(null);

  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);
  const [inactivityModalOpen, setInactivityModalOpen] = useState(false);
  const [inactivitySecondsLeft, setInactivitySecondsLeft] = useState(120);

  const supabaseUserIdRef = useRef<string | undefined>(undefined);
  supabaseUserIdRef.current = supabaseUser?.id;
  const supabaseUserRef = useRef<SupabaseUser | null>(supabaseUser);
  supabaseUserRef.current = supabaseUser;
  const authUserRef = useRef<RbacUser>(authUser);
  authUserRef.current = authUser;
  const activeRoleRef = useRef<ActiveRole>(activeRole);
  activeRoleRef.current = activeRole;
  const lastKnownProfileRef = useRef<RbacUser | null>(null);
  const latestAuthHeaderRef = useRef<Record<string, string>>({});
  const isBusyRef = useRef(false);
  const auditAppenderRef = useRef<AuditAppender | null>(null);
  const lastForcedLogoutAtRef = useRef<number>(0);
  const manualSignOutPendingRef = useRef<boolean>(false);

  const registerAuditAppender = useCallback((fn: AuditAppender) => {
    auditAppenderRef.current = fn;
  }, []);

  const emitAuthAudit = useCallback(
    (processName: string, actionDesc: string, meta?: AuditMetaInput) => {
      const inferred = inferAuditMetadata(processName, actionDesc);
      const entry: AuditLog = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        user: authUserRef.current?.nome || supabaseUserRef.current?.email || "Usuário",
        role: activeRoleRef.current,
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
      if (auditAppenderRef.current) {
        auditAppenderRef.current(entry);
      }
      if (supabaseUserIdRef.current) {
        void insertAuditLogInSupabase(entry, supabaseUserIdRef.current).catch(() => {});
      }
    },
    []
  );

  const bumpSupabaseConfigRevision = useCallback(() => {
    setSupabaseConfigRevision((v) => v + 1);
  }, []);

  const setBusyFlag = useCallback((busy: boolean) => {
    isBusyRef.current = busy;
  }, []);

  const refreshEmpresas = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !supabaseUserIdRef.current) return;
    const list = await fetchEmpresasFromSupabase(client);
    if (list.length > 0) {
      setEmpresas(list);
    }
  }, []);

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

  const forceReturnToLogin = useCallback(
    (reasonMessage?: string, meta?: Partial<ForcedLogoutContext>) => {
      const reasonCode = meta?.reasonCode || "FORCED_LOGOUT";
      const httpStatus = meta?.status;
      const callUrl = meta?.url;
      const now = Date.now();

      // Deduplicate forced logouts within 30s if already returned to login
      if (now - lastForcedLogoutAtRef.current < 30_000 && !supabaseUserRef.current) {
        return;
      }
      lastForcedLogoutAtRef.current = now;

      const baseMsg =
        reasonMessage ||
        meta?.message ||
        "Sua sessão expirou ou foi encerrada. Faça login novamente.";
      const displayMsg = baseMsg.includes(`[${reasonCode}]`)
        ? baseMsg
        : `[${reasonCode}] ${baseMsg}`;

      console.warn("[NEXLIC Auth] Logout forçado:", {
        reasonCode,
        status: httpStatus ?? null,
        url: callUrl ?? null,
        message: baseMsg,
      });

      emitAuthAudit(
        "Autenticação Supabase",
        `Logout forçado [${reasonCode}] (HTTP ${httpStatus ?? "-"} • URL ${callUrl || "-"}): ${baseMsg}`,
        {
          modulo: "Autenticação",
          operacao: "LOGOUT",
          registro_id: supabaseUserRef.current?.id,
          depois: {
            reasonCode,
            status: httpStatus ?? null,
            url: callUrl ?? null,
          },
          resultado: "bloqueado",
        }
      );

      clearCachedProfileForUser(supabaseUserRef.current?.id);
      lastKnownProfileRef.current = null;
      latestAuthHeaderRef.current = {};
      setSupabaseUser(null);
      setSupabaseRealtimeConnected(false);
      setSupabaseProfiles([]);
      setShowAuthScreen(true);
      setAuthBlockedError(displayMsg);
      showToast(displayMsg, "error");
    },
    [emitAuthAudit, showToast]
  );

  const forceReturnToLoginRef = useRef(forceReturnToLogin);
  forceReturnToLoginRef.current = forceReturnToLogin;

  const tokenManagerRef = useRef<ReturnType<typeof createAuthTokenManager> | null>(null);
  if (!tokenManagerRef.current) {
    tokenManagerRef.current = createAuthTokenManager({
      getClient: () => getSupabaseClient(),
      getFallbackToken: () => {
        const hdr = latestAuthHeaderRef.current.Authorization || "";
        return hdr.startsWith("Bearer ") ? hdr.slice("Bearer ".length).trim() : "";
      },
      setLatestToken: (token) => {
        if (token) {
          latestAuthHeaderRef.current = { Authorization: `Bearer ${token}` };
        }
      },
      onMissingClient: (ctx) => {
        setServerMissingSecrets(true);
        forceReturnToLoginRef.current(ctx.message, ctx);
      },
      onForceLogout: async (ctx) => {
        manualSignOutPendingRef.current = true;
        await signOutFromSupabase().catch(() => {});
        forceReturnToLoginRef.current(ctx.message, ctx);
      },
    });
  }

  const getApiAuthHeadersDetailed = useCallback(
    async (
      forceRefresh = false,
      options?: { skipForceLogout?: boolean; sourceUrl?: string }
    ): Promise<GetAuthHeadersResult> => {
      return tokenManagerRef.current!.getApiAuthHeadersDetailed(forceRefresh, options);
    },
    []
  );

  const getApiAuthHeaders = useCallback(
    async (
      forceRefresh = false,
      options?: { skipForceLogout?: boolean }
    ): Promise<Record<string, string>> => {
      const detailed = await getApiAuthHeadersDetailed(forceRefresh, options);
      return detailed.headers;
    },
    [getApiAuthHeadersDetailed]
  );

  const getPncpAuthHeaders = useCallback(
    async (forceRefresh = false): Promise<Record<string, string>> => {
      return getApiAuthHeaders(forceRefresh);
    },
    [getApiAuthHeaders]
  );

  const resilientApiFetchRef = useRef<ReturnType<typeof createResilientApiFetch> | null>(null);
  if (!resilientApiFetchRef.current) {
    resilientApiFetchRef.current = createResilientApiFetch({
      fetchImpl: (input, init) => fetch(input, init),
      getApiAuthHeadersDetailed: (forceRefresh, options) =>
        tokenManagerRef.current!.getApiAuthHeadersDetailed(forceRefresh, options),
      getProjectRefHeader: () => getActiveSupabaseProjectRef(),
      markSessionInvalidHandled: () => tokenManagerRef.current?.markSessionInvalidHandled(),
      isSessionInvalidCooldownActive: () =>
        tokenManagerRef.current?.isSessionInvalidCooldownActive() ?? false,
      onForceLogout: async (ctx) => {
        manualSignOutPendingRef.current = true;
        await signOutFromSupabase().catch(() => {});
        forceReturnToLoginRef.current(ctx.message, ctx);
      },
      onServerSupabaseConfigError: (ctx) => {
        const cfg = getSupabaseConfig();
        setServerMissingSecrets(true);
        setSupabaseIssueBanner({
          kind: "server_config",
          code: "SERVER_SUPABASE_CONFIG",
          title: "Configuração Supabase do servidor inválida",
          message: ctx.message,
          browserProjectRef: getActiveSupabaseProjectRef(),
          serverProjectRef: ctx.serverProjectRef ?? null,
          browserSource: cfg.source,
        });
        showToast(ctx.message, "error");
      },
      onProjectMismatch: (ctx) => {
        const cfg = getSupabaseConfig();
        const browserRef = getActiveSupabaseProjectRef();
        const serverRef = ctx.serverProjectRef || null;
        const mismatchMsg =
          browserRef && serverRef
            ? `Este navegador está conectado ao projeto ${browserRef}, mas o servidor usa o projeto ${serverRef}.`
            : ctx.message;
        setSupabaseIssueBanner({
          kind: "project_mismatch",
          code: "PROJECT_MISMATCH",
          title: "Projetos Supabase divergentes entre navegador e servidor",
          message: mismatchMsg,
          browserProjectRef: browserRef,
          serverProjectRef: serverRef,
          browserSource: cfg.source,
        });
        showToast(mismatchMsg, "error");
      },
      onServerMissingSecrets: () => {
        setServerMissingSecrets(true);
        showToast(
          "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets",
          "error"
        );
      },
    });
  }

  const apiFetch = useCallback(async (input: string, init: ApiFetchInit = {}): Promise<Response> => {
    const { skipForceLogoutOn401, ...fetchInit } = init;
    const skipForceLogout = Boolean(skipForceLogoutOn401 || isSystemCheckEndpoint(input));
    return resilientApiFetchRef.current!(input, fetchInit, skipForceLogout);
  }, []);

  const evaluateServerHealthAndMismatch = useCallback(async (): Promise<SupabaseIssueState | null> => {
    try {
      const res = await fetch("/api/health");
      if (!res.ok) return null;
      const data = await safeParseApiResponse<HealthSupabaseResponse>(res, {
        defaultError: "",
      });
      if (!data) return null;

      const browserCfg = getSupabaseConfig();
      const browserRef = getActiveSupabaseProjectRef();
      const serverRef = data.supabaseProjectRef || null;

      if (browserRef && serverRef && browserRef.toLowerCase() !== serverRef.toLowerCase()) {
        const issue: SupabaseIssueState = {
          kind: "project_mismatch",
          code: "PROJECT_MISMATCH",
          title: "Projetos Supabase divergentes entre navegador e servidor",
          message: `Este navegador está conectado ao projeto ${browserRef}, mas o servidor usa o projeto ${serverRef}.`,
          browserProjectRef: browserRef,
          serverProjectRef: serverRef,
          browserSource: browserCfg.source,
        };
        setSupabaseIssueBanner(issue);
        return issue;
      }

      if (data.supabaseAuthConfigured === false) {
        setServerMissingSecrets(true);
        const msg =
          data.message || "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets";
        const issue: SupabaseIssueState = {
          kind: "server_config",
          code: "SERVER_SUPABASE_CONFIG",
          title: "Configuração Supabase ausente no servidor",
          message: msg,
          browserProjectRef: browserRef,
          serverProjectRef: serverRef,
          browserSource: browserCfg.source,
        };
        setSupabaseIssueBanner(issue);
        return issue;
      }

      const serverConn = data.supabaseKeyDiagnostics?.connection;
      if (serverConn && serverConn.ok === false) {
        setServerMissingSecrets(true);
        const prefixHint = data.supabaseKeyDiagnostics?.keyPrefix
          ? ` Valor detectado no servidor: ${data.supabaseKeyDiagnostics.keyPrefix}.`
          : "";
        const issue: SupabaseIssueState = {
          kind: "server_config",
          code: "SERVER_SUPABASE_CONFIG",
          title: "Chave ou URL do Supabase inválida no servidor",
          message: `A chave do Supabase configurada no servidor falhou ao testar /auth/v1/settings (${serverConn.message || serverConn.status || "erro"}).${prefixHint} O administrador deve revisar VITE_SUPABASE_ANON_KEY nos Secrets.`,
          browserProjectRef: browserRef,
          serverProjectRef: serverRef,
          browserSource: browserCfg.source,
        };
        setSupabaseIssueBanner(issue);
        return issue;
      }

      if (isSupabaseConfigured()) {
        setServerMissingSecrets(false);
      }
      setSupabaseIssueBanner(null);
      return null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void evaluateServerHealthAndMismatch().then((issue) => {
      if (!active || !issue) return;
      if (issue.kind === "server_config" && issue.message.includes("Configure VITE_SUPABASE_URL")) {
        setAuthBlockedError((prev) => prev || issue.message);
      }
    });
    return () => {
      active = false;
    };
  }, [supabaseConfigRevision, evaluateServerHealthAndMismatch]);

  const dismissSupabaseIssueBanner = useCallback(() => {
    setSupabaseIssueBanner(null);
  }, []);

  const testSupabaseHealthAndClientConnection = useCallback(async (): Promise<{
    ok: boolean;
    summary: string;
  }> => {
    const cfg = getSupabaseConfig();
    const [clientResult, serverIssue] = await Promise.all([
      testSupabaseConnection(cfg.url, cfg.anonKey),
      evaluateServerHealthAndMismatch(),
    ]);

    if (serverIssue) {
      showToast(serverIssue.message, "error");
      return { ok: false, summary: serverIssue.message };
    }
    if (!clientResult.ok) {
      showToast(clientResult.message, "error");
      return { ok: false, summary: clientResult.message };
    }
    const okMsg = "Conexão validada no navegador e no servidor (/api/health)!";
    showToast(okMsg, "success");
    return { ok: true, summary: okMsg };
  }, [evaluateServerHealthAndMismatch, showToast]);

  const clearLocalSupabaseAndUseServer = useCallback(() => {
    clearSupabaseConfig();
    tokenManagerRef.current?.resetAllCooldowns();
    resilientApiFetchRef.current?.resetSessionInvalidCooldown();
    const afterClear = getSupabaseConfig();
    setSupabaseIssueBanner(null);
    setAuthBlockedError(null);
    setSupabaseConfigRevision((v) => v + 1);
    showToast(
      afterClear.source === "env"
        ? "Credenciais locais removidas. Usando a configuração padrão do servidor (Secrets)."
        : "Credenciais locais removidas deste navegador. Reabra ou configure o mesmo projeto do servidor.",
      "info"
    );
  }, [showToast]);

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

  // Supabase Auth session + perfis_usuarios RBAC profile listener
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setSupabaseUser(null);
      setSupabaseRealtimeConnected(false);
      setSupabaseProfiles([]);
      setShowAuthScreen(true);
      setServerMissingSecrets(true);
      setAuthBlockedError(
        "[SUPABASE_CLIENT_MISSING] Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets"
      );
      return;
    }

    let active = true;
    let profileRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let profileSyncInFlight: Promise<void> | null = null;

    const clearRetryTimer = () => {
      if (profileRetryTimer) {
        clearTimeout(profileRetryTimer);
        profileRetryTimer = null;
      }
    };

    const syncProfileForSessionUser = async (
      sessionUser: SupabaseUser,
      eventName: string
    ): Promise<void> => {
      if (!active) return;
      if (profileSyncInFlight) {
        return profileSyncInFlight;
      }
      profileSyncInFlight = (async () => {
        try {
          const profile = await fetchUserProfileFromSupabase(client, sessionUser);
          if (!active) return;
          clearRetryTimer();
          lastKnownProfileRef.current = profile;
          writeCachedProfileForUser(profile);
          if (eventName === "SIGNED_IN" || eventName === "USER_UPDATED" || eventName === "BOOT") {
            void recordSupabaseLastAccess(client, sessionUser.id);
          }
          setAuthBlockedError(null);
          setSupabaseUser(sessionUser);
          setAuthUser(profile);
          setActiveRole(profile.role);
          setActiveEmpresaIdState(getActiveEmpresaId());
          setShowAuthScreen(false);
          if (eventName === "PASSWORD_RECOVERY") {
            setChangePasswordModalOpen(true);
            if (window.location.hash || window.location.search.includes("code=")) {
              window.history.replaceState({}, document.title, window.location.pathname);
            }
            showToast("Link de recuperação validado! Defina sua nova senha abaixo.", "info");
          }
        } catch (err) {
          if (!active) return;
          const isDefinitive = err instanceof ProfileLookupError && err.definitive;
          if (isDefinitive) {
            clearRetryTimer();
            const reasonCode =
              err instanceof ProfileLookupError ? err.reasonCode : "PROFILE_DENIED";
            forceReturnToLoginRef.current(err.message || BLOCKED_INACTIVE_USER_MESSAGE, {
              reasonCode,
              status: 403,
              url: "supabase:perfis_usuarios",
            });
            return;
          }

          // Temporary network / 5xx failure: keep logged in with last known profile and retry in 10s
          const fallbackProfile =
            lastKnownProfileRef.current?.id === sessionUser.id
              ? lastKnownProfileRef.current
              : authUserRef.current?.id === sessionUser.id
                ? authUserRef.current
                : readCachedProfileForUser(sessionUser.id);

          if (fallbackProfile) {
            lastKnownProfileRef.current = fallbackProfile;
            setSupabaseUser(sessionUser);
            setAuthUser(fallbackProfile);
            setActiveRole(fallbackProfile.role);
            setShowAuthScreen(false);
          } else {
            setSupabaseUser(sessionUser);
          }

          clearRetryTimer();
          profileRetryTimer = setTimeout(() => {
            if (!active) return;
            void syncProfileForSessionUser(sessionUser, "RETRY");
          }, 10_000);
        } finally {
          profileSyncInFlight = null;
        }
      })();
      return profileSyncInFlight;
    };

    void client.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session?.access_token) {
        latestAuthHeaderRef.current = {
          Authorization: `Bearer ${data.session.access_token}`,
        };
      }
      const sessionUser = data.session?.user ?? null;
      if (!sessionUser) {
        setSupabaseUser(null);
        setShowAuthScreen(true);
        return;
      }
      void syncProfileForSessionUser(sessionUser, "BOOT");
    });

    // IMPORTANT: Never await Supabase calls directly inside onAuthStateChange callback
    const { data: authSub } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (session?.access_token) {
        latestAuthHeaderRef.current = {
          Authorization: `Bearer ${session.access_token}`,
        };
      }

      if (event === "SIGNED_OUT") {
        clearRetryTimer();
        const wasManualOrForced = manualSignOutPendingRef.current;
        manualSignOutPendingRef.current = false;
        const prevUid = supabaseUserRef.current?.id;
        clearCachedProfileForUser(prevUid);
        lastKnownProfileRef.current = null;
        latestAuthHeaderRef.current = {};
        setSupabaseUser(null);
        setSupabaseRealtimeConnected(false);
        setSupabaseProfiles([]);
        setAuthUser(DEFAULT_AUTH_USER);
        setActiveRole("tecnico");
        setShowAuthScreen(true);
        if (!wasManualOrForced && prevUid) {
          console.warn("[NEXLIC Auth] Logout detectado via onAuthStateChange(SIGNED_OUT)", {
            reasonCode: "SUPABASE_SIGNED_OUT",
          });
          setAuthBlockedError(
            (prev) =>
              prev ||
              "[SUPABASE_SIGNED_OUT] Sua sessão no Supabase foi encerrada. Faça login novamente."
          );
        }
        return;
      }

      if (event === "INITIAL_SESSION" && !session?.user) {
        clearRetryTimer();
        latestAuthHeaderRef.current = {};
        setSupabaseUser(null);
        setSupabaseRealtimeConnected(false);
        setSupabaseProfiles([]);
        setActiveRole("tecnico");
        setShowAuthScreen(true);
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        if (session?.access_token) {
          latestAuthHeaderRef.current = {
            Authorization: `Bearer ${session.access_token}`,
          };
        }
        if (session?.user) {
          setSupabaseUser(session.user);
        }
        return;
      }

      const sessionUser = session?.user ?? null;
      if (sessionUser) {
        setTimeout(() => {
          if (!active) return;
          void syncProfileForSessionUser(sessionUser, event);
        }, 0);
      }
    });

    return () => {
      active = false;
      clearRetryTimer();
      authSub.subscription.unsubscribe();
    };
  }, [supabaseConfigRevision, showToast]);

  const handleSupabaseSignOut = useCallback(
    async (reasonMessage?: string) => {
      setInactivityModalOpen(false);
      latestAuthHeaderRef.current = {};
      if (supabaseUserRef.current) {
        manualSignOutPendingRef.current = true;
        const logoutEntry: AuditLog = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          user: authUserRef.current?.nome || supabaseUserRef.current.email || "Usuário",
          role: activeRoleRef.current,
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
        if (auditAppenderRef.current) {
          auditAppenderRef.current(logoutEntry);
        }
        if (supabaseUserIdRef.current) {
          void insertAuditLogInSupabase(logoutEntry, supabaseUserIdRef.current).catch(() => {});
        }
        clearCachedProfileForUser(supabaseUserRef.current.id);
        lastKnownProfileRef.current = null;
        await signOutFromSupabase().catch(() => {});
        setSupabaseUser(null);
        setSupabaseRealtimeConnected(false);
        setSupabaseProfiles([]);
        setAuthUser(DEFAULT_AUTH_USER);
        setActiveRole("tecnico");
        setShowAuthScreen(true);
        showToast(reasonMessage || "Sessão Supabase encerrada.", "info");
      } else {
        setSupabaseProfiles([]);
        setActiveRole("tecnico");
        setShowAuthScreen(true);
      }
    },
    [showToast]
  );

  const resetInactivityClock = useCallback(() => {
    try {
      localStorage.setItem("nexlic_last_activity", String(Date.now()));
    } catch {
      // ignore
    }
    setInactivityModalOpen(false);
    setInactivitySecondsLeft(120);
  }, []);

  const signOutRef = useRef(handleSupabaseSignOut);
  signOutRef.current = handleSupabaseSignOut;

  // Auto-logout por inatividade (30 min = 1800s; aviso em 28 min = 1680s; pausa em operações longas)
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
        console.warn("[NEXLIC Auth] Logout por inatividade", {
          reasonCode: "INACTIVITY_TIMEOUT",
        });
        void signOutRef.current("[INACTIVITY_TIMEOUT] Sessão encerrada por inatividade.");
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

  const handleSupabaseAuthenticated = useCallback(
    (profile: RbacUser, user: SupabaseUser) => {
      manualSignOutPendingRef.current = false;
      lastForcedLogoutAtRef.current = 0;
      tokenManagerRef.current?.resetAllCooldowns();
      resilientApiFetchRef.current?.resetSessionInvalidCooldown();
      lastKnownProfileRef.current = profile;
      writeCachedProfileForUser(profile);
      setAuthBlockedError(null);
      setServerMissingSecrets(!isSupabaseConfigured());
      setSupabaseUser(user);
      setAuthUser(profile);
      setActiveRole(profile.role);
      setActiveEmpresaIdState(getActiveEmpresaId());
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
      if (auditAppenderRef.current) {
        auditAppenderRef.current(loginEntry);
      }
      void insertAuditLogInSupabase(loginEntry, user.id).catch(() => {});
      showToast(`Sessão iniciada como ${profile.nome} (${profile.role.toUpperCase()})!`);
    },
    [showToast]
  );

  const handleToggleSupabaseUserAtivo = useCallback(
    async (userId: string, currentAtivo: boolean) => {
      if (activeRoleRef.current !== "admin") {
        showToast("Apenas o Administrador pode alterar o status dos usuários.", "error");
        return;
      }
      if (userId === supabaseUserRef.current?.id && currentAtivo) {
        showToast(
          "Você não pode marcar o próprio usuário logado como Vago / Inativo.",
          "error"
        );
        return;
      }
      try {
        const updated = await toggleSupabaseUserAtivo(userId, !currentAtivo);
        setSupabaseProfiles((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p))
        );
        emitAuthAudit(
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
    },
    [emitAuthAudit, showToast]
  );

  const handleUpdateSupabaseUserProfile = useCallback(
    async (
      userId: string,
      patch: { nome: string; cargo: string; role?: ActiveRole }
    ) => {
      if (activeRoleRef.current !== "admin") {
        emitAuthAudit(
          "Usuários • Supabase",
          `Tentativa bloqueada de alteração de perfil de usuário (${userId}).`,
          {
            modulo: "Empresa & Usuários",
            operacao: "UPDATE",
            registro_id: userId,
            resultado: "bloqueado",
          }
        );
        showToast(
          "Apenas o Administrador pode editar os dados e perfis de usuários.",
          "error"
        );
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
        if (updated.id === supabaseUserRef.current?.id) {
          lastKnownProfileRef.current = updated;
          writeCachedProfileForUser(updated);
          setAuthUser(updated);
          setActiveRole(updated.role);
        }
        emitAuthAudit(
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
    },
    [supabaseProfiles, emitAuthAudit, showToast]
  );

  const handleUpdateOwnPassword = useCallback(
    async (newPassword: string) => {
      await updateSupabaseUserPassword(newPassword);
      emitAuthAudit("Minha Conta", "Atualizou a própria senha de acesso no Supabase Auth.", {
        modulo: "Autenticação",
        operacao: "UPDATE",
        registro_id: supabaseUserRef.current?.id,
      });
      showToast("Senha atualizada no Supabase com sucesso!");
    },
    [emitAuthAudit, showToast]
  );

  const switchEmpresa = useCallback(
    async (empresaId: string) => {
      try {
        const resolved = await switchActiveEmpresaInSupabase(empresaId);
        setActiveEmpresaId(resolved);
        setActiveEmpresaIdState(resolved);
        const found = empresas.find((e) => e.id === resolved);
        emitAuthAudit(
          "Multiempresa",
          `Alternou empresa ativa para ${found?.nome || resolved}.`,
          { modulo: "Empresa & Usuários", operacao: "STATUS", registro_id: resolved }
        );
        showToast(`Empresa ativa alterada para ${found?.nome || resolved}.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Não foi possível alternar empresa ativa.",
          "error"
        );
      }
    },
    [empresas, emitAuthAudit, showToast]
  );

  const createEmpresa = useCallback(
    async (draft: { nome: string; razaoSocial?: string; cnpj?: string }) => {
      if (activeRoleRef.current !== "admin") {
        throw new Error("Apenas o Administrador pode cadastrar novas empresas.");
      }
      const created = await createEmpresaInSupabase(draft);
      setEmpresas((prev) => [...prev, created]);
      emitAuthAudit(
        "Multiempresa",
        `Cadastrou nova empresa "${created.nome}" (${created.cnpj || "sem CNPJ"}).`,
        { modulo: "Empresa & Usuários", operacao: "CREATE", registro_id: created.id }
      );
      showToast(`Empresa "${created.nome}" cadastrada!`);
      return created;
    },
    [emitAuthAudit, showToast]
  );

  const currentActorName = authUser?.nome || supabaseUser?.email || "Administrador";

  return (
    <AuthContext.Provider
      value={{
        supabaseUser,
        supabaseRealtimeConnected,
        setSupabaseRealtimeConnected,
        supabaseConfigRevision,
        bumpSupabaseConfigRevision,
        supabaseProfiles,
        setSupabaseProfiles,
        loadingSupabaseProfiles,
        refreshSupabaseProfiles,
        empresas,
        activeEmpresaId,
        refreshEmpresas,
        switchEmpresa,
        createEmpresa,
        authUser,
        setAuthUser,
        activeRole,
        setActiveRole,
        currentActorName,
        showAuthScreen,
        setShowAuthScreen,
        authBlockedError,
        setAuthBlockedError,
        serverMissingSecrets,
        setServerMissingSecrets,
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
        supabaseUserRef,
        supabaseUserIdRef,
        authUserRef,
        activeRoleRef,
        getApiAuthHeaders,
        getPncpAuthHeaders,
        apiFetch,
        forceReturnToLogin,
        handleSupabaseSignOut,
        handleSupabaseAuthenticated,
        handleToggleSupabaseUserAtivo,
        handleUpdateSupabaseUserProfile,
        handleUpdateOwnPassword,
        registerAuditAppender,
        emitAuthAudit,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser utilizado dentro de AuthProvider.");
  }
  return ctx;
}
