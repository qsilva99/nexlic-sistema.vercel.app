import { getSupabaseClient } from "../lib/supabaseClient";
import { loadTeamMentions, TEAM_MENTIONS_STORAGE_KEY } from "../lib/dailyDigest";
import {
  DEFAULT_PLAYBOOK_TEMPLATES,
} from "../lib/automationEngine";
import { DEFAULT_PROPOSAL_APPROVAL_RULE } from "../lib/proposalApprovals";
import { isMissingTableError } from "./supabaseSync";
import type {
  ActiveRole,
  CommentEntityType,
  EntityComment,
  PlaybookExecutionRecord,
  PlaybookTemplate,
  ProposalApprovalRecord,
  ProposalApprovalRule,
} from "../types";

function storageKey(prefix: string, empresaId: string): string {
  return `${prefix}:${empresaId || "default"}`;
}

function readLocalArray<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalArray<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

// ============================================================================
// 1. COMENTÁRIOS E @MENÇÕES COMPARTILHADOS
// ============================================================================

const COMMENTS_KEY_PREFIX = "nexlic_shared_comments_v1";
const MIGRATED_MENTIONS_KEY_PREFIX = "nexlic_migrated_legacy_mentions_v1";

function mapCommentRow(row: Record<string, unknown>): EntityComment {
  return {
    id: String(row.id || ""),
    empresaId: String(row.empresa_id || ""),
    entidadeTipo: (row.entidade_tipo || "licitacao") as CommentEntityType,
    entidadeId: String(row.entidade_id || ""),
    entidadeLabel: row.entidade_label ? String(row.entidade_label) : undefined,
    autorId: String(row.autor_id || ""),
    autorNome: String(row.autor_nome || "Usuário"),
    autorPerfil: (row.autor_perfil || "tecnico") as ActiveRole,
    texto: String(row.texto || ""),
    mencionados: Array.isArray(row.mencionados) ? row.mencionados.map(String) : [],
    lidoPor: Array.isArray(row.lido_por) ? row.lido_por.map(String) : [],
    criadoEm: String(row.criado_em || new Date().toISOString()),
    atualizadoEm: row.atualizado_em ? String(row.atualizado_em) : undefined,
  };
}

export function loadCommentsLocal(empresaId: string): EntityComment[] {
  return readLocalArray<EntityComment>(storageKey(COMMENTS_KEY_PREFIX, empresaId), []);
}

export function saveCommentsLocal(empresaId: string, items: EntityComment[]): void {
  writeLocalArray(storageKey(COMMENTS_KEY_PREFIX, empresaId), items.slice(0, 500));
}

export async function fetchCommentsForEntity(
  empresaId: string,
  entidadeTipo: CommentEntityType,
  entidadeId: string
): Promise<EntityComment[]> {
  const localAll = loadCommentsLocal(empresaId);
  const localFiltered = localAll
    .filter((c) => c.entidadeTipo === entidadeTipo && c.entidadeId === entidadeId)
    .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));

  const client = getSupabaseClient();
  if (!client) return localFiltered;

  try {
    const { data, error } = await client
      .from("comentarios")
      .select("*")
      .eq("empresa_id", empresaId)
      .eq("entidade_tipo", entidadeTipo)
      .eq("entidade_id", entidadeId)
      .order("criado_em", { ascending: true });

    if (error) {
      if (isMissingTableError(error)) return localFiltered;
      console.warn("[Etapa1Sync] Erro ao buscar comentários:", error.message);
      return localFiltered;
    }

    const remote = (data || []).map((r) => mapCommentRow(r as Record<string, unknown>));
    const mergedMap = new Map<string, EntityComment>();
    for (const c of localFiltered) mergedMap.set(c.id, c);
    for (const c of remote) mergedMap.set(c.id, c);
    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      a.criadoEm.localeCompare(b.criadoEm)
    );

    // Sync merged entity slice back to local cache
    const others = localAll.filter(
      (c) => !(c.entidadeTipo === entidadeTipo && c.entidadeId === entidadeId)
    );
    saveCommentsLocal(empresaId, [...others, ...merged]);
    return merged;
  } catch {
    return localFiltered;
  }
}

