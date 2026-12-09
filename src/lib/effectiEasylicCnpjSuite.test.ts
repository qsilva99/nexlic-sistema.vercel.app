import assert from "node:assert/strict";
import test from "node:test";
import { TAB_TITLES } from "../data/seed";
import {
  getDynamicSystemUpdates,
  getNexlicBuildInfo,
  hasUnreadSystemUpdates,
  markSystemUpdatesSeen,
} from "../data/systemUpdates";
import {
  buildAiLearnedPreferences,
  computeLearnedScoreAdjustment,
  resetRadarTriageLearning,
} from "./aiTriageLearning";
import { addLocalDays, todayLocalISO } from "./dates";
import { compareEditalVsPortalDescriptions } from "./editalCrossCheck";
import { computeAutomatedBidSuggestion } from "./pricingEngine";
import { scoreRadarOpportunityDeterministic } from "./radarAdherence";
import type {
  CompanyProfile,
  GlobalParams,
  PortalFeeConfig,
  RadarOpportunity,
  RadarTriageFeedbackEntry,
  TenderItem,
} from "../types";

const BASE_COMPANY: CompanyProfile = {
  razaoSocial: "NEXLIC Suprimentos Ltda",
  nomeFantasia: "NEXLIC Suprimentos",
  cnpj: "12.345.678/0001-90",
  ie: "12345678",
  im: "87654321",
  endereco: "Salvador - BA",
  telefone: "(71) 3333-0000",
  whatsapp: "(71) 99999-0000",
  email: "contato@nexlic.com.br",
  regimeTributario: "Simples Nacional",
  enquadramento: "EPP",
  cnaePrincipal: "47.51-2-01 - Comércio varejista especializado de equipamentos de informática",
  banco: "Banco do Brasil",
  agencia: "1234-5",
  conta: "98765-4",
  pix: "12.345.678/0001-90",
  representante: "Ana Souza",
  cpfRepresentante: "111.222.333-44",
  cargoRepresentante: "Sócia-Administradora",
  portalConnections: [
    {
      id: "conn-1",
      portal: "Compras.gov.br",
      ativo: true,
      tipoAutenticacao: "govbr_senha",
      operadorNome: "Ana Souza",
      urlPortal: "https://www.comprasnet.gov.br",
    },
  ],
};

