import { getSupabaseClient } from "../lib/supabaseClient";
import {
  DEFAULT_EMPRESA_ID,
  getActiveEmpresaId,
  isMissingTableError,
} from "./supabaseSync";
import type { DisputePostMortemRecord } from "../types";

const LOCAL_KEY_PREFIX = "nexlic_disputas_pos_mortem_v1_";

function getLocalKey(empresaId?: string): string {
  return `${LOCAL_KEY_PREFIX}${empresaId || getActiveEmpresaId() || DEFAULT_EMPRESA_ID}`;
}

export function loadDisputePostMortemsLocal(empresaId?: string): DisputePostMortemRecord[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(getLocalKey(empresaId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DisputePostMortemRecord[]) : [];
  } catch {
    return [];
  }
}

export function persistDisputePostMortemsLocal(
  items: DisputePostMortemRecord[],
  empresaId?: string
): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(getLocalKey(empresaId), JSON.stringify(items));
  } catch {
    // Non-fatal
  }
}

function mapRowToPostMortem(row: Record<string, unknown>): DisputePostMortemRecord {
  const dados =
    row.dados && typeof row.dados === "object"
      ? (row.dados as Partial<DisputePostMortemRecord>)
      : {};
  return {
    id: String(row.id || dados.id || ""),
    empresaId: row.empresa_id ? String(row.empresa_id) : dados.empresaId,
    licitacaoId: String(row.licitacao_id ?? dados.licitacaoId ?? ""),
    numeroPregao: String(row.numero_pregao ?? dados.numeroPregao ?? ""),
    orgao: String(row.orgao ?? dados.orgao ?? ""),
    categoria: String(row.categoria ?? dados.categoria ?? "Geral"),
    resultado: String(row.resultado ?? dados.resultado ?? ""),
    motivoPerda: String(row.motivo_perda ?? dados.motivoPerda ?? ""),
    vencedorNome: String(row.vencedor_nome ?? dados.vencedorNome ?? ""),
    vencedorCnpj: String(row.vencedor_cnpj ?? dados.vencedorCnpj ?? ""),
    precoVencedor: Number(row.preco_vencedor ?? dados.precoVencedor ?? 0) || 0,
    meuMenorLance: Number(row.meu_menor_lance ?? dados.meuMenorLance ?? 0) || 0,
    diferencaPercentual: Number(row.diferenca_percentual ?? dados.diferencaPercentual ?? 0) || 0,
    margemFinalPerc: Number(row.margem_final_perc ?? dados.margemFinalPerc ?? 0) || 0,
    licoesAprendidas: String(row.licoes_aprendidas ?? dados.licoesAprendidas ?? ""),
    registradoEm: String(row.registrado_em ?? dados.registradoEm ?? new Date().toISOString()),
  };
}

export async function fetchDisputePostMortemsFromSupabase(
  empresaId?: string
): Promise<DisputePostMortemRecord[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const targetEmpresaId = empresaId || getActiveEmpresaId();

  try {
    const { data, error } = await client
      .from("disputas_pos_mortem")
      .select("*")
      .eq("empresa_id", targetEmpresaId)
      .order("registrado_em", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) return null;
      return null;
    }
    return (data || []).map((r) => mapRowToPostMortem(r as Record<string, unknown>));
  } catch {
    return null;
  }
}

export async function upsertDisputePostMortemInSupabase(
  item: DisputePostMortemRecord,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || item.empresaId || getActiveEmpresaId();
  const nowIso = item.registradoEm || new Date().toISOString();

  try {
    const { error } = await client.from("disputas_pos_mortem").upsert(
      {
        id: item.id,
        empresa_id: targetEmpresaId,
        licitacao_id: item.licitacaoId,
        numero_pregao: item.numeroPregao || "",
        orgao: item.orgao || "",
        categoria: item.categoria || "Geral",
        resultado: item.resultado || "",
        motivo_perda: item.motivoPerda || "",
        vencedor_nome: item.vencedorNome || "",
        vencedor_cnpj: item.vencedorCnpj || "",
        preco_vencedor: Number(item.precoVencedor) || 0,
        meu_menor_lance: Number(item.meuMenorLance) || 0,
        diferenca_percentual: Number(item.diferencaPercentual) || 0,
        margem_final_perc: Number(item.margemFinalPerc) || 0,
        licoes_aprendidas: item.licoesAprendidas || "",
        dados: { ...item, empresaId: targetEmpresaId, registradoEm: nowIso },
        registrado_em: nowIso,
      },
      { onConflict: "empresa_id,licitacao_id" }
    );
    if (error && !isMissingTableError(error)) {
      console.warn("[Supabase] disputas_pos_mortem:", error.message);
    }
  } catch {
    // Non-fatal fallback
  }
}

export async function deleteDisputePostMortemInSupabase(
  id: string,
  empresaId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const targetEmpresaId = empresaId || getActiveEmpresaId();
  try {
    await client
      .from("disputas_pos_mortem")
      .delete()
      .eq("id", id)
      .eq("empresa_id", targetEmpresaId);
  } catch {
    // Non-fatal
  }
}
