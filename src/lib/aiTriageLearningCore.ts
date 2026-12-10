import type {
  AiLearnedPreferences,
  RadarTriageFeedbackEntry,
} from "../types";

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

function normalizeLearningText(text?: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function extractLearningTokens(text?: string): string[] {
  const norm = normalizeLearningText(text || "");
  if (!norm) return [];
  const rawTokens = norm
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !/^\d+$/.test(t) && !PT_STOPWORDS.has(t));
  return Array.from(new Set(rawTokens)).slice(0, 18);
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

  const hayNorm = normalizeLearningText(text);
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
