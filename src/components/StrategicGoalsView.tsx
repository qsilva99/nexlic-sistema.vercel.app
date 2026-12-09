import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Compass,
  Plus,
  Printer,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import { computeStrategicOverview } from "../lib/enterpriseSuite";
import { printElementById } from "../lib/printArea";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  CoreTask,
  FinanceiroLancamento,
  FinancialRecord,
  InventoryItem,
  IssuedNfe,
  LogisticsDelivery,
  StrategicAiAnalysisResult,
  StrategicGoal,
  StrategicGoalMetricKey,
  StrategicGoalPeriod,
  Supplier,
  Tender,
} from "../types";

interface StrategicGoalsViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  tenders: Tender[];
  radarOpportunitiesCount: number;
  financialRecords: FinancialRecord[];
  financeiroLancamentos: FinanceiroLancamento[];
  issuedNfes: IssuedNfe[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  deliveries: LogisticsDelivery[];
  tasks: CoreTask[];
  goals: StrategicGoal[];
  monthlyBillingGoal: number;
  monthlyProfitGoal: number;
  onSaveGoal: (goal: StrategicGoal) => void;
  onDeleteGoal: (id: string) => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const METRIC_LABELS: Record<StrategicGoalMetricKey, { label: string; unit: StrategicGoal["unidade"] }> = {
  faturamento: { label: "Faturamento Total", unit: "BRL" },
  lucro: { label: "Lucro Líquido Apurado", unit: "BRL" },
  vendas_qtd: { label: "Quantidade de Vendas / NF-es", unit: "QTD" },
  participacao_licitacoes: { label: "Participação em Licitações", unit: "QTD" },
  contratos_conquistados: { label: "Contratos / Pregões Vencidos", unit: "QTD" },
  entregas_no_prazo_perc: { label: "Entregas no Prazo (%)", unit: "PERC" },
};

export function StrategicGoalsView({
  activeRole,
  currentActorName,
  tenders,
  radarOpportunitiesCount,
  financialRecords,
  financeiroLancamentos,
  issuedNfes,
  inventory,
  suppliers,
  deliveries,
  tasks,
  goals,
  monthlyBillingGoal,
  monthlyProfitGoal,
  onSaveGoal,
  onDeleteGoal,
  apiFetch,
}: StrategicGoalsViewProps) {
  const canManageGoals = activeRole === "admin";
  const canSeeFinance = activeRole === "admin" || activeRole === "financeiro";

  const overview = useMemo(
    () =>
      computeStrategicOverview({
        activeRole,
        tenders,
        radarOpportunitiesCount,
        financialRecords,
        financeiroLancamentos,
        issuedNfes,
        inventory,
        suppliers,
        deliveries,
        tasks,
        goals,
        monthlyBillingGoal,
        monthlyProfitGoal,
      }),
    [
      activeRole,
      tenders,
      radarOpportunitiesCount,
      financialRecords,
      financeiroLancamentos,
      issuedNfes,
      inventory,
      suppliers,
      deliveries,
      tasks,
      goals,
      monthlyBillingGoal,
      monthlyProfitGoal,
    ]
  );

  const [periodFilter, setPeriodFilter] = useState<string>("Todos");
  const [showModal, setShowModal] = useState(false);
  const [aiNotes, setAiNotes] = useState("");
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<StrategicAiAnalysisResult | null>(null);

  const [goalForm, setGoalForm] = useState<{
    titulo: string;
    periodo: StrategicGoalPeriod;
    competencia: string;
    metrica: StrategicGoalMetricKey;
    valorMeta: string;
    observacao: string;
  }>({
    titulo: "",
    periodo: "Mensal",
    competencia: overview.competenciaAtual,
    metrica: canSeeFinance ? "faturamento" : "participacao_licitacoes",
    valorMeta: "",
    observacao: "",
  });

  const visibleGoals = useMemo(
    () =>
      overview.goalProgress.filter(
        (gp) => periodFilter === "Todos" || gp.goal.periodo === periodFilter
      ),
    [overview.goalProgress, periodFilter]
  );

  const atRiskGoals = useMemo(
    () => overview.goalProgress.filter((gp) => gp.inRisk),
    [overview.goalProgress]
  );

  const formatMetricValue = (value: number, unit: StrategicGoal["unidade"]) => {
    if (unit === "BRL") return formatCurrency(value);
    if (unit === "PERC") return `${value}%`;
    return String(value);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageGoals || !goalForm.valorMeta) return;
    const metaDef = METRIC_LABELS[goalForm.metrica];
    const nowIso = new Date().toISOString();
    const area: StrategicGoal["area"] =
      goalForm.metrica === "faturamento" || goalForm.metrica === "lucro"
        ? "Financeiro"
        : goalForm.metrica === "entregas_no_prazo_perc"
          ? "Operações & Logística"
          : "Comercial / Licitações";

    onSaveGoal({
      id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      titulo: goalForm.titulo.trim() || metaDef.label,
      periodo: goalForm.periodo,
      competencia: goalForm.competencia.trim() || overview.competenciaAtual,
      metrica: goalForm.metrica,
      area,
      valorMeta: Number(goalForm.valorMeta) || 0,
      unidade: metaDef.unit,
      observacao: goalForm.observacao.trim() || undefined,
      criadoPor: currentActorName,
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    });
    setShowModal(false);
    setGoalForm((p) => ({ ...p, titulo: "", valorMeta: "", observacao: "" }));
  };

  const handleRunAiReport = async () => {
    setAnalyzingAi(true);
    setAiError(null);
    try {
      const res = await apiFetch("/api/ai/strategic-goals-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overview,
          notes: aiNotes,
        }),
      });
      const data = await safeParseApiResponse<StrategicAiAnalysisResult>(res);
      setAiReport(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Erro ao gerar análise.");
    } finally {
      setAnalyzingAi(false);
    }
  };

  return (
    <div id="strategic-goals-printable" className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5 no-print">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Compass className="w-5 h-5 text-[#0077FF]" />
            Centro de Inteligência & Metas Empresariais
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Direção executiva comparando Real, Meta e Projeção linear transparente por área ({overview.competenciaAtual}).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              printElementById("strategic-goals-printable", `Relatório Executivo — Metas ${overview.competenciaAtual}`)
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Relatório Executivo
          </button>
          {canManageGoals && (
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Nova Meta Estratégica
            </button>
          )}
        </div>
      </div>

      {/* ALERTS */}
      {atRiskGoals.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Metas em risco no período ({atRiskGoals.length}):</strong>{" "}
            {atRiskGoals
              .map((g) => `${g.goal.titulo} (${g.pct}% atingido)`)
              .join(" · ")}
          </div>
        </div>
      )}

      {/* AREA SCORECARDS (REAL VS PROJEÇÃO) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Funil de Licitações (Real)
          </span>
          <p className="text-xl font-extrabold text-slate-900 tabular-nums">
            {overview.licitacoes.vencidas} vitórias / {overview.licitacoes.disputadas} disputas
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {overview.licitacoes.analisadas} analisadas · {overview.licitacoes.identificadas} identificadas
          </p>
        </div>

        {canSeeFinance && overview.financeiro ? (
          <>
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Faturamento Real vs Meta
              </span>
              <p className="text-xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(overview.financeiro.faturamentoReal)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                Meta: {formatCurrency(overview.financeiro.metaFaturamentoMensal)} · Projeção mês:{" "}
                {formatCurrency(overview.financeiro.projecaoFaturamentoMes)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Lucro Apurado & Inadimplência
              </span>
              <p className="text-xl font-extrabold text-emerald-700 tabular-nums">
                {formatCurrency(overview.financeiro.lucroReal)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                Recebidos: {formatCurrency(overview.financeiro.recebidosReal)} · Atraso:{" "}
                {formatCurrency(overview.financeiro.inadimplenciaAtrasada)}
              </p>
            </div>
          </>
        ) : (
          <div className="md:col-span-2 bg-slate-50 rounded-xl border border-slate-200 p-4 flex items-center text-xs text-slate-500">
            Indicadores financeiros (faturamento, lucro e inadimplência) visíveis apenas para Administração e Financeiro.
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Operações & Entregas
          </span>
          <p className="text-xl font-extrabold text-slate-900 tabular-nums">
            {overview.operacoes.entregasNoPrazoPerc}% no prazo
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {overview.operacoes.estoqueBaixo} itens c/ estoque baixo · {overview.produtividade.tasksDone} tarefas feitas
          </p>
        </div>
      </div>

      {/* METAS CADASTRADAS: REAL vs META vs PROJEÇÃO */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Target className="w-4 h-4 text-[#0077FF]" /> Metas Estratégicas — Real vs. Meta vs. Projeção
          </h3>
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white font-semibold no-print"
          >
            <option value="Todos">Todos os períodos</option>
            <option value="Mensal">Mensal</option>
            <option value="Trimestral">Trimestral</option>
            <option value="Anual">Anual</option>
          </select>
        </div>

        <div className="divide-y divide-slate-100 text-xs">
          {visibleGoals.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              Nenhuma meta cadastrada. {canManageGoals ? "Clique em 'Nova Meta Estratégica' para definir alvos." : ""}
            </div>
          ) : (
            visibleGoals.map(({ goal, realValue, pct, projection, inRisk }) => (
              <div key={goal.id} className="p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-extrabold text-slate-900">
                      {goal.titulo} ({goal.periodo} · {goal.competencia})
                    </p>
                    <p className="text-[11px] text-slate-500">{goal.area}</p>
                  </div>
                  <div className="flex items-center gap-4 tabular-nums">
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Real</span>
                      <strong className="text-slate-900">{formatMetricValue(realValue, goal.unidade)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Meta</span>
                      <strong className="text-slate-900">{formatMetricValue(goal.valorMeta, goal.unidade)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Projeção</span>
                      <strong className="text-[#0062D6]">{formatMetricValue(projection, goal.unidade)}</strong>
                    </div>
                    <span
                      className={`font-extrabold ${
                        inRisk ? "text-rose-700" : pct >= 100 ? "text-emerald-700" : "text-slate-800"
                      }`}
                    >
                      {pct}%
                    </span>
                    {canManageGoals && (
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer no-print"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      inRisk ? "bg-rose-500" : pct >= 100 ? "bg-emerald-600" : "bg-[#0077FF]"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* AI STRATEGIC ANALYSIS PANEL */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0077FF]" /> Análise Executiva Baseada nos Dados Reais (IA)
            </h3>
            <p className="text-[11px] text-slate-500">
              Toda recomendação cita explicitamente os números e desvios reais apurados neste painel.
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <input
              type="text"
              value={aiNotes}
              onChange={(e) => setAiNotes(e.target.value)}
              placeholder="Foco opcional da análise (ex: margem, entregas, metas)..."
              className="px-3 py-2 rounded-lg border border-slate-200 w-64"
            />
            <button
              type="button"
              disabled={analyzingAi}
              onClick={() => void handleRunAiReport()}
              className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {analyzingAi ? "Analisando Dados..." : "Gerar Análise Estratégica"}
            </button>
          </div>
        </div>

        {aiError && (
          <p className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{aiError}</p>
        )}

        {aiReport && (
          <div className="space-y-4 pt-2 border-t border-slate-100">
            <p className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 leading-relaxed">
              {aiReport.resumoExecutivo}
            </p>
            {aiReport.analiseDesvios.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {aiReport.analiseDesvios.map((d, i) => (
                  <div key={i} className="p-3 rounded-lg border border-slate-200 space-y-1">
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>{d.indicador}</span>
                      <span className="tabular-nums text-[#0062D6]">{d.desvio}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      Real: {d.real} · Meta: {d.meta}
                    </p>
                    <p className="text-slate-700">{d.explicacaoBaseadaEmDados}</p>
                  </div>
                ))}
              </div>
            )}
            {aiReport.recomendacoes.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-[#0077FF]" /> Recomendações Fundamentadas
                </h4>
                {aiReport.recomendacoes.map((rec, i) => (
                  <div key={i} className="p-3 rounded-lg bg-blue-50/50 border border-blue-200 space-y-1">
                    <p className="font-bold text-slate-900">
                      [{rec.area}] {rec.acao}
                    </p>
                    <p className="text-slate-700">
                      <strong>Base real:</strong> {rec.dadosQueFundamentam}
                    </p>
                    <p className="text-slate-600">
                      <strong>Impacto esperado:</strong> {rec.impactoEsperado}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL NOVA META */}
      {showModal && canManageGoals && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSaveGoal}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Definir Meta Estratégica</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Indicador / Métrica *</label>
                <select
                  value={goalForm.metrica}
                  onChange={(e) =>
                    setGoalForm((p) => ({
                      ...p,
                      metrica: e.target.value as StrategicGoalMetricKey,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {Object.entries(METRIC_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Período</label>
                  <select
                    value={goalForm.periodo}
                    onChange={(e) =>
                      setGoalForm((p) => ({
                        ...p,
                        periodo: e.target.value as StrategicGoalPeriod,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Mensal">Mensal</option>
                    <option value="Trimestral">Trimestral</option>
                    <option value="Anual">Anual</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Competência</label>
                  <input
                    type="text"
                    value={goalForm.competencia}
                    onChange={(e) => setGoalForm((p) => ({ ...p, competencia: e.target.value }))}
                    placeholder="Ex: 2026-12"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Título da Meta</label>
                <input
                  type="text"
                  value={goalForm.titulo}
                  onChange={(e) => setGoalForm((p) => ({ ...p, titulo: e.target.value }))}
                  placeholder={METRIC_LABELS[goalForm.metrica].label}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Valor Alvo ({METRIC_LABELS[goalForm.metrica].unit}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={goalForm.valorMeta}
                  onChange={(e) => setGoalForm((p) => ({ ...p, valorMeta: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Meta
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
