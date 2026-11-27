import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import { ROLE_LABELS } from "../data/seed";
import type { ActiveRole } from "../types";

interface PinModalProps {
  open: boolean;
  currentUserRole: ActiveRole;
  onUpdatePin: (payload: {
    targetRole: ActiveRole;
    currentPin?: string;
    newPin: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export function PinModal({
  open,
  currentUserRole,
  onUpdatePin,
  onClose,
}: PinModalProps) {
  const [targetRole, setTargetRole] = useState<ActiveRole>(currentUserRole);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTargetRole(currentUserRole);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setError(null);
    }
  }, [open, currentUserRole]);

  if (!open) return null;

  const isAdmin = currentUserRole === "admin";
  const needsCurrentPin = !isAdmin || targetRole === currentUserRole;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanedNew = newPin.replace(/\D/g, "");
    const cleanedConfirm = confirmPin.replace(/\D/g, "");
    const cleanedCurrent = currentPin.replace(/\D/g, "");

    if (cleanedNew.length < 4 || cleanedNew.length > 12) {
      setError("O novo PIN deve ter entre 4 e 12 dígitos numéricos.");
      return;
    }

    if (cleanedNew !== cleanedConfirm) {
      setError("A confirmação do novo PIN não coincide.");
      return;
    }

    if (needsCurrentPin && cleanedCurrent.length < 4) {
      setError("Informe o PIN atual do perfil.");
      return;
    }

    setSaving(true);
    try {
      const result = await onUpdatePin({
        targetRole,
        currentPin: needsCurrentPin ? cleanedCurrent : undefined,
        newPin: cleanedNew,
      });
      if (!result.ok) {
        setError(result.error || "Não foi possível atualizar o PIN.");
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <KeyRound className="w-4 h-4 text-blue-400" />
            Alterar PIN de Acesso
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
            aria-label="Fechar modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              Perfil em edição:
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                ROLE_LABELS[targetRole].color
              }`}
            >
              {ROLE_LABELS[targetRole].title}
            </span>
          </div>

          {isAdmin && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Selecionar Perfil
              </label>
              <select
                value={targetRole}
                onChange={(e) => {
                  setTargetRole(e.target.value as ActiveRole);
                  setCurrentPin("");
                  setError(null);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              >
                <option value="admin">Administrador (Acesso Total)</option>
                <option value="financeiro">Gestor Financeiro</option>
                <option value="tecnico">Gestor Técnico / Operacional</option>
              </select>
            </div>
          )}

          {needsCurrentPin && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                PIN Atual *
              </label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={12}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))}
                placeholder="Digite o PIN atual"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold tracking-[0.2em] tabular-nums"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Novo PIN (4 a 12 dígitos) *
              </label>
              <input
                type="password"
                inputMode="numeric"
                required
                minLength={4}
                maxLength={12}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
                placeholder="Novo PIN"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold tracking-[0.2em] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Confirmar Novo PIN *
              </label>
              <input
                type="password"
                inputMode="numeric"
                required
                minLength={4}
                maxLength={12}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ""))}
                placeholder="Repita o PIN"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold tracking-[0.2em] tabular-nums"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60"
            >
              {saving ? "Salvando..." : "Salvar Novo PIN"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
