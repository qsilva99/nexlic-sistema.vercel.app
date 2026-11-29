import type { RealtimeChannel, SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseClient } from "../lib/supabaseClient";
import type {
  ActiveRole,
  AuditLog,
  FinanceiroLancamento,
  FinancialRecord,
  InventoryItem,
  RbacUser,
  Tender,
} from "../types";

export const SUPABASE_STORAGE_BUCKET = "documentos-nfs";

export const BLOCKED_INACTIVE_USER_MESSAGE =
  "Acesso bloqueado: este cargo encontra-se VAGO ou inativo. Solicite liberação ao Administrador.";

function normalizeRole(raw: unknown): ActiveRole {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "admin" || val === "tecnico" || val === "financeiro") {
    return val;
  }
  return "tecnico";
}

function sanitizeStorageSegment(name: string): string {
  const cleaned = String(name || "arquivo")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_");
  return cleaned.slice(0, 120) || `arquivo_${Date.now()}`;
}

export function mapRowToSupabaseProfile(row: Record<string, unknown>): RbacUser {
  const resolvedRole = normalizeRole(row.role ?? row.perfil);
  return {
    id: String(row.id || ""),
    nome: String(row.nome || String(row.email || "").split("@")[0] || "Usuário NEXLIC"),
    email: String(row.email || ""),
    whatsapp: String(row.whatsapp || ""),
    cargo: String(
      row.cargo ||
        (resolvedRole === "admin"
          ? "Administrador Geral"
          : resolvedRole === "financeiro"
            ? "Gestor Financeiro"
            : "Analista Técnico")
    ),
    role: resolvedRole,
    isDefaultApprover: resolvedRole === "admin" || resolvedRole === "financeiro",
    ativo: row.ativo === true,
  };
}

// ============================================================================
// AUTH & RBAC (perfis_usuarios)
// ============================================================================

export async function signInWithSupabasePassword(
  email: string,
  password: string
): Promise<{ user: User; profile: RbacUser }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      "Supabase não configurado. Informe VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY."
    );
  }

  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error || !data.user) {
    throw new Error(error?.message || "E-mail ou senha inválidos no Supabase.");
  }

  const profile = await fetchUserProfileFromSupabase(client, data.user);
  if (profile.ativo !== true) {
    await client.auth.signOut().catch(() => {});
    throw new Error(BLOCKED_INACTIVE_USER_MESSAGE);
  }

  return { user: data.user, profile };
}

export async function signOutFromSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

export async function updateSupabaseUserPassword(newPassword: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se com sua conta Supabase para alterar a senha.");
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error("A nova senha deve ter pelo menos 6 caracteres.");
  }

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(`Erro ao atualizar senha no Supabase: ${error.message}`);
  }
}

export async function sendSupabasePasswordResetEmail(email: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      "Supabase não configurado. Informe VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY."
    );
  }
  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Informe um e-mail válido no campo acima para recuperar a senha.");
  }

  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: window.location.origin,
  });
  if (error) {
    throw new Error(`Erro ao enviar e-mail de recuperação: ${error.message}`);
  }
}

export async function fetchUserProfileFromSupabase(
  client: SupabaseClient,
  authUser: User
): Promise<RbacUser> {
  const { data, error } = await client
    .from("perfis_usuarios")
    .select("*")
    .eq("id", authUser.id)
    .maybeSingle();

  const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
  const fallbackName =
    String(meta.nome || meta.full_name || authUser.email?.split("@")[0] || "Usuário NEXLIC");

  if (error) {
    throw new Error(`Erro ao consultar perfis_usuarios: ${error.message}`);
  }

  if (!data) {
    const roleFromMeta = normalizeRole(meta.role ?? meta.perfil ?? "tecnico");
    const metaAtivo = meta.ativo === undefined ? true : meta.ativo === true;
    if (!metaAtivo) {
      await client.auth.signOut().catch(() => {});
      throw new Error(BLOCKED_INACTIVE_USER_MESSAGE);
    }
    return {
      id: authUser.id,
      nome: fallbackName,
      email: authUser.email || "",
      whatsapp: String(meta.whatsapp || ""),
      cargo: String(meta.cargo || "Operador"),
      role: roleFromMeta,
      isDefaultApprover: roleFromMeta === "admin" || roleFromMeta === "financeiro",
      ativo: metaAtivo,
    };
  }

  const rawRow = data as Record<string, unknown>;
  const profile = mapRowToSupabaseProfile({
    ...rawRow,
    id: rawRow.id || authUser.id,
    nome: rawRow.nome || fallbackName,
    email: rawRow.email || authUser.email || "",
  });

  if (profile.ativo !== true) {
    await client.auth.signOut().catch(() => {});
    throw new Error(BLOCKED_INACTIVE_USER_MESSAGE);
  }

  return profile;
}

