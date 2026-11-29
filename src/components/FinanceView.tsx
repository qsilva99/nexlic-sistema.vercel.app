import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  BadgeDollarSign,
  CalendarClock,
  CheckCircle2,
  Cloud,
  Copy,
  Edit3,
  FileText,
  Landmark,
  Mail,
  Plus,
  Printer,
  Search,
  Target,
  Trash2,
  X,
} from "lucide-react";
import {
  calcularPrecificacaoItem,
  formatCurrency,
  formatShortDate,
  getPortalFeeConfig,
  valorPorExtenso,
} from "../data/seed";
import type {
  CompanyProfile,
  DigitalCertificateInfo,
  FinanceiroLancamento,
  FinanceiroLancamentoStatus,
  FinanceiroLancamentoTipo,
  FinancialRecord,
  GlobalParams,
  IssuedNfe,
  PortalFee,
  PortalFeeType,
  Tender,
} from "../types";
import { BrandLogo } from "./BrandLogo";

type ReceivableStatus = "Pago/Liquidado" | "Em Atraso" | "Vence Hoje" | "No Prazo";

interface FinanceViewProps {
  company: CompanyProfile;
  tenders: Tender[];
  pendingApprovals: Tender[];
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  financialRecords: FinancialRecord[];
  financeiroLancamentos: FinanceiroLancamento[];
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
  onDeleteFinanceiroLancamento: (id: string) => void;
  onGoToNfeBilling: () => void;
  onBatchApprove: (ids: string[]) => void;
  onOpenQuotation: (tenderId: string) => void;
  onOpenRejectModal: (tenderId: string) => void;
  onUpdatePortalFee: (id: string, patch: Partial<PortalFee>) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

function addDaysIso(baseIso: string, days: number): string {
  const parts = (baseIso || "").slice(0, 10).split("-");
  if (parts.length !== 3) return baseIso;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getReceivableClassification(rec: FinancialRecord): {
  status: ReceivableStatus;
  atestoDate: string;
  dueDate: string;
  diffDays: number;
} {
  const atestoDate = (rec.dataEntregaAtesto || rec.dataRegistro || new Date().toISOString().slice(0, 10)).slice(
    0,
    10
  );
  const prazo = Number(rec.prazoPagamentoDias ?? 30);
  const dueDate = addDaysIso(atestoDate, prazo);

  const today = new Date();
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dueParts = dueDate.split("-");
  const dueMidnight =
    dueParts.length === 3
      ? new Date(Number(dueParts[0]), Number(dueParts[1]) - 1, Number(dueParts[2])).getTime()
      : todayMidnight;

  const diffDays = Math.round((dueMidnight - todayMidnight) / 86400000);

  if (rec.statusRecebimento === "Pago") {
    return { status: "Pago/Liquidado", atestoDate, dueDate, diffDays };
  }
  if (diffDays < 0) {
    return { status: "Em Atraso", atestoDate, dueDate, diffDays };
  }
  if (diffDays === 0) {
    return { status: "Vence Hoje", atestoDate, dueDate, diffDays: 0 };
  }
  return { status: "No Prazo", atestoDate, dueDate, diffDays };
}

export function FinanceView({
  company,
  tenders,
  pendingApprovals,
  portalFees,
  globalParams,
  financialRecords,
  financeiroLancamentos,
  supabaseConnected,
  issuedNfes,
  certificate,
  monthlyBillingGoal,
  monthlyProfitGoal,
  onUpdateBillingGoal,
  onUpdateProfitGoal,
  onUpdateReceivable,
  onSaveFinanceiroLancamento,
  onDeleteFinanceiroLancamento,
  onGoToNfeBilling,
  onBatchApprove,
  onOpenQuotation,
  onOpenRejectModal,
  onUpdatePortalFee,
  onNotifyToast,
}: FinanceViewProps) {
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);
  const [receivableFilter, setReceivableFilter] = useState<"TODOS" | ReceivableStatus>("TODOS");
  const [collectionModal, setCollectionModal] = useState<{
    open: boolean;
    record: FinancialRecord | null;
    text: string;
  }>({ open: false, record: null, text: "" });

  const [lancamentoFilter, setLancamentoFilter] = useState<
    "TODOS" | "PAGAR" | "RECEBER" | "PENDENTE_CONCILIACAO" | "CONCILIADOS"
  >("TODOS");
  const [lancamentoSearch, setLancamentoSearch] = useState("");
  const [lancamentoAccountFilter, setLancamentoAccountFilter] = useState("TODAS");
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
    conciliadoBancario: boolean;
    dataConciliacao: string;
    extratoRef: string;
    observacao: string;
  }>({
    open: false,
    editingId: null,
    tipo: "pagar",
    descricao: "",
    categoria: "Compra de Mercadoria",
    contraparte: "",
    documentoRef: "",
    licitacaoId: "",
    dataVencimento: new Date().toISOString().slice(0, 10),
    dataLiquidacao: "",
    valor: "",
    status: "Pendente",
    contaBancaria: company.banco || "Banco do Brasil (001)",
    formaPagamento: "PIX",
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
    dataConciliacao: new Date().toISOString().slice(0, 10),
    extratoRef: "",
  });

