import { useState, type FormEvent } from "react";
import { Award, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import type { ActiveRole, RbacUser } from "../types";

interface AuthScreenProps {
  loadingStatus: boolean;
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

export function AuthScreen({ loadingStatus, onAuthenticated }: AuthScreenProps) {
  const [selectedRole, setSelectedRole] = useState<"auto" | ActiveRole>("auto");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanedPin = pin.replace(/\D/g, "");
    if (cleanedPin.length < 4 || cleanedPin.length > 12) {
      setError("Informe um PIN numérico entre 4 e 12 dígitos.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: cleanedPin,
          role: selectedRole === "auto" ? undefined : selectedRole,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: RbacUser;
        error?: string;
      };

      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || "PIN inválido. Verifique e tente novamente.");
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
          {loadingStatus ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-500">
              Conectando ao servidor...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  Acesso por PIN de Perfil
                </div>
                <p className="text-[11px] text-slate-600">
                  Digite o PIN do seu perfil (Administrador, Financeiro ou Técnico) para liberar o
                  painel correspondente. O PIN pode ser alterado dentro de cada perfil.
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
