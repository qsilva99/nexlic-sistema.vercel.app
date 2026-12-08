import test from "node:test";
import assert from "node:assert/strict";
import {
  computeFinancialGuaranteeAlerts,
  getGuaranteeCostForTarget,
  sumAllGuaranteesCost,
} from "./financialGuarantees";
import {
  computePenaltyAlerts,
  computePenaltyDefenseDeadline,
  getOrgPenaltySummary,
} from "./penalties";
import {
  buildPostMortemFromTender,
  buildPostMortemXlsxBuffer,
  isPostMortemOutcomeResult,
} from "./disputePostMortem";
import {
  buildEstimatedVsRealizedComparison,
  computeTenderProfitabilityOverview,
} from "./pricingEngine";
import {
  maskSearchItemForRole,
  sanitizeSearchFilterTerm,
  type ServerGlobalSearchItem,
} from "../../server/routes/search";
import type {
  FinancialGuarantee,
  FinancialRecord,
  GlobalParams,
  PenaltyRecord,
  PortalFee,
  Tender,
} from "../types";

const BASE_PARAMS: GlobalParams = {
  defaultImposto: 6,
  defaultMargem: 18,
  nfeCancelamentoPrazoHoras: 24,
  custoFixoPerc: 2,
};

const BASE_PORTAL_FEES: PortalFee[] = [
  { id: "pf-pncp", portal: "PNCP", tipo: "percentual", valor: 0, observacao: "Isento" },
];

function makeGuarantee(overrides: Partial<FinancialGuarantee>): FinancialGuarantee {
  return {
    id: "g-1",
    tipo: "seguro-garantia",
    numeroPregao: "PE 10/2026",
    orgao: "Prefeitura Teste",
    valor: 50000,
    custo: 850,
    emissor: "Seguradora Alfa",
    apolice: "AP-001",
    dataInicio: "2026-01-01",
    dataVencimento: "2026-10-30",
    status: "ativa",
    observacoes: "",
    criadoEm: "2026-01-01T10:00:00.000Z",
    atualizadoEm: "2026-01-01T10:00:00.000Z",
    ...overrides,
  };
}

function makeTender(overrides: Partial<Tender> = {}): Tender {
  return {
    id: "t-1",
    numeroPregao: "PE 10/2026",
    orgao: "Prefeitura Teste",
    portal: "PNCP",
    objeto: "Aquisição de equipamentos de informática",
    categoria: "Informática",
    dataSessao: "2026-10-01",
    prazoImpugnacao: "2026-09-25",
    valorEstimado: 10000,
    criterioJulgamento: "Menor Preço por Item",
    status: "Aprovado para Disputa",
    resultado: "",
    valorFinalVencedor: 0,
    observacaoFinanceiro: "",
    aprovadoPor: "Admin",
    dataAprovacao: "2026-09-20",
    empenho: {
      numero: "",
      dataRecebimento: "",
      prazoEntregaDias: 15,
      qtdConferida: "",
      valorConferido: 0,
      statusExecucao: "Pendente",
    },
    dossieDisputa: [],
    historicoLances: [],
    riscos: {
      qualificacaoTecnica: "",
      amostras: "",
      entregaGarantia: "",
      alertasCriticos: "",
    },
    itens: [
      {
        id: "it-1",
        numero: 1,
        descricao: "Notebook Corporativo",
        unidade: "UN",
        qtd: 10,
        valorRef: 1000,
        termoBusca: "notebook",
        custoFornecedor: 600,
        frete: 20,
        marcaModelo: "Dell Latitude",
        concorrenteAtual: 0,
        meuLanceAtual: 900,
        impostoPerc: 6,
        margemPerc: 18,
      },
    ],
    ...overrides,
  };
}

test("financialGuarantees: detecta D-30, D-15, D-7, vencida e lembrete de devolução de caução", () => {
  const today = "2026-10-01";
  const list: FinancialGuarantee[] = [
    makeGuarantee({ id: "g-d30", dataVencimento: "2026-10-26" }), // +25d -> D-30
    makeGuarantee({ id: "g-d15", dataVencimento: "2026-10-14" }), // +13d -> D-15
    makeGuarantee({ id: "g-d7", tipo: "caução", dataVencimento: "2026-10-06" }), // +5d -> D-7 + devolucao_caucao
    makeGuarantee({ id: "g-venc", dataVencimento: "2026-09-28" }), // -3d -> vencida
    makeGuarantee({ id: "g-lib", status: "liberada", dataVencimento: "2026-10-02" }), // ignorada
  ];

  const alerts = computeFinancialGuaranteeAlerts(list, today);
  const milestones = alerts.map((a) => `${a.guaranteeId}:${a.milestone}`);

  assert.ok(milestones.includes("g-d30:D-30"));
  assert.ok(milestones.includes("g-d15:D-15"));
  assert.ok(milestones.includes("g-d7:D-7"));
  assert.ok(milestones.includes("g-d7:devolucao_caucao"));
  assert.ok(milestones.includes("g-venc:vencida"));
  assert.ok(!alerts.some((a) => a.guaranteeId === "g-lib"));
});

