import {
  AlertTriangle,
  ArrowDownCircle,
  BookmarkCheck,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileArchive,
  Lock,
  Plus,
  Printer,
  Scale,
  Search,
  Send,
  Sparkles,
  Trash2,
  Warehouse,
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
  InventoryItem,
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

interface StockMatch {
  item: InventoryItem;
  fisico: number;
  reservadoTotal: number;
  reservadoEsteEdital: number;
  disponivel: number;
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
  inventory: InventoryItem[];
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
  onOpenFullDossier: () => void;
  onOpenAuditorModal: (item: TenderItem) => void;
  onUpdateTenderResult: (tenderId: string, resultado: string, valorFinalVencedor?: number) => void;
  onDeleteTender?: (tenderId: string) => void;
  onUpdateItem: (tenderId: string, itemId: string, field: keyof TenderItem, value: number | string) => void;
  onUpdateEmpenho: (tenderId: string, patch: Partial<TenderEmpenho>) => void;
  onReserveStockForTender: (inventoryItemId: string, tenderId: string, qtd: number) => void;
  onDeductStockForEmpenho: (inventoryItemId: string, tender: Tender, qtd: number) => void;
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
  inventory,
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
  onOpenFullDossier,
  onOpenAuditorModal,
  onUpdateTenderResult,
  onDeleteTender,
  onUpdateItem,
  onUpdateEmpenho,
  onReserveStockForTender,
  onDeductStockForEmpenho,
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

  const findStockMatch = (itemDescription: string): StockMatch | null => {
    if (!itemDescription || !inventory || inventory.length === 0) return null;
    const words = itemDescription
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (words.length === 0) return null;

    for (const inv of inventory) {
      const invNorm = `${inv.nome} ${inv.sku}`
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      const matches = words.filter((w) => invNorm.includes(w));
      if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
        const fisico = Number(inv.quantidadeAtual) || 0;
        const reservadoTotal = (inv.reservas || []).reduce(
          (acc, r) => acc + (Number(r.qtd) || 0),
          0
        );
        const reservadoEsteEdital = (inv.reservas || [])
          .filter((r) => r.licitacaoId === selectedTender?.id)
          .reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        const disponivel = Math.max(0, fisico - reservadoTotal);
        return {
          item: inv,
          fisico,
          reservadoTotal,
          reservadoEsteEdital,
          disponivel,
        };
      }
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Operacional & Precificação
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Analisador de Editais & Cotação Rápida
          </h1>
          <p className="text-sm text-slate-600">
            Cotação item a item com histórico de compras, pesquisa ML/Google, auditoria IA e
            Proposta Comercial.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewTenderModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" /> Analisar Novo Edital (IA)
        </button>
      </div>

      {/* SELETOR DE LICITAÇÕES */}
      <div className="flex gap-2.5 overflow-x-auto pb-2">
        {tenders.map((t) => {
          const isSelected = selectedTender?.id === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTender(t.id)}
              className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition shrink-0 text-left cursor-pointer ${
                isSelected
                  ? "bg-[#041128] text-white border-[#041128] shadow-xs"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <span className="block">{t.numeroPregao}</span>
              <span className={`text-[11px] font-normal ${isSelected ? "text-slate-300" : "text-slate-500"}`}>
                {t.orgao.slice(0, 28)} • {t.portal}
              </span>
            </button>
          );
        })}
      </div>

      {selectedTender && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <TenderStatusBadge status={selectedTender.status} />
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
                    Portal: {selectedTender.portal}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  {selectedTender.numeroPregao} — {selectedTender.orgao}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {selectedTender.objeto}
                </p>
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
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    <Send className="w-4 h-4" /> Solicitar Aprovação
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenLegalModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  <Scale className="w-4 h-4 text-[#0077FF]" /> Peças Jurídicas & Declarações
                </button>

                {selectedTender.status === "Aprovado para Disputa" || activeRole === "admin" ? (
                  <button
                    type="button"
                    onClick={onOpenProposalModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    <Printer className="w-4 h-4" /> Gerar Proposta (PDF)
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold">
                    <Lock className="w-3.5 h-3.5" /> Proposta Aguardando Financeiro
                  </span>
                )}

                <button
                  type="button"
                  onClick={onOpenFullDossier}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <FileArchive className="w-4 h-4 text-[#00D4AA]" /> Exportar Dossiê Completo do
                  Processo
                </button>

                {onDeleteTender && activeRole !== "tecnico" && tenders.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteTender(selectedTender.id)}
                    title="Excluir licitação"
                    className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {activeRole !== "tecnico" && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-600">Resultado:</span>
                  <select
                    value={selectedTender.resultado || "Em Andamento"}
                    onChange={(e) =>
                      onUpdateTenderResult(
                        selectedTender.id,
                        e.target.value,
                        selectedTender.valorFinalVencedor
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-800"
                  >
                    <option value="Em Andamento">Em Andamento</option>
                    <option value="Vencida">Vencida</option>
                    <option value="Perdida">Perdida</option>
                    <option value="Deserta / Cancelada">Deserta / Cancelada</option>
                  </select>
                </div>
                {selectedTender.resultado === "Vencida" && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-emerald-800">Valor Adjudicado (R$):</span>
                    <input
                      type="number"
                      step="0.01"
                      value={selectedTender.valorFinalVencedor || 0}
                      onChange={(e) =>
                        onUpdateTenderResult(
                          selectedTender.id,
                          "Vencida",
                          Number(e.target.value) || 0
                        )
                      }
                      className="w-32 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-bold text-emerald-800 tabular-nums"
                    />
                  </div>
                )}
              </div>
            )}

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
                { id: "empenho" as AnalysisSubTab, label: "Execução, Empenho & Fornecedor" },
                { id: "riscos" as AnalysisSubTab, label: "Riscos & Habilitação" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectSubTab(st.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    analysisSubTab === st.id
                      ? "bg-[#041128] text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* SUB-ABA: TABELA DE COTAÇÃO (RESPONSIVA DESKTOP + MOBILE) */}
          {analysisSubTab === "cotacao" && (
            <div className="p-4 sm:p-6 space-y-5">
              {activeRole !== "tecnico" && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="text-xs text-slate-700">
                    <span className="font-bold text-slate-900 block">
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
                        className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-emerald-900">Margem Lucro %:</span>
                      <input
                        type="number"
                        step="0.5"
                        value={batchMarginInput}
                        onChange={(e) => onChangeBatchMargin(Number(e.target.value))}
                        className="w-20 px-2.5 py-2 rounded-lg border border-emerald-400 text-xs font-bold bg-white tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onApplyBatchMarginAndTax}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      Aplicar a Todos os Itens
                    </button>
                  </div>
                </div>
              )}

              {/* MOBILE CARD LAYOUT (<md) */}
              <div className="md:hidden space-y-4">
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
                  const stockMatch = findStockMatch(item.descricao);
                  const isLocked =
                    activeRole === "tecnico" &&
                    selectedTender.status === "Aguardando Aprovação Financeira";
                  const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                  const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                    item.termoBusca
                  )}`;

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <span className="px-2 py-0.5 rounded bg-[#041128] text-white text-xs font-bold tabular-nums">
                          Item #{item.numero} • {item.qtd} {item.unidade}
                        </span>
                        <span className="text-xs font-bold text-slate-600 tabular-nums">
                          Ref. Edital: {formatCurrency(item.valorRef)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-800 leading-relaxed font-medium">
                        {item.descricao}
                      </p>

                      {lastPurchase && (
                        <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-800">
                            <strong>Catálogo / Última compra:</strong>{" "}
                            {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor})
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
                              className="px-2.5 py-1 rounded bg-[#0077FF] text-white font-bold shrink-0"
                            >
                              Usar
                            </button>
                          )}
                        </div>
                      )}

                      {stockMatch && (
                        <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-200 flex flex-col gap-2 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-emerald-950 font-semibold flex items-center gap-1.5">
                              <Warehouse className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span>
                                <strong>Estoque ({stockMatch.item.sku}):</strong>{" "}
                                {stockMatch.disponivel} {stockMatch.item.unidade} disp. · Custo{" "}
                                {formatCurrency(stockMatch.item.custoMedioUnitario)}
                              </span>
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateItem(
                                    selectedTender.id,
                                    item.id,
                                    "custoFornecedor",
                                    stockMatch.item.custoMedioUnitario
                                  );
                                  onNotifyToast(
                                    `Custo do estoque aplicado (${formatCurrency(
                                      stockMatch.item.custoMedioUnitario
                                    )})!`
                                  );
                                }}
                                className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold"
                              >
                                Usar custo do estoque
                              </button>
                            )}
                            {stockMatch.disponivel > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onReserveStockForTender(
                                    stockMatch.item.id,
                                    selectedTender.id,
                                    Math.min(item.qtd, stockMatch.disponivel)
                                  )
                                }
                                className="px-2.5 py-1 rounded bg-[#041128] text-white font-bold"
                              >
                                {stockMatch.reservadoEsteEdital > 0
                                  ? `✓ ${stockMatch.reservadoEsteEdital} reservado(s) (+)`
                                  : `Reservar ${Math.min(item.qtd, stockMatch.disponivel)}`}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={mlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-300 text-slate-900 font-bold text-[11px]"
                        >
                          <ExternalLink className="w-3 h-3" /> Mercado Livre
                        </a>
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#0062D6] border border-blue-200 font-bold text-[11px]"
                        >
                          <Search className="w-3 h-3" /> Google
                        </a>
                        <button
                          type="button"
                          onClick={() => onOpenAuditorModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#041128] text-white font-bold text-[11px]"
                        >
                          <Sparkles className="w-3 h-3 text-[#00D4AA]" /> Auditar
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Custo Unit. (R$)
                          </label>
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
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-bold text-slate-900 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Frete Unit. (R$)
                          </label>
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
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-semibold text-slate-900 tabular-nums"
                          />
                        </div>
                        {activeRole !== "tecnico" && (
                          <>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                Imposto %
                              </label>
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
                                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-semibold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                                Margem %
                              </label>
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
                                className="w-full px-2.5 py-2 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900 tabular-nums"
                              />
                            </div>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                        <div className="p-2.5 rounded-lg bg-blue-50/80 border border-blue-100">
                          <span className="block text-[10px] font-bold uppercase text-[#0062D6]">
                            Preço Mín. Lance
                          </span>
                          <span
                            className={`text-sm font-extrabold ${
                              calc.acimaDoEdital ? "text-rose-600" : "text-[#041128]"
                            }`}
                          >
                            {formatCurrency(calc.precoMinimoUnitario)}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            Total: {formatCurrency(calc.precoMinimoTotal)}
                          </span>
                        </div>
                        {activeRole !== "tecnico" && (
                          <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-100 text-right">
                            <span className="block text-[10px] font-bold uppercase text-emerald-700">
                              Lucro Líq. Est.
                            </span>
                            <span className="text-sm font-extrabold text-emerald-700">
                              {formatCurrency(calc.lucroTotal)}
                            </span>
                            <span className="block text-[10px] text-emerald-700">
                              ({calc.margemPerc}% líq.)
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP SPREADSHEET TABLE (md+) */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[1040px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                      <th className="p-3.5 font-bold w-12">Item</th>
                      <th className="p-3.5 font-bold w-80">
                        Especificação, Última Compra & Pesquisa
                      </th>
                      <th className="p-3.5 font-bold text-center w-20">Qtd</th>
                      <th className="p-3.5 font-bold text-right w-28">Ref. Edital</th>
                      <th className="p-3.5 font-bold w-32">Custo Unit. (R$)</th>
                      <th className="p-3.5 font-bold w-28">Frete Unit. (R$)</th>
                      {activeRole !== "tecnico" && (
                        <>
                          <th className="p-3.5 font-bold w-24">Imposto %</th>
                          <th className="p-3.5 font-bold w-24">Margem %</th>
                        </>
                      )}
                      <th className="p-3.5 font-bold text-right w-36 bg-blue-50/70 text-[#041128]">
                        Preço Mín. Lance
                      </th>
                      {activeRole !== "tecnico" && (
                        <th className="p-3.5 font-bold text-right w-32 bg-emerald-50/70 text-emerald-900">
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
                      const stockMatch = findStockMatch(item.descricao);
                      const isLocked =
                        activeRole === "tecnico" &&
                        selectedTender.status === "Aguardando Aprovação Financeira";
                      const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                      const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(
                        item.termoBusca
                      )}`;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                          <td className="p-3.5 font-bold text-slate-800 tabular-nums">
                            #{item.numero}
                          </td>
                          <td className="p-3.5 space-y-2">
                            <p className="text-slate-800 font-medium leading-relaxed">
                              {item.descricao}
                            </p>

                            {lastPurchase && (
                              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-slate-800">
                                  <strong>Catálogo / Última compra:</strong>{" "}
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
                                    className="px-2 py-0.5 rounded bg-[#0077FF] text-white font-bold shrink-0 hover:bg-[#0062D6] cursor-pointer"
                                  >
                                    Usar custo
                                  </button>
                                )}
                              </div>
                            )}

                            {stockMatch && (
                              <div className="p-2 rounded-lg bg-emerald-50/80 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="text-emerald-950 flex items-center gap-1.5">
                                  <Warehouse className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  <span>
                                    <strong>Estoque ({stockMatch.item.sku}):</strong>{" "}
                                    <span className="tabular-nums font-bold">
                                      {stockMatch.disponivel} {stockMatch.item.unidade} disp.
                                    </span>{" "}
                                    ({stockMatch.fisico} físico) · Custo médio{" "}
                                    <strong className="tabular-nums">
                                      {formatCurrency(stockMatch.item.custoMedioUnitario)}
                                    </strong>
                                  </span>
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUpdateItem(
                                          selectedTender.id,
                                          item.id,
                                          "custoFornecedor",
                                          stockMatch.item.custoMedioUnitario
                                        );
                                        onNotifyToast(
                                          `Custo médio do estoque aplicado (${formatCurrency(
                                            stockMatch.item.custoMedioUnitario
                                          )})!`
                                        );
                                      }}
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                    >
                                      Usar custo estoque
                                    </button>
                                  )}
                                  {stockMatch.disponivel > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onReserveStockForTender(
                                          stockMatch.item.id,
                                          selectedTender.id,
                                          Math.min(item.qtd, stockMatch.disponivel)
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#041128] hover:bg-[#0A2048] text-white font-bold cursor-pointer"
                                    >
                                      <BookmarkCheck className="w-3 h-3 text-[#00D4AA]" />
                                      {stockMatch.reservadoEsteEdital > 0
                                        ? `${stockMatch.reservadoEsteEdital} reserv. (+)`
                                        : `Reservar (${Math.min(item.qtd, stockMatch.disponivel)})`}
                                    </button>
                                  )}
                                </div>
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0062D6] border border-blue-200 font-bold text-[11px]"
                              >
                                <Search className="w-3 h-3" /> Google Shopping
                              </a>
                              <button
                                type="button"
                                onClick={() => onOpenAuditorModal(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold text-[11px] cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3 text-[#00D4AA]" /> Conferir Anúncio
                              </button>
                            </div>
                          </td>
                          <td className="p-3.5 text-center font-semibold tabular-nums">
                            {item.qtd} <span className="text-slate-400">{item.unidade}</span>
                          </td>
                          <td className="p-3.5 text-right font-semibold text-slate-600 tabular-nums">
                            {formatCurrency(item.valorRef)}
                          </td>
                          <td className="p-3.5">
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
                          <td className="p-3.5">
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
                              <td className="p-3.5">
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
                              <td className="p-3.5">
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

                          <td className="p-3.5 text-right bg-blue-50/40 tabular-nums">
                            <div
                              className={`font-extrabold text-sm ${
                                calc.acimaDoEdital ? "text-rose-600" : "text-[#041128]"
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
                            <td className="p-3.5 text-right bg-emerald-50/40 tabular-nums">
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
            <div className="p-4 sm:p-6 space-y-5">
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

              {/* ATENDIMENTO PELO ESTOQUE PRÓPRIO (BAIXA NA ENTREGA) */}
              <div className="p-4 sm:p-5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Warehouse className="w-4 h-4 text-emerald-700" />
                    <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                      Atendimento pelo Estoque Próprio (Pronta Entrega & Baixa)
                    </span>
                  </div>
                  <span className="text-[11px] text-emerald-800 font-semibold">
                    Dê baixa direta no estoque quando entregar itens deste empenho ao órgão
                  </span>
                </div>

                <div className="space-y-2">
                  {selectedTender.itens.map((it) => {
                    const match = findStockMatch(it.descricao);
                    if (!match) {
                      return (
                        <div
                          key={it.id}
                          className="p-3 rounded-xl bg-white/80 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-slate-700">
                            <strong>Item #{it.numero}:</strong> {it.qtd} {it.unidade} —{" "}
                            {it.descricao.slice(0, 75)}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Sem item correspondente no Estoque (comprar do fornecedor)
                          </span>
                        </div>
                      );
                    }

                    const qtyToDeduct = Math.min(it.qtd, match.fisico);
                    return (
                      <div
                        key={it.id}
                        className="p-3 rounded-xl bg-white border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-bold text-slate-900">
                            Item #{it.numero} ({it.qtd} {it.unidade}) ↔ Estoque:{" "}
                            <span className="text-[#0062D6]">{match.item.sku}</span> ·{" "}
                            {match.item.nome}
                          </div>
                          <div className="text-[11px] text-slate-600 tabular-nums">
                            Saldo físico: <strong>{match.fisico}</strong> · Reservado p/ este
                            edital: <strong className="text-indigo-700">{match.reservadoEsteEdital}</strong>{" "}
                            · Disponível: <strong className="text-emerald-700">{match.disponivel}</strong>{" "}
                            · Custo médio: <strong>{formatCurrency(match.item.custoMedioUnitario)}</strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {match.disponivel > 0 && match.reservadoEsteEdital < it.qtd && (
                            <button
                              type="button"
                              onClick={() =>
                                onReserveStockForTender(
                                  match.item.id,
                                  selectedTender.id,
                                  Math.min(it.qtd - match.reservadoEsteEdital, match.disponivel)
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white font-bold text-[11px] cursor-pointer"
                            >
                              <BookmarkCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Reservar
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={qtyToDeduct <= 0}
                            onClick={() =>
                              onDeductStockForEmpenho(match.item.id, selectedTender, qtyToDeduct)
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-bold text-[11px] cursor-pointer"
                          >
                            <ArrowDownCircle className="w-3.5 h-3.5" /> Dar Baixa na Entrega (-
                            {qtyToDeduct})
                          </button>
                        </div>
                      </div>
                    );
                  })}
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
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
            <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                <strong className="block text-[#041128] uppercase mb-1">
                  Qualificação Técnica
                </strong>
                <p className="text-slate-700">{selectedTender.riscos?.qualificacaoTecnica}</p>
              </div>
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200">
                <strong className="block text-indigo-950 uppercase mb-1">Amostras & Marcas</strong>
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
