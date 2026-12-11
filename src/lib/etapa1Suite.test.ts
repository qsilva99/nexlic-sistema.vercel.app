import assert from "node:assert/strict";
import test from "node:test";
import { hashIcsToken } from "../../server/routes/agenda";
import {
  extractMentionedUsersFromText,
  isCommentUnreadForUser,
} from "../components/CommentThread";
import {
  DEFAULT_PLAYBOOK_TEMPLATES,
  executePlaybookTrigger,
} from "./automationEngine";
import {
  buildIcsCalendar,
  buildUnifiedAgendaEvents,
  computeAgendaWindowAlerts,
} from "./agenda";
import { addBusinessDays, addLocalDays } from "./dates";
import {
  buildKanbanTransitionPatch,
  computeKanbanConversionStats,
  computeKanbanStageMetrics,
  resolveTenderKanbanStage,
  validateKanbanTransition,
} from "./kanban";
import {
  canUserDecideProposalApproval,
  evaluateProposalRules,
  resolveProposalExportPermission,
  validateApprovalDecisionInput,
} from "./proposalApprovals";
import type {
  ArpContract,
  ComplianceDoc,
  CoreTask,
  EntityComment,
  FinanceiroLancamento,
  FinancialGuarantee,
  LogisticsDelivery,
  PenaltyRecord,
  ProposalApprovalRecord,
  ProposalApprovalRule,
  RbacUser,
  Tender,
} from "../types";

const BASE_REF_ISO = "2026-12-11";

function makeTender(overrides: Partial<Tender> = {}): Tender {
  return {
    id: overrides.id || "tender-1",
    numeroPregao: overrides.numeroPregao || "PE 001/2026",
    orgao: overrides.orgao || "Prefeitura Municipal de Teste",
    portal: overrides.portal || "Compras.gov.br",
    objeto: overrides.objeto || "Aquisição de equipamentos de informática",
    valorEstimado: overrides.valorEstimado ?? 100000,
    dataSessao: overrides.dataSessao || addLocalDays(BASE_REF_ISO, 3),
    prazoImpugnacao: overrides.prazoImpugnacao || "",
    criterioJulgamento: overrides.criterioJulgamento || "Menor Preço por Item",
    status: overrides.status || "Em Cotação",
    resultado: overrides.resultado || "Em Andamento",
    valorFinalVencedor: overrides.valorFinalVencedor ?? 0,
    observacaoFinanceiro: overrides.observacaoFinanceiro || "",
    aprovadoPor: overrides.aprovadoPor || "",
    dataAprovacao: overrides.dataAprovacao || "",
    empenho: overrides.empenho || {
      numero: "",
      dataRecebimento: "",
      prazoEntregaDias: 0,
      qtdConferida: "",
      valorConferido: 0,
      statusExecucao: "Aguardando",
    },
    riscos: overrides.riscos || {
      qualificacaoTecnica: "",
      amostras: "",
      entregaGarantia: "",
      alertasCriticos: "",
    },
    itens: overrides.itens || [],
    dossieDisputa: overrides.dossieDisputa || [],
    historicoLances: overrides.historicoLances || [],
    exigenciasEdital: overrides.exigenciasEdital || [],
    ...overrides,
  };
}

// ============================================================================
// 1. AGENDA UNIFICADA + RBAC + .ICS REVOGÁVEL
// ============================================================================

