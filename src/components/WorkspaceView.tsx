import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  Plus,
  Printer,
  Scale,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import {
  calcularPrecificacaoItem,
  formatCurrency,
  formatShortDate,
  getPortalFeeConfig,
  slugifyGoogle,
  slugifyML,
} from "../data/seed";
import type {
  ActiveRole,
  AnalysisSubTab,
  CompanyProfile,
  GlobalParams,
  PortalFee,
  Supplier,
  Tender,
  TenderEmpenho,
  TenderItem,
} from "../types";
import { TenderStatusBadge } from "./StatusBadge";

interface LastPurchaseMatch {
  preco: number;
  data: string;
  fornecedor: string;
  produtoNome: string;
}

interface WorkspaceViewProps {
  tenders: Tender[];
  selectedTender: Tender | null;
  onSelectTender: (id: string) => void;
  analysisSubTab: AnalysisSubTab;
  onSelectSubTab: (tab: AnalysisSubTab) => void;
  activeRole: ActiveRole;
  portalFees: PortalFee[];
  globalParams: GlobalParams;
  suppliers: Supplier[];
  company: CompanyProfile;
  batchMarginInput: number;
  batchTaxInput: number;
  onChangeBatchMargin: (v: number) => void;
  onChangeBatchTax: (v: number) => void;
  onApplyBatchMarginAndTax: () => void;
  onOpenNewTenderModal: () => void;
  onRequestApproval: (tender: Tender) => void;
  onOpenLegalModal: () => void;
  onOpenProposalModal: () => void;
  onOpenAuditorModal: (item: TenderItem) => void;
  onUpdateItem: (tenderId: string, itemId: string, field: keyof TenderItem, value: number | string) => void;
  onUpdateEmpenho: (tenderId: string, patch: Partial<TenderEmpenho>) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export function WorkspaceView({
  tenders,
  selectedTender,
  onSelectTender,
  analysisSubTab,
  onSelectSubTab,
  activeRole,
  portalFees,
  globalParams,
  suppliers,
  company,
  batchMarginInput,
  batchTaxInput,
  onChangeBatchMargin,
  onChangeBatchTax,
  onApplyBatchMarginAndTax,
  onOpenNewTenderModal,
  onRequestApproval,
  onOpenLegalModal,
  onOpenProposalModal,
  onOpenAuditorModal,
  onUpdateItem,
  onUpdateEmpenho,
  onNotifyToast,
}: WorkspaceViewProps) {
  const activePortalFee = getPortalFeeConfig(selectedTender?.portal, portalFees);

  const findLastPurchasePrice = (itemDescription: string): LastPurchaseMatch | null => {
    if (!itemDescription) return null;
    const words = itemDescription
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    if (words.length === 0) return null;

    for (const sup of suppliers) {
      for (const prod of sup.produtos) {
        const pLower = prod.nome.toLowerCase();
        const matches = words.filter((w) => pLower.includes(w));
        if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
          return {
            preco: prod.preco,
            data: prod.dataCotacao,
            fornecedor: sup.nomeFantasia,
            produtoNome: prod.nome,
          };
        }
      }
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
            Operacional & Precificação
          </span>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Analisador de Editais & Cotação Rápida
          </h1>
          <p className="text-sm text-slate-600">
            Cotação item a item com histórico do último preço pago, pesquisa ML/Google, auditoria IA
            e Proposta Comercial.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewTenderModal}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm"
        >
          <Plus className="w-4 h-4" /> Analisar Novo Edital (IA)
        </button>
      </div>

      {/* SELETOR DE LICITAÇÕES */}
      <div className="flex gap-2 overflow-x-auto pb-2">
        {tenders.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onSelectTender(t.id)}
            className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition shrink-0 text-left ${
              selectedTender?.id === t.id
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            <span className="block">{t.numeroPregao}</span>
            <span className="text-[11px] font-normal opacity-75">
              {t.orgao.slice(0, 28)} • {t.portal}
            </span>
          </button>
        ))}
      </div>

      {selectedTender && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <TenderStatusBadge status={selectedTender.status} />
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                    Portal: {selectedTender.portal}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  {selectedTender.numeroPregao} — {selectedTender.orgao}
                </h2>
                <p className="text-sm text-slate-600">{selectedTender.objeto}</p>
                {selectedTender.observacaoFinanceiro && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 inline-block mt-1">
                    <strong>Parecer Financeiro:</strong> {selectedTender.observacaoFinanceiro}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {(selectedTender.status === "Em Cotação" ||
                  selectedTender.status === "Ajuste Solicitado") && (
                  <button
                    type="button"
                    onClick={() => onRequestApproval(selectedTender)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm"
                  >
                    <Send className="w-4 h-4" /> Solicitar Aprovação de Preço
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenLegalModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold"
                >
                  <Scale className="w-4 h-4 text-indigo-600" /> Peças Jurídicas & Declarações
                </button>

                {selectedTender.status === "Aprovado para Disputa" || activeRole === "admin" ? (
                  <button
                    type="button"
                    onClick={onOpenProposalModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm"
                  >
                    <Printer className="w-4 h-4" /> Gerar Proposta Comercial (PDF)
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold">
                    <Lock className="w-3.5 h-3.5" /> Proposta PDF Aguardando Financeiro
                  </span>
                )}
              </div>
            </div>

            {/* ALERTA DE CUSTO DE PARTICIPAÇÃO DA PLATAFORMA */}
            <div
              className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                activePortalFee.tipo === "isento"
                  ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                  : "bg-amber-50 border-amber-300 text-amber-950"
              }`}
            >
              <span className="font-semibold flex items-center gap-2">
                {activePortalFee.tipo === "isento" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>
                  <strong>Regra da Plataforma ({selectedTender.portal}):</strong>{" "}
                  {activePortalFee.label}.
                  {activePortalFee.tipo !== "isento" &&
                    " Esse custo já está embutido automaticamente no Preço Mínimo de Lance."}
                </span>
              </span>
            </div>

            {/* SUB-ABAS */}
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { id: "cotacao" as AnalysisSubTab, label: `Tabela de Cotação (${selectedTender.itens.length})` },
                { id: "empenho" as AnalysisSubTab, label: "Execução, Empenho & Pedido Fornecedor" },
                { id: "riscos" as AnalysisSubTab, label: "Riscos & Habilitação" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectSubTab(st.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                    analysisSubTab === st.id
                      ? "bg-slate-900 text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* SUB-ABA: TABELA DE COTAÇÃO */}
          {analysisSubTab === "cotacao" && (
            <div className="p-4 sm:p-6 space-y-4">
              {activeRole !== "tecnico" && (
                <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-emerald-950">
                    <span className="font-bold block">
                      Ajuste de Margem & Imposto em Lote (Todos os Itens)
                    </span>
                    <span>
                      Defina um percentual único para recalcular toda a tabela instantaneamente:
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-700">Imposto %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchTaxInput}
                        onChange={(e) => onChangeBatchTax(Number(e.target.value))}
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-emerald-900">Margem Lucro %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchMarginInput}
                        onChange={(e) => onChangeBatchMargin(Number(e.target.value))}
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-emerald-400 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onApplyBatchMarginAndTax}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                    >
                      Aplicar a Todos os Itens
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[1080px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                      <th className="p-3 font-bold w-12">Item</th>
                      <th className="p-3 font-bold w-80">
                        Especificação, Última Compra & Pesquisa
                      </th>
                      <th className="p-3 font-bold text-center w-20">Qtd</th>
                      <th className="p-3 font-bold text-right w-28">Ref. Edital</th>
                      <th className="p-3 font-bold w-32">Custo Unit. (R$)</th>
                      <th className="p-3 font-bold w-28">Frete Unit. (R$)</th>
                      {activeRole !== "tecnico" && (
                        <>
                          <th className="p-3 font-bold w-24">Imposto %</th>
                          <th className="p-3 font-bold w-24">Margem %</th>
                        </>
                      )}
                      <th className="p-3 font-bold text-right w-36 bg-blue-50/70 text-blue-900">
                        Preço Mín. Lance
                      </th>
                      {activeRole !== "tecnico" && (
                        <th className="p-3 font-bold text-right w-32 bg-emerald-50/70 text-emerald-900">
                          Lucro Líq. Est.
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {selectedTender.itens.map((item) => {
                      const calc = calcularPrecificacaoItem(
                        item,
                        globalParams.defaultImposto,
                        globalParams.defaultMargem,
                        activeRole,
                        activePortalFee,
                        selectedTender.itens.length
                      );
                      const lastPurchase = findLastPurchasePrice(item.descricao);
                      const isLocked =
                        activeRole === "tecnico" &&
                        selectedTender.status === "Aguardando Aprovação Financeira";
                      const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                      const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                        item.termoBusca
                      )}`;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                          <td className="p-3 font-bold text-slate-800 tabular-nums">
                            #{item.numero}
                          </td>
                          <td className="p-3 space-y-2">
                            <p className="text-slate-800 font-medium leading-relaxed">
                              {item.descricao}
                            </p>

                            {lastPurchase && (
                              <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-indigo-900">
                                  <strong>Última compra:</strong>{" "}
                                  {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor} em{" "}
                                  {formatShortDate(lastPurchase.data)})
                                </span>
                                {!isLocked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateItem(
                                        selectedTender.id,
                                        item.id,
                                        "custoFornecedor",
                                        lastPurchase.preco
                                      );
                                      onNotifyToast(
                                        `Custo atualizado para ${formatCurrency(lastPurchase.preco)}`
                                      );
                                    }}
                                    className="px-2 py-0.5 rounded bg-indigo-600 text-white font-bold shrink-0 hover:bg-indigo-700"
                                  >
                                    Usar custo
                                  </button>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={mlUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-300 hover:bg-amber-400 text-slate-900 font-bold text-[11px]"
                              >
                                <ExternalLink className="w-3 h-3" /> Mercado Livre
                              </a>
                              <a
                                href={googleUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-800 font-bold text-[11px]"
                              >
                                <Search className="w-3 h-3" /> Google Shopping
                              </a>
                              <button
                                type="button"
                                onClick={() => onOpenAuditorModal(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold text-[11px]"
                              >
                                <Sparkles className="w-3 h-3" /> Conferir Anúncio
                              </button>
                            </div>
                          </td>
                          <td className="p-3 text-center font-semibold tabular-nums">
                            {item.qtd} <span className="text-slate-400">{item.unidade}</span>
                          </td>
                          <td className="p-3 text-right font-semibold text-slate-600 tabular-nums">
                            {formatCurrency(item.valorRef)}
                          </td>
                          <td className="p-3">
                            <input
                              type="number"
                              step="0.01"
                              disabled={isLocked}
                              value={item.custoFornecedor}
                              onChange={(e) =>
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "custoFornecedor",
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-slate-900 disabled:bg-slate-100 tabular-nums"
                            />
                          </td>
                          <td className="p-3">
                            <input
                              type="number"
                              step="0.01"
                              disabled={isLocked}
                              value={item.frete}
                              onChange={(e) =>
                                onUpdateItem(
                                  selectedTender.id,
                                  item.id,
                                  "frete",
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-900 disabled:bg-slate-100 tabular-nums"
                            />
                          </td>

                          {activeRole !== "tecnico" && (
                            <>
                              <td className="p-3">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.impostoPerc ?? globalParams.defaultImposto}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "impostoPerc",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold tabular-nums"
                                />
                              </td>
                              <td className="p-3">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={item.margemPerc ?? globalParams.defaultMargem}
                                  onChange={(e) =>
                                    onUpdateItem(
                                      selectedTender.id,
                                      item.id,
                                      "margemPerc",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                                />
                              </td>
                            </>
                          )}

                          <td className="p-3 text-right bg-blue-50/40 tabular-nums">
                            <div
                              className={`font-extrabold text-sm ${
                                calc.acimaDoEdital ? "text-rose-600" : "text-blue-950"
                              }`}
                            >
                              {formatCurrency(calc.precoMinimoUnitario)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Total: {formatCurrency(calc.precoMinimoTotal)}
                            </div>
                            {calc.acimaDoEdital && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                Acima do Edital
                              </span>
                            )}
                            {calc.riscoInexequibilidade && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                Alerta Exequibilidade
                              </span>
                            )}
                          </td>

                          {activeRole !== "tecnico" && (
                            <td className="p-3 text-right bg-emerald-50/40 tabular-nums">
                              <div className="font-extrabold text-sm text-emerald-700">
                                {formatCurrency(calc.lucroTotal)}
                              </div>
                              <div className="text-[11px] text-emerald-600 font-semibold">
                                ({calc.margemPerc}% líq.)
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-ABA: CONFERÊNCIA DE EMPENHO E PEDIDO AO FORNECEDOR */}
          {analysisSubTab === "empenho" && (
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Número da Nota de Empenho (NE)
                  </label>
                  <input
                    type="text"
                    value={selectedTender.empenho?.numero || ""}
                    onChange={(e) =>
                      onUpdateEmpenho(selectedTender.id, { numero: e.target.value })
                    }
                    placeholder="Ex: NE-2026/001489"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Data Recebimento do Empenho
                  </label>
                  <input
                    type="date"
                    value={selectedTender.empenho?.dataRecebimento || ""}
                    onChange={(e) =>
                      onUpdateEmpenho(selectedTender.id, { dataRecebimento: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Status de Execução & Entrega
                  </label>
                  <select
                    value={selectedTender.empenho?.statusExecucao || "Aguardando Empenho"}
                    onChange={(e) =>
                      onUpdateEmpenho(selectedTender.id, { statusExecucao: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    <option value="Aguardando Empenho">Aguardando Empenho</option>
                    <option value="Empenhado / Comprando">Empenhado / Comprando</option>
                    <option value="Em Trânsito / Entrega">Em Trânsito / Entrega</option>
                    <option value="Entregue / Aguardando Atesto">Entregue / Aguardando Atesto</option>
                    <option value="Pago">Pago (Liquidado)</option>
                  </select>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Resumo de Pedido de Compra para Enviar ao Fornecedor
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const txt =
                        `PEDIDO DE COMPRA - ${company.razaoSocial}\nRef. Licitação: ${selectedTender.numeroPregao} (${selectedTender.orgao})\n` +
                        selectedTender.itens
                          .map(
                            (it) =>
                              `• Item ${it.numero}: ${it.qtd} ${it.unidade} - ${it.descricao} (Marca: ${
                                it.marcaModelo || "Conforme cotado"
                              })`
                          )
                          .join("\n");
                      navigator.clipboard?.writeText(txt);
                      onNotifyToast("Resumo do pedido copiado para enviar ao fornecedor!");
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar Pedido ao Fornecedor
                  </button>
                </div>
                <p className="text-xs text-slate-600">
                  Confira se a quantidade, marca e valor unitário da Nota de Empenho batem 100% com
                  a proposta antes de faturar.
                </p>
              </div>
            </div>
          )}

          {/* SUB-ABA: RISCOS */}
          {analysisSubTab === "riscos" && (
            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                <strong className="block text-blue-900 uppercase mb-1">
                  Qualificação Técnica
                </strong>
                <p className="text-slate-700">{selectedTender.riscos?.qualificacaoTecnica}</p>
              </div>
              <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200">
                <strong className="block text-purple-900 uppercase mb-1">Amostras & Marcas</strong>
                <p className="text-slate-700">{selectedTender.riscos?.amostras}</p>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <strong className="block text-emerald-900 uppercase mb-1">Entrega & Garantia</strong>
                <p className="text-slate-700">{selectedTender.riscos?.entregaGarantia}</p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <strong className="block text-amber-950 uppercase mb-1">Alertas Críticos</strong>
                <p className="text-slate-800 font-semibold">
                  {selectedTender.riscos?.alertasCriticos}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
