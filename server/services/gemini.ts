import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";

export const AI_TIMEOUT_MS = 90 * 1000;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";

export class AiModelError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function getCleanGeminiApiKey(): string {
  const raw = String(process.env.GEMINI_API_KEY || "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (!raw || /^MY_GEMINI_API_KEY$/i.test(raw)) return "";
  return raw;
}

export function getAiClient(): GoogleGenAI | null {
  const apiKey = getCleanGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function getConfiguredGeminiModels(): { primary: string; fallback: string } {
  const primary =
    String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL)
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "") || DEFAULT_GEMINI_MODEL;
  const fallback =
    String(process.env.GEMINI_MODEL_FALLBACK || DEFAULT_GEMINI_FALLBACK_MODEL)
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "") || DEFAULT_GEMINI_FALLBACK_MODEL;
  return { primary, fallback };
}

export function validatePdfBase64Payload(rawPdfBase64: unknown, label = "arquivo PDF"): string {
  if (typeof rawPdfBase64 !== "string" || !rawPdfBase64.trim()) {
    throw new AiModelError(400, `O ${label} está vazio. Envie um PDF válido.`);
  }
  const rawTrimmed = rawPdfBase64.trim();
  if (rawTrimmed.startsWith("data:") && !/^data:application\/(?:pdf|octet-stream);base64,/i.test(rawTrimmed)) {
    throw new AiModelError(
      400,
      `Formato inválido para ${label}. Envie um arquivo .PDF válido ou use a aba de texto.`
    );
  }
  const cleanBase64 = rawTrimmed.includes(",") ? rawTrimmed.split(",")[1] : rawTrimmed;
  const trimmed = cleanBase64.replace(/\s+/g, "");
  if (!trimmed) {
    throw new AiModelError(400, `O ${label} está vazio. Envie um PDF válido.`);
  }
  const buffer = Buffer.from(trimmed, "base64");
  const decodedBytes = buffer.length;
  if (decodedBytes <= 0) {
    throw new AiModelError(400, `O ${label} está vazio ou corrompido.`);
  }
  if (decodedBytes > MAX_PDF_BYTES) {
    throw new AiModelError(
      413,
      `O ${label} (${(decodedBytes / (1024 * 1024)).toFixed(1)} MB) excede o limite de 10 MB. Envie um PDF menor ou cole apenas o texto principal.`
    );
  }
  const headerPrefix = buffer.subarray(0, 8).toString("latin1");
  if (!headerPrefix.includes("%PDF-")) {
    throw new AiModelError(
      400,
      `O ${label} não possui assinatura PDF válida (%PDF-) ou está corrompido. Reexporte o edital como PDF ou cole o texto na aba ao lado.`
    );
  }
  return trimmed;
}

export function parseModelJson(rawText: string): Record<string, unknown> {
  const original = String(rawText || "");
  let cleaned = original.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON raiz não é objeto");
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    console.error("[NEXLIC AI parseModelJson] Falha ao converter saída do modelo:", {
      preview: original.slice(0, 400),
      error: err instanceof Error ? err.message : String(err),
    });
    throw new AiModelError(
      502,
      "A IA devolveu uma resposta em formato inválido. Tente novamente ou reduza o volume do texto/PDF enviado."
    );
  }
}

function extractErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const rec = err as { status?: unknown; code?: unknown };
  if (typeof rec.status === "number") return rec.status;
  if (typeof rec.code === "number") return rec.code;
  return undefined;
}

function isModelNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  const status = extractErrorStatus(err);
  return (
    status === 404 ||
    /\b404\b/.test(msg) ||
    /NOT_FOUND/i.test(msg) ||
    /model.*not found/i.test(msg)
  );
}

function isRateLimitError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  const status = extractErrorStatus(err);
  return (
    status === 429 ||
    /\b429\b/.test(msg) ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("too many requests")
  );
}

