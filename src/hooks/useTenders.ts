import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type { LegalDocType, ManualTenderDraft } from "../components/Modals";
import type { ConfirmedSpreadsheetImportPayload } from "../components/SpreadsheetImportModal";
import { HUMAN_AUTHORIZATION_REQUIRED_ACTIONS } from "../lib/automationEngine";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import { todayLocalISO } from "../lib/dates";
import { normalizePipelineItemUnit } from "../lib/editalRfqPipeline";
import { recordComplianceGateOverrideInSupabase } from "../lib/habilitacaoDossier";
import { buildKanbanTransitionPatch, validateKanbanTransition } from "../lib/kanban";
import { readTenantLocalJson, writeTenantLocalJson } from "../lib/tenantStorage";
import {
  INITIAL_TENDERS,
  buildExactPncpUrl,
  formatCurrency,
  getDefaultLei14133Requirements,
  sanitizeHttpUrl,
} from "../data/seed";
import {
  deleteOfferAnalysisInSupabase,
  deleteTenderInSupabase,
  uploadDocumentToSupabaseStorage,
  upsertOfferAnalysisInSupabase,
  upsertSupplierInSupabase,
  upsertTenderInSupabase,
} from "../services/supabaseSync";
import type {
  AnalysisSubTab,
  AutomationStageKey,
  CompanyProfile,
  DecisionAssessment,
  DecisionHumanHistoryEntry,
  GlobalParams,
  ItemBiddingStrategy,
  KanbanStageId,
  OfferAnalysisRecord,
  PlaybookTriggerKey,
  PncpItemDetail,
  PricingHistoryEntry,
  RadarOpportunity,
  Supplier,
  SupplierQuoteOption,
  SupplierQuoteRequest,
  TabId,
  Tender,
  TenderAttachment,
  TenderComment,
  TenderEmpenho,
  TenderItem,
  TenderRequirement,
  TenderTask,
  TenderTimelineEvent,
} from "../types";

export interface UseTendersParams {
  companyRef: MutableRefObject<CompanyProfile>;
  globalParamsRef: MutableRefObject<GlobalParams>;
  suppliers: Supplier[];
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  triggerAutomationStageSafeRef: MutableRefObject<
    | ((
        stage: AutomationStageKey,
        tenderObj?: Tender,
        radarOp?: RadarOpportunity,
        forceActionAttempt?: (typeof HUMAN_AUTHORIZATION_REQUIRED_ACTIONS)[number]
      ) => void)
    | null
  >;
  triggerPlaybookSafeRef?: MutableRefObject<
    | ((
        trigger: PlaybookTriggerKey,
        ctx: {
          entityId: string;
          entityLabel: string;
          tenderId?: string;
          numeroPregao?: string;
        }
      ) => void)
    | null
  >;
  syncRobotMonitorsRef: MutableRefObject<((nextTenders: Tender[]) => void) | null>;
  migrateLegacyTenderDataRef: MutableRefObject<((updatedTender: Tender) => void) | null>;
  onCloseRadarOpportunity?: () => void;
  onNavigateTab?: (tab: TabId) => void;
  onTenderResultRecorded?: (tender: Tender) => void;
}

