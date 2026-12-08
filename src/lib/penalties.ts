import { addBusinessDays, diffLocalDays, formatLocalDateBR, todayLocalISO } from "./dates";
import { normalizeOrgKey } from "./enterpriseSuite";
import {
  dispatchCriticalExternalAlert,
  publishNotificationsBatch,
  type PublishNotificationInput,
} from "../services/notificationHub";
import type { NotificationSeverity, PenaltyRecord } from "../types";

export function computePenaltyDefenseDeadline(
  dataNotificacao: string,
  prazoDefesaDiasUteis: number
): string {
  const days = Math.max(0, Math.trunc(Number(prazoDefesaDiasUteis) || 0));
  const base = (dataNotificacao || "").trim() || todayLocalISO();
  if (days === 0) return base;
  return addBusinessDays(base, days) || base;
}

export interface PenaltyDeadlineInfo {
  diasRestantes: number | null;
  severidade: "vencido" | "critico" | "atencao" | "ok" | "encerrado";
  label: string;
}

export function getPenaltyDeadlineInfo(
  penalty: PenaltyRecord,
  todayIso = todayLocalISO()
): PenaltyDeadlineInfo {
  if (penalty.status !== "em prazo") {
    return {
      diasRestantes: null,
      severidade: "encerrado",
      label: penalty.status === "defesa apresentada" ? "Defesa apresentada" : "Decidida",
    };
  }

  const deadline =
    penalty.dataLimiteDefesa ||
    computePenaltyDefenseDeadline(penalty.dataNotificacao, penalty.prazoDefesaDiasUteis);
  const diasRestantes = diffLocalDays(deadline, todayIso);
  if (diasRestantes === null) {
    return {
      diasRestantes: null,
      severidade: "ok",
      label: "Prazo não informado",
    };
  }

  if (diasRestantes < 0) {
    return {
      diasRestantes,
      severidade: "vencido",
      label: `Prazo vencido há ${Math.abs(diasRestantes)}d`,
    };
  }
  if (diasRestantes <= 2) {
    return {
      diasRestantes,
      severidade: "critico",
      label: diasRestantes === 0 ? "Vence hoje!" : `Vence em ${diasRestantes}d`,
    };
  }
  if (diasRestantes <= 5) {
    return {
      diasRestantes,
      severidade: "atencao",
      label: `D-${diasRestantes} para defesa`,
    };
  }

  return {
    diasRestantes,
    severidade: "ok",
    label: `${diasRestantes}d restantes`,
  };
}

export interface PenaltyAlertItem {
  id: string;
  dedupKey: string;
  penaltyId: string;
  orgao: string;
  tipo: PenaltyRecord["tipo"];
  severidade: NotificationSeverity;
  titulo: string;
  mensagem: string;
}

export function computePenaltyAlerts(
  penalties: PenaltyRecord[],
  todayIso = todayLocalISO()
): PenaltyAlertItem[] {
  const alerts: PenaltyAlertItem[] = [];

  for (const p of penalties) {
    if (p.status !== "em prazo") continue;
    const info = getPenaltyDeadlineInfo(p, todayIso);
    if (info.diasRestantes === null) continue;
    const deadlineBr = formatLocalDateBR(p.dataLimiteDefesa) || p.dataLimiteDefesa;

    if (info.severidade === "vencido") {
      alerts.push({
        id: `pen-venc-${p.id}`,
        dedupKey: `penalidade:${p.id}:vencida:${todayIso}`,
        penaltyId: p.id,
        orgao: p.orgao,
        tipo: p.tipo,
        severidade: "critical",
        titulo: `Prazo de defesa VENCIDO: ${p.tipo} (${p.orgao})`,
        mensagem: `O prazo de defesa da notificação de ${p.tipo} do órgão ${p.orgao} (contrato ${
          p.contratoRef || "N/I"
        }) venceu em ${deadlineBr}.`,
      });
    } else if (info.severidade === "critico") {
      alerts.push({
        id: `pen-crit-${p.id}`,
        dedupKey: `penalidade:${p.id}:d2`,
        penaltyId: p.id,
        orgao: p.orgao,
        tipo: p.tipo,
        severidade: "critical",
        titulo: `Prazo URGENTE de defesa (${info.label}): ${p.tipo} — ${p.orgao}`,
        mensagem: `Limite em ${deadlineBr} (${p.prazoDefesaDiasUteis} dias úteis da notificação). Elabore e protocole a defesa administrativa.`,
      });
    } else if (info.severidade === "atencao") {
      alerts.push({
        id: `pen-att-${p.id}`,
        dedupKey: `penalidade:${p.id}:d5`,
        penaltyId: p.id,
        orgao: p.orgao,
        tipo: p.tipo,
        severidade: "warning",
        titulo: `Prazo de defesa em contagem (${info.label}): ${p.orgao}`,
        mensagem: `Defesa de ${p.tipo} (${p.contratoRef || "processo"}) vence em ${deadlineBr}.`,
      });
    }
  }

  return alerts;
}

export async function syncPenaltyAlertsToHub(
  empresaId: string,
  alerts: PenaltyAlertItem[],
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>
): Promise<void> {
  if (alerts.length === 0) return;

  const inputs: PublishNotificationInput[] = alerts.map((a) => ({
    dedupKey: a.dedupKey,
    modulo: "penalidades_defesas",
    severidade: a.severidade,
    canal: "in_app",
    titulo: a.titulo,
    mensagem: a.mensagem,
    dados: {
      penaltyId: a.penaltyId,
      tipo: a.tipo,
      orgao: a.orgao,
    },
  }));

  const { created } = await publishNotificationsBatch(empresaId, inputs);
  if (apiFetch && created.length > 0) {
    for (const item of created) {
      if (item.severidade === "critical") {
        void dispatchCriticalExternalAlert(apiFetch, {
          dedupKey: item.dedupKey,
          modulo: "penalidades_defesas",
          title: item.titulo,
          message: item.mensagem,
        });
      }
    }
  }
}

export function getOrgPenaltySummary(
  penalties: PenaltyRecord[],
  org: { cnpj?: string; orgao?: string }
): {
  total: number;
  emPrazo: number;
  urgentes: number;
  items: PenaltyRecord[];
} {
  const cleanCnpj = (org.cnpj || "").replace(/\D/g, "");
  const cleanName = (org.orgao || "").trim()
    ? normalizeOrgKey(org.orgao || "").replace(/^nome:/, "").trim()
    : "";

  const matched = (penalties || []).filter((p) => {
    const pCnpj = (p.cnpjOrgao || "").replace(/\D/g, "");
    if (cleanCnpj && pCnpj && cleanCnpj === pCnpj) return true;
    const pName = (p.orgao || "").trim()
      ? normalizeOrgKey(p.orgao || "").replace(/^nome:/, "").trim()
      : "";
    if (
      cleanName &&
      pName &&
      (pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName))
    ) {
      return true;
    }
    return false;
  });

  let emPrazo = 0;
  let urgentes = 0;
  for (const item of matched) {
    if (item.status === "em prazo") {
      emPrazo += 1;
      const info = getPenaltyDeadlineInfo(item);
      if (info.severidade === "vencido" || info.severidade === "critico") {
        urgentes += 1;
      }
    }
  }

  return {
    total: matched.length,
    emPrazo,
    urgentes,
    items: matched,
  };
}
