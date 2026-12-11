import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GitBranch,
  Kanban,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { formatCurrency, getComplianceDocSemaphore } from "../data/seed";
import {
  KANBAN_STAGES,
  KANBAN_STAGE_MAP,
  computeKanbanConversionStats,
  computeKanbanStageMetrics,
  resolveTenderKanbanStage,
  validateKanbanTransition,
} from "../lib/kanban";
import type {
  ActiveRole,
  ArpContract,
  CommercialProposalRecord,
  ComplianceDoc,
  KanbanStageId,
  LegalProcedure,
  LogisticsDelivery,
  MarginSimulationRecord,
  OfferAnalysisRecord,
  PriceBankProduct,
  TabId,
  Tender,
  TenderRiskAssessment,
} from "../types";

interface IntegratedPipelineViewProps {
  activeRole: ActiveRole;
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  offerAnalyses: OfferAnalysisRecord[];
  riskAssessments: TenderRiskAssessment[];
  marginSimulations: MarginSimulationRecord[];
  commercialProposals: CommercialProposalRecord[];
  legalProcedures: LegalProcedure[];
  arpContracts: ArpContract[];
  logisticsDeliveries: LogisticsDelivery[];
  priceBankProducts: PriceBankProduct[];
  onNavigateTab: (tab: TabId, tenderId?: string) => void;
  onMoveKanbanStage?: (
    tenderId: string,
    targetStage: KanbanStageId,
    motivoPerda?: string
  ) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

type StageStatus = "concluido" | "em_andamento" | "pendente" | "bloqueado";

interface PipelineStageState {
  step: number;
  id: string;
  label: string;
  tab: TabId;
  status: StageStatus;
  detail: string;
}

export function IntegratedPipelineView({
  activeRole,
  tenders,
  complianceDocs,
  offerAnalyses,
  riskAssessments,
  marginSimulations,
  commercialProposals,
  legalProcedures,
  arpContracts,
  logisticsDeliveries,
  priceBankProducts,
  onNavigateTab,
  onMoveKanbanStage,
  onNotifyToast,
}: IntegratedPipelineViewProps) {
  const [viewMode, setViewMode] = useState<"esteira" | "kanban">("esteira");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("TODOS");
  const [draggingTenderId, setDraggingTenderId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<KanbanStageId | null>(null);
  const [lossModal, setLossModal] = useState<{
    tender: Tender;
    motivo: string;
  } | null>(null);

  const isTecnico = activeRole === "tecnico";

  const kanbanMetrics = useMemo(() => computeKanbanStageMetrics(tenders), [tenders]);
  const conversionStats = useMemo(
    () => computeKanbanConversionStats(tenders),
    [tenders]
  );

  const requestStageMove = (tender: Tender, targetStage: KanbanStageId) => {
    const currentStage = resolveTenderKanbanStage(tender);
    if (currentStage === targetStage) return;
    if (targetStage === "perdida") {
      setLossModal({ tender, motivo: tender.motivoPerda || "" });
      return;
    }
    onMoveKanbanStage?.(tender.id, targetStage);
  };

  const confirmLossMove = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lossModal) return;
    const validation = validateKanbanTransition("perdida", lossModal.motivo);
    if (!validation.ok) {
      onNotifyToast?.(validation.error || "Informe o motivo da perda.", "error");
      return;
    }
    onMoveKanbanStage?.(lossModal.tender.id, "perdida", lossModal.motivo.trim());
    setLossModal(null);
  };

  const mandatoryExpiredCount = useMemo(
    () =>
      complianceDocs.filter(
        (d) => d.obrigatorioFixo && getComplianceDocSemaphore(d).status === "Vencido"
      ).length,
    [complianceDocs]
  );

