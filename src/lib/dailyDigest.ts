import {
  computeEmpenhoDeadlineInfo,
  getComplianceDocSemaphore,
} from "../data/seed";
import type {
  ActiveRole,
  AnalysisSubTab,
  ComplianceDoc,
  FinanceiroLancamento,
  GlobalParams,
  IssuedNfe,
  RadarKeyword,
  RadarOpportunity,
  SupplierWarranty,
  TabId,
  TeamMentionNotification,
  Tender,
} from "../types";

const DIGEST_LAST_KEY_PREFIX = "nexlic_daily_digest_last_";
const DIGEST_ENABLED_KEY_PREFIX = "nexlic_daily_digest_enabled_";
export const TEAM_MENTIONS_STORAGE_KEY = "nexlic_team_mentions_v1";

export function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailyDigestLastShown(userId: string): string {
  try {
    return localStorage.getItem(`${DIGEST_LAST_KEY_PREFIX}${userId || "anon"}`) || "";
  } catch {
    return "";
  }
}

export function setDailyDigestLastShown(userId: string, dateIso: string): void {
  try {
    localStorage.setItem(`${DIGEST_LAST_KEY_PREFIX}${userId || "anon"}`, dateIso);
  } catch {
    // ignore storage errors
  }
}

export function isDailyDigestEnabled(userId: string): boolean {
  try {
    const raw = localStorage.getItem(`${DIGEST_ENABLED_KEY_PREFIX}${userId || "anon"}`);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

export function setDailyDigestEnabled(userId: string, enabled: boolean): void {
  try {
    localStorage.setItem(
      `${DIGEST_ENABLED_KEY_PREFIX}${userId || "anon"}`,
      enabled ? "true" : "false"
    );
  } catch {
    // ignore storage errors
  }
}

export function loadTeamMentions(): TeamMentionNotification[] {
  try {
    const raw = localStorage.getItem(TEAM_MENTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TeamMentionNotification[]) : [];
  } catch {
    return [];
  }
}

export function appendTeamMentions(entries: TeamMentionNotification[]): void {
  if (!entries.length) return;
  try {
    const current = loadTeamMentions();
    const merged = [...entries, ...current].slice(0, 200);
    localStorage.setItem(TEAM_MENTIONS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}

export function markMentionAsRead(mentionId: string): TeamMentionNotification[] {
  try {
    const current = loadTeamMentions();
    const updated = current.map((m) => (m.id === mentionId ? { ...m, lida: true } : m));
    localStorage.setItem(TEAM_MENTIONS_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

export function markAllMentionsReadForUser(
  userId?: string,
  userName?: string
): TeamMentionNotification[] {
  try {
    const normName = String(userName || "").trim().toLowerCase();
    const current = loadTeamMentions();
    const updated = current.map((m) => {
      const matchesUser =
        (userId && m.mencionadoUserId === userId) ||
        (normName && m.mencionadoNome.trim().toLowerCase() === normName);
      return matchesUser ? { ...m, lida: true } : m;
    });
    localStorage.setItem(TEAM_MENTIONS_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

export function parseFlexibleDate(raw?: string): Date | null {
  const s = String(raw || "").trim();
  if (!s || s === "-" || /a confirmar|a definir|não informado/i.test(s)) return null;

  // DD/MM/YYYY [HH:mm]
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[\sT]+(\d{2}):(\d{2}))?/);
  if (brMatch) {
    const dd = Number(brMatch[1]);
    const mm = Number(brMatch[2]);
    const yyyy = Number(brMatch[3]);
    const hh = Number(brMatch[4] ?? 9);
    const min = Number(brMatch[5] ?? 0);
    const dt = new Date(yyyy, mm - 1, dd, hh, min, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  // YYYY-MM-DD[THH:mm]
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT]+(\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const yyyy = Number(isoMatch[1]);
    const mm = Number(isoMatch[2]);
    const dd = Number(isoMatch[3]);
    const hh = Number(isoMatch[4] ?? 9);
    const min = Number(isoMatch[5] ?? 0);
    const dt = new Date(yyyy, mm - 1, dd, hh, min, 0);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }

  const fallback = new Date(s);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export interface DigestActionItem {
  id: string;
  title: string;
  subtitle: string;
  severity: "critical" | "warning" | "info";
  targetTab: TabId;
  tenderId?: string;
  analysisSubTab?: AnalysisSubTab;
  mentionId?: string;
}

export interface DailyDigestPayload {
  dateIso: string;
  sessionsAndDeadlines: DigestActionItem[];
  tendersQueue: DigestActionItem[];
  complianceDocs: DigestActionItem[];
  radarCount: number;
  radarItems: DigestActionItem[];
  financeAndNfe: DigestActionItem[];
  warrantiesAndDeliveries: DigestActionItem[];
  unreadMentions: DigestActionItem[];
  totalCount: number;
  isAllClear: boolean;
}

export interface BuildDailyDigestInput {
  activeRole: ActiveRole;
  currentUserId?: string;
  currentUserName?: string;
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  radarOpportunities: RadarOpportunity[];
  radarKeywords: RadarKeyword[];
  newRadarOpportunityIds: string[];
  financeiroLancamentos: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
  warranties: SupplierWarranty[];
  globalParams: GlobalParams;
  mentions?: TeamMentionNotification[];
  now?: Date;
}

export function buildDailyDigest(input: BuildDailyDigestInput): DailyDigestPayload {
  const now = input.now || new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const tomorrowEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 23, 59, 59);
  const in48hMs = now.getTime() + 48 * 3600 * 1000;
  const in7dEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59, 59);
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;

  const sessionsAndDeadlines: DigestActionItem[] = [];
  const tendersQueue: DigestActionItem[] = [];
  const warrantiesAndDeliveries: DigestActionItem[] = [];

  for (const t of input.tenders) {
    // 1. Sessions today and tomorrow
    const sessDt = parseFlexibleDate(t.dataSessao);
    if (sessDt && sessDt >= todayStart && sessDt <= tomorrowEnd) {
      const isToday =
        sessDt.getFullYear() === now.getFullYear() &&
        sessDt.getMonth() === now.getMonth() &&
        sessDt.getDate() === now.getDate();
      sessionsAndDeadlines.push({
        id: `sess-${t.id}`,
        title: `${isToday ? "Sessão HOJE" : "Sessão AMANHÃ"} — ${t.numeroPregao}`,
        subtitle: `${t.dataSessao} • ${t.portal} • ${t.orgao}`,
        severity: isToday ? "critical" : "warning",
        targetTab: "analisador",
        tenderId: t.id,
      });
    }

    // 2. Impugnação deadlines within next 48h
    const impDt = parseFlexibleDate(t.prazoImpugnacao);
    if (impDt && impDt.getTime() >= todayStart.getTime() && impDt.getTime() <= in48hMs) {
      sessionsAndDeadlines.push({
        id: `imp-${t.id}`,
        title: `Prazo de Impugnação em <=48h — ${t.numeroPregao}`,
        subtitle: `Vence em ${t.prazoImpugnacao} • ${t.portal} • ${t.orgao}`,
        severity: "critical",
        targetTab: "analisador",
        tenderId: t.id,
        analysisSubTab: "pecas-recursos",
      });
    }

    // 3. Unassigned or assigned to me in progress
    const isFinished = t.resultado === "Vencida" || t.resultado === "Perdida";
    if (!isFinished && !t.responsavel_id && !t.responsavel_nome) {
      tendersQueue.push({
        id: `unassigned-${t.id}`,
        title: `Licitação sem responsável — ${t.numeroPregao}`,
        subtitle: `${t.orgao} • Status: ${t.status}`,
        severity: "warning",
        targetTab: "analisador",
        tenderId: t.id,
      });
    } else if (
      !isFinished &&
      ((input.currentUserId && t.responsavel_id === input.currentUserId) ||
        (input.currentUserName &&
          t.responsavel_nome?.trim().toLowerCase() === input.currentUserName.trim().toLowerCase()))
    ) {
      tendersQueue.push({
        id: `mine-${t.id}`,
        title: `Minha licitação em andamento — ${t.numeroPregao}`,
        subtitle: `${t.orgao} • ${t.status}`,
        severity: "info",
        targetTab: "analisador",
        tenderId: t.id,
      });
    }

    // 4. Deliveries / empenhos near deadline
    const empInfo = computeEmpenhoDeadlineInfo(
      t.empenho?.dataRecebimento,
      t.empenho?.prazoEntregaDias,
      t.empenho?.statusExecucao
    );
    if (empInfo.hasSchedule && !empInfo.isCompleted && (empInfo.isUrgent || empInfo.isOverdue)) {
      warrantiesAndDeliveries.push({
        id: `emp-${t.id}`,
        title: empInfo.isOverdue
          ? `Entrega em atraso — ${t.numeroPregao}`
          : `Entrega vence em ${empInfo.daysRemaining}d — ${t.numeroPregao}`,
        subtitle: `Empenho ${t.empenho?.numero || "-"} • Prazo ${empInfo.deadlineDateStr} • ${t.orgao}`,
        severity: empInfo.isOverdue ? "critical" : "warning",
        targetTab: "analisador",
        tenderId: t.id,
        analysisSubTab: "empenho",
      });
    }
  }

  // 5. Compliance docs expired or expiring within 15 days
  const complianceDocsAlerts: DigestActionItem[] = [];
  for (const doc of input.complianceDocs) {
    const sem = getComplianceDocSemaphore(doc);
    if (
      sem.status === "Vencido" ||
      sem.status === "Vence em até 5 dias" ||
      sem.status === "Vence em até 15 dias" ||
      (doc.obrigatorioFixo && sem.status === "Falta")
    ) {
      complianceDocsAlerts.push({
        id: `doc-${doc.id}`,
        title: `${doc.nome} — ${sem.badgeText}`,
        subtitle: doc.orgaoEmissor || doc.categoria || "Documentação obrigatória",
        severity:
          sem.status === "Vencido" || sem.status === "Vence em até 5 dias" || sem.status === "Falta"
            ? "critical"
            : "warning",
        targetTab: "documentos",
      });
    }
  }

  // 6. Radar new opportunities matching active user keywords
  const activeKeywords = input.radarKeywords
    .filter((k) => k.ativo && k.termo.trim())
    .map((k) => k.termo.trim().toLowerCase());
  const newOppIdSet = new Set(input.newRadarOpportunityIds || []);
  const matchedRadarOpps = input.radarOpportunities.filter((opp) => {
    const isRecent =
      newOppIdSet.size > 0
        ? newOppIdSet.has(opp.id)
        : String(opp.dataPublicacaoPncp || "").slice(0, 10) === todayIso;
    if (!isRecent) return false;
    if (activeKeywords.length === 0) return true;
    const hay = `${opp.objeto} ${opp.categoria} ${opp.orgao}`.toLowerCase();
    return activeKeywords.some((kw) => hay.includes(kw));
  });

  const radarItems: DigestActionItem[] =
    matchedRadarOpps.length > 0
      ? [
          {
            id: "radar-new-kw",
            title: `${matchedRadarOpps.length} nova(s) oportunidade(s) no Radar para suas palavras-chave`,
            subtitle:
              matchedRadarOpps
                .slice(0, 2)
                .map((o) => `${o.orgao} (${o.uf})`)
                .join(" • ") || "Abrir Radar de Oportunidades",
            severity: "info",
            targetTab: "radar",
          },
        ]
      : [];

  // 7. Finance & NF-e (STRICT RBAC: NEVER show to "tecnico")
  const financeAndNfe: DigestActionItem[] = [];
  if (input.activeRole !== "tecnico") {
    for (const lanc of input.financeiroLancamentos) {
      if (lanc.status !== "Pendente") continue;
      const dueDt = parseFlexibleDate(lanc.dataVencimento);
      if (!dueDt) continue;
      if (dueDt <= in7dEnd) {
        const overdue = dueDt < todayStart;
        const tipoLabel = lanc.tipo === "pagar" ? "Conta a pagar" : "Conta a receber";
        financeAndNfe.push({
          id: `fin-${lanc.id}`,
          title: `${tipoLabel} ${overdue ? "vencida" : "da semana"}: ${lanc.descricao}`,
          subtitle: `Vencimento ${lanc.dataVencimento} • ${lanc.contraparte}`,
          severity: overdue ? "critical" : "warning",
          targetTab: "painel-financeiro",
        });
      }
    }

    const cancelWindowHours = Number(input.globalParams?.nfeCancelamentoPrazoHoras) || 24;
    for (const nf of input.issuedNfes) {
      if (nf.status === "Rejeitada") {
        financeAndNfe.push({
          id: `nfe-rej-${nf.id}`,
          title: `NF-e #${nf.numero} REJEITADA`,
          subtitle: nf.mensagemRejeicao || nf.destinatarioNome || "Necessita correção na SEFAZ",
          severity: "critical",
          targetTab: "faturamento-nfe",
        });
      } else if (
        nf.status === "Autorizada" ||
        nf.status === "Autorizada (Homologação)"
      ) {
        const authDt = parseFlexibleDate(nf.autorizadaEm || nf.dataEmissao);
        if (authDt) {
          const hoursElapsed = (now.getTime() - authDt.getTime()) / 3600000;
          const remaining = cancelWindowHours - hoursElapsed;
          if (remaining > 0 && remaining <= 6) {
            financeAndNfe.push({
              id: `nfe-cancel-${nf.id}`,
              title: `NF-e #${nf.numero} perto do fim do prazo de cancelamento (${Math.ceil(
                remaining
              )}h)`,
              subtitle: nf.destinatarioNome,
              severity: "warning",
              targetTab: "faturamento-nfe",
            });
          }
        }
      }
    }
  }

  // 8. Warranties expiring within 15 days or expired
  for (const w of input.warranties) {
    const endDt = parseFlexibleDate(w.dataFim);
    if (!endDt) continue;
    const diffDays = Math.ceil((endDt.getTime() - now.getTime()) / 86400000);
    if (diffDays <= 15) {
      warrantiesAndDeliveries.push({
        id: `war-${w.id}`,
        title:
          diffDays < 0
            ? `Garantia vencida há ${Math.abs(diffDays)}d — ${w.itemDescricao}`
            : `Garantia vence em ${diffDays}d — ${w.itemDescricao}`,
        subtitle: `Fornecedor: ${w.fornecedor} • Fim: ${w.dataFim}`,
        severity: diffDays < 0 ? "critical" : "warning",
        targetTab: "estoque",
      });
    }
  }

  // 9. Unread team @mentions for this user
  const mentionsSource = input.mentions ?? loadTeamMentions();
  const normCurrentName = String(input.currentUserName || "").trim().toLowerCase();
  const unreadMentions: DigestActionItem[] = mentionsSource
    .filter((m) => {
      if (m.lida) return false;
      if (input.currentUserId && m.mencionadoUserId === input.currentUserId) return true;
      if (normCurrentName && m.mencionadoNome.trim().toLowerCase() === normCurrentName) return true;
      return false;
    })
    .map((m) => ({
      id: `mention-${m.id}`,
      mentionId: m.id,
      title: `${m.autorNome} mencionou você na licitação ${m.numeroPregao}`,
      subtitle: m.trecho,
      severity: "info" as const,
      targetTab: "analisador" as TabId,
      tenderId: m.tenderId,
      analysisSubTab: "equipe-arquivos" as AnalysisSubTab,
    }));

  const totalCount =
    sessionsAndDeadlines.length +
    tendersQueue.length +
    complianceDocsAlerts.length +
    radarItems.length +
    financeAndNfe.length +
    warrantiesAndDeliveries.length +
    unreadMentions.length;

  return {
    dateIso: todayIso,
    sessionsAndDeadlines,
    tendersQueue,
    complianceDocs: complianceDocsAlerts,
    radarCount: matchedRadarOpps.length,
    radarItems,
    financeAndNfe,
    warrantiesAndDeliveries,
    unreadMentions,
    totalCount,
    isAllClear: totalCount === 0,
  };
}