export async function fetchAllCompanyComments(empresaId: string): Promise<EntityComment[]> {
  const localAll = loadCommentsLocal(empresaId);
  const client = getSupabaseClient();
  if (!client) return localAll;
  try {
    const { data, error } = await client
      .from("comentarios")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("criado_em", { ascending: false })
      .limit(300);
    if (error || !data) return localAll;
    const remote = data.map((r) => mapCommentRow(r as Record<string, unknown>));
    saveCommentsLocal(empresaId, remote);
    return remote;
  } catch {
    return localAll;
  }
}

export async function createCommentRecord(comment: EntityComment): Promise<EntityComment> {
  const existing = loadCommentsLocal(comment.empresaId);
  saveCommentsLocal(comment.empresaId, [
    ...existing.filter((c) => c.id !== comment.id),
    comment,
  ]);

  const client = getSupabaseClient();
  if (client) {
    try {
      const { error } = await client.from("comentarios").upsert({
        id: comment.id,
        empresa_id: comment.empresaId,
        entidade_tipo: comment.entidadeTipo,
        entidade_id: comment.entidadeId,
        entidade_label: comment.entidadeLabel || "",
        autor_id: comment.autorId,
        autor_nome: comment.autorNome,
        autor_perfil: comment.autorPerfil,
        texto: comment.texto,
        mencionados: comment.mencionados,
        lido_por: comment.lidoPor,
        criado_em: comment.criadoEm,
        atualizado_em: comment.atualizadoEm || comment.criadoEm,
      });
      if (error && !isMissingTableError(error)) {
        console.warn("[Etapa1Sync] Erro ao gravar comentário no Supabase:", error.message);
      }
    } catch {
      // keep local copy
    }
  }
  return comment;
}

export async function markCommentsAsReadForUser(
  empresaId: string,
  commentIds: string[],
  userIdOrName: string
): Promise<void> {
  if (!userIdOrName || commentIds.length === 0) return;
  const idSet = new Set(commentIds);
  const all = loadCommentsLocal(empresaId);
  const updatedList = all.map((c) => {
    if (!idSet.has(c.id)) return c;
    if (c.lidoPor.includes(userIdOrName)) return c;
    return {
      ...c,
      lidoPor: [...c.lidoPor, userIdOrName],
      atualizadoEm: new Date().toISOString(),
    };
  });
  saveCommentsLocal(empresaId, updatedList);

  const client = getSupabaseClient();
  if (!client) return;
  for (const c of updatedList.filter((item) => idSet.has(item.id))) {
    try {
      await client
        .from("comentarios")
        .update({ lido_por: c.lidoPor, atualizado_em: new Date().toISOString() })
        .eq("id", c.id)
        .eq("empresa_id", empresaId);
    } catch {
      // non-blocking
    }
  }
}

export async function deleteCommentRecord(
  empresaId: string,
  commentId: string
): Promise<void> {
  const all = loadCommentsLocal(empresaId);
  saveCommentsLocal(
    empresaId,
    all.filter((c) => c.id !== commentId)
  );
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client
      .from("comentarios")
      .delete()
      .eq("id", commentId)
      .eq("empresa_id", empresaId);
  } catch {
    // non-blocking
  }
}

/**
 * Migra menções legadas de `nexlic_team_mentions_v1` (localStorage) para `comentarios`
 * no Supabase de forma idempotente (executa apenas 1 vez por empresa/usuário).
 */
export async function migrateLegacyTeamMentionsToComments(
  empresaId: string,
  actorPerfil: ActiveRole
): Promise<number> {
  try {
    const flagKey = storageKey(MIGRATED_MENTIONS_KEY_PREFIX, empresaId);
    if (localStorage.getItem(flagKey) === "done") return 0;

    const legacy = loadTeamMentions();
    if (legacy.length === 0) {
      localStorage.setItem(flagKey, "done");
      return 0;
    }

    let migrated = 0;
    for (const m of legacy) {
      const commentId = m.commentId || `legacy-cmt-${m.id}`;
      const record: EntityComment = {
        id: commentId,
        empresaId,
        entidadeTipo: "licitacao",
        entidadeId: m.tenderId,
        entidadeLabel: m.numeroPregao,
        autorId: "legacy-migration",
        autorNome: m.autorNome || "Equipe",
        autorPerfil: actorPerfil,
        texto: m.trecho,
        mencionados: [m.mencionadoUserId, m.mencionadoNome].filter(
          (x): x is string => Boolean(x && x.trim())
        ),
        lidoPor: m.lida
          ? [m.mencionadoUserId, m.mencionadoNome].filter((x): x is string =>
              Boolean(x && x.trim())
            )
          : [],
        criadoEm: m.criadoEm || new Date().toISOString(),
      };
      await createCommentRecord(record);
      migrated++;
    }

    localStorage.setItem(flagKey, "done");
    try {
      localStorage.removeItem(TEAM_MENTIONS_STORAGE_KEY);
    } catch {
      // ignore
    }
    return migrated;
  } catch {
    return 0;
  }
}

