import { addLocalDays, diffLocalDays, parseLocalDate, todayLocalISO, toLocalISO } from "./dates";
import {
  dispatchCriticalExternalAlert,
  publishNotificationsBatch,
} from "../services/notificationHub";
import type {
  ActiveRole,
  AgendaEvent,
  AgendaEventType,
  ArpContract,
  ComplianceDoc,
  CoreTask,
  FinanceiroLancamento,
  FinancialGuarantee,
  FinancialRecord,
  LogisticsDelivery,
  PenaltyRecord,
  Tender,
} from "../types";

export interface AgendaEventTypeMeta {
  tipo: AgendaEventType;
  label: string;
  badgeClass: string;
  dotColorClass: string;
}

export const AGENDA_EVENT_TYPE_META: Record<AgendaEventType, AgendaEventTypeMeta> = {
  licitacao: {
    tipo: "licitacao",
    label: "Licitação / Sessão",
    badgeClass: "bg-blue-50 text-blue-800 border-blue-200",
    dotColorClass: "bg-blue-600",
  },
  certidao: {
    tipo: "certidao",
    label: "Certidão / Habilitação",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
    dotColorClass: "bg-amber-600",
  },
  ata_contrato: {
    tipo: "ata_contrato",
    label: "Vigência de Ata / Contrato",
    badgeClass: "bg-indigo-50 text-indigo-900 border-indigo-200",
    dotColorClass: "bg-indigo-600",
  },
  entrega_empenho: {
    tipo: "entrega_empenho",
    label: "Entrega / Empenho",
    badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-200",
    dotColorClass: "bg-emerald-600",
  },
  financeiro: {
    tipo: "financeiro",
    label: "Vencimento Financeiro",
    badgeClass: "bg-rose-50 text-rose-900 border-rose-200",
    dotColorClass: "bg-rose-600",
  },
  tarefa: {
    tipo: "tarefa",
    label: "Tarefa da Equipe",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
    dotColorClass: "bg-slate-700",
  },
  defesa_penalidade: {
    tipo: "defesa_penalidade",
    label: "Defesa / Penalidade",
    badgeClass: "bg-orange-50 text-orange-900 border-orange-200",
    dotColorClass: "bg-orange-600",
  },
  garantia: {
    tipo: "garantia",
    label: "Vencimento de Garantia",
    badgeClass: "bg-purple-50 text-purple-900 border-purple-200",
    dotColorClass: "bg-purple-600",
  },
};

export interface BuildAgendaEventsInput {
  activeRole: ActiveRole;
  tenders?: Tender[];
  complianceDocs?: ComplianceDoc[];
  arpContracts?: ArpContract[];
  logisticsDeliveries?: LogisticsDelivery[];
  financeiroLancamentos?: FinanceiroLancamento[];
  financialRecords?: FinancialRecord[];
  coreTasks?: CoreTask[];
  penalties?: PenaltyRecord[];
  financialGuarantees?: FinancialGuarantee[];
  referenceIso?: string;
}

