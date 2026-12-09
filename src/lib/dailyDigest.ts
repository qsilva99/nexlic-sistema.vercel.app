import {
  buildExactPncpUrl,
  computeEmpenhoDeadlineInfo,
  getComplianceDocSemaphore,
} from "../data/seed";
import {
  addLocalDays,
  diffLocalDays,
  parseDateSafe,
  parseLocalDate,
  parseLocalDateEndOfDay,
  todayLocalISO,
  toLocalISO,
} from "./dates";
import { expandSingleTermSynonyms, normalizeRadarText } from "./radarCompatibility";
import { scoreRadarOpportunityDeterministic } from "./radarAdherence";
import type {
  ActiveRole,
  AnalysisSubTab,
  ComplianceDoc,
  FinanceiroLancamento,
  GlobalParams,
  IssuedNfe,
  RadarKeyword,
  RadarOpportunity,
  RadarWatchlist,
  SupplierWarranty,
  TabId,
  TeamMentionNotification,
  Tender,
} from "../types";

const DIGEST_LAST_KEY_PREFIX = "nexlic_daily_digest_last_";
const DIGEST_ENABLED_KEY_PREFIX = "nexlic_daily_digest_enabled_";
export const TEAM_MENTIONS_STORAGE_KEY = "nexlic_team_mentions_v1";

export function getTodayIsoLocal(): string {
  return todayLocalISO();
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

  // DD/MM/YYYY [HH:mm] em America/Bahia (-03:00)
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[\sT]+(\d{2}):(\d{2}))?/);
  if (brMatch) {
    const dd = brMatch[1];
    const mm = brMatch[2];
    const yyyy = brMatch[3];
    const hh = brMatch[4] ?? "09";
    const min = brMatch[5] ?? "00";
    return parseDateSafe(`${yyyy}-${mm}-${dd}T${hh}:${min}:00-03:00`);
  }

  // YYYY-MM-DD[THH:mm] em America/Bahia (-03:00)
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT]+(\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const yyyy = isoMatch[1];
    const mm = isoMatch[2];
    const dd = isoMatch[3];
    if (!isoMatch[4]) {
      return parseDateSafe(`${yyyy}-${mm}-${dd}T09:00:00-03:00`);
    }
    const hh = isoMatch[4];
    const min = isoMatch[5] ?? "00";
    return parseDateSafe(`${yyyy}-${mm}-${dd}T${hh}:${min}:00-03:00`);
  }

  return parseDateSafe(s);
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

export interface WatchlistDigestMatch {
  id: string;
  numeroControlePNCP: string;
  orgao: string;
  uf: string;
  uasg?: string;
  objeto: string;
  dataSessao?: string;
  linkPncp?: string;
  adherenceScore: number;
}

export interface WatchlistDigestGroup {
  watchlistId: string;
  watchlistNome: string;
  matches: WatchlistDigestMatch[];
}

export interface DailyDigestPayload {
  dateIso: string;
  sessionsAndDeadlines: DigestActionItem[];
  tendersQueue: DigestActionItem[];
  complianceDocs: DigestActionItem[];
  radarCount: number;
  radarItems: DigestActionItem[];
  watchlistDigestGroups: WatchlistDigestGroup[];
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
  watchlists?: RadarWatchlist[];
  expandSynonyms?: boolean;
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
  const todayIso = todayLocalISO(now);
  const tomorrowIso = addLocalDays(todayIso, 1);
  const todayStart = parseLocalDate(todayIso) || now;
  const tomorrowEnd = parseLocalDateEndOfDay(tomorrowIso) || new Date(now.getTime() + 48 * 3600 * 1000);
  const in48hMs = now.getTime() + 48 * 3600 * 1000;
  const in7dEnd = parseLocalDateEndOfDay(addLocalDays(todayIso, 7)) || new Date(now.getTime() + 7 * 86400000);

  const sessionsAndDeadlines: DigestActionItem[] = [];
  const tendersQueue: DigestActionItem[] = [];
  const warrantiesAndDeliveries: DigestActionItem[] = [];