// ============================================================================
// 2. ALÇADAS DE APROVAÇÃO DE PROPOSTAS
// ============================================================================

const RULES_KEY_PREFIX = "nexlic_alcadas_regras_v1";
const APPROVALS_KEY_PREFIX = "nexlic_aprovacoes_proposta_v1";

function mapRuleRow(row: Record<string, unknown>): ProposalApprovalRule {
  return {
    id: String(row.id || ""),
    empresaId: String(row.empresa_id || ""),
    nome: String(row.nome || "Alçada Comercial"),
    margemLiquidaMinimaPerc: Number(row.margem_liquida_minima_perc ?? 8),
    valorTotalMaximo: Number(row.valor_total_maximo ?? 250000),
    descontoMaximoPerc: Number(row.desconto_maximo_perc ?? 25),
    perfilAprovador: row.perfil_aprovador === "financeiro" ? "financeiro" : "admin",
    ativa: row.ativa !== false,
    atualizadoPor: String(row.atualizado_por || "Sistema"),
    atualizadoEm: String(row.atualizado_em || new Date().toISOString()),
  };
}

function mapApprovalRow(row: Record<string, unknown>): ProposalApprovalRecord {
  return {
    id: String(row.id || ""),
    empresaId: String(row.empresa_id || ""),
    propostaId: String(row.proposta_id || ""),
    licitacaoId: String(row.licitacao_id || ""),
    numeroPregao: String(row.numero_pregao || ""),
    orgao: String(row.orgao || ""),
    regraId: String(row.regra_id || ""),
    regraNome: String(row.regra_nome || ""),
    motivosViolacao: Array.isArray(row.motivos_violacao)
      ? row.motivos_violacao.map(String)
      : [],
    valorTotal: Number(row.valor_total ?? 0),
    margemLiquidaPerc: Number(row.margem_liquida_perc ?? 0),
    descontoSobreEditalPerc: Number(row.desconto_sobre_edital_perc ?? 0),
    perfilAprovador: row.perfil_aprovador === "financeiro" ? "financeiro" : "admin",
    status: (row.status || "pendente") as ProposalApprovalRecord["status"],
    solicitadoPorId: String(row.solicitado_por_id || ""),
    solicitadoPorNome: String(row.solicitado_por_nome || ""),
    decididoPorId: row.decidido_por_id ? String(row.decidido_por_id) : undefined,
    decididoPorNome: row.decidido_por_nome ? String(row.decidido_por_nome) : undefined,
    justificativa: String(row.justificativa || ""),
    criadoEm: String(row.criado_em || new Date().toISOString()),
    decididoEm: row.decidido_em ? String(row.decidido_em) : undefined,
  };
}

export async function fetchProposalApprovalRules(
  empresaId: string
): Promise<ProposalApprovalRule[]> {
  const key = storageKey(RULES_KEY_PREFIX, empresaId);
  const local = readLocalArray<ProposalApprovalRule>(key, [
    { ...DEFAULT_PROPOSAL_APPROVAL_RULE, empresaId },
  ]);

  const client = getSupabaseClient();
  if (!client) return local;
  try {
    const { data, error } = await client
      .from("alcadas_proposta_regras")
      .select("*")
      .eq("empresa_id", empresaId);
    if (error || !data || data.length === 0) return local;
    const mapped = data.map((r) => mapRuleRow(r as Record<string, unknown>));
    writeLocalArray(key, mapped);
    return mapped;
  } catch {
    return local;
  }
}

