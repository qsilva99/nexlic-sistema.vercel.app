import { diffLocalDays, formatLocalDateBR, todayLocalISO } from "./dates";
import {
  dispatchCriticalExternalAlert,
  publishNotificationsBatch,
  type PublishNotificationInput,
} from "../services/notificationHub";
import type { FinancialGuarantee, NotificationSeverity } from "../types";

export interface FinancialGuaranteeAlert {
  id: string;
  dedupKey: string;
  guaranteeId: string;
  tipo: FinancialGuarantee["tipo"];
  orgao: string;
  numeroPregao: string;
  milestone: "vencida" | "D-7" | "D-15" | "D-30" | "devolucao_caucao";
  severidade: NotificationSeverity;
  diasRestantes: number;
  titulo: string;
  mensagem: string;
}

export function getFinancialGuaranteeStatusBadge(
  guarantee: FinancialGuarantee,
  todayIso = todayLocalISO()
): {
  label: string;
  tone: "critical" | "warning" | "info" | "ok" | "neutral";
  diasRestantes: number | null;
  needsCaucaoReturnReminder: boolean;
} {
  if (guarantee.status === "liberada") {
    return {
      label: "Liberada / Devolvida",
      tone: "ok",
      diasRestantes: null,
      needsCaucaoReturnReminder: false,
    };
  }
  if (guarantee.status === "executada") {
    return {
      label: "Executada",
      tone: "critical",
      diasRestantes: null,
      needsCaucaoReturnReminder: false,
    };
  }

  const diasRestantes = diffLocalDays(guarantee.dataVencimento || "", todayIso);
  const isCaucaoOrRetencao = guarantee.tipo === "caução" || guarantee.tipo === "retenção";
  const needsCaucaoReturnReminder =
    isCaucaoOrRetencao &&
    (guarantee.status === "ativa" || guarantee.status === "a renovar") &&
    diasRestantes !== null &&
    diasRestantes <= 7;

  if (diasRestantes === null) {
    return {
      label: guarantee.status === "a renovar" ? "A renovar" : "Ativa",
      tone: guarantee.status === "a renovar" ? "warning" : "info",
      diasRestantes: null,
      needsCaucaoReturnReminder: false,
    };
  }

  if (diasRestantes < 0) {
    return {
      label: `Vencida há ${Math.abs(diasRestantes)}d`,
      tone: "critical",
      diasRestantes,
      needsCaucaoReturnReminder,
    };
  }
  if (diasRestantes <= 7) {
    return {
      label: diasRestantes === 0 ? "Vence hoje (D-0)" : `D-${diasRestantes} (Crítico)`,
      tone: "critical",
      diasRestantes,
      needsCaucaoReturnReminder,
    };
  }
  if (diasRestantes <= 15) {
    return {
      label: `Vence em ${diasRestantes}d (D-15)`,
      tone: "warning",
      diasRestantes,
      needsCaucaoReturnReminder,
    };
  }
  if (diasRestantes <= 30) {
    return {
      label: `Vence em ${diasRestantes}d (D-30)`,
      tone: "info",
      diasRestantes,
      needsCaucaoReturnReminder,
    };
  }

  return {
    label: guarantee.status === "a renovar" ? "A renovar" : `Ativa (${diasRestantes}d)`,
    tone: guarantee.status === "a renovar" ? "warning" : "ok",
    diasRestantes,
    needsCaucaoReturnReminder: false,
  };
}