function isInvalidArgumentError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  const status = extractErrorStatus(err);
  return (
    status === 400 ||
    msg.includes("invalid_argument") ||
    msg.includes("unable to process input") ||
    msg.includes("request payload size exceeds") ||
    msg.includes("token count exceeds") ||
    msg.includes("password")
  );
}

function isTransientUpstreamAiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  const status = extractErrorStatus(err);
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    /\b50[023]\b/.test(msg) ||
    msg.includes("unavailable") ||
    msg.includes("overloaded") ||
    msg.includes("internal error") ||
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout")
  );
}

function getInvalidApiKeyStatus(err: unknown): 401 | 403 | null {
  const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
  const status = extractErrorStatus(err);
  if (status === 401 || /\b401\b/.test(msg) || msg.includes("unauthenticated")) {
    return 401;
  }
  if (
    status === 403 ||
    /\b403\b/.test(msg) ||
    msg.includes("permission_denied") ||
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("invalid api key")
  ) {
    return status === 403 || msg.includes("permission_denied") ? 403 : 401;
  }
  return null;
}

function mapFinalGeminiError(err: unknown, modelName: string): AiModelError {
  if (err instanceof AiModelError) return err;
  const authStatus = getInvalidApiKeyStatus(err);
  if (authStatus) {
    return new AiModelError(
      authStatus,
      `Chave GEMINI_API_KEY inválida ou sem permissão (HTTP ${authStatus}). Verifique a chave configurada em Settings > Secrets no servidor e reinicie a aplicação.`
    );
  }
  if (isRateLimitError(err)) {
    return new AiModelError(
      429,
      "Cota temporária da IA Gemini esgotada (HTTP 429). Aguarde instantes ou utilize uma chave com faturamento ativo em Settings > Secrets."
    );
  }
  if (isInvalidArgumentError(err)) {
    return new AiModelError(
      400,
      "O documento ou texto enviado não pôde ser interpretado (PDF protegido por senha, escaneado sem texto ou muito extenso). Tente dividir o PDF ou colar os trechos principais."
    );
  }
  const rawMsg = err instanceof Error ? err.message : String(err);
  return new AiModelError(
    502,
    `Não foi possível concluir a análise no modelo "${modelName}": ${rawMsg}`
  );
}

const modelQuotaCooldownUntil = new Map<string, number>();

export function resetGeminiRuntimeCachesForTest(): void {
  modelQuotaCooldownUntil.clear();
  geminiHealthCache = null;
  inFlightGeminiProbes.clear();
}

