export const REFRESH_COOLDOWN_MS = 5000;
export const SESSION_INVALID_COOLDOWN_MS = 30_000;
export const API_RETRY_BACKOFF_MS = [500, 1500, 3500] as const;
export const SERVICE_UNAVAILABLE_FRIENDLY_MSG =
  "Serviço temporariamente indisponível. Tente novamente.";

export interface ForcedLogoutContext {
  reasonCode: string;
  status?: number;
  url?: string;
  message: string;
}

export interface SupabaseApiIssueContext {
  code: "SERVER_SUPABASE_CONFIG" | "PROJECT_MISMATCH";
  status: number;
  url?: string;
  message: string;
  serverProjectRef?: string | null;
  jwtProjectRef?: string | null;
}

export interface SessionLike {
  access_token: string;
  expires_at?: number | null;
}

export interface AuthClientLike {
  auth: {
    getSession: () => Promise<{
      data: { session: SessionLike | null };
      error?: unknown;
    }>;
    refreshSession: () => Promise<{
      data: { session: SessionLike | null };
      error?: unknown;
    }>;
  };
}

export function classifyRefreshError(error: unknown): {
  definitive: boolean;
  isAlreadyUsed: boolean;
  reasonCode: string;
} {
  if (!error) {
    return { definitive: false, isAlreadyUsed: false, reasonCode: "REFRESH_UNKNOWN" };
  }
  const obj = error as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const name = String(obj.name || "");
  const status = typeof obj.status === "number" ? obj.status : Number(obj.status || 0);
  const code = String(obj.code || "").toLowerCase();
  const msg = String(obj.message || "").toLowerCase();

  if (
    name === "AuthRetryableFetchError" ||
    name === "AbortError" ||
    name === "TimeoutError" ||
    status === 429 ||
    status >= 500 ||
    /(fetch failed|failed to fetch|network|timeout|timed out|aborted|econnrefused|econnreset|etimedout|rate limit|too many requests|service unavailable|bad gateway|gateway timeout|invalid api key|apikey)/i.test(
      msg
    )
  ) {
    return { definitive: false, isAlreadyUsed: false, reasonCode: "REFRESH_TRANSIENT" };
  }

  const isAlreadyUsed = /already used/i.test(msg);
  const isDefinitiveMsg =
    code === "refresh_token_not_found" ||
    code === "invalid_grant" ||
    /refresh_token_not_found|invalid_grant|invalid refresh token|already used/i.test(msg);

  if (isDefinitiveMsg || status === 400 || status === 401) {
    return {
      definitive: true,
      isAlreadyUsed,
      reasonCode: isAlreadyUsed
        ? "REFRESH_TOKEN_ALREADY_USED"
        : code === "refresh_token_not_found"
          ? "REFRESH_TOKEN_NOT_FOUND"
          : "REFRESH_TOKEN_INVALID",
    };
  }

  return { definitive: false, isAlreadyUsed: false, reasonCode: "REFRESH_TRANSIENT" };
}

export function parseRetryAfterMs(
  rawHeader: string | null | undefined,
  fallbackMs = 0,
  maxMs = 30_000
): number {
  const clean = String(rawHeader || "").trim();
  if (!clean) return fallbackMs;
  const numeric = Number(clean);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.min(maxMs, Math.round(numeric * 1000));
  }
  const parsedDate = Date.parse(clean);
  if (!Number.isNaN(parsedDate)) {
    const diff = parsedDate - Date.now();
    if (diff > 0) return Math.min(maxMs, diff);
  }
  return fallbackMs;
}

export function defaultSleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      if (signal && onAbort) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

export interface AuthTokenManagerOptions {
  getClient: () => AuthClientLike | null;
  getFallbackToken: () => string;
  setLatestToken: (token: string) => void;
  onMissingClient?: (ctx: ForcedLogoutContext) => void;
  onForceLogout: (ctx: ForcedLogoutContext) => void | Promise<void>;
  nowFn?: () => number;
  cooldownMs?: number;
  sessionInvalidCooldownMs?: number;
}

export interface GetAuthHeadersResult {
  headers: Record<string, string>;
  didRefresh: boolean;
  sessionLostDefinitively: boolean;
  inCooldown?: boolean;
}