test("Agenda Unificada: consolida 8 fontes e oculta financeiro/garantias/valorMulta para Técnico (RBAC)", () => {
  const tenders: Tender[] = [
    makeTender({
      id: "lic-1",
      prazoImpugnacao: addLocalDays(BASE_REF_ISO, 1),
      empenho: {
        numero: "NE-2026/10",
        dataRecebimento: BASE_REF_ISO,
        prazoEntregaDias: 7,
        qtdConferida: "10",
        valorConferido: 50000,
        statusExecucao: "Em Produção",
      },
    }),
  ];
  const complianceDocs: ComplianceDoc[] = [
    {
      id: "cert-1",
      nome: "CND Federal",
      orgaoEmissor: "Receita Federal",
      emissao: BASE_REF_ISO,
      validade: addLocalDays(BASE_REF_ISO, 7),
    },
  ];
  const arpContracts: ArpContract[] = [
    {
      id: "arp-1",
      numeroAta: "ARP 10/2026",
      numeroPregao: "PE 001/2026",
      orgao: "Secretaria de Saúde",
      tipoInstrumento: "ARP",
      objeto: "Suprimentos",
      dataAssinatura: BASE_REF_ISO,
      dataVigenciaFim: addLocalDays(BASE_REF_ISO, 30),
      status: "Vigente",
      itens: [],
      empenhosParciais: [],
    },
  ];
  const logisticsDeliveries: LogisticsDelivery[] = [
    {
      id: "log-1",
      origemTipo: "empenho",
      orgao: "Secretaria de Educação",
      numeroPregao: "PE 002/2026",
      enderecoEntrega: "Rua Central, 100",
      responsavelRecebimento: "João",
      contatoRecebimento: "71999990000",
      prazoContratual: addLocalDays(BASE_REF_ISO, 5),
      prazoPrevistoEntrega: addLocalDays(BASE_REF_ISO, 1),
      etapaAtual: "transporte",
      status: "Em Transporte",
      itens: [],
      transportadora: "Expresso",
      fretePrevisto: 200,
      freteRealizado: 0,
      comprovantes: [],
      historico: [],
      criadoPor: "Admin",
      criadoEm: BASE_REF_ISO,
      atualizadoEm: BASE_REF_ISO,
    },
  ];
  const financeiroLancamentos: FinanceiroLancamento[] = [
    {
      id: "fin-1",
      tipo: "pagar",
      categoria: "Fornecedor",
      descricao: "Fatura servidor cloud",
      contraparte: "Cloud Ltda",
      documentoRef: "NF-123",
      valor: 4500,
      dataVencimento: addLocalDays(BASE_REF_ISO, 3),
      status: "Pendente",
      contaBancaria: "BB",
      formaPagamento: "PIX",
      conciliadoBancario: false,
    },
  ];
  const coreTasks: CoreTask[] = [
    {
      id: "task-1",
      titulo: "Enviar proposta assinada",
      descricao: "Conferir anexos",
      categoria: "Comercial",
      prioridade: "alta",
      status: "a fazer",
      prazo: BASE_REF_ISO,
      responsavelNome: "Maria",
      criadoPor: "Admin",
      origem: "manual",
      comentarios: [],
      anexos: [],
      historico: [],
      visivelTecnico: true,
      criadoEm: BASE_REF_ISO,
    },
  ];
  const penalties: PenaltyRecord[] = [
    {
      id: "pen-1",
      empresaId: "emp-1",
      orgao: "Prefeitura X",
      cnpjOrgao: "12345678000199",
      contratoRef: "CT 99/2026",
      tipo: "multa",
      resumo: "Atraso na entrega",
      dataNotificacao: BASE_REF_ISO,
      prazoDefesaDiasUteis: 5,
      dataLimiteDefesa: addLocalDays(BASE_REF_ISO, 5),
      valorMulta: 12000,
      status: "em prazo",
      criadoPor: "Admin",
      criadoEm: BASE_REF_ISO,
      atualizadoEm: BASE_REF_ISO,
    },
  ];
  const financialGuarantees: FinancialGuarantee[] = [
    {
      id: "gar-1",
      empresaId: "emp-1",
      orgao: "Tribunal Estadual",
      numeroPregao: "PE 055/2026",
      tipo: "seguro-garantia",
      valor: 30000,
      custo: 600,
      emissor: "Seguradora Alfa",
      apolice: "AP-001",
      dataInicio: BASE_REF_ISO,
      dataVencimento: addLocalDays(BASE_REF_ISO, 10),
      status: "ativa",
      observacoes: "",
      criadoEm: BASE_REF_ISO,
      atualizadoEm: BASE_REF_ISO,
    },
  ];

  const adminEvents = buildUnifiedAgendaEvents({
    activeRole: "admin",
    tenders,
    complianceDocs,
    arpContracts,
    logisticsDeliveries,
    financeiroLancamentos,
    coreTasks,
    penalties,
    financialGuarantees,
    referenceIso: BASE_REF_ISO,
  });

  const tecnicoEvents = buildUnifiedAgendaEvents({
    activeRole: "tecnico",
    tenders,
    complianceDocs,
    arpContracts,
    logisticsDeliveries,
    financeiroLancamentos,
    coreTasks,
    penalties,
    financialGuarantees,
    referenceIso: BASE_REF_ISO,
  });

  // Admin vê todas as 8 origens (10 eventos no cenário acima)
  assert.equal(adminEvents.length, 10);
  assert.ok(adminEvents.some((e) => e.tipo === "financeiro"));
  assert.ok(adminEvents.some((e) => e.tipo === "garantia"));
  const adminPen = adminEvents.find((e) => e.tipo === "defesa_penalidade");
  assert.equal(adminPen?.valor, 12000);

  // Técnico não vê financeiro nem garantias nem valores financeiros
  assert.ok(!tecnicoEvents.some((e) => e.tipo === "financeiro"));
  assert.ok(!tecnicoEvents.some((e) => e.tipo === "garantia"));
  const tecPen = tecnicoEvents.find((e) => e.tipo === "defesa_penalidade");
  assert.equal(tecPen?.valor, undefined);
  const tecLic = tecnicoEvents.find((e) => e.id === "ag-lic-sessao-lic-1");
  assert.equal(tecLic?.valor, undefined);

  // Alertas de janela D-7, D-3, D-1, HOJE
  const alerts = computeAgendaWindowAlerts(adminEvents, BASE_REF_ISO);
  assert.ok(alerts.some((a) => a.windowLabel === "HOJE" && a.event.tipo === "tarefa"));
  assert.ok(alerts.some((a) => a.windowLabel === "D-1" && a.event.tipo === "entrega_empenho"));
  assert.ok(alerts.some((a) => a.windowLabel === "D-3" && a.event.tipo === "financeiro"));
  assert.ok(alerts.some((a) => a.windowLabel === "D-7" && a.event.tipo === "certidao"));

  // Exportação RFC 5545 (.ics) + hash SHA-256 do token
  const ics = buildIcsCalendar(tecnicoEvents);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /VERSION:2\.0/);
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /END:VCALENDAR$/);
  assert.ok(!ics.includes("Fatura servidor cloud"));

  const hashA = hashIcsToken("token-secreto-123");
  const hashB = hashIcsToken("token-secreto-123");
  assert.equal(hashA, hashB);
  assert.equal(hashA.length, 64);
  assert.notEqual(hashA, "token-secreto-123");
});

