import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MessageCircle,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { formatCurrency, formatShortDate } from "../data/seed";
import { addLocalDays, todayLocalISO } from "../lib/dates";
import {
  crossCheckEditalItemsWithPriceBank,
  matchCompatibleSuppliersForEdital,
} from "../lib/editalRfqPipeline";
import type { PriceBankDataset } from "../lib/priceBank";
import type {
  CompanyProfile,
  InventoryItem,
  Supplier,
  SupplierQuoteOption,
  SupplierQuoteRequest,
  SupplierRfqItemResponse,
  SupplierRfqStatus,
  Tender,
  TenderItem,
} from "../types";

interface SupplierRfqPanelProps {
  tender: Tender;
  suppliers: Supplier[];
  company: CompanyProfile;
  priceBank?: PriceBankDataset | null;
  inventory?: InventoryItem[];
  autoSelectCompatible?: boolean;
  currentUserName?: string;
  initialView?: "request" | "responses";
  onClose: () => void;
  onSaveQuoteRequests: (
    tenderId: string,
    quoteRequests: SupplierQuoteRequest[],
    auditDescription: string
  ) => void;
  onApplySupplierToItem: (
    tenderId: string,
    itemId: string,
    quote: {
      fornecedor: string;
      whatsapp?: string;
      precoUnitario: number;
      frete: number;
      prazoEntrega: string;
    },
    updatedQuoteRequests: SupplierQuoteRequest[],
    auditDescription: string
  ) => void;
  onNotifyToast: (msg: string, type?: "success" | "error" | "info") => void;
}

function getDefaultDeadlineDate(daysAhead = 3): string {
  return addLocalDays(todayLocalISO(), daysAhead);
}

