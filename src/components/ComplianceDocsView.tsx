import { useMemo, useState, type ChangeEvent } from "react";
import {
  Cloud,
  Download,
  FileCheck,
  FolderOpen,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type { ComplianceDoc, ComplianceDocCategory } from "../types";

export const COMPLIANCE_DOC_CATEGORIES: ComplianceDocCategory[] = [
  "Certidões Negativas",
  "Documentos Fixos",
  "Atestados de Capacidade Técnica",
];

interface ComplianceDocsViewProps {
  docs: ComplianceDoc[];
  onUpdateValidity: (docId: string, validade: string) => void;
  onUpdateCategory?: (docId: string, categoria: ComplianceDocCategory) => void;
  onAttachAndReadDoc: (
    docId: string | null,
    file: File,
    categoria?: ComplianceDocCategory
  ) => Promise<void>;
  onDeleteDoc: (docId: string) => void;
  onDownloadStorageFile?: (path: string, fileName: string) => Promise<void>;
  compactEmbedded?: boolean;
}

function isSafeDataUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith("data:application/pdf;") ||
    url.startsWith("data:image/png;") ||
    url.startsWith("data:image/jpeg;") ||
    url.startsWith("data:image/webp;") ||
    url.startsWith("data:text/plain;")
  );
}