test("financialGuarantees: evita dupla contagem de custo e deduz da margem e do DRE", () => {
  const g1 = makeGuarantee({
    id: "g-1",
    licitacaoId: "t-1",
    numeroPregao: "PE 10/2026",
    custo: 400,
  });
  const g2 = makeGuarantee({
    id: "g-2",
    contratoId: "c-99",
    numeroPregao: "OUTRO",
    custo: 250,
  });

  // Match simultâneo por licitacaoId e numeroPregao não duplica g-1
  const targetCost = getGuaranteeCostForTarget([g1, g2], {
    licitacaoId: "t-1",
    numeroPregao: "PE 10/2026",
  });
  assert.equal(targetCost, 400);
  assert.equal(sumAllGuaranteesCost([g1, g2]), 650);

  const tender = makeTender({ resultado: "Vencida", valorFinalVencedor: 9000 });
  const withoutGuarantee = computeTenderProfitabilityOverview(
    tender,
    6,
    18,
    { tipo: "percentual", valor: 0, label: "PNCP" },
    2,
    undefined,
    undefined,
    undefined,
    undefined,
    0
  );
  const withGuarantee = computeTenderProfitabilityOverview(
    tender,
    6,
    18,
    { tipo: "percentual", valor: 0, label: "PNCP" },
    2,
    undefined,
    undefined,
    undefined,
    undefined,
    400
  );
  assert.equal(
    Number((withoutGuarantee.lucroLiquidoTotal - withGuarantee.lucroLiquidoTotal).toFixed(2)),
    400
  );

  const rec: FinancialRecord = {
    id: "fr-1",
    licitacaoId: "t-1",
    numeroPregao: "PE 10/2026",
    orgao: "Prefeitura Teste",
    fornecedor: "Distribuidora Alfa",
    itensCobertos: "Notebook Corporativo",
    garantiaMeses: 12,
    numeroNfCompra: "100",
    nfCompraNome: "nf-compra-100.xml",
    numeroNfVenda: "200",
    nfVendaNome: "nf-venda-200.xml",
    numeroEmpenho: "NE-2026-01",
    valorCompra: 6200,
    freteTotal: 0,
    custoParticipacao: 0,
    impostosValor: 540,
    valorVenda: 9000,
    statusRecebimento: "Pago",
    dataRegistro: "2026-10-05",
    dataEmissao: "2026-10-05",
  };
  const dreNoG = buildEstimatedVsRealizedComparison(
    [tender],
    BASE_PORTAL_FEES,
    BASE_PARAMS,
    [rec],
    [],
    []
  );
  const dreWithG = buildEstimatedVsRealizedComparison(
    [tender],
    BASE_PORTAL_FEES,
    BASE_PARAMS,
    [rec],
    [],
    [g1]
  );
  assert.equal(
    Number((dreNoG.totais.lucroRealizado - dreWithG.totais.lucroRealizado).toFixed(2)),
    400
  );
});

