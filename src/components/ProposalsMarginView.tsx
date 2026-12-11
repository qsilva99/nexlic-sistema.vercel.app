import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Printer,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { formatCurrency, getPortalFeeConfig } from "../data/seed";
import { exportProposalAsDocxBlob } from "../lib/docxExport";
import { getGuaranteeCostForTarget } from "../lib/financialGuarantees";
import {
  buildTenderFeasibilityMemory,
  computeTenderProfitabilityOverview,
} from "../lib/pricingEngine";
import { inferUfFromText } from "../lib/taxEngine";
import {
  DEFAULT_PROPOSAL_APPROVAL_RULE,
  canUserDecideProposalApproval,
  evaluateProposalRules,
  resolveProposalExportPermission,
  validateApprovalDecisionInput,
} from "../lib/proposalApprovals";
import {
  fetchProposalApprovalRules,
  fetchProposalApprovals,
  saveProposalApprovalRecord,
  saveProposalApprovalRule,
} from "../services/etapa1Sync";
import { publishNotificationsBatch } from "../services/notificationHub";
import { BidEstimatorPanel } from "./BidEstimatorPanel";
import { CommentThread } from "./CommentThread";
import { FeasibilityBreakdownPanel } from "./FeasibilityBreakdownPanel";
import type {
  ActiveRole,
  AuditModule,
  AuditOperation,
  CommercialProposalRecord,
  CompanyProfile,
  ComplianceDoc,
  FinancialGuarantee,
  GlobalParams,
  MarginSimulationRecord,
  PortalFee,
  ProposalApprovalRecord,
  ProposalApprovalRule,
  RbacUser,
  Tender,
} from "../types";

