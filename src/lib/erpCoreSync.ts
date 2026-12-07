import type { RealtimeChannel } from "@supabase/supabase-js";
import { isMissingTableError } from "../services/supabaseSync";
import { getSupabaseClient } from "./supabaseClient";
import {
  DEFAULT_AUTOMATION_RULES,
} from "./automationEngine";
import {
  DEFAULT_NOTIFICATION_PREFS,
} from "./robotMonitor";
import type {
  ActiveRole,
  AutomationRule,
  AutomationWorkflowExecution,
  CoreApproval,
  CoreEvent,
  CoreJob,
  CoreNotification,
  CoreTask,
  NotificationChannelPrefs,
  RobotMonitoredTender,
  TeamMentionNotification,
  Tender,
} from "../types";

import { getActiveEmpresaId } from "../services/supabaseSync";
import { readTenantLocalJson, writeTenantLocalJson } from "./tenantStorage";

export const CORE_STORAGE_KEYS = {
  events: "nexlic_core_events_v1",
  tasks: "nexlic_core_tasks_v1",
  notifications: "nexlic_core_notifications_v1",
  approvals: "nexlic_core_approvals_v1",
  jobs: "nexlic_core_jobs_v1",
  monitors: "nexlic_core_robot_monitors_v1",
  rules: "nexlic_core_automation_rules_v1",
  executions: "nexlic_core_automation_execs_v1",
  notifPrefs: "nexlic_core_notif_prefs_v1",
} as const;

export function loadLocalJson<T>(key: string, fallback: T, empresaId?: string): T {
  return readTenantLocalJson<T>(key, fallback, empresaId || getActiveEmpresaId());
}

export function saveLocalJson<T>(key: string, value: T, empresaId?: string): void {
  writeTenantLocalJson<T>(key, value, empresaId || getActiveEmpresaId());
}

export function canRoleViewApproval(approval: CoreApproval, role: ActiveRole): boolean {
  if (role === "admin") return true;
  if (role === "financeiro") return true;
  // tecnico NEVER sees financial, purchase, billing, or financial deletion approvals
  return (
    approval.tipo === "participacao" ||
    approval.tipo === "cotacao" ||
    approval.tipo === "contrato"
  );
}

export function sanitizeApprovalForRole(
  approval: CoreApproval,
  role: ActiveRole
): CoreApproval {
  if (role !== "tecnico") return approval;
  const { valorReferencia: _hiddenVal, payload: _hiddenPayload, ...safe } = approval;
  return {
    ...safe,
    payload: undefined,
  };
}

