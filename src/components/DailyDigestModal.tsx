import {
  AlertTriangle,
  AtSign,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  FileWarning,
  Radar,
  ShieldCheck,
  Truck,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ActiveRole } from "../types";
import type { DailyDigestPayload, DigestActionItem } from "../lib/dailyDigest";

interface DailyDigestModalProps {
  digest: DailyDigestPayload;
  activeRole: ActiveRole;
  userName: string;
  digestEnabled: boolean;
  onToggleDigestEnabled: (enabled: boolean) => void;
  onNavigateItem: (item: DigestActionItem) => void;
  onSnoozeLater: () => void;
  onDismissToday: () => void;
}

export function DailyDigestModal({
  digest,
  activeRole,
  userName,
  digestEnabled,
  onToggleDigestEnabled,
  onNavigateItem,
  onSnoozeLater,
  onDismissToday,
}: DailyDigestModalProps) {
  const renderSection = (
    title: string,
    icon: ReactNode,
    items: DigestActionItem[]
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2">
        <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
          {icon}
          {title} ({items.length})
        </h4>
        <div className="space-y-1.5">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigateItem(item)}
              className={`w-full text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
                item.severity === "critical"
                  ? "bg-rose-50/80 border-rose-200 hover:bg-rose-100/70"
                  : item.severity === "warning"
                    ? "bg-amber-50/80 border-amber-200 hover:bg-amber-100/70"
                    : "bg-slate-50 border-slate-200 hover:bg-blue-50/60"
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                <p className="text-[11px] text-slate-600 truncate mt-0.5">{item.subtitle}</p>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* HEADER */}
        <div className="px-5 py-4 bg-[#041128] text-white flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#00A3FF]" />
              <h2 className="text-base font-extrabold">
                Resumo do Dia — Olá, {userName || "Operador"}
              </h2>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Prioridades operacionais de hoje ({digest.dateIso}) • Clique em qualquer item para
              abrir direto.
            </p>
          </div>
          <button
            type="button"
            onClick={onSnoozeLater}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* CONTENT */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {digest.isAllClear ? (
            <div className="py-10 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">Tudo em dia!</h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Nenhuma sessão crítica, certidão vencendo, conta atrasada ou entrega pendente
                identificada para hoje.
              </p>
            </div>
          ) : (
            <>
              {renderSection(
                "Menções da Equipe",
                <AtSign className="w-3.5 h-3.5 text-[#0077FF]" />,
                digest.unreadMentions
              )}
              {renderSection(
                "Sessões (Hoje/Amanhã) e Prazos de Impugnação (48h)",
                <CalendarClock className="w-3.5 h-3.5 text-rose-600" />,
                digest.sessionsAndDeadlines
              )}
              {renderSection(
                "Licitações Sem Responsável & Minhas em Andamento",
                <UserCheck className="w-3.5 h-3.5 text-[#0077FF]" />,
                digest.tendersQueue
              )}
              {renderSection(
                "Certidões & Documentos Obrigatórios (Vencidos / <=15 dias)",
                <FileWarning className="w-3.5 h-3.5 text-amber-600" />,
                digest.complianceDocs
              )}
              {renderSection(
                "Radar de Oportunidades (Palavras-chave)",
                <Radar className="w-3.5 h-3.5 text-emerald-600" />,
                digest.radarItems
              )}
              {activeRole !== "tecnico" &&
                renderSection(
                  "Financeiro da Semana & NF-e",
                  <Wallet className="w-3.5 h-3.5 text-indigo-600" />,
                  digest.financeAndNfe
                )}
              {renderSection(
                "Garantias & Entregas Próximas do Prazo",
                <Truck className="w-3.5 h-3.5 text-amber-700" />,
                digest.warrantiesAndDeliveries
              )}
            </>
          )}
        </div>

        {/* FOOTER */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={digestEnabled}
              onChange={(e) => onToggleDigestEnabled(e.target.checked)}
              className="rounded border-slate-300 text-[#0077FF]"
            />
            <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
            Mostrar este resumo automaticamente no 1º login do dia
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSnoozeLater}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Ver depois
            </button>
            <button
              type="button"
              onClick={onDismissToday}
              className="px-4 py-2 rounded-xl bg-[#041128] text-white text-xs font-bold hover:bg-slate-800 cursor-pointer flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-emerald-400" />
              Não mostrar hoje
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
