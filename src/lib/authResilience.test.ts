import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  API_RETRY_BACKOFF_MS,
  createAuthTokenManager,
  createResilientApiFetch,
  SERVICE_UNAVAILABLE_FRIENDLY_MSG,
  type AuthClientLike,
  type ForcedLogoutContext,
  type SupabaseApiIssueContext,
} from "./authResilience.ts";
import { beginLongAiCall, checkAiHealth, getLongAiCallCount } from "./safeApiFetch.ts";
import { buildIframePrintStyles } from "./printArea.ts";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

describe("authResilience (single-flight refresh, 503/401/409 handling, cooldown & headers)", () => {
  it("SERVER_SUPABASE_CONFIG (503) NAO desloga e dispara callback de configuracao", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    const configIssues: SupabaseApiIssueContext[] = [];
    let fetchCalls = 0;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: "token-v1",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => ({
          data: { session: null },
          error: null,
        }),
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => "token-v1",
      setLatestToken: () => {},
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async () => {
        fetchCalls += 1;
        return jsonResponse(503, {
          code: "SERVER_SUPABASE_CONFIG",
          error:
            "A chave do Supabase configurada no servidor é inválida. O administrador deve revisar VITE_SUPABASE_ANON_KEY nos Secrets.",
          serverProjectRef: "projserver",
        });
      },
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      onServerSupabaseConfigError: (ctx) => {
        configIssues.push(ctx);
      },
      sleepImpl: async () => {},
    });

    await assert.rejects(() => apiFetch("/api/pncp/opportunities"), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /VITE_SUPABASE_ANON_KEY/);
      return true;
    });

    assert.equal(logoutCalls.length, 0);
    assert.equal(configIssues.length, 1);
    assert.equal(configIssues[0].code, "SERVER_SUPABASE_CONFIG");
    assert.equal(fetchCalls, 1);
  });

  it("PROJECT_MISMATCH (409) NAO desloga, envia X-Supabase-Project e dispara callback de divergencia", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    const mismatchIssues: SupabaseApiIssueContext[] = [];
    let seenProjectHeader: string | null = null;
    let fetchCalls = 0;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: "token-v1",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => ({
          data: { session: null },
          error: null,
        }),
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => "token-v1",
      setLatestToken: () => {},
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async (_url, init) => {
        fetchCalls += 1;
        seenProjectHeader = new Headers(init?.headers).get("X-Supabase-Project");
        return jsonResponse(409, {
          code: "PROJECT_MISMATCH",
          error: "Seu login pertence a outro projeto Supabase do que o servidor usa.",
          serverProjectRef: "projserver",
          jwtProjectRef: "projclient",
        });
      },
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      getProjectRefHeader: () => "projclient",
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      onProjectMismatch: (ctx) => {
        mismatchIssues.push(ctx);
      },
      sleepImpl: async () => {},
    });

    await assert.rejects(() => apiFetch("/api/pncp/opportunities"), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /outro projeto Supabase/);
      return true;
    });

    assert.equal(seenProjectHeader, "projclient");
    assert.equal(logoutCalls.length, 0);
    assert.equal(mismatchIssues.length, 1);
    assert.equal(mismatchIssues[0].code, "PROJECT_MISMATCH");
    assert.equal(mismatchIssues[0].serverProjectRef, "projserver");
    assert.equal(fetchCalls, 1);
  });

  it("SESSION_INVALID respeita cooldown de 30s para evitar loop de refresh e logout", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    let refreshCalls = 0;
    let fakeNow = 100_000;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: "token-old",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => {
          refreshCalls += 1;
          return {
            data: {
              session: {
                access_token: `token-refreshed-${refreshCalls}`,
                expires_at: Math.floor(Date.now() / 1000) + 3600,
              },
            },
            error: null,
          };
        },
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => "token-old",
      setLatestToken: () => {},
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      nowFn: () => fakeNow,
      sessionInvalidCooldownMs: 30_000,
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async () => jsonResponse(401, { error: "JWT invalido", code: "SESSION_INVALID" }),
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      markSessionInvalidHandled: () => tokenManager.markSessionInvalidHandled(),
      isSessionInvalidCooldownActive: () => tokenManager.isSessionInvalidCooldownActive(),
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      sleepImpl: async () => {},
      nowFn: () => fakeNow,
      sessionInvalidCooldownMs: 30_000,
    });

    // 1st failure triggers 1 refresh and 1 logout
    const r1 = await apiFetch("/api/pncp/opportunities");
    assert.equal(r1.status, 401);
    assert.equal(refreshCalls, 1);
    assert.equal(logoutCalls.length, 1);

    // Within 30s (e.g. +10s), queued Radar calls MUST NOT refresh or logout again
    fakeNow += 10_000;
    const r2 = await apiFetch("/api/pncp/opportunities?pagina=2");
    assert.equal(r2.status, 401);
    assert.equal(refreshCalls, 1);
    assert.equal(logoutCalls.length, 1);
  });

  it("503 retryable NAO desloga, aplica backoff exponencial 3x e lanca mensagem amigavel", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    const sleepCalls: number[] = [];
    let latestToken = "token-v1";
    let fetchCalls = 0;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: latestToken,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => ({
          data: { session: null },
          error: { status: 503, message: "unexpected" },
        }),
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => latestToken,
      setLatestToken: (t) => {
        latestToken = t;
      },
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async () => {
        fetchCalls += 1;
        return jsonResponse(
          503,
          { error: "Supabase temporario", code: "AUTH_UNAVAILABLE", retryable: true },
          fetchCalls === 1 ? { "Retry-After": "2" } : {}
        );
      },
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    await assert.rejects(() => apiFetch("/api/pncp/opportunities"), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message, SERVICE_UNAVAILABLE_FRIENDLY_MSG);
      return true;
    });

    assert.equal(logoutCalls.length, 0);
    assert.equal(fetchCalls, 1 + API_RETRY_BACKOFF_MS.length);
    assert.deepEqual(sleepCalls, [2000, 1500, 3500]);
  });

  it("401 sem code SESSION_INVALID NAO desloga e retenta com backoff", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    const sleepCalls: number[] = [];
    let fetchCalls = 0;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: "token-v1",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => ({
          data: {
            session: {
              access_token: "token-v2",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
          error: null,
        }),
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => "token-v1",
      setLatestToken: () => {},
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async () => {
        fetchCalls += 1;
        return jsonResponse(401, { error: "Upstream proxy blip" });
      },
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    await assert.rejects(() => apiFetch("/api/pncp/opportunities"), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message, SERVICE_UNAVAILABLE_FRIENDLY_MSG);
      return true;
    });

    assert.equal(logoutCalls.length, 0);
    assert.equal(fetchCalls, 5);
    assert.deepEqual(sleepCalls, [500, 1500, 3500]);
  });

  it("401 com SESSION_INVALID apos refresh bem-sucedido desloga apenas uma vez", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    let fetchCalls = 0;
    let refreshCalls = 0;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: "token-old",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => {
          refreshCalls += 1;
          return {
            data: {
              session: {
                access_token: "token-refreshed",
                expires_at: Math.floor(Date.now() / 1000) + 3600,
              },
            },
            error: null,
          };
        },
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => "token-old",
      setLatestToken: () => {},
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async () => {
        fetchCalls += 1;
        return jsonResponse(401, { error: "JWT invalido", code: "SESSION_INVALID" });
      },
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      sleepImpl: async () => {},
    });

    const res = await apiFetch("/api/pncp/opportunities");
    assert.equal(res.status, 401);
    assert.equal(refreshCalls, 1);
    assert.equal(fetchCalls, 2);
    assert.equal(logoutCalls.length, 1);
    assert.equal(logoutCalls[0].reasonCode, "API_401_SESSION_INVALID");
  });

  it("20 chamadas paralelas geram apenas 1 chamada refreshSession() via single-flight + cooldown", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    let refreshCalls = 0;
    let currentToken = "token-expiring";
    let currentExpiresAt = Math.floor(Date.now() / 1000) + 10;

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: currentToken,
              expires_at: currentExpiresAt,
            },
          },
        }),
        refreshSession: async () => {
          refreshCalls += 1;
          await new Promise((r) => setTimeout(r, 20));
          currentToken = "token-fresh";
          currentExpiresAt = Math.floor(Date.now() / 1000) + 3600;
          return {
            data: {
              session: {
                access_token: currentToken,
                expires_at: currentExpiresAt,
              },
            },
            error: null,
          };
        },
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => currentToken,
      setLatestToken: (t) => {
        currentToken = t;
      },
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const apiFetch = createResilientApiFetch({
      fetchImpl: async (_url, init) => {
        const authHeader = new Headers(init?.headers).get("Authorization");
        assert.equal(authHeader, "Bearer token-fresh");
        return jsonResponse(200, { ok: true });
      },
      getApiAuthHeadersDetailed: tokenManager.getApiAuthHeadersDetailed,
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
      sleepImpl: async () => {},
    });

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, idx) => apiFetch(`/api/pncp/opportunities?pagina=${idx + 1}`))
    );

    assert.equal(refreshCalls, 1);
    assert.equal(logoutCalls.length, 0);
    assert.equal(responses.length, 20);
    for (const r of responses) {
      assert.equal(r.status, 200);
    }
  });

  it("recupera sessao sem deslogar quando refreshSession retorna Already Used mas getSession tem token novo", async () => {
    const logoutCalls: ForcedLogoutContext[] = [];
    let sessionToken = "token-old";

    const client: AuthClientLike = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              access_token: sessionToken,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
        refreshSession: async () => {
          sessionToken = "token-rotated-by-other-tab";
          return {
            data: { session: null },
            error: { status: 400, message: "Invalid Refresh Token: Already Used" },
          };
        },
      },
    };

    const tokenManager = createAuthTokenManager({
      getClient: () => client,
      getFallbackToken: () => "token-old",
      setLatestToken: () => {},
      onForceLogout: (ctx) => {
        logoutCalls.push(ctx);
      },
    });

    const result = await tokenManager.getApiAuthHeadersDetailed(true);
    assert.equal(result.headers.Authorization, "Bearer token-rotated-by-other-tab");
    assert.equal(result.sessionLostDefinitively, false);
    assert.equal(logoutCalls.length, 0);
  });
});