// ============================================================================
// 2. COMENTÁRIOS E @MENÇÕES COMPARTILHADOS
// ============================================================================

test("Comentários & @Menções: extrai usuários mencionados e detecta leitura por usuário", () => {
  const team: RbacUser[] = [
    {
      id: "u-1",
      nome: "Carlos Silva",
      email: "carlos@nexlic.com.br",
      whatsapp: "71999990001",
      cargo: "Diretor",
      role: "admin",
      isDefaultApprover: true,
      ativo: true,
    },
    {
      id: "u-2",
      nome: "Ana Souza",
      email: "ana.fin@nexlic.com.br",
      whatsapp: "71999990002",
      cargo: "Financeiro",
      role: "financeiro",
      isDefaultApprover: false,
      ativo: true,
    },
  ];

  const mentioned = extractMentionedUsersFromText(
    "Favor revisar certidão @Ana antes da sessão!",
    team
  );
  assert.equal(mentioned.length, 1);
  assert.equal(mentioned[0].id, "u-2");

  const comment: EntityComment = {
    id: "c-1",
    empresaId: "emp-1",
    entidadeTipo: "licitacao",
    entidadeId: "lic-1",
    autorId: "u-1",
    autorNome: "Carlos Silva",
    autorPerfil: "admin",
    texto: "Favor revisar certidão @Ana antes da sessão!",
    mencionados: ["u-2"],
    lidoPor: ["u-1"],
    criadoEm: "2026-12-11T10:00:00.000Z",
  };

  assert.equal(isCommentUnreadForUser(comment, "u-2", "Ana Souza"), true);
  assert.equal(isCommentUnreadForUser(comment, "u-1", "Carlos Silva"), false);

  const readComment: EntityComment = { ...comment, lidoPor: ["u-1", "u-2"] };
  assert.equal(isCommentUnreadForUser(readComment, "u-2", "Ana Souza"), false);
});

// ============================================================================
// 3. FUNIL KANBAN DE LICITAÇÕES + TAXA DE CONVERSÃO
// ============================================================================