export function migrateLegacyTenderDataToCore(params: {
  tenders: Tender[];
  teamMentions: TeamMentionNotification[];
  existingTasks: CoreTask[];
  existingEvents: CoreEvent[];
  existingNotifications: CoreNotification[];
  existingApprovals: CoreApproval[];
}): {
  tasks: CoreTask[];
  events: CoreEvent[];
  notifications: CoreNotification[];
  approvals: CoreApproval[];
  migratedCount: number;
} {
  const {
    tenders,
    teamMentions,
    existingTasks,
    existingEvents,
    existingNotifications,
    existingApprovals,
  } = params;

  const taskIds = new Set(existingTasks.map((t) => t.id));
  const eventIds = new Set(existingEvents.map((e) => e.id));
  const notifIds = new Set(existingNotifications.map((n) => n.id));
  const approvalIds = new Set(existingApprovals.map((a) => a.id));

  const addedTasks: CoreTask[] = [];
  const addedEvents: CoreEvent[] = [];
  const addedNotifs: CoreNotification[] = [];
  const addedApprovals: CoreApproval[] = [];

  for (const tender of tenders) {
    // 1. Legacy TenderTask[]
    for (const legacyTask of tender.tasks || []) {
      const id = legacyTask.id;
      if (taskIds.has(id)) continue;
      taskIds.add(id);
      addedTasks.push({
        id,
        licitacaoId: tender.id,
        numeroPregao: tender.numeroPregao,
        titulo: legacyTask.titulo,
        categoria: "Licitação",
        prioridade: "media",
        status: legacyTask.status,
        responsavelId: legacyTask.responsavelId,
        responsavelNome: legacyTask.responsavelNome || "Equipe",
        prazo: legacyTask.prazo || "",
        criadoPor: legacyTask.criadoPor || "Equipe",
        origem: "legado",
        comentarios: [],
        anexos: [],
        historico: [
          {
            id: `mig-${id}`,
            dataHora: legacyTask.criadoEm || new Date().toISOString(),
            usuario: legacyTask.criadoPor || "Migração",
            acao: "Migrado da aba Equipe & Arquivos preservando histórico 100%",
          },
        ],
        visivelTecnico: true,
        criadoEm: legacyTask.criadoEm || new Date().toISOString(),
        concluidoEm: legacyTask.concluidoEm,
      });
    }

    // 2. Legacy TenderComment[] -> eventos
    for (const comment of tender.comments || []) {
      const id = `evt-cmt-${comment.id}`;
      if (eventIds.has(id)) continue;
      eventIds.add(id);
      addedEvents.push({
        id,
        licitacaoId: tender.id,
        numeroPregao: tender.numeroPregao,
        origem: "licitacao",
        tipoEvento: "comentario",
        gravidade: "INFORMATIVO",
        titulo: `Comentário de ${comment.autorNome} — ${tender.numeroPregao}`,
        detalhe: comment.texto,
        usuarioNome: comment.autorNome,
        usuarioPerfil: comment.autorPerfil,
        visivelTecnico: true,
        criadoEm: comment.criadoEm || new Date().toISOString(),
      });
    }

    // 3. Legacy TenderTimelineEvent[] -> eventos
    for (const tl of tender.timelineEvents || []) {
      const id = `evt-tl-${tl.id}`;
      if (eventIds.has(id)) continue;
      eventIds.add(id);
      addedEvents.push({
        id,
        licitacaoId: tender.id,
        numeroPregao: tender.numeroPregao,
        origem: "licitacao",
        tipoEvento: tl.tipo,
        gravidade: tl.tipo === "aprovacao" ? "IMPORTANTE" : "INFORMATIVO",
        titulo: `${tl.titulo} (${tender.numeroPregao})`,
        detalhe: tl.detalhe,
        usuarioNome: tl.usuario || "Sistema",
        usuarioPerfil: tl.perfil || "sistema",
        visivelTecnico: tl.tipo !== "cotacao" && tl.tipo !== "aprovacao" ? true : true,
        criadoEm: tl.criadoEm || new Date().toISOString(),
      });
    }

    // 4. Legacy pending financial approval status -> aprovacoes
    if (tender.status === "Aguardando Aprovação Financeira") {
      const aprId = `apr-fin-${tender.id}`;
      if (!approvalIds.has(aprId)) {
        approvalIds.add(aprId);
        addedApprovals.push({
          id: aprId,
          tipo: "financeiro",
          licitacaoId: tender.id,
          numeroPregao: tender.numeroPregao,
          titulo: `Aprovação Financeira — ${tender.numeroPregao}`,
          descricao: `Processo aguardando liberação do Financeiro/Admin (${tender.orgao}).`,
          status: "pendente",
          perfisPermitidos: ["admin", "financeiro"],
          exigeAutorizacaoHumana: true,
          solicitadoPorNome: tender.responsavel_nome || "Analista Técnico",
          valorReferencia: tender.valorEstimado,
          criadoEm: new Date().toISOString(),
        });
      }
    }
  }

  // 5. Legacy TeamMentionNotification[] -> notificacoes
  for (const m of teamMentions) {
    const id = `notif-men-${m.id}`;
    if (notifIds.has(id)) continue;
    notifIds.add(id);
    addedNotifs.push({
      id,
      usuarioId: m.mencionadoUserId,
      usuarioNome: m.mencionadoNome,
      perfilDestino: "todos",
      licitacaoId: m.tenderId,
      numeroPregao: m.numeroPregao,
      gravidade: "IMPORTANTE",
      categoria: "Menção em Comentário",
      titulo: `${m.autorNome} mencionou ${m.mencionadoNome} em ${m.numeroPregao}`,
      mensagem: m.trecho,
      responsavelNome: m.mencionadoNome,
      lida: m.lida,
      resolvida: m.lida,
      visivelTecnico: true,
      criadoEm: m.criadoEm || new Date().toISOString(),
    });
  }

  const migratedCount =
    addedTasks.length + addedEvents.length + addedNotifs.length + addedApprovals.length;

  return {
    tasks: [...addedTasks, ...existingTasks],
    events: [...addedEvents, ...existingEvents].sort(
      (a, b) => new Date(b.criadoEm).getTime() - new Date(a.criadoEm).getTime()
    ),
    notifications: [...addedNotifs, ...existingNotifications].sort(
      (a, b) => new Date(b.criadoEm).getTime() - new Date(a.criadoEm).getTime()
    ),
    approvals: [...addedApprovals, ...existingApprovals],
    migratedCount,
  };
}

