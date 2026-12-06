export const AI_SERVER_UNREACHABLE_MSG =
  "O servidor de IA não respondeu neste endereço. Abra o NEXLIC pelo link do AI Studio (onde o servidor roda) ou verifique a publicação.";

export const AI_INCOMPLETE_RESPONSE_MSG =
  "A IA devolveu uma resposta incompleta. Tente de novo.";

export const AI_LONG_PROCESSING_HINT = "Analisando… pode levar 1 a 2 minutos";

export interface SafeParseOptions {
  requiredFields?: string[];
  defaultError?: string;
}

export function isHtmlPayload(resp: Pick<Response, "headers">, rawText: string): boolean {
  const contentType = String(resp.headers?.get?.("content-type") || "").toLowerCase();
  const trimmed = String(rawText || "").trim();
  if (contentType.includes("text/html") || contentType.includes("application/xhtml+xml")) {
    return true;
  }
  if (!trimmed) return false;
  return (
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed) ||
    /^<(?:head|body|title|meta|div|script)\b/i.test(trimmed) ||
    (!contentType.includes("application/json") && trimmed.startsWith("<"))
  );
}

export async function safeParseApiResponse<T = Record<string, unknown>>(
  resp: Response,
  options: SafeParseOptions = {}
): Promise<T> {
  let rawText = "";
  try {
    rawText = await resp.text();
  } catch {
    throw new Error(AI_SERVER_UNREACHABLE_MSG);
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    if (!resp.ok) {
      throw new Error(options.defaultError || `Falha na comunicação com o servidor (HTTP ${resp.status}).`);
    }
    throw new Error(AI_INCOMPLETE_RESPONSE_MSG);
  }

  if (isHtmlPayload(resp, trimmed)) {
    console.error("[NEXLIC safeParseApiResponse] Resposta HTML recebida em rota /api/*:", {
      status: resp.status,
      contentType: resp.headers?.get?.("content-type") || "",
      url: resp.url,
      preview: trimmed.slice(0, 300),
    });
    throw new Error(AI_SERVER_UNREACHABLE_MSG);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    console.error("[NEXLIC safeParseApiResponse] Resposta não-JSON recebida:", {
      status: resp.status,
      url: resp.url,
      preview: trimmed.slice(0, 300),
    });
    throw new Error(AI_SERVER_UNREACHABLE_MSG);
  }

  if (!parsed || typeof parsed !== "object") {
    console.error("[NEXLIC safeParseApiResponse] JSON inesperado:", {
      status: resp.status,
      preview: trimmed.slice(0, 300),
    });
    throw new Error(AI_INCOMPLETE_RESPONSE_MSG);
  }

  const record = parsed as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.trim().length > 0) {
    throw new Error(record.error.trim());
  }

  if (!resp.ok) {
    throw new Error(options.defaultError || `Não foi possível concluir a operação (HTTP ${resp.status}).`);
  }

  if (options.requiredFields && options.requiredFields.length > 0) {
    for (const field of options.requiredFields) {
      if (record[field] === undefined || record[field] === null) {
        console.error("[NEXLIC safeParseApiResponse] Campo obrigatório ausente na resposta:", {
          missingField: field,
          body: trimmed.slice(0, 600),
        });
        throw new Error(AI_INCOMPLETE_RESPONSE_MSG);
      }
    }
  }

  return parsed as T;
}

export interface AiHealthStatus {
  online: boolean;
  aiConfigured: boolean;
  hasGeminiKey?: boolean;
  hasSupabaseUrl?: boolean;
  hasSupabaseAnonKey?: boolean;
  runtime?: string;
  htmlReturned?: boolean;
  httpStatus?: number;
  supabaseAuthConfigured?: boolean;
  supabaseUrlConfigured?: boolean;
  supabaseAnonKeyConfigured?: boolean;
  bankWebhookSecretConfigured?: boolean;
  initialAdminEmailConfigured?: boolean;
  geminiModel?: string;
  geminiReachable?: boolean;
  geminiUsedFallback?: boolean;
  geminiError?: string;
  supabaseKeyDiagnostics?: Record<string, unknown>;
  checkedAt: string;
  message?: string;
}

