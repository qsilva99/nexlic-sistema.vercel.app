import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Filter,
  Kanban,
  List,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { canRoleViewApproval, sanitizeApprovalForRole } from "../lib/erpCoreSync";
import { HUMAN_AUTHORIZATION_REQUIRED_ACTIONS } from "../lib/automationEngine";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import {
  dispatchDailyDigestExternalAlert,
  fetchExternalAlertChannelStatus,
  listNotifications,
  markAllHubNotificationsRead,
  markHubNotificationRead,
  subscribeNotificationHub,
  testExternalAlertChannel,
} from "../services/notificationHub";
import type {
  ActiveRole,
  CoreApproval,
  CoreApprovalStatus,
  CoreNotification,
  CoreTask,
  CoreTaskPriority,
  CoreTaskStatus,
  EventSeverityDb,
  NotificationChannelPrefs,
  NotificationHubItem,
  RbacUser,
  Tender,
} from "../types";

interface TaskNotificationCenterViewProps {
  activeRole: ActiveRole;
  activeEmpresaId?: string;
  authUser: RbacUser;
  users: RbacUser[];
  tenders: Tender[];
  tasks: CoreTask[];
  notifications: CoreNotification[];
  approvals: CoreApproval[];
  prefs: NotificationChannelPrefs;
  onAddTask: (task: Omit<CoreTask, "id" | "criadoEm" | "comentarios" | "anexos" | "historico">) => void;
  onUpdateTask: (taskId: string, patch: Partial<CoreTask>, historyNote?: string) => void;
  onAddTaskComment: (taskId: string, text: string) => void;
  onAddTaskAttachmentMeta: (taskId: string, fileName: string) => void;
  onDeleteTask: (taskId: string) => void;
  onMarkNotificationRead: (notifId: string, read?: boolean) => void;
  onResolveNotification: (
    notifId: string,
    nota: string,
    responsavelNome?: string,
    prazo?: string
  ) => void;
  onMarkAllNotificationsRead: () => void;
  onSaveNotificationPrefs: (next: NotificationChannelPrefs) => void;
  onDecideApproval: (
    approvalId: string,
    status: Extract<CoreApprovalStatus, "aprovado" | "rejeitado">,
    justificativa: string
  ) => void;
  onOpenTender?: (tenderId: string) => void;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onBuildDailyDigestSummary?: () => { dateIso: string; title: string; message: string } | null;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

type CenterSubTab = "tarefas" | "notificacoes" | "aprovacoes";
type TaskViewMode = "lista" | "kanban" | "calendario";
type TaskScopeMode = "minhas" | "equipe" | "todas";

const PRIORITY_BADGE: Record<CoreTaskPriority, string> = {
  baixa: "bg-slate-100 text-slate-700 border-slate-200",
  media: "bg-blue-50 text-blue-800 border-blue-200",
  alta: "bg-amber-50 text-amber-800 border-amber-200",
  critica: "bg-rose-50 text-rose-800 border-rose-200",
};

const STATUS_LABEL: Record<CoreTaskStatus, string> = {
  "a fazer": "A Fazer",
  fazendo: "Em Execução",
  bloqueado: "Bloqueado",
  feito: "Concluído",
};

const SEVERITY_BADGE: Record<EventSeverityDb, string> = {
  CRITICO: "bg-rose-100 text-rose-800 border-rose-300",
  IMPORTANTE: "bg-amber-100 text-amber-900 border-amber-300",
  INFORMATIVO: "bg-sky-100 text-sky-800 border-sky-200",
};

export function TaskNotificationCenterView({
  activeRole,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  authUser,
  users,
  tenders,
  tasks,
  notifications,
  approvals,
  prefs,
  onAddTask,
  onUpdateTask,
  onAddTaskComment,
  onAddTaskAttachmentMeta,
  onDeleteTask,
  onMarkNotificationRead,
  onResolveNotification,
  onMarkAllNotificationsRead,
  onSaveNotificationPrefs,
  onDecideApproval,
  onOpenTender,
  apiFetch,
  onBuildDailyDigestSummary,
  onNotify,
}: TaskNotificationCenterViewProps) {
  const [subTab, setSubTab] = useState<CenterSubTab>("tarefas");
  const [taskView, setTaskView] = useState<TaskViewMode>("lista");
  const [taskScope, setTaskScope] = useState<TaskScopeMode>("todas");
  const [taskFilterPriority, setTaskFilterPriority] = useState<string>("todas");
  const [taskFilterStatus, setTaskFilterStatus] = useState<string>("todos");
  const [taskSearch, setTaskSearch] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState("");
  const [attachmentInput, setAttachmentInput] = useState("");

  // New Task Form
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskCategory, setNewTaskCategory] = useState("Licitação");
  const [newTaskPriority, setNewTaskPriority] = useState<CoreTaskPriority>("media");
  const [newTaskOwner, setNewTaskOwner] = useState(authUser.nome || "Equipe");
  const [newTaskDeadline, setNewTaskDeadline] = useState(() =>
    addLocalDays(todayLocalISO(), 2)
  );
  const [newTaskTenderId, setNewTaskTenderId] = useState("");
  const [newTaskDesc, setNewTaskDesc] = useState("");