export async function saveProposalApprovalRule(
  rule: ProposalApprovalRule
): Promise<ProposalApprovalRule> {
  const key = storageKey(RULES_KEY_PREFIX, rule.empresaId);
  const current = readLocalArray<ProposalApprovalRule>(key, []);
  const exists = current.some((r) => r.id === rule.id);
  const next = exists
    ? current.map((r) => (r.id === rule.id ? rule : r))
    : [rule, ...current];
  writeLocalArray(key, next);

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from("alcadas_proposta_regras").upsert({
      id: rule.id,
      empresa_id: rule.empresaId,
      nome: rule.nome,
      margem_liquida_minima_perc: rule.margemLiquidaMinimaPerc,
      valor_total_maximo: rule.valorTotalMaximo,
      desconto_maximo_perc: rule.descontoMaximoPerc,
      perfil_aprovador: rule.perfilAprovador,
      ativa: rule.ativa,
      atualizado_por: rule.atualizadoPor,
      atualizado_em: rule.atualizadoEm,
    });
    if (error && !isMissingTableError(error)) {
      throw new Error(`Erro ao salvar regra de alçada: ${error.message}`);
    }
  }
  return rule;
}

export async function fetchProposalApprovals(
  empresaId: string
): Promise<ProposalApprovalRecord[]> {
  const key = storageKey(APPROVALS_KEY_PREFIX, empresaId);
  const local = readLocalArray<ProposalApprovalRecord>(key, []);
  const client = getSupabaseClient();
  if (!client) return local;

  try {
    const { data, error } = await client
      .from("aprovacoes_proposta")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("criado_em", { ascending: false });
    if (error || !data) return local;
    const mapped = data.map((r) => mapApprovalRow(r as Record<string, unknown>));
    writeLocalArray(key, mapped);
    return mapped;
  } catch {
    return local;
  }
}

export async function saveProposalApprovalRecord(
  record: ProposalApprovalRecord
): Promise<ProposalApprovalRecord> {
  const key = storageKey(APPROVALS_KEY_PREFIX, record.empresaId);
  const current = readLocalArray<ProposalApprovalRecord>(key, []);
  const exists = current.some((a) => a.id === record.id);
  const next = exists
    ? current.map((a) => (a.id === record.id ? record : a))
    : [record, ...current];
  writeLocalArray(key, next);

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from("aprovacoes_proposta").upsert({
      id: record.id,
      empresa_id: record.empresaId,
      proposta_id: record.propostaId,
      licitacao_id: record.licitacaoId,
      numero_pregao: record.numeroPregao,
      orgao: record.orgao,
      regra_id: record.regraId,
      regra_nome: record.regraNome,
      motivos_violacao: record.motivosViolacao,
      valor_total: record.valorTotal,
      margem_liquida_perc: record.margemLiquidaPerc,
      desconto_sobre_edital_perc: record.descontoSobreEditalPerc,
      perfil_aprovador: record.perfilAprovador,
      status: record.status,
      solicitado_por_id: record.solicitadoPorId,
      solicitado_por_nome: record.solicitadoPorNome,
      decidido_por_id: record.decididoPorId || null,
      decidido_por_nome: record.decididoPorNome || null,
      justificativa: record.justificativa || "",
      criado_em: record.criadoEm,
      decidido_em: record.decididoEm || null,
    });
    if (error && !isMissingTableError(error)) {
      throw new Error(`Erro ao salvar aprovação de proposta: ${error.message}`);
    }
  }
  return record;
}

// ============================================================================
// 3. PLAYBOOKS AUTOMÁTICOS POR EVENTO
// ============================================================================

const PLAYBOOKS_KEY_PREFIX = "nexlic_playbook_templates_v1";
const PLAYBOOK_EXEC_KEY_PREFIX = "nexlic_playbook_executions_v1";

export function loadPlaybookTemplatesLocal(empresaId: string): PlaybookTemplate[] {
  return readLocalArray<PlaybookTemplate>(
    storageKey(PLAYBOOKS_KEY_PREFIX, empresaId),
    DEFAULT_PLAYBOOK_TEMPLATES.map((t) => ({ ...t, empresaId }))
  );
}

export function loadPlaybookExecutionsLocal(empresaId: string): PlaybookExecutionRecord[] {
  return readLocalArray<PlaybookExecutionRecord>(
    storageKey(PLAYBOOK_EXEC_KEY_PREFIX, empresaId),
    []
  );
}

