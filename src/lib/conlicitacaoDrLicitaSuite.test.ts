import assert from "node:assert/strict";
import test from "node:test";
import { TAB_TITLES } from "../data/seed";
import { SYSTEM_UPDATES } from "../data/systemUpdates";
import { buildDailyDigest } from "./dailyDigest";
import { addLocalDays, todayLocalISO } from "./dates";
import { buildTenderFeasibilityMemory } from "./pricingEngine";
import {
  evaluateOpportunityCompatibility,
  expandRadarKeywordsWithSynonyms,
} from "./radarCompatibility";
import type {
  GlobalParams,
  PortalFeeConfig,
  RadarKeyword,
  RadarOpportunity,
  RadarWatchlist,
  Tender,
} from "../types";

const BASE_GLOBAL_PARAMS: GlobalParams = {
  defaultImposto: 6,
  defaultMargem: 15,
  custoFixoPerc: 2,
  alertaMargemMinimaPerc: 8,
  alertaDesvioMaximoRefPerc: 15,
};

const PORTAL_ISENTO: PortalFeeConfig = {
  tipo: "isento",
  valor: 0,
  label: "Portal Isento",
};

test("Radar: expansor de sinônimos amplia correspondência de palavras-chave sem quebrar modo exato", () => {
  const opPapelaria: RadarOpportunity = {
    id: "op-syn-1",
    numeroControlePNCP: "99999999000199-1-000001/2026",
    cnpjOrgao: "99999999000199",
    anoCompra: 2026,
    sequencialCompra: 1,
    orgao: "Prefeitura Municipal de Salvador",
    uf: "BA",
    municipio: "Salvador",
    portal: "Compras.gov.br",
    modalidade: "Pregão Eletrônico",
    objeto: "Aquisição de artigos de papelaria, resmas A4 e materiais escolares",
    categoria: "Suprimentos",
    valorEstimado: 48000,
    dataEncerramento: addLocalDays(todayLocalISO(), 12),
    linkPncp: "https://pncp.gov.br",
    itensSugeridos: [],
  };

  const expanded = expandRadarKeywordsWithSynonyms(["material de expediente"]);
  assert.ok(
    expanded.some((entry) =>
      entry.expandedTerms.some((term) => term.includes("papelaria"))
    ),
    "Esperado que 'material de expediente' expanda para incluir 'papelaria'"
  );

  const kwExpediente: RadarKeyword = {
    id: "kw-1",
    termo: "material de expediente",
    ativo: true,
    criadoEm: todayLocalISO(),
  };

  const exactRes = evaluateOpportunityCompatibility(
    opPapelaria,
    [],
    [],
    [kwExpediente],
    [],
    undefined,
    { expandSynonyms: false }
  );
  const expandedRes = evaluateOpportunityCompatibility(
    opPapelaria,
    [],
    [],
    [kwExpediente],
    [],
    undefined,
    { expandSynonyms: true }
  );

  assert.equal(exactRes.matchedKeywords.length, 0);
  assert.ok(expandedRes.matchedKeywords.length >= 1);
  assert.ok(expandedRes.score > exactRes.score);
});

test("Boletim Diário por Watchlist: agrupa editais apenas de watchlists com boletimDiarioAtivo e inclui link PNCP, UASG e score", () => {
  const opps: RadarOpportunity[] = [
    {
      id: "op-wl-1",
      numeroControlePNCP: "11222333000144-1-000055/2026",
      cnpjOrgao: "11222333000144",
      anoCompra: 2026,
      sequencialCompra: 55,
      unidadeCodigo: "983451",
      orgao: "Universidade Federal da Bahia",
      uf: "BA",
      municipio: "Salvador",
      portal: "Compras.gov.br",
      modalidade: "Pregão Eletrônico",
      objeto: "Aquisição de notebooks corporativos e desktops i5",
      categoria: "TI",
      valorEstimado: 250000,
      dataAberturaProposta: addLocalDays(todayLocalISO(), 5),
      dataEncerramento: addLocalDays(todayLocalISO(), 8),
      linkPncp: "https://pncp.gov.br/app/editais/11222333000144/2026/55",
      itensSugeridos: [],
    },
  ];

  const watchlists: RadarWatchlist[] = [
    {
      id: "wl-active",
      nome: "TI Bahia",
      uf: "BA",
      modalidade: "Todas",
      portal: "Todos",
      niche: "Todos",
      keyword: "informatica",
      orgao: "",
      minVal: "",
      maxVal: "",
      boletimDiarioAtivo: true,
      criadoEm: todayLocalISO(),
    },
    {
      id: "wl-muted",
      nome: "Saúde SP (silenciada)",
      uf: "SP",
      modalidade: "Todas",
      portal: "Todos",
      niche: "Todos",
      keyword: "medicamento",
      orgao: "",
      minVal: "",
      maxVal: "",
      boletimDiarioAtivo: false,
      criadoEm: todayLocalISO(),
    },
  ];

  const digest = buildDailyDigest({
    activeRole: "admin",
    tenders: [],
    complianceDocs: [],
    radarOpportunities: opps,
    radarKeywords: [],
    watchlists,
    expandSynonyms: true,
    newRadarOpportunityIds: ["op-wl-1"],
    financeiroLancamentos: [],
    issuedNfes: [],
    warranties: [],
    globalParams: BASE_GLOBAL_PARAMS,
  });

  assert.equal(digest.watchlistDigestGroups.length, 1);
  assert.equal(digest.watchlistDigestGroups[0].watchlistId, "wl-active");
  assert.equal(digest.watchlistDigestGroups[0].matches.length, 1);
  const m = digest.watchlistDigestGroups[0].matches[0];
  assert.equal(m.uasg, "983451");
  assert.ok(m.linkPncp && m.linkPncp.includes("pncp.gov.br"));
  assert.ok(m.adherenceScore >= 0 && m.adherenceScore <= 100);
});

