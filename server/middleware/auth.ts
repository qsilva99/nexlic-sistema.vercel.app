import crypto from "crypto";
import type { NextFunction, Response } from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  cleanSecretInput,
  inspectSupabaseKey,
  projectRefFromUrl,
  testSupabaseConnection,
  validateSupabaseConfigShape,
  type SupabaseConnectionTestResult,
} from "../../src/lib/supabaseDiagnostics.ts";
import type { AuthenticatedRequest, TokenPayload, UserRole } from "../types.ts";

export const MISSING_SUPABASE_SECRETS_MSG =
  "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets (ou SUPABASE_URL e SUPABASE_ANON_KEY) e reinicie o servidor Express.";

export const SERVER_SUPABASE_CONFIG_MSG =
  "A chave do Supabase configurada no servidor é inválida. O administrador deve revisar VITE_SUPABASE_ANON_KEY nos Secrets.";

export const PROJECT_MISMATCH_MSG =
  "Seu login pertence a outro projeto Supabase do que o servidor usa. Entre novamente depois que o administrador alinhar URL e chave.";

export type AuthErrorCode =
  | "SESSION_INVALID"
  | "SERVER_SUPABASE_CONFIG"
  | "PROJECT_MISMATCH"
  | "AUTH_UNAVAILABLE"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_INACTIVE"
  | "PROFILE_INVALID_ROLE"
  | "PROFILE_DENIED";

export interface VerifyTokenResult {
  user?: TokenPayload;
  supabaseClient?: SupabaseClient;
  statusCode?: number;
  code?: AuthErrorCode;
  retryable?: boolean;
  retryAfterSeconds?: number;
  error?: string;
  jwtProjectRef?: string | null;
  serverProjectRef?: string | null;
}

export interface SupabaseHealthDiag {
  keyKind: string;
  keyRole: string | null;
  keyPrefix: string;
  projectRefMatchesUrl: boolean | null;
  problems: string[];
  connection: {
    status: string;
    ok: boolean;
    httpStatus?: number;
    latencyMs?: number;
    message: string;
    checkedAt: string;
  };
}

export type SupabaseSettingsProbeFn = (
  url: string,
  anonKey: string,
  timeoutMs?: number
) => Promise<Pick<SupabaseConnectionTestResult, "status" | "ok" | "httpStatus" | "latencyMs" | "message" | "problems" | "keyInspection" | "projectRefMatchesUrl">>;

const supabaseTokenCache = new Map<string, { user: TokenPayload; cachedAt: number }>();
const inFlightTokenVerifications = new Map<string, Promise<VerifyTokenResult>>();
const SUPABASE_TOKEN_CACHE_TTL_MS = 60 * 1000;

const SUPABASE_HEALTH_CACHE_TTL_MS = 60 * 1000;
let supabaseHealthCache: {
  signature: string;
  expiresAt: number;
  diag: SupabaseHealthDiag;
} | null = null;
const inFlightConfigProbes = new Map<string, Promise<SupabaseHealthDiag>>();

export interface SupabaseServerConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  urlEnvVar: string | null;
  anonKeyEnvVar: string | null;
  rawUrlPresent: boolean;
  urlValid: boolean;
  urlProblem: string | null;
  invalidUrlEnvVar: string | null;
}

export function validateSupabaseHttpUrl(rawUrl: unknown): {
  valid: boolean;
  cleaned: string;
  reason?: string;
} {
  const cleaned = cleanSecretInput(rawUrl).trim().replace(/\/+$/, "");
  if (!cleaned) {
    return { valid: false, cleaned: "", reason: "URL do Supabase ausente." };
  }
  if (/^MY_[A-Z0-9_]+$/i.test(cleaned)) {
    return {
      valid: false,
      cleaned: "",
      reason: "Valor de placeholder (MY_...) encontrado em vez da URL real do projeto Supabase.",
    };
  }
  if (!/^https?:\/\//i.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      reason:
        "A URL deve começar com https:// ou http:// (ex.: https://seu-projeto.supabase.co).",
    };
  }
  try {
    const parsed = new URL(cleaned);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !parsed.hostname ||
      /\s/.test(cleaned)
    ) {
      return {
        valid: false,
        cleaned,
        reason:
          "Formato de URL inválido. Informe uma URL HTTP/HTTPS válida (ex.: https://seu-projeto.supabase.co).",
      };
    }
    return { valid: true, cleaned };
  } catch {
    return {
      valid: false,
      cleaned,
      reason:
        "Formato de URL inválido. Informe uma URL HTTP/HTTPS válida (ex.: https://seu-projeto.supabase.co).",
    };
  }
}

