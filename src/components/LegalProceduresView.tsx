import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Gavel,
  History,
  Loader2,
  Paperclip,
  Plus,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { INITIAL_COMPANY, formatDate } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { exportLegalProcedureAsDocxBlob } from "../lib/docxExport";
import { getLegalProcedureDeadlineInfo } from "../lib/enterpriseSuite";
import { printElementById } from "../lib/printArea";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  CompanyProfile,
  CoreTask,
  LegalProcedure,
  LegalProcedureAttachment,
  LegalProcedureCitation,
  LegalProcedureStatus,
  LegalProcedureType,
  PenaltyRecord,
  TabId,
  Tender,
} from "../types";
import { PenaltiesDefensesPanel } from "./PenaltiesDefensesPanel";

interface LegalProceduresViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  company?: CompanyProfile;
  tenders: Tender[];
  procedures: LegalProcedure[];
  penalties?: PenaltyRecord[];
  onSaveProcedure: (proc: LegalProcedure) => void;
  onDeleteProcedure: (id: string) => void;
  onSavePenalty?: (penalty: PenaltyRecord) => void;
  onDeletePenalty?: (id: string) => void;
  onCreateTask: (
    draft: Omit<CoreTask, "id" | "criadoEm" | "comentarios" | "anexos" | "historico">
  ) => void;
  onUploadAttachment?: (
    file: File,
    folder: string
  ) => Promise<{ storagePath: string } | null>;
  onNavigateTab: (tab: TabId, tenderId?: string) => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const TYPE_LABELS: Record<LegalProcedureType, string> = {
  pedido_esclarecimento: "Pedido de Esclarecimento",
  impugnacao: "Impugnação ao Edital",
  intencao_recurso: "Intenção de Recurso",
  recurso_administrativo: "Recurso Administrativo",
  contrarrazoes: "Contrarrazões",
  reequilibrio_aditivo: "Reequilíbrio / Aditivo Contratual",
};

const DEFAULT_LEGAL_DEADLINE: Record<LegalProcedureType, string> = {
  pedido_esclarecimento: "Até 3 dias úteis antes da abertura (Art. 164, Lei 14.133/2021)",
  impugnacao: "Até 3 dias úteis antes da abertura (Art. 164, Lei 14.133/2021)",
  intencao_recurso: "Imediata em sessão conforme edital (Art. 165, §1º, I, Lei 14.133/2021)",
  recurso_administrativo: "3 dias úteis após intenção aceita (Art. 165, I, Lei 14.133/2021)",
  contrarrazoes: "3 dias úteis após prazo recursal (Art. 165, §4º, Lei 14.133/2021)",
  reequilibrio_aditivo:
    "Durante a vigência contratual, mediante comprovação do fato superveniente (Art. 124, II, 'd', Lei 14.133/2021)",
};

const IMPUGNACAO_MOTIVOS = [
  "Direcionamento de marca ou especificação técnica restritiva",
  "Exigência restritiva ou desproporcional de habilitação / atestado",
  "Prazo de entrega inexequível / exíguo para cumprimento regular",
  "Falha, omissão ou contradição no Termo de Referência / Pesquisa de Preços",
  "Outro fundamento específico do Edital",
];

const FALLBACK_COMPANY: CompanyProfile = INITIAL_COMPANY;

const STATUS_OPTIONS: LegalProcedureStatus[] = [
  "Rascunho",
  "Em Revisão",
  "Pronto para Protocolo Manual",
  "Protocolado",
  "Em Análise pelo Órgão",
  "Acolhido / Deferido",
  "Parcialmente Acolhido",
  "Rejeitado / Indeferido",
  "Encerrado",
];