export function createAuthTokenManager(opts: AuthTokenManagerOptions) {
  let inFlightRefresh: Promise<{
    token: string | null;
    didRefresh: boolean;
    sessionLostDefinitively: boolean;
    reasonCode?: string;
  }> | null = null;
  let lastRefreshSuccessAt = 0;
  let lastSessionInvalidHandledAt = 0;

  const nowFn = opts.nowFn || (() => Date.now());
  const cooldownMs = opts.cooldownMs ?? REFRESH_COOLDOWN_MS;
  const sessionInvalidCooldownMs =
    opts.sessionInvalidCooldownMs ?? SESSION_INVALID_COOLDOWN_MS;

  const isSessionInvalidCooldownActive = (): boolean =>
    lastSessionInvalidHandledAt > 0 &&
    nowFn() - lastSessionInvalidHandledAt < sessionInvalidCooldownMs;

  const markSessionInvalidHandled = (): void => {
    lastSessionInvalidHandledAt = nowFn();
  };

  const resetAllCooldowns = (): void => {
    lastRefreshSuccessAt = 0;
    lastSessionInvalidHandledAt = 0;
  };

  const isSessionTokenUsable = (session: SessionLike | null | undefined, bufferMs = 0): boolean => {
    if (!session?.access_token) return false;
    if (typeof session.expires_at === "number" && session.expires_at > 0) {
      return session.expires_at * 1000 > nowFn() + bufferMs;
    }
    return true;
  };

  const runSingleFlightRefresh = async (
    client: AuthClientLike,
    previousToken: string
  ): Promise<{
    token: string | null;
    didRefresh: boolean;
    sessionLostDefinitively: boolean;
    reasonCode?: string;
  }> => {
    if (isSessionInvalidCooldownActive()) {
      return {
        token: null,
        didRefresh: false,
        sessionLostDefinitively: true,
        reasonCode: "SESSION_INVALID_COOLDOWN",
      };
    }

    const now = nowFn();
    if (lastRefreshSuccessAt > 0 && now - lastRefreshSuccessAt < cooldownMs) {
      try {
        const latest = await client.auth.getSession();
        const latestSession = latest.data.session;
        if (latestSession?.access_token && isSessionTokenUsable(latestSession, 0)) {
          opts.setLatestToken(latestSession.access_token);
          return {
            token: latestSession.access_token,
            didRefresh: false,
            sessionLostDefinitively: false,
          };
        }
      } catch {
        if (previousToken) {
          return { token: previousToken, didRefresh: false, sessionLostDefinitively: false };
        }
      }
    }

    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    inFlightRefresh = (async () => {
      try {
        const refreshed = await client.auth.refreshSession();
        if (!refreshed.error && refreshed.data.session?.access_token) {
          lastRefreshSuccessAt = nowFn();
          const newToken = refreshed.data.session.access_token;
          opts.setLatestToken(newToken);
          return {
            token: newToken,
            didRefresh: true,
            sessionLostDefinitively: false,
          };
        }

        const classified = classifyRefreshError(refreshed.error);

        // Always re-read getSession() before giving up (handles "Already Used" token rotation across tabs/calls)
        try {
          const reread = await client.auth.getSession();
          const rereadSession = reread.data.session;
          if (
            rereadSession?.access_token &&
            isSessionTokenUsable(rereadSession, 0) &&
            (rereadSession.access_token !== previousToken || !classified.definitive)
          ) {
            opts.setLatestToken(rereadSession.access_token);
            if (rereadSession.access_token !== previousToken) {
              lastRefreshSuccessAt = nowFn();
            }
            return {
              token: rereadSession.access_token,
              didRefresh: rereadSession.access_token !== previousToken,
              sessionLostDefinitively: false,
            };
          }
        } catch {
          // ignore reread failure
        }

        if (classified.definitive) {
          return {
            token: null,
            didRefresh: false,
            sessionLostDefinitively: true,
            reasonCode: classified.reasonCode,
          };
        }

        // Transient error (429 / 5xx / network): preserve existing token and session!
        const preserved = previousToken || opts.getFallbackToken() || null;
        return {
          token: preserved,
          didRefresh: false,
          sessionLostDefinitively: false,
          reasonCode: classified.reasonCode,
        };
      } catch (err) {
        const classified = classifyRefreshError(err);
        if (!classified.definitive) {
          return {
            token: previousToken || opts.getFallbackToken() || null,
            didRefresh: false,
            sessionLostDefinitively: false,
            reasonCode: classified.reasonCode,
          };
        }
        return {
          token: null,
          didRefresh: false,
          sessionLostDefinitively: true,
          reasonCode: classified.reasonCode,
        };
      } finally {
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  };

  const getApiAuthHeadersDetailed = async (
    forceRefresh = false,
    options?: { skipForceLogout?: boolean; sourceUrl?: string }
  ): Promise<GetAuthHeadersResult> => {
    const skipForceLogout = Boolean(options?.skipForceLogout);
    const client = opts.getClient();
    if (!client) {
      if (!skipForceLogout) {
        opts.onMissingClient?.({
          reasonCode: "SUPABASE_CLIENT_MISSING",
          url: options?.sourceUrl,
          message: "Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets",
        });
      }
      return { headers: {}, didRefresh: false, sessionLostDefinitively: false };
    }

    if (!skipForceLogout && isSessionInvalidCooldownActive()) {
      const existingFallback = opts.getFallbackToken();
      if (existingFallback && !forceRefresh) {
        return {
          headers: { Authorization: `Bearer ${existingFallback}` },
          didRefresh: false,
          sessionLostDefinitively: false,
          inCooldown: true,
        };
      }
      return {
        headers: {},
        didRefresh: false,
        sessionLostDefinitively: true,
        inCooldown: true,
      };
    }

    let currentSession: SessionLike | null = null;
    try {
      const { data } = await client.auth.getSession();
      currentSession = data.session;
    } catch {
      const fallback = opts.getFallbackToken();
      if (fallback) {
        return {
          headers: { Authorization: `Bearer ${fallback}` },
          didRefresh: false,
          sessionLostDefinitively: false,
        };
      }
    }

    const existingToken = currentSession?.access_token || opts.getFallbackToken() || "";
    const expiresSoon =
      !currentSession?.access_token ||
      (typeof currentSession.expires_at === "number" &&
        currentSession.expires_at > 0 &&
        currentSession.expires_at * 1000 <= nowFn() + 60_000);

    if (forceRefresh || expiresSoon) {
      const result = await runSingleFlightRefresh(client, existingToken);
      if (result.token) {
        const hdrs = { Authorization: `Bearer ${result.token}` };
        opts.setLatestToken(result.token);
        return {
          headers: hdrs,
          didRefresh: result.didRefresh,
          sessionLostDefinitively: false,
        };
      }
      if (result.sessionLostDefinitively) {
        if (!skipForceLogout && !isSessionInvalidCooldownActive()) {
          markSessionInvalidHandled();
          await opts.onForceLogout({
            reasonCode: result.reasonCode || "REFRESH_TOKEN_INVALID",
            status: 401,
            url: options?.sourceUrl,
            message: "Sua sessão expirou ou não foi iniciada. Faça login novamente no Supabase.",
          });
        }
        return { headers: {}, didRefresh: false, sessionLostDefinitively: true };
      }
    }

    if (existingToken) {
      opts.setLatestToken(existingToken);
      return {
        headers: { Authorization: `Bearer ${existingToken}` },
        didRefresh: false,
        sessionLostDefinitively: false,
      };
    }

    if (!skipForceLogout && !isSessionInvalidCooldownActive()) {
      markSessionInvalidHandled();
      await opts.onForceLogout({
        reasonCode: "NO_ACTIVE_SESSION",
        status: 401,
        url: options?.sourceUrl,
        message: "Sua sessão expirou ou não foi iniciada. Faça login novamente no Supabase.",
      });
    }
    return { headers: {}, didRefresh: false, sessionLostDefinitively: true };
  };

  return {
    getApiAuthHeadersDetailed,
    markSessionInvalidHandled,
    isSessionInvalidCooldownActive,
    resetAllCooldowns,
    resetCooldownForTests: resetAllCooldowns,
  };
}

export interface ResilientApiFetchDeps {
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;
  getApiAuthHeadersDetailed: (
    forceRefresh?: boolean,
    options?: { skipForceLogout?: boolean; sourceUrl?: string }
  ) => Promise<GetAuthHeadersResult>;
  onForceLogout: (ctx: ForcedLogoutContext) => void | Promise<void>;
  onServerSupabaseConfigError?: (ctx: SupabaseApiIssueContext) => void;
  onProjectMismatch?: (ctx: SupabaseApiIssueContext) => void;
  onServerMissingSecrets?: () => void;
  getProjectRefHeader?: () => string | null;
  sleepImpl?: (ms: number, signal?: AbortSignal | null) => Promise<void>;
  nowFn?: () => number;
  sessionInvalidCooldownMs?: number;
  markSessionInvalidHandled?: () => void;
  isSessionInvalidCooldownActive?: () => boolean;
}

interface ParsedApiErrorMeta {
  code?: string;
  retryable?: boolean;
  error?: string;
  serverProjectRef?: string | null;
  jwtProjectRef?: string | null;
}

async function readResponseErrorMeta(response: Response): Promise<ParsedApiErrorMeta> {
  try {
    const cloned = response.clone();
    const contentType = String(cloned.headers?.get?.("content-type") || "").toLowerCase();
    if (!contentType.includes("application/json")) return {};
    const body = (await cloned.json()) as {
      code?: unknown;
      retryable?: unknown;
      error?: unknown;
      serverProjectRef?: unknown;
      jwtProjectRef?: unknown;
    };
    return {
      code: typeof body?.code === "string" ? body.code : undefined,
      retryable: body?.retryable === true,
      error: typeof body?.error === "string" ? body.error : undefined,
      serverProjectRef:
        typeof body?.serverProjectRef === "string" ? body.serverProjectRef : undefined,
      jwtProjectRef: typeof body?.jwtProjectRef === "string" ? body.jwtProjectRef : undefined,
    };
  } catch {
    return {};
  }
}

export function createResilientApiFetch(deps: ResilientApiFetchDeps) {
  const sleep = deps.sleepImpl || defaultSleepWithAbort;
  const nowFn = deps.nowFn || (() => Date.now());
  const sessionInvalidCooldownMs =
    deps.sessionInvalidCooldownMs ?? SESSION_INVALID_COOLDOWN_MS;
  let localLastSessionInvalidAt = 0;

  const isCooldownActive = (): boolean => {
    if (deps.isSessionInvalidCooldownActive?.()) return true;
    return (
      localLastSessionInvalidAt > 0 &&
      nowFn() - localLastSessionInvalidAt < sessionInvalidCooldownMs
    );
  };

  const markCooldown = (): void => {
    localLastSessionInvalidAt = nowFn();
    deps.markSessionInvalidHandled?.();
  };

  const resetSessionInvalidCooldown = (): void => {
    localLastSessionInvalidAt = 0;
  };

  const apiFetchFn = async function resilientApiFetch(
    input: string,
    init: RequestInit & { skipForceLogoutOn401?: boolean } = {},
    skipForceLogout = false
  ): Promise<Response> {
    const initialAuth = await deps.getApiAuthHeadersDetailed(false, {
      skipForceLogout,
      sourceUrl: input,
    });
    if (!initialAuth.headers.Authorization) {
      throw new Error("Sessão Supabase necessária. Faça login novamente.");
    }

    const withAuthHeaders = (bearer: string): Headers => {
      const merged = new Headers(init.headers || {});
      merged.set("Authorization", bearer);
      const projectRef = deps.getProjectRefHeader?.();
      if (projectRef && !merged.has("X-Supabase-Project")) {
        merged.set("X-Supabase-Project", projectRef);
      }
      return merged;
    };

    const doFetch = (bearer: string) =>
      deps.fetchImpl(input, {
        ...init,
        headers: withAuthHeaders(bearer),
      });

    let activeBearer = initialAuth.headers.Authorization;
    let refreshedInThisCall = false;

    class NonRetryableAuthConfigError extends Error {
      constructor(message: string) {
        super(message);
        this.name = "NonRetryableAuthConfigError";
      }
    }

    const handleNonLogoutConfigIssue = async (res: Response): Promise<boolean> => {
      if (res.status === 503) {
        const meta = await readResponseErrorMeta(res);
        if (meta.code === "SERVER_SUPABASE_CONFIG") {
          const msg =
            meta.error ||
            "A chave do Supabase configurada no servidor é inválida. O administrador deve revisar VITE_SUPABASE_ANON_KEY nos Secrets.";
          deps.onServerSupabaseConfigError?.({
            code: "SERVER_SUPABASE_CONFIG",
            status: 503,
            url: input,
            message: msg,
            serverProjectRef: meta.serverProjectRef,
            jwtProjectRef: meta.jwtProjectRef,
          });
          if (msg.includes("VITE_SUPABASE_URL") || msg.includes("VITE_SUPABASE_ANON_KEY")) {
            deps.onServerMissingSecrets?.();
          }
          throw new NonRetryableAuthConfigError(msg);
        }
        if (
          meta.error &&
          (meta.error.includes("VITE_SUPABASE_URL") || meta.error.includes("VITE_SUPABASE_ANON_KEY"))
        ) {
          deps.onServerMissingSecrets?.();
        }
      }

      if (res.status === 409) {
        const meta = await readResponseErrorMeta(res);
        if (meta.code === "PROJECT_MISMATCH") {
          const msg =
            meta.error ||
            "Seu login pertence a outro projeto Supabase do que o servidor usa. Entre novamente depois que o administrador alinhar URL e chave.";
          deps.onProjectMismatch?.({
            code: "PROJECT_MISMATCH",
            status: 409,
            url: input,
            message: msg,
            serverProjectRef: meta.serverProjectRef,
            jwtProjectRef: meta.jwtProjectRef,
          });
          throw new NonRetryableAuthConfigError(msg);
        }
      }
      return false;
    };

    const executeAttempt = async (): Promise<Response> => {
      let response = await doFetch(activeBearer);

      if (response.status === 503 || response.status === 409) {
        await handleNonLogoutConfigIssue(response);
      }

      if (response.status === 401 && !skipForceLogout && !refreshedInThisCall) {
        const initialMeta = await readResponseErrorMeta(response);
        if (initialMeta.code === "SESSION_INVALID" && isCooldownActive()) {
          return response;
        }

        const refreshed = await deps.getApiAuthHeadersDetailed(true, {
          skipForceLogout,
          sourceUrl: input,
        });
        refreshedInThisCall = true;
        if (!refreshed.headers.Authorization) {
          if (refreshed.sessionLostDefinitively) {
            return response;
          }
          throw new Error(SERVICE_UNAVAILABLE_FRIENDLY_MSG);
        }
        activeBearer = refreshed.headers.Authorization;
        response = await doFetch(activeBearer);

        if (response.status === 503 || response.status === 409) {
          await handleNonLogoutConfigIssue(response);
        }

        if (response.status === 401) {
          const meta = await readResponseErrorMeta(response);
          if ((refreshed.didRefresh || initialAuth.didRefresh) && meta.code === "SESSION_INVALID") {
            if (!isCooldownActive()) {
              markCooldown();
              await deps.onForceLogout({
                reasonCode: "API_401_SESSION_INVALID",
                status: 401,
                url: input,
                message:
                  meta.error || "Sessão Supabase expirada ou inválida. Faça login novamente.",
              });
            }
            return response;
          }
        }
      }

      return response;
    };

    const isRetryableHttpStatus = async (res: Response): Promise<boolean> => {
      if (skipForceLogout) return false;
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        return true;
      }
      if (res.status === 401) {
        const meta = await readResponseErrorMeta(res);
        if (meta.code === "SESSION_INVALID" && isCooldownActive()) {
          return false;
        }
        return meta.code !== "SESSION_INVALID" || !refreshedInThisCall;
      }
      return false;
    };

    for (let attempt = 0; attempt <= API_RETRY_BACKOFF_MS.length; attempt += 1) {
      let response: Response;
      try {
        response = await executeAttempt();
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        if (init.signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        if (err instanceof NonRetryableAuthConfigError) {
          throw err;
        }
        if (attempt < API_RETRY_BACKOFF_MS.length && !skipForceLogout) {
          await sleep(API_RETRY_BACKOFF_MS[attempt], init.signal);
          continue;
        }
        throw err instanceof Error ? err : new Error(SERVICE_UNAVAILABLE_FRIENDLY_MSG);
      }

      if (response.status === 401 && !skipForceLogout) {
        const meta = await readResponseErrorMeta(response);
        if (meta.code === "SESSION_INVALID" && (refreshedInThisCall || isCooldownActive())) {
          return response;
        }
      }

      if (await isRetryableHttpStatus(response)) {
        if (attempt < API_RETRY_BACKOFF_MS.length) {
          const retryAfterMs = parseRetryAfterMs(response.headers?.get?.("retry-after"), 0);
          const delayMs = Math.max(API_RETRY_BACKOFF_MS[attempt], retryAfterMs);
          await sleep(delayMs, init.signal);
          continue;
        }
        throw new Error(SERVICE_UNAVAILABLE_FRIENDLY_MSG);
      }

      return response;
    }

    throw new Error(SERVICE_UNAVAILABLE_FRIENDLY_MSG);
  };

  return Object.assign(apiFetchFn, { resetSessionInvalidCooldown });
}