export function computeFinancialGuaranteeAlerts(
  guarantees: FinancialGuarantee[],
  todayIso = todayLocalISO()
): FinancialGuaranteeAlert[] {
  const alerts: FinancialGuaranteeAlert[] = [];

  for (const g of guarantees) {
    if (g.status !== "ativa" && g.status !== "a renovar") continue;
    const dias = diffLocalDays(g.dataVencimento || "", todayIso);
    if (dias === null) continue;

    const vencimentoBr = formatLocalDateBR(g.dataVencimento) || g.dataVencimento;
    const refLabel = g.numeroPregao || g.apolice || g.orgao || "Garantia";

    if (dias < 0) {
      alerts.push({
        id: `ga-venc-${g.id}`,
        dedupKey: `garantia:${g.id}:vencida:${todayIso}`,
        guaranteeId: g.id,
        tipo: g.tipo,
        orgao: g.orgao,
        numeroPregao: g.numeroPregao,
        milestone: "vencida",
        severidade: "critical",
        diasRestantes: dias,
        titulo: `Garantia vencida: ${g.tipo} (${refLabel})`,
        mensagem: `A garantia "${g.tipo}" vinculada a ${g.orgao || refLabel} venceu em ${vencimentoBr} (há ${Math.abs(
          dias
        )} dia(s)). Providencie renovação ou baixa.`,
      });
    } else if (dias <= 7) {
      alerts.push({
        id: `ga-d7-${g.id}`,
        dedupKey: `garantia:${g.id}:d7`,
        guaranteeId: g.id,
        tipo: g.tipo,
        orgao: g.orgao,
        numeroPregao: g.numeroPregao,
        milestone: "D-7",
        severidade: "critical",
        diasRestantes: dias,
        titulo: `Garantia D-7 (${dias}d): ${g.tipo} — ${refLabel}`,
        mensagem: `Faltam ${dias} dia(s) para o vencimento (${vencimentoBr}) de ${g.tipo} junto a ${
          g.orgao || "órgão"
        }.`,
      });
    } else if (dias <= 15) {
      alerts.push({
        id: `ga-d15-${g.id}`,
        dedupKey: `garantia:${g.id}:d15`,
        guaranteeId: g.id,
        tipo: g.tipo,
        orgao: g.orgao,
        numeroPregao: g.numeroPregao,
        milestone: "D-15",
        severidade: "warning",
        diasRestantes: dias,
        titulo: `Garantia D-15 (${dias}d): ${g.tipo} — ${refLabel}`,
        mensagem: `Atenção: ${g.tipo} (${refLabel}) vence em ${vencimentoBr}. Avalie renovação ou liberação.`,
      });
    } else if (dias <= 30) {
      alerts.push({
        id: `ga-d30-${g.id}`,
        dedupKey: `garantia:${g.id}:d30`,
        guaranteeId: g.id,
        tipo: g.tipo,
        orgao: g.orgao,
        numeroPregao: g.numeroPregao,
        milestone: "D-30",
        severidade: "info",
        diasRestantes: dias,
        titulo: `Garantia D-30 (${dias}d): ${g.tipo} — ${refLabel}`,
        mensagem: `${g.tipo} (${refLabel}) vence em ${vencimentoBr} (${dias} dias).`,
      });
    }

    if ((g.tipo === "caução" || g.tipo === "retenção") && dias <= 7) {
      alerts.push({
        id: `ga-caucao-${g.id}`,
        dedupKey: `garantia:${g.id}:devolucao_caucao`,
        guaranteeId: g.id,
        tipo: g.tipo,
        orgao: g.orgao,
        numeroPregao: g.numeroPregao,
        milestone: "devolucao_caucao",
        severidade: dias <= 0 ? "critical" : "warning",
        diasRestantes: dias,
        titulo: `Lembrete de devolução de ${g.tipo}: ${refLabel}`,
        mensagem: `Solicite a restituição/liberação da ${g.tipo} (apólice/guia ${
          g.apolice || "N/I"
        }) junto ao órgão ${g.orgao || ""} (vencimento ${vencimentoBr}).`,
      });
    }
  }

  return alerts;
}

export async function syncFinancialGuaranteeAlertsToHub(
  empresaId: string,
  alerts: FinancialGuaranteeAlert[],
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>
): Promise<void> {
  if (alerts.length === 0) return;

  const inputs: PublishNotificationInput[] = alerts.map((a) => ({
    dedupKey: a.dedupKey,
    modulo: "garantias_financeiras",
    severidade: a.severidade,
    canal: "in_app",
    titulo: a.titulo,
    mensagem: a.mensagem,
    dados: {
      guaranteeId: a.guaranteeId,
      milestone: a.milestone,
      tipo: a.tipo,
      numeroPregao: a.numeroPregao,
    },
  }));

  const { created } = await publishNotificationsBatch(empresaId, inputs);

  if (apiFetch && created.length > 0) {
    for (const item of created) {
      if (item.severidade === "critical") {
        void dispatchCriticalExternalAlert(apiFetch, {
          dedupKey: item.dedupKey,
          modulo: "garantias_financeiras",
          title: item.titulo,
          message: item.mensagem,
          numeroPregao: String(item.dados?.numeroPregao || ""),
        });
      }
    }
  }
}

export function getGuaranteeCostForTarget(
  guarantees: FinancialGuarantee[],
  target: {
    licitacaoId?: string;
    contratoId?: string;
    ataId?: string;
    numeroPregao?: string;
  }
): number {
  if (!Array.isArray(guarantees) || guarantees.length === 0) return 0;
  const matchedIds = new Set<string>();
  let total = 0;
  const cleanPregao = (target.numeroPregao || "").trim().toLowerCase();

  for (const g of guarantees) {
    if (matchedIds.has(g.id)) continue;
    const matchLic = Boolean(target.licitacaoId && g.licitacaoId === target.licitacaoId);
    const matchContrato = Boolean(target.contratoId && g.contratoId === target.contratoId);
    const matchAta = Boolean(target.ataId && g.ataId === target.ataId);
    const matchPregao = Boolean(
      cleanPregao && g.numeroPregao && g.numeroPregao.trim().toLowerCase() === cleanPregao
    );
    if (matchLic || matchContrato || matchAta || matchPregao) {
      matchedIds.add(g.id);
      total += Math.max(0, Number(g.custo) || 0);
    }
  }

  return Number(total.toFixed(2));
}

export function sumAllGuaranteesCost(guarantees: FinancialGuarantee[]): number {
  return Number(
    (guarantees || [])
      .reduce((acc, g) => acc + Math.max(0, Number(g.custo) || 0), 0)
      .toFixed(2)
  );
}
