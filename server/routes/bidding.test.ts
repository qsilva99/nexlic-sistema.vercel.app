import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateBidAgainstFloor } from "./bidding.ts";
import { resolveAuthorizedEmpresaId, DEFAULT_EMPRESA_ID } from "../services/tenant.ts";
import {
  buildAiLearnedPreferences,
  computeLearnedScoreAdjustment,
  extractLearningTokens,
} from "../../src/lib/aiTriageLearningCore.ts";
import {
  buildAppEndpointUrl,
  resolveConfiguredAppUrl,
  resolveRequestBaseUrl,
} from "../services/appUrl.ts";
import type { AuthenticatedRequest } from "../types.ts";

describe("bidding floor lock & tenant isolation & AI click-learning core", () => {
  it("validateBidAgainstFloor bloqueia lance abaixo do piso quando trava ativa e aceita igual/acima", () => {
    const blocked = validateBidAgainstFloor({
      valorExecutado: 99.5,
      floorUnitPrice: 100.0,
      enforceFloor: true,
    });
    assert.equal(blocked.valid, false);
    assert.equal(blocked.travaRespeitada, false);
    assert.match(blocked.error || "", /piso mínimo/i);

    const exactFloor = validateBidAgainstFloor({
      valorExecutado: 100.0,
      floorUnitPrice: 100.0,
      enforceFloor: true,
    });
    assert.equal(exactFloor.valid, true);
    assert.equal(exactFloor.travaRespeitada, true);

    const overrideFloor = validateBidAgainstFloor({
      valorExecutado: 95.0,
      floorUnitPrice: 100.0,
      enforceFloor: false,
    });
    assert.equal(overrideFloor.valid, true);
    assert.equal(overrideFloor.travaRespeitada, false);
  });

  it("resolveAuthorizedEmpresaId valida UUID e verifica acesso multitenant", async () => {
    const fakeReq = {
      headers: {},
      authUser: {
        sub: "user-1",
        role: "admin",
        nome: "Admin",
        empresaId: DEFAULT_EMPRESA_ID,
      },
      supabaseClient: {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: "11111111-1111-1111-1111-111111111111" },
                error: null,
              }),
            }),
          }),
        }),
      },
    } as unknown as AuthenticatedRequest;

    const invalid = await resolveAuthorizedEmpresaId(fakeReq, "nao-eh-uuid");
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.status, 400);
    }

    const defaultTenant = await resolveAuthorizedEmpresaId(fakeReq, undefined);
    assert.equal(defaultTenant.ok, true);
    if (defaultTenant.ok) {
      assert.equal(defaultTenant.empresaId, DEFAULT_EMPRESA_ID);
    }

    const authorizedExplicit = await resolveAuthorizedEmpresaId(
      fakeReq,
      "11111111-1111-1111-1111-111111111111"
    );
    assert.equal(authorizedExplicit.ok, true);
    if (authorizedExplicit.ok) {
      assert.equal(authorizedExplicit.empresaId, "11111111-1111-1111-1111-111111111111");
    }
  });

  it("aiTriageLearningCore calcula pesos positivos/negativos e ajuste de aderência", () => {
    const tokens = extractLearningTokens(
      "Aquisição de projetor multimídia Epson alta luminosidade e tela de projeção"
    );
    assert.ok(tokens.includes("projetor"));
    assert.ok(tokens.includes("multimidia"));

    const learned = buildAiLearnedPreferences([
      {
        id: "fb-1",
        opportunityKey: "pncp-1",
        decision: "approve",
        objeto: "Aquisição de projetor multimídia laser",
        orgao: "Universidade Federal",
        uf: "SP",
        valorEstimado: 45000,
        tokens: [],
        createdBy: "Analista",
        createdAt: new Date().toISOString(),
      },
      {
        id: "fb-2",
        opportunityKey: "pncp-2",
        decision: "reject",
        reason: "Serviço/Locação",
        objeto: "Serviço de limpeza hospitalar predial",
        orgao: "Secretaria de Saúde",
        uf: "RJ",
        valorEstimado: 120000,
        tokens: [],
        createdBy: "Analista",
        createdAt: new Date().toISOString(),
      },
    ]);

    assert.equal(learned.totalDecisions, 2);
    assert.ok((learned.positiveTokenWeights.projetor || 0) > 0);
    assert.ok((learned.negativeTokenWeights.limpeza || 0) > 0);

    const adjGood = computeLearnedScoreAdjustment({
      text: "Compra de projetor multimídia",
      uf: "SP",
      learned,
    });
    const adjBad = computeLearnedScoreAdjustment({
      text: "Serviço de limpeza predial",
      uf: "RJ",
      learned,
    });
    assert.ok(adjGood.delta > 0);
    assert.ok(adjBad.delta < 0);
  });

  it("appUrl resolve APP_URL, RENDER_EXTERNAL_URL e origem dinâmica por proxy sem URLs antigas", () => {
    const prevAppUrl = process.env.APP_URL;
    const prevRenderUrl = process.env.RENDER_EXTERNAL_URL;
    try {
      delete process.env.APP_URL;
      delete process.env.RENDER_EXTERNAL_URL;

      // Sem APP_URL, usa RENDER_EXTERNAL_URL quando disponível
      process.env.RENDER_EXTERNAL_URL = "https://nexlic-prod.onrender.com/";
      assert.equal(resolveConfiguredAppUrl(), "https://nexlic-prod.onrender.com");
      assert.equal(
        buildAppEndpointUrl(undefined, "/api/webhooks/bank-pix"),
        "https://nexlic-prod.onrender.com/api/webhooks/bank-pix"
      );

      // APP_URL explícita tem prioridade sobre RENDER_EXTERNAL_URL
      process.env.APP_URL = "https://licitacoes.minhaempresa.com.br/";
      assert.equal(resolveConfiguredAppUrl(), "https://licitacoes.minhaempresa.com.br");

      // Sem variáveis configuradas, resolve dinamicamente pelos headers de proxy do Render
      delete process.env.APP_URL;
      delete process.env.RENDER_EXTERNAL_URL;
      const dynamicOrigin = resolveRequestBaseUrl({
        headers: {
          "x-forwarded-proto": "https",
          "x-forwarded-host": "nexlic-render.onrender.com",
        },
        protocol: "http",
        get: () => undefined,
      });
      assert.equal(dynamicOrigin, "https://nexlic-render.onrender.com");
    } finally {
      if (prevAppUrl !== undefined) process.env.APP_URL = prevAppUrl;
      else delete process.env.APP_URL;
      if (prevRenderUrl !== undefined) process.env.RENDER_EXTERNAL_URL = prevRenderUrl;
      else delete process.env.RENDER_EXTERNAL_URL;
    }
  });
});
