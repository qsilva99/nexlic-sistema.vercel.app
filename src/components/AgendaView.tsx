import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Filter,
  Landmark,
  Link2,
  ListChecks,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
} from "lucide-react";
import {
  AGENDA_EVENT_TYPE_META,
  buildIcsCalendar,
  buildUnifiedAgendaEvents,
  computeAgendaWindowAlerts,
  syncAgendaAlertsToHub,
} from "../lib/agenda";
import { addLocalDays, formatLocalDateBR, todayLocalISO } from "../lib/dates";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  AgendaEvent,
  AgendaEventType,
  AgendaIcsTokenSummary,
  ArpContract,
  ComplianceDoc,
  CoreTask,
  FinanceiroLancamento,
  FinancialGuarantee,
  FinancialRecord,
  LogisticsDelivery,
  PenaltyRecord,
  RbacUser,
  TabId,
  Tender,
} from "../types";

interface AgendaViewProps {
  activeRole: ActiveRole;
  activeEmpresaId: string;
  currentActorName: string;
  teamUsers: RbacUser[];
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  arpContracts: ArpContract[];
  logisticsDeliveries: LogisticsDelivery[];
  financeiroLancamentos: FinanceiroLancamento[];
  financialRecords: FinancialRecord[];
  coreTasks: CoreTask[];
  penalties: PenaltyRecord[];
  financialGuarantees: FinancialGuarantee[];
  hasSupabaseSession: boolean;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onAddTask: (
    task: Omit<CoreTask, "id" | "criadoEm" | "comentarios" | "anexos" | "historico">
  ) => void;
  onNavigateTab: (tab: TabId) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

type AgendaCalendarMode = "mes" | "semana" | "lista";

const WEEKDAY_NAMES = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function renderEventTypeIcon(tipo: AgendaEventType) {
  switch (tipo) {
    case "licitacao":
      return <CalendarIcon className="w-3.5 h-3.5 shrink-0" />;
    case "certidao":
      return <FileCheck2 className="w-3.5 h-3.5 shrink-0" />;
    case "ata_contrato":
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    case "entrega_empenho":
      return <Truck className="w-3.5 h-3.5 shrink-0" />;
    case "financeiro":
      return <Landmark className="w-3.5 h-3.5 shrink-0" />;
    case "tarefa":
      return <ListChecks className="w-3.5 h-3.5 shrink-0" />;
    case "defesa_penalidade":
      return <ShieldAlert className="w-3.5 h-3.5 shrink-0" />;
    case "garantia":
      return <ShieldCheck className="w-3.5 h-3.5 shrink-0" />;
  }
}

export function AgendaView({
  activeRole,
  activeEmpresaId,
  currentActorName,
  teamUsers,
  tenders,
  complianceDocs,
  arpContracts,
  logisticsDeliveries,
  financeiroLancamentos,
  financialRecords,
  coreTasks,
  penalties,
  financialGuarantees,
  hasSupabaseSession,
  apiFetch,
  onAddTask,
  onNavigateTab,
  onNotifyToast,
}: AgendaViewProps) {
  const isTecnico = activeRole === "tecnico";
  const todayIso = todayLocalISO();

  const [mode, setMode] = useState<AgendaCalendarMode>("mes");
  const [cursorIso, setCursorIso] = useState<string>(todayIso);
  const [typeFilter, setTypeFilter] = useState<AgendaEventType | "todos">("todos");
  const [responsavelFilter, setResponsavelFilter] = useState<string>("todos");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Quick Task modal
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDate, setTaskDate] = useState(todayIso);
  const [taskResp, setTaskResp] = useState(currentActorName || "Equipe");
  const [taskPriority, setTaskPriority] = useState<CoreTask["prioridade"]>("alta");

  // ICS Tokens state
  const [tokens, setTokens] = useState<AgendaIcsTokenSummary[]>([]);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [newFeedUrl, setNewFeedUrl] = useState<string | null>(null);
  const [syncingAlerts, setSyncingAlerts] = useState(false);

