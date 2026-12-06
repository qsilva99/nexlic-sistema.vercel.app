export const SUPABASE_SECRET_KEY_ERROR =
  "Você colou a chave SECRETA. Use a chave PUBLICÁVEL (sb_publishable_...)";

export type SupabaseKeyKind =
  | "empty"
  | "placeholder"
  | "publishable"
  | "jwt_anon"
  | "secret"
  | "invalid";

export interface SupabaseKeyInspection {
  kind: SupabaseKeyKind;
  role: string | null;
  ref: string | null;
  maskedPrefix: string;
  isSecret: boolean;
}

export interface SupabaseConfigShapeResult {
  valid: boolean;
  cleanedUrl: string;
  cleanedKey: string;
  urlProjectRef: string | null;
  keyInspection: SupabaseKeyInspection;
  projectRefMatchesUrl: boolean | null;
  problems: string[];
}

export type SupabaseConnectionStatus =
  | "ok"
  | "invalid_key"
  | "project_not_found"
  | "unreachable"
  | "timeout"
  | "config_error";

export interface SupabaseConnectionTestResult {
  status: SupabaseConnectionStatus;
  ok: boolean;
  httpStatus?: number;
  latencyMs?: number;
  message: string;
  problems: string[];
  keyInspection: SupabaseKeyInspection;
  urlProjectRef: string | null;
  projectRefMatchesUrl: boolean | null;
}

/**
 * Remove aspas, espaços, tabulações, quebras de linha e caracteres invisíveis
 * comuns ao copiar URLs ou chaves de painéis/Secrets.
 */
export function cleanSecretInput(raw: unknown): string {
  const initial = String(raw ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/[\s\r\n\t]+/g, "")
    .replace(/^["'`]+|["'`]+$/g, "");
  return initial;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padLen);

    let decoded = "";
    if (typeof atob === "function") {
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      decoded = new TextDecoder().decode(bytes);
    } else if (typeof Buffer !== "undefined") {
      decoded = Buffer.from(padded, "base64").toString("utf8");
    } else {
      return null;
    }

    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function maskSupabaseKey(rawKey: string): string {
  const clean = cleanSecretInput(rawKey);
  if (!clean) return "(vazia)";
  if (/^MY_[A-Z0-9_]+$/i.test(clean)) return "[PLACEHOLDER]";
  if (clean.toLowerCase().startsWith("sb_secret_")) {
    return "sb_secret_***[OCULTA]";
  }
  const parts = clean.split(".");
  if (parts.length === 3) {
    const payload = decodeBase64UrlJson(parts[1]);
    if (String(payload?.role || "").trim().toLowerCase() === "service_role") {
      return "[JWT_SERVICE_ROLE_OCULTA]";
    }
  }
  if (clean.length <= 12) {
    return `${clean.slice(0, 4)}***`;
  }
  const prefixLen = clean.toLowerCase().startsWith("sb_publishable_") ? 18 : 12;
  if (clean.length <= prefixLen + 6) {
    return `${clean.slice(0, Math.min(8, clean.length))}...${clean.slice(-4)}`;
  }
  return `${clean.slice(0, prefixLen)}...${clean.slice(-4)}`;
}

export function projectRefFromUrl(rawUrl: string): string | null {
  const clean = cleanSecretInput(rawUrl);
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    const match = host.match(/^([a-z0-9-]+)\.supabase\.(?:co|in)$/i);
    if (!match) return null;
    return match[1] || null;
  } catch {
    return null;
  }
}

export function inspectSupabaseKey(rawKey: string): SupabaseKeyInspection {
  const clean = cleanSecretInput(rawKey);
  if (!clean) {
    return {
      kind: "empty",
      role: null,
      ref: null,
      maskedPrefix: "(vazia)",
      isSecret: false,
    };
  }

  if (/^MY_[A-Z0-9_]+$/i.test(clean)) {
    return {
      kind: "placeholder",
      role: null,
      ref: null,
      maskedPrefix: "[PLACEHOLDER]",
      isSecret: false,
    };
  }

  if (clean.toLowerCase().startsWith("sb_secret_")) {
    return {
      kind: "secret",
      role: "service_role",
      ref: null,
      maskedPrefix: maskSupabaseKey(clean),
      isSecret: true,
    };
  }

  const parts = clean.split(".");
  if (parts.length === 3) {
    const payload = decodeBase64UrlJson(parts[1]);
    const role =
      typeof payload?.role === "string" && payload.role.trim()
        ? payload.role.trim().toLowerCase()
        : null;
    const ref =
      typeof payload?.ref === "string" && payload.ref.trim() ? payload.ref.trim() : null;

    if (role === "service_role") {
      return {
        kind: "secret",
        role: "service_role",
        ref,
        maskedPrefix: maskSupabaseKey(clean),
        isSecret: true,
      };
    }

    if (payload && role === "anon" && clean.length >= 20) {
      return {
        kind: "jwt_anon",
        role,
        ref,
        maskedPrefix: maskSupabaseKey(clean),
        isSecret: false,
      };
    }

    return {
      kind: "invalid",
      role,
      ref,
      maskedPrefix: maskSupabaseKey(clean),
      isSecret: false,
    };
  }

  if (clean.toLowerCase().startsWith("sb_publishable_")) {
    if (clean.length >= 20 && /^sb_publishable_[A-Za-z0-9_-]+$/i.test(clean)) {
      return {
        kind: "publishable",
        role: "publishable",
        ref: null,
        maskedPrefix: maskSupabaseKey(clean),
        isSecret: false,
      };
    }
    return {
      kind: "invalid",
      role: "publishable",
      ref: null,
      maskedPrefix: maskSupabaseKey(clean),
      isSecret: false,
    };
  }

  return {
    kind: "invalid",
    role: null,
    ref: null,
    maskedPrefix: maskSupabaseKey(clean),
    isSecret: false,
  };
}

function isAllowedSupabaseHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        (u.hostname === "localhost" || u.hostname === "127.0.0.1"))
    );
  } catch {
    return false;
  }
}

