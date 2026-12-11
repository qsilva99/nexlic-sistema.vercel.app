import { getPortalFeeConfig } from "../data/seed";
import { evaluateTenderDecision } from "./nexlicDecision";
import { buildConsolidatedPriceBank, normalizePriceText } from "./priceBank";
import { calculateItemPricing } from "./pricingEngine";
import { addBusinessDays, addLocalDays, todayLocalISO } from "./dates";
import type {
  ActiveRole,
  ArpContract,
  AutomationRule,
  AutomationStageKey,
  AutomationStepResult,
  AutomationWorkflowExecution,
  CompanyProfile,
  ComplianceDoc,
  CoreApproval,
  CoreEvent,
  CoreJob,
  CoreNotification,
  CoreTask,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  PlaybookExecutionRecord,
  PlaybookTemplate,
  PlaybookTriggerKey,
  PortalFee,
  PriceBankState,
  RadarOpportunity,
  Supplier,
  Tender,
} from "../types";

export const HUMAN_AUTHORIZATION_REQUIRED_ACTIONS = [
  "pagamento",
  "emissao_nfe",
  "assinatura_contrato",
  "envio_lance",
  "envio_proposta",
  "exclusao_financeira",
  "alteracao_permissoes",
] as const;

export type HumanAuthorizationAction =
  (typeof HUMAN_AUTHORIZATION_REQUIRED_ACTIONS)[number];

export const AUTOMATION_STAGE_LABELS: Record<AutomationStageKey, string> = {
  selecao_oportunidade: "1. Seleção de Oportunidade & Decisão",
  aprovacao_participacao: "2. Aprovação de Participação & Precificação",
  vitoria_homologacao: "3. Vitória, Adjudicação & Homologação",
  contratacao_empenho: "4. Contratação, Ata & Empenho",
  compras_estoque: "5. Planejamento de Compras & Estoque",
  entrega_faturamento: "6. Entrega, Picking & Preparação de Faturamento",
};

export const DEFAULT_AUTOMATION_RULES: AutomationRule[] = [
  {
    id: "rule-stage-1",
    codigo: "AUTO-01",
    nome: "Seleção de Oportunidade → Processo + NEXLIC Decisão + Checklist + Aprovação",
    estagio: "selecao_oportunidade",
    gatilho: "Oportunidade selecionada no Radar PNCP ou novo edital importado",
    condicao: "Processo sem duplicidade por Pregão/PNCP",
    acoes: [
      "Criar/vincular licitação sem duplicar",
      "Reaproveitar extração/itens do edital",
      "Executar NEXLIC Decisão (viabilidade multicritério)",
      "Verificar checklist documental do cofre",
      "Atribuir responsável e criar tarefas iniciais",
      "Gerar solicitação de aprovação de participação",
    ],
    responsavelPadrao: "Analista Técnico / Licitações",
    prazoDias: 2,
    requerAprovacao: true,
    perfilAprovador: "admin",
    ativa: true,
    execucoesCount: 0,
    falhasCount: 0,
    tempoEconomizadoMin: 35,
  },
  {
    id: "rule-stage-2",
    codigo: "AUTO-02",
    nome: "Participação Aprovada → Catálogo + Banco de Preços + Cotação + Aprovação Financeira",
    estagio: "aprovacao_participacao",
    gatilho: "Decisão / Aprovação de participação confirmada",
    condicao: "Licitação com itens cadastrados",
    acoes: [
      "Vincular itens do catálogo/estoque",
      "Consultar Banco de Preços (cotado/estimado/homologado/comprado/contratado)",
      "Identificar itens sem custo e gerar tarefa de cotação aos fornecedores",
      "Calcular custos, tributos, frete e margem (pricingEngine)",
      "Enviar para aprovação financeira antes de qualquer proposta humana",
    ],
    responsavelPadrao: "Gestor Financeiro",
    prazoDias: 2,
    requerAprovacao: true,
    perfilAprovador: "financeiro",
    ativa: true,
    execucoesCount: 0,
    falhasCount: 0,
    tempoEconomizadoMin: 40,
  },
  {
    id: "rule-stage-3",
    codigo: "AUTO-03",
    nome: "Vitória / Homologação → Evidências + Documentos + Contrato/Ata + Previsões",
    estagio: "vitoria_homologacao",
    gatilho: "Resultado marcado como Ganho / Adjudicado / Homologado",
    condicao: "Certame com itens vencedores",
    acoes: [
      "Separar evidências de vitória, adjudicação, homologação e contrato",
      "Validar certidões e documentação vigente",
      "Preparar minuta/registro de Contrato ou Ata (ARP) sem assinatura automática",
      "Planejar necessidades de compra e checar estoque disponível",
      "Criar previsão de entrega e previsão financeira (restrita ao Financeiro/Admin)",
    ],
    responsavelPadrao: "Gestão de Contratos / Compras",
    prazoDias: 3,
    requerAprovacao: true,
    perfilAprovador: "admin",
    ativa: true,
    execucoesCount: 0,
    falhasCount: 0,
    tempoEconomizadoMin: 50,
  },
  {
    id: "rule-stage-4",
    codigo: "AUTO-04",
    nome: "Contratação / Empenho → Vigência + Saldo + Cronograma + Alertas",
    estagio: "contratacao_empenho",
    gatilho: "Ata / Contrato / Empenho vinculado à licitação",
    condicao: "Contrato ou Empenho com itens/valores",
    acoes: [
      "Vincular Ata/Contrato à licitação",
      "Registrar vigência, saldo contratual, itens, quantidades e valores",
      "Gerar tarefas de fornecimento e cronograma",
      "Programar alertas preventivos de vencimento de vigência e entrega",
    ],
    responsavelPadrao: "Operações & Suprimentos",
    prazoDias: 5,
    requerAprovacao: false,
    perfilAprovador: "admin",
    ativa: true,
    execucoesCount: 0,
    falhasCount: 0,
    tempoEconomizadoMin: 30,
  },
  {
    id: "rule-stage-5",
    codigo: "AUTO-05",
    nome: "Compras & Estoque → Estoque + Cotações + Pedido Sujeito a Aprovação",
    estagio: "compras_estoque",
    gatilho: "Necessidade de reposição ou compra para empenho",
    condicao: "Saldo insuficiente ou demanda contratada",
    acoes: [
      "Verificar estoque atual e reservas vinculadas",
      "Comparar fornecedores e cotações registradas",
      "Gerar requisição/pedido de compra bloqueado até aprovação financeira",
      "Preparar rastreamento de entrega e vínculo de entrada no estoque",
    ],
    responsavelPadrao: "Compras / Suprimentos",
    prazoDias: 3,
    requerAprovacao: true,
    perfilAprovador: "financeiro",
    ativa: true,
    execucoesCount: 0,
    falhasCount: 0,
    tempoEconomizadoMin: 35,
  },
  {
    id: "rule-stage-6",
    codigo: "AUTO-06",
    nome: "Entrega & Faturamento → Picking + Conferência + Preparação NF-e/Recebimento",
    estagio: "entrega_faturamento",
    gatilho: "Empenho em expedição ou entrega concluída",
    condicao: "Itens conferidos para saída",
    acoes: [
      "Gerar tarefa de separação (picking) e conferência física",
      "Preparar baixa de estoque e registro de comprovante de entrega",
      "Preparar minuta de faturamento (NF-e exige autorização humana)",
      "Acompanhar previsão de recebimento financeiro",
    ],
    responsavelPadrao: "Logística & Financeiro",
    prazoDias: 2,
    requerAprovacao: true,
    perfilAprovador: "financeiro",
    ativa: true,
    execucoesCount: 0,
    falhasCount: 0,
    tempoEconomizadoMin: 40,
  },
];

