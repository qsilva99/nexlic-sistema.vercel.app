import test from "node:test";
import assert from "node:assert/strict";
import {
  SUPABASE_SECRET_KEY_ERROR,
  clearSupabaseKeySecurityError,
  getSupabaseConfig,
  getSupabaseKeySecurityError,
  isForbiddenSupabaseSecretKey,
  saveSupabaseConfig,
} from "./supabaseClient.ts";

function makeFakeJwt(payloadObj: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  return `${header}.${payload}.signature_placeholder`;
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

test("isForbiddenSupabaseSecretKey bloqueia sb_secret_ e JWT com role service_role", () => {
  assert.equal(isForbiddenSupabaseSecretKey("sb_secret_abc1234567890"), true);
  assert.equal(isForbiddenSupabaseSecretKey("  SB_SECRET_UPPER "), true);
  assert.equal(
    isForbiddenSupabaseSecretKey(makeFakeJwt({ iss: "supabase", role: "service_role" })),
    true
  );

  // Chaves publicáveis válidas devem ser aceitas
  assert.equal(isForbiddenSupabaseSecretKey("sb_publishable_valid_public_key_12345"), false);
  assert.equal(
    isForbiddenSupabaseSecretKey(makeFakeJwt({ iss: "supabase", role: "anon" })),
    false
  );
});

test("saveSupabaseConfig e getSupabaseConfig rejeitam chave secreta e apagam valor salvo", () => {
  const mem = createMemoryStorage();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = mem;
  clearSupabaseKeySecurityError();

  try {
    // 1. Bloqueio direto ao salvar sb_secret_
    assert.throws(
      () => saveSupabaseConfig("https://demo.supabase.co", "sb_secret_12345678901234567890"),
      (err: unknown) => err instanceof Error && err.message === SUPABASE_SECRET_KEY_ERROR
    );
    assert.equal(mem.getItem("nexlic_supabase_anon_key"), null);

    // 2. Bloqueio direto ao salvar JWT service_role
    const srvJwt = makeFakeJwt({ role: "service_role", ref: "demo" });
    assert.throws(
      () => saveSupabaseConfig("https://demo.supabase.co", srvJwt),
      (err: unknown) => err instanceof Error && err.message === SUPABASE_SECRET_KEY_ERROR
    );

    // 3. Se uma chave secreta já estava salva no localStorage, getSupabaseConfig apaga e sinaliza erro
    mem.setItem("nexlic_supabase_url", "https://demo.supabase.co");
    mem.setItem("nexlic_supabase_anon_key", srvJwt);
    const cfg = getSupabaseConfig();
    assert.equal(cfg.source, "none");
    assert.equal(cfg.anonKey, "");
    assert.equal(mem.getItem("nexlic_supabase_anon_key"), null);
    assert.equal(getSupabaseKeySecurityError(), SUPABASE_SECRET_KEY_ERROR);

    // 4. Chave pública anon salva corretamente (inclusive limpando espaços/aspas) e limpa o alerta de segurança
    const anonJwt = makeFakeJwt({ role: "anon", ref: "demo" });
    saveSupabaseConfig('  "https://demo.supabase.co/" ', ` "${anonJwt}" \n`);
    const okCfg = getSupabaseConfig();
    assert.equal(okCfg.source, "local");
    assert.equal(okCfg.url, "https://demo.supabase.co");
    assert.equal(okCfg.anonKey, anonJwt);
    assert.equal(getSupabaseKeySecurityError(), null);

    // 5. Rejeita URL com /rest/v1 e ref divergente
    assert.throws(() => saveSupabaseConfig("https://demo.supabase.co/rest/v1", anonJwt));
    assert.throws(() =>
      saveSupabaseConfig("https://outro.supabase.co", makeFakeJwt({ role: "anon", ref: "demo" }))
    );
  } finally {
    clearSupabaseKeySecurityError();
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

