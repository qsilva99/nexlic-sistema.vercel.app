import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  Lock,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { formatDate } from "../data/seed";
import { diffLocalDays, todayLocalISO, toLocalISO } from "../lib/dates";
import {
  buildCorporateDocTemplateContent,
  canUserAccessCorporateDoc,
  exportCorporateDocAsDocxBlob,
} from "../lib/enterpriseSuite";
import { printElementById } from "../lib/printArea";
import { CommentThread } from "./CommentThread";
import type {
  ActiveRole,
  CompanyProfile,
  ComplianceDoc,
  CorporateDocApprovalStatus,
  CorporateDocCategory,
  CorporateDocument,
  RbacUser,
  TabId,
  Tender,
} from "../types";

interface CorporateDocsViewProps {
  activeRole: ActiveRole;
  activeEmpresaId?: string;
  currentActorName: string;
  currentUserId?: string;
  teamUsers?: RbacUser[];
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
  company: CompanyProfile;
  tenders: Tender[];
  complianceDocs: ComplianceDoc[];
  corporateDocs: CorporateDocument[];
  onSaveDoc: (doc: CorporateDocument) => void;
  onDeleteDoc: (id: string) => void;
  onNavigateTab: (tab: TabId) => void;
}

const CATEGORIES: CorporateDocCategory[] = [
  "Contratos",
  "Propostas",
  "Declarações",
  "Procurações",
  "Certidões",
  "Documentos Societários",
  "Documentos Operacionais",
];

const TEMPLATES = [
  { id: "declaracao-inexistencia-fatos", label: "Declaração de Inexistência de Fatos Impeditivos" },
  { id: "procuracao-representacao", label: "Procuração Ad Negotia para Certames" },
  { id: "termo-proposta-interna", label: "Termo Operacional / Proposta Interna" },
];

