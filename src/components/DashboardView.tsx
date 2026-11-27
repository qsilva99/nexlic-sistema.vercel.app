import { Clock, Gavel, Plus } from "lucide-react";
import { formatCurrency, formatDate, getDeadlineBadge } from "../data/seed";
import type { ComplianceDoc, Tender } from "../types";
import { TenderStatusBadge } from "./StatusBadge";

interface DashboardViewProps {
  tenders: Tender[];
  pendingApprovalsCount: number;
  approvedForBiddingCount: number;
  complianceDocs: ComplianceDoc[];
  urgentFilter: boolean;
  onToggleUrgent: () => void;
  onOpenNewTenderModal: () => void;
  onOpenQuotation: (tenderId: string) => void;
  onGoToBiddingRoom: (tenderId: string) => void;
}

export function DashboardView({
  tenders,
  pendingApprovalsCount,
  approvedForBiddingCount,
  complianceDocs,
  urgentFilter,
  onToggleUrgent,
  onOpenNewTenderModal,
  onOpenQuotation,
  onGoToBiddingRoom,
}: DashboardViewProps) {
  const expiringDocsCount = complianceDocs.filter(
    (d) => new Date(d.validade).getTime() < Date.now() + 15 * 86400000
  ).length;

  const visibleTenders = tenders.filter((t) => {
    if (!urgentFilter) return true;
    return getDeadlineBadge(t.dataSessao)?.urgent;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Painel Operacional de Licitações</h1>
          <p className="text-sm text-slate-600">
            Acompanhe sessões urgentes, status de aprovação financeira e acesse a disputa com um clique.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onToggleUrgent}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 ${
              urgentFilter
                ? "bg-rose-600 text-white border-rose-600"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <Clock className="w-4 h-4" />
            {urgentFilter ? "Mostrando Urgentes (<48h)" : "Filtrar Urgentes (<48h)"}
          </button>
          <button
            type="button"
            onClick={onOpenNewTenderModal}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 shadow-sm"
          >
            <Plus className="w-4 h-4" /> Analisar Novo Edital
          </button>
        </div>
      </div>

      {/* CARDS RESUMO */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">Processos Ativos</span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{tenders.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">Aguardando Financeiro</span>
          <p className="text-2xl font-extrabold text-amber-600 mt-1 tabular-nums">
            {pendingApprovalsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">Liberados para Disputa</span>
          <p className="text-2xl font-extrabold text-emerald-600 mt-1 tabular-nums">
            {approvedForBiddingCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">Alertas de Documentos</span>
          <p className="text-2xl font-extrabold text-rose-600 mt-1 tabular-nums">
            {expiringDocsCount} certidão(ões)
          </p>
        </div>
      </div>

      {/* LISTA DE PROCESSOS EM ANDAMENTO */}
      <div className="space-y-3">
        {visibleTenders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Nenhum edital encontrado com prazo menor que 48 horas no momento.
          </div>
        ) : (
          visibleTenders.map((t) => {
            const deadline = getDeadlineBadge(t.dataSessao);
            return (
              <div
                key={t.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <TenderStatusBadge status={t.status} />
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700">
                      {t.portal}
                    </span>
                    {deadline && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1 ${deadline.color}`}
                      >
                        <Clock className="w-3 h-3" /> {deadline.label}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-slate-900 text-base">
                    {t.numeroPregao} — {t.orgao}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2">{t.objeto}</p>
                  <div className="text-xs text-slate-500 pt-1 tabular-nums">
                    Sessão: <strong className="text-slate-700">{formatDate(t.dataSessao)}</strong> •
                    Valor Estimado:{" "}
                    <strong className="text-blue-700">{formatCurrency(t.valorEstimado)}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenQuotation(t.id)}
                    className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold transition"
                  >
                    Abrir Cotação
                  </button>
                  <button
                    type="button"
                    onClick={() => onGoToBiddingRoom(t.id)}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                  >
                    <Gavel className="w-3.5 h-3.5" /> Participar do Pregão / Disputa
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
