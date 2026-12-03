import type { RealtimeChannel, SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseClient } from "../lib/supabaseClient";
import { enrichAuditLog } from "../lib/auditUtils";
import type {
  ActiveRole,
  AuditLog,
  BankAccountPJ,
  BankWebhookConfig,
  CompanyProfile,
  ComplianceDoc,
  ComplianceDocCategory,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  OfferAnalysisRecord,
  RadarKeyword,
  RbacUser,
  SupplierWarranty,
  Tender,
} from "../types";

export const SUPABASE_STORAGE_BUCKET = "documentos-nfs";

export const BLOCKED_INACTIVE_USER_MESSAGE =
  "Acesso bloqueado: este cargo encontra-se VAGO ou inativo. Solicite liberação ao Administrador.";

export function isMissingTableError(error: unknown): boolean {
  if (!error) return false;
  const errObj = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = String(errObj.code || "").trim().toUpperCase();
  if (code === "PGRST205" || code === "42P01") return true;
  const msg = `${String(errObj.message || "")} ${String(errObj.details || "")} ${String(
    errObj.hint || ""
  )}`.toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache") ||
    msg.includes("42p01") ||
    msg.includes("pgrst205")
  );
}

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
    ultimoAcesso: row.ultimo_acesso ? String(row.ultimo_acesso) : undefined,
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

// ============================================================================
// AUTH & RBAC (perfis_usuarios)
// ============================================================================

export async function recordSupabaseLastAccess(
  client: SupabaseClient,
  userId: string
): Promise<void> {
  if (!userId) return;
  try {
    await client
      .from("perfis_usuarios")
      .update({ ultimo_acesso: new Date().toISOString() })
      .eq("id", userId);
  } catch {
    // Non-blocking when ultimo_acesso column is not yet created
  }
}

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

  void recordSupabaseLastAccess(client, data.user.id);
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

  if (error) {
    throw new Error(`Erro ao consultar perfis_usuarios: ${error.message}`);
  }

  if (!data) {
    await client.auth.signOut().catch(() => {});
    throw new Error(
      "Acesso bloqueado: usuário sem cadastro ativo na tabela perfis_usuarios. Solicite liberação ao Administrador."
    );
  }

  const rawRow = data as Record<string, unknown>;
  const profile = mapRowToSupabaseProfile({
    ...rawRow,
    id: rawRow.id || authUser.id,
    nome:
      rawRow.nome ||
      authUser.email?.split("@")[0] ||
      "Usuário NEXLIC",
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

  try {
    const { data, error } = await client
      .from("perfis_usuarios")
      .select("*")
      .order("nome", { ascending: true });

    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela perfis_usuarios ausente; operando com perfis locais.", error);
        return [];
      }
      throw new Error(`Erro ao listar perfis_usuarios: ${error.message}`);
    }

    return (data || []).map((row) => mapRowToSupabaseProfile(row as Record<string, unknown>));
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Supabase] Tabela perfis_usuarios ausente:", err);
      return [];
    }
    throw err;
  }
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

export async function updateSupabaseUserProfile(
  userId: string,
  patch: { nome: string; cargo: string; role?: ActiveRole; ativo?: boolean }
): Promise<RbacUser> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se ao Supabase como Administrador para editar usuários.");
  }

  const basePayload: Record<string, unknown> = {
    nome: patch.nome.trim(),
    cargo: patch.cargo.trim(),
    updated_at: new Date().toISOString(),
  };
  if (patch.ativo !== undefined) {
    basePayload.ativo = patch.ativo;
  }
  if (patch.role) {
    basePayload.role = patch.role;
  }

  let res = await client
    .from("perfis_usuarios")
    .update(basePayload)
    .eq("id", userId)
    .select("*")
    .maybeSingle();

  if (res.error && res.error.message.toLowerCase().includes("updated_at")) {
    const withoutUpdated = { ...basePayload };
    delete withoutUpdated.updated_at;
    res = await client
      .from("perfis_usuarios")
      .update(withoutUpdated)
      .eq("id", userId)
      .select("*")
      .maybeSingle();
  }

  if (
    res.error &&
    patch.role &&
    res.error.message.toLowerCase().includes("role")
  ) {
    const withPerfil = { ...basePayload };
    delete withPerfil.role;
    delete withPerfil.updated_at;
    withPerfil.perfil = patch.role;
    res = await client
      .from("perfis_usuarios")
      .update(withPerfil)
      .eq("id", userId)
      .select("*")
      .maybeSingle();
  }

  if (res.error) {
    throw new Error(`Erro ao atualizar perfil em perfis_usuarios: ${res.error.message}`);
  }
  if (!res.data) {
    throw new Error(
      "Não foi possível editar o perfil. Verifique as permissões RLS de Administrador no Supabase."
    );
  }

  return mapRowToSupabaseProfile(res.data as Record<string, unknown>);
}

// ============================================================================
// ROW MAPPERS (licitacoes, estoque_itens, notas_fiscais, auditoria_logs)
// ============================================================================