function parseRetryDelayMs(err: unknown): number {
  const rawMsg = err instanceof Error ? err.message : String(err || "");
  const isDailyQuota = /PerDay|FreeTier|requests per day/i.test(rawMsg);
  const retryDelaySecMatch = rawMsg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (retryDelaySecMatch) {
    const sec = Number(retryDelaySecMatch[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(Math.max(sec * 1000, 60_000), 6 * 60 * 60 * 1000);
    }
  }
  return isDailyQuota ? 60 * 60 * 1000 : 60 * 1000;
}

export async function generateModelWithTimeoutAndFallback(
  ai: GoogleGenAI,
  params: {
    contents: unknown;
    config?: Record<string, unknown>;
    timeoutMs?: number;
    forceModel?: string;
  }
): Promise<{ text: string; modelUsed: string; usedFallback: boolean }> {
  const { primary, fallback } = getConfiguredGeminiModels();
  const targetPrimary = params.forceModel || primary;
  const timeoutMs = params.timeoutMs ?? AI_TIMEOUT_MS;

  const invokeModelOnce = async (modelName: string): Promise<{ text: string; modelUsed: string }> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new AiModelError(
              504,
              `IA lenta: o modelo ${modelName} excedeu o tempo limite de ${Math.round(
                timeoutMs / 1000
              )}s. Tente novamente ou envie menos páginas/trechos principais.`
            )
          );
        }, timeoutMs);
      });
      const apiPromise = ai.models.generateContent({
        model: modelName,
        contents: params.contents as never,
        config: params.config as never,
      });
      const response = await Promise.race([apiPromise, timeoutPromise]);
      const textOut = String(response.text ?? "").trim();
      if (!textOut) {
        throw new AiModelError(
          502,
          `O modelo ${modelName} retornou resposta vazia para este edital.`
        );
      }
      return {
        text: textOut,
        modelUsed: modelName,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  // 1 retentativa rápida em erro temporário de rede/5xx antes de trocar de modelo
  const invokeModel = async (modelName: string): Promise<{ text: string; modelUsed: string }> => {
    try {
      return await invokeModelOnce(modelName);
    } catch (firstErr) {
      if (isTransientUpstreamAiError(firstErr)) {
        await new Promise((r) => setTimeout(r, 700));
        return await invokeModelOnce(modelName);
      }
      throw firstErr;
    }
  };

  const now = Date.now();
  const primaryCooldownUntil = modelQuotaCooldownUntil.get(targetPrimary) ?? 0;
  const fallbackCooldownUntil = fallback ? modelQuotaCooldownUntil.get(fallback) ?? 0 : 0;

  // Se o modelo primário já atingiu cota recentemente e o fallback está livre, usa o fallback direto sem gerar erro 429 repetido
  if (
    !params.forceModel &&
    primaryCooldownUntil > now &&
    fallback &&
    fallback !== targetPrimary &&
    fallbackCooldownUntil <= now
  ) {
    try {
      const fbRes = await invokeModel(fallback);
      return { ...fbRes, usedFallback: true };
    } catch (fallbackErr) {
      if (isRateLimitError(fallbackErr)) {
        modelQuotaCooldownUntil.set(fallback, Date.now() + parseRetryDelayMs(fallbackErr));
      }
      throw mapFinalGeminiError(fallbackErr, fallback);
    }
  }

  try {
    const res = await invokeModel(targetPrimary);
    return { ...res, usedFallback: Boolean(params.forceModel && params.forceModel === fallback) };
  } catch (err) {
    const authStatus = getInvalidApiKeyStatus(err);
    if (authStatus) {
      throw new AiModelError(
        authStatus,
        `Chave GEMINI_API_KEY inválida ou sem permissão (HTTP ${authStatus}). Verifique a chave configurada em Settings > Secrets no servidor e reinicie a aplicação.`
      );
    }

    if (isRateLimitError(err)) {
      modelQuotaCooldownUntil.set(targetPrimary, Date.now() + parseRetryDelayMs(err));
    }

    const canFallback =
      Boolean(fallback && fallback !== targetPrimary) &&
      (isModelNotFoundError(err) ||
        isTransientUpstreamAiError(err) ||
        isRateLimitError(err) ||
        (err instanceof AiModelError && err.statusCode === 502));

    if (canFallback) {
      console.info(
        `[NEXLIC AI] Modelo "${targetPrimary}" indisponível/cota esgotada; usando fallback "${fallback}".`
      );
      try {
        const fbRes = await invokeModel(fallback);
        return { ...fbRes, usedFallback: true };
      } catch (fallbackErr) {
        if (isRateLimitError(fallbackErr)) {
          modelQuotaCooldownUntil.set(fallback, Date.now() + parseRetryDelayMs(fallbackErr));
        }
        throw mapFinalGeminiError(fallbackErr, fallback);
      }
    }

    throw mapFinalGeminiError(err, targetPrimary);
  }
}

export interface GeminiHealthProbeResult {
  geminiReachable: boolean;
  geminiModel: string;
  usedFallback: boolean;
  geminiError?: string;
  checkedAt: string;
}

const GEMINI_HEALTH_CACHE_TTL_MS = 5 * 60 * 1000;
const GEMINI_HEALTH_ERROR_TTL_MS = 60 * 1000;
let geminiHealthCache: {
  signature: string;
  expiresAt: number;
  result: GeminiHealthProbeResult;
} | null = null;
const inFlightGeminiProbes = new Map<string, Promise<GeminiHealthProbeResult>>();

