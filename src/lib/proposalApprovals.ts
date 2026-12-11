import type {
  ActiveRole,
  ProposalApprovalRecord,
  ProposalApprovalRule,
} from "../types";

export const DEFAULT_PROPOSAL_APPROVAL_RULE: ProposalApprovalRule = {
  id: "alcada-padrao",
  empresaId: "00000000-0000-0000-0000-000000000001",
  nome: "Alçada Comercial Padrão",
  margemLiquidaMinimaPerc: 8,
  valorTotalMaximo: 250000,
  descontoMaximoPerc: 25,
  perfilAprovador: "admin",
  ativa: true,
  atualizadoPor: "Sistema",
  atualizadoEm: new Date().toISOString(),
};

export interface ProposalEvaluationInput {
  rules: ProposalApprovalRule[];
  valorTotal: number;
  margemLiquidaPerc: number;
  descontoSobreEditalPerc: number;
}

export interface ProposalEvaluationResult {
  requiresApproval: boolean;
  violatedRules: ProposalApprovalRule[];
  reasons: string[];
  requiredApproverRole: "admin" | "financeiro";
  primaryRule?: ProposalApprovalRule;
}

export function evaluateProposalRules(
  input: ProposalEvaluationInput
): ProposalEvaluationResult {
  const activeRules = (input.rules || []).filter((r) => r.ativa);
  if (activeRules.length === 0) {
    return {
      requiresApproval: false,
      violatedRules: [],
      reasons: [],
      requiredApproverRole: "financeiro",
    };
  }

  const violatedRules: ProposalApprovalRule[] = [];
  const reasons: string[] = [];
  let requiresAdmin = false;

  for (const rule of activeRules) {
    const ruleReasons: string[] = [];

    if (
      Number.isFinite(rule.margemLiquidaMinimaPerc) &&
      input.margemLiquidaPerc < Number(rule.margemLiquidaMinimaPerc)
    ) {
      ruleReasons.push(
        `Margem líquida (${input.margemLiquidaPerc.toFixed(1)}%) abaixo do piso da alçada (${Number(
          rule.margemLiquidaMinimaPerc
        ).toFixed(1)}%).`
      );
    }

    if (
      Number(rule.valorTotalMaximo) > 0 &&
      input.valorTotal > Number(rule.valorTotalMaximo)
    ) {
      ruleReasons.push(
        `Valor global (R$ ${input.valorTotal.toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}) acima do teto da alçada (R$ ${Number(rule.valorTotalMaximo).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}).`
      );
    }

    if (
      Number(rule.descontoMaximoPerc) > 0 &&
      input.descontoSobreEditalPerc > Number(rule.descontoMaximoPerc)
    ) {
      ruleReasons.push(
        `Desconto sobre referência do edital (${input.descontoSobreEditalPerc.toFixed(
          1
        )}%) excede o limite (${Number(rule.descontoMaximoPerc).toFixed(1)}%).`
      );
    }

    if (ruleReasons.length > 0) {
      violatedRules.push(rule);
      reasons.push(...ruleReasons);
      if (rule.perfilAprovador === "admin") {
        requiresAdmin = true;
      }
    }
  }

  return {
    requiresApproval: violatedRules.length > 0,
    violatedRules,
    reasons: Array.from(new Set(reasons)),
    requiredApproverRole: requiresAdmin ? "admin" : violatedRules[0]?.perfilAprovador || "financeiro",
    primaryRule: violatedRules[0],
  };
}

export function canUserDecideProposalApproval(
  activeRole: ActiveRole,
  requiredApproverRole: "admin" | "financeiro"
): boolean {
  if (activeRole === "admin") return true;
  if (activeRole === "financeiro" && requiredApproverRole === "financeiro") return true;
  return false;
}

export function validateApprovalDecisionInput(justificativa: string): {
  ok: boolean;
  error?: string;
} {
  const clean = String(justificativa || "").trim();
  if (clean.length < 5) {
    return {
      ok: false,
      error: "Justificativa obrigatória para aprovar ou rejeitar a alçada (mínimo 5 caracteres).",
    };
  }
  return { ok: true };
}

export function resolveProposalExportPermission(params: {
  evaluation: ProposalEvaluationResult;
  approvals: ProposalApprovalRecord[];
  licitacaoId: string;
  propostaId?: string;
}): {
  allowed: boolean;
  status: "livre" | "aprovada" | "pendente" | "rejeitado" | "bloqueada";
  latestRecord?: ProposalApprovalRecord;
  blockReason?: string;
} {
  if (!params.evaluation.requiresApproval) {
    return { allowed: true, status: "livre" };
  }

  const matching = (params.approvals || [])
    .filter(
      (a) =>
        a.licitacaoId === params.licitacaoId &&
        (!params.propostaId || !a.propostaId || a.propostaId === params.propostaId)
    )
    .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));

  const latest = matching[0];
  if (!latest) {
    return {
      allowed: false,
      status: "bloqueada",
      blockReason:
        "Proposta fora da alçada comercial configurada. Solicite aprovação antes de exportar ou emitir.",
    };
  }

  if (latest.status === "aprovado") {
    return { allowed: true, status: "aprovada", latestRecord: latest };
  }

  if (latest.status === "pendente") {
    return {
      allowed: false,
      status: "pendente",
      latestRecord: latest,
      blockReason: `Aguardando decisão do perfil ${
        latest.perfilAprovador === "admin" ? "Administrador" : "Financeiro/Admin"
      }.`,
    };
  }

  return {
    allowed: false,
    status: "rejeitado",
    latestRecord: latest,
    blockReason: `Solicitação rejeitada por ${latest.decididoPorNome || "Aprovador"}: ${
      latest.justificativa
    }`,
  };
}
