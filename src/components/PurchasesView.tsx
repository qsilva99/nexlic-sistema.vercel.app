import { useState, type ChangeEvent, type FormEvent } from "react";
import { Download, Loader2, Search, ShieldCheck, Trash2, Upload } from "lucide-react";
import { computeWarrantyEndDate, formatCurrency } from "../data/seed";
import type {
  FinancialRecord,
  ReceitaCnpjData,
  SupplierWarranty,
  Tender,
  WarrantyUnit,
} from "../types";

export interface SupplierAutoRegisterInfo {
  nome: string;
  cnpj?: string;
  cidadeUf?: string;
  categoria?: string;
  telefone?: string;
}

interface PurchasesViewProps {
  tenders: Tender[];
  financialRecords: FinancialRecord[];
  defaultImposto: number;
  supabaseConnected?: boolean;
  onAddFinancialRecord: (
    record: FinancialRecord,
    supplierInfo?: SupplierAutoRegisterInfo,
    files?: { compraFile?: File | null; vendaFile?: File | null }
  ) => Promise<void> | void;
  onUpdateRecordStatus: (recordId: string, status: string) => void;
  onDeleteFinancialRecord?: (recordId: string) => void;
  onUploadNfToRecord?: (
    recordId: string,
    kind: "compra" | "venda",
    file: File
  ) => Promise<void>;
  onDownloadStorageFile?: (storagePath: string, fileName?: string) => Promise<void>;
  onLookupCnpj: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onRegisterWarranty?: (warranty: Omit<SupplierWarranty, "id">) => void;
}

