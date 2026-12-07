import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { createEmptyEnterpriseSuiteState } from "../lib/enterpriseSuite";
import {
  fetchEnterpriseSuiteFromSupabase,
  loadEnterpriseSuiteLocal,
  persistEnterpriseSuiteLocal,
  persistEnterpriseSuiteToSupabase,
} from "../services/enterpriseSuiteSync";
import type {
  CatalogProduct,
  CommercialProposalRecord,
  CompetitiveBidOutcome,
  ComplianceSanctionCheckRecord,
  CorporateDocument,
  EnterpriseSuiteState,
  LegalProcedure,
  LgpdGovernanceConfig,
  LogisticsDelivery,
  MarginSimulationRecord,
  PublicOrgProfile,
  RadarSearchHistoryEntry,
  StrategicGoal,
  TenderRiskAssessment,
  WarrantyServiceTicket,
} from "../types";

export function useEnterpriseSuite() {
  const { activeEmpresaId, supabaseUser, emitAuthAudit } = useAuth();
  const { showToast } = useToast();

  const [state, setState] = useState<EnterpriseSuiteState>(() =>
    loadEnterpriseSuiteLocal(activeEmpresaId)
  );

  // Carrega ao trocar de empresa ou autenticar no Supabase
  useEffect(() => {
    const local = loadEnterpriseSuiteLocal(activeEmpresaId);
    setState(local);
    if (!supabaseUser) return;
    let active = true;
    void fetchEnterpriseSuiteFromSupabase(activeEmpresaId).then((remote) => {
      if (!active || !remote) return;
      const remoteHasData =
        remote.publicOrgs.length > 0 ||
        remote.legalProcedures.length > 0 ||
        remote.logisticsDeliveries.length > 0 ||
        remote.warrantyTickets.length > 0 ||
        remote.catalogProducts.length > 0 ||
        remote.corporateDocs.length > 0 ||
        remote.competitiveOutcomes.length > 0 ||
        remote.strategicGoals.length > 0 ||
        (remote.riskAssessments?.length || 0) > 0 ||
        (remote.marginSimulations?.length || 0) > 0 ||
        (remote.commercialProposals?.length || 0) > 0 ||
        (remote.radarHistory?.length || 0) > 0 ||
        (remote.sanctionsChecks?.length || 0) > 0 ||
        Object.keys(remote.warrantySerialMeta || {}).length > 0;
      if (remoteHasData) {
        setState(remote);
        persistEnterpriseSuiteLocal(remote, activeEmpresaId);
      }
    });
    return () => {
      active = false;
    };
  }, [activeEmpresaId, supabaseUser]);

  const commitState = useCallback(
    (updater: (prev: EnterpriseSuiteState) => EnterpriseSuiteState) => {
      setState((prev) => {
        const next: EnterpriseSuiteState = {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        };
        persistEnterpriseSuiteLocal(next, activeEmpresaId);
        if (supabaseUser) {
          void persistEnterpriseSuiteToSupabase(next, activeEmpresaId);
        }
        return next;
      });
    },
    [activeEmpresaId, supabaseUser]
  );

  // COMANDO 06 — CRM DE ÓRGÃOS PÚBLICOS
  const savePublicOrg = useCallback(
    (org: PublicOrgProfile) => {
      commitState((prev) => {
        const idx = prev.publicOrgs.findIndex(
          (o) => o.id === org.id || o.dedupKey === org.dedupKey
        );
        const nextOrgs =
          idx >= 0
            ? prev.publicOrgs.map((o, i) => (i === idx ? org : o))
            : [org, ...prev.publicOrgs];
        return { ...prev, publicOrgs: nextOrgs };
      });
      emitAuthAudit("CRM Órgãos", `Atualizou cadastro de órgão público: ${org.razaoSocial}`, {
        modulo: "CRM Órgãos",
        operacao: "UPDATE",
        registro_id: org.id,
      });
      showToast("Cadastro do órgão atualizado no CRM!");
    },
    [commitState, emitAuthAudit, showToast]
  );

  const deletePublicOrg = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        publicOrgs: prev.publicOrgs.filter((o) => o.id !== id),
      }));
      emitAuthAudit("CRM Órgãos", `Removeu cadastro manual de órgão (${id})`, {
        modulo: "CRM Órgãos",
        operacao: "DELETE",
        registro_id: id,
      });
      showToast("Cadastro manual removido do CRM.");
    },
    [commitState, emitAuthAudit, showToast]
  );

  // COMANDO 07 — RECURSOS E IMPUGNAÇÕES
  const saveLegalProcedure = useCallback(
    (proc: LegalProcedure) => {
      commitState((prev) => {
        const exists = prev.legalProcedures.some((p) => p.id === proc.id);
        return {
          ...prev,
          legalProcedures: exists
            ? prev.legalProcedures.map((p) => (p.id === proc.id ? proc : p))
            : [proc, ...prev.legalProcedures],
        };
      });
      emitAuthAudit(
        proc.numeroPregao || "Recursos Jurídicos",
        `Atualizou peça "${proc.titulo}" (${proc.status})`,
        {
          modulo: "Recursos Jurídicos",
          operacao: "UPDATE",
          registro_id: proc.id,
        }
      );
    },
    [commitState, emitAuthAudit]
  );

  const deleteLegalProcedure = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        legalProcedures: prev.legalProcedures.filter((p) => p.id !== id),
      }));
      showToast("Procedimento removido.");
    },
    [commitState, showToast]
  );

  // COMANDO 08 — LOGÍSTICA
  const saveLogisticsDelivery = useCallback(
    (delivery: LogisticsDelivery) => {
      commitState((prev) => {
        const exists = prev.logisticsDeliveries.some((d) => d.id === delivery.id);
        return {
          ...prev,
          logisticsDeliveries: exists
            ? prev.logisticsDeliveries.map((d) => (d.id === delivery.id ? delivery : d))
            : [delivery, ...prev.logisticsDeliveries],
        };
      });
      emitAuthAudit(
        delivery.numeroPregao || "Logística",
        `Atualizou entrega para ${delivery.orgao} (${delivery.status})`,
        {
          modulo: "Logística",
          operacao: "UPDATE",
          registro_id: delivery.id,
        }
      );
    },
    [commitState, emitAuthAudit]
  );

  const deleteLogisticsDelivery = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        logisticsDeliveries: prev.logisticsDeliveries.filter((d) => d.id !== id),
      }));
      showToast("Registro logístico removido.");
    },
    [commitState, showToast]
  );

  // COMANDO 09 — GARANTIAS & PÓS-VENDA
  const saveWarrantySerialMeta = useCallback(
    (warrantyId: string, meta: EnterpriseSuiteState["warrantySerialMeta"][string]) => {
      commitState((prev) => ({
        ...prev,
        warrantySerialMeta: {
          ...prev.warrantySerialMeta,
          [warrantyId]: meta,
        },
      }));
    },
    [commitState]
  );

  const saveWarrantyTicket = useCallback(
    (ticket: WarrantyServiceTicket) => {
      commitState((prev) => {
        const exists = prev.warrantyTickets.some((t) => t.id === ticket.id);
        return {
          ...prev,
          warrantyTickets: exists
            ? prev.warrantyTickets.map((t) => (t.id === ticket.id ? ticket : t))
            : [ticket, ...prev.warrantyTickets],
        };
      });
      emitAuthAudit("Garantias & Pós-Venda", `Chamado "${ticket.itemDescricao}" (${ticket.status})`, {
        modulo: "Garantias & Pós-Venda",
        operacao: "UPDATE",
        registro_id: ticket.id,
      });
    },
    [commitState, emitAuthAudit]
  );

  const deleteWarrantyTicket = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        warrantyTickets: prev.warrantyTickets.filter((t) => t.id !== id),
      }));
      showToast("Chamado de pós-venda removido.");
    },
    [commitState, showToast]
  );

  // COMANDO 10 — CATÁLOGO
  const saveCatalogProduct = useCallback(
    (product: CatalogProduct) => {
      commitState((prev) => {
        const exists = prev.catalogProducts.some((p) => p.id === product.id);
        return {
          ...prev,
          catalogProducts: exists
            ? prev.catalogProducts.map((p) => (p.id === product.id ? product : p))
            : [product, ...prev.catalogProducts],
        };
      });
      showToast("Item salvo no catálogo!");
    },
    [commitState, showToast]
  );

  const deleteCatalogProduct = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        catalogProducts: prev.catalogProducts.filter((p) => p.id !== id),
      }));
      showToast("Item removido do catálogo.");
    },
    [commitState, showToast]
  );

  const importCatalogProducts = useCallback(
    (products: CatalogProduct[]) => {
      commitState((prev) => ({
        ...prev,
        catalogProducts: [...products, ...prev.catalogProducts],
      }));
      showToast(`${products.length} item(ns) importado(s) para o catálogo!`);
    },
    [commitState, showToast]
  );

  // COMANDO 11 — DOCUMENTOS INTERNOS
  const saveCorporateDoc = useCallback(
    (doc: CorporateDocument) => {
      commitState((prev) => {
        const exists = prev.corporateDocs.some((d) => d.id === doc.id);
        return {
          ...prev,
          corporateDocs: exists
            ? prev.corporateDocs.map((d) => (d.id === doc.id ? doc : d))
            : [doc, ...prev.corporateDocs],
        };
      });
      emitAuthAudit("Documentos Internos", `Atualizou "${doc.titulo}" (${doc.statusAprovacao})`, {
        modulo: "Documentos Internos",
        operacao: "UPDATE",
        registro_id: doc.id,
      });
    },
    [commitState, emitAuthAudit]
  );

  const deleteCorporateDoc = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        corporateDocs: prev.corporateDocs.filter((d) => d.id !== id),
      }));
      showToast("Documento removido.");
    },
    [commitState, showToast]
  );

  // COMANDO 14 — INTELIGÊNCIA COMPETITIVA
  const saveCompetitiveOutcome = useCallback(
    (outcome: CompetitiveBidOutcome) => {
      commitState((prev) => {
        const exists = prev.competitiveOutcomes.some((o) => o.id === outcome.id);
        return {
          ...prev,
          competitiveOutcomes: exists
            ? prev.competitiveOutcomes.map((o) => (o.id === outcome.id ? outcome : o))
            : [outcome, ...prev.competitiveOutcomes],
        };
      });
      showToast("Registro competitivo salvo!");
    },
    [commitState, showToast]
  );

  const deleteCompetitiveOutcome = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        competitiveOutcomes: prev.competitiveOutcomes.filter((o) => o.id !== id),
      }));
      showToast("Registro removido.");
    },
    [commitState, showToast]
  );

  // COMANDO 15 — METAS ESTRATÉGICAS
  const saveStrategicGoal = useCallback(
    (goal: StrategicGoal) => {
      commitState((prev) => {
        const exists = prev.strategicGoals.some((g) => g.id === goal.id);
        return {
          ...prev,
          strategicGoals: exists
            ? prev.strategicGoals.map((g) => (g.id === goal.id ? goal : g))
            : [goal, ...prev.strategicGoals],
        };
      });
      emitAuthAudit("Metas & Estratégia", `Definiu meta "${goal.titulo}" (${goal.competencia})`, {
        modulo: "Metas & Estratégia",
        operacao: "UPDATE",
        registro_id: goal.id,
      });
      showToast("Meta estratégica salva!");
    },
    [commitState, emitAuthAudit, showToast]
  );

  const deleteStrategicGoal = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        strategicGoals: prev.strategicGoals.filter((g) => g.id !== id),
      }));
      showToast("Meta removida.");
    },
    [commitState, showToast]
  );

  // EVOLUÇÃO M4 — GESTÃO DE RISCOS
  const saveRiskAssessment = useCallback(
    (assessment: TenderRiskAssessment) => {
      commitState((prev) => {
        const list = prev.riskAssessments || [];
        const exists = list.some((r) => r.licitacaoId === assessment.licitacaoId);
        return {
          ...prev,
          riskAssessments: exists
            ? list.map((r) => (r.licitacaoId === assessment.licitacaoId ? assessment : r))
            : [assessment, ...list],
        };
      });
      emitAuthAudit("Gestão de Riscos", `Atualizou matriz de risco (${assessment.nivelGeral}) — ${assessment.numeroPregao}`, {
        modulo: "Gestão de Riscos",
        operacao: "UPDATE",
        registro_id: assessment.id,
      });
    },
    [commitState, emitAuthAudit]
  );

  // EVOLUÇÃO M6 — SIMULAÇÕES DE MARGEM
  const saveMarginSimulation = useCallback(
    (sim: MarginSimulationRecord) => {
      commitState((prev) => ({
        ...prev,
        marginSimulations: [sim, ...(prev.marginSimulations || [])].slice(0, 120),
      }));
      emitAuthAudit("Propostas & Margem", `Registrou simulação "${sim.cenarioNome}" (${sim.numeroPregao})`, {
        modulo: "Propostas & Margem",
        operacao: "CREATE",
        registro_id: sim.id,
      });
      showToast("Simulação de margem salva no histórico!");
    },
    [commitState, emitAuthAudit, showToast]
  );

  const deleteMarginSimulation = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        marginSimulations: (prev.marginSimulations || []).filter((m) => m.id !== id),
      }));
    },
    [commitState]
  );

  // EVOLUÇÃO M5 — PROPOSTAS COMERCIAIS VERSIONADAS
  const saveCommercialProposal = useCallback(
    (proposal: CommercialProposalRecord) => {
      commitState((prev) => {
        const list = prev.commercialProposals || [];
        const exists = list.some((p) => p.id === proposal.id);
        return {
          ...prev,
          commercialProposals: exists
            ? list.map((p) => (p.id === proposal.id ? proposal : p))
            : [proposal, ...list],
        };
      });
      emitAuthAudit("Propostas & Margem", `Salvou proposta v${proposal.versaoAtual} (${proposal.numeroPregao})`, {
        modulo: "Propostas & Margem",
        operacao: "UPDATE",
        registro_id: proposal.id,
      });
      showToast(`Proposta v${proposal.versaoAtual} registrada!`);
    },
    [commitState, emitAuthAudit, showToast]
  );

  const deleteCommercialProposal = useCallback(
    (id: string) => {
      commitState((prev) => ({
        ...prev,
        commercialProposals: (prev.commercialProposals || []).filter((p) => p.id !== id),
      }));
    },
    [commitState]
  );

  // EVOLUÇÃO M1 — HISTÓRICO DE OPORTUNIDADES DO RADAR
  const appendRadarHistory = useCallback(
    (entry: RadarSearchHistoryEntry) => {
      commitState((prev) => ({
        ...prev,
        radarHistory: [entry, ...(prev.radarHistory || [])].slice(0, 60),
      }));
    },
    [commitState]
  );

  // EVOLUÇÃO M12 — SANÇÕES OFICIAIS & LGPD
  const saveSanctionCheck = useCallback(
    (check: ComplianceSanctionCheckRecord) => {
      commitState((prev) => ({
        ...prev,
        sanctionsChecks: [check, ...(prev.sanctionsChecks || [])].slice(0, 50),
      }));
      emitAuthAudit("Compliance & LGPD", `Consulta sanções ${check.cnpj}: ${check.status}`, {
        modulo: "Compliance & LGPD",
        operacao: "SYSTEM",
        registro_id: check.id,
      });
    },
    [commitState, emitAuthAudit]
  );

  const saveLgpdConfig = useCallback(
    (config: LgpdGovernanceConfig) => {
      commitState((prev) => ({
        ...prev,
        lgpdConfig: config,
      }));
      emitAuthAudit("Compliance & LGPD", "Atualizou governança e retenção LGPD", {
        modulo: "Compliance & LGPD",
        operacao: "UPDATE",
      });
      showToast("Política LGPD atualizada!");
    },
    [commitState, emitAuthAudit, showToast]
  );

  return {
    suite: state || createEmptyEnterpriseSuiteState(),
    savePublicOrg,
    deletePublicOrg,
    saveLegalProcedure,
    deleteLegalProcedure,
    saveLogisticsDelivery,
    deleteLogisticsDelivery,
    saveWarrantySerialMeta,
    saveWarrantyTicket,
    deleteWarrantyTicket,
    saveCatalogProduct,
    deleteCatalogProduct,
    importCatalogProducts,
    saveCorporateDoc,
    deleteCorporateDoc,
    saveCompetitiveOutcome,
    deleteCompetitiveOutcome,
    saveStrategicGoal,
    deleteStrategicGoal,
    saveRiskAssessment,
    saveMarginSimulation,
    deleteMarginSimulation,
    saveCommercialProposal,
    deleteCommercialProposal,
    appendRadarHistory,
    saveSanctionCheck,
    saveLgpdConfig,
  };
}