interface ProposalsMarginViewProps {
  activeRole: ActiveRole;
  activeEmpresaId?: string;
  currentUserId?: string;
  currentActorName: string;
  teamUsers?: RbacUser[];
  company: CompanyProfile;
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  globalParams: GlobalParams;
  portalFees: PortalFee[];
  marginSimulations: MarginSimulationRecord[];
  commercialProposals: CommercialProposalRecord[];
  financialGuarantees?: FinancialGuarantee[];
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onEmitAudit?: (
    actionTitle: string,
    description: string,
    opts?: { modulo?: AuditModule; operacao?: AuditOperation; registro_id?: string }
  ) => void;
  onSaveMarginSimulation: (sim: MarginSimulationRecord) => void;
  onDeleteMarginSimulation: (id: string) => void;
  onSaveCommercialProposal: (proposal: CommercialProposalRecord) => void;
  onDeleteCommercialProposal: (id: string) => void;
  onOpenProposalModal: (tenderId: string) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function ProposalsMarginView({
  activeRole,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  currentUserId,
  currentActorName,
  teamUsers = [],
  company,
  tenders,
  complianceDocs,
  globalParams,
  portalFees,
  marginSimulations,
  commercialProposals,
  financialGuarantees = [],
  apiFetch,
  onEmitAudit,
  onSaveMarginSimulation,
  onDeleteMarginSimulation,
  onSaveCommercialProposal,
  onDeleteCommercialProposal,
  onOpenProposalModal,
  onNotifyToast,
}: ProposalsMarginViewProps) {
  const isTecnico = activeRole === "tecnico";
  const [subTab, setSubTab] = useState<"margem" | "proposta">(isTecnico ? "proposta" : "margem");
  const [selectedTenderId, setSelectedTenderId] = useState<string>(tenders[0]?.id || "");

  // Simulator controls
  const [cenarioNome, setCenarioNome] = useState("Cenário Competitivo");
  const [simImpostoPerc, setSimImpostoPerc] = useState<number>(globalParams.defaultImposto || 6);
  const [simMargemPerc, setSimMargemPerc] = useState<number>(globalParams.defaultMargem || 15);
  const [simDespesaOpPerc, setSimDespesaOpPerc] = useState<number>(
    globalParams.custoFixoPerc || 0
  );
  const [simGarantiaValor, setSimGarantiaValor] = useState<string>("");
  const [overridePrices, setOverridePrices] = useState<Record<string, number>>({});
  const [selectedEstimatorItemId, setSelectedEstimatorItemId] = useState<string>("");

  // Proposal builder controls
  const [templateId, setTemplateId] = useState<
    "padrao-14133" | "srp-detalhada" | "servicos-tecnicos"
  >("padrao-14133");
  const [validadeDias, setValidadeDias] = useState<number>(60);
  const [prazoEntregaTexto, setPrazoEntregaTexto] = useState(
    "Até 15 (quinze) dias corridos após o recebimento da Ordem de Fornecimento / Nota de Empenho."
  );
  const [condicoesPagamentoTexto, setCondicoesPagamentoTexto] = useState(
    "Até 30 (trinta) dias após o atesto definitivo da Nota Fiscal eletrônica."
  );
  const [observacoesComplementares, setObservacoesComplementares] = useState("");
  const [exportingDocx, setExportingDocx] = useState(false);

  // Alçadas de aprovação
  const [approvalRules, setApprovalRules] = useState<ProposalApprovalRule[]>([
    { ...DEFAULT_PROPOSAL_APPROVAL_RULE, empresaId: activeEmpresaId },
  ]);
  const [proposalApprovals, setProposalApprovals] = useState<ProposalApprovalRecord[]>([]);
  const [ruleEditorOpen, setRuleEditorOpen] = useState(false);
  const [ruleForm, setRuleForm] = useState<ProposalApprovalRule>({
    ...DEFAULT_PROPOSAL_APPROVAL_RULE,
    empresaId: activeEmpresaId,
  });
  const [decisionJustificativa, setDecisionJustificativa] = useState("");
  const [savingRule, setSavingRule] = useState(false);
  const [submittingApproval, setSubmittingApproval] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchProposalApprovalRules(activeEmpresaId).then((loaded) => {
      if (!active || loaded.length === 0) return;
      setApprovalRules(loaded);
      setRuleForm(loaded[0]);
    });
    void fetchProposalApprovals(activeEmpresaId).then((loaded) => {
      if (!active) return;
      setProposalApprovals(loaded);
    });
    return () => {
      active = false;
    };
  }, [activeEmpresaId]);

  const activeTender = useMemo(
    () => tenders.find((t) => t.id === selectedTenderId) || tenders[0] || null,
    [selectedTenderId, tenders]
  );

  const portalFeeConfig = useMemo(
    () => getPortalFeeConfig(activeTender?.portal, portalFees),
    [activeTender?.portal, portalFees]
  );

  const linkedGuaranteeCost = useMemo(() => {
    if (!activeTender || isTecnico) return 0;
    return getGuaranteeCostForTarget(financialGuarantees, {
      licitacaoId: activeTender.id,
      numeroPregao: activeTender.numeroPregao,
    });
  }, [activeTender, financialGuarantees, isTecnico]);

  const effectiveGuaranteeCost =
    simGarantiaValor.trim() !== ""
      ? Math.max(0, Number(simGarantiaValor) || 0)
      : linkedGuaranteeCost;

  const profitability = useMemo(() => {
    if (!activeTender || isTecnico) return null;
    return computeTenderProfitabilityOverview(
      activeTender,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      portalFeeConfig,
      Number(globalParams.custoFixoPerc) || 0,
      overridePrices,
      simImpostoPerc,
      simMargemPerc,
      simDespesaOpPerc,
      effectiveGuaranteeCost
    );
  }, [
    activeTender,
    effectiveGuaranteeCost,
    globalParams.custoFixoPerc,
    globalParams.defaultImposto,
    globalParams.defaultMargem,
    isTecnico,
    overridePrices,
    portalFeeConfig,
    simDespesaOpPerc,
    simImpostoPerc,
    simMargemPerc,
  ]);

  const feasibilityMemory = useMemo(() => {
    if (!activeTender || isTecnico) return null;
    return buildTenderFeasibilityMemory({
      tender: activeTender,
      defaultImposto: globalParams.defaultImposto,
      defaultMargem: globalParams.defaultMargem,
      portalFeeConfig,
      custoFixoEmpresaPerc: Number(globalParams.custoFixoPerc) || 0,
      overrideUnitPrices: overridePrices,
      overrideImpostoPerc: simImpostoPerc,
      overrideMargemPerc: simMargemPerc,
      overrideDespesaOpPerc: simDespesaOpPerc,
      custoGarantiasTotal: effectiveGuaranteeCost,
    });
  }, [
    activeTender,
    effectiveGuaranteeCost,
    globalParams.custoFixoPerc,
    globalParams.defaultImposto,
    globalParams.defaultMargem,
    isTecnico,
    overridePrices,
    portalFeeConfig,
    simDespesaOpPerc,
    simImpostoPerc,
    simMargemPerc,
  ]);

  const preFlightPendencies = useMemo(() => {
    const pendencies: string[] = [];
    if (!company.cnpj?.trim()) pendencies.push("CNPJ da empresa não configurado.");
    if (!company.banco?.trim() || !company.conta?.trim()) {
      pendencies.push("Dados bancários da empresa incompletos para a proposta.");
    }
    if (!activeTender) {
      pendencies.push("Selecione uma licitação.");
      return pendencies;
    }
    if ((activeTender.itens?.length || 0) === 0) {
      pendencies.push("Licitação sem itens cadastrados.");
    }
    const missingBrand = (activeTender.itens || []).filter((i) => !i.marcaModelo?.trim()).length;
    if (missingBrand > 0) {
      pendencies.push(`${missingBrand} item(ns) sem Marca / Modelo definido.`);
    }
    if (!isTecnico && profitability) {
      const aboveEdital = profitability.itens.filter(
        (i) => i.valorRefUnitario > 0 && i.precoOfertadoUnitario > i.valorRefUnitario
      ).length;
      if (aboveEdital > 0) {
        pendencies.push(`${aboveEdital} item(ns) com preço acima do valor de referência do edital.`);
      }
      if (profitability.alertaDeficitGlobal) {
        pendencies.push("Atenção: existem itens ou cenário global deficitário.");
      }
    }
    const missingCerts = complianceDocs.filter(
      (d) => d.obrigatorioFixo && !d.arquivoNome && !d.arquivoPath && !d.arquivoDataUrl
    ).length;
    if (missingCerts > 0) {
      pendencies.push(`${missingCerts} certidão(ões) obrigatória(s) sem arquivo no Cofre.`);
    }
    return pendencies;
  }, [activeTender, company.banco, company.cnpj, company.conta, complianceDocs, isTecnico, profitability]);

  const handleSaveSimulation = () => {
    if (!activeTender || !profitability || isTecnico) return;
    onSaveMarginSimulation({
      id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      licitacaoId: activeTender.id,
      numeroPregao: activeTender.numeroPregao,
      orgao: activeTender.orgao,
      cenarioNome: cenarioNome.trim() || "Simulação Padrão",
      impostoPerc: simImpostoPerc,
      margemAlvoPerc: simMargemPerc,
      despesaOperacionalPerc: simDespesaOpPerc,
      portalFeePerc: portalFeeConfig.tipo === "percentual" ? portalFeeConfig.valor : 0,
      receitaTotal: profitability.receitaTotal,
      custoTotal: profitability.custoDiretoVariavelTotal,
      margemContribuicaoValor: profitability.margemContribuicaoValor,
      margemContribuicaoPerc: profitability.margemContribuicaoPerc,
      lucroLiquidoEstimado: profitability.lucroLiquidoTotal,
      alertaDeficit: profitability.alertaDeficitGlobal,
      itensDeficitariosCount: profitability.itensDeficitariosCount,
      criadoPor: currentActorName,
      criadoEm: new Date().toISOString(),
    });
  };

  const currentProposalId = activeTender
    ? `prop-${activeTender.id}-${templateId}`
    : "";

  const alcadaEvaluation = useMemo(() => {
    const valorTotal =
      profitability?.receitaTotal ?? Number(activeTender?.valorEstimado || 0);
    const margemLiquidaPerc =
      profitability?.margemLiquidaPerc ?? Number(globalParams.defaultMargem || 0);
    const descontoSobreEditalPerc = Number(profitability?.economiaVsEditalPerc || 0);
    return evaluateProposalRules({
      rules: approvalRules,
      valorTotal,
      margemLiquidaPerc,
      descontoSobreEditalPerc,
    });
  }, [activeTender?.valorEstimado, approvalRules, globalParams.defaultMargem, profitability]);

  const exportPermission = useMemo(() => {
    if (!activeTender) {
      return { allowed: false, status: "bloqueada" as const, blockReason: "Selecione uma licitação." };
    }
    return resolveProposalExportPermission({
      evaluation: alcadaEvaluation,
      approvals: proposalApprovals,
      licitacaoId: activeTender.id,
      propostaId: currentProposalId,
    });
  }, [activeTender, alcadaEvaluation, currentProposalId, proposalApprovals]);

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeRole !== "admin") return;
    setSavingRule(true);
    try {
      const saved = await saveProposalApprovalRule({
        ...ruleForm,
        empresaId: activeEmpresaId,
        atualizadoPor: currentActorName,
        atualizadoEm: new Date().toISOString(),
      });
      setApprovalRules([saved]);
      setRuleEditorOpen(false);
      onEmitAudit?.(
        saved.nome,
        `Atualizou regra de alçada de proposta: margem mín. ${saved.margemLiquidaMinimaPerc}%, teto R$ ${saved.valorTotalMaximo}, desc. máx. ${saved.descontoMaximoPerc}%, aprovador ${saved.perfilAprovador}.`,
        { modulo: "Alçadas", operacao: "UPDATE", registro_id: saved.id }
      );
      onNotifyToast("Regra de alçada salva!");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao salvar alçada.", "error");
    } finally {
      setSavingRule(false);
    }
  };

  const handleRequestAlcadaApproval = async () => {
    if (!activeTender || !alcadaEvaluation.requiresApproval) return;
    setSubmittingApproval(true);
    try {
      const valorTotal =
        profitability?.receitaTotal ?? Number(activeTender.valorEstimado || 0);
      const margemLiquidaPerc =
        profitability?.margemLiquidaPerc ?? Number(globalParams.defaultMargem || 0);
      const descontoSobreEditalPerc = Number(profitability?.economiaVsEditalPerc || 0);
      const reqRecord: ProposalApprovalRecord = {
        id: crypto.randomUUID(),
        empresaId: activeEmpresaId,
        propostaId: currentProposalId,
        licitacaoId: activeTender.id,
        numeroPregao: activeTender.numeroPregao,
        orgao: activeTender.orgao,
        regraId: alcadaEvaluation.primaryRule?.id || "alcada-padrao",
        regraNome: alcadaEvaluation.primaryRule?.nome || "Alçada Comercial",
        motivosViolacao: alcadaEvaluation.reasons,
        valorTotal,
        margemLiquidaPerc,
        descontoSobreEditalPerc,
        perfilAprovador: alcadaEvaluation.requiredApproverRole,
        status: "pendente",
        solicitadoPorId: currentUserId || currentActorName,
        solicitadoPorNome: currentActorName,
        justificativa: "",
        criadoEm: new Date().toISOString(),
      };
      await saveProposalApprovalRecord(reqRecord);
      setProposalApprovals((prev) => [reqRecord, ...prev]);

      await publishNotificationsBatch(activeEmpresaId, [
        {
          dedupKey: `alcada-req:${reqRecord.id}`,
          modulo: "alcadas",
          severidade: "critical",
          titulo: `Aprovação de Alçada Solicitada — ${activeTender.numeroPregao}`,
          mensagem: `${currentActorName} solicitou liberação (${alcadaEvaluation.reasons.join(" ")})`,
          dados: { targetTab: "propostas-margem", licitacaoId: activeTender.id },
        },
      ]);

      onEmitAudit?.(
        activeTender.numeroPregao,
        `Solicitou aprovação de alçada para proposta (${alcadaEvaluation.reasons.join(" ")})`,
        { modulo: "Alçadas", operacao: "CREATE", registro_id: reqRecord.id }
      );
      onNotifyToast("Solicitação enviada ao perfil aprovador da alçada!");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao solicitar aprovação.", "error");
    } finally {
      setSubmittingApproval(false);
    }
  };

  const handleDecideAlcada = async (
    record: ProposalApprovalRecord,
    decision: "aprovado" | "rejeitado"
  ) => {
    if (!canUserDecideProposalApproval(activeRole, record.perfilAprovador)) {
      onNotifyToast("Seu perfil não possui permissão para decidir esta alçada.", "error");
      return;
    }
    const validation = validateApprovalDecisionInput(decisionJustificativa);
    if (!validation.ok) {
      onNotifyToast(validation.error || "Justificativa obrigatória.", "error");
      return;
    }
    try {
      const updated: ProposalApprovalRecord = {
        ...record,
        status: decision,
        decididoPorId: currentUserId || currentActorName,
        decididoPorNome: currentActorName,
        justificativa: decisionJustificativa.trim(),
        decididoEm: new Date().toISOString(),
      };
      await saveProposalApprovalRecord(updated);
      setProposalApprovals((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setDecisionJustificativa("");

      await publishNotificationsBatch(activeEmpresaId, [
        {
          dedupKey: `alcada-dec:${updated.id}:${decision}`,
          modulo: "alcadas",
          severidade: decision === "aprovado" ? "info" : "critical",
          titulo: `Alçada ${decision === "aprovado" ? "Aprovada" : "Rejeitada"} — ${updated.numeroPregao}`,
          mensagem: `${currentActorName}: ${updated.justificativa}`,
          dados: { targetTab: "propostas-margem", licitacaoId: updated.licitacaoId },
        },
      ]);

      onEmitAudit?.(
        updated.numeroPregao,
        `${decision === "aprovado" ? "Aprovou" : "Rejeitou"} alçada da proposta. Justificativa: ${updated.justificativa}`,
        {
          modulo: "Alçadas",
          operacao: decision === "aprovado" ? "APPROVE" : "REJECT",
          registro_id: updated.id,
        }
      );
      onNotifyToast(
        decision === "aprovado"
          ? "Alçada aprovada! Emissão da proposta liberada."
          : "Solicitação de alçada rejeitada.",
        decision === "aprovado" ? "success" : "info"
      );
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao registrar decisão.", "error");
    }
  };

  const handleSaveProposalVersion = (status: CommercialProposalRecord["status"]) => {
    if (!activeTender) return;
    if (status === "Emitida" && !exportPermission.allowed) {
      onNotifyToast(
        exportPermission.blockReason || "Proposta bloqueada por alçada comercial.",
        "error"
      );
      return;
    }
    const existing = commercialProposals.find(
      (p) => p.licitacaoId === activeTender.id && p.templateId === templateId
    );
    const nextVersionNum = existing ? existing.versaoAtual + 1 : 1;
    const valorGlobal = profitability?.receitaTotal ?? Number(activeTender.valorEstimado) ?? 0;

    const nextRecord: CommercialProposalRecord = {
      id: existing?.id || `prop-${activeTender.id}-${templateId}`,
      licitacaoId: activeTender.id,
      numeroPregao: activeTender.numeroPregao,
      orgao: activeTender.orgao,
      titulo: `Proposta ${activeTender.numeroPregao} — ${activeTender.orgao}`,
      templateId,
      validadeDias,
      prazoEntregaTexto,
      condicoesPagamentoTexto,
      observacoesComplementares,
      status,
      versaoAtual: nextVersionNum,
      versoes: [
        {
          id: `pv-${Date.now()}`,
          versao: nextVersionNum,
          criadoPor: currentActorName,
          criadoEm: new Date().toISOString(),
          valorGlobal,
          validadeDias,
          observacao: `${templateId} • ${preFlightPendencies.length} pendência(s)`,
        },
        ...(existing?.versoes || []),
      ].slice(0, 30),
      valorGlobal,
      pendenciasPreFlight: preFlightPendencies,
      atualizadoPor: currentActorName,
      atualizadoEm: new Date().toISOString(),
    };
    onSaveCommercialProposal(nextRecord);
  };

  const handleDownloadDocx = async () => {
    if (!activeTender) return;
    if (!exportPermission.allowed) {
      onNotifyToast(
        exportPermission.blockReason ||
          "Exportação bloqueada: proposta requer aprovação da alçada.",
        "error"
      );
      return;
    }
    setExportingDocx(true);
    try {
      const blob = await exportProposalAsDocxBlob({
        tender: activeTender,
        company,
        globalParams,
        activePortalFee: portalFeeConfig,
        validadeDias,
        templateId,
        prazoEntregaTexto,
        condicoesPagamentoTexto,
        observacoesComplementares,
        incluirDeclaracoesUnificadas: true,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Proposta_${activeTender.numeroPregao.replace(/[^a-zA-Z0-9_-]/g, "_")}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      handleSaveProposalVersion("Emitida");
      onNotifyToast("Proposta Comercial Oficial (.DOCX) exportada com Declarações Unificadas!");
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : "Erro ao gerar .DOCX.", "error");
    } finally {
      setExportingDocx(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="bg-gradient-to-r from-[#041128] via-[#0A2048] to-[#0D2E66] text-white rounded-2xl p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#00D4AA] text-xs font-extrabold uppercase tracking-wider">
              <Calculator className="w-4 h-4" />
              M5 & M6 — Propostas Versionadas & Simulador de Margem
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Engenharia de Rentabilidade e Geração de Propostas (.DOCX / PDF)
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Simule margem de contribuição, verifique itens deficitários, execute pré-checagem de
              conformidade e exporte propostas oficiais editáveis em Word (.docx).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSubTab("margem")}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                subTab === "margem"
                  ? "bg-[#0077FF] text-white"
                  : "bg-white/10 hover:bg-white/20 text-slate-200"
              }`}
            >
              <Calculator className="w-4 h-4" />
              Simulador de Margem
            </button>
            <button
              type="button"
              onClick={() => setSubTab("proposta")}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                subTab === "proposta"
                  ? "bg-[#00D4AA] text-[#041128] font-extrabold"
                  : "bg-white/10 hover:bg-white/20 text-slate-200"
              }`}
            >
              <FileText className="w-4 h-4" />
              Construtor de Propostas
            </button>
          </div>
        </div>
      </div>

      {/* PROCESS SELECTOR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 max-w-xl">
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            Licitação Selecionada
          </label>
          <select
            value={activeTender?.id || ""}
            onChange={(e) => {
              setSelectedTenderId(e.target.value);
              setOverridePrices({});
            }}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          >
            {tenders.length === 0 ? (
              <option value="">Nenhuma licitação cadastrada</option>
            ) : (
              tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} — {t.orgao} ({t.itens.length} itens)
                </option>
              ))
            )}
          </select>
        </div>
        {activeTender && (
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3">
            <span>
              <strong>Portal:</strong> {activeTender.portal}
            </span>
            <span>
              <strong>Critério:</strong> {activeTender.criterioJulgamento}
            </span>
          </div>
        )}
      </div>

      {/* TAB 1: MARGIN SIMULATOR */}
      {subTab === "margem" && (
        isTecnico ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
            <Lock className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Acesso Financeiro Restrito (RBAC)
            </h2>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              O Simulador de Margem de Contribuição e Lucratividade é exclusivo dos perfis Financeiro
              e Administrador. Utilize o Construtor de Propostas para conferência técnica de itens e
              marcas.
            </p>
          </div>
        ) : !activeTender || !profitability ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            Selecione uma licitação com itens para simular rentabilidade.
          </div>
        ) : (
          <div className="space-y-5">
            {/* PARAMETERS BAR */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Nome do Cenário
                </label>
                <input
                  type="text"
                  value={cenarioNome}
                  onChange={(e) => setCenarioNome(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Imposto (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={45}
                  value={simImpostoPerc}
                  onChange={(e) => setSimImpostoPerc(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Margem Alvo (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={60}
                  value={simMargemPerc}
                  onChange={(e) => setSimMargemPerc(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Despesa Operacional (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={35}
                  value={simDespesaOpPerc}
                  onChange={(e) => setSimDespesaOpPerc(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Custo Garantia (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={simGarantiaValor}
                  onChange={(e) => setSimGarantiaValor(e.target.value)}
                  placeholder={linkedGuaranteeCost > 0 ? String(linkedGuaranteeCost) : "0.00"}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveSimulation}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Save className="w-4 h-4" />
                Salvar Simulação
              </button>
            </div>

            {/* PROFITABILITY KPIS */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <span className="text-[11px] font-bold uppercase text-slate-500">
                  Receita Total Simulada
                </span>
                <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {formatCurrency(profitability.receitaTotal)}
                </p>
                {profitability.economiaVsEditalPerc !== null && (
                  <span className="text-[11px] text-slate-500">
                    Desconto s/ edital: {profitability.economiaVsEditalPerc.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <span className="text-[11px] font-bold uppercase text-slate-500">
                  Margem de Contribuição
                </span>
                <p className="text-xl font-extrabold text-[#0077FF] mt-1 tabular-nums">
                  {formatCurrency(profitability.margemContribuicaoValor)}
                </p>
                <span className="text-[11px] font-bold text-[#0062D6] tabular-nums">
                  {profitability.margemContribuicaoPerc.toFixed(1)}% sobre receita
                </span>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <span className="text-[11px] font-bold uppercase text-slate-500">
                  Lucro Líquido Estimado
                </span>
                <p
                  className={`text-xl font-extrabold mt-1 tabular-nums ${
                    profitability.lucroLiquidoTotal >= 0 ? "text-emerald-700" : "text-rose-600"
                  }`}
                >
                  {formatCurrency(profitability.lucroLiquidoTotal)}
                </p>
                <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                  Margem líq.: {profitability.margemLiquidaPerc.toFixed(1)}%
                  {(profitability.custoGarantiasTotal || 0) > 0
                    ? ` · Garantias: -${formatCurrency(profitability.custoGarantiasTotal || 0)}`
                    : ""}
                </span>
              </div>
              <div
                className={`rounded-2xl border p-4 ${
                  profitability.alertaDeficitGlobal
                    ? "bg-rose-50 border-rose-300"
                    : "bg-emerald-50 border-emerald-200"
                }`}
              >
                <span className="text-[11px] font-bold uppercase text-slate-600">
                  Status de Viabilidade
                </span>
                <p
                  className={`text-sm font-extrabold mt-1 ${
                    profitability.alertaDeficitGlobal ? "text-rose-800" : "text-emerald-800"
                  }`}
                >
                  {profitability.alertaDeficitGlobal
                    ? `${profitability.itensDeficitariosCount} item(ns) deficitário(s)`
                    : "Cenário superavitário"}
                </p>
              </div>
            </div>

            {/* ITEMS PROFITABILITY TABLE */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Rentabilidade por Item (Ajuste o preço simulado para testar desconto)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3">Qtd</th>
                      <th className="px-4 py-3 text-right">Ref. Edital</th>
                      <th className="px-4 py-3 text-right">Preço Ofertado (Sim.)</th>
                      <th className="px-4 py-3 text-right">MC (R$)</th>
                      <th className="px-4 py-3 text-right">MC (%)</th>
                      <th className="px-4 py-3 text-right">Lucro Líq.</th>
                      <th className="px-4 py-3">Alerta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {profitability.itens.map((row) => (
                      <tr key={row.itemId} className={row.deficitario ? "bg-rose-50/50" : ""}>
                        <td className="px-4 py-3 font-semibold text-slate-900 max-w-[260px]">
                          #{row.numero} — {row.descricao}
                        </td>
                        <td className="px-4 py-3 tabular-nums">{row.qtd}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                          {row.valorRefUnitario > 0 ? formatCurrency(row.valorRefUnitario) : "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={
                              overridePrices[row.itemId] !== undefined
                                ? overridePrices[row.itemId]
                                : Number(row.precoOfertadoUnitario.toFixed(2))
                            }
                            onChange={(e) =>
                              setOverridePrices((prev) => ({
                                ...prev,
                                [row.itemId]: Number(e.target.value) || 0,
                              }))
                            }
                            className="w-28 text-right px-2 py-1.5 rounded-lg border border-slate-300 font-bold tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-[#0062D6]">
                          {formatCurrency(row.margemContribuicaoValor)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums">
                          {row.margemContribuicaoPerc.toFixed(1)}%
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-extrabold tabular-nums ${
                            row.lucroLiquidoTotal >= 0 ? "text-emerald-700" : "text-rose-600"
                          }`}
                        >
                          {formatCurrency(row.lucroLiquidoTotal)}
                        </td>
                        <td className="px-4 py-3 text-[11px]">
                          {row.motivoAlerta ? (
                            <span className="text-rose-700 font-bold">{row.motivoAlerta}</span>
                          ) : (
                            <span className="text-emerald-700 font-bold">OK</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {profitability.itens.length > 0 && (() => {
              const activeEstRow =
                profitability.itens.find((r) => r.itemId === selectedEstimatorItemId) ||
                profitability.itens[0];
              const estFloor = feasibilityMemory?.rows.find(
                (r) => r.itemId === activeEstRow.itemId
              )?.breakEvenUnitario;
              return (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Estimador de Lance Vencedor (Histórico PNCP + Banco de Preços)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Compare a faixa competitiva P25–P75 e aplique a sugestão diretamente no preço simulado do item.
                      </p>
                    </div>
                    <select
                      aria-label="Selecionar item para estimador de lance"
                      value={activeEstRow.itemId}
                      onChange={(e) => setSelectedEstimatorItemId(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 bg-white max-w-xs"
                    >
                      {profitability.itens.map((r) => (
                        <option key={r.itemId} value={r.itemId}>
                          #{r.numero} — {r.descricao.slice(0, 52)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <BidEstimatorPanel
                    empresaId={activeEmpresaId}
                    activeRole={activeRole}
                    itemDescricao={activeEstRow.descricao}
                    orgao={activeTender.orgao}
                    uf={inferUfFromText(activeTender.orgao, "")}
                    quantidade={activeEstRow.qtd}
                    floorUnitPrice={estFloor}
                    referenceUnitPrice={
                      activeEstRow.valorRefUnitario > 0 ? activeEstRow.valorRefUnitario : undefined
                    }
                    targetBid={
                      overridePrices[activeEstRow.itemId] ?? activeEstRow.precoOfertadoUnitario
                    }
                    apiFetch={apiFetch}
                    onApplySuggestedBid={(val) =>
                      setOverridePrices((prev) => ({
                        ...prev,
                        [activeEstRow.itemId]: val,
                      }))
                    }
                    onNotifyToast={onNotifyToast}
                  />
                </div>
              );
            })()}

            {feasibilityMemory && (
              <FeasibilityBreakdownPanel
                activeRole={activeRole}
                tender={activeTender}
                company={company}
                memory={feasibilityMemory}
                cenarioNome={cenarioNome}
                onNotifyToast={onNotifyToast}
              />
            )}

            {/* SAVED SIMULATIONS HISTORY */}
            {marginSimulations.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Histórico de Cenários Simulados
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 font-bold">
                      <tr>
                        <th className="px-3 py-2">Cenário</th>
                        <th className="px-3 py-2">Pregão</th>
                        <th className="px-3 py-2 text-right">Receita</th>
                        <th className="px-3 py-2 text-right">MC (%)</th>
                        <th className="px-3 py-2 text-right">Lucro Líquido</th>
                        <th className="px-3 py-2 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {marginSimulations.slice(0, 15).map((sim) => (
                        <tr key={sim.id}>
                          <td className="px-3 py-2 font-bold text-slate-900">{sim.cenarioNome}</td>
                          <td className="px-3 py-2">{sim.numeroPregao}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatCurrency(sim.receitaTotal)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-bold">
                            {sim.margemContribuicaoPerc.toFixed(1)}%
                          </td>
                          <td
                            className={`px-3 py-2 text-right tabular-nums font-extrabold ${
                              sim.lucroLiquidoEstimado >= 0 ? "text-emerald-700" : "text-rose-600"
                            }`}
                          >
                            {formatCurrency(sim.lucroLiquidoEstimado)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => onDeleteMarginSimulation(sim.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label="Remover simulação"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )
      )}

      {/* TAB 2: PROPOSAL BUILDER */}
      {subTab === "proposta" && activeTender && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-extrabold text-slate-900">
              Configuração da Proposta Comercial Versionada
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Modelo Oficial (Template)
                </label>
                <select
                  value={templateId}
                  onChange={(e) =>
                    setTemplateId(
                      e.target.value as "padrao-14133" | "srp-detalhada" | "servicos-tecnicos"
                    )
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold"
                >
                  <option value="padrao-14133">Padrão Lei 14.133/2021 + Declarações Unificadas</option>
                  <option value="srp-detalhada">Registro de Preços (SRP Detalhada)</option>
                  <option value="servicos-tecnicos">Serviços Técnicos & SLA</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Validade da Proposta (dias)
                </label>
                <input
                  type="number"
                  min={15}
                  max={365}
                  value={validadeDias}
                  onChange={(e) => setValidadeDias(Number(e.target.value) || 60)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Prazo de Entrega e Garantia
              </label>
              <input
                type="text"
                value={prazoEntregaTexto}
                onChange={(e) => setPrazoEntregaTexto(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Condições de Pagamento
              </label>
              <input
                type="text"
                value={condicoesPagamentoTexto}
                onChange={(e) => setCondicoesPagamentoTexto(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Observações Complementares
              </label>
              <textarea
                rows={3}
                value={observacoesComplementares}
                onChange={(e) => setObservacoesComplementares(e.target.value)}
                placeholder="Ex.: Inclusos instalação, treinamento operacional e assistência técnica local..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            {!exportPermission.allowed && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950 space-y-1.5">
                <p className="font-extrabold flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-rose-700" />
                  Emissão e Exportação Bloqueadas por Alçada Comercial
                </p>
                <p>{exportPermission.blockReason}</p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {alcadaEvaluation.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={exportingDocx || !exportPermission.allowed}
                onClick={() => void handleDownloadDocx()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {exportingDocx ? "Gerando .DOCX..." : "Exportar .DOCX Oficial"}
              </button>

              <button
                type="button"
                disabled={!exportPermission.allowed}
                onClick={() => onOpenProposalModal(activeTender.id)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-4 h-4" />
                Visualizar / Imprimir PDF
              </button>

              <button
                type="button"
                onClick={() =>
                  handleSaveProposalVersion(
                    exportPermission.allowed && preFlightPendencies.length === 0
                      ? "Validada"
                      : "Rascunho"
                  )
                }
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Save className="w-4 h-4 text-[#00D4AA]" />
                Salvar Nova Versão
              </button>
            </div>

            {/* COMENTÁRIOS COMPARTILHADOS NA PROPOSTA */}
            <div className="pt-4 border-t border-slate-100">
              <CommentThread
                empresaId={activeEmpresaId}
                entidadeTipo="proposta"
                entidadeId={currentProposalId}
                entidadeLabel={`Proposta ${activeTender.numeroPregao}`}
                targetTab="propostas-margem"
                activeRole={activeRole}
                currentUserId={currentUserId}
                currentActorName={currentActorName}
                teamUsers={teamUsers}
                apiFetch={apiFetch}
                title="Comentários & Revisão da Proposta"
                compact
                onNotifyToast={onNotifyToast}
              />
            </div>
          </div>

          {/* ALÇADA DE APROVAÇÃO, PRE-FLIGHT CHECKLIST & VERSION HISTORY */}
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#0077FF]" />
                  Alçada de Aprovação
                </h3>
                {activeRole === "admin" && (
                  <button
                    type="button"
                    onClick={() => setRuleEditorOpen((v) => !v)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    {ruleEditorOpen ? "Fechar Regras" : "Configurar Alçada"}
                  </button>
                )}
              </div>

              {ruleEditorOpen && activeRole === "admin" && (
                <form
                  onSubmit={(e) => void handleSaveRule(e)}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Margem Mínima (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={ruleForm.margemLiquidaMinimaPerc}
                        onChange={(e) =>
                          setRuleForm((p) => ({
                            ...p,
                            margemLiquidaMinimaPerc: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Teto Valor (R$)
                      </label>
                      <input
                        type="number"
                        step="100"
                        value={ruleForm.valorTotalMaximo}
                        onChange={(e) =>
                          setRuleForm((p) => ({
                            ...p,
                            valorTotalMaximo: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Desc. Máx. Edital (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={ruleForm.descontoMaximoPerc}
                        onChange={(e) =>
                          setRuleForm((p) => ({
                            ...p,
                            descontoMaximoPerc: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Aprovador Exigido
                      </label>
                      <select
                        value={ruleForm.perfilAprovador}
                        onChange={(e) =>
                          setRuleForm((p) => ({
                            ...p,
                            perfilAprovador:
                              e.target.value === "financeiro" ? "financeiro" : "admin",
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="admin">Somente Admin</option>
                        <option value="financeiro">Financeiro ou Admin</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ruleForm.ativa}
                        onChange={(e) =>
                          setRuleForm((p) => ({ ...p, ativa: e.target.checked }))
                        }
                      />
                      Regra Ativa
                    </label>
                    <button
                      type="submit"
                      disabled={savingRule}
                      className="px-3 py-1.5 rounded-lg bg-[#0077FF] text-white font-bold cursor-pointer"
                    >
                      {savingRule ? "Salvando..." : "Salvar Alçada"}
                    </button>
                  </div>
                </form>
              )}

              {!alcadaEvaluation.requiresApproval ? (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Dentro dos limites da alçada comercial. Emissão liberada.
                </div>
              ) : exportPermission.status === "aprovada" ? (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                  <p className="font-extrabold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Alçada Aprovada por {exportPermission.latestRecord?.decididoPorNome}
                  </p>
                  <p className="text-[11px]">
                    Justificativa: {exportPermission.latestRecord?.justificativa}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {exportPermission.status === "pendente" && exportPermission.latestRecord ? (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                      <p className="font-bold text-amber-950">
                        Pendente de aprovação ({exportPermission.latestRecord.perfilAprovador})
                      </p>
                      <p className="text-[11px] text-amber-900">
                        Solicitado por {exportPermission.latestRecord.solicitadoPorNome}.
                      </p>
                      {canUserDecideProposalApproval(
                        activeRole,
                        exportPermission.latestRecord.perfilAprovador
                      ) && (
                        <div className="space-y-2 pt-1 border-t border-amber-200">
                          <textarea
                            rows={2}
                            value={decisionJustificativa}
                            onChange={(e) => setDecisionJustificativa(e.target.value)}
                            placeholder="Justificativa obrigatória para aprovar ou rejeitar..."
                            className="w-full p-2 rounded-lg border border-amber-300 bg-white text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void handleDecideAlcada(
                                  exportPermission.latestRecord!,
                                  "aprovado"
                                )
                              }
                              className="flex-1 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                            >
                              Aprovar
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleDecideAlcada(
                                  exportPermission.latestRecord!,
                                  "rejeitado"
                                )
                              }
                              className="flex-1 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                            >
                              Rejeitar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={submittingApproval}
                      onClick={() => void handleRequestAlcadaApproval()}
                      className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      {submittingApproval
                        ? "Enviando solicitação..."
                        : "Solicitar Aprovação da Alçada"}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                Pré-Checagem de Conformidade
              </h3>
              {preFlightPendencies.length === 0 ? (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Proposta apta para emissão sem pendências bloqueantes.
                </div>
              ) : (
                <ul className="space-y-2 text-xs text-amber-950">
                  {preFlightPendencies.map((p, i) => (
                    <li
                      key={i}
                      className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                Propostas Salvas ({commercialProposals.length})
              </h3>
              {commercialProposals.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma versão salva até o momento.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {commercialProposals.map((prop) => (
                    <div
                      key={prop.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {prop.numeroPregao} • v{prop.versaoAtual}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">{prop.orgao}</p>
                        <p className="text-[11px] font-bold text-[#0062D6] mt-0.5">
                          {prop.status}
                          {!isTecnico && ` • ${formatCurrency(prop.valorGlobal)}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteCommercialProposal(prop.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        aria-label="Excluir proposta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
