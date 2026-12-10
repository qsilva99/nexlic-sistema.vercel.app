import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import {
  invalidateSupabaseTokenCache,
  verifySupabaseAccessToken,
  type SupabaseAuthLikeClient,
  type SupabaseSettingsProbeFn,
} from "./auth.ts";
import { mapUpstreamErrorToProxyResponse, UpstreamHttpError } from "../routes/pncp.ts";
import {
  AiModelError,
  generateModelWithTimeoutAndFallback,
  parseModelJson,
  probeGeminiHealthWithCache,
  resetGeminiRuntimeCachesForTest,
  validatePdfBase64Payload,
} from "../services/gemini.ts";
import {
  createOfferAnalysisJob,
  getOfferAnalysisJobForUser,
  resetOfferAnalyzerJobsForTest,
} from "../services/offerAnalyzerJobs.ts";
import { splitTextIntoBlocks } from "../services/pdfExtractor.ts";
import {
  matchesUasgNormalized,
  mergeAndRankUasgResults,
  normalizeUasgCode,
} from "../services/pncp.ts";

function makeJwtToken(
  expOffsetSeconds = 3600,
  uniqueTag = "",
  extraPayload: Record<string, unknown> = {}
): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: "user-123",
      email: "operador@nexlic.test",
      ref: "exampleproj",
      exp: Math.floor(Date.now() / 1000) + expOffsetSeconds,
      tag: uniqueTag,
      ...extraPayload,
    })
  ).toString("base64url");
  return `${header}.${payload}.sig${uniqueTag}`;
}

const okSettingsProbe: SupabaseSettingsProbeFn = async () => ({
  status: "ok",
  ok: true,
  httpStatus: 200,
  latencyMs: 12,
  message: "OK",
  problems: [],
  keyInspection: {
    kind: "publishable",
    role: "publishable",
    ref: "exampleproj",
    maskedPrefix: "sb_publishable_test...",
    isSecret: false,
  },
  projectRefMatchesUrl: true,
});

const invalidKeySettingsProbe: SupabaseSettingsProbeFn = async () => ({
  status: "invalid_key",
  ok: false,
  httpStatus: 401,
  latencyMs: 15,
  message: "Invalid API key",
  problems: ["Invalid API key"],
  keyInspection: {
    kind: "publishable",
    role: "publishable",
    ref: "exampleproj",
    maskedPrefix: "sb_publishable_bad...",
    isSecret: false,
  },
  projectRefMatchesUrl: true,
});

