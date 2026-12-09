import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { computeWarrantyEndDate, formatCurrency } from "../data/seed";
import { formatLocalDateBR, todayLocalISO } from "../lib/dates";
import { printElementById } from "../lib/printArea";
import { getNfePrazoInfo, type EmissorNfeStatus } from "../services/emissorAdapter";
import type {
  ActiveRole,
  CompanyProfile,
  DigitalCertificateInfo,
  FinancialRecord,
  GlobalParams,
  InventoryItem,
  IssuedNfe,
  NfeItemDraft,
  ReceitaCnpjData,
  SupplierWarranty,
  Tender,
  WarrantyUnit,
} from "../types";
import { BrandLogo } from "./BrandLogo";

interface NfeBillingViewProps {
  company: CompanyProfile;
  tenders: Tender[];
  inventory?: InventoryItem[];
  financialRecords?: FinancialRecord[];
  globalParams?: GlobalParams;
  activeRole?: ActiveRole;
  certificate: DigitalCertificateInfo | null;
  issuedNfes: IssuedNfe[];
  onInspectCertificate: (
    pfxBase64: string,
    password: string,
    fileName: string
  ) => Promise<boolean>;
  onRemoveCertificate: () => Promise<void>;
  onLookupCnpj: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onIssueNfe: (nfe: IssuedNfe) => void;
  onCancelNfe: (nfeId: string, motivo?: string) => void;
  onManualChangeNfeStatus?: (
    nfeId: string,
    status: EmissorNfeStatus,
    details?: { codigoRejeicao?: string; mensagemRejeicao?: string }
  ) => void;
  onExplainRejection?: (input: {
    codigo?: string;
    mensagem: string;
    nfeNumero?: string;
    cfop?: string;
    ncm?: string;
  }) => Promise<{
    causaProvavel: string;
    camposVerificar: string[];
    passosCorrecao: string[];
  } | null>;
  onAddCorrectionLetter: (nfeId: string, texto: string) => void;
  onRegisterWarranty?: (warranty: Omit<SupplierWarranty, "id">) => void;
}

function escapeXml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function generateAccessKey(cnpj: string, numero: string, serie: string, modelo: "55" | "NFS-e"): string {
  const digits = cnpj.replace(/\D/g, "").padStart(14, "0").slice(0, 14);
  const now = new Date();
  const aamm = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const mod = modelo === "55" ? "55" : "99";
  const ser = serie.replace(/\D/g, "").padStart(3, "0").slice(0, 3);
  const num = numero.replace(/\D/g, "").padStart(9, "0").slice(0, 9);
  const rand = String(Math.floor(10000000 + Math.random() * 89999999));
  return `29${aamm}${digits}${mod}${ser}${num}1${rand}`.slice(0, 44);
}