  const dreSummary = useMemo(() => {
    return financialRecords.reduce(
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
  }, [financialRecords]);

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

  const receivableStats = useMemo(() => {
    return receivablesWithStatus.reduce(
      (acc, row) => {
        if (row.status === "Em Atraso") {
          acc.atrasoCount += 1;
          acc.atrasoVal += row.valorBruto;
        } else if (row.status === "Vence Hoje") {
          acc.hojeCount += 1;
        } else if (row.status === "No Prazo") {
          acc.noPrazoCount += 1;
        } else {
          acc.pagoCount += 1;
        }
        return acc;
      },
      { atrasoCount: 0, atrasoVal: 0, hojeCount: 0, noPrazoCount: 0, pagoCount: 0 }
    );
  }, [receivablesWithStatus]);

  const filteredReceivables = receivablesWithStatus.filter(
    (r) => receivableFilter === "TODOS" || r.status === receivableFilter
  );

  const buildCollectionText = (rec: FinancialRecord, atestoDate: string, dueDate: string) => {
    const hoje = new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
    const valor = Number(rec.valorVenda) || 0;
    const neNum = rec.numeroEmpenho || "Não informado";
    const nfNum = rec.numeroNfVenda || "Pendente";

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
      `• Banco: ${company.banco} | Agência: ${company.agencia} | Conta Corrente: ${company.conta}\n` +
      `• Chave PIX: ${company.pix}\n\n` +
      `Permanecemos à inteira disposição para enviar quaisquer certidões atualizadas ou esclarecimentos necessários.\n\n` +
      `Atenciosamente,\n\n` +
      `${hoje}.\n` +
      `${company.representante} — ${company.cargoRepresentante}\n` +
      `${company.razaoSocial} | Tel: ${company.telefone} | E-mail: ${company.email}`
    );
  };

  const goalPercent =
    monthlyBillingGoal > 0
      ? Math.min(100, Math.round((dreSummary.faturamento / monthlyBillingGoal) * 100))
      : 0;
  const profitGoalPercent =
    monthlyProfitGoal > 0
      ? Math.min(100, Math.round((Math.max(0, dreSummary.lucroLiquido) / monthlyProfitGoal) * 100))
      : 0;

