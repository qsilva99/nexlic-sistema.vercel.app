import { Fragment, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FileCode2,
  FilePlus2,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { computeWarrantyEndDate, formatCurrency } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import type {
  FinancialRecord,
  InventoryItem,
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

export interface EntryInvoiceLineDraft {
  id: string;
  inventoryItemId?: string;
  sku?: string;
  ncm?: string;
  descricao: string;
  unidade: string;
  qtd: number;
  valorUnitario: number;
}

export interface EntryInvoicePayload {
  numeroNf: string;
  dataEmissao: string;
  licitacaoId?: string;
  fornecedorNome: string;
  fornecedorCnpj?: string;
  fornecedorCidadeUf?: string;
  fornecedorCategoria?: string;
  fornecedorWhatsapp?: string;
  freteTotal: number;
  formaPagamento: "Boleto Bancário" | "Chave Pix" | "Transferência";
  linhaDigitavelOuPix: string;
  dataVencimento: string;
  nfFile?: File | null;
  boletoFile?: File | null;
  itens: EntryInvoiceLineDraft[];
}

export interface ParsedBatchXmlInvoice {
  chaveAcessoNf: string;
  numeroNf: string;
  serieNf: string;
  dataEmissao: string;
  fornecedorNome: string;
  fornecedorCnpj?: string;
  fornecedorCidadeUf?: string;
  freteTotal: number;
  valorProdutos: number;
  valorTotalNf: number;
  xmlFile: File;
  itens: EntryInvoiceLineDraft[];
  duplicatas: Array<{ numero: string; vencimento: string; valor: number }>;
}

interface PurchasesViewProps {
  tenders: Tender[];
  inventory?: InventoryItem[];
  financialRecords: FinancialRecord[];
  defaultImposto: number;
  supabaseConnected?: boolean;
  onRegisterEntryInvoice?: (payload: EntryInvoicePayload) => Promise<void> | void;
  onImportBatchXmlInvoices?: (
    invoices: ParsedBatchXmlInvoice[]
  ) => Promise<{ imported: number; skippedDuplicates: number }> | { imported: number; skippedDuplicates: number };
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
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
}

export function PurchasesView({
  tenders,
  inventory = [],
  financialRecords,
  defaultImposto,
  supabaseConnected = false,
  onRegisterEntryInvoice,
  onImportBatchXmlInvoices,
  onAddFinancialRecord,
  onUpdateRecordStatus,
  onDeleteFinancialRecord,
  onUploadNfToRecord,
  onDownloadStorageFile,
  onLookupCnpj,
  onRegisterWarranty,
  onOpenPriceBankLookup,
}: PurchasesViewProps) {
  const [formTab, setFormTab] = useState<"entrada" | "completo">(
    onRegisterEntryInvoice ? "entrada" : "completo"
  );
  const [nfWarrantySearch, setNfWarrantySearch] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingCell, setUploadingCell] = useState<string | null>(null);
  const [nfCompraFile, setNfCompraFile] = useState<File | null>(null);
  const [nfVendaFile, setNfVendaFile] = useState<File | null>(null);
  const [expandedNfId, setExpandedNfId] = useState<string | null>(null);
  const [batchXmlLoading, setBatchXmlLoading] = useState(false);
  const [batchXmlSummary, setBatchXmlSummary] = useState<string | null>(null);
  const [entryRfbData, setEntryRfbData] = useState<ReceitaCnpjData | null>(null);
  const [fullRfbData, setFullRfbData] = useState<ReceitaCnpjData | null>(null);
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<FinancialRecord | null>(null);

  // Entry NF (Compra -> Estoque + Contas a Pagar) state
  const [entryNfFile, setEntryNfFile] = useState<File | null>(null);
  const [entryBoletoFile, setEntryBoletoFile] = useState<File | null>(null);
  const [entryLookingUpCnpj, setEntryLookingUpCnpj] = useState(false);
  const [entrySubmitting, setEntrySubmitting] = useState(false);
  const [entryForm, setEntryForm] = useState({
    numeroNf: "",
    dataEmissao: todayLocalISO(),
    licitacaoId: "",
    fornecedorNome: "",
    fornecedorCnpj: "",
    fornecedorCidadeUf: "",
    fornecedorCategoria: "Geral / Suprimentos",
    fornecedorWhatsapp: "",
    freteTotal: "0",
    formaPagamento: "Boleto Bancário" as "Boleto Bancário" | "Chave Pix" | "Transferência",
    linhaDigitavelOuPix: "",
    dataVencimento: addLocalDays(todayLocalISO(), 30),
  });
  const [entryItems, setEntryItems] = useState<EntryInvoiceLineDraft[]>([
    {
      id: `ent-it-${Date.now()}`,
      inventoryItemId: undefined,
      sku: "",
      ncm: "",
      descricao: "",
      unidade: "UN",
      qtd: 1,
      valorUnitario: 0,
    },
  ]);

  const entryTotalProdutos = useMemo(
    () =>
      entryItems.reduce(
        (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0),
        0
      ),
    [entryItems]
  );
  const entryTotalGeral = entryTotalProdutos + (Number(entryForm.freteTotal) || 0);

  const handleEntryLookupCnpj = async () => {
    const clean = entryForm.fornecedorCnpj.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    if (clean.length !== 14) return;
    setEntryLookingUpCnpj(true);
    try {
      const data = await onLookupCnpj(clean);
      if (data) {
        setEntryRfbData(data);
        setEntryForm((prev) => ({
          ...prev,
          fornecedorCnpj: data.cnpj || prev.fornecedorCnpj,
          fornecedorNome: data.nomeFantasia || data.razaoSocial || prev.fornecedorNome,
          fornecedorCidadeUf:
            data.municipio && data.uf ? `${data.municipio}/${data.uf}` : prev.fornecedorCidadeUf,
          fornecedorWhatsapp: data.telefone
            ? data.telefone.replace(/\D/g, "")
            : prev.fornecedorWhatsapp,
        }));
      }
    } finally {
      setEntryLookingUpCnpj(false);
    }
  };

  const handleBatchXmlUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList: File[] = Array.from(e.target.files || []);
    e.target.value = "";
    if (fileList.length === 0 || !onImportBatchXmlInvoices) return;

    setBatchXmlLoading(true);
    setBatchXmlSummary(null);
    try {
      const parsedList: ParsedBatchXmlInvoice[] = [];
      let parseErrors = 0;

      for (const file of fileList) {
        try {
          const xmlStr = await file.text();
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
          const getText = (parent: Element | Document | null, tag: string) =>
            parent?.getElementsByTagName(tag)?.[0]?.textContent?.trim() || "";

          const infNFe = xmlDoc.getElementsByTagName("infNFe")[0] || null;
          const protChave = getText(xmlDoc, "chNFe");
          const rawIdAttr = infNFe?.getAttribute("Id") || "";
          const chaveAcessoNf = (protChave || rawIdAttr.replace(/^NFe/i, "")).trim();

          const emit = xmlDoc.getElementsByTagName("emit")[0] || null;
          const ide = xmlDoc.getElementsByTagName("ide")[0] || null;
          const total = xmlDoc.getElementsByTagName("ICMSTot")[0] || null;
          const prods = Array.from(xmlDoc.getElementsByTagName("prod"));
          const dups = Array.from(xmlDoc.getElementsByTagName("dup"));

          const nNf = getText(ide, "nNF");
          const serieNf = getText(ide, "serie") || "1";
          const dhEmi =
            (getText(ide, "dhEmi") || getText(ide, "dEmi")).slice(0, 10) || todayLocalISO();
          const rawCnpj = getText(emit, "CNPJ");
          const formattedCnpj = rawCnpj.replace(
            /^([0-9A-Za-z]{2})([0-9A-Za-z]{3})([0-9A-Za-z]{3})([0-9A-Za-z]{4})([0-9A-Za-z]{2})$/,
            "$1.$2.$3/$4-$5"
          );
          const fornecedorNome = getText(emit, "xFant") || getText(emit, "xNome") || "Fornecedor XML";
          const munEmit = getText(emit, "xMun");
          const ufEmit = getText(emit, "UF");
          const freteTotal = Number(getText(total, "vFrete")) || 0;
          const vProd = Number(getText(total, "vProd")) || 0;
          const vNf = Number(getText(total, "vNF")) || 0;

          if (!nNf && prods.length === 0) {
            parseErrors += 1;
            continue;
          }

          const itens: EntryInvoiceLineDraft[] = prods.map((p, idx) => {
            const xProd = getText(p, "xProd");
            const cProd = getText(p, "cProd");
            const ncm = getText(p, "NCM");
            const uCom = (getText(p, "uCom") || "UN").toUpperCase();
            const qCom = Math.max(0.01, Number(getText(p, "qCom")) || 1);
            const vUnCom = Number(getText(p, "vUnCom")) || 0;
            const matched = inventory.find(
              (inv) =>
                (cProd && inv.sku.toLowerCase() === cProd.toLowerCase()) ||
                (xProd && inv.nome.toLowerCase() === xProd.toLowerCase())
            );
            return {
              id: `xml-it-${Date.now()}-${idx}`,
              inventoryItemId: matched?.id,
              sku: matched?.sku || cProd,
              ncm: matched?.ncm || ncm,
              descricao: matched?.nome || xProd || `Item ${idx + 1}`,
              unidade: matched?.unidade || uCom,
              qtd: qCom,
              valorUnitario: vUnCom,
            };
          });

          const duplicatas = dups
            .map((d, idx) => ({
              numero: getText(d, "nDup") || String(idx + 1).padStart(3, "0"),
              vencimento:
                getText(d, "dVenc").slice(0, 10) || addLocalDays(todayLocalISO(), 30),
              valor: Number(getText(d, "vDup")) || 0,
            }))
            .filter((d) => d.valor > 0);

          parsedList.push({
            chaveAcessoNf: chaveAcessoNf || `${rawCnpj}-${serieNf}-${nNf}`,
            numeroNf: nNf || file.name.replace(/\.xml$/i, ""),
            serieNf,
            dataEmissao: dhEmi,
            fornecedorNome,
            fornecedorCnpj: formattedCnpj || rawCnpj || undefined,
            fornecedorCidadeUf: munEmit && ufEmit ? `${munEmit}/${ufEmit}` : undefined,
            freteTotal,
            valorProdutos:
              vProd || itens.reduce((acc, it) => acc + it.qtd * it.valorUnitario, 0),
            valorTotalNf:
              vNf ||
              itens.reduce((acc, it) => acc + it.qtd * it.valorUnitario, 0) + freteTotal,
            xmlFile: file,
            itens,
            duplicatas,
          });
        } catch {
          parseErrors += 1;
        }
      }

      if (parsedList.length === 0) {
        setBatchXmlSummary("Nenhum XML de NF-e válido encontrado nos arquivos selecionados.");
        return;
      }

      const res = await onImportBatchXmlInvoices(parsedList);
      setBatchXmlSummary(
        `Lote XML processado: ${res.imported} NF(s) importada(s) para Estoque + Contas a Pagar${
          res.skippedDuplicates > 0
            ? `, ${res.skippedDuplicates} ignorada(s) por chave já cadastrada`
            : ""
        }${parseErrors > 0 ? `, ${parseErrors} arquivo(s) inválido(s)` : ""}.`
      );
    } finally {
      setBatchXmlLoading(false);
    }
  };

  const handleEntryXmlChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setEntryNfFile(file);
    if (!file || !file.name.toLowerCase().endsWith(".xml")) return;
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
        const dhEmi = getText(ide, "dhEmi").slice(0, 10);
        const vFrete = getText(total, "vFrete");

        setEntryForm((prev) => ({
          ...prev,
          numeroNf: nNf || prev.numeroNf,
          dataEmissao: dhEmi || prev.dataEmissao,
          fornecedorNome: nomeEmit || prev.fornecedorNome,
          fornecedorCnpj: formattedCnpj || prev.fornecedorCnpj,
          fornecedorCidadeUf:
            munEmit && ufEmit ? `${munEmit}/${ufEmit}` : prev.fornecedorCidadeUf,
          freteTotal: vFrete && Number(vFrete) > 0 ? vFrete : prev.freteTotal,
        }));

        if (prods.length > 0) {
          setEntryItems(
            prods.map((p, idx) => {
              const xProd = getText(p, "xProd");
              const cProd = getText(p, "cProd");
              const ncm = getText(p, "NCM");
              const uCom = (getText(p, "uCom") || "UN").toUpperCase();
              const qCom = Math.max(1, Number(getText(p, "qCom")) || 1);
              const vUnCom = Number(getText(p, "vUnCom")) || 0;
              const matched = inventory.find(
                (inv) =>
                  (cProd && inv.sku.toLowerCase() === cProd.toLowerCase()) ||
                  inv.nome.toLowerCase() === xProd.toLowerCase()
              );
              return {
                id: `ent-xml-${Date.now()}-${idx}`,
                inventoryItemId: matched?.id,
                sku: matched?.sku || cProd,
                ncm: matched?.ncm || ncm,
                descricao: matched?.nome || xProd,
                unidade: matched?.unidade || uCom,
                qtd: qCom,
                valorUnitario: vUnCom,
              };
            })
          );
        }
      } catch {
        // ignore XML parse failure
      }
    };
    reader.readAsText(file);
  };

  const handleSubmitEntryInvoice = async (e: FormEvent) => {
    e.preventDefault();
    if (!onRegisterEntryInvoice) return;
    if (!entryForm.fornecedorNome.trim() || !entryForm.numeroNf.trim()) return;
    const validItems = entryItems.filter((it) => it.descricao.trim() && Number(it.qtd) > 0);
    if (validItems.length === 0) return;

    setEntrySubmitting(true);
    try {
      await onRegisterEntryInvoice({
        numeroNf: entryForm.numeroNf.trim(),
        dataEmissao: entryForm.dataEmissao,
        licitacaoId: entryForm.licitacaoId || undefined,
        fornecedorNome: entryForm.fornecedorNome.trim(),
        fornecedorCnpj: entryForm.fornecedorCnpj.trim() || undefined,
        fornecedorCidadeUf: entryForm.fornecedorCidadeUf.trim() || undefined,
        fornecedorCategoria: entryForm.fornecedorCategoria,
        fornecedorWhatsapp: entryForm.fornecedorWhatsapp.trim() || undefined,
        freteTotal: Number(entryForm.freteTotal) || 0,
        formaPagamento: entryForm.formaPagamento,
        linhaDigitavelOuPix: entryForm.linhaDigitavelOuPix.trim(),
        dataVencimento: entryForm.dataVencimento,
        nfFile: entryNfFile,
        boletoFile: entryBoletoFile,
        itens: validItems,
      });

      setEntryNfFile(null);
      setEntryBoletoFile(null);
      setEntryForm({
        numeroNf: "",
        dataEmissao: todayLocalISO(),
        licitacaoId: "",
        fornecedorNome: "",
        fornecedorCnpj: "",
        fornecedorCidadeUf: "",
        fornecedorCategoria: "Geral / Suprimentos",
        fornecedorWhatsapp: "",
        freteTotal: "0",
        formaPagamento: "Boleto Bancário",
        linhaDigitavelOuPix: "",
        dataVencimento: addLocalDays(todayLocalISO(), 30),
      });
      setEntryItems([
        {
          id: `ent-it-${Date.now()}`,
          inventoryItemId: undefined,
          sku: "",
          ncm: "",
          descricao: "",
          unidade: "UN",
          qtd: 1,
          valorUnitario: 0,
        },
      ]);
    } finally {
      setEntrySubmitting(false);
    }
  };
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
    garantiaDataInicio: todayLocalISO(),
  });

  const handleLookupSupplierCnpj = async () => {
    const clean = newPurchase.fornecedorCnpj.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    if (clean.length !== 14) return;
    setLookingUp(true);
    try {
      const data = await onLookupCnpj(clean);
      if (data) {
        setFullRfbData(data);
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
    const todayIso = todayLocalISO();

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
        garantiaDataInicio: todayLocalISO(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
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

        {onOpenPriceBankLookup && (
          <button
            type="button"
            onClick={() => onOpenPriceBankLookup(nfWarrantySearch || "")}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs cursor-pointer shrink-0"
          >
            <Database className="w-4 h-4 text-[#0077FF]" /> Consultar Banco de Preços
          </button>
        )}
      </div>

      {/* SELETOR DE MODO DE LANÇAMENTO DE NF + IMPORTAÇÃO EM LOTE DE XML */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {onRegisterEntryInvoice && (
            <button
              type="button"
              onClick={() => setFormTab("entrada")}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                formTab === "entrada"
                  ? "bg-[#041128] text-white border-[#041128]"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              <FilePlus2 className="w-4 h-4 text-[#00D4AA]" />
              Registrar NF de Entrada (Compra → Estoque + Contas a Pagar)
            </button>
          )}
          <button
            type="button"
            onClick={() => setFormTab("completo")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              formTab === "completo"
                ? "bg-[#0077FF] text-white border-[#0077FF]"
                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
            }`}
          >
            Registrar Compra & Faturamento ao Órgão (Dossiê Completo)
          </button>
        </div>

        {onImportBatchXmlInvoices && (
          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shadow-xs transition">
            {batchXmlLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileCode2 className="w-4 h-4" />
            )}
            {batchXmlLoading ? "Importando XMLs..." : "Importar XMLs de NF-e em Lote"}
            <input
              type="file"
              accept=".xml"
              multiple
              disabled={batchXmlLoading}
              onChange={(e) => void handleBatchXmlUpload(e)}
              className="hidden"
            />
          </label>
        )}
      </div>

      {batchXmlSummary && (
        <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900">
          {batchXmlSummary}
        </div>
      )}

      {entryRfbData && formTab === "entrada" && (
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-1 ${
            !entryRfbData.situacaoCadastral.toUpperCase().includes("ATIVA")
              ? "bg-rose-50 border-rose-300 text-rose-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex items-center gap-1.5">
              {!entryRfbData.situacaoCadastral.toUpperCase().includes("ATIVA") && (
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              )}
              RFB Fornecedor: {entryRfbData.razaoSocial} ({entryRfbData.situacaoCadastral})
            </strong>
            <span className="text-[11px] font-semibold">{entryRfbData.fonte}</span>
          </div>
          {!entryRfbData.situacaoCadastral.toUpperCase().includes("ATIVA") && (
            <p className="font-bold text-rose-800">
              Atenção: este CNPJ não consta como ATIVA na Receita Federal. Verifique antes de contratar.
            </p>
          )}
          {entryRfbData.socios && entryRfbData.socios.length > 0 && (
            <p className="text-[11px]">
              <strong>QSA:</strong>{" "}
              {entryRfbData.socios
                .slice(0, 4)
                .map((s) => (s.qualificacao ? `${s.nome} (${s.qualificacao})` : s.nome))
                .join(" · ")}
            </p>
          )}
        </div>
      )}

      {fullRfbData && formTab === "completo" && (
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-1 ${
            !fullRfbData.situacaoCadastral.toUpperCase().includes("ATIVA")
              ? "bg-rose-50 border-rose-300 text-rose-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex items-center gap-1.5">
              {!fullRfbData.situacaoCadastral.toUpperCase().includes("ATIVA") && (
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              )}
              RFB Fornecedor: {fullRfbData.razaoSocial} ({fullRfbData.situacaoCadastral})
            </strong>
            <span className="text-[11px] font-semibold">{fullRfbData.fonte}</span>
          </div>
          {!fullRfbData.situacaoCadastral.toUpperCase().includes("ATIVA") && (
            <p className="font-bold text-rose-800">
              Atenção: este CNPJ não consta como ATIVA na Receita Federal.
            </p>
          )}
        </div>
      )}

      {/* FORMULÁRIO 1: REGISTRAR NF DE ENTRADA -> ESTOQUE + CONTAS A PAGAR */}
      {formTab === "entrada" && onRegisterEntryInvoice && (
        <form
          onSubmit={handleSubmitEntryInvoice}
          className="bg-white p-5 rounded-2xl border border-emerald-200 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Entrada de Nota Fiscal (Compra de Produtos)
              </h3>
              <p className="text-xs text-slate-500">
                Ao salvar, os produtos são somados ao Estoque e uma Conta a Pagar (Boleto / Pix) é
                lançada automaticamente no Financeiro.
              </p>
            </div>
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
              Cascata Automática: NF Entrada → Estoque → Contas a Pagar
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nº da Nota Fiscal *</label>
              <input
                type="text"
                required
                placeholder="Ex: 004891"
                value={entryForm.numeroNf}
                onChange={(e) => setEntryForm({ ...entryForm, numeroNf: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Data de Emissão *</label>
              <input
                type="date"
                required
                value={entryForm.dataEmissao}
                onChange={(e) => setEntryForm({ ...entryForm, dataEmissao: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                CNPJ Fornecedor (RFB)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="00.000.000/0001-00"
                  value={entryForm.fornecedorCnpj}
                  onChange={(e) => setEntryForm({ ...entryForm, fornecedorCnpj: e.target.value })}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300"
                />
                <button
                  type="button"
                  disabled={entryLookingUpCnpj}
                  onClick={() => void handleEntryLookupCnpj()}
                  className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {entryLookingUpCnpj ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  RFB
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Fornecedor *</label>
              <input
                type="text"
                required
                placeholder="Nome do fornecedor"
                value={entryForm.fornecedorNome}
                onChange={(e) => setEntryForm({ ...entryForm, fornecedorNome: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Licitação Vinculada (Opcional)
              </label>
              <select
                value={entryForm.licitacaoId}
                onChange={(e) => setEntryForm({ ...entryForm, licitacaoId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              >
                <option value="">Reposição de Estoque Geral</option>
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numeroPregao} — {t.orgao.slice(0, 26)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Frete da Compra (R$)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={entryForm.freteTotal}
                onChange={(e) => setEntryForm({ ...entryForm, freteTotal: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                Arquivo da NF de Entrada (PDF ou XML lê itens automaticamente)
              </label>
              <input
                type="file"
                accept=".pdf,.xml"
                onChange={handleEntryXmlChange}
                className="w-full text-xs"
              />
            </div>
          </div>

          {/* LISTA DE PRODUTOS DA NF DE ENTRADA */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Produtos da Nota Fiscal ({entryItems.length})
              </h4>
              <button
                type="button"
                onClick={() =>
                  setEntryItems((prev) => [
                    ...prev,
                    {
                      id: `ent-it-${Date.now()}-${prev.length}`,
                      inventoryItemId: undefined,
                      sku: "",
                      ncm: "",
                      descricao: "",
                      unidade: "UN",
                      qtd: 1,
                      valorUnitario: 0,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#00D4AA]" /> Adicionar Produto
              </button>
            </div>

            <div className="space-y-2">
              {entryItems.map((it) => {
                const updateLine = (patch: Partial<EntryInvoiceLineDraft>) =>
                  setEntryItems((prev) =>
                    prev.map((row) => (row.id === it.id ? { ...row, ...patch } : row))
                  );
                const sub = (Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0);
                return (
                  <div
                    key={it.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs"
                  >
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        Puxar do Catálogo / Estoque
                      </label>
                      <select
                        value={it.inventoryItemId || ""}
                        onChange={(e) => {
                          const selected = inventory.find((inv) => inv.id === e.target.value);
                          if (selected) {
                            updateLine({
                              inventoryItemId: selected.id,
                              sku: selected.sku,
                              ncm: selected.ncm || "",
                              descricao: selected.nome,
                              unidade: selected.unidade,
                              valorUnitario: Number(selected.custoMedioUnitario) || it.valorUnitario,
                            });
                          } else {
                            updateLine({ inventoryItemId: undefined });
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                      >
                        <option value="">-- Novo produto ou digitar manual --</option>
                        {inventory.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.sku} — {inv.nome} ({inv.quantidadeAtual} {inv.unidade})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        Descrição do Produto *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Nome do produto"
                        value={it.descricao}
                        onChange={(e) => updateLine({ descricao: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>

                    <div className="sm:col-span-1">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">UN</label>
                      <input
                        type="text"
                        value={it.unidade}
                        onChange={(e) => updateLine({ unidade: e.target.value.toUpperCase() })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-bold"
                      />
                    </div>

                    <div className="sm:col-span-1">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">Qtd</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={it.qtd}
                        onChange={(e) => updateLine({ qtd: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        V. Unit. Compra (R$)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={it.valorUnitario}
                        onChange={(e) =>
                          updateLine({ valorUnitario: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-1 flex items-center justify-between gap-1 pb-1">
                      <span className="font-extrabold text-slate-900 tabular-nums text-[11px]">
                        {formatCurrency(sub)}
                      </span>
                      {entryItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEntryItems((prev) => prev.filter((row) => row.id !== it.id))
                          }
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* PAGAMENTO: BOLETO / PIX & VENCIMENTO */}
          <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-amber-950 mb-1">Forma de Pagamento *</label>
              <select
                value={entryForm.formaPagamento}
                onChange={(e) =>
                  setEntryForm({
                    ...entryForm,
                    formaPagamento: e.target.value as
                      | "Boleto Bancário"
                      | "Chave Pix"
                      | "Transferência",
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white font-bold"
              >
                <option value="Boleto Bancário">Boleto Bancário</option>
                <option value="Chave Pix">Chave Pix</option>
                <option value="Transferência">Transferência (TED / DOC)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-amber-950 mb-1">
                Linha Digitável do Boleto ou Chave Pix
              </label>
              <input
                type="text"
                placeholder="Cole aqui o código de barras do boleto ou a chave Pix..."
                value={entryForm.linhaDigitavelOuPix}
                onChange={(e) =>
                  setEntryForm({ ...entryForm, linhaDigitavelOuPix: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-amber-950 mb-1">Data de Vencimento *</label>
              <input
                type="date"
                required
                value={entryForm.dataVencimento}
                onChange={(e) => setEntryForm({ ...entryForm, dataVencimento: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white font-bold tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-amber-950 mb-1">
                Anexar Arquivo do Boleto (PDF / Imagem - Opcional)
              </label>
              <input
                type="file"
                accept=".pdf,image/*"
                onChange={(e) => setEntryBoletoFile(e.target.files?.[0] || null)}
                className="w-full text-xs"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center justify-end gap-4 pt-1">
              <div className="text-right tabular-nums">
                <span className="text-[11px] text-slate-500 block">
                  Total NF Entrada (Produtos + Frete)
                </span>
                <strong className="text-lg font-extrabold text-emerald-700">
                  {formatCurrency(entryTotalGeral)}
                </strong>
              </div>
              <button
                type="submit"
                disabled={entrySubmitting}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold cursor-pointer"
              >
                {entrySubmitting
                  ? "Processando NF + Estoque + Pagar..."
                  : "Salvar NF de Entrada (Atualizar Estoque & Contas a Pagar)"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* FORMULÁRIO 2: REGISTRO DE COMPRA, GARANTIA E NFs (COMPLETO) */}
      {formTab === "completo" && (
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
      )}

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
                .map((rec) => {
                  const isExpanded = expandedNfId === rec.id;
                  const lineItems = rec.itensEntrada?.length
                    ? rec.itensEntrada
                    : rec.itensSaida || [];
                  const hasExtraDetails =
                    lineItems.length > 0 ||
                    Boolean(rec.chaveAcessoNf) ||
                    Boolean(rec.duplicatas?.length);
                  return (
                    <Fragment key={rec.id}>
                      <tr className="hover:bg-slate-50">
                        <td className="p-3">
                          <div className="flex items-start gap-1.5">
                            {hasExtraDetails && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedNfId((prev) => (prev === rec.id ? null : rec.id))
                                }
                                title="Ver itens e chave da NF"
                                className="mt-0.5 p-0.5 rounded hover:bg-slate-200 text-slate-500 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            <div>
                              <strong className="text-slate-900 block">{rec.numeroPregao}</strong>
                              <span className="text-slate-500">{rec.orgao}</span>
                            </div>
                          </div>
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
                            {rec.serieNf ? ` S${rec.serieNf}` : ""}
                          </span>
                          <span className="block text-[11px] text-blue-600 mt-0.5 truncate max-w-[160px]">
                            {rec.nfCompraNome}
                          </span>
                          {rec.formaPagamentoCompra && (
                            <span className="block text-[10px] text-slate-600 font-semibold">
                              {rec.formaPagamentoCompra}
                              {rec.dataVencimentoCompra ? ` · Venc: ${rec.dataVencimentoCompra}` : ""}
                            </span>
                          )}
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
                            {rec.boletoPath && onDownloadStorageFile && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onDownloadStorageFile(
                                    rec.boletoPath!,
                                    rec.boletoNome || `Boleto_${rec.numeroNfCompra}.pdf`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold cursor-pointer"
                              >
                                <Download className="w-3 h-3" /> Boleto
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
                          {formatCurrency(rec.valorVenda > 0 ? rec.valorVenda : rec.valorCompra)}
                          {rec.valorVenda <= 0 && rec.valorCompra > 0 && (
                            <span className="block text-[10px] font-semibold text-slate-500">
                              Custo entrada
                            </span>
                          )}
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
                                onClick={() => setPendingDeleteRecord(rec)}
                                title="Excluir registro de NF"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && hasExtraDetails && (
                        <tr key={`${rec.id}-details`} className="bg-slate-50/80">
                          <td colSpan={6} className="p-3.5 space-y-2 text-[11px]">
                            {rec.chaveAcessoNf && (
                              <p className="font-mono text-slate-600">
                                <strong>Chave de Acesso NF-e:</strong> {rec.chaveAcessoNf}
                              </p>
                            )}
                            {lineItems.length > 0 && (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="bg-slate-100 text-slate-600">
                                    <tr>
                                      <th className="p-2">Código/SKU</th>
                                      <th className="p-2">Produto</th>
                                      <th className="p-2">NCM</th>
                                      <th className="p-2">Qtd</th>
                                      <th className="p-2 text-right">V. Unit</th>
                                      <th className="p-2 text-right">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {lineItems.map((it) => (
                                      <tr key={it.id}>
                                        <td className="p-2 font-mono">{it.sku || "-"}</td>
                                        <td className="p-2 font-semibold text-slate-800">{it.descricao}</td>
                                        <td className="p-2 font-mono">{it.ncm || "-"}</td>
                                        <td className="p-2 tabular-nums">
                                          {it.qtd} {it.unidade}
                                        </td>
                                        <td className="p-2 text-right tabular-nums">
                                          {formatCurrency(it.valorUnitario)}
                                        </td>
                                        <td className="p-2 text-right font-bold tabular-nums">
                                          {formatCurrency(it.valorTotal)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                            {rec.duplicatas && rec.duplicatas.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                <strong className="text-slate-700">Duplicatas / Parcelas:</strong>
                                {rec.duplicatas.map((dup, idx) => (
                                  <span
                                    key={`${dup.numero}-${idx}`}
                                    className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-semibold tabular-nums"
                                  >
                                    Parc. {dup.numero} • Venc: {dup.vencimento} • {formatCurrency(dup.valor)}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {pendingDeleteRecord && onDeleteFinancialRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Confirmar exclusão de registro fiscal</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Deseja excluir a NF{" "}
              <strong className="text-slate-900">
                #{pendingDeleteRecord.numeroNfCompra || pendingDeleteRecord.numeroNfVenda || pendingDeleteRecord.id}
              </strong>{" "}
              ({pendingDeleteRecord.fornecedor || pendingDeleteRecord.orgao})? Esta remoção será auditada.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteFinancialRecord(pendingDeleteRecord.id);
                  setPendingDeleteRecord(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Excluir Registro
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