export function validateSupabaseConfigShape(
  rawUrl: string,
  rawKey: string
): SupabaseConfigShapeResult {
  const cleanedUrlRaw = cleanSecretInput(rawUrl);
  const cleanedUrl = cleanedUrlRaw.replace(/\/+$/, "");
  const cleanedKey = cleanSecretInput(rawKey);
  const keyInspection = inspectSupabaseKey(cleanedKey);
  const urlProjectRef = projectRefFromUrl(cleanedUrl);
  const problems: string[] = [];

  if (!cleanedUrl) {
    problems.push("URL do Supabase ausente (VITE_SUPABASE_URL).");
  } else if (/^MY_[A-Z0-9_]+$/i.test(cleanedUrl)) {
    problems.push("URL do Supabase contém um placeholder (MY_...) em vez do endereço real.");
  } else if (!isAllowedSupabaseHttpUrl(cleanedUrl)) {
    problems.push(
      "URL do Supabase inválida. Use o endereço raiz HTTPS do projeto (ex.: https://seu-projeto.supabase.co)."
    );
  } else {
    try {
      const parsed = new URL(cleanedUrl);
      const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
      if (pathname === "/rest/v1" || pathname.endsWith("/rest/v1")) {
        problems.push(
          "A URL do Supabase termina com /rest/v1. Informe apenas a URL base do projeto (ex.: https://seu-projeto.supabase.co)."
        );
      } else if (pathname && pathname !== "/") {
        problems.push(
          `A URL do Supabase possui caminho extra (${pathname}). Informe apenas a URL base (ex.: https://seu-projeto.supabase.co).`
        );
      }
    } catch {
      // Já tratado acima
    }
  }

  if (keyInspection.kind === "empty") {
    problems.push("Chave pública do Supabase ausente (VITE_SUPABASE_ANON_KEY).");
  } else if (keyInspection.kind === "placeholder") {
    problems.push("Chave do Supabase contém placeholder (MY_...) em vez da chave real.");
  } else if (keyInspection.kind === "secret" || keyInspection.isSecret) {
    problems.push(SUPABASE_SECRET_KEY_ERROR);
  } else if (/^https?:\/\//i.test(cleanedKey)) {
    problems.push(
      `O valor em VITE_SUPABASE_ANON_KEY é uma URL (${keyInspection.maskedPrefix}) e não a chave PUBLICÁVEL. Coloque a URL em VITE_SUPABASE_URL e a chave sb_publishable_... (ou JWT anon) em VITE_SUPABASE_ANON_KEY.`
    );
  } else if (keyInspection.kind === "invalid") {
    problems.push(
      "Formato de chave Supabase inválido. Use a chave PUBLICÁVEL (sb_publishable_...) ou a chave JWT com role 'anon'."
    );
  }

  let projectRefMatchesUrl: boolean | null = null;
  if (urlProjectRef && keyInspection.ref) {
    projectRefMatchesUrl = urlProjectRef.toLowerCase() === keyInspection.ref.toLowerCase();
    if (!projectRefMatchesUrl) {
      problems.push(
        `A chave JWT pertence ao projeto "${keyInspection.ref}", mas a URL aponta para "${urlProjectRef}". Use a URL e a chave do mesmo projeto Supabase.`
      );
    }
  }

  return {
    valid: problems.length === 0,
    cleanedUrl,
    cleanedKey,
    urlProjectRef,
    keyInspection,
    projectRefMatchesUrl,
    problems,
  };
}

