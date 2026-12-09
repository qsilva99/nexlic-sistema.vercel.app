import { useState } from "react";
import {
  Copy,
  Download,
  FileArchive,
  FileText,
  Loader2,
  MessageSquare,
  Printer,
  Scale,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { AI_LONG_PROCESSING_HINT } from "../lib/safeApiFetch";
import { parseDateSafe, toDatetimeLocalValue } from "../lib/dates";
import { exportProposalAsDocxBlob } from "../lib/docxExport";
import { printElementById } from "../lib/printArea";
import {
  PORTAL_LINKS,
  calcularPrecificacaoItem,
  formatCurrency,
  formatDate,
  formatShortDate,
  valorPorExtenso,
} from "../data/seed";
import type {
  ActiveRole,
  CompanyProfile,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  IssuedNfe,
  PortalFeeConfig,
  RbacUser,
  Tender,
  TenderItem,
} from "../types";
import { BrandLogo } from "./BrandLogo";

export interface ManualTenderDraft {
  numeroPregao: string;
  orgao: string;
  portal: string;
  linkDisputa: string;
  dataSessao: string;
  objeto: string;
  itens: Array<{
    descricao: string;
    unidade: string;
    qtd: number;
    valorRef: number;
    custoFornecedor: number;
    frete: number;
    impostoPerc: number;
    margemPerc: number;
  }>;
}

interface NewEditalModalProps {
  open: boolean;
  isExternalMode: boolean;
  portal: string;
  editalText: string;
  analyzing: boolean;
  defaultImposto?: number;
  defaultMargem?: number;
  inventory?: InventoryItem[];
  onChangePortal: (v: string) => void;
  onChangeText: (v: string) => void;
  onSelectPdf: (base64: string, fileName: string) => void;
  pdfName: string;
  onClose: () => void;
  onSubmit: (linkDisputa?: string) => void;
  onCreateManual?: (draft: ManualTenderDraft) => void;
}

export function NewEditalModal({
  open,
  isExternalMode,
  portal,
  editalText,
  analyzing,
  defaultImposto = 6,
  defaultMargem = 18,
  inventory = [],
  onChangePortal,
  onChangeText,
  onSelectPdf,
  pdfName,
  onClose,
  onSubmit,
  onCreateManual,
}: NewEditalModalProps) {
  const [mode, setMode] = useState<"manual" | "ia">(isExternalMode ? "ia" : "manual");
  const [numeroPregao, setNumeroPregao] = useState("");
  const [orgao, setOrgao] = useState("");
  const [linkDisputa, setLinkDisputa] = useState("");
  const [dataSessao, setDataSessao] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 48 * 3600 * 1000))
  );
  const [objeto, setObjeto] = useState("");
  const [manualItems, setManualItems] = useState<ManualTenderDraft["itens"]>([
    {
      descricao: "",
      unidade: "UN",
      qtd: 1,
      valorRef: 0,
      custoFornecedor: 0,
      frete: 0,
      impostoPerc: defaultImposto,
      margemPerc: defaultMargem,
    },
  ]);

  if (!open) return null;

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onSelectPdf(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitManual = () => {
    if (!onCreateManual) return;
    const validItems = manualItems
      .map((it) => ({
        ...it,
        descricao: it.descricao.trim() || objeto.trim() || "Item do Edital",
        qtd: Math.max(1, Number(it.qtd) || 1),
        valorRef: Math.max(0, Number(it.valorRef) || 0),
        custoFornecedor: Math.max(0, Number(it.custoFornecedor) || 0),
        frete: Math.max(0, Number(it.frete) || 0),
        impostoPerc: Math.max(0, Number(it.impostoPerc) || 0),
        margemPerc: Math.max(0, Number(it.margemPerc) || 0),
      }));

    onCreateManual({
      numeroPregao: numeroPregao.trim() || `Pregão/Dispensa ${new Date().toLocaleDateString("pt-BR")}`,
      orgao: orgao.trim() || "Órgão Público Licitante",
      portal,
      linkDisputa: linkDisputa.trim(),
      dataSessao: (dataSessao ? parseDateSafe(dataSessao) : null)?.toISOString() || new Date().toISOString(),
      objeto: objeto.trim() || validItems[0]?.descricao || "Fornecimento de materiais/serviços",
      itens: validItems,
    });
    setNumeroPregao("");
    setOrgao("");
    setLinkDisputa("");
    setObjeto("");
    setManualItems([
      {
        descricao: "",
        unidade: "UN",
        qtd: 1,
        valorRef: 0,
        custoFornecedor: 0,
        frete: 0,
        impostoPerc: defaultImposto,
        margemPerc: defaultMargem,
      },
    ]);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 my-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#0077FF]" />
            {isExternalMode
              ? "Importar de Portal Externo (PDF / Texto)"
              : "1. Registro & Preparação de Licitação / Pregão"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* MODO DE REGISTRO */}
        {onCreateManual && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode("manual")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                mode === "manual"
                  ? "bg-[#041128] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Cadastro Manual (Pregão + Link da Sala + Itens)
            </button>
            <button
              type="button"
              onClick={() => setMode("ia")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                mode === "ia"
                  ? "bg-[#0077FF] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Extrair Automaticamente com IA (PDF ou Texto)
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Portal de Disputa *
            </label>
            <select
              value={portal}
              onChange={(e) => onChangePortal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              {PORTAL_LINKS.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Link Direto da Proposta / Sala de Disputa (URL)
            </label>
            <input
              type="url"
              value={linkDisputa}
              onChange={(e) => setLinkDisputa(e.target.value)}
              placeholder="https://cnetmobile.estaleiro.serpro.gov.br/..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>

        {mode === "manual" && onCreateManual ? (
          <div className="space-y-3 text-xs max-h-[60vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Nº Edital / Pregão *</label>
                <input
                  type="text"
                  value={numeroPregao}
                  onChange={(e) => setNumeroPregao(e.target.value)}
                  placeholder="Ex: Pregão Eletrônico nº 015/2026"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Órgão Licitante *</label>
                <input
                  type="text"
                  value={orgao}
                  onChange={(e) => setOrgao(e.target.value)}
                  placeholder="Ex: Prefeitura Municipal / UASG..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Data / Hora da Sessão</label>
                <input
                  type="datetime-local"
                  value={dataSessao}
                  onChange={(e) => setDataSessao(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-600 mb-1">Objeto da Licitação</label>
              <input
                type="text"
                value={objeto}
                onChange={(e) => setObjeto(e.target.value)}
                placeholder="Descrição resumida do objeto do edital..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <strong className="text-slate-800 uppercase tracking-wide text-[11px]">
                  Itens para Disputa & Precificação ({manualItems.length})
                </strong>
                <button
                  type="button"
                  onClick={() =>
                    setManualItems((prev) => [
                      ...prev,
                      {
                        descricao: "",
                        unidade: "UN",
                        qtd: 1,
                        valorRef: 0,
                        custoFornecedor: 0,
                        frete: 0,
                        impostoPerc: defaultImposto,
                        margemPerc: defaultMargem,
                      },
                    ])
                  }
                  className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#0062D6] border border-blue-200 font-bold hover:bg-blue-100 cursor-pointer"
                >
                  + Adicionar Item
                </button>
              </div>

              {manualItems.map((it, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">Item #{idx + 1}</span>
                    {inventory.length > 0 && (
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const selected = inventory.find((inv) => inv.id === e.target.value);
                          if (!selected) return;
                          setManualItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    descricao: selected.nome,
                                    unidade: selected.unidade || "UN",
                                    custoFornecedor: Number(selected.custoMedioUnitario) || 0,
                                    valorRef:
                                      row.valorRef > 0
                                        ? row.valorRef
                                        : Number(selected.precoBaseVenda) || 0,
                                  }
                                : row
                            )
                          );
                        }}
                        className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50/50 text-[11px] font-semibold text-slate-700 max-w-xs"
                      >
                        <option value="">Puxar do catálogo / estoque...</option>
                        {inventory.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.sku} — {inv.nome}
                          </option>
                        ))}
                      </select>
                    )}
                    {manualItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setManualItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-600 font-bold hover:underline cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      placeholder="Descrição do item / material *"
                      value={it.descricao}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, descricao: e.target.value } : row
                          )
                        )
                      }
                      className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Unid."
                      value={it.unidade}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, unidade: e.target.value } : row
                          )
                        )
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-bold"
                    />
                    <input
                      type="number"
                      min="1"
                      placeholder="Qtd"
                      value={it.qtd}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, qtd: Number(e.target.value) } : row
                          )
                        )
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Ref. Edital R$"
                      value={it.valorRef || ""}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, valorRef: Number(e.target.value) } : row
                          )
                        )
                      }
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">
                        Custo Unit. (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={it.custoFornecedor || ""}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, custoFornecedor: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">
                        Frete Unit. (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={it.frete || ""}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, frete: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">
                        Imposto (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={it.impostoPerc}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, impostoPerc: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-700">
                        Margem Mín. (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={it.margemPerc}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, margemPerc: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSubmitManual}
                className="px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
              >
                Salvar Licitação & Ir para Cotação / Disputa
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs">
              <span className="text-slate-600 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-slate-500" />
                {pdfName ? (
                  <strong className="text-[#0062D6]">PDF anexado: {pdfName}</strong>
                ) : (
                  "Opcional: anexe o PDF oficial do edital ou cole o texto abaixo"
                )}
              </span>
              <label className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 cursor-pointer hover:bg-slate-100">
                Selecionar PDF
                <input
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
              </label>
            </div>

            <textarea
              rows={8}
              value={editalText}
              onChange={(e) => onChangeText(e.target.value)}
              placeholder="Cole aqui o texto copiado do Compras.gov.br, Licitações-e, BLL, Portal de Compras Públicas ou Termo de Referência..."
              className="w-full p-3.5 rounded-xl border border-slate-300 text-xs leading-relaxed"
            />

            {analyzing && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-[#005FCC] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{AI_LONG_PROCESSING_HINT}</span>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => onSubmit(linkDisputa.trim())}
                disabled={analyzing}
                className="px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {analyzing ? "Processando com IA..." : "Extrair Itens & Abrir Cotação"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface AdAuditorModalProps {
  open: boolean;
  item: TenderItem | null;
  adText: string;
  loading: boolean;
  result: string | null;
  onChangeAdText: (v: string) => void;
  onRunAudit: () => void;
  onClose: () => void;
}

export function AdAuditorModal({
  open,
  item,
  adText,
  loading,
  result,
  onChangeAdText,
  onRunAudit,
  onClose,
}: AdAuditorModalProps) {
  if (!open || !item) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-base font-bold text-slate-900">
            Auditor Técnico de Anúncio (Item #{item.numero})
          </h3>
          <button type="button" onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <strong>Edital:</strong> {item.descricao}
        </div>
        <textarea
          rows={4}
          value={adText}
          onChange={(e) => onChangeAdText(e.target.value)}
          placeholder="Cole o título e descrição do anúncio do Mercado Livre ou Google Shopping..."
          className="w-full p-3 rounded-xl border border-slate-300 text-xs"
        />
        {loading && (
          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-[#005FCC] flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{AI_LONG_PROCESSING_HINT}</span>
          </div>
        )}
        {result && (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs whitespace-pre-line">
            {result}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border text-xs font-bold"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={onRunAudit}
            disabled={loading}
            className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold disabled:opacity-60"
          >
            {loading ? "Auditando..." : "Auditar Compatibilidade"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface WhatsappApprovalModalProps {
  open: boolean;
  tender: Tender | null;
  users: RbacUser[];
  company: CompanyProfile;
  onClose: () => void;
}

export function WhatsappApprovalModal({
  open,
  tender,
  users,
  company,
  onClose,
}: WhatsappApprovalModalProps) {
  if (!open || !tender) return null;

  const phone = (
    users.find((u) => u.isDefaultApprover || u.role === "admin")?.whatsapp || company.whatsapp
  ).replace(/\D/g, "");
  const message = encodeURIComponent(
    `Olá! Solicito aprovação de preço no *NEXLIC*:\n• Licitação: ${tender.numeroPregao} - ${tender.orgao}\n• Portal: ${tender.portal}\nAcesse o Painel Financeiro para revisar e liberar.`
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <Send className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">Solicitação Enviada para Aprovação!</h3>
        <p className="text-xs text-slate-600">
          Clique abaixo para enviar o resumo do processo no WhatsApp:
        </p>
        <a
          href={`https://wa.me/${phone}?text=${message}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
        >
          <MessageSquare className="w-4 h-4" /> Enviar Resumo no WhatsApp
        </a>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-semibold text-slate-500"
        >
          Fechar
        </button>
      </div>
    </div>
  );
}

interface RejectApprovalModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export function RejectApprovalModal({ open, onClose, onConfirm }: RejectApprovalModalProps) {
  const [reason, setReason] = useState("");
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
        <h3 className="text-base font-bold text-slate-900">Solicitar Ajuste na Cotação</h3>
        <textarea
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Informe o motivo do ajuste..."
          className="w-full p-3 rounded-xl border border-slate-300 text-xs"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setReason("");
              onClose();
            }}
            className="px-4 py-2 rounded-xl border text-xs font-bold"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              if (!reason.trim()) return;
              onConfirm(reason.trim());
              setReason("");
            }}
            className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
          >
            Devolver para Ajuste
          </button>
        </div>
      </div>
    </div>
  );
}

export type LegalDocType =
  | "esclarecimento"
  | "impugnacao"
  | "recurso"
  | "contrarrazoes"
  | "declaracoes";

interface LegalDocModalProps {
  open: boolean;
  tender: Tender | null;
  company: CompanyProfile;
  docType: LegalDocType;
  motivo: string;
  generatedText: string;
  onSelectDocType: (type: LegalDocType) => void;
  onChangeMotivo: (motivo: string) => void;
  onChangeText: (text: string) => void;
  onCopy: (text: string) => void;
  onClose: () => void;
}

export function LegalDocModal({
  open,
  tender,
  company,
  docType,
  motivo,
  generatedText,
  onSelectDocType,
  onChangeMotivo,
  onChangeText,
  onCopy,
  onClose,
}: LegalDocModalProps) {
  if (!open || !tender) return null;

  const docTypes: Array<{ id: LegalDocType; label: string }> = [
    { id: "esclarecimento", label: "Pedido de Esclarecimento" },
    { id: "impugnacao", label: "Impugnação ao Edital" },
    { id: "recurso", label: "Recurso Administrativo" },
    { id: "contrarrazoes", label: "Contrarrazões de Recurso" },
    { id: "declaracoes", label: "Declarações Unificadas & ME/EPP" },
  ];

  const activeDocTitle = docTypes.find((d) => d.id === docType)?.label || "Documento Legal";

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:inset-auto print:block print:overflow-visible print:p-0 print:bg-transparent">
      <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 my-6 print:overflow-visible print:shadow-none print:my-0 print:max-w-none print:p-0">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 no-print">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#0077FF]" /> Gerador de Peças Jurídicas & Declarações
            (Lei 14.133/2021)
          </h3>
          <button type="button" onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 no-print">
          {docTypes.map((dt) => (
            <button
              key={dt.id}
              type="button"
              onClick={() => onSelectDocType(dt.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                docType === dt.id
                  ? "bg-[#041128] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {dt.label}
            </button>
          ))}
        </div>

        {docType !== "declaracoes" && (
          <input
            type="text"
            value={motivo}
            onChange={(e) => onChangeMotivo(e.target.value)}
            placeholder="Descreva o ponto questionado, argumento ou motivo do recurso/contrarrazões..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs no-print"
          />
        )}

        <div id="printable-area" className="border border-slate-200 rounded-xl bg-white overflow-hidden print:overflow-visible print:border-none print:rounded-none">
          <div className="p-4 sm:p-5 border-b-2 border-[#041128] bg-slate-50/70 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <BrandLogo
                logoUrl={company.logoUrl}
                companyName={company.nomeFantasia || company.razaoSocial}
                surface="light"
              />
              <div className="text-[11px] leading-snug text-slate-700">
                <p className="font-extrabold text-slate-900 uppercase">{company.razaoSocial}</p>
                <p>CNPJ: {company.cnpj} • IE: {company.ie}</p>
                <p className="text-slate-500">{company.endereco}</p>
              </div>
            </div>
            <div className="text-right text-[11px] shrink-0">
              <span className="inline-block px-2.5 py-1 rounded bg-[#041128] text-white font-bold uppercase">
                {activeDocTitle}
              </span>
              <p className="font-bold text-slate-800 mt-1">{tender.numeroPregao}</p>
            </div>
          </div>

          <textarea
            rows={11}
            value={generatedText}
            onChange={(e) => onChangeText(e.target.value)}
            className="w-full p-4 sm:p-5 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none print:hidden"
          />
          <pre className="hidden print:block p-6 font-serif text-xs leading-relaxed text-slate-900 whitespace-pre-wrap">
            {generatedText}
          </pre>
        </div>

        <div className="flex justify-end gap-2 no-print">
          <button
            type="button"
            onClick={() => onCopy(generatedText)}
            className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
          >
            <Copy className="w-4 h-4" /> Copiar Texto
          </button>
          <button
            type="button"
            onClick={() => printElementById("printable-area", `${activeDocTitle} — ${tender.numeroPregao}`)}
            className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" /> Imprimir / Salvar PDF
          </button>
        </div>
      </div>
    </div>
  );
}

interface ProposalPdfModalProps {
  open: boolean;
  tender: Tender | null;
  company: CompanyProfile;
  globalParams: GlobalParams;
  activePortalFee: PortalFeeConfig;
  validadeDias: number;
  onChangeValidade: (days: number) => void;
  onUpdateMarcaModelo: (tenderId: string, itemId: string, marcaModelo: string) => void;
  onClose: () => void;
}

export function ProposalPdfModal({
  open,
  tender,
  company,
  globalParams,
  activePortalFee,
  validadeDias,
  onChangeValidade,
  onUpdateMarcaModelo,
  onClose,
}: ProposalPdfModalProps) {
  if (!open || !tender) return null;

  const principalRep =
    company.sociosRepresentantes?.find((r) => r.principal) ||
    company.sociosRepresentantes?.[0];
  const repName = principalRep?.nome || company.representante || "Representante Legal";
  const repCpf = principalRep?.cpf || company.cpfRepresentante || "Não informado";
  const repCargo = principalRep?.cargo || company.cargoRepresentante || "Sócio-Administrador";
  const repSignature = principalRep?.assinaturaDataUrl;

  const totalGlobal = tender.itens.reduce((acc, it) => {
    const c = calcularPrecificacaoItem(
      it,
      globalParams.defaultImposto,
      globalParams.defaultMargem,
      "financeiro",
      activePortalFee,
      tender.itens.length
    );
    return acc + c.precoMinimoTotal;
  }, 0);

  const formattedTodayLong = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:inset-auto print:block print:overflow-visible print:p-0 print:bg-transparent">
      <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-8 print:overflow-visible print:shadow-none print:my-0 print:max-w-none print:rounded-none">
        <div className="p-4 bg-[#041128] text-white flex flex-wrap items-center justify-between gap-3 no-print border-b border-[#122B59]">
          <span className="font-bold text-sm flex items-center gap-2">
            <Printer className="w-4 h-4 text-[#00D4AA]" /> Proposta Comercial & Declarações
            Unificadas (Lei 14.133/2021)
          </span>
          <div className="flex items-center gap-3">
            <span className="text-xs">Validade (dias):</span>
            <input
              type="number"
              value={validadeDias}
              onChange={(e) => onChangeValidade(Number(e.target.value))}
              className="w-16 px-2 py-1 rounded bg-[#0A2048] border border-[#17366E] text-white text-xs font-bold tabular-nums"
            />
            <button
              type="button"
              onClick={async () => {
                const blob = await exportProposalAsDocxBlob({
                  tender,
                  company,
                  globalParams,
                  activePortalFee,
                  validadeDias,
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `proposta-${(tender.numeroPregao || tender.id).replace(/[^a-zA-Z0-9-_]/g, "_")}.docx`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
              className="px-4 py-2 rounded-xl bg-[#00D4AA] hover:bg-[#00B894] text-[#041128] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4" /> Baixar .DOCX Oficial
            </button>
            <button
              type="button"
              onClick={() =>
                printElementById(
                  "printable-area",
                  `Proposta Comercial — ${tender.numeroPregao}`
                )
              }
              className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" /> Imprimir / Salvar PDF
            </button>
            <button type="button" onClick={onClose}>
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div
          id="printable-area"
          className="p-8 sm:p-10 text-slate-900 space-y-6 text-xs leading-relaxed max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible print:p-0"
        >
          {/* BLOCO A: PROPOSTA COMERCIAL OFICIAL */}
          <div className="space-y-5">
            <div className="border-b-2 border-[#041128] pb-4 flex flex-wrap sm:flex-nowrap items-start justify-between gap-4">
              <div className="flex flex-col sm:flex-row items-start gap-4">
                <BrandLogo
                  logoUrl={company.logoUrl}
                  companyName={company.nomeFantasia || company.razaoSocial}
                  surface="light"
                  className="shrink-0"
                />
                <div>
                  <h1 className="text-base sm:text-lg font-extrabold uppercase text-[#041128]">
                    {company.razaoSocial}
                  </h1>
                  <p className="font-semibold">
                    CNPJ: {company.cnpj || "Não informado"} • IE: {company.ie || "Isento"}
                  </p>
                  <p>{company.endereco || "Endereço da sede"}</p>
                  <p>
                    Tel/WhatsApp: {company.telefone || company.whatsapp || "-"} • E-mail:{" "}
                    {company.email}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="inline-block px-3 py-1 bg-[#041128] text-white font-bold uppercase rounded">
                  Proposta Comercial Oficial
                </span>
                <p className="font-bold mt-2">{tender.numeroPregao}</p>
                <p>Portal: {tender.portal}</p>
              </div>
            </div>

            <div className="space-y-1">
              <p>
                <strong>À(O):</strong> {tender.orgao}
              </p>
              <p>
                <strong>OBJETO:</strong> {tender.objeto}
              </p>
            </div>

            <table className="w-full border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 p-2 text-center">Item</th>
                  <th className="border border-slate-400 p-2 text-left">Descrição</th>
                  <th className="border border-slate-400 p-2 text-left w-36">Marca / Modelo</th>
                  <th className="border border-slate-400 p-2 text-center">Unid.</th>
                  <th className="border border-slate-400 p-2 text-center">Qtd</th>
                  <th className="border border-slate-400 p-2 text-right">V. Unitário</th>
                  <th className="border border-slate-400 p-2 text-right">V. Total</th>
                </tr>
              </thead>
              <tbody>
                {tender.itens.map((item) => {
                  const calc = calcularPrecificacaoItem(
                    item,
                    globalParams.defaultImposto,
                    globalParams.defaultMargem,
                    "financeiro",
                    activePortalFee,
                    tender.itens.length
                  );
                  return (
                    <tr key={item.id}>
                      <td className="border border-slate-400 p-2 text-center font-bold">
                        {item.numero}
                      </td>
                      <td className="border border-slate-400 p-2">{item.descricao}</td>
                      <td className="border border-slate-400 p-1.5">
                        <input
                          type="text"
                          value={item.marcaModelo || ""}
                          placeholder="Marca/Modelo"
                          onChange={(e) =>
                            onUpdateMarcaModelo(tender.id, item.id, e.target.value)
                          }
                          className="w-full px-1.5 py-1 border border-slate-300 rounded text-[11px] font-bold print:hidden"
                        />
                        <span className="hidden print:inline font-bold">
                          {item.marcaModelo?.trim() || "Conforme edital"}
                        </span>
                      </td>
                      <td className="border border-slate-400 p-2 text-center">{item.unidade}</td>
                      <td className="border border-slate-400 p-2 text-center tabular-nums">
                        {item.qtd}
                      </td>
                      <td className="border border-slate-400 p-2 text-right font-semibold tabular-nums">
                        {formatCurrency(calc.precoMinimoUnitario)}
                      </td>
                      <td className="border border-slate-400 p-2 text-right font-bold tabular-nums">
                        {formatCurrency(calc.precoMinimoTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="p-3.5 bg-slate-100 border border-slate-400 font-bold tabular-nums">
              VALOR GLOBAL DA PROPOSTA: {formatCurrency(totalGlobal)} ({valorPorExtenso(totalGlobal)}).
            </div>

            <div className="space-y-1 text-[11px]">
              <p>
                <strong>1. Validade da Proposta:</strong> {validadeDias} dias corridos contados da
                data da sessão pública.
              </p>
              <p>
                <strong>2. Prazo de Entrega e Garantia:</strong>{" "}
                {tender.riscos?.entregaGarantia || "Conforme especificações do Termo de Referência e Edital."}
              </p>
              <p>
                <strong>3. Declaração de Preços:</strong> Nos preços propostos estão inclusos todos os
                custos diretos e indiretos, materiais, mão de obra, tributos, frete CIF e encargos nos
                termos da Lei nº 14.133/2021.
              </p>
            </div>

            <div className="p-3 border border-slate-300 rounded text-[11px]">
              <strong>DADOS BANCÁRIOS PARA PAGAMENTO:</strong> Banco: {company.banco || "-"} | Ag:{" "}
              {company.agencia || "-"} | CC: {company.conta || "-"} | Chave PIX: {company.pix || "-"}
            </div>

            <div className="pt-6 text-center print-avoid-break">
              <p className="mb-4">{formattedTodayLong}</p>
              {repSignature && (
                <img
                  src={repSignature}
                  alt="Assinatura digital do representante"
                  className="h-14 mx-auto mb-1 object-contain"
                />
              )}
              <div className={`w-72 border-t border-slate-800 mx-auto pt-1.5 ${repSignature ? "" : "mt-8"}`}>
                <p className="font-bold uppercase">{repName}</p>
                <p className="text-[11px]">
                  {repCargo} • CPF: {repCpf}
                </p>
              </div>
            </div>
          </div>

          {/* BLOCO B: DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021) */}
          <div className="pt-8 mt-8 border-t-2 border-dashed border-slate-300 print-break-before print:break-before-page print:border-none print:pt-0 print:mt-0 space-y-5">
            <div className="border-b-2 border-[#041128] pb-3 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold uppercase text-[#041128]">
                  Declarações Unificadas de Habilitação (Lei nº 14.133/2021)
                </h2>
                <p className="text-[11px] text-slate-600">
                  Processo: <strong>{tender.numeroPregao}</strong> · Órgão: <strong>{tender.orgao}</strong>
                </p>
              </div>
              <span className="px-2.5 py-1 bg-slate-100 border border-slate-300 rounded text-[10px] font-bold uppercase text-slate-700">
                Anexo Unificado
              </span>
            </div>

            <p className="text-xs leading-relaxed text-justify">
              A empresa <strong>{company.razaoSocial}</strong>, inscrita no CNPJ sob o nº{" "}
              <strong>{company.cnpj || "______________"}</strong>, sediada em{" "}
              {company.endereco || "endereço registrado no cadastro"}, por intermédio de seu
              representante legal infra-assinado, Sr.(a) <strong>{repName}</strong>,{" "}
              {repCargo}, inscrito(a) no CPF sob o nº <strong>{repCpf}</strong>, para fins de
              participação no certame <strong>{tender.numeroPregao}</strong> promovido pelo(a){" "}
              <strong>{tender.orgao}</strong>, <strong>DECLARA</strong>, sob as penas da Lei:
            </p>

            <ol className="list-decimal pl-5 space-y-2.5 text-[11px] leading-relaxed text-justify text-slate-800">
              <li className="print-avoid-break">
                <strong>Declaração de Habilitação (Art. 63, inciso I, da Lei nº 14.133/2021):</strong>{" "}
                que atende plenamente aos requisitos de habilitação jurídica, fiscal, social,
                trabalhista e econômico-financeira exigidos no Edital e seus anexos, respondendo pela
                veracidade das informações prestadas.
              </li>
              <li className="print-avoid-break">
                <strong>Declaração de Menor (Art. 7º, inciso XXXIII, da CF/88 e Art. 68, VI, da Lei nº 14.133/2021):</strong>{" "}
                que não emprega menor de dezoito anos em trabalho noturno, perigoso ou insalubre e não
                emprega menor de dezesseis anos, salvo na condição de aprendiz, a partir de quatorze anos.
              </li>
              <li className="print-avoid-break">
                <strong>Declaração de Inexistência de Fatos Impeditivos:</strong> que até a presente
                data inexistem fatos supervenientes impeditivos para sua habilitação no presente
                processo licitatório, não estando declarada inidônea ou suspensa de contratar com a
                Administração Pública (art. 14 e art. 156 da Lei nº 14.133/2021).
              </li>
              <li className="print-avoid-break">
                <strong>Reserva de Cargos e Integralidade de Custos (Art. 63, IV e § 1º):</strong>{" "}
                que cumpre as exigências de reserva de cargos para pessoa com deficiência e reabilitado
                da Previdência Social, bem como que a proposta apresentada compreende a integralidade dos
                custos para atendimento dos direitos trabalhistas vigentes.
              </li>
              <li className="print-avoid-break">
                <strong>Declaração de Porte ME/EPP (LC nº 123/2006 e Art. 4º da Lei nº 14.133/2021):</strong>{" "}
                que se enquadra como <strong>{company.enquadramento}</strong>, fazendo jus ao tratamento
                diferenciado e favorecido previsto na Lei Complementar nº 123/2006, sem extrapolação dos
                limites de receita bruta ou contratos públicos no ano-calendário.
              </li>
            </ol>

            <div className="pt-6 text-center print-avoid-break">
              <p className="mb-4">{formattedTodayLong}</p>
              {repSignature && (
                <img
                  src={repSignature}
                  alt="Assinatura digital do representante"
                  className="h-14 mx-auto mb-1 object-contain"
                />
              )}
              <div className={`w-72 border-t border-slate-800 mx-auto pt-1.5 ${repSignature ? "" : "mt-8"}`}>
                <p className="font-bold uppercase">{repName}</p>
                <p className="text-[11px]">
                  {company.razaoSocial} · CNPJ: {company.cnpj || "-"}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FullDossierModalProps {
  open: boolean;
  tender: Tender | null;
  company: CompanyProfile;
  activeRole: ActiveRole;
  globalParams: GlobalParams;
  activePortalFee: PortalFeeConfig;
  financialRecords: FinancialRecord[];
  issuedNfes: IssuedNfe[];
  onCopy: (text: string) => void;
  onClose: () => void;
}

export function FullDossierModal({
  open,
  tender,
  company,
  activeRole,
  globalParams,
  activePortalFee,
  financialRecords,
  issuedNfes,
  onCopy,
  onClose,
}: FullDossierModalProps) {
  if (!open || !tender) return null;

  const hideSensitiveMargin = activeRole === "tecnico";

  const linkedFinRecords = financialRecords.filter(
    (r) =>
      r.licitacaoId === tender.id ||
      (r.numeroPregao &&
        tender.numeroPregao &&
        r.numeroPregao.toLowerCase() === tender.numeroPregao.toLowerCase())
  );
  const linkedNfes = issuedNfes.filter(
    (n) =>
      n.licitacaoId === tender.id ||
      (n.numeroPregao &&
        tender.numeroPregao &&
        n.numeroPregao.toLowerCase() === tender.numeroPregao.toLowerCase())
  );

  const pricingSummary = tender.itens.reduce(
    (acc, it) => {
      const calc = calcularPrecificacaoItem(
        it,
        globalParams.defaultImposto,
        globalParams.defaultMargem,
        activeRole,
        activePortalFee,
        tender.itens.length
      );
      acc.totalProposta += calc.precoMinimoTotal;
      acc.totalLucro += calc.lucroTotal;
      return acc;
    },
    { totalProposta: 0, totalLucro: 0 }
  );

  const buildPlainDossierText = () => {
    const lines: string[] = [
      `DOSSIÊ COMPLETO DO PROCESSO — ${company.razaoSocial} (CNPJ: ${company.cnpj})`,
      `========================================================================`,
      `1. RESUMO DA LICITAÇÃO`,
      `• Processo: ${tender.numeroPregao} | Portal: ${tender.portal}`,
      `• Órgão: ${tender.orgao}`,
      `• Objeto: ${tender.objeto}`,
      `• Sessão: ${formatDate(tender.dataSessao)} | Valor Estimado: ${formatCurrency(tender.valorEstimado)}`,
      `• Status: ${tender.status} | Resultado: ${tender.resultado || "Em Andamento"}`,
      ``,
      `2. PLANILHA DE COTAÇÃO ${hideSensitiveMargin ? "(VISÃO TÉCNICA — SEM MARGEM/CUSTO)" : "& CUSTOS"}`,
      ...tender.itens.map((it) => {
        const calc = calcularPrecificacaoItem(
          it,
          globalParams.defaultImposto,
          globalParams.defaultMargem,
          activeRole,
          activePortalFee,
          tender.itens.length
        );
        if (hideSensitiveMargin) {
          return `• Item #${it.numero}: ${it.qtd} ${it.unidade} - ${it.descricao} | Marca: ${it.marcaModelo || "A definir"} | Ref: ${formatCurrency(it.valorRef)} | Proposto: ${formatCurrency(calc.precoMinimoUnitario)}`;
        }
        return `• Item #${it.numero}: ${it.qtd} ${it.unidade} - ${it.descricao} | Custo: ${formatCurrency(it.custoFornecedor)} | Frete: ${formatCurrency(it.frete)} | Margem: ${calc.margemPerc}% | Lance Mín: ${formatCurrency(calc.precoMinimoUnitario)} | Lucro: ${formatCurrency(calc.lucroTotal)}`;
      }),
      ``,
      `3. PROPOSTA COMERCIAL CONSOLIDADA`,
      `• Valor Global Proposto: ${formatCurrency(pricingSummary.totalProposta)} (${valorPorExtenso(pricingSummary.totalProposta)})`,
      ``,
      `4. DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021 & LC Nº 123/2006)`,
      `• Habilitação plena (art. 63, I), inexistência de impedimentos, cumprimento art. 7º XXXIII CF/88, reserva de cargos (art. 63, IV), integralidade de custos (art. 63, § 1º) e enquadramento ${company.enquadramento}.`,
      ``,
      `5. HISTÓRICO DE LANCES (${tender.historicoLances.length} registro(s))`,
      ...(tender.historicoLances.length > 0
        ? tender.historicoLances.map(
            (l) => `• ${l.horario} — Item #${l.itemNumero}: ${formatCurrency(l.valor)} (${l.status})`
          )
        : [`• Nenhum lance registrado na sala até o momento.`]),
      ``,
      `6. NOTA DE EMPENHO & EXECUÇÃO`,
      `• NE nº: ${tender.empenho?.numero || "Aguardando"} | Data: ${formatShortDate(tender.empenho?.dataRecebimento)} | Status: ${tender.empenho?.statusExecucao || "-"}`,
      ``,
      `7. PEDIDO AO FORNECEDOR`,
      ...tender.itens.map(
        (it) => `• ${it.qtd} ${it.unidade} — ${it.descricao} (Marca: ${it.marcaModelo || "Conforme cotado"})`
      ),
      ``,
      `8. NOTAS FISCAIS VINCULADAS`,
      ...(linkedFinRecords.length > 0 || linkedNfes.length > 0
        ? [
            ...linkedFinRecords.map(
              (f) =>
                `• Registro Fiscal: NF Venda #${f.numeroNfVenda || "-"} (${formatCurrency(f.valorVenda)}) | Status: ${f.statusRecebimento}${hideSensitiveMargin ? "" : ` | NF Compra #${f.numeroNfCompra} (${formatCurrency(f.valorCompra)})`}`
            ),
            ...linkedNfes.map(
              (n) =>
                `• NF-e Emitida #${n.numero} (Série ${n.serie}) — Chave: ${n.chaveAcesso} — Total: ${formatCurrency(n.valorTotal)}`
            ),
          ]
        : [`• Nenhuma Nota Fiscal vinculada ainda a este processo.`]),
    ];
    return lines.join("\n");
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:inset-auto print:block print:overflow-visible print:p-0 print:bg-transparent">
      <div className="bg-white rounded-2xl max-w-5xl w-full shadow-2xl overflow-hidden my-6 print:overflow-visible print:shadow-none print:my-0 print:max-w-none print:rounded-none">
        <div className="p-4 bg-[#041128] text-white flex flex-wrap items-center justify-between gap-3 no-print border-b border-[#122B59]">
          <div className="flex items-center gap-2">
            <FileArchive className="w-4 h-4 text-[#00D4AA]" />
            <span className="font-bold text-sm">
              Dossiê Completo do Processo ({tender.numeroPregao})
            </span>
            {hideSensitiveMargin && (
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[11px] font-bold">
                Perfil Técnico: Custos e Margem ocultados
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onCopy(buildPlainDossierText())}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Copiar Texto
            </button>
            <button
              type="button"
              onClick={() =>
                printElementById("printable-area", `Dossiê Completo — ${tender.numeroPregao}`)
              }
              className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Imprimir / Exportar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div
          id="printable-area"
          className="p-6 sm:p-10 text-slate-900 space-y-6 text-xs leading-relaxed max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible print:p-0"
        >
          {/* CABEÇALHO OFICIAL */}
          <div className="border-b-2 border-[#041128] pb-4 flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <BrandLogo
                logoUrl={company.logoUrl}
                companyName={company.nomeFantasia || company.razaoSocial}
                surface="light"
                className="shrink-0"
              />
              <div>
                <h1 className="text-base sm:text-lg font-extrabold uppercase text-[#041128]">
                  {company.razaoSocial}
                </h1>
                <p className="font-semibold">
                  CNPJ: {company.cnpj} • IE: {company.ie}
                </p>
                <p className="text-slate-600">{company.endereco}</p>
                <p className="text-slate-600">
                  Tel: {company.telefone} • E-mail: {company.email}
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="inline-block px-3 py-1 bg-[#041128] text-white font-bold uppercase rounded">
                Dossiê Consolidado
              </span>
              <p className="font-bold mt-2">{tender.numeroPregao}</p>
              <p className="text-slate-600">Gerado em {new Date().toLocaleDateString("pt-BR")}</p>
            </div>
          </div>

          {/* 1. RESUMO DA LICITAÇÃO */}
          <section className="space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128] border-b border-slate-200 pb-1">
              1. Resumo da Licitação & Cronologia
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 tabular-nums">
              <div>
                <span className="text-slate-500 block">Órgão Licitante</span>
                <strong>{tender.orgao}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Portal / Critério</span>
                <strong>
                  {tender.portal} · {tender.criterioJulgamento}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Data da Sessão</span>
                <strong>{formatDate(tender.dataSessao)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Valor Estimado</span>
                <strong>{formatCurrency(tender.valorEstimado)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Status / Resultado</span>
                <strong>
                  {tender.status} · {tender.resultado || "Em Andamento"}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Aprovação Financeira</span>
                <strong>
                  {tender.aprovadoPor ? `${tender.aprovadoPor} (${formatShortDate(tender.dataAprovacao)})` : "Pendente"}
                </strong>
              </div>
            </div>
            <p className="text-slate-700">
              <strong>Objeto:</strong> {tender.objeto}
            </p>
          </section>

          {/* 2. ANÁLISE DE RISCOS & HABILITAÇÃO */}
          <section className="space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128] border-b border-slate-200 pb-1">
              2. Análise de Riscos & Checklist de Habilitação
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
              <div className="p-2.5 rounded-lg border border-slate-200">
                <strong>Qualificação Técnica:</strong> {tender.riscos?.qualificacaoTecnica}
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200">
                <strong>Entrega & Garantia:</strong> {tender.riscos?.entregaGarantia}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {tender.dossieDisputa.map((d) => (
                <span
                  key={d.id}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold"
                >
                  {d.nome}: <strong>{d.status}</strong>
                </span>
              ))}
            </div>
          </section>

          {/* 3. PLANILHA DE COTAÇÃO / CUSTOS */}
          <section className="space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128] border-b border-slate-200 pb-1">
              3. Planilha de Cotação {hideSensitiveMargin ? "(Visão Técnica)" : "& Composição de Custos"}
            </h2>
            <table className="w-full border-collapse border border-slate-300 text-[11px] tabular-nums">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 p-2 text-center">Item</th>
                  <th className="border border-slate-300 p-2 text-left">Descrição / Marca</th>
                  <th className="border border-slate-300 p-2 text-center">Qtd</th>
                  <th className="border border-slate-300 p-2 text-right">Ref. Edital</th>
                  {!hideSensitiveMargin && (
                    <>
                      <th className="border border-slate-300 p-2 text-right">Custo Forn.</th>
                      <th className="border border-slate-300 p-2 text-right">Frete</th>
                      <th className="border border-slate-300 p-2 text-right">Margem %</th>
                    </>
                  )}
                  <th className="border border-slate-300 p-2 text-right">Preço Proposto</th>
                  {!hideSensitiveMargin && (
                    <th className="border border-slate-300 p-2 text-right">Lucro Est.</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {tender.itens.map((it) => {
                  const calc = calcularPrecificacaoItem(
                    it,
                    globalParams.defaultImposto,
                    globalParams.defaultMargem,
                    activeRole,
                    activePortalFee,
                    tender.itens.length
                  );
                  return (
                    <tr key={it.id}>
                      <td className="border border-slate-300 p-2 text-center font-bold">
                        {it.numero}
                      </td>
                      <td className="border border-slate-300 p-2">
                        {it.descricao}
                        {it.marcaModelo && (
                          <span className="block text-slate-500">Marca: {it.marcaModelo}</span>
                        )}
                      </td>
                      <td className="border border-slate-300 p-2 text-center">
                        {it.qtd} {it.unidade}
                      </td>
                      <td className="border border-slate-300 p-2 text-right">
                        {formatCurrency(it.valorRef)}
                      </td>
                      {!hideSensitiveMargin && (
                        <>
                          <td className="border border-slate-300 p-2 text-right">
                            {formatCurrency(it.custoFornecedor)}
                          </td>
                          <td className="border border-slate-300 p-2 text-right">
                            {formatCurrency(it.frete)}
                          </td>
                          <td className="border border-slate-300 p-2 text-right">
                            {calc.margemPerc}%
                          </td>
                        </>
                      )}
                      <td className="border border-slate-300 p-2 text-right font-bold">
                        {formatCurrency(calc.precoMinimoUnitario)}
                        <span className="block text-[10px] text-slate-500 font-normal">
                          Total: {formatCurrency(calc.precoMinimoTotal)}
                        </span>
                      </td>
                      {!hideSensitiveMargin && (
                        <td className="border border-slate-300 p-2 text-right font-bold text-emerald-700">
                          {formatCurrency(calc.lucroTotal)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* 4. PROPOSTA COMERCIAL & DECLARAÇÕES */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl border border-slate-300 space-y-1.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128]">
                4. Proposta Comercial Consolidada
              </h2>
              <p className="font-bold tabular-nums">
                Valor Global: {formatCurrency(pricingSummary.totalProposta)} (
                {valorPorExtenso(pricingSummary.totalProposta)}).
              </p>
              <p className="text-[11px] text-slate-600">
                Dados Bancários: {company.banco} | Ag: {company.agencia} | CC: {company.conta} |
                PIX: {company.pix}
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-300 space-y-1.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128]">
                5. Declarações da Lei nº 14.133/2021
              </h2>
              <p className="text-[11px] text-slate-700">
                Declarações unificadas de pleno atendimento aos requisitos de habilitação (art. 63,
                I), cumprimento ao art. 7º XXXIII da CF/88, reserva de cargos (art. 63, IV),
                integralidade dos custos (art. 63, § 1º) e enquadramento{" "}
                <strong>{company.enquadramento}</strong>.
              </p>
            </div>
          </section>

          {/* 6. HISTÓRICO DE LANCES & EMPENHO */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128]">
                6. Histórico de Lances ({tender.historicoLances.length})
              </h2>
              {tender.historicoLances.length === 0 ? (
                <p className="text-[11px] text-slate-500">Nenhum lance registrado na sessão.</p>
              ) : (
                <ul className="space-y-1 text-[11px] tabular-nums">
                  {tender.historicoLances.map((hl) => (
                    <li key={hl.id}>
                      <strong>{hl.horario}</strong> — Item #{hl.itemNumero}:{" "}
                      <strong>{formatCurrency(hl.valor)}</strong> ({hl.status})
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128]">
                7. Nota de Empenho & Pedido ao Fornecedor
              </h2>
              <p className="text-[11px]">
                <strong>NE:</strong> {tender.empenho?.numero || "Aguardando"} ·{" "}
                <strong>Recebimento:</strong> {formatShortDate(tender.empenho?.dataRecebimento)} ·{" "}
                <strong>Status:</strong> {tender.empenho?.statusExecucao || "-"}
              </p>
              <div className="text-[11px] text-slate-700 pt-1">
                <strong>Pedido ao Fornecedor:</strong>{" "}
                {tender.itens
                  .map((i) => `${i.qtd} ${i.unidade} ${i.marcaModelo || i.descricao.slice(0, 28)}`)
                  .join(" | ")}
              </div>
            </div>
          </section>

          {/* 8. NOTAS FISCAIS VINCULADAS */}
          <section className="space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#041128] border-b border-slate-200 pb-1">
              8. Notas Fiscais Vinculadas
            </h2>
            {linkedFinRecords.length === 0 && linkedNfes.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Nenhuma Nota Fiscal vinculada a este processo até o momento.
              </p>
            ) : (
              <div className="space-y-1.5 text-[11px] tabular-nums">
                {linkedFinRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <strong>NF Venda #{rec.numeroNfVenda || "-"}</strong> ({rec.nfVendaNome}) ·
                      Status: <strong>{rec.statusRecebimento}</strong>
                      {!hideSensitiveMargin && (
                        <>
                          {" "}
                          · NF Compra #{rec.numeroNfCompra || "-"} (
                          {formatCurrency(rec.valorCompra)})
                        </>
                      )}
                    </span>
                    <strong className="text-[#041128]">
                      Venda: {formatCurrency(rec.valorVenda)}
                    </strong>
                  </div>
                ))}
                {linkedNfes.map((nfe) => (
                  <div
                    key={nfe.id}
                    className="p-2.5 rounded-lg bg-blue-50/60 border border-blue-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <strong>
                        NF-e {nfe.modelo} #{nfe.numero}
                      </strong>{" "}
                      (Série {nfe.serie}) · Chave: {nfe.chaveAcesso} · {nfe.status}
                    </span>
                    <strong className="text-[#0062D6]">{formatCurrency(nfe.valorTotal)}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