export function mapRowToTender(row: Record<string, unknown>): Tender {
  const extra = (
    (row.dados as Record<string, unknown>) ||
    (row.dados_json as Record<string, unknown>) ||
    {}
  ) as Partial<Tender>;
  return {
    id: String(row.id || extra.id || ""),
    orgao: String(row.orgao ?? extra.orgao ?? "Órgão Público"),
    numeroPregao: String(row.numero_pregao ?? extra.numeroPregao ?? "Processo"),
    portal: String(row.portal ?? extra.portal ?? "Compras.gov.br"),
    linkDisputa: String(row.link_disputa ?? extra.linkDisputa ?? ""),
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
    exigenciasEdital: Array.isArray(extra.exigenciasEdital) ? extra.exigenciasEdital : undefined,
    quoteRequests: Array.isArray(extra.quoteRequests) ? extra.quoteRequests : undefined,
    tasks: Array.isArray(extra.tasks) ? extra.tasks : undefined,
    comments: Array.isArray(extra.comments) ? extra.comments : undefined,
    attachments: Array.isArray(extra.attachments) ? extra.attachments : undefined,
    timelineEvents: Array.isArray(extra.timelineEvents) ? extra.timelineEvents : undefined,
    responsavel_id:
      row.responsavel_id != null
        ? String(row.responsavel_id)
        : extra.responsavel_id
          ? String(extra.responsavel_id)
          : undefined,
    responsavel_nome:
      row.responsavel_nome != null
        ? String(row.responsavel_nome)
        : extra.responsavel_nome
          ? String(extra.responsavel_nome)
          : undefined,
    responsavel_cargo:
      row.responsavel_cargo != null
        ? String(row.responsavel_cargo)
        : extra.responsavel_cargo
          ? String(extra.responsavel_cargo)
          : undefined,
  };
}

export function mapTenderToDataShowRow(tender: Tender) {
  const nowIso = new Date().toISOString();
  return {
    id: tender.id,
    dados: {
      ...tender,
      valorEstimado: Number(tender.valorEstimado) || 0,
      valorFinalVencedor: Number(tender.valorFinalVencedor) || 0,
    },
    atualizado_em: nowIso,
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
      linkDisputa: tender.linkDisputa || "",
      empenho: tender.empenho,
      dossieDisputa: tender.dossieDisputa || [],
      historicoLances: tender.historicoLances || [],
      riscos: tender.riscos,
      itens: tender.itens || [],
      exigenciasEdital: tender.exigenciasEdital,
      quoteRequests: tender.quoteRequests,
      tasks: tender.tasks,
      comments: tender.comments,
      attachments: tender.attachments,
      timelineEvents: tender.timelineEvents,
      responsavel_id: tender.responsavel_id,
      responsavel_nome: tender.responsavel_nome,
      responsavel_cargo: tender.responsavel_cargo,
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
    ncm: row.ncm != null ? String(row.ncm) : extra.ncm,
    nome: String(row.nome ?? extra.nome ?? ""),
    categoria: String(row.categoria ?? extra.categoria ?? "Outros"),
    unidade: String(row.unidade ?? extra.unidade ?? "UN"),
    localizacao: String(row.localizacao ?? extra.localizacao ?? ""),
    quantidadeAtual: Number(row.quantidade_atual ?? extra.quantidadeAtual ?? 0),
    estoqueMinimo: Number(row.estoque_minimo ?? extra.estoqueMinimo ?? 0),
    custoMedioUnitario: Number(row.custo_medio_unitario ?? extra.custoMedioUnitario ?? 0),
    precoBaseVenda:
      row.preco_base_venda != null
        ? Number(row.preco_base_venda)
        : extra.precoBaseVenda !== undefined
          ? Number(extra.precoBaseVenda)
          : undefined,
    linkCompra: row.link_compra != null ? String(row.link_compra) : extra.linkCompra,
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
      ncm: item.ncm || undefined,
      linkCompra: item.linkCompra || undefined,
      precoBaseVenda:
        item.precoBaseVenda !== undefined ? Number(item.precoBaseVenda) || 0 : undefined,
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
    fornecedorCnpj: extra.fornecedorCnpj ? String(extra.fornecedorCnpj) : undefined,
    itensCobertos: String(row.itens_cobertos ?? extra.itensCobertos ?? ""),
    garantiaMeses: Number(row.garantia_meses ?? extra.garantiaMeses ?? 12),
    numeroNfCompra: String(row.numero_nf_compra ?? extra.numeroNfCompra ?? ""),
    serieNf: extra.serieNf ? String(extra.serieNf) : undefined,
    chaveAcessoNf: extra.chaveAcessoNf ? String(extra.chaveAcessoNf) : undefined,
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
    dataEmissao: extra.dataEmissao ? String(extra.dataEmissao) : undefined,
    dataEntregaAtesto:
      row.data_entrega_atesto != null
        ? String(row.data_entrega_atesto)
        : extra.dataEntregaAtesto,
    prazoPagamentoDias:
      row.prazo_pagamento_dias != null
        ? Number(row.prazo_pagamento_dias)
        : extra.prazoPagamentoDias,
    categoria: row.categoria != null ? String(row.categoria) : extra.categoria,
    tipoRegistro: extra.tipoRegistro,
    itensEntrada: Array.isArray(extra.itensEntrada) ? extra.itensEntrada : undefined,
    itensSaida: Array.isArray(extra.itensSaida) ? extra.itensSaida : undefined,
    duplicatas: Array.isArray(extra.duplicatas) ? extra.duplicatas : undefined,
    formaPagamentoCompra: extra.formaPagamentoCompra
      ? String(extra.formaPagamentoCompra)
      : undefined,
    linhaDigitavelOuPix: extra.linhaDigitavelOuPix
      ? String(extra.linhaDigitavelOuPix)
      : undefined,
    dataVencimentoCompra: extra.dataVencimentoCompra
      ? String(extra.dataVencimentoCompra)
      : undefined,
    boletoNome: extra.boletoNome ? String(extra.boletoNome) : undefined,
    boletoPath: extra.boletoPath ? String(extra.boletoPath) : undefined,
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
    dados_json: {
      fornecedorCnpj: rec.fornecedorCnpj,
      serieNf: rec.serieNf,
      chaveAcessoNf: rec.chaveAcessoNf,
      dataEmissao: rec.dataEmissao,
      tipoRegistro: rec.tipoRegistro,
      itensEntrada: rec.itensEntrada,
      itensSaida: rec.itensSaida,
      duplicatas: rec.duplicatas,
      formaPagamentoCompra: rec.formaPagamentoCompra,
      linhaDigitavelOuPix: rec.linhaDigitavelOuPix,
      dataVencimentoCompra: rec.dataVencimentoCompra,
      boletoNome: rec.boletoNome,
      boletoPath: rec.boletoPath,
    },
    updated_by: userId || null,
    updated_at: new Date().toISOString(),
  };
}

