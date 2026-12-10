import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  BadgeDollarSign,
  Building2,
  CalendarClock,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Edit3,
  FileSpreadsheet,
  FileText,
  Landmark,
  Link2,
  Lock,
  Mail,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Target,
  Trash2,
  UploadCloud,
  Webhook,
  X,
} from "lucide-react";
import { printElementById } from "../lib/printArea";
import {
  calcularPrecificacaoItem,
  formatCurrency,
  formatShortDate,
  getPortalFeeConfig,
  getWarrantyStatus,
  valorPorExtenso,
} from "../data/seed";
import { buildEstimatedVsRealizedComparison } from "../lib/pricingEngine";
import { sumAllGuaranteesCost } from "../lib/financialGuarantees";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import { addLocalDays, diffLocalDays, todayLocalISO } from "../lib/dates";
import {
  EMPENHO_STAGES,
  buildCashflowForecasts,
  collectAllEmpenhoFlowRecords,
  computeOrganDelayStats,
  detectEmpenhoFlowAlerts,
} from "../lib/empenhoPaymentFlow";
import {
  evaluateTenderComplianceGate,
  fetchComplianceSanctionsViaApi,
  type ComplianceGateResult,
  type SanctionsCheckClientResult,
} from "../lib/habilitacaoDossier";
import type {
  ActiveRole,
  ArpContract,
  BankAccountPJ,
  BankStatementItem,
  BankWebhookConfig,
  CompanyProfile,
  ComplianceDoc,
  DigitalCertificateInfo,
  FinanceiroLancamento,
  FinanceiroLancamentoStatus,
  FinanceiroLancamentoTipo,
  FinancialGuarantee,
  FinancialRecord,
  GlobalParams,
  IssuedNfe,
  PortalFee,
  PortalFeeType,
  SupplierWarranty,
  Tender,
} from "../types";
import { BrandLogo } from "./BrandLogo";
import { ExecutiveCharts } from "./ExecutiveCharts";
import { PendingFinancialDeletionsPanel } from "./PendingFinancialDeletionsPanel";

type FinanceSubTab = "fluxo-caixa" | "banco-conciliacao" | "dre-taxas";
type ReceivableStatus = "Recebido" | "Em Atraso" | "Aguardando Órgão";
type PayableStatus = "Pago" | "Atrasado" | "Vence Hoje" | "A Vencer";

interface FinanceViewProps {
  activeRole: ActiveRole;
  company: CompanyProfile;
  tenders: Tender[];
  pendingApprovals: Tender[];
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  financialRecords: FinancialRecord[];
  financeiroLancamentos: FinanceiroLancamento[];
  bankAccounts: BankAccountPJ[];
  bankWebhookConfig: BankWebhookConfig;
  supabaseConnected: boolean;
  issuedNfes: IssuedNfe[];
  certificate: DigitalCertificateInfo | null;
  monthlyBillingGoal: number;
  monthlyProfitGoal: number;
  onUpdateBillingGoal: (goal: number) => void;
  onUpdateProfitGoal: (goal: number) => void;
  onUpdateReceivable: (
    recordId: string,
    patch: Partial<Pick<FinancialRecord, "statusRecebimento" | "dataEntregaAtesto" | "prazoPagamentoDias">>
  ) => void;
  onSaveFinanceiroLancamento: (entry: FinanceiroLancamento, isEditing: boolean) => void;
  onRequestLancamentoDeletion: (entry: FinanceiroLancamento, motivo: string) => void;
  onApproveLancamentoDeletion?: (entry: FinanceiroLancamento) => void;
  onRejectLancamentoDeletion?: (entry: FinanceiroLancamento) => void;
  currentActorId?: string;
  currentActorName?: string;
  currentActorEmail?: string;
  onSaveBankAccounts: (accounts: BankAccountPJ[]) => void;
  onSaveBankWebhookConfig: (cfg: BankWebhookConfig) => void;
  onGoToNfeBilling: () => void;
  onBatchApprove: (
    ids: string[],
    options?: {
      justificativaOverride?: string;
      gatePendencias?: Record<string, string[]>;
      cguStatus?: string;
    }
  ) => void;
  onOpenQuotation: (tenderId: string) => void;
  onOpenRejectModal: (tenderId: string) => void;
  onUpdatePortalFee: (id: string, patch: Partial<PortalFee>) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
  warranties?: SupplierWarranty[];
  onDeleteWarranty?: (id: string) => void;
  onDownloadStorageFile?: (storagePath: string, fileName?: string) => Promise<void>;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  complianceDocs?: ComplianceDoc[];
  onOpenComplianceExigencias?: (tenderId: string) => void;
  arpContracts?: ArpContract[];
  financialGuarantees?: FinancialGuarantee[];
  initialFilter?: {
    key: number;
    subTab?: FinanceSubTab;
    lancamentoFilter?: "TODOS" | "PAGAR" | "RECEBER" | "PENDENTE_CONCILIACAO" | "CONCILIADOS";
    payableFilter?: "TODOS" | PayableStatus;
    receivableFilter?: "TODOS" | ReceivableStatus;
    search?: string;
  } | null;
}

function addDaysIso(baseIso: string, days: number): string {
  return addLocalDays(baseIso, days);
}

function getTodayIso(): string {
  return todayLocalISO();
}

function getDiffDays(targetIso: string): number {
  return diffLocalDays(targetIso, todayLocalISO()) ?? 0;
}

function classifyPayableStatus(status: FinanceiroLancamentoStatus, dueIso: string): {
  label: PayableStatus;
  diffDays: number;
} {
  const diffDays = getDiffDays(dueIso);
  if (status === "Liquidado") {
    return { label: "Pago", diffDays };
  }
  if (diffDays < 0) return { label: "Atrasado", diffDays };
  if (diffDays === 0) return { label: "Vence Hoje", diffDays: 0 };
  return { label: "A Vencer", diffDays };
}

function getReceivableClassification(rec: FinancialRecord): {
  status: ReceivableStatus;
  atestoDate: string;
  dueDate: string;
  diffDays: number;
} {
  const atestoDate = (rec.dataEntregaAtesto || rec.dataRegistro || getTodayIso()).slice(0, 10);
  const prazo = Number(rec.prazoPagamentoDias ?? 30);
  const dueDate = addDaysIso(atestoDate, prazo);
  const diffDays = getDiffDays(dueDate);

  if (rec.statusRecebimento === "Pago") {
    return { status: "Recebido", atestoDate, dueDate, diffDays };
  }
  if (diffDays < 0) {
    return { status: "Em Atraso", atestoDate, dueDate, diffDays };
  }
  return { status: "Aguardando Órgão", atestoDate, dueDate, diffDays };
}

function normalizeStatementDate(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 8 && !raw.includes("/") && !raw.includes("-")) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  const br = raw.trim().match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = raw.trim().match(/^(\d{4})[/.-](\d{2})[/.-](\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return getTodayIso();
}

function parseBrOrUsAmount(raw: string): number | null {
  const cleaned = raw.replace(/R\$/gi, "").replace(/\s/g, "").trim();
  if (!cleaned) return null;
  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");
  let normalized = cleaned;
  if (hasComma && hasDot) {
    normalized =
      cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (hasComma) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  }
  const num = Number(normalized);
  return Number.isFinite(num) && num !== 0 ? num : null;
}

function parseBankStatementText(content: string, fileName: string): BankStatementItem[] {
  const items: BankStatementItem[] = [];
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".ofx") || content.includes("<STMTTRN>")) {
    const blocks = content.split(/<STMTTRN>/i).slice(1);
    blocks.forEach((rawBlock, idx) => {
      const block = rawBlock.split(/<\/STMTTRN>/i)[0] || rawBlock;
      const getTag = (tag: string) => {
        const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, "i"));
        return m ? m[1].trim() : "";
      };
      const rawAmt = getTag("TRNAMT");
      const parsedAmt = parseBrOrUsAmount(rawAmt);
      if (parsedAmt === null) return;
      const rawDate = getTag("DTPOSTED");
      const memo = getTag("MEMO") || getTag("NAME") || `Lançamento OFX #${idx + 1}`;
      const fitId = getTag("FITID") || `OFX-${idx + 1}`;
      const tipo: "credito" | "debito" = parsedAmt >= 0 ? "credito" : "debito";
      items.push({
        id: `stmt-ofx-${idx}-${Date.now()}`,
        data: normalizeStatementDate(rawDate),
        descricao: memo.slice(0, 140),
        valor: Math.abs(Number(parsedAmt.toFixed(2))),
        tipo,
        fitId: fitId.slice(0, 48),
        conciliado: false,
      });
    });
    return items;
  }

  // CSV Parser (separators ; or ,)
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return items;

  const sep = (lines[0].match(/;/g)?.length || 0) >= (lines[0].match(/,/g)?.length || 0) ? ";" : ",";
  lines.forEach((line, idx) => {
    const cols = line.split(sep).map((c) => c.replace(/^"|"$/g, "").trim());
    if (cols.length < 2) return;
    const firstLower = cols[0].toLowerCase();
    if (
      idx === 0 &&
      (firstLower.includes("data") || firstLower.includes("date") || firstLower.includes("lancamento"))
    ) {
      return;
    }

    let dateStr = getTodayIso();
    let descStr = "";
    let amtVal: number | null = null;

    for (const c of cols) {
      if (/^\d{2}[/.-]\d{2}[/.-]\d{4}$/.test(c) || /^\d{4}[/.-]\d{2}[/.-]\d{2}/.test(c)) {
        dateStr = normalizeStatementDate(c);
      } else {
        const maybeNum = parseBrOrUsAmount(c);
        if (maybeNum !== null && /^[-+]?\s*(R\$)?\s*[\d.,]+$/.test(c)) {
          amtVal = maybeNum;
        } else if (c.length > descStr.length) {
          descStr = c;
        }
      }
    }

    if (amtVal === null) return;
    items.push({
      id: `stmt-csv-${idx}-${Date.now()}`,
      data: dateStr,
      descricao: (descStr || `Movimento CSV #${idx + 1}`).slice(0, 140),
      valor: Math.abs(Number(amtVal.toFixed(2))),
      tipo: amtVal >= 0 ? "credito" : "debito",
      fitId: cols[cols.length - 1]?.slice(0, 40) || `CSV-${idx + 1}`,
      conciliado: false,
    });
  });

  return items;
}