const BASE_PARAMS: GlobalParams = {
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

test("Navigation: TAB_TITLES contempla aba analise-cnpj", () => {
  assert.ok(TAB_TITLES["analise-cnpj"], "Esperado título cadastrado para analise-cnpj");
});

test("IA de Triagem: recalibra Radar conforme aprovações, rejeições e permite reset", async () => {
  const entries: RadarTriageFeedbackEntry[] = [
    {
      id: "fb-1",
      opportunityKey: "op-app-1",
      decision: "approve",
      objeto: "Aquisição de notebooks corporativos e monitores LED",
      orgao: "Universidade Federal da Bahia",
      uf: "BA",
      valorEstimado: 150000,
      tokens: ["notebooks", "corporativos", "monitores"],
      createdBy: "Ana",
      createdAt: new Date().toISOString(),
    },
    {
      id: "fb-2",
      opportunityKey: "op-app-2",
      decision: "approve",
      objeto: "Fornecimento de computadores desktops e notebooks",
      orgao: "Secretaria Estadual da Bahia",
      uf: "BA",
      valorEstimado: 220000,
      tokens: ["computadores", "desktops", "notebooks"],
      createdBy: "Ana",
      createdAt: new Date().toISOString(),
    },
    {
      id: "fb-3",
      opportunityKey: "op-rej-1",
      decision: "reject",
      reason: "Região distante",
      objeto: "Locação de geradores diesel e manutenção preventiva",
      orgao: "Prefeitura de Boa Vista",
      uf: "RR",
      valorEstimado: 90000,
      tokens: ["locacao", "geradores", "diesel", "manutencao", "preventiva"],
      createdBy: "Ana",
      createdAt: new Date().toISOString(),
    },
    {
      id: "fb-4",
      opportunityKey: "op-rej-2",
      decision: "reject",
      reason: "Serviço/Locação",
      objeto: "Contratação de locação de impressoras multifuncionais com manutenção",
      orgao: "Prefeitura de Boa Vista",
      uf: "RR",
      valorEstimado: 80000,
      tokens: ["locacao", "impressoras", "multifuncionais", "manutencao"],
      createdBy: "Ana",
      createdAt: new Date().toISOString(),
    },
  ];

  const learned = buildAiLearnedPreferences(entries);
  assert.equal(learned.approvedCount, 2);
  assert.equal(learned.rejectedCount, 2);
  assert.ok((learned.positiveTokenWeights["notebooks"] || 0) > 1);
  assert.ok((learned.avoidedUfs["RR"] || 0) >= 2);

  const adjApprove = computeLearnedScoreAdjustment({
    text: "Aquisição de notebooks e monitores para laboratório",
    uf: "BA",
    learned,
  });
  const adjReject = computeLearnedScoreAdjustment({
    text: "Locação de geradores com manutenção preventiva",
    uf: "RR",
    learned,
  });

  assert.ok(adjApprove.delta > 0, `Esperado delta positivo, recebido ${adjApprove.delta}`);
  assert.ok(adjReject.delta < 0, `Esperado delta negativo, recebido ${adjReject.delta}`);

  const opLiked: RadarOpportunity = {
    id: "op-target-1",
    numeroControlePNCP: "11111111000111-1-000001/2026",
    cnpjOrgao: "11111111000111",
    anoCompra: 2026,
    sequencialCompra: 1,
    orgao: "Secretaria de Educação BA",
    uf: "BA",
    municipio: "Salvador",
    portal: "Compras.gov.br",
    modalidade: "Pregão Eletrônico",
    objeto: "Aquisição de notebooks e monitores corporativos",
    categoria: "TI",
    valorEstimado: 120000,
    dataEncerramento: addLocalDays(todayLocalISO(), 10),
    linkPncp: "https://pncp.gov.br",
    itensSugeridos: [],
  };

  const baseAdherence = scoreRadarOpportunityDeterministic(opLiked, {
    company: BASE_COMPANY,
    globalParams: BASE_PARAMS,
    complianceDocs: [],
    inventory: [],
    suppliers: [],
    catalogProducts: [],
    priceBankDataset: null,
  });
  const learnedAdherence = scoreRadarOpportunityDeterministic(opLiked, {
    company: BASE_COMPANY,
    globalParams: BASE_PARAMS,
    complianceDocs: [],
    inventory: [],
    suppliers: [],
    catalogProducts: [],
    priceBankDataset: null,
    learnedPreferences: learned,
  });

  assert.ok(
    learnedAdherence.score > baseAdherence.score,
    `Score calibrado (${learnedAdherence.score}) deveria superar base (${baseAdherence.score})`
  );

  const reset = await resetRadarTriageLearning("00000000-0000-0000-0000-000000000001");
  assert.equal(reset.learned.totalDecisions, 0);
});

test("Comparador Edital x Portal: identifica compatíveis (nota 1) e divergentes com Regra de Ouro (nota >= 3)", () => {
  const rows = compareEditalVsPortalDescriptions(
    [
      {
        itemNumero: 1,
        descricao: "Resma papel A4 75g/m2 caixa com 10 resmas",
        unidade: "CX",
        qtd: 50,
      },
      {
        itemNumero: 2,
        descricao:
          "Nobreak senoidal 1500VA bivolt 115V/220V com 8 tomadas e bateria interna 12V 9Ah",
        unidade: "UN",
        qtd: 20,
      },
    ],
    [
      {
        itemNumero: 1,
        descricao: "Resma papel A4 75g/m2 caixa com 10 resmas",
        unidade: "CX",
        qtd: 50,
      },
      {
        itemNumero: 2,
        descricao: "Estabilizador simples 300VA monovolt",
        unidade: "CX",
        qtd: 10,
      },
    ]
  );

  assert.equal(rows.length, 2);
  assert.equal(rows[0].notaDivergencia, 1);
  assert.equal(rows[0].alertaRegraOuro, false);

  assert.ok(rows[1].notaDivergencia >= 3, `Esperada nota >= 3, recebida ${rows[1].notaDivergencia}`);
  assert.equal(rows[1].alertaRegraOuro, true);
  assert.ok(rows[1].recomendacao.toLowerCase().includes("regra de ouro"));
});

test("Robô de Lances: calcula próximo lance seguro, aplica trava de piso e oculta piso/margem para perfil tecnico", () => {
  const item: TenderItem = {
    id: "item-robo-1",
    numero: 1,
    descricao: "Notebook corporativo i5 16GB 512GB",
    unidade: "UN",
    qtd: 10,
    valorRef: 4200,
    termoBusca: "notebook corporativo",
    custoFornecedor: 3000,
    frete: 50,
    impostoPerc: 6,
    margemPerc: 15,
    marcaModelo: "Dell Latitude",
    meuLanceAtual: 4100,
    concorrenteAtual: 3950,
    biddingStrategy: {
      ativo: true,
      modo: "cobrir_primeiro",
      decrementoTipo: "fixo",
      decrementoValor: 25,
      intervaloSegundos: 5,
      travaPisoAtiva: true,
    },
  };

  const adminSafe = computeAutomatedBidSuggestion({
    item,
    defaultTaxPerc: 6,
    defaultMarginPerc: 15,
    activeRole: "admin",
    portalFee: PORTAL_ISENTO,
    totalItemsCount: 1,
  });

  assert.equal(adminSafe.suggestedUnitPrice, 3925);
  assert.equal(adminSafe.travaAtivada, false);
  assert.ok(adminSafe.floorUnitPrice !== null && adminSafe.floorUnitPrice > 3050);
  assert.ok(adminSafe.marginAtSuggestedPerc !== null && adminSafe.marginAtSuggestedPerc > 10);

  // Concorrente muito abaixo do piso rentável -> trava rígida deve segurar no piso
  const itemBelowFloor: TenderItem = {
    ...item,
    concorrenteAtual: 3100,
  };

  const adminLocked = computeAutomatedBidSuggestion({
    item: itemBelowFloor,
    defaultTaxPerc: 6,
    defaultMarginPerc: 15,
    activeRole: "admin",
    portalFee: PORTAL_ISENTO,
    totalItemsCount: 1,
  });

  assert.equal(adminLocked.travaAtivada, true);
  assert.equal(adminLocked.suggestedUnitPrice, adminLocked.floorUnitPrice);
  assert.equal(adminLocked.competitorBeatPossible, false);

  // Perfil técnico NÃO recebe valor monetário de piso nem margem percentual
  const techLocked = computeAutomatedBidSuggestion({
    item: itemBelowFloor,
    defaultTaxPerc: 6,
    defaultMarginPerc: 15,
    activeRole: "tecnico",
    portalFee: PORTAL_ISENTO,
    totalItemsCount: 1,
  });

  assert.equal(techLocked.travaAtivada, true);
  assert.equal(techLocked.floorUnitPrice, null);
  assert.equal(techLocked.marginAtSuggestedPerc, null);
  assert.ok(!techLocked.explanation.includes("R$"), "Explicação para técnico não deve expor valor R$ do piso");
});

test("Atualizações Dinâmicas: gera entrada automática do build e controla estado lido/não-lido", () => {
  const buildInfo = getNexlicBuildInfo();
  assert.ok(buildInfo.version.startsWith("v"));
  assert.match(buildInfo.buildDateBR, /^\d{2}\/\d{2}\/\d{4}$/);
  assert.match(buildInfo.buildDateTimeBR, /^\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}$/);

  const dynamicList = getDynamicSystemUpdates();
  assert.ok(dynamicList.length > 0);
  assert.equal(dynamicList[0].isAutoBuild, true);
  assert.equal(dynamicList[0].data, buildInfo.buildDateBR);
  assert.ok(dynamicList.some((u) => u.targetTab === "analise-cnpj"));

  // Em ambiente Node sem localStorage, hasUnreadSystemUpdates permanece true; com mock localStorage alterna
  const store = new Map<string, string>();
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  try {
    assert.equal(hasUnreadSystemUpdates(), true);
    markSystemUpdatesSeen(buildInfo.buildId);
    assert.equal(hasUnreadSystemUpdates(), false);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      (globalThis as Record<string, unknown>).localStorage = prevStorage;
    }
  }
});