export function LegalProceduresView({
  activeRole,
  currentActorName,
  company,
  tenders,
  procedures,
  penalties = [],
  onSaveProcedure,
  onDeleteProcedure,
  onSavePenalty,
  onDeletePenalty,
  onCreateTask,
  onUploadAttachment,
  onNavigateTab,
  apiFetch,
}: LegalProceduresViewProps) {
  const safeCompany = company || FALLBACK_COMPANY;
  const principalRep =
    safeCompany.sociosRepresentantes?.find((r) => r.principal) ||
    safeCompany.sociosRepresentantes?.[0];
  const repName =
    principalRep?.nome || safeCompany.representante || currentActorName || "Representante Legal";
  const repCpf = principalRep?.cpf || safeCompany.cpfRepresentante || "Não informado";

  const [subTab, setSubTab] = useState<"pecas" | "penalidades">("pecas");
  const [selectedId, setSelectedId] = useState<string>("");
  const [typeFilter, setTypeFilter] = useState("Todos");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGuidedWizard, setShowGuidedWizard] = useState<boolean>(procedures.length === 0);

  const [wizardForm, setWizardForm] = useState<{
    licitacaoId: string;
    tipo: LegalProcedureType;
    guidedMotivo: string;
    clausulaAlvo: string;
    impactoEconomico: string;
    dataLimite: string;
    fatos: string;
    pedidos: string;
  }>({
    licitacaoId: tenders[0]?.id || "",
    tipo: "impugnacao",
    guidedMotivo: IMPUGNACAO_MOTIVOS[0],
    clausulaAlvo: "",
    impactoEconomico: "",
    dataLimite: todayLocalISO(),
    fatos: "",
    pedidos: "",
  });
  const [generatingGuided, setGeneratingGuided] = useState(false);
  const [guidedError, setGuidedError] = useState<string | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);

  const [newForm, setNewForm] = useState<{
    licitacaoId: string;
    tipo: LegalProcedureType;
    titulo: string;
    prazoEspecificoEdital: string;
    dataLimite: string;
    alertaAntecipadoDias: string;
    fatos: string;
    argumentos: string;
    pedidos: string;
  }>({
    licitacaoId: tenders[0]?.id || "",
    tipo: "pedido_esclarecimento",
    titulo: "",
    prazoEspecificoEdital: "",
    dataLimite: todayLocalISO(),
    alertaAntecipadoDias: "2",
    fatos: "",
    argumentos: "",
    pedidos: "",
  });

  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotices, setAiNotices] = useState<string[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Protocolo manual form state
  const [protocolNum, setProtocolNum] = useState("");
  const [protocolDate, setProtocolDate] = useState(todayLocalISO());
  const [protocolReceipt, setProtocolReceipt] = useState("");

  // Outcome form state
  const [outcomeText, setOutcomeText] = useState("");
  const [outcomeEffect, setOutcomeEffect] = useState("");

  const filtered = useMemo(() => {
    return procedures.filter((p) => {
      if (typeFilter !== "Todos" && p.tipo !== typeFilter) return false;
      if (statusFilter !== "Todos" && p.status !== statusFilter) return false;
      return true;
    });
  }, [procedures, typeFilter, statusFilter]);

  const activeProc = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((p) => p.id === selectedId) || filtered[0];
  }, [filtered, selectedId]);

  const summary = useMemo(() => {
    const presented = procedures.filter((p) =>
      ["Protocolado", "Em Análise pelo Órgão", "Acolhido / Deferido", "Parcialmente Acolhido", "Rejeitado / Indeferido", "Encerrado"].includes(p.status)
    ).length;
    const accepted = procedures.filter(
      (p) => p.status === "Acolhido / Deferido" || p.status === "Parcialmente Acolhido"
    ).length;
    const rejected = procedures.filter((p) => p.status === "Rejeitado / Indeferido").length;
    const urgent = procedures.filter((p) => {
      const info = getLegalProcedureDeadlineInfo(p);
      return info.severity === "vencido" || info.severity === "critico" || info.severity === "atencao";
    });
    return { total: procedures.length, presented, accepted, rejected, urgent };
  }, [procedures]);

  const handleCreateProcedure = (e: React.FormEvent) => {
    e.preventDefault();
    const tender = tenders.find((t) => t.id === newForm.licitacaoId);
    const nowIso = new Date().toISOString();
    const titulo =
      newForm.titulo.trim() ||
      `${TYPE_LABELS[newForm.tipo]} — ${tender?.numeroPregao || "Certame"}`;
    const created: LegalProcedure = {
      id: `leg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      licitacaoId: tender?.id || "",
      numeroPregao: tender?.numeroPregao || "Não vinculado",
      orgao: tender?.orgao || "Órgão Público",
      portal: tender?.portal || "PNCP / Portal Eletrônico",
      tipo: newForm.tipo,
      status: "Rascunho",
      titulo,
      prazoLegalBase: DEFAULT_LEGAL_DEADLINE[newForm.tipo],
      prazoEspecificoEdital:
        newForm.prazoEspecificoEdital.trim() || "Conferir cláusula de prazos no edital",
      dataLimite: newForm.dataLimite,
      alertaAntecipadoDias: Math.max(1, Number(newForm.alertaAntecipadoDias) || 2),
      fatos: newForm.fatos.trim(),
      argumentos: newForm.argumentos.trim(),
      fundamentacao: "",
      pedidos: newForm.pedidos.trim(),
      minutaTexto: "",
      fundamentosSugeridos: [],
      versoes: [],
      anexos: [],
      responsavelNome: currentActorName,
      criadoPor: currentActorName,
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    };
    onSaveProcedure(created);
    setSelectedId(created.id);
    setShowCreateModal(false);
    setNewForm({
      licitacaoId: tenders[0]?.id || "",
      tipo: "pedido_esclarecimento",
      titulo: "",
      prazoEspecificoEdital: "",
      dataLimite: todayLocalISO(),
      alertaAntecipadoDias: "2",
      fatos: "",
      argumentos: "",
      pedidos: "",
    });
  };

  const updateActiveProc = (
    patch: Partial<LegalProcedure>,
    saveVersionNote?: string
  ) => {
    if (!activeProc) return;
    const nowIso = new Date().toISOString();
    const nextVersions = [...activeProc.versoes];
    if (saveVersionNote) {
      nextVersions.unshift({
        id: `ver-${Date.now()}`,
        versao: nextVersions.length + 1,
        titulo: activeProc.titulo,
        texto: patch.minutaTexto ?? activeProc.minutaTexto,
        alteradoPor: currentActorName,
        alteradoEm: nowIso,
        observacao: saveVersionNote,
      });
    }
    onSaveProcedure({
      ...activeProc,
      ...patch,
      versoes: nextVersions,
      atualizadoEm: nowIso,
    });
  };

  const handleGenerateAiDraft = async () => {
    if (!activeProc) return;
    setGeneratingAi(true);
    setAiError(null);
    try {
      const tender = tenders.find((t) => t.id === activeProc.licitacaoId);
      const res = await apiFetch("/api/ai/legal-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: activeProc.tipo,
          numeroPregao: activeProc.numeroPregao,
          orgao: activeProc.orgao,
          portal: activeProc.portal,
          objeto: tender?.objeto || "",
          fatos: activeProc.fatos,
          argumentos: activeProc.argumentos,
          pedidos: activeProc.pedidos,
          prazoEspecificoEdital: activeProc.prazoEspecificoEdital,
          companyProfile: {
            razaoSocial: safeCompany.razaoSocial,
            cnpj: safeCompany.cnpj,
            endereco: safeCompany.endereco,
            representante: repName,
            cpfRepresentante: repCpf,
            cargoRepresentante: principalRep?.cargo || safeCompany.cargoRepresentante,
          },
        }),
      });
      const data = await safeParseApiResponse<{
        minutaTexto: string;
        fatosEstruturados: string;
        argumentosEstruturados: string;
        pedidosEstruturados: string;
        fundamentosSugeridos: Array<{
          diploma: string;
          artigoOuSumula: string;
          aplicabilidade: string;
        }>;
        avisosConferencia: string[];
      }>(res);

      const citations: LegalProcedureCitation[] = (data.fundamentosSugeridos || []).map(
        (c, idx) => ({
          id: `cit-${Date.now()}-${idx}`,
          diploma: c.diploma,
          artigoOuSumula: c.artigoOuSumula,
          aplicabilidade: c.aplicabilidade,
          conferidoPorHumano: false,
        })
      );

      setAiNotices(data.avisosConferencia || []);
      updateActiveProc(
        {
          minutaTexto: data.minutaTexto || activeProc.minutaTexto,
          fatos: data.fatosEstruturados || activeProc.fatos,
          argumentos: data.argumentosEstruturados || activeProc.argumentos,
          pedidos: data.pedidosEstruturados || activeProc.pedidos,
          fundamentosSugeridos: citations,
          status: activeProc.status === "Rascunho" ? "Em Revisão" : activeProc.status,
        },
        "Minuta estruturada via IA (aguardando conferência humana)"
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Erro ao solicitar minuta.");
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleGenerateGuidedProcedure = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingGuided(true);
    setGuidedError(null);
    try {
      const tender = tenders.find((t) => t.id === wizardForm.licitacaoId);
      const numeroPregao = tender?.numeroPregao || "Certame / Contrato Administrativo";
      const orgao = tender?.orgao || "Órgão Público Licitante";
      const portal = tender?.portal || "PNCP / Compras.gov.br";
      const motivoFinal =
        wizardForm.tipo === "impugnacao"
          ? wizardForm.guidedMotivo
          : wizardForm.tipo === "reequilibrio_aditivo"
            ? "Reequilíbrio econômico-financeiro / Revisão contratual (Art. 124, II, 'd', Lei 14.133/2021)"
            : TYPE_LABELS[wizardForm.tipo];

      const res = await apiFetch("/api/ai/legal-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: wizardForm.tipo,
          numeroPregao,
          orgao,
          portal,
          objeto: tender?.objeto || "",
          fatos: wizardForm.fatos,
          argumentos: motivoFinal,
          pedidos: wizardForm.pedidos,
          prazoEspecificoEdital: DEFAULT_LEGAL_DEADLINE[wizardForm.tipo],
          guidedMotivo: motivoFinal,
          clausulaAlvo: wizardForm.clausulaAlvo,
          impactoEconomico: wizardForm.impactoEconomico,
          companyProfile: {
            razaoSocial: safeCompany.razaoSocial,
            cnpj: safeCompany.cnpj,
            endereco: safeCompany.endereco,
            representante: repName,
            cpfRepresentante: repCpf,
            cargoRepresentante: principalRep?.cargo || safeCompany.cargoRepresentante,
          },
        }),
      });
      const data = await safeParseApiResponse<{
        minutaTexto: string;
        fatosEstruturados: string;
        argumentosEstruturados: string;
        pedidosEstruturados: string;
        fundamentosSugeridos: Array<{
          diploma: string;
          artigoOuSumula: string;
          aplicabilidade: string;
        }>;
        avisosConferencia: string[];
      }>(res);

      const nowIso = new Date().toISOString();
      const newId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `leg-${crypto.randomUUID().slice(0, 12)}`
          : `leg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const citations: LegalProcedureCitation[] = (data.fundamentosSugeridos || []).map(
        (c, idx) => ({
          id: `cit-${Date.now()}-${idx}`,
          diploma: c.diploma,
          artigoOuSumula: c.artigoOuSumula,
          aplicabilidade: c.aplicabilidade,
          conferidoPorHumano: false,
        })
      );

      const created: LegalProcedure = {
        id: newId,
        licitacaoId: tender?.id || "",
        numeroPregao,
        orgao,
        portal,
        tipo: wizardForm.tipo,
        status: "Em Revisão",
        titulo: `${TYPE_LABELS[wizardForm.tipo]} — ${numeroPregao}${
          wizardForm.clausulaAlvo.trim() ? ` (${wizardForm.clausulaAlvo.trim().slice(0, 32)})` : ""
        }`,
        prazoLegalBase: DEFAULT_LEGAL_DEADLINE[wizardForm.tipo],
        prazoEspecificoEdital: wizardForm.clausulaAlvo.trim() || "Conferir cláusula do edital/contrato",
        dataLimite: wizardForm.dataLimite || todayLocalISO(),
        alertaAntecipadoDias: 2,
        fatos: data.fatosEstruturados || wizardForm.fatos.trim(),
        argumentos: data.argumentosEstruturados || motivoFinal,
        fundamentacao: citations.map((c) => `${c.diploma} (${c.artigoOuSumula})`).join("; "),
        pedidos: data.pedidosEstruturados || wizardForm.pedidos.trim(),
        minutaTexto: data.minutaTexto || "",
        fundamentosSugeridos: citations,
        versoes: [
          {
            id: `ver-${Date.now()}`,
            versao: 1,
            titulo: `${TYPE_LABELS[wizardForm.tipo]} — ${numeroPregao}`,
            texto: data.minutaTexto || "",
            alteradoPor: currentActorName,
            alteradoEm: nowIso,
            observacao: "Peça gerada via Assistente Guiado Lei nº 14.133/2021",
          },
        ],
        anexos: [],
        responsavelNome: currentActorName,
        criadoPor: currentActorName,
        criadoEm: nowIso,
        atualizadoEm: nowIso,
      };

      onSaveProcedure(created);
      setAiNotices(data.avisosConferencia || []);
      setSelectedId(created.id);
      setShowGuidedWizard(false);
    } catch (err) {
      setGuidedError(
        err instanceof Error ? err.message : "Erro ao gerar peça jurídica guiada."
      );
    } finally {
      setGeneratingGuided(false);
    }
  };

  const handleDownloadActiveDocx = async () => {
    if (!activeProc) return;
    setExportingDocx(true);
    try {
      const blob = await exportLegalProcedureAsDocxBlob(activeProc, safeCompany);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = `${activeProc.tipo}_${activeProc.numeroPregao}`.replace(/[^a-zA-Z0-9_-]/g, "_");
      a.download = `${slug}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setExportingDocx(false);
    }
  };

  const handleToggleCitationVerified = (citationId: string) => {
    if (!activeProc) return;
    const nowIso = new Date().toISOString();
    updateActiveProc({
      fundamentosSugeridos: activeProc.fundamentosSugeridos.map((c) =>
        c.id === citationId
          ? {
              ...c,
              conferidoPorHumano: !c.conferidoPorHumano,
              conferidoPor: !c.conferidoPorHumano ? currentActorName : undefined,
              conferidoEm: !c.conferidoPorHumano ? nowIso : undefined,
            }
          : c
      ),
    });
  };

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeProc) return;
    setUploadingFile(true);
    try {
      let storagePath: string | undefined;
      if (onUploadAttachment) {
        const up = await onUploadAttachment(file, `recursos/${activeProc.id}`);
        storagePath = up?.storagePath;
      }
      const newAtt: LegalProcedureAttachment = {
        id: `att-${Date.now()}`,
        nome: file.name,
        categoria: "Documento Probatório",
        storagePath,
        mimeType: file.type,
        tamanhoBytes: file.size,
        enviadoPor: currentActorName,
        enviadoEm: new Date().toISOString(),
      };
      updateActiveProc({
        anexos: [newAtt, ...activeProc.anexos],
      });
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  };

  const handleRegisterManualProtocol = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProc || !protocolNum.trim()) return;
    updateActiveProc(
      {
        status: "Protocolado",
        numeroProtocolo: protocolNum.trim(),
        protocoloDataHora: protocolDate || todayLocalISO(),
        protocoloComprovanteNome: protocolReceipt.trim() || undefined,
        protocoladoPor: currentActorName,
      },
      `Protocolo manual registrado (${protocolNum.trim()})`
    );
    setProtocolNum("");
    setProtocolReceipt("");
  };

  const handleSaveOutcome = (status: LegalProcedureStatus) => {
    if (!activeProc) return;
    updateActiveProc(
      {
        status,
        decisaoOrgao: outcomeText.trim() || activeProc.decisaoOrgao,
        efeitosLicitacao: outcomeEffect.trim() || activeProc.efeitosLicitacao,
        resultadoData: todayLocalISO(),
      },
      `Resultado registrado: ${status}`
    );
  };

  const handleScheduleFollowUpTask = () => {
    if (!activeProc) return;
    onCreateTask({
      licitacaoId: activeProc.licitacaoId || undefined,
      numeroPregao: activeProc.numeroPregao,
      titulo: `Conferir e protocolar: ${activeProc.titulo}`,
      descricao: `Prazo limite: ${formatDate(activeProc.dataLimite)}. Protocolo manual no portal ${activeProc.portal}.`,
      categoria: "Recursos & Impugnações",
      prioridade: "alta",
      status: "a fazer",
      responsavelNome: activeProc.responsavelNome,
      prazo: activeProc.dataLimite || todayLocalISO(),
      criadoPor: currentActorName,
      origem: "manual",
      visivelTecnico: true,
    });
  };

  const openPenaltiesCount = useMemo(
    () => penalties.filter((p) => p.status === "em prazo").length,
    [penalties]
  );

  const handleLaunchDefenseProcedure = (penalty: PenaltyRecord) => {
    const existing = penalty.procedimentoJuridicoId
      ? procedures.find((pr) => pr.id === penalty.procedimentoJuridicoId)
      : undefined;
    if (existing) {
      setSelectedId(existing.id);
      setSubTab("pecas");
      return;
    }

    const nowIso = new Date().toISOString();
    const linkedTender = penalty.licitacaoId
      ? tenders.find((t) => t.id === penalty.licitacaoId)
      : undefined;
    const created: LegalProcedure = {
      id: `leg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      licitacaoId: linkedTender?.id || penalty.licitacaoId || "",
      numeroPregao: linkedTender?.numeroPregao || penalty.contratoRef || "Penalidade",
      orgao: penalty.orgao || linkedTender?.orgao || "Órgão Público",
      portal: linkedTender?.portal || "PNCP / Processo Administrativo",
      tipo: "recurso_administrativo",
      status: "Rascunho",
      titulo: `Defesa Administrativa (${penalty.tipo}) — ${penalty.orgao}`,
      prazoLegalBase: `${penalty.prazoDefesaDiasUteis} dias úteis após notificação (Art. 157/158, Lei 14.133/2021)`,
      prazoEspecificoEdital: `Notificação em ${formatDate(penalty.dataNotificacao)} · Limite ${formatDate(
        penalty.dataLimiteDefesa
      )}`,
      dataLimite: penalty.dataLimiteDefesa,
      alertaAntecipadoDias: 5,
      fatos:
        penalty.resumo ||
        `Notificação administrativa de ${penalty.tipo} recebida em ${formatDate(
          penalty.dataNotificacao
        )} referente a ${penalty.contratoRef || "contrato/ata"}.`,
      argumentos: "",
      fundamentacao: "",
      pedidos:
        "Recebimento da defesa prévia/recurso e arquivamento do processo sancionatório ou conversão em medida proporcional.",
      minutaTexto: "",
      fundamentosSugeridos: [],
      versoes: [],
      anexos: [],
      responsavelNome: currentActorName,
      criadoPor: currentActorName,
      criadoEm: nowIso,
      atualizadoEm: nowIso,
    };

    onSaveProcedure(created);
    if (onSavePenalty) {
      onSavePenalty({
        ...penalty,
        procedimentoJuridicoId: created.id,
        atualizadoEm: nowIso,
      });
    }
    setSelectedId(created.id);
    setSubTab("pecas");
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Gavel className="w-5 h-5 text-[#0077FF]" />
            Central Jurídica: Recursos, Impugnações e Penalidades
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Controle de prazos legais e do edital, defesas contra penalidades, minutas assistidas com revisão humana obrigatória e registro de protocolo manual.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSubTab("pecas")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === "pecas"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              Peças & Recursos ({procedures.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("penalidades")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                subTab === "penalidades"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <span>Penalidades e Defesas ({penalties.length})</span>
              {openPenaltiesCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] tabular-nums">
                  {openPenaltiesCount}
                </span>
              )}
            </button>
          </div>
          {subTab === "pecas" && (
            <>
              <button
                type="button"
                onClick={() => setShowGuidedWizard((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  showGuidedWizard
                    ? "bg-[#041128] text-white border-[#041128]"
                    : "bg-white hover:bg-slate-50 text-slate-800 border-slate-300"
                }`}
              >
                <Wand2 className="w-4 h-4 text-[#00D4AA]" />
                Assistente Lei 14.133/2021
              </button>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nova Peça / Procedimento
              </button>
            </>
          )}
        </div>
      </div>

      {subTab === "penalidades" ? (
        <PenaltiesDefensesPanel
          activeRole={activeRole}
          currentActorName={currentActorName}
          penalties={penalties}
          tenders={tenders}
          onSavePenalty={(p) => onSavePenalty?.(p)}
          onDeletePenalty={(id) => onDeletePenalty?.(id)}
          onCreateDefenseTask={onCreateTask}
          onLaunchDefenseProcedure={handleLaunchDefenseProcedure}
        />
      ) : (
        <>

      {/* ASSISTENTE GUIADO DE PEÇAS ADMINISTRATIVAS — LEI 14.133/2021 */}
      {showGuidedWizard && (
        <form
          onSubmit={(e) => void handleGenerateGuidedProcedure(e)}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-[#0077FF]" />
                Assistente Guiado de Peças Administrativas (Lei nº 14.133/2021)
              </h3>
              <p className="text-slate-500 mt-0.5">
                Preenche automaticamente a qualificação completa da empresa, vincula o certame e estrutura a minuta sem inventar jurisprudência.
              </p>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
              Qualificação automática: <strong>{safeCompany.razaoSocial}</strong> · CNPJ{" "}
              <span className="tabular-nums">{safeCompany.cnpj || "a preencher"}</span> · Rep.:{" "}
              <strong>{repName}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                1. Tipo de Peça Administrativa
              </label>
              <select
                value={wizardForm.tipo}
                onChange={(e) =>
                  setWizardForm((p) => ({ ...p, tipo: e.target.value as LegalProcedureType }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="pedido_esclarecimento">Pedido de Esclarecimento</option>
                <option value="impugnacao">Impugnação ao Edital</option>
                <option value="recurso_administrativo">Razões de Recurso Administrativo</option>
                <option value="contrarrazoes">Contrarrazões de Recurso</option>
                <option value="reequilibrio_aditivo">
                  Reequilíbrio Econômico-Financeiro / Aditivo
                </option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                2. Licitação / Processo Vinculado
              </label>
              <select
                value={wizardForm.licitacaoId}
                onChange={(e) =>
                  setWizardForm((p) => ({ ...p, licitacaoId: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Processo avulso / sem vínculo direto</option>
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numeroPregao} — {t.orgao}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                3. Prazo Limite de Protocolo
              </label>
              <input
                type="date"
                value={wizardForm.dataLimite}
                onChange={(e) => setWizardForm((p) => ({ ...p, dataLimite: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
          </div>

          {wizardForm.tipo === "impugnacao" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Motivo Estruturado da Impugnação
                </label>
                <select
                  value={wizardForm.guidedMotivo}
                  onChange={(e) =>
                    setWizardForm((p) => ({ ...p, guidedMotivo: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {IMPUGNACAO_MOTIVOS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Cláusula / Item Alvo do Edital ou TR
                </label>
                <input
                  type="text"
                  value={wizardForm.clausulaAlvo}
                  onChange={(e) =>
                    setWizardForm((p) => ({ ...p, clausulaAlvo: e.target.value }))
                  }
                  placeholder="Ex: Item 8.4.2 do Edital / Especificação do Lote 02 no TR"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>
          )}

          {wizardForm.tipo !== "impugnacao" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Cláusula / Item / Ato Impugnado ou Questionado
                </label>
                <input
                  type="text"
                  value={wizardForm.clausulaAlvo}
                  onChange={(e) =>
                    setWizardForm((p) => ({ ...p, clausulaAlvo: e.target.value }))
                  }
                  placeholder={
                    wizardForm.tipo === "reequilibrio_aditivo"
                      ? "Ex: Cláusula 5ª do Contrato / Ata SRP — Item 03"
                      : "Ex: Item 10.2 do Edital / Decisão do pregoeiro no lote 01"
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              {wizardForm.tipo === "reequilibrio_aditivo" && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Impacto Econômico / Variação de Custo Comprovada
                  </label>
                  <input
                    type="text"
                    value={wizardForm.impactoEconomico}
                    onChange={(e) =>
                      setWizardForm((p) => ({ ...p, impactoEconomico: e.target.value }))
                    }
                    placeholder="Ex: Reajuste extraordinário de +18,4% no insumo (NF-e e tabela de fábrica anexas)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Síntese Objetiva dos Fatos *
              </label>
              <textarea
                rows={3}
                required
                value={wizardForm.fatos}
                onChange={(e) => setWizardForm((p) => ({ ...p, fatos: e.target.value }))}
                placeholder="Descreva objetivamente o que ocorreu na cláusula, na disputa ou na execução contratual..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Pedido Principal ao Órgão
              </label>
              <textarea
                rows={3}
                value={wizardForm.pedidos}
                onChange={(e) => setWizardForm((p) => ({ ...p, pedidos: e.target.value }))}
                placeholder="Ex: Retificação do edital para suprimir a restrição / Reclassificação / Recomposição do equilíbrio econômico-financeiro..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
          </div>

          {guidedError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
              {guidedError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-500">
              Prazo legal de referência: {DEFAULT_LEGAL_DEADLINE[wizardForm.tipo]}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGuidedWizard(false)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                Recolher Assistente
              </button>
              <button
                type="submit"
                disabled={generatingGuided}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {generatingGuided ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00D4AA]" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#00D4AA]" />
                )}
                {generatingGuided
                  ? "Estruturando Peça..."
                  : "Gerar Peça Guiada (Lei 14.133/2021)"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* DEADLINE ALERTS */}
      {summary.urgent.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block">Prazos próximos ou vencidos ({summary.urgent.length})</strong>
              <span className="text-amber-900">
                {summary.urgent
                  .slice(0, 3)
                  .map((p) => `${p.numeroPregao} (${getLegalProcedureDeadlineInfo(p).label})`)
                  .join(" · ")}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedId(summary.urgent[0].id)}
            className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Abrir Urgente
          </button>
        </div>
      )}

      {/* KPI REPORT */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Peças Criadas</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{summary.total}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Protocolados</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{summary.presented}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Acolhidos / Deferidos</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">{summary.accepted}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Rejeitados</p>
          <p className="text-2xl font-extrabold text-rose-700 mt-1 tabular-nums">{summary.rejected}</p>
        </div>
      </div>

      {/* MASTER-DETAIL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-100 space-y-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="Todos">Todos os tipos</option>
              {Object.entries(TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="Todos">Todos os status</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhuma peça ou procedimento cadastrado.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[700px] overflow-y-auto">
              {filtered.map((p) => {
                const deadline = getLegalProcedureDeadlineInfo(p);
                const selected = activeProc?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full text-left p-4 transition cursor-pointer ${
                      selected ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900">{p.titulo}</p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {TYPE_LABELS[p.tipo]} · {p.numeroPregao}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-700">{p.status}</span>
                      <span
                        className={`font-bold tabular-nums ${
                          deadline.severity === "vencido" || deadline.severity === "critico"
                            ? "text-rose-700"
                            : deadline.severity === "atencao"
                              ? "text-amber-700"
                              : "text-slate-500"
                        }`}
                      >
                        {deadline.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 space-y-5 text-xs">
          {!activeProc ? (
            <div className="py-12 text-center text-slate-500">
              Crie uma nova peça para esclarecimento, impugnação, recurso ou contrarrazões.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">{activeProc.titulo}</h3>
                  <p className="text-slate-500 mt-0.5">
                    {activeProc.numeroPregao} · {activeProc.orgao} · Portal {activeProc.portal}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Prazo legal: {activeProc.prazoLegalBase} · Edital: {activeProc.prazoEspecificoEdital}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeProc.status}
                    onChange={(e) =>
                      updateActiveProc(
                        { status: e.target.value as LegalProcedureStatus },
                        `Status alterado para ${e.target.value}`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold bg-white"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleScheduleFollowUpTask}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-bold text-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" /> Criar Tarefa
                  </button>
                  {activeProc.licitacaoId && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab("analisador", activeProc.licitacaoId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-bold text-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      Abrir Edital
                    </button>
                  )}
                  {activeRole === "admin" && (
                    <button
                      type="button"
                      onClick={() => onDeleteProcedure(activeProc.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-700 cursor-pointer"
                      title="Excluir procedimento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* AVISO DE CONFORMIDADE */}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-[11px] text-slate-700">
                <ShieldAlert className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                <div>
                  <strong>Governança e Protocolo Manual:</strong> O NEXLIC não protocola recursos automaticamente em portais públicos e a IA não pode inventar jurisprudência. Toda minuta e fundamentação exige conferência humana antes do envio oficial no portal.
                </div>
              </div>

              {/* ESTRUTURA FATOS / ARGUMENTOS / PEDIDOS */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Fatos Observados</label>
                  <textarea
                    rows={3}
                    value={activeProc.fatos}
                    onChange={(e) => updateActiveProc({ fatos: e.target.value })}
                    placeholder="Descreva objetivamente os fatos e cláusulas do edital ou atos da sessão..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Argumentos Técnicos / Teses</label>
                  <textarea
                    rows={3}
                    value={activeProc.argumentos}
                    onChange={(e) => updateActiveProc({ argumentos: e.target.value })}
                    placeholder="Apresente as razões técnicas, operacionais e de competitividade..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Pedidos / Requerimentos</label>
                  <textarea
                    rows={2}
                    value={activeProc.pedidos}
                    onChange={(e) => updateActiveProc({ pedidos: e.target.value })}
                    placeholder="Ex: recebimento e provimento da impugnação para retificação da cláusula..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
              </div>

              {/* MINUTA + IA */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#0077FF]" /> Minuta da Peça (Editor Completo)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingAi}
                      onClick={() => void handleGenerateAiDraft()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#00D4AA]" />
                      {generatingAi ? "Estruturando Minuta..." : "Gerar Minuta com IA"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveProc(
                          { minutaTexto: activeProc.minutaTexto },
                          "Versão manual salva no histórico"
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-bold text-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      Salvar Nova Versão
                    </button>
                    <button
                      type="button"
                      disabled={exportingDocx}
                      onClick={() => void handleDownloadActiveDocx()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-bold text-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {exportingDocx ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-[#0077FF]" />
                      )}
                      Baixar .DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        printElementById(
                          `nexlic-legal-print-${activeProc.id}`,
                          `${TYPE_LABELS[activeProc.tipo]} — ${activeProc.numeroPregao}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-bold text-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Imprimir / PDF
                    </button>
                  </div>
                </div>

                {aiError && (
                  <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{aiError}</p>
                )}
                {aiNotices.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                    {aiNotices.map((n, i) => (
                      <p key={i}>• {n}</p>
                    ))}
                  </div>
                )}

                <textarea
                  rows={8}
                  value={activeProc.minutaTexto}
                  onChange={(e) => updateActiveProc({ minutaTexto: e.target.value })}
                  placeholder="Redija aqui ou utilize 'Gerar Minuta com IA' a partir dos fatos e argumentos..."
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 font-mono text-[11px] leading-relaxed"
                />
              </div>

              {/* FUNDAMENTOS PARA CONFERÊNCIA HUMANA */}
              {activeProc.fundamentosSugeridos.length > 0 && (
                <div className="space-y-2 border border-slate-200 rounded-lg p-3.5 bg-slate-50/60">
                  <h4 className="font-extrabold text-slate-900">
                    Fundamentação Sugerida (Conferência Humana Obrigatória)
                  </h4>
                  <div className="space-y-2">
                    {activeProc.fundamentosSugeridos.map((c) => (
                      <label
                        key={c.id}
                        className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={c.conferidoPorHumano}
                          onChange={() => handleToggleCitationVerified(c.id)}
                          className="mt-0.5"
                        />
                        <div className="flex-1">
                          <p className="font-bold text-slate-900">
                            {c.diploma} — {c.artigoOuSumula}
                          </p>
                          <p className="text-slate-600">{c.aplicabilidade}</p>
                          {c.conferidoPorHumano && (
                            <p className="text-[11px] text-emerald-700 font-semibold mt-0.5 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Conferido por {c.conferidoPor}
                            </p>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* ANEXOS E PROTOCOLO MANUAL */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-lg border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#0077FF]" /> Documentos Anexados ({activeProc.anexos.length})
                    </span>
                    <label className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer">
                      {uploadingFile ? "Enviando..." : "Anexar Arquivo"}
                      <input type="file" className="hidden" onChange={(e) => void handleAttachFile(e)} />
                    </label>
                  </div>
                  {activeProc.anexos.length === 0 ? (
                    <p className="text-slate-500">Nenhum anexo vinculado.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeProc.anexos.map((a) => (
                        <div key={a.id} className="p-2 rounded bg-slate-50 flex items-center justify-between">
                          <span className="truncate font-medium text-slate-800">{a.nome}</span>
                          <span className="text-[10px] text-slate-500 shrink-0">{a.enviadoPor}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <form onSubmit={handleRegisterManualProtocol} className="p-3.5 rounded-lg border border-slate-200 space-y-2.5">
                  <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5 text-[#0077FF]" /> Registro de Protocolo Manual
                  </span>
                  {activeProc.numeroProtocolo ? (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                      <p className="font-bold">Protocolo Nº {activeProc.numeroProtocolo}</p>
                      <p className="text-[11px]">
                        Data: {formatDate(activeProc.protocoloDataHora)} · Resp.: {activeProc.protocoladoPor}
                        {activeProc.protocoloComprovanteNome
                          ? ` · Comprovante: ${activeProc.protocoloComprovanteNome}`
                          : ""}
                      </p>
                    </div>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={protocolNum}
                      onChange={(e) => setProtocolNum(e.target.value)}
                      placeholder="Nº do protocolo no portal"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                    />
                    <input
                      type="date"
                      value={protocolDate}
                      onChange={(e) => setProtocolDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={protocolReceipt}
                      onChange={(e) => setProtocolReceipt(e.target.value)}
                      placeholder="Ref. do recibo / comprovante do portal"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-[#0077FF] text-white font-bold whitespace-nowrap cursor-pointer"
                    >
                      Registrar Protocolo
                    </button>
                  </div>
                </form>
              </div>

              {/* RESULTADO E HISTÓRICO DE VERSÕES */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div className="space-y-2">
                  <h4 className="font-extrabold text-slate-900">Decisão do Órgão & Efeitos</h4>
                  <input
                    type="text"
                    value={outcomeText}
                    onChange={(e) => setOutcomeText(e.target.value)}
                    placeholder={activeProc.decisaoOrgao || "Resumo da decisão administrativa do órgão..."}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    value={outcomeEffect}
                    onChange={(e) => setOutcomeEffect(e.target.value)}
                    placeholder={
                      activeProc.efeitosLicitacao ||
                      "Efeito na licitação (ex: republicação, reclassificação, suspensão)..."
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveOutcome("Acolhido / Deferido")}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer"
                    >
                      Marcar Acolhido
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveOutcome("Parcialmente Acolhido")}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
                    >
                      Parcial
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveOutcome("Rejeitado / Indeferido")}
                      className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold cursor-pointer"
                    >
                      Rejeitado
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-slate-500" /> Histórico de Versões ({activeProc.versoes.length})
                  </h4>
                  {activeProc.versoes.length === 0 ? (
                    <p className="text-slate-500 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> Nenhuma versão arquivada ainda.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {activeProc.versoes.map((v) => (
                        <div key={v.id} className="p-2 rounded bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                          <div>
                            <span className="font-bold text-slate-800">v{v.versao}</span> · {v.observacao || v.titulo}
                          </div>
                          <span className="text-[11px] text-slate-500 shrink-0">{v.alteradoPor}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {/* ÁREA DEDICADA PARA IMPRESSÃO MULTIPÁGINA / PDF */}
              <div id={`nexlic-legal-print-${activeProc.id}`} className="hidden print:block space-y-4 text-xs text-slate-900">
                <div className="border-b border-slate-300 pb-3 space-y-1">
                  <p className="text-sm font-extrabold uppercase">{safeCompany.razaoSocial}</p>
                  <p>
                    CNPJ: {safeCompany.cnpj || "-"} · Endereço: {safeCompany.endereco || "-"}
                  </p>
                  <p>
                    Representante Legal: {repName} · CPF: {repCpf}
                  </p>
                </div>
                <div>
                  <h2 className="text-base font-extrabold uppercase">
                    {TYPE_LABELS[activeProc.tipo]} — {activeProc.numeroPregao}
                  </h2>
                  <p className="text-slate-700">
                    Órgão Público: <strong>{activeProc.orgao}</strong> · Portal: {activeProc.portal}
                  </p>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed font-serif text-[12px]">
                  {activeProc.minutaTexto && activeProc.minutaTexto.trim().length > 0
                    ? activeProc.minutaTexto
                    : `I. DOS FATOS\n${activeProc.fatos || "-"}\n\nII. DAS RAZÕES E FUNDAMENTOS\n${activeProc.argumentos || "-"}\n\nIII. DOS PEDIDOS\n${activeProc.pedidos || "-"}`}
                </div>
                {activeProc.fundamentosSugeridos.some((c) => c.conferidoPorHumano) && (
                  <div className="border-t border-slate-300 pt-3 space-y-1">
                    <p className="font-bold uppercase text-[11px]">
                      Fundamentação Normativa Conferida
                    </p>
                    {activeProc.fundamentosSugeridos
                      .filter((c) => c.conferidoPorHumano)
                      .map((c) => (
                        <p key={c.id} className="text-[11px]">
                          • {c.diploma} ({c.artigoOuSumula}): {c.aplicabilidade}
                        </p>
                      ))}
                  </div>
                )}
                <div className="pt-8 text-center print-avoid-break">
                  <p>____________________________________________________</p>
                  <p className="font-bold uppercase">{repName}</p>
                  <p className="text-[11px]">
                    CPF: {repCpf} · {safeCompany.razaoSocial}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL CRIAÇÃO */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateProcedure}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Nova Peça Jurídico-Licitatória</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Licitação Vinculada</label>
                <select
                  value={newForm.licitacaoId}
                  onChange={(e) => setNewForm((p) => ({ ...p, licitacaoId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Sem vínculo direto (avulso)</option>
                  {tenders.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.numeroPregao} — {t.orgao}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tipo de Peça *</label>
                <select
                  value={newForm.tipo}
                  onChange={(e) =>
                    setNewForm((p) => ({ ...p, tipo: e.target.value as LegalProcedureType }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {Object.entries(TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Data Limite *</label>
                <input
                  type="date"
                  required
                  value={newForm.dataLimite}
                  onChange={(e) => setNewForm((p) => ({ ...p, dataLimite: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Título Identificador</label>
                <input
                  type="text"
                  value={newForm.titulo}
                  onChange={(e) => setNewForm((p) => ({ ...p, titulo: e.target.value }))}
                  placeholder="Ex: Impugnação exigência de atestado desproporcional"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Prazo Específico do Edital</label>
                <input
                  type="text"
                  value={newForm.prazoEspecificoEdital}
                  onChange={(e) =>
                    setNewForm((p) => ({ ...p, prazoEspecificoEdital: e.target.value }))
                  }
                  placeholder="Ex: Item 12.1 — até 18h00 do dia anterior"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Resumo Inicial dos Fatos</label>
                <textarea
                  rows={3}
                  value={newForm.fatos}
                  onChange={(e) => setNewForm((p) => ({ ...p, fatos: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Criar Procedimento
              </button>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
}
