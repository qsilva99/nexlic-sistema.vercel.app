import test from "node:test";
import assert from "node:assert/strict";
import {
  SUPABASE_SECRET_KEY_ERROR,
  cleanSecretInput,
  friendlyAuthError,
  inspectSupabaseKey,
  projectRefFromUrl,
  testSupabaseConnection,
  validateSupabaseConfigShape,
} from "./supabaseDiagnostics.ts";

function makeFakeJwt(payloadObj: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  return `${header}.${payload}.signature_placeholder_123456`;
}

test("cleanSecretInput remove aspas, espaços e quebras de linha", () => {
  assert.equal(cleanSecretInput('  "https://abc.supabase.co"\n '), "https://abc.supabase.co");
  assert.equal(cleanSecretInput(" 'sb_publishable_123\r\n456' "), "sb_publishable_123456");
  assert.equal(cleanSecretInput("`eyJabc.\ndef.ghi`"), "eyJabc.def.ghi");
  assert.equal(cleanSecretInput(null), "");
});

test("projectRefFromUrl extrai subdomínio de URLs Supabase válidas", () => {
  assert.equal(projectRefFromUrl("https://sexsjerzgtbibntvetmm.supabase.co"), "sexsjerzgtbibntvetmm");
  assert.equal(projectRefFromUrl("  https://demo123.supabase.co/rest/v1 "), "demo123");
  assert.equal(projectRefFromUrl("http://localhost:54321"), null);
  assert.equal(projectRefFromUrl("not-a-url"), null);
});

test("inspectSupabaseKey classifica publishable, jwt_anon, secret, placeholder e inválida sem expor chave inteira", () => {
  const pubKey = "sb_publishable_abcdefghijklmnopqrstuvwxyz12345";
  const pubInfo = inspectSupabaseKey(pubKey);
  assert.equal(pubInfo.kind, "publishable");
  assert.equal(pubInfo.isSecret, false);
  assert.ok(!pubInfo.maskedPrefix.includes(pubKey));
  assert.ok(pubInfo.maskedPrefix.startsWith("sb_publishable_"));

  const anonJwt = makeFakeJwt({ iss: "supabase", ref: "projabc", role: "anon" });
  const anonInfo = inspectSupabaseKey(anonJwt);
  assert.equal(anonInfo.kind, "jwt_anon");
  assert.equal(anonInfo.role, "anon");
  assert.equal(anonInfo.ref, "projabc");
  assert.equal(anonInfo.isSecret, false);
  assert.ok(!anonInfo.maskedPrefix.includes(anonJwt));

  const secretInfo = inspectSupabaseKey("sb_secret_super_secret_token_value");
  assert.equal(secretInfo.kind, "secret");
  assert.equal(secretInfo.isSecret, true);
  assert.ok(!secretInfo.maskedPrefix.includes("super_secret"));

  const srvJwt = makeFakeJwt({ role: "service_role", ref: "projabc" });
  const srvInfo = inspectSupabaseKey(srvJwt);
  assert.equal(srvInfo.kind, "secret");
  assert.equal(srvInfo.role, "service_role");
  assert.equal(srvInfo.isSecret, true);
  assert.ok(!srvInfo.maskedPrefix.includes(srvJwt));

  assert.equal(inspectSupabaseKey("MY_SUPABASE_ANON_KEY").kind, "placeholder");
  assert.equal(inspectSupabaseKey("abc").kind, "invalid");
  assert.equal(inspectSupabaseKey("").kind, "empty");
});