export function getSupabaseConfigDiagnosticMessage(cfg: SupabaseServerConfig): string {
  if (cfg.invalidUrlEnvVar && !cfg.urlValid) {
    return `A variável ${cfg.invalidUrlEnvVar} configurada no servidor é inválida (${
      cfg.urlProblem || "deve começar com https:// ou http://"
    }). Revise SUPABASE_URL / VITE_SUPABASE_URL nas variáveis de ambiente do Render e reinicie o servidor.`;
  }
  if (!cfg.url || !cfg.urlValid) {
    return "URL do Supabase ausente ou inválida no servidor. Defina SUPABASE_URL ou VITE_SUPABASE_URL (começando com https://) nas variáveis de ambiente do Render.";
  }
  if (!cfg.anonKey) {
    return MISSING_SUPABASE_SECRETS_MSG;
  }
  return "";
}

function readCleanEnvSecret(keys: string[]): { value: string; matchedKey: string | null } {
  for (const key of keys) {
    const raw = cleanSecretInput(process.env[key]);
    if (!raw) continue;
    if (/^MY_[A-Z0-9_]+$/i.test(raw)) continue;
    return { value: raw, matchedKey: key };
  }
  return { value: "", matchedKey: null };
}

function resolveSupabaseUrlFromEnv(keys: string[]): {
  url: string;
  matchedKey: string | null;
  rawUrlPresent: boolean;
  urlValid: boolean;
  urlProblem: string | null;
  invalidUrlEnvVar: string | null;
} {
  let firstInvalid: { key: string; reason: string } | null = null;
  for (const key of keys) {
    const rawEnv = String(process.env[key] ?? "").trim();
    if (!rawEnv) continue;
    const check = validateSupabaseHttpUrl(rawEnv);
    if (check.valid) {
      return {
        url: check.cleaned,
        matchedKey: key,
        rawUrlPresent: true,
        urlValid: true,
        urlProblem: null,
        invalidUrlEnvVar: null,
      };
    }
    if (!firstInvalid && !/^MY_[A-Z0-9_]+$/i.test(cleanSecretInput(rawEnv))) {
      firstInvalid = {
        key,
        reason: check.reason || "Deve começar com https:// ou http://.",
      };
    }
  }
  return {
    url: "",
    matchedKey: null,
    rawUrlPresent: Boolean(firstInvalid),
    urlValid: false,
    urlProblem: firstInvalid?.reason || null,
    invalidUrlEnvVar: firstInvalid?.key || null,
  };
}

function readBestAnonEnvSecret(keys: string[]): { value: string; matchedKey: string | null } {
  let firstNonEmpty: { value: string; matchedKey: string | null } | null = null;
  for (const key of keys) {
    const raw = cleanSecretInput(process.env[key]);
    if (!raw || /^MY_[A-Z0-9_]+$/i.test(raw)) continue;
    if (!firstNonEmpty) {
      firstNonEmpty = { value: raw, matchedKey: key };
    }
    const kind = inspectSupabaseKey(raw).kind;
    if (kind === "publishable" || kind === "jwt_anon") {
      return { value: raw, matchedKey: key };
    }
  }
  return firstNonEmpty || { value: "", matchedKey: null };
}

export function getSupabaseServerConfig(): SupabaseServerConfig {
  const urlRes = resolveSupabaseUrlFromEnv(["VITE_SUPABASE_URL", "SUPABASE_URL"]);
  const anonRes = readBestAnonEnvSecret([
    "VITE_SUPABASE_ANON_KEY",
    "SUPABASE_ANON_KEY",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_PUBLISHABLE_KEY",
  ]);
  const serviceRes = readCleanEnvSecret(["SUPABASE_SERVICE_ROLE_KEY"]);
  return {
    url: urlRes.url,
    anonKey: anonRes.value.trim(),
    serviceRoleKey: serviceRes.value.trim(),
    urlEnvVar: urlRes.matchedKey,
    anonKeyEnvVar: anonRes.matchedKey,
    rawUrlPresent: urlRes.rawUrlPresent,
    urlValid: urlRes.urlValid,
    urlProblem: urlRes.urlProblem,
    invalidUrlEnvVar: urlRes.invalidUrlEnvVar,
  };
}