export async function fetchAllSupabaseProfiles(
  providedClient?: SupabaseClient
): Promise<RbacUser[]> {
  const client = providedClient || getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client
    .from("perfis_usuarios")
    .select("*")
    .order("nome", { ascending: true });

  if (error) {
    throw new Error(`Erro ao listar perfis_usuarios: ${error.message}`);
  }

  return (data || []).map((row) => mapRowToSupabaseProfile(row as Record<string, unknown>));
}

export async function toggleSupabaseUserAtivo(
  userId: string,
  nextAtivo: boolean
): Promise<RbacUser> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se ao Supabase como Administrador para alterar usuários.");
  }

  let res = await client
    .from("perfis_usuarios")
    .update({
      ativo: nextAtivo,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .select("*")
    .maybeSingle();

  if (res.error && res.error.message.toLowerCase().includes("updated_at")) {
    res = await client
      .from("perfis_usuarios")
      .update({ ativo: nextAtivo })
      .eq("id", userId)
      .select("*")
      .maybeSingle();
  }

  if (res.error) {
    throw new Error(`Erro ao atualizar status em perfis_usuarios: ${res.error.message}`);
  }
  if (!res.data) {
    throw new Error(
      "Não foi possível atualizar o usuário. Verifique se o registro existe e se a política RLS permite atualização pelo Administrador."
    );
  }

  return mapRowToSupabaseProfile(res.data as Record<string, unknown>);
}

// ============================================================================
// ROW MAPPERS (licitacoes, estoque_itens, notas_fiscais, auditoria_logs)
// ============================================================================

export function mapRowToTender(row: Record<string, unknown>): Tender {
  const extra = ((row.dados_json as Record<string, unknown>) || {}) as Partial<Tender>;
  return {
    id: String(row.id || extra.id || ""),
    orgao: String(row.orgao ?? extra.orgao ?? "Órgão Público"),
    numeroPregao: String(row.numero_pregao ?? extra.numeroPregao ?? "Processo"),
    portal: String(row.portal ?? extra.portal ?? "Compras.gov.br"),
    objeto: String(row.objeto ?? extra.objeto ?? ""),
    dataSessao: String(row.data_sessao ?? extra.dataSessao ?? ""),
    prazoImpugnacao: String(row.prazo_impugnacao ?? extra.prazoImpugnacao ?? ""),
    valorEstimado: Number(row.valor_estimado ?? extra.valorEstimado ?? 0),
    categoria:
      row.categoria !== undefined && row.categoria !== null
        ? String(row.categoria)
        : extra.categoria,
    criterioJulgamento: String(
      row.criterio_julgamento ?? extra.criterioJulgamento ?? "Menor Preço por Item"
    ),
    status: (row.status ?? extra.status ?? "Em Cotação") as Tender["status"],
    resultado: String(row.resultado ?? extra.resultado ?? "Em Andamento"),
    valorFinalVencedor: Number(row.valor_final_vencedor ?? extra.valorFinalVencedor ?? 0),
    observacaoFinanceiro: String(
      row.observacao_financeiro ?? extra.observacaoFinanceiro ?? ""
    ),
    aprovadoPor: String(row.aprovado_por ?? extra.aprovadoPor ?? ""),
    dataAprovacao: String(row.data_aprovacao ?? extra.dataAprovacao ?? ""),
    empenho: extra.empenho || {
      numero: "",
      dataRecebimento: "",
      prazoEntregaDias: 10,
      qtdConferida: "",
      valorConferido: 0,
      statusExecucao: "Aguardando Empenho",
    },
    dossieDisputa: Array.isArray(extra.dossieDisputa) ? extra.dossieDisputa : [],
    historicoLances: Array.isArray(extra.historicoLances) ? extra.historicoLances : [],
    riscos: extra.riscos || {
      qualificacaoTecnica: "",
      amostras: "",
      entregaGarantia: "",
      alertasCriticos: "",
    },
    itens: Array.isArray(extra.itens) ? extra.itens : [],
  };
}

export function mapTenderToRow(tender: Tender, userId?: string) {
  return {
    id: tender.id,
    orgao: tender.orgao,
    numero_pregao: tender.numeroPregao,
    portal: tender.portal,
    objeto: tender.objeto,
    data_sessao: tender.dataSessao,
    prazo_impugnacao: tender.prazoImpugnacao,
    valor_estimado: Number(tender.valorEstimado) || 0,
    categoria: tender.categoria || "Outros",
    criterio_julgamento: tender.criterioJulgamento,
    status: tender.status,
    resultado: tender.resultado || "Em Andamento",
    valor_final_vencedor: Number(tender.valorFinalVencedor) || 0,
    observacao_financeiro: tender.observacaoFinanceiro || "",
    aprovado_por: tender.aprovadoPor || "",
    data_aprovacao: tender.dataAprovacao || "",
    dados_json: {
      empenho: tender.empenho,
      dossieDisputa: tender.dossieDisputa || [],
      historicoLances: tender.historicoLances || [],
      riscos: tender.riscos,
      itens: tender.itens || [],
    },
    updated_by: userId || null,
    updated_at: new Date().toISOString(),
  };
}

export function mapRowToInventoryItem(row: Record<string, unknown>): InventoryItem {
  const extra = ((row.dados_json as Record<string, unknown>) || {}) as Partial<InventoryItem>;
  return {
    id: String(row.id || extra.id || ""),
    sku: String(row.sku ?? extra.sku ?? ""),
    nome: String(row.nome ?? extra.nome ?? ""),
    categoria: String(row.categoria ?? extra.categoria ?? "Outros"),
    unidade: String(row.unidade ?? extra.unidade ?? "UN"),
    localizacao: String(row.localizacao ?? extra.localizacao ?? ""),
    quantidadeAtual: Number(row.quantidade_atual ?? extra.quantidadeAtual ?? 0),
    estoqueMinimo: Number(row.estoque_minimo ?? extra.estoqueMinimo ?? 0),
    custoMedioUnitario: Number(row.custo_medio_unitario ?? extra.custoMedioUnitario ?? 0),
    licitacaoId:
      row.licitacao_id != null ? String(row.licitacao_id) : extra.licitacaoId,
    numeroPregao:
      row.numero_pregao != null ? String(row.numero_pregao) : extra.numeroPregao,
    nfCompra: row.nf_compra != null ? String(row.nf_compra) : extra.nfCompra,
    fornecedorNome:
      row.fornecedor_nome != null ? String(row.fornecedor_nome) : extra.fornecedorNome,
    ultimaAtualizacao: String(
      row.ultima_atualizacao ?? extra.ultimaAtualizacao ?? new Date().toISOString()
    ),
    reservas: Array.isArray(extra.reservas) ? extra.reservas : [],
    movimentacoes: Array.isArray(extra.movimentacoes) ? extra.movimentacoes : [],
  };
}

export function mapInventoryItemToRow(item: InventoryItem, userId?: string) {
  return {
    id: item.id,
    sku: item.sku,
    nome: item.nome,
    categoria: item.categoria || "Outros",
    unidade: item.unidade || "UN",
    localizacao: item.localizacao || "",
    quantidade_atual: Number(item.quantidadeAtual) || 0,
    estoque_minimo: Number(item.estoqueMinimo) || 0,
    custo_medio_unitario: Number(item.custoMedioUnitario) || 0,
    licitacao_id: item.licitacaoId || null,
    numero_pregao: item.numeroPregao || null,
    nf_compra: item.nfCompra || null,
    fornecedor_nome: item.fornecedorNome || null,
    ultima_atualizacao: item.ultimaAtualizacao || new Date().toISOString(),
    dados_json: {
      reservas: item.reservas || [],
      movimentacoes: item.movimentacoes || [],
    },
    updated_by: userId || null,
    updated_at: new Date().toISOString(),
  };
}

export function mapRowToFinancialRecord(row: Record<string, unknown>): FinancialRecord {
  const extra = ((row.dados_json as Record<string, unknown>) || {}) as Partial<FinancialRecord>;
  return {
    id: String(row.id || extra.id || ""),
    licitacaoId: String(row.licitacao_id ?? extra.licitacaoId ?? ""),
    numeroPregao: String(row.numero_pregao ?? extra.numeroPregao ?? ""),
    orgao: String(row.orgao ?? extra.orgao ?? ""),
    fornecedor: String(row.fornecedor ?? extra.fornecedor ?? ""),
    itensCobertos: String(row.itens_cobertos ?? extra.itensCobertos ?? ""),
    garantiaMeses: Number(row.garantia_meses ?? extra.garantiaMeses ?? 12),
    numeroNfCompra: String(row.numero_nf_compra ?? extra.numeroNfCompra ?? ""),
    nfCompraNome: String(row.nf_compra_nome ?? extra.nfCompraNome ?? ""),
    nfCompraPath:
      row.nf_compra_path != null ? String(row.nf_compra_path) : extra.nfCompraPath,
    numeroNfVenda: String(row.numero_nf_venda ?? extra.numeroNfVenda ?? ""),
    nfVendaNome: String(row.nf_venda_nome ?? extra.nfVendaNome ?? ""),
    nfVendaPath:
      row.nf_venda_path != null ? String(row.nf_venda_path) : extra.nfVendaPath,
    numeroEmpenho: String(row.numero_empenho ?? extra.numeroEmpenho ?? ""),
    valorVenda: Number(row.valor_venda ?? extra.valorVenda ?? 0),
    valorCompra: Number(row.valor_compra ?? extra.valorCompra ?? 0),
    freteTotal: Number(row.frete_total ?? extra.freteTotal ?? 0),
    custoParticipacao: Number(row.custo_participacao ?? extra.custoParticipacao ?? 0),
    impostosValor: Number(row.impostos_valor ?? extra.impostosValor ?? 0),
    statusRecebimento: String(row.status_recebimento ?? extra.statusRecebimento ?? "NF Emitida"),
    dataRegistro: String(
      row.data_registro ?? extra.dataRegistro ?? new Date().toISOString().slice(0, 10)
    ),
    dataEntregaAtesto:
      row.data_entrega_atesto != null
        ? String(row.data_entrega_atesto)
        : extra.dataEntregaAtesto,
    prazoPagamentoDias:
      row.prazo_pagamento_dias != null
        ? Number(row.prazo_pagamento_dias)
        : extra.prazoPagamentoDias,
    categoria: row.categoria != null ? String(row.categoria) : extra.categoria,
  };
}

export function mapFinancialRecordToRow(rec: FinancialRecord, userId?: string) {
  return {
    id: rec.id,
    licitacao_id: rec.licitacaoId || "",
    numero_pregao: rec.numeroPregao || "",
    orgao: rec.orgao || "",
    fornecedor: rec.fornecedor || "",
    itens_cobertos: rec.itensCobertos || "",
    garantia_meses: Number(rec.garantiaMeses) || 12,
    numero_nf_compra: rec.numeroNfCompra || "",
    nf_compra_nome: rec.nfCompraNome || "",
    nf_compra_path: rec.nfCompraPath || null,
    numero_nf_venda: rec.numeroNfVenda || "",
    nf_venda_nome: rec.nfVendaNome || "",
    nf_venda_path: rec.nfVendaPath || null,
    numero_empenho: rec.numeroEmpenho || "",
    valor_venda: Number(rec.valorVenda) || 0,
    valor_compra: Number(rec.valorCompra) || 0,
    frete_total: Number(rec.freteTotal) || 0,
    custo_participacao: Number(rec.custoParticipacao) || 0,
    impostos_valor: Number(rec.impostosValor) || 0,
    status_recebimento: rec.statusRecebimento || "NF Emitida",
    data_registro: rec.dataRegistro || new Date().toISOString().slice(0, 10),
    data_entrega_atesto: rec.dataEntregaAtesto || null,
    prazo_pagamento_dias:
      rec.prazoPagamentoDias !== undefined ? Number(rec.prazoPagamentoDias) : 30,
    categoria: rec.categoria || null,
    dados_json: {},
    updated_by: userId || null,
    updated_at: new Date().toISOString(),
  };
}

export function mapRowToAuditLog(row: Record<string, unknown>): AuditLog {
  return {
    id: String(row.id || ""),
    timestamp: String(row.timestamp || row.created_at || new Date().toISOString()),
    user: String(row.usuario || row.user || "Usuário"),
    role: normalizeRole(row.role),
    process: String(row.processo || row.process || ""),
    action: String(row.acao || row.action || ""),
  };
}

export function mapAuditLogToRow(log: AuditLog, userId?: string) {
  return {
    id: log.id,
    timestamp: log.timestamp,
    usuario: log.user,
    role: log.role,
    processo: log.process,
    acao: log.action,
    user_id: userId || null,
  };
}

export function mapRowToFinanceiroLancamento(
  row: Record<string, unknown>
): FinanceiroLancamento {
  const dados = ((row.dados as Record<string, unknown>) || {}) as Partial<FinanceiroLancamento>;
  return {
    id: String(row.id || dados.id || ""),
    tipo: dados.tipo === "pagar" ? "pagar" : "receber",
    descricao: String(dados.descricao || "Lançamento Financeiro"),
    categoria: String(dados.categoria || "Operacional"),
    contraparte: String(dados.contraparte || ""),
    documentoRef: String(dados.documentoRef || ""),
    licitacaoId: dados.licitacaoId ? String(dados.licitacaoId) : undefined,
    numeroPregao: dados.numeroPregao ? String(dados.numeroPregao) : undefined,
    dataVencimento: String(dados.dataVencimento || new Date().toISOString().slice(0, 10)),
    dataLiquidacao: dados.dataLiquidacao ? String(dados.dataLiquidacao) : undefined,
    valor: Number(dados.valor) || 0,
    status:
      dados.status === "Liquidado" || dados.status === "Cancelado"
        ? dados.status
        : "Pendente",
    contaBancaria: String(dados.contaBancaria || "Banco do Brasil (001)"),
    formaPagamento: String(dados.formaPagamento || "PIX"),
    conciliadoBancario: dados.conciliadoBancario === true,
    dataConciliacao: dados.dataConciliacao ? String(dados.dataConciliacao) : undefined,
    extratoRef: dados.extratoRef ? String(dados.extratoRef) : undefined,
    observacao: dados.observacao ? String(dados.observacao) : undefined,
    atualizadoEm: row.atualizado_em ? String(row.atualizado_em) : dados.atualizadoEm,
  };
}

export function mapFinanceiroLancamentoToRow(item: FinanceiroLancamento) {
  const nowIso = new Date().toISOString();
  return {
    id: item.id,
    dados: {
      ...item,
      valor: Number(item.valor) || 0,
      conciliadoBancario: Boolean(item.conciliadoBancario),
      atualizadoEm: nowIso,
    },
    atualizado_em: nowIso,
  };
}

// ============================================================================
// CRUD OPERATIONS
// ============================================================================

export async function fetchAllSupabaseWorkspaceData(client: SupabaseClient): Promise<{
  tenders: Tender[];
  inventory: InventoryItem[];
  financialRecords: FinancialRecord[];
  auditLogs: AuditLog[];
}> {
  const [tRes, iRes, fRes, aRes] = await Promise.all([
    client.from("licitacoes").select("*").order("data_sessao", { ascending: true }),
    client.from("estoque_itens").select("*").order("nome", { ascending: true }),
    client.from("notas_fiscais").select("*").order("data_registro", { ascending: false }),
    client
      .from("auditoria_logs")
      .select("*")
      .order("timestamp", { ascending: false })
      .limit(300),
  ]);

  if (tRes.error) throw new Error(`licitacoes: ${tRes.error.message}`);
  if (iRes.error) throw new Error(`estoque_itens: ${iRes.error.message}`);
  if (fRes.error) throw new Error(`notas_fiscais: ${fRes.error.message}`);
  if (aRes.error) throw new Error(`auditoria_logs: ${aRes.error.message}`);

  return {
    tenders: (tRes.data || []).map((r) => mapRowToTender(r as Record<string, unknown>)),
    inventory: (iRes.data || []).map((r) => mapRowToInventoryItem(r as Record<string, unknown>)),
    financialRecords: (fRes.data || []).map((r) =>
      mapRowToFinancialRecord(r as Record<string, unknown>)
    ),
    auditLogs: (aRes.data || []).map((r) => mapRowToAuditLog(r as Record<string, unknown>)),
  };
}

export async function upsertTenderInSupabase(tender: Tender, userId?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from("licitacoes").upsert(mapTenderToRow(tender, userId));
  if (error) throw new Error(`Erro ao sincronizar licitação no Supabase: ${error.message}`);
}

export async function deleteTenderInSupabase(tenderId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from("licitacoes").delete().eq("id", tenderId);
  if (error) throw new Error(`Erro ao excluir licitação no Supabase: ${error.message}`);
}

export async function upsertInventoryItemInSupabase(
  item: InventoryItem,
  userId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from("estoque_itens")
    .upsert(mapInventoryItemToRow(item, userId));
  if (error) throw new Error(`Erro ao sincronizar estoque no Supabase: ${error.message}`);
}

export async function deleteInventoryItemInSupabase(itemId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from("estoque_itens").delete().eq("id", itemId);
  if (error) throw new Error(`Erro ao excluir item de estoque no Supabase: ${error.message}`);
}

export async function upsertFinancialRecordInSupabase(
  rec: FinancialRecord,
  userId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from("notas_fiscais")
    .upsert(mapFinancialRecordToRow(rec, userId));
  if (error) throw new Error(`Erro ao sincronizar nota fiscal no Supabase: ${error.message}`);
}

export async function deleteFinancialRecordInSupabase(recordId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from("notas_fiscais").delete().eq("id", recordId);
  if (error) throw new Error(`Erro ao excluir nota fiscal no Supabase: ${error.message}`);
}

export async function insertAuditLogInSupabase(log: AuditLog, userId?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from("auditoria_logs").insert(mapAuditLogToRow(log, userId));
  if (error) throw new Error(`Erro ao gravar auditoria no Supabase: ${error.message}`);
}

export async function fetchFinanceiroLancamentosFromSupabase(
  providedClient?: SupabaseClient
): Promise<FinanceiroLancamento[]> {
  const client = providedClient || getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client
    .from("financeiro_lancamentos")
    .select("*")
    .order("atualizado_em", { ascending: false });

  if (error) {
    throw new Error(`Erro ao consultar financeiro_lancamentos: ${error.message}`);
  }

  return (data || []).map((r) => mapRowToFinanceiroLancamento(r as Record<string, unknown>));
}

export async function upsertFinanceiroLancamentoInSupabase(
  item: FinanceiroLancamento
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from("financeiro_lancamentos")
    .upsert(mapFinanceiroLancamentoToRow(item));
  if (error) {
    throw new Error(`Erro ao sincronizar lançamento financeiro no Supabase: ${error.message}`);
  }
}

export async function deleteFinanceiroLancamentoInSupabase(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from("financeiro_lancamentos").delete().eq("id", id);
  if (error) {
    throw new Error(`Erro ao excluir lançamento financeiro no Supabase: ${error.message}`);
  }
}

export async function seedLocalWorkspaceToSupabase(payload: {
  tenders: Tender[];
  inventory: InventoryItem[];
  financialRecords: FinancialRecord[];
  financeiroLancamentos?: FinanceiroLancamento[];
  auditLogs: AuditLog[];
  userId?: string;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se ao Supabase antes de enviar os dados locais.");
  }
  if (payload.tenders.length > 0) {
    const { error } = await client
      .from("licitacoes")
      .upsert(payload.tenders.map((t) => mapTenderToRow(t, payload.userId)));
    if (error) throw new Error(`licitacoes: ${error.message}`);
  }
  if (payload.inventory.length > 0) {
    const { error } = await client
      .from("estoque_itens")
      .upsert(payload.inventory.map((i) => mapInventoryItemToRow(i, payload.userId)));
    if (error) throw new Error(`estoque_itens: ${error.message}`);
  }
  if (payload.financialRecords.length > 0) {
    const { error } = await client
      .from("notas_fiscais")
      .upsert(payload.financialRecords.map((r) => mapFinancialRecordToRow(r, payload.userId)));
    if (error) throw new Error(`notas_fiscais: ${error.message}`);
  }
  if (payload.financeiroLancamentos && payload.financeiroLancamentos.length > 0) {
    const { error } = await client
      .from("financeiro_lancamentos")
      .upsert(payload.financeiroLancamentos.map((l) => mapFinanceiroLancamentoToRow(l)));
    if (error) throw new Error(`financeiro_lancamentos: ${error.message}`);
  }
  if (payload.auditLogs.length > 0) {
    const { error } = await client
      .from("auditoria_logs")
      .upsert(payload.auditLogs.slice(0, 50).map((l) => mapAuditLogToRow(l, payload.userId)));
    if (error) throw new Error(`auditoria_logs: ${error.message}`);
  }
}

// ============================================================================
// REALTIME SUBSCRIPTION (postgres_changes: INSERT, UPDATE, DELETE)
// ============================================================================

export interface SupabaseRealtimeHandlers {
  onTenderChange: (eventType: "INSERT" | "UPDATE" | "DELETE", row?: Tender, deletedId?: string) => void;
  onInventoryChange: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: InventoryItem,
    deletedId?: string
  ) => void;
  onFinancialChange: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: FinancialRecord,
    deletedId?: string
  ) => void;
  onFinanceiroLancamentoChange?: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: FinanceiroLancamento,
    deletedId?: string
  ) => void;
  onAuditChange: (eventType: "INSERT" | "UPDATE" | "DELETE", row?: AuditLog, deletedId?: string) => void;
  onProfileChange?: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: RbacUser,
    deletedId?: string
  ) => void;
  onStatusChange: (connected: boolean, statusLabel: string) => void;
}

