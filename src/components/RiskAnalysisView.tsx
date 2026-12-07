import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ClipboardPlus,
  Download,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { getPortalFeeConfig } from "../data/seed";
import { exportRiskReportAsDocxBlob } from "../lib/docxExport";
import { evaluateTenderFourPillarRisk } from "../lib/riskEngine";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  CompanyProfile,
  ComplianceDoc,
  CoreTask,
  GlobalParams,
  InventoryItem,
  OfferAnalysisRecord,
  PortalFee,
  Tender,
  TenderRiskAssessment,
} from "../types";

interface RiskAnalysisViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  company: CompanyProfile;
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  inventory: InventoryItem[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  offerAnalyses: OfferAnalysisRecord[];
  savedAssessments: TenderRiskAssessment[];
  onSaveAssessment: (assessment: TenderRiskAssessment) => void;
  onCreateTask: (
    task: Omit<CoreTask, "id" | "criadoEm" | "atualizadoEm" | "comentarios" | "anexos" | "historico">
  ) => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function RiskAnalysisView({
  activeRole,
  currentActorName,
  company,
  tenders,
  complianceDocs,
  inventory,
  globalParams,
  portalFees,
  offerAnalyses,
  savedAssessments,
  onSaveAssessment,
  onCreateTask,
  apiFetch,
  onNotifyToast,
}: RiskAnalysisViewProps) {
  const [selectedTenderId, setSelectedTenderId] = useState<string>(tenders[0]?.id || "");
  const [aiLoading, setAiLoading] = useState(false);

  const activeTender = useMemo(
    () => tenders.find((t) => t.id === selectedTenderId) || tenders[0] || null,
    [selectedTenderId, tenders]
  );

  const computedAssessment = useMemo(() => {
    if (!activeTender) return null;
    const saved = savedAssessments.find((a) => a.licitacaoId === activeTender.id);
    const linkedOffer = offerAnalyses.find((a) => a.importedTenderId === activeTender.id);
    const portalFeeConfig = getPortalFeeConfig(activeTender.portal, portalFees);
    const fresh = evaluateTenderFourPillarRisk({
      tender: activeTender,
      company,
      complianceDocs,
      inventory,
      globalParams,
      portalFeeConfig,
      activeRole,
      actorName: currentActorName,
      offerAnalysis: linkedOffer,
    });
    if (saved) {
      return {
        ...fresh,
        iaObservacoes: saved.iaObservacoes,
        iaClausulasAtencao: saved.iaClausulasAtencao,
        iaFaltamDados: saved.iaFaltamDados,
      };
    }
    return fresh;
  }, [
    activeRole,
    activeTender,
    company,
    complianceDocs,
    currentActorName,
    globalParams,
    inventory,
    offerAnalyses,
    portalFees,
    savedAssessments,
  ]);

  const handlePersistAssessment = () => {
    if (!computedAssessment) return;
    onSaveAssessment(computedAssessment);
    onNotifyToast("Diagnóstico de risco 4 pilares salvo no histórico do processo!");
  };

  const handleRunAiReview = async () => {
    if (!activeTender || !computedAssessment) return;
    setAiLoading(true);
    try {
      const linkedOffer = offerAnalyses.find((a) => a.importedTenderId === activeTender.id);
      const res = await apiFetch("/api/ai/risk-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tender: {
            numeroPregao: activeTender.numeroPregao,
            orgao: activeTender.orgao,
            portal: activeTender.portal,
            objeto: activeTender.objeto,
            valorEstimado: activeTender.valorEstimado,
            dataSessao: activeTender.dataSessao,
            riscos: activeTender.riscos,
            exigenciasEdital: activeTender.exigenciasEdital,
          },
          offerSummary: linkedOffer
            ? {
                clausulasRestritivas: linkedOffer.clausulasRestritivas,
                multasPenalidades: linkedOffer.multasPenalidades,
                camposIncertos: linkedOffer.camposIncertos,
              }
            : null,
          deterministicPillars: computedAssessment.pilares,
        }),
      });
      const parsed = await safeParseApiResponse<{
        resumoIa?: string;
        clausulasAtencao?: string[];
        dadosAusentes?: string[];
        error?: string;
      }>(res);
      if (parsed.error) {
        throw new Error(parsed.error);
      }
      const next: TenderRiskAssessment = {
        ...computedAssessment,
        iaObservacoes: parsed.resumoIa || "Revisão por IA concluída.",
        iaClausulasAtencao: parsed.clausulasAtencao || [],
        iaFaltamDados: parsed.dadosAusentes || [],
        calculadoEm: new Date().toISOString(),
        atualizadoPor: currentActorName,
      };
      onSaveAssessment(next);
      onNotifyToast("Parecer profundo de risco por IA salvo no processo!");
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao acionar revisão de risco com IA.",
        "error"
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleExportDocx = async () => {
    if (!computedAssessment) return;
    try {
      const blob = await exportRiskReportAsDocxBlob(computedAssessment, company);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Matriz_Riscos_${computedAssessment.numeroPregao.replace(/[^a-zA-Z0-9_-]/g, "_")}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      onNotifyToast("Relatório de Riscos .DOCX exportado!");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao gerar DOCX.", "error");
    }
  };

  const levelBadgeClass = (nivel: string) => {
    switch (nivel) {
      case "Crítico":
        return "bg-rose-100 text-rose-800 border-rose-300";
      case "Alto":
        return "bg-amber-100 text-amber-900 border-amber-300";
      case "Médio":
        return "bg-sky-100 text-sky-900 border-sky-300";
      default:
        return "bg-emerald-100 text-emerald-900 border-emerald-300";
    }
  };

  const levelBarClass = (nivel: string) => {
    switch (nivel) {
      case "Crítico":
        return "bg-rose-600";
      case "Alto":
        return "bg-amber-500";
      case "Médio":
        return "bg-[#0077FF]";
      default:
        return "bg-emerald-500";
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="bg-gradient-to-r from-[#041128] via-[#0A2048] to-[#112E63] text-white rounded-2xl p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#00D4AA] text-xs font-extrabold uppercase tracking-wider">
              <ShieldAlert className="w-4 h-4" />
              M4 — Gestão de Riscos em Licitações (4 Pilares)
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Matriz de Riscos Jurídico, Financeiro, Operacional & Documental
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Avalie exposição contratual, certidões pendentes, viabilidade de preço e prazos
              logísticos antes de assumir compromissos no portal oficial.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!computedAssessment}
              onClick={handlePersistAssessment}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4" />
              Registrar Matriz
            </button>
            <button
              type="button"
              disabled={!computedAssessment || aiLoading}
              onClick={() => void handleRunAiReview()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BrainCircuit className="w-4 h-4" />}
              {aiLoading ? "Analisando com IA..." : "Revisão IA (Gemini)"}
            </button>
            <button
              type="button"
              disabled={!computedAssessment}
              onClick={() => void handleExportDocx()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#00D4AA] hover:bg-[#00BD97] text-[#041128] text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Exportar .DOCX
            </button>
          </div>
        </div>
      </div>

      {/* TENDER SELECTOR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 max-w-xl">
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            Processo Licitatório Avaliado
          </label>
          <select
            value={activeTender?.id || ""}
            onChange={(e) => setSelectedTenderId(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          >
            {tenders.length === 0 ? (
              <option value="">Nenhuma licitação cadastrada</option>
            ) : (
              tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} — {t.orgao} ({t.portal})
                </option>
              ))
            )}
          </select>
        </div>

        {computedAssessment && (
          <div className="flex items-center gap-3">
            <div className="text-right">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Índice Global de Risco
              </span>
              <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                {computedAssessment.scoreGlobal}/100
              </span>
            </div>
            <span
              className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold uppercase ${levelBadgeClass(
                computedAssessment.nivelGeral
              )}`}
            >
              {computedAssessment.nivelGeral}
            </span>
          </div>
        )}
      </div>

      {!computedAssessment ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          Cadastre ou importe uma licitação para iniciar a matriz de riscos.
        </div>
      ) : (
        <>
          {/* EXECUTIVE SUMMARY */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {computedAssessment.nivelGeral === "Baixo" ? (
                <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <h2 className="text-sm font-extrabold text-slate-900">Síntese da Matriz</h2>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {computedAssessment.resumoExecutivo}
                </p>
              </div>
            </div>
          </div>

          {/* 4 PILLARS GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {computedAssessment.pilares.map((pillar) => (
              <div
                key={pillar.pilar}
                className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Pilar {pillar.pilar}
                    </h3>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold tabular-nums text-slate-700">
                        {pillar.score}/100
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${levelBadgeClass(
                          pillar.nivel
                        )}`}
                      >
                        {pillar.nivel}
                      </span>
                    </div>
                  </div>

                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${levelBarClass(pillar.nivel)}`}
                      style={{ width: `${Math.max(4, pillar.score)}%` }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Fatores Detectados
                    </span>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {pillar.fatoresDetectados.map((f, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#0062D6]">
                      Ações Preventivas Recomendadas
                    </span>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {pillar.recomendacoesPreventivas.map((rec, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#00A896] shrink-0 mt-0.5" />
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {pillar.exigeConferenciaHumana
                      ? "Requer conferência humana prévia"
                      : "Dentro do padrão operacional"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!activeTender) return;
                      onCreateTask({
                        licitacaoId: activeTender.id,
                        numeroPregao: activeTender.numeroPregao,
                        origem: "manual",
                        titulo: `[Risco ${pillar.pilar}] ${pillar.recomendacoesPreventivas[0] || "Revisar ponto crítico"}`,
                        descricao: pillar.fatoresDetectados.join(" | "),
                        categoria: "Mitigação de Riscos",
                        prioridade:
                          pillar.nivel === "Crítico"
                            ? "critica"
                            : pillar.nivel === "Alto"
                              ? "alta"
                              : "media",
                        status: "a fazer",
                        responsavelNome: currentActorName,
                        prazo: activeTender.dataSessao || "",
                        visivelTecnico: true,
                        criadoPor: currentActorName,
                      });
                      onNotifyToast(`Tarefa preventiva criada para Pilar ${pillar.pilar}!`);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-[#0062D6] text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition"
                  >
                    <ClipboardPlus className="w-3.5 h-3.5" />
                    Criar Tarefa
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* AI DEEP REVIEW CARD */}
          {(computedAssessment.iaObservacoes ||
            (computedAssessment.iaClausulasAtencao && computedAssessment.iaClausulasAtencao.length > 0)) && (
            <div className="bg-white rounded-2xl border-2 border-[#0077FF]/25 p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#0062D6]">
                <BrainCircuit className="w-5 h-5" />
                <h3 className="text-sm font-extrabold">Parecer Complementar da IA (Gemini)</h3>
              </div>
              {computedAssessment.iaObservacoes && (
                <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line">
                  {computedAssessment.iaObservacoes}
                </p>
              )}
              {computedAssessment.iaClausulasAtencao &&
                computedAssessment.iaClausulasAtencao.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase text-amber-800">
                      Cláusulas / Pontos que Exigem Conferência Humana
                    </span>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {computedAssessment.iaClausulasAtencao.map((c, i) => (
                        <li key={i}>• {c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              {computedAssessment.iaFaltamDados && computedAssessment.iaFaltamDados.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                  <strong>Lacunas de informação sinalizadas:</strong>{" "}
                  {computedAssessment.iaFaltamDados.join(" • ")}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
