export const AI_SERVER_UNREACHABLE_MSG =
  "Servidor fora do ar ou sem backend Express ativo neste endereço. Abra o NEXLIC pelo link do servidor ou aguarde a reconexão.";

export const AI_SERVICE_UNAVAILABLE_MSG =
  "Servidor no ar, mas a IA está indisponível no momento (verifique GEMINI_API_KEY e cota no servidor).";

export const AI_INCOMPLETE_RESPONSE_MSG =
  "A IA devolveu uma resposta incompleta. Tente de novo.";

export const AI_LONG_PROCESSING_HINT = "Analisando… pode levar 1 a 2 minutos";

// Rastreador global de chamadas longas de IA para evitar exibir banner de desconexão durante análises pesadas
let activeLongAiCount = 0;
const longAiListeners = new Set<(activeCount: number) => void>();

export function beginLongAiCall(): () => void {
  activeLongAiCount += 1;
  for (const listener of longAiListeners) {
    try {
      listener(activeLongAiCount);
    } catch {
      // ignora erro em listener de UI
    }
  }
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    activeLongAiCount = Math.max(0, activeLongAiCount - 1);
    for (const listener of longAiListeners) {
      try {
        listener(activeLongAiCount);
      } catch {
        // ignora erro em listener de UI
      }
    }
  };
}

export function getLongAiCallCount(): number {
  return activeLongAiCount;
}