export async function checkAiHealth(): Promise<AiHealthStatus> {
  const checkedAt = new Date().toISOString();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const resp = await fetch("/api/health", {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    const raw = await resp.text();
    const htmlReturned = isHtmlPayload(resp, raw);
    if (htmlReturned) {
      return {
        online: false,
        aiConfigured: false,
        hasGeminiKey: false,
        hasSupabaseUrl: false,
        hasSupabaseAnonKey: false,
        htmlReturned: true,
        httpStatus: resp.status,
        checkedAt,
        message: `${AI_SERVER_UNREACHABLE_MSG} (HTTP ${resp.status} retornou text/html em modo estático ou sem proxy para /api/*).`,
      };
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(raw.trim()) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    if (!resp.ok || !parsed || parsed.ok !== true) {
      return {
        online: false,
        aiConfigured: false,
        httpStatus: resp.status,
        checkedAt,
        message: AI_SERVER_UNREACHABLE_MSG,
      };
    }
    const hasGeminiKey =
      typeof parsed.hasGeminiKey === "boolean"
        ? parsed.hasGeminiKey
        : parsed.aiConfigured === true;
    const hasSupabaseUrl =
      typeof parsed.hasSupabaseUrl === "boolean"
        ? parsed.hasSupabaseUrl
        : typeof parsed.supabaseUrlConfigured === "boolean"
          ? parsed.supabaseUrlConfigured
          : undefined;
    const hasSupabaseAnonKey =
      typeof parsed.hasSupabaseAnonKey === "boolean"
        ? parsed.hasSupabaseAnonKey
        : typeof parsed.supabaseAnonKeyConfigured === "boolean"
          ? parsed.supabaseAnonKeyConfigured
          : undefined;

    return {
      online: true,
      aiConfigured: hasGeminiKey,
      hasGeminiKey,
      hasSupabaseUrl,
      hasSupabaseAnonKey,
      runtime: typeof parsed.runtime === "string" ? parsed.runtime : undefined,
      htmlReturned: false,
      httpStatus: resp.status,
      supabaseAuthConfigured:
        typeof parsed.supabaseAuthConfigured === "boolean"
          ? parsed.supabaseAuthConfigured
          : undefined,
      supabaseUrlConfigured: hasSupabaseUrl,
      supabaseAnonKeyConfigured: hasSupabaseAnonKey,
      bankWebhookSecretConfigured:
        typeof parsed.bankWebhookSecretConfigured === "boolean"
          ? parsed.bankWebhookSecretConfigured
          : undefined,
      initialAdminEmailConfigured:
        typeof parsed.initialAdminEmailConfigured === "boolean"
          ? parsed.initialAdminEmailConfigured
          : undefined,
      geminiModel: typeof parsed.geminiModel === "string" ? parsed.geminiModel : undefined,
      geminiReachable:
        typeof parsed.geminiReachable === "boolean" ? parsed.geminiReachable : undefined,
      geminiUsedFallback:
        typeof parsed.geminiUsedFallback === "boolean" ? parsed.geminiUsedFallback : undefined,
      geminiError: typeof parsed.geminiError === "string" ? parsed.geminiError : undefined,
      supabaseKeyDiagnostics:
        parsed.supabaseKeyDiagnostics && typeof parsed.supabaseKeyDiagnostics === "object"
          ? (parsed.supabaseKeyDiagnostics as Record<string, unknown>)
          : undefined,
      checkedAt,
      message:
        typeof parsed.message === "string" && parsed.message.trim()
          ? parsed.message.trim()
          : !hasGeminiKey
            ? "Servidor online, mas GEMINI_API_KEY não configurada nos Secrets."
            : undefined,
    };
  } catch {
    return {
      online: false,
      aiConfigured: false,
      checkedAt,
      message: AI_SERVER_UNREACHABLE_MSG,
    };
  }
}