export function ComplianceDocsView({
  docs,
  onUpdateValidity,
  onUpdateCategory,
  onAttachAndReadDoc,
  onDeleteDoc,
  onDownloadStorageFile,
  compactEmbedded = false,
}: ComplianceDocsViewProps) {
  const [readingTarget, setReadingTarget] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<
    "Todas" | ComplianceDocCategory
  >("Todas");
  const [newDocCategory, setNewDocCategory] =
    useState<ComplianceDocCategory>("Certidões Negativas");

  const counts = useMemo(() => {
    const map: Record<ComplianceDocCategory, number> = {
      "Certidões Negativas": 0,
      "Documentos Fixos": 0,
      "Atestados de Capacidade Técnica": 0,
    };
    for (const d of docs) {
      const cat: ComplianceDocCategory = d.categoria || "Certidões Negativas";
      map[cat] = (map[cat] || 0) + 1;
    }
    return map;
  }, [docs]);

  const filteredDocs = useMemo(() => {
    if (activeCategoryFilter === "Todas") return docs;
    return docs.filter((d) => (d.categoria || "Certidões Negativas") === activeCategoryFilter);
  }, [docs, activeCategoryFilter]);

  const handleFileChange = async (docId: string | null, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReadingTarget(docId ?? "new");
    try {
      await onAttachAndReadDoc(docId, file, docId === null ? newDocCategory : undefined);
    } finally {
      setReadingTarget(null);
    }
  };

  const handleStorageDownload = async (doc: ComplianceDoc) => {
    if (!doc.arquivoPath || !onDownloadStorageFile) return;
    setDownloadingId(doc.id);
    try {
      await onDownloadStorageFile(doc.arquivoPath, doc.arquivoNome || `${doc.nome}.pdf`);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          {!compactEmbedded ? (
            <>
              <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
                Compliance Lei 14.133/2021
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                Documentos & Certidões de Habilitação
              </h1>
              <p className="text-sm text-slate-600">
                Anexe certidões, documentos fixos e atestados técnicos em PDF/imagem para leitura
                automática de validade com IA e backup no Supabase Storage.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-base font-bold text-slate-900">
                Dossiê de Habilitação & Atestados de Capacidade Técnica
              </h2>
              <p className="text-xs text-slate-600">
                Organize Certidões Negativas, Documentos Fixos (Contrato Social, Balanço) e Atestados
                Técnicos com leitura de validade via IA e nuvem Supabase.
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={newDocCategory}
            onChange={(e) => setNewDocCategory(e.target.value as ComplianceDocCategory)}
            aria-label="Categoria para novo documento"
            className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
          >
            {COMPLIANCE_DOC_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer transition shrink-0">
            {readingTarget === "new" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {readingTarget === "new"
                ? "Lendo validade com IA..."
                : "+ Anexar & Ler Validade"}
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

      {/* FILTRO POR CATEGORIA */}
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
          Todas ({docs.length})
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

      {filteredDocs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <FolderOpen className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700">
            Nenhum documento cadastrado nesta categoria
          </p>
          <p className="text-xs text-slate-500">
            Selecione a categoria acima e clique em <strong>+ Anexar & Ler Validade</strong> para
            registrar certidões, contrato social, balanço ou atestados de capacidade técnica.
          </p>
        </div>
      ) : (
        <>
          {/* MOBILE CARDS (<md) */}
          <div className="md:hidden space-y-3">
            {filteredDocs.map((doc) => {
              const validTime = doc.validade ? new Date(doc.validade).getTime() : NaN;
              const diffDays = Number.isFinite(validTime)
                ? Math.ceil((validTime - Date.now()) / 86400000)
                : 999;
              const isExpired = Number.isFinite(validTime) && diffDays < 0;
              const isWarning = Number.isFinite(validTime) && diffDays >= 0 && diffDays <= 15;
              const isReadingThis = readingTarget === doc.id;
              const safeUrl = isSafeDataUrl(doc.arquivoDataUrl) ? doc.arquivoDataUrl : undefined;
              const docCategory: ComplianceDocCategory = doc.categoria || "Certidões Negativas";

              return (
                <div
                  key={doc.id}
                  className="bg-white rounded-xl border border-slate-200/90 p-4 space-y-3 shadow-xs text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 block">{doc.nome}</span>
                      <span className="text-[11px] text-slate-500">
                        {docCategory} · {doc.orgaoEmissor}
                      </span>
                    </div>
                    {!doc.validade ? (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold whitespace-nowrap">
                        Permanente
                      </span>
                    ) : isExpired ? (
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold tabular-nums whitespace-nowrap">
                        Vencido ({Math.abs(diffDays)}d)
                      </span>
                    ) : isWarning ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold tabular-nums whitespace-nowrap">
                        Vence em {diffDays}d
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold tabular-nums whitespace-nowrap">
                        Válido ({diffDays}d)
                      </span>
                    )}
                  </div>

                  {onUpdateCategory && (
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
                      <span className="block text-[10px] font-bold text-slate-500">Emissão</span>
                      <span className="font-semibold text-slate-700 tabular-nums">
                        {doc.emissao || "-"}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-slate-500">Validade</span>
                      <input
                        type="date"
                        value={doc.validade}
                        onChange={(e) => onUpdateValidity(doc.id, e.target.value)}
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#0062D6] border border-blue-200 font-bold cursor-pointer">
                      {isReadingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{isReadingThis ? "Lendo..." : "Anexar & Ler"}</span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                        disabled={readingTarget !== null}
                        onChange={(e) => void handleFileChange(doc.id, e)}
                        className="hidden"
                      />
                    </label>

                    <div className="flex items-center gap-2">
                      {doc.arquivoPath && onDownloadStorageFile ? (
                        <button
                          type="button"
                          disabled={downloadingId === doc.id}
                          onClick={() => void handleStorageDownload(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer"
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          <Download className="w-3 h-3" />
                        </button>
                      ) : (
                        doc.arquivoNome &&
                        safeUrl && (
                          <a
                            href={safeUrl}
                            download={doc.arquivoNome}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold"
                          >
                            <FileCheck className="w-3.5 h-3.5" />
                            <Download className="w-3 h-3" />
                          </a>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteDoc(doc.id)}
                        className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                        title="Remover documento"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE (md+) */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[920px]">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Documento / Certidão</th>
                  <th className="p-3.5">Categoria</th>
                  <th className="p-3.5">Órgão Emissor</th>
                  <th className="p-3.5">Emissão</th>
                  <th className="p-3.5">Validade</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Anexo & Nuvem</th>
                  <th className="p-3.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDocs.map((doc) => {
                  const validTime = doc.validade ? new Date(doc.validade).getTime() : NaN;
                  const diffDays = Number.isFinite(validTime)
                    ? Math.ceil((validTime - Date.now()) / 86400000)
                    : 999;
                  const isExpired = Number.isFinite(validTime) && diffDays < 0;
                  const isWarning = Number.isFinite(validTime) && diffDays >= 0 && diffDays <= 15;
                  const isReadingThis = readingTarget === doc.id;
                  const safeUrl = isSafeDataUrl(doc.arquivoDataUrl)
                    ? doc.arquivoDataUrl
                    : undefined;
                  const docCategory: ComplianceDocCategory =
                    doc.categoria || "Certidões Negativas";

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70">
                      <td className="p-3.5">
                        <span className="font-bold text-slate-900 block">{doc.nome}</span>
                        {doc.codigoAutenticacao && (
                          <span className="text-[11px] text-slate-500 block">
                            Autenticação: {doc.codigoAutenticacao}
                          </span>
                        )}
                        {doc.observacaoLeitura && (
                          <span className="text-[11px] text-[#0062D6] block">
                            {doc.observacaoLeitura}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {onUpdateCategory ? (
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
                      <td className="p-3.5 text-slate-600">{doc.orgaoEmissor}</td>
                      <td className="p-3.5 text-slate-600 tabular-nums">{doc.emissao || "-"}</td>
                      <td className="p-3.5">
                        <input
                          type="date"
                          value={doc.validade}
                          onChange={(e) => onUpdateValidity(doc.id, e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                        />
                      </td>
                      <td className="p-3.5">
                        {!doc.validade ? (
                          <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-bold whitespace-nowrap">
                            Permanente
                          </span>
                        ) : isExpired ? (
                          <span className="px-2.5 py-1 rounded-md bg-rose-100 text-rose-800 font-bold tabular-nums whitespace-nowrap">
                            Vencido ({Math.abs(diffDays)}d)
                          </span>
                        ) : isWarning ? (
                          <span className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 font-bold tabular-nums whitespace-nowrap">
                            Vence em {diffDays} dias
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 font-bold tabular-nums whitespace-nowrap">
                            Válido ({diffDays}d)
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0062D6] font-bold cursor-pointer border border-blue-200">
                            {isReadingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>{isReadingThis ? "Lendo..." : "Anexar & Ler"}</span>
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                              disabled={readingTarget !== null}
                              onChange={(e) => void handleFileChange(doc.id, e)}
                              className="hidden"
                            />
                          </label>

                          {doc.arquivoPath && onDownloadStorageFile ? (
                            <button
                              type="button"
                              disabled={downloadingId === doc.id}
                              onClick={() => void handleStorageDownload(doc)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold hover:bg-emerald-100 cursor-pointer"
                              title={`Baixar do Supabase Storage: ${doc.arquivoNome || doc.nome}`}
                            >
                              {downloadingId === doc.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Cloud className="w-3.5 h-3.5" />
                              )}
                              <span className="max-w-[120px] truncate">
                                {doc.arquivoNome || "Arquivo Nuvem"}
                              </span>
                              <Download className="w-3 h-3" />
                            </button>
                          ) : (
                            doc.arquivoNome &&
                            safeUrl && (
                              <a
                                href={safeUrl}
                                download={doc.arquivoNome}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold hover:bg-emerald-100"
                                title={`Baixar ${doc.arquivoNome}`}
                              >
                                <FileCheck className="w-3.5 h-3.5" />
                                <span className="max-w-[120px] truncate">{doc.arquivoNome}</span>
                                <Download className="w-3 h-3" />
                              </a>
                            )
                          )}
                        </div>
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteDoc(doc.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                          title="Remover documento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
