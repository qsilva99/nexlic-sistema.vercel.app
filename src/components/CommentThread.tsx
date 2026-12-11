import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AtSign,
  Bell,
  CheckCheck,
  Loader2,
  MessageSquare,
  Send,
  Trash2,
} from "lucide-react";
import { publishNotificationsBatch } from "../services/notificationHub";
import {
  createCommentRecord,
  deleteCommentRecord,
  fetchCommentsForEntity,
  markCommentsAsReadForUser,
} from "../services/etapa1Sync";
import { formatLocalDateTimeBR } from "../lib/dates";
import type {
  ActiveRole,
  CommentEntityType,
  EntityComment,
  RbacUser,
  TabId,
} from "../types";

export function extractMentionedUsersFromText(
  texto: string,
  teamUsers: RbacUser[]
): RbacUser[] {
  const lower = texto.toLowerCase();
  if (!lower.includes("@")) return [];
  const matched = new Map<string, RbacUser>();
  for (const user of teamUsers) {
    const firstWord = (user.nome || "").trim().split(/\s+/)[0]?.toLowerCase() || "";
    const fullLower = (user.nome || "").trim().toLowerCase();
    const emailPrefix = (user.email || "").split("@")[0]?.toLowerCase() || "";
    if (
      (firstWord && lower.includes(`@${firstWord}`)) ||
      (fullLower && lower.includes(`@${fullLower}`)) ||
      (emailPrefix && lower.includes(`@${emailPrefix}`))
    ) {
      matched.set(user.id, user);
    }
  }
  return Array.from(matched.values());
}

export function isCommentUnreadForUser(
  comment: EntityComment,
  userId?: string,
  userName?: string
): boolean {
  const idClean = String(userId || "").trim();
  const nameClean = String(userName || "").trim();
  if (!idClean && !nameClean) return false;
  if (comment.autorId === idClean || comment.autorNome === nameClean) return false;

  const mentionedList = (comment.mencionados || []).map((m) => m.toLowerCase());
  const isMentioned =
    mentionedList.length === 0 ||
    (idClean && mentionedList.includes(idClean.toLowerCase())) ||
    (nameClean &&
      mentionedList.some(
        (m) =>
          m === nameClean.toLowerCase() ||
          nameClean.toLowerCase().includes(m) ||
          m.includes(nameClean.toLowerCase().split(/\s+/)[0] || "")
      ));

  if (!isMentioned) return false;

  const readSet = new Set((comment.lidoPor || []).map((x) => x.toLowerCase()));
  if (idClean && readSet.has(idClean.toLowerCase())) return false;
  if (nameClean && readSet.has(nameClean.toLowerCase())) return false;
  return true;
}

