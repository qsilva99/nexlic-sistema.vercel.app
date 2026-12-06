import { diffLocalDays, parseDateSafe, todayLocalISO, toLocalISO } from "./dates";
import type {
  ActiveRole,
  ArpContract,
  AuditLog,
  BankAccountPJ,
  CompanyProfile,
  ComplianceDoc,
  FinanceiroLancamento,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  IssuedNfe,
  PortalFee,
  Supplier,
  TabId,
  Tender,
} from "../types";

export interface AssistantHighlight {
  label: string;
  value: string;
  severity: "ok" | "atencao" | "critico";
}

export interface AssistantNavigation {
  label: string;
  tab: TabId;
  tenderId?: string;
}

export type AssistantActionType =
  | "navigate"
  | "approve_tender"
  | "request_approval"
  | "update_tender_result"
  | "reserve_stock";

export interface AssistantProposedAction {
  type: AssistantActionType;
  label: string;
  description: string;
  tenderId?: string;
  numeroPregao?: string;
  resultado?: string;
  inventoryItemId?: string;
  reserveQty?: number;
  targetTab?: TabId;
  requiresConfirmation: true;
}

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  reportTitle?: string;
  highlights?: AssistantHighlight[];
  missingData?: string[];
  recommendedNavigations?: AssistantNavigation[];
  proposedAction?: AssistantProposedAction;
  actionStatus?: "pending" | "executed" | "cancelled";
  sourceMode?: "gemini" | "local";
}

export interface SanitizedIntelligenceContext {
  generatedAt: string;
  role: ActiveRole;
  empresa: {
    razaoSocial: string;
    cnpj: string;
    endereco: string;
    regimeTributario: string;
  };
  resumoOperacional: {
    totalLicitacoes: number;
    emCotacao: number;
    aguardandoAprovacao: number;
    aprovadasDisputa: number;
    sessoes72h: number;
    vencidas: number;
    perdidas: number;
    itensEstoque: number;
    estoqueCritico: number;
    fornecedoresAtivos: number;
    certidoesMonitoradas: number;
    certidoesVencidasOuVencendo: number;
    atasVigentes: number;
  };
  licitacoes: Array<{
    id: string;
    numeroPregao: string;
    orgao: string;
    portal: string;
    status: string;
    resultado: string;
    dataSessao: string;
    valorEstimado: number;
    valorFinalVencedor: number;
    itensCount: number;
    itensResumo: Array<{
      numero: number;
      descricao: string;
      qtd: number;
      unidade: string;
      valorReferencia: number;
    }>;
  }>;
  estoque: Array<{
    id: string;
    codigo: string;
    nome: string;
    unidade: string;
    disponivel: number;
    reservado: number;
    minimo: number;
    critico: boolean;
    custoMedio?: number;
  }>;
  fornecedores: Array<{
    id: string;
    nome: string;
    cidadeUf: string;
    categoria: string;
  }>;
  documentos: Array<{
    id: string;
    nome: string;
    categoria: string;
    validade: string;
    diasRestantes: number | null;
    critico: boolean;
  }>;
  contratosArp: Array<{
    id: string;
    numeroAta: string;
    orgao: string;
    vigenciaFim: string;
    itensCount: number;
  }>;
  financeiro?: {
    pendentePagar: number;
    pendenteReceber: number;
    totalPago: number;
    totalRecebido: number;
    lancamentosCount: number;
    registrosReceberCount: number;
    contasBancarias: Array<{
      id: string;
      banco: string;
      agencia: string;
      saldoInicial: number;
    }>;
    nfesResumo: {
      total: number;
      autorizadas: number;
      rejeitadas: number;
      canceladas: number;
      faturamentoAutorizado: number;
    };
    parametrosGlobais: {
      defaultImpostoPerc: number;
      defaultMargemPerc: number;
      alertaMargemMinimaPerc: number;
      portaisConfigurados: number;
    };
  };
  auditoriaResumo?: {
    totalEventos: number;
    bloqueiosOuFalhas: number;
    ultimosEventos: Array<{
      timestamp: string;
      user: string;
      process: string;
      action: string;
    }>;
  };
}

