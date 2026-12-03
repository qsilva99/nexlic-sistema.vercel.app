import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowUpRight,
  Award,
  BarChart3,
  Building2,
  Calendar,
  Clock,
  DatabaseBackup,
  FileCheck2,
  FileSpreadsheet,
  FileWarning,
  Filter,
  Gavel,
  Landmark,
  Package,
  Percent,
  Plus,
  Radar,
  Receipt,
  ShieldAlert,
  Target,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  computeEmpenhoDeadlineInfo,
  ensureMandatoryComplianceDocs,
  formatCurrency,
  formatDate,
  getComplianceDocSemaphore,
  getDeadlineBadge,
  getUserBadgeTone,
  getUserInitials,
} from "../data/seed";
import type {
  ActiveRole,
  ArpContract,
  BankAccountPJ,
  ComplianceDoc,
  FinanceiroLancamento,
  FinancialRecord,
  InventoryItem,
  IssuedNfe,
  RbacUser,
  Tender,
} from "../types";
import { ExecutiveCharts, type ExecutiveDrillDownTarget } from "./ExecutiveCharts";
import { PendingFinancialDeletionsPanel } from "./PendingFinancialDeletionsPanel";
import { TenderStatusBadge } from "./StatusBadge";

type PeriodPreset = "ALL" | "7D" | "30D" | "90D" | "CUSTOM";

interface DashboardViewProps {
  activeRole: ActiveRole;
  tenders: Tender[];
  financialRecords: FinancialRecord[];
  financeiroLancamentos?: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
  inventory?: InventoryItem[];
  arpContracts?: ArpContract[];
  suppliersCount?: number;
  radarOpportunitiesCount?: number;
  bankAccounts?: BankAccountPJ[];
  monthlyBillingGoal: number;
  monthlyProfitGoal: number;
  onUpdateBillingGoal: (goal: number) => void;
  onUpdateProfitGoal: (goal: number) => void;
  pendingApprovalsCount: number;
  approvedForBiddingCount: number;
  complianceDocs: ComplianceDoc[];
  urgentFilter: boolean;
  onToggleUrgent: () => void;
  onOpenNewTenderModal: () => void;
  onOpenQuotation: (tenderId: string) => void;
  onGoToBiddingRoom: (tenderId: string) => void;
  onUpdateTenderResult?: (
    tenderId: string,
    resultado: string,
    valorFinalVencedor?: number
  ) => void;
  currentActorId?: string;
  currentActorName?: string;
  currentActorEmail?: string;
  teamUsers?: RbacUser[];
  onAssignResponsible?: (
    tenderId: string,
    user: { id: string; nome: string; cargo: string }
  ) => void;
  onAssumeTender?: (tenderId: string) => void;
  onApproveFinanceDeletion?: (entry: FinanceiroLancamento) => void;
  onRejectFinanceDeletion?: (entry: FinanceiroLancamento) => void;
  lastBackupAt?: string | null;
  onTriggerFullBackup?: () => void;
  onOpenDocuments?: () => void;
  onDrillDown?: (target: ExecutiveDrillDownTarget) => void;
}

function parseFlexibleDateMs(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const dt = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return Number.isNaN(dt.getTime()) ? null : dt.getTime();
  }
  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const dt = new Date(Number(brMatch[3]), Number(brMatch[2]) - 1, Number(brMatch[1]));
    return Number.isNaN(dt.getTime()) ? null : dt.getTime();
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
}