export function mapRowToAuditLog(row: Record<string, unknown>): AuditLog {
  return enrichAuditLog({
    id: String(row.id || ""),
    timestamp: String(row.timestamp || row.created_at || new Date().toISOString()),
    user: String(row.usuario || row.user || "Usuário"),
    role: normalizeRole(row.role),
    process: String(row.processo || row.process || ""),
    action: String(row.acao || row.action || ""),
  });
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
    linhaDigitavelOuPix: dados.linhaDigitavelOuPix
      ? String(dados.linhaDigitavelOuPix)
      : undefined,
    boletoNome: dados.boletoNome ? String(dados.boletoNome) : undefined,
    boletoPath: dados.boletoPath ? String(dados.boletoPath) : undefined,
    conciliadoBancario: dados.conciliadoBancario === true,
    dataConciliacao: dados.dataConciliacao ? String(dados.dataConciliacao) : undefined,
    extratoRef: dados.extratoRef ? String(dados.extratoRef) : undefined,
    observacao: dados.observacao ? String(dados.observacao) : undefined,
    atualizadoEm: row.atualizado_em ? String(row.atualizado_em) : dados.atualizadoEm,
    exclusao_solicitada: Boolean(dados.exclusao_solicitada),
    motivo_exclusao: dados.motivo_exclusao ? String(dados.motivo_exclusao) : undefined,
    solicitado_por: dados.solicitado_por ? String(dados.solicitado_por) : undefined,
    solicitado_por_id: dados.solicitado_por_id ? String(dados.solicitado_por_id) : undefined,
    solicitado_em: dados.solicitado_em ? String(dados.solicitado_em) : undefined,
    aprovacoes_exclusao: Array.isArray(dados.aprovacoes_exclusao)
      ? dados.aprovacoes_exclusao.map((ap) => ({
          userId: String(ap?.userId || ""),
          nome: String(ap?.nome || "Sócio Administrador"),
          email: ap?.email ? String(ap.email) : undefined,
          aprovadoEm: String(ap?.aprovadoEm || ""),
        }))
      : [],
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
      exclusao_solicitada: Boolean(item.exclusao_solicitada),
      aprovacoes_exclusao: Array.isArray(item.aprovacoes_exclusao) ? item.aprovacoes_exclusao : [],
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
  missingTables: string[];
}> {
  const missingTables: string[] = [];

  const fetchTendersSafe = async (): Promise<Tender[]> => {
    try {
      const dsRes = await client
        .from("licitacoes_data_show")
        .select("*")
        .order("atualizado_em", { ascending: false });
      if (!dsRes.error) {
        return (dsRes.data || []).map((r) => mapRowToTender(r as Record<string, unknown>));
      }
      if (!isMissingTableError(dsRes.error)) {
        throw new Error(`licitacoes_data_show: ${dsRes.error.message}`);
      }
      console.warn(
        "[Supabase] Tabela licitacoes_data_show ausente; tentando fallback para tabela licitacoes.",
        dsRes.error
      );
      const legacyRes = await client
        .from("licitacoes")
        .select("*")
        .order("data_sessao", { ascending: true });
      if (!legacyRes.error) {
        return (legacyRes.data || []).map((r) => mapRowToTender(r as Record<string, unknown>));
      }
      if (isMissingTableError(legacyRes.error)) {
        missingTables.push("licitacoes_data_show");
        console.warn(
          "[Supabase] Tabelas licitacoes_data_show / licitacoes não encontradas no schema cache; usando estado local.",
          legacyRes.error
        );
        return [];
      }
      throw new Error(`licitacoes: ${legacyRes.error.message}`);
    } catch (err) {
      if (isMissingTableError(err)) {
        missingTables.push("licitacoes_data_show");
        console.warn("[Supabase] Fallback seguro em licitacoes_data_show:", err);
        return [];
      }
      throw err;
    }
  };

  const fetchTableSafe = async <T>(
    table: string,
    queryPromise: PromiseLike<{ data: unknown[] | null; error: unknown }>,
    mapper: (row: Record<string, unknown>) => T
  ): Promise<T[]> => {
    try {
      const res = await queryPromise;
      if (res.error) {
        if (isMissingTableError(res.error)) {
          missingTables.push(table);
          console.warn(
            `[Supabase] Tabela ${table} não encontrada no Supabase; operando com fallback local.`,
            res.error
          );
          return [];
        }
        const msg = (res.error as { message?: string })?.message || "Erro desconhecido";
        throw new Error(`${table}: ${msg}`);
      }
      return (res.data || []).map((r) => mapper(r as Record<string, unknown>));
    } catch (err) {
      if (isMissingTableError(err)) {
        missingTables.push(table);
        console.warn(`[Supabase] Fallback seguro na tabela ${table}:`, err);
        return [];
      }
      throw err;
    }
  };

  const [tenders, inventory, financialRecords, auditLogs] = await Promise.all([
    fetchTendersSafe(),
    fetchTableSafe(
      "estoque_itens",
      client.from("estoque_itens").select("*").order("nome", { ascending: true }),
      mapRowToInventoryItem
    ),
    fetchTableSafe(
      "notas_fiscais",
      client.from("notas_fiscais").select("*").order("data_registro", { ascending: false }),
      mapRowToFinancialRecord
    ),
    fetchTableSafe(
      "auditoria_logs",
      client
        .from("auditoria_logs")
        .select("*")
        .order("timestamp", { ascending: false })
        .limit(300),
      mapRowToAuditLog
    ),
  ]);

  return {
    tenders,
    inventory,
    financialRecords,
    auditLogs,
    missingTables,
  };
}