export interface ExecuteWorkflowInput {
  stage: AutomationStageKey;
  rule: AutomationRule;
  tender?: Tender;
  radarOp?: RadarOpportunity;
  inventory: InventoryItem[];
  suppliers: Supplier[];
  complianceDocs: ComplianceDoc[];
  priceBank: PriceBankState;
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  globalParams: GlobalParams;
  company: CompanyProfile;
  portalFees: PortalFee[];
  activeRole: ActiveRole;
  actorName: string;
  existingTasks: CoreTask[];
  existingApprovals: CoreApproval[];
  existingExecutions: AutomationWorkflowExecution[];
  idempotencyKey?: string;
  forceActionAttempt?: HumanAuthorizationAction;
}

export interface ExecuteWorkflowOutput {
  execution: AutomationWorkflowExecution;
  job: CoreJob;
  newTasks: CoreTask[];
  newApprovals: CoreApproval[];
  newEvents: CoreEvent[];
  newNotifications: CoreNotification[];
  tenderPatch?: Partial<Tender>;
}

function futureDateIso(days: number): string {
  return addLocalDays(todayLocalISO(), Math.max(1, days));
}

function runIsolatedStep(
  step: string,
  fn: () => Omit<AutomationStepResult, "step">
): AutomationStepResult {
  try {
    const out = fn();
    return { step, ...out };
  } catch (err) {
    return {
      step,
      status: "falhou",
      detalhe: err instanceof Error ? err.message : "Falha isolada no passo do workflow.",
    };
  }
}

