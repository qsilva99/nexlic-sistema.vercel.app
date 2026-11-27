import { useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { Award, Cloud, Eye, EyeOff, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { verifyWorkspacePin, type WorkspaceContext } from "../services/firestoreWorkspace";
import type { ActiveRole, RbacUser } from "../types";

interface AuthScreenProps {
  firebaseLoading: boolean;
  firebaseUser: User | null;
  workspaceCtx: WorkspaceContext | null;
  workspaceInitError: string | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onRetryInit: () => Promise<void>;
  onAuthenticated: (token: string, user: RbacUser) => void;
}

const PROFILE_OPTIONS: Array<{
  id: "auto" | ActiveRole;
  label: string;
  desc: string;
}> = [
  { id: "auto", label: "Detecção Automática", desc: "Identifica pelo PIN" },
  { id: "admin", label: "Administrador", desc: "Acesso total" },
  { id: "financeiro", label: "Financeiro", desc: "DRE & aprovações" },
  { id: "tecnico", label: "Técnico", desc: "Operacional & lances" },
];

export function AuthScreen({
  firebaseLoading,
  firebaseUser,
  workspaceCtx,
  workspaceInitError,
  onGoogleSignIn,
  onGoogleSignOut,
  onRetryInit,
  onAuthenticated,
}: AuthScreenProps) {
  const [selectedRole, setSelectedRole] = useState<"auto" | ActiveRole>("auto");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleLoginClick = async () => {
    setError(null);
    setSigningInGoogle(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível entrar com sua conta Google."
      );
    } finally {
      setSigningInGoogle(false);
    }
  };

  const handleSubmitPin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!firebaseUser || !workspaceCtx) {
      setError("Conecte sua conta Google antes de validar o PIN.");
      return;
    }

    const cleanedPin = pin.replace(/\D/g, "");
    if (cleanedPin.length < 4 || cleanedPin.length > 12) {
      setError("Informe um PIN numérico entre 4 e 12 dígitos.");
      return;
    }

    setSubmitting(true);
    try {
      const matchedRole = await verifyWorkspacePin(
        workspaceCtx.workspaceId,
        cleanedPin,
        selectedRole === "auto" ? undefined : selectedRole
      );

      if (!matchedRole) {
        throw new Error("PIN inválido para o perfil selecionado. Verifique o código.");
      }

      const idToken = await firebaseUser.getIdToken();
      const res = await fetch("/api/auth/firebase-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken,
          role: matchedRole,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: RbacUser;
        error?: string;
      };

      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || "Não foi possível iniciar a sessão no servidor.");
      }

      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao validar PIN.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-slate-900 text-white p-6 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow">
              <Award className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-xl tracking-tight">LicitPro</span>
                <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 font-bold">
                  Lei 14.133/2021
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Gestão, Cotação & Inteligência em Licitações
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {firebaseLoading ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-500">
              Sincronizando banco de dados na nuvem...
            </div>
          ) : !firebaseUser ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-1.5">
                <div className="font-bold text-xs text-blue-950 flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-blue-600" />
                  Acesso Sincronizado via Nuvem (Firestore)
                </div>
                <p className="text-[11px] text-blue-900 leading-relaxed">
                  Entre com sua conta Google para carregar e salvar seus PINs, licitações,
                  fornecedores, certidões e financeiro em qualquer computador.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleLoginClick}
                disabled={signingInGoogle}
                className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                {signingInGoogle ? "Conectando com Google..." : "Entrar com Conta Google"}
              </button>
            </div>
          ) : workspaceInitError ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                <p className="font-bold">Erro ao inicializar banco de dados Firestore</p>
                <p>{workspaceInitError}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void onRetryInit()}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  Tentar Novamente
                </button>
                <button
                  type="button"
                  onClick={() => void onGoogleSignOut()}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Trocar Conta
                </button>
              </div>
            </div>
          ) : !workspaceCtx ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-500">
              Preparando seu ambiente no Firestore...
            </div>
          ) : (
            <form onSubmit={handleSubmitPin} className="space-y-4">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-emerald-900 flex items-center gap-1.5">
                    <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{firebaseUser.email}</span>
                  </div>
                  <p className="text-[10px] text-emerald-700">
                    Nuvem Firestore conectada ({workspaceCtx.workspaceId})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onGoogleSignOut()}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  title="Trocar conta Google"
                >
                  <LogOut className="w-3 h-3" /> Trocar
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  Acesso por PIN de Perfil
                </div>
                <p className="text-[11px] text-slate-600">
                  Digite o PIN do seu perfil (Administrador, Financeiro ou Técnico). Os PINs são
                  salvos na nuvem e funcionam em qualquer computador.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Perfil de Acesso
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PROFILE_OPTIONS.map((opt) => {
                    const active = selectedRole === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedRole(opt.id);
                          setError(null);
                        }}
                        className={`text-left px-3 py-2 rounded-xl border transition ${
                          active
                            ? "border-blue-600 bg-blue-50 text-blue-950"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span className="block text-xs font-bold">{opt.label}</span>
                        <span className="block text-[10px] text-slate-500">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  PIN de Acesso *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type={showPin ? "text" : "password"}
                    inputMode="numeric"
                    autoFocus
                    required
                    maxLength={12}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    placeholder="Digite o PIN numérico"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 text-base font-bold tracking-[0.25em] tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 p-0.5"
                    aria-label={showPin ? "Ocultar PIN" : "Mostrar PIN"}
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
              >
                {submitting ? "Validando PIN..." : "Acessar Sistema"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
