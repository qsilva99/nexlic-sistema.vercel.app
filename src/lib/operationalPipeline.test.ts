import test from "node:test";
import assert from "node:assert/strict";
import {
  crossCheckEditalItemsWithPriceBank,
  matchCompatibleSuppliersForEdital,
  normalizePipelineItemUnit,
} from "./editalRfqPipeline";
import { evaluateTenderComplianceGate } from "./habilitacaoDossier";
import { buildDailyDigest, formatDailyDigestExternalText } from "./dailyDigest";
import { aggregateOrganCompetitiveIntelligence } from "../../server/services/pncp";
import {
  INITIAL_COMPANY,
  INITIAL_COMPLIANCE_DOCS,
  INITIAL_TENDERS,
  ensureMandatoryComplianceDocs,
} from "../data/seed";
import type { PriceBankDataset } from "./priceBank";
import type { ComplianceDoc, GlobalParams, Supplier, Tender } from "../types";

const TEST_GLOBAL_PARAMS: GlobalParams = {
  defaultMargem: 15,
  defaultImposto: 6,
  regimeTributario: "Simples Nacional",
  custoFixoPerc: 2,
  alertaMargemMinimaPerc: 8,
};

test("editalRfqPipeline: cruza itens com Banco de Preços e sinaliza itens sem histórico", () => {
  const priceBank: PriceBankDataset = {
    products: [
      {
        id: "pb-1",
        nome: "Notebook Corporativo i5 16GB SSD 512GB",
        descricaoDetalhada: "Notebook corporativo i5 16GB SSD 512GB CATMAT 461234",
        categoria: "Eletrônicos / Informática",
        marca: "Dell",
        modelo: "Latitude",
        unidade: "UN",
        sku: "461234",
        ean: "",
        especificacoesTecnicas: "i5 16GB SSD 512GB",
        needsHumanValidation: false,
        criadoEm: "2026-10-01T10:00:00.000Z",
      },
    ],
    records: [
      {
        id: "pbr-1",
        productId: "pb-1",
        productName: "Notebook Corporativo i5 16GB SSD 512GB",
        sourceType: "homologado",
        fornecedorOuOrgao: "Prefeitura Exemplo",
        precoUnitario: 3450,
        quantidade: 10,
        unidade: "UN",
        dataColeta: "2026-10-01",
        uf: "BA",
        municipio: "Salvador",
        origemReferencia: "PNCP",
        condicoesPagamento: "30 dias",
        prazoEntrega: "15 dias",
        freteUnitario: 0,
        impostoPerc: 6,
        custosExtras: 0,
        status: "Válido",
      },
    ],
    stats: {
      totalRecords: 1,
      totalProducts: 1,
      pendingValidationProducts: 0,
      outliersCount: 0,
      min: 3450,
      max: 3450,
      mean: 3450,
      median: 3450,
      variationPerc: 0,
      bySource: {
        cotado: { sourceType: "cotado", label: "Cotado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
        estimado: { sourceType: "estimado", label: "Estimado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
        homologado: { sourceType: "homologado", label: "Homologado", count: 1, outlierCount: 0, min: 3450, max: 3450, mean: 3450, median: 3450, variationPerc: 0 },
        comprado: { sourceType: "comprado", label: "Comprado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
        contratado: { sourceType: "contratado", label: "Contratado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
      },
      timeSeries: [],
      byUf: [],
      bySupplier: [],
      byOrgan: [],
    },
    hiddenSourcesForRole: [],
  };

  const suppliers: Supplier[] = [
    {
      id: "sup-info",
      razaoSocial: "Tech Gov Distribuidora LTDA",
      nomeFantasia: "Tech Gov",
      cnpj: "12345678000199",
      categoria: "Eletrônicos / Informática",
      whatsapp: "71999999999",
      cidadeUf: "Salvador/BA",
      prazoEntrega: "7 dias",
      avaliacao: 5,
      ocorrencias: [],
      produtos: [
        { id: "sp-1", nome: "Notebook Corporativo i5 16GB", preco: 3100, dataCotacao: "2026-10-01" },
      ],
    },
  ];

  const items = [
    {
      id: "it-1",
      numero: 1,
      descricao: "Aquisição de Notebook Corporativo i5 16GB SSD CATMAT 461234",
      termoBusca: "notebook i5",
      unidade: "Unidade",
      qtd: 10,
      valorRef: 4000,
    },
    {
      id: "it-2",
      numero: 2,
      descricao: "Reagente Laboratorial Específico Ultrapuro XYZ-9988",
      termoBusca: "reagente xyz-9988",
      unidade: "Caixa",
      qtd: 4,
      valorRef: 800,
    },
  ];

  const cross = crossCheckEditalItemsWithPriceBank({ items, priceBank, suppliers });
  assert.equal(cross["it-1"].semHistorico, false);
  assert.equal(cross["it-1"].catmatCode, "461234");
  assert.equal(cross["it-1"].referencePrice, 3450);
  assert.equal(cross["it-1"].supplierCatalogPrice, 3100);

  assert.equal(cross["it-2"].semHistorico, true);
  assert.equal(cross["it-2"].sourceLabel, "Sem histórico de preço");

  assert.equal(normalizePipelineItemUnit("Unidade"), "UN");
  assert.equal(normalizePipelineItemUnit("Caixa"), "CX");

  const matchedSups = matchCompatibleSuppliersForEdital({
    items,
    tenderCategory: "Eletrônicos / Informática",
    suppliers,
  });
  assert.equal(matchedSups.length, 1);
  assert.equal(matchedSups[0].supplierId, "sup-info");
});

test("habilitacaoDossier: Trava de Compliance bloqueia certidão ausente/vencida/anterior à sessão e aceita quando regularizada", () => {
  const baseTender: Tender = {
    ...(INITIAL_TENDERS[0] || {
      id: "t-gate",
      orgao: "Prefeitura Teste",
      numeroPregao: "PE 10/2026",
      portal: "Compras.gov.br",
      objeto: "Aquisição de Equipamentos",
      dataSessao: "2026-12-20",
      prazoImpugnacao: "2026-12-15",
      valorEstimado: 50000,
      criterioJulgamento: "Menor Preço por Item",
      status: "Aguardando Aprovação Financeira",
      resultado: "Em Andamento",
      valorFinalVencedor: 0,
      observacaoFinanceiro: "",
      aprovadoPor: "",
      dataAprovacao: "",
      empenho: { numero: "", valor: 0, dataEmissao: "", prazoEntregaDias: 15, status: "Não Emitido" },
      dossieDisputa: [],
      historicoLances: [],
      riscos: { atestado: "", entregaGarantia: "", amostra: "", penalidade: "" },
      itens: [],
    }),
    id: "t-gate",
    dataSessao: "2026-12-20",
    exigenciasEdital: [
      {
        id: "req-fgts",
        categoria: "Fiscal, Social e Trabalhista",
        titulo: "Certidão de Regularidade FGTS",
        descricao: "CRF vigente",
        obrigatorio: true,
        documentoSugeridoId: "fixed-doc-fgts",
      },
    ],
  };

  // Sem anexos nos docs obrigatórios -> deve bloquear
  const blockedMissing = evaluateTenderComplianceGate({
    tender: baseTender,
    complianceDocs: INITIAL_COMPLIANCE_DOCS.map((d) => ({
      ...d,
      arquivoNome: undefined,
      arquivoPath: undefined,
      arquivoDataUrl: undefined,
    })),
    nowMs: Date.parse("2026-12-01T12:00:00-03:00"),
  });
  assert.equal(blockedMissing.passed, false);
  assert.ok(blockedMissing.missingDocs.length > 0);

  // Todos os obrigatórios fixos anexados, mas FGTS vence antes da sessão (2026-12-10 < 2026-12-20)
  const docsWithExpiringFgts: ComplianceDoc[] = ensureMandatoryComplianceDocs([]).map((d) => ({
    ...d,
    arquivoNome: `${d.id}.pdf`,
    arquivoDataUrl: "data:application/pdf;base64,JVBERi0xLjQ=",
    validade:
      d.id === "fixed-doc-fgts"
        ? "2026-12-10"
        : d.categoria === "Documentos Fixos"
          ? ""
          : "2027-06-30",
  }));

  const blockedExpiring = evaluateTenderComplianceGate({
    tender: baseTender,
    complianceDocs: docsWithExpiringFgts,
    nowMs: Date.parse("2026-12-01T12:00:00-03:00"),
  });
  assert.equal(blockedExpiring.passed, false);
  assert.ok(blockedExpiring.blockingReasons.some((r) => r.includes("Validade insuficiente")));

  // Todos os obrigatórios válidos após a sessão -> deve liberar
  const validDocs: ComplianceDoc[] = docsWithExpiringFgts.map((d) => ({
    ...d,
    validade: d.validade ? "2027-06-30" : "",
  }));
  const passedGate = evaluateTenderComplianceGate({
    tender: baseTender,
    complianceDocs: validDocs,
    nowMs: Date.parse("2026-12-01T12:00:00-03:00"),
    sanctionsCheck: {
      cnpj: INITIAL_COMPANY.cnpj,
      consultadoEm: "2026-12-01T12:00:00.000Z",
      fonte: "CGU",
      status: "needs_credentials",
      impedimentoEncontrado: null,
      registrosCeis: [],
      registrosCnep: [],
      mensagem: "Sem chave",
    },
  });
  assert.equal(passedGate.passed, true);
  assert.ok(passedGate.cguWarning?.includes("PORTAL_TRANSPARENCIA_API_KEY"));

  // Sanção ativa na CGU bloqueia mesmo com certidões em dia
  const blockedCgu = evaluateTenderComplianceGate({
    tender: baseTender,
    complianceDocs: validDocs,
    nowMs: Date.parse("2026-12-01T12:00:00-03:00"),
    sanctionsCheck: {
      cnpj: INITIAL_COMPANY.cnpj,
      consultadoEm: "2026-12-01T12:00:00.000Z",
      fonte: "CGU",
      status: "ok",
      impedimentoEncontrado: true,
      registrosCeis: [{ id: 1 }],
      registrosCnep: [],
      mensagem: "Sancionada",
    },
  });
  assert.equal(blockedCgu.passed, false);
  assert.ok(blockedCgu.blockingReasons.some((r) => r.includes("CEIS/CNEP")));
});

test("dailyDigest: oculta seção financeira para perfil tecnico ao formatar texto externo", () => {
  const now = new Date("2026-12-07T11:00:00.000Z");
  const digestTec = buildDailyDigest({
    activeRole: "tecnico",
    tenders: INITIAL_TENDERS,
    complianceDocs: INITIAL_COMPLIANCE_DOCS,
    radarOpportunities: [],
    radarKeywords: [],
    newRadarOpportunityIds: [],
    financeiroLancamentos: [
      {
        id: "fin-1",
        tipo: "pagar",
        descricao: "Boleto Fornecedor",
        categoria: "Fornecedor",
        contraparte: "Fornecedor ABC",
        documentoRef: "NF-1001",
        valor: 2500,
        dataVencimento: "2026-12-07",
        status: "Pendente",
        contaBancaria: "Banco Inter PJ",
        formaPagamento: "PIX",
        conciliadoBancario: false,
      },
    ],
    issuedNfes: [],
    warranties: [],
    globalParams: TEST_GLOBAL_PARAMS,
    mentions: [],
    now,
  });
  assert.equal(digestTec.financeAndNfe.length, 0);
  const formatted = formatDailyDigestExternalText(digestTec);
  assert.ok(!formatted.message.includes("Boleto Fornecedor"));
});

test("organIntelligence: sinaliza amostra pequena (< 5) e consolida vencedores recorrentes", () => {
  const smallSample = aggregateOrganCompetitiveIntelligence({
    orgaoNome: "Prefeitura Municipal de Salvador",
    targetObjeto: "Aquisição de computadores notebook",
    contracts: [
      {
        numeroControlePNCP: "13927801000149-2-000001/2026",
        objetoContrato: "Aquisição de computadores desktop e notebook",
        nomeRazaoSocialFornecedor: "Alfa Tech LTDA",
        niFornecedor: "11222333000144",
        valorEstimado: 100000,
        valorGlobal: 82000,
        dataPublicacaoPncp: "2026-10-10",
      },
      {
        numeroControlePNCP: "13927801000149-2-000002/2026",
        objetoContrato: "Aquisição de material de limpeza",
        nomeRazaoSocialFornecedor: "Beta Clean LTDA",
        niFornecedor: "22333444000155",
        valorEstimado: 50000,
        valorGlobal: 45000,
        dataPublicacaoPncp: "2026-10-12",
      },
    ],
  });

  assert.equal(smallSample.sampleSize, 2);
  assert.equal(smallSample.smallSampleWarning, true);
  assert.equal(smallSample.avgDiscountPerc, 14);
  assert.equal(smallSample.similarObjectSampleSize, 1);
  assert.equal(smallSample.similarObjectAvgDiscountPerc, 18);
  assert.equal(smallSample.topWinners[0].nome, "Alfa Tech LTDA");
});