test("Memória de Exequibilidade: decompõe custos, rateia garantia e classifica Exequível vs Diligência <50% vs Inexequível", () => {
  const tender: Tender = {
    id: "t-feas-1",
    numeroPregao: "PE 44/2026",
    orgao: "Secretaria de Saúde",
    portal: "Compras.gov.br",
    linkDisputa: "",
    objeto: "Fornecimento de impressoras e insumos",
    dataSessao: todayLocalISO(),
    prazoImpugnacao: todayLocalISO(),
    valorEstimado: 50000,
    criterioJulgamento: "Menor Preço por Item",
    status: "Em Cotação",
    resultado: "Em Análise",
    valorFinalVencedor: 0,
    observacaoFinanceiro: "",
    aprovadoPor: "",
    dataAprovacao: "",
    empenho: {
      numero: "",
      dataRecebimento: "",
      prazoEntregaDias: 15,
      qtdConferida: "",
      valorConferido: 0,
      statusExecucao: "Aguardando",
    },
    riscos: {
      qualificacaoTecnica: "",
      amostras: "",
      entregaGarantia: "",
      alertasCriticos: "",
    },
    itens: [
      {
        id: "it-ok",
        numero: 1,
        descricao: "Impressora Laser Mono",
        unidade: "UN",
        qtd: 10,
        termoBusca: "impressora",
        custoFornecedor: 900,
        frete: 40,
        seguroUnitario: 10,
        custoEntregaAdicional: 0,
        valorRef: 1600,
        meuLanceAtual: 1350,
        margemPerc: 15,
        impostoPerc: 6,
        marcaModelo: "HP Pro",
        concorrenteAtual: 1400,
      },
      {
        id: "it-dil",
        numero: 2,
        descricao: "Toner Compatível",
        unidade: "UN",
        qtd: 100,
        termoBusca: "toner",
        custoFornecedor: 45,
        frete: 5,
        seguroUnitario: 0,
        custoEntregaAdicional: 0,
        valorRef: 220,
        meuLanceAtual: 85,
        margemPerc: 20,
        impostoPerc: 6,
        marcaModelo: "Genérico",
        concorrenteAtual: 90,
      },
      {
        id: "it-loss",
        numero: 3,
        descricao: "Cabo USB Blindado",
        unidade: "UN",
        qtd: 20,
        termoBusca: "cabo usb",
        custoFornecedor: 40,
        frete: 10,
        seguroUnitario: 0,
        custoEntregaAdicional: 0,
        valorRef: 60,
        meuLanceAtual: 45,
        margemPerc: 10,
        impostoPerc: 6,
        marcaModelo: "Plus",
        concorrenteAtual: 46,
      },
    ],
    dossieDisputa: [],
    historicoLances: [],
    exigenciasEdital: [],
  };

  const memory = buildTenderFeasibilityMemory({
    tender,
    defaultImposto: 6,
    defaultMargem: 15,
    portalFeeConfig: PORTAL_ISENTO,
    custoFixoEmpresaPerc: 2,
    custoGarantiasTotal: 250,
  });

  assert.equal(memory.rows.length, 3);
  assert.equal(memory.itensExequiveis, 1);
  assert.equal(memory.itensDiligencia, 1);
  assert.equal(memory.itensInexequiveis, 1);
  assert.equal(memory.rows[0].statusExequibilidade, "Exequível");
  assert.equal(memory.rows[1].statusExequibilidade, "Atenção / Diligência (<50% Ref.)");
  assert.equal(memory.rows[2].statusExequibilidade, "Inexequível / Deficitário");
  assert.ok(Math.abs(memory.custoGarantiasGlobal - 250) < 0.01);
  assert.ok(memory.breakEvenGlobal > 0);
});

test("Aba Atualizações: todas as novidades mapeiam para abas válidas em TAB_TITLES e mantêm ordem cronológica decrescente", () => {
  assert.ok(SYSTEM_UPDATES.length >= 10);
  const toKey = (ddmmyyyy: string) => {
    const [d, m, y] = ddmmyyyy.split("/").map(Number);
    return y * 10000 + m * 100 + d;
  };
  for (let i = 0; i < SYSTEM_UPDATES.length; i++) {
    const entry = SYSTEM_UPDATES[i];
    if (entry.targetTab) {
      assert.ok(
        TAB_TITLES[entry.targetTab],
        `targetTab inválido em systemUpdates: ${entry.targetTab}`
      );
    }
    if (i > 0) {
      assert.ok(
        toKey(SYSTEM_UPDATES[i - 1].data) >= toKey(entry.data),
        `Ordem cronológica incorreta entre ${SYSTEM_UPDATES[i - 1].id} e ${entry.id}`
      );
    }
  }
});