export function PurchasesView({
  tenders,
  financialRecords,
  defaultImposto,
  supabaseConnected = false,
  onAddFinancialRecord,
  onUpdateRecordStatus,
  onDeleteFinancialRecord,
  onUploadNfToRecord,
  onDownloadStorageFile,
  onLookupCnpj,
  onRegisterWarranty,
}: PurchasesViewProps) {
  const [nfWarrantySearch, setNfWarrantySearch] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingCell, setUploadingCell] = useState<string | null>(null);
  const [nfCompraFile, setNfCompraFile] = useState<File | null>(null);
  const [nfVendaFile, setNfVendaFile] = useState<File | null>(null);
  const [newPurchase, setNewPurchase] = useState({
    licitacaoId: "",
    fornecedor: "",
    fornecedorCnpj: "",
    fornecedorCidadeUf: "",
    fornecedorCategoria: "Geral / Suprimentos",
    fornecedorWhatsapp: "",
    itensCobertos: "",
    garantiaMeses: 12,
    numeroNfCompra: "",
    nfCompraNome: "",
    numeroNfVenda: "",
    nfVendaNome: "",
    numeroEmpenho: "",
    valorVenda: "",
    valorCompra: "",
    freteTotal: "",
    custoParticipacao: "",
    statusRecebimento: "NF Emitida",
    possuiGarantia: true,
    garantiaPrazoValor: "12",
    garantiaPrazoUnidade: "Meses" as WarrantyUnit,
    garantiaDataInicio: new Date().toISOString().slice(0, 10),
  });

  const handleLookupSupplierCnpj = async () => {
    const clean = newPurchase.fornecedorCnpj.replace(/\D/g, "");
    if (clean.length !== 14) return;
    setLookingUp(true);
    try {
      const data = await onLookupCnpj(clean);
      if (data) {
        setNewPurchase((prev) => ({
          ...prev,
          fornecedorCnpj: data.cnpj || prev.fornecedorCnpj,
          fornecedor: data.nomeFantasia || data.razaoSocial || prev.fornecedor,
          fornecedorCidadeUf:
            data.municipio && data.uf
              ? `${data.municipio}/${data.uf}`
              : prev.fornecedorCidadeUf,
          fornecedorWhatsapp: data.telefone
            ? data.telefone.replace(/\D/g, "")
            : prev.fornecedorWhatsapp,
        }));
      }
    } finally {
      setLookingUp(false);
    }
  };

  const handlePurchaseFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setNfCompraFile(file);
    setNewPurchase((prev) => ({ ...prev, nfCompraNome: file.name }));

    if (file.name.toLowerCase().endsWith(".xml")) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const xmlStr = String(reader.result || "");
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
          const getText = (parent: Element | Document | null, tag: string) =>
            parent?.getElementsByTagName(tag)?.[0]?.textContent?.trim() || "";

          const emit = xmlDoc.getElementsByTagName("emit")[0] || null;
          const ide = xmlDoc.getElementsByTagName("ide")[0] || null;
          const total = xmlDoc.getElementsByTagName("ICMSTot")[0] || null;
          const prods = Array.from(xmlDoc.getElementsByTagName("prod"));

          const rawCnpj = getText(emit, "CNPJ");
          const formattedCnpj = rawCnpj.replace(
            /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
            "$1.$2.$3/$4-$5"
          );
          const nomeEmit = getText(emit, "xFant") || getText(emit, "xNome");
          const munEmit = getText(emit, "xMun");
          const ufEmit = getText(emit, "UF");
          const nNf = getText(ide, "nNF");
          const vNf = getText(total, "vNF");
          const vFrete = getText(total, "vFrete");
          const itensDesc = prods
            .slice(0, 6)
            .map((p) => {
              const q = getText(p, "qCom");
              const x = getText(p, "xProd");
              return q ? `${Number(q)}x ${x}` : x;
            })
            .filter(Boolean)
            .join(", ");

          setNewPurchase((prev) => ({
            ...prev,
            nfCompraNome: file.name,
            fornecedor: nomeEmit || prev.fornecedor,
            fornecedorCnpj: formattedCnpj || prev.fornecedorCnpj,
            fornecedorCidadeUf:
              munEmit && ufEmit ? `${munEmit}/${ufEmit}` : prev.fornecedorCidadeUf,
            numeroNfCompra: nNf || prev.numeroNfCompra,
            valorCompra: vNf || prev.valorCompra,
            freteTotal: vFrete && Number(vFrete) > 0 ? vFrete : prev.freteTotal,
            itensCobertos: itensDesc || prev.itensCobertos,
          }));
        } catch {
          // Ignore malformed XML silently and keep filename
        }
      };
      reader.readAsText(file);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const linked = tenders.find((t) => t.id === newPurchase.licitacaoId);
    const venda = Number(newPurchase.valorVenda) || 0;
    const impostosValor = venda * (Number(defaultImposto) / 100);
    const todayIso = new Date().toISOString().slice(0, 10);

    const record: FinancialRecord = {
      id: `fin-${Date.now()}`,
      licitacaoId: newPurchase.licitacaoId,
      numeroPregao: linked?.numeroPregao || "Dispensa Avulsa",
      orgao: linked?.orgao || "Órgão Público",
      fornecedor: newPurchase.fornecedor.trim(),
      itensCobertos: newPurchase.itensCobertos || linked?.objeto || "Itens da licitação",
      garantiaMeses: newPurchase.possuiGarantia
        ? newPurchase.garantiaPrazoUnidade === "Meses"
          ? Math.max(1, Number(newPurchase.garantiaPrazoValor) || 12)
          : Math.max(1, Math.round((Number(newPurchase.garantiaPrazoValor) || 30) / 30))
        : 0,
      numeroNfCompra: newPurchase.numeroNfCompra || "S/N",
      nfCompraNome: newPurchase.nfCompraNome || "Anexo_NF_Entrada.pdf",
      numeroNfVenda: newPurchase.numeroNfVenda || "Pendente",
      nfVendaNome: newPurchase.nfVendaNome || "Pendente",
      numeroEmpenho: newPurchase.numeroEmpenho || linked?.empenho?.numero || "-",
      valorVenda: venda,
      valorCompra: Number(newPurchase.valorCompra) || 0,
      freteTotal: Number(newPurchase.freteTotal) || 0,
      custoParticipacao: Number(newPurchase.custoParticipacao) || 0,
      impostosValor,
      statusRecebimento: newPurchase.statusRecebimento,
      dataRegistro: todayIso,
      dataEntregaAtesto: todayIso,
      prazoPagamentoDias: 30,
      categoria: linked?.categoria || newPurchase.fornecedorCategoria,
    };

    setSubmitting(true);
    try {
      await onAddFinancialRecord(
        record,
        {
          nome: newPurchase.fornecedor.trim(),
          cnpj: newPurchase.fornecedorCnpj.trim(),
          cidadeUf: newPurchase.fornecedorCidadeUf.trim(),
          categoria: newPurchase.fornecedorCategoria,
          telefone: newPurchase.fornecedorWhatsapp.trim(),
        },
        {
          compraFile: nfCompraFile,
          vendaFile: nfVendaFile,
        }
      );

      if (newPurchase.possuiGarantia && onRegisterWarranty) {
        const prazoNum = Math.max(1, Number(newPurchase.garantiaPrazoValor) || 12);
        const start = newPurchase.garantiaDataInicio || todayIso;
        onRegisterWarranty({
          itemDescricao: record.itensCobertos,
          fornecedor: record.fornecedor || "Fornecedor não informado",
          numeroNf: record.numeroNfCompra !== "S/N" ? record.numeroNfCompra : record.numeroNfVenda,
          orgao: record.orgao,
          numeroPregao: record.numeroPregao,
          origemTipo: "compra",
          origemId: record.id,
          dataInicio: start,
          prazoValor: prazoNum,
          prazoUnidade: newPurchase.garantiaPrazoUnidade,
          dataFim: computeWarrantyEndDate(start, prazoNum, newPurchase.garantiaPrazoUnidade),
        });
      }

      setNfCompraFile(null);
      setNfVendaFile(null);
      setNewPurchase({
        licitacaoId: "",
        fornecedor: "",
        fornecedorCnpj: "",
        fornecedorCidadeUf: "",
        fornecedorCategoria: "Geral / Suprimentos",
        fornecedorWhatsapp: "",
        itensCobertos: "",
        garantiaMeses: 12,
        numeroNfCompra: "",
        nfCompraNome: "",
        numeroNfVenda: "",
        nfVendaNome: "",
        numeroEmpenho: "",
        valorVenda: "",
        valorCompra: "",
        freteTotal: "",
        custoParticipacao: "",
        statusRecebimento: "NF Emitida",
        possuiGarantia: true,
        garantiaPrazoValor: "12",
        garantiaPrazoUnidade: "Meses",
        garantiaDataInicio: new Date().toISOString().slice(0, 10),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
          Financeiro & Fiscal
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Cofre de Notas Fiscais (Garantia & Faturamento ao Órgão)
        </h1>
        <p className="text-sm text-slate-600">
          Anexe NFs de compra (PDF ou XML de NF-e) para cadastrar o fornecedor automaticamente e
          registrar o faturamento ao órgão público.
        </p>
      </div>

      {/* FORMULÁRIO DE REGISTRO DE COMPRA, GARANTIA E NFs */}
      <form
        onSubmit={handleSubmit}
        className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Registrar Compra de Fornecedor & Faturamento ao Órgão
          </h3>
          <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold border border-blue-200">
            ✓ Fornecedor é cadastrado automaticamente ao salvar a NF
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Edital / Licitação Vinculada
            </label>
            <select
              value={newPurchase.licitacaoId}
              onChange={(e) => setNewPurchase({ ...newPurchase, licitacaoId: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
            >
              <option value="">Dispensa / Avulsa</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} - {t.orgao.slice(0, 24)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              CNPJ do Fornecedor (Opcional / RFB)
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="00.000.000/0001-00"
                value={newPurchase.fornecedorCnpj}
                onChange={(e) => setNewPurchase({ ...newPurchase, fornecedorCnpj: e.target.value })}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300"
              />
              <button
                type="button"
                disabled={lookingUp}
                onClick={() => void handleLookupSupplierCnpj()}
                title="Consultar CNPJ na Receita Federal"
                className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold inline-flex items-center gap-1"
              >
                {lookingUp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                RFB
              </button>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Fornecedor da Compra *
            </label>
            <input
              type="text"
              required
              placeholder="Nome do fornecedor"
              value={newPurchase.fornecedor}
              onChange={(e) => setNewPurchase({ ...newPurchase, fornecedor: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Categoria do Fornecedor
            </label>
            <select
              value={newPurchase.fornecedorCategoria}
              onChange={(e) =>
                setNewPurchase({ ...newPurchase, fornecedorCategoria: e.target.value })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            >
              <option value="Geral / Suprimentos">Geral / Suprimentos</option>
              <option value="Material de Escritório">Material de Escritório</option>
              <option value="Material de Limpeza">Material de Limpeza</option>
              <option value="Eletrônicos / Informática">Eletrônicos / Informática</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-600 mb-1">
              Itens / Equipamentos Cobertos pela NF (Garantia) *
            </label>
            <input
              type="text"
              required
              placeholder="Ex: 15x SSD Kingston 480GB, 14x Kit Teclado Logitech"
              value={newPurchase.itensCobertos}
              onChange={(e) => setNewPurchase({ ...newPurchase, itensCobertos: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Nº NF Compra (Entrada)
            </label>
            <input
              type="text"
              placeholder="Ex: 004891"
              value={newPurchase.numeroNfCompra}
              onChange={(e) => setNewPurchase({ ...newPurchase, numeroNfCompra: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Anexar NF Compra (PDF/XML lê dados)
            </label>
            <input
              type="file"
              accept=".pdf,.xml"
              onChange={handlePurchaseFileChange}
              className="w-full text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Nº NF Venda (Saída Órgão)
            </label>
            <input
              type="text"
              placeholder="Ex: 000105"
              value={newPurchase.numeroNfVenda}
              onChange={(e) => setNewPurchase({ ...newPurchase, numeroNfVenda: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Anexar NF Venda Órgão (PDF/XML)
            </label>
            <input
              type="file"
              accept=".pdf,.xml"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setNfVendaFile(file);
                setNewPurchase({
                  ...newPurchase,
                  nfVendaNome: file?.name || "",
                });
              }}
              className="w-full text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Valor Faturado Órgão (R$) *
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={newPurchase.valorVenda}
              onChange={(e) => setNewPurchase({ ...newPurchase, valorVenda: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Custo Produtos Compra (R$) *
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={newPurchase.valorCompra}
              onChange={(e) => setNewPurchase({ ...newPurchase, valorCompra: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Frete + Custos Portal (R$)
            </label>
            <input
              type="number"
              step="0.01"
              value={newPurchase.freteTotal}
              onChange={(e) => setNewPurchase({ ...newPurchase, freteTotal: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          {/* BLOCO DE GARANTIA DO FORNECEDOR */}
          <div className="sm:col-span-2 lg:col-span-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={newPurchase.possuiGarantia}
                onChange={(e) =>
                  setNewPurchase({ ...newPurchase, possuiGarantia: e.target.checked })
                }
                className="accent-[#0077FF]"
              />
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Possui garantia do fornecedor? (Registrar automaticamente no Monitor Financeiro)</span>
            </label>
            {newPurchase.possuiGarantia && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Prazo</label>
                  <input
                    type="number"
                    min="1"
                    value={newPurchase.garantiaPrazoValor}
                    onChange={(e) =>
                      setNewPurchase({ ...newPurchase, garantiaPrazoValor: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Unidade</label>
                  <select
                    value={newPurchase.garantiaPrazoUnidade}
                    onChange={(e) =>
                      setNewPurchase({
                        ...newPurchase,
                        garantiaPrazoUnidade: e.target.value as WarrantyUnit,
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="Meses">Meses</option>
                    <option value="Dias">Dias</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Data de Início</label>
                  <input
                    type="date"
                    value={newPurchase.garantiaDataInicio}
                    onChange={(e) =>
                      setNewPurchase({ ...newPurchase, garantiaDataInicio: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                  />
                </div>
                <div className="flex items-end">
                  <span className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg w-full font-semibold tabular-nums">
                    Vence em:{" "}
                    {computeWarrantyEndDate(
                      newPurchase.garantiaDataInicio,
                      Number(newPurchase.garantiaPrazoValor) || 12,
                      newPurchase.garantiaPrazoUnidade
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex items-end justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold cursor-pointer"
            >
              {submitting
                ? "Enviando arquivos & salvando..."
                : "+ Salvar Notas Fiscais & Cadastrar Fornecedor"}
            </button>
          </div>
        </div>
      </form>

      {/* BUSCA RÁPIDA DE NF PARA GARANTIA */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            Arquivo de NFs (Consulta Rápida para Garantia, Troca ou Manutenção)
          </h3>
          <input
            type="text"
            placeholder="Buscar por equipamento, item, edital ou fornecedor..."
            value={nfWarrantySearch}
            onChange={(e) => setNfWarrantySearch(e.target.value)}
            className="sm:w-80 px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[780px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="p-3">Edital / Órgão</th>
                <th className="p-3">Fornecedor & Itens Cobertos (Garantia)</th>
                <th className="p-3">NF Compra (Entrada)</th>
                <th className="p-3">NF Venda (Saída Órgão)</th>
                <th className="p-3 text-right">Faturamento</th>
                <th className="p-3">Status Pagamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {financialRecords
                .filter((r) => {
                  if (!nfWarrantySearch.trim()) return true;
                  const q = nfWarrantySearch.toLowerCase();
                  return `${r.itensCobertos} ${r.fornecedor} ${r.numeroPregao} ${r.orgao}`
                    .toLowerCase()
                    .includes(q);
                })
                .map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50">
                    <td className="p-3">
                      <strong className="text-slate-900 block">{rec.numeroPregao}</strong>
                      <span className="text-slate-500">{rec.orgao}</span>
                    </td>
                    <td className="p-3">
                      <strong className="text-indigo-700 block">
                        {rec.fornecedor} ({rec.garantiaMeses}m garantia)
                      </strong>
                      <span className="text-slate-700">{rec.itensCobertos}</span>
                    </td>
                    <td className="p-3 space-y-1">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">
                        NF #{rec.numeroNfCompra}
                      </span>
                      <span className="block text-[11px] text-blue-600 mt-0.5 truncate max-w-[160px]">
                        {rec.nfCompraNome}
                      </span>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {rec.nfCompraPath && onDownloadStorageFile && (
                          <button
                            type="button"
                            onClick={() =>
                              void onDownloadStorageFile(rec.nfCompraPath!, rec.nfCompraNome)
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-[#0062D6] border border-blue-200 text-[10px] font-bold cursor-pointer"
                          >
                            <Download className="w-3 h-3" /> Baixar
                          </button>
                        )}
                        {onUploadNfToRecord && supabaseConnected && (
                          <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer">
                            {uploadingCell === `${rec.id}-compra` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Upload className="w-3 h-3" />
                            )}
                            {rec.nfCompraPath ? "Substituir" : "Enviar Bucket"}
                            <input
                              type="file"
                              accept=".pdf,.xml"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (!file) return;
                                setUploadingCell(`${rec.id}-compra`);
                                try {
                                  await onUploadNfToRecord(rec.id, "compra", file);
                                } finally {
                                  setUploadingCell(null);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </td>
                    <td className="p-3 space-y-1">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold">
                        NF #{rec.numeroNfVenda}
                      </span>
                      <span className="block text-[11px] text-emerald-700 mt-0.5 truncate max-w-[160px]">
                        {rec.nfVendaNome}
                      </span>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {rec.nfVendaPath && onDownloadStorageFile && (
                          <button
                            type="button"
                            onClick={() =>
                              void onDownloadStorageFile(rec.nfVendaPath!, rec.nfVendaNome)
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold cursor-pointer"
                          >
                            <Download className="w-3 h-3" /> Baixar
                          </button>
                        )}
                        {onUploadNfToRecord && supabaseConnected && (
                          <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer">
                            {uploadingCell === `${rec.id}-venda` ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Upload className="w-3 h-3" />
                            )}
                            {rec.nfVendaPath ? "Substituir" : "Enviar Bucket"}
                            <input
                              type="file"
                              accept=".pdf,.xml"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (!file) return;
                                setUploadingCell(`${rec.id}-venda`);
                                try {
                                  await onUploadNfToRecord(rec.id, "venda", file);
                                } finally {
                                  setUploadingCell(null);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right font-extrabold text-slate-900 tabular-nums">
                      {formatCurrency(rec.valorVenda)}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={rec.statusRecebimento}
                          onChange={(e) => onUpdateRecordStatus(rec.id, e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                        >
                          <option value="Aguardando Empenho">Aguardando Empenho</option>
                          <option value="NF Emitida">NF Emitida</option>
                          <option value="Enviada ao Órgão">Enviada ao Órgão</option>
                          <option value="Atestada">Atestada</option>
                          <option value="Pago">Pago</option>
                        </select>
                        {onDeleteFinancialRecord && (
                          <button
                            type="button"
                            onClick={() => onDeleteFinancialRecord(rec.id)}
                            title="Excluir registro de NF"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
