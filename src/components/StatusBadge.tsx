import { AlertTriangle, CheckCircle2, Edit3, Lock } from "lucide-react";
import type { TenderStatus } from "../types";

export function TenderStatusBadge({ status }: { status: TenderStatus }) {
  switch (status) {
    case "Aprovado para Disputa":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" /> Aprovado para Disputa
        </span>
      );
    case "Aguardando Aprovação Financeira":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200">
          <Lock className="w-3.5 h-3.5" /> Aguardando Financeiro
        </span>
      );
    case "Ajuste Solicitado":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
          <AlertTriangle className="w-3.5 h-3.5" /> Ajuste Solicitado
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
          <Edit3 className="w-3.5 h-3.5" /> Em Cotação
        </span>
      );
  }
}