function buildNfeXml400(nfe: Omit<IssuedNfe, "xmlContent">, company: CompanyProfile): string {
  const itemsXml = nfe.itens
    .map((it, idx) => {
      const subtotal = Math.max(0, it.qtd * it.valorUnitario - it.desconto);
      return `    <det nItem="${idx + 1}">
      <prod>
        <cProd>${escapeXml(it.codigo || String(idx + 1))}</cProd>
        <xProd>${escapeXml(it.descricao)}</xProd>
        <NCM>${escapeXml(it.ncm.replace(/\D/g, "") || "00000000")}</NCM>
        <CFOP>${escapeXml(it.cfop || nfe.cfopPrincipal)}</CFOP>
        <uCom>${escapeXml(it.unidade || "UN")}</uCom>
        <qCom>${it.qtd.toFixed(4)}</qCom>
        <vUnCom>${it.valorUnitario.toFixed(4)}</vUnCom>
        <vProd>${(it.qtd * it.valorUnitario).toFixed(2)}</vProd>
        <vDesc>${it.desconto.toFixed(2)}</vDesc>
      </prod>
      <imposto>
        <vTotTrib>${(subtotal * ((it.aliqIcms + it.aliqIpi + it.aliqPis + it.aliqCofins) / 100)).toFixed(2)}</vTotTrib>
        <ICMS><ICMSSN102><orig>0</orig><CSOSN>${escapeXml(it.cstCsosn || "102")}</CSOSN></ICMSSN102></ICMS>
        <PIS><PISAliq><CST>01</CST><vBC>${subtotal.toFixed(2)}</vBC><pPIS>${it.aliqPis.toFixed(2)}</pPIS><vPIS>${(subtotal * (it.aliqPis / 100)).toFixed(2)}</vPIS></PISAliq></PIS>
        <COFINS><COFINSAliq><CST>01</CST><vBC>${subtotal.toFixed(2)}</vBC><pCOFINS>${it.aliqCofins.toFixed(2)}</pCOFINS><vCOFINS>${(subtotal * (it.aliqCofins / 100)).toFixed(2)}</vCOFINS></COFINSAliq></COFINS>
      </imposto>
    </det>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">
  <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
    <infNFe Id="NFe${nfe.chaveAcesso}" versao="4.00">
      <ide>
        <cUF>29</cUF>
        <natOp>${escapeXml(nfe.naturezaOperacao)}</natOp>
        <mod>${nfe.modelo === "55" ? "55" : "99"}</mod>
        <serie>${escapeXml(nfe.serie)}</serie>
        <nNF>${escapeXml(nfe.numero)}</nNF>
        <dhEmi>${escapeXml(nfe.dataEmissao)}</dhEmi>
        <tpNF>1</tpNF>
        <tpAmb>${nfe.ambiente === "Produção" ? "1" : "2"}</tpAmb>
        <finNFe>${escapeXml(nfe.finalidade.slice(0, 1))}</finNFe>
      </ide>
      <emit>
        <CNPJ>${escapeXml(company.cnpj.replace(/\D/g, ""))}</CNPJ>
        <xNome>${escapeXml(company.razaoSocial)}</xNome>
        <xFant>${escapeXml(company.nomeFantasia)}</xFant>
        <IE>${escapeXml(company.ie.replace(/\D/g, ""))}</IE>
      </emit>
      <dest>
        <CNPJ>${escapeXml(nfe.destinatarioCnpj.replace(/\D/g, ""))}</CNPJ>
        <xNome>${escapeXml(nfe.destinatarioNome)}</xNome>
        <enderDest>
          <xLgr>${escapeXml(nfe.destinatarioEndereco)}</xLgr>
          <xMun>${escapeXml(nfe.destinatarioMunicipio)}</xMun>
          <UF>${escapeXml(nfe.destinatarioUf)}</UF>
          <CEP>${escapeXml(nfe.destinatarioCep.replace(/\D/g, ""))}</CEP>
        </enderDest>
        <indIEDest>${nfe.destinatarioIe ? "1" : "9"}</indIEDest>
      </dest>
${itemsXml}
      <total>
        <ICMSTot>
          <vProd>${nfe.valorProdutos.toFixed(2)}</vProd>
          <vFrete>${nfe.valorFrete.toFixed(2)}</vFrete>
          <vDesc>${nfe.valorDesconto.toFixed(2)}</vDesc>
          <vNF>${nfe.valorTotal.toFixed(2)}</vNF>
        </ICMSTot>
      </total>
      <transp>
        <modFrete>${escapeXml(nfe.modalidadeFrete.slice(0, 1))}</modFrete>
      </transp>
      <pag>
        <detPag>
          <tPag>99</tPag>
          <vPag>${nfe.valorTotal.toFixed(2)}</vPag>
        </detPag>
      </pag>
      <infAdic>
        <infCpl>${escapeXml(nfe.informacoesComplementares)}</infCpl>
      </infAdic>
    </infNFe>
  </NFe>
</nfeProc>`;
}

export function NfeBillingView({
  company,
  tenders,
  inventory = [],
  financialRecords = [],
  globalParams,
  activeRole = "admin",
  certificate,
  issuedNfes,
  onInspectCertificate,
  onRemoveCertificate,
  onLookupCnpj,
  onIssueNfe,
  onCancelNfe,
  onManualChangeNfeStatus,
  onExplainRejection,
  onAddCorrectionLetter,
  onRegisterWarranty,
}: NfeBillingViewProps) {
  // Certificate A1 state
  const [certFileName, setCertFileName] = useState("");
  const [certBase64, setCertBase64] = useState("");
  const [certPassword, setCertPassword] = useState("");
  const [certLoading, setCertLoading] = useState(false);

  // Receita Federal tester
  const [rfbQueryCnpj, setRfbQueryCnpj] = useState(company.cnpj);
  const [rfbLoading, setRfbLoading] = useState(false);
  const [rfbResult, setRfbResult] = useState<ReceitaCnpjData | null>(null);
  const [destRfbResult, setDestRfbResult] = useState<ReceitaCnpjData | null>(null);

  // Painel de Notas Faturadas filters & modals
  const [panelStatusFilter, setPanelStatusFilter] = useState<string>("TODAS");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cancelTarget, setCancelTarget] = useState<{ nfe: IssuedNfe; motivo: string; error?: string } | null>(null);
  const [rejectionModalNfe, setRejectionModalNfe] = useState<IssuedNfe | null>(null);
  const [rejCodeInput, setRejCodeInput] = useState("");
  const [rejMsgInput, setRejMsgInput] = useState("");
  const [rejAiLoading, setRejAiLoading] = useState(false);
  const [rejAiResult, setRejAiResult] = useState<{
    causaProvavel: string;
    camposVerificar: string[];
    passosCorrecao: string[];
  } | null>(null);
  const [itemMarginMap, setItemMarginMap] = useState<Record<string, number>>({});

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const prazoCancelamentoHoras = globalParams?.nfeCancelamentoPrazoHoras ?? 24;
  const canChangeManualStatus = activeRole === "admin" || activeRole === "financeiro";

  const entradaOptions = useMemo(() => {
    const rows: Array<{
      key: string;
      nfEntradaId: string;
      nfNumero: string;
      fornecedor: string;
      inventoryItemId?: string;
      codigo: string;
      descricao: string;
      ncm: string;
      unidade: string;
      qtd: number;
      custoUnitario: number;
    }> = [];
    for (const rec of financialRecords) {
      if (rec.itensEntrada && rec.itensEntrada.length > 0) {
        for (const item of rec.itensEntrada) {
          rows.push({
            key: `${rec.id}::${item.id}`,
            nfEntradaId: rec.id,
            nfNumero: rec.numeroNfCompra || "S/N",
            fornecedor: rec.fornecedor,
            inventoryItemId: item.inventoryItemId,
            codigo: item.sku || "",
            descricao: item.descricao,
            ncm: item.ncm || "48025610",
            unidade: item.unidade || "UN",
            qtd: item.qtd,
            custoUnitario: Number(item.valorUnitario) || 0,
          });
        }
      }
    }
    return rows;
  }, [financialRecords]);

  // NF-e Issuance form state
  const nextSeq = String(100 + issuedNfes.length + 1).padStart(6, "0");
  const [modelo, setModelo] = useState<"55" | "NFS-e">("55");
  const [ambiente, setAmbiente] = useState<"Homologação" | "Produção">("Homologação");
  const [serie, setSerie] = useState("1");
  const [numero, setNumero] = useState(nextSeq);
  const [finalidade, setFinalidade] = useState<
    "1 - Normal" | "2 - Complementar" | "3 - Ajuste" | "4 - Devolução"
  >("1 - Normal");
  const [naturezaOperacao, setNaturezaOperacao] = useState("Venda de Mercadoria — Licitação Pública");
  const [cfopPrincipal, setCfopPrincipal] = useState("5102");
  const [licitacaoId, setLicitacaoId] = useState("");
  const [numeroPregao, setNumeroPregao] = useState("");
  const [numeroEmpenho, setNumeroEmpenho] = useState("");
  const [destinatarioCnpj, setDestinatarioCnpj] = useState("");
  const [destinatarioNome, setDestinatarioNome] = useState("");
  const [destinatarioIe, setDestinatarioIe] = useState("ISENTO");
  const [destinatarioEndereco, setDestinatarioEndereco] = useState("");
  const [destinatarioMunicipio, setDestinatarioMunicipio] = useState("");
  const [destinatarioUf, setDestinatarioUf] = useState("BA");
  const [destinatarioCep, setDestinatarioCep] = useState("");
  const [modalidadeFrete, setModalidadeFrete] = useState("0 - Contratação do Frete por conta do Remetente (CIF)");
  const [transportadoraNome, setTransportadoraNome] = useState("");
  const [transportadoraCnpj, setTransportadoraCnpj] = useState("");
  const [volumes, setVolumes] = useState(1);
  const [pesoBrutoKg, setPesoBrutoKg] = useState(1);
  const [valorFrete, setValorFrete] = useState(0);
  const [formaPagamento, setFormaPagamento] = useState("Ordem Bancária / Empenho Público");
  const [informacoesComplementares, setInformacoesComplementares] = useState(
    `Fornecimento conforme Lei 14.133/2021 • Dados Bancários: ${company.banco} Ag ${company.agencia} C/C ${company.conta} • PIX ${company.pix}`
  );
  const [itens, setItens] = useState<NfeItemDraft[]>([
    {
      id: `nfe-it-${Date.now()}`,
      codigo: "001",
      descricao: "",
      ncm: "48025610",
      cfop: "5102",
      cstCsosn: "102",
      unidade: "UN",
      qtd: 1,
      valorUnitario: 0,
      desconto: 0,
      aliqIcms: 0,
      aliqIpi: 0,
      aliqPis: 0.65,
      aliqCofins: 3.0,
    },
  ]);

  const [destLookupLoading, setDestLookupLoading] = useState(false);
  const [previewDanfe, setPreviewDanfe] = useState<IssuedNfe | null>(null);
  const [cceTarget, setCceTarget] = useState<{ id: string; text: string } | null>(null);
  const [possuiGarantia, setPossuiGarantia] = useState(false);
  const [garantiaFornecedor, setGarantiaFornecedor] = useState("");
  const [garantiaPrazoValor, setGarantiaPrazoValor] = useState("12");
  const [garantiaPrazoUnidade, setGarantiaPrazoUnidade] = useState<WarrantyUnit>("Meses");
  const [garantiaDataInicio, setGarantiaDataInicio] = useState(() => todayLocalISO());

  const totals = useMemo(() => {
    const valorProdutos = itens.reduce((acc, it) => acc + it.qtd * it.valorUnitario, 0);
    const valorDesconto = itens.reduce((acc, it) => acc + (Number(it.desconto) || 0), 0);
    const valorImpostosEstimados = itens.reduce((acc, it) => {
      const sub = Math.max(0, it.qtd * it.valorUnitario - (Number(it.desconto) || 0));
      return acc + sub * ((it.aliqIcms + it.aliqIpi + it.aliqPis + it.aliqCofins) / 100);
    }, 0);
    const valorTotal = Math.max(0, valorProdutos - valorDesconto + (Number(valorFrete) || 0));
    return { valorProdutos, valorDesconto, valorImpostosEstimados, valorTotal };
  }, [itens, valorFrete]);

  const handleCertFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCertFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setCertBase64(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const handleCertSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!certBase64 || !certPassword) return;
    setCertLoading(true);
    try {
      const ok = await onInspectCertificate(certBase64, certPassword, certFileName || "certificado.pfx");
      if (ok) {
        setCertPassword("");
        setCertBase64("");
        setCertFileName("");
      }
    } finally {
      setCertLoading(false);
    }
  };

  const handleRfbCheck = async (cnpjToQuery: string, target: "tester" | "dest") => {
    const clean = cnpjToQuery.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    if (target === "tester") setRfbLoading(true);
    else setDestLookupLoading(true);
    try {
      const data = await onLookupCnpj(clean);
      if (data) {
        if (target === "tester") {
          setRfbResult(data);
        } else {
          setDestRfbResult(data);
          setDestinatarioCnpj(data.cnpj);
          setDestinatarioNome(data.razaoSocial || data.nomeFantasia);
          setDestinatarioEndereco(
            [data.logradouro, data.numero, data.bairro].filter(Boolean).join(", ")
          );
          setDestinatarioMunicipio(data.municipio);
          setDestinatarioUf(data.uf || "BA");
          setDestinatarioCep(data.cep);
        }
      }
    } finally {
      if (target === "tester") setRfbLoading(false);
      else setDestLookupLoading(false);
    }
  };

  const handleSelectTender = (tenderId: string) => {
    setLicitacaoId(tenderId);
    const t = tenders.find((x) => x.id === tenderId);
    if (!t) return;
    setDestinatarioNome(t.orgao);
    setNumeroPregao(t.numeroPregao);
    setNumeroEmpenho(t.empenho?.numero || "");
    setInformacoesComplementares(
      `Pregão/Dispensa: ${t.numeroPregao} • Empenho: ${t.empenho?.numero || "A definir"} • ${company.banco} Ag ${company.agencia} C/C ${company.conta} • PIX ${company.pix}`
    );
    if (t.itens.length > 0) {
      setItens(
        t.itens.map((it, idx) => ({
          id: `nfe-it-${Date.now()}-${idx}`,
          codigo: String(it.numero).padStart(3, "0"),
          descricao: it.descricao,
          ncm: "48025610",
          cfop: cfopPrincipal,
          cstCsosn: "102",
          unidade: it.unidade || "UN",
          qtd: it.qtd,
          valorUnitario: Number(it.meuLanceAtual) || Number(it.valorRef) || 0,
          desconto: 0,
          aliqIcms: 0,
          aliqIpi: 0,
          aliqPis: 0.65,
          aliqCofins: 3.0,
        }))
      );
    }
  };

  const buildDraftObject = (): IssuedNfe => {
    const chaveAcesso = generateAccessKey(company.cnpj, numero, serie, modelo);
    const base: Omit<IssuedNfe, "xmlContent"> = {
      id: `nfe-${Date.now()}`,
      numero,
      serie,
      modelo,
      ambiente,
      finalidade,
      naturezaOperacao,
      cfopPrincipal,
      dataEmissao: new Date().toISOString(),
      chaveAcesso,
      protocolo: `12926${String(Math.floor(1000000000 + Math.random() * 8999999999))}`,
      status:
        ambiente === "Homologação"
          ? "Autorizada (Homologação)"
          : "Emitida (Pronta p/ SEFAZ)",
      licitacaoId,
      numeroPregao: numeroPregao || "Avulso",
      numeroEmpenho: numeroEmpenho || "-",
      destinatarioNome,
      destinatarioCnpj,
      destinatarioIe,
      destinatarioEndereco,
      destinatarioMunicipio,
      destinatarioUf,
      destinatarioCep,
      modalidadeFrete,
      transportadoraNome,
      transportadoraCnpj,
      volumes,
      pesoBrutoKg,
      formaPagamento,
      valorProdutos: totals.valorProdutos,
      valorFrete: Number(valorFrete) || 0,
      valorDesconto: totals.valorDesconto,
      valorImpostosEstimados: totals.valorImpostosEstimados,
      valorTotal: totals.valorTotal,
      informacoesComplementares,
      itens,
    };
    return {
      ...base,
      xmlContent: buildNfeXml400(base, company),
    };
  };

  const downloadXml = (nfe: IssuedNfe) => {
    const blob = new Blob([nfe.xmlContent], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `NFe_${nfe.numero}_Serie${nfe.serie}.xml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleEmitirNfe = (e: FormEvent) => {
    e.preventDefault();
    if (!destinatarioNome.trim() || itens.length === 0) return;
    const issued = buildDraftObject();
    onIssueNfe(issued);
    if (possuiGarantia && onRegisterWarranty) {
      const prazoNum = Math.max(1, Number(garantiaPrazoValor) || 12);
      const start = garantiaDataInicio || todayLocalISO();
      const resumoItens = issued.itens
        .map((it) => `${it.qtd}x ${it.descricao}`)
        .filter(Boolean)
        .slice(0, 4)
        .join(", ");
      onRegisterWarranty({
        itemDescricao: resumoItens || `NF-e #${issued.numero}`,
        fornecedor: garantiaFornecedor.trim() || "Fornecedor / Fabricante",
        numeroNf: issued.numero,
        orgao: issued.destinatarioNome,
        numeroPregao: issued.numeroPregao,
        origemTipo: "nfe",
        origemId: issued.id,
        dataInicio: start,
        prazoValor: prazoNum,
        prazoUnidade: garantiaPrazoUnidade,
        dataFim: computeWarrantyEndDate(start, prazoNum, garantiaPrazoUnidade),
      });
    }
    setNumero(String(Number(numero.replace(/\D/g, "") || 100) + 1).padStart(6, "0"));
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
          Faturamento, Receita Federal & SEFAZ
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Certificado Digital A1, Integração Receita Federal & Emissão de NF-e
        </h1>
        <p className="text-sm text-slate-600">
          Valide seu Certificado Digital A1 (.pfx/.p12), consulte cadastros direto na Receita
          Federal e emita Notas Fiscais (NF-e 4.00 / DANFE) com vínculo automático ao faturamento.
        </p>
      </div>

      {/* CERTIFICADO DIGITAL + RECEITA FEDERAL */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* BLOCO CERTIFICADO DIGITAL A1 */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600" />
                Certificado Digital A1 (.PFX / .P12)
              </h3>
              <p className="text-xs text-slate-500">
                Valide o certificado ICP-Brasil no servidor. A senha nunca é gravada em disco.
              </p>
            </div>
            {certificate && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  certificate.valido
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-rose-100 text-rose-800"
                }`}
              >
                {certificate.valido
                  ? `Válido (${certificate.diasRestantes}d)`
                  : "Certificado Vencido"}
              </span>
            )}
          </div>

          {certificate ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-slate-900 text-sm">{certificate.titular}</strong>
                {certificate.icpBrasil && (
                  <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold text-[10px]">
                    ICP-Brasil
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 text-slate-600">
                <span>
                  <strong>CNPJ:</strong> {certificate.cnpjTitular || "No titular"}
                </span>
                <span>
                  <strong>Emissor (AC):</strong> {certificate.emissor}
                </span>
                <span>
                  <strong>Válido de:</strong>{" "}
                  {formatLocalDateBR(certificate.validadeInicio)}
                </span>
                <span>
                  <strong>Válido até:</strong>{" "}
                  {formatLocalDateBR(certificate.validadeFim)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="text-[11px] text-slate-500 truncate">
                  Arquivo: {certificate.fileName} • Série: {certificate.serialNumber}
                </span>
                <button
                  type="button"
                  onClick={() => void onRemoveCertificate()}
                  className="text-xs font-bold text-rose-700 hover:underline inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Trocar / Remover
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleCertSubmit(e)} className="space-y-3 text-xs">
              <label className="block p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-center space-y-1">
                <Upload className="w-5 h-5 text-indigo-600 mx-auto" />
                <span className="block font-bold text-slate-800">
                  {certFileName || "Clique para selecionar o arquivo .PFX ou .P12"}
                </span>
                <span className="block text-[11px] text-slate-500">
                  Certificado e-CNPJ A1 emitido por AC credenciada ICP-Brasil
                </span>
                <input
                  type="file"
                  accept=".pfx,.p12"
                  onChange={handleCertFileSelect}
                  className="hidden"
                />
              </label>

              <div className="flex gap-2">
                <input
                  type="password"
                  required
                  placeholder="Senha do Certificado A1 *"
                  value={certPassword}
                  onChange={(e) => setCertPassword(e.target.value)}
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  disabled={certLoading || !certBase64}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {certLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Validar Certificado
                </button>
              </div>
            </form>
          )}
        </div>

        {/* BLOCO INTEGRAÇÃO RECEITA FEDERAL */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Integração Receita Federal & Situação SEFAZ
              </h3>
              <p className="text-xs text-slate-500">
                Verifique CNPJ, Situação Cadastral e Simples Nacional direto na base pública da
                Receita Federal.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
              API RFB Conectada
            </span>
          </div>

          <div className="flex gap-2 text-xs">
            <input
              type="text"
              placeholder="Digite o CNPJ para validar na Receita Federal"
              value={rfbQueryCnpj}
              onChange={(e) => setRfbQueryCnpj(e.target.value)}
              className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 font-semibold tabular-nums"
            />
            <button
              type="button"
              disabled={rfbLoading}
              onClick={() => void handleRfbCheck(rfbQueryCnpj, "tester")}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5"
            >
              {rfbLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              Verificar na Receita
            </button>
          </div>

          {rfbResult ? (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                !rfbResult.situacaoCadastral.toUpperCase().includes("ATIVA")
                  ? "bg-rose-50 border-rose-300 text-rose-950"
                  : "bg-emerald-50/70 border-emerald-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-slate-900">{rfbResult.razaoSocial}</strong>
                <span
                  className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                    !rfbResult.situacaoCadastral.toUpperCase().includes("ATIVA")
                      ? "bg-rose-600 text-white"
                      : "bg-emerald-600 text-white"
                  }`}
                >
                  {rfbResult.situacaoCadastral}
                </span>
              </div>
              {!rfbResult.situacaoCadastral.toUpperCase().includes("ATIVA") && (
                <div className="p-2 rounded-lg bg-rose-100 border border-rose-300 text-rose-900 font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  Alerta Fiscal: situação cadastral diferente de ATIVA ({rfbResult.situacaoCadastral}).
                </div>
              )}
              <p className="text-slate-700">
                <strong>CNPJ:</strong> {rfbResult.cnpj} • <strong>Porte:</strong>{" "}
                {rfbResult.porte || "-"} • <strong>Simples Nacional:</strong>{" "}
                {rfbResult.simplesNacional === null
                  ? "Não informado"
                  : rfbResult.simplesNacional
                    ? "Optante (Sim)"
                    : "Não optante"}
              </p>
              <p className="text-slate-600">
                <strong>CNAE:</strong> {rfbResult.cnaePrincipal || "-"}
              </p>
              {rfbResult.socios && rfbResult.socios.length > 0 && (
                <div className="pt-1 border-t border-slate-200/70">
                  <strong className="text-slate-800 block mb-0.5">
                    Quadro Societário (QSA - {rfbResult.socios.length}):
                  </strong>
                  <div className="flex flex-wrap gap-1">
                    {rfbResult.socios.slice(0, 5).map((s, idx) => (
                      <span
                        key={`${s.nome}-${idx}`}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700"
                      >
                        {s.nome}
                        {s.qualificacao ? ` (${s.qualificacao})` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <p
                className={`text-[11px] font-semibold ${
                  !rfbResult.situacaoCadastral.toUpperCase().includes("ATIVA")
                    ? "text-rose-800"
                    : "text-emerald-800"
                }`}
              >
                Fonte: {rfbResult.fonte}
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1 text-slate-600">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Status das Integrações Fiscais
              </div>
              <p>• Consulta Cadastral CNPJ / Simples Nacional (Receita Federal): <strong>Ativa</strong></p>
              <p>• Validação de Certificado A1 (.PFX / .P12 ICP-Brasil): <strong>Ativa</strong></p>
              <p>
                • Geração NF-e XML 4.00 & DANFE: <strong>Modo local de preparação</strong> (transmissão
                direta para SEFAZ em produção requer credenciamento estadual da IE e provedor fiscal).
              </p>
            </div>
          )}
        </div>
      </div>

      {/* EMISSÃO DE NOTA FISCAL COMPLETA */}
      <form
        onSubmit={handleEmitirNfe}
        className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-600" />
              Emissão de Nota Fiscal (NF-e Modelo 55 / NFS-e)
            </h2>
            <p className="text-xs text-slate-500">
              Preencha ou importe os dados do edital, calcule tributos, visualize o DANFE, baixe o
              XML 4.00 e lance no faturamento.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPreviewDanfe(buildDraftObject())}
              className="px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Pré-visualizar DANFE
            </button>
            <button
              type="button"
              onClick={() => downloadXml(buildDraftObject())}
              className="px-3.5 py-2 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <FileCode2 className="w-3.5 h-3.5" /> Baixar XML 4.00
            </button>
          </div>
        </div>

        {/* 1. DADOS DA OPERAÇÃO E LICITAÇÃO */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">
              Importar de Licitação / Empenho
            </label>
            <select
              value={licitacaoId}
              onChange={(e) => handleSelectTender(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
            >
              <option value="">Preenchimento Manual / Avulso</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.numeroPregao} — {t.orgao}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Modelo Fiscal</label>
            <select
              value={modelo}
              onChange={(e) => setModelo(e.target.value as "55" | "NFS-e")}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
            >
              <option value="55">NF-e Modelo 55 (Mercadorias)</option>
              <option value="NFS-e">NFS-e (Serviços)</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Ambiente SEFAZ</label>
            <select
              value={ambiente}
              onChange={(e) => setAmbiente(e.target.value as "Homologação" | "Produção")}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
            >
              <option value="Homologação">2 - Homologação (Teste)</option>
              <option value="Produção">1 - Produção (Validade Jurídica)</option>
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">Número NF *</label>
            <input
              type="text"
              required
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Série</label>
            <input
              type="text"
              required
              value={serie}
              onChange={(e) => setSerie(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Finalidade</label>
            <select
              value={finalidade}
              onChange={(e) =>
                setFinalidade(
                  e.target.value as
                    | "1 - Normal"
                    | "2 - Complementar"
                    | "3 - Ajuste"
                    | "4 - Devolução"
                )
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            >
              <option value="1 - Normal">1 - NF-e Normal</option>
              <option value="2 - Complementar">2 - Complementar</option>
              <option value="3 - Ajuste">3 - Ajuste</option>
              <option value="4 - Devolução">4 - Devolução</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">CFOP Principal</label>
            <select
              value={cfopPrincipal}
              onChange={(e) => setCfopPrincipal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
            >
              <option value="5102">5102 — Venda Merc. (Dentro UF)</option>
              <option value="6102">6102 — Venda Merc. (Fora UF)</option>
              <option value="5405">5405 — Venda c/ Subst. Tributária</option>
              <option value="6108">6108 — Venda Não Contribuinte Fora UF</option>
              <option value="5949">5949 — Outra Saída / Prestação</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">Natureza da Operação *</label>
            <input
              type="text"
              required
              value={naturezaOperacao}
              onChange={(e) => setNaturezaOperacao(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Nº Pregão / Dispensa</label>
            <input
              type="text"
              value={numeroPregao}
              onChange={(e) => setNumeroPregao(e.target.value)}
              placeholder="Ex: Dispensa 042/2026"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Nº Nota de Empenho</label>
            <input
              type="text"
              value={numeroEmpenho}
              onChange={(e) => setNumeroEmpenho(e.target.value)}
              placeholder="Ex: 2026NE000189"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
        </div>

        {/* 2. DESTINATÁRIO / ÓRGÃO PÚBLICO */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Destinatário / Órgão Público
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-600 mb-1">CNPJ Destinatário *</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  placeholder="00.000.000/0001-00"
                  value={destinatarioCnpj}
                  onChange={(e) => setDestinatarioCnpj(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
                <button
                  type="button"
                  disabled={destLookupLoading}
                  onClick={() => void handleRfbCheck(destinatarioCnpj, "dest")}
                  className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold inline-flex items-center gap-1"
                  title="Buscar na Receita Federal"
                >
                  {destLookupLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  RFB
                </button>
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-600 mb-1">
                Razão Social / Órgão *
              </label>
              <input
                type="text"
                required
                placeholder="Nome do órgão ou empresa destinatária"
                value={destinatarioNome}
                onChange={(e) => setDestinatarioNome(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Inscrição Estadual</label>
              <input
                type="text"
                value={destinatarioIe}
                onChange={(e) => setDestinatarioIe(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-600 mb-1">Endereço Completo</label>
              <input
                type="text"
                value={destinatarioEndereco}
                onChange={(e) => setDestinatarioEndereco(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Município / UF</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Município"
                  value={destinatarioMunicipio}
                  onChange={(e) => setDestinatarioMunicipio(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300"
                />
                <input
                  type="text"
                  maxLength={2}
                  value={destinatarioUf}
                  onChange={(e) => setDestinatarioUf(e.target.value.toUpperCase())}
                  className="w-14 px-2 py-2 rounded-xl border border-slate-300 text-center font-bold"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">CEP</label>
              <input
                type="text"
                value={destinatarioCep}
                onChange={(e) => setDestinatarioCep(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
              />
            </div>
          </div>
          {destRfbResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                !destRfbResult.situacaoCadastral.toUpperCase().includes("ATIVA")
                  ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                  : "bg-emerald-50 border-emerald-200 text-emerald-900"
              }`}
            >
              <span>
                RFB Destinatário: <strong>{destRfbResult.razaoSocial}</strong> · Situação:{" "}
                <strong>{destRfbResult.situacaoCadastral}</strong>
              </span>
              <span className="text-[11px]">{destRfbResult.fonte}</span>
            </div>
          )}
        </div>

        {/* 3. ITENS & TRIBUTOS */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Itens da Nota Fiscal & Tributação
            </h3>
            <button
              type="button"
              onClick={() =>
                setItens((prev) => [
                  ...prev,
                  {
                    id: `nfe-it-${Date.now()}-${prev.length}`,
                    codigo: String(prev.length + 1).padStart(3, "0"),
                    descricao: "",
                    ncm: "48025610",
                    cfop: cfopPrincipal,
                    cstCsosn: "102",
                    unidade: "UN",
                    qtd: 1,
                    valorUnitario: 0,
                    desconto: 0,
                    aliqIcms: 0,
                    aliqIpi: 0,
                    aliqPis: 0.65,
                    aliqCofins: 3.0,
                  },
                ])
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar Item
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[920px]">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-2">Cód</th>
                  <th className="p-2">Descrição do Produto / Serviço *</th>
                  <th className="p-2">NCM</th>
                  <th className="p-2">CFOP</th>
                  <th className="p-2">CSOSN/CST</th>
                  <th className="p-2">UN</th>
                  <th className="p-2">Qtd</th>
                  <th className="p-2">V. Unit (R$)</th>
                  <th className="p-2">Desc (R$)</th>
                  <th className="p-2">Subtotal</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {itens.map((it) => {
                  const sub = Math.max(0, it.qtd * it.valorUnitario - (Number(it.desconto) || 0));
                  const updateIt = (patch: Partial<NfeItemDraft>) =>
                    setItens((prev) =>
                      prev.map((row) => (row.id === it.id ? { ...row, ...patch } : row))
                    );
                  const matchedInv = it.inventoryItemId
                    ? inventory.find((inv) => inv.id === it.inventoryItemId)
                    : inventory.find(
                        (inv) =>
                          (it.codigo && inv.sku.toLowerCase() === it.codigo.toLowerCase()) ||
                          (it.descricao &&
                            inv.nome.toLowerCase() === it.descricao.toLowerCase())
                      );
                  const invReserved = matchedInv
                    ? (matchedInv.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0)
                    : 0;
                  const invDisponivel = matchedInv
                    ? Math.max(0, (Number(matchedInv.quantidadeAtual) || 0) - invReserved)
                    : null;
                  const exceedsStock = invDisponivel !== null && it.qtd > invDisponivel;

                  return (
                    <tr key={it.id}>
                      <td className="p-1.5 w-16 align-top">
                        <input
                          type="text"
                          value={it.codigo}
                          onChange={(e) => updateIt({ codigo: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-300"
                        />
                      </td>
                      <td className="p-1.5 min-w-[260px] space-y-1">
                        {(inventory.length > 0 || entradaOptions.length > 0) && (
                          <select
                            value={
                              it.nfEntradaIdRef
                                ? `ent::${it.nfEntradaIdRef}::${it.descricao}`
                                : it.inventoryItemId || ""
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val.startsWith("ent::")) {
                                const foundEnt = entradaOptions.find(
                                  (opt) => `ent::${opt.nfEntradaId}::${opt.descricao}` === val
                                );
                                if (foundEnt) {
                                  const defaultMargin = itemMarginMap[it.id] ?? (globalParams?.defaultMargem ?? 25);
                                  const suggestedSale =
                                    foundEnt.custoUnitario > 0
                                      ? Number((foundEnt.custoUnitario * (1 + defaultMargin / 100)).toFixed(2))
                                      : it.valorUnitario;
                                  setItemMarginMap((m) => ({ ...m, [it.id]: defaultMargin }));
                                  updateIt({
                                    inventoryItemId: foundEnt.inventoryItemId,
                                    nfEntradaIdRef: foundEnt.nfEntradaId,
                                    nfEntradaNumeroRef: foundEnt.nfNumero,
                                    custoCompraUnitario: foundEnt.custoUnitario,
                                    fornecedorOrigem: foundEnt.fornecedor,
                                    codigo: foundEnt.codigo || it.codigo,
                                    descricao: foundEnt.descricao,
                                    ncm: foundEnt.ncm || it.ncm || "48025610",
                                    unidade: foundEnt.unidade || "UN",
                                    valorUnitario: suggestedSale,
                                  });
                                }
                                return;
                              }
                              const selected = inventory.find((inv) => inv.id === val);
                              if (selected) {
                                const custo = Number(selected.custoMedioUnitario) || 0;
                                const margin = itemMarginMap[it.id] ?? (globalParams?.defaultMargem ?? 25);
                                const suggested =
                                  Number(selected.precoBaseVenda) ||
                                  (custo > 0 ? Number((custo * (1 + margin / 100)).toFixed(2)) : it.valorUnitario);
                                updateIt({
                                  inventoryItemId: selected.id,
                                  nfEntradaIdRef: undefined,
                                  nfEntradaNumeroRef: selected.nfCompra,
                                  custoCompraUnitario: custo || undefined,
                                  fornecedorOrigem: selected.fornecedorNome,
                                  codigo: selected.sku || it.codigo,
                                  descricao: selected.nome,
                                  ncm: selected.ncm || it.ncm || "48025610",
                                  unidade: selected.unidade || "UN",
                                  valorUnitario: suggested,
                                });
                              } else {
                                updateIt({
                                  inventoryItemId: undefined,
                                  nfEntradaIdRef: undefined,
                                  nfEntradaNumeroRef: undefined,
                                  custoCompraUnitario: undefined,
                                });
                              }
                            }}
                            className="w-full px-2 py-1 rounded border border-blue-200 bg-blue-50/40 text-[11px] font-semibold text-slate-700"
                          >
                            <option value="">Puxar produto (NF Entrada ou Estoque)...</option>
                            {entradaOptions.length > 0 && (
                              <optgroup label="Itens de NFs de Entrada (Compra)">
                                {entradaOptions.map((opt) => (
                                  <option
                                    key={opt.key}
                                    value={`ent::${opt.nfEntradaId}::${opt.descricao}`}
                                  >
                                    NF #{opt.nfNumero} ({opt.fornecedor.slice(0, 16)}) — {opt.descricao} | Custo: {formatCurrency(opt.custoUnitario)}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {inventory.length > 0 && (
                              <optgroup label="Catálogo / Estoque">
                                {inventory.map((inv) => (
                                  <option key={inv.id} value={inv.id}>
                                    {inv.sku} — {inv.nome} ({inv.quantidadeAtual} {inv.unidade})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        )}
                        <input
                          type="text"
                          required
                          placeholder="Descrição do item"
                          value={it.descricao}
                          onChange={(e) => updateIt({ descricao: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-300"
                        />
                        {it.custoCompraUnitario !== undefined && it.custoCompraUnitario > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] bg-emerald-50/80 border border-emerald-200 rounded px-2 py-1">
                            <span className="font-bold text-slate-700">
                              Custo {it.nfEntradaNumeroRef ? `NF #${it.nfEntradaNumeroRef}` : "Estoque"}:{" "}
                              {formatCurrency(it.custoCompraUnitario)}
                            </span>
                            <label className="inline-flex items-center gap-1 font-bold text-emerald-800">
                              Margem %:
                              <input
                                type="number"
                                step="1"
                                value={
                                  itemMarginMap[it.id] ??
                                  Math.round(((it.valorUnitario - it.custoCompraUnitario) / it.custoCompraUnitario) * 100)
                                }
                                onChange={(e) => {
                                  const m = Number(e.target.value) || 0;
                                  setItemMarginMap((prev) => ({ ...prev, [it.id]: m }));
                                  updateIt({
                                    valorUnitario: Number((it.custoCompraUnitario! * (1 + m / 100)).toFixed(2)),
                                  });
                                }}
                                className="w-12 px-1 py-0.5 rounded border border-emerald-300 bg-white text-center tabular-nums"
                              />
                            </label>
                          </div>
                        )}
                        {matchedInv && invDisponivel !== null && (
                          <span
                            className={`block text-[10px] font-bold ${
                              exceedsStock ? "text-rose-700" : "text-emerald-700"
                            }`}
                          >
                            {exceedsStock
                              ? `⚠ Atenção: qtd (${it.qtd}) excede estoque disponível (${invDisponivel} ${matchedInv.unidade})`
                              : `✓ Estoque disponível: ${invDisponivel} ${matchedInv.unidade}`}
                          </span>
                        )}
                      </td>
                      <td className="p-1.5 w-24">
                        <input
                          type="text"
                          value={it.ncm}
                          onChange={(e) => updateIt({ ncm: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-300 tabular-nums"
                        />
                      </td>
                      <td className="p-1.5 w-20">
                        <input
                          type="text"
                          value={it.cfop}
                          onChange={(e) => updateIt({ cfop: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-300 tabular-nums"
                        />
                      </td>
                      <td className="p-1.5 w-20">
                        <input
                          type="text"
                          value={it.cstCsosn}
                          onChange={(e) => updateIt({ cstCsosn: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-300 tabular-nums"
                        />
                      </td>
                      <td className="p-1.5 w-16">
                        <input
                          type="text"
                          value={it.unidade}
                          onChange={(e) => updateIt({ unidade: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-300"
                        />
                      </td>
                      <td className="p-1.5 w-20">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={it.qtd}
                          onChange={(e) => updateIt({ qtd: Number(e.target.value) || 0 })}
                          className="w-full px-2 py-1 rounded border border-slate-300 tabular-nums"
                        />
                      </td>
                      <td className="p-1.5 w-24">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.valorUnitario}
                          onChange={(e) => updateIt({ valorUnitario: Number(e.target.value) || 0 })}
                          className="w-full px-2 py-1 rounded border border-slate-300 tabular-nums"
                        />
                      </td>
                      <td className="p-1.5 w-20">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.desconto}
                          onChange={(e) => updateIt({ desconto: Number(e.target.value) || 0 })}
                          className="w-full px-2 py-1 rounded border border-slate-300 tabular-nums"
                        />
                      </td>
                      <td className="p-1.5 font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrency(sub)}
                      </td>
                      <td className="p-1.5 text-right">
                        {itens.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItens((prev) => prev.filter((r) => r.id !== it.id))}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* 4. TRANSPORTE, PAGAMENTO & INFORMAÇÕES COMPLEMENTARES */}
        <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">Modalidade de Frete</label>
            <select
              value={modalidadeFrete}
              onChange={(e) => setModalidadeFrete(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            >
              <option value="0 - Contratação do Frete por conta do Remetente (CIF)">
                0 - Emitente (CIF)
              </option>
              <option value="1 - Contratação do Frete por conta do Destinatário (FOB)">
                1 - Destinatário (FOB)
              </option>
              <option value="9 - Sem Ocorrência de Transporte">9 - Sem Transporte</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Transportadora</label>
            <input
              type="text"
              placeholder="Nome / Correios / Próprio"
              value={transportadoraNome}
              onChange={(e) => setTransportadoraNome(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Valor do Frete (R$)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={valorFrete}
              onChange={(e) => setValorFrete(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Volumes</label>
            <input
              type="number"
              min="1"
              value={volumes}
              onChange={(e) => setVolumes(Number(e.target.value) || 1)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-600 mb-1">Peso Bruto (kg)</label>
            <input
              type="number"
              min="0"
              step="0.1"
              value={pesoBrutoKg}
              onChange={(e) => setPesoBrutoKg(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-600 mb-1">Forma de Pagamento</label>
            <select
              value={formaPagamento}
              onChange={(e) => setFormaPagamento(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            >
              <option value="Ordem Bancária / Empenho Público">
                Ordem Bancária / Empenho Público
              </option>
              <option value="PIX">PIX</option>
              <option value="Boleto Bancário">Boleto Bancário</option>
              <option value="Transferência Bancária">Transferência Bancária</option>
            </select>
          </div>

          <div className="sm:col-span-4">
            <label className="block font-bold text-slate-600 mb-1">
              Informações Complementares / Dados de Empenho & Pagamento
            </label>
            <textarea
              rows={2}
              value={informacoesComplementares}
              onChange={(e) => setInformacoesComplementares(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>

          <div className="sm:col-span-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={possuiGarantia}
                onChange={(e) => setPossuiGarantia(e.target.checked)}
                className="accent-[#0077FF]"
              />
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Possui garantia do fornecedor? (Registrar ao emitir NF-e)</span>
            </label>
            {possuiGarantia && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
                <input
                  type="text"
                  placeholder="Fornecedor responsável"
                  value={garantiaFornecedor}
                  onChange={(e) => setGarantiaFornecedor(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                />
                <input
                  type="number"
                  min="1"
                  value={garantiaPrazoValor}
                  onChange={(e) => setGarantiaPrazoValor(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                />
                <select
                  value={garantiaPrazoUnidade}
                  onChange={(e) => setGarantiaPrazoUnidade(e.target.value as WarrantyUnit)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="Meses">Meses</option>
                  <option value="Dias">Dias</option>
                </select>
                <input
                  type="date"
                  value={garantiaDataInicio}
                  onChange={(e) => setGarantiaDataInicio(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                />
              </div>
            )}
          </div>
        </div>

        {/* TOTAIS & SUBMIT */}
        <div className="p-4 rounded-2xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap gap-6 text-xs tabular-nums">
            <div>
              <span className="text-slate-400 block">Produtos</span>
              <strong className="text-sm">{formatCurrency(totals.valorProdutos)}</strong>
            </div>
            <div>
              <span className="text-slate-400 block">Frete / Desconto</span>
              <strong className="text-sm">
                +{formatCurrency(valorFrete)} / -{formatCurrency(totals.valorDesconto)}
              </strong>
            </div>
            <div>
              <span className="text-slate-400 block">Tributos Aprox. (IBPT)</span>
              <strong className="text-sm text-amber-300">
                {formatCurrency(totals.valorImpostosEstimados)}
              </strong>
            </div>
            <div>
              <span className="text-emerald-300 block">Total da Nota Fiscal</span>
              <strong className="text-lg text-emerald-400">{formatCurrency(totals.valorTotal)}</strong>
            </div>
          </div>
          <button
            type="submit"
            className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition shrink-0"
          >
            Emitir NF & Registrar no Faturamento
          </button>
        </div>
      </form>

      {/* PAINEL DE NOTAS FATURADAS (EMITIDAS) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Painel de Notas Faturadas ({issuedNfes.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Prazo de cancelamento configurado: <strong>{prazoCancelamentoHoras}h</strong> após autorização/emissão.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {["TODAS", "Autorizada", "Faturada", "Rejeitada", "Cancelada", "Pendente"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setPanelStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                  panelStatusFilter === st
                    ? "bg-[#041128] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {st === "TODAS" ? `Todas (${issuedNfes.length})` : st}
              </button>
            ))}
          </div>
        </div>

        {issuedNfes.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhuma NF-e emitida ainda nesta base. Preencha o formulário acima para gerar o XML 4.00,
            DANFE e contabilizar automaticamente no Faturamento.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[920px]">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3">NF / Série</th>
                  <th className="p-3">Destinatário & Pregão</th>
                  <th className="p-3">Chave de Acesso</th>
                  <th className="p-3 text-right">Valor Total</th>
                  <th className="p-3">Status & Prazo</th>
                  <th className="p-3 text-right">Funções Fiscais</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {issuedNfes
                  .filter((nfe) => {
                    if (panelStatusFilter === "TODAS") return true;
                    if (panelStatusFilter === "Autorizada") {
                      return nfe.status === "Autorizada" || nfe.status === "Autorizada (Homologação)";
                    }
                    if (panelStatusFilter === "Pendente") {
                      return nfe.status === "Pendente" || nfe.status === "Emitida (Pronta p/ SEFAZ)";
                    }
                    return nfe.status === panelStatusFilter;
                  })
                  .map((nfe) => {
                    const prazoInfo = getNfePrazoInfo(nfe, prazoCancelamentoHoras, nowMs);
                    const isCancelled = nfe.status === "Cancelada";
                    const isRejected = nfe.status === "Rejeitada";
                    const statusBadgeClass = isCancelled
                      ? "bg-rose-100 text-rose-800"
                      : isRejected
                        ? "bg-amber-100 text-amber-900"
                        : nfe.status === "Pendente" || nfe.status === "Emitida (Pronta p/ SEFAZ)"
                          ? "bg-slate-100 text-slate-800"
                          : "bg-emerald-100 text-emerald-800";

                    return (
                      <tr key={nfe.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold tabular-nums">
                          #{nfe.numero} <span className="text-slate-400">S{nfe.serie}</span>
                          <span className="block text-[10px] text-slate-500">{nfe.ambiente}</span>
                        </td>
                        <td className="p-3">
                          <strong className="block text-slate-900">{nfe.destinatarioNome}</strong>
                          <span className="text-slate-500">
                            {nfe.destinatarioCnpj || "-"} • {nfe.numeroPregao}
                          </span>
                          {nfe.cartaCorrecao && (
                            <span className="block text-[11px] text-indigo-700 mt-0.5">
                              CC-e: {nfe.cartaCorrecao}
                            </span>
                          )}
                          {nfe.motivoCancelamento && (
                            <span className="block text-[11px] text-rose-700 mt-0.5">
                              Motivo cancelamento: {nfe.motivoCancelamento}
                            </span>
                          )}
                          {isRejected && (nfe.codigoRejeicao || nfe.mensagemRejeicao) && (
                            <span className="block text-[11px] text-amber-800 mt-0.5 font-semibold">
                              Rejeição {nfe.codigoRejeicao ? `cStat ${nfe.codigoRejeicao}: ` : ""}
                              {nfe.mensagemRejeicao}
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-slate-600">
                          {nfe.chaveAcesso}
                        </td>
                        <td className="p-3 text-right font-extrabold text-slate-900 tabular-nums">
                          {formatCurrency(nfe.valorTotal)}
                        </td>
                        <td className="p-3 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${statusBadgeClass}`}>
                              {nfe.status}
                            </span>
                            {nfe.statusManual && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-extrabold uppercase">
                                manual
                              </span>
                            )}
                          </div>
                          {!isCancelled && (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold tabular-nums ${
                                prazoInfo.expired
                                  ? "text-slate-400"
                                  : prazoInfo.warningLessThan4h
                                    ? "text-rose-700"
                                    : "text-slate-600"
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              {prazoInfo.expired
                                ? "Prazo cancelamento expirado"
                                : prazoInfo.warningLessThan4h
                                  ? `⚠ Restam ${prazoInfo.formattedRemaining}`
                                  : `Cancela em até ${prazoInfo.formattedRemaining}`}
                            </span>
                          )}
                          {canChangeManualStatus && onManualChangeNfeStatus && !isCancelled && (
                            <select
                              value={nfe.status}
                              onChange={(e) =>
                                onManualChangeNfeStatus(nfe.id, e.target.value as EmissorNfeStatus)
                              }
                              className="block w-full mt-1 px-2 py-1 rounded border border-slate-300 bg-white text-[10px] font-bold"
                            >
                              <option value="Autorizada">Autorizada</option>
                              <option value="Faturada">Faturada</option>
                              <option value="Rejeitada">Rejeitada</option>
                              <option value="Pendente">Pendente</option>
                              <option value="Autorizada (Homologação)">Autorizada (Homologação)</option>
                              <option value="Emitida (Pronta p/ SEFAZ)">Emitida (Pronta p/ SEFAZ)</option>
                            </select>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewDanfe(nfe)}
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer"
                            >
                              DANFE
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadXml(nfe)}
                              className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-800 hover:bg-indigo-100 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3 h-3" /> XML
                            </button>
                            {isRejected && onExplainRejection && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectionModalNfe(nfe);
                                  setRejCodeInput(nfe.codigoRejeicao || "");
                                  setRejMsgInput(nfe.mensagemRejeicao || "");
                                  setRejAiResult(null);
                                }}
                                className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" /> Corrigir com IA
                              </button>
                            )}
                            {!isCancelled && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setCceTarget({ id: nfe.id, text: nfe.cartaCorrecao || "" })}
                                  className="px-2 py-1 rounded-lg bg-amber-50 text-amber-900 hover:bg-amber-100 font-bold cursor-pointer"
                                >
                                  CC-e
                                </button>
                                <button
                                  type="button"
                                  disabled={prazoInfo.expired}
                                  title={
                                    prazoInfo.expired
                                      ? `Prazo de ${prazoCancelamentoHoras}h expirado`
                                      : "Cancelar NF-e com justificativa"
                                  }
                                  onClick={() =>
                                    setCancelTarget({
                                      nfe,
                                      motivo: "",
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-45 font-bold cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL CANCELAMENTO DE NF-E COM MOTIVO (>= 15 CARACTERES) */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Cancelar NF-e #{cancelTarget.nfe.numero}
            </h3>
            <p className="text-xs text-slate-600">
              Informe o motivo legal do cancelamento (mínimo 15 caracteres). Esta justificativa ficará registrada no histórico fiscal.
            </p>
            <textarea
              rows={4}
              placeholder="Ex: Erro no preenchimento dos dados de destinatário ou desistência do pedido antes da saída."
              value={cancelTarget.motivo}
              onChange={(e) =>
                setCancelTarget({ ...cancelTarget, motivo: e.target.value, error: undefined })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            {cancelTarget.error && (
              <p className="text-xs font-bold text-rose-700">{cancelTarget.error}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  const trimmed = cancelTarget.motivo.trim();
                  if (trimmed.length < 15) {
                    setCancelTarget({
                      ...cancelTarget,
                      error: "Digite pelo menos 15 caracteres para justificar o cancelamento.",
                    });
                    return;
                  }
                  onCancelNfe(cancelTarget.nfe.id, trimmed);
                  setCancelTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar Cancelamento
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DIAGNÓSTICO DE REJEIÇÃO SEFAZ VIA IA */}
      {rejectionModalNfe && onExplainRejection && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-600" />
                Corrigir Rejeição SEFAZ — NF-e #{rejectionModalNfe.numero}
              </h3>
              <button
                type="button"
                onClick={() => setRejectionModalNfe(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Código cStat</label>
                <input
                  type="text"
                  placeholder="Ex: 539 / 215"
                  value={rejCodeInput}
                  onChange={(e) => setRejCodeInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">Mensagem de Rejeição *</label>
                <input
                  type="text"
                  placeholder="Cole a mensagem retornada pelo emissor/SEFAZ..."
                  value={rejMsgInput}
                  onChange={(e) => setRejMsgInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={rejAiLoading || !rejMsgInput.trim()}
                onClick={async () => {
                  setRejAiLoading(true);
                  try {
                    if (onManualChangeNfeStatus) {
                      onManualChangeNfeStatus(rejectionModalNfe.id, "Rejeitada", {
                        codigoRejeicao: rejCodeInput.trim(),
                        mensagemRejeicao: rejMsgInput.trim(),
                      });
                    }
                    const res = await onExplainRejection({
                      codigo: rejCodeInput.trim(),
                      mensagem: rejMsgInput.trim(),
                      nfeNumero: rejectionModalNfe.numero,
                      cfop: rejectionModalNfe.cfopPrincipal,
                      ncm: rejectionModalNfe.itens[0]?.ncm,
                    });
                    setRejAiResult(res);
                  } finally {
                    setRejAiLoading(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {rejAiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {rejAiLoading ? "Analisando..." : "Diagnosticar e Sugerir Correção"}
              </button>
            </div>
            {rejAiResult && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-2">
                <p>
                  <strong className="text-amber-950">Causa provável:</strong> {rejAiResult.causaProvavel}
                </p>
                {rejAiResult.camposVerificar.length > 0 && (
                  <div>
                    <strong className="text-amber-950 block">Campos a conferir:</strong>
                    <ul className="list-disc pl-4 space-y-0.5 text-amber-900">
                      {rejAiResult.camposVerificar.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {rejAiResult.passosCorrecao.length > 0 && (
                  <div>
                    <strong className="text-amber-950 block">Passos para corrigir e retransmitir:</strong>
                    <ol className="list-decimal pl-4 space-y-0.5 text-amber-900">
                      {rejAiResult.passosCorrecao.map((p, idx) => (
                        <li key={idx}>{p}</li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL DANFE PRÉ-VISUALIZAÇÃO / IMPRESSÃO */}
      {previewDanfe && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 no-print">
              <strong className="text-sm">DANFE — Documento Auxiliar da Nota Fiscal Eletrônica</strong>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    printElementById(
                      "printable-area",
                      `DANFE — NF-e #${previewDanfe.numero}`
                    )
                  }
                  className="px-3 py-1.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Imprimir / Salvar PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDanfe(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div id="printable-area" className="border border-slate-900 p-4 text-xs space-y-3 bg-white">
              <div className="grid grid-cols-1 md:grid-cols-12 border-b border-slate-900 pb-3 gap-3 items-center">
                <div className="md:col-span-5 md:pr-2 md:border-r border-slate-300 flex items-center gap-3">
                  <BrandLogo
                    logoUrl={company.logoUrl}
                    companyName={company.nomeFantasia || company.razaoSocial}
                    surface="light"
                    className="shrink-0"
                  />
                  <div className="min-w-0">
                    <strong className="text-xs sm:text-sm block truncate">{company.razaoSocial}</strong>
                    <span className="block">CNPJ: {company.cnpj} • IE: {company.ie}</span>
                    <span className="block text-[11px] text-slate-600">{company.endereco}</span>
                  </div>
                </div>
                <div className="col-span-2 text-center border-r border-slate-300 flex flex-col justify-center">
                  <strong className="text-base">DANFE</strong>
                  <span>NF-e Nº {previewDanfe.numero}</span>
                  <span>Série {previewDanfe.serie}</span>
                </div>
                <div className="col-span-5 pl-2">
                  <span className="text-[10px] uppercase text-slate-500 block">Chave de Acesso</span>
                  <span className="font-mono font-bold break-all">{previewDanfe.chaveAcesso}</span>
                  <span className="block text-[11px] mt-1">
                    Natureza: {previewDanfe.naturezaOperacao} ({previewDanfe.ambiente})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-b border-slate-300 pb-2">
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">Destinatário</span>
                  <strong>{previewDanfe.destinatarioNome}</strong>
                  <span className="block">
                    CNPJ: {previewDanfe.destinatarioCnpj || "-"} • IE: {previewDanfe.destinatarioIe}
                  </span>
                  <span className="block">
                    {previewDanfe.destinatarioEndereco} — {previewDanfe.destinatarioMunicipio}/
                    {previewDanfe.destinatarioUf}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">Empenho & Pagamento</span>
                  <span>Pregão: {previewDanfe.numeroPregao} • Empenho: {previewDanfe.numeroEmpenho}</span>
                  <span className="block">Pagamento: {previewDanfe.formaPagamento}</span>
                  <span className="block">Frete: {previewDanfe.modalidadeFrete}</span>
                </div>
              </div>

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-900 bg-slate-100">
                    <th className="p-1.5">Cód</th>
                    <th className="p-1.5">Descrição</th>
                    <th className="p-1.5">NCM</th>
                    <th className="p-1.5">CFOP</th>
                    <th className="p-1.5">Qtd</th>
                    <th className="p-1.5 text-right">V. Unit</th>
                    <th className="p-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {previewDanfe.itens.map((it) => (
                    <tr key={it.id} className="border-b border-slate-200">
                      <td className="p-1.5">{it.codigo}</td>
                      <td className="p-1.5">{it.descricao}</td>
                      <td className="p-1.5">{it.ncm}</td>
                      <td className="p-1.5">{it.cfop}</td>
                      <td className="p-1.5 tabular-nums">
                        {it.qtd} {it.unidade}
                      </td>
                      <td className="p-1.5 text-right tabular-nums">
                        {formatCurrency(it.valorUnitario)}
                      </td>
                      <td className="p-1.5 text-right font-bold tabular-nums">
                        {formatCurrency(Math.max(0, it.qtd * it.valorUnitario - it.desconto))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-between items-start pt-2">
                <div className="max-w-lg text-[11px] text-slate-600">
                  <strong>Informações Complementares:</strong> {previewDanfe.informacoesComplementares}
                </div>
                <div className="text-right tabular-nums">
                  <span className="block">Produtos: {formatCurrency(previewDanfe.valorProdutos)}</span>
                  <span className="block">Frete: {formatCurrency(previewDanfe.valorFrete)}</span>
                  <strong className="text-base">
                    Total NF-e: {formatCurrency(previewDanfe.valorTotal)}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CARTA DE CORREÇÃO (CC-e) */}
      {cceTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Registrar Carta de Correção Eletrônica (CC-e)
            </h3>
            <textarea
              rows={4}
              placeholder="Descreva a correção fiscal (mínimo 15 caracteres, ex: Correção de dados de transporte / endereço de entrega)."
              value={cceTarget.text}
              onChange={(e) => setCceTarget({ ...cceTarget, text: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCceTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (cceTarget.text.trim().length < 15) return;
                  onAddCorrectionLetter(cceTarget.id, cceTarget.text.trim());
                  setCceTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold"
              >
                Transmitir CC-e
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
