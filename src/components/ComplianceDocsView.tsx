import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  FileCheck,
  FolderOpen,
  Loader2,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  MANDATORY_COMPLIANCE_DOCS,
  MANDATORY_COMPLIANCE_DOC_IDS,
  ensureMandatoryComplianceDocs,
  getComplianceDocSemaphore,
} from "../data/seed";
import { CommentThread } from "./CommentThread";
import type {
  ActiveRole,
  ComplianceDoc,
  ComplianceDocCategory,
  RbacUser,
} from "../types";

export const COMPLIANCE_DOC_CATEGORIES: ComplianceDocCategory[] = [
  "Certidões Negativas",
  "Documentos Fixos",
  "Atestados de Capacidade Técnica",
];

interface ComplianceDocsViewProps {
  docs: ComplianceDoc[];
  onUpdateValidity: (docId: string, validade: string) => void;
  onUpdateEmission?: (docId: string, emissao: string) => void;
  onUpdateCategory?: (docId: string, categoria: ComplianceDocCategory) => void;
  onAttachAndReadDoc: (
    docId: string | null,
    file: File,
    categoria?: ComplianceDocCategory
  ) => Promise<void>;
  onDeleteDoc: (docId: string) => void;
  onDownloadStorageFile?: (path: string, fileName: string) => Promise<void>;
  onPreviewStorageFile?: (path: string) => Promise<{ url: string; mimeType: string }>;
  compactEmbedded?: boolean;
  activeRole?: ActiveRole;
  activeEmpresaId?: string;
  currentUserId?: string;
  currentActorName?: string;
  teamUsers?: RbacUser[];
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
  initialFilter?: {
    key: number;
    category?: "Todas" | ComplianceDocCategory;
  } | null;
}

function isSafePreviewUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith("data:application/pdf;") ||
    url.startsWith("data:image/png;") ||
    url.startsWith("data:image/jpeg;") ||
    url.startsWith("data:image/webp;") ||
    url.startsWith("data:text/plain;") ||
    url.startsWith("blob:")
  );
}

