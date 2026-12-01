import { AlertTriangle, CheckCircle2, ShieldAlert, Trash2, XCircle } from "lucide-react";
import { formatCurrency, formatDate, formatShortDate } from "../data/seed";
import type { ActiveRole, FinanceDeletionApproval, FinanceiroLancamento } from "../types";

interface PendingFinancialDeletionsPanelProps {
  entries: FinanceiroLancamento[];
  activeRole: ActiveRole;
  currentActorId: string;
  currentActorName: string;
  currentActorEmail?: string;
  onApproveDeletion?: (entry: FinanceiroLancamento) => void;
  onRejectDeletion?: (entry: FinanceiroLancamento) => void;
}

export function isSameAdminApprover(
  ap: FinanceDeletionApproval,
  actorId: string,
  actorName: string,
  actorEmail?: string
): boolean {
  const apId = (ap.userId || "").trim();
  const curId = (actorId || "").trim();
  if (apId && curId && apId === curId) return true;

  const apEmail = (ap.email || "").trim().toLowerCase();
  const curEmail = (actorEmail || "").trim().toLowerCase();
  if (apEmail && curEmail && apEmail === curEmail) return true;

  const apNome = (ap.nome || "").trim().toLowerCase();
  const curNome = (actorName || "").trim().toLowerCase();
  if (apNome && curNome && apNome === curNome) return true;

  return false;
}

export function PendingFinancialDeletionsPanel({
  entries,
  activeRole,
  currentActorId,
  currentActorName,
  currentActorEmail,
  onApproveDeletion,
  onRejectDeletion,
}: PendingFinancialDeletionsPanelProps) {
  const pending = entries.filter((e) => e.exclusao_solicitada);
  if (pending.length === 0) return null;

  return (
    <div className="bg-amber-50/90 border-2 border-amber-300 rounded-2xl p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="text-sm sm:text-base font-extrabold text-amber-950 flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />
            Solicitações de Exclusão Financeira Pendentes ({pending.length})
          </h2>
          <p className="text-xs text-amber-900">
            Governança de Dupla Alçada: a exclusão definitiva de Contas a Pagar ou Receber só
            ocorre após aprovação de <strong>2 Sócios Administradores</strong> distintos.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-200/80 text-amber-950 text-[11px] font-extrabold shrink-0">
          <AlertTriangle className="w-3.5 h-3.5" />
          Dupla Aprovação Obrigatória (2/2)
        </span>
      </div>

      <div className="space-y-3">
        {pending.map((entry) => {
          const approvals = Array.isArray(entry.aprovacoes_exclusao)
            ? entry.aprovacoes_exclusao
            : [];
          const count = approvals.length;
          const alreadyApprovedByMe = approvals.some((ap) =>
            isSameAdminApprover(ap, currentActorId, currentActorName, currentActorEmail)
          );

          return (
            <div
              key={entry.id}
              className="bg-white rounded-xl border border-amber-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs"
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                      entry.tipo === "pagar"
                        ? "bg-rose-100 text-rose-800"
                        : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {entry.tipo === "pagar" ? "Conta a Pagar" : "Conta a Receber"}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-md border text-[11px] font-extrabold ${
                      count === 0
                        ? "bg-amber-100 text-amber-900 border-amber-300"
                        : "bg-orange-100 text-orange-950 border-orange-300"
                    }`}
                  >
                    {count === 0
                      ? "Exclusão Pendente (0/2 Sócios)"
                      : `Aprovado ${count}/2 — Aguardando outro Sócio Admin`}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Vencimento: {formatShortDate(entry.dataVencimento)}
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline gap-2">
                  <strong className="text-sm text-slate-900">{entry.descricao}</strong>
                  <span className="text-sm font-extrabold text-rose-700 tabular-nums">
                    {formatCurrency(entry.valor)}
                  </span>
                  {entry.contraparte && (
                    <span className="text-xs text-slate-600">· {entry.contraparte}</span>
                  )}
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <p className="text-slate-700">
                    <strong className="text-slate-900">Motivo informado:</strong>{" "}
                    {entry.motivo_exclusao || "Não informado"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Solicitado por <strong>{entry.solicitado_por || "Financeiro"}</strong>
                    {entry.solicitado_em ? ` em ${formatDate(entry.solicitado_em)}` : ""}
                  </p>
                </div>

                {approvals.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] font-bold text-slate-500">
                      Já aprovado por:
                    </span>
                    {approvals.map((ap, idx) => (
                      <span
                        key={`${ap.userId}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {ap.nome}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {activeRole === "admin" && onApproveDeletion && onRejectDeletion ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={alreadyApprovedByMe}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onApproveDeletion(entry);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                      alreadyApprovedByMe
                        ? "bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed"
                        : "bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {alreadyApprovedByMe
                      ? `Sua aprovação registrada (${count}/2)`
                      : "Aprovar Exclusão"}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onRejectDeletion(entry);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5 text-slate-500" />
                    Rejeitar Solicitação
                  </button>
                </div>
              ) : (
                <div className="text-[11px] font-bold text-amber-800 bg-amber-100/70 px-3 py-2 rounded-xl border border-amber-200 shrink-0">
                  Aguardando aprovação de 2 Sócios Admin
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
