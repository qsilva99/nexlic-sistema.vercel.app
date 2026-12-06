import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCompetitiveOutcomesView,
  buildConsolidatedCatalog,
  buildConsolidatedPublicOrgs,
  buildCorporateDocTemplateContent,
  canCompleteLogisticsDelivery,
  canUserAccessCorporateDoc,
  computeStrategicOverview,
  computeTeamProductivity,
} from "./enterpriseSuite.ts";
import { INITIAL_COMPANY } from "../data/seed.ts";
import type {
  ArpContract,
  AuditLog,
  CoreTask,
  CorporateDocument,
  FinancialRecord,
  IssuedNfe,
  LogisticsDelivery,
  RadarOpportunity,
  StrategicGoal,
  Tender,
} from "../types.ts";

test("COMANDO 06: deduplicates public orgs by CNPJ/normalized name and hides finance from tecnico", () => {
  const tenders: Tender[] = [
    {
      id: "t1",
      portal: "Compras.gov.br",
      numeroPregao: "PE 01/2026",
      orgao: "Prefeitura Municipal de Salvador",
      objeto: "Equipamentos",
      dataSessao: "2026-12-01",
      prazoImpugnacao: "2026-11-28",
      valorEstimado: 100000,
      criterioJulgamento: "Menor Preço",
      status: "Aprovado para Disputa",
      resultado: "Ganha",
      valorFinalVencedor: 90000,
      observacaoFinanceiro: "",
      aprovadoPor: "Admin",
      dataAprovacao: "2026-11-25",
      empenho: {
        numero: "EMP-1",
        dataRecebimento: "2026-12-02",
        prazoEntregaDias: 15,
        qtdConferida: "10",
        valorConferido: 90000,
        statusExecucao: "Em Execução",
      },
      dossieDisputa: [],
      historicoLances: [],
      riscos: {
        qualificacaoTecnica: "",
        amostras: "",
        entregaGarantia: "",
        alertasCriticos: "",
      },
      itens: [],
    },
  ];
  const contracts: ArpContract[] = [
    {
      id: "arp1",
      numeroAta: "ATA 01/2026",
      numeroPregao: "PE 01/2026",
      orgao: "PREFEITURA MUNICIPAL DE SALVADOR",
      cnpjOrgao: "13.927.801/0001-49",
      objeto: "Fornecimento de equipamentos",
      dataAssinatura: "2026-12-02",
      dataVigenciaFim: "2027-12-02",
      status: "Vigente",
      itens: [
        {
          id: "i1",
          numero: 1,
          descricao: "Item A",
          unidade: "UN",
          qtdRegistrada: 10,
          qtdEmpenhada: 2,
          valorUnitario: 9000,
        },
      ],
      empenhosParciais: [],
    },
  ];
  const issuedNfes: IssuedNfe[] = [
    {
      id: "nfe1",
      numero: "001",
      serie: "1",
      modelo: "55",
      ambiente: "Homologação",
      finalidade: "1 - Normal",
      naturezaOperacao: "Venda",
      cfopPrincipal: "5102",
      dataEmissao: "2026-12-03",
      chaveAcesso: "123",
      protocolo: "456",
      status: "Autorizada",
      licitacaoId: "t1",
      numeroPregao: "PE 01/2026",
      numeroEmpenho: "EMP-1",
      destinatarioNome: "Prefeitura de Salvador",
      destinatarioCnpj: "13.927.801/0001-49",
      destinatarioIe: "ISENTO",
      destinatarioEndereco: "Praça Municipal",
      destinatarioMunicipio: "Salvador",
      destinatarioUf: "BA",
      destinatarioCep: "40020-010",
      modalidadeFrete: "0",
      transportadoraNome: "Frota",
      transportadoraCnpj: "",
      volumes: 1,
      pesoBrutoKg: 10,
      formaPagamento: "PIX",
      itens: [],
      valorProdutos: 50000,
      valorFrete: 0,
      valorDesconto: 0,
      valorImpostosEstimados: 3000,
      valorTotal: 50000,
      informacoesComplementares: "",
      xmlContent: "",
    },
  ];
  const financialRecords: FinancialRecord[] = [];
  const radarOpportunities: RadarOpportunity[] = [];

  const adminView = buildConsolidatedPublicOrgs({
    savedOrgs: [],
    tenders,
    arpContracts: contracts,
    financialRecords,
    issuedNfes,
    radarOpportunities,
    activeRole: "admin",
  });
  assert.equal(adminView.length, 1);
  assert.equal(adminView[0].totalFaturado, 50000);

  const techView = buildConsolidatedPublicOrgs({
    savedOrgs: [],
    tenders,
    arpContracts: contracts,
    financialRecords,
    issuedNfes,
    radarOpportunities,
    activeRole: "tecnico",
  });
  assert.equal(techView[0].totalFaturado, 0);
  assert.equal(techView[0].totalRecebido, 0);
});