  const pipelineRows = useMemo(() => {
    return tenders.map((tender) => {
      const linkedAnalysis = offerAnalyses.find((a) => a.importedTenderId === tender.id);
      const hasEditalData = (tender.itens?.length || 0) > 0 || Boolean(linkedAnalysis);

      const risk = riskAssessments.find((r) => r.licitacaoId === tender.id);
      const hasDecision = Boolean(tender.decisionAssessment?.decisaoHumanaAtual);
      const hasPncpOrigin = Boolean(
        linkedAnalysis?.pncpControl || tender.linkDisputa?.toLowerCase().includes("pncp")
      );
      const hasCosts =
        (tender.itens?.length || 0) > 0 &&
        tender.itens.every((it) => (Number(it.custoFornecedor) || 0) > 0);
      const simCount = marginSimulations.filter((m) => m.licitacaoId === tender.id).length;
      const proposal = commercialProposals.find((p) => p.licitacaoId === tender.id);
      const hasBids = (tender.historicoLances?.length || 0) > 0 || tender.resultado !== "Em Análise";
      const legalCount = legalProcedures.filter((lp) => lp.licitacaoId === tender.id).length;
      const contract = arpContracts.find(
        (c) => c.licitacaoId === tender.id || c.numeroPregao === tender.numeroPregao
      );
      const delivery = logisticsDeliveries.find((d) => d.licitacaoId === tender.id);

      const stages: PipelineStageState[] = [
        {
          step: 1,
          id: "radar",
          label: "Radar",
          tab: "radar",
          status: hasPncpOrigin ? "concluido" : "em_andamento",
          detail: hasPncpOrigin ? "Origem PNCP vinculada" : "Cadastro direto / manual",
        },
        {
          step: 2,
          id: "edital",
          label: "Edital",
          tab: "analisador",
          status: hasEditalData ? "concluido" : "pendente",
          detail: `${tender.itens?.length || 0} item(ns) extraído(s)`,
        },
        {
          step: 3,
          id: "docs",
          label: "Docs",
          tab: "documentos",
          status:
            mandatoryExpiredCount > 0
              ? "bloqueado"
              : (tender.exigenciasEdital?.length || 0) > 0
                ? "concluido"
                : "em_andamento",
          detail:
            mandatoryExpiredCount > 0
              ? `${mandatoryExpiredCount} certidão(ões) vencida(s)`
              : "Cofre conferido",
        },
        {
          step: 4,
          id: "risco",
          label: "Risco",
          tab: "gestao-risco",
          status: risk
            ? risk.nivelGeral === "Crítico"
              ? "bloqueado"
              : "concluido"
            : "pendente",
          detail: risk ? `${risk.nivelGeral} (${risk.scoreGlobal}/100)` : "Pendente avaliação 4 pilares",
        },
        {
          step: 5,
          id: "decisao",
          label: "Decisão",
          tab: "inteligencia",
          status: hasDecision ? "concluido" : "pendente",
          detail:
            tender.decisionAssessment?.decisaoHumanaAtual?.decisao ||
            "Aguardando veredito Go/No-Go",
        },
        {
          step: 6,
          id: "banco",
          label: "Preços",
          tab: "inteligencia",
          status: priceBankProducts.length > 0 && hasCosts ? "concluido" : "em_andamento",
          detail: hasCosts ? "Custos cotados" : "Cotações em andamento",
        },
        {
          step: 7,
          id: "margem",
          label: "Margem",
          tab: "propostas-margem",
          status: isTecnico
            ? "em_andamento"
            : simCount > 0
              ? "concluido"
              : tender.status === "Aprovado para Disputa"
                ? "concluido"
                : "pendente",
          detail: isTecnico
            ? "Restrito Financeiro"
            : simCount > 0
              ? `${simCount} simulação(ões)`
              : "Simulação pendente",
        },
        {
          step: 8,
          id: "proposta",
          label: "Proposta",
          tab: "propostas-margem",
          status: proposal
            ? proposal.status === "Emitida"
              ? "concluido"
              : "em_andamento"
            : "pendente",
          detail: proposal ? `v${proposal.versaoAtual} (${proposal.status})` : "Proposta não versionada",
        },
        {
          step: 9,
          id: "lances",
          label: "Lances",
          tab: "sala-lances",
          status:
            tender.resultado === "Vencida"
              ? "concluido"
              : tender.status === "Aprovado para Disputa" || hasBids
                ? "em_andamento"
                : "pendente",
          detail: tender.resultado || tender.status,
        },
        {
          step: 10,
          id: "juridico",
          label: "Jurídico",
          tab: "recursos-impugnacoes",
          status: legalCount > 0 ? "concluido" : "em_andamento",
          detail: legalCount > 0 ? `${legalCount} peça(s) registrada(s)` : "Sem contencioso aberto",
        },
        {
          step: 11,
          id: "contratos",
          label: "Contratos",
          tab: "atas",
          status: contract ? "concluido" : tender.resultado === "Vencida" ? "pendente" : "em_andamento",
          detail: contract ? contract.numeroAta : "Aguardando adjudicação",
        },
        {
          step: 12,
          id: "bi",
          label: "Entrega/BI",
          tab: isTecnico ? "logistica-entregas" : "bi-executivo",
          status: delivery?.status === "Concluída" ? "concluido" : "em_andamento",
          detail: delivery ? `Entrega: ${delivery.status}` : "Acompanhamento de resultado",
        },
      ];

      const completedCount = stages.filter((s) => s.status === "concluido").length;
      const blockersCount = stages.filter((s) => s.status === "bloqueado").length;
      const progressPerc = Math.round((completedCount / stages.length) * 100);

      return {
        tender,
        stages,
        completedCount,
        blockersCount,
        progressPerc,
      };
    });
  }, [
    arpContracts,
    commercialProposals,
    isTecnico,
    legalProcedures,
    logisticsDeliveries,
    mandatoryExpiredCount,
    marginSimulations,
    offerAnalyses,
    priceBankProducts.length,
    riskAssessments,
    tenders,
  ]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pipelineRows.filter(({ tender, blockersCount }) => {
      const matchQuery =
        !q ||
        tender.numeroPregao.toLowerCase().includes(q) ||
        tender.orgao.toLowerCase().includes(q) ||
        tender.objeto.toLowerCase().includes(q);
      const matchStatus =
        statusFilter === "TODOS" ||
        (statusFilter === "BLOQUEIOS" && blockersCount > 0) ||
        (statusFilter === "VENCIDAS" && tender.resultado === "Vencida") ||
        (statusFilter === "DISPUTA" && tender.status === "Aprovado para Disputa");
      return matchQuery && matchStatus;
    });
  }, [pipelineRows, searchTerm, statusFilter]);

  const stageStyle = (status: StageStatus) => {
    switch (status) {
      case "concluido":
        return "bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100";
      case "bloqueado":
        return "bg-rose-50 border-rose-300 text-rose-900 hover:bg-rose-100";
      case "em_andamento":
        return "bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100";
      default:
        return "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100";
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="bg-gradient-to-r from-[#041128] via-[#0A2048] to-[#0D2E66] text-white rounded-2xl p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#00D4AA] text-xs font-extrabold uppercase tracking-wider">
              <GitBranch className="w-4 h-4" />
              Jornada 360° da Licitação (12 Etapas Integradas)
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Esteira Unificada — Do Radar ao Pós-Contrato
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Rastreie em um único fluxo o avanço real de cada certame em todas as frentes do NEXLIC
              e clique em qualquer etapa para atuar diretamente no módulo correspondente.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-xl bg-white/10 p-1 border border-white/15">
              <button
                type="button"
                onClick={() => setViewMode("esteira")}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                  viewMode === "esteira"
                    ? "bg-white text-[#041128]"
                    : "text-slate-200 hover:text-white"
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                Esteira 12 Etapas
              </button>
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                  viewMode === "kanban"
                    ? "bg-[#00D4AA] text-[#041128]"
                    : "text-slate-200 hover:text-white"
                }`}
              >
                <Kanban className="w-3.5 h-3.5" />
                Funil Kanban
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("radar")}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition"
            >
              <Sparkles className="w-4 h-4" />
              Buscar no Radar
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("gestao-risco")}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition"
            >
              <ShieldAlert className="w-4 h-4 text-[#00D4AA]" />
              Matriz de Riscos
            </button>
          </div>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Certames na Esteira
          </span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {pipelineRows.length}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Com Bloqueio Crítico
          </span>
          <p className="text-2xl font-extrabold text-rose-600 mt-1 tabular-nums">
            {pipelineRows.filter((r) => r.blockersCount > 0).length}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Progresso Médio
          </span>
          <p className="text-2xl font-extrabold text-[#0077FF] mt-1 tabular-nums">
            {pipelineRows.length > 0
              ? Math.round(
                  pipelineRows.reduce((acc, r) => acc + r.progressPerc, 0) / pipelineRows.length
                )
              : 0}
            %
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Contratos / ARPs Ativos
          </span>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            {arpContracts.filter((c) => c.status !== "Encerrada").length}
          </p>
        </div>
      </div>

      {/* FILTERS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filtrar por pregão, órgão ou objeto..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: "TODOS", label: "Todos" },
            { id: "BLOQUEIOS", label: "Com Bloqueios" },
            { id: "DISPUTA", label: "Aprovados p/ Disputa" },
            { id: "VENCIDAS", label: "Vencidas / Contratadas" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border transition whitespace-nowrap cursor-pointer ${
                statusFilter === f.id
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* VIEW: ESTEIRA 12 ETAPAS OU FUNIL KANBAN */}
      {viewMode === "kanban" ? (
        <div className="space-y-6">
          {/* FUNNEL SUMMARY KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Pipeline Bruto Total
              </span>
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                {isTecnico ? "Restrito (RBAC)" : formatCurrency(kanbanMetrics.totalBruto)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Valor Ponderado (Previsão)
              </span>
              <p className="text-xl font-extrabold text-[#0077FF] mt-1">
                {isTecnico ? "Restrito (RBAC)" : formatCurrency(kanbanMetrics.totalPonderado)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Taxa de Conversão (Decididas)
              </span>
              <p className="text-xl font-extrabold text-emerald-700 mt-1">
                {conversionStats.overallTaxaConversaoPerc.toFixed(1)}%
              </p>
              <span className="text-[11px] text-slate-500">
                {conversionStats.totalVencidas} vencida(s) / {conversionStats.totalDecididas}{" "}
                concluída(s)
              </span>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Perdidas / Canceladas
              </span>
              <p className="text-xl font-extrabold text-rose-700 mt-1">
                {conversionStats.totalPerdidas}
              </p>
              <span className="text-[11px] text-slate-500">
                Motivo registrado para aprendizado
              </span>
            </div>
          </div>

          {/* KANBAN COLUMNS */}
          <div className="overflow-x-auto pb-2">
            <div className="grid grid-flow-col auto-cols-[minmax(270px,1fr)] gap-3.5 min-w-full">
              {kanbanMetrics.stages.map((col, colIdx) => {
                const q = searchTerm.trim().toLowerCase();
                const colTenders = col.tenders.filter(
                  (t) =>
                    !q ||
                    t.numeroPregao.toLowerCase().includes(q) ||
                    t.orgao.toLowerCase().includes(q) ||
                    t.objeto.toLowerCase().includes(q)
                );
                const isOver = dragOverStage === col.stage.id;

                return (
                  <div
                    key={col.stage.id}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverStage(col.stage.id);
                    }}
                    onDragLeave={() => setDragOverStage(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverStage(null);
                      const tid =
                        e.dataTransfer.getData("text/plain") || draggingTenderId;
                      setDraggingTenderId(null);
                      const dragged = tenders.find((t) => t.id === tid);
                      if (dragged) requestStageMove(dragged, col.stage.id);
                    }}
                    className={`rounded-2xl border flex flex-col max-h-[680px] transition ${
                      isOver
                        ? "border-[#0077FF] ring-2 ring-[#0077FF]/30 bg-blue-50/40"
                        : "border-slate-200 bg-slate-50/70"
                    }`}
                  >
                    <div className={`p-3.5 rounded-t-2xl border-b ${col.stage.headerBgClass}`}>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-extrabold text-slate-900">
                          {col.stage.label}
                        </h3>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-extrabold text-slate-800 tabular-nums">
                          {colTenders.length}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 mt-1 tabular-nums">
                        <span>Peso {Math.round(col.stage.pesoProbabilidade * 100)}%</span>
                        {!isTecnico && (
                          <span className="font-bold text-slate-800">
                            Ponderado: {formatCurrency(col.valorPonderado)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                      {colTenders.length === 0 ? (
                        <p className="text-[11px] text-slate-400 text-center py-6 border border-dashed border-slate-200 rounded-xl bg-white/50">
                          Arraste ou mova um card para esta coluna
                        </p>
                      ) : (
                        colTenders.map((t) => {
                          const prevStage = colIdx > 0 ? KANBAN_STAGES[colIdx - 1] : null;
                          const nextStage =
                            colIdx < KANBAN_STAGES.length - 1
                              ? KANBAN_STAGES[colIdx + 1]
                              : null;

                          return (
                            <article
                              key={t.id}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData("text/plain", t.id);
                                setDraggingTenderId(t.id);
                              }}
                              onDragEnd={() => {
                                setDraggingTenderId(null);
                                setDragOverStage(null);
                              }}
                              className="bg-white rounded-xl border border-slate-200 p-3 space-y-2 shadow-2xs cursor-grab active:cursor-grabbing"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-extrabold text-[#041128]">
                                  {t.numeroPregao}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">
                                  {t.portal}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-slate-900 line-clamp-2">
                                {t.orgao}
                              </p>
                              {!isTecnico && (
                                <p className="text-xs font-extrabold text-emerald-700 tabular-nums">
                                  {formatCurrency(
                                    col.stage.id === "vencida" && t.valorFinalVencedor > 0
                                      ? t.valorFinalVencedor
                                      : t.valorEstimado
                                  )}
                                </p>
                              )}
                              {t.motivoPerda && col.stage.id === "perdida" && (
                                <p className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2">
                                  <strong>Motivo:</strong> {t.motivoPerda}
                                </p>
                              )}

                              {/* Keyboard-accessible stage movement */}
                              <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={!prevStage}
                                    onClick={() => prevStage && requestStageMove(t, prevStage.id)}
                                    aria-label={`Voltar ${t.numeroPregao} para etapa anterior`}
                                    className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                  >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!nextStage}
                                    onClick={() => nextStage && requestStageMove(t, nextStage.id)}
                                    aria-label={`Avançar ${t.numeroPregao} para próxima etapa`}
                                    className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <select
                                  aria-label={`Mover estágio de ${t.numeroPregao}`}
                                  value={col.stage.id}
                                  onChange={(e) =>
                                    requestStageMove(t, e.target.value as KanbanStageId)
                                  }
                                  className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200 text-[10px] font-bold bg-white"
                                >
                                  {KANBAN_STAGES.map((st) => (
                                    <option key={st.id} value={st.id}>
                                      {st.shortLabel}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => onNavigateTab("analisador", t.id)}
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-[10px] font-bold text-[#0062D6] cursor-pointer"
                                >
                                  Abrir
                                </button>
                              </div>
                            </article>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* TAXAS DE CONVERSÃO POR ÓRGÃO E MODALIDADE */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#0077FF]" />
                Taxa de Conversão por Órgão Público
              </h3>
              {conversionStats.porOrgao.length === 0 ? (
                <p className="text-xs text-slate-500">Sem licitações para calcular conversão.</p>
              ) : (
                <div className="overflow-x-auto max-h-64">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 pr-2">Órgão</th>
                        <th className="py-2 px-2 text-right">Venc./Perd.</th>
                        <th className="py-2 pl-2 text-right">Conversão</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {conversionStats.porOrgao.slice(0, 10).map((row) => (
                        <tr key={row.chave}>
                          <td className="py-2 pr-2 font-semibold text-slate-800 truncate max-w-[230px]">
                            {row.chave}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-600">
                            {row.vencidas} / {row.perdidas}
                          </td>
                          <td className="py-2 pl-2 text-right font-extrabold text-[#0062D6]">
                            {row.taxaConversaoPerc.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#00D4AA]" />
                Taxa de Conversão por Modalidade
              </h3>
              {conversionStats.porModalidade.length === 0 ? (
                <p className="text-xs text-slate-500">Sem modalidades registradas.</p>
              ) : (
                <div className="overflow-x-auto max-h-64">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 pr-2">Modalidade</th>
                        <th className="py-2 px-2 text-right">Total</th>
                        <th className="py-2 px-2 text-right">Venc./Perd.</th>
                        <th className="py-2 pl-2 text-right">Conversão</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {conversionStats.porModalidade.map((row) => (
                        <tr key={row.chave}>
                          <td className="py-2 pr-2 font-semibold text-slate-800">{row.chave}</td>
                          <td className="py-2 px-2 text-right text-slate-600">{row.total}</td>
                          <td className="py-2 px-2 text-right text-slate-600">
                            {row.vencidas} / {row.perdidas}
                          </td>
                          <td className="py-2 pl-2 text-right font-extrabold text-emerald-700">
                            {row.taxaConversaoPerc.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <p className="text-sm font-bold text-slate-700">
            Nenhuma licitação encontrada para os filtros atuais.
          </p>
          <p className="text-xs text-slate-500">
            Importe editais pelo Radar ou cadastre uma nova disputa no Analisador.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map(({ tender, stages, progressPerc, blockersCount }) => (
            <div
              key={tender.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#041128] text-white">
                      {tender.numeroPregao}
                    </span>
                    <span className="text-xs font-bold text-slate-500">{tender.portal}</span>
                    {blockersCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md">
                        <AlertTriangle className="w-3 h-3" /> {blockersCount} bloqueio(s)
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                    {tender.orgao}
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2">{tender.objeto}</p>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  {!isTecnico && (
                    <div className="text-right">
                      <span className="block text-[10px] font-bold uppercase text-slate-500">
                        Estimado Edital
                      </span>
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                        {formatCurrency(tender.valorEstimado)}
                      </span>
                    </div>
                  )}
                  <div className="w-32">
                    <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                      <span className="text-slate-600">Jornada</span>
                      <span className="text-[#0077FF] tabular-nums">{progressPerc}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#0077FF] to-[#00D4AA] rounded-full transition-all"
                        style={{ width: `${progressPerc}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 12 STAGES GRID */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {stages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onNavigateTab(st.tab, tender.id)}
                    title={`${st.label}: ${st.detail}`}
                    className={`min-h-[54px] text-left p-2.5 rounded-xl border transition cursor-pointer flex flex-col justify-between ${stageStyle(
                      st.status
                    )}`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[11px] font-extrabold truncate">
                        {st.step}. {st.label}
                      </span>
                      {st.status === "concluido" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : st.status === "bloqueado" ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      ) : st.status === "em_andamento" ? (
                        <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      ) : (
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                      )}
                    </div>
                    <span className="text-[10px] font-medium truncate opacity-85 mt-1">
                      {st.detail}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MANDATORY LOSS REASON MODAL */}
      {lossModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={confirmLossMove}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-extrabold text-slate-900">
              Motivo Obrigatório da Perda / Cancelamento
            </h3>
            <p className="text-slate-600">
              Para mover <strong>{lossModal.tender.numeroPregao}</strong> para{" "}
              <strong>{KANBAN_STAGE_MAP.perdida.shortLabel}</strong>, registre o motivo objetivo:
            </p>
            <textarea
              rows={3}
              required
              minLength={3}
              value={lossModal.motivo}
              onChange={(e) => setLossModal({ ...lossModal, motivo: e.target.value })}
              placeholder="Ex.: Preço vencedor 12% abaixo do nosso piso exequível / Inabilitação técnica..."
              className="w-full p-3 rounded-xl border border-slate-300 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLossModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
              >
                Confirmar Perda e Registrar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
