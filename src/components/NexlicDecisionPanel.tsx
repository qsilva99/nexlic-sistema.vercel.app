import { useEffect, useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Lock,
  Printer,
  RefreshCw,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { ROLE_LABELS, formatCurrency, formatDate } from "../data/seed";
import { printElementById } from "../lib/printArea";
import {
  DEFAULT_DECISION_WEIGHTS,
  evaluateTenderDecision,
  normalizeDecisionWeights,
} from "../lib/nexlicDecision";
import type { PriceBankDataset } from "../lib/priceBank";
import type {
  ActiveRole,
  ArpContract,
  BankAccountPJ,
  CompanyProfile,
  ComplianceDoc,
  DecisionAssessment,
  DecisionChecklistRow,
  DecisionHumanChoice,
  DecisionHumanHistoryEntry,
  DecisionVerdict,
  DecisionWeights,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  OfferAnalysisRecord,
  PortalFee,
  Supplier,
  Tender,
} from "../types";
import { BrandLogo } from "./BrandLogo";

interface NexlicDecisionPanelProps {
  activeRole: ActiveRole;
  currentUserName: string;
  company: CompanyProfile;
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  arpContracts: ArpContract[];
  financialRecords: FinancialRecord[];
  bankAccounts: BankAccountPJ[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  offerAnalyses?: OfferAnalysisRecord[];
  priceBank?: PriceBankDataset;
  onSaveDecisionWeights?: (weights: DecisionWeights) => void;
  onSaveTenderDecisionAssessment?: (
    tenderId: string,
    assessment: DecisionAssessment,
    humanEntry?: DecisionHumanHistoryEntry
  ) => void;
  onNavigateToTender?: (tenderId: string) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

const VERDICT_STYLES: Record<
  DecisionVerdict,
  { bg: string; border: string; badge: string; text: string }
> = {
  "PARTICIPAÇÃO FAVORÁVEL": {
    bg: "bg-emerald-50",
    border: "border-emerald-300",
    badge: "bg-emerald-700 text-white",
    text: "text-emerald-900",
  },
  "PARTICIPAÇÃO FAVORÁVEL COM PENDÊNCIAS": {
    bg: "bg-sky-50",
    border: "border-sky-300",
    badge: "bg-[#0077FF] text-white",
    text: "text-sky-950",
  },
  "PARTICIPAÇÃO DE ALTO RISCO": {
    bg: "bg-amber-50",
    border: "border-amber-300",
    badge: "bg-amber-600 text-white",
    text: "text-amber-950",
  },
  "PARTICIPAÇÃO NÃO RECOMENDADA": {
    bg: "bg-rose-50",
    border: "border-rose-300",
    badge: "bg-rose-700 text-white",
    text: "text-rose-950",
  },
};

const SEVERITY_BADGE: Record<"baixa" | "media" | "alta" | "critica", string> = {
  baixa: "bg-slate-100 text-slate-700 border-slate-200",
  media: "bg-amber-50 text-amber-800 border-amber-200",
  alta: "bg-orange-50 text-orange-800 border-orange-300",
  critica: "bg-rose-100 text-rose-900 border-rose-300 font-extrabold",
};

export function NexlicDecisionPanel({
  activeRole,
  currentUserName,
  company,
  tenders,
  complianceDocs,
  suppliers,
  inventory,
  arpContracts,
  financialRecords,
  bankAccounts,
  globalParams,
  portalFees,
  offerAnalyses = [],
  priceBank,
  onSaveDecisionWeights,
  onSaveTenderDecisionAssessment,
  onNavigateToTender,
  onNotifyToast,
}: NexlicDecisionPanelProps) {
  const isAdmin = activeRole === "admin";
  const isTecnico = activeRole === "tecnico";

  const [selectedTenderId, setSelectedTenderId] = useState<string>(tenders[0]?.id || "");
  const [recalcTick, setRecalcTick] = useState(0);
  const [showWeightsEditor, setShowWeightsEditor] = useState(false);
  const [weightsDraft, setWeightsDraft] = useState<DecisionWeights>(() =>
    normalizeDecisionWeights(globalParams.decisionWeights)
  );
  const [humanChoice, setHumanChoice] = useState<DecisionHumanChoice>("Participar");
  const [humanJustification, setHumanJustification] = useState("");
  const [checklistDraft, setChecklistDraft] = useState<DecisionChecklistRow[] | null>(null);

  useEffect(() => {
    if (!selectedTenderId && tenders[0]?.id) {
      setSelectedTenderId(tenders[0].id);
    } else if (selectedTenderId && !tenders.some((t) => t.id === selectedTenderId)) {
      setSelectedTenderId(tenders[0]?.id || "");
    }
  }, [tenders, selectedTenderId]);

  useEffect(() => {
    setWeightsDraft(normalizeDecisionWeights(globalParams.decisionWeights));
  }, [globalParams.decisionWeights]);

  const selectedTender = useMemo(
    () => tenders.find((t) => t.id === selectedTenderId) || tenders[0] || null,
    [tenders, selectedTenderId]
  );

  const assessment = useMemo<DecisionAssessment | null>(() => {
    if (!selectedTender) return null;
    void recalcTick;
    return evaluateTenderDecision({
      tender: selectedTender,
      activeRole,
      company,
      complianceDocs,
      suppliers,
      inventory,
      arpContracts,
      financialRecords,
      bankAccounts,
      globalParams,
      portalFees,
      allTenders: tenders,
      priceBankRecords: priceBank?.records || [],
      offerAnalyses,
      weights: globalParams.decisionWeights,
    });
  }, [
    selectedTender,
    recalcTick,
    activeRole,
    company,
    complianceDocs,
    suppliers,
    inventory,
    arpContracts,
    financialRecords,
    bankAccounts,
    globalParams,
    portalFees,
    tenders,
    priceBank,
    offerAnalyses,
  ]);

  useEffect(() => {
    setChecklistDraft(assessment ? assessment.checklist : null);
    if (selectedTender?.decisionAssessment?.decisaoHumanaAtual) {
      setHumanChoice(selectedTender.decisionAssessment.decisaoHumanaAtual.decisao);
    } else {
      setHumanChoice("Participar");
    }
    setHumanJustification("");
  }, [selectedTender?.id, assessment]);

  const activeWeightsSum =
    weightsDraft.tecnica +
    weightsDraft.financeira +
    weightsDraft.documentacao +
    weightsDraft.fornecimento +
    weightsDraft.prazoLogistica +
    weightsDraft.riscos;

  const handleSaveWeights = () => {
    if (!isAdmin || !onSaveDecisionWeights) return;
    const normalized = normalizeDecisionWeights(weightsDraft);
    setWeightsDraft(normalized);
    onSaveDecisionWeights(normalized);
    setShowWeightsEditor(false);
    setRecalcTick((c) => c + 1);
    onNotifyToast?.("Pesos do motor NEXLIC Decisão salvos e normalizados para 100%.", "success");
  };

  const handleChecklistChange = (
    rowId: string,
    patch: Partial<DecisionChecklistRow>
  ) => {
    if (!assessment || !selectedTender) return;
    const base = checklistDraft || assessment.checklist;
    const nextChecklist = base.map((row) =>
      row.id === rowId ? { ...row, ...patch } : row
    );
    setChecklistDraft(nextChecklist);
    onSaveTenderDecisionAssessment?.(selectedTender.id, {
      ...assessment,
      checklist: nextChecklist,
    });
  };

  const handleSaveHumanDecision = () => {
    if (!assessment || !selectedTender) return;
    const cleanJust = humanJustification.trim();
    if (cleanJust.length < 5) {
      onNotifyToast?.("Informe uma justificativa objetiva (mínimo 5 caracteres).", "error");
      return;
    }

    const entry: DecisionHumanHistoryEntry = {
      id: `dec-hum-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      decisao: humanChoice,
      usuario: currentUserName,
      role: activeRole,
      dataHora: new Date().toISOString(),
      justificativa: cleanJust,
      vereditoCalculado: assessment.veredito,
      scoreCalculado: assessment.scoreTotal,
      confiancaPerc: assessment.confiancaPerc,
    };

    const nextAssessment: DecisionAssessment = {
      ...assessment,
      checklist: checklistDraft || assessment.checklist,
      decisaoHumanaAtual: entry,
      historicoDecisoesHumanas: [
        entry,
        ...(assessment.historicoDecisoesHumanas || []),
      ],
    };

    onSaveTenderDecisionAssessment?.(selectedTender.id, nextAssessment, entry);
    setHumanJustification("");
    onNotifyToast?.(`Decisão humana "${humanChoice}" registrada na auditoria da licitação.`, "success");
  };

  if (tenders.length === 0 || !selectedTender || !assessment) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
        <Scale className="w-8 h-8 text-[#0077FF] mx-auto" />
        <h3 className="text-base font-extrabold text-slate-900">
          Nenhuma licitação cadastrada para avaliação
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Importe uma oportunidade do Radar PNCP ou cadastre um edital no Analisador para gerar a
          avaliação técnica, documental e financeira do NEXLIC Decisão.
        </p>
      </div>
    );
  }

  const verdictStyle = VERDICT_STYLES[assessment.veredito];
  const currentChecklist = checklistDraft || assessment.checklist;

  return (
    <div id="nexlic-decision-printable" className="space-y-6">
      {/* CABEÇALHO DE CONTROLE & SELETOR DE LICITAÇÃO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Scale className="w-5 h-5 text-[#0077FF]" />
              NEXLIC Decisão — Análise Cruzada de Participação
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pontuação estritamente baseada em evidências reais (zero pontos gratuitos para dados
              ausentes). Impedimentos legais nunca são ignorados.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowWeightsEditor((p) => !p)}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#0077FF]" />
                Configurar Pesos
              </button>
            )}
            <button
              type="button"
              onClick={() => setRecalcTick((c) => c + 1)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#0077FF]" />
              Recalcular
            </button>
            <button
              type="button"
              onClick={() =>
                printElementById(
                  "nexlic-decision-printable",
                  `NEXLIC Decisão — ${selectedTender.numeroPregao}`
                )
              }
              className="px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#00D4AA]" />
              Gerar Relatório Executivo (PDF)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-end text-xs">
          <div className="lg:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">
              Licitação em Avaliação
            </label>
            <select
              value={selectedTender.id}
              onChange={(e) => setSelectedTenderId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-900"
            >
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} — {t.orgao} ({t.status})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                Sessão / Portal
              </span>
              <span className="font-bold text-slate-800">
                {selectedTender.dataSessao ? formatDate(selectedTender.dataSessao) : "Sem data"} ·{" "}
                {selectedTender.portal}
              </span>
            </div>
            {onNavigateToTender && (
              <button
                type="button"
                onClick={() => onNavigateToTender(selectedTender.id)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-[#005FCC] font-bold cursor-pointer hover:bg-blue-100 shrink-0"
              >
                Abrir Análise
              </button>
            )}
          </div>
        </div>

        {/* CONFIGURAÇÃO DE PESOS (ADMIN) */}
        {isAdmin && showWeightsEditor && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-slate-900">
                Pesos das Dimensões (Total atual: {activeWeightsSum.toFixed(1)}% — normalizado para 100%)
              </span>
              <button
                type="button"
                onClick={() => setWeightsDraft({ ...DEFAULT_DECISION_WEIGHTS })}
                className="text-[#0077FF] font-bold hover:underline cursor-pointer"
              >
                Restaurar Padrão
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {(
                [
                  ["tecnica", "Técnica"],
                  ["financeira", "Financeira"],
                  ["documentacao", "Documentação"],
                  ["fornecimento", "Fornecimento"],
                  ["prazoLogistica", "Prazo / Logística"],
                  ["riscos", "Riscos"],
                ] as Array<[keyof DecisionWeights, string]>
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    {label} (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={weightsDraft[key]}
                    onChange={(e) =>
                      setWeightsDraft((prev) => ({
                        ...prev,
                        [key]: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWeightsEditor(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveWeights}
                className="px-4 py-1.5 rounded-lg bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Pesos
              </button>
            </div>
          </div>
        )}
      </div>

      {/* BANNER DO VEREDITO */}
      <div
        className={`rounded-2xl border p-5 space-y-4 ${verdictStyle.bg} ${verdictStyle.border}`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <span
              className={`inline-block px-3 py-1 rounded-lg text-xs font-extrabold tracking-wide ${verdictStyle.badge}`}
            >
              {assessment.veredito}
            </span>
            <h3 className={`text-lg font-extrabold ${verdictStyle.text}`}>
              {selectedTender.numeroPregao} — {selectedTender.orgao}
            </h3>
            <p className="text-xs text-slate-700 line-clamp-2">{selectedTender.objeto}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="bg-white/90 px-4 py-3 rounded-xl border border-slate-200 text-center min-w-[120px]">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Score Real
              </span>
              <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {assessment.scoreTotal.toFixed(1)}
                <span className="text-xs text-slate-500 font-semibold">/100</span>
              </span>
            </div>
            <div className="bg-white/90 px-4 py-3 rounded-xl border border-slate-200 text-center min-w-[120px]">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Confiança dos Dados
              </span>
              <span className="text-2xl font-extrabold text-[#0077FF] tabular-nums">
                {assessment.confiancaPerc}%
              </span>
            </div>
          </div>
        </div>

        {assessment.impedimentosLegais.length > 0 && (
          <div className="p-3.5 rounded-xl bg-rose-100 border border-rose-300 text-rose-950 text-xs space-y-1">
            <p className="font-extrabold flex items-center gap-1.5">
              <AlertOctagon className="w-4 h-4 text-rose-700 shrink-0" />
              Impedimentos Legais / Bloqueios Críticos Identificados (não podem ser sobrepostos):
            </p>
            <ul className="list-disc pl-5 space-y-0.5 font-semibold">
              {assessment.impedimentosLegais.map((imp, idx) => (
                <li key={idx}>{imp}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 6 DIMENSÕES COM EVIDÊNCIAS E LACUNAS */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 print:grid-cols-2">
        {assessment.dimensoes.map((dim) => {
          const perc = dim.maxPontos > 0 ? Math.round((dim.scoreObtido / dim.maxPontos) * 100) : 0;
          return (
            <div
              key={dim.key}
              className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-xs font-extrabold text-slate-900">{dim.label}</h4>
                  <p className="text-[11px] text-slate-500">Peso: {dim.peso.toFixed(0)}%</p>
                </div>
                <div className="text-right">
                  <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {dim.scoreObtido.toFixed(1)} / {dim.maxPontos.toFixed(1)}
                  </span>
                  {dim.impedimentoLegal && (
                    <span className="block text-[10px] font-extrabold text-rose-700 uppercase">
                      Impedimento
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    dim.impedimentoLegal
                      ? "bg-rose-600"
                      : perc >= 70
                        ? "bg-emerald-600"
                        : perc >= 40
                          ? "bg-[#0077FF]"
                          : "bg-amber-500"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, perc))}%` }}
                />
              </div>

              {dim.evidencias.length > 0 && (
                <div className="space-y-1 text-[11px] text-emerald-900 bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5">
                  <p className="font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" /> Evidências:
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {dim.evidencias.map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                </div>
              )}

              {dim.lacunas.length > 0 && (
                <div className="space-y-1 text-[11px] text-amber-950 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                  <p className="font-bold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    Lacunas (0 pts onde ausente):
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {dim.lacunas.map((lac, i) => (
                      <li key={i}>{lac}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* VIABILIDADE FINANCEIRA POR ITEM & CENÁRIOS (RBAC TÉCNICO PROTEGIDO) */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Viabilidade Financeira por Item &amp; 3 Cenários de Disputa
            </h3>
            <p className="text-[11px] text-slate-500">
              Cálculos do motor de precificação (`pricingEngine`) sem valores fictícios.
            </p>
          </div>
          {isTecnico && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
              <Lock className="w-3.5 h-3.5" /> Custos, impostos e lucros ocultos no perfil Técnico
            </span>
          )}
        </div>

        {isTecnico ? (
          <div className="p-6 text-xs text-slate-600 flex items-center gap-3 bg-slate-50/70">
            <Lock className="w-5 h-5 text-slate-400 shrink-0" />
            <div>
              <p className="font-bold text-slate-800">
                Acesso financeiro restrito aos perfis Financeiro e Administrador
              </p>
              <p>
                A tabela detalhada de custo de aquisição, imposto, margem e lucro dos cenários
                Conservador / Competitivo / Agressivo é ocultada automaticamente para seu perfil.
              </p>
            </div>
          </div>
        ) : assessment.itensFinanceiros.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 text-center">
            Nenhum item cadastrado nesta licitação.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="p-3 font-bold">Item</th>
                  <th className="p-3 font-bold text-right">Qtd</th>
                  <th className="p-3 font-bold text-right">Ref. Edital</th>
                  <th className="p-3 font-bold text-right">Custo + Frete</th>
                  <th className="p-3 font-bold text-right">Imposto</th>
                  <th className="p-3 font-bold text-right">Piso Break-Even</th>
                  <th className="p-3 font-bold">Cenário Conservador</th>
                  <th className="p-3 font-bold">Cenário Competitivo</th>
                  <th className="p-3 font-bold">Cenário Agressivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {assessment.itensFinanceiros.map((row) => {
                  const scCons = row.cenarios.find((c) => c.id === "conservador");
                  const scComp = row.cenarios.find((c) => c.id === "competitivo");
                  const scAggr = row.cenarios.find((c) => c.id === "agressivo");
                  return (
                    <tr
                      key={row.itemId}
                      className={row.inviavel ? "bg-rose-50/60" : "hover:bg-slate-50"}
                    >
                      <td className="p-3 max-w-[230px]">
                        <p className="font-bold text-slate-900">
                          #{row.numero} · {row.descricao.slice(0, 75)}
                        </p>
                        {!row.possuiDadosFinanceiros && (
                          <span className="text-[10px] font-bold text-amber-700">
                            Custo não cotado (0 pts)
                          </span>
                        )}
                        {row.inviavel && (
                          <span className="text-[10px] font-extrabold text-rose-700 block">
                            Inviável / Margem negativa ou acima do teto
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap">
                        {row.qtd} {row.unidade}
                      </td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap font-semibold">
                        {row.valorRef > 0 ? formatCurrency(row.valorRef) : "n/d"}
                      </td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap">
                        {row.possuiDadosFinanceiros
                          ? formatCurrency(row.custoAquisicaoUnitario + row.freteUnitario)
                          : "—"}
                      </td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap">
                        {row.impostoPerc.toFixed(1)}%
                        {row.impostoEstimado && (
                          <span className="block text-[10px] text-amber-700 font-semibold">
                            Estimado (padrão)
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right tabular-nums font-bold whitespace-nowrap">
                        {row.possuiDadosFinanceiros
                          ? formatCurrency(row.lanceMinimoAceitavel)
                          : "—"}
                      </td>
                      {[scCons, scComp, scAggr].map((sc, idx) => (
                        <td key={idx} className="p-3 tabular-nums whitespace-nowrap">
                          {row.possuiDadosFinanceiros && sc ? (
                            <div>
                              <span className="font-bold text-slate-900 block">
                                {formatCurrency(sc.precoUnitario)}
                              </span>
                              <span
                                className={`text-[10px] font-semibold ${
                                  sc.lucroTotal <= 0
                                    ? "text-rose-700"
                                    : sc.acimaDoEdital
                                      ? "text-amber-700"
                                      : "text-emerald-700"
                                }`}
                              >
                                {sc.margemPerc.toFixed(1)}% · Lucro {formatCurrency(sc.lucroTotal)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MATRIZ DE RISCOS */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            Matriz de Riscos ({assessment.matrizRiscos.length})
          </h3>
        </div>
        {assessment.matrizRiscos.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">
            Nenhum risco crítico ou moderado identificado com os dados atuais.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <tr>
                  <th className="p-3 font-bold">Risco / Categoria</th>
                  <th className="p-3 font-bold">Severidade</th>
                  <th className="p-3 font-bold">Evidência Citada</th>
                  <th className="p-3 font-bold">Plano de Ação</th>
                  <th className="p-3 font-bold">Responsável &amp; Prazo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {assessment.matrizRiscos.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="p-3 align-top max-w-[200px]">
                      <p className="font-bold text-slate-900">{r.risco}</p>
                      <p className="text-[11px] text-slate-500">{r.categoria}</p>
                    </td>
                    <td className="p-3 align-top whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] uppercase ${
                          SEVERITY_BADGE[r.severidade]
                        }`}
                      >
                        {r.severidade}
                      </span>
                    </td>
                    <td className="p-3 align-top max-w-[260px] text-slate-700">{r.evidencia}</td>
                    <td className="p-3 align-top max-w-[240px] text-slate-700">{r.planoAcao}</td>
                    <td className="p-3 align-top whitespace-nowrap text-slate-700">
                      <p className="font-semibold">{r.responsavel}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">{r.prazo}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CHECKLIST DE AÇÃO EDITÁVEL POR LICITAÇÃO */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#0077FF]" />
            Checklist de Ação da Licitação ({currentChecklist.filter((c) => c.concluido).length}/
            {currentChecklist.length} concluído)
          </h3>
        </div>
        {currentChecklist.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">
            Nenhuma pendência específica gerada para este processo.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {currentChecklist.map((row) => (
              <div
                key={row.id}
                className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center text-xs"
              >
                <label className="lg:col-span-5 flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={row.concluido}
                    onChange={(e) =>
                      handleChecklistChange(row.id, { concluido: e.target.checked })
                    }
                    className="mt-0.5 rounded border-slate-300 text-[#0077FF]"
                  />
                  <div>
                    <p
                      className={`font-bold ${
                        row.concluido ? "line-through text-slate-400" : "text-slate-900"
                      }`}
                    >
                      {row.titulo}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {row.categoria} · {row.pendencia}
                    </p>
                  </div>
                </label>

                <div className="lg:col-span-2">
                  <input
                    type="text"
                    value={row.responsavel}
                    onChange={(e) =>
                      handleChecklistChange(row.id, { responsavel: e.target.value })
                    }
                    placeholder="Responsável"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>

                <div className="lg:col-span-2">
                  <input
                    type="date"
                    value={row.prazo.slice(0, 10)}
                    onChange={(e) =>
                      handleChecklistChange(row.id, { prazo: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
                  />
                </div>

                <div className="lg:col-span-3">
                  <input
                    type="text"
                    value={row.observacoes}
                    onChange={(e) =>
                      handleChecklistChange(row.id, { observacoes: e.target.value })
                    }
                    placeholder="Observações / anexo..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* DECISÃO HUMANA COM AUDITORIA & HISTÓRICO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#0077FF]" />
              Registro de Decisão Humana (Governança &amp; Auditoria)
            </h3>
            <p className="text-[11px] text-slate-500">
              A palavra final é sempre da equipe. Registre a deliberação com justificativa para
              histórico auditável.
            </p>
          </div>
          {assessment.decisaoHumanaAtual && (
            <span className="px-3 py-1 rounded-lg bg-[#041128] text-white text-xs font-bold">
              Atual: {assessment.decisaoHumanaAtual.decisao}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              "Participar",
              "Não participar",
              "Aguardar resolução de pendências",
            ] as DecisionHumanChoice[]
          ).map((choice) => (
            <button
              key={choice}
              type="button"
              onClick={() => setHumanChoice(choice)}
              className={`px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer transition inline-flex items-center gap-1.5 ${
                humanChoice === choice
                  ? choice === "Participar"
                    ? "bg-emerald-700 border-emerald-700 text-white"
                    : choice === "Não participar"
                      ? "bg-rose-700 border-rose-700 text-white"
                      : "bg-amber-600 border-amber-600 text-white"
                  : "bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {choice === "Participar" && <CheckCircle2 className="w-3.5 h-3.5" />}
              {choice === "Não participar" && <XCircle className="w-3.5 h-3.5" />}
              {choice === "Aguardar resolução de pendências" && (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              {choice}
            </button>
          ))}
        </div>

        <div className="space-y-2 text-xs">
          <label className="block font-bold text-slate-700">
            Justificativa da Decisão (obrigatória para auditoria)
          </label>
          <textarea
            rows={2}
            value={humanJustification}
            onChange={(e) => setHumanJustification(e.target.value)}
            placeholder="Ex: Aprovado participar com cenário competitivo nos itens 1 e 3 após confirmação de certidão..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveHumanDecision}
              className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
            >
              Registrar Decisão Auditável
            </button>
          </div>
        </div>

        {assessment.historicoDecisoesHumanas.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-xs font-bold text-slate-700">
              Histórico de Deliberações ({assessment.historicoDecisoesHumanas.length})
            </p>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {assessment.historicoDecisoesHumanas.map((h) => (
                <div
                  key={h.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <p className="font-bold text-slate-900">
                      {h.decisao}{" "}
                      <span className="font-normal text-slate-500">
                        · por {h.usuario} ({ROLE_LABELS[h.role].title})
                      </span>
                    </p>
                    <p className="text-slate-700">{h.justificativa}</p>
                  </div>
                  <div className="text-right text-[11px] text-slate-500 shrink-0 tabular-nums">
                    <p>{new Date(h.dataHora).toLocaleString("pt-BR")}</p>
                    <p>
                      Score {h.scoreCalculado.toFixed(1)} · Confiança {h.confiancaPerc}%
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* VISÃO DE IMPRESSÃO EXECUTIVA (PDF) COM AVISO LEGAL EXPLÍCITO */}
      <div className="hidden print:block bg-white text-slate-900 p-6 space-y-4 border-t border-slate-300">
        <div className="flex items-center justify-between border-b border-slate-300 pb-4">
          <BrandLogo
            logoUrl={company.logoUrl}
            companyName={company.nomeFantasia || company.razaoSocial}
            surface="light"
          />
          <div className="text-right text-xs">
            <p className="font-extrabold">{company.razaoSocial}</p>
            <p>CNPJ: {company.cnpj}</p>
            <p>
              Relatório NEXLIC Decisão · {new Date().toLocaleString("pt-BR")} · Perfil{" "}
              {ROLE_LABELS[activeRole].title}
            </p>
          </div>
        </div>

        <div className="space-y-1 text-xs">
          <p className="font-extrabold text-sm">
            Veredito Técnico-Operacional: {assessment.veredito} ({assessment.scoreTotal.toFixed(1)}
            /100 · Confiança {assessment.confiancaPerc}%)
          </p>
          <p>
            Processo: {selectedTender.numeroPregao} — {selectedTender.orgao}
          </p>
        </div>

        {assessment.historicoDecisoesHumanas.length > 0 && (
          <div className="text-xs space-y-1">
            <p className="font-bold">Deliberação Humana Registrada:</p>
            {assessment.historicoDecisoesHumanas.slice(0, 3).map((h) => (
              <p key={`pr-${h.id}`}>
                • {h.decisao} ({new Date(h.dataHora).toLocaleString("pt-BR")} por {h.usuario}):{" "}
                {h.justificativa}
              </p>
            ))}
          </div>
        )}

        <div className="p-3 border border-slate-400 rounded-lg text-[11px] font-semibold">
          AVISO LEGAL: Este relatório é uma análise técnico-operacional de apoio à decisão baseada
          exclusivamente nos dados cadastrados no NEXLIC e NÃO constitui parecer jurídico
          definitivo.
        </div>
      </div>
    </div>
  );
}
