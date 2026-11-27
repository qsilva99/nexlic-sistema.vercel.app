import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { calcularPrecificacaoItem, formatCurrency, getPortalFeeConfig } from "../data/seed";
import type { FinancialRecord, GlobalParams, PortalFee, PortalFeeType, Tender } from "../types";

interface FinanceViewProps {
  pendingApprovals: Tender[];
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  financialRecords: FinancialRecord[];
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
        return acc;
      },
      { faturamento: 0, custoProdutos: 0, custosOperacionais: 0, lucroLiquido: 0 }
    );
  }, [financialRecords]);

  return (
    <div className="space-y-6">
      <div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
          Financeiro & Governança
        </span>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">
          Painel Financeiro (DRE), Aprovação em Lote & Taxas de Portais
        </h1>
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