describe("verifySupabaseAccessToken & PNCP proxy error mapping", () => {
  const origUrl = process.env.VITE_SUPABASE_URL;
  const origAnon = process.env.VITE_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.VITE_SUPABASE_URL = "https://exampleproj.supabase.co";
    process.env.VITE_SUPABASE_ANON_KEY = "sb_publishable_test_key_123456";
    invalidateSupabaseTokenCache();
  });

  after(() => {
    if (origUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = origUrl;
    if (origAnon === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = origAnon;
    invalidateSupabaseTokenCache();
  });

  it("retorna 503 SERVER_SUPABASE_CONFIG quando getUser falha com Invalid API key ou 404 do projeto", async () => {
    const configErrors = [
      { name: "AuthApiError", status: 401, message: "Invalid API key" },
      { name: "AuthApiError", status: 401, message: "No API key found in request (apikey)" },
      { name: "AuthApiError", status: 404, message: "Project not found" },
    ];

    for (let i = 0; i < configErrors.length; i += 1) {
      const token = makeJwtToken(3600, `cfg-err-${i}`);
      const mockClient: SupabaseAuthLikeClient = {
        auth: {
          getUser: async () => ({ data: { user: null }, error: configErrors[i] }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      };

      const res = await verifySupabaseAccessToken(token, false, () => mockClient, okSettingsProbe);
      assert.equal(res.statusCode, 503);
      assert.equal(res.code, "SERVER_SUPABASE_CONFIG");
      assert.equal(res.retryable, false);
    }
  });

  it("retorna 409 PROJECT_MISMATCH quando o ref ou iss do JWT difere da VITE_SUPABASE_URL do servidor", async () => {
    const tokenByRef = makeJwtToken(3600, "mismatch-ref", { ref: "outroprojeto123" });
    const resRef = await verifySupabaseAccessToken(tokenByRef, false);
    assert.equal(resRef.statusCode, 409);
    assert.equal(resRef.code, "PROJECT_MISMATCH");

    const tokenByIss = makeJwtToken(3600, "mismatch-iss", {
      ref: undefined,
      iss: "https://clientxproj999.supabase.co/auth/v1",
    });
    const resIss = await verifySupabaseAccessToken(tokenByIss, false);
    assert.equal(resIss.statusCode, 409);
    assert.equal(resIss.code, "PROJECT_MISMATCH");
  });

  it("retorna 503 SERVER_SUPABASE_CONFIG em vez de 401 se o teste de /auth/v1/settings falhar com chave invalida", async () => {
    const expiredToken = makeJwtToken(-120, "expired-bad-server-key");
    const res = await verifySupabaseAccessToken(
      expiredToken,
      false,
      undefined,
      invalidKeySettingsProbe
    );
    assert.equal(res.statusCode, 503);
    assert.equal(res.code, "SERVER_SUPABASE_CONFIG");
  });

  it("retorna 503 AUTH_UNAVAILABLE retryable quando Supabase auth responde 429/5xx/AuthRetryableFetchError", async () => {
    const transientErrors = [
      { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
      { name: "AuthApiError", status: 429, message: "Too many requests" },
      { name: "AuthApiError", status: 503, message: "Service unavailable" },
    ];

    for (let i = 0; i < transientErrors.length; i += 1) {
      const token = makeJwtToken(3600, `transient-${i}`);
      const mockClient: SupabaseAuthLikeClient = {
        auth: {
          getUser: async () => ({ data: { user: null }, error: transientErrors[i] }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      };

      const res = await verifySupabaseAccessToken(token, false, () => mockClient, okSettingsProbe);
      assert.equal(res.statusCode, 503);
      assert.equal(res.code, "AUTH_UNAVAILABLE");
      assert.equal(res.retryable, true);
      assert.ok((res.retryAfterSeconds ?? 0) >= 5);
      assert.equal(res.user, undefined);
    }
  });

  it("retorna 503 AUTH_UNAVAILABLE quando consulta a perfis_usuarios falha por rede ou 5xx", async () => {
    const token = makeJwtToken(3600, "profile-5xx");
    const mockClient: SupabaseAuthLikeClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: "user-123", email: "operador@nexlic.test" } },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { status: 502, message: "Bad Gateway" },
            }),
          }),
        }),
      }),
    };

    const res = await verifySupabaseAccessToken(token, false, () => mockClient, okSettingsProbe);
    assert.equal(res.statusCode, 503);
    assert.equal(res.code, "AUTH_UNAVAILABLE");
    assert.equal(res.retryable, true);
  });

  it("retorna 403 apenas quando o perfil nao existe ou esta inativo", async () => {
    const tokenMissing = makeJwtToken(3600, "profile-missing");
    const missingClient: SupabaseAuthLikeClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: "user-123", email: "operador@nexlic.test" } },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    };
    const resMissing = await verifySupabaseAccessToken(
      tokenMissing,
      false,
      () => missingClient,
      okSettingsProbe
    );
    assert.equal(resMissing.statusCode, 403);
    assert.equal(resMissing.code, "PROFILE_NOT_FOUND");

    const tokenInactive = makeJwtToken(3600, "profile-inactive");
    const inactiveClient: SupabaseAuthLikeClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: "user-123", email: "operador@nexlic.test" } },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: "user-123", role: "admin", ativo: false },
              error: null,
            }),
          }),
        }),
      }),
    };
    const resInactive = await verifySupabaseAccessToken(
      tokenInactive,
      false,
      () => inactiveClient,
      okSettingsProbe
    );
    assert.equal(resInactive.statusCode, 403);
    assert.equal(resInactive.code, "PROFILE_INACTIVE");
  });

  it("retorna 401 SESSION_INVALID somente quando token e invalido/expirado E /auth/v1/settings responde 200", async () => {
    const expiredToken = makeJwtToken(-120, "expired");
    const resExpired = await verifySupabaseAccessToken(
      expiredToken,
      false,
      undefined,
      okSettingsProbe
    );
    assert.equal(resExpired.statusCode, 401);
    assert.equal(resExpired.code, "SESSION_INVALID");

    const invalidToken = makeJwtToken(3600, "bad-jwt");
    const invalidClient: SupabaseAuthLikeClient = {
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: { name: "AuthApiError", status: 401, message: "invalid JWT: signature is invalid" },
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    };
    const resInvalid = await verifySupabaseAccessToken(
      invalidToken,
      false,
      () => invalidClient,
      okSettingsProbe
    );
    assert.equal(resInvalid.statusCode, 401);
    assert.equal(resInvalid.code, "SESSION_INVALID");
    assert.equal(resInvalid.retryable, false);
  });

  it("deduplica 20 validacoes paralelas do mesmo token com apenas 1 chamada a getUser", async () => {
    const token = makeJwtToken(3600, "parallel-20");
    let getUserCalls = 0;
    let profileCalls = 0;

    const mockClient: SupabaseAuthLikeClient = {
      auth: {
        getUser: async () => {
          getUserCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return {
            data: { user: { id: "user-123", email: "operador@nexlic.test" } },
            error: null,
          };
        },
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              profileCalls += 1;
              return {
                data: {
                  id: "user-123",
                  email: "operador@nexlic.test",
                  nome: "Operador Teste",
                  role: "admin",
                  ativo: true,
                },
                error: null,
              };
            },
          }),
        }),
      }),
    };

    const results = await Promise.all(
      Array.from({ length: 20 }, () => verifySupabaseAccessToken(token, false, () => mockClient))
    );

    assert.equal(getUserCalls, 1);
    assert.equal(profileCalls, 1);
    for (const r of results) {
      assert.equal(r.user?.sub, "user-123");
      assert.equal(r.user?.role, "admin");
    }

    const cachedResult = await verifySupabaseAccessToken(token, false, () => mockClient);
    assert.equal(getUserCalls, 1);
    assert.equal(cachedResult.user?.sub, "user-123");
  });

  it("mapeia status upstream do PNCP sem nunca repassar 401/403 ao cliente", () => {
    const mapped401 = mapUpstreamErrorToProxyResponse(new UpstreamHttpError("Unauthorized", 401), "PNCP");
    assert.equal(mapped401.status, 502);
    assert.equal(mapped401.code, "UPSTREAM_DENIED");

    const mapped403 = mapUpstreamErrorToProxyResponse(new UpstreamHttpError("Forbidden", 403), "PNCP");
    assert.equal(mapped403.status, 502);
    assert.equal(mapped403.code, "UPSTREAM_DENIED");

    const mapped404 = mapUpstreamErrorToProxyResponse(new UpstreamHttpError("Not found", 404), "PNCP");
    assert.equal(mapped404.status, 404);

    const mapped429 = mapUpstreamErrorToProxyResponse(
      new UpstreamHttpError("Rate limit", 429, { retryAfterSeconds: 12 }),
      "PNCP"
    );
    assert.equal(mapped429.status, 429);
    assert.equal(mapped429.code, "UPSTREAM_RATE_LIMITED");
    assert.equal(mapped429.retryAfterSeconds, 12);

    const mapped500 = mapUpstreamErrorToProxyResponse(new UpstreamHttpError("Server err", 500), "PNCP");
    assert.equal(mapped500.status, 502);
    assert.equal(mapped500.code, "UPSTREAM_ERROR");

    const mappedTimeout = mapUpstreamErrorToProxyResponse(
      Object.assign(new Error("The operation was aborted"), { name: "AbortError" }),
      "PNCP"
    );
    assert.equal(mappedTimeout.status, 504);
    assert.equal(mappedTimeout.code, "UPSTREAM_TIMEOUT");
  });

  it("valida URL HTTP/HTTPS do Supabase antes de createClient e retorna 503 estruturado se invalida", async () => {
    const {
      getSupabaseServerConfig,
      validateSupabaseHttpUrl,
    } = await import("./auth.ts");

    assert.equal(validateSupabaseHttpUrl("  https://abc.supabase.co/  ").valid, true);
    assert.equal(validateSupabaseHttpUrl("http://localhost:54321").valid, true);
    assert.equal(validateSupabaseHttpUrl("abc.supabase.co").valid, false);
    assert.equal(validateSupabaseHttpUrl("sb_publishable_123456").valid, false);

    const prevSupaUrl = process.env.SUPABASE_URL;
    try {
      delete process.env.VITE_SUPABASE_URL;
      process.env.SUPABASE_URL = "sem-protocolo.supabase.co";
      const badCfg = getSupabaseServerConfig();
      assert.equal(badCfg.urlValid, false);
      assert.equal(badCfg.url, "");
      assert.equal(badCfg.invalidUrlEnvVar, "SUPABASE_URL");

      const token = makeJwtToken(3600, "invalid-url-test");
      const res = await verifySupabaseAccessToken(token, false);
      assert.equal(res.statusCode, 503);
      assert.equal(res.code, "SERVER_SUPABASE_CONFIG");
      assert.match(res.error || "", /SUPABASE_URL/);
      assert.doesNotMatch(res.error || "", /Invalid supabaseUrl/);

      process.env.VITE_SUPABASE_URL = "valor-invalido";
      process.env.SUPABASE_URL = " https://valido.supabase.co/ ";
      const fallbackCfg = getSupabaseServerConfig();
      assert.equal(fallbackCfg.urlValid, true);
      assert.equal(fallbackCfg.url, "https://valido.supabase.co");
      assert.equal(fallbackCfg.urlEnvVar, "SUPABASE_URL");
    } finally {
      if (prevSupaUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevSupaUrl;
    }
  });
});