export interface CommentThreadProps {
  empresaId: string;
  entidadeTipo: CommentEntityType;
  entidadeId: string;
  entidadeLabel: string;
  targetTab: TabId;
  activeRole: ActiveRole;
  currentUserId?: string;
  currentActorName: string;
  teamUsers: RbacUser[];
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  title?: string;
  compact?: boolean;
  onCommentCreated?: (comment: EntityComment) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

export function CommentThread({
  empresaId,
  entidadeTipo,
  entidadeId,
  entidadeLabel,
  targetTab,
  activeRole,
  currentUserId,
  currentActorName,
  teamUsers,
  apiFetch,
  title = "Comentários & @Menções",
  compact = false,
  onCommentCreated,
  onNotifyToast,
}: CommentThreadProps) {
  const [comments, setComments] = useState<EntityComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  const actorId = currentUserId || currentActorName || "local";

  const loadComments = useCallback(async () => {
    if (!entidadeId) {
      setComments([]);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchCommentsForEntity(empresaId, entidadeTipo, entidadeId);
      setComments(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar comentários.");
    } finally {
      setLoading(false);
    }
  }, [empresaId, entidadeId, entidadeTipo]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  const unreadIds = useMemo(
    () =>
      comments
        .filter((c) => isCommentUnreadForUser(c, currentUserId, currentActorName))
        .map((c) => c.id),
    [comments, currentActorName, currentUserId]
  );

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return teamUsers
      .filter((u) => u.ativo !== false)
      .filter(
        (u) =>
          !q ||
          u.nome.toLowerCase().includes(q) ||
          (u.cargo || "").toLowerCase().includes(q) ||
          (u.email || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [mentionQuery, teamUsers]);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    const match = value.match(/(?:^|\s)@([^\s@]{0,24})$/);
    if (match) {
      setMentionQuery(match[1]);
    } else {
      setMentionQuery(null);
    }
  };

  const insertMentionToken = (user: RbacUser) => {
    const firstWord = user.nome.trim().split(/\s+/)[0] || user.nome;
    setDraft((prev) => {
      if (/(?:^|\s)@[^\s@]{0,24}$/.test(prev)) {
        return prev.replace(/(^|\s)@[^\s@]{0,24}$/, `$1@${firstWord} `);
      }
      return `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${firstWord} `;
    });
    setMentionQuery(null);
  };

  const handleSubmit = async () => {
    const clean = draft.trim();
    if (!clean) {
      onNotifyToast?.("Digite um comentário antes de enviar.", "error");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const mentionedUsers = extractMentionedUsersFromText(clean, teamUsers);
      const comment: EntityComment = {
        id: crypto.randomUUID(),
        empresaId,
        entidadeTipo,
        entidadeId,
        entidadeLabel,
        autorId: actorId,
        autorNome: currentActorName || "Usuário",
        autorPerfil: activeRole,
        texto: clean,
        mencionados: mentionedUsers.map((u) => u.nome),
        lidoPor: [actorId],
        criadoEm: new Date().toISOString(),
      };

      await createCommentRecord(comment);
      setComments((prev) => [...prev, comment]);
      setDraft("");
      setMentionQuery(null);
      onCommentCreated?.(comment);

      if (mentionedUsers.length > 0) {
        await publishNotificationsBatch(
          empresaId,
          mentionedUsers.map((u) => ({
            dedupKey: `mention:${comment.id}:${u.id}`,
            modulo: "comentarios",
            severidade: "warning" as const,
            titulo: `${currentActorName} mencionou ${u.nome} em ${entidadeLabel}`,
            mensagem: clean.slice(0, 180),
            dados: { targetTab, entidadeTipo, entidadeId },
          }))
        );
      }

      onNotifyToast?.(
        mentionedUsers.length > 0
          ? `Comentário salvo e ${mentionedUsers.length} usuário(s) notificado(s) via @menção.`
          : "Comentário publicado.",
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao salvar comentário.";
      setErrorMsg(msg);
      onNotifyToast?.(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    await markCommentsAsReadForUser(empresaId, unreadIds, actorId);
    setComments((prev) =>
      prev.map((c) =>
        unreadIds.includes(c.id) && !c.lidoPor.includes(actorId)
          ? { ...c, lidoPor: [...c.lidoPor, actorId] }
          : c
      )
    );
    onNotifyToast?.("Menções e comentários marcados como lidos.", "info");
  };

  const handleDelete = async (comment: EntityComment) => {
    if (activeRole !== "admin" && comment.autorId !== actorId) return;
    await deleteCommentRecord(empresaId, comment.id);
    setComments((prev) => prev.filter((c) => c.id !== comment.id));
    onNotifyToast?.("Comentário excluído.", "info");
  };

  return (
    <section
      aria-label={title}
      className={`bg-white rounded-2xl border border-slate-200 ${
        compact ? "p-3.5 space-y-3" : "p-5 space-y-4"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#0077FF]" />
          <h4 className="text-xs font-extrabold text-slate-900">
            {title} ({comments.length})
          </h4>
          {unreadIds.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold text-[#0062D6] tabular-nums">
              <Bell className="w-3 h-3" />
              {unreadIds.length} não lido(s)
            </span>
          )}
        </div>
        {unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
            Marcar como lidas
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#0077FF]" />
          Carregando comentários...
        </div>
      ) : comments.length === 0 ? (
        <p className="text-xs text-slate-500 p-3 text-center border border-dashed border-slate-200 rounded-xl">
          Nenhum comentário compartilhado ainda. Use @nome para mencionar colegas da equipe.
        </p>
      ) : (
        <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
          {comments.map((cmt) => {
            const unread = isCommentUnreadForUser(cmt, currentUserId, currentActorName);
            const canDelete = activeRole === "admin" || cmt.autorId === actorId;
            return (
              <div
                key={cmt.id}
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  unread
                    ? "bg-blue-50/70 border-blue-200"
                    : "bg-slate-50 border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-extrabold text-slate-900">{cmt.autorNome}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold uppercase">
                      {cmt.autorPerfil}
                    </span>
                    {unread && (
                      <span className="text-[10px] font-bold text-[#0062D6]">• Novo</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      {formatLocalDateTimeBR(cmt.criadoEm)}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(cmt)}
                        aria-label={`Excluir comentário de ${cmt.autorNome}`}
                        className="p-1 rounded hover:bg-rose-100 text-slate-500 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">
                  {cmt.texto}
                </p>
                {cmt.mencionados.length > 0 && (
                  <p className="text-[10px] text-slate-500">
                    Menções: {cmt.mencionados.join(", ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {teamUsers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
            <AtSign className="w-3 h-3" /> Mencionar:
          </span>
          {teamUsers.slice(0, 6).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => insertMentionToken(u)}
              className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-[#0062D6] border border-slate-200 text-[11px] font-semibold cursor-pointer"
            >
              @{u.nome.split(/\s+/)[0]}
            </button>
          ))}
        </div>
      )}

      <div className="relative flex gap-2">
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Escreva um comentário compartilhado (use @nome para notificar; Ctrl+Enter envia)..."
          className="flex-1 p-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#0077FF]/30"
        />
        <button
          type="button"
          disabled={submitting || !draft.trim()}
          onClick={() => void handleSubmit()}
          className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 self-end cursor-pointer"
        >
          {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          Publicar
        </button>

        {mentionSuggestions.length > 0 && (
          <div
            role="listbox"
            aria-label="Sugestões de @menção"
            className="absolute left-0 bottom-full mb-1.5 z-30 w-72 bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden"
          >
            {mentionSuggestions.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => insertMentionToken(u)}
                className="w-full text-left px-3 py-2 hover:bg-blue-50 text-xs flex items-center justify-between gap-2 border-b last:border-b-0 border-slate-100 cursor-pointer"
              >
                <span className="font-bold text-slate-900 truncate">{u.nome}</span>
                <span className="text-[10px] text-slate-500 uppercase shrink-0">{u.role}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