export interface CoreErpSnapshotState {
  events: CoreEvent[];
  tasks: CoreTask[];
  notifications: CoreNotification[];
  approvals: CoreApproval[];
  jobs: CoreJob[];
  monitors: RobotMonitoredTender[];
  rules: AutomationRule[];
  prefs: NotificationChannelPrefs;
}

export async function loadCoreErpFromSupabase(
  role: ActiveRole,
  userId?: string
): Promise<Partial<CoreErpSnapshotState> | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const [evtRes, tskRes, ntfRes, aprRes, jobRes, monRes, rulRes, prfRes] =
      await Promise.all([
        client
          .from("eventos")
          .select("*")
          .order("criado_em", { ascending: false })
          .limit(300),
        client
          .from("tarefas")
          .select("*")
          .order("criado_em", { ascending: false })
          .limit(300),
        client
          .from("notificacoes")
          .select("*")
          .order("criado_em", { ascending: false })
          .limit(300),
        client
          .from(role === "tecnico" ? "aprovacoes_seguras" : "aprovacoes")
          .select("*")
          .order("criado_em", { ascending: false })
          .limit(200),
        client
          .from("jobs")
          .select("*")
          .order("criado_em", { ascending: false })
          .limit(150),
        client
          .from("robo_monitoramentos")
          .select("*")
          .order("atualizado_em", { ascending: false })
          .limit(200),
        client.from("automacao_regras").select("*").order("codigo", { ascending: true }),
        userId
          ? client
              .from("notificacoes_preferencias")
              .select("*")
              .eq("usuario_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

    // If core migration has not yet been executed on Supabase, fall back cleanly
    if (
      isMissingTableError(evtRes.error) ||
      isMissingTableError(tskRes.error) ||
      isMissingTableError(ntfRes.error)
    ) {
      return null;
    }

    const events: CoreEvent[] = (evtRes.data || [])
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        licitacaoId: r.licitacao_id ? String(r.licitacao_id) : undefined,
        numeroPregao: r.numero_pregao ? String(r.numero_pregao) : undefined,
        origem: (r.origem as CoreEvent["origem"]) || "sistema",
        tipoEvento: String(r.tipo_evento || "atualizacao"),
        gravidade: (r.gravidade as CoreEvent["gravidade"]) || "INFORMATIVO",
        titulo: String(r.titulo || ""),
        detalhe: r.detalhe ? String(r.detalhe) : undefined,
        hashVersao: r.hash_versao ? String(r.hash_versao) : undefined,
        diffPayload: Array.isArray(r.diff_payload)
          ? (r.diff_payload as CoreEvent["diffPayload"])
          : undefined,
        metadados: (r.metadados as Record<string, unknown>) || undefined,
        usuarioNome: String(r.usuario_nome || "Sistema"),
        usuarioPerfil: (r.usuario_perfil as CoreEvent["usuarioPerfil"]) || "sistema",
        visivelTecnico: r.visivel_tecnico !== false,
        criadoEm: String(r.criado_em || new Date().toISOString()),
      }))
      .filter((e) => role !== "tecnico" || e.visivelTecnico);

    const tasks: CoreTask[] = (tskRes.data || [])
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        licitacaoId: r.licitacao_id ? String(r.licitacao_id) : undefined,
        numeroPregao: r.numero_pregao ? String(r.numero_pregao) : undefined,
        titulo: String(r.titulo || ""),
        descricao: r.descricao ? String(r.descricao) : undefined,
        categoria: String(r.categoria || "Operação"),
        prioridade: (r.prioridade as CoreTask["prioridade"]) || "media",
        status: (r.status as CoreTask["status"]) || "a fazer",
        responsavelId: r.responsavel_id ? String(r.responsavel_id) : undefined,
        responsavelNome: String(r.responsavel_nome || "Equipe"),
        prazo: r.prazo ? String(r.prazo) : "",
        criadoPor: String(r.criado_por || "Sistema"),
        origem: (r.origem as CoreTask["origem"]) || "manual",
        workflowExecucaoId: r.workflow_execucao_id
          ? String(r.workflow_execucao_id)
          : undefined,
        comentarios: Array.isArray(r.comentarios)
          ? (r.comentarios as CoreTask["comentarios"])
          : [],
        anexos: Array.isArray(r.anexos) ? (r.anexos as CoreTask["anexos"]) : [],
        historico: Array.isArray(r.historico)
          ? (r.historico as CoreTask["historico"])
          : [],
        visivelTecnico: r.visivel_tecnico !== false,
        criadoEm: String(r.criado_em || new Date().toISOString()),
        atualizadoEm: r.atualizado_em ? String(r.atualizado_em) : undefined,
        concluidoEm: r.concluido_em ? String(r.concluido_em) : undefined,
      }))
      .filter((t) => role !== "tecnico" || t.visivelTecnico);

    const notifications: CoreNotification[] = (ntfRes.data || [])
      .map((r: Record<string, unknown>) => ({
        id: String(r.id),
        usuarioId: r.usuario_id ? String(r.usuario_id) : undefined,
        usuarioNome: r.usuario_nome ? String(r.usuario_nome) : undefined,
        perfilDestino:
          (r.perfil_destino as CoreNotification["perfilDestino"]) || "todos",
        licitacaoId: r.licitacao_id ? String(r.licitacao_id) : undefined,
        numeroPregao: r.numero_pregao ? String(r.numero_pregao) : undefined,
        eventoId: r.evento_id ? String(r.evento_id) : undefined,
        gravidade: (r.gravidade as CoreNotification["gravidade"]) || "INFORMATIVO",
        categoria: String(r.categoria || "Sistema"),
        titulo: String(r.titulo || ""),
        mensagem: String(r.mensagem || ""),
        responsavelNome: r.responsavel_nome ? String(r.responsavel_nome) : undefined,
        prazo: r.prazo ? String(r.prazo) : undefined,
        lida: r.lida === true,
        resolvida: r.resolvida === true,
        resolvidaPor: r.resolvida_por ? String(r.resolvida_por) : undefined,
        resolvidaEm: r.resolvida_em ? String(r.resolvida_em) : undefined,
        resolucaoNota: r.resolucao_nota ? String(r.resolucao_nota) : undefined,
        canaisEnvio:
          (r.canais_envio as CoreNotification["canaisEnvio"]) || undefined,
        visivelTecnico: r.visivel_tecnico !== false,
        criadoEm: String(r.criado_em || new Date().toISOString()),
      }))
      .filter((n) => role !== "tecnico" || n.visivelTecnico);

    const approvals: CoreApproval[] = isMissingTableError(aprRes.error)
      ? []
      : (aprRes.data || [])
          .map((r: Record<string, unknown>): CoreApproval => ({
            id: String(r.id),
            tipo: (r.tipo as CoreApproval["tipo"]) || "participacao",
            licitacaoId: r.licitacao_id ? String(r.licitacao_id) : undefined,
            numeroPregao: r.numero_pregao ? String(r.numero_pregao) : undefined,
            titulo: String(r.titulo || ""),
            descricao: r.descricao ? String(r.descricao) : undefined,
            status: (r.status as CoreApproval["status"]) || "pendente",
            perfisPermitidos: Array.isArray(r.perfis_permitidos)
              ? (r.perfis_permitidos as ActiveRole[])
              : (["admin", "financeiro"] as ActiveRole[]),
            exigeAutorizacaoHumana: r.exige_autorizacao_humana !== false,
            solicitadoPorId: r.solicitado_por_id
              ? String(r.solicitado_por_id)
              : undefined,
            solicitadoPorNome: String(r.solicitado_por_nome || "Equipe"),
            decididoPorId: r.decidido_por_id
              ? String(r.decidido_por_id)
              : undefined,
            decididoPorNome: r.decidido_por_nome
              ? String(r.decidido_por_nome)
              : undefined,
            decididoEm: r.decidido_em ? String(r.decidido_em) : undefined,
            justificativa: r.justificativa ? String(r.justificativa) : undefined,
            valorReferencia:
              role === "tecnico" || r.valor_referencia === null
                ? undefined
                : Number(r.valor_referencia),
            payload:
              role === "tecnico"
                ? undefined
                : ((r.payload as Record<string, unknown>) || undefined),
            workflowExecucaoId: r.workflow_execucao_id
              ? String(r.workflow_execucao_id)
              : undefined,
            criadoEm: String(r.criado_em || new Date().toISOString()),
          }))
          .filter((a) => canRoleViewApproval(a, role))
          .map((a) => sanitizeApprovalForRole(a, role));

    const jobs: CoreJob[] = isMissingTableError(jobRes.error)
      ? []
      : (jobRes.data || []).map((r: Record<string, unknown>) => ({
          id: String(r.id),
          tipoJob: (r.tipo_job as CoreJob["tipoJob"]) || "robo_acompanhamento",
          chaveIdempotencia: String(r.chave_idempotencia || r.id),
          licitacaoId: r.licitacao_id ? String(r.licitacao_id) : undefined,
          status: (r.status as CoreJob["status"]) || "pendente",
          tentativas: Number(r.tentativas || 0),
          maxTentativas: Number(r.max_tentativas || 3),
          agendadoPara: String(r.agendado_para || r.criado_em || new Date().toISOString()),
          iniciadoEm: r.iniciado_em ? String(r.iniciado_em) : undefined,
          finalizadoEm: r.finalizado_em ? String(r.finalizado_em) : undefined,
          duracaoMs: r.duracao_ms ? Number(r.duracao_ms) : undefined,
          payload: (r.payload as Record<string, unknown>) || undefined,
          resultado: (r.resultado as Record<string, unknown>) || undefined,
          erroDetalhe: r.erro_detalhe ? String(r.erro_detalhe) : undefined,
          criadoPor: String(r.criado_por || "Sistema"),
          criadoEm: String(r.criado_em || new Date().toISOString()),
        }));

    const monitors: RobotMonitoredTender[] = isMissingTableError(monRes.error)
      ? []
      : (monRes.data || []).map((r: Record<string, unknown>) => ({
          id: String(r.id),
          licitacaoId: r.licitacao_id ? String(r.licitacao_id) : undefined,
          numeroControlePncp: r.numero_controle_pncp
            ? String(r.numero_controle_pncp)
            : undefined,
          numeroPregao: String(r.numero_pregao || "Edital"),
          orgao: String(r.orgao || "Órgão"),
          portal: String(r.portal || "PNCP"),
          estagioMonitorado:
            (r.estagio_monitorado as RobotMonitoredTender["estagioMonitorado"]) ||
            "Em Análise",
          modoColeta:
            (r.modo_coleta as RobotMonitoredTender["modoColeta"]) || "api_pncp",
          urlManual: r.url_manual ? String(r.url_manual) : undefined,
          ultimoHash: r.ultimo_hash ? String(r.ultimo_hash) : undefined,
          snapshotAtual: (r.snapshot_atual as RobotMonitoredTender["snapshotAtual"]) || undefined,
          ativo: r.ativo !== false,
          ultimaExecucao: r.ultima_execucao ? String(r.ultima_execucao) : undefined,
          proximaExecucao: r.proxima_execucao ? String(r.proxima_execucao) : undefined,
          ultimoErro: r.ultimo_erro ? String(r.ultimo_erro) : undefined,
        }));

    const rulesRows: AutomationRule[] =
      !isMissingTableError(rulRes.error) && Array.isArray(rulRes.data) && rulRes.data.length > 0
        ? rulRes.data.map((r: Record<string, unknown>) => ({
            id: String(r.id),
            codigo: String(r.codigo || "AUTO"),
            nome: String(r.nome || "Regra NEXLIC"),
            estagio: (r.estagio as AutomationRule["estagio"]) || "selecao_oportunidade",
            gatilho: String(r.gatilho || ""),
            condicao: String(r.condicao || ""),
            acoes: Array.isArray(r.acoes) ? (r.acoes as string[]) : [],
            responsavelPadrao: String(r.responsavel_padrao || "Equipe"),
            prazoDias: Number(r.prazo_dias || 2),
            requerAprovacao: r.requer_aprovacao !== false,
            perfilAprovador: (r.perfil_aprovador as ActiveRole) || "admin",
            ativa: r.ativa !== false,
            execucoesCount: Number(r.execucoes_count || 0),
            falhasCount: Number(r.falhas_count || 0),
            tempoEconomizadoMin: Number(r.tempo_economizado_min || 30),
            atualizadoPor: r.atualizado_por ? String(r.atualizado_por) : undefined,
            atualizadoEm: r.atualizado_em ? String(r.atualizado_em) : undefined,
          }))
        : DEFAULT_AUTOMATION_RULES;

    const prefsData = prfRes.data as Record<string, unknown> | null;
    const prefs: NotificationChannelPrefs = prefsData
      ? {
          usuarioId: userId,
          receberCritico: prefsData.receber_critico !== false,
          receberImportante: prefsData.receber_importante !== false,
          receberInformativo: prefsData.receber_informativo !== false,
          canais:
            (prefsData.canais as NotificationChannelPrefs["canais"]) ||
            DEFAULT_NOTIFICATION_PREFS.canais,
          categoriasSilenciadas: Array.isArray(prefsData.categorias_silenciadas)
            ? (prefsData.categorias_silenciadas as string[])
            : [],
          licitacoesSilenciadas: Array.isArray(prefsData.licitacoes_silenciadas)
            ? (prefsData.licitacoes_silenciadas as string[])
            : [],
        }
      : { ...DEFAULT_NOTIFICATION_PREFS, usuarioId: userId };

    return {
      events,
      tasks,
      notifications,
      approvals,
      jobs,
      monitors,
      rules: rulesRows,
      prefs,
    };
  } catch (err) {
    console.warn("[CoreERP] Falha ao carregar dados centrais do Supabase:", err);
    return null;
  }
}