describe("Gemini PDF validation & JSON parsing", () => {
  it("rejeita base64 sem assinatura %PDF- e aceita PDF valido com prefixo data URI", () => {
    const fakeTxt = Buffer.from("conteudo nao eh pdf", "utf8").toString("base64");
    assert.throws(() => validatePdfBase64Payload(fakeTxt, "edital"), (err: unknown) => {
      assert.ok(err instanceof AiModelError);
      assert.equal(err.statusCode, 400);
      assert.match(err.message, /%PDF-/);
      return true;
    });

    const validPdfBytes = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "latin1").toString("base64");
    const cleaned = validatePdfBase64Payload(`data:application/pdf;base64,${validPdfBytes}`, "edital");
    assert.equal(cleaned, validPdfBytes);
  });

  it("extrai objeto JSON mesmo envolvido em fences markdown ou texto auxiliar", () => {
    const raw = "Aqui esta a analise:\n```json\n{\"veredito\":\"PARTICIPAR\",\"score\":85}\n```\nFim.";
    const parsed = parseModelJson(raw);
    assert.equal(parsed.veredito, "PARTICIPAR");
    assert.equal(parsed.score, 85);
  });

  it("aplica cooldown no modelo primario apos 429 RESOURCE_EXHAUSTED e pula direto para o fallback", async () => {
    resetGeminiRuntimeCachesForTest();
    const calledModels: string[] = [];
    const fakeAi = {
      models: {
        generateContent: async ({ model }: { model: string }) => {
          calledModels.push(model);
          if (model === "gemini-4-hydrogen") {
            const err = Object.assign(
              new Error(
                '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"65780s"}]}}'
              ),
              { status: 429 }
            );
            throw err;
          }
          return { text: '{"ok":true}' };
        },
      },
    } as never;

    const first = await generateModelWithTimeoutAndFallback(fakeAi, { contents: "teste 1" });
    assert.equal(first.modelUsed, "gemini-3.1-flash-lite");
    assert.equal(first.usedFallback, true);
    assert.deepEqual(calledModels, ["gemini-4-hydrogen", "gemini-3.1-flash-lite"]);

    // 2a chamada deve pular direto para gemini-3.1-flash-lite sem bater 429 novamente
    const second = await generateModelWithTimeoutAndFallback(fakeAi, { contents: "teste 2" });
    assert.equal(second.modelUsed, "gemini-3.1-flash-lite");
    assert.equal(second.usedFallback, true);
    assert.deepEqual(calledModels, [
      "gemini-4-hydrogen",
      "gemini-3.1-flash-lite",
      "gemini-3.1-flash-lite",
    ]);
    resetGeminiRuntimeCachesForTest();
  });

  it("probeGeminiHealthWithCache valida modelo via metadados sem gastar cota de generateContent", async () => {
    resetGeminiRuntimeCachesForTest();
    const prevKey = process.env.GEMINI_API_KEY;
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    process.env.GEMINI_API_KEY = "AIzaTestMetadataOnlyKey123";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ name: "models/gemini-4-hydrogen" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const probe = await probeGeminiHealthWithCache();
      assert.equal(probe.geminiReachable, true);
      assert.equal(probe.geminiModel, "gemini-4-hydrogen");
      assert.equal(requestedUrls.length, 1);
      assert.match(requestedUrls[0], /\/v1beta\/models\/gemini-4-hydrogen$/);
      assert.doesNotMatch(requestedUrls[0], /generateContent/);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
      resetGeminiRuntimeCachesForTest();
    }
  });
});