async function probeGeminiModelMetadata(
  modelName: string,
  apiKey: string,
  timeoutMs = 2500
): Promise<{ ok: boolean; status: number; detail?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "x-goog-api-key": apiKey,
          "User-Agent": "aistudio-build",
        },
        signal: controller.signal,
      }
    );
    if (resp.ok) {
      return { ok: true, status: resp.status };
    }
    const text = await resp.text().catch(() => "");
    return {
      ok: false,
      status: resp.status,
      detail: text.slice(0, 240) || `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeGeminiHealthWithCache(): Promise<GeminiHealthProbeResult> {
  const { primary, fallback } = getConfiguredGeminiModels();
  const apiKey = getCleanGeminiApiKey();

  if (!apiKey) {
    return {
      geminiReachable: false,
      geminiModel: primary,
      usedFallback: false,
      geminiError: "GEMINI_API_KEY não configurada no servidor.",
      checkedAt: new Date().toISOString(),
    };
  }

  const signature = crypto
    .createHash("sha256")
    .update(`${apiKey}::${primary}::${fallback}`, "utf8")
    .digest("hex");

  const now = Date.now();
  if (geminiHealthCache && geminiHealthCache.signature === signature && geminiHealthCache.expiresAt > now) {
    return geminiHealthCache.result;
  }

  const existing = inFlightGeminiProbes.get(signature);
  if (existing) {
    return existing;
  }

  const probePromise = (async (): Promise<GeminiHealthProbeResult> => {
    let result: GeminiHealthProbeResult;
    try {
      const primaryCheck = await probeGeminiModelMetadata(primary, apiKey, 2500);
      if (primaryCheck.ok) {
        const primaryInCooldown = (modelQuotaCooldownUntil.get(primary) ?? 0) > Date.now();
        result = {
          geminiReachable: true,
          geminiModel: primaryInCooldown && fallback ? fallback : primary,
          usedFallback: Boolean(primaryInCooldown && fallback && fallback !== primary),
          checkedAt: new Date().toISOString(),
        };
      } else if (primaryCheck.status === 400 || primaryCheck.status === 401 || primaryCheck.status === 403) {
        result = {
          geminiReachable: false,
          geminiModel: primary,
          usedFallback: false,
          geminiError: `Chave GEMINI_API_KEY inválida ou sem permissão (HTTP ${primaryCheck.status}).`,
          checkedAt: new Date().toISOString(),
        };
      } else if (fallback && fallback !== primary) {
        const fallbackCheck = await probeGeminiModelMetadata(fallback, apiKey, 2500);
        if (fallbackCheck.ok) {
          result = {
            geminiReachable: true,
            geminiModel: fallback,
            usedFallback: true,
            checkedAt: new Date().toISOString(),
          };
        } else {
          result = {
            geminiReachable: false,
            geminiModel: primary,
            usedFallback: false,
            geminiError:
              fallbackCheck.detail || primaryCheck.detail || "Não foi possível validar o modelo Gemini no servidor.",
            checkedAt: new Date().toISOString(),
          };
        }
      } else {
        result = {
          geminiReachable: false,
          geminiModel: primary,
          usedFallback: false,
          geminiError: primaryCheck.detail || "Não foi possível validar o modelo Gemini no servidor.",
          checkedAt: new Date().toISOString(),
        };
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Não foi possível validar o modelo Gemini no servidor.";
      result = {
        geminiReachable: false,
        geminiModel: primary,
        usedFallback: false,
        geminiError: msg,
        checkedAt: new Date().toISOString(),
      };
    }

    geminiHealthCache = {
      signature,
      expiresAt: Date.now() + (result.geminiReachable ? GEMINI_HEALTH_CACHE_TTL_MS : GEMINI_HEALTH_ERROR_TTL_MS),
      result,
    };
    return result;
  })().finally(() => {
    inFlightGeminiProbes.delete(signature);
  });

  inFlightGeminiProbes.set(signature, probePromise);
  return probePromise;
}