export function CorporateDocsView({
  activeRole,
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  currentActorName,
  currentUserId,
  teamUsers = [],
  apiFetch,
  onNotifyToast,
  company,
  tenders,
  complianceDocs,
  corporateDocs,
  onSaveDoc,
  onDeleteDoc,
  onNavigateTab,
}: CorporateDocsViewProps) {
  const todayIso = todayLocalISO();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Todas");
  const [selectedId, setSelectedId] = useState("");
  const [showModal, setShowModal] = useState(false);

  const [form, setForm] = useState<{
    pasta: string;
    categoria: CorporateDocCategory;
    titulo: string;
    conteudoTexto: string;
    validade: string;
    semValidade: boolean;
    licitacaoId: string;
    perfisPermitidos: ActiveRole[];
    templateId: string;
  }>({
    pasta: "Geral",
    categoria: "Declarações",
    titulo: "",
    conteudoTexto: "",
    validade: "",
    semValidade: true,
    licitacaoId: "",
    perfisPermitidos: ["admin", "financeiro", "tecnico"],
    templateId: "",
  });

  // Documentos acessíveis pelo usuário
  const visibleDocs = useMemo(
    () =>
      corporateDocs.filter((d) =>
        canUserAccessCorporateDoc(d, activeRole, currentUserId)
      ),
    [corporateDocs, activeRole, currentUserId]
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleDocs.filter((d) => {
      if (categoryFilter !== "Todas" && d.categoria !== categoryFilter) return false;
      if (!q) return true;
      return (
        d.titulo.toLowerCase().includes(q) ||
        d.pasta.toLowerCase().includes(q) ||
        d.categoria.toLowerCase().includes(q) ||
        (d.numeroPregao || "").toLowerCase().includes(q) ||
        d.conteudoTexto.toLowerCase().includes(q)
      );
    });
  }, [visibleDocs, search, categoryFilter]);

  const linkedCompliance = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (categoryFilter !== "Todas" && categoryFilter !== "Certidões") return [];
    return complianceDocs.filter(
      (c) =>
        !q ||
        c.nome.toLowerCase().includes(q) ||
        (c.categoria || "").toLowerCase().includes(q)
    );
  }, [complianceDocs, search, categoryFilter]);

  const activeDoc = useMemo(
    () => filteredDocs.find((d) => d.id === selectedId) || filteredDocs[0] || null,
    [filteredDocs, selectedId]
  );

  const alerts = useMemo(() => {
    const pendingApproval = visibleDocs.filter((d) => d.statusAprovacao === "Em Revisão");
    const expiring = visibleDocs.filter((d) => {
      if (d.semValidade || !d.validade) return false;
      const iso = toLocalISO(d.validade);
      const diff = iso ? diffLocalDays(iso, todayIso) : null;
      return diff !== null && diff <= 30;
    });
    return { pendingApproval, expiring };
  }, [visibleDocs, todayIso]);

  const applyTemplate = (tplId: string, licId?: string) => {
    if (!tplId) return;
    const tender = tenders.find((t) => t.id === (licId ?? form.licitacaoId));
    const built = buildCorporateDocTemplateContent(tplId, company, tender);
    setForm((p) => ({
      ...p,
      templateId: tplId,
      titulo: built.titulo,
      categoria: built.categoria,
      conteudoTexto: built.conteudo,
    }));
  };

  const handleCreateDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.titulo.trim()) return;
    const tender = tenders.find((t) => t.id === form.licitacaoId);
    const nowIso = new Date().toISOString();
    const created: CorporateDocument = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pasta: form.pasta.trim() || "Geral",
      categoria: form.categoria,
      titulo: form.titulo.trim(),
      modeloPadraoId: form.templateId || undefined,
      conteudoTexto: form.conteudoTexto,
      validade: form.semValidade ? undefined : form.validade || undefined,
      semValidade: form.semValidade,
      versaoAtual: 1,
      versoes: [
        {
          id: `dv-${Date.now()}`,
          versao: 1,
          titulo: form.titulo.trim(),
          conteudoTexto: form.conteudoTexto,
          alteradoPor: currentActorName,
          alteradoEm: nowIso,
          resumoAlteracao: "Criação inicial do documento interno",
        },
      ],
      perfisPermitidos:
        form.perfisPermitidos.length > 0 ? form.perfisPermitidos : ["admin"],
      statusAprovacao: "Rascunho",
      elaboradoPor: currentActorName,
      elaboradoEm: nowIso,
      licitacaoId: tender?.id,
      numeroPregao: tender?.numeroPregao,
      atualizadoEm: nowIso,
    };
    onSaveDoc(created);
    setSelectedId(created.id);
    setShowModal(false);
  };

  const updateActiveDoc = (
    patch: Partial<CorporateDocument>,
    versionNote?: string
  ) => {
    if (!activeDoc) return;
    const nowIso = new Date().toISOString();
    let versaoAtual = activeDoc.versaoAtual;
    const versoes = [...activeDoc.versoes];
    if (versionNote) {
      versaoAtual += 1;
      versoes.unshift({
        id: `dv-${Date.now()}`,
        versao: versaoAtual,
        titulo: patch.titulo ?? activeDoc.titulo,
        conteudoTexto: patch.conteudoTexto ?? activeDoc.conteudoTexto,
        alteradoPor: currentActorName,
        alteradoEm: nowIso,
        resumoAlteracao: versionNote,
      });
    }
    onSaveDoc({
      ...activeDoc,
      ...patch,
      versaoAtual,
      versoes,
      atualizadoEm: nowIso,
    });
  };

  const handleTransitionApproval = (nextStatus: CorporateDocApprovalStatus) => {
    if (!activeDoc) return;
    const nowIso = new Date().toISOString();
    if (nextStatus === "Em Revisão") {
      updateActiveDoc({ statusAprovacao: "Em Revisão" }, "Enviado para revisão interna");
    } else if (nextStatus === "Aprovado Internamente") {
      updateActiveDoc(
        {
          statusAprovacao: "Aprovado Internamente",
          revisadoPor: activeDoc.revisadoPor || currentActorName,
          revisadoEm: activeDoc.revisadoEm || nowIso,
          aprovadoInternamentePor: currentActorName,
          aprovadoInternamenteEm: nowIso,
        },
        `Aprovado internamente por ${currentActorName}`
      );
    } else if (nextStatus === "Rejeitado na Revisão") {
      updateActiveDoc(
        {
          statusAprovacao: "Rejeitado na Revisão",
          revisadoPor: currentActorName,
          revisadoEm: nowIso,
        },
        `Devolvido na revisão por ${currentActorName}`
      );
    } else {
      updateActiveDoc({ statusAprovacao: nextStatus });
    }
  };

  const handleDownloadDocx = async () => {
    if (!activeDoc) return;
    const blob = await exportCorporateDocAsDocxBlob(activeDoc);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeDoc.titulo.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 50)}_v${activeDoc.versaoAtual}.docx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    if (!activeDoc) return;
    printElementById("corporate-doc-printable", activeDoc.titulo || "Documento Corporativo");
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5 no-print">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-[#0077FF]" />
            Central de Documentos & Aprovações Internas
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Biblioteca corporativa com modelos preenchidos, versionamento, permissões RBAC, revisão interna e exportação em DOCX/PDF.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab("documentos")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Cofre de Habilitação ({complianceDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Novo Documento / Modelo
          </button>
        </div>
      </div>

      {/* ALERTS + COMPLIANCE NOTICE */}
      {(alerts.pendingApproval.length > 0 || alerts.expiring.length > 0) && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex flex-wrap gap-4 no-print">
          {alerts.pendingApproval.length > 0 && (
            <span className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              {alerts.pendingApproval.length} documento(s) aguardando aprovação interna
            </span>
          )}
          {alerts.expiring.length > 0 && (
            <span className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              {alerts.expiring.length} documento(s) vencidos ou vencendo em até 30 dias
            </span>
          )}
        </div>
      )}

      {/* MASTER-DETAIL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden no-print">
          <div className="p-3 border-b border-slate-100 space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar título, pasta, pregão..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="Todas">Todas as categorias</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="divide-y divide-slate-100 max-h-[650px] overflow-y-auto">
            {filteredDocs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedId(d.id)}
                className={`w-full text-left p-4 transition cursor-pointer ${
                  activeDoc?.id === d.id ? "bg-blue-50/70" : "hover:bg-slate-50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-extrabold text-slate-900">{d.titulo}</p>
                  <span className="text-[10px] font-bold text-slate-600 shrink-0">v{d.versaoAtual}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {d.categoria} · Pasta: {d.pasta}
                </p>
                <p className="text-[11px] font-semibold text-slate-700 mt-1">
                  {d.statusAprovacao}
                  {d.validade && !d.semValidade ? ` · Val. ${formatDate(d.validade)}` : ""}
                </p>
              </button>
            ))}

            {linkedCompliance.length > 0 && (
              <div className="p-3 bg-slate-50">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                  Vinculados do Cofre de Habilitação ({linkedCompliance.length})
                </p>
                <div className="space-y-1.5">
                  {linkedCompliance.slice(0, 8).map((c) => (
                    <div
                      key={c.id}
                      className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between text-[11px]"
                    >
                      <span className="truncate font-medium text-slate-800">{c.nome}</span>
                      <button
                        type="button"
                        onClick={() => onNavigateTab("documentos")}
                        className="text-[#0062D6] font-bold shrink-0 ml-2 cursor-pointer"
                      >
                        Cofre
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div id="corporate-doc-printable" className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-xs">
          {!activeDoc ? (
            <div className="py-12 text-center text-slate-500">
              Crie um documento interno a partir dos modelos pré-preenchidos ou cadastre um novo registro.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 no-print">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#0077FF]" />
                    {activeDoc.titulo}
                  </h3>
                  <p className="text-slate-500 mt-0.5">
                    {activeDoc.categoria} · Pasta {activeDoc.pasta} · Versão {activeDoc.versaoAtual} · Elaborado por {activeDoc.elaboradoPor}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadDocx()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041128] text-white font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Baixar .DOCX
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-bold text-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Imprimir / PDF
                  </button>
                  {activeRole === "admin" && (
                    <button
                      type="button"
                      onClick={() => onDeleteDoc(activeDoc.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* LEGAL CLARIFICATION ON INTERNAL APPROVAL VS ICP-BRASIL */}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2 text-[11px] text-slate-700 no-print">
                <ShieldAlert className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Aprovação Interna vs. Assinatura Digital:</strong> A aprovação registrada no NEXLIC comprova exclusivamente a revisão interna de equipe. Para validade jurídica externa junto a órgãos públicos, assine o arquivo exportado com certificado digital ICP-Brasil em assinador oficial.
                </span>
              </div>

              {/* APPROVAL WORKFLOW BAR */}
              <div className="p-3.5 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3 no-print">
                <div>
                  <span className="font-bold text-slate-800 block">
                    Fluxo de Revisão: {activeDoc.statusAprovacao}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {activeDoc.aprovadoInternamentePor
                      ? `Aprovado internamente por ${activeDoc.aprovadoInternamentePor} em ${formatDate(activeDoc.aprovadoInternamenteEm)}`
                      : activeDoc.revisadoPor
                        ? `Revisado por ${activeDoc.revisadoPor}`
                        : "Aguardando revisão"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleTransitionApproval("Em Revisão")}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Enviar p/ Revisão
                  </button>
                  {(activeRole === "admin" || activeRole === "financeiro") && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleTransitionApproval("Aprovado Internamente")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Aprovar Internamente
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTransitionApproval("Rejeitado na Revisão")}
                        className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold cursor-pointer"
                      >
                        Devolver
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* EDITOR */}
              <div>
                <div className="flex items-center justify-between mb-1.5 no-print">
                  <label className="font-extrabold text-slate-900">Conteúdo do Documento</label>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveDoc(
                        { conteudoTexto: activeDoc.conteudoTexto },
                        "Nova versão salva"
                      )
                    }
                    className="px-3 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
                  >
                    Salvar Nova Versão
                  </button>
                </div>
                <textarea
                  rows={12}
                  value={activeDoc.conteudoTexto}
                  onChange={(e) => updateActiveDoc({ conteudoTexto: e.target.value })}
                  className="w-full px-3.5 py-3 rounded-lg border border-slate-200 font-mono text-[11px] leading-relaxed"
                />
              </div>

              {/* PERMISSIONS & HISTORY */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 no-print">
                <div className="space-y-2">
                  <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-500" /> Perfis com Acesso
                  </span>
                  <div className="flex flex-wrap gap-3">
                    {(["admin", "financeiro", "tecnico"] as ActiveRole[]).map((r) => {
                      const checked = activeDoc.perfisPermitidos.includes(r);
                      return (
                        <label key={r} className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={activeRole !== "admin" || r === "admin"}
                            checked={checked}
                            onChange={() => {
                              const next = checked
                                ? activeDoc.perfisPermitidos.filter((x) => x !== r)
                                : [...activeDoc.perfisPermitidos, r];
                              updateActiveDoc({ perfisPermitidos: next });
                            }}
                          />
                          {r === "admin" ? "Admin" : r === "financeiro" ? "Financeiro" : "Técnico"}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-2">
                  <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-slate-500" /> Histórico de Versões ({activeDoc.versoes.length})
                  </span>
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {activeDoc.versoes.map((v) => (
                      <div key={v.id} className="p-2 rounded bg-slate-50 flex items-center justify-between text-[11px]">
                        <span>
                          <strong>v{v.versao}</strong> · {v.resumoAlteracao}
                        </span>
                        <span className="text-slate-500">{v.alteradoPor}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 no-print">
                <CommentThread
                  empresaId={activeEmpresaId}
                  entidadeTipo="documento"
                  entidadeId={activeDoc.id}
                  entidadeLabel={activeDoc.titulo}
                  targetTab="documentos-internos"
                  activeRole={activeRole}
                  currentUserId={currentUserId}
                  currentActorName={currentActorName}
                  teamUsers={teamUsers}
                  apiFetch={apiFetch}
                  title="Comentários & @Menções do Documento"
                  compact
                  onNotifyToast={onNotifyToast}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL NOVO DOCUMENTO */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleCreateDoc}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Novo Documento Corporativo</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Modelo Pré-preenchido</label>
                <select
                  value={form.templateId}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Documento em branco</option>
                  {TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Licitação Vinculada (opcional)</label>
                <select
                  value={form.licitacaoId}
                  onChange={(e) => {
                    const nextLic = e.target.value;
                    setForm((p) => ({ ...p, licitacaoId: nextLic }));
                    if (form.templateId) applyTemplate(form.templateId, nextLic);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Sem vínculo direto</option>
                  {tenders.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.numeroPregao} — {t.orgao}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Categoria *</label>
                <select
                  value={form.categoria}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, categoria: e.target.value as CorporateDocCategory }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pasta</label>
                <input
                  type="text"
                  value={form.pasta}
                  onChange={(e) => setForm((p) => ({ ...p, pasta: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Título *</label>
                <input
                  type="text"
                  required
                  value={form.titulo}
                  onChange={(e) => setForm((p) => ({ ...p, titulo: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Conteúdo</label>
                <textarea
                  rows={6}
                  value={form.conteudoTexto}
                  onChange={(e) => setForm((p) => ({ ...p, conteudoTexto: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-[11px]"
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
                Criar Documento
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