describe("offerAnalyzerJobs & pdfExtractor & UASG helpers", () => {
  it("isola jobs assincronos por userId e retorna not_found / forbidden corretamente", () => {
    resetOfferAnalyzerJobsForTest();
    const job = createOfferAnalysisJob("user-a", "emp-1");
    assert.equal(job.status, "queued");
    assert.equal(job.stage, "lendo PDF");

    const ownerLookup = getOfferAnalysisJobForUser(job.jobId, "user-a");
    assert.equal(ownerLookup.state, "ok");

    const otherLookup = getOfferAnalysisJobForUser(job.jobId, "user-b");
    assert.equal(otherLookup.state, "forbidden");

    const missingLookup = getOfferAnalysisJobForUser("inexistente", "user-a");
    assert.equal(missingLookup.state, "not_found");
  });

  it("divide textos extensos em blocos respeitando limite maximo de blocos", () => {
    const chunkA = "Clausula 1 ".repeat(150);
    const chunkB = "Clausula 2 ".repeat(150);
    const chunkC = "Clausula 3 ".repeat(150);
    const bigText = `${chunkA}\n\n${chunkB}\n\n${chunkC}`;
    const blocks = splitTextIntoBlocks(bigText, 1200, 3);
    assert.ok(blocks.length >= 2 && blocks.length <= 3);
    assert.ok(blocks.every((b) => b.length > 0));
  });

  it("normaliza UASG tolerando zeros a esquerda e prioriza match exato + SIASG no ranking", () => {
    assert.deepEqual(normalizeUasgCode("080012"), {
      digits: "080012",
      stripped: "80012",
      padded6: "080012",
    });
    assert.equal(matchesUasgNormalized("080012", "80012"), true);
    assert.equal(matchesUasgNormalized("160001", "80012"), false);

    const ranked = mergeAndRankUasgResults(
      [
        {
          codigo: "080012",
          codigoSemZeros: "80012",
          nome: "Base Aerea de Salvador",
          orgaoNome: "Comando da Aeronautica",
          cnpj: "00394429000100",
          municipio: "Salvador",
          uf: "BA",
          ativo: true,
          fonte: "siasg",
        },
      ],
      [
        {
          codigo: "080012",
          codigoSemZeros: "80012",
          nome: "Base Aerea Local",
          orgaoNome: "Aeronautica",
          cnpj: "00394429000100",
          municipio: "Salvador",
          uf: "BA",
          ativo: true,
          fonte: "radar",
        },
      ],
      "80012"
    );
    assert.equal(ranked.length, 1);
    assert.equal(ranked[0].fonte, "siasg");
  });
});