export function FinanceView({
  activeRole,
  company,
  tenders,
  pendingApprovals,
  portalFees,
  globalParams,
  financialRecords,
  financeiroLancamentos,
  bankAccounts,
  bankWebhookConfig,
  supabaseConnected,
  issuedNfes,
  certificate,
  monthlyBillingGoal,
  monthlyProfitGoal,
  onUpdateBillingGoal,
  onUpdateProfitGoal,
  onUpdateReceivable,
  onSaveFinanceiroLancamento,
  onRequestLancamentoDeletion,
  onApproveLancamentoDeletion,
  onRejectLancamentoDeletion,
  currentActorId = "",
  currentActorName = "Administrador",
  currentActorEmail,
  onSaveBankAccounts,
  onSaveBankWebhookConfig,
  onGoToNfeBilling,
  onBatchApprove,
  onOpenQuotation,
  onOpenRejectModal,
  onUpdatePortalFee,
  onNotifyToast,
  warranties = [],
  onDeleteWarranty,
  onDownloadStorageFile,
  apiFetch,
  onOpenPriceBankLookup,
  complianceDocs = [],
  onOpenComplianceExigencias,
  arpContracts = [],
  financialGuarantees = [],
  initialFilter,
}: FinanceViewProps) {

  const [subTab, setSubTab] = useState<FinanceSubTab>(initialFilter?.subTab || "fluxo-caixa");
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);
  const [payableFilter, setPayableFilter] = useState<"TODOS" | PayableStatus>(
    initialFilter?.payableFilter || "TODOS"
  );
  const [receivableFilter, setReceivableFilter] = useState<"TODOS" | ReceivableStatus>(
    initialFilter?.receivableFilter || "TODOS"
  );
  const [warrantyFilter, setWarrantyFilter] = useState<
    "TODAS" | "Garantia Ativa" | "Vence em breve" | "Garantia Encerrada"
  >("TODAS");
  const [requestDeletionModal, setRequestDeletionModal] = useState<{
    open: boolean;
    entry: FinanceiroLancamento | null;
    motivo: string;
  }>({ open: false, entry: null, motivo: "" });
  const [pendingDeleteWarrantyId, setPendingDeleteWarrantyId] = useState<string | null>(null);
  const [complianceGateModal, setComplianceGateModal] = useState<{
    open: boolean;
    targetIds: string[];
    blockedTenders: Array<{ tender: Tender; gate: ComplianceGateResult }>;
    justificativa: string;
    checkingCgu: boolean;
    cguResult: SanctionsCheckClientResult | null;
  }>({
    open: false,
    targetIds: [],
    blockedTenders: [],
    justificativa: "",
    checkingCgu: false,
    cguResult: null,
  });

  const handleAttemptApproveTenders = (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const targets = pendingApprovals.filter((t) => ids.includes(t.id));
    const blocked: Array<{ tender: Tender; gate: ComplianceGateResult }> = [];
    for (const tender of targets) {
      const gate = evaluateTenderComplianceGate({
        tender,
        complianceDocs,
      });
      if (!gate.passed) {
        blocked.push({ tender, gate });
      }
    }
    if (blocked.length === 0) {
      onBatchApprove(ids);
      setSelectedPendingIds([]);
      return;
    }
    setComplianceGateModal({
      open: true,
      targetIds: ids,
      blockedTenders: blocked,
      justificativa: "",
      checkingCgu: false,
      cguResult: null,
    });
  };

  const [collectionModal, setCollectionModal] = useState<{
    open: boolean;
    record: FinancialRecord | null;
    text: string;
  }>({ open: false, record: null, text: "" });

  const [lancamentoFilter, setLancamentoFilter] = useState<
    "TODOS" | "PAGAR" | "RECEBER" | "PENDENTE_CONCILIACAO" | "CONCILIADOS"
  >(initialFilter?.lancamentoFilter || "TODOS");
  const [lancamentoSearch, setLancamentoSearch] = useState(initialFilter?.search || "");
  const [lancamentoAccountFilter, setLancamentoAccountFilter] = useState("TODAS");

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter.subTab) setSubTab(initialFilter.subTab);
    if (initialFilter.lancamentoFilter) setLancamentoFilter(initialFilter.lancamentoFilter);
    if (initialFilter.payableFilter) setPayableFilter(initialFilter.payableFilter);
    if (initialFilter.receivableFilter) setReceivableFilter(initialFilter.receivableFilter);
    if (initialFilter.search !== undefined) setLancamentoSearch(initialFilter.search);
  }, [initialFilter]);
  const [lancamentoModal, setLancamentoModal] = useState<{
    open: boolean;
    editingId: string | null;
    tipo: FinanceiroLancamentoTipo;
    descricao: string;
    categoria: string;
    contraparte: string;
    documentoRef: string;
    licitacaoId: string;
    dataVencimento: string;
    dataLiquidacao: string;
    valor: string;
    status: FinanceiroLancamentoStatus;
    contaBancaria: string;
    formaPagamento: string;
    linhaDigitavelOuPix: string;
    conciliadoBancario: boolean;
    dataConciliacao: string;
    extratoRef: string;
    observacao: string;
  }>({
    open: false,
    editingId: null,
    tipo: "pagar",
    descricao: "",
    categoria: "Despesa Operacional",
    contraparte: "",
    documentoRef: "",
    licitacaoId: "",
    dataVencimento: getTodayIso(),
    dataLiquidacao: "",
    valor: "",
    status: "Pendente",
    contaBancaria: bankAccounts[0]?.banco || company.banco || "Banco do Brasil (001)",
    formaPagamento: "PIX",
    linhaDigitavelOuPix: "",
    conciliadoBancario: false,
    dataConciliacao: "",
    extratoRef: "",
    observacao: "",
  });

  const [reconcileModal, setReconcileModal] = useState<{
    open: boolean;
    entry: FinanceiroLancamento | null;
    dataConciliacao: string;
    extratoRef: string;
  }>({
    open: false,
    entry: null,
    dataConciliacao: getTodayIso(),
    extratoRef: "",
  });

  // Contas Bancárias PJ state
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState({
    banco: "Banco Inter PJ",
    agencia: "0001",
    conta: "",
    chavePix: company.pix || company.cnpj || "",
    saldoInicial: "0",
    ativo: true,
  });

  // OFX/CSV Imported Statement state
  const statementInputRef = useRef<HTMLInputElement | null>(null);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [statementItems, setStatementItems] = useState<BankStatementItem[]>([]);

  // Webhook/API Bank Config draft
  const [webhookDraft, setWebhookDraft] = useState<BankWebhookConfig>(() => ({
    ...bankWebhookConfig,
    toleranciaValor:
      typeof bankWebhookConfig.toleranciaValor === "number" &&
      Number.isFinite(bankWebhookConfig.toleranciaValor)
        ? bankWebhookConfig.toleranciaValor
        : 0.05,
  }));
  const [webhookSecretConfigured, setWebhookSecretConfigured] = useState<boolean | null>(null);
  const [recentPixEvents, setRecentPixEvents] = useState<
    Array<{
      id: string;
      receivedAt: string;
      txid: string;
      endToEndId: string;
      valor: number;
      pagador: string;
      documentoRef: string;
      lancamentoId: string;
      supabaseUpdated: boolean;
      reconciliationStatus?: string;
      expectedAmount?: number;
      toleranceBrl?: number;
      duplicate?: boolean;
      supabaseMessage?: string;
    }>
  >([]);

  useEffect(() => {
    if (activeRole === "tecnico" || !apiFetch) return;
    let mounted = true;
    void apiFetch("/api/webhooks/bank-pix/status")
      .then(async (res) => {
        if (!mounted || !res.ok) return;
        const parsed = await safeParseApiResponse<{
          secretConfigured?: boolean;
          recentEvents?: typeof recentPixEvents;
        }>(res, { defaultError: "Status do webhook indisponível." });
        if (mounted) {
          setWebhookSecretConfigured(Boolean(parsed.secretConfigured));
          if (Array.isArray(parsed.recentEvents)) {
            setRecentPixEvents(parsed.recentEvents);
          }
        }
      })
      .catch(() => {
        if (mounted) setWebhookSecretConfigured(null);
      });
    return () => {
      mounted = false;
    };
  }, [activeRole, apiFetch, subTab]);

  const defaultBankName = useMemo(
    () =>
      bankAccounts.find((b) => b.ativo)?.banco ||
      bankAccounts[0]?.banco ||
      company.banco ||
      "Banco do Brasil (001)",
    [bankAccounts, company.banco]
  );

  const bankAccountsList = useMemo(() => {
    const set = new Set<string>();
    for (const acc of bankAccounts) {
      if (acc.banco) set.add(acc.banco);
    }
    if (company.banco) set.add(company.banco);
    for (const l of financeiroLancamentos) {
      if (l.contaBancaria) set.add(l.contaBancaria);
    }
    if (set.size === 0) set.add("Banco Inter PJ");
    return Array.from(set);
  }, [bankAccounts, company.banco, financeiroLancamentos]);

  // Unified Contas a Pagar = auto-pulled purchase/freight/portal fees from financialRecords + manual pagar items
  const unifiedPayables = useMemo(() => {
    const persistedById = new Map(financeiroLancamentos.map((l) => [l.id, l]));
    const autoList: Array<{ entry: FinanceiroLancamento; isAutoVirtual: boolean; empenhoLabel: string }> =
      [];

    for (const rec of financialRecords) {
      const totalCusto =
        (Number(rec.valorCompra) || 0) +
        (Number(rec.freteTotal) || 0) +
        (Number(rec.custoParticipacao) || 0);
      if (totalCusto <= 0) continue;

      const autoId = `auto-pagar-${rec.id}`;
      const persisted = persistedById.get(autoId);
      const empenhoLabel = `${rec.numeroPregao || "Licitação"}${
        rec.numeroEmpenho ? ` · NE ${rec.numeroEmpenho}` : ""
      }`;

      if (persisted) {
        if (persisted.status !== "Cancelado") {
          autoList.push({ entry: persisted, isAutoVirtual: false, empenhoLabel });
        }
      } else {
        autoList.push({
          entry: {
            id: autoId,
            tipo: "pagar",
            descricao: `NF Compra #${rec.numeroNfCompra || "-"} + Frete/Portal`,
            categoria: "Compra de Mercadoria",
            contraparte: rec.fornecedor || "Fornecedor",
            documentoRef: rec.numeroNfCompra ? `NF #${rec.numeroNfCompra}` : rec.numeroEmpenho || "",
            licitacaoId: rec.licitacaoId,
            numeroPregao: rec.numeroPregao,
            dataVencimento: addDaysIso(rec.dataRegistro || getTodayIso(), 15),
            valor: Number(totalCusto.toFixed(2)),
            status: "Pendente",
            contaBancaria: defaultBankName,
            formaPagamento: "PIX",
            conciliadoBancario: false,
            observacao: `Puxado automaticamente da NF de Compra (${rec.itensCobertos || "Mercadorias"})`,
          },
          isAutoVirtual: true,
          empenhoLabel,
        });
      }
    }

    const manualPayables = financeiroLancamentos
      .filter((l) => l.tipo === "pagar" && l.status !== "Cancelado" && !l.id.startsWith("auto-pagar-"))
      .map((l) => ({
        entry: l,
        isAutoVirtual: false,
        empenhoLabel: l.numeroPregao || l.documentoRef || "Despesa Avulsa",
      }));

    return [...manualPayables, ...autoList]
      .map((item) => {
        const cls = classifyPayableStatus(item.entry.status, item.entry.dataVencimento);
        return { ...item, payableStatus: cls.label, diffDays: cls.diffDays };
      })
      .sort((a, b) => a.entry.dataVencimento.localeCompare(b.entry.dataVencimento));
  }, [financeiroLancamentos, financialRecords, defaultBankName]);

  // Unified Contas a Receber = NF Venda (financialRecords) + standalone receber entries in financeiroLancamentos
  const receivablesWithStatus = useMemo(() => {
    return financialRecords.map((rec) => {
      const info = getReceivableClassification(rec);
      const valorBruto = Number(rec.valorVenda) || 0;
      const valorLiquidoReceber = Math.max(0, valorBruto - (Number(rec.impostosValor) || 0));
      return {
        rec,
        ...info,
        valorBruto,
        valorLiquidoReceber,
      };
    });
  }, [financialRecords]);

  const standaloneReceivables = useMemo(
    () =>
      financeiroLancamentos.filter(
        (l) => l.tipo === "receber" && l.status !== "Cancelado" && !l.id.startsWith("auto-receber-")
      ),
    [financeiroLancamentos]
  );

  const empenhoFlowForecasts = useMemo(() => {
    const records = collectAllEmpenhoFlowRecords(arpContracts);
    const organStats = computeOrganDelayStats(records);
    const forecasts = buildCashflowForecasts(records, organStats);
    const alerts = detectEmpenhoFlowAlerts(records, organStats);
    return { records, organStats, forecasts, alerts };
  }, [arpContracts]);

  // 4 Executive Cashflow KPIs
  const cashflowKpis = useMemo(() => {
    const baseBankBalance = bankAccounts
      .filter((b) => b.ativo)
      .reduce((acc, b) => acc + (Number(b.saldoInicial) || 0), 0);

    const netReconciledLancamentos = financeiroLancamentos.reduce((acc, l) => {
      if (l.status === "Cancelado") return acc;
      if (l.conciliadoBancario || l.status === "Liquidado") {
        return acc + (l.tipo === "receber" ? Number(l.valor) || 0 : -(Number(l.valor) || 0));
      }
      return acc;
    }, 0);

    const paidNfReceivables = financialRecords.reduce(
      (acc, rec) => (rec.statusRecebimento === "Pago" ? acc + (Number(rec.valorVenda) || 0) : acc),
      0
    );

    const saldoAtualConta = baseBankBalance + netReconciledLancamentos + paidNfReceivables;

    const totalReceber30d =
      receivablesWithStatus
        .filter((r) => r.status !== "Recebido" && r.diffDays <= 30)
        .reduce((acc, r) => acc + r.valorLiquidoReceber, 0) +
      standaloneReceivables
        .filter(
          (l) =>
            (l.status === "Pendente" || l.status === "Pendente de conciliação") &&
            getDiffDays(l.dataVencimento) <= 30
        )
        .reduce((acc, l) => acc + (Number(l.valor) || 0), 0);

    const totalPagar30d = unifiedPayables
      .filter((p) => p.payableStatus !== "Pago" && p.diffDays <= 30)
      .reduce((acc, p) => acc + (Number(p.entry.valor) || 0), 0);

    const projecaoCaixaLiquido = saldoAtualConta + totalReceber30d - totalPagar30d;

    return {
      saldoAtualConta,
      totalReceber30d,
      totalPagar30d,
      projecaoCaixaLiquido,
    };
  }, [
    bankAccounts,
    financeiroLancamentos,
    financialRecords,
    receivablesWithStatus,
    standaloneReceivables,
    unifiedPayables,
  ]);

  const payableStats = useMemo(() => {
    return unifiedPayables.reduce(
      (acc, p) => {
        if (p.payableStatus === "Atrasado") acc.atrasado += 1;
        else if (p.payableStatus === "Vence Hoje") acc.hoje += 1;
        else if (p.payableStatus === "A Vencer") acc.aVencer += 1;
        else acc.pago += 1;
        return acc;
      },
      { atrasado: 0, hoje: 0, aVencer: 0, pago: 0 }
    );
  }, [unifiedPayables]);

  const filteredPayables = unifiedPayables.filter(
    (p) => payableFilter === "TODOS" || p.payableStatus === payableFilter
  );

  const receivableStats = useMemo(() => {
    return receivablesWithStatus.reduce(
      (acc, row) => {
        if (row.status === "Em Atraso") {
          acc.atrasoCount += 1;
          acc.atrasoVal += row.valorBruto;
        } else if (row.status === "Aguardando Órgão") {
          acc.aguardandoCount += 1;
        } else {
          acc.recebidoCount += 1;
        }
        return acc;
      },
      { atrasoCount: 0, atrasoVal: 0, aguardandoCount: 0, recebidoCount: 0 }
    );
  }, [receivablesWithStatus]);

  const filteredReceivables = receivablesWithStatus.filter(
    (r) => receivableFilter === "TODOS" || r.status === receivableFilter
  );

  const dreSummary = useMemo(() => {
    const base = financialRecords.reduce(
      (acc, rec) => {
        const venda = Number(rec.valorVenda) || 0;
        const compra = Number(rec.valorCompra) || 0;
        const frete = Number(rec.freteTotal) || 0;
        const part = Number(rec.custoParticipacao) || 0;
        const imp = Number(rec.impostosValor) || 0;
        acc.faturamento += venda;
        acc.custoProdutos += compra + frete;
        acc.custosOperacionais += part + imp;
        acc.lucroLiquido += venda - compra - frete - part - imp;
        if (rec.statusRecebimento === "Pago") {
          acc.recebido += venda;
        } else {
          acc.aReceber += venda;
        }
        return acc;
      },
      {
        faturamento: 0,
        recebido: 0,
        aReceber: 0,
        custoProdutos: 0,
        custosOperacionais: 0,
        lucroLiquido: 0,
      }
    );
    const custosGarantias = sumAllGuaranteesCost(financialGuarantees || []);
    return {
      ...base,
      custosGarantias,
      custosOperacionais: base.custosOperacionais + custosGarantias,
      lucroLiquido: base.lucroLiquido - custosGarantias,
    };
  }, [financialRecords, financialGuarantees]);

  const estimatedVsRealized = useMemo(
    () =>
      buildEstimatedVsRealizedComparison(
        tenders,
        portalFees,
        globalParams,
        financialRecords,
        issuedNfes,
        financialGuarantees || []
      ),
    [tenders, portalFees, globalParams, financialRecords, issuedNfes, financialGuarantees]
  );

  const lancamentosStats = useMemo(() => {
    return financeiroLancamentos.reduce(
      (acc, l) => {
        const val = Number(l.valor) || 0;
        if (l.status !== "Cancelado") {
          if (l.tipo === "pagar") {
            if (l.status === "Pendente" || l.status === "Pendente de conciliação") {
              acc.pagarAberto += val;
            }
            if (l.conciliadoBancario) acc.saldoConciliado -= val;
          } else {
            if (l.status === "Pendente" || l.status === "Pendente de conciliação") {
              acc.receberAberto += val;
            }
            if (l.conciliadoBancario) acc.saldoConciliado += val;
          }
          if (l.conciliadoBancario) {
            acc.conciliadosCount += 1;
          } else {
            acc.pendentesConciliacaoCount += 1;
            acc.pendentesConciliacaoVal += val;
          }
        }
        return acc;
      },
      {
        pagarAberto: 0,
        receberAberto: 0,
        saldoConciliado: 0,
        conciliadosCount: 0,
        pendentesConciliacaoCount: 0,
        pendentesConciliacaoVal: 0,
      }
    );
  }, [financeiroLancamentos]);

  const filteredLancamentos = useMemo(() => {
    const q = lancamentoSearch.trim().toLowerCase();
    return financeiroLancamentos.filter((l) => {
      if (lancamentoFilter === "PAGAR" && l.tipo !== "pagar") return false;
      if (lancamentoFilter === "RECEBER" && l.tipo !== "receber") return false;
      if (
        lancamentoFilter === "PENDENTE_CONCILIACAO" &&
        (l.conciliadoBancario || l.status === "Cancelado")
      ) {
        return false;
      }
      if (lancamentoFilter === "CONCILIADOS" && !l.conciliadoBancario) return false;
      if (lancamentoAccountFilter !== "TODAS" && l.contaBancaria !== lancamentoAccountFilter) {
        return false;
      }
      if (!q) return true;
      const text = `${l.descricao} ${l.contraparte} ${l.documentoRef} ${l.categoria} ${
        l.numeroPregao || ""
      } ${l.extratoRef || ""}`.toLowerCase();
      return text.includes(q);
    });
  }, [financeiroLancamentos, lancamentoFilter, lancamentoSearch, lancamentoAccountFilter]);

  const buildCollectionText = (rec: FinancialRecord, atestoDate: string, dueDate: string) => {
    const hoje = new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
    const valor = Number(rec.valorVenda) || 0;
    const neNum = rec.numeroEmpenho || "Não informado";
    const nfNum = rec.numeroNfVenda || "Pendente";
    const mainBank = bankAccounts[0];

    return (
      `ASSUNTO: Solicitação de Previsão / Regularização de Pagamento — NF nº ${nfNum} | Empenho ${neNum}\n\n` +
      `AO SETOR FINANCEIRO / TESOURARIA DO(A) ${rec.orgao.toUpperCase()}\n` +
      `Ref.: ${rec.numeroPregao}\n` +
      `Nota de Empenho nº: ${neNum}\n` +
      `Nota Fiscal de Venda nº: ${nfNum}\n\n` +
      `Prezados(as) Senhores(as),\n\n` +
      `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj}, vem, respeitosamente, perante este nobre Órgão, informar que cumpriu integralmente o fornecimento referente à Nota de Empenho nº ${neNum} (${rec.numeroPregao}), com entrega devidamente realizada e atestada em ${formatShortDate(
        atestoDate
      )}, conforme Nota Fiscal nº ${nfNum}, no valor de ${formatCurrency(valor)} (${valorPorExtenso(
        valor
      )}).\n\n` +
      `Considerando o prazo legal de liquidação e pagamento previsto no contrato/edital (vencimento estimado em ${formatShortDate(
        dueDate
      )}, nos termos do art. 141 da Lei nº 14.133/2021), solicitamos a gentileza de verificar o andamento da Ordem Bancária / liquidação do referido crédito e nos informar a previsão de pagamento.\n\n` +
      `Para agilidade, seguem nossos dados bancários para crédito:\n` +
      `• Favorecido: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n` +
      `• Banco: ${mainBank?.banco || company.banco} | Agência: ${
        mainBank?.agencia || company.agencia
      } | Conta Corrente: ${mainBank?.conta || company.conta}\n` +
      `• Chave PIX: ${mainBank?.chavePix || company.pix}\n\n` +
      `Permanecemos à inteira disposição para enviar quaisquer certidões atualizadas ou esclarecimentos necessários.\n\n` +
      `Atenciosamente,\n\n` +
      `${hoje}.\n` +
      `${company.representante} — ${company.cargoRepresentante}\n` +
      `${company.razaoSocial} | Tel: ${company.telefone} | E-mail: ${company.email}`
    );
  };

  const openNewLancamentoModal = (
    defaultTipo: FinanceiroLancamentoTipo = "pagar",
    preset?: { descricao: string; categoria: string; contraparte?: string }
  ) => {
    setLancamentoModal({
      open: true,
      editingId: null,
      tipo: defaultTipo,
      descricao: preset?.descricao || "",
      categoria:
        preset?.categoria ||
        (defaultTipo === "pagar" ? "Despesa Operacional" : "Recebimento Órgão Público"),
      contraparte: preset?.contraparte || "",
      documentoRef: "",
      licitacaoId: "",
      dataVencimento: getTodayIso(),
      dataLiquidacao: "",
      valor: "",
      status: "Pendente",
      contaBancaria: defaultBankName,
      formaPagamento: "PIX",
      linhaDigitavelOuPix: "",
      conciliadoBancario: false,
      dataConciliacao: "",
      extratoRef: "",
      observacao: "",
    });
  };

  const openEditLancamentoModal = (entry: FinanceiroLancamento) => {
    setLancamentoModal({
      open: true,
      editingId: entry.id,
      tipo: entry.tipo,
      descricao: entry.descricao,
      categoria: entry.categoria,
      contraparte: entry.contraparte,
      documentoRef: entry.documentoRef,
      licitacaoId: entry.licitacaoId || "",
      dataVencimento: entry.dataVencimento,
      dataLiquidacao: entry.dataLiquidacao || "",
      valor: String(entry.valor || ""),
      status: entry.status,
      contaBancaria: entry.contaBancaria,
      formaPagamento: entry.formaPagamento,
      linhaDigitavelOuPix: entry.linhaDigitavelOuPix || "",
      conciliadoBancario: entry.conciliadoBancario,
      dataConciliacao: entry.dataConciliacao || "",
      extratoRef: entry.extratoRef || "",
      observacao: entry.observacao || "",
    });
  };

  const handleSubmitLancamento = (e: FormEvent) => {
    e.preventDefault();
    const numericValor = Number(lancamentoModal.valor.replace(",", "."));
    if (!lancamentoModal.descricao.trim()) {
      onNotifyToast("Informe a descrição do lançamento financeiro.", "error");
      return;
    }
    if (!Number.isFinite(numericValor) || numericValor <= 0) {
      onNotifyToast("Informe um valor maior que zero.", "error");
      return;
    }

    const linkedTender = lancamentoModal.licitacaoId
      ? tenders.find((t) => t.id === lancamentoModal.licitacaoId)
      : undefined;

    const todayIso = getTodayIso();
    const isEditing = Boolean(lancamentoModal.editingId);
    const entry: FinanceiroLancamento = {
      id: lancamentoModal.editingId || `lanc-${Date.now()}`,
      tipo: lancamentoModal.tipo,
      descricao: lancamentoModal.descricao.trim(),
      categoria: lancamentoModal.categoria,
      contraparte: lancamentoModal.contraparte.trim() || "Não especificado",
      documentoRef: lancamentoModal.documentoRef.trim(),
      licitacaoId: linkedTender?.id,
      numeroPregao: linkedTender?.numeroPregao,
      dataVencimento: lancamentoModal.dataVencimento || todayIso,
      dataLiquidacao:
        lancamentoModal.status === "Liquidado"
          ? lancamentoModal.dataLiquidacao || todayIso
          : undefined,
      valor: Number(numericValor.toFixed(2)),
      status: lancamentoModal.status,
      contaBancaria: lancamentoModal.contaBancaria || defaultBankName,
      formaPagamento: lancamentoModal.formaPagamento || "PIX",
      linhaDigitavelOuPix: lancamentoModal.linhaDigitavelOuPix.trim() || undefined,
      conciliadoBancario: lancamentoModal.conciliadoBancario,
      dataConciliacao: lancamentoModal.conciliadoBancario
        ? lancamentoModal.dataConciliacao || todayIso
        : undefined,
      extratoRef: lancamentoModal.conciliadoBancario
        ? lancamentoModal.extratoRef.trim() || undefined
        : undefined,
      observacao: lancamentoModal.observacao.trim() || undefined,
      atualizadoEm: new Date().toISOString(),
    };

    onSaveFinanceiroLancamento(entry, isEditing);
    setLancamentoModal((prev) => ({ ...prev, open: false }));
  };

  const handleImportStatementFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) {
        onNotifyToast("Arquivo muito grande (máx. 3 MB).", "error");
        return;
      }
      const text = await file.text();
      const parsed = parseBankStatementText(text, file.name);
      if (parsed.length === 0) {
        onNotifyToast(
          "Nenhuma transação encontrada no arquivo. Confira se é OFX ou CSV com Data;Descrição;Valor.",
          "error"
        );
        return;
      }
      setImportedFileName(file.name);
      setStatementItems(parsed);
      onNotifyToast(`${parsed.length} lançamento(s) lido(s) de "${file.name}"!`);
    } catch {
      onNotifyToast("Não foi possível ler o arquivo de extrato bancário.", "error");
    } finally {
      if (e.target) e.target.value = "";
    }
  };

  const findCandidateForStatement = (stmt: BankStatementItem): FinanceiroLancamento | null => {
    const targetTipo: FinanceiroLancamentoTipo = stmt.tipo === "credito" ? "receber" : "pagar";
    const candidates = financeiroLancamentos.filter(
      (l) => l.status !== "Cancelado" && !l.conciliadoBancario && l.tipo === targetTipo
    );
    const exactAmt = candidates.find((l) => Math.abs((Number(l.valor) || 0) - stmt.valor) <= 1.0);
    if (exactAmt) return exactAmt;
    return null;
  };

  const handleReconcileStatementItem = (stmt: BankStatementItem, matched: FinanceiroLancamento | null) => {
    if (matched) {
      onSaveFinanceiroLancamento(
        {
          ...matched,
          status: "Liquidado",
          dataLiquidacao: matched.dataLiquidacao || stmt.data,
          conciliadoBancario: true,
          dataConciliacao: stmt.data,
          extratoRef: stmt.fitId || stmt.descricao.slice(0, 32),
          atualizadoEm: new Date().toISOString(),
        },
        true
      );
      setStatementItems((prev) =>
        prev.map((s) =>
          s.id === stmt.id ? { ...s, matchedLancamentoId: matched.id, conciliado: true } : s
        )
      );
      onNotifyToast(`Conciliado com "${matched.descricao}" em 1 clique!`);
      return;
    }

    const mappedTipo: FinanceiroLancamentoTipo = stmt.tipo === "credito" ? "receber" : "pagar";
    const newEntry: FinanceiroLancamento = {
      id: `lanc-ext-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      tipo: mappedTipo,
      descricao: stmt.descricao,
      categoria: mappedTipo === "receber" ? "Recebimento Órgão Público" : "Despesa Operacional",
      contraparte: "Extrato Bancário Importado",
      documentoRef: stmt.fitId || "",
      dataVencimento: stmt.data,
      dataLiquidacao: stmt.data,
      valor: stmt.valor,
      status: "Liquidado",
      contaBancaria: defaultBankName,
      formaPagamento: "PIX",
      conciliadoBancario: true,
      dataConciliacao: stmt.data,
      extratoRef: stmt.fitId || stmt.descricao.slice(0, 32),
      observacao: `Importado via extrato ${importedFileName || "OFX/CSV"}`,
      atualizadoEm: new Date().toISOString(),
    };
    onSaveFinanceiroLancamento(newEntry, false);
    setStatementItems((prev) =>
      prev.map((s) =>
        s.id === stmt.id ? { ...s, matchedLancamentoId: newEntry.id, conciliado: true } : s
      )
    );
  };

  const handleSaveBankForm = (e: FormEvent) => {
    e.preventDefault();
    if (!bankForm.banco.trim() || !bankForm.conta.trim()) {
      onNotifyToast("Informe o nome do banco e o número da conta.", "error");
      return;
    }
    const saldoNum = Number(String(bankForm.saldoInicial).replace(",", ".")) || 0;
    let next: BankAccountPJ[];
    if (editingBankId) {
      next = bankAccounts.map((b) =>
        b.id === editingBankId
          ? {
              ...b,
              banco: bankForm.banco.trim(),
              agencia: bankForm.agencia.trim() || "0001",
              conta: bankForm.conta.trim(),
              chavePix: bankForm.chavePix.trim(),
              saldoInicial: saldoNum,
              ativo: bankForm.ativo,
            }
          : b
      );
    } else {
      next = [
        ...bankAccounts,
        {
          id: `bank-${Date.now()}`,
          banco: bankForm.banco.trim(),
          agencia: bankForm.agencia.trim() || "0001",
          conta: bankForm.conta.trim(),
          chavePix: bankForm.chavePix.trim(),
          saldoInicial: saldoNum,
          ativo: bankForm.ativo,
        },
      ];
    }
    onSaveBankAccounts(next);
    setBankModalOpen(false);
    setEditingBankId(null);
  };

  const goalPercent =
    monthlyBillingGoal > 0
      ? Math.min(100, Math.round((dreSummary.faturamento / monthlyBillingGoal) * 100))
      : 0;
  const profitGoalPercent =
    monthlyProfitGoal > 0
      ? Math.min(100, Math.round((Math.max(0, dreSummary.lucroLiquido) / monthlyProfitGoal) * 100))
      : 0;

  const webhookEndpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/webhooks/bank-pix`
      : "/api/webhooks/bank-pix";
  const resolveWebhookDisplayUrl = (saved?: string) => {
    const clean = String(saved || "").trim();
    if (
      !clean ||
      clean.includes("seu-dominio.nexlic.app") ||
      clean.endsWith("/api/webhooks/banco-pj") ||
      clean.includes(".vercel.app")
    ) {
      return webhookEndpointUrl;
    }
    return clean;
  };

  // RBAC guard: Técnico cannot view or operate Financeiro
  if (activeRole === "tecnico") {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 max-w-xl mx-auto mt-8">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Acesso Restrito ao Financeiro</h2>
        <p className="text-xs text-slate-600">
          O módulo de Fluxo de Caixa, Contas a Pagar/Receber e Conciliação Bancária é exclusivo para
          os perfis <strong>Administrador</strong> e <strong>Gestor Financeiro</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* CABEÇALHO + SUB-ABAS */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
              Financeiro, Fluxo de Caixa & Conta PJ
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                supabaseConnected
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}
            >
              <Cloud className="w-3 h-3" />
              {supabaseConnected
                ? "Tempo Real • financeiro_lancamentos"
                : "Modo Local (Pronto p/ Supabase)"}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Painel Financeiro, Contas a Pagar/Receber & Integração Bancária
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPriceBankLookup && (
            <button
              type="button"
              onClick={() => onOpenPriceBankLookup("")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs cursor-pointer transition"
            >
              <Database className="w-4 h-4 text-[#0077FF]" />
              Consultar Banco de Preços
            </button>
          )}
          <button
            type="button"
            onClick={onGoToNfeBilling}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs shrink-0 cursor-pointer transition"
          >
            <FileText className="w-4 h-4" />
            Emitir NF-e / Certificado Digital
          </button>
        </div>
      </div>

      {/* NAVEGAÇÃO DAS 3 SUB-ABAS */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-wrap gap-1.5">
        {(
          [
            {
              id: "fluxo-caixa",
              label: "Contas a Pagar & Receber (Fluxo de Caixa)",
              icon: BadgeDollarSign,
            },
            {
              id: "banco-conciliacao",
              label: "Integração Bancária & Conciliação",
              icon: Landmark,
            },
            {
              id: "dre-taxas",
              label: "Metas, Aprovações, DRE & Taxas",
              icon: Target,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`flex-1 min-w-[210px] px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                active
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? "text-[#00D4AA]" : "text-slate-400"}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* PAINEL DE SOLICITAÇÕES DE EXCLUSÃO FINANCEIRA PENDENTES (DUPLA APROVAÇÃO) */}
      <PendingFinancialDeletionsPanel
        entries={financeiroLancamentos}
        activeRole={activeRole}
        currentActorId={currentActorId}
        currentActorName={currentActorName}
        currentActorEmail={currentActorEmail}
        onApproveDeletion={onApproveLancamentoDeletion}
        onRejectDeletion={onRejectLancamentoDeletion}
      />

      {/* ===================================================================== */}
      {/* SUB-ABA 1: CONTAS A PAGAR & RECEBER (FLUXO DE CAIXA)                  */}
      {/* ===================================================================== */}
      {subTab === "fluxo-caixa" && (
        <div className="space-y-6">
          {/* 4 CARDS EXECUTIVOS DO TOPO */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-[#0077FF]" /> Saldo Atual em Conta
              </span>
              <p
                className={`text-2xl font-extrabold mt-1.5 ${
                  cashflowKpis.saldoAtualConta >= 0 ? "text-[#041128]" : "text-rose-700"
                }`}
              >
                {formatCurrency(cashflowKpis.saldoAtualConta)}
              </p>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {bankAccounts.filter((b) => b.ativo).length} conta(s) PJ ativa(s) + liquidados
              </span>
            </div>

            <div className="bg-emerald-50/70 p-5 rounded-2xl border border-emerald-200 shadow-xs">
              <span className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                <ArrowDownCircle className="w-4 h-4 text-emerald-600" /> Total a Receber (30 dias)
              </span>
              <p className="text-2xl font-extrabold text-emerald-700 mt-1.5">
                {formatCurrency(cashflowKpis.totalReceber30d)}
              </p>
              <span className="text-[11px] text-emerald-800 block mt-0.5">
                NFs de Saída / Empenhos em até 30d
              </span>
            </div>

            <div className="bg-rose-50/70 p-5 rounded-2xl border border-rose-200 shadow-xs">
              <span className="text-xs font-semibold text-rose-900 flex items-center gap-1.5">
                <ArrowUpCircle className="w-4 h-4 text-rose-600" /> Total a Pagar (30 dias)
              </span>
              <p className="text-2xl font-extrabold text-rose-700 mt-1.5">
                {formatCurrency(cashflowKpis.totalPagar30d)}
              </p>
              <span className="text-[11px] text-rose-800 block mt-0.5">
                Fornecedores, fretes, taxas e despesas
              </span>
            </div>

            <div
              className={`p-5 rounded-2xl border shadow-xs ${
                cashflowKpis.projecaoCaixaLiquido >= 0
                  ? "bg-[#041128] text-white border-[#122B59]"
                  : "bg-rose-950 text-white border-rose-800"
              }`}
            >
              <span className="text-xs font-semibold text-[#00D4AA] block">
                Projeção de Caixa Líquido
              </span>
              <p className="text-2xl font-extrabold mt-1.5">
                {formatCurrency(cashflowKpis.projecaoCaixaLiquido)}
              </p>
              <span className="text-[11px] text-slate-300 block mt-0.5">
                Saldo + A Receber (30d) − A Pagar (30d)
              </span>
            </div>
          </div>

          {/* 4 GRÁFICOS SVG EXECUTIVOS */}
          <ExecutiveCharts
            lancamentos={financeiroLancamentos}
            financialRecords={financialRecords}
            tenders={tenders}
            saldoAtualCaixa={cashflowKpis.saldoAtualConta}
          />

          {/* PREVISÃO DE RECEBIMENTO: CONTRATO VS. HISTÓRICO REAL DO ÓRGÃO (MEDIANA) */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CalendarClock className="w-5 h-5 text-[#0077FF]" />
                  Previsão de Recebimento de Empenhos: Pelo Contrato vs. Pelo Histórico (Mediana)
                </h2>
                <p className="text-xs text-slate-500">
                  Compara o vencimento contratual após o atesto com o comportamento real mediano de pagamento de cada órgão público.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                <span className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-[#005FCC] font-bold">
                  Pelo Contrato:{" "}
                  {formatCurrency(
                    empenhoFlowForecasts.forecasts.reduce((acc, f) => acc + f.valorEmpenhado, 0)
                  )}
                </span>
                <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                  Órgãos c/ histórico:{" "}
                  {Object.keys(empenhoFlowForecasts.organStats).length}
                </span>
              </div>
            </div>

            {empenhoFlowForecasts.alerts.length > 0 && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5 text-xs text-rose-900">
                <strong className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  Alertas da Esteira de Empenho ({empenhoFlowForecasts.alerts.length})
                </strong>
                <ul className="space-y-0.5 list-disc list-inside text-[11px]">
                  {empenhoFlowForecasts.alerts.slice(0, 5).map((al) => (
                    <li key={al.id}>
                      <strong>{al.titulo}:</strong> {al.mensagem}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {empenhoFlowForecasts.forecasts.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nenhum empenho em aberto na esteira de 5 etapas. Cadastre o fluxo na aba &quot;Atas &amp; Contratos&quot; para acompanhar a projeção lado a lado.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs min-w-[880px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                    <tr>
                      <th className="p-3 font-bold">Empenho / Órgão</th>
                      <th className="p-3 font-bold">Etapa Atual</th>
                      <th className="p-3 font-bold text-right">Valor Empenhado</th>
                      <th className="p-3 font-bold">Pelo Contrato</th>
                      <th className="p-3 font-bold">Pelo Histórico (Mediana)</th>
                      <th className="p-3 font-bold text-center">Desvio Real</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {empenhoFlowForecasts.forecasts.map((row) => {
                      const stageLabel =
                        EMPENHO_STAGES.find((s) => s.key === row.etapaAtual)?.label || row.etapaAtual;
                      return (
                        <tr key={row.empenhoId} className="hover:bg-slate-50/80">
                          <td className="p-3">
                            <strong className="text-slate-900 block">NE {row.numeroEmpenho}</strong>
                            <span className="text-[11px] text-slate-500">{row.orgao}</span>
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-bold text-slate-700 text-[11px]">
                              {stageLabel}
                            </span>
                          </td>
                          <td className="p-3 text-right font-extrabold text-emerald-700">
                            {formatCurrency(row.valorEmpenhado)}
                          </td>
                          <td className="p-3">
                            <strong className="text-slate-900 block">
                              {formatShortDate(row.previsaoContratoData)}
                            </strong>
                            <span className="text-[10px] text-slate-500">
                              +{row.prazoContratoDias}d pós-atesto
                            </span>
                          </td>
                          <td className="p-3">
                            <strong
                              className={`block ${
                                row.atrasadoPeloHistorico
                                  ? "text-rose-700"
                                  : row.diferencaDias > 0
                                    ? "text-amber-700"
                                    : "text-emerald-700"
                              }`}
                            >
                              {formatShortDate(row.previsaoHistoricoData)}
                            </strong>
                            <span className="text-[10px] text-slate-500">
                              {row.medianaOrgaoDias !== null
                                ? `Mediana ${row.medianaOrgaoDias}d pós-atesto`
                                : "Sem histórico prévio (usa contrato)"}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            {row.diferencaDias === 0 ? (
                              <span className="text-slate-500 font-semibold">0d</span>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                  row.diferencaDias > 0
                                    ? "bg-amber-100 text-amber-900"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {row.diferencaDias > 0
                                  ? `+${row.diferencaDias}d atraso hist.`
                                  : `${row.diferencaDias}d antes`}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* PAINEL 1: CONTAS A PAGAR */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ArrowUpCircle className="w-5 h-5 text-rose-600" />
                  Contas a Pagar (Fornecedores, Fretes, Taxas & Despesas Avulsas)
                </h2>
                <p className="text-xs text-slate-500">
                  Puxa automaticamente custos de NFs de compra, fretes e taxas de portais das
                  licitações, além de despesas avulsas (contador, certificado digital, DAS).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewLancamentoModal("pagar")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer transition"
                >
                  <Plus className="w-4 h-4" />+ Lançar Despesa Avulsa
                </button>
              </div>
            </div>

            {/* ATALHOS RÁPIDOS DE DESPESAS AVULSAS + FILTROS */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(
                  [
                    { id: "TODOS", label: `Todas (${unifiedPayables.length})` },
                    { id: "Atrasado", label: `Atrasado (${payableStats.atrasado})` },
                    { id: "Vence Hoje", label: `Vence Hoje (${payableStats.hoje})` },
                    { id: "A Vencer", label: `A Vencer (${payableStats.aVencer})` },
                    { id: "Pago", label: `Pago (${payableStats.pago})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPayableFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                      payableFilter === tab.id
                        ? "bg-[#041128] text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-400 font-bold">Rápido:</span>
                {[
                  { label: "Contador", cat: "Despesa Operacional", desc: "Honorários Contabilidade" },
                  { label: "Certificado A1", cat: "Despesa Operacional", desc: "Renovação Certificado Digital A1" },
                  { label: "DAS / Impostos", cat: "Imposto / DAS", desc: "Guia DAS Simples Nacional" },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() =>
                      openNewLancamentoModal("pagar", {
                        descricao: q.desc,
                        categoria: q.cat,
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    + {q.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs min-w-[920px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="p-3.5 font-bold">Vencimento</th>
                    <th className="p-3.5 font-bold">Credor / Fornecedor</th>
                    <th className="p-3.5 font-bold">Edital / Empenho Vinculado</th>
                    <th className="p-3.5 font-bold text-right">Valor (R$)</th>
                    <th className="p-3.5 font-bold">Forma de Pagamento</th>
                    <th className="p-3.5 font-bold">Status</th>
                    <th className="p-3.5 font-bold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayables.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Nenhuma conta a pagar neste filtro.
                      </td>
                    </tr>
                  ) : (
                    filteredPayables.map(({ entry, isAutoVirtual, empenhoLabel, payableStatus }) => {
                      const badgeCls =
                        payableStatus === "Pago"
                          ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                          : payableStatus === "Atrasado"
                            ? "bg-rose-100 text-rose-800 border-rose-300"
                            : payableStatus === "Vence Hoje"
                              ? "bg-amber-100 text-amber-900 border-amber-300"
                              : "bg-sky-50 text-sky-800 border-sky-200";

                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/80 align-middle">
                          <td className="p-3.5 tabular-nums font-bold text-slate-800 whitespace-nowrap">
                            {formatShortDate(entry.dataVencimento)}
                            {entry.dataLiquidacao && (
                              <span className="block text-[10px] font-semibold text-emerald-700">
                                Pago em {formatShortDate(entry.dataLiquidacao)}
                              </span>
                            )}
                          </td>
                          <td className="p-3.5">
                            <strong className="text-slate-900 block">{entry.contraparte}</strong>
                            <span className="text-[11px] text-slate-500">{entry.descricao}</span>
                          </td>
                          <td className="p-3.5">
                            <span className="font-semibold text-slate-700 block">
                              {empenhoLabel}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {entry.categoria}
                              {isAutoVirtual ? " • Puxado da NF" : ""}
                            </span>
                          </td>
                          <td className="p-3.5 text-right tabular-nums">
                            <strong className="text-sm font-extrabold text-rose-700">
                              {formatCurrency(entry.valor)}
                            </strong>
                          </td>
                          <td className="p-3.5 space-y-1">
                            <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[11px]">
                              {entry.formaPagamento || "PIX"}
                            </span>
                            <span className="block text-[10px] text-slate-500">
                              {entry.contaBancaria}
                            </span>
                            {entry.linhaDigitavelOuPix && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span
                                  className="text-[10px] font-mono text-slate-600 truncate max-w-[140px]"
                                  title={entry.linhaDigitavelOuPix}
                                >
                                  {entry.linhaDigitavelOuPix}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(entry.linhaDigitavelOuPix!);
                                    onNotifyToast("Linha digitável / Chave Pix copiada!");
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-[#0062D6] border border-blue-200 text-[10px] font-bold cursor-pointer"
                                >
                                  <Copy className="w-2.5 h-2.5" /> Copiar Boleto/Pix
                                </button>
                              </div>
                            )}
                            {entry.boletoPath && onDownloadStorageFile && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onDownloadStorageFile(
                                    entry.boletoPath!,
                                    entry.boletoNome || "Boleto.pdf"
                                  )
                                }
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold cursor-pointer"
                              >
                                <FileText className="w-2.5 h-2.5" /> Baixar Boleto
                              </button>
                            )}
                          </td>
                          <td className="p-3.5">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
                                  entry.status === "Pendente de conciliação"
                                    ? "bg-amber-100 text-amber-900 border-amber-300"
                                    : badgeCls
                                }`}
                              >
                                {entry.status === "Pendente de conciliação"
                                  ? "Pendente de conciliação"
                                  : payableStatus}
                              </span>
                              {entry.exclusao_solicitada && (
                                <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold whitespace-nowrap">
                                  {(entry.aprovacoes_exclusao?.length || 0) === 0
                                    ? "Exclusão Pendente (0/2 Sócios)"
                                    : `Aprovado ${entry.aprovacoes_exclusao?.length}/2 — Aguardando outro Sócio Admin`}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {payableStatus !== "Pago" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveFinanceiroLancamento(
                                      {
                                        ...entry,
                                        status: "Liquidado",
                                        dataLiquidacao: getTodayIso(),
                                        atualizadoEm: new Date().toISOString(),
                                      },
                                      !isAutoVirtual
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Dar Baixa
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditLancamentoModal(entry)}
                                className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="Editar"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {!isAutoVirtual && (
                                <button
                                  type="button"
                                  disabled={Boolean(entry.exclusao_solicitada)}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setRequestDeletionModal({ open: true, entry, motivo: "" });
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                                    entry.exclusao_solicitada
                                      ? "border-amber-200 bg-amber-50 text-amber-700 cursor-not-allowed opacity-80"
                                      : "border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                                  }`}
                                  title={
                                    entry.exclusao_solicitada
                                      ? "Solicitação de exclusão já está pendente"
                                      : "Solicitar exclusão (requer aprovação de 2 sócios)"
                                  }
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  {entry.exclusao_solicitada ? "Pendente" : "Solicitar Exclusão"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* PAINEL 2: CONTAS A RECEBER (ÓRGÃOS PÚBLICOS) */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CalendarClock className="w-5 h-5 text-[#0077FF]" />
                  Contas a Receber (Órgãos Públicos & NFs de Saída)
                </h2>
                <p className="text-xs text-slate-500">
                  Puxa automaticamente as NFs de Venda emitidas com previsão legal (30 dias após o
                  atesto) e geração de Ofício / E-mail de cobrança para atrasados.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewLancamentoModal("receber")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Nova Conta a Receber Avulsa
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  { id: "TODOS", label: `Todos (${receivablesWithStatus.length})` },
                  {
                    id: "Aguardando Órgão",
                    label: `Aguardando Órgão (${receivableStats.aguardandoCount})`,
                  },
                  { id: "Em Atraso", label: `Em Atraso (${receivableStats.atrasoCount})` },
                  { id: "Recebido", label: `Recebido (${receivableStats.recebidoCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReceivableFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                    receivableFilter === tab.id
                      ? "bg-[#041128] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {receivableStats.atrasoCount > 0 && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    <strong>{receivableStats.atrasoCount} nota(s) fiscal(is) em atraso</strong>{" "}
                    totalizando{" "}
                    <strong className="tabular-nums">
                      {formatCurrency(receivableStats.atrasoVal)}
                    </strong>{" "}
                    — utilize o botão "Gerar Ofício / E-mail de Cobrança" na linha correspondente.
                  </span>
                </span>
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs min-w-[960px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="p-3.5 font-bold">Órgão Pagador</th>
                    <th className="p-3.5 font-bold">Nota de Empenho</th>
                    <th className="p-3.5 font-bold">NF de Saída</th>
                    <th className="p-3.5 font-bold">Data Prevista de Recebimento</th>
                    <th className="p-3.5 font-bold text-right">Valor Líquido</th>
                    <th className="p-3.5 font-bold">Status</th>
                    <th className="p-3.5 font-bold text-right">Ações & Cobrança</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReceivables.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Nenhum recebível encontrado neste filtro.
                      </td>
                    </tr>
                  ) : (
                    filteredReceivables.map(
                      ({ rec, status, atestoDate, dueDate, diffDays, valorBruto, valorLiquidoReceber }) => {
                        const badgeClass =
                          status === "Recebido"
                            ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                            : status === "Em Atraso"
                              ? "bg-rose-100 text-rose-800 border-rose-300"
                              : "bg-sky-50 text-sky-800 border-sky-200";

                        return (
                          <tr key={rec.id} className="hover:bg-slate-50/80 align-middle">
                            <td className="p-3.5">
                              <strong className="text-slate-900 block">{rec.orgao}</strong>
                              <span className="text-[11px] text-slate-500">{rec.numeroPregao}</span>
                            </td>
                            <td className="p-3.5 font-bold text-slate-800 tabular-nums">
                              {rec.numeroEmpenho || "S/N"}
                            </td>
                            <td className="p-3.5">
                              <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-slate-800 tabular-nums">
                                NF #{rec.numeroNfVenda || "Pendente"}
                              </span>
                            </td>
                            <td className="p-3.5 tabular-nums">
                              <strong className="text-slate-900 block">
                                {formatShortDate(dueDate)}
                              </strong>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[10px] text-slate-500">Atesto:</span>
                                <input
                                  type="date"
                                  value={atestoDate}
                                  onChange={(e) =>
                                    onUpdateReceivable(rec.id, {
                                      dataEntregaAtesto: e.target.value,
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded border border-slate-300 text-[11px] tabular-nums"
                                />
                              </div>
                            </td>
                            <td className="p-3.5 text-right tabular-nums">
                              <strong className="text-emerald-700 text-sm block">
                                {formatCurrency(valorLiquidoReceber)}
                              </strong>
                              <span className="text-[10px] text-slate-500">
                                Bruto: {formatCurrency(valorBruto)}
                              </span>
                            </td>
                            <td className="p-3.5">
                              <span
                                className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap ${badgeClass}`}
                              >
                                {status}
                                {status === "Em Atraso" && ` (${Math.abs(diffDays)}d)`}
                                {status === "Aguardando Órgão" &&
                                  (diffDays === 0 ? " (Hoje)" : ` (${diffDays}d)`)}
                              </span>
                            </td>
                            <td className="p-3.5 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {status !== "Recebido" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateReceivable(rec.id, { statusRecebimento: "Pago" })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirmar Recebimento
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollectionModal({
                                      open: true,
                                      record: rec,
                                      text: buildCollectionText(rec, atestoDate, dueDate),
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                                    status === "Em Atraso"
                                      ? "bg-rose-600 hover:bg-rose-700 text-white"
                                      : "bg-[#041128] hover:bg-[#0A2048] text-white"
                                  }`}
                                >
                                  <Mail className="w-3.5 h-3.5 text-[#00D4AA]" /> Gerar Ofício /
                                  E-mail de Cobrança
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }
                    )
                  )}
                </tbody>
              </table>
            </div>

            {standaloneReceivables.length > 0 && (
              <div className="pt-2 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Outros Recebimentos Avulsos Registrados ({standaloneReceivables.length})
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs min-w-[720px]">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase">
                      <tr>
                        <th className="p-3 font-bold">Descrição / Órgão</th>
                        <th className="p-3 font-bold">Vencimento</th>
                        <th className="p-3 font-bold text-right">Valor</th>
                        <th className="p-3 font-bold">Status</th>
                        <th className="p-3 font-bold text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {standaloneReceivables.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/70">
                          <td className="p-3">
                            <strong className="text-slate-900 block">{l.descricao}</strong>
                            <span className="text-[11px] text-slate-500">
                              {l.contraparte}
                              {l.documentoRef ? ` · ${l.documentoRef}` : ""}
                            </span>
                          </td>
                          <td className="p-3 tabular-nums font-semibold">
                            {formatShortDate(l.dataVencimento)}
                          </td>
                          <td className="p-3 text-right tabular-nums font-extrabold text-emerald-700">
                            {formatCurrency(l.valor)}
                          </td>
                          <td className="p-3">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold border ${
                                  l.status === "Liquidado"
                                    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                                    : l.status === "Pendente de conciliação"
                                      ? "bg-amber-100 text-amber-900 border-amber-300"
                                      : "bg-sky-50 text-sky-800 border-sky-200"
                                }`}
                              >
                                {l.status === "Liquidado"
                                  ? "Recebido"
                                  : l.status === "Pendente de conciliação"
                                    ? "Pendente de conciliação"
                                    : "Aguardando Órgão"}
                              </span>
                              {l.exclusao_solicitada && (
                                <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold whitespace-nowrap">
                                  {(l.aprovacoes_exclusao?.length || 0) === 0
                                    ? "Exclusão Pendente (0/2 Sócios)"
                                    : `Aprovado ${l.aprovacoes_exclusao?.length}/2 — Aguardando outro Sócio Admin`}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {(l.status === "Pendente" ||
                                l.status === "Pendente de conciliação") && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveFinanceiroLancamento(
                                      {
                                        ...l,
                                        status: "Liquidado",
                                        dataLiquidacao: getTodayIso(),
                                        atualizadoEm: new Date().toISOString(),
                                      },
                                      true
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Recebido
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditLancamentoModal(l)}
                                className="p-1.5 rounded-lg border border-slate-300 text-slate-600 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(l.exclusao_solicitada)}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setRequestDeletionModal({ open: true, entry: l, motivo: "" });
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                                  l.exclusao_solicitada
                                    ? "border-amber-200 bg-amber-50 text-amber-700 cursor-not-allowed opacity-80"
                                    : "border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                                }`}
                                title="Solicitar exclusão (dupla aprovação)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                {l.exclusao_solicitada ? "Pendente" : "Solicitar Exclusão"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* GARANTIAS ATIVAS / VENCIDAS DE FORNECEDORES */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  Garantias de Fornecedores — Ativas & Vencidas ({warranties.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Controle centralizado de garantias registradas nas Compras, Saídas de Estoque,
                  Emissão de NF-e e Entregas de Empenhos.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(["TODAS", "Garantia Ativa", "Vence em breve", "Garantia Encerrada"] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setWarrantyFilter(st)}
                      className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                        warrantyFilter === st
                          ? "bg-[#041128] text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {st === "TODAS" ? "Todas" : st}
                    </button>
                  )
                )}
              </div>
            </div>

            {warranties.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Nenhuma garantia registrada ainda. Marque &ldquo;Possui garantia do
                fornecedor?&rdquo; ao lançar uma Compra, Baixa de Estoque, NF-e ou Entrega de
                Empenho.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[780px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3">Item / Equipamento</th>
                      <th className="p-3">Fornecedor</th>
                      <th className="p-3">Origem / Vínculo</th>
                      <th className="p-3">Início → Término</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {warranties
                      .filter((w) => {
                        if (warrantyFilter === "TODAS") return true;
                        return getWarrantyStatus(w.dataFim).status === warrantyFilter;
                      })
                      .map((w) => {
                        const info = getWarrantyStatus(w.dataFim);
                        return (
                          <tr key={w.id} className="hover:bg-slate-50/70">
                            <td className="p-3 font-bold text-slate-900">{w.itemDescricao}</td>
                            <td className="p-3 text-slate-700">{w.fornecedor}</td>
                            <td className="p-3 text-slate-600">
                              <span className="uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 mr-1.5">
                                {w.origemTipo}
                              </span>
                              {[w.numeroNf ? `NF ${w.numeroNf}` : "", w.numeroPregao, w.orgao]
                                .filter(Boolean)
                                .join(" · ")}
                            </td>
                            <td className="p-3 tabular-nums text-slate-700">
                              {formatShortDate(w.dataInicio)} →{" "}
                              <strong>{formatShortDate(w.dataFim)}</strong>{" "}
                              <span className="text-[11px] text-slate-400">
                                ({w.prazoValor} {w.prazoUnidade})
                              </span>
                            </td>
                            <td className="p-3">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-md text-[11px] font-bold ${info.badgeClass}`}
                              >
                                {info.status}
                                {info.daysRemaining >= 0
                                  ? ` (${info.daysRemaining}d)`
                                  : ` (${Math.abs(info.daysRemaining)}d atrás)`}
                              </span>
                            </td>
                            <td className="p-3 text-right">
                              {onDeleteWarranty && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setPendingDeleteWarrantyId(w.id);
                                  }}
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Excluir garantia"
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
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-ABA 2: INTEGRAÇÃO BANCÁRIA & CONCILIAÇÃO                          */}
      {/* ===================================================================== */}
      {subTab === "banco-conciliacao" && (
        <div className="space-y-6">
          {/* 1. CADASTRO DE CONTAS BANCÁRIAS PJ */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-[#0077FF]" />
                  Contas Bancárias PJ Cadastradas ({bankAccounts.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Cadastre as contas correntes da empresa (Banco Inter PJ, Cora, Banco do Brasil,
                  Itaú, Nubank PJ) para controle de saldo, cobranças e conciliação.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingBankId(null);
                  setBankForm({
                    banco: "Banco Inter PJ",
                    agencia: "0001",
                    conta: "",
                    chavePix: company.pix || company.cnpj || "",
                    saldoInicial: "0",
                    ativo: true,
                  });
                  setBankModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Adicionar Conta Bancária PJ
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`p-4 rounded-xl border space-y-3 ${
                    acc.ativo
                      ? "bg-slate-50/70 border-slate-200"
                      : "bg-slate-100/60 border-slate-200 opacity-70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border mb-1 ${
                          acc.ativo
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-slate-200 text-slate-600 border-slate-300"
                        }`}
                      >
                        {acc.ativo ? "Conta PJ Ativa" : "Inativa"}
                      </span>
                      <h3 className="font-bold text-slate-900 text-sm">{acc.banco}</h3>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBankId(acc.id);
                          setBankForm({
                            banco: acc.banco,
                            agencia: acc.agencia,
                            conta: acc.conta,
                            chavePix: acc.chavePix,
                            saldoInicial: String(acc.saldoInicial),
                            ativo: acc.ativo,
                          });
                          setBankModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                        title="Editar conta"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {bankAccounts.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onSaveBankAccounts(bankAccounts.filter((b) => b.id !== acc.id))
                          }
                          className="p-1.5 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Remover conta"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <p>
                      Agência: <strong className="text-slate-800">{acc.agencia}</strong> • Conta:{" "}
                      <strong className="text-slate-800">{acc.conta}</strong>
                    </p>
                    <p className="truncate">
                      Chave PIX: <strong className="text-slate-800">{acc.chavePix || "—"}</strong>
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs tabular-nums">
                    <span className="text-slate-500 font-semibold">Saldo Base Registrado</span>
                    <strong className="text-base font-extrabold text-[#041128]">
                      {formatCurrency(acc.saldoInicial)}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 2. IMPORTADOR DE EXTRATO BANCÁRIO (OFX / CSV) + CONCILIAÇÃO 1 CLIQUE */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  Importar Extrato Bancário (OFX / CSV) & Conciliar em 1 Clique
                </h2>
                <p className="text-xs text-slate-500">
                  Suba o arquivo .OFX ou .CSV do seu banco PJ. O sistema identifica créditos e
                  débitos e cruza automaticamente com os lançamentos em aberto no NEXLIC.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={statementInputRef}
                  type="file"
                  accept=".ofx,.csv,.txt"
                  onChange={handleImportStatementFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => statementInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold shadow-xs cursor-pointer transition"
                >
                  <UploadCloud className="w-4 h-4 text-[#00D4AA]" />
                  Importar Extrato Bancário (OFX / CSV)
                </button>
              </div>
            </div>

            {statementItems.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-1.5">
                <p className="text-xs font-bold text-slate-700">
                  Nenhum arquivo OFX/CSV importado nesta sessão.
                </p>
                <p className="text-[11px] text-slate-500">
                  Formatos aceitos: <strong>.OFX</strong> (Banco Inter, Cora, BB, Itaú, Nubank PJ)
                  ou <strong>.CSV</strong> (colunas Data;Descrição;Valor).
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-sky-50 border border-sky-200 px-3.5 py-2.5 rounded-xl">
                  <span className="font-bold text-sky-900">
                    Arquivo carregado: {importedFileName} ({statementItems.length} movimentações)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStatementItems([]);
                      setImportedFileName(null);
                    }}
                    className="text-sky-800 hover:underline font-bold cursor-pointer"
                  >
                    Limpar visualização
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs min-w-[820px]">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase">
                      <tr>
                        <th className="p-3 font-bold">Data</th>
                        <th className="p-3 font-bold">Histórico do Extrato</th>
                        <th className="p-3 font-bold text-right">Valor</th>
                        <th className="p-3 font-bold">Correspondência no NEXLIC</th>
                        <th className="p-3 font-bold text-right">Conciliação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {statementItems.map((stmt) => {
                        const isDone = Boolean(stmt.matchedLancamentoId);
                        const candidate = isDone ? null : findCandidateForStatement(stmt);
                        return (
                          <tr key={stmt.id} className="hover:bg-slate-50/70">
                            <td className="p-3 tabular-nums font-bold text-slate-800">
                              {formatShortDate(stmt.data)}
                            </td>
                            <td className="p-3">
                              <strong className="text-slate-900 block">{stmt.descricao}</strong>
                              {stmt.fitId && (
                                <span className="text-[10px] text-slate-500">
                                  Ref.: {stmt.fitId}
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-right tabular-nums">
                              <strong
                                className={
                                  stmt.tipo === "credito" ? "text-emerald-700" : "text-rose-700"
                                }
                              >
                                {stmt.tipo === "credito" ? "+ " : "- "}
                                {formatCurrency(stmt.valor)}
                              </strong>
                            </td>
                            <td className="p-3">
                              {isDone ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Conciliado no NEXLIC
                                </span>
                              ) : candidate ? (
                                <div className="text-[11px]">
                                  <span className="font-bold text-[#0062D6] block">
                                    Sugestão: {candidate.descricao}
                                  </span>
                                  <span className="text-slate-500">
                                    {candidate.contraparte} • {formatCurrency(candidate.valor)}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500">
                                  Sem correspondência pendente exata
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-right">
                              {!isDone && (
                                <button
                                  type="button"
                                  onClick={() => handleReconcileStatementItem(stmt, candidate)}
                                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                                    candidate
                                      ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                      : "bg-[#0077FF] hover:bg-[#0062D6] text-white"
                                  }`}
                                >
                                  {candidate ? "Conciliar (1 Clique)" : "Lançar & Conciliar"}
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
            )}
          </div>

          {/* 3. PAINEL DE CONCILIAÇÃO DOS LANÇAMENTOS (financeiro_lancamentos) */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Landmark className="w-5 h-5 text-[#0077FF]" />
                  Histórico de Lançamentos & Conciliação Bancária
                </h2>
                <p className="text-xs text-slate-500">
                  {lancamentosStats.conciliadosCount} conciliado(s) •{" "}
                  {lancamentosStats.pendentesConciliacaoCount} pendente(s) de conferência no
                  extrato ({formatCurrency(lancamentosStats.pendentesConciliacaoVal)}).
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openNewLancamentoModal("pagar")}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  + Pagar
                </button>
                <button
                  type="button"
                  onClick={() => openNewLancamentoModal("receber")}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  + Receber
                </button>
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(
                  [
                    { id: "TODOS", label: `Todos (${financeiroLancamentos.length})` },
                    {
                      id: "PENDENTE_CONCILIACAO",
                      label: `A Conciliar (${lancamentosStats.pendentesConciliacaoCount})`,
                    },
                    {
                      id: "CONCILIADOS",
                      label: `Conciliados (${lancamentosStats.conciliadosCount})`,
                    },
                    {
                      id: "PAGAR",
                      label: `Saídas (${financeiroLancamentos.filter((l) => l.tipo === "pagar").length})`,
                    },
                    {
                      id: "RECEBER",
                      label: `Entradas (${financeiroLancamentos.filter((l) => l.tipo === "receber").length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLancamentoFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                      lancamentoFilter === tab.id
                        ? "bg-[#041128] text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Buscar lançamento, NF, NSU..."
                    value={lancamentoSearch}
                    onChange={(e) => setLancamentoSearch(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs w-56 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>
                <select
                  value={lancamentoAccountFilter}
                  onChange={(e) => setLancamentoAccountFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                >
                  <option value="TODAS">Todas as Contas Bancárias</option>
                  {bankAccountsList.map((acc) => (
                    <option key={acc} value={acc}>
                      {acc}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs min-w-[940px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="p-3.5 font-bold">Tipo & Descrição</th>
                    <th className="p-3.5 font-bold">Favorecido / Órgão</th>
                    <th className="p-3.5 font-bold">Banco & Forma</th>
                    <th className="p-3.5 font-bold">Vencimento</th>
                    <th className="p-3.5 font-bold text-right">Valor</th>
                    <th className="p-3.5 font-bold">Conciliação</th>
                    <th className="p-3.5 font-bold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLancamentos.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Nenhum lançamento encontrado neste filtro.
                      </td>
                    </tr>
                  ) : (
                    filteredLancamentos.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/80 align-middle">
                        <td className="p-3.5">
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-0.5 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 ${
                                l.tipo === "pagar"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {l.tipo === "pagar" ? "Pagar" : "Receber"}
                            </span>
                            <div>
                              <strong className="text-slate-900 block">{l.descricao}</strong>
                              <span className="text-[11px] text-slate-500">
                                {l.categoria}
                                {l.documentoRef ? ` · Doc: ${l.documentoRef}` : ""}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="p-3.5 text-slate-700 font-semibold">{l.contraparte}</td>
                        <td className="p-3.5">
                          <span className="block font-semibold text-slate-800">
                            {l.contaBancaria}
                          </span>
                          <span className="text-[11px] text-slate-500">{l.formaPagamento}</span>
                        </td>
                        <td className="p-3.5 tabular-nums font-bold text-slate-800">
                          {formatShortDate(l.dataVencimento)}
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          <strong
                            className={`text-sm font-extrabold ${
                              l.tipo === "pagar" ? "text-rose-700" : "text-emerald-700"
                            }`}
                          >
                            {l.tipo === "pagar" ? "- " : "+ "}
                            {formatCurrency(l.valor)}
                          </strong>
                        </td>
                        <td className="p-3.5">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                                l.conciliadoBancario
                                  ? "bg-sky-50 text-sky-800 border-sky-200"
                                  : l.status === "Pendente de conciliação"
                                    ? "bg-amber-100 text-amber-900 border-amber-300"
                                    : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              <Landmark className="w-3 h-3" />
                              {l.conciliadoBancario
                                ? `Conciliado${l.extratoRef ? ` (${l.extratoRef})` : ""}`
                                : l.status === "Pendente de conciliação"
                                  ? "Pendente de conciliação (divergência)"
                                  : "Não conciliado"}
                            </span>
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {!l.conciliadoBancario ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setReconcileModal({
                                    open: true,
                                    entry: l,
                                    dataConciliacao: l.dataLiquidacao || getTodayIso(),
                                    extratoRef: l.extratoRef || "",
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold cursor-pointer"
                              >
                                Conciliar Extrato
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onSaveFinanceiroLancamento(
                                    {
                                      ...l,
                                      conciliadoBancario: false,
                                      dataConciliacao: undefined,
                                      extratoRef: undefined,
                                      atualizadoEm: new Date().toISOString(),
                                    },
                                    true
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                              >
                                Desfazer Conc.
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditLancamentoModal(l)}
                              className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(l.exclusao_solicitada)}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setRequestDeletionModal({ open: true, entry: l, motivo: "" });
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                                l.exclusao_solicitada
                                  ? "border-amber-200 bg-amber-50 text-amber-700 cursor-not-allowed opacity-80"
                                  : "border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                              }`}
                              title="Solicitar exclusão (dupla aprovação)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {l.exclusao_solicitada ? "Pendente" : "Solicitar Exclusão"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. CONFIGURAÇÃO DE WEBHOOK / API BANCÁRIA (PIX / BOLETO) */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Webhook className="w-5 h-5 text-[#0077FF]" />
                  Configuração de Webhook / API Bancária (Pix & Boleto PJ)
                </h2>
                <p className="text-xs text-slate-500">
                  Deixe sua Conta PJ pronta para liquidação automática via Webhook quando houver
                  recebimento de Pix, compensação de Boleto ou Ordem Bancária.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                  webhookDraft.ativo
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-slate-100 text-slate-600 border-slate-200"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {webhookDraft.ativo ? "Webhook Ativo" : "Aguardando Ativação"}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Banco / Provedor API
                </label>
                <select
                  value={webhookDraft.banco}
                  onChange={(e) =>
                    setWebhookDraft((prev) => ({
                      ...prev,
                      banco: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="Banco Inter PJ">Banco Inter PJ (API v2)</option>
                  <option value="Cora">Banco Cora PJ</option>
                  <option value="Banco do Brasil">Banco do Brasil (API Cobrança/PIX)</option>
                  <option value="Itaú">Itaú Empresas</option>
                  <option value="Nubank PJ">Nubank PJ</option>
                  <option value="Outro">Outro Provedor Open Finance</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Ambiente</label>
                <select
                  value={webhookDraft.ambiente}
                  onChange={(e) =>
                    setWebhookDraft((prev) => ({
                      ...prev,
                      ambiente: e.target.value as "sandbox" | "producao",
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="sandbox">Sandbox / Homologação</option>
                  <option value="producao">Produção (Conta Real)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Client ID / Chave Pública da Aplicação
                </label>
                <input
                  type="text"
                  placeholder="Ex: inter-client-id-..."
                  value={webhookDraft.clientId}
                  onChange={(e) =>
                    setWebhookDraft((prev) => ({ ...prev, clientId: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  URL de Webhook para Cadastrar no Internet Banking
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={resolveWebhookDisplayUrl(webhookDraft.webhookUrl)}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        resolveWebhookDisplayUrl(webhookDraft.webhookUrl)
                      );
                      onNotifyToast("URL de Webhook copiada!");
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Tolerância de Conciliação Pix (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={webhookDraft.toleranciaValor ?? 0.05}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    setWebhookDraft((prev) => ({
                      ...prev,
                      toleranciaValor: Number.isFinite(num) && num >= 0 ? num : 0,
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                />
                <span className="block text-[10px] text-slate-500 mt-1">
                  Diferença acima deste valor marca como &quot;Pendente de conciliação&quot;.
                </span>
              </div>

              <div className="md:col-span-3 flex items-end">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer pb-1">
                  <input
                    type="checkbox"
                    checked={webhookDraft.ativo}
                    onChange={(e) =>
                      setWebhookDraft((prev) => ({ ...prev, ativo: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  Habilitar recebimento automático de eventos
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                {(
                  [
                    { key: "pixRecebido", label: "Pix Recebido" },
                    { key: "boletoLiquidado", label: "Boleto Liquidado" },
                    { key: "extratoAutomatico", label: "Conciliação / Extrato Automático" },
                  ] as const
                ).map((ev) => (
                  <label
                    key={ev.key}
                    className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={webhookDraft.eventos[ev.key]}
                      onChange={(e) =>
                        setWebhookDraft((prev) => ({
                          ...prev,
                          eventos: {
                            ...prev.eventos,
                            [ev.key]: e.target.checked,
                          },
                        }))
                      }
                      className="w-3.5 h-3.5 rounded border-slate-300"
                    />
                    {ev.label}
                  </label>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  onSaveBankWebhookConfig({
                    ...webhookDraft,
                    webhookUrl: resolveWebhookDisplayUrl(webhookDraft.webhookUrl),
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" /> Salvar Configuração Bancária
              </button>
            </div>

            {webhookSecretConfigured === false && (
              <div className="mt-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Segredo de webhook não configurado:</strong> defina{" "}
                  <code className="font-mono bg-amber-100 px-1 rounded">BANK_WEBHOOK_SECRET</code>{" "}
                  nos Secrets do servidor para autenticar notificações Pix via cabeçalho{" "}
                  <code className="font-mono bg-amber-100 px-1 rounded">x-webhook-secret</code>.
                </span>
              </div>
            )}

            {recentPixEvents.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs">
                <span className="font-bold text-slate-700 block">
                  Últimos Recebimentos via Webhook Pix ({recentPixEvents.length})
                </span>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {recentPixEvents.slice(0, 8).map((ev) => {
                    const isDivergent = ev.reconciliationStatus === "Pendente de conciliação";
                    const statusLabel = ev.duplicate
                      ? "Duplicado (idempotente)"
                      : ev.reconciliationStatus
                        ? ev.reconciliationStatus
                        : ev.supabaseUpdated
                          ? "Liquidado"
                          : "Recebido";
                    return (
                      <div
                        key={ev.id}
                        className={`px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                          isDivergent
                            ? "bg-amber-50/80 border-amber-300"
                            : "bg-emerald-50/60 border-emerald-200"
                        }`}
                      >
                        <div>
                          <span>
                            <strong>{ev.pagador}</strong> · Ref: {ev.documentoRef || ev.txid || ev.id}{" "}
                            ·{" "}
                            <span className="text-slate-500">
                              {new Date(ev.receivedAt).toLocaleString("pt-BR")}
                            </span>
                          </span>
                          {ev.supabaseMessage && (
                            <span className="block text-[10px] text-slate-600 mt-0.5">
                              {ev.supabaseMessage}
                            </span>
                          )}
                        </div>
                        <span
                          className={`font-bold tabular-nums ${
                            isDivergent ? "text-amber-900" : "text-emerald-800"
                          }`}
                        >
                          {formatCurrency(ev.valor)} · {statusLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-ABA 3: METAS, APROVAÇÕES EM MASSA, DRE & TAXAS                    */}
      {/* ===================================================================== */}
      {subTab === "dre-taxas" && (
        <div className="space-y-6">
          {/* CAMPO FATURAMENTO & METAS */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <BadgeDollarSign className="w-5 h-5 text-emerald-600" />
                  Faturamento & Metas Financeiras
                </h2>
                <p className="text-xs text-slate-500">
                  Acompanhamento de faturamento bruto, recebidos, valores a receber e metas mensais.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-[#0077FF]" />
                  <span className="font-semibold text-slate-600">Meta Faturamento (R$):</span>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    value={monthlyBillingGoal}
                    onChange={(e) => onUpdateBillingGoal(Number(e.target.value) || 0)}
                    className="w-28 px-2.5 py-1.5 rounded-xl border border-slate-300 font-bold tabular-nums text-right"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-emerald-600" />
                  <span className="font-semibold text-slate-600">Meta Lucro (R$):</span>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    value={monthlyProfitGoal}
                    onChange={(e) => onUpdateProfitGoal(Number(e.target.value) || 0)}
                    className="w-28 px-2.5 py-1.5 rounded-xl border border-emerald-300 font-bold tabular-nums text-right"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 font-semibold block">Faturamento Total Emitido</span>
                <p className="text-xl font-extrabold text-slate-900 mt-1">
                  {formatCurrency(dreSummary.faturamento)}
                </p>
                <span className="text-[11px] text-slate-500">
                  {financialRecords.length} registro(s) •{" "}
                  {issuedNfes.filter((n) => n.status !== "Cancelada").length} NF-e(s) gerada(s)
                </span>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-emerald-800 font-semibold block">Faturamento Recebido (Pago)</span>
                <p className="text-xl font-extrabold text-emerald-700 mt-1">
                  {formatCurrency(dreSummary.recebido)}
                </p>
                <span className="text-[11px] text-emerald-700">Liquidado em conta</span>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-amber-900 font-semibold block">Faturamento A Receber</span>
                <p className="text-xl font-extrabold text-amber-700 mt-1">
                  {formatCurrency(dreSummary.aReceber)}
                </p>
                <span className="text-[11px] text-amber-800">
                  {receivableStats.atrasoCount > 0
                    ? `${receivableStats.atrasoCount} título(s) em atraso`
                    : "Empenho / Atesto / Ordem Bancária"}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
                <span className="text-indigo-900 font-semibold block">Certificado Digital A1</span>
                <p className="text-sm font-extrabold text-indigo-800 mt-1.5 truncate">
                  {certificate
                    ? certificate.valido
                      ? `Ativo (${certificate.diasRestantes}d)`
                      : "Vencido"
                    : "Não configurado"}
                </p>
                <button
                  type="button"
                  onClick={onGoToNfeBilling}
                  className="text-[11px] font-bold text-indigo-700 underline mt-1 cursor-pointer"
                >
                  {certificate ? "Gerenciar Certificado / Emitir NF" : "Inserir Certificado A1"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-600">Progresso Meta de Faturamento</span>
                  <span className="text-[#0062D6] tabular-nums">{goalPercent}%</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0077FF] transition-all"
                    style={{ width: `${goalPercent}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-600">Progresso Meta de Lucro Líquido</span>
                  <span className="text-emerald-700 tabular-nums">{profitGoalPercent}%</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${profitGoalPercent}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* FILA DE APROVAÇÃO EM MASSA */}
          <div className="bg-amber-50/80 border border-amber-300 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-amber-950 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                Pedidos Aguardando Liberação Financeira ({pendingApprovals.length})
              </h2>

              {pendingApprovals.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPendingIds(
                        selectedPendingIds.length === pendingApprovals.length
                          ? []
                          : pendingApprovals.map((p) => p.id)
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-950 cursor-pointer"
                  >
                    {selectedPendingIds.length === pendingApprovals.length
                      ? "Desmarcar Todos"
                      : "Selecionar Todos"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ids =
                        selectedPendingIds.length > 0
                          ? selectedPendingIds
                          : pendingApprovals.map((p) => p.id);
                      handleAttemptApproveTenders(ids);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer"
                  >
                    ✓{" "}
                    {selectedPendingIds.length > 0
                      ? `Aprovar Selecionados (${selectedPendingIds.length})`
                      : `Aprovar Todos os Pedidos (${pendingApprovals.length})`}
                  </button>
                </div>
              )}
            </div>

            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-amber-900">Todos os pedidos já foram revisados.</p>
            ) : (
              <div className="space-y-2.5">
                {pendingApprovals.map((t) => {
                  const fee = getPortalFeeConfig(t.portal, portalFees);
                  const totals = t.itens.reduce(
                    (acc, it) => {
                      const c = calcularPrecificacaoItem(
                        it,
                        globalParams.defaultImposto,
                        globalParams.defaultMargem,
                        "financeiro",
                        fee,
                        t.itens.length
                      );
                      acc.custo += c.custoBaseUnitario * it.qtd;
                      acc.venda += c.precoMinimoTotal;
                      acc.lucro += c.lucroTotal;
                      return acc;
                    },
                    { custo: 0, venda: 0, lucro: 0 }
                  );

                  return (
                    <div
                      key={t.id}
                      className="bg-white rounded-xl border border-amber-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={selectedPendingIds.includes(t.id)}
                          onChange={(e) =>
                            setSelectedPendingIds((prev) =>
                              e.target.checked
                                ? [...prev, t.id]
                                : prev.filter((id) => id !== t.id)
                            )
                          }
                          className="mt-1 w-4 h-4 rounded border-slate-300"
                        />
                        <div>
                          <span className="text-xs font-bold text-blue-700">
                            {t.numeroPregao} • {t.portal}
                          </span>
                          <h4 className="font-bold text-slate-900 text-sm">{t.orgao}</h4>
                          <div className="flex flex-wrap gap-4 text-xs mt-1 tabular-nums">
                            <span>
                              Custo Base: <strong>{formatCurrency(totals.custo)}</strong>
                            </span>
                            <span>
                              Lance Mínimo:{" "}
                              <strong className="text-blue-700">
                                {formatCurrency(totals.venda)}
                              </strong>
                            </span>
                            <span>
                              Lucro Líquido Previsto:{" "}
                              <strong className="text-emerald-700">
                                {formatCurrency(totals.lucro)}
                              </strong>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenQuotation(t.id)}
                          className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
                        >
                          Abrir Cotação
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenRejectModal(t.id)}
                          className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer"
                        >
                          Solicitar Ajuste
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAttemptApproveTenders([t.id])}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Aprovar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* KPIs DO DRE */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Faturamento Bruto</span>
              <p className="text-2xl font-extrabold text-slate-900 mt-1">
                {formatCurrency(dreSummary.faturamento)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Produtos + Fretes</span>
              <p className="text-2xl font-extrabold text-amber-600 mt-1">
                {formatCurrency(dreSummary.custoProdutos)}
              </p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">
                Impostos + Taxas Portais{dreSummary.custosGarantias > 0 ? " + Garantias" : ""}
              </span>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">
                {formatCurrency(dreSummary.custosOperacionais)}
              </p>
              {dreSummary.custosGarantias > 0 && (
                <span className="block text-[11px] text-slate-500 mt-1">
                  Garantias: {formatCurrency(dreSummary.custosGarantias)}
                </span>
              )}
            </div>
            <div className="bg-emerald-900 text-white p-5 rounded-2xl">
              <span className="text-xs font-semibold text-emerald-300">Lucro Líquido Real</span>
              <p className="text-2xl font-extrabold mt-1">
                {formatCurrency(dreSummary.lucroLiquido)}
              </p>
            </div>
          </div>

          {/* COMPARATIVO ESTIMADO (PRÉ-DISPUTA) × REALIZADO (EXECUÇÃO & NF-e) */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Comparativo Estimado (Cotação/Lance) × Realizado (Execução & NF-e)
                </h3>
                <p className="text-xs text-slate-500">
                  Confronta o lucro projetado na formação de preço com os valores efetivamente faturados e lançados no DRE.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                {estimatedVsRealized.totais.qtdLicitacoesComRealizado} processo(s) com realizado apurado
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-[11px] font-bold text-slate-500">Receita Estimada</span>
                <strong className="text-base font-extrabold text-slate-900">
                  {formatCurrency(estimatedVsRealized.totais.receitaEstimada)}
                </strong>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  Margem est.: {estimatedVsRealized.totais.margemEstimadaPerc.toFixed(1)}%
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-[11px] font-bold text-slate-500">Receita Realizada</span>
                <strong className="text-base font-extrabold text-[#005FCC]">
                  {formatCurrency(estimatedVsRealized.totais.receitaRealizada)}
                </strong>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  Margem real: {estimatedVsRealized.totais.margemRealizadaPerc.toFixed(1)}%
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <span className="block text-[11px] font-bold text-emerald-800">Lucro Estimado vs Real</span>
                <strong className="text-base font-extrabold text-emerald-800">
                  {formatCurrency(estimatedVsRealized.totais.lucroEstimado)} →{" "}
                  {formatCurrency(estimatedVsRealized.totais.lucroRealizado)}
                </strong>
              </div>
              <div
                className={`p-3.5 rounded-xl border ${
                  estimatedVsRealized.totais.desvioLucro >= 0
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-rose-50 border-rose-200 text-rose-900"
                }`}
              >
                <span className="block text-[11px] font-bold uppercase">Desvio de Resultado</span>
                <strong className="text-base font-extrabold">
                  {estimatedVsRealized.totais.desvioLucro >= 0 ? "+" : ""}
                  {formatCurrency(estimatedVsRealized.totais.desvioLucro)}
                </strong>
              </div>
            </div>

            {estimatedVsRealized.rows.length > 0 ? (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs min-w-[760px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3 font-bold">Licitação / Órgão</th>
                      <th className="p-3 font-bold text-right">Receita Est.</th>
                      <th className="p-3 font-bold text-right">Lucro Est.</th>
                      <th className="p-3 font-bold text-right">Receita Real</th>
                      <th className="p-3 font-bold text-right">Lucro Real</th>
                      <th className="p-3 font-bold text-right">Desvio Lucro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {estimatedVsRealized.rows.slice(0, 12).map((row) => (
                      <tr key={row.tenderId} className="hover:bg-slate-50/80">
                        <td className="p-3">
                          <span className="font-bold text-slate-900 block">{row.numeroPregao}</span>
                          <span className="text-[11px] text-slate-500">{row.orgao}</span>
                        </td>
                        <td className="p-3 text-right font-semibold text-slate-700">
                          {formatCurrency(row.receitaEstimada)}
                        </td>
                        <td className="p-3 text-right font-semibold text-slate-700">
                          {formatCurrency(row.lucroEstimado)}{" "}
                          <span className="text-[10px] text-slate-400">
                            ({row.margemEstimadaPerc.toFixed(1)}%)
                          </span>
                        </td>
                        <td className="p-3 text-right font-bold text-[#005FCC]">
                          {row.possuiRealizado ? formatCurrency(row.receitaRealizada) : "Pendente"}
                        </td>
                        <td className="p-3 text-right font-bold text-emerald-700">
                          {row.possuiRealizado ? (
                            <>
                              {formatCurrency(row.lucroRealizado)}{" "}
                              <span className="text-[10px] text-slate-400">
                                ({row.margemRealizadaPerc.toFixed(1)}%)
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td
                          className={`p-3 text-right font-extrabold ${
                            !row.possuiRealizado
                              ? "text-slate-400"
                              : row.desvioLucro >= 0
                                ? "text-emerald-700"
                                : "text-rose-700"
                          }`}
                        >
                          {row.possuiRealizado
                            ? `${row.desvioLucro >= 0 ? "+" : ""}${formatCurrency(row.desvioLucro)}`
                            : "Aguardando NF/DRE"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Nenhuma licitação vencida ou faturada encontrada para cruzamento Estimado × Realizado.
              </p>
            )}
          </div>

          {/* TAXAS OPERACIONAIS POR PORTAL */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Taxas Operacionais por Portal (Desconto Automático na Margem)
              </h3>
              <p className="text-xs text-slate-500">
                Configure o custo de cada plataforma; o cálculo abate automaticamente no Preço
                Mínimo de Lance.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-3">Portal / Plataforma</th>
                    <th className="p-3">Tipo de Cobrança</th>
                    <th className="p-3">Valor (% ou R$)</th>
                    <th className="p-3">Observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {portalFees.map((pf) => (
                    <tr key={pf.id}>
                      <td className="p-3 font-bold text-slate-900">{pf.portal}</td>
                      <td className="p-3">
                        <select
                          value={pf.tipo}
                          onChange={(e) =>
                            onUpdatePortalFee(pf.id, { tipo: e.target.value as PortalFeeType })
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold"
                        >
                          <option value="isento">Isento (Sem custo)</option>
                          <option value="percentual">Percentual sobre Venda (%)</option>
                          <option value="fixo">Valor Fixo por Disputa (R$)</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          step="0.1"
                          disabled={pf.tipo === "isento"}
                          value={pf.valor}
                          onChange={(e) =>
                            onUpdatePortalFee(pf.id, { valor: Number(e.target.value) })
                          }
                          className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold disabled:bg-slate-100 tabular-nums"
                        />
                      </td>
                      <td className="p-3 text-slate-500">{pf.observacao}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: OFÍCIO / E-MAIL DE COBRANÇA */}
      {collectionModal.open && collectionModal.record && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 no-print">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Mail className="w-5 h-5 text-[#0077FF]" />
                Ofício / E-mail Formal de Cobrança (Lei nº 14.133/2021)
              </h3>
              <button
                type="button"
                onClick={() => setCollectionModal({ open: false, record: null, text: "" })}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              id="printable-area"
              className="border border-slate-200 rounded-xl bg-white overflow-hidden"
            >
              <div className="p-4 sm:p-5 border-b-2 border-[#041128] bg-slate-50/70 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <BrandLogo
                    logoUrl={company.logoUrl}
                    companyName={company.nomeFantasia || company.razaoSocial}
                    surface="light"
                  />
                  <div className="text-[11px] leading-snug text-slate-700">
                    <p className="font-extrabold text-slate-900 uppercase">{company.razaoSocial}</p>
                    <p>
                      CNPJ: {company.cnpj} • IE: {company.ie}
                    </p>
                    <p className="text-slate-500">{company.endereco}</p>
                  </div>
                </div>
                <div className="text-right text-[11px] shrink-0">
                  <span className="inline-block px-2.5 py-1 rounded bg-[#041128] text-white font-bold uppercase">
                    Ofício de Cobrança
                  </span>
                  <p className="font-bold text-slate-800 mt-1">
                    NF #{collectionModal.record.numeroNfVenda || "Pendente"} ·{" "}
                    {collectionModal.record.numeroEmpenho || "NE"}
                  </p>
                </div>
              </div>

              <textarea
                rows={13}
                value={collectionModal.text}
                onChange={(e) =>
                  setCollectionModal((prev) => ({ ...prev, text: e.target.value }))
                }
                className="w-full p-4 sm:p-5 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none print:hidden"
              />
              <pre className="hidden print:block p-6 font-serif text-xs leading-relaxed text-slate-900 whitespace-pre-wrap">
                {collectionModal.text}
              </pre>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(collectionModal.text);
                  onNotifyToast("Ofício / E-mail de cobrança copiado!");
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="w-4 h-4" /> Copiar Texto / E-mail
              </button>
              <button
                type="button"
                onClick={() =>
                  printElementById(
                    "printable-area",
                    `Ofício de Cobrança — NF ${collectionModal.record?.numeroNfVenda || ""}`
                  )
                }
                className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Imprimir / Salvar PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVO / EDITAR LANÇAMENTO FINANCEIRO */}
      {lancamentoModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-6">
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#00D4AA]" />
                <h3 className="text-sm font-bold">
                  {lancamentoModal.editingId
                    ? "Editar Lançamento Financeiro"
                    : lancamentoModal.tipo === "pagar"
                      ? "Lançar Despesa / Conta a Pagar"
                      : "Nova Conta a Receber"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLancamentoModal((prev) => ({ ...prev, open: false }))}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitLancamento} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLancamentoModal((prev) => ({ ...prev, tipo: "pagar" }))}
                  className={`py-2.5 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    lancamentoModal.tipo === "pagar"
                      ? "bg-rose-600 text-white border-rose-600"
                      : "bg-slate-50 text-slate-700 border-slate-200"
                  }`}
                >
                  <ArrowUpCircle className="w-4 h-4" /> Conta a Pagar (Saída)
                </button>
                <button
                  type="button"
                  onClick={() => setLancamentoModal((prev) => ({ ...prev, tipo: "receber" }))}
                  className={`py-2.5 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    lancamentoModal.tipo === "receber"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-slate-50 text-slate-700 border-slate-200"
                  }`}
                >
                  <ArrowDownCircle className="w-4 h-4" /> Conta a Receber (Entrada)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Descrição *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Honorários contador / Renovação certificado A1 / NF compra"
                    value={lancamentoModal.descricao}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, descricao: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {lancamentoModal.tipo === "pagar"
                      ? "Credor / Fornecedor"
                      : "Órgão Público / Pagador"}
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Contabilidade / Fornecedor / Prefeitura"
                    value={lancamentoModal.contraparte}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, contraparte: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Categoria</label>
                  <select
                    value={lancamentoModal.categoria}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, categoria: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Compra de Mercadoria">Compra de Mercadoria</option>
                    <option value="Frete / Logística">Frete / Logística</option>
                    <option value="Taxa de Portal">Taxa de Portal</option>
                    <option value="Imposto / DAS">Imposto / DAS</option>
                    <option value="Despesa Operacional">Despesa Operacional (Contador / Cert. A1)</option>
                    <option value="Recebimento Órgão Público">Recebimento Órgão Público</option>
                    <option value="Outros">Outros</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Documento Ref. (NF / Boleto / NE)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: NF-e 004891 / NE-2026"
                    value={lancamentoModal.documentoRef}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, documentoRef: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Vincular à Licitação (opcional)
                  </label>
                  <select
                    value={lancamentoModal.licitacaoId}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, licitacaoId: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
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
                  <label className="block font-bold text-slate-700 mb-1">Valor (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="0,00"
                    value={lancamentoModal.valor}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, valor: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Vencimento *</label>
                  <input
                    type="date"
                    required
                    value={lancamentoModal.dataVencimento}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({
                        ...prev,
                        dataVencimento: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Conta Bancária</label>
                  <select
                    value={lancamentoModal.contaBancaria}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, contaBancaria: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {bankAccountsList.map((acc) => (
                      <option key={acc} value={acc}>
                        {acc}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Forma de Pagamento</label>
                  <select
                    value={lancamentoModal.formaPagamento}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, formaPagamento: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="PIX">Pix</option>
                    <option value="Boleto">Boleto</option>
                    <option value="Boleto Bancário">Boleto Bancário</option>
                    <option value="Chave Pix">Chave Pix</option>
                    <option value="Transferência">Transferência (TED / DOC)</option>
                    <option value="Cartão">Cartão Corporativo</option>
                    <option value="Ordem Bancária">Ordem Bancária (OB/SIAFI)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Linha Digitável do Boleto ou Chave Pix
                  </label>
                  <input
                    type="text"
                    placeholder="Código de barras ou chave Pix para pagamento rápido"
                    value={lancamentoModal.linhaDigitavelOuPix}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({
                        ...prev,
                        linhaDigitavelOuPix: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={lancamentoModal.status}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({
                        ...prev,
                        status: e.target.value as FinanceiroLancamentoStatus,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Pendente">A Vencer / Pendente</option>
                    <option value="Pendente de conciliação">
                      Pendente de conciliação (Divergência)
                    </option>
                    <option value="Liquidado">Liquidado (Pago / Recebido)</option>
                    <option value="Cancelado">Cancelado</option>
                  </select>
                </div>

                {lancamentoModal.status === "Liquidado" && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Data da Liquidação
                    </label>
                    <input
                      type="date"
                      value={lancamentoModal.dataLiquidacao}
                      onChange={(e) =>
                        setLancamentoModal((prev) => ({
                          ...prev,
                          dataLiquidacao: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                    />
                  </div>
                )}

                <div className="sm:col-span-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lancamentoModal.conciliadoBancario}
                      onChange={(e) =>
                        setLancamentoModal((prev) => ({
                          ...prev,
                          conciliadoBancario: e.target.checked,
                          dataConciliacao:
                            e.target.checked && !prev.dataConciliacao
                              ? getTodayIso()
                              : prev.dataConciliacao,
                        }))
                      }
                      className="w-4 h-4 rounded border-slate-300"
                    />
                    Já conferido / conciliado no extrato bancário
                  </label>

                  {lancamentoModal.conciliadoBancario && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label className="block font-semibold text-slate-600 mb-1">
                          Data Conciliação
                        </label>
                        <input
                          type="date"
                          value={lancamentoModal.dataConciliacao}
                          onChange={(e) =>
                            setLancamentoModal((prev) => ({
                              ...prev,
                              dataConciliacao: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-1">
                          NSU / Código do Extrato
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: OB-SIAFI-99412 ou ID PIX"
                          value={lancamentoModal.extratoRef}
                          onChange={(e) =>
                            setLancamentoModal((prev) => ({
                              ...prev,
                              extratoRef: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Observações</label>
                  <input
                    type="text"
                    placeholder="Notas internas para o financeiro"
                    value={lancamentoModal.observacao}
                    onChange={(e) =>
                      setLancamentoModal((prev) => ({ ...prev, observacao: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setLancamentoModal((prev) => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                >
                  {lancamentoModal.editingId ? "Salvar Alterações" : "Registrar Lançamento"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONCILIAÇÃO BANCÁRIA RÁPIDA */}
      {reconcileModal.open && reconcileModal.entry && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#00D4AA]" />
                <h3 className="text-sm font-bold">Conciliação Bancária no Extrato</h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  setReconcileModal({
                    open: false,
                    entry: null,
                    dataConciliacao: getTodayIso(),
                    extratoRef: "",
                  })
                }
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!reconcileModal.entry) return;
                const entry = reconcileModal.entry;
                onSaveFinanceiroLancamento(
                  {
                    ...entry,
                    status:
                      entry.status === "Pendente" || entry.status === "Pendente de conciliação"
                        ? "Liquidado"
                        : entry.status,
                    dataLiquidacao: entry.dataLiquidacao || reconcileModal.dataConciliacao,
                    conciliadoBancario: true,
                    dataConciliacao: reconcileModal.dataConciliacao,
                    extratoRef: reconcileModal.extratoRef.trim() || undefined,
                    atualizadoEm: new Date().toISOString(),
                  },
                  true
                );
                setReconcileModal({
                  open: false,
                  entry: null,
                  dataConciliacao: getTodayIso(),
                  extratoRef: "",
                });
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="font-bold text-slate-900">{reconcileModal.entry.descricao}</p>
                <p className="text-slate-500 mt-0.5">
                  {reconcileModal.entry.contaBancaria} •{" "}
                  <strong className="text-slate-900">
                    {formatCurrency(reconcileModal.entry.valor)}
                  </strong>
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Data no Extrato Bancário *
                </label>
                <input
                  type="date"
                  required
                  value={reconcileModal.dataConciliacao}
                  onChange={(e) =>
                    setReconcileModal((prev) => ({ ...prev, dataConciliacao: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Código NSU / Autenticação / Ordem Bancária
                </label>
                <input
                  type="text"
                  placeholder="Ex: OB-2026-9941 ou E12345678..."
                  value={reconcileModal.extratoRef}
                  onChange={(e) =>
                    setReconcileModal((prev) => ({ ...prev, extratoRef: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setReconcileModal({
                      open: false,
                      entry: null,
                      dataConciliacao: getTodayIso(),
                      extratoRef: "",
                    })
                  }
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                >
                  Confirmar Conciliação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CADASTRAR / EDITAR CONTA BANCÁRIA PJ */}
      {bankModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#00D4AA]" />
                <h3 className="text-sm font-bold">
                  {editingBankId ? "Editar Conta Bancária PJ" : "Nova Conta Bancária PJ"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBankModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBankForm} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Banco / Instituição Financeira *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Banco Inter PJ, Cora, Banco do Brasil, Itaú, Nubank PJ"
                  value={bankForm.banco}
                  onChange={(e) => setBankForm((p) => ({ ...p, banco: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Agência *</label>
                  <input
                    type="text"
                    required
                    value={bankForm.agencia}
                    onChange={(e) => setBankForm((p) => ({ ...p, agencia: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Conta Corrente *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 123456-7"
                    value={bankForm.conta}
                    onChange={(e) => setBankForm((p) => ({ ...p, conta: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Chave Pix</label>
                <input
                  type="text"
                  placeholder="CNPJ, e-mail ou chave aleatória"
                  value={bankForm.chavePix}
                  onChange={(e) => setBankForm((p) => ({ ...p, chavePix: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Saldo Inicial (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={bankForm.saldoInicial}
                  onChange={(e) => setBankForm((p) => ({ ...p, saldoInicial: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold tabular-nums"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={bankForm.ativo}
                  onChange={(e) => setBankForm((p) => ({ ...p, ativo: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300"
                />
                Conta ativa para fluxo de caixa
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBankModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                >
                  Salvar Conta PJ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SOLICITAR EXCLUSÃO FINANCEIRA (MOTIVO OBRIGATÓRIO + DUPLA ALÇADA) */}
      {requestDeletionModal.open && requestDeletionModal.entry && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setRequestDeletionModal({ open: false, entry: null, motivo: "" });
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-[#041128] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold">Solicitar Exclusão Financeira</h3>
              </div>
              <button
                type="button"
                onClick={() => setRequestDeletionModal({ open: false, entry: null, motivo: "" })}
                className="p-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!requestDeletionModal.entry) return;
                if (requestDeletionModal.motivo.trim().length < 3) {
                  onNotifyToast("Informe o motivo da exclusão para prosseguir.", "error");
                  return;
                }
                onRequestLancamentoDeletion(
                  requestDeletionModal.entry,
                  requestDeletionModal.motivo.trim()
                );
                setRequestDeletionModal({ open: false, entry: null, motivo: "" });
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 leading-relaxed">
                Por segurança contábil, este lançamento <strong>não é apagado na hora</strong>. A
                solicitação será enviada para aprovação de <strong>2 Sócios Administradores</strong>{" "}
                distintos.
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                <strong className="text-slate-900 block">
                  {requestDeletionModal.entry.descricao}
                </strong>
                <span className="text-slate-600">
                  {requestDeletionModal.entry.contraparte || "Sem contraparte"} ·{" "}
                  <strong className="text-rose-700">
                    {formatCurrency(requestDeletionModal.entry.valor)}
                  </strong>
                </span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Motivo da Exclusão *
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Ex: Lançamento duplicado por erro de digitação na NF #102..."
                  value={requestDeletionModal.motivo}
                  onChange={(e) =>
                    setRequestDeletionModal((prev) => ({ ...prev, motivo: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setRequestDeletionModal({ open: false, entry: null, motivo: "" })
                  }
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Enviar Solicitação (0/2)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DE GARANTIA */}
      {pendingDeleteWarrantyId && onDeleteWarranty && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteWarrantyId(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-rose-950 text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-bold">Confirmar Exclusão</h3>
              <button
                type="button"
                onClick={() => setPendingDeleteWarrantyId(null)}
                className="p-1 rounded-lg text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 font-semibold">
                Tem certeza que deseja excluir este registro de garantia?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDeleteWarrantyId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteWarranty(pendingDeleteWarrantyId);
                    setPendingDeleteWarrantyId(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold cursor-pointer"
                >
                  Excluir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TRAVA DE COMPLIANCE — PENDÊNCIAS DE HABILITAÇÃO ANTES DA DISPUTA */}
      {complianceGateModal.open && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setComplianceGateModal((prev) => ({ ...prev, open: false }));
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-rose-300 overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="bg-rose-950 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-rose-300" />
                <div>
                  <h3 className="text-sm font-extrabold">
                    Trava de Compliance — Pendências de Habilitação
                  </h3>
                  <p className="text-[11px] text-rose-200">
                    Foram identificadas certidões ausentes, vencidas ou com validade anterior à sessão.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setComplianceGateModal((prev) => ({ ...prev, open: false }))}
                className="p-1.5 rounded-lg text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="space-y-3">
                {complianceGateModal.blockedTenders.map(({ tender, gate }) => (
                  <div
                    key={tender.id}
                    className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/70 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong className="text-slate-900 text-xs block">
                          {tender.numeroPregao} — {tender.orgao}
                        </strong>
                        <span className="text-[11px] text-slate-600">
                          Sessão: {formatShortDate(tender.dataSessao) || "Não informada"} ·{" "}
                          {gate.blockedCount} pendência(s)
                        </span>
                      </div>
                      {onOpenComplianceExigencias && (
                        <button
                          type="button"
                          onClick={() => {
                            setComplianceGateModal((prev) => ({ ...prev, open: false }));
                            onOpenComplianceExigencias(tender.id);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold cursor-pointer"
                        >
                          Regularizar no Edital
                        </button>
                      )}
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-rose-900 font-medium">
                      {gate.blockingReasons.map((reason, i) => (
                        <li key={i}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {apiFetch && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      Verificação Complementar CEIS/CNEP (CGU — Portal da Transparência)
                    </span>
                    <button
                      type="button"
                      disabled={complianceGateModal.checkingCgu}
                      onClick={async () => {
                        setComplianceGateModal((prev) => ({ ...prev, checkingCgu: true }));
                        try {
                          const res = await fetchComplianceSanctionsViaApi(apiFetch, company.cnpj);
                          setComplianceGateModal((prev) => ({
                            ...prev,
                            checkingCgu: false,
                            cguResult: res,
                          }));
                        } catch {
                          setComplianceGateModal((prev) => ({ ...prev, checkingCgu: false }));
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] disabled:opacity-60 text-white font-bold cursor-pointer"
                    >
                      {complianceGateModal.checkingCgu
                        ? "Consultando CGU..."
                        : "Consultar CEIS/CNEP Agora"}
                    </button>
                  </div>
                  {complianceGateModal.cguResult && (
                    <div
                      className={`p-2.5 rounded-lg border text-[11px] font-semibold ${
                        complianceGateModal.cguResult.status === "ok" &&
                        !complianceGateModal.cguResult.impedimentoEncontrado
                          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                          : complianceGateModal.cguResult.status === "needs_credentials"
                            ? "bg-amber-50 border-amber-200 text-amber-900"
                            : "bg-rose-50 border-rose-200 text-rose-900"
                      }`}
                    >
                      {complianceGateModal.cguResult.mensagem}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-800">
                  Justificativa para Aprovação com Ressalva (obrigatória para liberar disputa, mín. 10 caracteres)
                </label>
                <textarea
                  rows={3}
                  value={complianceGateModal.justificativa}
                  onChange={(e) =>
                    setComplianceGateModal((prev) => ({
                      ...prev,
                      justificativa: e.target.value,
                    }))
                  }
                  placeholder="Ex: Certidão estadual protocolada na SEFAZ sob protocolo #2026-881 com emissão prevista antes da sessão."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0077FF]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setComplianceGateModal((prev) => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  Manter Bloqueado
                </button>
                <button
                  type="button"
                  disabled={complianceGateModal.justificativa.trim().length < 10}
                  onClick={() => {
                    const just = complianceGateModal.justificativa.trim();
                    if (just.length < 10) return;
                    const gatePendencias: Record<string, string[]> = {};
                    for (const item of complianceGateModal.blockedTenders) {
                      gatePendencias[item.tender.id] = item.gate.blockingReasons;
                    }
                    onBatchApprove(complianceGateModal.targetIds, {
                      justificativaOverride: just,
                      gatePendencias,
                      cguStatus: complianceGateModal.cguResult?.status || "",
                    });
                    setSelectedPendingIds([]);
                    setComplianceGateModal({
                      open: false,
                      targetIds: [],
                      blockedTenders: [],
                      justificativa: "",
                      checkingCgu: false,
                      cguResult: null,
                    });
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  Aprovar com Ressalva (Registrar Auditoria)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