export function createRequestSupabaseClient(
  url: string,
  anonKey: string,
  accessToken: string
): SupabaseClient {
  const urlCheck = validateSupabaseHttpUrl(url);
  if (!urlCheck.valid) {
    throw new Error(
      `URL do Supabase inválida no servidor (${urlCheck.reason || "deve começar com https:// ou http://"}).`
    );
  }
  return createClient(urlCheck.cleaned, anonKey.trim(), {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function createAdminSupabaseClient(): SupabaseClient | null {
  const { url, urlValid, serviceRoleKey } = getSupabaseServerConfig();
  if (!urlValid || !url || !serviceRoleKey) return null;
  try {
    return createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  } catch {
    return null;
  }
}

export function invalidateSupabaseTokenCache(token?: string): void {
  if (token) {
    supabaseTokenCache.delete(token);
    inFlightTokenVerifications.delete(`${token}:0`);
    inFlightTokenVerifications.delete(`${token}:1`);
  } else {
    supabaseTokenCache.clear();
    inFlightTokenVerifications.clear();
    supabaseHealthCache = null;
    inFlightConfigProbes.clear();
  }
}

export function invalidateSupabaseConfigProbeCache(): void {
  supabaseHealthCache = null;
  inFlightConfigProbes.clear();
}

function decodeJwtPayloadObject(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const parsed = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function readJwtExpMs(token: string): number {
  const payload = decodeJwtPayloadObject(token);
  return typeof payload?.exp === "number" ? payload.exp * 1000 : 0;
}

export function extractJwtProjectRef(token: string): string | null {
  const payload = decodeJwtPayloadObject(token);
  if (!payload) return null;
  if (typeof payload.ref === "string" && payload.ref.trim()) {
    return payload.ref.trim().toLowerCase();
  }
  if (typeof payload.iss === "string" && payload.iss.trim()) {
    const iss = payload.iss.trim();
    const fromUrl = projectRefFromUrl(iss);
    if (fromUrl) return fromUrl.toLowerCase();
    try {
      const parsed = new URL(iss);
      const match = parsed.hostname.toLowerCase().match(/^([a-z0-9-]+)\.supabase\.(?:co|in)$/i);
      if (match?.[1]) return match[1].toLowerCase();
    } catch {
      // ignore invalid iss URL
    }
  }
  return null;
}

export async function getSupabaseKeyDiagnosticsWithCache(
  url: string,
  anonKey: string,
  customProbeFn?: SupabaseSettingsProbeFn
): Promise<SupabaseHealthDiag> {
  const shape = validateSupabaseConfigShape(url, anonKey);
  const signature = crypto
    .createHash("sha256")
    .update(`${shape.cleanedUrl}::${shape.cleanedKey}`, "utf8")
    .digest("hex");

  const now = Date.now();
  if (
    !customProbeFn &&
    supabaseHealthCache &&
    supabaseHealthCache.signature === signature &&
    supabaseHealthCache.expiresAt > now
  ) {
    return supabaseHealthCache.diag;
  }

  if (!customProbeFn) {
    const existingProbe = inFlightConfigProbes.get(signature);
    if (existingProbe) return existingProbe;
  }

  const runProbe = async (): Promise<SupabaseHealthDiag> => {
    const conn = customProbeFn
      ? await customProbeFn(url, anonKey, 8000)
      : await testSupabaseConnection(url, anonKey, 8000);
    const diag: SupabaseHealthDiag = {
      keyKind: conn.keyInspection.kind,
      keyRole: conn.keyInspection.role,
      keyPrefix: conn.keyInspection.maskedPrefix,
      projectRefMatchesUrl: conn.projectRefMatchesUrl,
      problems: conn.problems,
      connection: {
        status: conn.status,
        ok: conn.ok,
        httpStatus: conn.httpStatus,
        latencyMs: conn.latencyMs,
        message: conn.message,
        checkedAt: new Date().toISOString(),
      },
    };

    if (!customProbeFn) {
      supabaseHealthCache = {
        signature,
        expiresAt: Date.now() + SUPABASE_HEALTH_CACHE_TTL_MS,
        diag,
      };
    }
    return diag;
  };

  if (customProbeFn) {
    return runProbe();
  }

  const probePromise = runProbe().finally(() => {
    inFlightConfigProbes.delete(signature);
  });
  inFlightConfigProbes.set(signature, probePromise);
  return probePromise;
}

export function isSupabaseServerConfigError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
  const status = typeof obj.status === "number" ? obj.status : Number(obj.status || 0);
  const code = String(obj.code || "").toLowerCase();
  const msg = `${String(obj.message || "")} ${String(obj.details || "")}`.toLowerCase();

  if (
    code === "invalid_api_key" ||
    code === "no_api_key" ||
    /invalid api key|no api key found|apikey|api key|invalid supabaseurl|url do supabase inválida/i.test(
      msg
    )
  ) {
    return true;
  }

  if (status === 404 && code !== "user_not_found" && !/user from sub claim/i.test(msg)) {
    return true;
  }

  if (/project not found|tenant or user not found/i.test(msg)) {
    return true;
  }

  return false;
}

export function isTransientNetworkOrServerError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    details?: unknown;
    __isAuthError?: unknown;
  };
  const name = String(obj.name || "");
  const status = typeof obj.status === "number" ? obj.status : Number(obj.status || 0);
  const code = String(obj.code || "").toLowerCase();
  const msg = `${String(obj.message || "")} ${String(obj.details || "")}`.toLowerCase();

  if (name === "AuthRetryableFetchError" || name === "AbortError" || name === "TimeoutError") {
    return true;
  }
  if (status === 429 || status >= 500) {
    return true;
  }
  if (
    code === "over_request_rate_limit" ||
    code === "request_timeout" ||
    code === "etimedout" ||
    code === "econnreset" ||
    code === "econnrefused" ||
    code === "enotfound" ||
    code === "pgrst000" ||
    code === "pgrst001" ||
    code === "pgrst003"
  ) {
    return true;
  }
  if (
    /(fetch failed|failed to fetch|network|timeout|timed out|aborted|econnrefused|econnreset|etimedout|enotfound|eai_again|socket hang up|too many requests|rate limit|service unavailable|bad gateway|gateway timeout|temporarily unavailable|connection terminated|could not connect)/i.test(
      msg
    )
  ) {
    return true;
  }
  return false;
}

export function classifySupabaseGetUserError(err: unknown): {
  statusCode: 401 | 503;
  code: "SESSION_INVALID" | "SERVER_SUPABASE_CONFIG" | "AUTH_UNAVAILABLE";
  retryable: boolean;
  retryAfterSeconds?: number;
  error: string;
} {
  if (isSupabaseServerConfigError(err)) {
    return {
      statusCode: 503,
      code: "SERVER_SUPABASE_CONFIG",
      retryable: false,
      error: SERVER_SUPABASE_CONFIG_MSG,
    };
  }

  if (isTransientNetworkOrServerError(err)) {
    const obj = err as { status?: unknown };
    const status = Number(obj?.status || 0);
    const retryAfter = status === 429 ? 10 : 5;
    return {
      statusCode: 503,
      code: "AUTH_UNAVAILABLE",
      retryable: true,
      retryAfterSeconds: retryAfter,
      error: "Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.",
    };
  }

  const obj = (err || {}) as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const name = String(obj.name || "");
  const status = typeof obj.status === "number" ? obj.status : Number(obj.status || 0);
  const code = String(obj.code || "").toLowerCase();
  const msg = String(obj.message || "").toLowerCase();

  const isConfirmedInvalidJwt =
    status === 401 ||
    status === 403 ||
    name === "AuthSessionMissingError" ||
    code === "bad_jwt" ||
    code === "session_not_found" ||
    code === "user_not_found" ||
    /(invalid jwt|jwt expired|token is expired|signature is invalid|session_not_found|session from session_id claim|user from sub claim|invalid claim|auth session missing|unable to parse or verify signature)/i.test(
      msg
    );

  if (isConfirmedInvalidJwt) {
    return {
      statusCode: 401,
      code: "SESSION_INVALID",
      retryable: false,
      error: "Sessão Supabase inválida ou expirada. Faça login novamente.",
    };
  }

  return {
    statusCode: 503,
    code: "AUTH_UNAVAILABLE",
    retryable: true,
    retryAfterSeconds: 5,
    error: "Não foi possível validar sua sessão no Supabase agora. Tente novamente.",
  };
}

export interface SupabaseAuthLikeClient {
  auth: {
    getUser: (token?: string) => Promise<{
      data: { user: { id?: string; email?: string } | null };
      error: unknown;
    }>;
  };
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        maybeSingle: () => Promise<{
          data: Record<string, unknown> | null;
          error: unknown;
        }>;
      };
    };
  };
}

