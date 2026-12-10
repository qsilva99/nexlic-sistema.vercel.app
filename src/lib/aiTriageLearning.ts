import { getSupabaseClient } from "./supabaseClient";
import {
  buildAiLearnedPreferences,
  computeLearnedScoreAdjustment,
  extractLearningTokens,
} from "./aiTriageLearningCore";
import type {
  AiLearnedPreferences,
  RadarOpportunity,
  RadarTriageDecisionType,
  RadarTriageFeedbackEntry,
  RadarTriageRejectReason,
} from "../types";

export {
  buildAiLearnedPreferences,
  computeLearnedScoreAdjustment,
  extractLearningTokens,
};

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";

function storageKey(empresaId: string): string {
  return `nexlic_radar_triage_feedback_${empresaId || DEFAULT_EMPRESA_ID}`;
}

export function readRadarTriageFeedback(
  empresaId: string = DEFAULT_EMPRESA_ID
): RadarTriageFeedbackEntry[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(storageKey(empresaId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RadarTriageFeedbackEntry[]) : [];
  } catch {
    return [];
  }
}

export function writeRadarTriageFeedback(
  empresaId: string = DEFAULT_EMPRESA_ID,
  entries: RadarTriageFeedbackEntry[]
): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(storageKey(empresaId), JSON.stringify(entries.slice(0, 250)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function syncRadarTriageFeedbackFromSupabase(
  empresaId: string = DEFAULT_EMPRESA_ID
): Promise<RadarTriageFeedbackEntry[]> {
  const local = readRadarTriageFeedback(empresaId);
  const client = getSupabaseClient();
  if (!client) return local;
  try {
    const { data, error } = await client
      .from("radar_triage_feedback")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("criado_em", { ascending: false })
      .limit(200);
    if (error || !Array.isArray(data)) return local;
    const remote: RadarTriageFeedbackEntry[] = data.map((r) => ({
      id: String(r.id),
      opportunityKey: String(r.opportunity_key || ""),
      decision: (r.decisao === "reject" ? "reject" : "approve") as RadarTriageDecisionType,
      reason: r.motivo_rejeicao ? String(r.motivo_rejeicao) : undefined,
      objeto: String(r.objeto || ""),
      orgao: String(r.orgao || ""),
      uf: String(r.uf || ""),
      valorEstimado: Number(r.valor_estimado) || 0,
      tokens: Array.isArray(r.tokens) ? (r.tokens as string[]) : [],
      createdBy: String(r.autor_nome || "Equipe"),
      createdAt: String(r.criado_em || new Date().toISOString()),
    }));
    const mergedMap = new Map<string, RadarTriageFeedbackEntry>();
    for (const item of [...remote, ...local]) {
      if (item.opportunityKey && !mergedMap.has(item.opportunityKey)) {
        mergedMap.set(item.opportunityKey, item);
      }
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    writeRadarTriageFeedback(empresaId, merged);
    return merged;
  } catch {
    return local;
  }
}

export async function recordRadarTriageFeedback(params: {
  empresaId?: string;
  opportunity: RadarOpportunity;
  opportunityKey: string;
  decision: RadarTriageDecisionType;
  reason?: RadarTriageRejectReason | string;
  createdBy?: string;
}): Promise<{ entries: RadarTriageFeedbackEntry[]; learned: AiLearnedPreferences }> {
  const empresaId = params.empresaId || DEFAULT_EMPRESA_ID;
  const existing = readRadarTriageFeedback(empresaId);
  const tokens = extractLearningTokens(
    `${params.opportunity.objeto} ${params.opportunity.informacaoComplementar || ""} ${params.opportunity.categoria || ""}`
  );
  const entry: RadarTriageFeedbackEntry = {
    id:
      existing.find((e) => e.opportunityKey === params.opportunityKey)?.id ||
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `triage-${Date.now()}`),
    opportunityKey: params.opportunityKey,
    decision: params.decision,
    reason: params.decision === "reject" ? params.reason || "Fora do ramo" : undefined,
    objeto: params.opportunity.objeto || "",
    orgao: params.opportunity.orgao || "",
    uf: (params.opportunity.uf || "").toUpperCase(),
    valorEstimado: Number(params.opportunity.valorEstimado) || 0,
    tokens,
    createdBy: params.createdBy || "Equipe",
    createdAt: new Date().toISOString(),
  };

  const nextEntries = [
    entry,
    ...existing.filter((e) => e.opportunityKey !== params.opportunityKey),
  ];
  writeRadarTriageFeedback(empresaId, nextEntries);

  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from("radar_triage_feedback").upsert({
        id: entry.id,
        empresa_id: empresaId,
        opportunity_key: entry.opportunityKey,
        decisao: entry.decision,
        motivo_rejeicao: entry.reason || "",
        objeto: entry.objeto.slice(0, 600),
        orgao: entry.orgao.slice(0, 300),
        uf: entry.uf,
        valor_estimado: entry.valorEstimado,
        tokens: entry.tokens,
        autor_nome: entry.createdBy,
        criado_em: entry.createdAt,
        atualizado_em: entry.createdAt,
      });
    } catch {
      // Silencioso: persistência principal local garantida
    }
  }

  return {
    entries: nextEntries,
    learned: buildAiLearnedPreferences(nextEntries),
  };
}

export async function removeRadarTriageFeedbackEntry(
  empresaId: string = DEFAULT_EMPRESA_ID,
  opportunityKey: string
): Promise<{ entries: RadarTriageFeedbackEntry[]; learned: AiLearnedPreferences }> {
  const existing = readRadarTriageFeedback(empresaId);
  const target = existing.find((e) => e.opportunityKey === opportunityKey);
  const next = existing.filter((e) => e.opportunityKey !== opportunityKey);
  writeRadarTriageFeedback(empresaId, next);

  const client = getSupabaseClient();
  if (client && target) {
    try {
      await client
        .from("radar_triage_feedback")
        .delete()
        .eq("empresa_id", empresaId)
        .eq("id", target.id);
    } catch {
      // Silencioso
    }
  }

  return {
    entries: next,
    learned: buildAiLearnedPreferences(next),
  };
}

export async function resetRadarTriageLearning(
  empresaId: string = DEFAULT_EMPRESA_ID
): Promise<{ entries: RadarTriageFeedbackEntry[]; learned: AiLearnedPreferences }> {
  writeRadarTriageFeedback(empresaId, []);
  const client = getSupabaseClient();
  if (client) {
    try {
      await client.from("radar_triage_feedback").delete().eq("empresa_id", empresaId);
    } catch {
      // Silencioso
    }
  }
  return {
    entries: [],
    learned: buildAiLearnedPreferences([]),
  };
}

