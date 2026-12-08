import { getSupabaseClient } from "../lib/supabaseClient";
import {
  DEFAULT_EMPRESA_ID,
  getActiveEmpresaId,
  isMissingTableError,
} from "./supabaseSync";
import type { FinancialGuarantee } from "../types";

const LOCAL_KEY_PREFIX = "nexlic_garantias_financeiras_v1_";

function getLocalKey(empresaId?: string): string {
  return `${LOCAL_KEY_PREFIX}${empresaId || getActiveEmpresaId() || DEFAULT_EMPRESA_ID}`;
}

export function loadFinancialGuaranteesLocal(empresaId?: string): FinancialGuarantee[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(getLocalKey(empresaId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FinancialGuarantee[]) : [];
  } catch {
    return [];
  }
}

export function persistFinancialGuaranteesLocal(
  items: FinancialGuarantee[],
  empresaId?: string
): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(getLocalKey(empresaId), JSON.stringify(items));
  } catch {
    // Non-fatal quota error
  }
}

function mapRowToFinancialGuarantee(row: Record<string, unknown>): FinancialGuarantee {
  const dados =
    row.dados && typeof row.dados === "object"
      ? (row.dados as Partial<FinancialGuarantee>)
      : {};
  return {
    id: String(row.id || dados.id || ""),
    empresaId: row.empresa_id ? String(row.empresa_id) : dados.empresaId,
    tipo: (row.tipo as FinancialGuarantee["tipo"]) || dados.tipo || "seguro-garantia",
    licitacaoId: row.licitacao_id ? String(row.licitacao_id) : dados.licitacaoId,
    contratoId: row.contrato_id ? String(row.contrato_id) : dados.contratoId,
    ataId: row.ata_id ? String(row.ata_id) : dados.ataId,
    numeroPregao: String(row.numero_pregao ?? dados.numeroPregao ?? ""),
    orgao: String(row.orgao ?? dados.orgao ?? ""),
    valor: Number(row.valor ?? dados.valor ?? 0) || 0,
    custo: Number(row.custo ?? dados.custo ?? 0) || 0,
    emissor: String(row.emissor ?? dados.emissor ?? ""),
    apolice: String(row.apolice ?? dados.apolice ?? ""),
    dataInicio: String(row.data_inicio ?? dados.dataInicio ?? ""),
    dataVencimento: String(row.data_vencimento ?? dados.dataVencimento ?? ""),
    status: (row.status as FinancialGuarantee["status"]) || dados.status || "ativa",
    documentoNome: row.documento_nome ? String(row.documento_nome) : dados.documentoNome,
    documentoPath: row.documento_path ? String(row.documento_path) : dados.documentoPath,
    observacoes: String(row.observacoes ?? dados.observacoes ?? ""),
    criadoEm: String(row.criado_em ?? dados.criadoEm ?? new Date().toISOString()),
    atualizadoEm: String(row.atualizado_em ?? dados.atualizadoEm ?? new Date().toISOString()),
  };
}

export async function fetchFinancialGuaranteesFromSupabase(
  empresaId?: string
): Promise<FinancialGuarantee[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const targetEmpresaId = empresaId || getActiveEmpresaId();

  try {
    const { data, error } = await client
      .from("garantias_financeiras")
      .select("*")
      .eq("empresa_id", targetEmpresaId)
      .order("data_vencimento", { ascending: true });

    if (error) {
      if (isMissingTableError(error)) return null;
      return null;
    }
    return (data || []).map((r) => mapRowToFinancialGuarantee(r as Record<string, unknown>));
  } catch {
    return null;
  }
}

export async function upsertFinancialGuaranteeInSupabase(
  item: FinancialGuarantee,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || item.empresaId || getActiveEmpresaId();
  const nowIso = new Date().toISOString();

  try {
    const { error } = await client.from("garantias_financeiras").upsert({
      id: item.id,
      empresa_id: targetEmpresaId,
      tipo: item.tipo,
      licitacao_id: item.licitacaoId || null,
      contrato_id: item.contratoId || null,
      ata_id: item.ataId || null,
      numero_pregao: item.numeroPregao || "",
      orgao: item.orgao || "",
      valor: Number(item.valor) || 0,
      custo: Number(item.custo) || 0,
      emissor: item.emissor || "",
      apolice: item.apolice || "",
      data_inicio: item.dataInicio || null,
      data_vencimento: item.dataVencimento || null,
      status: item.status,
      documento_nome: item.documentoNome || null,
      documento_path: item.documentoPath || null,
      observacoes: item.observacoes || "",
      dados: { ...item, empresaId: targetEmpresaId, atualizadoEm: nowIso },
      criado_em: item.criadoEm || nowIso,
      atualizado_em: nowIso,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[Supabase] garantias_financeiras:", error.message);
    }
  } catch {
    // Non-fatal fallback
  }
}

export async function deleteFinancialGuaranteeInSupabase(
  id: string,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || getActiveEmpresaId();
  try {
    await client
      .from("garantias_financeiras")
      .delete()
      .eq("id", id)
      .eq("empresa_id", targetEmpresaId);
  } catch {
    // Non-fatal
  }
}