export interface BuildIntelligenceContextInput {
  activeRole: ActiveRole;
  company: CompanyProfile;
  tenders: Tender[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  complianceDocs: ComplianceDoc[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  financeiroLancamentos: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
  bankAccounts: BankAccountPJ[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  auditLogs?: AuditLog[];
}

export function buildIntelligenceContextSnapshot(
  input: BuildIntelligenceContextInput
): SanitizedIntelligenceContext {
  const {
    activeRole,
    company,
    tenders,
    inventory,
    suppliers,
    complianceDocs,
    arpContracts,
    financialRecords,
    financeiroLancamentos,
    issuedNfes,
    bankAccounts,
    globalParams,
    portalFees,
    auditLogs = [],
  } = input;

  const canViewFinance = activeRole === "admin" || activeRole === "financeiro";
  const now = Date.now();

  const urgentTenders = tenders.filter((t) => {
    const dt = parseDateSafe(t.dataSessao)?.getTime() ?? NaN;
    if (!Number.isFinite(dt)) return false;
    const diffHours = (dt - now) / 3600000;
    return diffHours >= 0 && diffHours <= 72;
  });

  const mappedStock = inventory.slice(0, 60).map((it) => {
    const reserved = (it.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
    const available = Math.max(0, (Number(it.quantidadeAtual) || 0) - reserved);
    const minimo = Number(it.estoqueMinimo) || 0;
    const base = {
      id: it.id,
      codigo: it.sku,
      nome: it.nome,
      unidade: it.unidade,
      disponivel: available,
      reservado: reserved,
      minimo,
      critico: available <= minimo,
    };
    return canViewFinance
      ? { ...base, custoMedio: Number(it.custoMedioUnitario) || 0 }
      : base;
  });

  const todayIso = todayLocalISO();
  const mappedDocs = complianceDocs.slice(0, 60).map((doc) => {
    const validYmd = doc.validade ? toLocalISO(doc.validade) : "";
    const diasRestantes = validYmd ? diffLocalDays(validYmd, todayIso) : null;
    const critico = diasRestantes === null || diasRestantes <= 15;
    return {
      id: doc.id,
      nome: doc.nome,
      categoria: String(doc.categoria || "Certidões Negativas"),
      validade: doc.validade || "",
      diasRestantes,
      critico,
    };
  });

  const snapshot: SanitizedIntelligenceContext = {
    generatedAt: new Date().toISOString(),
    role: activeRole,
    empresa: {
      razaoSocial: company.razaoSocial,
      cnpj: company.cnpj,
      endereco: company.endereco,
      regimeTributario: company.regimeTributario || "Não informado",
    },
    resumoOperacional: {
      totalLicitacoes: tenders.length,
      emCotacao: tenders.filter((t) => t.status === "Em Cotação").length,
      aguardandoAprovacao: tenders.filter((t) => t.status === "Aguardando Aprovação Financeira").length,
      aprovadasDisputa: tenders.filter((t) => t.status === "Aprovado para Disputa").length,
      sessoes72h: urgentTenders.length,
      vencidas: tenders.filter((t) => t.resultado === "Vencida").length,
      perdidas: tenders.filter((t) => t.resultado === "Perdida").length,
      itensEstoque: inventory.length,
      estoqueCritico: mappedStock.filter((s) => s.critico).length,
      fornecedoresAtivos: suppliers.length,
      certidoesMonitoradas: complianceDocs.length,
      certidoesVencidasOuVencendo: mappedDocs.filter((d) => d.critico).length,
      atasVigentes: arpContracts.length,
    },
    licitacoes: tenders.slice(0, 40).map((t) => ({
      id: t.id,
      numeroPregao: t.numeroPregao,
      orgao: t.orgao,
      portal: t.portal,
      status: t.status,
      resultado: t.resultado,
      dataSessao: t.dataSessao,
      valorEstimado: Number(t.valorEstimado) || 0,
      valorFinalVencedor: Number(t.valorFinalVencedor) || 0,
      itensCount: t.itens.length,
      itensResumo: t.itens.slice(0, 10).map((it) => ({
        numero: it.numero,
        descricao: it.descricao.slice(0, 120),
        qtd: Number(it.qtd) || 0,
        unidade: it.unidade,
        valorReferencia: Number(it.valorRef) || 0,
      })),
    })),
    estoque: mappedStock,
    fornecedores: suppliers.slice(0, 50).map((s) => ({
      id: s.id,
      nome: s.nomeFantasia || s.razaoSocial,
      cidadeUf: s.cidadeUf || "",
      categoria: s.categoria || "",
    })),
    documentos: mappedDocs,
    contratosArp: arpContracts.slice(0, 30).map((c) => ({
      id: c.id,
      numeroAta: c.numeroAta,
      orgao: c.orgao,
      vigenciaFim: c.dataVigenciaFim,
      itensCount: c.itens.length,
    })),
  };

  if (canViewFinance) {
    const pendentePagar = financeiroLancamentos
      .filter(
        (l) =>
          l.tipo === "pagar" &&
          (l.status === "Pendente" || l.status === "Pendente de conciliação")
      )
      .reduce((acc, l) => acc + (Number(l.valor) || 0), 0);
    const totalPago = financeiroLancamentos
      .filter((l) => l.tipo === "pagar" && l.status === "Liquidado")
      .reduce((acc, l) => acc + (Number(l.valor) || 0), 0);
    const pendenteReceber = financialRecords
      .filter((r) => r.statusRecebimento !== "Pago")
      .reduce((acc, r) => acc + (Number(r.valorVenda) || 0), 0);
    const totalRecebido = financialRecords
      .filter((r) => r.statusRecebimento === "Pago")
      .reduce((acc, r) => acc + (Number(r.valorVenda) || 0), 0);

    const autorizadas = issuedNfes.filter((n) => n.status === "Autorizada");

    snapshot.financeiro = {
      pendentePagar,
      pendenteReceber,
      totalPago,
      totalRecebido,
      lancamentosCount: financeiroLancamentos.length,
      registrosReceberCount: financialRecords.length,
      contasBancarias: bankAccounts.slice(0, 20).map((b) => ({
        id: b.id,
        banco: b.banco,
        agencia: b.agencia,
        saldoInicial: Number(b.saldoInicial) || 0,
      })),
      nfesResumo: {
        total: issuedNfes.length,
        autorizadas: autorizadas.length,
        rejeitadas: issuedNfes.filter((n) => n.status === "Rejeitada").length,
        canceladas: issuedNfes.filter((n) => n.status === "Cancelada").length,
        faturamentoAutorizado: autorizadas.reduce((acc, n) => acc + (Number(n.valorTotal) || 0), 0),
      },
      parametrosGlobais: {
        defaultImpostoPerc: Number(globalParams.defaultImposto) || 0,
        defaultMargemPerc: Number(globalParams.defaultMargem) || 0,
        alertaMargemMinimaPerc: Number(globalParams.alertaMargemMinimaPerc) || 8,
        portaisConfigurados: portalFees.length,
      },
    };
  }

  if (activeRole === "admin") {
    snapshot.auditoriaResumo = {
      totalEventos: auditLogs.length,
      bloqueiosOuFalhas: auditLogs.filter(
        (l) => l.resultado === "bloqueado" || l.resultado === "erro"
      ).length,
      ultimosEventos: auditLogs.slice(0, 15).map((l) => ({
        timestamp: l.timestamp,
        user: l.user,
        process: l.process,
        action: l.action.slice(0, 140),
      })),
    };
  }

  return snapshot;
}

const RESTRICTED_FINANCE_PROMPT_RE =
  /(lucro|margem|fluxo de caixa|dre|nf-?e|nota fiscal|conta banc[aá]ria|saldo banc|contas a pagar|contas a receber|faturamento|receb[ií]ve|despesa|tributo|imposto)/i;

const formatBrlLocal = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value) || 0);

export function buildLocalDeterministicDiagnostic(
  prompt: string,
  context: SanitizedIntelligenceContext,
  reasonNote?: string
): Omit<AssistantMessage, "id" | "role" | "createdAt"> {
  const isTecnico = context.role === "tecnico";
  const asksRestricted = isTecnico && RESTRICTED_FINANCE_PROMPT_RE.test(prompt);

  if (asksRestricted) {
    return {
      sourceMode: "local",
      reportTitle: "Restrição de Perfil (RBAC)",
      text:
        "Seu perfil atual (Técnico) não possui permissão para consultar informações financeiras, bancárias, fiscais (NF-e), margens ou lucros. Para essas análises, solicite acesso ao setor Financeiro ou à Administração.\n\nPosso ajudar com análise de licitações, prazos de sessão, certidões de habilitação, estoque ou fornecedores.",
      highlights: [
        {
          label: "Perfil Ativo",
          value: "TÉCNICO",
          severity: "atencao",
        },
        {
          label: "Escopo Permitido",
          value: "Licitações, Editais, Estoque e Certidões",
          severity: "ok",
        },
      ],
      missingData: [
        "Módulos Financeiro, NF-e e Contas Bancárias ocultados pela política de segurança do perfil.",
      ],
      recommendedNavigations: [
        { label: "Abrir Licitações", tab: "analisador" },
        { label: "Abrir Documentação", tab: "documentos" },
      ],
    };
  }

  const r = context.resumoOperacional;
  const criticalDocs = context.documentos.filter((d) => d.critico);
  const criticalStock = context.estoque.filter((s) => s.critico);
  const lines: string[] = [];

  if (reasonNote) {
    lines.push(`Diagnóstico gerado em modo local controlado (${reasonNote}).`);
  }
  lines.push(
    `Panorama de ${context.empresa.razaoSocial}: ${r.totalLicitacoes} licitação(ões) monitorada(s) (${r.emCotacao} em cotação, ${r.aguardandoAprovacao} aguardando aprovação financeira, ${r.aprovadasDisputa} aprovada(s) para disputa e ${r.sessoes72h} sessão(ões) nas próximas 72h).`
  );
  lines.push(
    `Habilitação documental: ${r.certidoesVencidasOuVencendo} certidão(ões) vencida(s) ou vencendo em até 15 dias de ${r.certidoesMonitoradas} monitorada(s).`
  );
  if (criticalDocs.length > 0) {
    lines.push(
      `Docs prioritários: ${criticalDocs
        .slice(0, 5)
        .map((d) => `${d.nome} (${d.validade || "sem validade"})`)
        .join("; ")}.`
    );
  }
  lines.push(
    `Estoque: ${r.estoqueCritico} item(ns) em nível crítico de ${r.itensEstoque} cadastrado(s).`
  );
  if (criticalStock.length > 0) {
    lines.push(
      `Itens críticos: ${criticalStock
        .slice(0, 5)
        .map((s) => `${s.codigo} - ${s.nome} (disp: ${s.disponivel} / mín: ${s.minimo})`)
        .join("; ")}.`
    );
  }

  if (context.financeiro) {
    lines.push(
      `Financeiro: Recebíveis em aberto de ${formatBrlLocal(
        context.financeiro.pendenteReceber
      )} e contas a pagar pendentes de ${formatBrlLocal(
        context.financeiro.pendentePagar
      )}. NF-es autorizadas: ${context.financeiro.nfesResumo.autorizadas} (${formatBrlLocal(
        context.financeiro.nfesResumo.faturamentoAutorizado
      )}).`
    );
  }

  const missingData: string[] = [];
  if (r.totalLicitacoes === 0) missingData.push("Nenhuma licitação cadastrada no momento.");
  if (r.itensEstoque === 0) missingData.push("Nenhum item cadastrado no estoque.");
  if (context.financeiro && context.financeiro.nfesResumo.total === 0) {
    missingData.push("Nenhuma NF-e emitida registrada no período.");
  }

  const highlights: AssistantHighlight[] = [
    {
      label: "Sessões 72h",
      value: `${r.sessoes72h} processo(s)`,
      severity: r.sessoes72h > 0 ? "atencao" : "ok",
    },
    {
      label: "Certidões 15d",
      value: `${r.certidoesVencidasOuVencendo} atenção`,
      severity: r.certidoesVencidasOuVencendo > 0 ? "critico" : "ok",
    },
    {
      label: "Estoque Crítico",
      value: `${r.estoqueCritico} item(ns)`,
      severity: r.estoqueCritico > 0 ? "atencao" : "ok",
    },
  ];

  if (context.financeiro) {
    highlights.push({
      label: "Recebíveis Abertos",
      value: formatBrlLocal(context.financeiro.pendenteReceber),
      severity: context.financeiro.pendenteReceber > 0 ? "ok" : "atencao",
    });
  }

  const recommendedNavigations: AssistantNavigation[] = [
    { label: "Gestão de Licitações", tab: "analisador" },
    { label: "Cofre de Documentos", tab: "documentos" },
    { label: "Controle de Estoque", tab: "estoque" },
  ];
  if (context.financeiro) {
    recommendedNavigations.push({ label: "Painel Financeiro", tab: "painel-financeiro" });
  }

  return {
    sourceMode: "local",
    reportTitle: "Diagnóstico Operacional Real — NEXLIC",
    text: lines.join("\n\n"),
    highlights,
    missingData,
    recommendedNavigations,
  };
}
