import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";

export const AI_TIMEOUT_MS = 120 * 1000;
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
    throw new AiModelError(413, `O ${label} está vazio. Envie um PDF válido.`);
  }
  const cleanBase64 = rawPdfBase64.includes(",") ? rawPdfBase64.split(",")[1] : rawPdfBase64;
  const trimmed = cleanBase64.replace(/\s+/g, "");
  if (!trimmed) {
    throw new AiModelError(413, `O ${label} está vazio. Envie um PDF válido.`);
  }
  const decodedBytes = Buffer.from(trimmed, "base64").length;
  if (decodedBytes <= 0) {
    throw new AiModelError(413, `O ${label} está vazio ou corrompido.`);
  }
  if (decodedBytes > MAX_PDF_BYTES) {
    throw new AiModelError(
      413,
      `O ${label} (${(decodedBytes / (1024 * 1024)).toFixed(1)} MB) excede o limite de 10 MB. Envie um PDF menor ou cole apenas o texto principal.`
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
    throw new AiModelError(502, "A IA devolveu um formato inválido");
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

export async function generateModelWithTimeoutAndFallback(
  ai: GoogleGenAI,
  params: {
    contents: unknown;
    config?: Record<string, unknown>;
    timeoutMs?: number;
  }
): Promise<{ text: string; modelUsed: string; usedFallback: boolean }> {
  const { primary, fallback } = getConfiguredGeminiModels();
  const timeoutMs = params.timeoutMs ?? AI_TIMEOUT_MS;

  const invokeModel = async (modelName: string): Promise<{ text: string; modelUsed: string }> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new AiModelError(
              504,
              `A IA demorou demais (${Math.round(timeoutMs / 1000)}s no modelo ${modelName}); envie um PDF menor ou só o texto principal`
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
      return {
        text: String(response.text ?? ""),
        modelUsed: modelName,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    const res = await invokeModel(primary);
    return { ...res, usedFallback: false };
  } catch (err) {
    if (err instanceof AiModelError) throw err;

    const authStatus = getInvalidApiKeyStatus(err);
    if (authStatus) {
      throw new AiModelError(
        authStatus,
        `Chave GEMINI_API_KEY inválida ou sem permissão (HTTP ${authStatus}). Verifique a chave configurada em Settings > Secrets no servidor e reinicie a aplicação.`
      );
    }

    if (isModelNotFoundError(err) && fallback && fallback !== primary) {
      console.warn(
        `[NEXLIC AI] Modelo principal "${primary}" retornou 404/NOT_FOUND. Tentando fallback "${fallback}".`
      );
      try {
        const fbRes = await invokeModel(fallback);
        console.info(
          `[NEXLIC AI] Resposta obtida com sucesso via fallback "${fbRes.modelUsed}" (principal "${primary}" indisponível).`
        );
        return { ...fbRes, usedFallback: true };
      } catch (fallbackErr) {
        if (fallbackErr instanceof AiModelError) throw fallbackErr;
        const fbAuthStatus = getInvalidApiKeyStatus(fallbackErr);
        if (fbAuthStatus) {
          throw new AiModelError(
            fbAuthStatus,
            `Chave GEMINI_API_KEY inválida ou sem permissão (HTTP ${fbAuthStatus}). Verifique a chave configurada em Settings > Secrets no servidor e reinicie a aplicação.`
          );
        }
        const msg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        throw new AiModelError(
          502,
          `Falha nos modelos de IA (principal "${primary}" indisponível/404; fallback "${fallback}" falhou: ${msg}).`
        );
      }
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new AiModelError(502, `Modelo de IA "${primary}" falhou: ${rawMsg}`);
  }
}

export interface GeminiHealthProbeResult {
  geminiReachable: boolean;
  geminiModel: string;
  usedFallback: boolean;
  geminiError?: string;
  checkedAt: string;
}

const GEMINI_HEALTH_CACHE_TTL_MS = 60 * 1000;
let geminiHealthCache: {
  signature: string;
  expiresAt: number;
  result: GeminiHealthProbeResult;
} | null = null;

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

  const ai = getAiClient();
  if (!ai) {
    return {
      geminiReachable: false,
      geminiModel: primary,
      usedFallback: false,
      geminiError: "GEMINI_API_KEY não configurada no servidor.",
      checkedAt: new Date().toISOString(),
    };
  }

  let result: GeminiHealthProbeResult;
  try {
    const res = await generateModelWithTimeoutAndFallback(ai, {
      contents: "Responda apenas: OK",
      timeoutMs: 5000,
    });
    result = {
      geminiReachable: Boolean(res.text.trim()),
      geminiModel: res.modelUsed,
      usedFallback: res.usedFallback,
      checkedAt: new Date().toISOString(),
    };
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
    expiresAt: now + GEMINI_HEALTH_CACHE_TTL_MS,
    result,
  };
  return result;
}