export function ComplianceDocsView({
  docs,
  onUpdateValidity,
  onUpdateEmission,
  onUpdateCategory,
  onAttachAndReadDoc,
  onDeleteDoc,
  onDownloadStorageFile,
  onPreviewStorageFile,
  compactEmbedded = false,
  activeRole = "admin",
  activeEmpresaId = "00000000-0000-0000-0000-000000000001",
  currentUserId,
  currentActorName = "Equipe NEXLIC",
  teamUsers = [],
  apiFetch,
  onNotifyToast,
  initialFilter,
}: ComplianceDocsViewProps) {
  const [readingTarget, setReadingTarget] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    doc: ComplianceDoc;
    url: string;
    mimeType: string;
    isObjectUrl: boolean;
  } | null>(null);
  const [commentDocTarget, setCommentDocTarget] = useState<ComplianceDoc | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<
    "Todas" | ComplianceDocCategory
  >(initialFilter?.category || "Todas");

  useEffect(() => {
    if (!initialFilter?.category) return;
    setActiveCategoryFilter(initialFilter.category);
  }, [initialFilter]);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<ComplianceDoc | null>(null);
  const [newDocCategory, setNewDocCategory] =
    useState<ComplianceDocCategory>("Atestados de Capacidade Técnica");

  const mergedDocs = useMemo(() => ensureMandatoryComplianceDocs(docs), [docs]);

  const mandatoryDocs = useMemo(
    () =>
      mergedDocs.filter(
        (d) => d.obrigatorioFixo || MANDATORY_COMPLIANCE_DOC_IDS.has(d.id)
      ),
    [mergedDocs]
  );

  const extraDocs = useMemo(
    () =>
      mergedDocs.filter(
        (d) => !d.obrigatorioFixo && !MANDATORY_COMPLIANCE_DOC_IDS.has(d.id)
      ),
    [mergedDocs]
  );

  useEffect(() => {
    return () => {
      if (previewModal?.isObjectUrl && previewModal.url.startsWith("blob:")) {
        URL.revokeObjectURL(previewModal.url);
      }
    };
  }, [previewModal]);

  const mandatoryStats = useMemo(() => {
    const fixed = mergedDocs.filter(
      (d) => d.obrigatorioFixo || MANDATORY_COMPLIANCE_DOC_IDS.has(d.id)
    );
    const total = MANDATORY_COMPLIANCE_DOCS.length;
    let ok = 0;
    let missing = 0;
    let expiring = 0;
    let expired = 0;
    for (const d of fixed) {
      const sem = getComplianceDocSemaphore(d);
      if (sem.isOk) ok += 1;
      else if (sem.status === "Falta") missing += 1;
      else if (sem.status === "Vencido") expired += 1;
      else expiring += 1;
    }
    return { total, ok, missing, expiring, expired };
  }, [mergedDocs]);

  const counts = useMemo(() => {
    const map: Record<ComplianceDocCategory, number> = {
      "Certidões Negativas": 0,
      "Documentos Fixos": 0,
      "Atestados de Capacidade Técnica": 0,
    };
    for (const d of extraDocs) {
      const cat: ComplianceDocCategory = d.categoria || "Certidões Negativas";
      map[cat] = (map[cat] || 0) + 1;
    }
    return map;
  }, [extraDocs]);

  const filteredDocs = useMemo(() => {
    if (activeCategoryFilter === "Todas") return extraDocs;
    return extraDocs.filter(
      (d) => (d.categoria || "Certidões Negativas") === activeCategoryFilter
    );
  }, [extraDocs, activeCategoryFilter]);

  const handleFileChange = async (docId: string | null, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setSizeError(
        `O arquivo "${file.name}" excede o limite de 10 MB (${(
          file.size /
          (1024 * 1024)
        ).toFixed(1)} MB). Comprima o PDF antes de enviar.`
      );
      return;
    }
    setSizeError(null);
    setReadingTarget(docId ?? "new");
    try {
      await onAttachAndReadDoc(docId, file, docId === null ? newDocCategory : undefined);
    } finally {
      setReadingTarget(null);
    }
  };

  const handleStorageDownload = async (doc: ComplianceDoc) => {
    if (doc.arquivoPath && onDownloadStorageFile) {
      setDownloadingId(doc.id);
      try {
        await onDownloadStorageFile(doc.arquivoPath, doc.arquivoNome || `${doc.nome}.pdf`);
      } finally {
        setDownloadingId(null);
      }
      return;
    }
    if (doc.arquivoDataUrl && isSafePreviewUrl(doc.arquivoDataUrl)) {
      const a = document.createElement("a");
      a.href = doc.arquivoDataUrl;
      a.download = doc.arquivoNome || `${doc.nome}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  const handleOpenPreview = async (doc: ComplianceDoc) => {
    if (isSafePreviewUrl(doc.arquivoDataUrl)) {
      const mime = doc.arquivoDataUrl?.startsWith("data:image/")
        ? "image/png"
        : doc.arquivoDataUrl?.startsWith("data:application/pdf")
          ? "application/pdf"
          : "text/plain";
      setPreviewModal({
        doc,
        url: doc.arquivoDataUrl!,
        mimeType: mime,
        isObjectUrl: false,
      });
      return;
    }

    if (doc.arquivoPath && onPreviewStorageFile) {
      setPreviewingId(doc.id);
      try {
        const res = await onPreviewStorageFile(doc.arquivoPath);
        setPreviewModal({
          doc,
          url: res.url,
          mimeType: res.mimeType,
          isObjectUrl: true,
        });
      } catch {
        // Fallback to download if inline preview fails
        await handleStorageDownload(doc);
      } finally {
        setPreviewingId(null);
      }
    }
  };

  const closePreviewModal = () => {
    if (previewModal?.isObjectUrl && previewModal.url.startsWith("blob:")) {
      URL.revokeObjectURL(previewModal.url);
    }
    setPreviewModal(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          {!compactEmbedded ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
                  Cofre de Habilitação • Lei 14.133/2021
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-extrabold tabular-nums border ${
                    mandatoryStats.ok === mandatoryStats.total
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : mandatoryStats.expired > 0 || mandatoryStats.missing > 0
                        ? "bg-rose-50 text-rose-800 border-rose-200"
                        : "bg-amber-50 text-amber-900 border-amber-200"
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {mandatoryStats.ok}/{mandatoryStats.total} obrigatórios em dia
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                Documentos & Certidões de Habilitação
              </h1>
              <p className="text-sm text-slate-600">
                Os 6 documentos obrigatórios ficam fixos no cofre com semáforo automático de
                validade, envio até 10 MB para a nuvem Supabase e leitura automática via IA.
              </p>
            </>
          ) : (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Cofre de Habilitação & Atestados Técnicos
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-extrabold tabular-nums border ${
                    mandatoryStats.ok === mandatoryStats.total
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-amber-50 text-amber-900 border-amber-200"
                  }`}
                >
                  {mandatoryStats.ok}/{mandatoryStats.total} em dia
                </span>
              </div>
              <p className="text-xs text-slate-600">
                6 certidões/documentos fixos obrigatórios + atestados técnicos adicionais com
                backup Supabase Storage.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={newDocCategory}
            onChange={(e) => setNewDocCategory(e.target.value as ComplianceDocCategory)}
            aria-label="Categoria para novo documento adicional"
            className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          >
            {COMPLIANCE_DOC_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer transition shrink-0 whitespace-nowrap">
            {readingTarget === "new" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {readingTarget === "new"
                ? "Enviando e lendo..."
                : "+ Anexar Documento Extra"}
            </span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
              disabled={readingTarget !== null}
              onChange={(e) => void handleFileChange(null, e)}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* RESUMO DO COFRE (SEMÁFORO) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-500 block">OBRIGATÓRIOS EM DIA</span>
            <span className="text-lg font-extrabold text-emerald-700 tabular-nums">
              {mandatoryStats.ok}/{mandatoryStats.total}
            </span>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-500 block">FALTANDO ANEXO</span>
            <span className="text-lg font-extrabold text-slate-800 tabular-nums">
              {mandatoryStats.missing}
            </span>
          </div>
          <Upload className="w-5 h-5 text-slate-500 shrink-0" />
        </div>
        <div className="bg-white rounded-xl border border-amber-200 p-3.5 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-amber-800 block">VENCE ATÉ 15D</span>
            <span className="text-lg font-extrabold text-amber-700 tabular-nums">
              {mandatoryStats.expiring}
            </span>
          </div>
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
        </div>
        <div className="bg-white rounded-xl border border-rose-200 p-3.5 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-rose-800 block">VENCIDOS</span>
            <span className="text-lg font-extrabold text-rose-700 tabular-nums">
              {mandatoryStats.expired}
            </span>
          </div>
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
        </div>
      </div>

      {sizeError && (
        <div className="bg-rose-50 border border-rose-300 rounded-xl px-4 py-3 text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
          <span>{sizeError}</span>
          <button
            type="button"
            onClick={() => setSizeError(null)}
            className="p-1 rounded hover:bg-rose-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SEÇÃO DEDICADA: DOCUMENTOS OBRIGATÓRIOS PARA LICITAR (6 FIXOS) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#0077FF]" />
              Documentos obrigatórios para licitar
            </h2>
            <p className="text-xs text-slate-500">
              Cards fixos não removíveis · Envio até 10 MB no Storage · Contrato Social / Cartão CNPJ possui validade opcional (Permanente).
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-xl text-xs font-extrabold tabular-nums border ${
              mandatoryStats.ok === mandatoryStats.total
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : mandatoryStats.expired > 0 || mandatoryStats.missing > 0
                  ? "bg-rose-50 text-rose-800 border-rose-200"
                  : "bg-amber-50 text-amber-900 border-amber-200"
            }`}
          >
            {mandatoryStats.ok}/{mandatoryStats.total} em dia
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {mandatoryDocs.map((doc) => {
            const sem = getComplianceDocSemaphore(doc);
            const isReadingThis = readingTarget === doc.id;
            const canPreview = isSafePreviewUrl(doc.arquivoDataUrl) || Boolean(doc.arquivoPath);
            const isContratoSocial = doc.id === "fixed-doc-contrato-cnpj";

            return (
              <div
                key={doc.id}
                className={`rounded-2xl border p-4 space-y-3 text-xs transition ${
                  sem.status === "Vencido" || sem.status === "Vence em até 5 dias"
                    ? "bg-rose-50/40 border-rose-200"
                    : sem.status === "Vence em até 15 dias"
                      ? "bg-amber-50/40 border-amber-200"
                      : sem.isOk
                        ? "bg-white border-emerald-200"
                        : "bg-slate-50/70 border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
                      <Lock className="w-2.5 h-2.5" /> Fixo obrigatório
                    </span>
                    <h3 className="font-bold text-slate-900 text-sm mt-1 leading-snug">
                      {doc.nome}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {doc.orgaoEmissor}
                      {doc.codigoAutenticacao ? ` · Aut.: ${doc.codigoAutenticacao}` : ""}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${sem.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${sem.dotClass}`} />
                    {sem.badgeText}
                  </span>
                </div>

                {doc.observacaoLeitura && (
                  <p className="text-[11px] text-[#0062D6] bg-blue-50/80 border border-blue-100 rounded-lg px-2.5 py-1">
                    {doc.observacaoLeitura}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Emissão
                    </label>
                    {onUpdateEmission ? (
                      <input
                        type="date"
                        value={doc.emissao || ""}
                        onChange={(e) => onUpdateEmission(doc.id, e.target.value)}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold tabular-nums"
                      />
                    ) : (
                      <span className="font-semibold text-slate-700 tabular-nums">
                        {doc.emissao || "-"}
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-bold text-slate-500">
                        {isContratoSocial ? "Validade (Opcional)" : "Validade"}
                      </label>
                      {isContratoSocial && doc.validade && (
                        <button
                          type="button"
                          onClick={() => onUpdateValidity(doc.id, "")}
                          className="text-[10px] font-bold text-[#0062D6] hover:underline cursor-pointer"
                        >
                          Permanente
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={doc.validade || ""}
                      onChange={(e) => onUpdateValidity(doc.id, e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                  <label
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer border whitespace-nowrap ${
                      sem.hasFile
                        ? "bg-blue-50 hover:bg-blue-100 text-[#0062D6] border-blue-200"
                        : "bg-[#0077FF] hover:bg-[#0062D6] text-white border-[#0077FF]"
                    }`}
                  >
                    {isReadingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isReadingThis
                        ? "Enviando..."
                        : sem.hasFile
                          ? "Substituir"
                          : "Enviar PDF / Img"}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                      disabled={readingTarget !== null}
                      onChange={(e) => void handleFileChange(doc.id, e)}
                      className="hidden"
                    />
                  </label>

                  <div className="flex items-center gap-1.5">
                    {canPreview && (
                      <button
                        type="button"
                        disabled={previewingId === doc.id}
                        onClick={() => void handleOpenPreview(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                      >
                        {previewingId === doc.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        Visualizar
                      </button>
                    )}
                    {sem.hasFile && (
                      <button
                        type="button"
                        disabled={downloadingId === doc.id}
                        onClick={() => void handleStorageDownload(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold cursor-pointer"
                        title="Baixar arquivo"
                      >
                        {downloadingId === doc.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCommentDocTarget(doc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                      title="Comentários e @menções"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#0077FF]" />
                    </button>
                  </div>
                </div>

                {sem.hasFile && (
                  <p className="text-[11px] text-slate-500 flex items-center gap-1 truncate">
                    {doc.arquivoPath ? (
                      <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <FileCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    )}
                    <span className="truncate">{doc.arquivoNome || "Documento armazenado"}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* SEÇÃO COMPLEMENTAR: ATESTADOS & DOCUMENTOS EXTRAS */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Outros Documentos & Atestados Complementares ({extraDocs.length})
            </h2>
            <p className="text-xs text-slate-500">
              Atestados de capacidade técnica, balanços patrimoniais e documentos específicos de cada edital.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveCategoryFilter("Todas")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                activeCategoryFilter === "Todas"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Todos ({extraDocs.length})
            </button>
            {COMPLIANCE_DOC_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  activeCategoryFilter === cat
                    ? "bg-[#0077FF] text-white border-[#0077FF]"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {cat} ({counts[cat]})
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredDocs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <FolderOpen className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700">
            Nenhum documento complementar cadastrado nesta categoria
          </p>
          <p className="text-xs text-slate-500">
            Use <strong>+ Anexar Documento Extra</strong> para enviar atestados técnicos ou
            documentos complementares (PDF ou imagem até 10 MB).
          </p>
        </div>
      ) : (
        <>
          {/* MOBILE CARDS (<md) */}
          <div className="md:hidden space-y-3">
            {filteredDocs.map((doc) => {
              const isMandatory =
                Boolean(doc.obrigatorioFixo) || MANDATORY_COMPLIANCE_DOC_IDS.has(doc.id);
              const sem = getComplianceDocSemaphore(doc);
              const isReadingThis = readingTarget === doc.id;
              const canPreview =
                isSafePreviewUrl(doc.arquivoDataUrl) || Boolean(doc.arquivoPath);
              const docCategory: ComplianceDocCategory = doc.categoria || "Certidões Negativas";

              return (
                <div
                  key={doc.id}
                  className="bg-white rounded-xl border border-slate-200/90 p-4 space-y-3 shadow-xs text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isMandatory && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
                            <Lock className="w-2.5 h-2.5" /> Fixo
                          </span>
                        )}
                        <span className="font-bold text-slate-900">{doc.nome}</span>
                      </div>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        {docCategory} · {doc.orgaoEmissor}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-bold tabular-nums whitespace-nowrap shrink-0 ${sem.badgeClass}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${sem.dotClass}`} />
                      {sem.badgeText}
                    </span>
                  </div>

                  {onUpdateCategory && !isMandatory && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        Categoria
                      </label>
                      <select
                        value={docCategory}
                        onChange={(e) =>
                          onUpdateCategory(doc.id, e.target.value as ComplianceDocCategory)
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                      >
                        {COMPLIANCE_DOC_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 items-center">
                    <div>
                      <span className="block text-[10px] font-bold text-slate-500 mb-1">
                        Emissão
                      </span>
                      {onUpdateEmission ? (
                        <input
                          type="date"
                          value={doc.emissao || ""}
                          onChange={(e) => onUpdateEmission(doc.id, e.target.value)}
                          className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                        />
                      ) : (
                        <span className="font-semibold text-slate-700 tabular-nums">
                          {doc.emissao || "-"}
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-slate-500 mb-1">
                        Validade
                      </span>
                      <input
                        type="date"
                        value={doc.validade || ""}
                        onChange={(e) => onUpdateValidity(doc.id, e.target.value)}
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0077FF] text-white font-bold cursor-pointer">
                      {isReadingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isReadingThis
                          ? "Enviando..."
                          : sem.hasFile
                            ? "Substituir"
                            : "Enviar documento"}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                        disabled={readingTarget !== null}
                        onChange={(e) => void handleFileChange(doc.id, e)}
                        className="hidden"
                      />
                    </label>

                    <div className="flex items-center gap-1.5">
                      {canPreview && (
                        <button
                          type="button"
                          disabled={previewingId === doc.id}
                          onClick={() => void handleOpenPreview(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold cursor-pointer"
                        >
                          {previewingId === doc.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          Visualizar
                        </button>
                      )}
                      {sem.hasFile && (
                        <button
                          type="button"
                          disabled={downloadingId === doc.id}
                          onClick={() => void handleStorageDownload(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer"
                          title="Baixar arquivo"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!isMandatory && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteDoc(doc)}
                          className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                          title="Remover documento adicional"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE (md+) */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[980px]">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Documento / Certidão</th>
                  <th className="p-3.5">Categoria</th>
                  <th className="p-3.5">Emissão</th>
                  <th className="p-3.5">Validade</th>
                  <th className="p-3.5">Semáforo</th>
                  <th className="p-3.5">Anexo & Cofre (PDF / Imagem até 10 MB)</th>
                  <th className="p-3.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDocs.map((doc) => {
                  const isMandatory =
                    Boolean(doc.obrigatorioFixo) || MANDATORY_COMPLIANCE_DOC_IDS.has(doc.id);
                  const sem = getComplianceDocSemaphore(doc);
                  const isReadingThis = readingTarget === doc.id;
                  const canPreview =
                    isSafePreviewUrl(doc.arquivoDataUrl) || Boolean(doc.arquivoPath);
                  const docCategory: ComplianceDocCategory =
                    doc.categoria || "Certidões Negativas";

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 align-middle">
                      <td className="p-3.5 max-w-[300px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isMandatory && (
                            <span
                              title="Documento obrigatório fixo (não removível)"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold shrink-0"
                            >
                              <Lock className="w-2.5 h-2.5" /> Fixo
                            </span>
                          )}
                          <span className="font-bold text-slate-900">{doc.nome}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 block mt-0.5">
                          {doc.orgaoEmissor}
                          {doc.codigoAutenticacao ? ` · Aut.: ${doc.codigoAutenticacao}` : ""}
                        </span>
                        {doc.observacaoLeitura && (
                          <span className="text-[11px] text-[#0062D6] block">
                            {doc.observacaoLeitura}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {onUpdateCategory && !isMandatory ? (
                          <select
                            value={docCategory}
                            onChange={(e) =>
                              onUpdateCategory(doc.id, e.target.value as ComplianceDocCategory)
                            }
                            className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold"
                          >
                            {COMPLIANCE_DOC_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-700">
                            {docCategory}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {onUpdateEmission ? (
                          <input
                            type="date"
                            value={doc.emissao || ""}
                            onChange={(e) => onUpdateEmission(doc.id, e.target.value)}
                            className="px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                          />
                        ) : (
                          <span className="text-slate-600 tabular-nums">{doc.emissao || "-"}</span>
                        )}
                      </td>
                      <td className="p-3.5">
                        <input
                          type="date"
                          value={doc.validade || ""}
                          onChange={(e) => onUpdateValidity(doc.id, e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                        />
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold tabular-nums whitespace-nowrap ${sem.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${sem.dotClass}`} />
                          {sem.badgeText}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold cursor-pointer border whitespace-nowrap ${
                              sem.hasFile
                                ? "bg-blue-50 hover:bg-blue-100 text-[#0062D6] border-blue-200"
                                : "bg-[#0077FF] hover:bg-[#0062D6] text-white border-[#0077FF]"
                            }`}
                          >
                            {isReadingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isReadingThis
                                ? "Enviando..."
                                : sem.hasFile
                                  ? "Substituir"
                                  : "Enviar documento"}
                            </span>
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                              disabled={readingTarget !== null}
                              onChange={(e) => void handleFileChange(doc.id, e)}
                              className="hidden"
                            />
                          </label>

                          {sem.hasFile && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 max-w-[140px]">
                              {doc.arquivoPath ? (
                                <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              ) : (
                                <FileCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              )}
                              <span className="truncate">{doc.arquivoNome || "Anexado"}</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canPreview && (
                            <button
                              type="button"
                              disabled={previewingId === doc.id}
                              onClick={() => void handleOpenPreview(doc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                              title="Visualizar documento"
                            >
                              {previewingId === doc.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                              Visualizar
                            </button>
                          )}
                          {sem.hasFile && (
                            <button
                              type="button"
                              disabled={downloadingId === doc.id}
                              onClick={() => void handleStorageDownload(doc)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold hover:bg-emerald-100 cursor-pointer"
                              title="Baixar documento"
                            >
                              {downloadingId === doc.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {!isMandatory ? (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteDoc(doc)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                              title="Remover documento extra"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span
                              className="inline-flex items-center px-2 py-1 text-[10px] font-bold text-slate-400"
                              title="Documento fixo obrigatório"
                            >
                              Obrigatório
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setCommentDocTarget(doc)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                            title="Comentários e @menções sobre este documento"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#0077FF]" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* MODAL VISUALIZADOR DE DOCUMENTO */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-[#041128] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{previewModal.doc.nome}</p>
                <p className="text-[11px] text-slate-300 truncate">
                  {previewModal.doc.arquivoNome || "Documento"} · Emissão:{" "}
                  {previewModal.doc.emissao || "-"} · Validade:{" "}
                  {previewModal.doc.validade || "Permanente"}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleStorageDownload(previewModal.doc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar
                </button>
                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Fechar visualizador"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center p-3">
              {previewModal.mimeType.startsWith("image/") ? (
                <img
                  src={previewModal.url}
                  alt={previewModal.doc.nome}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-sm bg-white"
                />
              ) : (
                <iframe
                  src={previewModal.url}
                  title={previewModal.doc.nome}
                  className="w-full h-full rounded-lg border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DE DOCUMENTO */}
      {pendingDeleteDoc && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Confirmar exclusão de documento</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Deseja realmente excluir <strong className="text-slate-900">{pendingDeleteDoc.nome}</strong> do Cofre de Habilitação? Esta ação será registrada na trilha de auditoria.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteDoc(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteDoc(pendingDeleteDoc.id);
                  setPendingDeleteDoc(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL COMENTÁRIOS & @MENÇÕES DO DOCUMENTO */}
      {commentDocTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-extrabold text-slate-900 truncate">
                Comentários — {commentDocTarget.nome}
              </h3>
              <button
                type="button"
                onClick={() => setCommentDocTarget(null)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Fechar comentários"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <CommentThread
              empresaId={activeEmpresaId}
              entidadeTipo="documento"
              entidadeId={commentDocTarget.id}
              entidadeLabel={commentDocTarget.nome}
              targetTab="documentos"
              activeRole={activeRole}
              currentUserId={currentUserId}
              currentActorName={currentActorName}
              teamUsers={teamUsers}
              apiFetch={apiFetch}
              title="Comentários & @Menções da Certidão/Documento"
              onNotifyToast={onNotifyToast}
            />
          </div>
        </div>
      )}
    </div>
  );
}