test("penalties: calcula prazo em dias úteis pulando fim de semana, gera alertas D-5/D-2 e resume por órgão", () => {
  // 2026-10-02 é sexta-feira; +5 dias úteis => sexta seguinte 2026-10-09
  assert.equal(computePenaltyDefenseDeadline("2026-10-02", 5), "2026-10-09");
  // +3 dias úteis a partir de sexta 2026-10-02 => quarta 2026-10-07
  assert.equal(computePenaltyDefenseDeadline("2026-10-02", 3), "2026-10-07");

  const penalties: PenaltyRecord[] = [
    {
      id: "p-d2",
      tipo: "multa",
      orgao: "Secretaria Estadual de Saúde",
      cnpjOrgao: "12.345.678/0001-90",
      contratoRef: "CT 12/2026",
      dataNotificacao: "2026-10-01",
      prazoDefesaDiasUteis: 5,
      dataLimiteDefesa: "2026-10-08",
      status: "em prazo",
      valorMulta: 2500,
      resumo: "Atraso na entrega",
      criadoEm: "2026-10-01T10:00:00.000Z",
      atualizadoEm: "2026-10-01T10:00:00.000Z",
    },
    {
      id: "p-d5",
      tipo: "advertência",
      orgao: "Prefeitura de Feira",
      cnpjOrgao: "",
      contratoRef: "ARP 04/2026",
      dataNotificacao: "2026-10-01",
      prazoDefesaDiasUteis: 5,
      dataLimiteDefesa: "2026-10-11",
      status: "em prazo",
      valorMulta: 0,
      resumo: "Notificação preventiva",
      criadoEm: "2026-10-01T10:00:00.000Z",
      atualizadoEm: "2026-10-01T10:00:00.000Z",
    },
    {
      id: "p-done",
      tipo: "multa",
      orgao: "Secretaria Estadual de Saúde",
      cnpjOrgao: "12345678000190",
      contratoRef: "CT 01/2026",
      dataNotificacao: "2026-09-01",
      prazoDefesaDiasUteis: 5,
      dataLimiteDefesa: "2026-09-08",
      status: "defesa apresentada",
      valorMulta: 1000,
      resumo: "Arquivada",
      criadoEm: "2026-09-01T10:00:00.000Z",
      atualizadoEm: "2026-09-05T10:00:00.000Z",
    },
  ];

  const alerts = computePenaltyAlerts(penalties, "2026-10-06");
  assert.equal(alerts.length, 2);
  assert.equal(alerts.find((a) => a.penaltyId === "p-d2")?.severidade, "critical");
  assert.equal(alerts.find((a) => a.penaltyId === "p-d5")?.severidade, "warning");

  const summary = getOrgPenaltySummary(penalties, { cnpj: "12.345.678/0001-90" });
  assert.equal(summary.total, 2);
  assert.equal(summary.emPrazo, 1);
});

test("disputePostMortem: identifica resultados finais, calcula gap percentual e exporta XLSX válido", () => {
  assert.equal(isPostMortemOutcomeResult("Ganho / Homologado"), true);
  assert.equal(isPostMortemOutcomeResult("Perdida"), true);
  assert.equal(isPostMortemOutcomeResult("Desclassificada"), true);
  assert.equal(isPostMortemOutcomeResult("Em Análise"), false);

  const lostTender = makeTender({
    id: "t-loss",
    resultado: "Perdida",
    valorFinalVencedor: 8100, // nosso menor lance = 10 * 900 = 9000 -> diferença 10%
  });
  const pm = buildPostMortemFromTender(lostTender, {
    empresaId: "emp-1",
    globalParams: BASE_PARAMS,
    portalFees: BASE_PORTAL_FEES,
    override: {
      vencedorNome: "Concorrente Beta Ltda",
      motivoPerda: "Preço",
      licoesAprendidas: "Negociar tabela OEM antecipadamente.",
    },
  });

  assert.equal(pm.resultado, "Perdido");
  assert.equal(pm.meuMenorLance, 9000);
  assert.equal(pm.precoVencedor, 8100);
  assert.equal(pm.diferencaPercentual, 10);
  assert.ok(pm.margemFinalPerc > 0);

  const xlsxBytes = buildPostMortemXlsxBuffer([pm], false);
  assert.ok(xlsxBytes.byteLength > 100);
  // Assinatura ZIP/XLSX ("PK")
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);

  const maskedBytes = buildPostMortemXlsxBuffer([pm], true);
  assert.ok(maskedBytes.byteLength > 100);
});

test("globalSearch: sanitiza operadores PostgREST e mascara valores para perfil tecnico", () => {
  const dirty = "pregao%10,or(status.eq.Ganho);'\"\\*";
  const cleaned = sanitizeSearchFilterTerm(dirty);
  assert.ok(!/[%*(),.'"\\;]/.test(cleaned));
  assert.ok(cleaned.includes("pregao"));

  const sample: ServerGlobalSearchItem = {
    id: "lic-1",
    title: "PE 10/2026 — Prefeitura",
    subtitle: "Aquisição de TI • R$ 150.000,00",
    category: "Licitação",
    tab: "analisador",
    tenderId: "lic-1",
    source: "server",
  };

  const maskedTecnico = maskSearchItemForRole(sample, "tecnico");
  assert.ok(!maskedTecnico.subtitle.includes("150.000"));
  assert.ok(maskedTecnico.subtitle.includes("Valor restrito"));

  const fullAdmin = maskSearchItemForRole(sample, "admin");
  assert.equal(fullAdmin.subtitle, sample.subtitle);
});