async function resolveInvalidSessionOnlyIfConfigOk(
  url: string,
  anonKey: string,
  invalidMessage: string,
  reason: string,
  serverProjectRef: string | null,
  jwtProjectRef: string | null,
  customProbeFn?: SupabaseSettingsProbeFn
): Promise<VerifyTokenResult> {
  try {
    const diag = await getSupabaseKeyDiagnosticsWithCache(url, anonKey, customProbeFn);
    if (diag.connection.ok) {
      console.warn("[NEXLIC Auth] Rejeição 401 SESSION_INVALID:", {
        reason,
        serverProjectRef,
        jwtProjectRef,
        settingsStatus: diag.connection.httpStatus ?? 200,
      });
      return {
        statusCode: 401,
        code: "SESSION_INVALID",
        retryable: false,
        error: invalidMessage,
        jwtProjectRef,
        serverProjectRef,
      };
    }

    const connStatus = diag.connection.status;
    const httpStatus = diag.connection.httpStatus;
    if (
      connStatus === "invalid_key" ||
      connStatus === "project_not_found" ||
      connStatus === "config_error" ||
      httpStatus === 401 ||
      httpStatus === 403 ||
      httpStatus === 404
    ) {
      console.warn("[NEXLIC Auth] Rejeição 503 SERVER_SUPABASE_CONFIG (probe /auth/v1/settings):", {
        reason,
        probeStatus: connStatus,
        httpStatus: httpStatus ?? null,
        serverProjectRef,
        jwtProjectRef,
        detail: diag.connection.message,
      });
      return {
        statusCode: 503,
        code: "SERVER_SUPABASE_CONFIG",
        retryable: false,
        error: SERVER_SUPABASE_CONFIG_MSG,
        jwtProjectRef,
        serverProjectRef,
      };
    }

    console.warn("[NEXLIC Auth] Rejeição 503 AUTH_UNAVAILABLE (probe /auth/v1/settings):", {
      reason,
      probeStatus: connStatus,
      httpStatus: httpStatus ?? null,
      serverProjectRef,
      jwtProjectRef,
      detail: diag.connection.message,
    });
    return {
      statusCode: 503,
      code: "AUTH_UNAVAILABLE",
      retryable: true,
      retryAfterSeconds: 5,
      error: "Serviço de autenticação temporariamente indisponível ao validar configuração.",
      jwtProjectRef,
      serverProjectRef,
    };
  } catch (probeErr) {
    const msg = probeErr instanceof Error ? probeErr.message : String(probeErr || "erro");
    console.warn("[NEXLIC Auth] Rejeição 503 AUTH_UNAVAILABLE (falha no probe):", {
      reason,
      serverProjectRef,
      detail: msg,
    });
    return {
      statusCode: 503,
      code: "AUTH_UNAVAILABLE",
      retryable: true,
      retryAfterSeconds: 5,
      error: "Não foi possível confirmar a configuração do Supabase no servidor.",
      jwtProjectRef,
      serverProjectRef,
    };
  }
}