  for (const t of input.tenders) {
    // 1. Sessions today and tomorrow
    const sessDt = parseFlexibleDate(t.dataSessao);
    if (sessDt && sessDt >= todayStart && sessDt <= tomorrowEnd) {
      const isToday = toLocalISO(sessDt) === todayIso;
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

  // 6. Radar new opportunities matching active user keywords (with optional synonym expansion)
  const expandSynonyms = Boolean(input.expandSynonyms);
  const activeKeywords = input.radarKeywords
    .filter((k) => k.ativo && k.termo.trim())
    .map((k) => k.termo.trim());
  const newOppIdSet = new Set(input.newRadarOpportunityIds || []);
  const recentRadarOpps = input.radarOpportunities.filter((opp) =>
    newOppIdSet.size > 0
      ? newOppIdSet.has(opp.id)
      : String(opp.dataPublicacaoPncp || "").slice(0, 10) === todayIso
  );

  const matchedRadarOpps = recentRadarOpps.filter((opp) => {
    if (activeKeywords.length === 0) return true;
    const hay = normalizeRadarText(
      `${opp.objeto} ${opp.informacaoComplementar || ""} ${opp.categoria} ${opp.orgao}`
    );
    return activeKeywords.some((kw) => {
      const kn = normalizeRadarText(kw);
      if (kn && hay.includes(kn)) return true;
      if (expandSynonyms) {
        return expandSingleTermSynonyms(kw).some((syn) => hay.includes(syn));
      }
      return false;
    });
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

  // 6b. Boletim Diário por Watchlist assinada (boletimDiarioAtivo !== false)
  const subscribedWatchlists = (input.watchlists || []).filter(
    (wl) => wl.boletimDiarioAtivo !== false
  );
  const watchlistPool = recentRadarOpps.length > 0 ? recentRadarOpps : input.radarOpportunities.slice(0, 40);
  const adherenceCtx = {
    activeRole: input.activeRole,
    globalParams: input.globalParams,
    activeKeywords: input.radarKeywords,
    expandSynonyms,
    complianceDocs: input.complianceDocs,
    referenceDate: todayIso,
  };

  const watchlistDigestGroups: WatchlistDigestGroup[] = [];
  for (const wl of subscribedWatchlists) {
    const wlUasgClean = String(wl.uasg || "").replace(/\D/g, "").replace(/^0+/, "");
    const wlOrgaoNorm = normalizeRadarText(wl.orgao);
    const wlKeyword = String(wl.keyword || "").trim();
    const wlKwTerms = wlKeyword
      ? expandSynonyms
        ? expandSingleTermSynonyms(wlKeyword)
        : [normalizeRadarText(wlKeyword)]
      : [];
    const minValNum = Number(String(wl.minVal || "").replace(/[^\d.,]/g, "").replace(",", ".")) || 0;
    const maxValNum = Number(String(wl.maxVal || "").replace(/[^\d.,]/g, "").replace(",", ".")) || 0;

    const matches = watchlistPool
      .filter((opp) => {
        if (wl.uf && wl.uf !== "TODOS" && opp.uf && opp.uf.toUpperCase() !== wl.uf.toUpperCase()) {
          return false;
        }
        if (wl.modalidade && wl.modalidade !== "TODOS") {
          const modNorm = normalizeRadarText(opp.modalidade);
          if (wl.modalidade === "6" && !modNorm.includes("pregao")) return false;
          if (wl.modalidade === "8" && !modNorm.includes("dispensa")) return false;
        }
        if (wlUasgClean) {
          const opUasg = String(opp.unidadeCodigo || "").replace(/\D/g, "").replace(/^0+/, "");
          if (!opUasg || opUasg !== wlUasgClean) return false;
        }
        if (wlOrgaoNorm) {
          const hayOrgao = normalizeRadarText(`${opp.orgao} ${opp.cnpjOrgao} ${opp.unidadeNome || ""}`);
          if (!hayOrgao.includes(wlOrgaoNorm)) return false;
        }
        if (minValNum > 0 && Number(opp.valorEstimado || 0) > 0 && Number(opp.valorEstimado) < minValNum) {
          return false;
        }
        if (maxValNum > 0 && Number(opp.valorEstimado || 0) > maxValNum) {
          return false;
        }
        if (wlKwTerms.length > 0) {
          const hay = normalizeRadarText(
            `${opp.objeto} ${opp.informacaoComplementar || ""} ${opp.categoria} ${opp.orgao}`
          );
          if (!wlKwTerms.some((term) => term && hay.includes(term))) return false;
        }
        return true;
      })
      .slice(0, 6)
      .map((opp): WatchlistDigestMatch => {
        const adherence = scoreRadarOpportunityDeterministic(opp, adherenceCtx);
        return {
          id: opp.id,
          numeroControlePNCP: opp.numeroControlePNCP,
          orgao: opp.orgao,
          uf: opp.uf,
          uasg: opp.unidadeCodigo || undefined,
          objeto: opp.objeto,
          dataSessao: opp.dataEncerramento || opp.dataAberturaProposta || undefined,
          linkPncp:
            opp.linkPncp ||
            buildExactPncpUrl(
              opp.numeroControlePNCP,
              opp.cnpjOrgao,
              opp.anoCompra,
              opp.sequencialCompra
            ),
          adherenceScore: adherence.score,
        };
      });

    if (matches.length > 0) {
      watchlistDigestGroups.push({
        watchlistId: wl.id,
        watchlistNome: wl.nome,
        matches,
      });
    }
  }

  // 7. Finance & NF-e (STRICT RBAC: NEVER show to "tecnico")
  const financeAndNfe: DigestActionItem[] = [];
  if (input.activeRole !== "tecnico") {
    for (const lanc of input.financeiroLancamentos) {
      if (lanc.status === "Pendente de conciliação") {
        financeAndNfe.push({
          id: `fin-div-${lanc.id}`,
          title: `Divergência Pix para conciliar: ${lanc.descricao}`,
          subtitle: `Vencimento ${lanc.dataVencimento} • ${lanc.contraparte}`,
          severity: "critical",
          targetTab: "painel-financeiro",
        });
        continue;
      }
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
    const endYmd = toLocalISO(w.dataFim);
    const diffDays = endYmd ? diffLocalDays(endYmd, todayIso) : null;
    if (diffDays === null) continue;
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

  const watchlistMatchesTotal = watchlistDigestGroups.reduce(
    (acc, g) => acc + g.matches.length,
    0
  );

  const totalCount =
    sessionsAndDeadlines.length +
    tendersQueue.length +
    complianceDocsAlerts.length +
    radarItems.length +
    watchlistMatchesTotal +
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
    watchlistDigestGroups,
    financeAndNfe,
    warrantiesAndDeliveries,
    unreadMentions,
    totalCount,
    isAllClear: totalCount === 0,
  };
}

export function formatDailyDigestExternalText(digest: DailyDigestPayload): {
  title: string;
  message: string;
} {
  const lines: string[] = [];
  const pushSection = (label: string, items: DigestActionItem[]) => {
    if (items.length === 0) return;
    lines.push(`• ${label} (${items.length}):`);
    for (const item of items.slice(0, 5)) {
      lines.push(`  - ${item.title}${item.subtitle ? ` (${item.subtitle})` : ""}`);
    }
    if (items.length > 5) {
      lines.push(`  ... e mais ${items.length - 5} item(ns).`);
    }
  };

  pushSection("Sessões e Prazos", digest.sessionsAndDeadlines);
  pushSection("Licitações na Fila", digest.tendersQueue);
  pushSection("Certidões e Habilitação", digest.complianceDocs);
  pushSection("Radar PNCP", digest.radarItems);

  if (digest.watchlistDigestGroups && digest.watchlistDigestGroups.length > 0) {
    lines.push(`• Boletim Diário por Watchlist (${digest.watchlistDigestGroups.length}):`);
    for (const grp of digest.watchlistDigestGroups.slice(0, 5)) {
      lines.push(`  [${grp.watchlistNome}] — ${grp.matches.length} oportunidade(s):`);
      for (const m of grp.matches.slice(0, 3)) {
        const uasgTag = m.uasg ? ` | UASG ${m.uasg}` : "";
        const sessTag = m.dataSessao ? ` | Sessão: ${m.dataSessao.slice(0, 16)}` : "";
        const linkTag = m.linkPncp ? ` | ${m.linkPncp}` : "";
        lines.push(
          `    - ${m.orgao} (${m.uf})${uasgTag}${sessTag} | Aderência ${m.adherenceScore}/100 | ${m.objeto.slice(0, 90)}${linkTag}`
        );
      }
    }
  }

  pushSection("Financeiro e NF-e", digest.financeAndNfe);
  pushSection("Garantias e Entregas", digest.warrantiesAndDeliveries);
  pushSection("Menções", digest.unreadMentions);

  const title =
    digest.totalCount > 0
      ? `Resumo Diário NEXLIC (${digest.dateIso}) — ${digest.totalCount} pendência(s)`
      : `Resumo Diário NEXLIC (${digest.dateIso}) — Tudo em dia`;

  const message =
    lines.length > 0
      ? lines.join("\n")
      : "Nenhuma pendência crítica ou vencimento próximo registrado para hoje.";

  return { title, message };
}

