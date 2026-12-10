import test from "node:test";
import assert from "node:assert/strict";
import {
  clearReceitaCnpjCache,
  fetchReceitaCnpjData,
  normalizeCnpjInput,
} from "./receita.ts";
import { buildAutoBuildUpdateEntry, type NexlicBuildInfo } from "../../src/data/systemUpdates.ts";

function jsonResp(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function htmlResp(status = 502): Response {
  return new Response("<html><body>Cloudflare Challenge</body></html>", {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

test("normalizeCnpjInput supports numeric and alphanumeric 14-char CNPJs", () => {
  assert.equal(normalizeCnpjInput("12.345.678/0001-95"), "12345678000195");
  assert.equal(normalizeCnpjInput("ab.cde.123/0001-99"), "ABCDE123000199");
});

test("fetchReceitaCnpjData rejects malformed CNPJ with 400", async () => {
  clearReceitaCnpjCache();
  await assert.rejects(
    () => fetchReceitaCnpjData("12345"),
    (err: unknown) => {
      const e = err as { upstreamStatus?: number; message?: string };
      return e.upstreamStatus === 400 && /14 caracteres/i.test(String(e.message));
    }
  );
});

test("fetchReceitaCnpjData falls back from BrasilAPI HTML/429 through MinhaReceita and CNPJ.ws to ReceitaWS", async () => {
  clearReceitaCnpjCache();
  const calledUrls: string[] = [];

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.includes("brasilapi.com.br")) {
      return htmlResp(200); // Simulate WAF/HTML response with 200 status
    }
    if (url.includes("minhareceita.org")) {
      return jsonResp({ message: "rate limited" }, 429, { "retry-after": "15" });
    }
    if (url.includes("publica.cnpj.ws")) {
      return jsonResp(
        {
          razao_social: "NEXLIC TECNOLOGIA LTDA",
          capital_social: "50000.00",
          natureza_juridica: { descricao: "Sociedade Empresária Limitada" },
          porte: { descricao: "EPP" },
          simples: { simples: "Sim", mei: "Não" },
          socios: [{ nome: "MARIA SILVA", qualificacao_socio: { descricao: "Sócio-Administrador" } }],
          estabelecimento: {
            nome_fantasia: "NEXLIC",
            situacao_cadastral: "Ativa",
            data_inicio_atividade: "2020-01-10",
            tipo_logradouro: "AV",
            logradouro: "PAULISTA",
            numero: "1000",
            bairro: "BELA VISTA",
            cep: "01310100",
            ddd1: "11",
            telefone1: "33334444",
            email: "contato@nexlic.com.br",
            cidade: { nome: "SAO PAULO" },
            estado: { sigla: "SP" },
            atividade_principal: { subclasse: "6201-5/01", descricao: "Desenvolvimento de software" },
            atividades_secundarias: [{ subclasse: "6202-3/00", descricao: "Consultoria" }],
          },
        },
        200
      );
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const result = await fetchReceitaCnpjData("12.345.678/0001-95", {
    fetchImpl: mockFetch,
    forceRefresh: true,
  });

  assert.equal(calledUrls.length, 3);
  assert.equal(result.razaoSocial, "NEXLIC TECNOLOGIA LTDA");
  assert.equal(result.nomeFantasia, "NEXLIC");
  assert.equal(result.simplesNacional, true);
  assert.equal(result.mei, false);
  assert.equal(result.municipio, "SAO PAULO");
  assert.equal(result.uf, "SP");
  assert.equal(result.socios[0]?.nome, "MARIA SILVA");
  assert.match(result.fonte, /CNPJ\.ws/);

  // Second call returns in-memory cached entry without calling upstream fetch again
  const cachedResult = await fetchReceitaCnpjData("12345678000195", {
    fetchImpl: async () => {
      throw new Error("Should have used cache");
    },
  });
  assert.equal(cachedResult.cached, true);
  assert.equal(cachedResult.razaoSocial, "NEXLIC TECNOLOGIA LTDA");
});

test("fetchReceitaCnpjData reaches ReceitaWS as 4th fallback and maps rate-limit JSON errors to 429", async () => {
  clearReceitaCnpjCache();
  const mockRateLimited: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("brasilapi.com.br")) return jsonResp({ error: "timeout" }, 503);
    if (url.includes("minhareceita.org")) return jsonResp({ error: "unavailable" }, 502);
    if (url.includes("publica.cnpj.ws")) return jsonResp({ error: "limit" }, 429);
    if (url.includes("receitaws.com.br")) {
      return jsonResp({ status: "ERROR", message: "Too many requests, please wait" }, 200);
    }
    return htmlResp(500);
  };

  await assert.rejects(
    () => fetchReceitaCnpjData("11222333000181", { fetchImpl: mockRateLimited, forceRefresh: true }),
    (err: unknown) => {
      const e = err as { upstreamStatus?: number };
      return e.upstreamStatus === 429;
    }
  );
});

test("fetchReceitaCnpjData returns 404 when providers confirm CNPJ does not exist", async () => {
  clearReceitaCnpjCache();
  const mockNotFound: typeof fetch = async () => jsonResp({ message: "Not found" }, 404);

  await assert.rejects(
    () => fetchReceitaCnpjData("99888777000166", { fetchImpl: mockNotFound, forceRefresh: true }),
    (err: unknown) => {
      const e = err as { upstreamStatus?: number };
      return e.upstreamStatus === 404;
    }
  );
});

test("buildAutoBuildUpdateEntry builds dynamic changelog from real modified files and modules", () => {
  const buildInfo: NexlicBuildInfo = {
    version: "v5.1.0",
    buildId: "v5.1.0+20261210-120000-abc123",
    buildTimeIso: "2026-12-10T15:00:00.000Z",
    buildDateBR: "10/12/2026",
    buildDateTimeBR: "10/12/2026 12:00",
    source: "vite-define",
    detectionSource: "filesystem",
    totalChangedCount: 2,
    modulesTouched: ["Análise de CNPJ & Receita", "Radar & PNCP"],
    primaryTab: "analise-cnpj",
    changedFiles: [
      {
        path: "server/routes/receita.ts",
        module: "Análise de CNPJ & Receita",
        targetTab: "analise-cnpj",
        status: "ATUALIZADO",
        modifiedAt: "2026-12-10T15:00:00.000Z",
      },
      {
        path: "server/routes/pncp.ts",
        module: "Radar & PNCP",
        targetTab: "radar",
        status: "ATUALIZADO",
        modifiedAt: "2026-12-10T14:58:00.000Z",
      },
    ],
  };

  const entry = buildAutoBuildUpdateEntry(buildInfo);
  assert.equal(entry.isAutoBuild, true);
  assert.equal(entry.targetTab, "analise-cnpj");
  assert.equal(entry.moduloLabel, "Análise de CNPJ & Receita");
  assert.equal(entry.changedFiles?.length, 2);
  assert.match(entry.titulo, /2 arquivos/i);
  assert.match(entry.resumo, /Análise de CNPJ & Receita/);
});