test("COMANDO 08: blocks delivery completion without proof attachment or formal manual justification", () => {
  const baseDelivery: LogisticsDelivery = {
    id: "d1",
    origemTipo: "contrato_ata",
    orgao: "Órgão Teste",
    enderecoEntrega: "Rua A",
    responsavelRecebimento: "Maria",
    contatoRecebimento: "71 99999-0000",
    prazoContratual: "2026-12-20",
    prazoPrevistoEntrega: "2026-12-18",
    etapaAtual: "transporte",
    status: "Em Transporte",
    itens: [],
    transportadora: "Frota",
    fretePrevisto: 100,
    freteRealizado: 100,
    comprovantes: [],
    historico: [],
    criadoPor: "Admin",
    criadoEm: "2026-12-01T10:00:00Z",
    atualizadoEm: "2026-12-01T10:00:00Z",
  };

  assert.equal(canCompleteLogisticsDelivery(baseDelivery).ok, false);
  assert.equal(
    canCompleteLogisticsDelivery({
      ...baseDelivery,
      justificativaConclusaoManual: "Recebido presencialmente pelo fiscal matrícula 9012",
    }).ok,
    true
  );
  assert.equal(
    canCompleteLogisticsDelivery({
      ...baseDelivery,
      comprovantes: [
        {
          id: "p1",
          tipo: "Canhoto",
          nome: "canhoto.pdf",
          enviadoPor: "Admin",
          enviadoEm: "2026-12-05T10:00:00Z",
        },
      ],
    }).ok,
    true
  );
});