export async function upsertCoreEventInSupabase(ev: CoreEvent): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("eventos").upsert({
      id: ev.id,
      licitacao_id: ev.licitacaoId || null,
      numero_pregao: ev.numeroPregao || null,
      origem: ev.origem,
      tipo_evento: ev.tipoEvento,
      gravidade: ev.gravidade,
      titulo: ev.titulo,
      detalhe: ev.detalhe || null,
      hash_versao: ev.hashVersao || null,
      diff_payload: ev.diffPayload || null,
      metadados: ev.metadados || null,
      usuario_nome: ev.usuarioNome,
      usuario_perfil: ev.usuarioPerfil,
      visivel_tecnico: ev.visivelTecnico,
      criado_em: ev.criadoEm,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar evento:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function upsertCoreTaskInSupabase(task: CoreTask): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("tarefas").upsert({
      id: task.id,
      licitacao_id: task.licitacaoId || null,
      numero_pregao: task.numeroPregao || null,
      titulo: task.titulo,
      descricao: task.descricao || null,
      categoria: task.categoria,
      prioridade: task.prioridade,
      status: task.status,
      responsavel_id: task.responsavelId || null,
      responsavel_nome: task.responsavelNome,
      prazo: task.prazo || null,
      criado_por: task.criadoPor,
      origem: task.origem,
      workflow_execucao_id: task.workflowExecucaoId || null,
      comentarios: task.comentarios || [],
      anexos: task.anexos || [],
      historico: task.historico || [],
      visivel_tecnico: task.visivelTecnico,
      criado_em: task.criadoEm,
      concluido_em: task.concluidoEm || null,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar tarefa:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function deleteCoreTaskInSupabase(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from("tarefas").delete().eq("id", id);
  } catch {
    // non-fatal
  }
}

export async function upsertCoreNotificationInSupabase(
  n: CoreNotification
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("notificacoes").upsert({
      id: n.id,
      usuario_id: n.usuarioId || null,
      usuario_nome: n.usuarioNome || null,
      perfil_destino: n.perfilDestino || "todos",
      licitacao_id: n.licitacaoId || null,
      numero_pregao: n.numeroPregao || null,
      evento_id: n.eventoId || null,
      gravidade: n.gravidade,
      categoria: n.categoria,
      titulo: n.titulo,
      mensagem: n.mensagem,
      responsavel_nome: n.responsavelNome || null,
      prazo: n.prazo || null,
      lida: n.lida,
      resolvida: n.resolvida,
      resolvida_por: n.resolvidaPor || null,
      resolvida_em: n.resolvidaEm || null,
      resolucao_nota: n.resolucaoNota || null,
      canais_envio: n.canaisEnvio || null,
      visivel_tecnico: n.visivelTecnico,
      criado_em: n.criadoEm,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar notificação:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function upsertCoreApprovalInSupabase(
  a: CoreApproval
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("aprovacoes").upsert({
      id: a.id,
      tipo: a.tipo,
      licitacao_id: a.licitacaoId || null,
      numero_pregao: a.numeroPregao || null,
      titulo: a.titulo,
      descricao: a.descricao || null,
      status: a.status,
      perfis_permitidos: a.perfisPermitidos,
      exige_autorizacao_humana: a.exigeAutorizacaoHumana,
      solicitado_por_id: a.solicitadoPorId || null,
      solicitado_por_nome: a.solicitadoPorNome,
      decidido_por_id: a.decididoPorId || null,
      decidido_por_nome: a.decididoPorNome || null,
      decidido_em: a.decididoEm || null,
      justificativa: a.justificativa || null,
      valor_referencia: a.valorReferencia ?? null,
      payload: a.payload || null,
      workflow_execucao_id: a.workflowExecucaoId || null,
      criado_em: a.criadoEm,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar aprovação:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function upsertCoreJobInSupabase(j: CoreJob): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("jobs").upsert({
      id: j.id,
      tipo_job: j.tipoJob,
      chave_idempotencia: j.chaveIdempotencia,
      licitacao_id: j.licitacaoId || null,
      status: j.status,
      tentativas: j.tentativas,
      max_tentativas: j.maxTentativas,
      agendado_para: j.agendadoPara,
      iniciado_em: j.iniciadoEm || null,
      finalizado_em: j.finalizadoEm || null,
      duracao_ms: j.duracaoMs ?? null,
      payload: j.payload || null,
      resultado: j.resultado || null,
      erro_detalhe: j.erroDetalhe || null,
      criado_por: j.criadoPor,
      criado_em: j.criadoEm,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar job:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function upsertRobotMonitorInSupabase(
  m: RobotMonitoredTender
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("robo_monitoramentos").upsert({
      id: m.id,
      licitacao_id: m.licitacaoId || null,
      numero_controle_pncp: m.numeroControlePncp || null,
      numero_pregao: m.numeroPregao,
      orgao: m.orgao,
      portal: m.portal,
      estagio_monitorado: m.estagioMonitorado,
      modo_coleta: m.modoColeta,
      url_manual: m.urlManual || null,
      ultimo_hash: m.ultimoHash || null,
      snapshot_atual: m.snapshotAtual || null,
      ativo: m.ativo,
      ultima_execucao: m.ultimaExecucao || null,
      proxima_execucao: m.proximaExecucao || null,
      ultimo_erro: m.ultimoErro || null,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar monitoramento do robô:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function upsertAutomationRuleInSupabase(
  r: AutomationRule
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("automacao_regras").upsert({
      id: r.id,
      codigo: r.codigo,
      nome: r.nome,
      estagio: r.estagio,
      gatilho: r.gatilho,
      condicao: r.condicao,
      acoes: r.acoes,
      responsavel_padrao: r.responsavelPadrao,
      prazo_dias: r.prazoDias,
      requer_aprovacao: r.requerAprovacao,
      perfil_aprovador: r.perfilAprovador,
      ativa: r.ativa,
      execucoes_count: r.execucoesCount,
      falhas_count: r.falhasCount,
      tempo_economizado_min: r.tempoEconomizadoMin,
      atualizado_por: r.atualizadoPor || null,
      atualizado_em: r.atualizadoEm || new Date().toISOString(),
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar regra de automação:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export async function upsertNotificationPrefsInSupabase(
  userId: string,
  prefs: NotificationChannelPrefs
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !userId) return;
  try {
    const { error } = await client.from("notificacoes_preferencias").upsert({
      id: `pref-${userId}`,
      usuario_id: userId,
      receber_critico: prefs.receberCritico,
      receber_importante: prefs.receberImportante,
      receber_informativo: prefs.receberInformativo,
      canais: prefs.canais,
      categorias_silenciadas: prefs.categoriasSilenciadas,
      licitacoes_silenciadas: prefs.licitacoesSilenciadas,
      atualizado_em: new Date().toISOString(),
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[CoreERP] Erro ao salvar preferências de notificação:", error.message);
    }
  } catch {
    // non-fatal
  }
}

export function subscribeCoreErpRealtime(onAnyChange: () => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  let channel: RealtimeChannel | null = null;
  try {
    channel = client
      .channel("nexlic-core-erp-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tarefas" },
        () => onAnyChange()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notificacoes" },
        () => onAnyChange()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "aprovacoes" },
        () => onAnyChange()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "eventos" },
        () => onAnyChange()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "jobs" },
        () => onAnyChange()
      )
      .subscribe();
  } catch {
    channel = null;
  }

  return () => {
    if (channel) {
      void client.removeChannel(channel).catch(() => {});
    }
  };
}