test("Funil Kanban: classifica estágios, calcula valor ponderado/conversão e exige motivo ao perder", () => {
  const tenders: Tender[] = [
    makeTender({ id: "t-prosp", valorEstimado: 100000, status: "Em Cotação" }),
    makeTender({
      id: "t-win",
      orgao: "Prefeitura Alfa",
      numeroPregao: "PE 10/2026",
      valorEstimado: 200000,
      valorFinalVencedor: 180000,
      resultado: "Ganho / Homologado",
      kanbanStage: "vencida",
    }),
    makeTender({
      id: "t-loss",
      orgao: "Prefeitura Alfa",
      numeroPregao: "DI 05/2026 Dispensa",
      valorEstimado: 50000,
      status: "Ajuste Solicitado",
      resultado: "Perdida",
      kanbanStage: "perdida",
      motivoPerda: "Preço acima da referência",
    }),
  ];

  assert.equal(resolveTenderKanbanStage(tenders[0]), "prospeccao");
  assert.equal(resolveTenderKanbanStage(tenders[1]), "vencida");
  assert.equal(resolveTenderKanbanStage(tenders[2]), "perdida");

  const metrics = computeKanbanStageMetrics(tenders);
  assert.equal(metrics.totalBruto, 100000 + 180000 + 50000);
  // Ponderado: 100k*0.15 + 180k*1 + 50k*0 = 195k
  assert.equal(metrics.totalPonderado, 195000);

  const conv = computeKanbanConversionStats(tenders);
  assert.equal(conv.totalDecididas, 2);
  assert.equal(conv.totalVencidas, 1);
  assert.equal(conv.totalPerdidas, 1);
  assert.equal(conv.overallTaxaConversaoPerc, 50);
  assert.equal(conv.porOrgao[0].chave, "Prefeitura Alfa");
  assert.equal(conv.porOrgao[0].taxaConversaoPerc, 50);
  assert.ok(conv.porModalidade.some((m) => m.chave === "Dispensa Eletrônica"));

  const badMove = validateKanbanTransition("perdida", " ");
  assert.equal(badMove.ok, false);
  const okMove = validateKanbanTransition("perdida", "Desclassificação técnica");
  assert.equal(okMove.ok, true);

  const patchRes = buildKanbanTransitionPatch(
    tenders[0],
    "perdida",
    "Desclassificação técnica"
  );
  assert.equal(patchRes.patch.kanbanStage, "perdida");
  assert.equal(patchRes.patch.status, "Ajuste Solicitado");
  assert.equal(patchRes.patch.motivoPerda, "Desclassificação técnica");
  assert.match(patchRes.auditSummary, /Motivo: Desclassificação técnica/);
});

// ============================================================================
// 4. ALÇADAS DE APROVAÇÃO DE PROPOSTAS
// ============================================================================