export function subscribeSupabaseRealtime(
  client: SupabaseClient,
  handlers: SupabaseRealtimeHandlers
): () => void {
  const channel: RealtimeChannel = client
    .channel(`nexlic-realtime-${Date.now()}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "licitacoes" },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onTenderChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToTender((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onTenderChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "estoque_itens" },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onInventoryChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToInventoryItem((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onInventoryChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "notas_fiscais" },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onFinancialChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToFinancialRecord((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onFinancialChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "auditoria_logs" },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onAuditChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToAuditLog((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onAuditChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "perfis_usuarios" },
      (payload) => {
        if (!handlers.onProfileChange) return;
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onProfileChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToSupabaseProfile((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onProfileChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "financeiro_lancamentos" },
      (payload) => {
        if (!handlers.onFinanceiroLancamentoChange) return;
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onFinanceiroLancamentoChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToFinanceiroLancamento(
          (payload.new || {}) as Record<string, unknown>
        );
        if (row.id) handlers.onFinanceiroLancamentoChange(payload.eventType, row);
      }
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        handlers.onStatusChange(true, "SUBSCRIBED");
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        handlers.onStatusChange(false, status);
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
}

// ============================================================================
// SUPABASE STORAGE (bucket: documentos-nfs)
// ============================================================================

export async function uploadDocumentToSupabaseStorage(
  file: File | Blob,
  folderPath: string,
  explicitName?: string
): Promise<{ path: string; fileName: string }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase não conectado para envio de arquivo.");
  }

  const rawName = explicitName || (file instanceof File ? file.name : "documento.pdf");
  const safeName = sanitizeStorageSegment(rawName);
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, "");
  const storagePath = `${cleanFolder}/${Date.now()}_${safeName}`;

  const { error } = await client.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .upload(storagePath, file, {
      upsert: true,
      contentType: file.type || "application/octet-stream",
    });

  if (error) {
    throw new Error(
      `Falha ao enviar para o bucket "${SUPABASE_STORAGE_BUCKET}": ${error.message}`
    );
  }

  return { path: storagePath, fileName: rawName };
}

export async function downloadDocumentFromSupabaseStorage(
  storagePath: string,
  downloadFileName?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se ao Supabase para baixar este arquivo da nuvem.");
  }
  if (!storagePath) {
    throw new Error("Caminho do arquivo no Storage não encontrado.");
  }

  const { data, error } = await client.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new Error(
      error?.message || `Arquivo não encontrado no bucket "${SUPABASE_STORAGE_BUCKET}".`
    );
  }

  const blobUrl = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = downloadFileName || storagePath.split("/").pop() || "documento";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}