export function subscribeLongAiCalls(listener: (activeCount: number) => void): () => void {
  longAiListeners.add(listener);
  return () => {
    longAiListeners.delete(listener);
  };
}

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
  serverReachable: boolean;
  aiAvailable: boolean;
  aiConfigured: boolean;
  hasGeminiKey?: boolean;
  hasSupabaseUrl?: boolean;
  hasSupabaseAnonKey?: boolean;
  missingEnvVars?: string[];
  supabaseProjectRef?: string | null;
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

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 10_000
): Promise<{ ok: boolean; status: number; htmlReturned: boolean; json: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    const raw = await resp.text();
    const htmlReturned = isHtmlPayload(resp, raw);
    if (htmlReturned) {
      return { ok: false, status: resp.status, htmlReturned: true, json: null };
    }
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(raw.trim()) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    return {
      ok: Boolean(resp.ok && parsed && parsed.ok === true),
      status: resp.status,
      htmlReturned: false,
      json: parsed,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHealthOnce(timeoutMs = 10_000, includeDeep = true): Promise<AiHealthStatus> {
  const checkedAt = new Date().toISOString();
  const live = await fetchJsonWithTimeout("/api/health", timeoutMs);

  if (live.htmlReturned) {
    return {
      online: false,
      serverReachable: false,
      aiAvailable: false,
      aiConfigured: false,
      hasGeminiKey: false,
      hasSupabaseUrl: false,
      hasSupabaseAnonKey: false,
      htmlReturned: true,
      httpStatus: live.status,
      checkedAt,
      message: `Servidor fora do ar neste endereço (HTTP ${live.status} retornou frontend estático em text/html sem Express ativo).`,
    };
  }

  if (!live.ok || !live.json) {
    return {
      online: false,
      serverReachable: false,
      aiAvailable: false,
      aiConfigured: false,
      htmlReturned: false,
      httpStatus: live.status,
      checkedAt,
      message: `${AI_SERVER_UNREACHABLE_MSG} (HTTP ${live.status}).`,
    };
  }

  // O servidor Express respondeu ao liveness (/api/health). A partir daqui o servidor está no ar.
  let deepJson: Record<string, unknown> | null = null;
  if (includeDeep) {
    try {
      const deep = await fetchJsonWithTimeout("/api/health/deep", timeoutMs);
      if (deep.ok && deep.json) {
        deepJson = deep.json;
      }
    } catch {
      // Falha ou demora em /health/deep não derruba o status de servidor no ar
    }
  }

  const merged = { ...live.json, ...(deepJson || {}) };

  const hasGeminiKey =
    typeof merged.hasGeminiKey === "boolean"
      ? merged.hasGeminiKey
      : merged.aiConfigured === true;
  const hasSupabaseUrl =
    typeof merged.hasSupabaseUrl === "boolean"
      ? merged.hasSupabaseUrl
      : typeof merged.supabaseUrlConfigured === "boolean"
        ? merged.supabaseUrlConfigured
        : undefined;
  const hasSupabaseAnonKey =
    typeof merged.hasSupabaseAnonKey === "boolean"
      ? merged.hasSupabaseAnonKey
      : typeof merged.supabaseAnonKeyConfigured === "boolean"
        ? merged.supabaseAnonKeyConfigured
        : undefined;
  const missingEnvVars = Array.isArray(merged.missingEnvVars)
    ? merged.missingEnvVars.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
  if (missingEnvVars.length === 0) {
    if (hasSupabaseUrl === false) missingEnvVars.push("VITE_SUPABASE_URL");
    if (hasSupabaseAnonKey === false) missingEnvVars.push("VITE_SUPABASE_ANON_KEY");
    if (!hasGeminiKey) missingEnvVars.push("GEMINI_API_KEY");
  }

  const supabaseKeyDiagnostics =
    merged.supabaseKeyDiagnostics && typeof merged.supabaseKeyDiagnostics === "object"
      ? (merged.supabaseKeyDiagnostics as Record<string, unknown>)
      : undefined;

  const supabaseConnStatus =
    supabaseKeyDiagnostics?.connection && typeof supabaseKeyDiagnostics.connection === "object"
      ? String((supabaseKeyDiagnostics.connection as Record<string, unknown>).status || "")
      : "";

  const geminiReachable =
    typeof merged.geminiReachable === "boolean" ? merged.geminiReachable : hasGeminiKey;
  const aiAvailable = Boolean(hasGeminiKey && geminiReachable !== false);

  let diagnosticMessage =
    typeof merged.message === "string" && merged.message.trim() ? merged.message.trim() : "";
  if (!diagnosticMessage) {
    if (!hasGeminiKey) {
      diagnosticMessage = `Servidor no ar, mas IA indisponível: configure GEMINI_API_KEY nos Secrets do servidor.`;
    } else if (!aiAvailable) {
      diagnosticMessage =
        typeof merged.geminiError === "string" && merged.geminiError.trim()
          ? `Servidor no ar, mas IA indisponível: ${merged.geminiError.trim()}`
          : AI_SERVICE_UNAVAILABLE_MSG;
    } else if (missingEnvVars.length > 0) {
      diagnosticMessage = `Servidor no ar, porém faltam Secrets no servidor: ${missingEnvVars.join(", ")}.`;
    } else if (supabaseConnStatus === "invalid_key" || supabaseConnStatus === "project_mismatch") {
      diagnosticMessage =
        "Servidor no ar, mas VITE_SUPABASE_ANON_KEY ou VITE_SUPABASE_URL está inválida/divergente nos Secrets do servidor.";
    }
  }

  return {
    online: true,
    serverReachable: true,
    aiAvailable,
    aiConfigured: hasGeminiKey,
    hasGeminiKey,
    hasSupabaseUrl,
    hasSupabaseAnonKey,
    missingEnvVars,
    supabaseProjectRef:
      typeof merged.supabaseProjectRef === "string" ? merged.supabaseProjectRef : null,
    runtime: typeof merged.runtime === "string" ? merged.runtime : undefined,
    htmlReturned: false,
    httpStatus: live.status,
    supabaseAuthConfigured:
      typeof merged.supabaseAuthConfigured === "boolean"
        ? merged.supabaseAuthConfigured
        : undefined,
    supabaseUrlConfigured: hasSupabaseUrl,
    supabaseAnonKeyConfigured: hasSupabaseAnonKey,
    bankWebhookSecretConfigured:
      typeof merged.bankWebhookSecretConfigured === "boolean"
        ? merged.bankWebhookSecretConfigured
        : undefined,
    initialAdminEmailConfigured:
      typeof merged.initialAdminEmailConfigured === "boolean"
        ? merged.initialAdminEmailConfigured
        : undefined,
    geminiModel: typeof merged.geminiModel === "string" ? merged.geminiModel : undefined,
    geminiReachable,
    geminiUsedFallback:
      typeof merged.geminiUsedFallback === "boolean" ? merged.geminiUsedFallback : undefined,
    geminiError: typeof merged.geminiError === "string" ? merged.geminiError : undefined,
    supabaseKeyDiagnostics,
    checkedAt,
    message: diagnosticMessage || undefined,
  };
}

export async function checkAiHealth(options?: {
  retries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  deep?: boolean;
}): Promise<AiHealthStatus> {
  const maxRetries = Math.max(0, options?.retries ?? 1);
  const retryDelayMs = Math.max(100, options?.retryDelayMs ?? 500);
  const timeoutMs = Math.max(1500, options?.timeoutMs ?? 10_000);
  const includeDeep = options?.deep !== false;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const status = await fetchHealthOnce(timeoutMs, includeDeep);
      if (status.serverReachable || status.htmlReturned || attempt >= maxRetries) {
        return status;
      }
    } catch {
      if (attempt >= maxRetries) {
        return {
          online: false,
          serverReachable: false,
          aiAvailable: false,
          aiConfigured: false,
          checkedAt: new Date().toISOString(),
          message: AI_SERVER_UNREACHABLE_MSG,
        };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  }

  return {
    online: false,
    serverReachable: false,
    aiAvailable: false,
    aiConfigured: false,
    checkedAt: new Date().toISOString(),
    message: AI_SERVER_UNREACHABLE_MSG,
  };
}