function normalizePhoneForWa(raw?: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function formatIsoDateBr(isoDate?: string): string {
  if (!isoDate) return "A definir";
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function buildDefaultRfqMessage(
  supplier: Supplier,
  tender: Tender,
  items: TenderItem[],
  prazoResposta: string,
  localEntrega: string,
  company: CompanyProfile
): string {
  const supplierDisplay = supplier.nomeFantasia || supplier.razaoSocial;
  const senderDisplay = company.nomeFantasia || company.razaoSocial || "NEXLIC";
  const itemLines = items.map((it, idx) => {
    const refPart = it.marcaModelo ? ` | Ref/Marca: ${it.marcaModelo}` : "";
    return `${idx + 1}. [Item ${it.numero}] ${it.descricao} — Qtd: ${it.qtd} ${it.unidade}${refPart}`;
  });

  return [
    `Olá, equipe ${supplierDisplay}!`,
    `Solicitamos cotação de preços e prazo de entrega para atendimento à licitação ${tender.numeroPregao} (${tender.orgao}).`,
    "",
    "ITENS PARA COTAÇÃO:",
    ...itemLines,
    "",
    `Prazo para retorno desta cotação: até ${formatIsoDateBr(prazoResposta)}.`,
    `Local de entrega previsto: ${localEntrega || "A confirmar após emissão de empenho"}.`,
    "",
    "Por favor, informe na resposta: valor unitário, valor/condição de frete e prazo de entrega em dias úteis.",
    `Atenciosamente, ${senderDisplay}${company.whatsapp ? ` (${company.whatsapp})` : ""}.`,
  ].join("\n");
}

export function isRfqOverdue(req: SupplierQuoteRequest, todayIso?: string): boolean {
  if (req.status !== "Aguardando" || !req.prazoResposta) return false;
  const today = todayIso || todayLocalISO();
  return req.prazoResposta.slice(0, 10) < today;
}

export function SupplierRfqPanel({
  tender,
  suppliers,
  company,
  priceBank,
  inventory,
  autoSelectCompatible = false,
  currentUserName,
  initialView = "request",
  onClose,
  onSaveQuoteRequests,
  onApplySupplierToItem,
  onNotifyToast,
}: SupplierRfqPanelProps) {
  const [activeView, setActiveView] = useState<"request" | "responses">(initialView);

  const priceCrossCheckMap = useMemo(
    () =>
      crossCheckEditalItemsWithPriceBank({
        items: tender.itens,
        priceBank,
        suppliers,
        inventory,
      }),
    [tender.itens, priceBank, suppliers, inventory]
  );

  const compatibleRecommendations = useMemo(
    () =>
      matchCompatibleSuppliersForEdital({
        items: tender.itens,
        tenderCategory: tender.categoria,
        objeto: tender.objeto,
        suppliers,
      }),
    [tender.itens, tender.categoria, tender.objeto, suppliers]
  );

  const compatibleById = useMemo(() => {
    const map = new Map<string, (typeof compatibleRecommendations)[number]>();
    for (const rec of compatibleRecommendations) map.set(rec.supplierId, rec);
    return map;
  }, [compatibleRecommendations]);

  // Composer state
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>(() =>
    tender.itens.map((it) => it.id)
  );
  const [categoryFilter, setCategoryFilter] = useState<string>("Todas");
  const [supplierSearch, setSupplierSearch] = useState<string>("");
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>(() =>
    autoSelectCompatible ? compatibleRecommendations.slice(0, 6).map((c) => c.supplierId) : []
  );
  const [prazoResposta, setPrazoResposta] = useState<string>(() => getDefaultDeadlineDate(3));
  const [localEntrega, setLocalEntrega] = useState<string>(
    () => tender.riscos?.entregaGarantia || company.endereco || ""
  );
  const [messageOverrides, setMessageOverrides] = useState<Record<string, string>>({});
  const [emailOverrides, setEmailOverrides] = useState<Record<string, string>>({});

  // Matrix response drafts keyed by `${requestId}::${itemId}`
  const [responseDrafts, setResponseDrafts] = useState<Record<string, SupplierRfqItemResponse>>({});

  const existingRequests = useMemo(
    () => (Array.isArray(tender.quoteRequests) ? tender.quoteRequests : []),
    [tender.quoteRequests]
  );

  const todayIso = todayLocalISO();
  const overdueRequests = useMemo(
    () => existingRequests.filter((r) => isRfqOverdue(r, todayIso)),
    [existingRequests, todayIso]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of suppliers) {
      if (s.categoria) set.add(s.categoria);
    }
    return ["Todas", ...Array.from(set).sort()];
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const term = supplierSearch.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (categoryFilter !== "Todas" && s.categoria !== categoryFilter) return false;
      if (!term) return true;
      return (
        s.nomeFantasia.toLowerCase().includes(term) ||
        s.razaoSocial.toLowerCase().includes(term) ||
        (s.categoria || "").toLowerCase().includes(term) ||
        (s.cidadeUf || "").toLowerCase().includes(term)
      );
    });
  }, [suppliers, categoryFilter, supplierSearch]);

  const selectedItems = useMemo(
    () => tender.itens.filter((it) => selectedItemIds.includes(it.id)),
    [tender.itens, selectedItemIds]
  );

  const selectedSuppliers = useMemo(
    () => suppliers.filter((s) => selectedSupplierIds.includes(s.id)),
    [suppliers, selectedSupplierIds]
  );

  const getMessageForSupplier = (sup: Supplier): string => {
    if (messageOverrides[sup.id] !== undefined) return messageOverrides[sup.id];
    return buildDefaultRfqMessage(sup, tender, selectedItems, prazoResposta, localEntrega, company);
  };

  const toggleAllItems = () => {
    if (selectedItemIds.length === tender.itens.length) {
      setSelectedItemIds([]);
    } else {
      setSelectedItemIds(tender.itens.map((it) => it.id));
    }
  };

  const toggleItem = (itemId: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const toggleSupplier = (supplierId: string) => {
    setSelectedSupplierIds((prev) =>
      prev.includes(supplierId) ? prev.filter((id) => id !== supplierId) : [...prev, supplierId]
    );
  };

  const buildRequestRecord = (
    sup: Supplier,
    canal: "whatsapp" | "email" | "manual"
  ): SupplierQuoteRequest => ({
    id: `rfq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tenderId: tender.id,
    supplierId: sup.id,
    supplierName: sup.nomeFantasia || sup.razaoSocial,
    whatsapp: sup.whatsapp || "",
    email: (emailOverrides[sup.id] || "").trim() || undefined,
    itemIds: selectedItems.map((it) => it.id),
    itemNumeros: selectedItems.map((it) => it.numero),
    mensagem: getMessageForSupplier(sup),
    canal,
    prazoResposta,
    localEntrega: localEntrega.trim() || "A confirmar",
    enviadoEm: new Date().toISOString(),
    enviadoPor: currentUserName || "Operador",
    status: "Aguardando",
    respostas: {},
  });

  const handleRecordSingleSend = (sup: Supplier, canal: "whatsapp" | "email" | "manual") => {
    try {
      if (selectedItems.length === 0) {
        onNotifyToast("Selecione ao menos 1 item da licitação para registrar o pedido.", "error");
        return;
      }
      const req = buildRequestRecord(sup, canal);
      const next = [req, ...existingRequests];
      onSaveQuoteRequests(
        tender.id,
        next,
        `Pedido de cotação registrado para ${req.supplierName} (${req.itemNumeros.length} item(ns), canal ${canal.toUpperCase()}, prazo ${formatIsoDateBr(
          prazoResposta
        )})`
      );
      onNotifyToast(`Pedido para ${req.supplierName} registrado na licitação!`);
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Falha ao registrar pedido de cotação.",
        "error"
      );
    }
  };

  const handleRecordBatchRequests = () => {
    try {
      if (selectedItems.length === 0) {
        onNotifyToast("Selecione pelo menos 1 item da licitação.", "error");
        return;
      }
      if (selectedSuppliers.length === 0) {
        onNotifyToast("Selecione pelo menos 1 fornecedor cadastrado.", "error");
        return;
      }
      const created = selectedSuppliers.map((sup) => buildRequestRecord(sup, "manual"));
      const next = [...created, ...existingRequests];
      onSaveQuoteRequests(
        tender.id,
        next,
        `${created.length} pedido(s) de cotação registrados para ${created
          .map((c) => c.supplierName)
          .join(", ")} (${selectedItems.length} item(ns), prazo ${formatIsoDateBr(prazoResposta)})`
      );
      onNotifyToast(
        `${created.length} pedido(s) registrados! Use os links WhatsApp ou E-mail de cada fornecedor para enviar.`
      );
      setActiveView("responses");
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao registrar pedidos em lote.",
        "error"
      );
    }
  };

  const handleUpdateRequestStatus = (reqId: string, status: SupplierRfqStatus) => {
    try {
      const target = existingRequests.find((r) => r.id === reqId);
      if (!target) return;
      const next = existingRequests.map((r) => (r.id === reqId ? { ...r, status } : r));
      onSaveQuoteRequests(
        tender.id,
        next,
        `Status da cotação de ${target.supplierName} alterado para "${status}"`
      );
      onNotifyToast(`Status de ${target.supplierName} atualizado para "${status}".`);
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao atualizar status da cotação.",
        "error"
      );
    }
  };

  const getCellResponse = (req: SupplierQuoteRequest, itemId: string): SupplierRfqItemResponse => {
    const draftKey = `${req.id}::${itemId}`;
    if (responseDrafts[draftKey]) return responseDrafts[draftKey];
    const saved = req.respostas?.[itemId];
    if (saved) return saved;
    return {
      precoUnitario: 0,
      frete: 0,
      prazoEntrega: "",
    };
  };

  const updateCellResponseDraft = (
    req: SupplierQuoteRequest,
    itemId: string,
    patch: Partial<SupplierRfqItemResponse>
  ) => {
    const draftKey = `${req.id}::${itemId}`;
    const current = getCellResponse(req, itemId);
    setResponseDrafts((prev) => ({
      ...prev,
      [draftKey]: {
        ...current,
        ...patch,
        atualizadoEm: new Date().toISOString(),
      },
    }));
  };

  const handleSaveResponseCell = (req: SupplierQuoteRequest, itemId: string) => {
    try {
      const cell = getCellResponse(req, itemId);
      const next = existingRequests.map((r) => {
        if (r.id !== req.id) return r;
        const nextMap = { ...(r.respostas || {}), [itemId]: cell };
        const hasValidPrice = Object.values(nextMap).some((v) => Number(v.precoUnitario) > 0);
        return {
          ...r,
          status: hasValidPrice ? ("Respondido" as SupplierRfqStatus) : r.status,
          respostas: nextMap,
        };
      });
      onSaveQuoteRequests(
        tender.id,
        next,
        `Resposta registrada de ${req.supplierName}: unitário ${formatCurrency(
          cell.precoUnitario
        )}, frete ${formatCurrency(cell.frete)}`
      );
      onNotifyToast(`Resposta de ${req.supplierName} salva.`);
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao salvar resposta do fornecedor.",
        "error"
      );
    }
  };

  const handleUseSupplierForItem = (req: SupplierQuoteRequest, item: TenderItem) => {
    try {
      const cell = getCellResponse(req, item.id);
      if (!Number.isFinite(cell.precoUnitario) || cell.precoUnitario <= 0) {
        onNotifyToast("Informe o preço unitário antes de aplicar este fornecedor.", "error");
        return;
      }

      const nextRequests = existingRequests.map((r) => {
        if (r.id !== req.id) return r;
        return {
          ...r,
          status: "Respondido" as SupplierRfqStatus,
          respostas: {
            ...(r.respostas || {}),
            [item.id]: {
              ...cell,
              atualizadoEm: new Date().toISOString(),
            },
          },
        };
      });

      const quotePayload: Omit<SupplierQuoteOption, "id"> = {
        fornecedor: req.supplierName,
        whatsapp: req.whatsapp || "",
        precoUnitario: Number(cell.precoUnitario),
        frete: Number(cell.frete) || 0,
        prazoEntrega: cell.prazoEntrega || "A combinar",
      };

      onApplySupplierToItem(
        tender.id,
        item.id,
        quotePayload,
        nextRequests,
        `Aplicado fornecedor ${req.supplierName} no Item #${item.numero} (${formatCurrency(
          quotePayload.precoUnitario
        )} + frete ${formatCurrency(quotePayload.frete)})`
      );
      onNotifyToast(
        `Fornecedor ${req.supplierName} aplicado ao Item #${item.numero}!`
      );
    } catch (err) {
      onNotifyToast(
        err instanceof Error ? err.message : "Erro ao aplicar fornecedor no item.",
        "error"
      );
    }
  };

  // Compute lowest landed price per item across active requests
  const lowestCostByItem = useMemo(() => {
    const map: Record<string, { reqId: string; totalLanded: number }> = {};
    for (const item of tender.itens) {
      let best: { reqId: string; totalLanded: number } | null = null;
      for (const req of existingRequests) {
        const resp = getCellResponse(req, item.id);
        const unit = Number(resp.precoUnitario) || 0;
        if (unit <= 0) continue;
        const landed = unit + (Number(resp.frete) || 0);
        if (!best || landed < best.totalLanded) {
          best = { reqId: req.id, totalLanded: landed };
        }
      }
      if (best) map[item.id] = best;
    }
    return map;
  }, [tender.itens, existingRequests, responseDrafts]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* HEADER */}
        <div className="px-5 py-4 bg-[#041128] text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-[#00A3FF]" />
              <h2 className="text-base font-extrabold">
                Cotação com Fornecedores — {tender.numeroPregao}
              </h2>
            </div>
            <p className="text-xs text-slate-300 mt-0.5 truncate max-w-2xl">
              {tender.orgao} • Os links abrem para você conferir e enviar manualmente.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView("request")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeView === "request"
                  ? "bg-[#0077FF] text-white"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              Pedir Cotação
            </button>
            <button
              type="button"
              onClick={() => setActiveView("responses")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                activeView === "responses"
                  ? "bg-[#0077FF] text-white"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              Respostas ({existingRequests.length})
              {overdueRequests.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px]">
                  {overdueRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* OVERDUE BANNER */}
        {overdueRequests.length > 0 && (
          <div className="px-5 py-2.5 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                {overdueRequests.length} solicitação(ões) de cotação venceram o prazo de resposta
                sem retorno:{" "}
                {overdueRequests.map((r) => r.supplierName).join(", ")}.
              </span>
            </div>
            {activeView !== "responses" && (
              <button
                type="button"
                onClick={() => setActiveView("responses")}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] hover:bg-rose-700 cursor-pointer"
              >
                Ver Pendentes
              </button>
            )}
          </div>
        )}

        {/* BODY */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeView === "request" ? (
            <>
              {/* STEP 1: PARAMETROS + SELECAO ITENS E FORNECEDORES */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* ITEMS COLUMN */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      1. Itens da Licitação ({selectedItemIds.length}/{tender.itens.length})
                    </h3>
                    <button
                      type="button"
                      onClick={toggleAllItems}
                      className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
                    >
                      {selectedItemIds.length === tender.itens.length
                        ? "Desmarcar todos"
                        : "Selecionar todos"}
                    </button>
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {tender.itens.map((it) => {
                      const checked = selectedItemIds.includes(it.id);
                      const check = priceCrossCheckMap[it.id];
                      return (
                        <label
                          key={it.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                            checked
                              ? "bg-white border-blue-300 shadow-2xs"
                              : "bg-slate-100/70 border-slate-200 text-slate-500"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(it.id)}
                            className="mt-0.5 rounded border-slate-300 text-[#0077FF]"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-slate-900 line-clamp-2">
                              Item #{it.numero} — {it.descricao}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                              <span>
                                Qtd: <strong>{it.qtd}</strong> {it.unidade}
                                {it.marcaModelo ? ` • Ref: ${it.marcaModelo}` : ""}
                              </span>
                              {check && !check.semHistorico && check.referencePrice !== null ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold tabular-nums">
                                  Histórico: {formatCurrency(check.referencePrice)} ({check.sourceLabel})
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                  Sem histórico de preço
                                </span>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Prazo para responder
                      </label>
                      <input
                        type="date"
                        value={prazoResposta}
                        onChange={(e) => setPrazoResposta(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Local de entrega
                      </label>
                      <input
                        type="text"
                        value={localEntrega}
                        onChange={(e) => setLocalEntrega(e.target.value)}
                        placeholder="Cidade/UF ou endereço do órgão"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* SUPPLIERS COLUMN */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#0077FF]" />
                      2. Fornecedores ({selectedSupplierIds.length} selecionados)
                    </h3>
                    <select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                    >
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          Categoria: {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="text"
                    value={supplierSearch}
                    onChange={(e) => setSupplierSearch(e.target.value)}
                    placeholder="Buscar fornecedor por nome, cidade ou categoria..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  />

                  {compatibleRecommendations.length > 0 && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px]">
                      <span className="text-blue-900 font-semibold">
                        {compatibleRecommendations.length} fornecedor(es) compatíveis encontrados para este edital.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedSupplierIds(
                            compatibleRecommendations.slice(0, 8).map((c) => c.supplierId)
                          )
                        }
                        className="font-extrabold text-[#005FCC] hover:underline cursor-pointer shrink-0"
                      >
                        Pré-selecionar compatíveis
                      </button>
                    </div>
                  )}

                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {filteredSuppliers.length === 0 ? (
                      <p className="text-xs text-slate-500 p-4 text-center">
                        Nenhum fornecedor encontrado com os filtros atuais.
                      </p>
                    ) : (
                      filteredSuppliers.map((sup) => {
                        const checked = selectedSupplierIds.includes(sup.id);
                        const match = compatibleById.get(sup.id);
                        return (
                          <label
                            key={sup.id}
                            className={`flex items-start justify-between gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                              checked
                                ? "bg-white border-blue-300 shadow-2xs"
                                : "bg-white/70 border-slate-200 hover:bg-white"
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSupplier(sup.id)}
                                className="mt-0.5 rounded border-slate-300 text-[#0077FF]"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="font-bold text-slate-900 truncate">
                                    {sup.nomeFantasia || sup.razaoSocial}
                                  </p>
                                  {match && (
                                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[#005FCC] text-[10px] font-bold">
                                      Compatível ({match.reason})
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {sup.categoria || "Sem categoria"} • {sup.cidadeUf || "UF n/d"}
                                  {sup.whatsapp ? ` • WhatsApp: ${sup.whatsapp}` : ""}
                                </p>
                              </div>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      Selecione os fornecedores acima para editar e abrir os links de envio.
                    </span>
                    <button
                      type="button"
                      onClick={handleRecordBatchRequests}
                      disabled={selectedSuppliers.length === 0 || selectedItems.length === 0}
                      className="px-3.5 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold hover:bg-[#0062D1] disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Registrar {selectedSuppliers.length || ""} Pedido(s)
                    </button>
                  </div>
                </div>
              </div>

              {/* STEP 2: MENSAGENS EDITAVEIS E LINKS DE CONFERENCIA */}
              {selectedSuppliers.length > 0 && selectedItems.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#0077FF]" />
                      3. Mensagens Prontas e Editáveis (Conferência Manual)
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Nada é enviado automaticamente. Confira o texto e clique para abrir WhatsApp
                      ou E-mail.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {selectedSuppliers.map((sup) => {
                      const msg = getMessageForSupplier(sup);
                      const waDigits = normalizePhoneForWa(sup.whatsapp);
                      const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
                      const emailTarget = (emailOverrides[sup.id] || "").trim();
                      const mailSubject = `Pedido de Cotação - ${tender.numeroPregao} (${tender.orgao})`;
                      const mailUrl = `mailto:${encodeURIComponent(
                        emailTarget
                      )}?subject=${encodeURIComponent(mailSubject)}&body=${encodeURIComponent(
                        msg
                      )}`;

                      return (
                        <div
                          key={sup.id}
                          className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-extrabold text-slate-900">
                                {sup.nomeFantasia || sup.razaoSocial}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                WhatsApp: {sup.whatsapp || "Não cadastrado (abre seleção no WhatsApp)"}
                              </p>
                            </div>
                            <input
                              type="email"
                              value={emailOverrides[sup.id] || ""}
                              onChange={(e) =>
                                setEmailOverrides((prev) => ({
                                  ...prev,
                                  [sup.id]: e.target.value,
                                }))
                              }
                              placeholder="E-mail do fornecedor (opcional)"
                              className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs w-56"
                            />
                          </div>

                          <textarea
                            rows={7}
                            value={msg}
                            onChange={(e) =>
                              setMessageOverrides((prev) => ({
                                ...prev,
                                [sup.id]: e.target.value,
                              }))
                            }
                            className="w-full p-2.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleRecordSingleSend(sup, "whatsapp")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Abrir WhatsApp
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              <a
                                href={mailUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleRecordSingleSend(sup, "email")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041128] text-white text-xs font-bold hover:bg-slate-800"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                Abrir E-mail
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setMessageOverrides((prev) => {
                                  const next = { ...prev };
                                  delete next[sup.id];
                                  return next;
                                })
                              }
                              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              Restaurar padrão
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* RESPOSTAS MATRIX VIEW */
            <div className="space-y-4">
              {existingRequests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-2">
                  <p className="text-sm font-bold text-slate-800">
                    Nenhum pedido de cotação registrado nesta licitação ainda.
                  </p>
                  <p className="text-xs text-slate-500">
                    Use a aba &quot;Pedir Cotação&quot; para selecionar itens e fornecedores.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView("request")}
                    className="mt-2 px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                  >
                    Ir para Pedir Cotação
                  </button>
                </div>
              ) : (
                <>
                  {/* REGISTERED REQUESTS STATUS CARDS */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {existingRequests.map((req) => {
                      const overdue = isRfqOverdue(req, todayIso);
                      return (
                        <div
                          key={req.id}
                          className={`rounded-xl border p-3 text-xs space-y-2 ${
                            overdue
                              ? "border-rose-300 bg-rose-50/70"
                              : req.status === "Respondido"
                                ? "border-emerald-200 bg-emerald-50/40"
                                : "border-slate-200 bg-slate-50/70"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-extrabold text-slate-900">{req.supplierName}</p>
                              <p className="text-[11px] text-slate-500">
                                Enviado em {formatShortDate(req.enviadoEm)} • Prazo:{" "}
                                <strong className={overdue ? "text-rose-700" : ""}>
                                  {formatIsoDateBr(req.prazoResposta)}
                                </strong>
                              </p>
                              <p className="text-[11px] text-slate-500">
                                Itens: {req.itemNumeros.map((n) => `#${n}`).join(", ")}
                              </p>
                            </div>
                            <select
                              value={req.status}
                              onChange={(e) =>
                                handleUpdateRequestStatus(
                                  req.id,
                                  e.target.value as SupplierRfqStatus
                                )
                              }
                              className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                                req.status === "Respondido"
                                  ? "bg-emerald-100 border-emerald-300 text-emerald-900"
                                  : req.status === "Sem resposta"
                                    ? "bg-slate-200 border-slate-300 text-slate-700"
                                    : overdue
                                      ? "bg-rose-100 border-rose-300 text-rose-900"
                                      : "bg-amber-100 border-amber-300 text-amber-900"
                              }`}
                            >
                              <option value="Aguardando">Aguardando</option>
                              <option value="Respondido">Respondido</option>
                              <option value="Sem resposta">Sem resposta</option>
                            </select>
                          </div>
                          {overdue && (
                            <div className="flex items-center justify-between text-[11px] text-rose-800 pt-1 border-t border-rose-200">
                              <span className="flex items-center gap-1 font-semibold">
                                <Clock className="w-3 h-3" /> Prazo vencido sem retorno
                              </span>
                              <button
                                type="button"
                                onClick={() => handleUpdateRequestStatus(req.id, "Sem resposta")}
                                className="font-bold underline cursor-pointer"
                              >
                                Marcar &quot;Sem resposta&quot;
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* MATRIX TABLE: ITENS x FORNECEDORES */}
                  <div className="rounded-xl border border-slate-200 overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                          <th className="p-3 font-extrabold min-w-[240px] sticky left-0 bg-slate-100 z-10 border-r border-slate-200">
                            Item da Licitação
                          </th>
                          {existingRequests.map((req) => (
                            <th key={req.id} className="p-3 font-extrabold min-w-[230px] border-r border-slate-200">
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate">{req.supplierName}</span>
                                <span className="text-[10px] font-semibold text-slate-500">
                                  {req.status}
                                </span>
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {tender.itens.map((item) => {
                          const best = lowestCostByItem[item.id];
                          return (
                            <tr key={item.id} className="hover:bg-slate-50/70">
                              <td className="p-3 align-top sticky left-0 bg-white z-10 border-r border-slate-200">
                                <p className="font-bold text-slate-900">
                                  #{item.numero} — {item.descricao}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Qtd: {item.qtd} {item.unidade} • Custo atual:{" "}
                                  <strong className="text-slate-800">
                                    {formatCurrency(item.custoFornecedor)}
                                  </strong>{" "}
                                  (Frete: {formatCurrency(item.frete)})
                                </p>
                              </td>
                              {existingRequests.map((req) => {
                                const cell = getCellResponse(req, item.id);
                                const totalUnit =
                                  (Number(cell.precoUnitario) || 0) + (Number(cell.frete) || 0);
                                const isLowest =
                                  best && best.reqId === req.id && Number(cell.precoUnitario) > 0;

                                return (
                                  <td
                                    key={req.id}
                                    className={`p-3 align-top border-r border-slate-200 transition ${
                                      isLowest ? "bg-emerald-50/70" : ""
                                    }`}
                                  >
                                    <div className="space-y-1.5">
                                      {isLowest && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold">
                                          <Award className="w-3 h-3" />
                                          Menor preço ({formatCurrency(totalUnit)})
                                        </span>
                                      )}
                                      <div className="grid grid-cols-2 gap-1.5">
                                        <div>
                                          <label className="block text-[10px] font-bold text-slate-500">
                                            Preço Unit. (R$)
                                          </label>
                                          <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={cell.precoUnitario || ""}
                                            onChange={(e) =>
                                              updateCellResponseDraft(req, item.id, {
                                                precoUnitario: Math.max(0, Number(e.target.value) || 0),
                                              })
                                            }
                                            placeholder="0,00"
                                            className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs font-semibold tabular-nums"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] font-bold text-slate-500">
                                            Frete Unit. (R$)
                                          </label>
                                          <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            value={cell.frete || ""}
                                            onChange={(e) =>
                                              updateCellResponseDraft(req, item.id, {
                                                frete: Math.max(0, Number(e.target.value) || 0),
                                              })
                                            }
                                            placeholder="0,00"
                                            className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs font-semibold tabular-nums"
                                          />
                                        </div>
                                      </div>
                                      <input
                                        type="text"
                                        value={cell.prazoEntrega || ""}
                                        onChange={(e) =>
                                          updateCellResponseDraft(req, item.id, {
                                            prazoEntrega: e.target.value,
                                          })
                                        }
                                        placeholder="Prazo entrega (ex: 5 dias úteis)"
                                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                                      />
                                      <div className="flex items-center gap-1.5 pt-1">
                                        <button
                                          type="button"
                                          onClick={() => handleSaveResponseCell(req, item.id)}
                                          className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] font-bold cursor-pointer"
                                        >
                                          Salvar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleUseSupplierForItem(req, item)}
                                          disabled={!cell.precoUnitario || cell.precoUnitario <= 0}
                                          className="flex-1 px-2 py-1 rounded bg-[#0077FF] hover:bg-[#0062D1] text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                                        >
                                          Usar este fornecedor
                                        </button>
                                      </div>
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
