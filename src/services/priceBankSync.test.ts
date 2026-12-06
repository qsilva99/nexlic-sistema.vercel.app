import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFonteIdentificador,
  mapNormalizedRowsToPriceBankState,
} from "./priceBankSync.ts";
import { scrubSecrets } from "./systemCheckService.ts";
import {
  AI_SERVER_UNREACHABLE_MSG,
  isHtmlPayload,
  safeParseApiResponse,
} from "../lib/safeApiFetch.ts";
import { getSupabaseServerConfig } from "../../server/middleware/auth.ts";

describe("priceBankSync — mapeamento RBAC e anti-duplicidade", () => {
  it("oculta tipo 'comprado', zera custos/imposto e filtra alterações restritas para perfil técnico", () => {
    const mapped = mapNormalizedRowsToPriceBankState({
      role: "tecnico",
      produtosRows: [
        {
          id: "prod-1",
          needs_human_validation: false,
          validated_by: "Admin",
          validated_at: "2026-05-01T10:00:00.000Z",
          overrides: { needsHumanValidation: false, nome: "Notebook Corp" },
        },
      ],
      precosRows: [
        {
          id: "rec-cot",
          produto_id: "prod-1",
          produto_nome: "Notebook Corp",
          tipo_preco: "cotado",
          valor_unitario: 3500,
          quantidade: 2,
          unidade: "UN",
          data_coleta: "2026-05-01",
          uf: "BA",
          municipio: "Salvador",
          fonte: "Cotação Manual",
          fornecedor_ou_orgao: "Fornecedor A",
          frete_unitario: 50,
          imposto_perc: 12,
          custos_extras: 100,
          manual_entry: true,
        },
        {
          id: "rec-comp",
          produto_id: "prod-1",
          produto_nome: "Notebook Corp",
          tipo_preco: "comprado",
          valor_unitario: 2800,
          quantidade: 2,
          unidade: "UN",
          data_coleta: "2026-05-01",
          uf: "BA",
          fornecedor_ou_orgao: "Distribuidora Secreta",
        },
      ],
      alteracoesRows: [
        {
          id: "alt-1",
          acao: "create",
          quem_nome: "Admin",
          quem_perfil: "admin",
          quando: "2026-05-01T12:00:00.000Z",
          detalhe: "Criou cotação",
          antes: null,
          depois: { sourceType: "cotado", precoUnitario: 3500 },
        },
        {
          id: "alt-2",
          acao: "create",
          quem_nome: "Financeiro",
          quem_perfil: "financeiro",
          quando: "2026-05-01T12:05:00.000Z",
          detalhe: "Registrou compra NF",
          antes: null,
          depois: { sourceType: "comprado", precoUnitario: 2800 },
        },
      ],
    });

    assert.equal(mapped.customRecords.length, 1);
    assert.equal(mapped.customRecords[0].id, "rec-cot");
    assert.equal(mapped.customRecords[0].freteUnitario, 0);
    assert.equal(mapped.customRecords[0].impostoPerc, 0);
    assert.equal(mapped.customRecords[0].custosExtras, 0);
    assert.deepEqual(mapped.validatedProductIds, ["prod-1"]);
    assert.equal(mapped.auditTrail.length, 1);
    assert.equal(mapped.auditTrail[0].id, "alt-1");
  });

  it("permite ao perfil financeiro/admin visualizar 'comprado' e valores reais", () => {
    const mapped = mapNormalizedRowsToPriceBankState({
      role: "financeiro",
      produtosRows: [],
      precosRows: [
        {
          id: "rec-comp",
          produto_id: "prod-1",
          produto_nome: "Notebook Corp",
          tipo_preco: "comprado",
          valor_unitario: 2800,
          quantidade: 1,
          unidade: "UN",
          data_coleta: "2026-05-01",
          uf: "SP",
          frete_unitario: 80,
          imposto_perc: 6,
          custos_extras: 40,
        },
      ],
      alteracoesRows: [],
    });

    assert.equal(mapped.customRecords.length, 1);
    assert.equal(mapped.customRecords[0].sourceType, "comprado");
    assert.equal(mapped.customRecords[0].freteUnitario, 80);
    assert.equal(mapped.customRecords[0].impostoPerc, 6);
    assert.equal(mapped.customRecords[0].custosExtras, 40);
  });

  it("gera fonte_identificador determinístico para evitar duplicidade", () => {
    assert.equal(
      buildFonteIdentificador({ id: "pb-man-123", manualEntry: true }),
      "manual:pb-man-123"
    );
    assert.equal(
      buildFonteIdentificador({ id: "pb-pncp-456", manualEntry: false }),
      "pb-pncp-456"
    );
  });
});