test("COMANDO 10 & 11: catalog deduplicates by SKU and doc RBAC + templates prefill company data", () => {
  const catalog = buildConsolidatedCatalog({
    customProducts: [],
    inventory: [
      {
        id: "inv1",
        sku: "SKU-100",
        nome: "Notebook Corporativo i5",
        categoria: "TI",
        unidade: "UN",
        localizacao: "A1",
        quantidadeAtual: 5,
        estoqueMinimo: 2,
        custoMedioUnitario: 2800,
        precoBaseVenda: 3600,
        ultimaAtualizacao: "2026-12-01",
        reservas: [],
        movimentacoes: [],
      },
    ],
    suppliers: [
      {
        id: "s1",
        razaoSocial: "Fornecedor Alpha",
        nomeFantasia: "Alpha",
        cnpj: "11.111.111/0001-11",
        cidadeUf: "Salvador/BA",
        categoria: "TI",
        whatsapp: "71 99999-0000",
        prazoEntrega: "5 dias",
        avaliacao: 5,
        ocorrencias: [],
        produtos: [
          {
            id: "sp1",
            sku: "SKU-100",
            nome: "Notebook Corporativo i5",
            preco: 2700,
            dataCotacao: "2026-12-01",
          },
        ],
      },
    ],
    priceBank: {
      products: [],
      records: [],
      hiddenSourcesForRole: [],
      stats: {
        totalRecords: 0,
        totalProducts: 0,
        pendingValidationProducts: 0,
        outliersCount: 0,
        min: 0,
        max: 0,
        mean: 0,
        median: 0,
        variationPerc: 0,
        bySource: {
          cotado: { sourceType: "cotado", label: "Cotado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
          estimado: { sourceType: "estimado", label: "Estimado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
          homologado: { sourceType: "homologado", label: "Homologado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
          comprado: { sourceType: "comprado", label: "Comprado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
          contratado: { sourceType: "contratado", label: "Contratado", count: 0, outlierCount: 0, min: 0, max: 0, mean: 0, median: 0, variationPerc: 0 },
        },
        timeSeries: [],
        byUf: [],
        bySupplier: [],
        byOrgan: [],
      },
    },
    tenders: [],
  });
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].fornecedoresVinculados.length, 1);

  const tpl = buildCorporateDocTemplateContent("declaracao-inexistencia-fatos", INITIAL_COMPANY);
  assert.ok(tpl.conteudo.includes(INITIAL_COMPANY.razaoSocial));

  const restrictedDoc: CorporateDocument = {
    id: "doc1",
    pasta: "Financeiro",
    categoria: "Contratos",
    titulo: "Contrato Confidencial",
    conteudoTexto: "Texto",
    versaoAtual: 1,
    versoes: [],
    perfisPermitidos: ["admin", "financeiro"],
    statusAprovacao: "Aprovado Internamente",
    elaboradoPor: "Admin",
    elaboradoEm: "2026-12-01T10:00:00Z",
    atualizadoEm: "2026-12-01T10:00:00Z",
  };
  assert.equal(canUserAccessCorporateDoc(restrictedDoc, "tecnico"), false);
  assert.equal(canUserAccessCorporateDoc(restrictedDoc, "financeiro"), true);
});

test("COMANDO 12, 14 & 15: team productivity isolates non-admin, competitive intel merges wins, and goals respect tecnico RBAC", () => {
  const tasks: CoreTask[] = [
    {
      id: "tsk1",
      titulo: "Conferir certidão",
      categoria: "Habilitação",
      prioridade: "alta",
      status: "feito",
      responsavelNome: "Carlos Técnico",
      prazo: "2026-12-10",
      criadoPor: "Admin",
      origem: "manual",
      comentarios: [],
      anexos: [],
      historico: [],
      visivelTecnico: true,
      criadoEm: new Date().toISOString(),
      concluidoEm: new Date().toISOString(),
    },
    {
      id: "tsk2",
      titulo: "Fechar DRE",
      categoria: "Financeiro",
      prioridade: "alta",
      status: "feito",
      responsavelNome: "Ana Financeiro",
      prazo: "2026-12-10",
      criadoPor: "Admin",
      origem: "manual",
      comentarios: [],
      anexos: [],
      historico: [],
      visivelTecnico: false,
      criadoEm: new Date().toISOString(),
      concluidoEm: new Date().toISOString(),
    },
  ];
  const logs: AuditLog[] = [];

  const nonAdminProd = computeTeamProductivity({
    tenders: [],
    tasks,
    auditLogs: logs,
    legalProcedures: [],
    corporateDocs: [],
    periodDays: 30,
    moduleFilter: "Todos",
    userFilter: "Todos",
    activeRole: "tecnico",
    currentUserName: "Carlos Técnico",
    knownUsers: [
      { nome: "Carlos Técnico", role: "tecnico" },
      { nome: "Ana Financeiro", role: "financeiro" },
    ],
  });
  assert.equal(nonAdminProd.rows.length, 1);
  assert.equal(nonAdminProd.rows[0].userName, "Carlos Técnico");

  const comp = buildCompetitiveOutcomesView({
    customOutcomes: [],
    tenders: [],
    savedCompetitors: [
      {
        id: "sc1",
        cnpj: "22.222.222/0001-22",
        razaoSocial: "Concorrente Beta",
        historicoVitorias: [
          {
            numeroControlePNCP: "0001/2026",
            orgao: "Estado BA",
            objeto: "TI",
            valorHomologado: 45000,
            descontoPerc: 12,
            data: "2026-12-01",
          },
        ],
        observacoes: "",
        salvoEm: "2026-12-01",
      },
    ],
  });
  assert.equal(comp.length, 1);

  const goals: StrategicGoal[] = [
    {
      id: "g1",
      titulo: "Meta Faturamento",
      periodo: "Mensal",
      competencia: "2026-12",
      metrica: "faturamento",
      area: "Financeiro",
      valorMeta: 100000,
      unidade: "BRL",
      criadoPor: "Admin",
      criadoEm: "2026-12-01",
      atualizadoEm: "2026-12-01",
    },
    {
      id: "g2",
      titulo: "Entregas no Prazo",
      periodo: "Mensal",
      competencia: "2026-12",
      metrica: "entregas_no_prazo_perc",
      area: "Operações & Logística",
      valorMeta: 95,
      unidade: "PERC",
      criadoPor: "Admin",
      criadoEm: "2026-12-01",
      atualizadoEm: "2026-12-01",
    },
  ];
  const techOverview = computeStrategicOverview({
    activeRole: "tecnico",
    tenders: [],
    radarOpportunitiesCount: 4,
    financialRecords: [],
    financeiroLancamentos: [],
    issuedNfes: [],
    inventory: [],
    suppliers: [],
    deliveries: [],
    tasks,
    goals,
    monthlyBillingGoal: 100000,
    monthlyProfitGoal: 20000,
  });
  assert.equal(techOverview.financeiro, null);
  assert.equal(techOverview.goalProgress.length, 1);
  assert.equal(techOverview.goalProgress[0].goal.metrica, "entregas_no_prazo_perc");
});
