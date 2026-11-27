import { useMemo, useState } from "react";
import { AlertTriangle, BadgeDollarSign, FileText, Target } from "lucide-react";
import { calcularPrecificacaoItem, formatCurrency, getPortalFeeConfig } from "../data/seed";
import type {
  DigitalCertificateInfo,
  FinancialRecord,
  GlobalParams,
  IssuedNfe,
  PortalFee,
  PortalFeeType,
  Tender,
} from "../types";

interface FinanceViewProps {
  pendingApprovals: Tender[];
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  financialRecords: FinancialRecord[];
  issuedNfes: IssuedNfe[];
  certificate: DigitalCertificateInfo | null;
  monthlyBillingGoal: number;
  onUpdateBillingGoal: (goal: number) => void;
  onGoToNfeBilling: () => void;
  onBatchApprove: (ids: string[]) => void;
  onOpenQuotation: (tenderId: string) => void;
  onOpenRejectModal: (tenderId: string) => void;
  onUpdatePortalFee: (id: string, patch: Partial<PortalFee>) => void;
}

export function FinanceView({
  pendingApprovals,
  portalFees,
  globalParams,
  financialRecords,
  issuedNfes,
  certificate,
  monthlyBillingGoal,
  onUpdateBillingGoal,
  onGoToNfeBilling,
  onBatchApprove,
  onOpenQuotation,
  onOpenRejectModal,
  onUpdatePortalFee,
}: FinanceViewProps) {
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);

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

  const goalPercent =
    monthlyBillingGoal > 0
      ? Math.min(100, Math.round((dreSummary.faturamento / monthlyBillingGoal) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
            Financeiro & Governança
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Painel Financeiro, Faturamento & Taxas de Portais
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToNfeBilling}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm shrink-0"
        >
          <FileText className="w-4 h-4" />
          Emitir NF-e / Certificado Digital
        </button>
      </div>

      {/* CAMPO FATURAMENTO NO FINANCEIRO */}
      <div className="bg-white p-6 rounded-2xl border border-emerald-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BadgeDollarSign className="w-5 h-5 text-emerald-600" />
              Faturamento & Recebimentos (Órgãos Públicos)
            </h2>
            <p className="text-xs text-slate-500">
              Acompanhamento de faturamento bruto, valores pagos vs. empenhos a receber e status do
              certificado digital para emissão.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Target className="w-4 h-4 text-slate-500" />
            <span className="font-semibold text-slate-600">Meta de Faturamento (R$):</span>
            <input
              type="number"
              min="0"
              step="500"
              value={monthlyBillingGoal}
              onChange={(e) => onUpdateBillingGoal(Number(e.target.value) || 0)}
              className="w-32 px-2.5 py-1.5 rounded-xl border border-slate-300 font-bold tabular-nums text-right"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-slate-500 font-semibold block">Faturamento Total Emitido</span>
            <p className="text-xl font-extrabold text-slate-900 mt-1">
              {formatCurrency(dreSummary.faturamento)}
            </p>
            <span className="text-[11px] text-slate-500">
              {financialRecords.length} registro(s) • {issuedNfes.filter((n) => n.status !== "Cancelada").length} NF-e(s) gerada(s)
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
            <span className="text-[11px] text-amber-800">Empenho / Atesto / Ordem Bancária</span>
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
              className="text-[11px] font-bold text-indigo-700 underline mt-1"
            >
              {certificate ? "Gerenciar Certificado / Emitir NF" : "Inserir Certificado A1"}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-600">Progresso da Meta de Faturamento</span>
            <span className="text-emerald-700 tabular-nums">{goalPercent}%</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all"
              style={{ width: `${goalPercent}%` }}
            />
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
                className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-950"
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
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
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
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                    >
                      Abrir Cotação
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenRejectModal(t.id)}
                      className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold"
                    >
                      Solicitar Ajuste
                    </button>
                    <button
                      type="button"
                      onClick={() => onBatchApprove([t.id])}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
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
    </div>
  );
}