  const lancamentosStats = useMemo(() => {
    return financeiroLancamentos.reduce(
      (acc, l) => {
        const val = Number(l.valor) || 0;
        if (l.status !== "Cancelado") {
          if (l.tipo === "pagar") {
            if (l.status === "Pendente") acc.pagarAberto += val;
            if (l.conciliadoBancario) acc.saldoConciliado -= val;
          } else {
            if (l.status === "Pendente") acc.receberAberto += val;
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

  const bankAccountsList = useMemo(() => {
    const set = new Set<string>([
      company.banco || "Banco do Brasil (001)",
      "Caixa Econômica Federal",
      "Banco Inter / Cora PJ",
      "Caixa Interno",
    ]);
    for (const l of financeiroLancamentos) {
      if (l.contaBancaria) set.add(l.contaBancaria);
    }
    return Array.from(set);
  }, [company.banco, financeiroLancamentos]);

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

  const openNewLancamentoModal = (defaultTipo: FinanceiroLancamentoTipo = "pagar") => {
    setLancamentoModal({
      open: true,
      editingId: null,
      tipo: defaultTipo,
      descricao: "",
      categoria:
        defaultTipo === "pagar" ? "Compra de Mercadoria" : "Recebimento Órgão Público",
      contraparte: "",
      documentoRef: "",
      licitacaoId: "",
      dataVencimento: new Date().toISOString().slice(0, 10),
      dataLiquidacao: "",
      valor: "",
      status: "Pendente",
      contaBancaria: company.banco || "Banco do Brasil (001)",
      formaPagamento: "PIX",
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
      conciliadoBancario: entry.conciliadoBancario,
      dataConciliacao: entry.dataConciliacao || "",
      extratoRef: entry.extratoRef || "",
      observacao: entry.observacao || "",
    });
  };

  const handleSubmitLancamento = (e: React.FormEvent) => {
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

    const todayIso = new Date().toISOString().slice(0, 10);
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
      contaBancaria: lancamentoModal.contaBancaria || company.banco || "Banco do Brasil (001)",
      formaPagamento: lancamentoModal.formaPagamento || "PIX",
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            Financeiro & Governança
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Painel Financeiro, Contas a Receber & Taxas de Portais
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToNfeBilling}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs shrink-0 cursor-pointer transition"
        >
          <FileText className="w-4 h-4" />
          Emitir NF-e / Certificado Digital
        </button>
      </div>

      {/* CAMPO FATURAMENTO NO FINANCEIRO */}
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

      {/* MONITOR DE CONTAS A RECEBER & COBRANÇA DE ÓRGÃOS PÚBLICOS */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-[#0077FF]" />
              Contas a Receber (Órgãos Públicos)
            </h2>
            <p className="text-xs text-slate-500">
              Controle da data de entrega/atesto, previsão legal de pagamento (30 dias) e geração
              automática de ofício de cobrança em caso de atraso.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { id: "TODOS", label: `Todos (${receivablesWithStatus.length})` },
                { id: "Em Atraso", label: `Em Atraso (${receivableStats.atrasoCount})` },
                { id: "Vence Hoje", label: `Vence Hoje (${receivableStats.hojeCount})` },
                { id: "No Prazo", label: `No Prazo (${receivableStats.noPrazoCount})` },
                { id: "Pago/Liquidado", label: `Pagos (${receivableStats.pagoCount})` },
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
        </div>

        {receivableStats.atrasoCount > 0 && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                <strong>{receivableStats.atrasoCount} nota(s) fiscal(is) em atraso</strong>{" "}
                totalizando{" "}
                <strong className="tabular-nums">{formatCurrency(receivableStats.atrasoVal)}</strong>{" "}
                — utilize o botão "Gerar Ofício / E-mail de Cobrança" na linha correspondente.
              </span>
            </span>
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left text-xs min-w-[920px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
              <tr>
                <th className="p-3.5 font-bold">Órgão Público / Empenho</th>
                <th className="p-3.5 font-bold">NF de Venda</th>
                <th className="p-3.5 font-bold">Entrega / Atesto</th>
                <th className="p-3.5 font-bold">Previsão Legal</th>
                <th className="p-3.5 font-bold text-right">Valor Líq. a Receber</th>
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
                      status === "Pago/Liquidado"
                        ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                        : status === "Em Atraso"
                          ? "bg-rose-100 text-rose-800 border-rose-300"
                          : status === "Vence Hoje"
                            ? "bg-amber-100 text-amber-900 border-amber-300"
                            : "bg-sky-50 text-sky-800 border-sky-200";

                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/80 align-middle">
                        <td className="p-3.5">
                          <strong className="text-slate-900 block">{rec.orgao}</strong>
                          <span className="text-[11px] text-slate-500">
                            {rec.numeroPregao} · NE: <strong>{rec.numeroEmpenho || "S/N"}</strong>
                          </span>
                        </td>
                        <td className="p-3.5">
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-slate-800 tabular-nums">
                            NF #{rec.numeroNfVenda || "Pendente"}
                          </span>
                        </td>
                        <td className="p-3.5">
                          <input
                            type="date"
                            value={atestoDate}
                            onChange={(e) =>
                              onUpdateReceivable(rec.id, {
                                dataEntregaAtesto: e.target.value,
                              })
                            }
                            className="px-2 py-1 rounded-lg border border-slate-300 text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-3.5 tabular-nums">
                          <strong className="text-slate-900 block">
                            {formatShortDate(dueDate)}
                          </strong>
                          <span className="text-[11px] text-slate-500">
                            +{rec.prazoPagamentoDias ?? 30} dias após atesto
                          </span>
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          <strong className="text-slate-900 text-sm block">
                            {formatCurrency(valorLiquidoReceber)}
                          </strong>
                          <span className="text-[11px] text-slate-500">
                            Bruto: {formatCurrency(valorBruto)}
                          </span>
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap ${badgeClass}`}
                          >
                            {status}
                            {status === "Em Atraso" && ` (${Math.abs(diffDays)}d)`}
                            {status === "No Prazo" && ` (${diffDays}d)`}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {status !== "Pago/Liquidado" && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateReceivable(rec.id, { statusRecebimento: "Pago" })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Marcar Pago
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
                              <Mail className="w-3.5 h-3.5 text-[#00D4AA]" /> Gerar Ofício / E-mail
                              de Cobrança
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
      </div>

      {/* CONTAS A PAGAR, CONTAS A RECEBER & CONCILIAÇÃO BANCÁRIA (SUPABASE) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Landmark className="w-5 h-5 text-[#0077FF]" />
                Contas a Pagar, Contas a Receber & Conciliação Bancária
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                  supabaseConnected
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-slate-100 text-slate-600 border-slate-200"
                }`}
              >
                <Cloud className="w-3 h-3" />
                {supabaseConnected
                  ? "Sincronizado em Tempo Real • financeiro_lancamentos"
                  : "Modo Local (Pronto p/ Supabase)"}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Controle completo de obrigações com fornecedores, recebíveis diversos e conferência
              com extrato bancário (PIX, Boleto, TED e Ordem Bancária).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNewLancamentoModal("pagar")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" /> Nova Conta a Pagar
            </button>
            <button
              type="button"
              onClick={() => openNewLancamentoModal("receber")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" /> Nova Conta a Receber
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
          <div className="p-4 rounded-xl bg-rose-50/80 border border-rose-200">
            <span className="text-rose-900 font-semibold flex items-center gap-1.5">
              <ArrowUpCircle className="w-4 h-4 text-rose-600" /> Contas a Pagar (Em Aberto)
            </span>
            <p className="text-xl font-extrabold text-rose-700 mt-1">
              {formatCurrency(lancamentosStats.pagarAberto)}
            </p>
            <span className="text-[11px] text-rose-700">Fornecedores, fretes e taxas</span>
          </div>

          <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200">
            <span className="text-emerald-900 font-semibold flex items-center gap-1.5">
              <ArrowDownCircle className="w-4 h-4 text-emerald-600" /> A Receber (Em Aberto)
            </span>
            <p className="text-xl font-extrabold text-emerald-700 mt-1">
              {formatCurrency(lancamentosStats.receberAberto)}
            </p>
            <span className="text-[11px] text-emerald-700">Lançamentos previstos a entrar</span>
          </div>

          <div className="p-4 rounded-xl bg-sky-50/80 border border-sky-200">
            <span className="text-sky-900 font-semibold flex items-center gap-1.5">
              <Landmark className="w-4 h-4 text-[#0077FF]" /> Saldo Conciliado no Extrato
            </span>
            <p
              className={`text-xl font-extrabold mt-1 ${
                lancamentosStats.saldoConciliado >= 0 ? "text-[#041128]" : "text-rose-700"
              }`}
            >
              {formatCurrency(lancamentosStats.saldoConciliado)}
            </p>
            <span className="text-[11px] text-sky-800">
              {lancamentosStats.conciliadosCount} item(ns) conferido(s) no banco
            </span>
          </div>

          <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200">
            <span className="text-amber-900 font-semibold block">
              Pendentes de Conciliação Bancária
            </span>
            <p className="text-xl font-extrabold text-amber-800 mt-1">
              {lancamentosStats.pendentesConciliacaoCount} lançamento(s)
            </p>
            <span className="text-[11px] text-amber-800">
              Total: {formatCurrency(lancamentosStats.pendentesConciliacaoVal)}
            </span>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { id: "TODOS", label: `Todos (${financeiroLancamentos.length})` },
                {
                  id: "PAGAR",
                  label: `A Pagar (${
                    financeiroLancamentos.filter((l) => l.tipo === "pagar").length
                  })`,
                },
                {
                  id: "RECEBER",
                  label: `A Receber (${
                    financeiroLancamentos.filter((l) => l.tipo === "receber").length
                  })`,
                },
                {
                  id: "PENDENTE_CONCILIACAO",
                  label: `A Conciliar (${lancamentosStats.pendentesConciliacaoCount})`,
                },
                {
                  id: "CONCILIADOS",
                  label: `Conciliados (${lancamentosStats.conciliadosCount})`,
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
                placeholder="Buscar descrição, NF, banco..."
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
          <table className="w-full text-left text-xs min-w-[980px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-[11px] uppercase tracking-wider">
              <tr>
                <th className="p-3.5 font-bold">Tipo & Descrição</th>
                <th className="p-3.5 font-bold">Fornecedor / Órgão</th>
                <th className="p-3.5 font-bold">Banco & Forma</th>
                <th className="p-3.5 font-bold">Vencimento</th>
                <th className="p-3.5 font-bold text-right">Valor</th>
                <th className="p-3.5 font-bold">Status & Conciliação</th>
                <th className="p-3.5 font-bold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLancamentos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    Nenhum lançamento encontrado neste filtro. Clique em "Nova Conta a Pagar" ou
                    "Nova Conta a Receber" para registrar.
                  </td>
                </tr>
              ) : (
                filteredLancamentos.map((l) => {
                  const isOverdue =
                    l.status === "Pendente" &&
                    l.dataVencimento < new Date().toISOString().slice(0, 10);
                  return (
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
                              {l.numeroPregao ? ` · ${l.numeroPregao}` : ""}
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
                      <td className="p-3.5 tabular-nums">
                        <span
                          className={`font-bold block ${
                            isOverdue ? "text-rose-700" : "text-slate-800"
                          }`}
                        >
                          {formatShortDate(l.dataVencimento)}
                        </span>
                        {l.dataLiquidacao && (
                          <span className="text-[11px] text-emerald-700">
                            Liq.: {formatShortDate(l.dataLiquidacao)}
                          </span>
                        )}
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
                      <td className="p-3.5 space-y-1">
                        <div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${
                              l.status === "Liquidado"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : l.status === "Cancelado"
                                  ? "bg-slate-100 text-slate-500 border-slate-200"
                                  : isOverdue
                                    ? "bg-rose-50 text-rose-800 border-rose-200"
                                    : "bg-amber-50 text-amber-900 border-amber-200"
                            }`}
                          >
                            {l.status === "Pendente" && isOverdue ? "Vencido" : l.status}
                          </span>
                        </div>
                        <div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                              l.conciliadoBancario
                                ? "bg-sky-50 text-sky-800 border-sky-200"
                                : "bg-slate-100 text-slate-600 border-slate-200"
                            }`}
                          >
                            <Landmark className="w-3 h-3" />
                            {l.conciliadoBancario
                              ? `Conciliado${l.extratoRef ? ` (${l.extratoRef})` : ""}`
                              : "Não conciliado"}
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {l.status === "Pendente" && (
                            <button
                              type="button"
                              onClick={() =>
                                onSaveFinanceiroLancamento(
                                  {
                                    ...l,
                                    status: "Liquidado",
                                    dataLiquidacao: new Date().toISOString().slice(0, 10),
                                    atualizadoEm: new Date().toISOString(),
                                  },
                                  true
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              {l.tipo === "pagar" ? "Pagar" : "Receber"}
                            </button>
                          )}

                          {l.status !== "Cancelado" && !l.conciliadoBancario ? (
                            <button
                              type="button"
                              onClick={() =>
                                setReconcileModal({
                                  open: true,
                                  entry: l,
                                  dataConciliacao:
                                    l.dataLiquidacao || new Date().toISOString().slice(0, 10),
                                  extratoRef: l.extratoRef || "",
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold cursor-pointer"
                            >
                              Conciliar Extrato
                            </button>
                          ) : l.conciliadoBancario ? (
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
                          ) : null}

                          <button
                            type="button"
                            onClick={() => openEditLancamentoModal(l)}
                            className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Editar lançamento"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFinanceiroLancamento(l.id)}
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Excluir lançamento"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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
                  onBatchApprove(ids);
                  setSelectedPendingIds([]);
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
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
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
                          <strong className="text-blue-700">{formatCurrency(totals.venda)}</strong>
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
                      onClick={() => onBatchApprove([t.id])}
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
          <span className="text-xs font-semibold text-slate-500">Impostos + Taxas Portais</span>
          <p className="text-2xl font-extrabold text-rose-600 mt-1">
            {formatCurrency(dreSummary.custosOperacionais)}
          </p>
        </div>
        <div className="bg-emerald-900 text-white p-5 rounded-2xl">
          <span className="text-xs font-semibold text-emerald-300">Lucro Líquido Real</span>
          <p className="text-2xl font-extrabold mt-1">
            {formatCurrency(dreSummary.lucroLiquido)}
          </p>
        </div>
      </div>

      {/* TABELA DE TAXAS OPERACIONAIS POR PORTAL */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Taxas Operacionais por Portal (Desconto Automático na Margem)
          </h3>
          <p className="text-xs text-slate-500">
            Configure o custo de cada plataforma; o cálculo abate automaticamente no Preço Mínimo de
            Lance.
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
                      onChange={(e) => onUpdatePortalFee(pf.id, { valor: Number(e.target.value) })}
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
                onClick={() => window.print()}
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
                      ? "Nova Conta a Pagar"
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
                  onClick={() =>
                    setLancamentoModal((prev) => ({ ...prev, tipo: "pagar" }))
                  }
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
                  onClick={() =>
                    setLancamentoModal((prev) => ({ ...prev, tipo: "receber" }))
                  }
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
                    placeholder="Ex: Pagamento NF compra papelaria / Ordem Bancária Empenho"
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
                      ? "Fornecedor / Favorecido"
                      : "Órgão Público / Pagador"}
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Kalunga Atacado B2B / Prefeitura"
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
                    <option value="Recebimento Órgão Público">Recebimento Órgão Público</option>
                    <option value="Despesa Operacional">Despesa Operacional</option>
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
                    <option value="PIX">PIX</option>
                    <option value="Boleto">Boleto Bancário</option>
                    <option value="TED / DOC">TED / DOC</option>
                    <option value="Ordem Bancária">Ordem Bancária (OB/SIAFI)</option>
                    <option value="Cartão Corporativo">Cartão Corporativo</option>
                    <option value="Dinheiro / Caixa">Dinheiro / Caixa</option>
                  </select>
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
                    <option value="Pendente">Pendente</option>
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
                              ? new Date().toISOString().slice(0, 10)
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
                    dataConciliacao: new Date().toISOString().slice(0, 10),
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
                    status: entry.status === "Pendente" ? "Liquidado" : entry.status,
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
                  dataConciliacao: new Date().toISOString().slice(0, 10),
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
                      dataConciliacao: new Date().toISOString().slice(0, 10),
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
    </div>
  );
}
