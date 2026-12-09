import { getSupabaseClient } from "./supabaseClient";
import { normalizeRadarText } from "./radarCompatibility";
import type {
  AiLearnedPreferences,
  RadarOpportunity,
  RadarTriageDecisionType,
  RadarTriageFeedbackEntry,
  RadarTriageRejectReason,
} from "../types";

const DEFAULT_EMPRESA_ID = "00000000-0000-0000-0000-000000000001";

const PT_STOPWORDS = new Set([
  "para",
  "como",
  "mais",
  "sobre",
  "entre",
  "pela",
  "pelo",
  "pelos",
  "pelas",
  "com",
  "sem",
  "dos",
  "das",
  "nos",
  "nas",
  "uma",
  "uns",
  "umas",
  "que",
  "nao",
  "pregao",
  "eletronico",
  "registro",
  "precos",
  "ata",
  "aquisicao",
  "contratacao",
  "fornecimento",
  "licitacao",
  "processo",
  "edital",
  "publica",
  "publico",
  "municipal",
  "estadual",
  "federal",
  "prefeitura",
  "municipio",
  "secretaria",
  "fundo",
  "gerais",
  "itens",
  "item",
  "lote",
  "valor",
  "futuro",
  "eventual",
  "sistema",
]);

function storageKey(empresaId: string): string {
  return `nexlic_radar_triage_feedback_${empresaId || DEFAULT_EMPRESA_ID}`;
}

export function extractLearningTokens(text?: string): string[] {
  const norm = normalizeRadarText(text || "");
  if (!norm) return [];
  const rawTokens = norm
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !/^\d+$/.test(t) && !PT_STOPWORDS.has(t));
  return Array.from(new Set(rawTokens)).slice(0, 18);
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

export function buildAiLearnedPreferences(
  entries: RadarTriageFeedbackEntry[]
): AiLearnedPreferences {
  const positiveTokenWeights: Record<string, number> = {};
  const negativeTokenWeights: Record<string, number> = {};
  const rejectReasonCounts: Record<string, number> = {};
  const preferredUfs: Record<string, number> = {};
  const avoidedUfs: Record<string, number> = {};

  let approvedCount = 0;
  let rejectedCount = 0;

  for (const entry of entries) {
    const tokens =
      entry.tokens && entry.tokens.length > 0
        ? entry.tokens
        : extractLearningTokens(`${entry.objeto} ${entry.orgao}`);
    const uf = (entry.uf || "").trim().toUpperCase();

    if (entry.decision === "approve") {
      approvedCount += 1;
      for (const tok of tokens) {
        positiveTokenWeights[tok] = (positiveTokenWeights[tok] || 0) + 1;
      }
      if (uf && uf.length === 2) {
        preferredUfs[uf] = (preferredUfs[uf] || 0) + 1;
      }
    } else {
      rejectedCount += 1;
      if (entry.reason) {
        rejectReasonCounts[entry.reason] = (rejectReasonCounts[entry.reason] || 0) + 1;
      }
      // Se o motivo for especificamente "Região distante", penaliza mais a UF e menos os termos do objeto
      const tokenWeight = entry.reason === "Região distante" ? 0.35 : 1;
      for (const tok of tokens) {
        negativeTokenWeights[tok] = Number(
          ((negativeTokenWeights[tok] || 0) + tokenWeight).toFixed(2)
        );
      }
      if (uf && uf.length === 2) {
        const ufWeight = entry.reason === "Região distante" ? 2 : 0.5;
        avoidedUfs[uf] = (avoidedUfs[uf] || 0) + ufWeight;
      }
    }
  }

  return {
    totalDecisions: entries.length,
    approvedCount,
    rejectedCount,
    positiveTokenWeights,
    negativeTokenWeights,
    rejectReasonCounts,
    preferredUfs,
    avoidedUfs,
    updatedAt: new Date().toISOString(),
  };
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

export function computeLearnedScoreAdjustment(params: {
  text: string;
  uf?: string;
  learned?: AiLearnedPreferences | null;
}): {
  delta: number;
  matchedPositive: string[];
  matchedNegative: string[];
  reasonSummary: string | null;
} {
  const { text, uf, learned } = params;
  if (!learned || learned.totalDecisions === 0) {
    return { delta: 0, matchedPositive: [], matchedNegative: [], reasonSummary: null };
  }

  const tokens = extractLearningTokens(text);
  let posStrength = 0;
  let negStrength = 0;
  const matchedPositive: string[] = [];
  const matchedNegative: string[] = [];

  for (const tok of tokens) {
    const posW = learned.positiveTokenWeights[tok] || 0;
    const negW = learned.negativeTokenWeights[tok] || 0;
    const net = posW - negW;
    if (net >= 0.6) {
      posStrength += Math.min(3, net);
      matchedPositive.push(tok);
    } else if (net <= -0.6) {
      negStrength += Math.min(3.5, Math.abs(net));
      matchedNegative.push(tok);
    }
  }

  const ufClean = (uf || "").trim().toUpperCase();
  if (ufClean) {
    const posUf = learned.preferredUfs[ufClean] || 0;
    const negUf = learned.avoidedUfs[ufClean] || 0;
    if (negUf - posUf >= 1.5) {
      negStrength += 2.5;
    } else if (posUf - negUf >= 2) {
      posStrength += 1.5;
    }
  }

  // Se houver histórico de rejeição para "Serviço/Locação" e o texto parecer serviço puro
  const hayNorm = normalizeRadarText(text);
  const serviceRejectCount = learned.rejectReasonCounts["Serviço/Locação"] || 0;
  if (
    serviceRejectCount > 0 &&
    /(locacao|manutencao|vigilancia|limpeza|terceirizacao|consultoria)/.test(hayNorm) &&
    !/(aquisicao|compra|fornecimento)/.test(hayNorm)
  ) {
    negStrength += Math.min(4, serviceRejectCount * 1.8);
  }

  const rawDelta = Math.round(posStrength * 2.4 - negStrength * 3.2);
  const delta = Math.max(-18, Math.min(12, rawDelta));

  let reasonSummary: string | null = null;
  if (delta >= 3) {
    reasonSummary = `IA aprendeu c/ suas decisões (+${delta} pts): perfil semelhante a aprovações (${matchedPositive.slice(0, 3).join(", ") || ufClean})`;
  } else if (delta <= -3) {
    reasonSummary = `IA aprendeu c/ suas decisões (${delta} pts): similar a descartes anteriores (${matchedNegative.slice(0, 3).join(", ") || ufClean})`;
  }

  return {
    delta,
    matchedPositive: matchedPositive.slice(0, 5),
    matchedNegative: matchedNegative.slice(0, 5),
    reasonSummary,
  };
}