  // Notifications state
  const [notifBox, setNotifBox] = useState<"caixa" | "historico" | "preferencias">("caixa");
  const [externalStatus, setExternalStatus] = useState<{
    webhookConfigured: boolean;
    emailConfigured: boolean;
    anyConfigured: boolean;
    providerSummary: string;
  } | null>(null);
  const [testingExternal, setTestingExternal] = useState(false);
  const [sendingDigestExternal, setSendingDigestExternal] = useState(false);
  const [externalTestFeedback, setExternalTestFeedback] = useState<string | null>(null);
  const [notifSeverity, setNotifSeverity] = useState<string>("TODAS");
  const [notifUnreadOnly, setNotifUnreadOnly] = useState(false);
  const [resolveTargetId, setResolveTargetId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [resolveOwner, setResolveOwner] = useState(authUser.nome || "");
  const [resolveDeadline, setResolveDeadline] = useState("");
  const [draftPrefs, setDraftPrefs] = useState<NotificationChannelPrefs>(prefs);
  const [newMutedCategory, setNewMutedCategory] = useState("");

  // Approvals state
  const [approvalFilter, setApprovalFilter] = useState<"pendentes" | "historico">("pendentes");
  const [approvalNoteById, setApprovalNoteById] = useState<Record<string, string>>({});
  const [hubNotifications, setHubNotifications] = useState<NotificationHubItem[]>([]);

  useEffect(() => {
    let active = true;
    void listNotifications(activeEmpresaId).then((items) => {
      if (active) setHubNotifications(items);
    });
    const unsubscribe = subscribeNotificationHub((empId, items) => {
      if (active && empId === activeEmpresaId) {
        setHubNotifications(items);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [activeEmpresaId]);

  useEffect(() => {
    setDraftPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!apiFetch || notifBox !== "preferencias") return;
    void fetchExternalAlertChannelStatus(apiFetch).then((st) => {
      if (st) setExternalStatus(st);
    });
  }, [apiFetch, notifBox]);

  const visibleTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    return tasks
      .filter((t) => activeRole !== "tecnico" || t.visivelTecnico)
      .filter((t) => {
        if (taskScope === "minhas") {
          const isMine =
            (t.responsavelId && t.responsavelId === authUser.id) ||
            t.responsavelNome.toLowerCase().includes(authUser.nome.toLowerCase());
          if (!isMine) return false;
        }
        if (taskFilterPriority !== "todas" && t.prioridade !== taskFilterPriority) return false;
        if (taskFilterStatus !== "todos" && t.status !== taskFilterStatus) return false;
        if (q) {
          const hay = `${t.titulo} ${t.categoria} ${t.responsavelNome} ${t.numeroPregao || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [tasks, activeRole, taskScope, authUser, taskFilterPriority, taskFilterStatus, taskSearch]);

  const selectedTask = useMemo(
    () => visibleTasks.find((t) => t.id === selectedTaskId) || tasks.find((t) => t.id === selectedTaskId) || null,
    [visibleTasks, tasks, selectedTaskId]
  );

  const visibleNotifications = useMemo(() => {
    return notifications
      .filter((n) => activeRole !== "tecnico" || n.visivelTecnico)
      .filter((n) => (notifBox === "caixa" ? !n.resolvida : n.resolvida))
      .filter((n) => notifSeverity === "TODAS" || n.gravidade === notifSeverity)
      .filter((n) => !notifUnreadOnly || !n.lida);
  }, [notifications, activeRole, notifBox, notifSeverity, notifUnreadOnly]);

  const visibleApprovals = useMemo(() => {
    return approvals
      .filter((a) => canRoleViewApproval(a, activeRole))
      .map((a) => sanitizeApprovalForRole(a, activeRole))
      .filter((a) => (approvalFilter === "pendentes" ? a.status === "pendente" : a.status !== "pendente"));
  }, [approvals, activeRole, approvalFilter]);

  const unreadNotifCount = useMemo(
    () =>
      notifications.filter(
        (n) => (activeRole !== "tecnico" || n.visivelTecnico) && !n.lida && !n.resolvida
      ).length,
    [notifications, activeRole]
  );

  const pendingApprovalsCount = useMemo(
    () =>
      approvals.filter((a) => canRoleViewApproval(a, activeRole) && a.status === "pendente")
        .length,
    [approvals, activeRole]
  );

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) {
      onNotify("Informe o título da tarefa.", "error");
      return;
    }
    const linkedTender = tenders.find((t) => t.id === newTaskTenderId);
    const matchedUser = users.find((u) => u.nome === newTaskOwner);
    onAddTask({
      licitacaoId: linkedTender?.id,
      numeroPregao: linkedTender?.numeroPregao,
      titulo: newTaskTitle.trim(),
      descricao: newTaskDesc.trim() || undefined,
      categoria: newTaskCategory,
      prioridade: newTaskPriority,
      status: "a fazer",
      responsavelId: matchedUser?.id,
      responsavelNome: newTaskOwner.trim() || authUser.nome,
      prazo: newTaskDeadline,
      criadoPor: authUser.nome,
      origem: "manual",
      visivelTecnico: !/financ|compra|fatur/i.test(newTaskCategory),
    });
    setNewTaskTitle("");
    setNewTaskDesc("");
    setShowNewTask(false);
  };

  const tasksByDate = useMemo(() => {
    const groups = new Map<string, CoreTask[]>();
    for (const t of visibleTasks) {
      const key = t.prazo ? t.prazo.slice(0, 10) : "Sem prazo";
      const cur = groups.get(key) || [];
      cur.push(t);
      groups.set(key, cur);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [visibleTasks]);

  return (
    <div className="space-y-6">
      {/* HEADER & KPI STRIP */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-[#0077FF]" />
              Central de Tarefas, Notificações & Aprovações RBAC
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Dados persistidos nas tabelas centrais <span className="font-mono">tarefas</span>,{" "}
              <span className="font-mono">notificacoes</span>,{" "}
              <span className="font-mono">eventos</span> e{" "}
              <span className="font-mono">aprovacoes</span> com histórico preservado.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSubTab("tarefas")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                subTab === "tarefas"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              Tarefas ({visibleTasks.filter((t) => t.status !== "feito").length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("notificacoes")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                subTab === "notificacoes"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Bell className="w-4 h-4" />
              Notificações
              {unreadNotifCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] tabular-nums">
                  {unreadNotifCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab("aprovacoes")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                subTab === "aprovacoes"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <UserCheck className="w-4 h-4" />
              Aprovações RBAC
              {pendingApprovalsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] tabular-nums">
                  {pendingApprovalsCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1: TAREFAS (LISTA / KANBAN / CALENDÁRIO)                     */}
      {/* ===================================================================== */}
      {subTab === "tarefas" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(["minhas", "equipe", "todas"] as TaskScopeMode[]).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => setTaskScope(scope)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    taskScope === scope
                      ? "bg-[#0077FF] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {scope === "minhas" ? "Minhas Tarefas" : scope === "equipe" ? "Equipe" : "Todas"}
                </button>
              ))}

              <select
                value={taskFilterPriority}
                onChange={(e) => setTaskFilterPriority(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value="todas">Prioridade: Todas</option>
                <option value="critica">Crítica</option>
                <option value="alta">Alta</option>
                <option value="media">Média</option>
                <option value="baixa">Baixa</option>
              </select>

              <select
                value={taskFilterStatus}
                onChange={(e) => setTaskFilterStatus(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                <option value="todos">Status: Todos</option>
                <option value="a fazer">A Fazer</option>
                <option value="fazendo">Em Execução</option>
                <option value="bloqueado">Bloqueado</option>
                <option value="feito">Concluído</option>
              </select>

              <input
                type="search"
                value={taskSearch}
                onChange={(e) => setTaskSearch(e.target.value)}
                placeholder="Buscar tarefa, pregão, responsável..."
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs w-52"
              />
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setTaskView("lista")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                    taskView === "lista" ? "bg-white shadow-xs text-slate-900" : "text-slate-600"
                  }`}
                >
                  <List className="w-3.5 h-3.5" /> Lista
                </button>
                <button
                  type="button"
                  onClick={() => setTaskView("kanban")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                    taskView === "kanban" ? "bg-white shadow-xs text-slate-900" : "text-slate-600"
                  }`}
                >
                  <Kanban className="w-3.5 h-3.5" /> Kanban
                </button>
                <button
                  type="button"
                  onClick={() => setTaskView("calendario")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                    taskView === "calendario" ? "bg-white shadow-xs text-slate-900" : "text-slate-600"
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" /> Calendário
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowNewTask((v) => !v)}
                className="px-3 py-1.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Nova Tarefa
              </button>
            </div>
          </div>

          {showNewTask && (
            <form
              onSubmit={handleCreateTask}
              className="bg-white rounded-2xl border border-blue-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
            >
              <input
                type="text"
                required
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Título da tarefa"
                className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as CoreTaskPriority)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="baixa">Prioridade Baixa</option>
                <option value="media">Prioridade Média</option>
                <option value="alta">Prioridade Alta</option>
                <option value="critica">Prioridade Crítica</option>
              </select>
              <input
                type="text"
                value={newTaskCategory}
                onChange={(e) => setNewTaskCategory(e.target.value)}
                placeholder="Categoria (ex: Documentação, Cotação)"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <select
                value={newTaskOwner}
                onChange={(e) => setNewTaskOwner(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value={authUser.nome}>{authUser.nome} (Eu)</option>
                {users
                  .filter((u) => u.nome !== authUser.nome)
                  .map((u) => (
                    <option key={u.id} value={u.nome}>
                      {u.nome} ({u.role})
                    </option>
                  ))}
              </select>
              <input
                type="date"
                value={newTaskDeadline}
                onChange={(e) => setNewTaskDeadline(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <select
                value={newTaskTenderId}
                onChange={(e) => setNewTaskTenderId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="">Sem vínculo com licitação</option>
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numeroPregao} — {t.orgao}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newTaskDesc}
                onChange={(e) => setNewTaskDesc(e.target.value)}
                placeholder="Descrição / instruções"
                className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <div className="md:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewTask(false)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                >
                  Salvar Tarefa
                </button>
              </div>
            </form>
          )}

          {/* TASK VIEWS */}
          {taskView === "lista" && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              {visibleTasks.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhuma tarefa encontrada para os filtros selecionados.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {visibleTasks.map((t) => (
                    <div
                      key={t.id}
                      className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/80"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                              PRIORITY_BADGE[t.prioridade]
                            }`}
                          >
                            {t.prioridade}
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {t.categoria}
                          </span>
                          {t.numeroPregao && (
                            <button
                              type="button"
                              onClick={() => t.licitacaoId && onOpenTender?.(t.licitacaoId)}
                              className="text-[11px] font-bold text-[#0062D6] hover:underline cursor-pointer"
                            >
                              {t.numeroPregao}
                            </button>
                          )}
                          <span className="text-[10px] text-slate-400">origem: {t.origem}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedTaskId(t.id)}
                          className={`text-sm font-bold text-left cursor-pointer hover:text-[#0062D6] ${
                            t.status === "feito" ? "line-through text-slate-400" : "text-slate-900"
                          }`}
                        >
                          {t.titulo}
                        </button>
                        <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3">
                          <span>Responsável: <strong>{t.responsavelNome}</strong></span>
                          {t.prazo && <span>Prazo: {t.prazo.slice(0, 10)}</span>}
                          <span>Comentários: {t.comentarios.length}</span>
                          <span>Anexos: {t.anexos.length}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={t.status}
                          onChange={(e) =>
                            onUpdateTask(
                              t.id,
                              {
                                status: e.target.value as CoreTaskStatus,
                                concluidoEm:
                                  e.target.value === "feito" ? new Date().toISOString() : undefined,
                              },
                              `Status alterado para ${STATUS_LABEL[e.target.value as CoreTaskStatus]}`
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
                        >
                          <option value="a fazer">A Fazer</option>
                          <option value="fazendo">Em Execução</option>
                          <option value="bloqueado">Bloqueado</option>
                          <option value="feito">Concluído</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setSelectedTaskId(t.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Detalhes
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {taskView === "kanban" && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {(["a fazer", "fazendo", "bloqueado", "feito"] as CoreTaskStatus[]).map((col) => {
                const colItems = visibleTasks.filter((t) => t.status === col);
                return (
                  <div
                    key={col}
                    className="bg-slate-100/80 rounded-2xl border border-slate-200 p-3 space-y-2.5 min-h-[260px]"
                  >
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-extrabold text-slate-800 uppercase">
                        {STATUS_LABEL[col]}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white text-slate-700 tabular-nums">
                        {colItems.length}
                      </span>
                    </div>
                    {colItems.map((t) => (
                      <div
                        key={t.id}
                        className="bg-white rounded-xl border border-slate-200 p-3 space-y-2 shadow-2xs"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                              PRIORITY_BADGE[t.prioridade]
                            }`}
                          >
                            {t.prioridade}
                          </span>
                          {t.prazo && (
                            <span className="text-[10px] text-slate-500 tabular-nums">
                              {t.prazo.slice(0, 10)}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedTaskId(t.id)}
                          className="text-xs font-bold text-slate-900 text-left hover:text-[#0062D6] cursor-pointer block"
                        >
                          {t.titulo}
                        </button>
                        <p className="text-[11px] text-slate-500">
                          {t.responsavelNome} {t.numeroPregao ? `• ${t.numeroPregao}` : ""}
                        </p>
                        <select
                          value={t.status}
                          onChange={(e) =>
                            onUpdateTask(t.id, {
                              status: e.target.value as CoreTaskStatus,
                              concluidoEm:
                                e.target.value === "feito" ? new Date().toISOString() : undefined,
                            })
                          }
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                        >
                          <option value="a fazer">A Fazer</option>
                          <option value="fazendo">Em Execução</option>
                          <option value="bloqueado">Bloqueado</option>
                          <option value="feito">Concluído</option>
                        </select>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {taskView === "calendario" && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
              {tasksByDate.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Sem prazos cadastrados nas tarefas filtradas.
                </p>
              ) : (
                tasksByDate.map(([dateKey, items]) => (
                  <div key={dateKey} className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#0077FF]" />
                        {dateKey}
                      </span>
                      <span className="text-[11px] text-slate-500">{items.length} tarefa(s)</span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {items.map((t) => (
                        <div
                          key={t.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <button
                              type="button"
                              onClick={() => setSelectedTaskId(t.id)}
                              className="font-bold text-slate-900 hover:text-[#0062D6] cursor-pointer"
                            >
                              {t.titulo}
                            </button>
                            <p className="text-[11px] text-slate-500">
                              {t.responsavelNome} • {STATUS_LABEL[t.status]}
                            </p>
                          </div>
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                              PRIORITY_BADGE[t.prioridade]
                            }`}
                          >
                            {t.prioridade}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TASK DETAIL DRAWER */}
          {selectedTask && (
            <div className="bg-white rounded-2xl border-2 border-[#0077FF]/40 p-5 space-y-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {selectedTask.titulo}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Responsável: {selectedTask.responsavelNome} • Criado por {selectedTask.criadoPor}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {activeRole === "admin" && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteTask(selectedTask.id);
                        setSelectedTaskId(null);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 cursor-pointer"
                    >
                      Excluir
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedTaskId(null)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              {selectedTask.descricao && (
                <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  {selectedTask.descricao}
                </p>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[#0077FF]" /> Comentários (
                    {selectedTask.comentarios.length})
                  </h4>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {selectedTask.comentarios.map((c) => (
                      <div key={c.id} className="p-2 rounded-lg bg-slate-50 text-xs border border-slate-100">
                        <span className="font-bold text-slate-800">{c.autorNome}: </span>
                        <span className="text-slate-700">{c.texto}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      placeholder="Adicionar comentário..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!commentInput.trim()) return;
                        onAddTaskComment(selectedTask.id, commentInput.trim());
                        setCommentInput("");
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                    >
                      Enviar
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-[#0077FF]" /> Anexos (
                    {selectedTask.anexos.length}) & Histórico ({selectedTask.historico.length})
                  </h4>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={attachmentInput}
                      onChange={(e) => setAttachmentInput(e.target.value)}
                      placeholder="Registrar nome/referência do documento anexo..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!attachmentInput.trim()) return;
                        onAddTaskAttachmentMeta(selectedTask.id, attachmentInput.trim());
                        setAttachmentInput("");
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      Anexar
                    </button>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] text-slate-600">
                    {selectedTask.anexos.map((a) => (
                      <div key={a.id} className="text-blue-700 font-semibold">
                        📎 {a.nome} ({a.enviadoPor})
                      </div>
                    ))}
                    {selectedTask.historico.map((h) => (
                      <div key={h.id} className="text-slate-500">
                        • {h.dataHora.slice(0, 16).replace("T", " ")} — {h.usuario}: {h.acao}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: NOTIFICAÇÕES (CAIXA / HISTÓRICO / PREFERÊNCIAS OFICIAIS)   */}
      {/* ===================================================================== */}
      {subTab === "notificacoes" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setNotifBox("caixa")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  notifBox === "caixa" ? "bg-[#0077FF] text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                Caixa Ativa ({unreadNotifCount} não lidas)
              </button>
              <button
                type="button"
                onClick={() => setNotifBox("historico")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  notifBox === "historico" ? "bg-[#0077FF] text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                Histórico Resolvido
              </button>
              <button
                type="button"
                onClick={() => setNotifBox("preferencias")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                  notifBox === "preferencias"
                    ? "bg-[#0077FF] text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                <Settings className="w-3.5 h-3.5" /> Preferências & Canais Oficiais
              </button>

              {notifBox !== "preferencias" && (
                <>
                  <select
                    value={notifSeverity}
                    onChange={(e) => setNotifSeverity(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    <option value="TODAS">Gravidade: Todas</option>
                    <option value="CRITICO">CRÍTICO</option>
                    <option value="IMPORTANTE">IMPORTANTE</option>
                    <option value="INFORMATIVO">INFORMATIVO</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifUnreadOnly}
                      onChange={(e) => setNotifUnreadOnly(e.target.checked)}
                    />
                    Só não lidas
                  </label>
                </>
              )}
            </div>

            {notifBox === "caixa" && unreadNotifCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllNotificationsRead}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Marcar todas como lidas
              </button>
            )}
          </div>

          {notifBox === "preferencias" ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
                <strong>Governança de Disparo:</strong> Os canais externos utilizam apenas{" "}
                <strong>provedores oficiais autorizados</strong> (Resend / SendGrid / SMTP corporativo e WhatsApp Business Cloud API da Meta). Nenhuma automação não autorizada em conta pessoal é utilizada.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftPrefs.receberCritico}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({ ...p, receberCritico: e.target.checked }))
                    }
                  />
                  Alertas CRÍTICOS (suspensão, revogação, convocação)
                </label>
                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftPrefs.receberImportante}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({ ...p, receberImportante: e.target.checked }))
                    }
                  />
                  Alertas IMPORTANTES (homologação, ata, contrato)
                </label>
                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftPrefs.receberInformativo}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({ ...p, receberInformativo: e.target.checked }))
                    }
                  />
                  Alertas INFORMATIVOS (atualizações gerais)
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftPrefs.canais.emailOficial}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          canais: { ...p.canais, emailOficial: e.target.checked },
                        }))
                      }
                    />
                    Preparar envio via E-mail Transacional Oficial
                  </label>
                  <select
                    value={draftPrefs.canais.emailProvedor || "Resend"}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        canais: {
                          ...p.canais,
                          emailProvedor: e.target.value as NotificationChannelPrefs["canais"]["emailProvedor"],
                        },
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    <option value="Resend">Resend API</option>
                    <option value="SendGrid">SendGrid API</option>
                    <option value="SMTP Corporativo">SMTP Corporativo</option>
                  </select>
                  <input
                    type="email"
                    value={draftPrefs.canais.emailDestino || ""}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        canais: { ...p.canais, emailDestino: e.target.value },
                      }))
                    }
                    placeholder="E-mail de destino corporativo"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>

                <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftPrefs.canais.whatsappOficial}
                      onChange={(e) =>
                        setDraftPrefs((p) => ({
                          ...p,
                          canais: { ...p.canais, whatsappOficial: e.target.checked },
                        }))
                      }
                    />
                    Preparar envio via WhatsApp Business Oficial
                  </label>
                  <select
                    value={
                      draftPrefs.canais.whatsappProvedor || "WhatsApp Business Cloud API (Meta)"
                    }
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        canais: {
                          ...p.canais,
                          whatsappProvedor:
                            e.target.value as NotificationChannelPrefs["canais"]["whatsappProvedor"],
                        },
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    <option value="WhatsApp Business Cloud API (Meta)">
                      WhatsApp Business Cloud API (Meta)
                    </option>
                    <option value="Gupshup Oficial">Gupshup BSP Oficial</option>
                  </select>
                  <input
                    type="text"
                    value={draftPrefs.canais.whatsappDestino || ""}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        canais: { ...p.canais, whatsappDestino: e.target.value },
                      }))
                    }
                    placeholder="+5571999990000"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-800">
                  Categorias Silenciadas ({draftPrefs.categoriasSilenciadas.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {draftPrefs.categoriasSilenciadas.map((cat) => (
                    <span
                      key={cat}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs flex items-center gap-1.5"
                    >
                      {cat}
                      <button
                        type="button"
                        onClick={() =>
                          setDraftPrefs((p) => ({
                            ...p,
                            categoriasSilenciadas: p.categoriasSilenciadas.filter((c) => c !== cat),
                          }))
                        }
                        className="text-rose-600 font-bold cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newMutedCategory}
                      onChange={(e) => setNewMutedCategory(e.target.value)}
                      placeholder="Silenciar categoria..."
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = newMutedCategory.trim();
                        if (!val) return;
                        setDraftPrefs((p) => ({
                          ...p,
                          categoriasSilenciadas: Array.from(
                            new Set([...p.categoriasSilenciadas, val])
                          ),
                        }));
                        setNewMutedCategory("");
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-bold cursor-pointer"
                    >
                      Adicionar
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900">
                      Dispatcher Externo (Servidor / Edge Function)
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Status no servidor:{" "}
                      <strong>{externalStatus ? externalStatus.providerSummary : "verificando..."}</strong>
                      . Configure <code>ALERT_WEBHOOK_URL</code> e/ou{" "}
                      <code>RESEND_API_KEY</code> + <code>ALERT_EMAIL_TO</code> nos Secrets do servidor e da Edge Function.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeRole === "admin" && apiFetch && (
                      <button
                        type="button"
                        disabled={testingExternal}
                        onClick={async () => {
                          setTestingExternal(true);
                          setExternalTestFeedback(null);
                          try {
                            const res = await testExternalAlertChannel(apiFetch);
                            const msg =
                              res.status === "não configurado"
                                ? `Canal externo: não configurado. ${res.message || ""}`
                                : res.message || `Status: ${res.status || "concluído"}`;
                            setExternalTestFeedback(msg);
                            onNotify(
                              msg,
                              res.ok ? "success" : res.status === "não configurado" ? "info" : "error"
                            );
                          } finally {
                            setTestingExternal(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-[#005FCC] text-xs font-bold cursor-pointer"
                      >
                        {testingExternal ? "Testando envio..." : "Testar Envio de Alerta Externo"}
                      </button>
                    )}
                    {apiFetch && onBuildDailyDigestSummary && (
                      <button
                        type="button"
                        disabled={sendingDigestExternal}
                        onClick={async () => {
                          const summary = onBuildDailyDigestSummary();
                          if (!summary) return;
                          setSendingDigestExternal(true);
                          try {
                            const res = await dispatchDailyDigestExternalAlert(apiFetch, {
                              ...summary,
                              manual: true,
                            });
                            const msg =
                              res.status === "não configurado"
                                ? "Resumo diário não enviado: canais externos não configurados."
                                : res.message || "Resumo diário processado.";
                            setExternalTestFeedback(msg);
                            onNotify(
                              msg,
                              res.sent ? "success" : res.status === "não configurado" ? "info" : "error"
                            );
                          } finally {
                            setSendingDigestExternal(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-xs font-bold cursor-pointer"
                      >
                        {sendingDigestExternal ? "Enviando resumo..." : "Enviar Resumo Diário Agora"}
                      </button>
                    )}
                  </div>
                </div>
                {externalTestFeedback && (
                  <p className="text-[11px] font-semibold text-slate-800 bg-white px-3 py-2 rounded-lg border border-slate-200">
                    {externalTestFeedback}
                  </p>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onSaveNotificationPrefs(draftPrefs);
                    onNotify("Preferências de notificação salvas.", "success");
                  }}
                  className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                >
                  Salvar Preferências
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {hubNotifications.length > 0 && notifBox === "caixa" && (
                <div className="bg-white rounded-2xl border border-blue-200/90 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-xs font-extrabold text-[#041128] flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-[#0077FF]" />
                      Alertas Unificados (Radar de Aderência &amp; Fluxo de Empenho —{" "}
                      {hubNotifications.filter((h) => !h.lida).length} não lido(s))
                    </strong>
                    {hubNotifications.some((h) => !h.lida) && (
                      <button
                        type="button"
                        onClick={() => {
                          void markAllHubNotificationsRead(activeEmpresaId).then(setHubNotifications);
                        }}
                        className="text-[11px] font-bold text-[#005FCC] hover:underline cursor-pointer"
                      >
                        Marcar alertas do Hub como lidos
                      </button>
                    )}
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {hubNotifications.slice(0, 15).map((h) => (
                      <div
                        key={h.id}
                        className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                          h.lida
                            ? "bg-slate-50 border-slate-200 text-slate-600"
                            : h.severidade === "critical"
                              ? "bg-rose-50 border-rose-200 text-rose-950"
                              : "bg-amber-50 border-amber-200 text-amber-950"
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-[10px] font-bold uppercase">
                              {h.modulo}
                            </span>
                            <strong className="text-xs">{h.titulo}</strong>
                          </div>
                          <p className="text-[11px] opacity-90">{h.mensagem}</p>
                        </div>
                        {!h.lida && (
                          <button
                            type="button"
                            onClick={() => {
                              void markHubNotificationRead(activeEmpresaId, h.id, true).then(
                                setHubNotifications
                              );
                            }}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                          >
                            Lida
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {visibleNotifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhuma notificação encontrada nesta visualização.
                </div>
              ) : (
                visibleNotifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 space-y-2 ${!n.lida && !n.resolvida ? "bg-blue-50/30" : ""}`}
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${
                              SEVERITY_BADGE[n.gravidade]
                            }`}
                          >
                            {n.gravidade}
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {n.categoria}
                          </span>
                          {n.numeroPregao && (
                            <span className="text-[11px] font-bold text-[#0062D6]">
                              {n.numeroPregao}
                            </span>
                          )}
                          {!n.lida && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                              Não lida
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-slate-900">{n.titulo}</p>
                        <p className="text-xs text-slate-600">{n.mensagem}</p>
                        <p className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                          <span>{n.criadoEm.slice(0, 16).replace("T", " ")}</span>
                          {n.responsavelNome && <span>Responsável: {n.responsavelNome}</span>}
                          {n.prazo && <span>Prazo: {n.prazo}</span>}
                          {n.resolucaoNota && (
                            <span className="text-emerald-700 font-semibold">
                              Resolução ({n.resolvidaPor}): {n.resolucaoNota}
                            </span>
                          )}
                        </p>
                      </div>

                      {!n.resolvida && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onMarkNotificationRead(n.id, !n.lida)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {n.lida ? "Marcar não lida" : "Marcar lida"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResolveTargetId(n.id);
                              setResolveOwner(n.responsavelNome || authUser.nome);
                              setResolveDeadline(n.prazo || "");
                              setResolveNote("");
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                          >
                            Resolver
                          </button>
                        </div>
                      )}
                    </div>

                    {resolveTargetId === n.id && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={resolveOwner}
                          onChange={(e) => setResolveOwner(e.target.value)}
                          placeholder="Responsável"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                        />
                        <input
                          type="date"
                          value={resolveDeadline}
                          onChange={(e) => setResolveDeadline(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                        />
                        <input
                          type="text"
                          value={resolveNote}
                          onChange={(e) => setResolveNote(e.target.value)}
                          placeholder="Nota de resolução..."
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                        />
                        <div className="md:col-span-3 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setResolveTargetId(null)}
                            className="px-3 py-1 rounded-lg border border-slate-200 text-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onResolveNotification(
                                n.id,
                                resolveNote.trim() || "Tratado pela equipe",
                                resolveOwner.trim(),
                                resolveDeadline
                              );
                              setResolveTargetId(null);
                            }}
                            className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                          >
                            Confirmar Resolução
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: APROVAÇÕES RBAC & BLOQUEIO DE AUTORIZAÇÃO HUMANA           */}
      {/* ===================================================================== */}
      {subTab === "aprovacoes" && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-1">
              <p className="font-extrabold">
                Bloqueio de Autorização Humana Ativo ({HUMAN_AUTHORIZATION_REQUIRED_ACTIONS.length}{" "}
                operações protegidas)
              </p>
              <p>
                Pagamentos, emissão de NF-e, assinatura de contrato, envio de lances/propostas,
                exclusão financeira e alteração de permissões nunca são executados automaticamente e
                exigem aprovação explícita do perfil autorizado (RBAC).
              </p>
              {activeRole === "tecnico" && (
                <p className="font-bold text-rose-800 flex items-center gap-1 pt-1">
                  <Lock className="w-3.5 h-3.5" /> Perfil Técnico: valores financeiros, compras,
                  custos e aprovações de faturamento permanecem ocultos por política RBAC.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setApprovalFilter("pendentes")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                approvalFilter === "pendentes"
                  ? "bg-[#041128] text-white"
                  : "bg-white border border-slate-200 text-slate-700"
              }`}
            >
              Pendentes ({pendingApprovalsCount})
            </button>
            <button
              type="button"
              onClick={() => setApprovalFilter("historico")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                approvalFilter === "historico"
                  ? "bg-[#041128] text-white"
                  : "bg-white border border-slate-200 text-slate-700"
              }`}
            >
              Histórico Decidido
            </button>
          </div>

          <div className="space-y-3">
            {visibleApprovals.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                Nenhuma solicitação de aprovação visível para seu perfil neste filtro.
              </div>
            ) : (
              visibleApprovals.map((apr) => {
                const canDecide =
                  apr.status === "pendente" &&
                  (activeRole === "admin" || apr.perfisPermitidos.includes(activeRole)) &&
                  !(
                    apr.tipo === "exclusao_financeira" &&
                    apr.solicitadoPorNome.toLowerCase() === authUser.nome.toLowerCase()
                  );

                return (
                  <div
                    key={apr.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-slate-900 text-white">
                            {apr.tipo.replace(/_/g, " ")}
                          </span>
                          {apr.numeroPregao && (
                            <span className="text-xs font-bold text-[#0062D6]">
                              {apr.numeroPregao}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                              apr.status === "aprovado"
                                ? "bg-emerald-100 text-emerald-800"
                                : apr.status === "rejeitado"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {apr.status}
                          </span>
                        </div>
                        <h4 className="text-sm font-extrabold text-slate-900">{apr.titulo}</h4>
                        {apr.descricao && <p className="text-xs text-slate-600">{apr.descricao}</p>}
                        <p className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                          <span>Solicitado por: {apr.solicitadoPorNome}</span>
                          <span>Perfis liberados: {apr.perfisPermitidos.join(", ")}</span>
                          {activeRole !== "tecnico" &&
                            typeof apr.valorReferencia === "number" &&
                            apr.valorReferencia > 0 && (
                              <span className="font-bold text-slate-800 tabular-nums">
                                Valor ref.: R$ {apr.valorReferencia.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                              </span>
                            )}
                        </p>
                      </div>

                      {apr.status !== "pendente" && apr.decididoPorNome && (
                        <div className="text-right text-[11px] text-slate-600 shrink-0">
                          <p className="font-bold">Decidido por {apr.decididoPorNome}</p>
                          {apr.decididoEm && <p>{apr.decididoEm.slice(0, 16).replace("T", " ")}</p>}
                          {apr.justificativa && <p className="italic">{apr.justificativa}</p>}
                        </div>
                      )}
                    </div>

                    {apr.status === "pendente" && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
                        <input
                          type="text"
                          value={approvalNoteById[apr.id] || ""}
                          onChange={(e) =>
                            setApprovalNoteById((prev) => ({ ...prev, [apr.id]: e.target.value }))
                          }
                          placeholder="Justificativa / despacho da decisão humana..."
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                        />
                        {canDecide ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onDecideApproval(
                                  apr.id,
                                  "aprovado",
                                  approvalNoteById[apr.id] || "Autorizado explicitamente via RBAC"
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Autorizar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const note = (approvalNoteById[apr.id] || "").trim();
                                if (!note) {
                                  onNotify("Informe a justificativa ao rejeitar.", "error");
                                  return;
                                }
                                onDecideApproval(apr.id, "rejeitado", note);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Rejeitar
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 px-2">
                            <ShieldCheck className="w-4 h-4 text-slate-400" />
                            Exclusivo: {apr.perfisPermitidos.join(" / ")}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