export async function testSupabaseConnection(
  rawUrl: string,
  rawKey: string,
  timeoutMs = 8000
): Promise<SupabaseConnectionTestResult> {
  const shape = validateSupabaseConfigShape(rawUrl, rawKey);
  if (!shape.valid) {
    return {
      status: "config_error",
      ok: false,
      message: shape.problems[0] || "Configuração do Supabase inválida.",
      problems: shape.problems,
      keyInspection: shape.keyInspection,
      urlProjectRef: shape.urlProjectRef,
      projectRefMatchesUrl: shape.projectRefMatchesUrl,
    };
  }

  const endpoint = `${shape.cleanedUrl}/auth/v1/settings`;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(endpoint, {
      method: "GET",
      headers: {
        apikey: shape.cleanedKey,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;

    if (resp.ok) {
      return {
        status: "ok",
        ok: true,
        httpStatus: resp.status,
        latencyMs,
        message: `Conexão validada com o Supabase Auth (${latencyMs}ms).`,
        problems: [],
        keyInspection: shape.keyInspection,
        urlProjectRef: shape.urlProjectRef,
        projectRefMatchesUrl: shape.projectRefMatchesUrl,
      };
    }

    if (resp.status === 401 || resp.status === 403) {
      const msg =
        "Chave pública rejeitada pelo Supabase (HTTP " +
        resp.status +
        " — Invalid API key). Verifique se copiou a Publishable Key (sb_publishable_...) ou Anon Key correta deste projeto, sem espaços ou aspas.";
      return {
        status: "invalid_key",
        ok: false,
        httpStatus: resp.status,
        latencyMs,
        message: msg,
        problems: [msg],
        keyInspection: shape.keyInspection,
        urlProjectRef: shape.urlProjectRef,
        projectRefMatchesUrl: shape.projectRefMatchesUrl,
      };
    }

    if (resp.status === 404) {
      const msg =
        "Projeto Supabase não encontrado neste endereço (HTTP 404). Confira se a URL do projeto está correta.";
      return {
        status: "project_not_found",
        ok: false,
        httpStatus: resp.status,
        latencyMs,
        message: msg,
        problems: [msg],
        keyInspection: shape.keyInspection,
        urlProjectRef: shape.urlProjectRef,
        projectRefMatchesUrl: shape.projectRefMatchesUrl,
      };
    }

    const msg = `O Supabase respondeu HTTP ${resp.status} ao testar /auth/v1/settings.`;
    return {
      status: "unreachable",
      ok: false,
      httpStatus: resp.status,
      latencyMs,
      message: msg,
      problems: [msg],
      keyInspection: shape.keyInspection,
      urlProjectRef: shape.urlProjectRef,
      projectRefMatchesUrl: shape.projectRefMatchesUrl,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    if (err instanceof Error && err.name === "AbortError") {
      const msg = `Tempo esgotado (${Math.round(timeoutMs / 1000)}s) ao conectar em ${shape.cleanedUrl}.`;
      return {
        status: "timeout",
        ok: false,
        latencyMs,
        message: msg,
        problems: [msg],
        keyInspection: shape.keyInspection,
        urlProjectRef: shape.urlProjectRef,
        projectRefMatchesUrl: shape.projectRefMatchesUrl,
      };
    }
    const detail = err instanceof Error ? err.message : "falha de rede";
    const msg = `Não foi possível alcançar o Supabase (${detail}). Verifique a URL do projeto e sua conexão.`;
    return {
      status: "unreachable",
      ok: false,
      latencyMs,
      message: msg,
      problems: [msg],
      keyInspection: shape.keyInspection,
      urlProjectRef: shape.urlProjectRef,
      projectRefMatchesUrl: shape.projectRefMatchesUrl,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function friendlyAuthError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : typeof (err as { message?: unknown })?.message === "string"
          ? String((err as { message: string }).message)
          : "";
  const msg = raw.trim();
  if (!msg) {
    return "Não foi possível concluir a autenticação no Supabase. Tente novamente.";
  }

  const lower = msg.toLowerCase();

  if (
    lower.includes("invalid api key") ||
    lower.includes("no api key found") ||
    lower.includes("api key") && lower.includes("invalid")
  ) {
    return "Chave pública do Supabase inválida ou incompatível com a URL configurada (Invalid API key). Clique em 'Configurar' acima, cole a chave PUBLICÁVEL (sb_publishable_... ou anon) do projeto correto sem aspas/espaços e clique em 'Testar conexão'.";
  }

  if (
    lower.includes("invalid login credentials") ||
    lower.includes("invalid_credentials")
  ) {
    return "E-mail ou senha incorretos. Confira suas credenciais ou clique em 'Esqueci minha senha'.";
  }

  if (lower.includes("email not confirmed")) {
    return "E-mail ainda não confirmado. Abra sua caixa de entrada (ou spam) e clique no link de confirmação enviado pelo Supabase.";
  }

  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("fetch failed") ||
    lower.includes("load failed") ||
    lower.includes("network request failed")
  ) {
    return "Não foi possível conectar ao servidor do Supabase. Verifique sua conexão com a internet e se a URL do projeto está correta.";
  }

  if (
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("over_email_send_rate_limit") ||
    /\b429\b/.test(lower)
  ) {
    return "Muitas tentativas em sequência. Aguarde alguns minutos antes de tentar novamente.";
  }

  if (lower.includes("user already registered") || lower.includes("already exists")) {
    return "Este e-mail já possui cadastro no Supabase Auth. Utilize a aba 'Entrar' com sua senha.";
  }

  if (lower.includes("password should be at least")) {
    return "A senha deve ter pelo menos 6 caracteres.";
  }

  return msg;
}
