import { useState } from "react";
import {
  Copy,
  Download,
  FileText,
  MessageSquare,
  Printer,
  Scale,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  PORTAL_LINKS,
  SAMPLE_EDITAL_TEXT,
  calcularPrecificacaoItem,
  formatCurrency,
  valorPorExtenso,
} from "../data/seed";
import type {
  CompanyProfile,
  GlobalParams,
  PortalFeeConfig,
  RbacUser,
  Tender,
  TenderItem,
} from "../types";

interface NewEditalModalProps {
  open: boolean;
  isExternalMode: boolean;
  portal: string;
  editalText: string;
  analyzing: boolean;
  onChangePortal: (v: string) => void;
  onChangeText: (v: string) => void;
  onSelectPdf: (base64: string, fileName: string) => void;
  pdfName: string;
  onClose: () => void;
  onSubmit: () => void;
}

export function NewEditalModal({
  open,
  isExternalMode,
  portal,
  editalText,
  analyzing,
  onChangePortal,
  onChangeText,
  onSelectPdf,
  pdfName,
  onClose,
  onSubmit,
}: NewEditalModalProps) {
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-600" />
            {isExternalMode
              ? "Importar de Portal Externo (ComprasNet BA / PDF)"
              : "Analisar Novo Edital com IA"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Portal de Origem da Disputa
            </label>
            <select
              value={portal}
              onChange={(e) => onChangePortal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
            >
              {PORTAL_LINKS.filter((p) => p.name !== "PNCP").map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end justify-between gap-2 pb-1">
            <button
              type="button"
              onClick={() => onChangeText(SAMPLE_EDITAL_TEXT)}
              className="text-xs font-bold text-indigo-600 hover:underline"
            >
              Carregar Edital de Exemplo (UEFS - Limpeza)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs">
          <span className="text-slate-600 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-slate-500" />
            {pdfName ? (
              <strong className="text-indigo-700">PDF anexado: {pdfName}</strong>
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
          placeholder="Cole aqui o texto copiado do ComprasNet BA, BLL, Compras.gov ou do Termo de Referência..."
          className="w-full p-3.5 rounded-xl border border-slate-300 text-xs leading-relaxed"
        />

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={analyzing}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            {analyzing ? "Processando com IA..." : "Extrair Itens & Abrir Cotação"}
          </button>
        </div>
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
            className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-60"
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

  const phone = (users.find((u) => u.role === "financeiro")?.whatsapp || company.whatsapp).replace(
    /\D/g,
    ""
  );
  const message = encodeURIComponent(
    `Olá! Solicito aprovação de preço no *LicitPro*:\n• Licitação: ${tender.numeroPregao} - ${tender.orgao}\n• Portal: ${tender.portal}\nAcesse o Painel Financeiro para revisar e liberar.`
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <Send className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">Solicitação Enviada ao Financeiro!</h3>
        <p className="text-xs text-slate-600">
          Clique abaixo para notificar o Gestor Financeiro no WhatsApp com o resumo do processo:
        </p>
        <a
          href={`https://wa.me/${phone}?text=${message}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
        >
          <MessageSquare className="w-4 h-4" /> Avisar Financeiro no WhatsApp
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
            Devolver ao Técnico
          </button>
        </div>
      </div>
    </div>
  );
}

export type LegalDocType = "esclarecimento" | "impugnacao" | "recurso" | "declaracoes";

interface LegalDocModalProps {
  open: boolean;
  tender: Tender | null;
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
    { id: "declaracoes", label: "Declarações Unificadas & ME/EPP" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 no-print">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Scale className="w-5 h-5 text-indigo-600" /> Gerador de Peças Jurídicas & Declarações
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
              className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                docType === dt.id ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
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
            placeholder="Descreva o ponto questionado ou motivo do recurso..."
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs no-print"
          />
        )}

        <textarea
          id="printable-area"
          rows={12}
          value={generatedText}
          onChange={(e) => onChangeText(e.target.value)}
          className="w-full p-4 rounded-xl border border-slate-300 font-mono text-xs leading-relaxed"
        />

        <div className="flex justify-end gap-2 no-print">
          <button
            type="button"
            onClick={() => onCopy(generatedText)}
            className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1.5"
          >
            <Copy className="w-4 h-4" /> Copiar Texto
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5"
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-8">
        <div className="p-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 no-print">
          <span className="font-bold text-sm flex items-center gap-2">
            <Printer className="w-4 h-4 text-blue-400" /> Proposta Comercial Oficial (Pronta para
            Assinar no Gov.br)
          </span>
          <div className="flex items-center gap-3">
            <span className="text-xs">Validade (dias):</span>
            <input
              type="number"
              value={validadeDias}
              onChange={(e) => onChangeValidade(Number(e.target.value))}
              className="w-16 px-2 py-1 rounded bg-slate-800 border border-slate-700 text-white text-xs font-bold"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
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
          className="p-8 sm:p-10 text-slate-900 space-y-6 text-xs leading-relaxed max-h-[80vh] overflow-y-auto"
        >
          <div className="border-b-2 border-slate-800 pb-4 flex justify-between gap-4">
            <div>
              <h1 className="text-lg font-extrabold uppercase">{company.razaoSocial}</h1>
              <p className="font-semibold">
                CNPJ: {company.cnpj} • IE: {company.ie}
              </p>
              <p>{company.endereco}</p>
              <p>
                Tel: {company.telefone} • E-mail: {company.email}
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className="inline-block px-3 py-1 bg-slate-900 text-white font-bold uppercase">
                Proposta Comercial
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
                        className="w-full px-1.5 py-1 border border-slate-300 rounded text-[11px] font-bold"
                      />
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
              <strong>1. Validade da Proposta:</strong> {validadeDias} dias corridos.
            </p>
            <p>
              <strong>2. Entrega e Garantia:</strong> {tender.riscos?.entregaGarantia}
            </p>
            <p>
              <strong>3. Declaração:</strong> Nos preços propostos estão inclusos todos os custos
              diretos e indiretos, tributos, frete CIF e encargos nos termos da Lei nº 14.133/2021.
            </p>
          </div>

          <div className="p-3 border border-slate-300 rounded text-[11px]">
            <strong>DADOS BANCÁRIOS:</strong> {company.banco} | Ag: {company.agencia} | CC:{" "}
            {company.conta} | PIX: {company.pix}
          </div>

          <div className="pt-8 text-center">
            <p className="mb-8">
              {new Date().toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "long",
                year: "numeric",
              })}
            </p>
            <div className="w-72 border-t border-slate-800 mx-auto pt-1.5">
              <p className="font-bold uppercase">{company.representante}</p>
              <p className="text-[11px]">
                {company.cargoRepresentante} • CPF: {company.cpfRepresentante}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