function normalizeDateIso(raw?: string | null): string {
  if (!raw) return "";
  const iso = toLocalISO(raw);
  if (iso) return iso;
  const parsed = parseLocalDate(raw);
  if (!parsed) return "";
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function buildUnifiedAgendaEvents(input: BuildAgendaEventsInput): AgendaEvent[] {
  const isTecnico = input.activeRole === "tecnico";
  const todayIso = input.referenceIso || todayLocalISO();
  const events: AgendaEvent[] = [];

  // 1) Licitações (sessão pública + prazo de impugnação + prazo de entrega do empenho)
  for (const t of input.tenders || []) {
    const sessaoIso = normalizeDateIso(t.dataSessao);
    if (sessaoIso) {
      const diff = diffLocalDays(sessaoIso, todayIso);
      events.push({
        id: `ag-lic-sessao-${t.id}`,
        tipo: "licitacao",
        tipoLabel: AGENDA_EVENT_TYPE_META.licitacao.label,
        titulo: `Sessão: ${t.numeroPregao || "Certame"}`,
        subtitulo: `${t.orgao} • ${t.portal}`,
        dataIso: sessaoIso,
        responsavel: t.responsavel_nome || undefined,
        status: t.status,
        urgente: diff !== null && diff >= 0 && diff <= 3,
        targetTab: "analisador",
        entidadeId: t.id,
        valor: isTecnico ? undefined : Number(t.valorEstimado) || undefined,
        origemDetalhe: t.objeto,
      });
    }

    const impIso = normalizeDateIso(t.prazoImpugnacao);
    if (impIso) {
      const diff = diffLocalDays(impIso, todayIso);
      events.push({
        id: `ag-lic-imp-${t.id}`,
        tipo: "licitacao",
        tipoLabel: "Prazo de Impugnação",
        titulo: `Impugnação: ${t.numeroPregao || "Certame"}`,
        subtitulo: `${t.orgao} • Limite de pedido de esclarecimento/impugnação`,
        dataIso: impIso,
        responsavel: t.responsavel_nome || undefined,
        status: t.status,
        urgente: diff !== null && diff >= 0 && diff <= 2,
        targetTab: "analisador",
        entidadeId: t.id,
      });
    }

    // 4a) Empenhos vinculados diretamente à licitação
    if (t.empenho?.dataRecebimento && t.empenho.prazoEntregaDias > 0) {
      const baseEmp = normalizeDateIso(t.empenho.dataRecebimento);
      if (baseEmp) {
        const entregaIso = addLocalDays(baseEmp, Number(t.empenho.prazoEntregaDias) || 0);
        const diff = diffLocalDays(entregaIso, todayIso);
        events.push({
          id: `ag-emp-tender-${t.id}`,
          tipo: "entrega_empenho",
          tipoLabel: AGENDA_EVENT_TYPE_META.entrega_empenho.label,
          titulo: `Prazo Empenho ${t.empenho.numero || t.numeroPregao}`,
          subtitulo: `${t.orgao} • ${t.empenho.statusExecucao}`,
          dataIso: entregaIso,
          responsavel: t.responsavel_nome || undefined,
          status: t.empenho.statusExecucao,
          urgente: diff !== null && diff <= 3 && t.empenho.statusExecucao !== "Entregue",
          targetTab: "logistica-entregas",
          entidadeId: t.id,
        });
      }
    }
  }

  // 2) Certidões vencendo
  for (const doc of input.complianceDocs || []) {
    const valIso = normalizeDateIso(doc.validade);
    if (!valIso) continue;
    const diff = diffLocalDays(valIso, todayIso);
    events.push({
      id: `ag-cert-${doc.id}`,
      tipo: "certidao",
      tipoLabel: AGENDA_EVENT_TYPE_META.certidao.label,
      titulo: `Vencimento: ${doc.nome}`,
      subtitulo: doc.orgaoEmissor || "Cofre de Habilitação",
      dataIso: valIso,
      status: diff !== null && diff < 0 ? "Vencida" : "Vigente",
      urgente: diff !== null && diff <= 7,
      targetTab: "documentos",
      entidadeId: doc.id,
    });
  }

  // 3) Vigência de atas e contratos
  for (const arp of input.arpContracts || []) {
    const vigIso = normalizeDateIso(arp.dataVigenciaFim);
    if (!vigIso) continue;
    const diff = diffLocalDays(vigIso, todayIso);
    events.push({
      id: `ag-arp-${arp.id}`,
      tipo: "ata_contrato",
      tipoLabel: AGENDA_EVENT_TYPE_META.ata_contrato.label,
      titulo: `Fim Vigência ${arp.tipoInstrumento || "Ata"} ${arp.numeroAta}`,
      subtitulo: `${arp.orgao} • Pregão ${arp.numeroPregao}`,
      dataIso: vigIso,
      status: arp.status,
      urgente: diff !== null && diff <= 15 && arp.status === "Vigente",
      targetTab: "atas",
      entidadeId: arp.id,
    });
  }

  // 4b) Entregas logísticas programadas
  for (const del of input.logisticsDeliveries || []) {
    const dtIso = normalizeDateIso(
      del.prazoPrevistoEntrega || del.prazoContratual || del.dataEfetivaEntrega
    );
    if (!dtIso) continue;
    const diff = diffLocalDays(dtIso, todayIso);
    const isCompleted =
      del.status === "Concluída" || del.status === "Devolvida / Recusada";
    events.push({
      id: `ag-log-${del.id}`,
      tipo: "entrega_empenho",
      tipoLabel: AGENDA_EVENT_TYPE_META.entrega_empenho.label,
      titulo: `Entrega Logística: ${del.numeroPregao || del.orgao}`,
      subtitulo: `${del.orgao}${del.numeroEmpenho ? ` • Empenho ${del.numeroEmpenho}` : ""}`,
      dataIso: dtIso,
      status: del.status,
      urgente: del.status === "Atrasada" || (!isCompleted && diff !== null && diff <= 3),
      targetTab: "logistica-entregas",
      entidadeId: del.id,
      origemDetalhe: del.transportadora ? `Transportadora: ${del.transportadora}` : undefined,
    });
  }

  // 5) Vencimentos financeiros — BLOQUEADO PARA TÉCNICO (RBAC)
  if (!isTecnico) {
    for (const lanc of input.financeiroLancamentos || []) {
      const dtIso = normalizeDateIso(lanc.dataVencimento || lanc.dataLiquidacao);
      if (!dtIso) continue;
      const diff = diffLocalDays(dtIso, todayIso);
      events.push({
        id: `ag-fin-lanc-${lanc.id}`,
        tipo: "financeiro",
        tipoLabel: AGENDA_EVENT_TYPE_META.financeiro.label,
        titulo: `${lanc.tipo === "receber" ? "Receber" : "Pagar"}: ${lanc.descricao}`,
        subtitulo: `${lanc.categoria} • ${lanc.status}`,
        dataIso: dtIso,
        status: lanc.status,
        urgente: lanc.status !== "Liquidado" && lanc.status !== "Cancelado" && diff !== null && diff <= 3,
        targetTab: "painel-financeiro",
        entidadeId: lanc.id,
        valor: Number(lanc.valor) || 0,
      });
    }

    for (const nf of input.financialRecords || []) {
      const baseAtesto = normalizeDateIso(nf.dataEntregaAtesto);
      const dtIso =
        normalizeDateIso(nf.dataVencimentoCompra) ||
        (baseAtesto ? addLocalDays(baseAtesto, Number(nf.prazoPagamentoDias || 30)) : "");
      if (!dtIso) continue;
      const diff = diffLocalDays(dtIso, todayIso);
      events.push({
        id: `ag-fin-nf-${nf.id}`,
        tipo: "financeiro",
        tipoLabel: AGENDA_EVENT_TYPE_META.financeiro.label,
        titulo: `Previsão Recebimento NF ${nf.numeroNfVenda || nf.numeroEmpenho || nf.numeroPregao}`,
        subtitulo: `${nf.orgao} • ${nf.statusRecebimento}`,
        dataIso: dtIso,
        status: nf.statusRecebimento,
        urgente:
          nf.statusRecebimento !== "Recebido em Conta" &&
          diff !== null &&
          diff <= 3,
        targetTab: "painel-financeiro",
        entidadeId: nf.id,
        valor: Number(nf.valorVenda) || 0,
      });
    }
  }

  // 6) Tarefas da equipe
  for (const task of input.coreTasks || []) {
    if (task.status === "feito") continue;
    const dtIso = normalizeDateIso(task.prazo);
    if (!dtIso) continue;
    const diff = diffLocalDays(dtIso, todayIso);
    events.push({
      id: `ag-task-${task.id}`,
      tipo: "tarefa",
      tipoLabel: AGENDA_EVENT_TYPE_META.tarefa.label,
      titulo: `Tarefa: ${task.titulo}`,
      subtitulo: `${task.categoria} • Resp.: ${task.responsavelNome}`,
      dataIso: dtIso,
      responsavel: task.responsavelNome,
      status: task.status,
      urgente: task.prioridade === "critica" || (diff !== null && diff <= 2),
      targetTab: "tarefas-notificacoes",
      entidadeId: task.id,
      origemDetalhe: task.descricao,
    });
  }

  // 7) Prazos de defesa de penalidades (não expor valor financeiro para técnico)
  for (const pen of input.penalties || []) {
    if (pen.status === "decidida") continue;
    const dtIso = normalizeDateIso(pen.dataLimiteDefesa);
    if (!dtIso) continue;
    const diff = diffLocalDays(dtIso, todayIso);
    events.push({
      id: `ag-pen-${pen.id}`,
      tipo: "defesa_penalidade",
      tipoLabel: AGENDA_EVENT_TYPE_META.defesa_penalidade.label,
      titulo: `Defesa (${pen.tipo}): ${pen.contratoRef || pen.orgao}`,
      subtitulo: `${pen.orgao} • ${pen.status}`,
      dataIso: dtIso,
      responsavel: pen.criadoPor || undefined,
      status: pen.status,
      urgente: diff !== null && diff <= 5,
      targetTab: "recursos-impugnacoes",
      entidadeId: pen.id,
      valor: isTecnico ? undefined : Number(pen.valorMulta) || undefined,
    });
  }

  // 8) Vencimento de garantias financeiras — BLOQUEADO PARA TÉCNICO (RBAC)
  if (!isTecnico) {
    for (const gar of input.financialGuarantees || []) {
      if (gar.status === "liberada") continue;
      const dtIso = normalizeDateIso(gar.dataVencimento);
      if (!dtIso) continue;
      const diff = diffLocalDays(dtIso, todayIso);
      events.push({
        id: `ag-gar-${gar.id}`,
        tipo: "garantia",
        tipoLabel: AGENDA_EVENT_TYPE_META.garantia.label,
        titulo: `Garantia (${gar.tipo}): ${gar.numeroPregao || gar.orgao}`,
        subtitulo: `${gar.orgao}${gar.emissor ? ` • ${gar.emissor}` : ""}`,
        dataIso: dtIso,
        status: gar.status,
        urgente: diff !== null && diff <= 7,
        targetTab: "atas",
        entidadeId: gar.id,
        valor: Number(gar.valor) || 0,
      });
    }
  }

  return events.sort((a, b) => a.dataIso.localeCompare(b.dataIso) || a.titulo.localeCompare(b.titulo));
}

export interface AgendaAlertCandidate {
  event: AgendaEvent;
  windowLabel: "D-7" | "D-3" | "D-1" | "HOJE";
  daysUntil: number;
  dedupKey: string;
}

export function computeAgendaWindowAlerts(
  events: AgendaEvent[],
  referenceIso = todayLocalISO()
): AgendaAlertCandidate[] {
  const out: AgendaAlertCandidate[] = [];
  for (const ev of events) {
    const diff = diffLocalDays(ev.dataIso, referenceIso);
    if (diff === null) continue;
    let windowLabel: AgendaAlertCandidate["windowLabel"] | null = null;
    if (diff === 7) windowLabel = "D-7";
    else if (diff === 3) windowLabel = "D-3";
    else if (diff === 1) windowLabel = "D-1";
    else if (diff === 0) windowLabel = "HOJE";

    if (!windowLabel) continue;
    out.push({
      event: ev,
      windowLabel,
      daysUntil: diff,
      dedupKey: `agenda:${ev.id}:${windowLabel}:${ev.dataIso}`,
    });
  }
  return out;
}

export async function syncAgendaAlertsToHub(
  empresaId: string,
  events: AgendaEvent[],
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>,
  referenceIso = todayLocalISO()
): Promise<number> {
  const candidates = computeAgendaWindowAlerts(events, referenceIso);
  if (candidates.length === 0) return 0;

  await publishNotificationsBatch(
    empresaId,
    candidates.map((c) => ({
      dedupKey: c.dedupKey,
      modulo: "agenda",
      severidade: c.daysUntil <= 1 ? "critical" : c.daysUntil <= 3 ? "warning" : "info",
      titulo: `[Agenda ${c.windowLabel}] ${c.event.titulo}`,
      mensagem: `${c.event.subtitulo} — Data prevista: ${c.event.dataIso.split("-").reverse().join("/")}.`,
      dados: {
        targetTab: c.event.targetTab,
        entidadeId: c.event.entidadeId,
        windowLabel: c.windowLabel,
      },
    }))
  );

  if (apiFetch) {
    const criticals = candidates.filter((c) => c.daysUntil <= 1).slice(0, 5);
    for (const c of criticals) {
      await dispatchCriticalExternalAlert(apiFetch, {
        dedupKey: c.dedupKey,
        modulo: "agenda",
        title: `[Agenda ${c.windowLabel}] ${c.event.titulo}`,
        message: `${c.event.subtitulo} — Data prevista: ${c.event.dataIso.split("-").reverse().join("/")}.`,
      });
    }
  }

  return candidates.length;
}

function escapeIcsText(value: string): string {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function buildIcsCalendar(
  events: AgendaEvent[],
  calendarName = "NEXLIC — Agenda Unificada"
): string {
  const dtStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NEXLIC//Agenda Unificada//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const ev of events) {
    const ymd = ev.dataIso.replace(/-/g, "");
    if (!/^\d{8}$/.test(ymd)) continue;
    const nextDay = addLocalDays(ev.dataIso, 1).replace(/-/g, "");
    const uid = `${ev.id.replace(/[^a-zA-Z0-9._-]/g, "-")}@nexlic.local`;
    const descParts = [
      `Tipo: ${ev.tipoLabel}`,
      ev.subtitulo,
      ev.responsavel ? `Responsável: ${ev.responsavel}` : "",
      ev.status ? `Status: ${ev.status}` : "",
      ev.origemDetalhe ? ev.origemDetalhe : "",
    ].filter(Boolean);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${ymd}`);
    lines.push(`DTEND;VALUE=DATE:${nextDay}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.titulo)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join(" | "))}`);
    lines.push(`CATEGORIES:${escapeIcsText(ev.tipoLabel)}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
