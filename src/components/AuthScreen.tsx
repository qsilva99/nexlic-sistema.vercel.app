import { useEffect, useState, type FormEvent } from "react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  Settings2,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import {
  SUPABASE_SECRET_KEY_ERROR,
  SUPABASE_SETUP_SQL,
  clearSupabaseConfig,
  getSupabaseClient,
  getSupabaseConfig,
  getSupabaseKeySecurityError,
  saveSupabaseConfig,
} from "../lib/supabaseClient";
import {
  friendlyAuthError,
  inspectSupabaseKey,
  testSupabaseConnection,
  type SupabaseConnectionTestResult,
} from "../lib/supabaseDiagnostics";
import {
  BLOCKED_INACTIVE_USER_MESSAGE,
  bootstrapFirstAdminInSupabase,
  checkHasAnyAdminInSupabase,
  fetchUserProfileFromSupabase,
  sendSupabasePasswordResetEmail,
  signInWithSupabasePassword,
  signOutFromSupabase,
} from "../services/supabaseSync";
import type { SupabaseIssueState } from "../contexts/AuthContext";
import type { RbacUser } from "../types";
import { BrandLogo } from "./BrandLogo";

interface AuthScreenProps {
  companyLogo?: string;
  companyName?: string;
  initialError?: string | null;
  serverMissingSecrets?: boolean;
  supabaseIssueBanner?: SupabaseIssueState | null;
  onTestServerAndBrowserConnection?: () => Promise<{ ok: boolean; summary: string }>;
  onClearLocalAndUseServer?: () => void;
  onSupabaseAuthenticated: (profile: RbacUser, user: SupabaseUser) => void;
}