export async function fetchPlaybookTemplates(
  empresaId: string
): Promise<PlaybookTemplate[]> {
  const local = loadPlaybookTemplatesLocal(empresaId);
  const client = getSupabaseClient();
  if (!client) return local;

  try {
    const { data, error } = await client
      .from("playbook_modelos")
      .select("*")
      .eq("empresa_id", empresaId);
    if (error || !data || data.length === 0) return local;

    const remoteMap = new Map<string, PlaybookTemplate>();
    for (const row of data) {
      const r = row as Record<string, unknown>;
      const mapped: PlaybookTemplate = {
        id: String(r.id || ""),
        empresaId: String(r.empresa_id || empresaId),
        gatilho: r.gatilho as PlaybookTemplate["gatilho"],
        nome: String(r.nome || ""),
        descricao: String(r.descricao || ""),
        ativo: r.ativo !== false,
        itens: Array.isArray(r.itens)
          ? (r.itens as PlaybookTemplate["itens"])
          : [],
        atualizadoPor: String(r.atualizado_por || "Sistema"),
        atualizadoEm: String(r.atualizado_em || new Date().toISOString()),
      };
      remoteMap.set(mapped.gatilho, mapped);
    }
    const merged = DEFAULT_PLAYBOOK_TEMPLATES.map(
      (def) => remoteMap.get(def.gatilho) || { ...def, empresaId }
    );
    writeLocalArray(storageKey(PLAYBOOKS_KEY_PREFIX, empresaId), merged);
    return merged;
  } catch {
    return local;
  }
}

export async function savePlaybookTemplate(
  template: PlaybookTemplate
): Promise<PlaybookTemplate> {
  const key = storageKey(PLAYBOOKS_KEY_PREFIX, template.empresaId);
  const current = loadPlaybookTemplatesLocal(template.empresaId);
  const exists = current.some((p) => p.id === template.id || p.gatilho === template.gatilho);
  const next = exists
    ? current.map((p) =>
        p.id === template.id || p.gatilho === template.gatilho ? template : p
      )
    : [template, ...current];
  writeLocalArray(key, next);

  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from("playbook_modelos").upsert({
      id: template.id,
      empresa_id: template.empresaId,
      gatilho: template.gatilho,
      nome: template.nome,
      descricao: template.descricao,
      ativo: template.ativo,
      itens: template.itens,
      atualizado_por: template.atualizadoPor,
      atualizado_em: template.atualizadoEm,
    });
    if (error && !isMissingTableError(error)) {
      throw new Error(`Erro ao salvar playbook no Supabase: ${error.message}`);
    }
  }
  return template;
}

export async function fetchPlaybookExecutions(
  empresaId: string
): Promise<PlaybookExecutionRecord[]> {
  const local = loadPlaybookExecutionsLocal(empresaId);
  const client = getSupabaseClient();
  if (!client) return local;
  try {
    const { data, error } = await client
      .from("playbook_execucoes")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("criado_em", { ascending: false })
      .limit(100);
    if (error || !data) return local;
    const mapped: PlaybookExecutionRecord[] = data.map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id || ""),
        empresaId: String(r.empresa_id || empresaId),
        gatilho: r.gatilho as PlaybookExecutionRecord["gatilho"],
        chaveIdempotencia: String(r.chave_idempotencia || ""),
        entidadeId: String(r.entidade_id || ""),
        playbookId: String(r.playbook_id || ""),
        tarefasGeradas: Number(r.tarefas_geradas ?? 0),
        executadoPor: String(r.executado_por || "Sistema"),
        criadoEm: String(r.criado_em || new Date().toISOString()),
      };
    });
    writeLocalArray(storageKey(PLAYBOOK_EXEC_KEY_PREFIX, empresaId), mapped);
    return mapped;
  } catch {
    return local;
  }
}

export async function recordPlaybookExecution(
  record: PlaybookExecutionRecord
): Promise<void> {
  const key = storageKey(PLAYBOOK_EXEC_KEY_PREFIX, record.empresaId);
  const current = loadPlaybookExecutionsLocal(record.empresaId);
  if (!current.some((r) => r.chaveIdempotencia === record.chaveIdempotencia)) {
    writeLocalArray(key, [record, ...current].slice(0, 200));
  }

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from("playbook_execucoes").insert({
        id: record.id,
        empresa_id: record.empresaId,
        gatilho: record.gatilho,
        chave_idempotencia: record.chaveIdempotencia,
        entidade_id: record.entidadeId,
        playbook_id: record.playbookId,
        tarefas_geradas: record.tarefasGeradas,
        executado_por: record.executadoPor,
        criado_em: record.criadoEm,
      });
    } catch {
      // ignore duplicate unique constraint
    }
  }
}
