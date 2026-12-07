import assert from "node:assert/strict";
import test from "node:test";
import { addLocalDays, todayLocalISO } from "./dates";
import {
  buildAdherenceCacheHash,
  evaluateRadarOpportunitiesBatched,
  getOpportunityKey,
  runWithConcurrencyLimit,
  scoreRadarOpportunityDeterministic,
  type RadarAdherenceContext,
} from "./radarAdherence";
import type {
  CatalogProduct,
  ComplianceDoc,
  RadarOpportunity,
} from "../types";

const BASE_OPPORTUNITY: RadarOpportunity = {
  id: "op-1",
  numeroControlePNCP: "12345678000199-1-000010/2026",
  cnpjOrgao: "12345678000199",
  anoCompra: 2026,
  sequencialCompra: 10,
  orgao: "Secretaria Estadual de Educação da Bahia",
  uf: "BA",
  municipio: "Salvador",
  portal: "Compras.gov.br",
  modalidade: "Pregão Eletrônico",
  objeto: "Aquisição de Papel Sulfite A4 75g e Notebook Corporativo i5 16GB SSD",
  categoria: "Material de Escritório",
  valorEstimado: 150000,
  dataEncerramento: addLocalDays(todayLocalISO(), 10),
  linkPncp: "https://pncp.gov.br",
  itensSugeridos: [],
};

const SAMPLE_CATALOG: CatalogProduct[] = [
  {
    id: "cat-1",
    tipoItem: "Produto",
    codigoInterno: "PAP-A4",
    sku: "PAP-A4-75G",
    nome: "Papel Sulfite A4 75g",
    descricaoTecnica: "Caixa com 10 resmas de papel sulfite A4 75g/m2 alcalino",
    marca: "Report",
    modelo: "A4 75g",
    fabricante: "Suzano",
    unidade: "CX",
    categoria: "Material de Escritório",
    palavrasChave: ["papel", "sulfite", "a4"],
    status: "Disponível",
    custoAquisicaoReferencia: 210,
    precoVendaSugerido: 310,
    fornecedoresVinculados: [],
    historicoCustosVendas: [],
    anexos: [],
    equivalentes: [],
    criadoEm: "2026-01-01",
    atualizadoEm: "2026-01-01",
  },
];

const VALID_DOCS: ComplianceDoc[] = [
  {
    id: "doc-1",
    nome: "CND Federal / PGFN",
    categoria: "Certidões Negativas",
    emissao: addLocalDays(todayLocalISO(), -30),
    validade: addLocalDays(todayLocalISO(), 90),
    orgaoEmissor: "RFB",
    arquivoNome: "cnd-federal.pdf",
    obrigatorioFixo: true,
  },
];

test("scoreRadarOpportunityDeterministic calcula score 0..100 com catálogo, margem e certidões válidas", () => {
  const ctx: RadarAdherenceContext = {
    activeRole: "admin",
    catalogProducts: SAMPLE_CATALOG,
    complianceDocs: VALID_DOCS,
    company: { ufOrigem: "BA", regimeTributario: "Simples Nacional" },
  };
  const result = scoreRadarOpportunityDeterministic(BASE_OPPORTUNITY, ctx);
  assert.ok(result.score >= 0 && result.score <= 100);
  assert.ok(result.score >= 70, `Esperava score alto >= 70, obteve ${result.score}`);
  assert.equal(result.breakdown.complianceDocsScore, 20);
  assert.ok(result.breakdown.motivos.length >= 3);
});

test("scoreRadarOpportunityDeterministic penaliza certidão obrigatória vencida e mascara R$ para tecnico", () => {
  const expiredDocs: ComplianceDoc[] = [
    {
      id: "doc-exp",
      nome: "FGTS CRF",
      categoria: "Certidões Negativas",
      emissao: addLocalDays(todayLocalISO(), -60),
      validade: addLocalDays(todayLocalISO(), -5),
      orgaoEmissor: "CEF",
      arquivoNome: "fgts.pdf",
      obrigatorioFixo: true,
    },
  ];

  const okRes = scoreRadarOpportunityDeterministic(BASE_OPPORTUNITY, {
    activeRole: "tecnico",
    catalogProducts: SAMPLE_CATALOG,
    complianceDocs: VALID_DOCS,
  });
  const expRes = scoreRadarOpportunityDeterministic(BASE_OPPORTUNITY, {
    activeRole: "tecnico",
    catalogProducts: SAMPLE_CATALOG,
    complianceDocs: expiredDocs,
  });

  assert.ok(expRes.score < okRes.score);
  assert.ok(expRes.breakdown.missingOrExpiredDocs.some((d) => d.includes("FGTS CRF")));
  assert.ok(expRes.breakdown.motivos.every((m) => !m.includes("R$")));
});

test("buildAdherenceCacheHash invalida automaticamente quando catálogo ou certidões mudam", () => {
  const baseCtx: RadarAdherenceContext = {
    catalogProducts: SAMPLE_CATALOG,
    complianceDocs: VALID_DOCS,
  };
  const h1 = buildAdherenceCacheHash(baseCtx);
  const h2 = buildAdherenceCacheHash({
    ...baseCtx,
    catalogProducts: [
      { ...SAMPLE_CATALOG[0], custoAquisicaoReferencia: 299 },
    ],
  });
  const h3 = buildAdherenceCacheHash({
    ...baseCtx,
    complianceDocs: [{ ...VALID_DOCS[0], validade: addLocalDays(todayLocalISO(), -1) }],
  });
  assert.notEqual(h1, h2);
  assert.notEqual(h1, h3);
});

test("runWithConcurrencyLimit respeita concorrência máxima de 2 requisições simultâneas", async () => {
  let active = 0;
  let maxObserved = 0;
  const items = [1, 2, 3, 4, 5, 6];
  const out = await runWithConcurrencyLimit(items, 2, async (n) => {
    active += 1;
    maxObserved = Math.max(maxObserved, active);
    await new Promise((r) => setTimeout(r, 12));
    active -= 1;
    return n * 10;
  });
  assert.equal(maxObserved, 2);
  assert.deepEqual(out, [10, 20, 30, 40, 50, 60]);
});

test("evaluateRadarOpportunitiesBatched faz fallback determinístico quando /api/ai/catalog-match falha", async () => {
  const ops: RadarOpportunity[] = [
    BASE_OPPORTUNITY,
    {
      ...BASE_OPPORTUNITY,
      id: "op-2",
      numeroControlePNCP: "99999999000188-1-000020/2026",
      objeto: "Aquisição de Papel Sulfite A4 75g para Secretaria",
    },
  ];
  let activeCalls = 0;
  let maxCalls = 0;

  const scores = await evaluateRadarOpportunitiesBatched({
    opportunities: ops,
    ctx: {
      catalogProducts: SAMPLE_CATALOG,
      complianceDocs: VALID_DOCS,
    },
    concurrency: 5, // deve ser limitado internamente a <= 2
    apiFetch: async () => {
      activeCalls += 1;
      maxCalls = Math.max(maxCalls, activeCalls);
      await new Promise((r) => setTimeout(r, 10));
      activeCalls -= 1;
      return new Response(JSON.stringify({ error: "Service unavailable" }), { status: 503 });
    },
  });

  assert.ok(maxCalls <= 2);
  const k1 = getOpportunityKey(ops[0]);
  assert.ok(scores[k1]);
  assert.equal(scores[k1].breakdown.usedAiCatalogMatch, false);
  assert.ok(scores[k1].score > 0);
});