export async function upsertTenderInSupabase(tender: Tender, userId?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client
      .from("licitacoes_data_show")
      .upsert(mapTenderToDataShowRow(tender));
    if (!error) return;
    if (!isMissingTableError(error)) {
      throw new Error(`Erro ao sincronizar licitação no Supabase: ${error.message}`);
    }
    const legacy = await client.from("licitacoes").upsert(mapTenderToRow(tender, userId));
    if (!legacy.error) return;
    if (isMissingTableError(legacy.error)) {
      console.warn("[Supabase] licitacoes_data_show / licitacoes ausente; mantido em cache local.", legacy.error);
      return;
    }
    throw new Error(`Erro ao sincronizar licitação no Supabase: ${legacy.error.message}`);
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Supabase] Tabela de licitações ausente; salvo localmente:", err);
      return;
    }
    throw err;
  }
}

export async function deleteTenderInSupabase(tenderId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("licitacoes_data_show").delete().eq("id", tenderId);
    if (!error) return;
    if (!isMissingTableError(error)) {
      throw new Error(`Erro ao excluir licitação no Supabase: ${error.message}`);
    }
    const legacy = await client.from("licitacoes").delete().eq("id", tenderId);
    if (!legacy.error) return;
    if (isMissingTableError(legacy.error)) {
      console.warn("[Supabase] licitacoes_data_show / licitacoes ausente; removido apenas localmente.");
      return;
    }
    throw new Error(`Erro ao excluir licitação no Supabase: ${legacy.error.message}`);
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Supabase] Tabela de licitações ausente ao excluir:", err);
      return;
    }
    throw err;
  }
}

export async function upsertInventoryItemInSupabase(
  item: InventoryItem,
  userId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client
      .from("estoque_itens")
      .upsert(mapInventoryItemToRow(item, userId));
    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela estoque_itens ausente; salvo localmente:", error);
        return;
      }
      throw new Error(`Erro ao sincronizar estoque no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Supabase] Tabela estoque_itens ausente; salvo localmente:", err);
      return;
    }
    throw err;
  }
}

export async function deleteInventoryItemInSupabase(itemId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("estoque_itens").delete().eq("id", itemId);
    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela estoque_itens ausente ao excluir:", error);
        return;
      }
      throw new Error(`Erro ao excluir item de estoque no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function upsertFinancialRecordInSupabase(
  rec: FinancialRecord,
  userId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client
      .from("notas_fiscais")
      .upsert(mapFinancialRecordToRow(rec, userId));
    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela notas_fiscais ausente; salvo localmente:", error);
        return;
      }
      throw new Error(`Erro ao sincronizar nota fiscal no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Supabase] Tabela notas_fiscais ausente; salvo localmente:", err);
      return;
    }
    throw err;
  }
}

export async function deleteFinancialRecordInSupabase(recordId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("notas_fiscais").delete().eq("id", recordId);
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao excluir nota fiscal no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function insertAuditLogInSupabase(log: AuditLog, userId?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("auditoria_logs").insert(mapAuditLogToRow(log, userId));
    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela auditoria_logs ausente; salvo localmente:", error);
        return;
      }
      throw new Error(`Erro ao gravar auditoria no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export const BANK_ACCOUNTS_CONFIG_ID = "cfg-contas-bancarias-pj";
export const BANK_WEBHOOK_CONFIG_ID = "cfg-webhook-bancario-pj";
export const COMPANY_PROFILE_CONFIG_ID = "cfg-company-profile";
export const RADAR_KEYWORDS_CONFIG_ID = "cfg-radar-keywords";

const CONFIG_FINANCEIRO_IDS = new Set([
  BANK_ACCOUNTS_CONFIG_ID,
  BANK_WEBHOOK_CONFIG_ID,
  COMPANY_PROFILE_CONFIG_ID,
  RADAR_KEYWORDS_CONFIG_ID,
]);

export const OFFER_ANALYSIS_PREFIX = "offer-analysis-";

const CONFIG_RECORD_KINDS = new Set([
  "bank_accounts",
  "bank_webhook",
  "company_profile",
  "radar_keywords",
  "offer_analysis",
]);

export async function fetchFinanceiroLancamentosFromSupabase(
  providedClient?: SupabaseClient
): Promise<FinanceiroLancamento[]> {
  const client = providedClient || getSupabaseClient();
  if (!client) return [];

  try {
    const { data, error } = await client
      .from("financeiro_lancamentos")
      .select("*")
      .order("atualizado_em", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela financeiro_lancamentos ausente; usando fallback local:", error);
        return [];
      }
      throw new Error(`Erro ao consultar financeiro_lancamentos: ${error.message}`);
    }

    return (data || [])
      .filter((r) => {
        const rec = r as Record<string, unknown>;
        const idStr = String(rec.id || "");
        const dados = (rec.dados as Record<string, unknown>) || {};
        return (
          !CONFIG_FINANCEIRO_IDS.has(idStr) &&
          !idStr.startsWith(OFFER_ANALYSIS_PREFIX) &&
          !CONFIG_RECORD_KINDS.has(String(dados.recordKind || ""))
        );
      })
      .map((r) => mapRowToFinanceiroLancamento(r as Record<string, unknown>));
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Supabase] Tabela financeiro_lancamentos ausente; fallback local.", err);
      return [];
    }
    throw err;
  }
}