describe("systemCheckService — sanitização de segredos", () => {
  it("remove tokens Bearer, JWTs, sb_secret_, AIza e cabeçalhos secretos do relatório", () => {
    const dirty = [
      "Authorization: Bearer abc123secreto==",
      "Token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.assinatura123",
      "Chave sb_secret_exemplo_teste_123456",
      "Gemini AIzaSyExemploChaveMuitoSecreta12345",
      "x-nexlic-cron-secret: meu-segredo-cron",
    ].join("\n");

    const clean = scrubSecrets(dirty);
    assert.ok(!clean.includes("abc123secreto"));
    assert.ok(!clean.includes("eyJhbGci"));
    assert.ok(!clean.includes("sb_secret_"));
    assert.ok(!clean.includes("AIzaSy"));
    assert.ok(!clean.includes("meu-segredo-cron"));

    const safeStatus = scrubSecrets(
      "Chave Gemini: configurada · GEMINI_API_KEY: configurada · BANK_WEBHOOK_SECRET: pendente"
    );
    assert.ok(safeStatus.includes("GEMINI_API_KEY: configurada"));
    assert.ok(safeStatus.includes("BANK_WEBHOOK_SECRET: pendente"));
  });
});

describe("safeApiFetch & auth config — detecção de HTML HTTP 200 e fallback Supabase env", () => {
  it("detecta retorno text/html com HTTP 200 sem expor Unexpected token '<'", async () => {
    const htmlResp = new Response("<!doctype html><html><body>SPA</body></html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
    assert.equal(isHtmlPayload(htmlResp, "<!doctype html><html></html>"), true);

    await assert.rejects(
      () => safeParseApiResponse(htmlResp),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, AI_SERVER_UNREACHABLE_MSG);
        assert.ok(!err.message.includes("Unexpected token"));
        assert.ok(!err.message.includes("HTTP 200"));
        return true;
      }
    );
  });

  it("lê tanto VITE_SUPABASE_* quanto SUPABASE_* em getSupabaseServerConfig()", () => {
    const prevViteUrl = process.env.VITE_SUPABASE_URL;
    const prevViteKey = process.env.VITE_SUPABASE_ANON_KEY;
    const prevSupaUrl = process.env.SUPABASE_URL;
    const prevSupaKey = process.env.SUPABASE_ANON_KEY;

    try {
      delete process.env.VITE_SUPABASE_URL;
      delete process.env.VITE_SUPABASE_ANON_KEY;
      process.env.SUPABASE_URL = "https://exemplo.supabase.co/";
      process.env.SUPABASE_ANON_KEY = "sb_publishable_teste_123456";

      const fallbackCfg = getSupabaseServerConfig();
      assert.equal(fallbackCfg.url, "https://exemplo.supabase.co");
      assert.equal(fallbackCfg.anonKey, "sb_publishable_teste_123456");
      assert.equal(fallbackCfg.urlEnvVar, "SUPABASE_URL");
      assert.equal(fallbackCfg.anonKeyEnvVar, "SUPABASE_ANON_KEY");

      process.env.VITE_SUPABASE_URL = "https://vite.supabase.co/";
      process.env.VITE_SUPABASE_ANON_KEY = "sb_publishable_vite_123456";
      const viteCfg = getSupabaseServerConfig();
      assert.equal(viteCfg.url, "https://vite.supabase.co");
      assert.equal(viteCfg.anonKey, "sb_publishable_vite_123456");
      assert.equal(viteCfg.urlEnvVar, "VITE_SUPABASE_URL");
    } finally {
      if (prevViteUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = prevViteUrl;
      if (prevViteKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
      else process.env.VITE_SUPABASE_ANON_KEY = prevViteKey;
      if (prevSupaUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevSupaUrl;
      if (prevSupaKey === undefined) delete process.env.SUPABASE_ANON_KEY;
      else process.env.SUPABASE_ANON_KEY = prevSupaKey;
    }
  });
});
