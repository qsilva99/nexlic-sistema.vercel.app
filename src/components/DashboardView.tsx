import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BarChart3,
  Building2,
  Clock,
  DatabaseBackup,
  FileWarning,
  Gavel,
  Percent,
  Plus,
  Target,
  TrendingUp,
  Truck,
  UserCheck,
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
  ComplianceDoc,
  FinanceiroLancamento,
  FinancialRecord,
  IssuedNfe,
  Tender,
} from "../types";
import { ExecutiveCharts } from "./ExecutiveCharts";
import { PendingFinancialDeletionsPanel } from "./PendingFinancialDeletionsPanel";
import { TenderStatusBadge } from "./StatusBadge";

interface DashboardViewProps {
  activeRole: ActiveRole;
  tenders: Tender[];
  financialRecords: FinancialRecord[];
  financeiroLancamentos?: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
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
  onApproveFinanceDeletion?: (entry: FinanceiroLancamento) => void;
  onRejectFinanceDeletion?: (entry: FinanceiroLancamento) => void;
  lastBackupAt?: string | null;
  onTriggerFullBackup?: () => void;
  onOpenDocuments?: () => void;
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
  onApproveFinanceDeletion,
  onRejectFinanceDeletion,
  lastBackupAt,
  onTriggerFullBackup,
  onOpenDocuments,
}: DashboardViewProps) {
  const [myTendersOnly, setMyTendersOnly] = useState(false);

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
    if (daysAgo < 7) return null;
    return {
      neverBackedUp: false,
      daysAgo,
      label: `Último backup completo realizado há ${daysAgo} dia(s). Recomendado exportar ao menos 1x por semana.`,
    };
  }, [activeRole, lastBackupAt, onTriggerFullBackup]);

  const myTendersCount = useMemo(
    () =>
      tenders.filter(
        (t) =>
          (currentActorId && t.responsavel_id === currentActorId) ||
          (currentActorName &&
            t.responsavel_nome?.toLowerCase() === currentActorName.toLowerCase())
      ).length,
    [tenders, currentActorId, currentActorName]
  );

  const visibleTenders = tenders.filter((t) => {
    if (urgentFilter && !getDeadlineBadge(t.dataSessao)?.urgent) return false;
    if (myTendersOnly) {
      const matchId = Boolean(currentActorId && t.responsavel_id === currentActorId);
      const matchName = Boolean(
        currentActorName && t.responsavel_nome?.toLowerCase() === currentActorName.toLowerCase()
      );
      if (!matchId && !matchName) return false;
    }
    return true;
  });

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

  const biMetrics = useMemo(() => {
    // 1. Conversion Rate & Ticket Médio & Average Discount
    const wonTenders = tenders.filter(
      (t) => t.resultado === "Vencida" || t.resultado === "Ganho / Homologado"
    );
    const lostTenders = tenders.filter(
      (t) =>
        t.resultado === "Perdida" ||
        t.resultado === "Perdido / Desclassificado" ||
        t.resultado === "Deserta / Cancelada"
    );

    const tenderIdsInState = new Set(tenders.map((t) => t.id));
    const historicalWonRecords = financialRecords.filter(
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

    // 2. Gross Billing vs Real Net Profit
    const finTotals = financialRecords.reduce(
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

    // 3. Top 5 Client Public Bodies
    const orgaoMap = new Map<
      string,
      { orgao: string; faturamento: number; lucro: number; processos: number }
    >();
    for (const rec of financialRecords) {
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

    // 4. Most Profitable Categories
    const catMap = new Map<
      string,
      { categoria: string; faturamento: number; lucro: number; registros: number }
    >();
    for (const rec of financialRecords) {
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
      topOrgaos,
      maxOrgaoFat,
      topCategorias,
      maxCatLucro,
    };
  }, [tenders, financialRecords]);

  const billingGoalPct =
    monthlyBillingGoal > 0
      ? Math.min(100, Math.round((biMetrics.finTotals.faturamentoBruto / monthlyBillingGoal) * 100))
      : 0;
  const profitGoalPct =
    monthlyProfitGoal > 0
      ? Math.min(100, Math.round((Math.max(0, biMetrics.finTotals.lucroLiquido) / monthlyProfitGoal) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Visão Executiva & BI
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Dashboard de Performance & Licitações
          </h1>
          <p className="text-sm text-slate-600">
            Acompanhe conversão, faturamento, lucro líquido real, metas mensais e sessões urgentes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMyTendersOnly((prev) => !prev)}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 cursor-pointer ${
              myTendersOnly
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
            className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 cursor-pointer ${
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
            className="px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-2 shadow-xs cursor-pointer transition"
          >
            <Plus className="w-4 h-4" /> Analisar Novo Edital
          </button>
        </div>
      </div>

      {/* LEMBRETE DE BACKUP SEMANAL (APENAS ADMIN) */}
      {backupReminder && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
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
            className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            Exportar tudo (JSON + CSVs)
          </button>
        </div>
      )}

      {/* ALERTA COFRE DE 6 DOCUMENTOS OBRIGATÓRIOS */}
      {complianceAlertSummary.alerts.length > 0 && (
        <div className="bg-rose-50/90 border border-rose-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5 text-xs min-w-0 flex-1">
            <FileWarning className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-rose-950 text-xs sm:text-sm">
                  Cofre de Habilitação: {complianceAlertSummary.okCount}/
                  {complianceAlertSummary.totalMandatory} em dia
                </strong>
                <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[11px]">
                  {complianceAlertSummary.alerts.length} pendência(s)
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {complianceAlertSummary.alerts.map((al) => (
                  <span
                    key={al.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-rose-200 text-[11px] text-rose-900 font-semibold"
                  >
                    {al.nome}: <strong>{al.badgeText}</strong>
                  </span>
                ))}
              </div>
            </div>
          </div>
          {onOpenDocuments && (
            <button
              type="button"
              onClick={onOpenDocuments}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Regularizar Certidões
            </button>
          )}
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

      {/* ALERTA DE PRAZO DE ENTREGA DE EMPENHOS (<= 5 DIAS) */}
      {urgentEmpenhos.length > 0 && (
        <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-rose-900 font-bold text-xs sm:text-sm">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                Alerta Crítico de Logística: {urgentEmpenhos.length} empenho(s) com entrega em até
                5 dias ou vencida
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {urgentEmpenhos.map(({ tender, info }) => (
              <div
                key={tender.id}
                className="bg-white rounded-xl border border-rose-200 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    {tender.numeroPregao} · {tender.empenho?.numero || "Empenho"}
                  </p>
                  <p className="text-[11px] text-rose-700 font-semibold tabular-nums">
                    {info.isOverdue
                      ? `Vencido há ${Math.abs(info.daysRemaining || 0)} dia(s)`
                      : info.daysRemaining === 0
                        ? "Entrega vence HOJE!"
                        : `Faltam ${info.daysRemaining} dia(s) (Limite: ${info.deadlineDateStr})`}{" "}
                    · {tender.orgao}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenQuotation(tender.id)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 cursor-pointer"
                >
                  Abrir Entrega
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CARDS OPERACIONAIS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Processos Ativos</span>
          <p className="text-2xl font-extrabold text-[#041128] mt-1 tabular-nums">{tenders.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Aguardando Financeiro</span>
          <p className="text-2xl font-extrabold text-amber-600 mt-1 tabular-nums">
            {pendingApprovalsCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Liberados para Disputa</span>
          <p className="text-2xl font-extrabold text-emerald-600 mt-1 tabular-nums">
            {approvedForBiddingCount}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Alertas de Documentos</span>
          <p className="text-2xl font-extrabold text-rose-600 mt-1 tabular-nums">
            {expiringDocsCount} certidão(ões)
          </p>
        </div>
      </div>

      {/* PAINEL EXECUTIVO DE BI & METAS (VISÃO ADMIN E FINANCEIRO) */}
      {activeRole !== "tecnico" && (
        <div className="space-y-5">
          {/* INDICADORES DE PERFORMANCE */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>Taxa de Conversão / Vitória</span>
                <Award className="w-4 h-4 text-[#0077FF]" />
              </div>
              <p className="text-2xl font-extrabold text-[#041128]">
                {biMetrics.conversionRate}%
              </p>
              <span className="text-[11px] text-slate-500 block">
                {biMetrics.totalWonCount} vitória(s) em {biMetrics.totalDisputedCount} disputa(s) finalizada(s)
              </span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>Ticket Médio das Vitórias</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-extrabold text-emerald-700">
                {formatCurrency(biMetrics.ticketMedio)}
              </p>
              <span className="text-[11px] text-slate-500 block">
                Média por contrato / dispensa adjudicada
              </span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>Desconto Médio s/ Estimado</span>
                <Percent className="w-4 h-4 text-indigo-600" />
              </div>
              <p className="text-2xl font-extrabold text-indigo-700">
                {biMetrics.avgDiscount.toFixed(1)}%
              </p>
              <span className="text-[11px] text-slate-500 block">
                Redução competitiva média frente ao edital
              </span>
            </div>

            <div className="bg-[#041128] text-white p-5 rounded-2xl border border-[#122B59] shadow-xs space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                <span>Faturamento vs. Lucro Real</span>
                <BarChart3 className="w-4 h-4 text-[#00D4AA]" />
              </div>
              <p className="text-xl font-extrabold text-white">
                {formatCurrency(biMetrics.finTotals.faturamentoBruto)}
              </p>
              <div className="flex items-center justify-between text-xs pt-0.5">
                <span className="text-[#00D4AA] font-extrabold">
                  Lucro: {formatCurrency(biMetrics.finTotals.lucroLiquido)}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-bold">
                  {biMetrics.netMarginPct.toFixed(1)}% líq.
                </span>
              </div>
            </div>
          </div>

          {/* METAS MENSAIS CONFIGURÁVEIS + COMPARATIVO BRUTO VS LÍQUIDO */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* METAS MENSAIS DE FATURAMENTO & LUCRO */}
            <div className="lg:col-span-6 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                    <Target className="w-4 h-4 text-[#0077FF]" />
                    Metas Mensais Configuráveis
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ajuste os alvos de faturamento e lucro líquido real com progresso em tempo real.
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {issuedNfes.filter((n) => n.status !== "Cancelada").length} NF-e(s) emitida(s)
                </span>
              </div>

              <div className="space-y-4">
                {/* META DE FATURAMENTO */}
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

                {/* META DE LUCRO LÍQUIDO */}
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
            <div className="lg:col-span-6 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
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
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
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

            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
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

          <ExecutiveCharts
            compact
            lancamentos={financeiroLancamentos}
            financialRecords={financialRecords}
            tenders={tenders}
            saldoAtualCaixa={0}
          />
        </div>
      )}

      {/* LISTA DE PROCESSOS EM ANDAMENTO */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Processos e Editais em Acompanhamento ({visibleTenders.length})
          </h2>
        </div>

        {visibleTenders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3 shadow-xs">
            <p className="text-sm font-semibold text-slate-700">
              {tenders.length === 0
                ? "Nenhum processo licitatório cadastrado ainda. Comece registrando seu primeiro pregão ou importando uma oportunidade real do Radar PNCP."
                : "Nenhum edital encontrado com prazo menor que 48 horas no momento."}
            </p>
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
                className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs hover:border-slate-300 transition flex flex-col lg:flex-row lg:items-center justify-between gap-4"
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
                    {t.responsavel_nome && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold ${getUserBadgeTone(
                          t.responsavel_id || t.responsavel_nome
                        )}`}
                        title={`Responsável: ${t.responsavel_nome}`}
                      >
                        <span className="w-4 h-4 rounded bg-black/15 inline-flex items-center justify-center text-[10px] font-extrabold">
                          {getUserInitials(t.responsavel_nome)}
                        </span>
                        {t.responsavel_nome}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-slate-900 text-base">
                    {t.numeroPregao} — {t.orgao}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{t.objeto}</p>
                  <div className="text-xs text-slate-500 pt-1 tabular-nums">
                    Sessão: <strong className="text-slate-700">{formatDate(t.dataSessao)}</strong> •
                    Valor Estimado:{" "}
                    <strong className="text-[#0062D6]">{formatCurrency(t.valorEstimado)}</strong>
                    {t.valorFinalVencedor > 0 && (
                      <>
                        {" "}
                        • Adjudicado:{" "}
                        <strong className="text-emerald-700">
                          {formatCurrency(t.valorFinalVencedor)}
                        </strong>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                    className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
                  >
                    Abrir Cotação
                  </button>
                  <button
                    type="button"
                    onClick={() => onGoToBiddingRoom(t.id)}
                    className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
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