  const allEvents = useMemo(
    () =>
      buildUnifiedAgendaEvents({
        activeRole,
        tenders,
        complianceDocs,
        arpContracts,
        logisticsDeliveries,
        financeiroLancamentos,
        financialRecords,
        coreTasks,
        penalties,
        financialGuarantees,
        referenceIso: todayIso,
      }),
    [
      activeRole,
      arpContracts,
      complianceDocs,
      coreTasks,
      financialGuarantees,
      financialRecords,
      financeiroLancamentos,
      logisticsDeliveries,
      penalties,
      tenders,
      todayIso,
    ]
  );

  const responsaveisList = useMemo(() => {
    const set = new Set<string>();
    for (const u of teamUsers) {
      if (u.nome?.trim()) set.add(u.nome.trim());
    }
    for (const ev of allEvents) {
      if (ev.responsavel?.trim()) set.add(ev.responsavel.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allEvents, teamUsers]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEvents.filter((ev) => {
      if (typeFilter !== "todos" && ev.tipo !== typeFilter) return false;
      if (
        responsavelFilter !== "todos" &&
        (ev.responsavel || "").toLowerCase() !== responsavelFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ev.titulo.toLowerCase().includes(q) ||
        ev.subtitulo.toLowerCase().includes(q) ||
        ev.tipoLabel.toLowerCase().includes(q) ||
        (ev.responsavel || "").toLowerCase().includes(q)
      );
    });
  }, [allEvents, responsavelFilter, searchQuery, typeFilter]);

  const windowAlerts = useMemo(
    () => computeAgendaWindowAlerts(allEvents, todayIso),
    [allEvents, todayIso]
  );

  const loadIcsTokens = useCallback(async () => {
    if (!hasSupabaseSession) return;
    setTokensLoading(true);
    try {
      const res = await apiFetch("/api/agenda/ics-tokens");
      const data = await safeParseApiResponse<{
        tokens?: AgendaIcsTokenSummary[];
        error?: string;
      }>(res);
      if (data?.tokens) {
        setTokens(data.tokens);
      }
    } catch {
      // non-blocking
    } finally {
      setTokensLoading(false);
    }
  }, [apiFetch, hasSupabaseSession]);

  useEffect(() => {
    void loadIcsTokens();
  }, [loadIcsTokens]);

  // Automaticamente publica alertas D-7 / D-3 / D-1 idempotentes quando houver compromissos
  useEffect(() => {
    if (windowAlerts.length === 0) return;
    void syncAgendaAlertsToHub(
      activeEmpresaId,
      allEvents,
      hasSupabaseSession ? apiFetch : undefined,
      todayIso
    );
  }, [activeEmpresaId, allEvents, apiFetch, hasSupabaseSession, todayIso, windowAlerts.length]);

  const handleManualSyncAlerts = async () => {
    setSyncingAlerts(true);
    try {
      const count = await syncAgendaAlertsToHub(
        activeEmpresaId,
        allEvents,
        hasSupabaseSession ? apiFetch : undefined,
        todayIso
      );
      onNotifyToast(
        count > 0
          ? `${count} alerta(s) D-7/D-3/D-1 sincronizado(s) na Central de Notificações.`
          : "Nenhum compromisso nos marcos D-7, D-3, D-1 ou hoje.",
        "info"
      );
    } finally {
      setSyncingAlerts(false);
    }
  };

  const handleDownloadIcs = () => {
    const content = buildIcsCalendar(filteredEvents);
    const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nexlic-agenda-${todayIso}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onNotifyToast(`Calendário .ics exportado com ${filteredEvents.length} compromisso(s).`);
  };

  const handleGenerateIcsLink = async () => {
    if (!hasSupabaseSession) {
      onNotifyToast(
        "Conecte-se com sua conta Supabase para gerar um link .ics revogável.",
        "error"
      );
      return;
    }
    try {
      const res = await apiFetch("/api/agenda/ics-tokens", { method: "POST" });
      const data = await safeParseApiResponse<{
        tokenRecord?: AgendaIcsTokenSummary;
        feedUrl?: string;
        error?: string;
      }>(res);
      if (!data?.feedUrl) {
        onNotifyToast(data?.error || "Erro ao gerar link .ics.", "error");
        return;
      }
      setNewFeedUrl(data.feedUrl);
      if (data.tokenRecord) {
        setTokens((prev) => [data.tokenRecord!, ...prev]);
      }
      onNotifyToast("Link .ics revogável gerado! Copie e guarde agora.");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao criar token .ics.", "error");
    }
  };

  const handleRevokeToken = async (tokenId: string) => {
    try {
      const res = await apiFetch(`/api/agenda/ics-tokens/${encodeURIComponent(tokenId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        onNotifyToast("Falha ao revogar link .ics.", "error");
        return;
      }
      setTokens((prev) =>
        prev.map((t) =>
          t.id === tokenId ? { ...t, revokedAt: new Date().toISOString() } : t
        )
      );
      onNotifyToast("Link .ics revogado com sucesso.", "info");
    } catch {
      onNotifyToast("Erro ao revogar link .ics.", "error");
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    onAddTask({
      titulo: taskTitle.trim(),
      categoria: "Agenda Unificada",
      prioridade: taskPriority,
      status: "a fazer",
      prazo: taskDate,
      responsavelNome: taskResp || currentActorName || "Equipe",
      criadoPor: currentActorName || "Usuário",
      origem: "manual",
      visivelTecnico: true,
      descricao: `Tarefa criada a partir da Agenda Unificada para ${formatLocalDateBR(taskDate)}.`,
    });
    setTaskTitle("");
    setTaskModalOpen(false);
  };

  // Calendar Grid Helpers
  const [cursorYear, cursorMonth] = useMemo(() => {
    const [y, m] = cursorIso.split("-").map(Number);
    return [y || 2026, (m || 1) - 1];
  }, [cursorIso]);

  const monthCells = useMemo(() => {
    const first = new Date(cursorYear, cursorMonth, 1);
    const startWeekday = first.getDay();
    const gridStart = new Date(cursorYear, cursorMonth, 1 - startWeekday);
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
      cells.push({ iso, day: d.getDate(), inMonth: d.getMonth() === cursorMonth });
    }
    return cells;
  }, [cursorMonth, cursorYear]);

  const weekCells = useMemo(() => {
    const [y, m, d] = cursorIso.split("-").map(Number);
    const base = new Date(y, (m || 1) - 1, d || 1);
    const dow = base.getDay();
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - dow);
    return Array.from({ length: 7 }, (_, i) => {
      const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(
        cur.getDate()
      ).padStart(2, "0")}`;
      return { iso, day: cur.getDate(), label: WEEKDAY_NAMES[i] };
    });
  }, [cursorIso]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, AgendaEvent[]>();
    for (const ev of filteredEvents) {
      const arr = map.get(ev.dataIso) || [];
      arr.push(ev);
      map.set(ev.dataIso, arr);
    }
    return map;
  }, [filteredEvents]);

  const shiftPeriod = (dir: -1 | 1) => {
    if (mode === "semana") {
      setCursorIso((prev) => addLocalDays(prev, dir * 7));
      return;
    }
    const target = new Date(cursorYear, cursorMonth + dir, 1);
    setCursorIso(
      `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-01`
    );
  };

  const monthTitle = useMemo(() => {
    const dt = new Date(cursorYear, cursorMonth, 1);
    return dt.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  }, [cursorMonth, cursorYear]);

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[#0077FF]" />
            Agenda Unificada NEXLIC
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Visão consolidada de sessões de licitação, impugnações, certidões, atas/contratos, entregas, tarefas e defesas — com alertas automáticos D-7, D-3 e D-1 e feed .ics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingAlerts}
            onClick={() => void handleManualSyncAlerts()}
            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5 text-[#0077FF]" />
            Alertas D-7/D-3/D-1 ({windowAlerts.length})
          </button>
          <button
            type="button"
            onClick={handleDownloadIcs}
            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar .ics
          </button>
          <button
            type="button"
            onClick={() => {
              setTaskDate(cursorIso || todayIso);
              setTaskModalOpen(true);
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Criar tarefa
          </button>
        </div>
      </div>

      {isTecnico && (
        <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-600 shrink-0" />
          <span>
            Perfil Técnico ativo (RBAC): vencimentos financeiros e garantias financeiras estão ocultos nesta agenda.
          </span>
        </div>
      )}

      {/* FILTERS & VIEW SWITCHER */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {(
              [
                { id: "mes", label: "Mês" },
                { id: "semana", label: "Semana" },
                { id: "lista", label: "Lista" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  mode === opt.id
                    ? "bg-[#041128] text-white"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              aria-label="Período anterior"
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 text-slate-700" />
            </button>
            <button
              type="button"
              onClick={() => setCursorIso(todayIso)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 capitalize cursor-pointer"
            >
              {monthTitle}
            </button>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              aria-label="Próximo período"
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 text-slate-700" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
          <select
            aria-label="Filtrar por tipo de compromisso"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as AgendaEventType | "todos")}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
          >
            <option value="todos">Todos os módulos ({allEvents.length})</option>
            {(Object.keys(AGENDA_EVENT_TYPE_META) as AgendaEventType[])
              .filter((k) => !(isTecnico && (k === "financeiro" || k === "garantia")))
              .map((k) => (
                <option key={k} value={k}>
                  {AGENDA_EVENT_TYPE_META[k].label}
                </option>
              ))}
          </select>

          <select
            aria-label="Filtrar por responsável"
            value={responsavelFilter}
            onChange={(e) => setResponsavelFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
          >
            <option value="todos">Todos responsáveis</option>
            {responsaveisList.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar processo, órgão, tarefa..."
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-52"
          />
        </div>
      </div>

      {/* LEGEND */}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(AGENDA_EVENT_TYPE_META) as AgendaEventType[])
          .filter((k) => !(isTecnico && (k === "financeiro" || k === "garantia")))
          .map((k) => {
            const meta = AGENDA_EVENT_TYPE_META[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => setTypeFilter((prev) => (prev === k ? "todos" : k))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  typeFilter === k ? "ring-2 ring-[#0077FF]" : ""
                } ${meta.badgeClass}`}
              >
                {renderEventTypeIcon(k)}
                {meta.label}
              </button>
            );
          })}
      </div>

      {/* CALENDAR VIEWS */}
      {mode === "mes" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
            {WEEKDAY_NAMES.map((w) => (
              <div
                key={w}
                className="p-2.5 text-center text-[11px] font-extrabold uppercase tracking-wider text-slate-600"
              >
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
            {monthCells.map((cell) => {
              const dayEvents = eventsByDate.get(cell.iso) || [];
              const isToday = cell.iso === todayIso;
              return (
                <div
                  key={cell.iso}
                  className={`min-h-[112px] p-2 space-y-1.5 ${
                    cell.inMonth ? "bg-white" : "bg-slate-50/70"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-extrabold tabular-nums px-1.5 py-0.5 rounded ${
                        isToday
                          ? "bg-[#0077FF] text-white"
                          : cell.inMonth
                            ? "text-slate-900"
                            : "text-slate-400"
                      }`}
                    >
                      {cell.day}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTaskDate(cell.iso);
                        setTaskModalOpen(true);
                      }}
                      aria-label={`Nova tarefa em ${formatLocalDateBR(cell.iso)}`}
                      className="text-slate-400 hover:text-[#0077FF] p-0.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1">
                    {dayEvents.slice(0, 3).map((ev) => {
                      const meta = AGENDA_EVENT_TYPE_META[ev.tipo];
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => onNavigateTab(ev.targetTab)}
                          title={`${ev.tipoLabel}: ${ev.titulo} — ${ev.subtitulo}`}
                          className={`w-full text-left px-1.5 py-1 rounded border text-[10px] font-bold flex items-center gap-1 truncate cursor-pointer hover:opacity-90 ${meta.badgeClass}`}
                        >
                          {renderEventTypeIcon(ev.tipo)}
                          <span className="truncate">{ev.titulo}</span>
                        </button>
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCursorIso(cell.iso);
                          setMode("lista");
                        }}
                        className="text-[10px] font-bold text-[#0062D6] hover:underline cursor-pointer"
                      >
                        +{dayEvents.length - 3} compromisso(s)
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {mode === "semana" && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekCells.map((cell) => {
            const dayEvents = eventsByDate.get(cell.iso) || [];
            const isToday = cell.iso === todayIso;
            return (
              <div
                key={cell.iso}
                className={`bg-white rounded-2xl border p-3 space-y-2.5 min-h-[260px] ${
                  isToday ? "border-[#0077FF] ring-1 ring-[#0077FF]/30" : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase text-slate-500 block">
                      {cell.label}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {formatLocalDateBR(cell.iso)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTaskDate(cell.iso);
                      setTaskModalOpen(true);
                    }}
                    aria-label={`Adicionar tarefa em ${formatLocalDateBR(cell.iso)}`}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {dayEvents.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-4 text-center">Sem eventos</p>
                ) : (
                  <div className="space-y-2">
                    {dayEvents.map((ev) => {
                      const meta = AGENDA_EVENT_TYPE_META[ev.tipo];
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => onNavigateTab(ev.targetTab)}
                          className={`w-full text-left p-2 rounded-xl border text-[11px] space-y-1 cursor-pointer ${meta.badgeClass}`}
                        >
                          <div className="flex items-center gap-1 font-extrabold">
                            {renderEventTypeIcon(ev.tipo)}
                            <span className="truncate">{ev.titulo}</span>
                          </div>
                          <p className="text-[10px] opacity-90 line-clamp-2">{ev.subtitulo}</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {mode === "lista" && (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {filteredEvents.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Nenhum compromisso encontrado para os filtros atuais.
            </div>
          ) : (
            filteredEvents.map((ev) => {
              const meta = AGENDA_EVENT_TYPE_META[ev.tipo];
              return (
                <div
                  key={ev.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold shrink-0 ${meta.badgeClass}`}
                    >
                      {renderEventTypeIcon(ev.tipo)}
                      {ev.tipoLabel}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                        {ev.urgente && <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                        <span className="truncate">{ev.titulo}</span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {ev.subtitulo}
                        {ev.responsavel ? ` · Resp.: ${ev.responsavel}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-extrabold text-slate-800 tabular-nums inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {formatLocalDateBR(ev.dataIso)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigateTab(ev.targetTab)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-bold text-[#0062D6] inline-flex items-center gap-1 cursor-pointer"
                    >
                      Abrir <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* REVOCABLE .ICS FEED MANAGEMENT */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#0077FF]" />
              Assinatura Externa (.ics) para Google Calendar / Outlook
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Gere um link pessoal protegido por token revogável de alta entropia (hash SHA-256 no banco). Revogue a qualquer momento caso seja exposto.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadIcsTokens()}
              className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${tokensLoading ? "animate-spin" : ""}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={() => void handleGenerateIcsLink()}
              className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#00D4AA]" />
              Gerar Novo Link .ics
            </button>
          </div>
        </div>

        {newFeedUrl && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs">
            <p className="font-bold text-emerald-950">
              Novo link .ics gerado (por segurança, ele é exibido apenas agora):
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 font-mono text-[11px] text-slate-900 break-all">
                {newFeedUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(newFeedUrl);
                  onNotifyToast("Link .ics copiado para a área de transferência.");
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Copiar URL
              </button>
            </div>
          </div>
        )}

        {tokens.length > 0 && (
          <div className="space-y-2">
            {tokens.map((tk) => (
              <div
                key={tk.id}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900">{tk.userNome}</span>
                  <span className="text-slate-500 ml-2 tabular-nums">
                    Criado em {formatLocalDateBR(tk.createdAt)} · Perfil {tk.userRole}
                  </span>
                </div>
                {tk.revokedAt ? (
                  <span className="text-[11px] font-bold text-rose-700">
                    Revogado em {formatLocalDateBR(tk.revokedAt)}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleRevokeToken(tk.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Revogar Link
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CREATE TASK MODAL */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTask}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Nova Tarefa pela Agenda
              </h3>
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Título da Tarefa *</label>
              <input
                type="text"
                required
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Ex.: Validar CND Federal antes da sessão"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prazo</label>
                <input
                  type="date"
                  value={taskDate}
                  onChange={(e) => setTaskDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prioridade</label>
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as CoreTask["prioridade"])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="baixa">Baixa</option>
                  <option value="media">Média</option>
                  <option value="alta">Alta</option>
                  <option value="critica">Crítica</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Responsável</label>
              <input
                type="text"
                list="agenda-team-users"
                value={taskResp}
                onChange={(e) => setTaskResp(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
              <datalist id="agenda-team-users">
                {responsaveisList.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
              >
                Criar Tarefa
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