describe("checkAiHealth resilience & diagnostics", () => {
  it("retenta 1x em falha transitoria e reporta online quando /api/health responde", async () => {
    const originalFetch = globalThis.fetch;
    const calledUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (calledUrls.length === 1) {
        throw new Error("ECONNRESET");
      }
      return jsonResponse(200, {
        ok: true,
        aiConfigured: true,
        hasGeminiKey: true,
        hasSupabaseUrl: true,
        hasSupabaseAnonKey: true,
        missingEnvVars: [],
      });
    }) as typeof fetch;

    try {
      const status = await checkAiHealth({ retries: 1, retryDelayMs: 50 });
      assert.deepEqual(calledUrls, ["/api/health", "/api/health", "/api/health/deep"]);
      assert.equal(status.online, true);
      assert.equal(status.serverReachable, true);
      assert.equal(status.aiConfigured, true);
      assert.deepEqual(status.missingEnvVars, []);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("identifica frontend estatico sem retentar quando /api/health retorna HTML", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("<!doctype html><html><body>SPA</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    }) as typeof fetch;

    try {
      const status = await checkAiHealth({ retries: 1, retryDelayMs: 100 });
      assert.equal(calls, 1);
      assert.equal(status.online, false);
      assert.equal(status.htmlReturned, true);
      assert.match(status.message || "", /frontend estático/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("exibe missingEnvVars quando servidor Express esta online sem GEMINI_API_KEY", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      jsonResponse(200, {
        ok: true,
        aiConfigured: false,
        hasGeminiKey: false,
        hasSupabaseUrl: true,
        hasSupabaseAnonKey: true,
        missingEnvVars: ["GEMINI_API_KEY"],
      })) as typeof fetch;

    try {
      const status = await checkAiHealth({ retries: 0 });
      assert.equal(status.online, true);
      assert.equal(status.aiConfigured, false);
      assert.deepEqual(status.missingEnvVars, ["GEMINI_API_KEY"]);
      assert.match(status.message || "", /GEMINI_API_KEY/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("beginLongAiCall controla chamadas de IA longas e separa serverReachable de aiAvailable", async () => {
    const startCount = getLongAiCallCount();
    const end1 = beginLongAiCall();
    assert.equal(getLongAiCallCount(), startCount + 1);
    end1();
    end1(); // idempotente
    assert.equal(getLongAiCallCount(), startCount);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      jsonResponse(200, {
        ok: true,
        serverReachable: true,
        aiConfigured: false,
        aiAvailable: false,
        hasGeminiKey: false,
        hasSupabaseUrl: true,
        hasSupabaseAnonKey: true,
        missingEnvVars: ["GEMINI_API_KEY"],
      })) as typeof fetch;

    try {
      const status = await checkAiHealth({ retries: 0 });
      assert.equal(status.serverReachable, true);
      assert.equal(status.aiAvailable, false);
      assert.match(status.message || "", /Servidor no ar, mas IA indisponível/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("printArea multi-page A4 styles", () => {
  it("gera CSS de impressao em fluxo normal sem position fixed e com margem A4 de 15mm", () => {
    const css = buildIframePrintStyles();
    assert.match(css, /@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*15mm;/);
    assert.match(css, /break-inside:\s*avoid/);
    assert.doesNotMatch(css, /position:\s*fixed/i);
  });
});