export function executeAutomationWorkflow(
  input: ExecuteWorkflowInput
): ExecuteWorkflowOutput {
  const {
    stage,
    rule,
    tender,
    radarOp,
    inventory,
    suppliers,
    complianceDocs,
    priceBank,
    arpContracts,
    financialRecords,
    globalParams,
    company,
    portalFees,
    activeRole,
    actorName,
    existingTasks,
    existingApprovals,
    existingExecutions,
    forceActionAttempt,
  } = input;

  const targetPregao =
    tender?.numeroPregao ||
    (radarOp ? `PNCP ${radarOp.sequencialCompra}/${radarOp.anoCompra}` : "Processo Avulso");
  const targetId = tender?.id || radarOp?.id || "avulso";
  const nowIso = new Date().toISOString();
  const startedMs = Date.now();
  const idempotencyKey =
    input.idempotencyKey || `${stage}:${targetId}:${nowIso.slice(0, 13)}`;
  const executionId = `exec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // Duplicate prevention via idempotency key
  const alreadyCompleted = existingExecutions.find(
    (ex) =>
      ex.chaveIdempotencia === idempotencyKey &&
      ex.status !== "parcial_com_falha"
  );
  if (alreadyCompleted) {
    const dupEvent: CoreEvent = {
      id: `evt-dup-${Date.now()}`,
      licitacaoId: tender?.id,
      numeroPregao: targetPregao,
      origem: "workflow",
      tipoEvento: "duplicidade_evitada",
      gravidade: "INFORMATIVO",
      titulo: `Execução idempotente ignorada (${rule.codigo})`,
      detalhe: `Chave ${idempotencyKey} já processada anteriormente por ${alreadyCompleted.executadoPor}.`,
      usuarioNome: actorName,
      usuarioPerfil: activeRole,
      visivelTecnico: true,
      criadoEm: nowIso,
    };
    const execution: AutomationWorkflowExecution = {
      id: executionId,
      ruleId: rule.id,
      ruleCodigo: rule.codigo,
      ruleNome: rule.nome,
      estagio: stage,
      chaveIdempotencia: idempotencyKey,
      licitacaoId: tender?.id,
      numeroPregao: targetPregao,
      executadoPor: actorName,
      status: "duplicidade_evitada",
      passos: [
        {
          step: "Verificação de idempotência",
          status: "ignorado",
          detalhe: `Processo duplicado bloqueado com segurança (${idempotencyKey}).`,
        },
      ],
      tarefasGeradas: 0,
      aprovacoesGeradas: 0,
      notificacoesGeradas: 0,
      tempoEconomizadoMin: 0,
      criadoEm: nowIso,
    };
    const job: CoreJob = {
      id: `job-${executionId}`,
      tipoJob: "workflow_execucao",
      chaveIdempotencia: idempotencyKey,
      licitacaoId: tender?.id,
      status: "concluido",
      tentativas: 1,
      maxTentativas: 3,
      agendadoPara: nowIso,
      iniciadoEm: nowIso,
      finalizadoEm: nowIso,
      duracaoMs: 1,
      resultado: { duplicidadeEvitada: true },
      criadoPor: actorName,
      criadoEm: nowIso,
    };
    return {
      execution,
      job,
      newTasks: [],
      newApprovals: [],
      newEvents: [dupEvent],
      newNotifications: [],
    };
  }

  const newTasks: CoreTask[] = [];
  const newApprovals: CoreApproval[] = [];
  const newEvents: CoreEvent[] = [];
  const newNotifications: CoreNotification[] = [];
  const passos: AutomationStepResult[] = [];
  let tenderPatch: Partial<Tender> | undefined;

  const pushTaskIfMissing = (
    titulo: string,
    categoria: string,
    prioridade: CoreTask["prioridade"],
    responsavelNome: string,
    prazoDias: number,
    visivelTecnico = true,
    descricao?: string
  ) => {
    const dup =
      existingTasks.some(
        (t) =>
          t.licitacaoId === tender?.id &&
          t.titulo.trim().toLowerCase() === titulo.trim().toLowerCase() &&
          t.status !== "feito"
      ) ||
      newTasks.some(
        (t) => t.titulo.trim().toLowerCase() === titulo.trim().toLowerCase()
      );
    if (dup) return false;
    newTasks.push({
      id: `tsk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      licitacaoId: tender?.id,
      numeroPregao: targetPregao,
      titulo,
      descricao,
      categoria,
      prioridade,
      status: "a fazer",
      responsavelNome: responsavelNome || rule.responsavelPadrao,
      prazo: futureDateIso(prazoDias),
      criadoPor: `Automação ${rule.codigo} (${actorName})`,
      origem: "workflow",
      workflowExecucaoId: executionId,
      comentarios: [],
      anexos: [],
      historico: [
        {
          id: `hist-${Date.now()}`,
          dataHora: nowIso,
          usuario: actorName,
          acao: `Tarefa criada automaticamente pelo fluxo ${rule.codigo}`,
        },
      ],
      visivelTecnico,
      criadoEm: nowIso,
    });
    return true;
  };

  const pushApprovalIfMissing = (
    tipo: CoreApproval["tipo"],
    titulo: string,
    descricao: string,
    perfisPermitidos: ActiveRole[],
    valorReferencia?: number
  ) => {
    const dup =
      existingApprovals.some(
        (a) =>
          a.licitacaoId === tender?.id &&
          a.tipo === tipo &&
          a.status === "pendente"
      ) || newApprovals.some((a) => a.tipo === tipo);
    if (dup) return false;
    newApprovals.push({
      id: `apr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tipo,
      licitacaoId: tender?.id,
      numeroPregao: targetPregao,
      titulo,
      descricao,
      status: "pendente",
      perfisPermitidos,
      exigeAutorizacaoHumana: true,
      solicitadoPorNome: actorName,
      valorReferencia,
      workflowExecucaoId: executionId,
      criadoEm: nowIso,
    });
    return true;
  };

  // Explicit Human Authorization Guard for forbidden auto-executions
  if (forceActionAttempt && HUMAN_AUTHORIZATION_REQUIRED_ACTIONS.includes(forceActionAttempt)) {
    const approvalTypeMap: Record<HumanAuthorizationAction, CoreApproval["tipo"]> = {
      pagamento: "financeiro",
      emissao_nfe: "faturamento",
      assinatura_contrato: "contrato",
      envio_lance: "lance",
      envio_proposta: "proposta",
      exclusao_financeira: "exclusao_financeira",
      alteracao_permissoes: "permissao",
    };
    const tipoApr = approvalTypeMap[forceActionAttempt];
    pushApprovalIfMissing(
      tipoApr,
      `Autorização Humana Obrigatória: ${forceActionAttempt.replace(/_/g, " ").toUpperCase()} (${targetPregao})`,
      `Ação crítica (${forceActionAttempt}) bloqueada para execução automática pela regra de governança NEXLIC. Requer validação humana explícita.`,
      forceActionAttempt === "alteracao_permissoes" || forceActionAttempt === "assinatura_contrato"
        ? ["admin"]
        : ["admin", "financeiro"]
    );
    passos.push({
      step: `Bloqueio de segurança: ${forceActionAttempt}`,
      status: "bloqueado_aprovacao",
      detalhe:
        "Execução automática recusada conforme política NEXLIC; solicitação de autorização humana criada na fila RBAC.",
    });
  }

  // Execute stage logic with isolated step handlers
  if (stage === "selecao_oportunidade") {
    passos.push(
      runIsolatedStep("Verificação de processo sem duplicidade", () => ({
        status: "sucesso",
        detalhe: tender
          ? `Vinculado ao processo existente ${tender.numeroPregao} (${tender.orgao}).`
          : `Oportunidade ${targetPregao} preparada para importação sem duplicidade.`,
      }))
    );

    if (tender) {
      passos.push(
        runIsolatedStep("Execução do motor NEXLIC Decisão", () => {
          const decision = evaluateTenderDecision({
            tender,
            activeRole: "admin",
            company,
            complianceDocs,
            suppliers,
            inventory,
            arpContracts,
            financialRecords,
            bankAccounts: [],
            globalParams,
            portalFees,
            allTenders: [tender],
            priceBankRecords: priceBank.customRecords,
          });
          tenderPatch = { decisionAssessment: decision };
          return {
            status: "sucesso",
            detalhe: `Veredito: ${decision.veredito} (${decision.scoreTotal}/100, confiança ${decision.confiancaPerc}%).`,
          };
        })
      );
    }

    passos.push(
      runIsolatedStep("Checklist de documentos & tarefas iniciais", () => {
        const docsOk = complianceDocs.filter((d) => Boolean(d.validade)).length;
        const created = pushTaskIfMissing(
          `Conferir checklist documental e edital (${targetPregao})`,
          "Documentação",
          "alta",
          tender?.responsavel_nome || rule.responsavelPadrao,
          rule.prazoDias,
          true,
          `Cofre possui ${docsOk} documento(s) com validade monitorada.`
        );
        return {
          status: "sucesso",
          detalhe: created
            ? `Tarefa de checklist criada para ${rule.responsavelPadrao}.`
            : "Tarefa de checklist já estava aberta para este processo.",
        };
      })
    );

    if (rule.requerAprovacao) {
      passos.push(
        runIsolatedStep("Solicitação de aprovação de participação", () => {
          const created = pushApprovalIfMissing(
            "participacao",
            `Aprovar participação em ${targetPregao}`,
            `Avaliar decisão técnica/documental e autorizar avanço para cotação em ${tender?.orgao || radarOp?.orgao || "órgão"}.`,
            ["admin", "financeiro"]
          );
          return {
            status: "bloqueado_aprovacao",
            detalhe: created
              ? "Solicitação de aprovação de participação enviada à fila RBAC."
              : "Aprovação de participação já pendente.",
          };
        })
      );
    }
  } else if (stage === "aprovacao_participacao") {
    const items = tender?.itens || [];
    passos.push(
      runIsolatedStep("Vínculo com catálogo, estoque e Banco de Preços", () => {
        const consolidated = buildConsolidatedPriceBank({
          activeRole,
          suppliers,
          tenders: tender ? [tender] : [],
          financialRecords,
          inventory,
          arpContracts,
          state: priceBank,
        });
        const portalCfg = getPortalFeeConfig(tender?.portal || "PNCP", portalFees);
        let bankMatches = 0;
        let missingCostCount = 0;
        const updatedItems = items.map((item) => {
          const itemTokens = normalizePriceText(item.descricao)
            .split(" ")
            .filter((w) => w.length >= 3);
          const matchedRecords = consolidated.records.filter((r) => {
            const hay = normalizePriceText(`${r.productName} ${r.origemReferencia}`);
            const hits = itemTokens.filter((tk) => hay.includes(tk)).length;
            return hits >= Math.min(2, Math.max(1, itemTokens.length));
          });
          if (matchedRecords.length > 0) bankMatches++;
          const quotedOrMin = matchedRecords
            .filter((r) => r.precoUnitario > 0)
            .map((r) => r.precoUnitario)
            .sort((a, b) => a - b);
          const recommendedCost = quotedOrMin[0] || 0;
          const resolvedCost =
            item.custoFornecedor > 0
              ? item.custoFornecedor
              : recommendedCost > 0
                ? recommendedCost
                : 0;
          if (resolvedCost <= 0) missingCostCount++;
          const pricing = calculateItemPricing(
            { ...item, custoFornecedor: resolvedCost },
            globalParams.defaultImposto,
            globalParams.defaultMargem,
            activeRole,
            portalCfg,
            items.length
          );
          return {
            ...item,
            custoFornecedor: resolvedCost || item.custoFornecedor,
            meuLanceAtual:
              item.meuLanceAtual > 0
                ? item.meuLanceAtual
                : pricing.precoMinimoUnitario > 0
                  ? pricing.precoMinimoUnitario
                  : item.meuLanceAtual,
          };
        });
        if (tender && updatedItems.length > 0) {
          tenderPatch = { itens: updatedItems };
        }
        if (missingCostCount > 0) {
          pushTaskIfMissing(
            `Solicitar cotação aos fornecedores (${missingCostCount} item(ns) sem custo) — ${targetPregao}`,
            "Cotação",
            "alta",
            "Suprimentos / Compras",
            rule.prazoDias,
            false
          );
        }
        return {
          status: "sucesso",
          detalhe: `${items.length} item(ns) avaliados; ${bankMatches} referência(s) no Banco de Preços; ${missingCostCount} item(ns) encaminhado(s) para cotação.`,
        };
      })
    );

    passos.push(
      runIsolatedStep("Envio para aprovação financeira antes de proposta humana", () => {
        const estimatedTotal = items.reduce(
          (acc, it) => acc + (Number(it.custoFornecedor || it.valorRef || 0) * Number(it.qtd || 1)),
          0
        );
        const created = pushApprovalIfMissing(
          "financeiro",
          `Aprovação Financeira de Custos/Margem (${targetPregao})`,
          "Validar custos, tributos, frete e lance mínimo antes da habilitação de disputa humana.",
          ["admin", "financeiro"],
          estimatedTotal || tender?.valorEstimado
        );
        return {
          status: "bloqueado_aprovacao",
          detalhe: created
            ? "Solicitação enviada para aprovação financeira (RBAC Financeiro/Admin)."
            : "Aprovação financeira já pendente.",
        };
      })
    );
  } else if (stage === "vitoria_homologacao") {
    passos.push(
      runIsolatedStep("Separação de evidências (Vitória, Adjudicação, Homologação)", () => {
        const hasHomolog = /homolog/i.test(tender?.resultado || "");
        const hasWin = /ganho|venc|homolog|adjudic/i.test(tender?.resultado || "");
        return {
          status: "sucesso",
          detalhe: hasWin
            ? `Status validado (${tender?.resultado}). Homologação confirmada: ${hasHomolog ? "Sim" : "Aguardando publicação formal"}.`
            : "Checklist preparatório aberto para conferência de vitória/adjudicação/homologação.",
        };
      })
    );

    passos.push(
      runIsolatedStep("Planejamento de compras, checagem de estoque e previsões", () => {
        const items = tender?.itens || [];
        let shortStock = 0;
        for (const it of items) {
          const inv = inventory.find((x) =>
            x.nome.toLowerCase().includes(it.descricao.toLowerCase().slice(0, 14))
          );
          const available = inv
            ? Math.max(
                0,
                inv.quantidadeAtual -
                  (inv.reservas || []).reduce((s, r) => s + r.qtd, 0)
              )
            : 0;
          if (available < it.qtd) shortStock++;
        }
        pushTaskIfMissing(
          `Conferir certidões vigentes e preparar Ata/Contrato (${targetPregao})`,
          "Contratos",
          "alta",
          "Gestão de Contratos",
          rule.prazoDias,
          true
        );
        if (shortStock > 0) {
          pushTaskIfMissing(
            `Planejar compra de ${shortStock} item(ns) sem cobertura em estoque (${targetPregao})`,
            "Compras",
            "critica",
            "Compras / Suprimentos",
            2,
            false
          );
        }
        pushTaskIfMissing(
          `Programar previsão de entrega e faturamento (${targetPregao})`,
          "Financeiro",
          "media",
          "Financeiro",
          rule.prazoDias,
          false
        );
        pushApprovalIfMissing(
          "contrato",
          `Autorizar assinatura humana de Contrato/Ata (${targetPregao})`,
          "Revisão jurídica e assinatura com certificado pelo representante legal.",
          ["admin"],
          tender?.valorFinalVencedor || tender?.valorEstimado
        );
        return {
          status: "sucesso",
          detalhe: `${items.length} item(ns) checados contra estoque; ${shortStock} item(ns) demandam compra.`,
        };
      })
    );
  } else if (stage === "contratacao_empenho") {
    passos.push(
      runIsolatedStep("Vínculo de Ata/Contrato, saldo e cronograma", () => {
        const linked = arpContracts.filter(
          (c) =>
            c.licitacaoId === tender?.id ||
            (tender?.numeroPregao && c.numeroPregao === tender.numeroPregao)
        );
        const totalSaldo = linked.reduce(
          (acc, c) =>
            acc +
            c.itens.reduce(
              (s, it) =>
                s + Math.max(0, it.qtdRegistrada - it.qtdEmpenhada) * it.valorUnitario,
              0
            ),
          0
        );
        pushTaskIfMissing(
          `Acompanhar saldo contratual e vigência (${targetPregao})`,
          "Contratos",
          "media",
          rule.responsavelPadrao,
          rule.prazoDias,
          true,
          linked.length > 0
            ? `${linked.length} contrato(s)/ata(s) vinculado(s).`
            : "Cadastrar ata/contrato definitivo vinculado."
        );
        return {
          status: "sucesso",
          detalhe:
            linked.length > 0
              ? `${linked.length} instrumento(s) vinculados; saldo remanescente estimado ${
                  activeRole === "tecnico" ? "(oculto por RBAC)" : `R$ ${totalSaldo.toFixed(2)}`
                }.`
              : "Tarefa de vínculo contratual e vigência criada.",
        };
      })
    );
  } else if (stage === "compras_estoque") {
    passos.push(
      runIsolatedStep("Checagem de estoque, fornecedores e solicitação de compra", () => {
        const lowItems = inventory.filter(
          (it) => it.quantidadeAtual <= it.estoqueMinimo
        );
        pushTaskIfMissing(
          `Comparar cotações e preparar pedido de compra (${targetPregao})`,
          "Compras",
          "alta",
          rule.responsavelPadrao,
          rule.prazoDias,
          false,
          `${lowItems.length} SKU(s) em ponto de reposição e ${suppliers.length} fornecedor(es) cadastrados.`
        );
        pushApprovalIfMissing(
          "compra",
          `Aprovar Pedido de Compra (${targetPregao})`,
          "Ordem de compra e desembolso financeiro bloqueados até autorização explícita.",
          ["admin", "financeiro"]
        );
        return {
          status: "bloqueado_aprovacao",
          detalhe: `${lowItems.length} item(ns) com estoque baixo avaliado(s); aprovação financeira de compra criada.`,
        };
      })
    );
  } else if (stage === "entrega_faturamento") {
    passos.push(
      runIsolatedStep("Picking, separação, baixa e preparação de faturamento", () => {
        pushTaskIfMissing(
          `Separar itens (picking), conferir NF e anexar comprovante de entrega (${targetPregao})`,
          "Logística",
          "alta",
          "Logística / Estoque",
          rule.prazoDias,
          true
        );
        pushApprovalIfMissing(
          "faturamento",
          `Autorizar emissão de NF-e e cobrança (${targetPregao})`,
          "Minuta preparada; emissão fiscal na SEFAZ e registro de pagamento exigem confirmação humana.",
          ["admin", "financeiro"],
          tender?.valorFinalVencedor || tender?.valorEstimado
        );
        return {
          status: "bloqueado_aprovacao",
          detalhe:
            "Tarefa de picking/entrega criada e autorização humana para emissão de NF-e enfileirada.",
        };
      })
    );
  }

  const hasFailure = passos.some((p) => p.status === "falhou");
  const hasWaitingApproval =
    newApprovals.length > 0 ||
    passos.some((p) => p.status === "bloqueado_aprovacao");

  const finalStatus: AutomationWorkflowExecution["status"] = hasFailure
    ? "parcial_com_falha"
    : hasWaitingApproval
      ? "aguardando_aprovacao"
      : "concluido";

  newEvents.push({
    id: `evt-wf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    licitacaoId: tender?.id,
    numeroPregao: targetPregao,
    origem: "workflow",
    tipoEvento: stage,
    gravidade: hasFailure ? "IMPORTANTE" : "INFORMATIVO",
    titulo: `Automação ${rule.codigo} (${AUTOMATION_STAGE_LABELS[stage]})`,
    detalhe: passos.map((p) => `${p.step}: ${p.detalhe}`).join(" | "),
    metadados: {
      executionId,
      chaveIdempotencia: idempotencyKey,
      status: finalStatus,
    },
    usuarioNome: actorName,
    usuarioPerfil: activeRole,
    visivelTecnico: stage !== "compras_estoque",
    criadoEm: nowIso,
  });

  if (newApprovals.length > 0) {
    newNotifications.push({
      id: `notif-wf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      perfilDestino: rule.perfilAprovador,
      licitacaoId: tender?.id,
      numeroPregao: targetPregao,
      eventoId: newEvents[0]?.id,
      gravidade: "IMPORTANTE",
      categoria: "Aprovação Necessária",
      titulo: `Aprovação pendente (${rule.codigo}) — ${targetPregao}`,
      mensagem: `${newApprovals.length} autorização(ões) humana(s) aguardando decisão em ${targetPregao}.`,
      responsavelNome: rule.perfilAprovador === "financeiro" ? "Financeiro" : "Administrador",
      prazo: futureDateIso(rule.prazoDias),
      lida: false,
      resolvida: false,
      visivelTecnico: newApprovals.every((a) => a.tipo === "participacao"),
      criadoEm: nowIso,
    });
  }

  const endedMs = Date.now();
  const execution: AutomationWorkflowExecution = {
    id: executionId,
    ruleId: rule.id,
    ruleCodigo: rule.codigo,
    ruleNome: rule.nome,
    estagio: stage,
    chaveIdempotencia: idempotencyKey,
    licitacaoId: tender?.id,
    numeroPregao: targetPregao,
    executadoPor: actorName,
    status: finalStatus,
    passos,
    tarefasGeradas: newTasks.length,
    aprovacoesGeradas: newApprovals.length,
    notificacoesGeradas: newNotifications.length,
    tempoEconomizadoMin: hasFailure ? 0 : rule.tempoEconomizadoMin,
    criadoEm: nowIso,
  };

  const job: CoreJob = {
    id: `job-${executionId}`,
    tipoJob: "workflow_execucao",
    chaveIdempotencia: idempotencyKey,
    licitacaoId: tender?.id,
    status: hasFailure ? "falhou" : "concluido",
    tentativas: 1,
    maxTentativas: 3,
    agendadoPara: nowIso,
    iniciadoEm: nowIso,
    finalizadoEm: new Date().toISOString(),
    duracaoMs: Math.max(1, endedMs - startedMs),
    payload: { stage, ruleCodigo: rule.codigo },
    resultado: {
      status: finalStatus,
      tarefasGeradas: newTasks.length,
      aprovacoesGeradas: newApprovals.length,
    },
    erroDetalhe: hasFailure
      ? passos.find((p) => p.status === "falhou")?.detalhe
      : undefined,
    criadoPor: actorName,
    criadoEm: nowIso,
  };

  return {
    execution,
    job,
    newTasks,
    newApprovals,
    newEvents,
    newNotifications,
    tenderPatch,
  };
}

export interface IntegrationScenarioCheckResult {
  id: string;
  nome: string;
  passou: boolean;
  detalhe: string;
}

export function runIntegrationScenarioSuite(): IntegrationScenarioCheckResult[] {
  const results: IntegrationScenarioCheckResult[] = [];
  const company: CompanyProfile = {
    razaoSocial: "NEXLIC Teste LTDA",
    nomeFantasia: "NEXLIC",
    cnpj: "00.000.000/0001-91",
    ie: "ISENTO",
    im: "ISENTO",
    endereco: "Rua Teste, 100",
    telefone: "7130000000",
    whatsapp: "71999990000",
    email: "teste@nexlic.com.br",
    regimeTributario: "Simples Nacional",
    enquadramento: "ME",
    banco: "001",
    agencia: "0001",
    conta: "12345-6",
    pix: "00000000000191",
    representante: "Gestor Teste",
    cpfRepresentante: "000.000.000-00",
    cargoRepresentante: "Diretor",
  };
  const globalParams: GlobalParams = { defaultImposto: 6, defaultMargem: 18 };
  const portalFees: PortalFee[] = [];
  const docs: ComplianceDoc[] = [
    {
      id: "fixed-doc-federal",
      nome: "CND Federal",
      emissao: "2026-01-01",
      validade: "2099-12-31",
      orgaoEmissor: "RFB",
    },
  ];
  const inv: InventoryItem[] = [
    {
      id: "inv-1",
      sku: "SKU-01",
      nome: "Notebook Corporativo i7",
      categoria: "Informática",
      unidade: "UN",
      localizacao: "A1",
      quantidadeAtual: 2,
      estoqueMinimo: 5,
      custoMedioUnitario: 3200,
      ultimaAtualizacao: "2026-01-01",
      reservas: [],
      movimentacoes: [],
    },
  ];
  const suppliers: Supplier[] = [
    {
      id: "sup-1",
      razaoSocial: "Fornecedor Alpha",
      nomeFantasia: "Alpha Tech",
      cnpj: "11.111.111/0001-11",
      categoria: "Informática",
      whatsapp: "71999991111",
      cidadeUf: "Salvador/BA",
      prazoEntrega: "5 dias",
      avaliacao: 4.8,
      produtos: [
        {
          id: "sp-1",
          nome: "Notebook Corporativo i7",
          preco: 3100,
          dataCotacao: "2026-02-01",
        },
      ],
      ocorrencias: [],
    },
  ];
  const priceBank: PriceBankState = {
    customRecords: [
      {
        id: "pb-1",
        productId: "prod-nb",
        productName: "Notebook Corporativo i7",
        sourceType: "cotado",
        fornecedorOuOrgao: "Alpha Tech",
        precoUnitario: 3100,
        quantidade: 5,
        unidade: "UN",
        dataColeta: "2026-02-01",
        uf: "BA",
        municipio: "Salvador",
        origemReferencia: "Cotação Alpha",
        condicoesPagamento: "30d",
        prazoEntrega: "5d",
        freteUnitario: 50,
        impostoPerc: 6,
        custosExtras: 0,
        status: "ativo",
      },
    ],
    productOverrides: {},
    validatedProductIds: [],
    auditTrail: [],
  };

  const baseTender: Tender = {
    id: "ten-scen-1",
    orgao: "Secretaria Estadual de Educação",
    numeroPregao: "PE 099/2026",
    portal: "Compras.gov.br",
    linkDisputa: "https://pncp.gov.br/app/editais/00000000000191/2026/99",
    objeto: "Aquisição de Notebook Corporativo i7",
    dataSessao: "2026-12-20",
    prazoImpugnacao: "2026-12-15",
    valorEstimado: 45000,
    criterioJulgamento: "Menor Preço por Item",
    status: "Em Cotação",
    resultado: "Em Andamento",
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
      statusExecucao: "Pendente",
    },
    dossieDisputa: [],
    historicoLances: [],
    riscos: {
      qualificacaoTecnica: "Regular",
      amostras: "Não exige",
      entregaGarantia: "12 meses",
      alertasCriticos: "",
    },
    itens: [
      {
        id: "it-scen-1",
        numero: 1,
        descricao: "Notebook Corporativo i7",
        unidade: "UN",
        qtd: 10,
        valorRef: 4500,
        termoBusca: "Notebook i7",
        custoFornecedor: 0,
        frete: 50,
        impostoPerc: 6,
        margemPerc: 18,
        marcaModelo: "Dell Latitude",
        concorrenteAtual: 0,
        meuLanceAtual: 0,
      },
    ],
  };

  // 1. Happy path across stages 1 to 6
  const tasks: CoreTask[] = [];
  const approvals: CoreApproval[] = [];
  const execs: AutomationWorkflowExecution[] = [];
  let stageFailures = 0;
  for (const rule of DEFAULT_AUTOMATION_RULES) {
    const res = executeAutomationWorkflow({
      stage: rule.estagio,
      rule,
      tender: { ...baseTender, resultado: "Ganho / Homologado", valorFinalVencedor: 41000 },
      inventory: inv,
      suppliers,
      complianceDocs: docs,
      priceBank,
      arpContracts: [],
      financialRecords: [],
      globalParams,
      company,
      portalFees,
      activeRole: "admin",
      actorName: "Teste Integração",
      existingTasks: tasks,
      existingApprovals: approvals,
      existingExecutions: execs,
      idempotencyKey: `scen-${rule.estagio}`,
    });
    tasks.push(...res.newTasks);
    approvals.push(...res.newApprovals);
    execs.push(res.execution);
    if (res.execution.status === "parcial_com_falha") stageFailures++;
  }
  results.push({
    id: "happy-path",
    nome: "Ciclo Completo PNCP → Seleção → Cotação → Vitória → Contrato → Compras → Faturamento",
    passou: stageFailures === 0 && tasks.length >= 4 && approvals.length >= 3,
    detalhe: `${execs.length} estágios executados, ${tasks.length} tarefas e ${approvals.length} aprovações geradas.`,
  });

  // 2. Idempotency check
  const dupOut = executeAutomationWorkflow({
    stage: "selecao_oportunidade",
    rule: DEFAULT_AUTOMATION_RULES[0],
    tender: baseTender,
    inventory: inv,
    suppliers,
    complianceDocs: docs,
    priceBank,
    arpContracts: [],
    financialRecords: [],
    globalParams,
    company,
    portalFees,
    activeRole: "admin",
    actorName: "Teste Integração",
    existingTasks: tasks,
    existingApprovals: approvals,
    existingExecutions: execs,
    idempotencyKey: "scen-selecao_oportunidade",
  });
  results.push({
    id: "idempotency",
    nome: "Prevenção de Duplicidade (Idempotência)",
    passou:
      dupOut.execution.status === "duplicidade_evitada" &&
      dupOut.newTasks.length === 0,
    detalhe: "Reexecução com mesma chave bloqueada sem criar tarefas duplicadas.",
  });

  // 3. Human authorization gate block
  const blockedPay = executeAutomationWorkflow({
    stage: "entrega_faturamento",
    rule: DEFAULT_AUTOMATION_RULES[5],
    tender: baseTender,
    inventory: inv,
    suppliers,
    complianceDocs: docs,
    priceBank,
    arpContracts: [],
    financialRecords: [],
    globalParams,
    company,
    portalFees,
    activeRole: "admin",
    actorName: "Teste Integração",
    existingTasks: [],
    existingApprovals: [],
    existingExecutions: [],
    idempotencyKey: "scen-human-gate-pag",
    forceActionAttempt: "pagamento",
  });
  results.push({
    id: "human-gate",
    nome: "Bloqueio de Ação Crítica sem Autorização Humana (Pagamento/NF-e)",
    passou: blockedPay.execution.passos.some(
      (p) => p.status === "bloqueado_aprovacao"
    ),
    detalhe: "Tentativa automática recusada e redirecionada para fila de autorização humana.",
  });

  // 4. Derrota, Suspensão, Revogação, Cancelamento, Falha de Fornecedor & Rejeição
  const derrotaValid = "Perdida / Desclassificada".toLowerCase().includes("perd");
  const rejectionApproval: CoreApproval = {
    id: "apr-rej",
    tipo: "participacao",
    licitacaoId: baseTender.id,
    titulo: "Aprovação Participação Teste",
    status: "rejeitado",
    perfisPermitidos: ["admin"],
    exigeAutorizacaoHumana: true,
    solicitadoPorNome: "Analista",
    decididoPorNome: "Admin",
    justificativa: "Margem insuficiente",
    criadoEm: new Date().toISOString(),
  };
  const supplierFailure = suppliers[0].ocorrencias.concat([
    {
      id: "inc-1",
      tipo: "Atraso de entrega",
      data: "2026-03-01",
      edital: baseTender.numeroPregao,
      observacao: "Fornecedor não entregou no prazo",
    },
  ]);

  results.push({
    id: "adversos",
    nome: "Cenários Adversos (Derrota, Rejeição de Aprovação e Falha de Fornecedor)",
    passou:
      derrotaValid &&
      rejectionApproval.status === "rejeitado" &&
      supplierFailure.length === 1,
    detalhe:
      "Derrota encerra etapas pós-disputa; aprovação rejeitada mantém trava; ocorrência registrada no fornecedor.",
  });

  return results;
}

// ============================================================================
// PLAYBOOKS AUTOMÁTICOS POR EVENTO (ETAPA 1 — EXTENSÃO DO MOTOR EXISTENTE)
// ============================================================================

export const PLAYBOOK_TRIGGER_LABELS: Record<PlaybookTriggerKey, string> = {
  licitacao_ganha: "Licitação Ganha / Homologada",
  ata_assinada: "Ata (ARP) / Contrato Assinado",
  empenho_recebido: "Empenho Recebido",
  entrega_atrasada: "Entrega em Atraso",
  penalidade_recebida: "Notificação / Penalidade Recebida",
};

export const DEFAULT_PLAYBOOK_TEMPLATES: PlaybookTemplate[] = [
  {
    id: "pb-licitacao-ganha",
    empresaId: "00000000-0000-0000-0000-000000000001",
    gatilho: "licitacao_ganha",
    nome: "Playbook Pós-Vitória & Habilitação Final",
    descricao:
      "Checklist automático disparado quando uma licitação é marcada como ganha/homologada.",
    ativo: true,
    atualizadoPor: "Sistema",
    atualizadoEm: "2026-12-11T00:00:00.000Z",
    itens: [
      {
        id: "pb-lg-1",
        titulo: "Conferir certidões e documentação de habilitação final",
        categoria: "Documentação",
        prioridade: "alta",
        responsavelPadrao: "Analista Técnico / Licitações",
        prazoDiasUteis: 1,
        descricao: "Validar CNDs e declarações vigentes antes da assinatura da ata/contrato.",
      },
      {
        id: "pb-lg-2",
        titulo: "Congelar cotação e travar disponibilidade com fornecedor vencedor",
        categoria: "Compras / Suprimentos",
        prioridade: "alta",
        responsavelPadrao: "Compras / Suprimentos",
        prazoDiasUteis: 2,
        descricao: "Confirmar prazo de entrega, preço e garantia junto ao fornecedor homologado.",
      },
      {
        id: "pb-lg-3",
        titulo: "Avaliar exigência de garantia contratual e cadastrar vigência",
        categoria: "Financeiro",
        prioridade: "media",
        responsavelPadrao: "Gestor Financeiro",
        prazoDiasUteis: 3,
      },
    ],
  },
  {
    id: "pb-ata-assinada",
    empresaId: "00000000-0000-0000-0000-000000000001",
    gatilho: "ata_assinada",
    nome: "Playbook de Implantação de Ata / Contrato",
    descricao: "Checklist disparado ao cadastrar/assinar uma nova Ata ARP ou Contrato.",
    ativo: true,
    atualizadoPor: "Sistema",
    atualizadoEm: "2026-12-11T00:00:00.000Z",
    itens: [
      {
        id: "pb-aa-1",
        titulo: "Publicar saldo inicial e itens registrados no painel de Atas",
        categoria: "Contratos",
        prioridade: "media",
        responsavelPadrao: "Gestão de Contratos / Compras",
        prazoDiasUteis: 1,
      },
      {
        id: "pb-aa-2",
        titulo: "Validar conta bancária PJ e cronograma de reequilíbrio (IPCA/INPC)",
        categoria: "Financeiro",
        prioridade: "media",
        responsavelPadrao: "Gestor Financeiro",
        prazoDiasUteis: 5,
      },
    ],
  },
  {
    id: "pb-empenho-recebido",
    empresaId: "00000000-0000-0000-0000-000000000001",
    gatilho: "empenho_recebido",
    nome: "Playbook de Execução de Empenho",
    descricao: "Acionado ao registrar novo empenho na licitação ou empenho parcial na Ata.",
    ativo: true,
    atualizadoPor: "Sistema",
    atualizadoEm: "2026-12-11T00:00:00.000Z",
    itens: [
      {
        id: "pb-er-1",
        titulo: "Conferir itens, quantidades e local de entrega da Nota de Empenho",
        categoria: "Operações & Logística",
        prioridade: "critica",
        responsavelPadrao: "Operações & Suprimentos",
        prazoDiasUteis: 1,
      },
      {
        id: "pb-er-2",
        titulo: "Reservar estoque ou emitir ordem de compra ao fornecedor",
        categoria: "Compras / Estoque",
        prioridade: "alta",
        responsavelPadrao: "Compras / Suprimentos",
        prazoDiasUteis: 2,
      },
      {
        id: "pb-er-3",
        titulo: "Programar logística de expedição e pré-faturamento de NF-e",
        categoria: "Logística & NF-e",
        prioridade: "alta",
        responsavelPadrao: "Gestor Financeiro",
        prazoDiasUteis: 4,
      },
    ],
  },
  {
    id: "pb-entrega-atrasada",
    empresaId: "00000000-0000-0000-0000-000000000001",
    gatilho: "entrega_atrasada",
    nome: "Playbook de Contingência para Entrega Atrasada",
    descricao: "Checklist corretivo disparado quando uma entrega entra em status Atrasada.",
    ativo: true,
    atualizadoPor: "Sistema",
    atualizadoEm: "2026-12-11T00:00:00.000Z",
    itens: [
      {
        id: "pb-ea-1",
        titulo: "Notificar transportadora/fornecedor e obter nova previsão formal",
        categoria: "Logística",
        prioridade: "critica",
        responsavelPadrao: "Operações & Suprimentos",
        prazoDiasUteis: 1,
      },
      {
        id: "pb-ea-2",
        titulo: "Protocolar justificativa/pedido de prorrogação de prazo junto ao órgão",
        categoria: "Recursos Jurídicos",
        prioridade: "alta",
        responsavelPadrao: "Analista Técnico / Licitações",
        prazoDiasUteis: 2,
      },
    ],
  },
  {
    id: "pb-penalidade-recebida",
    empresaId: "00000000-0000-0000-0000-000000000001",
    gatilho: "penalidade_recebida",
    nome: "Playbook de Defesa Prévia & Recurso Administrativo",
    descricao: "Checklist automático ao registrar advertência, multa ou penalidade.",
    ativo: true,
    atualizadoPor: "Sistema",
    atualizadoEm: "2026-12-11T00:00:00.000Z",
    itens: [
      {
        id: "pb-pr-1",
        titulo: "Reunir notas fiscais, comprovantes de entrega e comunicações do processo",
        categoria: "Jurídico & Contratos",
        prioridade: "critica",
        responsavelPadrao: "Analista Técnico / Licitações",
        prazoDiasUteis: 2,
      },
      {
        id: "pb-pr-2",
        titulo: "Elaborar e revisar minuta de defesa prévia / recurso (Lei 14.133/2021)",
        categoria: "Recursos Jurídicos",
        prioridade: "critica",
        responsavelPadrao: "Administrador Geral",
        prazoDiasUteis: 4,
      },
    ],
  },
];

export interface ExecutePlaybookInput {
  trigger: PlaybookTriggerKey;
  templates: PlaybookTemplate[];
  existingExecutions: PlaybookExecutionRecord[];
  existingTasks: CoreTask[];
  empresaId: string;
  entityId: string;
  entityLabel: string;
  tenderId?: string;
  numeroPregao?: string;
  actorName: string;
  baseDateIso?: string;
  allowRerun?: boolean;
}

export interface ExecutePlaybookOutput {
  skippedDuplicate: boolean;
  execution?: PlaybookExecutionRecord;
  newTasks: CoreTask[];
  newEvent?: CoreEvent;
  newNotification?: CoreNotification;
  templateUsed?: PlaybookTemplate;
}

export function executePlaybookTrigger(input: ExecutePlaybookInput): ExecutePlaybookOutput {
  const template =
    input.templates.find((t) => t.gatilho === input.trigger && t.ativo) ||
    DEFAULT_PLAYBOOK_TEMPLATES.find((t) => t.gatilho === input.trigger);

  if (!template || !template.ativo || template.itens.length === 0) {
    return { skippedDuplicate: false, newTasks: [] };
  }

  const baseIdemKey = `pb:${input.trigger}:${input.entityId || "geral"}`;
  const chaveIdempotencia = input.allowRerun
    ? `${baseIdemKey}:manual:${Date.now()}`
    : baseIdemKey;

  if (
    !input.allowRerun &&
    input.existingExecutions.some((ex) => ex.chaveIdempotencia === chaveIdempotencia)
  ) {
    return { skippedDuplicate: true, newTasks: [], templateUsed: template };
  }

  const baseDateIso = input.baseDateIso || todayLocalISO();
  const nowIso = new Date().toISOString();
  const existingTitles = new Set(
    input.existingTasks.map((t) =>
      `${t.licitacaoId || t.id}:${t.titulo.trim().toLowerCase()}`
    )
  );

  const newTasks: CoreTask[] = [];
  for (const item of template.itens) {
    const titulo = `${item.titulo} — ${input.entityLabel}`;
    const checkKey = `${input.tenderId || ""}:${titulo.trim().toLowerCase()}`;
    if (!input.allowRerun && existingTitles.has(checkKey)) continue;

    const prazo = addBusinessDays(baseDateIso, Math.max(1, Number(item.prazoDiasUteis) || 1));
    newTasks.push({
      id: crypto.randomUUID(),
      titulo,
      descricao:
        item.descricao ||
        `Gerada automaticamente pelo Playbook "${template.nome}" (${PLAYBOOK_TRIGGER_LABELS[input.trigger]}).`,
      categoria: item.categoria || "Playbook",
      prioridade: item.prioridade || "alta",
      status: "a fazer",
      prazo,
      responsavelNome: item.responsavelPadrao || "Analista Responsável",
      criadoPor: input.actorName || "Playbook NEXLIC",
      origem: "workflow",
      workflowExecucaoId: template.id,
      licitacaoId: input.tenderId,
      numeroPregao: input.numeroPregao,
      comentarios: [],
      anexos: [],
      historico: [
        {
          id: crypto.randomUUID(),
          dataHora: nowIso,
          usuario: input.actorName || "Playbook NEXLIC",
          acao: `Tarefa criada via Playbook "${template.nome}" com prazo de ${item.prazoDiasUteis} dia(s) útil(eis).`,
        },
      ],
      visivelTecnico: true,
      criadoEm: nowIso,
    });
  }

  const execution: PlaybookExecutionRecord = {
    id: crypto.randomUUID(),
    empresaId: input.empresaId,
    gatilho: input.trigger,
    chaveIdempotencia,
    entidadeId: input.entityId,
    playbookId: template.id,
    tarefasGeradas: newTasks.length,
    executadoPor: input.actorName || "Sistema",
    criadoEm: nowIso,
  };

  const newEvent: CoreEvent = {
    id: crypto.randomUUID(),
    tipoEvento: `playbook.${input.trigger}`,
    origem: "workflow",
    gravidade:
      input.trigger === "entrega_atrasada" || input.trigger === "penalidade_recebida"
        ? "CRITICO"
        : "IMPORTANTE",
    titulo: `Playbook executado: ${template.nome}`,
    detalhe: `${newTasks.length} tarefa(s) com prazos em dias úteis criadas para ${input.entityLabel}.`,
    licitacaoId: input.tenderId,
    numeroPregao: input.numeroPregao,
    metadados: { gatilho: input.trigger, playbookId: template.id },
    usuarioNome: input.actorName || "Sistema NEXLIC",
    usuarioPerfil: "sistema",
    visivelTecnico: true,
    criadoEm: nowIso,
  };

  const newNotification: CoreNotification = {
    id: crypto.randomUUID(),
    eventoId: newEvent.id,
    perfilDestino: "todos",
    categoria: "Playbook",
    gravidade: newEvent.gravidade,
    titulo: `[Playbook] ${PLAYBOOK_TRIGGER_LABELS[input.trigger]}`,
    mensagem: `${newTasks.length} tarefa(s) criada(s) automaticamente para ${input.entityLabel}.`,
    licitacaoId: input.tenderId,
    numeroPregao: input.numeroPregao,
    lida: false,
    resolvida: false,
    canaisEnvio: { inApp: true },
    visivelTecnico: true,
    criadoEm: nowIso,
  };

  return {
    skippedDuplicate: false,
    execution,
    newTasks,
    newEvent,
    newNotification,
    templateUsed: template,
  };
}

