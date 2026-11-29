import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Settings2,
} from "lucide-react";
import {
  SUPABASE_SETUP_SQL,
  clearSupabaseConfig,
  getSupabaseConfig,
  saveSupabaseConfig,
} from "../lib/supabaseClient";
import {
  BLOCKED_INACTIVE_USER_MESSAGE,
  sendSupabasePasswordResetEmail,
  signInWithSupabasePassword,
  signOutFromSupabase,
} from "../services/supabaseSync";
import type { RbacUser } from "../types";
import { BrandLogo } from "./BrandLogo";

interface AuthScreenProps {
  companyLogo?: string;
  companyName?: string;
  initialError?: string | null;
  onSupabaseAuthenticated: (profile: RbacUser) => void;
  onQuickEnter?: () => void;
}

export function AuthScreen({
  companyLogo,
  companyName,
  initialError = null,
  onSupabaseAuthenticated,
  onQuickEnter,
}: AuthScreenProps) {
  const initialCfg = getSupabaseConfig();
  const [supabaseUrl, setSupabaseUrl] = useState(initialCfg.url);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(initialCfg.anonKey);
  const [configOpen, setConfigOpen] = useState(initialCfg.source === "none");
  const [sqlOpen, setSqlOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [configSavedMsg, setConfigSavedMsg] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const activeCfg = getSupabaseConfig();
  const isConfigured = activeCfg.source !== "none";

  const handleSaveSupabaseConfig = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfigSavedMsg(null);
    try {
      saveSupabaseConfig(supabaseUrl, supabaseAnonKey);
      setConfigSavedMsg("Conexão Supabase salva! Entre com seu e-mail e senha abaixo.");
      setConfigOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar configuração do Supabase.");
    }
  };

  const handleClearConfig = () => {
    clearSupabaseConfig();
    setSupabaseUrl("");
    setSupabaseAnonKey("");
    setConfigSavedMsg("Credenciais locais removidas. Modo local ativo.");
    setError(null);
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

    if (!email.trim() || !password) {
      setError("Informe seu e-mail e senha de acesso.");
      return;
    }

    setSubmitting(true);
    try {
      const { profile } = await signInWithSupabasePassword(email, password);
      if (profile.ativo !== true) {
        await signOutFromSupabase().catch(() => {});
        setError(BLOCKED_INACTIVE_USER_MESSAGE);
        return;
      }
      onSupabaseAuthenticated(profile);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Falha ao autenticar no Supabase. Verifique seus dados."
      );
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
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível enviar o e-mail de recuperação de senha."
      );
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
          {/* STATUS / CONFIG TOGGLE */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  isConfigured ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <div>
                <strong className="text-slate-900 block">
                  {isConfigured ? "Supabase Configurado" : "Modo Local / Aguardando Supabase"}
                </strong>
                <span className="text-[11px] text-slate-500">
                  {activeCfg.source === "env"
                    ? "Conectado via variáveis VITE_SUPABASE_*"
                    : activeCfg.source === "local"
                      ? "Conectado via configuração salva no navegador"
                      : "Configure URL e Anon Key ou acesse em modo local"}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfigOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#0077FF]" />
              {configOpen ? "Fechar Config" : "Configurar"}
            </button>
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
                  Credenciais Públicas Supabase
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
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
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
                    Limpar Config
                  </button>
                )}
                <button
                  type="submit"
                  className="ml-auto px-4 py-2 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                >
                  Salvar Conexão Supabase
                </button>
              </div>
            </form>
          )}

          {configSavedMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
              {configSavedMsg}
            </div>
          )}

          {/* LOGIN EMAIL & PASSWORD (supabase.auth.signInWithPassword) */}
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

          {onQuickEnter && (
            <div className="space-y-2.5 pt-1">
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  ou modo offline
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
              <button
                type="button"
                onClick={onQuickEnter}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Continuar em Modo Local (Sem Supabase)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