test("Alçadas de Proposta: detecta violações, bloqueia exportação até aprovação e valida RBAC/justificativa", () => {
  const rules: ProposalApprovalRule[] = [
    {
      id: "rule-1",
      empresaId: "emp-1",
      nome: "Alçada Margem 10% / Teto 200k",
      margemLiquidaMinimaPerc: 10,
      valorTotalMaximo: 200000,
      descontoMaximoPerc: 20,
      perfilAprovador: "admin",
      ativa: true,
      atualizadoPor: "Admin",
      atualizadoEm: BASE_REF_ISO,
    },
  ];

  const okEval = evaluateProposalRules({
    rules,
    valorTotal: 150000,
    margemLiquidaPerc: 14,
    descontoSobreEditalPerc: 12,
  });
  assert.equal(okEval.requiresApproval, false);

  const violatedEval = evaluateProposalRules({
    rules,
    valorTotal: 250000,
    margemLiquidaPerc: 6.5,
    descontoSobreEditalPerc: 28,
  });
  assert.equal(violatedEval.requiresApproval, true);
  assert.equal(violatedEval.requiredApproverRole, "admin");
  assert.equal(violatedEval.reasons.length, 3);

  // Sem solicitação -> exportação bloqueada
  const blockedNoRequest = resolveProposalExportPermission({
    evaluation: violatedEval,
    approvals: [],
    licitacaoId: "lic-1",
  });
  assert.equal(blockedNoRequest.allowed, false);
  assert.equal(blockedNoRequest.status, "bloqueada");

  // Com solicitação aprovada -> exportação liberada
  const approvedRecord: ProposalApprovalRecord = {
    id: "apr-1",
    empresaId: "emp-1",
    propostaId: "prop-lic-1-padrao-14133",
    licitacaoId: "lic-1",
    numeroPregao: "PE 001/2026",
    orgao: "Prefeitura",
    regraId: "rule-1",
    regraNome: "Alçada Margem 10% / Teto 200k",
    motivosViolacao: ["Margem abaixo do piso"],
    valorTotal: 250000,
    margemLiquidaPerc: 6.5,
    descontoSobreEditalPerc: 28,
    status: "aprovado",
    perfilAprovador: "admin",
    solicitadoPorId: "u-fin",
    solicitadoPorNome: "Financeiro",
    decididoPorId: "u-adm",
    decididoPorNome: "Admin",
    justificativa: "Estratégia de entrada em conta âncora",
    criadoEm: "2026-12-11T10:00:00.000Z",
    decididoEm: "2026-12-11T10:05:00.000Z",
  };

  const allowedAfterApproval = resolveProposalExportPermission({
    evaluation: violatedEval,
    approvals: [approvedRecord],
    licitacaoId: "lic-1",
  });
  assert.equal(allowedAfterApproval.allowed, true);
  assert.equal(allowedAfterApproval.status, "aprovada");

  // RBAC e validação de justificativa
  assert.equal(canUserDecideProposalApproval("tecnico", "financeiro"), false);
  assert.equal(canUserDecideProposalApproval("financeiro", "admin"), false);
  assert.equal(canUserDecideProposalApproval("financeiro", "financeiro"), true);
  assert.equal(canUserDecideProposalApproval("admin", "admin"), true);
  assert.equal(validateApprovalDecisionInput("ok").ok, false);
  assert.equal(validateApprovalDecisionInput("Margem compensada no frete").ok, true);
});

// ============================================================================
// 5. PLAYBOOKS AUTOMÁTICOS PÓS-EVENTO
// ============================================================================

test("Playbooks Automáticos: gera tarefas com prazos em dias úteis e evita duplicidade por idempotência", () => {
  // 2026-12-11 é sexta-feira -> +1 dia útil = 2026-12-14 (segunda-feira)
  const firstRun = executePlaybookTrigger({
    trigger: "licitacao_ganha",
    templates: DEFAULT_PLAYBOOK_TEMPLATES,
    existingExecutions: [],
    existingTasks: [],
    empresaId: "emp-1",
    entityId: "lic-ganha-1",
    entityLabel: "PE 009/2026 • Prefeitura Sul",
    tenderId: "lic-ganha-1",
    numeroPregao: "PE 009/2026",
    actorName: "Admin",
    baseDateIso: BASE_REF_ISO,
  });

  assert.equal(firstRun.skippedDuplicate, false);
  assert.ok(firstRun.execution);
  assert.ok(firstRun.newTasks.length >= 3);
  assert.equal(firstRun.newTasks[0].status, "a fazer");
  assert.equal(firstRun.newTasks[0].origem, "workflow");
  assert.equal(
    firstRun.newTasks[0].prazo,
    addBusinessDays(BASE_REF_ISO, DEFAULT_PLAYBOOK_TEMPLATES[0].itens[0].prazoDiasUteis)
  );
  assert.equal(firstRun.newTasks[0].prazo, "2026-12-14");
  assert.ok(firstRun.newEvent);
  assert.ok(firstRun.newNotification);

  // Segunda execução automática do mesmo gatilho + entidade deve ser bloqueada por idempotência
  const secondRun = executePlaybookTrigger({
    trigger: "licitacao_ganha",
    templates: DEFAULT_PLAYBOOK_TEMPLATES,
    existingExecutions: firstRun.execution ? [firstRun.execution] : [],
    existingTasks: firstRun.newTasks,
    empresaId: "emp-1",
    entityId: "lic-ganha-1",
    entityLabel: "PE 009/2026 • Prefeitura Sul",
    tenderId: "lic-ganha-1",
    numeroPregao: "PE 009/2026",
    actorName: "Admin",
    baseDateIso: BASE_REF_ISO,
  });

  assert.equal(secondRun.skippedDuplicate, true);
  assert.equal(secondRun.newTasks.length, 0);
});