export function AuthScreen({
  companyLogo,
  companyName,
  initialError = null,
  serverMissingSecrets = false,
  supabaseIssueBanner = null,
  onTestServerAndBrowserConnection,
  onClearLocalAndUseServer,
  onSupabaseAuthenticated,
}: AuthScreenProps) {
  const initialCfg = getSupabaseConfig();
  const [supabaseUrl, setSupabaseUrl] = useState(initialCfg.url);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(initialCfg.anonKey);
  const [configOpen, setConfigOpen] = useState(initialCfg.source === "none");
  const [sqlOpen, setSqlOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [configSavedMsg, setConfigSavedMsg] = useState<string | null>(null);
  const [cfgCheckRevision, setCfgCheckRevision] = useState(0);

  const [authMode, setAuthMode] = useState<"login" | "first-admin">("login");
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [checkingBootstrap, setCheckingBootstrap] = useState(false);
  const [adminName, setAdminName] = useState("");
  const [adminCargo, setAdminCargo] = useState("Administrador / Sócio");
  const [adminWhatsapp, setAdminWhatsapp] = useState("");
  const [bootstrapInfoMsg, setBootstrapInfoMsg] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    () => initialError || getSupabaseKeySecurityError()
  );
  const [connDiag, setConnDiag] = useState<SupabaseConnectionTestResult | null>(null);
  const [connDiagTargetSource, setConnDiagTargetSource] = useState<
    "env" | "local" | "none" | "form"
  >(initialCfg.source);
  const [testingConnection, setTestingConnection] = useState(false);

  const activeCfg = getSupabaseConfig();
  const isConfigured = activeCfg.source !== "none";
  const activeKeyInfo = inspectSupabaseKey(activeCfg.anonKey);

  useEffect(() => {
    setError(initialError || getSupabaseKeySecurityError());
  }, [initialError]);

  useEffect(() => {
    let active = true;
    setTestingConnection(true);
    setConnDiagTargetSource(activeCfg.source);
    void testSupabaseConnection(activeCfg.url, activeCfg.anonKey)
      .then((result) => {
        if (!active) return;
        setConnDiag(result);
      })
      .finally(() => {
        if (active) setTestingConnection(false);
      });
    return () => {
      active = false;
    };
  }, [activeCfg.url, activeCfg.anonKey, activeCfg.source, cfgCheckRevision]);

  useEffect(() => {
    let active = true;
    if (!isConfigured) {
      setHasAdmin(null);
      return;
    }
    setCheckingBootstrap(true);
    void checkHasAnyAdminInSupabase()
      .then((res) => {
        if (!active) return;
        setHasAdmin(res.hasAdmin);
        if (res.hasAdmin === false) {
          setAuthMode("first-admin");
        }
      })
      .catch(() => {
        if (active) setHasAdmin(null);
      })
      .finally(() => {
        if (active) setCheckingBootstrap(false);
      });
    return () => {
      active = false;
    };
  }, [activeCfg.url, activeCfg.anonKey, isConfigured, cfgCheckRevision]);

  const handleTestConnection = async () => {
    const useFormValues = configOpen;
    const urlToTest = useFormValues ? supabaseUrl : activeCfg.url;
    const keyToTest = useFormValues ? supabaseAnonKey : activeCfg.anonKey;
    setTestingConnection(true);
    setConnDiagTargetSource(useFormValues ? "form" : activeCfg.source);
    try {
      const result = await testSupabaseConnection(urlToTest, keyToTest);
      setConnDiag(result);
      if (!useFormValues && onTestServerAndBrowserConnection) {
        await onTestServerAndBrowserConnection();
      }
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSaveSupabaseConfig = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfigSavedMsg(null);
    try {
      saveSupabaseConfig(supabaseUrl, supabaseAnonKey);
      const updated = getSupabaseConfig();
      setSupabaseUrl(updated.url);
      setSupabaseAnonKey(updated.anonKey);
      setConfigSavedMsg("Conexão Supabase salva no navegador! Testando conexão...");
      setConfigOpen(false);
      setCfgCheckRevision((v) => v + 1);
    } catch (err) {
      const msg =
        err instanceof Error
          ? friendlyAuthError(err)
          : "Erro ao salvar configuração do Supabase.";
      if (msg === SUPABASE_SECRET_KEY_ERROR) {
        setSupabaseAnonKey("");
      }
      setError(msg);
    }
  };

  const handleClearConfig = () => {
    clearSupabaseConfig();
    onClearLocalAndUseServer?.();
    const fallbackCfg = getSupabaseConfig();
    setSupabaseUrl(fallbackCfg.url);
    setSupabaseAnonKey(fallbackCfg.anonKey);
    setConfigSavedMsg(
      fallbackCfg.source === "env"
        ? "Credenciais locais removidas. Usando variáveis VITE_SUPABASE_* (Secrets)."
        : "Credenciais locais removidas. Configure o Supabase para autenticar."
    );
    setError(null);
    setHasAdmin(null);
    setAuthMode("login");
    setCfgCheckRevision((v) => v + 1);
  };

  const handleCopySql = () => {
    navigator.clipboard?.writeText(SUPABASE_SETUP_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const handleSubmitLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfigSavedMsg(null);
    setResetSuccessMsg(null);
    setBootstrapInfoMsg(null);

    if (!email.trim() || !password) {
      setError("Informe seu e-mail e senha de acesso.");
      return;
    }

    setSubmitting(true);
    try {
      if (hasAdmin === false) {
        const client = getSupabaseClient();
        if (!client) {
          throw new Error("Supabase não configurado.");
        }
        const { data, error: signErr } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signErr || !data.user) {
          throw new Error(friendlyAuthError(signErr?.message || "Falha ao autenticar no Supabase."));
        }
        const existingRes = await client
          .from("perfis_usuarios")
          .select("id")
          .eq("id", data.user.id)
          .maybeSingle();
        let profile: RbacUser;
        if (existingRes.data) {
          profile = await fetchUserProfileFromSupabase(client, data.user);
        } else {
          profile = await bootstrapFirstAdminInSupabase({
            nome: adminName.trim() || data.user.email?.split("@")[0] || "Administrador",
            cargo: adminCargo.trim() || "Administrador",
            whatsapp: adminWhatsapp.trim() || undefined,
          });
        }
        if (profile.ativo !== true) {
          await signOutFromSupabase().catch(() => {});
          setError(BLOCKED_INACTIVE_USER_MESSAGE);
          return;
        }
        onSupabaseAuthenticated(profile, data.user);
        return;
      }

      const { user, profile } = await signInWithSupabasePassword(email, password);
      if (profile.ativo !== true) {
        await signOutFromSupabase().catch(() => {});
        setError(BLOCKED_INACTIVE_USER_MESSAGE);
        return;
      }
      onSupabaseAuthenticated(profile, user);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitFirstAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfigSavedMsg(null);
    setResetSuccessMsg(null);
    setBootstrapInfoMsg(null);

    if (!adminName.trim() || !email.trim() || password.length < 6) {
      setError("Preencha nome completo, e-mail válido e senha com no mínimo 6 caracteres.");
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setError("Configure a conexão Supabase antes de criar o administrador inicial.");
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: signUpErr } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            nome: adminName.trim(),
            cargo: adminCargo.trim() || "Administrador",
          },
        },
      });
      if (signUpErr) {
        const lower = signUpErr.message.toLowerCase();
        if (lower.includes("already") || lower.includes("registered") || lower.includes("exists")) {
          setAuthMode("login");
          setBootstrapInfoMsg(
            "Este e-mail já existe no Supabase Auth. Entre na aba \"Entrar\" com sua senha para concluir a ativação do Administrador inicial."
          );
          return;
        }
        throw new Error(friendlyAuthError(signUpErr.message));
      }

      if (data.session && data.user) {
        const profile = await bootstrapFirstAdminInSupabase({
          nome: adminName.trim(),
          cargo: adminCargo.trim() || "Administrador",
          whatsapp: adminWhatsapp.trim() || undefined,
        });
        if (profile.ativo !== true) {
          await signOutFromSupabase().catch(() => {});
          setError(BLOCKED_INACTIVE_USER_MESSAGE);
          return;
        }
        onSupabaseAuthenticated(profile, data.user);
        return;
      }

      setAuthMode("login");
      setBootstrapInfoMsg(
        `Cadastro criado para ${email.trim()}! Se o Supabase exigir confirmação por e-mail, valide o link na caixa de entrada e clique em "Entrar" para assumir o perfil Administrador.`
      );
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setConfigSavedMsg(null);
    setResetSuccessMsg(null);

    if (!email.trim()) {
      setError("Digite seu e-mail corporativo acima para receber o link de redefinição.");
      return;
    }

    setSendingReset(true);
    try {
      await sendSupabasePasswordResetEmail(email);
      setResetSuccessMsg(
        `Link de redefinição de senha enviado para ${email.trim()}! Verifique sua caixa de entrada.`
      );
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#041128] relative flex items-center justify-center p-4 overflow-y-auto">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(0,119,255,0.18),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(0,212,170,0.12),transparent_50%)]"
      />

      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200/80 overflow-hidden my-6">
        {/* TOP LOGO HEADER */}
        <div className="bg-[#041128] text-white px-6 py-7 border-b border-[#132D5E] flex flex-col items-center text-center gap-3">
          <BrandLogo
            logoUrl={companyLogo}
            companyName={companyName || "NEXLIC — Gestão Inteligente de Licitações"}
            surface="dark"
            className="mx-auto"
          />
          <div className="space-y-1">
            <span className="inline-block text-[10px] uppercase tracking-widest px-2.5 py-0.5 rounded-md bg-[#0077FF]/15 text-[#66B2FF] border border-[#0077FF]/30 font-bold">
              Lei 14.133/2021 • Supabase Realtime & RBAC
            </span>
            {companyName && (
              <p className="text-xs text-slate-300 font-medium">{companyName}</p>
            )}
          </div>
        </div>

        <div className="p-6 space-y-5">
          {supabaseIssueBanner && (
            <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-300 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1 min-w-0">
                  <strong className="block font-extrabold">{supabaseIssueBanner.title}</strong>
                  <p className="leading-relaxed">{supabaseIssueBanner.message}</p>
                  {supabaseIssueBanner.kind === "project_mismatch" && (
                    <p className="text-[11px] text-amber-900">
                      {supabaseIssueBanner.browserSource === "local"
                        ? "Credenciais salvas manualmente neste navegador estão sobrescrevendo os Secrets do servidor. Remova-as para usar o mesmo projeto do servidor."
                        : "O administrador precisa alinhar VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY entre o build do navegador e os Secrets do servidor."}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={testingConnection}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 disabled:opacity-60 text-[11px] font-bold text-amber-950 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-amber-700 ${testingConnection ? "animate-spin" : ""}`}
                  />
                  Testar conexão
                </button>
                <button
                  type="button"
                  onClick={handleClearConfig}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-950 text-white text-[11px] font-bold cursor-pointer"
                >
                  Remover credenciais deste navegador
                </button>
              </div>
            </div>
          )}

          {!supabaseIssueBanner && serverMissingSecrets && isConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-950">
              Aviso do servidor: defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets e reinicie o servidor para liberar as rotas /api/*.
            </div>
          )}

          {/* DIAGNÓSTICO DE CONEXÃO SUPABASE (VERDE/VERMELHO) */}
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-2 ${
              connDiag?.ok
                ? "bg-emerald-50/90 border-emerald-200 text-emerald-950"
                : "bg-rose-50/90 border-rose-200 text-rose-950"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                {testingConnection ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0077FF] shrink-0 mt-0.5" />
                ) : connDiag?.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-1">
                  <strong className="block font-bold">
                    {testingConnection
                      ? "Testando conexão com o Supabase..."
                      : connDiag?.ok
                        ? "Supabase conectado e chave válida"
                        : "Falha na configuração ou conexão com o Supabase"}
                  </strong>
                  <p className="text-[11px] leading-relaxed">
                    {connDiag?.message ||
                      (isConfigured
                        ? "Verificando /auth/v1/settings..."
                        : "Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets ou configure abaixo.")}
                  </p>
                  {connDiag && !connDiag.ok && connDiag.problems.length > 1 && (
                    <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                      {connDiag.problems.slice(1).map((prob, idx) => (
                        <li key={`diag-prob-${idx}`}>{prob}</li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] opacity-90 pt-0.5">
                    <span>
                      Origem:{" "}
                      <strong>
                        {connDiagTargetSource === "form"
                          ? "Formulário (não salvo)"
                          : activeCfg.source === "env"
                            ? "Secrets (VITE_SUPABASE_*)"
                            : activeCfg.source === "local"
                              ? "Navegador (localStorage)"
                              : "Não configurada"}
                      </strong>
                    </span>
                    <span>
                      Chave:{" "}
                      <code className="font-mono">
                        {connDiag?.keyInspection.maskedPrefix || activeKeyInfo.maskedPrefix}
                      </code>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={testingConnection}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-[#0077FF] ${testingConnection ? "animate-spin" : ""}`}
                  />
                  Testar conexão
                </button>
                <button
                  type="button"
                  onClick={() => setConfigOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5 text-[#0077FF]" />
                  {configOpen ? "Fechar Config" : "Configurar"}
                </button>
              </div>
            </div>
          </div>

          {/* SUPABASE CONFIG PANEL */}
          {configOpen && (
            <form
              onSubmit={handleSaveSupabaseConfig}
              className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[#041128] flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-[#0077FF]" />
                  Credenciais Públicas Supabase (prioridade sobre Secrets)
                </strong>
                <button
                  type="button"
                  onClick={() => setSqlOpen((prev) => !prev)}
                  className="text-[11px] font-bold text-[#0062D6] hover:underline cursor-pointer"
                >
                  {sqlOpen ? "Ocultar SQL" : "Ver SQL das Tabelas"}
                </button>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  VITE_SUPABASE_URL *
                </label>
                <input
                  type="url"
                  required
                  placeholder="https://seu-projeto.supabase.co"
                  value={supabaseUrl}
                  onChange={(e) => setSupabaseUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  VITE_SUPABASE_ANON_KEY *
                </label>
                <input
                  type="password"
                  required
                  placeholder="sb_publishable_... ou eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  value={supabaseAnonKey}
                  onChange={(e) => setSupabaseAnonKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                />
              </div>

              {sqlOpen && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">
                      Script SQL (tabelas + Realtime + bucket documentos-nfs)
                    </span>
                    <button
                      type="button"
                      onClick={handleCopySql}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#041128] text-white text-[10px] font-bold cursor-pointer"
                    >
                      {copiedSql ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedSql ? "Copiado!" : "Copiar SQL"}
                    </button>
                  </div>
                  <pre className="p-2.5 rounded-lg bg-slate-900 text-slate-100 text-[10px] max-h-40 overflow-y-auto whitespace-pre-wrap">
                    {SUPABASE_SETUP_SQL}
                  </pre>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {activeCfg.source === "local" && (
                  <button
                    type="button"
                    onClick={handleClearConfig}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Limpar Config Local
                  </button>
                )}
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    disabled={testingConnection}
                    onClick={() => void handleTestConnection()}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Testar conexão
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                  >
                    Salvar Conexão Supabase
                  </button>
                </div>
              </div>
            </form>
          )}

          {configSavedMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
              {configSavedMsg}
            </div>
          )}

          {bootstrapInfoMsg && (
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-900">
              {bootstrapInfoMsg}
            </div>
          )}

          {isConfigured && hasAdmin === false && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block font-bold">
                    Setup Inicial do Sistema (Nenhum Administrador cadastrado)
                  </strong>
                  <span className="text-[11px] text-emerald-800">
                    Crie abaixo a conta do primeiro Administrador do NEXLIC ou entre com uma conta
                    existente no Supabase Auth para ativar o acesso mestre.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("first-admin");
                    setError(null);
                  }}
                  className={`py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    authMode === "first-admin"
                      ? "bg-[#041128] text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Primeiro Admin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setError(null);
                  }}
                  className={`py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    authMode === "login"
                      ? "bg-[#041128] text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  Já tenho conta
                </button>
              </div>
            </div>
          )}

          {checkingBootstrap && isConfigured && (
            <p className="text-[11px] text-slate-400 text-center">
              Verificando status de inicialização no Supabase...
            </p>
          )}

          {authMode === "first-admin" && hasAdmin === false ? (
            <form onSubmit={handleSubmitFirstAdmin} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nome Completo do Administrador *
                </label>
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Ex.: Maria Oliveira"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Cargo / Função
                  </label>
                  <input
                    type="text"
                    value={adminCargo}
                    onChange={(e) => setAdminCargo(e.target.value)}
                    placeholder="Sócio-Administrador"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    WhatsApp (opcional)
                  </label>
                  <input
                    type="text"
                    value={adminWhatsapp}
                    onChange={(e) => setAdminWhatsapp(e.target.value)}
                    placeholder="5571999999999"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  E-mail do Administrador *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@suaempresa.com.br"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Senha de Acesso (mín. 6 caracteres) *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Crie uma senha forte"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isConfigured}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {submitting
                    ? "Criando Administrador..."
                    : "Criar Primeiro Administrador e Entrar"}
                </span>
              </button>
            </form>
          ) : (
            /* LOGIN EMAIL & PASSWORD (supabase.auth.signInWithPassword) */
            <form onSubmit={handleSubmitLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  E-mail Corporativo
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="usuario@empresa.com.br"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Senha de Acesso
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500 flex items-center gap-1">
                    <KeyRound className="w-3 h-3 text-[#0077FF]" />
                    Perfil de <code className="font-mono text-slate-700">perfis_usuarios</code>
                  </p>
                  <button
                    type="button"
                    disabled={sendingReset || !isConfigured}
                    onClick={() => void handleForgotPassword()}
                    className="text-[11px] font-semibold text-[#0062D6] hover:underline disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    {sendingReset ? "Enviando link..." : "Esqueci minha senha"}
                  </button>
                </div>
              </div>

              {resetSuccessMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                  {resetSuccessMsg}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isConfigured}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-50 text-white text-xs font-bold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Cloud className="w-4 h-4" />
                <span>
                  {submitting ? "Autenticando no Supabase..." : "Entrar com Conta Supabase"}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