function addDaysIso(baseIso: string, days: number): string {
  const parts = (baseIso || "").slice(0, 10).split("-");
  if (parts.length !== 3) return baseIso;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function inferCategory(rec: FinancialRecord, tenders: Tender[]): string {
  if (rec.categoria) return rec.categoria;
  const linked = tenders.find((t) => t.id === rec.licitacaoId);
  if (linked?.categoria) return linked.categoria;
  const text = `${rec.itensCobertos} ${rec.numeroPregao}`.toLowerCase();
  if (
    text.includes("ssd") ||
    text.includes("teclado") ||
    text.includes("webcam") ||
    text.includes("inform") ||
    text.includes("eletr")
  ) {
    return "Eletrônicos / Informática";
  }
  if (
    text.includes("sanit") ||
    text.includes("deterg") ||
    text.includes("limpeza") ||
    text.includes("toalha") ||
    text.includes("sabonete")
  ) {
    return "Material de Limpeza";
  }
  if (
    text.includes("papel") ||
    text.includes("caneta") ||
    text.includes("grampeador") ||
    text.includes("escrit")
  ) {
    return "Material de Escritório";
  }
  return "Outros";
}

export function DashboardView({
  activeRole,
  tenders,
  financialRecords,
  financeiroLancamentos = [],
  issuedNfes,
  inventory = [],
  arpContracts = [],
  suppliersCount = 0,
  radarOpportunitiesCount = 0,
  bankAccounts = [],
  monthlyBillingGoal,
  monthlyProfitGoal,
  onUpdateBillingGoal,
  onUpdateProfitGoal,
  pendingApprovalsCount,
  approvedForBiddingCount,
  complianceDocs,
  urgentFilter,
  onToggleUrgent,
  onOpenNewTenderModal,
  onOpenQuotation,
  onGoToBiddingRoom,
  onUpdateTenderResult,
  currentActorId = "",
  currentActorName = "Administrador",
  currentActorEmail,
  teamUsers = [],
  onAssignResponsible,
  onAssumeTender,
  onApproveFinanceDeletion,
  onRejectFinanceDeletion,
  lastBackupAt,
  onTriggerFullBackup,
  onOpenDocuments,
  onDrillDown,
}: DashboardViewProps) {
  const [ownerFilter, setOwnerFilter] = useState<string>("TODAS");
  const [portalFilter, setPortalFilter] = useState<string>("TODOS");
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("ALL");
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date(Date.now() - 30 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );

  const canViewFinancial = activeRole !== "tecnico";

  const activeTeamMembers = useMemo(
    () => teamUsers.filter((u) => u.ativo !== false),
    [teamUsers]
  );

  const periodRange = useMemo(() => {
    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (periodPreset === "ALL") {
      return { active: false, startMs: -Infinity, endMs: Infinity, tenderEndMs: Infinity, label: "Todo o histórico" };
    }
    if (periodPreset === "CUSTOM") {
      const s = parseFlexibleDateMs(customStartDate) ?? -Infinity;
      const e = parseFlexibleDateMs(customEndDate) ?? Infinity;
      const minMs = Math.min(s, e);
      const maxMs = Math.max(s, e);
      return {
        active: true,
        startMs: minMs,
        endMs: maxMs,
        tenderEndMs: maxMs,
        label: `${customStartDate.split("-").reverse().join("/")} a ${customEndDate
          .split("-")
          .reverse()
          .join("/")}`,
      };
    }
    const days = periodPreset === "7D" ? 7 : periodPreset === "30D" ? 30 : 90;
    return {
      active: true,
      startMs: todayMs - days * 86400000,
      endMs: todayMs,
      tenderEndMs: todayMs + days * 86400000,
      label: `Últimos ${days} dias (inclui sessões próximas)`,
    };
  }, [periodPreset, customStartDate, customEndDate]);

  const periodTenders = useMemo(() => {
    if (!periodRange.active) return tenders;
    return tenders.filter((t) => {
      const ms = parseFlexibleDateMs(t.dataSessao);
      if (ms === null) return true;
      return ms >= periodRange.startMs && ms <= periodRange.tenderEndMs;
    });
  }, [tenders, periodRange]);

  const periodFinancialRecords = useMemo(() => {
    if (!periodRange.active) return financialRecords;
    return financialRecords.filter((r) => {
      const ms = parseFlexibleDateMs(r.dataEmissao || r.dataRegistro);
      if (ms === null) return true;
      return ms >= periodRange.startMs && ms <= periodRange.endMs;
    });
  }, [financialRecords, periodRange]);

  const periodLancamentos = useMemo(() => {
    if (!periodRange.active) return financeiroLancamentos;
    return financeiroLancamentos.filter((l) => {
      const ms = parseFlexibleDateMs(
        (l.status === "Liquidado" && l.dataLiquidacao ? l.dataLiquidacao : l.dataVencimento) || ""
      );
      if (ms === null) return true;
      return ms >= periodRange.startMs && ms <= periodRange.tenderEndMs;
    });
  }, [financeiroLancamentos, periodRange]);

  const periodNfes = useMemo(() => {
    const valid = issuedNfes.filter((n) => n.status !== "Cancelada");
    if (!periodRange.active) return valid;
    return valid.filter((n) => {
      const ms = parseFlexibleDateMs(n.dataEmissao);
      if (ms === null) return true;
      return ms >= periodRange.startMs && ms <= periodRange.endMs;
    });
  }, [issuedNfes, periodRange]);

  const normalizedCompliance = useMemo(
    () => ensureMandatoryComplianceDocs(complianceDocs),
    [complianceDocs]
  );

  const complianceAlertSummary = useMemo(() => {
    const mandatory = normalizedCompliance.filter((d) => d.obrigatorioFixo);
    let okCount = 0;
    const alerts: Array<{ id: string; nome: string; status: string; badgeText: string }> = [];
    for (const doc of mandatory) {
      const sem = getComplianceDocSemaphore(doc);
      if (sem.isOk) {
        okCount += 1;
      } else {
        alerts.push({
          id: doc.id,
          nome: doc.nome,
          status: sem.status,
          badgeText: sem.badgeText,
        });
      }
    }
    return {
      okCount,
      totalMandatory: mandatory.length || 6,
      alerts,
    };
  }, [normalizedCompliance]);

  const expiringDocsCount = complianceAlertSummary.alerts.length;

  const backupReminder = useMemo(() => {
    if (activeRole !== "admin" || !onTriggerFullBackup) return null;
    if (!lastBackupAt) {
      return {
        neverBackedUp: true,
        daysAgo: null as number | null,
        label: "Nenhum backup completo exportado ainda neste navegador.",
      };
    }
    const ts = new Date(lastBackupAt).getTime();
    if (!Number.isFinite(ts)) return null;
    const daysAgo = Math.floor((Date.now() - ts) / 86400000);
    if (daysAgo <= 7) return null;
    return {
      neverBackedUp: false,
      daysAgo,
      label: `Último backup há ${daysAgo} dias. Recomendado exportar um backup completo agora.`,
    };
  }, [activeRole, lastBackupAt, onTriggerFullBackup]);

  const myTendersCount = useMemo(
    () =>
      periodTenders.filter(
        (t) =>
          (currentActorId && t.responsavel_id === currentActorId) ||
          (currentActorName &&
            t.responsavel_nome?.toLowerCase() === currentActorName.toLowerCase())
      ).length,
    [periodTenders, currentActorId, currentActorName]
  );

  const unassignedCount = useMemo(
    () =>
      periodTenders.filter(
        (t) => !t.responsavel_id && !(t.responsavel_nome || "").trim()
      ).length,
    [periodTenders]
  );

  const visibleTenders = useMemo(() => {
    return periodTenders.filter((t) => {
      if (urgentFilter && !getDeadlineBadge(t.dataSessao)?.urgent) return false;
      if (portalFilter !== "TODOS" && (t.portal || "Outros Portais").trim() !== portalFilter) {
        return false;
      }
      if (ownerFilter === "MINHAS") {
        const matchId = Boolean(currentActorId && t.responsavel_id === currentActorId);
        const matchName = Boolean(
          currentActorName && t.responsavel_nome?.toLowerCase() === currentActorName.toLowerCase()
        );
        if (!matchId && !matchName) return false;
      } else if (ownerFilter === "SEM_RESPONSAVEL") {
        if (t.responsavel_id || (t.responsavel_nome || "").trim()) return false;
      } else if (ownerFilter !== "TODAS") {
        const member = activeTeamMembers.find((m) => m.id === ownerFilter);
        const matchId = t.responsavel_id === ownerFilter;
        const matchName =
          member &&
          (t.responsavel_nome || "").trim().toLowerCase() === member.nome.trim().toLowerCase();
        if (!matchId && !matchName) return false;
      }
      return true;
    });
  }, [
    periodTenders,
    urgentFilter,
    portalFilter,
    ownerFilter,
    currentActorId,
    currentActorName,
    activeTeamMembers,
  ]);

  const sessions72h = useMemo(() => {
    const nowMs = Date.now();
    const limitMs = nowMs + 72 * 3600000;
    return tenders.filter((t) => {
      const done =
        t.resultado === "Vencida" ||
        t.resultado === "Ganho / Homologado" ||
        t.resultado === "Homologada" ||
        t.resultado === "Perdida" ||
        t.resultado === "Perdido / Desclassificado" ||
        t.resultado === "Deserta / Cancelada";
      if (done) return false;
      const ms = parseFlexibleDateMs(t.dataSessao);
      if (ms === null) return false;
      return ms >= nowMs - 24 * 3600000 && ms <= limitMs;
    });
  }, [tenders]);

  const urgentEmpenhos = useMemo(() => {
    return tenders
      .map((t) => {
        const info = computeEmpenhoDeadlineInfo(
          t.empenho?.dataRecebimento,
          t.empenho?.prazoEntregaDias,
          t.empenho?.statusExecucao
        );
        return { tender: t, info };
      })
      .filter((item) => item.info.hasSchedule && item.info.isUrgent);
  }, [tenders]);

  const operationalKpis = useMemo(() => {
    const criticalStock = inventory.filter((item) => {
      const reserved = (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
      const disponivel = Math.max(0, (Number(item.quantidadeAtual) || 0) - reserved);
      return disponivel <= (Number(item.estoqueMinimo) || 0);
    });

    const today = new Date();
    const todayMidnight = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    ).getTime();

    const activeArps = arpContracts.filter(
      (c) => c.status === "Vigente" || c.status === "Renovada"
    );
    const expiringArps = activeArps.filter((c) => {
      const ms = parseFlexibleDateMs(c.dataVigenciaFim);
      if (ms === null) return false;
      const daysLeft = Math.round((ms - todayMidnight) / 86400000);
      return daysLeft <= 30;
    });

    return {
      criticalStockCount: criticalStock.length,
      criticalStockSample: criticalStock.slice(0, 3),
      activeArpsCount: activeArps.length,
      expiringArpsCount: expiringArps.length,
      expiringArpsSample: expiringArps.slice(0, 2),
      urgentEmpenhosCount: urgentEmpenhos.length,
    };
  }, [inventory, arpContracts, urgentEmpenhos.length]);

  const biMetrics = useMemo(() => {
    const wonTenders = periodTenders.filter(
      (t) =>
        t.resultado === "Vencida" ||
        t.resultado === "Ganho / Homologado" ||
        t.resultado === "Homologada"
    );
    const lostTenders = periodTenders.filter(
      (t) =>
        t.resultado === "Perdida" ||
        t.resultado === "Perdido / Desclassificado" ||
        t.resultado === "Deserta / Cancelada"
    );

    const tenderIdsInState = new Set(periodTenders.map((t) => t.id));
    const historicalWonRecords = periodFinancialRecords.filter(
      (r) => !r.licitacaoId || !tenderIdsInState.has(r.licitacaoId)
    );

    const totalWonCount = wonTenders.length + historicalWonRecords.length;
    const totalDisputedCount = totalWonCount + lostTenders.length;
    const conversionRate =
      totalDisputedCount > 0 ? Math.round((totalWonCount / totalDisputedCount) * 100) : 0;

    const wonTendersValue = wonTenders.reduce(
      (acc, t) => acc + (Number(t.valorFinalVencedor) || Number(t.valorEstimado) || 0),
      0
    );
    const histWonValue = historicalWonRecords.reduce(
      (acc, r) => acc + (Number(r.valorVenda) || 0),
      0
    );
    const totalWonVolume = wonTendersValue + histWonValue;
    const ticketMedio = totalWonCount > 0 ? totalWonVolume / totalWonCount : 0;

    const discountSamples = wonTenders.filter(
      (t) => Number(t.valorEstimado) > 0 && Number(t.valorFinalVencedor) > 0
    );
    const avgDiscount =
      discountSamples.length > 0
        ? discountSamples.reduce((acc, t) => {
            const pct = ((t.valorEstimado - t.valorFinalVencedor) / t.valorEstimado) * 100;
            return acc + Math.max(0, pct);
          }, 0) / discountSamples.length
        : 0;

    const finTotals = periodFinancialRecords.reduce(
      (acc, rec) => {
        const venda = Number(rec.valorVenda) || 0;
        const compra = Number(rec.valorCompra) || 0;
        const frete = Number(rec.freteTotal) || 0;
        const portal = Number(rec.custoParticipacao) || 0;
        const imposto = Number(rec.impostosValor) || 0;
        const lucro = venda - compra - frete - portal - imposto;

        acc.faturamentoBruto += venda;
        acc.custoProdutos += compra;
        acc.fretes += frete;
        acc.taxasPortais += portal;
        acc.impostos += imposto;
        acc.lucroLiquido += lucro;
        return acc;
      },
      {
        faturamentoBruto: 0,
        custoProdutos: 0,
        fretes: 0,
        taxasPortais: 0,
        impostos: 0,
        lucroLiquido: 0,
      }
    );

    const netMarginPct =
      finTotals.faturamentoBruto > 0
        ? (finTotals.lucroLiquido / finTotals.faturamentoBruto) * 100
        : 0;

    // Cash Balance & Open Payables/Receivables (exact same baseline as FinanceView)
    const todayIso = new Date().toISOString().slice(0, 10);
    const baseBankBalance = bankAccounts
      .filter((b) => b.ativo)
      .reduce((acc, b) => acc + (Number(b.saldoInicial) || 0), 0);

    const netReconciledLancamentos = financeiroLancamentos.reduce((acc, l) => {
      if (l.status === "Cancelado") return acc;
      if (l.conciliadoBancario || l.status === "Liquidado") {
        return acc + (l.tipo === "receber" ? Number(l.valor) || 0 : -(Number(l.valor) || 0));
      }
      return acc;
    }, 0);

    const paidNfReceivables = financialRecords.reduce(
      (acc, rec) => (rec.statusRecebimento === "Pago" ? acc + (Number(rec.valorVenda) || 0) : acc),
      0
    );

    const saldoAtualCaixa = baseBankBalance + netReconciledLancamentos + paidNfReceivables;

    let contasReceberAberto = 0;
    let contasPagarAberto = 0;
    let titulosVencidosValor = 0;
    let titulosVencidosCount = 0;

    for (const l of financeiroLancamentos) {
      if (l.status !== "Pendente") continue;
      const val = Number(l.valor) || 0;
      if (l.tipo === "receber") contasReceberAberto += val;
      else contasPagarAberto += val;
      if ((l.dataVencimento || todayIso).slice(0, 10) < todayIso) {
        titulosVencidosValor += val;
        titulosVencidosCount += 1;
      }
    }

    const lancRefs = new Set(
      financeiroLancamentos
        .filter((l) => l.status !== "Cancelado" && l.documentoRef)
        .map((l) => `${l.documentoRef.toLowerCase()}::${l.licitacaoId || ""}`)
    );

    for (const rec of financialRecords) {
      if (rec.statusRecebimento === "Pago" || Number(rec.valorVenda) <= 0) continue;
      const refKey = `${(rec.numeroNfVenda || rec.numeroEmpenho || "").toLowerCase()}::${
        rec.licitacaoId || ""
      }`;
      if (rec.numeroNfVenda && lancRefs.has(refKey)) continue;
      const val = Number(rec.valorVenda) || 0;
      contasReceberAberto += val;
      const atesto = (rec.dataEntregaAtesto || rec.dataRegistro || todayIso).slice(0, 10);
      const due = addDaysIso(atesto, Number(rec.prazoPagamentoDias ?? 30));
      if (due < todayIso) {
        titulosVencidosValor += val;
        titulosVencidosCount += 1;
      }
    }

    // Top 5 Client Public Bodies
    const orgaoMap = new Map<
      string,
      { orgao: string; faturamento: number; lucro: number; processos: number }
    >();
    for (const rec of periodFinancialRecords) {
      const key = rec.orgao.trim() || "Órgão Público";
      const cur = orgaoMap.get(key) || { orgao: key, faturamento: 0, lucro: 0, processos: 0 };
      const venda = Number(rec.valorVenda) || 0;
      const lucro =
        venda -
        (Number(rec.valorCompra) || 0) -
        (Number(rec.freteTotal) || 0) -
        (Number(rec.custoParticipacao) || 0) -
        (Number(rec.impostosValor) || 0);
      cur.faturamento += venda;
      cur.lucro += lucro;
      cur.processos += 1;
      orgaoMap.set(key, cur);
    }
    const topOrgaos = Array.from(orgaoMap.values())
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 5);
    const maxOrgaoFat = topOrgaos[0]?.faturamento || 1;

    // Most Profitable Categories
    const catMap = new Map<
      string,
      { categoria: string; faturamento: number; lucro: number; registros: number }
    >();
    for (const rec of periodFinancialRecords) {
      const cat = inferCategory(rec, tenders);
      const cur = catMap.get(cat) || { categoria: cat, faturamento: 0, lucro: 0, registros: 0 };
      const venda = Number(rec.valorVenda) || 0;
      const lucro =
        venda -
        (Number(rec.valorCompra) || 0) -
        (Number(rec.freteTotal) || 0) -
        (Number(rec.custoParticipacao) || 0) -
        (Number(rec.impostosValor) || 0);
      cur.faturamento += venda;
      cur.lucro += lucro;
      cur.registros += 1;
      catMap.set(cat, cur);
    }
    const topCategorias = Array.from(catMap.values()).sort((a, b) => b.lucro - a.lucro);
    const maxCatLucro = Math.max(1, ...topCategorias.map((c) => Math.max(0, c.lucro)));

    return {
      totalWonCount,
      totalDisputedCount,
      conversionRate,
      ticketMedio,
      avgDiscount,
      finTotals,
      netMarginPct,
      saldoAtualCaixa,
      contasReceberAberto,
      contasPagarAberto,
      titulosVencidosValor,
      titulosVencidosCount,
      topOrgaos,
      maxOrgaoFat,
      topCategorias,
      maxCatLucro,
    };
  }, [
    periodTenders,
    periodFinancialRecords,
    tenders,
    bankAccounts,
    financeiroLancamentos,
    financialRecords,
  ]);

  const billingGoalPct =
    monthlyBillingGoal > 0
      ? Math.min(100, Math.round((biMetrics.finTotals.faturamentoBruto / monthlyBillingGoal) * 100))
      : 0;
  const profitGoalPct =
    monthlyProfitGoal > 0
      ? Math.min(100, Math.round((Math.max(0, biMetrics.finTotals.lucroLiquido) / monthlyProfitGoal) * 100))
      : 0;

  const smartAlerts = useMemo(() => {
    const list: Array<{
      id: string;
      severity: "critical" | "warning" | "info";
      title: string;
      detail: string;
      actionLabel: string;
      onAction: () => void;
    }> = [];

    if (complianceAlertSummary.alerts.length > 0) {
      list.push({
        id: "alert-certidoes",
        severity: "critical",
        title: `Cofre de Habilitação: ${complianceAlertSummary.alerts.length} pendência(s)`,
        detail: complianceAlertSummary.alerts
          .slice(0, 3)
          .map((a) => `${a.nome} (${a.badgeText})`)
          .join(" · "),
        actionLabel: "Regularizar Certidões",
        onAction: () =>
          onDrillDown
            ? onDrillDown({ tab: "documentos", docsCategory: "Certidões Negativas" })
            : onOpenDocuments?.(),
      });
    }

    if (urgentEmpenhos.length > 0) {
      list.push({
        id: "alert-empenhos",
        severity: "critical",
        title: `${urgentEmpenhos.length} empenho(s) com entrega <= 5 dias ou vencida`,
        detail: urgentEmpenhos
          .slice(0, 2)
          .map(
            ({ tender, info }) =>
              `${tender.numeroPregao} (${
                info.isOverdue
                  ? `vencido há ${Math.abs(info.daysRemaining || 0)}d`
                  : `${info.daysRemaining}d`
              })`
          )
          .join(" · "),
        actionLabel: "Abrir Entrega",
        onAction: () => {
          const first = urgentEmpenhos[0]?.tender.id;
          if (onDrillDown && first) {
            onDrillDown({ tab: "analisador", tenderId: first, subTab: "empenho" });
          } else if (first) {
            onOpenQuotation(first);
          }
        },
      });
    }

    if (canViewFinancial && biMetrics.titulosVencidosCount > 0) {
      list.push({
        id: "alert-financeiro-vencido",
        severity: "critical",
        title: `${biMetrics.titulosVencidosCount} título(s) financeiro(s) vencido(s)`,
        detail: `Total em atraso de ${formatCurrency(
          biMetrics.titulosVencidosValor
        )} entre contas a pagar e receber.`,
        actionLabel: "Abrir Fluxo de Caixa",
        onAction: () =>
          onDrillDown?.({
            tab: "painel-financeiro",
            financeSubTab: "fluxo-caixa",
            payableFilter: "Atrasado",
            receivableFilter: "Em Atraso",
          }),
      });
    }

    if (sessions72h.length > 0) {
      list.push({
        id: "alert-sessoes-72h",
        severity: "warning",
        title: `${sessions72h.length} sessão(ões) nas próximas 72h`,
        detail: sessions72h
          .slice(0, 2)
          .map((t) => `${t.numeroPregao} (${formatDate(t.dataSessao)})`)
          .join(" · "),
        actionLabel: "Ir para Disputa",
        onAction: () => onGoToBiddingRoom(sessions72h[0].id),
      });
    }

    if (pendingApprovalsCount > 0) {
      list.push({
        id: "alert-aprovacoes",
        severity: "warning",
        title: `${pendingApprovalsCount} cotação(ões) aguardando aprovação financeira`,
        detail: "Processos aguardando validação de preço mínimo e margem antes da sala de lances.",
        actionLabel: canViewFinancial ? "Revisar no Financeiro" : "Abrir Cotação",
        onAction: () => {
          const firstPend = tenders.find((t) => t.status === "Aguardando Aprovação Financeira");
          if (canViewFinancial && onDrillDown) {
            onDrillDown({ tab: "painel-financeiro", financeSubTab: "fluxo-caixa" });
          } else if (firstPend) {
            onOpenQuotation(firstPend.id);
          }
        },
      });
    }

    if (operationalKpis.criticalStockCount > 0) {
      list.push({
        id: "alert-estoque-critico",
        severity: "warning",
        title: `${operationalKpis.criticalStockCount} item(ns) no estoque abaixo do mínimo`,
        detail: operationalKpis.criticalStockSample.map((i) => i.nome).join(" · "),
        actionLabel: "Ver Estoque Crítico",
        onAction: () => onDrillDown?.({ tab: "estoque", inventoryLowStockOnly: true }),
      });
    }

    if (operationalKpis.expiringArpsCount > 0) {
      list.push({
        id: "alert-atas",
        severity: "info",
        title: `${operationalKpis.expiringArpsCount} Ata(s) ARP vencendo em até 30 dias`,
        detail: operationalKpis.expiringArpsSample
          .map((a) => `${a.numeroAta} (${a.orgao})`)
          .join(" · "),
        actionLabel: "Gerenciar Atas",
        onAction: () => onDrillDown?.({ tab: "atas", atasSubView: "arp" }),
      });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const overdueTasks = tenders.flatMap((t) =>
      (t.tasks || [])
        .filter((task) => task.status !== "feito" && Boolean(task.prazo) && task.prazo < todayIso)
        .map((task) => ({ tender: t, task }))
    );
    if (overdueTasks.length > 0) {
      list.push({
        id: "alert-tarefas-atrasadas",
        severity: "critical",
        title: `${overdueTasks.length} tarefa(s) de checklist vencida(s)`,
        detail: overdueTasks
          .slice(0, 2)
          .map(({ tender, task }) => `${tender.numeroPregao}: ${task.titulo} (${task.prazo})`)
          .join(" · "),
        actionLabel: "Ver Equipe & Arquivos",
        onAction: () => {
          const firstTenderId = overdueTasks[0]?.tender.id;
          if (onDrillDown && firstTenderId) {
            onDrillDown({
              tab: "analisador",
              tenderId: firstTenderId,
              subTab: "equipe-arquivos",
            });
          } else if (firstTenderId) {
            onOpenQuotation(firstTenderId);
          }
        },
      });
    }

    return list;
  }, [
    complianceAlertSummary.alerts,
    urgentEmpenhos,
    canViewFinancial,
    biMetrics.titulosVencidosCount,
    biMetrics.titulosVencidosValor,
    sessions72h,
    pendingApprovalsCount,
    operationalKpis,
    tenders,
    onDrillDown,
    onOpenDocuments,
    onOpenQuotation,
    onGoToBiddingRoom,
  ]);

  const navigateDrillDown = (target: ExecutiveDrillDownTarget) => {
    if (onDrillDown) {
      onDrillDown(target);
      return;
    }
    if (target.tenderId && target.tab === "sala-lances") {
      onGoToBiddingRoom(target.tenderId);
    } else if (target.tenderId) {
      onOpenQuotation(target.tenderId);
    } else if (target.tab === "documentos") {
      onOpenDocuments?.();
    }
  };

  return (
    <div className="space-y-6">
      {/* CABEÇALHO & AÇÕES RÁPIDAS */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-[#0062D6]">Visão Executiva & BI</span>
            <span aria-hidden="true">·</span>
            <span>{periodRange.label}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Dashboard Executivo de Licitações
          </h1>
          <p className="text-sm text-slate-600">
            {canViewFinancial
              ? "KPIs reais de conversão, caixa, faturamento, lucro líquido e alertas operacionais com drill-down direto."
              : "Painel operacional de processos, prazos de sessão, entregas de empenho, certidões e estoque."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              setOwnerFilter((prev) => (prev === "MINHAS" ? "TODAS" : "MINHAS"))
            }
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              ownerFilter === "MINHAS"
                ? "bg-[#041128] text-white border-[#041128]"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <UserCheck className="w-4 h-4 text-[#00D4AA]" />
            Minhas Licitações ({myTendersCount})
          </button>
          <button
            type="button"
            onClick={onToggleUrgent}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              urgentFilter
                ? "bg-rose-600 text-white border-rose-600"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <Clock className="w-4 h-4" />
            {urgentFilter ? "Mostrando Urgentes (<48h)" : "Filtrar Urgentes (<48h)"}
          </button>
          <button
            type="button"
            onClick={onOpenNewTenderModal}
            className="px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-2 shadow-xs whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            <Plus className="w-4 h-4" /> Analisar Novo Edital
          </button>
        </div>
      </div>

      {/* BARRA DE FILTROS POR PERÍODO E PORTAL */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 mr-1">
            <Calendar className="w-3.5 h-3.5 text-[#0062D6]" />
            Período:
          </span>
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: "ALL", label: "Todos" },
                { id: "7D", label: "7 dias" },
                { id: "30D", label: "30 dias" },
                { id: "90D", label: "90 dias" },
                { id: "CUSTOM", label: "Personalizado" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodPreset(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  periodPreset === opt.id
                    ? "bg-white text-[#041128] shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {periodPreset === "CUSTOM" && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                aria-label="Data inicial do filtro"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium tabular-nums"
              />
              <span className="text-slate-400">até</span>
              <input
                type="date"
                aria-label="Data final do filtro"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium tabular-nums"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {portalFilter !== "TODOS" && (
            <button
              type="button"
              onClick={() => setPortalFilter("TODOS")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-[#0062D6] font-bold hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Filter className="w-3 h-3" />
              Portal: {portalFilter} ✕
            </button>
          )}
          <span className="text-slate-500 tabular-nums">
            {periodTenders.length} licitação(ões) no recorte
          </span>
        </div>
      </div>

      {/* LEMBRETE DE BACKUP SEMANAL (APENAS ADMIN) */}
      {backupReminder && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 text-amber-950 text-xs sm:text-sm min-w-0">
            <DatabaseBackup className="w-5 h-5 text-amber-700 shrink-0" />
            <div className="min-w-0">
              <strong className="block">Lembrete de Segurança (Admin): Backup Completo NEXLIC</strong>
              <span className="text-xs text-amber-800">{backupReminder.label}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onTriggerFullBackup}
            className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Exportar tudo (JSON + CSVs)
          </button>
        </div>
      )}

      {/* SOLICITAÇÕES DE EXCLUSÃO FINANCEIRA PENDENTES (APENAS ADMIN) */}
      {activeRole === "admin" && (
        <PendingFinancialDeletionsPanel
          entries={financeiroLancamentos}
          activeRole={activeRole}
          currentActorId={currentActorId}
          currentActorName={currentActorName}
          currentActorEmail={currentActorEmail}
          onApproveDeletion={onApproveFinanceDeletion}
          onRejectDeletion={onRejectFinanceDeletion}
        />
      )}

      {/* PAINEL DE ALERTAS INTELIGENTES */}
      {smartAlerts.length > 0 && (
        <section
          aria-label="Painel de Alertas Inteligentes"
          className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              Alertas Inteligentes & Ações Prioritárias ({smartAlerts.length})
            </h2>
            <span className="text-xs text-slate-500">
              Monitoramento automático de certidões, sessões, logística, estoque e vencimentos
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {smartAlerts.map((al) => {
              const tone =
                al.severity === "critical"
                  ? "bg-rose-50/80 border-rose-200 text-rose-950"
                  : al.severity === "warning"
                    ? "bg-amber-50/80 border-amber-200 text-amber-950"
                    : "bg-blue-50/70 border-blue-200 text-slate-900";
              const btnTone =
                al.severity === "critical"
                  ? "bg-rose-600 hover:bg-rose-700 text-white"
                  : al.severity === "warning"
                    ? "bg-amber-600 hover:bg-amber-700 text-white"
                    : "bg-[#0077FF] hover:bg-[#0062D6] text-white";
              return (
                <div
                  key={al.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${tone}`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-start gap-2">
                      {al.severity === "critical" ? (
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : al.severity === "warning" ? (
                        <FileWarning className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-[#0062D6] shrink-0 mt-0.5" />
                      )}
                      <p className="text-xs font-bold leading-snug">{al.title}</p>
                    </div>
                    <p className="text-[11px] opacity-85 line-clamp-2 pl-6">{al.detail}</p>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={al.onAction}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${btnTone}`}
                    >
                      {al.actionLabel}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* BLOCO 1: 10 INDICADORES PRINCIPAIS (DRILL-DOWN INTERATIVO) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#041128]">
            Indicadores Principais (10)
          </h2>
          <span className="text-xs text-slate-500">
            Clique em qualquer indicador para abrir o módulo correspondente
          </span>
        </div>

        {canViewFinancial ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 tabular-nums">
            <button
              type="button"
              onClick={() => setOwnerFilter("TODAS")}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Licitações Ativas</span>
                <Gavel className="w-4 h-4 text-[#0077FF]" />
              </div>
              <p className="text-2xl font-extrabold text-[#041128] mt-1">{periodTenders.length}</p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Processos no período</span>
            </button>

            <button
              type="button"
              onClick={onToggleUrgent}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Sessões em &lt;= 72h</span>
                <Clock className="w-4 h-4 text-rose-600" />
              </div>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">{sessions72h.length}</p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {urgentFilter ? "Filtro urgente ativo" : "Clique p/ filtrar urgentes"}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "fluxo-caixa" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Aguard. Financeiro</span>
                <ArrowUpRight className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-extrabold text-amber-600 mt-1">
                {pendingApprovalsCount}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Cotações pendentes</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({
                  tab: "sala-lances",
                  tenderId: tenders.find((t) => t.status === "Aprovado para Disputa")?.id,
                })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Liberadas p/ Disputa</span>
                <Award className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-extrabold text-emerald-600 mt-1">
                {approvedForBiddingCount}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Prontas p/ lances</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "dre-taxas" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Taxa de Conversão</span>
                <Target className="w-4 h-4 text-[#0077FF]" />
              </div>
              <p className="text-2xl font-extrabold text-[#041128] mt-1">
                {biMetrics.conversionRate}%
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {biMetrics.totalWonCount}/{biMetrics.totalDisputedCount} disputa(s)
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "faturamento-nfe" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Faturamento Bruto</span>
                <Receipt className="w-4 h-4 text-[#0077FF]" />
              </div>
              <p className="text-xl font-extrabold text-[#041128] mt-1">
                {formatCurrency(biMetrics.finTotals.faturamentoBruto)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                Meta mensal: {billingGoalPct}%
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "dre-taxas" })
              }
              className="text-left bg-[#041128] text-white p-4 rounded-xl border border-[#122B59] hover:border-[#00D4AA] transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Lucro Líquido Real</span>
                <BarChart3 className="w-4 h-4 text-[#00D4AA]" />
              </div>
              <p className="text-xl font-extrabold text-[#00D4AA] mt-1">
                {formatCurrency(biMetrics.finTotals.lucroLiquido)}
              </p>
              <span className="text-[11px] text-slate-300 block mt-0.5">
                Meta lucro: {profitGoalPct}%
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "dre-taxas" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Margem Líquida Média</span>
                <Percent className="w-4 h-4 text-emerald-600" />
              </div>
              <p
                className={`text-2xl font-extrabold mt-1 ${
                  biMetrics.netMarginPct >= 0 ? "text-emerald-700" : "text-rose-600"
                }`}
              >
                {biMetrics.netMarginPct.toFixed(1)}%
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                Desconto médio: {biMetrics.avgDiscount.toFixed(1)}%
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "dre-taxas" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-indigo-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Ticket Médio Vitórias</span>
                <TrendingUp className="w-4 h-4 text-indigo-600" />
              </div>
              <p className="text-xl font-extrabold text-indigo-700 mt-1">
                {formatCurrency(biMetrics.ticketMedio)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                Média por adjudicação
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({
                  tab: "painel-financeiro",
                  financeSubTab: "banco-conciliacao",
                })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Saldo Atual em Caixa</span>
                <Wallet className="w-4 h-4 text-[#0077FF]" />
              </div>
              <p
                className={`text-xl font-extrabold mt-1 ${
                  biMetrics.saldoAtualCaixa >= 0 ? "text-[#041128]" : "text-rose-600"
                }`}
              >
                {formatCurrency(biMetrics.saldoAtualCaixa)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                Bancos + conciliados
              </span>
            </button>
          </div>
        ) : (
          /* VISÃO TÉCNICO: 10 KPIs ESTRITAMENTE OPERACIONAIS (SEM DADOS FINANCEIROS) */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 tabular-nums">
            <button
              type="button"
              onClick={() => setOwnerFilter("TODAS")}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Processos Ativos</span>
              <p className="text-2xl font-extrabold text-[#041128] mt-1">{periodTenders.length}</p>
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter("MINHAS")}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Minhas Licitações</span>
              <p className="text-2xl font-extrabold text-[#0062D6] mt-1">{myTendersCount}</p>
            </button>
            <button
              type="button"
              onClick={onToggleUrgent}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Sessões &lt;= 72h</span>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">{sessions72h.length}</p>
            </button>
            <button
              type="button"
              onClick={() => {
                const pend = tenders.find((t) => t.status === "Aguardando Aprovação Financeira");
                if (pend) onOpenQuotation(pend.id);
              }}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-400 transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Aguard. Financeiro</span>
              <p className="text-2xl font-extrabold text-amber-600 mt-1">
                {pendingApprovalsCount}
              </p>
            </button>
            <button
              type="button"
              onClick={() =>
                navigateDrillDown({
                  tab: "sala-lances",
                  tenderId: tenders.find((t) => t.status === "Aprovado para Disputa")?.id,
                })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-400 transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Liberadas Disputa</span>
              <p className="text-2xl font-extrabold text-emerald-600 mt-1">
                {approvedForBiddingCount}
              </p>
            </button>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-xs font-semibold text-slate-500">Vitórias (Qtd)</span>
              <p className="text-2xl font-extrabold text-[#041128] mt-1">
                {biMetrics.totalWonCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "documentos", docsCategory: "Certidões Negativas" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Certidões Pendentes</span>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">{expiringDocsCount}</p>
            </button>
            <button
              type="button"
              onClick={() => navigateDrillDown({ tab: "estoque", inventoryLowStockOnly: true })}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-400 transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Estoque Crítico</span>
              <p className="text-2xl font-extrabold text-amber-600 mt-1">
                {operationalKpis.criticalStockCount}
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                const first = urgentEmpenhos[0]?.tender.id;
                if (first) {
                  navigateDrillDown({ tab: "analisador", tenderId: first, subTab: "empenho" });
                }
              }}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Empenhos &lt;= 5d</span>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">
                {operationalKpis.urgentEmpenhosCount}
              </p>
            </button>
            <button
              type="button"
              onClick={() => navigateDrillDown({ tab: "atas", atasSubView: "arp" })}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <span className="text-xs font-semibold text-slate-500">Atas Vencendo &lt;= 30d</span>
              <p className="text-2xl font-extrabold text-[#041128] mt-1">
                {operationalKpis.expiringArpsCount}
              </p>
            </button>
          </div>
        )}
      </section>

      {/* BLOCO 2: 6 KPIs FINANCEIROS (SOMENTE ADMIN E FINANCEIRO) */}
      {canViewFinancial && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#0062D6]" />
              Indicadores Financeiros (6)
            </h2>
            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "fluxo-caixa" })
              }
              className="text-xs font-semibold text-[#0062D6] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Abrir Painel Financeiro ↗
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5 tabular-nums">
            <button
              type="button"
              onClick={() =>
                navigateDrillDown({
                  tab: "painel-financeiro",
                  financeSubTab: "fluxo-caixa",
                  lancamentoFilter: "RECEBER",
                })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>A Receber Aberto</span>
                <ArrowUpCircle className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-lg font-extrabold text-emerald-700 mt-1">
                {formatCurrency(biMetrics.contasReceberAberto)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Órgãos e títulos</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({
                  tab: "painel-financeiro",
                  financeSubTab: "fluxo-caixa",
                  lancamentoFilter: "PAGAR",
                })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>A Pagar Aberto</span>
                <ArrowDownCircle className="w-4 h-4 text-rose-600" />
              </div>
              <p className="text-lg font-extrabold text-rose-700 mt-1">
                {formatCurrency(biMetrics.contasPagarAberto)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Fornecedores e custos</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({
                  tab: "painel-financeiro",
                  financeSubTab: "fluxo-caixa",
                  payableFilter: "Atrasado",
                  receivableFilter: "Em Atraso",
                })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Títulos Vencidos</span>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <p className="text-lg font-extrabold text-rose-600 mt-1">
                {formatCurrency(biMetrics.titulosVencidosValor)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {biMetrics.titulosVencidosCount} título(s) em atraso
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "dre-taxas" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Produtos + Fretes</span>
                <Truck className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-lg font-extrabold text-[#041128] mt-1">
                {formatCurrency(
                  biMetrics.finTotals.custoProdutos + biMetrics.finTotals.fretes
                )}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Custo direto período</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateDrillDown({ tab: "painel-financeiro", financeSubTab: "dre-taxas" })
              }
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-indigo-400 transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Impostos + Portais</span>
                <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
              </div>
              <p className="text-lg font-extrabold text-[#041128] mt-1">
                {formatCurrency(
                  biMetrics.finTotals.impostos + biMetrics.finTotals.taxasPortais
                )}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">Carga tributária/portal</span>
            </button>

            <button
              type="button"
              onClick={() => navigateDrillDown({ tab: "faturamento-nfe" })}
              className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>NF-es Emitidas</span>
                <Receipt className="w-4 h-4 text-[#0077FF]" />
              </div>
              <p className="text-lg font-extrabold text-[#041128] mt-1">{periodNfes.length}</p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {formatCurrency(
                  periodNfes.reduce((acc, n) => acc + (Number(n.valorTotal) || 0), 0)
                )}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* BLOCO 3: 6 KPIs OPERACIONAIS (TODOS OS PERFIS) */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-[#041128] flex items-center gap-2">
          <Package className="w-4 h-4 text-[#0062D6]" />
          Indicadores Operacionais (6)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5 tabular-nums">
          <button
            type="button"
            onClick={() => navigateDrillDown({ tab: "estoque", inventoryLowStockOnly: true })}
            className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-400 transition shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Estoque Crítico</span>
              <Package className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-lg font-extrabold text-amber-700 mt-1">
              {operationalKpis.criticalStockCount} item(ns)
            </p>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {inventory.length} SKU(s) no catálogo
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              navigateDrillDown({ tab: "documentos", docsCategory: "Certidões Negativas" })
            }
            className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Cofre Certidões</span>
              <FileWarning className="w-4 h-4 text-rose-600" />
            </div>
            <p
              className={`text-lg font-extrabold mt-1 ${
                expiringDocsCount > 0 ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {complianceAlertSummary.okCount}/{complianceAlertSummary.totalMandatory} em dia
            </p>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {expiringDocsCount} pendência(s)
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const first = urgentEmpenhos[0]?.tender.id || tenders[0]?.id;
              if (first) {
                navigateDrillDown({ tab: "analisador", tenderId: first, subTab: "empenho" });
              }
            }}
            className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-400 transition shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Empenhos &lt;= 5d</span>
              <Truck className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-lg font-extrabold text-rose-600 mt-1">
              {operationalKpis.urgentEmpenhosCount}
            </p>
            <span className="text-[11px] text-slate-500 block mt-0.5">Prazo crítico entrega</span>
          </button>

          <button
            type="button"
            onClick={() => navigateDrillDown({ tab: "atas", atasSubView: "arp" })}
            className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Atas (ARP) Vigentes</span>
              <FileCheck2 className="w-4 h-4 text-[#0077FF]" />
            </div>
            <p className="text-lg font-extrabold text-[#041128] mt-1">
              {operationalKpis.activeArpsCount}
            </p>
            <span className="text-[11px] text-slate-500 block mt-0.5">
              {operationalKpis.expiringArpsCount} vencendo em 30d
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigateDrillDown({ tab: "radar" })}
            className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-[#0077FF] transition shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Radar PNCP</span>
              <Radar className="w-4 h-4 text-[#0077FF]" />
            </div>
            <p className="text-lg font-extrabold text-[#041128] mt-1">
              {radarOpportunitiesCount}
            </p>
            <span className="text-[11px] text-slate-500 block mt-0.5">Editais monitorados</span>
          </button>

          <button
            type="button"
            onClick={() => navigateDrillDown({ tab: "fornecedores" })}
            className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-400 transition shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Fornecedores</span>
              <Users className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-lg font-extrabold text-[#041128] mt-1">{suppliersCount}</p>
            <span className="text-[11px] text-slate-500 block mt-0.5">Base cadastrada</span>
          </button>
        </div>
      </section>

      {/* PAINEL EXECUTIVO DE METAS, COMPOSIÇÃO, RANKINGS & 5 GRÁFICOS SVG */}
      {canViewFinancial && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* METAS MENSAIS DE FATURAMENTO & LUCRO */}
            <div className="lg:col-span-6 bg-white p-5 sm:p-6 rounded-xl border border-slate-200 shadow-xs space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                    <Target className="w-4 h-4 text-[#0077FF]" />
                    Metas Mensais Configuráveis
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ajuste os alvos de faturamento e lucro líquido real com progresso no período.
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {periodNfes.length} NF-e(s) emitida(s)
                </span>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-800">Meta Mensal de Faturamento</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500 font-semibold">Alvo (R$):</span>
                      <input
                        type="number"
                        min="0"
                        step="500"
                        value={monthlyBillingGoal}
                        onChange={(e) => onUpdateBillingGoal(Number(e.target.value) || 0)}
                        className="w-28 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-right tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="text-slate-600">
                      Realizado:{" "}
                      <strong className="text-slate-900">
                        {formatCurrency(biMetrics.finTotals.faturamentoBruto)}
                      </strong>
                    </span>
                    <span className="font-extrabold text-[#0062D6]">{billingGoalPct}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0077FF] transition-all"
                      style={{ width: `${billingGoalPct}%` }}
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-emerald-950">Meta Mensal de Lucro Líquido</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-emerald-800 font-semibold">Alvo (R$):</span>
                      <input
                        type="number"
                        min="0"
                        step="500"
                        value={monthlyProfitGoal}
                        onChange={(e) => onUpdateProfitGoal(Number(e.target.value) || 0)}
                        className="w-28 px-2.5 py-1 rounded-lg border border-emerald-300 bg-white font-bold text-right tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="text-emerald-900">
                      Lucro Real:{" "}
                      <strong>{formatCurrency(biMetrics.finTotals.lucroLiquido)}</strong>
                    </span>
                    <span className="font-extrabold text-emerald-700">{profitGoalPct}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-emerald-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all"
                      style={{ width: `${profitGoalPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* COMPOSIÇÃO: FATURAMENTO BRUTO VS CUSTOS VS LUCRO LÍQUIDO REAL */}
            <div className="lg:col-span-6 bg-white p-5 sm:p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-600" />
                  Composição: Faturamento Bruto vs. Lucro Líquido Real
                </h2>
                <p className="text-xs text-slate-500">
                  Abate automaticamente custo de aquisição, fretes, impostos e taxas dos portais.
                </p>
              </div>

              <div className="space-y-3 pt-1 text-xs tabular-nums">
                {[
                  {
                    label: "Faturamento Bruto (NFs)",
                    value: biMetrics.finTotals.faturamentoBruto,
                    color: "bg-[#041128]",
                    pct: 100,
                  },
                  {
                    label: "Custo Produtos + Fretes",
                    value: biMetrics.finTotals.custoProdutos + biMetrics.finTotals.fretes,
                    color: "bg-amber-500",
                    pct:
                      biMetrics.finTotals.faturamentoBruto > 0
                        ? Math.min(
                            100,
                            Math.round(
                              ((biMetrics.finTotals.custoProdutos + biMetrics.finTotals.fretes) /
                                biMetrics.finTotals.faturamentoBruto) *
                                100
                            )
                          )
                        : 0,
                  },
                  {
                    label: "Impostos + Taxas de Portais",
                    value: biMetrics.finTotals.impostos + biMetrics.finTotals.taxasPortais,
                    color: "bg-rose-500",
                    pct:
                      biMetrics.finTotals.faturamentoBruto > 0
                        ? Math.min(
                            100,
                            Math.round(
                              ((biMetrics.finTotals.impostos + biMetrics.finTotals.taxasPortais) /
                                biMetrics.finTotals.faturamentoBruto) *
                                100
                            )
                          )
                        : 0,
                  },
                  {
                    label: "Lucro Líquido Real",
                    value: biMetrics.finTotals.lucroLiquido,
                    color: "bg-emerald-600",
                    pct:
                      biMetrics.finTotals.faturamentoBruto > 0
                        ? Math.max(
                            0,
                            Math.min(
                              100,
                              Math.round(
                                (biMetrics.finTotals.lucroLiquido /
                                  biMetrics.finTotals.faturamentoBruto) *
                                  100
                              )
                            )
                          )
                        : 0,
                  },
                ].map((bar) => (
                  <div key={bar.label} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-700">{bar.label}</span>
                      <span className="font-bold text-slate-900">
                        {formatCurrency(bar.value)}{" "}
                        <span className="text-slate-400 font-semibold">({bar.pct}%)</span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${bar.color} transition-all`}
                        style={{ width: `${bar.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RANKINGS: TOP 5 ÓRGÃOS CLIENTES & CATEGORIAS MAIS LUCRATIVAS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#0077FF]" />
                  Top 5 Órgãos Clientes (Por Faturamento)
                </h2>
                <span className="text-[11px] text-slate-500 font-semibold">Ranking Geral</span>
              </div>

              {biMetrics.topOrgaos.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Lance notas de venda ou empenhos para montar o ranking de órgãos.
                </p>
              ) : (
                <div className="space-y-3 text-xs tabular-nums">
                  {biMetrics.topOrgaos.map((org, idx) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((org.faturamento / biMetrics.maxOrgaoFat) * 100)
                    );
                    return (
                      <div key={org.orgao} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 truncate">
                            {idx + 1}. {org.orgao}
                          </span>
                          <span className="shrink-0 font-extrabold text-[#041128]">
                            {formatCurrency(org.faturamento)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#0077FF]"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-emerald-700 font-bold shrink-0">
                            Lucro {formatCurrency(org.lucro)} ({org.processos})
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-600" />
                  Categorias Mais Lucrativas
                </h2>
                <span className="text-[11px] text-slate-500 font-semibold">
                  Lucro Líquido & Margem
                </span>
              </div>

              {biMetrics.topCategorias.length === 0 ? (
                <p className="text-xs text-slate-500">Sem operações registradas por categoria.</p>
              ) : (
                <div className="space-y-3 text-xs tabular-nums">
                  {biMetrics.topCategorias.map((cat) => {
                    const margin =
                      cat.faturamento > 0 ? (cat.lucro / cat.faturamento) * 100 : 0;
                    const widthPct = Math.max(
                      8,
                      Math.round((Math.max(0, cat.lucro) / biMetrics.maxCatLucro) * 100)
                    );
                    return (
                      <div key={cat.categoria} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">{cat.categoria}</span>
                          <span className="font-extrabold text-emerald-700">
                            +{formatCurrency(cat.lucro)} ({margin.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#00D4AA]"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            Fat: {formatCurrency(cat.faturamento)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5 GRÁFICOS SVG INTERATIVOS (RESPEITANDO RBAC: 5 P/ ADMIN E FINANCEIRO; PIPELINE P/ TÉCNICO) */}
      <ExecutiveCharts
        compact
        lancamentos={periodLancamentos}
        financialRecords={periodFinancialRecords}
        tenders={periodTenders}
        saldoAtualCaixa={biMetrics.saldoAtualCaixa}
        activeRole={activeRole}
        onDrillDown={navigateDrillDown}
        onSelectPortal={(portalName) =>
          setPortalFilter((prev) => (prev === portalName ? "TODOS" : portalName))
        }
      />

      {/* LISTA DE PROCESSOS EM ANDAMENTO */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            Processos e Editais em Acompanhamento ({visibleTenders.length})
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-slate-500">Responsável:</span>
            <button
              type="button"
              onClick={() => setOwnerFilter("TODAS")}
              className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "TODAS"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Todas ({periodTenders.length})
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter("MINHAS")}
              className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "MINHAS"
                  ? "bg-[#0077FF] text-white border-[#0077FF]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Minhas ({myTendersCount})
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter("SEM_RESPONSAVEL")}
              className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                ownerFilter === "SEM_RESPONSAVEL"
                  ? "bg-amber-500 text-white border-amber-500"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Sem responsável ({unassignedCount})
            </button>
            {activeTeamMembers.map((member) => {
              const cnt = periodTenders.filter(
                (t) =>
                  t.responsavel_id === member.id ||
                  (t.responsavel_nome || "").trim().toLowerCase() ===
                    member.nome.trim().toLowerCase()
              ).length;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => setOwnerFilter(member.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                    ownerFilter === member.id
                      ? "bg-[#041128] text-white border-[#041128]"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center ${
                      getUserBadgeTone(member.id || member.nome).avatar
                    }`}
                  >
                    {getUserInitials(member.nome)}
                  </span>
                  <span>
                    {member.nome.split(" ")[0]} ({cnt})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {visibleTenders.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3 shadow-xs">
            <p className="text-sm font-semibold text-slate-700">
              {tenders.length === 0
                ? "Nenhum processo licitatório cadastrado ainda. Comece registrando seu primeiro pregão ou importando uma oportunidade real do Radar PNCP."
                : "Nenhum edital encontrado com os filtros atuais (período, portal, responsável ou prazo urgente)."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {tenders.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPeriodPreset("ALL");
                    setPortalFilter("TODOS");
                    setOwnerFilter("TODAS");
                    if (urgentFilter) onToggleUrgent();
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Limpar Filtros do Dashboard
                </button>
              )}
              {tenders.length === 0 && (
                <button
                  type="button"
                  onClick={onOpenNewTenderModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Registrar Primeiro Pregão / Edital
                </button>
              )}
            </div>
          </div>
        ) : (
          visibleTenders.map((t) => {
            const deadline = getDeadlineBadge(t.dataSessao);
            const isWon = t.resultado === "Vencida" || t.resultado === "Ganho / Homologado";
            const isLost =
              t.resultado === "Perdida" || t.resultado === "Perdido / Desclassificado";
            const isAppeal = t.resultado === "Em Recurso";
            return (
              <div
                key={t.id}
                className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs hover:border-slate-300 transition flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <TenderStatusBadge status={t.status} />
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700">
                      {t.portal}
                    </span>
                    {t.resultado && (
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                          isWon
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : isLost
                              ? "bg-rose-50 text-rose-800 border border-rose-200"
                              : isAppeal
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {t.resultado}
                      </span>
                    )}
                    {deadline && (
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-xs font-bold flex items-center gap-1 ${deadline.color}`}
                      >
                        <Clock className="w-3 h-3" /> {deadline.label}
                      </span>
                    )}
                    {t.responsavel_nome ? (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                          getUserBadgeTone(t.responsavel_id || t.responsavel_nome).badge
                        }`}
                        title={`Responsável: ${t.responsavel_nome}`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[9px] font-extrabold ${
                            getUserBadgeTone(t.responsavel_id || t.responsavel_nome).avatar
                          }`}
                        >
                          {getUserInitials(t.responsavel_nome)}
                        </span>
                        {t.responsavel_nome}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                        Sem responsável
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-slate-900 text-base">
                    {t.numeroPregao} — {t.orgao}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{t.objeto}</p>
                  <div className="text-xs text-slate-500 pt-1 tabular-nums">
                    Sessão: <strong className="text-slate-700">{formatDate(t.dataSessao)}</strong> ·
                    Valor Estimado:{" "}
                    <strong className="text-[#0062D6]">{formatCurrency(t.valorEstimado)}</strong>
                    {t.valorFinalVencedor > 0 && (
                      <>
                        {" "}
                        · Adjudicado:{" "}
                        <strong className="text-emerald-700">
                          {formatCurrency(t.valorFinalVencedor)}
                        </strong>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onAssignResponsible && activeTeamMembers.length > 0 && (
                    <select
                      value={t.responsavel_id || ""}
                      onChange={(e) => {
                        const chosen = activeTeamMembers.find((u) => u.id === e.target.value);
                        if (chosen) {
                          onAssignResponsible(t.id, {
                            id: chosen.id,
                            nome: chosen.nome,
                            cargo: chosen.cargo,
                          });
                        }
                      }}
                      title="Atribuir responsável por este processo"
                      className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                    >
                      <option value="">
                        {t.responsavel_nome ? `${t.responsavel_nome}` : "Atribuir responsável"}
                      </option>
                      {activeTeamMembers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.nome.split(" ")[0]} ({u.cargo})
                        </option>
                      ))}
                    </select>
                  )}
                  {onAssumeTender &&
                    t.responsavel_id !== currentActorId &&
                    t.responsavel_nome?.toLowerCase() !== currentActorName.toLowerCase() && (
                      <button
                        type="button"
                        onClick={() => onAssumeTender(t.id)}
                        className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#0062D6] text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Assumir
                      </button>
                    )}
                  {onUpdateTenderResult && activeRole !== "tecnico" && (
                    <select
                      value={t.resultado || "Em Andamento"}
                      onChange={(e) => {
                        const res = e.target.value;
                        const isWonChoice =
                          res === "Vencida" || res === "Ganho / Homologado";
                        onUpdateTenderResult(
                          t.id,
                          res,
                          isWonChoice && !t.valorFinalVencedor
                            ? t.empenho?.valorConferido || t.valorEstimado
                            : t.valorFinalVencedor
                        );
                      }}
                      title="Resultado da Disputa (alimenta Taxa de Conversão no BI)"
                      className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
                    >
                      <option value="Em Andamento">Em Andamento</option>
                      <option value="Ganho / Homologado">Ganho / Homologado</option>
                      <option value="Em Recurso">Em Recurso</option>
                      <option value="Perdido / Desclassificado">Perdido / Desclassificado</option>
                      <option value="Vencida">Vencida</option>
                      <option value="Perdida">Perdida</option>
                      <option value="Deserta / Cancelada">Deserta / Cancelada</option>
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenQuotation(t.id)}
                    className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Abrir Cotação
                  </button>
                  <button
                    type="button"
                    onClick={() => onGoToBiddingRoom(t.id)}
                    className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Gavel className="w-3.5 h-3.5 text-[#00D4AA]" /> Participar da Disputa
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
