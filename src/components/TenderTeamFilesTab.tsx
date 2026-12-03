import { useMemo, useState } from "react";
import {
  AlertTriangle,
  AtSign,
  CheckSquare,
  Download,
  Eye,
  FileText,
  FolderOpen,
  History,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import { formatShortDate } from "../data/seed";
import { appendTeamMentions } from "../lib/dailyDigest";
import { isSupabaseConfigured } from "../lib/supabaseClient";
import {
  TENDER_ATTACHMENT_MAX_BYTES,
  uploadTenderAttachmentToSupabaseStorage,
} from "../services/supabaseSync";
import type {
  ActiveRole,
  RbacUser,
  TeamMentionNotification,
  Tender,
  TenderAttachment,
  TenderAttachmentCategory,
  TenderComment,
  TenderTask,
  TenderTaskStatus,
  TenderTimelineEvent,
  TenderTimelineEventType,
} from "../types";

const TEMPLATE_DISPENSA_TASKS = [
  "Consultar Edital / Aviso de Dispensa",
  "Cotar fornecedores",
  "Aprovar preço",
  "Enviar proposta",
  "Anexar certidões",
  "Acompanhar sessão",
  "Entrega",
  "Emitir NF",
  "Cobrar pagamento",
];

const TEMPLATE_PREGAO_TASKS = [
  "Consultar Edital e Termo de Referência",
  "Verificar pedidos de esclarecimento / impugnação",
  "Cotar fornecedores",
  "Aprovar preço e margem mínima",
  "Enviar proposta e documentos de habilitação no portal",
  "Anexar certidões atualizadas",
  "Acompanhar sessão e etapa de lances",
  "Enviar proposta readequada após disputa",
  "Entrega do empenho",
  "Emitir NF",
  "Cobrar pagamento",
];

const ATTACHMENT_CATEGORIES: TenderAttachmentCategory[] = [
  "Edital",
  "Proposta",
  "Atas",
  "Comprovantes",
  "Outros",
];

interface TenderTeamFilesTabProps {
  tender: Tender;
  activeRole: ActiveRole;
  teamUsers: RbacUser[];
  currentUserId?: string;
  currentUserName?: string;
  onUpdateTenderTeamData: (
    tenderId: string,
    patch: {
      tasks?: TenderTask[];
      comments?: TenderComment[];
      attachments?: TenderAttachment[];
      timelineEvents?: TenderTimelineEvent[];
    },
    auditDescription: string
  ) => void;
  onDownloadStorageFile: (path: string, fallbackName: string) => void;
  onPreviewStorageFile: (path: string, fileName: string) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

function getDefaultTaskDueDate(daysAhead = 2): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysAhead);
  return dt.toISOString().slice(0, 10);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function extractMentionedUsers(
  text: string,
  teamUsers: RbacUser[]
): RbacUser[] {
  const lower = text.toLowerCase();
  const matched: RbacUser[] = [];
  for (const user of teamUsers) {
    const fullName = user.nome.trim();
    if (!fullName) continue;
    const firstWord = fullName.split(/\s+/)[0] || fullName;
    if (
      lower.includes(`@${fullName.toLowerCase()}`) ||
      (firstWord.length >= 2 && lower.includes(`@${firstWord.toLowerCase()}`))
    ) {
      matched.push(user);
    }
  }
  return matched;
}

export function TenderTeamFilesTab({
  tender,
  activeRole,
  teamUsers,
  currentUserId,
  currentUserName,
  onUpdateTenderTeamData,
  onDownloadStorageFile,
  onPreviewStorageFile,
  onNotifyToast,
}: TenderTeamFilesTabProps) {
  const tasks = Array.isArray(tender.tasks) ? tender.tasks : [];
  const comments = Array.isArray(tender.comments) ? tender.comments : [];
  const attachments = Array.isArray(tender.attachments) ? tender.attachments : [];
  const timelineEvents = Array.isArray(tender.timelineEvents) ? tender.timelineEvents : [];

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskOwnerId, setNewTaskOwnerId] = useState(currentUserId || "");
  const [newTaskDue, setNewTaskDue] = useState(() => getDefaultTaskDueDate(2));

  const [newCommentText, setNewCommentText] = useState("");

  const [uploadCategory, setUploadCategory] = useState<TenderAttachmentCategory>("Edital");
  const [attachmentFilterCat, setAttachmentFilterCat] = useState<string>("Todas");
  const [isUploading, setIsUploading] = useState(false);

  const [timelineFilter, setTimelineFilter] = useState<string>("todos");

  const operatorName = currentUserName || activeRole;
  const todayIso = new Date().toISOString().slice(0, 10);

  const makeTimelineEvent = (
    tipo: TenderTimelineEventType,
    titulo: string,
    detalhe?: string
  ): TenderTimelineEvent => ({
    id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tipo,
    titulo,
    detalhe,
    usuario: operatorName,
    perfil: activeRole,
    criadoEm: new Date().toISOString(),
  });

  // --- TAREFAS ---
  const handleAddTask = () => {
    try {
      const titulo = newTaskTitle.trim();
      if (!titulo) {
        onNotifyToast("Informe o título da tarefa.", "error");
        return;
      }
      const owner = teamUsers.find((u) => u.id === newTaskOwnerId);
      const created: TenderTask = {
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        titulo,
        responsavelId: owner?.id || undefined,
        responsavelNome: owner?.nome || operatorName,
        prazo: newTaskDue || todayIso,
        status: "a fazer",
        criadoPor: operatorName,
        criadoEm: new Date().toISOString(),
      };
      const ev = makeTimelineEvent("tarefa", `Tarefa criada: ${created.titulo}`, `Responsável: ${created.responsavelNome} • Prazo: ${created.prazo}`);
      onUpdateTenderTeamData(
        tender.id,
        {
          tasks: [...tasks, created],
          timelineEvents: [ev, ...timelineEvents],
        },
        `Tarefa adicionada em ${tender.numeroPregao}: "${created.titulo}"`
      );
      setNewTaskTitle("");
      onNotifyToast("Tarefa adicionada ao checklist.");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao criar tarefa.", "error");
    }
  };

  const handleApplyTaskTemplate = (templateKind: "dispensa" | "pregao") => {
    try {
      const list = templateKind === "dispensa" ? TEMPLATE_DISPENSA_TASKS : TEMPLATE_PREGAO_TASKS;
      const existingLower = new Set(tasks.map((t) => t.titulo.trim().toLowerCase()));
      const owner = teamUsers.find((u) => u.id === (newTaskOwnerId || currentUserId));

      const added: TenderTask[] = [];
      list.forEach((title, idx) => {
        if (existingLower.has(title.toLowerCase())) return;
        const dueDt = new Date();
        dueDt.setDate(dueDt.getDate() + idx + 1);
        added.push({
          id: `task-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          titulo: title,
          responsavelId: owner?.id || undefined,
          responsavelNome: owner?.nome || operatorName,
          prazo: dueDt.toISOString().slice(0, 10),
          status: "a fazer",
          criadoPor: operatorName,
          criadoEm: new Date().toISOString(),
        });
      });

      if (added.length === 0) {
        onNotifyToast("Todas as etapas desse template já estão no checklist.", "info");
        return;
      }

      const ev = makeTimelineEvent(
        "tarefa",
        `Template "${templateKind === "dispensa" ? "Dispensa" : "Pregão"}" aplicado`,
        `${added.length} etapa(s) adicionada(s)`
      );

      onUpdateTenderTeamData(
        tender.id,
        {
          tasks: [...tasks, ...added],
          timelineEvents: [ev, ...timelineEvents],
        },
        `Template ${templateKind.toUpperCase()} aplicado em ${tender.numeroPregao} (${added.length} tarefas)`
      );
      onNotifyToast(`${added.length} tarefas do template adicionadas!`);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao aplicar template.", "error");
    }
  };

  const handleChangeTaskStatus = (taskId: string, status: TenderTaskStatus) => {
    try {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      const updated = tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status,
              concluidoEm: status === "feito" ? new Date().toISOString() : undefined,
            }
          : t
      );
      const ev = makeTimelineEvent(
        "tarefa",
        `Tarefa "${target.titulo}" marcada como ${status}`
      );
      onUpdateTenderTeamData(
        tender.id,
        {
          tasks: updated,
          timelineEvents: [ev, ...timelineEvents],
        },
        `Status da tarefa "${target.titulo}" alterado para "${status}"`
      );
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao atualizar tarefa.", "error");
    }
  };

  const handleDeleteTask = (taskId: string) => {
    try {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      onUpdateTenderTeamData(
        tender.id,
        {
          tasks: tasks.filter((t) => t.id !== taskId),
        },
        `Tarefa removida em ${tender.numeroPregao}: "${target.titulo}"`
      );
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao remover tarefa.", "error");
    }
  };

  // --- COMENTARIOS ---
  const handleInsertMention = (user: RbacUser) => {
    const firstWord = user.nome.trim().split(/\s+/)[0] || user.nome;
    setNewCommentText((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${firstWord} `);
  };

  const handleAddComment = () => {
    try {
      const texto = newCommentText.trim();
      if (!texto) {
        onNotifyToast("Digite um comentário antes de publicar.", "error");
        return;
      }

      const mentionedUsers = extractMentionedUsers(texto, teamUsers);
      const commentId = `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created: TenderComment = {
        id: commentId,
        autorId: currentUserId || "local",
        autorNome: operatorName,
        autorPerfil: activeRole,
        texto,
        mencoes: mentionedUsers.map((u) => u.nome),
        criadoEm: new Date().toISOString(),
      };

      if (mentionedUsers.length > 0) {
        const notifications: TeamMentionNotification[] = mentionedUsers.map((u) => ({
          id: `mnt-${Date.now()}-${u.id}-${Math.random().toString(36).slice(2, 5)}`,
          tenderId: tender.id,
          numeroPregao: tender.numeroPregao,
          commentId,
          autorNome: operatorName,
          mencionadoUserId: u.id,
          mencionadoNome: u.nome,
          trecho: texto.slice(0, 120),
          criadoEm: created.criadoEm,
          lida: false,
        }));
        appendTeamMentions(notifications);
      }

      const ev = makeTimelineEvent(
        "comentario",
        `Comentário de ${operatorName}`,
        texto.slice(0, 140)
      );

      onUpdateTenderTeamData(
        tender.id,
        {
          comments: [...comments, created],
          timelineEvents: [ev, ...timelineEvents],
        },
        `Comentário publicado em ${tender.numeroPregao}${
          mentionedUsers.length > 0
            ? ` (menções: ${mentionedUsers.map((u) => u.nome).join(", ")})`
            : ""
        }`
      );
      setNewCommentText("");
      onNotifyToast(
        mentionedUsers.length > 0
          ? `Comentário publicado e alerta enviado para ${mentionedUsers
              .map((u) => u.nome)
              .join(", ")}.`
          : "Comentário publicado."
      );
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao publicar comentário.", "error");
    }
  };

  const handleAdminDeleteComment = (commentId: string) => {
    if (activeRole !== "admin") return;
    try {
      const target = comments.find((c) => c.id === commentId);
      if (!target) return;
      onUpdateTenderTeamData(
        tender.id,
        {
          comments: comments.filter((c) => c.id !== commentId),
        },
        `Comentário de ${target.autorNome} excluído pelo Admin em ${tender.numeroPregao}`
      );
      onNotifyToast("Comentário removido pelo Administrador.");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao excluir comentário.", "error");
    }
  };

  // --- ANEXOS ---
  const handleUploadAttachment = async (file: File | undefined | null) => {
    if (!file) return;
    if (file.size > TENDER_ATTACHMENT_MAX_BYTES) {
      onNotifyToast("Arquivo excede o limite de 10 MB por anexo.", "error");
      return;
    }
    const lower = file.name.toLowerCase();
    const allowedExt = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".xlsx", ".xls", ".csv"];
    if (!allowedExt.some((ext) => lower.endsWith(ext))) {
      onNotifyToast("Formato não permitido. Envie PDF, imagem (PNG/JPG/WEBP) ou XLSX/CSV.", "error");
      return;
    }

    setIsUploading(true);
    try {
      const result = await uploadTenderAttachmentToSupabaseStorage(file, tender.id);
      if (!result?.path) {
        onNotifyToast(
          "Não foi possível enviar o anexo para o Supabase Storage.",
          "error"
        );
        return;
      }

      const attachment: TenderAttachment = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        nome: result.fileName || file.name,
        categoria: uploadCategory,
        mimeType: result.mimeType || file.type || "application/octet-stream",
        tamanhoBytes: result.sizeBytes || file.size,
        storagePath: result.path,
        enviadoPor: operatorName,
        enviadoEm: new Date().toISOString(),
      };

      const ev = makeTimelineEvent(
        "anexo",
        `Anexo enviado (${uploadCategory}): ${attachment.nome}`,
        formatBytes(attachment.tamanhoBytes)
      );

      onUpdateTenderTeamData(
        tender.id,
        {
          attachments: [attachment, ...attachments],
          timelineEvents: [ev, ...timelineEvents],
        },
        `Anexo "${attachment.nome}" (${uploadCategory}) adicionado em ${tender.numeroPregao}`
      );
      onNotifyToast(`Arquivo "${attachment.nome}" enviado com sucesso!`);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao enviar anexo.", "error");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteAttachment = (attId: string) => {
    try {
      const target = attachments.find((a) => a.id === attId);
      if (!target) return;
      onUpdateTenderTeamData(
        tender.id,
        {
          attachments: attachments.filter((a) => a.id !== attId),
        },
        `Anexo "${target.nome}" removido da lista de ${tender.numeroPregao}`
      );
      onNotifyToast("Anexo removido da pasta da licitação.");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao remover anexo.", "error");
    }
  };

  const filteredAttachments = useMemo(
    () =>
      attachmentFilterCat === "Todas"
        ? attachments
        : attachments.filter((a) => a.categoria === attachmentFilterCat),
    [attachments, attachmentFilterCat]
  );

  // --- LINHA DO TEMPO UNIFICADA ---
  const unifiedTimeline = useMemo(() => {
    const items: TenderTimelineEvent[] = [...timelineEvents];

    if (tender.dataAprovacao) {
      items.push({
        id: `sys-apr-${tender.id}`,
        tipo: "aprovacao",
        titulo: `Licitação aprovada por ${tender.aprovadoPor || "Financeiro"}`,
        detalhe: tender.observacaoFinanceiro || `Status: ${tender.status}`,
        usuario: tender.aprovadoPor || "Financeiro",
        criadoEm: tender.dataAprovacao,
      });
    }

    for (const bid of tender.historicoLances || []) {
      items.push({
        id: `sys-bid-${bid.id}`,
        tipo: "lance",
        titulo: `Lance no Item #${bid.itemNumero} — R$ ${Number(bid.valor || 0).toFixed(2)}`,
        detalhe: bid.status,
        usuario: tender.responsavel_nome || "Disputa",
        criadoEm: bid.horario,
      });
    }

    for (const rq of tender.quoteRequests || []) {
      items.push({
        id: `sys-rfq-${rq.id}`,
        tipo: "cotacao",
        titulo: `Pedido de cotação (${rq.canal.toUpperCase()}) para ${rq.supplierName}`,
        detalhe: `${rq.itemNumeros.length} item(ns) • Status: ${rq.status}`,
        usuario: rq.enviadoPor || "Operador",
        criadoEm: rq.enviadoEm,
      });
    }

    const sorted = items.sort((a, b) =>
      String(b.criadoEm || "").localeCompare(String(a.criadoEm || ""))
    );

    if (timelineFilter === "todos") return sorted;
    return sorted.filter((ev) => ev.tipo === timelineFilter);
  }, [timelineEvents, tender, timelineFilter]);

  return (
    <div className="space-y-6">
      {/* GRID SUPERIOR: CHECKLIST DE TAREFAS + COMENTARIOS DA EQUIPE */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. CHECKLIST DE TAREFAS */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[#0077FF]" />
                Checklist de Tarefas ({tasks.filter((t) => t.status === "feito").length}/{tasks.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Atribua etapas, acompanhe prazos e use modelos prontos.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleApplyTaskTemplate("dispensa")}
                className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold hover:bg-blue-100 cursor-pointer"
              >
                + Template Dispensa
              </button>
              <button
                type="button"
                onClick={() => handleApplyTaskTemplate("pregao")}
                className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold hover:bg-slate-200 cursor-pointer"
              >
                + Template Pregão
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Nova tarefa (ex: Conferir atestado técnico)..."
              className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
            <select
              value={newTaskOwnerId}
              onChange={(e) => setNewTaskOwnerId(e.target.value)}
              className="sm:col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="">Responsável...</option>
              {teamUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              className="sm:col-span-2 px-2 py-1.5 rounded-lg border border-slate-300"
            />
            <button
              type="button"
              onClick={handleAddTask}
              className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-[#0077FF] text-white font-bold hover:bg-[#0062D1] cursor-pointer flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-500 p-4 text-center border border-dashed border-slate-200 rounded-xl">
                Nenhuma tarefa cadastrada. Clique em um dos templates acima para começar rápido.
              </p>
            ) : (
              tasks.map((task) => {
                const isOverdue = task.status !== "feito" && Boolean(task.prazo) && task.prazo < todayIso;
                return (
                  <div
                    key={task.id}
                    className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      isOverdue
                        ? "bg-rose-50 border-rose-300"
                        : task.status === "feito"
                          ? "bg-emerald-50/50 border-emerald-200"
                          : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`font-bold ${
                          task.status === "feito"
                            ? "line-through text-slate-500"
                            : "text-slate-900"
                        }`}
                      >
                        {task.titulo}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>Resp.: {task.responsavelNome}</span>
                        <span className={isOverdue ? "text-rose-700 font-bold" : ""}>
                          Prazo: {task.prazo || "-"}
                          {isOverdue ? " (ATRASADA)" : ""}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={task.status}
                        onChange={(e) =>
                          handleChangeTaskStatus(task.id, e.target.value as TenderTaskStatus)
                        }
                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                          task.status === "feito"
                            ? "bg-emerald-100 border-emerald-300 text-emerald-900"
                            : task.status === "fazendo"
                              ? "bg-blue-100 border-blue-300 text-blue-900"
                              : "bg-white border-slate-300 text-slate-700"
                        }`}
                      >
                        <option value="a fazer">A fazer</option>
                        <option value="fazendo">Fazendo</option>
                        <option value="feito">Feito</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(task.id)}
                        className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remover tarefa"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 2. COMENTARIOS DA EQUIPE (IMUTAVEIS; EXCLUSAO SO ADMIN) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#0077FF]" />
              Comentários Internos da Equipe ({comments.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Histórico imutável por autor. Use @nome para mencionar e alertar colegas no próximo
              login.
            </p>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
            {comments.length === 0 ? (
              <p className="text-xs text-slate-500 p-4 text-center border border-dashed border-slate-200 rounded-xl">
                Nenhum comentário registrado nesta licitação.
              </p>
            ) : (
              comments.map((cmt) => (
                <div
                  key={cmt.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-slate-900">{cmt.autorNome}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold uppercase">
                        {cmt.autorPerfil}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400">
                        {formatShortDate(cmt.criadoEm)}
                      </span>
                      {activeRole === "admin" && (
                        <button
                          type="button"
                          onClick={() => handleAdminDeleteComment(cmt.id)}
                          className="p-1 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                          title="Excluir comentário (Admin)"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-slate-700 whitespace-pre-wrap">{cmt.texto}</p>
                </div>
              ))
            )}
          </div>

          {/* MENCIONAR RAPIDO */}
          {teamUsers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                <AtSign className="w-3 h-3" /> Mencionar:
              </span>
              {teamUsers.slice(0, 8).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleInsertMention(u)}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-[#0077FF] border border-slate-200 text-[11px] font-semibold cursor-pointer"
                >
                  @{u.nome.split(/\s+/)[0]}
                </button>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <textarea
              rows={2}
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              placeholder="Escreva um recado para a equipe (ex: @Maria validar exigência do item 3)..."
              className="flex-1 p-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <button
              type="button"
              onClick={handleAddComment}
              className="px-4 py-2 rounded-xl bg-[#041128] text-white text-xs font-bold hover:bg-slate-800 cursor-pointer flex items-center gap-1.5 self-end"
            >
              <Send className="w-3.5 h-3.5" /> Publicar
            </button>
          </div>
        </div>
      </div>

      {/* 3. PASTA DE ANEXOS DA LICITACAO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#0077FF]" />
              Pasta de Anexos da Licitação ({attachments.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              PDF, Imagens ou XLSX até 10 MB • Armazenados no Supabase Storage em{" "}
              <code className="text-[10px]">licitacoes/{tender.id}/</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value as TenderAttachmentCategory)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              {ATTACHMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  Categoria: {c}
                </option>
              ))}
            </select>

            <label
              className={`px-3.5 py-1.5 rounded-xl bg-[#0077FF] text-white text-xs font-bold hover:bg-[#0062D1] cursor-pointer inline-flex items-center gap-1.5 ${
                isUploading ? "opacity-60 pointer-events-none" : ""
              }`}
            >
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv"
                disabled={isUploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void handleUploadAttachment(file);
                }}
                className="hidden"
              />
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Enviando...
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" /> Enviar Anexo
                </>
              )}
            </label>
          </div>
        </div>

        {!isSupabaseConfigured() && (
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Supabase Storage não configurado no ambiente atual. Conecte o Supabase para habilitar
              o envio de anexos na nuvem.
            </span>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {["Todas", ...ATTACHMENT_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setAttachmentFilterCat(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                attachmentFilterCat === cat
                  ? "bg-[#041128] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {filteredAttachments.length === 0 ? (
          <p className="text-xs text-slate-500 p-4 text-center border border-dashed border-slate-200 rounded-xl">
            Nenhum arquivo anexado nesta categoria.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredAttachments.map((att) => (
              <div
                key={att.id}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs flex flex-col justify-between gap-2"
              >
                <div className="flex items-start gap-2">
                  <FileText className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{att.nome}</p>
                    <p className="text-[11px] text-slate-500">
                      {att.categoria} • {formatBytes(att.tamanhoBytes)}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Por {att.enviadoPor} em {formatShortDate(att.enviadoEm)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => onPreviewStorageFile(att.storagePath, att.nome)}
                    className="px-2 py-1 rounded bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3" /> Ver
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownloadStorageFile(att.storagePath, att.nome)}
                    className="px-2 py-1 rounded bg-[#041128] text-white text-[11px] font-bold hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Baixar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteAttachment(att.id)}
                    className="p-1 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                    title="Remover da pasta"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. LINHA DO TEMPO UNIFICADA */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <History className="w-4 h-4 text-[#0077FF]" />
            Linha do Tempo Unificada ({unifiedTimeline.length})
          </h3>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {[
              { id: "todos", label: "Todos" },
              { id: "aprovacao", label: "Status & Aprovação" },
              { id: "lance", label: "Lances" },
              { id: "cotacao", label: "Cotações" },
              { id: "tarefa", label: "Tarefas" },
              { id: "comentario", label: "Comentários" },
              { id: "anexo", label: "Anexos" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTimelineFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                  timelineFilter === f.id
                    ? "bg-[#0077FF] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {unifiedTimeline.length === 0 ? (
          <p className="text-xs text-slate-500 p-4 text-center">
            Nenhum evento registrado para este filtro ainda.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {unifiedTimeline.map((ev) => (
              <div
                key={ev.id}
                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-bold uppercase">
                      {ev.tipo}
                    </span>
                    <p className="font-bold text-slate-900 truncate">{ev.titulo}</p>
                  </div>
                  {ev.detalhe && (
                    <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{ev.detalhe}</p>
                  )}
                </div>
                <div className="text-right shrink-0 text-[10px] text-slate-500">
                  <p className="font-semibold text-slate-700">{ev.usuario}</p>
                  <p>{formatShortDate(ev.criadoEm)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