export function useTenders({
  companyRef,
  globalParamsRef,
  suppliers,
  setSuppliers,
  triggerAutomationStageSafeRef,
  triggerPlaybookSafeRef,
  syncRobotMonitorsRef,
  migrateLegacyTenderDataRef,
  onCloseRadarOpportunity,
  onNavigateTab,
  onTenderResultRecorded,
}: UseTendersParams) {
  const {
    supabaseUser,
    supabaseUserIdRef,
    authUser,
    activeRole,
    activeEmpresaId,
    currentActorName,
    apiFetch,
    emitAuthAudit,
  } = useAuth();
  const { showToast } = useToast();

  const [tenders, setTenders] = useState<Tender[]>(INITIAL_TENDERS);
  const tendersRef = useRef<Tender[]>(tenders);
  tendersRef.current = tenders;

  const [selectedTenderId, setSelectedTenderId] = useState<string>("");
  const [biddingTenderId, setBiddingTenderId] = useState<string>("");
  const [analysisSubTab, setAnalysisSubTab] = useState<AnalysisSubTab>("cotacao");
  const [batchMarginInput, setBatchMarginInput] = useState(
    globalParamsRef.current.defaultMargem
  );
  const [batchTaxInput, setBatchTaxInput] = useState(
    globalParamsRef.current.defaultImposto
  );

  const [offerAnalyses, setOfferAnalyses] = useState<OfferAnalysisRecord[]>(() =>
    readTenantLocalJson<OfferAnalysisRecord[]>("nexlic_offer_analyses", [], activeEmpresaId)
  );

  // Modals & AI states
  const [showNewTenderModal, setShowNewTenderModal] = useState(false);
  const [externalImportOpen, setExternalImportOpen] = useState(false);
  const [newEditalText, setNewEditalText] = useState("");
  const [newEditalPortal, setNewEditalPortal] = useState("Compras.gov.br");
  const [newEditalPdf, setNewEditalPdf] = useState<{ base64: string; name: string }>({
    base64: "",
    name: "",
  });
  const [analyzingEdital, setAnalyzingEdital] = useState(false);

  const [auditorModal, setAuditorModal] = useState<{
    open: boolean;
    item: TenderItem | null;
    adText: string;
    loading: boolean;
    result: string | null;
  }>({ open: false, item: null, adText: "", loading: false, result: null });

  const [approvalWhatsappModal, setApprovalWhatsappModal] = useState<{
    open: boolean;
    tender: Tender | null;
  }>({ open: false, tender: null });

  const [proposalModal, setProposalModal] = useState({ open: false, validadeDias: 60 });
  const [legalModal, setLegalModal] = useState<{
    open: boolean;
    docType: LegalDocType;
    motivo: string;
    generatedText: string;
  }>({
    open: false,
    docType: "esclarecimento",
    motivo: "Especificação técnica ou prazo de entrega no Termo de Referência",
    generatedText: "",
  });
  const [rejectModal, setRejectModal] = useState<{ open: boolean; tenderId: string | null }>({
    open: false,
    tenderId: null,
  });
  const [fullDossierOpen, setFullDossierOpen] = useState(false);
  const [pendingRfqPipelineTenderId, setPendingRfqPipelineTenderId] = useState<string | null>(null);

  const tenderItemsTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const mirrorTenderToSupabase = useCallback(
    (tender: Tender) => {
      if (!supabaseUserIdRef.current) return;
      void upsertTenderInSupabase(tender, supabaseUserIdRef.current).catch((e) =>
        showToast(
          e instanceof Error ? e.message : "Erro ao sincronizar licitação no Supabase.",
          "error"
        )
      );
    },
    [showToast, supabaseUserIdRef]
  );

  const approvedTendersForBidding = useMemo(
    () => tenders.filter((t) => t.status === "Aprovado para Disputa"),
    [tenders]
  );

  const activeBiddingTender = useMemo(
    () => tenders.find((t) => t.id === biddingTenderId) || tenders[0] || null,
    [tenders, biddingTenderId]
  );

  const selectedTender = useMemo(
    () => tenders.find((t) => t.id === selectedTenderId) || tenders[0] || null,
    [tenders, selectedTenderId]
  );

  const pendingApprovals = useMemo(
    () => tenders.filter((t) => t.status === "Aguardando Aprovação Financeira"),
    [tenders]
  );

  const handleUpdateTenderResult = useCallback(
    (tenderId: string, resultado: string, valorFinalVencedor?: number) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const nextValor =
        valorFinalVencedor !== undefined
          ? Number(valorFinalVencedor) || 0
          : target.valorFinalVencedor;
      const updatedTender: Tender = { ...target, resultado, valorFinalVencedor: nextValor };

      const nextList = tendersRef.current.map((t) =>
        t.id === tenderId ? updatedTender : t
      );
      setTenders(nextList);
      mirrorTenderToSupabase(updatedTender);
      onTenderResultRecorded?.(updatedTender);
      if (/ganho|venc|homolog|adjudic/i.test(resultado)) {
        triggerAutomationStageSafeRef.current?.("vitoria_homologacao", updatedTender);
        triggerPlaybookSafeRef?.current?.("licitacao_ganha", {
          entityId: updatedTender.id,
          entityLabel: `${updatedTender.numeroPregao} (${updatedTender.orgao})`,
          tenderId: updatedTender.id,
          numeroPregao: updatedTender.numeroPregao,
        });
      }
      syncRobotMonitorsRef.current?.(nextList);
      emitAuthAudit(
        target.numeroPregao,
        `Atualizou resultado da licitação para "${resultado}"${
          nextValor > 0 ? ` (${formatCurrency(nextValor)})` : ""
        }.`,
        {
          modulo: "Licitações",
          operacao: "STATUS",
          registro_id: target.id,
          antes: {
            resultado: target.resultado,
            valorFinalVencedor: target.valorFinalVencedor,
          },
          depois: { resultado, valorFinalVencedor: nextValor },
        }
      );
      showToast(`Resultado atualizado para "${resultado}"!`);
    },
    [
      emitAuthAudit,
      mirrorTenderToSupabase,
      onTenderResultRecorded,
      showToast,
      syncRobotMonitorsRef,
      triggerAutomationStageSafeRef,
      triggerPlaybookSafeRef,
    ]
  );

  const handleMoveKanbanStage = useCallback(
    (tenderId: string, targetStage: KanbanStageId, motivoPerda?: string) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const check = validateKanbanTransition(targetStage, motivoPerda);
      if (!check.ok) {
        showToast(check.error || "Transição inválida no funil.", "error");
        return;
      }
      const { patch, fromStage, toStage, auditSummary } = buildKanbanTransitionPatch(
        target,
        targetStage,
        motivoPerda
      );
      const updatedTender: Tender = { ...target, ...patch };
      const nextList = tendersRef.current.map((t) =>
        t.id === tenderId ? updatedTender : t
      );
      setTenders(nextList);
      mirrorTenderToSupabase(updatedTender);
      syncRobotMonitorsRef.current?.(nextList);

      if (toStage === "vencida" && fromStage !== "vencida") {
        onTenderResultRecorded?.(updatedTender);
        triggerAutomationStageSafeRef.current?.("vitoria_homologacao", updatedTender);
        triggerPlaybookSafeRef?.current?.("licitacao_ganha", {
          entityId: updatedTender.id,
          entityLabel: `${updatedTender.numeroPregao} (${updatedTender.orgao})`,
          tenderId: updatedTender.id,
          numeroPregao: updatedTender.numeroPregao,
        });
      }

      emitAuthAudit(target.numeroPregao, auditSummary, {
        modulo: "Licitações",
        operacao: "STATUS",
        registro_id: target.id,
        antes: {
          kanbanStage: fromStage,
          status: target.status,
          resultado: target.resultado,
        },
        depois: {
          kanbanStage: toStage,
          status: updatedTender.status,
          resultado: updatedTender.resultado,
          motivoPerda: updatedTender.motivoPerda,
        },
      });
      showToast(auditSummary);
    },
    [
      emitAuthAudit,
      mirrorTenderToSupabase,
      onTenderResultRecorded,
      showToast,
      syncRobotMonitorsRef,
      triggerAutomationStageSafeRef,
      triggerPlaybookSafeRef,
    ]
  );

  const handleDeleteTender = useCallback(
    (tenderId: string) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const remaining = tendersRef.current.filter((t) => t.id !== tenderId);
      setTenders(remaining);
      if (selectedTenderId === tenderId) {
        setSelectedTenderId(remaining[0]?.id || "");
      }
      if (biddingTenderId === tenderId) {
        setBiddingTenderId(remaining[0]?.id || "");
      }
      if (supabaseUserIdRef.current) {
        void deleteTenderInSupabase(tenderId).catch((e) =>
          showToast(
            e instanceof Error ? e.message : "Erro ao excluir licitação no Supabase.",
            "error"
          )
        );
      }
      emitAuthAudit(
        target.numeroPregao,
        `Excluiu o processo licitatório ${target.numeroPregao}.`,
        {
          modulo: "Licitações",
          operacao: "DELETE",
          registro_id: target.id,
          antes: {
            numeroPregao: target.numeroPregao,
            orgao: target.orgao,
            status: target.status,
            valorEstimado: target.valorEstimado,
          },
          depois: null,
        }
      );
      showToast(`Licitação "${target.numeroPregao}" removida.`, "info");
    },
    [biddingTenderId, emitAuthAudit, selectedTenderId, showToast, supabaseUserIdRef]
  );

  const handleImportRadarWithItems = useCallback(
    (op: RadarOpportunity, fetchedItems: PncpItemDetail[]) => {
      const newId = `lic-${Date.now()}`;
      const exactUrl = buildExactPncpUrl(
        op.numeroControlePNCP,
        op.cnpjOrgao,
        op.anoCompra,
        op.sequencialCompra
      );
      const gp = globalParamsRef.current;
      const mappedItems: TenderItem[] =
        fetchedItems.length > 0
          ? fetchedItems.map((fi, idx) => ({
              id: `it-${Date.now()}-${idx}`,
              numero: Number(fi.numeroItem) || idx + 1,
              descricao: fi.descricao || op.objeto,
              unidade: normalizePipelineItemUnit(fi.unidadeMedida || "UN"),
              qtd: Math.max(1, Number(fi.quantidade) || 1),
              valorRef: Math.max(0, Number(fi.valorUnitarioEstimado) || 0),
              termoBusca: (fi.descricao || op.objeto).split(" ").slice(0, 6).join(" "),
              custoFornecedor: 0,
              frete: 0,
              impostoPerc: gp.defaultImposto,
              margemPerc: gp.defaultMargem,
              marcaModelo: "",
              concorrenteAtual: 0,
              meuLanceAtual: 0,
            }))
          : op.itensSugeridos && op.itensSugeridos.length > 0
            ? op.itensSugeridos.map((it, idx) => ({
                ...it,
                id: `it-${Date.now()}-${idx}`,
                concorrenteAtual: 0,
                meuLanceAtual: 0,
              }))
            : [
                {
                  id: `it-${Date.now()}-1`,
                  numero: 1,
                  descricao: op.objeto,
                  unidade: "UN",
                  qtd: 1,
                  valorRef: op.valorEstimado,
                  termoBusca: op.objeto.split(" ").slice(0, 6).join(" "),
                  custoFornecedor: 0,
                  frete: 0,
                  impostoPerc: gp.defaultImposto,
                  margemPerc: gp.defaultMargem,
                  marcaModelo: "",
                  concorrenteAtual: 0,
                  meuLanceAtual: 0,
                },
              ];

      const newTender: Tender = {
        id: newId,
        orgao: op.orgao,
        numeroPregao: `${op.modalidade} (${op.numeroControlePNCP?.slice(-9) || "PNCP"})`,
        portal: op.portal || "Compras.gov.br",
        linkDisputa: sanitizeHttpUrl(op.linkPncp) || exactUrl,
        objeto: op.objeto,
        dataSessao: op.dataEncerramento,
        prazoImpugnacao: op.dataEncerramento,
        valorEstimado: op.valorEstimado,
        categoria: op.categoria,
        criterioJulgamento: "Menor Preço por Item",
        status: "Em Cotação",
        resultado: "Em Andamento",
        valorFinalVencedor: 0,
        observacaoFinanceiro: "",
        aprovadoPor: "",
        dataAprovacao: "",
        empenho: {
          numero: "",
          dataRecebimento: "",
          prazoEntregaDias: 10,
          qtdConferida: "",
          valorConferido: 0,
          statusExecucao: "Aguardando Empenho",
        },
        dossieDisputa: [
          { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
          { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
          {
            id: `dd-${Date.now()}-3`,
            nome: "Declarações Lei 14.133/2021 & ME/EPP",
            status: "Anexado",
          },
        ],
        historicoLances: [],
        riscos: {
          qualificacaoTecnica:
            "Regularidade fiscal Federal, FGTS, CNDT e habilitação conforme instrumento convocatório.",
          amostras: "Informar marca e modelo exatos na proposta.",
          entregaGarantia: `Entrega em ${op.municipio || "Local do Órgão"}/${
            op.uf || "BR"
          }. Garantia legal mínima de 90 dias.`,
          alertasCriticos: `Conferir regras específicas do portal ${
            op.portal || "Compras.gov.br"
          } e frete CIF.`,
        },
        itens: mappedItems,
      };

      const nextList = [newTender, ...tendersRef.current];
      setTenders(nextList);
      mirrorTenderToSupabase(newTender);
      triggerAutomationStageSafeRef.current?.("selecao_oportunidade", newTender, op);
      syncRobotMonitorsRef.current?.(nextList);
      onCloseRadarOpportunity?.();
      setSelectedTenderId(newId);
      setBiddingTenderId(newId);
      setAnalysisSubTab("cotacao");
      onNavigateTab?.("analisador");
      emitAuthAudit(
        newTender.numeroPregao,
        `Importou oportunidade do PNCP (${newTender.orgao}) com ${mappedItems.length} item(ns) para cotação.`,
        { modulo: "Licitações", operacao: "CREATE", registro_id: newId }
      );
      showToast(`Edital importado com ${mappedItems.length} item(ns) e salvo na nuvem!`);
      return newTender;
    },
    [
      emitAuthAudit,
      globalParamsRef,
      mirrorTenderToSupabase,
      onCloseRadarOpportunity,
      onNavigateTab,
      showToast,
      syncRobotMonitorsRef,
      triggerAutomationStageSafeRef,
    ]
  );

  const handlePrepareEditalRfqPipeline = useCallback(
    (op: RadarOpportunity, fetchedItems: PncpItemDetail[]) => {
      const created = handleImportRadarWithItems(op, fetchedItems);
      setPendingRfqPipelineTenderId(created.id);
    },
    [handleImportRadarWithItems]
  );

  const handleImportRadarToTender = useCallback(
    (op: RadarOpportunity) => {
      handleImportRadarWithItems(op, []);
    },
    [handleImportRadarWithItems]
  );

  const updateTenderItem = useCallback(
    (
      tenderId: string,
      itemId: string,
      field: keyof TenderItem,
      value:
        | number
        | string
        | SupplierQuoteOption[]
        | PricingHistoryEntry[]
        | ItemBiddingStrategy
    ) => {
      const targetTender = tendersRef.current.find((t) => t.id === tenderId);
      if (!targetTender) return;
      const nextItens = targetTender.itens.map((it) =>
        it.id === itemId ? { ...it, [field]: value } : it
      );
      setTenders((prev) =>
        prev.map((t) => (t.id === tenderId ? { ...t, itens: nextItens } : t))
      );

      if (supabaseUserIdRef.current) {
        const existingTimer = tenderItemsTimerRef.current.get(tenderId);
        if (existingTimer) clearTimeout(existingTimer);
        tenderItemsTimerRef.current.set(
          tenderId,
          setTimeout(() => {
            const latest = tendersRef.current.find((t) => t.id === tenderId);
            if (latest) {
              mirrorTenderToSupabase({ ...latest, itens: nextItens });
            }
          }, 350)
        );
      }
    },
    [mirrorTenderToSupabase, supabaseUserIdRef]
  );

  const handleApplyBatchMarginAndTax = useCallback(() => {
    if (!selectedTender) return;
    const nextItens = selectedTender.itens.map((it) => ({
      ...it,
      margemPerc: Number(batchMarginInput),
      impostoPerc: Number(batchTaxInput),
    }));
    const updatedTender: Tender = { ...selectedTender, itens: nextItens };
    setTenders((prev) =>
      prev.map((t) => (t.id === selectedTender.id ? updatedTender : t))
    );
    mirrorTenderToSupabase(updatedTender);
    emitAuthAudit(
      selectedTender.numeroPregao,
      `Aplicou margem global de ${batchMarginInput}% e imposto de ${batchTaxInput}% em todos os itens.`,
      { modulo: "Licitações", operacao: "UPDATE", registro_id: selectedTender.id }
    );
    showToast(
      `Margem de ${batchMarginInput}% e imposto de ${batchTaxInput}% aplicados e salvos!`
    );
  }, [
    batchMarginInput,
    batchTaxInput,
    emitAuthAudit,
    mirrorTenderToSupabase,
    selectedTender,
    showToast,
  ]);

  const handleAnalyzeEditalWithAI = useCallback(
    async (linkDisputa?: string) => {
      if (!newEditalText.trim() && !newEditalPdf.base64) {
        showToast("Cole o texto do edital ou anexe um arquivo PDF primeiro.", "error");
        return;
      }
      setAnalyzingEdital(true);
      try {
        const gp = globalParamsRef.current;
        const response = await apiFetch("/api/analyze-bid", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            editalText: newEditalText,
            portal: newEditalPortal,
            pdfBase64: newEditalPdf.base64 || undefined,
            defaultImposto: gp.defaultImposto,
            defaultMargem: gp.defaultMargem,
          }),
        });
        const parsed = await safeParseApiResponse<{
          orgao: string;
          numeroPregao: string;
          objeto: string;
          valorEstimado: number;
          criterioJulgamento: string;
          riscos: Tender["riscos"];
          itens: TenderItem[];
        }>(response, {
          requiredFields: ["itens"],
          defaultError: "Falha na análise IA",
        });

        const newId = `lic-${Date.now()}`;
        const created: Tender = {
          id: newId,
          orgao: parsed.orgao || "Órgão Licitante",
          numeroPregao: parsed.numeroPregao || "Dispensa / Pregão",
          portal: newEditalPortal,
          linkDisputa: sanitizeHttpUrl(linkDisputa) || "",
          objeto: parsed.objeto || "Objeto extraído do edital",
          dataSessao: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
          prazoImpugnacao: new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
          valorEstimado: Number(parsed.valorEstimado) || 0,
          criterioJulgamento: parsed.criterioJulgamento || "Menor Preço por Item",
          status: "Em Cotação",
          resultado: "Em Andamento",
          valorFinalVencedor: 0,
          observacaoFinanceiro: "",
          aprovadoPor: "",
          dataAprovacao: "",
          empenho: {
            numero: "",
            dataRecebimento: "",
            prazoEntregaDias: 10,
            qtdConferida: "",
            valorConferido: 0,
            statusExecucao: "Aguardando Empenho",
          },
          dossieDisputa: [
            { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
            { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
            { id: `dd-${Date.now()}-3`, nome: "Declarações Lei 14.133/2021", status: "Anexado" },
          ],
          historicoLances: [],
          riscos: parsed.riscos,
          itens: parsed.itens || [],
        };

        setTenders((prev) => [created, ...prev]);
        mirrorTenderToSupabase(created);
        setSelectedTenderId(newId);
        setBiddingTenderId(newId);
        setShowNewTenderModal(false);
        setExternalImportOpen(false);
        setNewEditalText("");
        setNewEditalPdf({ base64: "", name: "" });
        setAnalysisSubTab("cotacao");
        onNavigateTab?.("analisador");
        emitAuthAudit(
          created.numeroPregao,
          `Analisou edital via IA e extraiu ${created.itens.length} itens.`,
          { modulo: "Licitações", operacao: "CREATE", registro_id: newId }
        );
        showToast("Edital analisado com IA e salvo!");
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Erro ao processar edital com IA.";
        showToast(msg, "error");
      } finally {
        setAnalyzingEdital(false);
      }
    },
    [
      apiFetch,
      emitAuthAudit,
      globalParamsRef,
      mirrorTenderToSupabase,
      newEditalPdf.base64,
      newEditalPortal,
      newEditalText,
      onNavigateTab,
      showToast,
    ]
  );

  const handleCreateManualTender = useCallback(
    (draft: ManualTenderDraft) => {
      const gp = globalParamsRef.current;
      const newId = `lic-${Date.now()}`;
      const items: TenderItem[] = draft.itens.map((it, idx) => ({
        id: `it-${Date.now()}-${idx}`,
        numero: idx + 1,
        descricao: it.descricao,
        unidade: it.unidade || "UN",
        qtd: Math.max(1, Number(it.qtd) || 1),
        valorRef: Math.max(0, Number(it.valorRef) || 0),
        termoBusca: it.descricao.split(" ").slice(0, 6).join(" "),
        custoFornecedor: Math.max(0, Number(it.custoFornecedor) || 0),
        frete: Math.max(0, Number(it.frete) || 0),
        impostoPerc: Math.max(0, Number(it.impostoPerc) ?? gp.defaultImposto),
        margemPerc: Math.max(0, Number(it.margemPerc) ?? gp.defaultMargem),
        marcaModelo: "",
        concorrenteAtual: 0,
        meuLanceAtual: 0,
      }));
      const valorEstimado = items.reduce(
        (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.valorRef) || 0),
        0
      );
      const created: Tender = {
        id: newId,
        orgao: draft.orgao,
        numeroPregao: draft.numeroPregao,
        portal: draft.portal || "Compras.gov.br",
        linkDisputa: sanitizeHttpUrl(draft.linkDisputa) || "",
        objeto: draft.objeto,
        dataSessao: draft.dataSessao || new Date().toISOString(),
        prazoImpugnacao: draft.dataSessao || new Date().toISOString(),
        valorEstimado,
        criterioJulgamento: "Menor Preço por Item",
        status: "Em Cotação",
        resultado: "Em Andamento",
        valorFinalVencedor: 0,
        observacaoFinanceiro: "",
        aprovadoPor: "",
        dataAprovacao: "",
        empenho: {
          numero: "",
          dataRecebimento: "",
          prazoEntregaDias: 10,
          qtdConferida: "",
          valorConferido: 0,
          statusExecucao: "Aguardando Empenho",
        },
        dossieDisputa: [
          { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
          { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
          {
            id: `dd-${Date.now()}-3`,
            nome: "Declarações Lei 14.133/2021 & ME/EPP",
            status: "Anexado",
          },
        ],
        historicoLances: [],
        riscos: {
          qualificacaoTecnica: "Conferir exigências de habilitação do edital.",
          amostras: "Informar marca/modelo na proposta comercial.",
          entregaGarantia: "Verificar prazo e endereço de entrega no Termo de Referência.",
          alertasCriticos: `Conferir regras do portal ${
            draft.portal || "Compras.gov.br"
          } e custos de frete.`,
        },
        itens: items,
      };

      setTenders((prev) => [created, ...prev]);
      mirrorTenderToSupabase(created);
      setSelectedTenderId(newId);
      setBiddingTenderId(newId);
      setShowNewTenderModal(false);
      setExternalImportOpen(false);
      emitAuthAudit(
        created.numeroPregao,
        `Cadastrou manualmente o pregão ${created.numeroPregao} (${created.orgao} • ${created.portal}) com ${items.length} item(ns).`,
        { modulo: "Licitações", operacao: "CREATE", registro_id: newId }
      );
      showToast(`Pregão "${created.numeroPregao}" cadastrado e pronto para disputa!`);
    },
    [emitAuthAudit, globalParamsRef, mirrorTenderToSupabase, showToast]
  );

  const handleUpdateTenderMeta = useCallback(
    (
      tenderId: string,
      patch: Partial<
        Pick<
          Tender,
          | "numeroPregao"
          | "orgao"
          | "portal"
          | "linkDisputa"
          | "dataSessao"
          | "objeto"
          | "executedPortalBids"
          | "pregoeiroChat"
        >
      >
    ) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const updatedTender: Tender = { ...target, ...patch };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      const timerKey = `meta-${tenderId}`;
      const existingTimer = tenderItemsTimerRef.current.get(timerKey);
      if (existingTimer) clearTimeout(existingTimer);
      tenderItemsTimerRef.current.set(
        timerKey,
        setTimeout(() => {
          const latest = tendersRef.current.find((t) => t.id === tenderId);
          if (latest) {
            mirrorTenderToSupabase(latest);
          }
        }, 350)
      );
    },
    [mirrorTenderToSupabase]
  );

  const handleAddTenderItem = useCallback(
    (tenderId: string) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const gp = globalParamsRef.current;
      const nextNum =
        target.itens.length > 0
          ? Math.max(...target.itens.map((it) => Number(it.numero) || 0)) + 1
          : 1;
      const newItem: TenderItem = {
        id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        numero: nextNum,
        descricao: `Item ${nextNum} — Especificação do Edital`,
        unidade: "UN",
        qtd: 1,
        valorRef: 0,
        termoBusca: "",
        custoFornecedor: 0,
        frete: 0,
        impostoPerc: gp.defaultImposto,
        margemPerc: gp.defaultMargem,
        marcaModelo: "",
        concorrenteAtual: 0,
        meuLanceAtual: 0,
      };
      const nextItens = [...target.itens, newItem];
      const updatedTender: Tender = { ...target, itens: nextItens };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      showToast(`Item #${nextNum} adicionado ao pregão!`);
    },
    [globalParamsRef, mirrorTenderToSupabase, showToast]
  );

  const handleRemoveTenderItem = useCallback(
    (tenderId: string, itemId: string) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const nextItens = target.itens
        .filter((it) => it.id !== itemId)
        .map((it, idx) => ({ ...it, numero: idx + 1 }));
      const updatedTender: Tender = { ...target, itens: nextItens };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      showToast("Item removido do pregão.", "info");
    },
    [mirrorTenderToSupabase, showToast]
  );

  const handleRunAdAuditor = useCallback(async () => {
    if (!auditorModal.adText.trim() || !auditorModal.item) return;
    setAuditorModal((prev) => ({ ...prev, loading: true, result: null }));
    try {
      const res = await apiFetch("/api/audit-ad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemDescription: auditorModal.item.descricao,
          adText: auditorModal.adText,
        }),
      });
      const data = await safeParseApiResponse<{ verdict: string; explanation: string }>(
        res,
        {
          requiredFields: ["verdict", "explanation"],
          defaultError: "Falha ao auditar anúncio",
        }
      );
      setAuditorModal((prev) => ({
        ...prev,
        loading: false,
        result: `[${data.verdict}]\n${data.explanation}`,
      }));
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Erro ao auditar compatibilidade.";
      setAuditorModal((prev) => ({ ...prev, loading: false, result: `Erro: ${msg}` }));
    }
  }, [apiFetch, auditorModal.adText, auditorModal.item]);

  const generateLegalDocumentText = useCallback(
    (type: LegalDocType, motivo: string, tenderOverride?: Tender): string => {
      const targetTender = tenderOverride || selectedTender;
      if (!targetTender) return "";
      const company = companyRef.current;
      const hoje = new Date().toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });
      const principalRep =
        company.sociosRepresentantes?.find((r) => r.principal) ||
        company.sociosRepresentantes?.[0];
      const repNome = principalRep?.nome || company.representante;
      const repCpf = principalRep?.cpf || company.cpfRepresentante;
      const repCargo = principalRep?.cargo || company.cargoRepresentante;

      if (type === "esclarecimento" || type === "impugnacao") {
        const titulo =
          type === "impugnacao"
            ? "IMPUGNAÇÃO AO EDITAL / AVISO DE CONTRATAÇÃO DIRETA"
            : "PEDIDO DE ESCLARECIMENTO";
        return (
          `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / PREGOEIRO(A) DO(A) ${targetTender.orgao.toUpperCase()}\n\n` +
          `Ref.: ${targetTender.numeroPregao}\n` +
          `Objeto: ${targetTender.objeto}\n\n` +
          `${company.razaoSocial}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${company.cnpj}, com sede na ${company.endereco}, vem, tempestivamente, com fulcro no art. 164 da Lei nº 14.133/2021, apresentar o presente\n\n` +
          `${titulo}\n\n` +
          `1. DOS FATOS E FUNDAMENTOS\n` +
          `Ao analisar as condições do instrumento convocatório em epígrafe, verificou-se a seguinte questão que demanda esclarecimento/retificação para garantir a ampla competitividade e a seleção da proposta mais vantajosa (art. 11 da Lei nº 14.133/2021):\n` +
          `• Ponto Questionado: ${motivo}.\n\n` +
          `2. DO PEDIDO\n` +
          `Diante do exposto, requer o recebimento e acolhimento da presente manifestação, esclarecendo ou retificando o Termo de Referência antes da abertura da sessão pública.\n\n` +
          `Nestes termos, pede deferimento.\n` +
          `${hoje}.\n\n` +
          `_____________________________________________________\n` +
          `${repNome} — ${repCargo}\n` +
          `${company.razaoSocial} | CNPJ: ${company.cnpj}`
        );
      }

      if (type === "recurso") {
        return (
          `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / AUTORIDADE COMPETENTE DO(A) ${targetTender.orgao.toUpperCase()}\n\n` +
          `Ref.: ${targetTender.numeroPregao}\n\n` +
          `RAZÕES DE RECURSO ADMINISTRATIVO (Art. 165, I da Lei nº 14.133/2021)\n\n` +
          `Recorrente: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n\n` +
          `1. DA TEMPESTIVIDADE E SÍNTESE DOS FATOS\n` +
          `Manifestada tempestivamente a intenção de recorrer durante a sessão pública, apresenta-se as razões recursais em face da decisão que: ${motivo}.\n\n` +
          `2. DO DIREITO E DA VINCULAÇÃO AO EDITAL\n` +
          `Nos termos dos arts. 5º e 59 da Lei nº 14.133/2021, o julgamento deve observar estritamente os critérios objetivos do edital, devendo ser desclassificada a proposta que desconforme com as especificações técnicas exigidas ou que não comprove exequibilidade.\n\n` +
          `3. DO PEDIDO\n` +
          `Requer o provimento do presente recurso para reformar a decisão recorrida, prosseguindo-se com a convocação da proposta subsequente habilitada.\n\n` +
          `${hoje}.\n\n` +
          `_____________________________________________________\n` +
          `${repNome} — ${repCargo}\n` +
          `${company.razaoSocial} | CNPJ: ${company.cnpj}`
        );
      }

      if (type === "contrarrazoes") {
        return (
          `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / AUTORIDADE COMPETENTE DO(A) ${targetTender.orgao.toUpperCase()}\n\n` +
          `Ref.: ${targetTender.numeroPregao}\n` +
          `Objeto: ${targetTender.objeto}\n\n` +
          `CONTRARRAZÕES AO RECURSO ADMINISTRATIVO (Art. 165, § 4º da Lei nº 14.133/2021)\n\n` +
          `Recorrida: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n\n` +
          `1. DA TEMPESTIVIDADE E SÍNTESE DA DECISÃO RECORRIDA\n` +
          `Intimada para apresentar contrarrazões ao recurso administrativo interposto nos autos do processo em epígrafe, a empresa Recorrida vem demonstrar a plena legalidade da decisão que a declarou vencedora/habilitada, especialmente quanto ao ponto alegado: ${motivo}.\n\n` +
          `2. DO ATENDIMENTO INTEGRAL AO EDITAL E DA VANTAJOSIDADE\n` +
          `A proposta comercial e os documentos de habilitação apresentados pela Recorrida cumprem integralmente as especificações do Termo de Referência e os princípios da vinculação ao edital, isonomia e seleção da proposta mais vantajosa (arts. 5º e 11 da Lei nº 14.133/2021), sendo improcedentes as razões recursais.\n\n` +
          `3. DO PEDIDO\n` +
          `Diante do exposto, requer o total DESPROVIMENTO do recurso administrativo interposto, mantendo-se incólume a decisão do(a) Pregoeiro(a) / Agente de Contratação com a consequente adjudicação e homologação do certame.\n\n` +
          `${hoje}.\n\n` +
          `_____________________________________________________\n` +
          `${repNome} — ${repCargo}\n` +
          `${company.razaoSocial} | CNPJ: ${company.cnpj}`
        );
      }

      return (
        `DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021 E LC Nº 123/2006)\n\n` +
        `À(O): ${targetTender.orgao}\n` +
        `Processo: ${targetTender.numeroPregao}\n\n` +
        `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj}, sediada em ${company.endereco}, por intermédio de seu representante legal ${repNome}, CPF nº ${repCpf}, DECLARA, sob as penas da lei:\n\n` +
        `1. HABILITAÇÃO: Que atende plenamente aos requisitos de habilitação exigidos no instrumento convocatório, respondendo pela veracidade das informações prestadas (art. 63, I da Lei nº 14.133/2021);\n` +
        `2. INEXISTÊNCIA DE IMPEDIMENTO: Que não está impedida de licitar ou contratar com a Administração Pública e não possui fatos supervenientes impeditivos;\n` +
        `3. TRABALHO DE MENOR: Que não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 anos, salvo na condição de aprendiz a partir de 14 anos (art. 7º, XXXIII da CF/88);\n` +
        `4. RESERVA DE CARGOS: Que cumpre as exigências de reserva de cargos para pessoa com deficiência e para reabilitado da Previdência Social previstas em lei (art. 63, IV da Lei nº 14.133/2021);\n` +
        `5. PROPOSTA INDEPENDENTE E CUSTOS: Que sua proposta econômica compreende a integralidade dos custos para atendimento dos direitos trabalhistas e entrega total do objeto (art. 63, § 1º da Lei nº 14.133/2021);\n` +
        `6. ENQUADRAMENTO ME/EPP: Que se enquadra como ${company.enquadramento}, fazendo jus ao tratamento diferenciado da Lei Complementar nº 123/2006 e observando o limite de receita bruta do art. 4º, § 2º da Lei nº 14.133/2021.\n\n` +
        `${hoje}.\n\n` +
        `_____________________________________________________\n` +
        `${repNome} — ${repCargo}\n` +
        `${company.razaoSocial} | CNPJ: ${company.cnpj}`
      );
    },
    [companyRef, selectedTender]
  );

  const handleQuickUndercut = useCallback(
    (
      tender: Tender,
      item: TenderItem,
      mode: "0.01" | "0.5%" | "1%" | "0.10" | "0.50" | "1.00"
    ) => {
      const rival = Number(item.concorrenteAtual) || Number(item.valorRef) || 0;
      if (rival <= 0) {
        showToast(
          "Informe primeiro o valor do Melhor Lance Concorrente (ou Valor de Referência).",
          "info"
        );
        return;
      }
      let nextBid = rival;
      if (mode === "0.01") nextBid = Math.max(0.01, rival - 0.01);
      if (mode === "0.5%") nextBid = Math.max(0.01, rival * 0.995);
      if (mode === "1%") nextBid = Math.max(0.01, rival * 0.99);
      if (mode === "0.10") nextBid = Math.max(0.01, rival - 0.1);
      if (mode === "0.50") nextBid = Math.max(0.01, rival - 0.5);
      if (mode === "1.00") nextBid = Math.max(0.01, rival - 1.0);

      nextBid = Number(nextBid.toFixed(2));
      updateTenderItem(tender.id, item.id, "meuLanceAtual", nextBid);
    },
    [showToast, updateTenderItem]
  );

  const handleRegisterBidLog = useCallback(
    (tender: Tender, item: TenderItem, isSafe: boolean) => {
      const bidVal = Number(item.meuLanceAtual) || 0;
      if (bidVal <= 0) return;

      const newEntry = {
        id: `hl-${Date.now()}`,
        itemNumero: item.numero,
        valor: bidVal,
        horario: new Date().toLocaleTimeString("pt-BR"),
        status: isSafe ? "Lance Seguro" : "Abaixo do Piso!",
      };

      const nextHistory = [newEntry, ...(tender.historicoLances || [])].slice(0, 100);
      const updatedTender: Tender = { ...tender, historicoLances: nextHistory };
      setTenders((prev) => prev.map((t) => (t.id === tender.id ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);

      emitAuthAudit(
        tender.numeroPregao,
        `Registrou lance de ${formatCurrency(bidVal)} no Item #${item.numero} (${newEntry.status}).`,
        { modulo: "Licitações", operacao: "UPDATE", registro_id: tender.id }
      );
      showToast(`Lance de ${formatCurrency(bidVal)} registrado no histórico da sessão!`);
    },
    [emitAuthAudit, mirrorTenderToSupabase, showToast]
  );

  const handleBatchApproveTenders = useCallback(
    (
      idsToApprove: string[],
      options?: {
        justificativaOverride?: string;
        gatePendencias?: Record<string, string[]>;
        cguStatus?: string;
      }
    ) => {
      if (!idsToApprove || idsToApprove.length === 0) return;
      const approver = authUser?.nome || "Administrador";
      const actorId = supabaseUserIdRef.current || authUser?.id || "";
      const approvedAt = new Date().toISOString();
      const ressalva = options?.justificativaOverride?.trim();
      const obs = ressalva
        ? `Aprovado com ressalva de Compliance: ${ressalva}`
        : "Preços e margens aprovados para disputa.";

      const snapshotTenders = tendersRef.current;
      setTenders((prev) =>
        prev.map((t) =>
          idsToApprove.includes(t.id)
            ? {
                ...t,
                status: "Aprovado para Disputa",
                aprovadoPor: approver,
                dataAprovacao: approvedAt,
                observacaoFinanceiro: obs,
              }
            : t
        )
      );

      for (const t of snapshotTenders) {
        if (idsToApprove.includes(t.id)) {
          const nextTender: Tender = {
            ...t,
            status: "Aprovado para Disputa",
            aprovadoPor: approver,
            dataAprovacao: approvedAt,
            observacaoFinanceiro: obs,
          };
          mirrorTenderToSupabase(nextTender);
          triggerAutomationStageSafeRef.current?.("aprovacao_participacao", nextTender);

          if (ressalva) {
            const pendencias = options?.gatePendencias?.[t.id] || [];
            void recordComplianceGateOverrideInSupabase({
              empresaId: activeEmpresaId,
              tender: nextTender,
              actorId,
              actorName: approver,
              justificativa: ressalva,
              pendencias,
              cguStatus: options?.cguStatus || "",
            });
          }
        }
      }

      emitAuthAudit(
        `Lote (${idsToApprove.length} licitações)`,
        ressalva
          ? `Aprovou ${idsToApprove.length} cotação(ões) com ressalva de Compliance: ${ressalva}`
          : `Aprovou ${idsToApprove.length} cotação(ões) em lote para disputa.`,
        {
          modulo: "Financeiro",
          operacao: "APPROVE",
          registro_id: idsToApprove.join(","),
          depois: {
            aprovados: idsToApprove,
            aprovadoPor: approver,
            dataAprovacao: approvedAt,
            ...(ressalva ? { complianceOverrideJustificativa: ressalva } : {}),
          },
        }
      );
      showToast(
        ressalva
          ? `${idsToApprove.length} cotação(ões) aprovada(s) com ressalva registrada!`
          : `${idsToApprove.length} cotação(ões) aprovada(s) para disputa!`
      );
    },
    [
      activeEmpresaId,
      authUser?.id,
      authUser?.nome,
      emitAuthAudit,
      mirrorTenderToSupabase,
      showToast,
      supabaseUserIdRef,
      triggerAutomationStageSafeRef,
    ]
  );

  const handleRequestApproval = useCallback(
    (tender: Tender) => {
      const updatedTender: Tender = {
        ...tender,
        status: "Aguardando Aprovação Financeira",
      };
      setTenders((prev) => prev.map((t) => (t.id === tender.id ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      setApprovalWhatsappModal({ open: true, tender });
      emitAuthAudit(tender.numeroPregao, "Solicitou aprovação financeira de preços.", {
        modulo: "Licitações",
        operacao: "STATUS",
        registro_id: tender.id,
      });
    },
    [emitAuthAudit, mirrorTenderToSupabase]
  );

  const handleRejectApprovalConfirm = useCallback(
    (reason: string) => {
      const targetId = rejectModal.tenderId;
      const targetTender = targetId
        ? tendersRef.current.find((t) => t.id === targetId)
        : undefined;
      setTenders((prev) =>
        prev.map((t) =>
          t.id === targetId
            ? { ...t, status: "Ajuste Solicitado", observacaoFinanceiro: reason }
            : t
        )
      );
      if (targetTender) {
        mirrorTenderToSupabase({
          ...targetTender,
          status: "Ajuste Solicitado",
          observacaoFinanceiro: reason,
        });
      }
      emitAuthAudit(
        "Aprovação Financeira",
        `Devolveu cotação solicitando ajuste: ${reason}`,
        { modulo: "Financeiro", operacao: "REJECT", registro_id: targetId || undefined }
      );
      setRejectModal({ open: false, tenderId: null });
      showToast("Cotação devolvida para ajuste.", "info");
    },
    [emitAuthAudit, mirrorTenderToSupabase, rejectModal.tenderId, showToast]
  );

  const handleUpdateEmpenho = useCallback(
    (tenderId: string, patch: Partial<TenderEmpenho>) => {
      const current = tendersRef.current.find((t) => t.id === tenderId);
      if (!current) return;
      const nextEmpenho = { ...current.empenho, ...patch };
      const updatedTender: Tender = { ...current, empenho: nextEmpenho };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      if (nextEmpenho.numero?.trim()) {
        triggerPlaybookSafeRef?.current?.("empenho_recebido", {
          entityId: `${tenderId}:${nextEmpenho.numero.trim()}`,
          entityLabel: `Empenho ${nextEmpenho.numero.trim()} — ${current.numeroPregao}`,
          tenderId: current.id,
          numeroPregao: current.numeroPregao,
        });
      }
    },
    [mirrorTenderToSupabase, triggerPlaybookSafeRef]
  );

  const handleUpdateDossieStatus = useCallback(
    (tenderId: string, docId: string, status: Tender["dossieDisputa"][number]["status"]) => {
      const current = tendersRef.current.find((t) => t.id === tenderId);
      if (!current) return;
      const nextDossie = current.dossieDisputa.map((d) =>
        d.id === docId ? { ...d, status } : d
      );
      const updatedTender: Tender = { ...current, dossieDisputa: nextDossie };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
    },
    [mirrorTenderToSupabase]
  );

  const handleUploadDossieFile = useCallback(
    async (tenderId: string, docId: string, file: File) => {
      const current = tendersRef.current.find((t) => t.id === tenderId);
      if (!current) return;
      try {
        const uploaded = await uploadDocumentToSupabaseStorage(
          file,
          `disputa/${tenderId}/${docId}`
        );
        const nextDossie = current.dossieDisputa.map((d) =>
          d.id === docId
            ? {
                ...d,
                status: "Anexado",
                arquivoNome: uploaded.fileName,
                arquivoPath: uploaded.path,
              }
            : d
        );
        const updatedTender: Tender = { ...current, dossieDisputa: nextDossie };
        setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
        mirrorTenderToSupabase(updatedTender);
        emitAuthAudit(
          current.numeroPregao,
          `Anexou documento de disputa "${uploaded.fileName}" no bucket documentos-nfs.`,
          { modulo: "Documentação", operacao: "UPDATE", registro_id: tenderId }
        );
        showToast(`Arquivo "${uploaded.fileName}" salvo no Supabase Storage!`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : "Erro ao enviar documento para o Supabase Storage.",
          "error"
        );
      }
    },
    [emitAuthAudit, mirrorTenderToSupabase, showToast]
  );

  const handleAssignResponsible = useCallback(
    (tenderId: string, user: { id: string; nome: string; cargo: string }) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const patch = {
        responsavel_id: user.id,
        responsavel_nome: user.nome,
        responsavel_cargo: user.cargo,
      };
      const updatedTender: Tender = { ...target, ...patch };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      emitAuthAudit(
        target.numeroPregao,
        `Atribuiu responsabilidade da licitação para ${user.nome} (${user.cargo}).`,
        { modulo: "Licitações", operacao: "UPDATE", registro_id: tenderId }
      );
      showToast(`Responsável definido: ${user.nome}`);
    },
    [emitAuthAudit, mirrorTenderToSupabase, showToast]
  );

  const handleAssumeTender = useCallback(
    (tenderId: string) => {
      handleAssignResponsible(tenderId, {
        id: supabaseUser?.id || authUser.id || "local-user",
        nome: currentActorName,
        cargo: authUser.cargo || activeRole,
      });
    },
    [
      activeRole,
      authUser.cargo,
      authUser.id,
      currentActorName,
      handleAssignResponsible,
      supabaseUser?.id,
    ]
  );

  const handleUpdateTenderRequirements = useCallback(
    (tenderId: string, requirements: TenderRequirement[]) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const updated: Tender = { ...target, exigenciasEdital: requirements };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updated : t)));
      mirrorTenderToSupabase(updated);
    },
    [mirrorTenderToSupabase]
  );

  const handleExtractEditalRequirements = useCallback(
    async (tender: Tender, editalText?: string, pdfBase64?: string): Promise<void> => {
      if (!editalText?.trim() && !pdfBase64) {
        if (tender.exigenciasEdital && tender.exigenciasEdital.length > 0) {
          showToast(
            `Reutilizando ${tender.exigenciasEdital.length} exigência(s) já extraída(s) deste edital (sem nova chamada à IA).`,
            "info"
          );
          return;
        }
        const normPregao = tender.numeroPregao.trim().toLowerCase();
        const normOrgao = tender.orgao.trim().toLowerCase();
        const savedAnalysis = offerAnalyses.find(
          (a) =>
            (a.importedTenderId === tender.id ||
              (Boolean(a.numeroPregao) &&
                a.numeroPregao!.trim().toLowerCase() === normPregao &&
                a.orgao.trim().toLowerCase() === normOrgao)) &&
            Array.isArray(a.exigencias) &&
            a.exigencias.length > 0
        );
        if (savedAnalysis) {
          const mapped: TenderRequirement[] = savedAnalysis.exigencias.map((ex, idx) => ({
            id: `req-reused-${Date.now()}-${idx}`,
            categoria: ex.categoria,
            titulo: ex.titulo,
            descricao: ex.descricao,
            obrigatorio: ex.obrigatorio,
            documentoSugeridoId: ex.documentoSugeridoId,
          }));
          handleUpdateTenderRequirements(tender.id, mapped);
          emitAuthAudit(
            tender.numeroPregao,
            `Reutilizou ${mapped.length} exigência(s) já salva(s) do Analisador de Ofertas (sem chamar IA).`,
            { modulo: "Licitações", operacao: "UPDATE", registro_id: tender.id }
          );
          showToast(
            `Reutilizando ${mapped.length} exigência(s) já extraída(s) deste edital (sem nova chamada à IA).`,
            "info"
          );
          return;
        }
      }

      try {
        if (editalText?.trim() || pdfBase64 || tender.objeto) {
          const res = await apiFetch("/api/tender/extract-requirements", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              editalText,
              pdfBase64,
              objeto: tender.objeto,
              orgao: tender.orgao,
              numeroPregao: tender.numeroPregao,
            }),
          });
          const data = await safeParseApiResponse<{ exigencias?: TenderRequirement[] }>(
            res,
            {
              requiredFields: ["exigencias"],
              defaultError: "Não foi possível extrair exigências do edital.",
            }
          );
          if (Array.isArray(data.exigencias) && data.exigencias.length > 0) {
            handleUpdateTenderRequirements(tender.id, data.exigencias);
            emitAuthAudit(
              tender.numeroPregao,
              `Extraiu ${data.exigencias.length} exigência(s) de habilitação do edital via IA.`,
              { modulo: "Licitações", operacao: "UPDATE", registro_id: tender.id }
            );
            showToast(`${data.exigencias.length} exigências extraídas do edital!`);
            return;
          }
        }
        const fallbackReqs = getDefaultLei14133Requirements();
        handleUpdateTenderRequirements(tender.id, fallbackReqs);
        showToast("Checklist padrão Lei 14.133/2021 carregado.", "info");
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro ao extrair exigências do edital.",
          "error"
        );
      }
    },
    [
      apiFetch,
      emitAuthAudit,
      handleUpdateTenderRequirements,
      offerAnalyses,
      showToast,
    ]
  );

  const handleSaveOfferAnalysis = useCallback(
    (record: OfferAnalysisRecord) => {
      setOfferAnalyses((prev) => {
        const exists = prev.some((a) => a.id === record.id);
        const next = exists
          ? prev.map((a) => (a.id === record.id ? record : a))
          : [record, ...prev];
        writeTenantLocalJson("nexlic_offer_analyses", next, activeEmpresaId);
        return next;
      });
      if (supabaseUserIdRef.current) {
        void upsertOfferAnalysisInSupabase(record).catch(() => {});
      }
      emitAuthAudit(
        "Analisador de Oferta",
        `Analisou oferta "${record.orgao}" — Veredito: ${record.veredito}.`,
        { modulo: "Licitações", operacao: "CREATE", registro_id: record.id }
      );
    },
    [activeEmpresaId, emitAuthAudit, supabaseUserIdRef]
  );

  const handleDeleteOfferAnalysis = useCallback(
    (analysisId: string) => {
      if (activeRole !== "admin") {
        showToast("Apenas Administradores podem excluir análises salvas.", "error");
        return;
      }
      setOfferAnalyses((prev) => {
        const next = prev.filter((a) => a.id !== analysisId);
        writeTenantLocalJson("nexlic_offer_analyses", next, activeEmpresaId);
        return next;
      });
      if (supabaseUserIdRef.current) {
        void deleteOfferAnalysisInSupabase(analysisId).catch(() => {});
      }
      showToast("Análise de oferta excluída.", "info");
    },
    [activeEmpresaId, activeRole, showToast, supabaseUserIdRef]
  );

  const handleImportOfferAsTender = useCallback(
    (analysis: OfferAnalysisRecord): string | null => {
      const gp = globalParamsRef.current;
      const newId = `lic-${Date.now()}`;
      const mappedItems: TenderItem[] =
        analysis.itens && analysis.itens.length > 0
          ? analysis.itens.map((it, idx) => ({
              id: `it-${Date.now()}-${idx}`,
              numero: Number(it.numero) || idx + 1,
              descricao: it.descricao || analysis.objeto,
              unidade: it.unidade || "UN",
              qtd: Math.max(1, Number(it.qtd) || 1),
              valorRef: Math.max(0, Number(it.valorUnitarioEstimado) || 0),
              termoBusca: (it.descricao || "").split(" ").slice(0, 6).join(" "),
              custoFornecedor: 0,
              frete: 0,
              impostoPerc: gp.defaultImposto,
              margemPerc: gp.defaultMargem,
              marcaModelo: it.marcaReferencia || "",
              concorrenteAtual: 0,
              meuLanceAtual: 0,
            }))
          : [
              {
                id: `it-${Date.now()}-1`,
                numero: 1,
                descricao: analysis.objeto,
                unidade: "UN",
                qtd: 1,
                valorRef: analysis.valorEstimado || 0,
                termoBusca: analysis.objeto.split(" ").slice(0, 6).join(" "),
                custoFornecedor: 0,
                frete: 0,
                impostoPerc: gp.defaultImposto,
                margemPerc: gp.defaultMargem,
                marcaModelo: "",
                concorrenteAtual: 0,
                meuLanceAtual: 0,
              },
            ];

      const mappedReqs: TenderRequirement[] =
        analysis.exigencias && analysis.exigencias.length > 0
          ? analysis.exigencias.map((ex, idx) => ({
              id: `req-${Date.now()}-${idx}`,
              categoria: ex.categoria,
              titulo: ex.titulo,
              descricao: ex.clausulaOuPagina
                ? `${ex.descricao} (${ex.clausulaOuPagina})`
                : ex.descricao,
              obrigatorio: ex.obrigatorio,
              documentoSugeridoId: ex.documentoSugeridoId,
            }))
          : getDefaultLei14133Requirements();

      const created: Tender = {
        id: newId,
        orgao: analysis.orgao,
        numeroPregao:
          analysis.numeroPregao || `Oferta ${analysis.pncpControl || newId.slice(-5)}`,
        portal: analysis.portalDisputa || "Compras.gov.br",
        linkDisputa: sanitizeHttpUrl(analysis.pncpUrl) || "",
        objeto: analysis.objeto,
        dataSessao:
          analysis.dataSessao || new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        prazoImpugnacao:
          analysis.prazoImpugnacao || new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
        valorEstimado: Number(analysis.valorEstimado) || 0,
        criterioJulgamento: analysis.criterioJulgamento || "Menor Preço por Item",
        status: "Em Cotação",
        resultado: "Em Andamento",
        valorFinalVencedor: 0,
        observacaoFinanceiro: "",
        aprovadoPor: "",
        dataAprovacao: "",
        empenho: {
          numero: "",
          dataRecebimento: "",
          prazoEntregaDias: 10,
          qtdConferida: "",
          valorConferido: 0,
          statusExecucao: "Aguardando Empenho",
        },
        dossieDisputa: [
          { id: `dd-${Date.now()}-1`, nome: "Proposta Comercial Assinada", status: "Pendente" },
          { id: `dd-${Date.now()}-2`, nome: "Certidões Fiscais & SICAF", status: "Anexado" },
          {
            id: `dd-${Date.now()}-3`,
            nome: "Declarações Lei 14.133/2021 & ME/EPP",
            status: "Anexado",
          },
        ],
        historicoLances: [],
        riscos: {
          qualificacaoTecnica:
            analysis.exigencias?.map((e) => e.titulo).slice(0, 3).join("; ") ||
            "Verificar exigências do edital.",
          amostras: analysis.garantiasAmostrasMarcas || "Conferir marca/modelo exigidos.",
          entregaGarantia:
            `${analysis.localEntrega || ""} ${analysis.prazoEntrega || ""}`.trim() ||
            "Conferir Termo de Referência.",
          alertasCriticos: (analysis.riscos || []).join(" | ") || "Revisar prazos do certame.",
        },
        itens: mappedItems,
        exigenciasEdital: mappedReqs,
        responsavel_id: supabaseUser?.id || authUser.id,
        responsavel_nome: currentActorName,
        responsavel_cargo: authUser.cargo || activeRole,
      };

      setTenders((prev) => [created, ...prev]);
      mirrorTenderToSupabase(created);

      const updatedAnalysis: OfferAnalysisRecord = { ...analysis, importedTenderId: newId };
      handleSaveOfferAnalysis(updatedAnalysis);

      setSelectedTenderId(newId);
      setBiddingTenderId(newId);
      setAnalysisSubTab("cotacao");
      onNavigateTab?.("analisador");
      emitAuthAudit(
        created.numeroPregao,
        `Importou oferta analisada (${created.orgao}) para Minhas Licitações.`,
        { modulo: "Licitações", operacao: "CREATE", registro_id: newId }
      );
      showToast(
        `Oferta importada para Minhas Licitações com ${mappedItems.length} item(ns)!`
      );
      return newId;
    },
    [
      activeRole,
      authUser.cargo,
      authUser.id,
      currentActorName,
      emitAuthAudit,
      globalParamsRef,
      handleSaveOfferAnalysis,
      mirrorTenderToSupabase,
      onNavigateTab,
      showToast,
      supabaseUser?.id,
    ]
  );

  const handleSaveTenderQuoteRequests = useCallback(
    (
      tenderId: string,
      quoteRequests: SupplierQuoteRequest[],
      auditDescription: string
    ) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const ev: TenderTimelineEvent = {
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tipo: "cotacao",
        titulo: auditDescription,
        usuario: currentActorName,
        perfil: activeRole,
        criadoEm: new Date().toISOString(),
      };
      const nextTimeline = [ev, ...(target.timelineEvents || [])].slice(0, 120);
      const updatedTender: Tender = {
        ...target,
        quoteRequests,
        timelineEvents: nextTimeline,
      };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      emitAuthAudit(target.numeroPregao, auditDescription, {
        modulo: "Licitações",
        operacao: "UPDATE",
        registro_id: tenderId,
      });
    },
    [activeRole, currentActorName, emitAuthAudit, mirrorTenderToSupabase]
  );

  const handleApplyRfqSupplierQuote = useCallback(
    (
      tenderId: string,
      itemId: string,
      quote: {
        fornecedor: string;
        whatsapp?: string;
        precoUnitario: number;
        frete: number;
        prazoEntrega: string;
      },
      updatedQuoteRequests: SupplierQuoteRequest[],
      auditDescription: string
    ) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const nextItens = target.itens.map((it) => {
        if (it.id !== itemId) return it;
        const existingQuotes = Array.isArray(it.cotacoes) ? it.cotacoes : [];
        const otherQuotes = existingQuotes.filter(
          (q) => q.fornecedor.trim().toLowerCase() !== quote.fornecedor.trim().toLowerCase()
        );
        const nextQuotes: SupplierQuoteOption[] = [
          {
            id: `qt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            fornecedor: quote.fornecedor,
            whatsapp: quote.whatsapp || "",
            precoUnitario: quote.precoUnitario,
            frete: quote.frete,
            prazoEntrega: quote.prazoEntrega,
          },
          ...otherQuotes,
        ];
        return {
          ...it,
          custoFornecedor: quote.precoUnitario,
          frete: quote.frete,
          cotacoes: nextQuotes,
        };
      });
      const ev: TenderTimelineEvent = {
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tipo: "cotacao",
        titulo: auditDescription,
        usuario: currentActorName,
        perfil: activeRole,
        criadoEm: new Date().toISOString(),
      };
      const nextTimeline = [ev, ...(target.timelineEvents || [])].slice(0, 120);
      const updatedTender: Tender = {
        ...target,
        itens: nextItens,
        quoteRequests: updatedQuoteRequests,
        timelineEvents: nextTimeline,
      };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      emitAuthAudit(target.numeroPregao, auditDescription, {
        modulo: "Licitações",
        operacao: "UPDATE",
        registro_id: tenderId,
      });
    },
    [activeRole, currentActorName, emitAuthAudit, mirrorTenderToSupabase]
  );

  const handleConfirmSpreadsheetImport = useCallback(
    (payload: ConfirmedSpreadsheetImportPayload, tenderId?: string) => {
      try {
        const today = todayLocalISO();
        const supTarget = suppliers.find((s) => s.id === payload.supplier.id);
        if (supTarget) {
          const mergedProducts = [...(supTarget.produtos || [])];
          for (const entry of payload.catalogEntries) {
            const normEntryName = entry.nome.trim().toLowerCase();
            const existingIdx = mergedProducts.findIndex(
              (p) =>
                (entry.sku && p.sku && p.sku.toLowerCase() === entry.sku.toLowerCase()) ||
                p.nome.trim().toLowerCase() === normEntryName
            );
            const nextProd = {
              id:
                existingIdx >= 0
                  ? mergedProducts[existingIdx].id
                  : `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              nome: entry.nome,
              sku: entry.sku,
              unidade: entry.unidade || "UN",
              categoria: supTarget.categoria,
              prazoEntrega: entry.prazoEntrega || supTarget.prazoEntrega,
              preco: entry.preco,
              dataCotacao: today,
            };
            if (existingIdx >= 0) {
              mergedProducts[existingIdx] = nextProd;
            } else {
              mergedProducts.unshift(nextProd);
            }
          }
          const updatedSup: Supplier = { ...supTarget, produtos: mergedProducts };
          setSuppliers((prev) =>
            prev.map((s) => (s.id === supTarget.id ? updatedSup : s))
          );
          if (supabaseUserIdRef.current) {
            void upsertSupplierInSupabase(updatedSup).catch(() => {});
          }
        }

        if (tenderId && payload.tenderMatches.length > 0) {
          const tTarget = tendersRef.current.find((t) => t.id === tenderId);
          if (tTarget) {
            const matchByItem = new Map(payload.tenderMatches.map((m) => [m.itemId, m]));
            const supplierName =
              payload.supplier.nomeFantasia || payload.supplier.razaoSocial;
            const nextItens = tTarget.itens.map((it) => {
              const m = matchByItem.get(it.id);
              if (!m) return it;
              const existingQuotes = Array.isArray(it.cotacoes) ? it.cotacoes : [];
              const others = existingQuotes.filter(
                (q) =>
                  q.fornecedor.trim().toLowerCase() !== supplierName.trim().toLowerCase()
              );
              const nextQuotes: SupplierQuoteOption[] = [
                {
                  id: `qt-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  fornecedor: supplierName,
                  whatsapp: payload.supplier.whatsapp || "",
                  precoUnitario: m.preco,
                  frete: it.frete || 0,
                  prazoEntrega:
                    m.prazoEntrega || payload.supplier.prazoEntrega || "A combinar",
                },
                ...others,
              ];
              return {
                ...it,
                custoFornecedor: m.preco,
                cotacoes: nextQuotes,
              };
            });
            const ev: TenderTimelineEvent = {
              id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              tipo: "cotacao",
              titulo: `Planilha "${payload.fileName}" importada (${supplierName})`,
              detalhe: `${payload.tenderMatches.length} item(ns) da cotação preenchido(s) após confirmação`,
              usuario: currentActorName,
              perfil: activeRole,
              criadoEm: new Date().toISOString(),
            };
            const nextTimeline = [ev, ...(tTarget.timelineEvents || [])].slice(0, 120);
            const updatedTender: Tender = {
              ...tTarget,
              itens: nextItens,
              timelineEvents: nextTimeline,
            };
            setTenders((prev) =>
              prev.map((t) => (t.id === tenderId ? updatedTender : t))
            );
            mirrorTenderToSupabase(updatedTender);
          }
        }

        emitAuthAudit(
          "Planilha de Preços",
          `Importou ${payload.catalogEntries.length} preço(s) do fornecedor ${
            payload.supplier.nomeFantasia || payload.supplier.razaoSocial
          }${
            payload.tenderMatches.length > 0
              ? ` e aplicou em ${payload.tenderMatches.length} item(ns) da licitação`
              : ""
          }.`,
          { modulo: "Fornecedores", operacao: "UPDATE" }
        );
        showToast(
          `Importação confirmada: ${payload.catalogEntries.length} item(ns) salvos no catálogo${
            payload.tenderMatches.length > 0
              ? ` e ${payload.tenderMatches.length} custo(s) aplicados na licitação`
              : ""
          }!`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erro ao aplicar planilha importada.",
          "error"
        );
      }
    },
    [
      activeRole,
      currentActorName,
      emitAuthAudit,
      mirrorTenderToSupabase,
      setSuppliers,
      showToast,
      supabaseUserIdRef,
      suppliers,
    ]
  );

  const handleUpdateTenderTeamData = useCallback(
    (
      tenderId: string,
      patch: {
        tasks?: TenderTask[];
        comments?: TenderComment[];
        attachments?: TenderAttachment[];
        timelineEvents?: TenderTimelineEvent[];
      },
      auditDescription: string
    ) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const updatedTender: Tender = { ...target, ...patch };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      migrateLegacyTenderDataRef.current?.(updatedTender);
      emitAuthAudit(target.numeroPregao, auditDescription, {
        modulo: "Licitações",
        operacao: "UPDATE",
        registro_id: tenderId,
      });
    },
    [emitAuthAudit, migrateLegacyTenderDataRef, mirrorTenderToSupabase]
  );

  const handleSaveTenderDecisionAssessment = useCallback(
    (
      tenderId: string,
      assessment: DecisionAssessment,
      humanEntry?: DecisionHumanHistoryEntry
    ) => {
      const target = tendersRef.current.find((t) => t.id === tenderId);
      if (!target) return;
      const updatedTender: Tender = {
        ...target,
        decisionAssessment: assessment,
      };
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? updatedTender : t)));
      mirrorTenderToSupabase(updatedTender);
      emitAuthAudit(
        target.numeroPregao,
        humanEntry
          ? `Decisão humana registrada: ${humanEntry.decisao} (${assessment.veredito}, ${assessment.scoreTotal}/100). Motivo: ${humanEntry.justificativa}`
          : `Gerou avaliação NEXLIC Decisão: ${assessment.veredito} (${assessment.scoreTotal}/100, confiança ${assessment.confiancaPerc}%).`,
        {
          modulo: "Licitações",
          operacao: humanEntry ? "APPROVE" : "UPDATE",
          registro_id: tenderId,
        }
      );
      showToast(
        humanEntry
          ? `Decisão "${humanEntry.decisao}" registrada para ${target.numeroPregao}!`
          : `Avaliação NEXLIC Decisão salva (${assessment.scoreTotal}/100)!`
      );
    },
    [emitAuthAudit, mirrorTenderToSupabase, showToast]
  );

  return {
    tenders,
    setTenders,
    tendersRef,
    selectedTenderId,
    setSelectedTenderId,
    biddingTenderId,
    setBiddingTenderId,
    selectedTender,
    activeBiddingTender,
    approvedTendersForBidding,
    pendingApprovals,
    analysisSubTab,
    setAnalysisSubTab,
    batchMarginInput,
    setBatchMarginInput,
    batchTaxInput,
    setBatchTaxInput,
    offerAnalyses,
    setOfferAnalyses,
    showNewTenderModal,
    setShowNewTenderModal,
    externalImportOpen,
    setExternalImportOpen,
    newEditalText,
    setNewEditalText,
    newEditalPortal,
    setNewEditalPortal,
    newEditalPdf,
    setNewEditalPdf,
    analyzingEdital,
    auditorModal,
    setAuditorModal,
    approvalWhatsappModal,
    setApprovalWhatsappModal,
    proposalModal,
    setProposalModal,
    legalModal,
    setLegalModal,
    rejectModal,
    setRejectModal,
    fullDossierOpen,
    setFullDossierOpen,
    pendingRfqPipelineTenderId,
    setPendingRfqPipelineTenderId,
    mirrorTenderToSupabase,
    handleUpdateTenderResult,
    handleMoveKanbanStage,
    handleDeleteTender,
    handleImportRadarWithItems,
    handlePrepareEditalRfqPipeline,
    handleImportRadarToTender,
    updateTenderItem,
    handleApplyBatchMarginAndTax,
    handleAnalyzeEditalWithAI,
    handleCreateManualTender,
    handleUpdateTenderMeta,
    handleAddTenderItem,
    handleRemoveTenderItem,
    handleRunAdAuditor,
    generateLegalDocumentText,
    handleQuickUndercut,
    handleRegisterBidLog,
    handleBatchApproveTenders,
    handleRequestApproval,
    handleRejectApprovalConfirm,
    handleUpdateEmpenho,
    handleUpdateDossieStatus,
    handleUploadDossieFile,
    handleAssignResponsible,
    handleAssumeTender,
    handleUpdateTenderRequirements,
    handleExtractEditalRequirements,
    handleSaveOfferAnalysis,
    handleDeleteOfferAnalysis,
    handleImportOfferAsTender,
    handleSaveTenderQuoteRequests,
    handleApplyRfqSupplierQuote,
    handleConfirmSpreadsheetImport,
    handleUpdateTenderTeamData,
    handleSaveTenderDecisionAssessment,
  };
}