export async function verifySupabaseAccessToken(
  token: string,
  skipCache = false,
  customClientFactory?: (url: string, anonKey: string, accessToken: string) => SupabaseAuthLikeClient,
  customConfigProbe?: SupabaseSettingsProbeFn
): Promise<VerifyTokenResult> {
  const sbConfig = getSupabaseServerConfig();
  const { url, anonKey } = sbConfig;
  const serverProjectRef = projectRefFromUrl(url);

  if (!sbConfig.urlValid || !url || !anonKey) {
    console.warn("[NEXLIC Auth] Rejeição 503 SERVER_SUPABASE_CONFIG (Secrets ausentes/inválidos):", {
      hasUrl: Boolean(url),
      urlValid: sbConfig.urlValid,
      invalidUrlEnvVar: sbConfig.invalidUrlEnvVar,
      hasAnonKey: Boolean(anonKey),
    });
    return {
      statusCode: 503,
      code: "SERVER_SUPABASE_CONFIG",
      retryable: false,
      error: getSupabaseConfigDiagnosticMessage(sbConfig),
      serverProjectRef,
    };
  }

  const jwtProjectRef = extractJwtProjectRef(token);
  if (
    jwtProjectRef &&
    serverProjectRef &&
    jwtProjectRef.toLowerCase() !== serverProjectRef.toLowerCase()
  ) {
    supabaseTokenCache.delete(token);
    console.warn("[NEXLIC Auth] Rejeição 409 PROJECT_MISMATCH:", {
      jwtProjectRef,
      serverProjectRef,
    });
    return {
      statusCode: 409,
      code: "PROJECT_MISMATCH",
      retryable: false,
      error: PROJECT_MISMATCH_MSG,
      jwtProjectRef,
      serverProjectRef,
    };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return resolveInvalidSessionOnlyIfConfigOk(
      url,
      anonKey,
      "Token inválido. Autentique-se com sua conta Supabase Auth.",
      "malformed_jwt_segments",
      serverProjectRef,
      jwtProjectRef,
      customConfigProbe
    );
  }

  const now = Date.now();
  const tokenExpMs = readJwtExpMs(token);
  if (tokenExpMs > 0 && tokenExpMs <= now) {
    supabaseTokenCache.delete(token);
    return resolveInvalidSessionOnlyIfConfigOk(
      url,
      anonKey,
      "Sessão Supabase expirada. Faça login novamente.",
      "jwt_exp_expired",
      serverProjectRef,
      jwtProjectRef,
      customConfigProbe
    );
  }

  const buildClient = () =>
    customClientFactory
      ? customClientFactory(url, anonKey, token)
      : createRequestSupabaseClient(url, anonKey, token);

  const tryBuildRequestClient = (): SupabaseClient | undefined => {
    if (customClientFactory) return undefined;
    try {
      return createRequestSupabaseClient(url, anonKey, token);
    } catch {
      return undefined;
    }
  };

  if (!skipCache) {
    const cached = supabaseTokenCache.get(token);
    if (
      cached &&
      now - cached.cachedAt < SUPABASE_TOKEN_CACHE_TTL_MS &&
      cached.user.exp > now
    ) {
      return {
        user: cached.user,
        supabaseClient: tryBuildRequestClient(),
        jwtProjectRef,
        serverProjectRef,
      };
    }
  }

  const flightKey = `${token}:${skipCache ? "1" : "0"}`;
  const existingFlight = !customConfigProbe ? inFlightTokenVerifications.get(flightKey) : undefined;
  if (existingFlight) {
    const sharedResult = await existingFlight;
    if (sharedResult.user && !customClientFactory) {
      return {
        ...sharedResult,
        supabaseClient: tryBuildRequestClient(),
      };
    }
    return sharedResult;
  }

  const verificationPromise: Promise<VerifyTokenResult> = (async () => {
    try {
      const supabase = buildClient();
      const requestClient = customClientFactory
        ? undefined
        : (supabase as unknown as SupabaseClient);
      const { data: userData, error: userErr } = await supabase.auth.getUser(token);
      const authUser = userData?.user;
      if (userErr) {
        const classified = classifySupabaseGetUserError(userErr);
        if (classified.code === "SERVER_SUPABASE_CONFIG") {
          console.warn("[NEXLIC Auth] Rejeição 503 SERVER_SUPABASE_CONFIG (getUser):", {
            serverProjectRef,
            jwtProjectRef,
            rawMessage: String((userErr as { message?: unknown })?.message || ""),
            rawStatus: Number((userErr as { status?: unknown })?.status || 0) || null,
          });
          return {
            ...classified,
            jwtProjectRef,
            serverProjectRef,
          };
        }

        if (classified.code === "SESSION_INVALID") {
          supabaseTokenCache.delete(token);
          return resolveInvalidSessionOnlyIfConfigOk(
            url,
            anonKey,
            classified.error,
            `getUser_rejected: ${String((userErr as { message?: unknown })?.message || "invalid_jwt")}`,
            serverProjectRef,
            jwtProjectRef,
            customConfigProbe
          );
        }

        console.warn("[NEXLIC Auth] Rejeição 503 AUTH_UNAVAILABLE (getUser):", {
          serverProjectRef,
          jwtProjectRef,
          rawMessage: String((userErr as { message?: unknown })?.message || ""),
        });
        return {
          ...classified,
          jwtProjectRef,
          serverProjectRef,
        };
      }

      if (!authUser?.id) {
        supabaseTokenCache.delete(token);
        return resolveInvalidSessionOnlyIfConfigOk(
          url,
          anonKey,
          "Sessão Supabase inválida ou expirada. Faça login novamente.",
          "getUser_empty_user",
          serverProjectRef,
          jwtProjectRef,
          customConfigProbe
        );
      }

      const uid = String(authUser.id).trim();
      const email = String(authUser.email || "").trim().toLowerCase();

      const { data: prof, error: profErr } = await supabase
        .from("perfis_usuarios")
        .select("*")
        .eq("id", uid)
        .maybeSingle();

      if (profErr) {
        if (isSupabaseServerConfigError(profErr)) {
          console.warn("[NEXLIC Auth] Rejeição 503 SERVER_SUPABASE_CONFIG (perfis_usuarios):", {
            serverProjectRef,
            jwtProjectRef,
            rawMessage: String((profErr as { message?: unknown })?.message || ""),
          });
          return {
            statusCode: 503,
            code: "SERVER_SUPABASE_CONFIG",
            retryable: false,
            error: SERVER_SUPABASE_CONFIG_MSG,
            jwtProjectRef,
            serverProjectRef,
          };
        }

        if (isTransientNetworkOrServerError(profErr)) {
          console.warn("[NEXLIC Auth] Rejeição 503 AUTH_UNAVAILABLE (perfis_usuarios transitório):", {
            serverProjectRef,
            uid,
          });
          return {
            statusCode: 503,
            code: "AUTH_UNAVAILABLE",
            retryable: true,
            retryAfterSeconds: 5,
            error: "Falha temporária ao consultar perfil em perfis_usuarios. Tente novamente.",
            jwtProjectRef,
            serverProjectRef,
          };
        }
        const profErrObj = profErr as { code?: unknown; status?: unknown; message?: unknown };
        const pgCode = String(profErrObj.code || "").trim();
        const httpStatus = Number(profErrObj.status || 0);
        if (!pgCode || httpStatus >= 500 || httpStatus === 429) {
          console.warn("[NEXLIC Auth] Rejeição 503 AUTH_UNAVAILABLE (perfis_usuarios sem pgCode):", {
            serverProjectRef,
            uid,
            httpStatus: httpStatus || null,
          });
          return {
            statusCode: 503,
            code: "AUTH_UNAVAILABLE",
            retryable: true,
            retryAfterSeconds: 5,
            error: "Falha temporária de conexão ao validar perfil no Supabase. Tente novamente.",
            jwtProjectRef,
            serverProjectRef,
          };
        }
        console.warn("[NEXLIC Auth] Rejeição 403 PROFILE_DENIED:", {
          serverProjectRef,
          uid,
          pgCode,
        });
        return {
          statusCode: 403,
          code: "PROFILE_DENIED",
          retryable: false,
          error: `Falha ao validar perfil em perfis_usuarios: ${String(profErrObj.message || pgCode)}`,
          jwtProjectRef,
          serverProjectRef,
        };
      }

      if (!prof) {
        console.warn("[NEXLIC Auth] Rejeição 403 PROFILE_NOT_FOUND:", { serverProjectRef, uid });
        return {
          statusCode: 403,
          code: "PROFILE_NOT_FOUND",
          retryable: false,
          error: "Acesso negado: usuário não cadastrado em perfis_usuarios.",
          jwtProjectRef,
          serverProjectRef,
        };
      }

      const profRecord = prof as Record<string, unknown>;
      if (profRecord.ativo !== true) {
        supabaseTokenCache.delete(token);
        console.warn("[NEXLIC Auth] Rejeição 403 PROFILE_INACTIVE:", { serverProjectRef, uid });
        return {
          statusCode: 403,
          code: "PROFILE_INACTIVE",
          retryable: false,
          error: "Acesso bloqueado: este cargo encontra-se VAGO ou inativo em perfis_usuarios.",
          jwtProjectRef,
          serverProjectRef,
        };
      }

      const rawRole = String(profRecord.role ?? profRecord.perfil ?? "")
        .trim()
        .toLowerCase();
      if (rawRole !== "admin" && rawRole !== "financeiro" && rawRole !== "tecnico") {
        console.warn("[NEXLIC Auth] Rejeição 403 PROFILE_INVALID_ROLE:", {
          serverProjectRef,
          uid,
          rawRole,
        });
        return {
          statusCode: 403,
          code: "PROFILE_INVALID_ROLE",
          retryable: false,
          error: "Perfil de acesso inválido em perfis_usuarios.",
          jwtProjectRef,
          serverProjectRef,
        };
      }

      const resolvedRole: UserRole = rawRole;
      const resolvedNome =
        String(profRecord.nome || "").trim() || email.split("@")[0] || "Usuário NEXLIC";

      const verifiedAt = Date.now();
      const cacheUntil = Math.min(
        verifiedAt + SUPABASE_TOKEN_CACHE_TTL_MS,
        tokenExpMs > verifiedAt ? tokenExpMs : verifiedAt + SUPABASE_TOKEN_CACHE_TTL_MS
      );

      const payload: TokenPayload = {
        sub: uid,
        email: String(profRecord.email || email || "").trim().toLowerCase(),
        nome: resolvedNome,
        cargo: String(profRecord.cargo || "").trim(),
        whatsapp: String(profRecord.whatsapp || "").trim(),
        role: resolvedRole,
        empresaId: profRecord.empresa_id ? String(profRecord.empresa_id) : undefined,
        exp: cacheUntil,
      };
      supabaseTokenCache.set(token, { user: payload, cachedAt: verifiedAt });
      return {
        user: payload,
        supabaseClient: requestClient,
        jwtProjectRef,
        serverProjectRef,
      };
    } catch (error) {
      if (isSupabaseServerConfigError(error)) {
        console.warn("[NEXLIC Auth] Rejeição 503 SERVER_SUPABASE_CONFIG (exception):", {
          serverProjectRef,
          jwtProjectRef,
          error: error instanceof Error ? error.message : String(error),
        });
        return {
          statusCode: 503,
          code: "SERVER_SUPABASE_CONFIG",
          retryable: false,
          error: SERVER_SUPABASE_CONFIG_MSG,
          jwtProjectRef,
          serverProjectRef,
        };
      }
      console.warn("[NEXLIC Auth] Rejeição 503 AUTH_UNAVAILABLE (exception):", {
        serverProjectRef,
        jwtProjectRef,
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        statusCode: 503,
        code: "AUTH_UNAVAILABLE",
        retryable: true,
        retryAfterSeconds: 5,
        error:
          error instanceof Error
            ? `Falha temporária ao validar token Supabase: ${error.message}`
            : "Falha temporária ao conectar com Supabase Auth.",
        jwtProjectRef,
        serverProjectRef,
      };
    } finally {
      if (!customConfigProbe) {
        inFlightTokenVerifications.delete(flightKey);
      }
    }
  })();

  if (!customConfigProbe) {
    inFlightTokenVerifications.set(flightKey, verificationPromise);
  }
  return verificationPromise;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const reqPath = `${req.baseUrl || ""}${req.path || ""}`;
  const clientProjectHeader = String(req.headers["x-supabase-project"] || "")
    .trim()
    .slice(0, 64);

  try {
    const sbConfig = getSupabaseServerConfig();
    const { url, anonKey } = sbConfig;
    const serverProjectRef = projectRefFromUrl(url);

    if (!sbConfig.urlValid || !url || !anonKey) {
      console.warn("[NEXLIC Auth] Bloqueio de rota (Secrets ausentes/inválidos):", {
        path: reqPath,
        status: 503,
        code: "SERVER_SUPABASE_CONFIG",
        urlValid: sbConfig.urlValid,
        invalidUrlEnvVar: sbConfig.invalidUrlEnvVar,
        clientProjectHeader: clientProjectHeader || null,
        serverProjectRef,
      });
      res.status(503).type("application/json").json({
        error: getSupabaseConfigDiagnosticMessage(sbConfig),
        code: "SERVER_SUPABASE_CONFIG",
        retryable: false,
        ...(sbConfig.invalidUrlEnvVar
          ? { invalidUrlEnvVar: sbConfig.invalidUrlEnvVar, urlProblem: sbConfig.urlProblem }
          : {}),
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      console.warn("[NEXLIC Auth] Bloqueio de rota (Authorization ausente):", {
        path: reqPath,
        status: 401,
        code: "SESSION_INVALID",
        clientProjectHeader: clientProjectHeader || null,
        serverProjectRef,
      });
      res.status(401).type("application/json").json({
        error: "Autenticação necessária. Envie Authorization: Bearer <access_token do Supabase>.",
        code: "SESSION_INVALID",
      });
      return;
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      console.warn("[NEXLIC Auth] Bloqueio de rota (Bearer vazio):", {
        path: reqPath,
        status: 401,
        code: "SESSION_INVALID",
        clientProjectHeader: clientProjectHeader || null,
        serverProjectRef,
      });
      res.status(401).type("application/json").json({
        error: "Token de autenticação ausente.",
        code: "SESSION_INVALID",
      });
      return;
    }

    const isSensitiveRbacRoute =
      reqPath.startsWith("/api/certificate") ||
      reqPath.startsWith("/api/auth") ||
      reqPath.startsWith("/api/nfe") ||
      reqPath.startsWith("/api/system-check");

    const verified = await verifySupabaseAccessToken(token, isSensitiveRbacRoute);
    if (verified.user) {
      req.authUser = verified.user;
      req.supabaseClient = verified.supabaseClient;
      next();
      return;
    }

    const status = verified.statusCode || 503;
    const code =
      verified.code ||
      (status === 401
        ? "SESSION_INVALID"
        : status === 409
          ? "PROJECT_MISMATCH"
          : status === 503
            ? "AUTH_UNAVAILABLE"
            : "PROFILE_DENIED");

    console.warn("[NEXLIC Auth] Bloqueio de rota /api/*:", {
      path: reqPath,
      status,
      code,
      clientProjectHeader: clientProjectHeader || null,
      jwtProjectRef: verified.jwtProjectRef ?? null,
      serverProjectRef: verified.serverProjectRef ?? serverProjectRef,
      reason: verified.error || "rejected",
    });

    if (status === 503 && verified.retryable) {
      res.setHeader("Retry-After", String(verified.retryAfterSeconds || 5));
    }
    res.status(status).type("application/json").json({
      error: verified.error || "Não foi possível validar sua sessão.",
      code,
      ...(verified.retryable ? { retryable: true } : {}),
      ...(verified.serverProjectRef ? { serverProjectRef: verified.serverProjectRef } : {}),
      ...(verified.jwtProjectRef ? { jwtProjectRef: verified.jwtProjectRef } : {}),
    });
  } catch (err) {
    if (!res.headersSent) {
      console.warn("[NEXLIC Auth] Erro inesperado em requireAuth:", {
        path: reqPath,
        clientProjectHeader: clientProjectHeader || null,
        error: err instanceof Error ? err.message : String(err),
      });
      res.setHeader("Retry-After", "5");
      res.status(503).type("application/json").json({
        error:
          err instanceof Error
            ? `Erro temporário ao validar autenticação no servidor: ${err.message}`
            : "Erro temporário ao validar autenticação no servidor.",
        code: "AUTH_UNAVAILABLE",
        retryable: true,
      });
    }
  }
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== "admin") {
    res.status(403).json({ error: "Acesso restrito ao perfil Administrador." });
    return;
  }
  next();
}

export function requireFinanceiroOrAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (
    !req.authUser ||
    (req.authUser.role !== "admin" && req.authUser.role !== "financeiro")
  ) {
    res.status(403).json({
      error: "Acesso restrito aos perfis Administrador ou Financeiro.",
    });
    return;
  }
  next();
}
