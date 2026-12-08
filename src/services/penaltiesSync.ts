import { getSupabaseClient } from "../lib/supabaseClient";
import {
  DEFAULT_EMPRESA_ID,
  getActiveEmpresaId,
  isMissingTableError,
} from "./supabaseSync";
import type { PenaltyRecord } from "../types";

const LOCAL_KEY_PREFIX = "nexlic_penalidades_v1_";

function getLocalKey(empresaId?: string): string {
  return `${LOCAL_KEY_PREFIX}${empresaId || getActiveEmpresaId() || DEFAULT_EMPRESA_ID}`;
}

export function loadPenaltiesLocal(empresaId?: string): PenaltyRecord[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(getLocalKey(empresaId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PenaltyRecord[]) : [];
  } catch {
    return [];
  }
}

export function persistPenaltiesLocal(items: PenaltyRecord[], empresaId?: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(getLocalKey(empresaId), JSON.stringify(items));
  } catch {
    // Non-fatal quota error
  }
}

function mapRowToPenalty(row: Record<string, unknown>): PenaltyRecord {
  const dados =
    row.dados && typeof row.dados === "object"
      ? (row.dados as Partial<PenaltyRecord>)
      : {};
  return {
    id: String(row.id || dados.id || ""),
    empresaId: row.empresa_id ? String(row.empresa_id) : dados.empresaId,
    tipo: (row.tipo as PenaltyRecord["tipo"]) || dados.tipo || "advertência",
    orgao: String(row.orgao ?? dados.orgao ?? ""),
    cnpjOrgao: String(row.cnpj_orgao ?? dados.cnpjOrgao ?? ""),
    contratoRef: String(row.contrato_ref ?? dados.contratoRef ?? ""),
    licitacaoId: row.licitacao_id ? String(row.licitacao_id) : dados.licitacaoId,
    dataNotificacao: String(row.data_notificacao ?? dados.dataNotificacao ?? ""),
    prazoDefesaDiasUteis:
      Number(row.prazo_defesa_dias_uteis ?? dados.prazoDefesaDiasUteis ?? 5) || 5,
    dataLimiteDefesa: String(row.data_limite_defesa ?? dados.dataLimiteDefesa ?? ""),
    status: (row.status as PenaltyRecord["status"]) || dados.status || "em prazo",
    valorMulta: Number(row.valor_multa ?? dados.valorMulta ?? 0) || 0,
    resumo: String(row.resumo ?? dados.resumo ?? ""),
    resultado: dados.resultado ? String(dados.resultado) : undefined,
    tarefaId: row.tarefa_id ? String(row.tarefa_id) : dados.tarefaId,
    procedimentoJuridicoId: row.procedimento_juridico_id
      ? String(row.procedimento_juridico_id)
      : dados.procedimentoJuridicoId,
    criadoPor: dados.criadoPor ? String(dados.criadoPor) : undefined,
    criadoEm: String(row.criado_em ?? dados.criadoEm ?? new Date().toISOString()),
    atualizadoEm: String(row.atualizado_em ?? dados.atualizadoEm ?? new Date().toISOString()),
  };
}

export async function fetchPenaltiesFromSupabase(
  empresaId?: string
): Promise<PenaltyRecord[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const targetEmpresaId = empresaId || getActiveEmpresaId();

  try {
    const { data, error } = await client
      .from("penalidades")
      .select("*")
      .eq("empresa_id", targetEmpresaId)
      .order("data_limite_defesa", { ascending: true });

    if (error) {
      if (isMissingTableError(error)) return null;
      return null;
    }
    return (data || []).map((r) => mapRowToPenalty(r as Record<string, unknown>));
  } catch {
    return null;
  }
}

export async function upsertPenaltyInSupabase(
  item: PenaltyRecord,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || item.empresaId || getActiveEmpresaId();
  const nowIso = new Date().toISOString();

  try {
    const { error } = await client.from("penalidades").upsert({
      id: item.id,
      empresa_id: targetEmpresaId,
      tipo: item.tipo,
      orgao: item.orgao || "",
      cnpj_orgao: item.cnpjOrgao || "",
      contrato_ref: item.contratoRef || "",
      licitacao_id: item.licitacaoId || null,
      data_notificacao: item.dataNotificacao,
      prazo_defesa_dias_uteis: Math.max(0, Math.trunc(Number(item.prazoDefesaDiasUteis) || 0)),
      data_limite_defesa: item.dataLimiteDefesa,
      status: item.status,
      valor_multa: Number(item.valorMulta) || 0,
      resumo: item.resumo || "",
      tarefa_id: item.tarefaId || null,
      procedimento_juridico_id: item.procedimentoJuridicoId || null,
      dados: { ...item, empresaId: targetEmpresaId, atualizadoEm: nowIso },
      criado_em: item.criadoEm || nowIso,
      atualizado_em: nowIso,
    });
    if (error && !isMissingTableError(error)) {
      console.warn("[Supabase] penalidades:", error.message);
    }
  } catch {
    // Non-fatal fallback
  }
}

export async function deletePenaltyInSupabase(
  id: string,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || getActiveEmpresaId();
  try {
    await client.from("penalidades").delete().eq("id", id).eq("empresa_id", targetEmpresaId);
  } catch {
    // Non-fatal
  }
}