export async function fetchOfferAnalysesFromSupabase(
  providedClient?: SupabaseClient
): Promise<OfferAnalysisRecord[]> {
  const client = providedClient || getSupabaseClient();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from("financeiro_lancamentos")
      .select("*")
      .like("id", `${OFFER_ANALYSIS_PREFIX}%`)
      .order("atualizado_em", { ascending: false });
    if (error || !data) return [];
    return data
      .map((r) => {
        const rec = r as Record<string, unknown>;
        const dados = (rec.dados as Record<string, unknown>) || {};
        return dados.analysis as OfferAnalysisRecord | undefined;
      })
      .filter((x): x is OfferAnalysisRecord => Boolean(x && x.id));
  } catch {
    return [];
  }
}

export async function upsertOfferAnalysisInSupabase(
  analysis: OfferAnalysisRecord
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const rowId = analysis.id.startsWith(OFFER_ANALYSIS_PREFIX)
    ? analysis.id
    : `${OFFER_ANALYSIS_PREFIX}${analysis.id}`;
  try {
    const { error } = await client.from("financeiro_lancamentos").upsert({
      id: rowId,
      dados: { recordKind: "offer_analysis", analysis },
      atualizado_em: new Date().toISOString(),
    });
    if (error && !isMissingTableError(error)) {
      throw new Error(`Erro ao salvar análise de oferta: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function deleteOfferAnalysisInSupabase(analysisId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const rowId = analysisId.startsWith(OFFER_ANALYSIS_PREFIX)
    ? analysisId
    : `${OFFER_ANALYSIS_PREFIX}${analysisId}`;
  try {
    const { error } = await client.from("financeiro_lancamentos").delete().eq("id", rowId);
    if (error && !isMissingTableError(error)) {
      throw new Error(`Erro ao excluir análise de oferta: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function fetchBankConfigsFromSupabase(providedClient?: SupabaseClient): Promise<{
  accounts: BankAccountPJ[] | null;
  webhook: BankWebhookConfig | null;
}> {
  const client = providedClient || getSupabaseClient();
  if (!client) return { accounts: null, webhook: null };

  try {
    const { data, error } = await client
      .from("financeiro_lancamentos")
      .select("*")
      .in("id", [BANK_ACCOUNTS_CONFIG_ID, BANK_WEBHOOK_CONFIG_ID]);

    if (error || !data) return { accounts: null, webhook: null };

    let accounts: BankAccountPJ[] | null = null;
    let webhook: BankWebhookConfig | null = null;
    for (const row of data) {
      const rec = row as Record<string, unknown>;
      const dados = (rec.dados as Record<string, unknown>) || {};
      if (rec.id === BANK_ACCOUNTS_CONFIG_ID && Array.isArray(dados.accounts)) {
        accounts = dados.accounts as BankAccountPJ[];
      }
      if (rec.id === BANK_WEBHOOK_CONFIG_ID && dados.webhook) {
        webhook = dados.webhook as BankWebhookConfig;
      }
    }
    return { accounts, webhook };
  } catch {
    return { accounts: null, webhook: null };
  }
}

export async function fetchCompanyAndRadarConfigsFromSupabase(
  providedClient?: SupabaseClient
): Promise<{
  company: CompanyProfile | null;
  globalParams: GlobalParams | null;
  radarKeywords: RadarKeyword[] | null;
}> {
  const client = providedClient || getSupabaseClient();
  if (!client) return { company: null, globalParams: null, radarKeywords: null };

  try {
    const { data, error } = await client
      .from("financeiro_lancamentos")
      .select("*")
      .in("id", [COMPANY_PROFILE_CONFIG_ID, RADAR_KEYWORDS_CONFIG_ID]);

    if (error || !data) return { company: null, globalParams: null, radarKeywords: null };

    let company: CompanyProfile | null = null;
    let globalParams: GlobalParams | null = null;
    let radarKeywords: RadarKeyword[] | null = null;
    for (const row of data) {
      const rec = row as Record<string, unknown>;
      const dados = (rec.dados as Record<string, unknown>) || {};
      if (rec.id === COMPANY_PROFILE_CONFIG_ID) {
        if (dados.company) company = dados.company as CompanyProfile;
        if (dados.globalParams) globalParams = dados.globalParams as GlobalParams;
      }
      if (rec.id === RADAR_KEYWORDS_CONFIG_ID && Array.isArray(dados.keywords)) {
        radarKeywords = dados.keywords as RadarKeyword[];
      }
    }
    return { company, globalParams, radarKeywords };
  } catch {
    return { company: null, globalParams: null, radarKeywords: null };
  }
}

export async function upsertCompanyConfigInSupabase(
  company: CompanyProfile,
  globalParams: GlobalParams
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("financeiro_lancamentos").upsert({
      id: COMPANY_PROFILE_CONFIG_ID,
      dados: { recordKind: "company_profile", company, globalParams },
      atualizado_em: new Date().toISOString(),
    });
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao salvar perfil da empresa no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function upsertRadarKeywordsInSupabase(keywords: RadarKeyword[]): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("financeiro_lancamentos").upsert({
      id: RADAR_KEYWORDS_CONFIG_ID,
      dados: { recordKind: "radar_keywords", keywords },
      atualizado_em: new Date().toISOString(),
    });
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao salvar palavras-chave do Radar no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function upsertBankAccountsInSupabase(accounts: BankAccountPJ[]): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("financeiro_lancamentos").upsert({
      id: BANK_ACCOUNTS_CONFIG_ID,
      dados: { recordKind: "bank_accounts", accounts },
      atualizado_em: new Date().toISOString(),
    });
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao salvar contas bancárias no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function upsertBankWebhookInSupabase(webhook: BankWebhookConfig): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("financeiro_lancamentos").upsert({
      id: BANK_WEBHOOK_CONFIG_ID,
      dados: { recordKind: "bank_webhook", webhook },
      atualizado_em: new Date().toISOString(),
    });
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao salvar configuração de webhook no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function upsertFinanceiroLancamentoInSupabase(
  item: FinanceiroLancamento
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client
      .from("financeiro_lancamentos")
      .upsert(mapFinanceiroLancamentoToRow(item));
    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela financeiro_lancamentos ausente; salvo localmente:", error);
        return;
      }
      throw new Error(`Erro ao sincronizar lançamento financeiro no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function deleteFinanceiroLancamentoInSupabase(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("financeiro_lancamentos").delete().eq("id", id);
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao excluir lançamento financeiro no Supabase: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export function mapRowToSupplierWarranty(row: Record<string, unknown>): SupplierWarranty {
  const dados = ((row.dados as Record<string, unknown>) || {}) as Partial<SupplierWarranty>;
  return {
    id: String(row.id || dados.id || ""),
    itemDescricao: String(dados.itemDescricao || ""),
    fornecedor: String(dados.fornecedor || ""),
    numeroNf: dados.numeroNf ? String(dados.numeroNf) : undefined,
    orgao: dados.orgao ? String(dados.orgao) : undefined,
    numeroPregao: dados.numeroPregao ? String(dados.numeroPregao) : undefined,
    origemTipo:
      dados.origemTipo === "estoque" ||
      dados.origemTipo === "nfe" ||
      dados.origemTipo === "empenho"
        ? dados.origemTipo
        : "compra",
    origemId: dados.origemId ? String(dados.origemId) : undefined,
    dataInicio: String(dados.dataInicio || new Date().toISOString().slice(0, 10)),
    prazoValor: Number(dados.prazoValor) || 12,
    prazoUnidade: dados.prazoUnidade === "Dias" ? "Dias" : "Meses",
    dataFim: String(dados.dataFim || new Date().toISOString().slice(0, 10)),
    observacao: dados.observacao ? String(dados.observacao) : undefined,
    criadoEm: row.atualizado_em ? String(row.atualizado_em) : dados.criadoEm,
  };
}

export async function fetchWarrantiesFromSupabase(
  providedClient?: SupabaseClient
): Promise<SupplierWarranty[] | null> {
  const client = providedClient || getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from("garantias_vendas")
      .select("*")
      .order("atualizado_em", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela garantias_vendas ausente; usando fallback local:", error);
      }
      return null;
    }

    return (data || []).map((r) => mapRowToSupplierWarranty(r as Record<string, unknown>));
  } catch {
    return null;
  }
}

export async function upsertWarrantyInSupabase(warranty: SupplierWarranty): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await client.from("garantias_vendas").upsert({
      id: warranty.id,
      dados: { ...warranty, criadoEm: warranty.criadoEm || nowIso },
      atualizado_em: nowIso,
    });
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao salvar garantia em garantias_vendas: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function deleteWarrantyInSupabase(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("garantias_vendas").delete().eq("id", id);
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao excluir garantia em garantias_vendas: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export function mapRowToComplianceDoc(row: Record<string, unknown>): ComplianceDoc {
  const extra = ((row.dados as Record<string, unknown>) || {}) as Partial<ComplianceDoc>;
  return {
    id: String(row.id || extra.id || ""),
    nome: String(row.nome ?? extra.nome ?? "Documento"),
    categoria: ((row.categoria ?? extra.categoria ?? "Certidões Negativas") as ComplianceDocCategory),
    emissao: String(row.emissao ?? extra.emissao ?? ""),
    validade: String(row.validade ?? extra.validade ?? ""),
    orgaoEmissor: String(row.orgao_emissor ?? extra.orgaoEmissor ?? ""),
    arquivoNome:
      row.arquivo_nome != null
        ? String(row.arquivo_nome)
        : extra.arquivoNome
          ? String(extra.arquivoNome)
          : undefined,
    arquivoPath:
      row.arquivo_path != null
        ? String(row.arquivo_path)
        : extra.arquivoPath
          ? String(extra.arquivoPath)
          : undefined,
    arquivoDataUrl: extra.arquivoDataUrl ? String(extra.arquivoDataUrl) : undefined,
    codigoAutenticacao: extra.codigoAutenticacao ? String(extra.codigoAutenticacao) : undefined,
    observacaoLeitura: extra.observacaoLeitura ? String(extra.observacaoLeitura) : undefined,
    obrigatorioFixo: Boolean(row.obrigatorio_fixo ?? extra.obrigatorioFixo),
  };
}

export async function fetchCertidoesFromSupabase(
  providedClient?: SupabaseClient
): Promise<ComplianceDoc[] | null> {
  const client = providedClient || getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from("certidoes")
      .select("*")
      .order("atualizado_em", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        console.warn("[Supabase] Tabela certidoes ausente; operando com fallback local.", error);
      }
      return null;
    }

    return (data || []).map((r) => mapRowToComplianceDoc(r as Record<string, unknown>));
  } catch {
    return null;
  }
}

export async function upsertCertidaoInSupabase(doc: ComplianceDoc): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const nowIso = new Date().toISOString();
    // Keep arquivoDataUrl out of JSONB payload if storage path exists to avoid bloating rows
    const compactDoc: ComplianceDoc = {
      ...doc,
      arquivoDataUrl:
        doc.arquivoPath || (doc.arquivoDataUrl && doc.arquivoDataUrl.length > 260000)
          ? undefined
          : doc.arquivoDataUrl,
    };
    const { error } = await client.from("certidoes").upsert({
      id: doc.id,
      dados: compactDoc,
      atualizado_em: nowIso,
    });
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao salvar certidão em certidoes: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
  }
}

export async function deleteCertidaoInSupabase(docId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { error } = await client.from("certidoes").delete().eq("id", docId);
    if (error) {
      if (isMissingTableError(error)) return;
      throw new Error(`Erro ao excluir certidão em certidoes: ${error.message}`);
    }
  } catch (err) {
    if (isMissingTableError(err)) return;
    throw err;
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
    const dsRes = await client
      .from("licitacoes_data_show")
      .upsert(payload.tenders.map((t) => mapTenderToDataShowRow(t)));
    if (dsRes.error) {
      if (isMissingTableError(dsRes.error)) {
        const legacyRes = await client
          .from("licitacoes")
          .upsert(payload.tenders.map((t) => mapTenderToRow(t, payload.userId)));
        if (legacyRes.error && !isMissingTableError(legacyRes.error)) {
          throw new Error(`licitacoes: ${legacyRes.error.message}`);
        }
      } else {
        throw new Error(`licitacoes_data_show: ${dsRes.error.message}`);
      }
    }
  }
  if (payload.inventory.length > 0) {
    const { error } = await client
      .from("estoque_itens")
      .upsert(payload.inventory.map((i) => mapInventoryItemToRow(i, payload.userId)));
    if (error && !isMissingTableError(error)) throw new Error(`estoque_itens: ${error.message}`);
  }
  if (payload.financialRecords.length > 0) {
    const { error } = await client
      .from("notas_fiscais")
      .upsert(payload.financialRecords.map((r) => mapFinancialRecordToRow(r, payload.userId)));
    if (error && !isMissingTableError(error)) throw new Error(`notas_fiscais: ${error.message}`);
  }
  if (payload.financeiroLancamentos && payload.financeiroLancamentos.length > 0) {
    const { error } = await client
      .from("financeiro_lancamentos")
      .upsert(payload.financeiroLancamentos.map((l) => mapFinanceiroLancamentoToRow(l)));
    if (error && !isMissingTableError(error)) {
      throw new Error(`financeiro_lancamentos: ${error.message}`);
    }
  }
  if (payload.auditLogs.length > 0) {
    const { error } = await client
      .from("auditoria_logs")
      .upsert(payload.auditLogs.slice(0, 50).map((l) => mapAuditLogToRow(l, payload.userId)));
    if (error && !isMissingTableError(error)) throw new Error(`auditoria_logs: ${error.message}`);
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
  onBankAccountsSync?: (accounts: BankAccountPJ[]) => void;
  onBankWebhookSync?: (webhook: BankWebhookConfig) => void;
  onCompanyProfileSync?: (company: CompanyProfile, globalParams?: GlobalParams) => void;
  onRadarKeywordsSync?: (keywords: RadarKeyword[]) => void;
  onWarrantyChange?: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: SupplierWarranty,
    deletedId?: string
  ) => void;
  onCertidaoChange?: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: ComplianceDoc,
    deletedId?: string
  ) => void;
  onOfferAnalysisChange?: (
    eventType: "INSERT" | "UPDATE" | "DELETE",
    row?: OfferAnalysisRecord,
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
      { event: "*", schema: "public", table: "licitacoes_data_show" },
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
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId.startsWith(OFFER_ANALYSIS_PREFIX)) {
            if (handlers.onOfferAnalysisChange) {
              handlers.onOfferAnalysisChange("DELETE", undefined, oldId);
            }
            return;
          }
          if (
            oldId &&
            !CONFIG_FINANCEIRO_IDS.has(oldId) &&
            handlers.onFinanceiroLancamentoChange
          ) {
            handlers.onFinanceiroLancamentoChange("DELETE", undefined, oldId);
          }
          return;
        }
        const rec = (payload.new || {}) as Record<string, unknown>;
        const recId = String(rec.id || "");
        const dados = (rec.dados as Record<string, unknown>) || {};
        if (recId.startsWith(OFFER_ANALYSIS_PREFIX) || dados.recordKind === "offer_analysis") {
          if (handlers.onOfferAnalysisChange && dados.analysis) {
            handlers.onOfferAnalysisChange(
              payload.eventType,
              dados.analysis as OfferAnalysisRecord
            );
          }
          return;
        }
        if (rec.id === BANK_ACCOUNTS_CONFIG_ID || dados.recordKind === "bank_accounts") {
          if (Array.isArray(dados.accounts) && handlers.onBankAccountsSync) {
            handlers.onBankAccountsSync(dados.accounts as BankAccountPJ[]);
          }
          return;
        }
        if (rec.id === BANK_WEBHOOK_CONFIG_ID || dados.recordKind === "bank_webhook") {
          if (dados.webhook && handlers.onBankWebhookSync) {
            handlers.onBankWebhookSync(dados.webhook as BankWebhookConfig);
          }
          return;
        }
        if (rec.id === COMPANY_PROFILE_CONFIG_ID || dados.recordKind === "company_profile") {
          if (dados.company && handlers.onCompanyProfileSync) {
            handlers.onCompanyProfileSync(
              dados.company as CompanyProfile,
              dados.globalParams as GlobalParams | undefined
            );
          }
          return;
        }
        if (rec.id === RADAR_KEYWORDS_CONFIG_ID || dados.recordKind === "radar_keywords") {
          if (Array.isArray(dados.keywords) && handlers.onRadarKeywordsSync) {
            handlers.onRadarKeywordsSync(dados.keywords as RadarKeyword[]);
          }
          return;
        }
        if (!handlers.onFinanceiroLancamentoChange) return;
        const row = mapRowToFinanceiroLancamento(rec);
        if (row.id) handlers.onFinanceiroLancamentoChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "garantias_vendas" },
      (payload) => {
        if (!handlers.onWarrantyChange) return;
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onWarrantyChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToSupplierWarranty((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onWarrantyChange(payload.eventType, row);
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "certidoes" },
      (payload) => {
        if (!handlers.onCertidaoChange) return;
        if (payload.eventType === "DELETE") {
          const oldId = String((payload.old as Record<string, unknown>)?.id || "");
          if (oldId) handlers.onCertidaoChange("DELETE", undefined, oldId);
          return;
        }
        const row = mapRowToComplianceDoc((payload.new || {}) as Record<string, unknown>);
        if (row.id) handlers.onCertidaoChange(payload.eventType, row);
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

export async function fetchStoragePreviewObjectUrl(
  storagePath: string
): Promise<{ url: string; mimeType: string }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Conecte-se ao Supabase para visualizar este documento da nuvem.");
  }
  if (!storagePath) {
    throw new Error("Caminho do arquivo não informado.");
  }

  const { data, error } = await client.storage
    .from(SUPABASE_STORAGE_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new Error(
      error?.message || `Arquivo não encontrado no bucket "${SUPABASE_STORAGE_BUCKET}".`
    );
  }

  const lower = storagePath.toLowerCase();
  const inferredType =
    data.type ||
    (lower.endsWith(".pdf")
      ? "application/pdf"
      : lower.endsWith(".png")
        ? "image/png"
        : lower.endsWith(".webp")
          ? "image/webp"
          : lower.endsWith(".jpg") || lower.endsWith(".jpeg")
            ? "image/jpeg"
            : "application/octet-stream");
  const typedBlob = data.type ? data : new Blob([data], { type: inferredType });
  return { url: URL.createObjectURL(typedBlob), mimeType: inferredType };
}

export const TENDER_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TENDER_ATTACHMENT_EXTS = [
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".xlsx",
  ".csv",
];

export async function uploadTenderAttachmentToSupabaseStorage(
  file: File,
  tenderId: string
): Promise<{ path: string; fileName: string; mimeType: string; sizeBytes: number }> {
  if (!file) {
    throw new Error("Nenhum arquivo selecionado.");
  }
  if (file.size > TENDER_ATTACHMENT_MAX_BYTES) {
    throw new Error("O arquivo excede o limite de 10 MB permitido para anexos de licitação.");
  }
  const lower = file.name.toLowerCase();
  const hasAllowedExt = ALLOWED_TENDER_ATTACHMENT_EXTS.some((ext) => lower.endsWith(ext));
  const mime = (file.type || "").toLowerCase();
  const hasAllowedMime =
    mime === "application/pdf" ||
    mime.startsWith("image/") ||
    mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "text/csv";
  if (!hasAllowedExt && !hasAllowedMime) {
    throw new Error("Formato inválido. Envie apenas PDF, imagem (PNG/JPG/WEBP) ou planilha XLSX/CSV.");
  }
  const cleanTenderId = sanitizeStorageSegment(tenderId || "sem-id");
  const uploaded = await uploadDocumentToSupabaseStorage(
    file,
    `licitacoes/${cleanTenderId}`,
    file.name
  );
  return {
    path: uploaded.path,
    fileName: uploaded.fileName,
    mimeType: file.type || "application/octet-stream",
    sizeBytes: file.size,
  };
}