test("validateSupabaseConfigShape detecta URL ausente, /rest/v1, chave secreta, placeholder e ref divergente", () => {
  const missing = validateSupabaseConfigShape("", "");
  assert.equal(missing.valid, false);
  assert.ok(missing.problems.some((p) => p.includes("URL do Supabase ausente")));
  assert.ok(missing.problems.some((p) => p.includes("Chave pública do Supabase ausente")));

  const anonProjA = makeFakeJwt({ role: "anon", ref: "projetoa" });
  const restV1 = validateSupabaseConfigShape("https://projetoa.supabase.co/rest/v1", anonProjA);
  assert.equal(restV1.valid, false);
  assert.ok(restV1.problems.some((p) => p.includes("/rest/v1")));

  const secretShape = validateSupabaseConfigShape(
    "https://projetoa.supabase.co",
    "sb_secret_12345678901234567890"
  );
  assert.equal(secretShape.valid, false);
  assert.ok(secretShape.problems.includes(SUPABASE_SECRET_KEY_ERROR));

  const placeholderShape = validateSupabaseConfigShape("MY_SUPABASE_URL", "MY_SUPABASE_ANON_KEY");
  assert.equal(placeholderShape.valid, false);
  assert.ok(placeholderShape.problems.some((p) => p.includes("placeholder")));

  const mismatch = validateSupabaseConfigShape("https://projetob.supabase.co", anonProjA);
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.projectRefMatchesUrl, false);
  assert.ok(mismatch.problems.some((p) => p.includes("projetoa") && p.includes("projetob")));

  const urlInKey = validateSupabaseConfigShape(
    "https://projetoa.supabase.co",
    "https://projetoa.supabase.co"
  );
  assert.equal(urlInKey.valid, false);
  assert.ok(urlInKey.problems.some((p) => p.includes("VITE_SUPABASE_ANON_KEY é uma URL")));

  const validJwt = validateSupabaseConfigShape("  https://projetoa.supabase.co/ ", ` "${anonProjA}" `);
  assert.equal(validJwt.valid, true);
  assert.equal(validJwt.projectRefMatchesUrl, true);
  assert.equal(validJwt.cleanedUrl, "https://projetoa.supabase.co");
});

test("testSupabaseConnection classifica ok, invalid_key, project_not_found, unreachable e config_error", async () => {
  const origFetch = globalThis.fetch;
  const anonJwt = makeFakeJwt({ role: "anon", ref: "projdemo" });

  try {
    // 1. config_error sem chamar rede
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response("{}");
    }) as typeof fetch;

    const cfgErr = await testSupabaseConnection("https://projdemo.supabase.co/rest/v1", anonJwt);
    assert.equal(cfgErr.status, "config_error");
    assert.equal(cfgErr.ok, false);
    assert.equal(fetchCalled, false);

    // 2. ok (HTTP 200)
    globalThis.fetch = (async (url, init) => {
      assert.equal(url, "https://projdemo.supabase.co/auth/v1/settings");
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers.apikey, anonJwt);
      return new Response(JSON.stringify({ external: {} }), { status: 200 });
    }) as typeof fetch;

    const okRes = await testSupabaseConnection("https://projdemo.supabase.co", anonJwt);
    assert.equal(okRes.status, "ok");
    assert.equal(okRes.ok, true);
    assert.equal(okRes.httpStatus, 200);

    // 3. invalid_key (HTTP 401 / 403)
    globalThis.fetch = (async () => new Response("Invalid API key", { status: 401 })) as typeof fetch;
    const invRes = await testSupabaseConnection("https://projdemo.supabase.co", anonJwt);
    assert.equal(invRes.status, "invalid_key");
    assert.equal(invRes.ok, false);
    assert.equal(invRes.httpStatus, 401);

    // 4. project_not_found (HTTP 404)
    globalThis.fetch = (async () => new Response("Not Found", { status: 404 })) as typeof fetch;
    const notFoundRes = await testSupabaseConnection("https://projdemo.supabase.co", anonJwt);
    assert.equal(notFoundRes.status, "project_not_found");
    assert.equal(notFoundRes.ok, false);

    // 5. unreachable (network failure)
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const unreachRes = await testSupabaseConnection("https://projdemo.supabase.co", anonJwt);
    assert.equal(unreachRes.status, "unreachable");
    assert.equal(unreachRes.ok, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("friendlyAuthError traduz erros comuns do Supabase para português amigável", () => {
  assert.ok(friendlyAuthError(new Error("Invalid API key")).includes("Chave pública do Supabase inválida"));
  assert.ok(friendlyAuthError(new Error("Invalid login credentials")).includes("E-mail ou senha incorretos"));
  assert.ok(friendlyAuthError(new Error("Email not confirmed")).includes("E-mail ainda não confirmado"));
  assert.ok(friendlyAuthError(new Error("Failed to fetch")).includes("Não foi possível conectar"));
  assert.ok(friendlyAuthError(new Error("Email rate limit exceeded (429)")).includes("Muitas tentativas"));
});
