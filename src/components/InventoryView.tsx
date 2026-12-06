import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  BookmarkCheck,
  Database,
  Edit3,
  ExternalLink,
  History,
  MapPin,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";
import {
  CATALOG_CATEGORIES,
  CATALOG_UNITS,
  computeWarrantyEndDate,
  formatCurrency,
  formatDate,
  formatShortDate,
  sanitizeHttpUrl,
} from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import type {
  FinancialRecord,
  InventoryItem,
  IssuedNfe,
  Supplier,
  SupplierWarranty,
  Tender,
  WarrantyUnit,
} from "../types";
import { SupplyIntelligencePanel } from "./SupplyIntelligencePanel";

export interface StockEntryPayload {
  itemId: string;
  motivo: string;
  qtd: number;
  custoUnitario?: number;
  nfCompra?: string;
  licitacaoId?: string;
  observacao?: string;
}

export interface StockExitPayload {
  itemId: string;
  motivo: string;
  qtd: number;
  licitacaoId?: string;
  consumirReserva: boolean;
  observacao?: string;
}

export interface StockReservePayload {
  itemId: string;
  licitacaoId: string;
  qtd: number;
  observacao?: string;
}

interface InventoryViewProps {
  inventory: InventoryItem[];
  tenders: Tender[];
  suppliers?: Supplier[];
  financialRecords?: FinancialRecord[];
  issuedNfes?: IssuedNfe[];
  onSaveItem: (
    itemData: Omit<InventoryItem, "id" | "ultimaAtualizacao" | "reservas" | "movimentacoes">,
    editingId?: string
  ) => void;
  onDeleteItem: (itemId: string) => void;
  onStockEntry: (payload: StockEntryPayload) => void;
  onStockExit: (payload: StockExitPayload) => void;
  onReserveStock: (payload: StockReservePayload) => void;
  onReleaseReservation: (itemId: string, reservationId: string) => void;
  onRegisterWarranty?: (warranty: Omit<SupplierWarranty, "id">) => void;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  initialFilter?: {
    key: number;
    lowStockOnly?: boolean;
    categoryFilter?: string;
    searchTerm?: string;
  } | null;
}

function getReservedTotal(item: InventoryItem): number {
  return (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
}

function getAvailableQty(item: InventoryItem): number {
  return Math.max(0, (Number(item.quantidadeAtual) || 0) - getReservedTotal(item));
}

function suggestSku(categoria: string, nome: string): string {
  const prefix = categoria.toLowerCase().includes("limp")
    ? "LMP"
    : categoria.toLowerCase().includes("eletr")
      ? "INF"
      : categoria.toLowerCase().includes("escrit")
        ? "ESC"
        : "GER";
  const words = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const code = words
    .slice(0, 2)
    .map((w) => w.slice(0, 3).toUpperCase())
    .join("-");
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return code ? `${prefix}-${code}-${suffix}` : `${prefix}-${suffix}`;
}

export function InventoryView({
  inventory,
  tenders,
  suppliers = [],
  financialRecords = [],
  issuedNfes = [],
  onSaveItem,
  onDeleteItem,
  onStockEntry,
  onStockExit,
  onReserveStock,
  onReleaseReservation,
  onRegisterWarranty,
  onOpenPriceBankLookup,
  initialFilter,
}: InventoryViewProps) {
  const [searchTerm, setSearchTerm] = useState(initialFilter?.searchTerm || "");
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialFilter?.categoryFilter || "TODOS"
  );
  const [lowStockOnly, setLowStockOnly] = useState(Boolean(initialFilter?.lowStockOnly));

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter.lowStockOnly !== undefined) setLowStockOnly(initialFilter.lowStockOnly);
    if (initialFilter.categoryFilter) setCategoryFilter(initialFilter.categoryFilter);
    if (initialFilter.searchTerm !== undefined) setSearchTerm(initialFilter.searchTerm);
  }, [initialFilter]);

  // Create / Edit Form state
  const [showItemForm, setShowItemForm] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<InventoryItem | null>(null);
  const [formState, setFormState] = useState({
    sku: "",
    ncm: "",
    nome: "",
    categoria: "Material de Escritório",
    unidade: "UN",
    localizacao: "Depósito Central",
    quantidadeAtual: "0",
    estoqueMinimo: "5",
    custoMedioUnitario: "0",
    precoBaseVenda: "0",
    linkCompra: "",
    licitacaoId: "",
    nfCompra: "",
    fornecedorNome: "",
  });

  // Action modals
  const [entryModal, setEntryModal] = useState<{
    item: InventoryItem | null;
    motivo: string;
    qtd: string;
    custoUnitario: string;
    nfCompra: string;
    licitacaoId: string;
    observacao: string;
  }>({
    item: null,
    motivo: "Compra Avulsa",
    qtd: "1",
    custoUnitario: "",
    nfCompra: "",
    licitacaoId: "",
    observacao: "",
  });

  const [exitModal, setExitModal] = useState<{
    item: InventoryItem | null;
    motivo: string;
    qtd: string;
    licitacaoId: string;
    consumirReserva: boolean;
    observacao: string;
    possuiGarantia: boolean;
    garantiaFornecedor: string;
    garantiaPrazoValor: string;
    garantiaPrazoUnidade: WarrantyUnit;
    garantiaDataInicio: string;
  }>({
    item: null,
    motivo: "Atendimento de Empenho / Entrega ao Órgão",
    qtd: "1",
    licitacaoId: "",
    consumirReserva: true,
    observacao: "",
    possuiGarantia: false,
    garantiaFornecedor: "",
    garantiaPrazoValor: "12",
    garantiaPrazoUnidade: "Meses",
    garantiaDataInicio: todayLocalISO(),
  });

  const [reserveModal, setReserveModal] = useState<{
    item: InventoryItem | null;
    licitacaoId: string;
    qtd: string;
    observacao: string;
  }>({
    item: null,
    licitacaoId: tenders[0]?.id || "",
    qtd: "1",
    observacao: "",
  });

  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [crossAuditItem, setCrossAuditItem] = useState<InventoryItem | null>(null);

  const metrics = useMemo(() => {
    let totalUnits = 0;
    let totalValue = 0;
    let totalReservedUnits = 0;
    let activeReservationsCount = 0;
    let lowStockCount = 0;

    for (const item of inventory) {
      const qty = Number(item.quantidadeAtual) || 0;
      const cost = Number(item.custoMedioUnitario) || 0;
      const reserved = getReservedTotal(item);
      const available = Math.max(0, qty - reserved);
      totalUnits += qty;
      totalValue += qty * cost;
      totalReservedUnits += reserved;
      activeReservationsCount += (item.reservas || []).length;
      if (available <= (Number(item.estoqueMinimo) || 0)) {
        lowStockCount += 1;
      }
    }

    return {
      totalSkus: inventory.length,
      totalUnits,
      totalValue,
      totalReservedUnits,
      activeReservationsCount,
      lowStockCount,
    };
  }, [inventory]);

  const filteredInventory = useMemo(() => {
    return inventory.filter((item) => {
      const matchesCat = categoryFilter === "TODOS" || item.categoria === categoryFilter;
      if (!matchesCat) return false;

      const available = getAvailableQty(item);
      if (lowStockOnly && available > (Number(item.estoqueMinimo) || 0)) {
        return false;
      }

      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return `${item.sku} ${item.nome} ${item.categoria} ${item.localizacao} ${item.nfCompra || ""} ${item.numeroPregao || ""} ${item.fornecedorNome || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [inventory, categoryFilter, lowStockOnly, searchTerm]);

  const openCreateForm = () => {
    setEditingItemId(null);
    setFormState({
      sku: "",
      ncm: "",
      nome: "",
      categoria: "Material de Escritório",
      unidade: "UN",
      localizacao: "Depósito Central",
      quantidadeAtual: "0",
      estoqueMinimo: "5",
      custoMedioUnitario: "0",
      precoBaseVenda: "0",
      linkCompra: "",
      licitacaoId: "",
      nfCompra: "",
      fornecedorNome: "",
    });
    setShowItemForm(true);
  };

  const openEditForm = (item: InventoryItem) => {
    setEditingItemId(item.id);
    setFormState({
      sku: item.sku,
      ncm: item.ncm || "",
      nome: item.nome,
      categoria: item.categoria || "Material de Escritório",
      unidade: item.unidade || "UN",
      localizacao: item.localizacao || "",
      quantidadeAtual: String(item.quantidadeAtual ?? 0),
      estoqueMinimo: String(item.estoqueMinimo ?? 0),
      custoMedioUnitario: String(item.custoMedioUnitario ?? 0),
      precoBaseVenda: String(item.precoBaseVenda ?? 0),
      linkCompra: item.linkCompra || "",
      licitacaoId: item.licitacaoId || "",
      nfCompra: item.nfCompra || "",
      fornecedorNome: item.fornecedorNome || "",
    });
    setShowItemForm(true);
  };

  const handleSubmitItem = (e: FormEvent) => {
    e.preventDefault();
    if (!formState.nome.trim()) return;
    const linkedTender = tenders.find((t) => t.id === formState.licitacaoId);
    const finalSku =
      formState.sku.trim() || suggestSku(formState.categoria, formState.nome);

    onSaveItem(
      {
        sku: finalSku.toUpperCase(),
        ncm: formState.ncm.trim() || undefined,
        nome: formState.nome.trim(),
        categoria: formState.categoria,
        unidade: formState.unidade.trim().toUpperCase() || "UN",
        localizacao: formState.localizacao.trim() || "Depósito Principal",
        quantidadeAtual: Math.max(0, Number(formState.quantidadeAtual) || 0),
        estoqueMinimo: Math.max(0, Number(formState.estoqueMinimo) || 0),
        custoMedioUnitario: Math.max(0, Number(formState.custoMedioUnitario) || 0),
        precoBaseVenda: Math.max(0, Number(formState.precoBaseVenda) || 0) || undefined,
        linkCompra: formState.linkCompra.trim() || undefined,
        licitacaoId: linkedTender?.id || undefined,
        numeroPregao: linkedTender?.numeroPregao || undefined,
        nfCompra: formState.nfCompra.trim() || undefined,
        fornecedorNome: formState.fornecedorNome.trim() || undefined,
      },
      editingItemId || undefined
    );
    setShowItemForm(false);
    setEditingItemId(null);
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Operacional & Logística
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Estoque — Pronto Entrega & Reservas para Licitações
          </h1>
          <p className="text-sm text-slate-600">
            Controle saldos físicos, alertas de estoque mínimo, reservas por edital e baixas de
            empenho integradas diretamente à Cotação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPriceBankLookup && (
            <button
              type="button"
              onClick={() => onOpenPriceBankLookup(searchTerm || "")}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
            >
              <Database className="w-4 h-4 text-[#0077FF]" /> Consultar Banco de Preços
            </button>
          )}
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" /> Cadastrar Item no Estoque
          </button>
        </div>
      </div>

      {/* 4 KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>ITENS EM ESTOQUE</span>
            <Warehouse className="w-4 h-4 text-[#0077FF]" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
            {metrics.totalSkus} SKUs
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {metrics.totalUnits} unidades físicas armazenadas
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>CAPITAL IMOBILIZADO</span>
            <PackageCheck className="w-4 h-4 text-[#00A896]" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatCurrency(metrics.totalValue)}
          </p>
          <p className="text-xs text-slate-500">
            Avaliado pelo custo médio unitário atual
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>RESERVADO P/ DISPUTAS</span>
            <BookmarkCheck className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-extrabold text-indigo-700 tabular-nums">
            {metrics.totalReservedUnits} un.
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {metrics.activeReservationsCount} reserva(s) vinculada(s) a editais
          </p>
        </div>

        <button
          type="button"
          onClick={() => setLowStockOnly((prev) => !prev)}
          className={`text-left rounded-2xl border p-5 space-y-1.5 transition cursor-pointer ${
            lowStockOnly
              ? "bg-amber-50 border-amber-400 shadow-xs"
              : metrics.lowStockCount > 0
                ? "bg-white border-amber-300 hover:bg-amber-50/40 shadow-xs"
                : "bg-white border-slate-200/90 hover:bg-slate-50 shadow-xs"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>ALERTAS ESTOQUE BAIXO</span>
            <AlertTriangle
              className={`w-4 h-4 ${
                metrics.lowStockCount > 0 ? "text-amber-600" : "text-slate-400"
              }`}
            />
          </div>
          <p
            className={`text-2xl font-extrabold tabular-nums ${
              metrics.lowStockCount > 0 ? "text-amber-700" : "text-emerald-700"
            }`}
          >
            {metrics.lowStockCount} {metrics.lowStockCount === 1 ? "alerta" : "alertas"}
          </p>
          <p className="text-xs text-slate-600">
            {lowStockOnly ? "Filtro ativo • Clique para exibir todos" : "Clique para filtrar itens críticos"}
          </p>
        </button>
      </div>

      {/* INTELIGÊNCIA DE SUPRIMENTOS & BUSCA REVERSA */}
      <SupplyIntelligencePanel
        inventory={inventory}
        suppliers={suppliers}
        financialRecords={financialRecords}
        mode="estoque"
      />

      {/* FORMULÁRIO DE CADASTRO / EDIÇÃO DE ITEM */}
      {showItemForm && (
        <form
          onSubmit={handleSubmitItem}
          className="bg-white rounded-2xl border border-blue-200 shadow-sm p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {editingItemId ? "Editar Item do Estoque" : "Novo Item no Estoque NEXLIC"}
              </h2>
              <p className="text-xs text-slate-500">
                Defina SKU, depósito, estoque mínimo de segurança e vínculo opcional com Edital ou NF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowItemForm(false)}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Nome do Material *</label>
              <input
                type="text"
                required
                placeholder="Ex: Papel Sulfite A4 75g Caixa c/ 10 Resmas"
                value={formState.nome}
                onChange={(e) => setFormState({ ...formState, nome: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Código / SKU</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Ex: ESC-A4-75G"
                  value={formState.sku}
                  onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() =>
                    setFormState((prev) => ({
                      ...prev,
                      sku: suggestSku(prev.categoria, prev.nome || "ITEM"),
                    }))
                  }
                  className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-700 shrink-0"
                >
                  Gerar
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Categoria *</label>
              <select
                value={formState.categoria}
                onChange={(e) => setFormState({ ...formState, categoria: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
              >
                {CATALOG_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                Unidade de Medida (Clique rápido ou digite)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {CATALOG_UNITS.map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => setFormState({ ...formState, unidade: unit })}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      formState.unidade === unit
                        ? "bg-[#041128] text-white border-[#041128]"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {unit}
                  </button>
                ))}
                <input
                  type="text"
                  maxLength={10}
                  value={formState.unidade}
                  onChange={(e) => setFormState({ ...formState, unidade: e.target.value })}
                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold uppercase text-center"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Localização / Depósito
              </label>
              <input
                type="text"
                placeholder="Ex: Depósito Central - Corredor A2"
                value={formState.localizacao}
                onChange={(e) => setFormState({ ...formState, localizacao: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Fornecedor Principal</label>
              <input
                type="text"
                list="inventory-suppliers-list"
                placeholder="Ex: Kalunga Atacado B2B"
                value={formState.fornecedorNome}
                onChange={(e) => setFormState({ ...formState, fornecedorNome: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
              <datalist id="inventory-suppliers-list">
                {suppliers.map((sup) => (
                  <option key={sup.id} value={sup.nomeFantasia || sup.razaoSocial} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">NCM (Fiscal)</label>
              <input
                type="text"
                placeholder="Ex: 48025610"
                value={formState.ncm}
                onChange={(e) => setFormState({ ...formState, ncm: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Quantidade Atual</label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={formState.quantidadeAtual}
                onChange={(e) => setFormState({ ...formState, quantidadeAtual: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-amber-800 mb-1">
                Estoque Mínimo (Alerta)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={formState.estoqueMinimo}
                onChange={(e) => setFormState({ ...formState, estoqueMinimo: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50/40 text-xs font-bold tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-emerald-800 mb-1">
                Custo Unitário de Aquisição (R$)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={formState.custoMedioUnitario}
                onChange={(e) =>
                  setFormState({ ...formState, custoMedioUnitario: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50/30 text-xs font-bold tabular-nums"
              />
            </div>

            <div>
              <label className="block font-bold text-blue-800 mb-1">
                Preço Base de Venda (R$)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Auto-preenche NF-e e Proposta"
                value={formState.precoBaseVenda}
                onChange={(e) =>
                  setFormState({ ...formState, precoBaseVenda: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-blue-200 bg-blue-50/30 text-xs font-bold tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                Link Direto do Fornecedor (URL de Compra)
              </label>
              <input
                type="url"
                placeholder="https://fornecedor.com.br/produto..."
                value={formState.linkCompra}
                onChange={(e) => setFormState({ ...formState, linkCompra: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">NF de Compra (Opcional)</label>
              <input
                type="text"
                placeholder="Ex: NF-004891"
                value={formState.nfCompra}
                onChange={(e) => setFormState({ ...formState, nfCompra: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                Vínculo com Edital / Licitação (Opcional)
              </label>
              <select
                value={formState.licitacaoId}
                onChange={(e) => setFormState({ ...formState, licitacaoId: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
              >
                <option value="">Sem vínculo direto (Estoque Geral)</option>
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numeroPregao} — {t.orgao}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowItemForm(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold text-xs shadow-xs cursor-pointer"
              >
                {editingItemId ? "Salvar Alterações" : "Cadastrar Item no Estoque"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* BARRA DE BUSCA E FILTROS */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por SKU, nome do material, depósito, NF ou edital..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0077FF]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {["TODOS", ...CATALOG_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  categoryFilter === cat
                    ? "bg-[#041128] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {cat === "TODOS" ? "Todos" : cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* LISTA DE ESTOQUE */}
      {filteredInventory.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
          <Warehouse className="w-9 h-9 text-slate-300 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-800">
              {inventory.length === 0
                ? "Seu estoque ainda não possui itens cadastrados."
                : "Nenhum material encontrado com os filtros aplicados."}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Cadastre materiais de pronta entrega ou sobras de licitação para controlar estoque
              mínimo, reservas e custos médios na cotação.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (inventory.length === 0) {
                openCreateForm();
              } else {
                setSearchTerm("");
                setCategoryFilter("TODOS");
                setLowStockOnly(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
          >
            {inventory.length === 0 ? "+ Cadastrar Primeiro Item" : "Limpar Filtros"}
          </button>
        </div>
      ) : (
        <>
          {/* MOBILE CARDS (<lg) */}
          <div className="lg:hidden space-y-4">
            {filteredInventory.map((item) => {
              const reserved = getReservedTotal(item);
              const available = getAvailableQty(item);
              const isOut = available <= 0;
              const isLow = available <= (Number(item.estoqueMinimo) || 0);

              return (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono font-bold text-[#0062D6]">
                        {item.sku} · {item.categoria}
                      </p>
                      <h3 className="text-sm font-bold text-slate-900 mt-0.5">{item.nome}</h3>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0" /> {item.localizacao || "Depósito"}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                        isOut
                          ? "bg-rose-100 text-rose-800"
                          : isLow
                            ? "bg-amber-100 text-amber-900"
                            : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {isOut ? "Sem Saldo" : isLow ? "Estoque Baixo" : "Normal"}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-slate-50 border border-slate-100 tabular-nums">
                    <div>
                      <span className="block text-[10px] font-bold text-slate-500 uppercase">
                        Físico
                      </span>
                      <span className="text-sm font-extrabold text-slate-900">
                        {item.quantidadeAtual} {item.unidade}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-indigo-600 uppercase">
                        Reservado
                      </span>
                      <span className="text-sm font-extrabold text-indigo-700">
                        {reserved} {item.unidade}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-emerald-700 uppercase">
                        Disponível
                      </span>
                      <span className="text-sm font-extrabold text-emerald-700">
                        {available} {item.unidade}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                    <span>
                      Mínimo: <strong>{item.estoqueMinimo} {item.unidade}</strong>
                    </span>
                    <span>
                      Custo Médio: <strong>{formatCurrency(item.custoMedioUnitario)}</strong>
                    </span>
                  </div>

                  {(item.nfCompra || item.numeroPregao) && (
                    <p className="text-[11px] text-slate-500">
                      Vínculo: {[item.nfCompra, item.numeroPregao].filter(Boolean).join(" · ")}
                    </p>
                  )}

                  {(item.reservas || []).length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {item.reservas.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px]"
                        >
                          <span className="text-indigo-950 truncate">
                            <strong>{r.qtd} {item.unidade}</strong> → {r.numeroPregao}
                          </span>
                          <button
                            type="button"
                            onClick={() => onReleaseReservation(item.id, r.id)}
                            className="text-rose-700 font-bold hover:underline shrink-0"
                          >
                            Liberar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() =>
                        setEntryModal({
                          item,
                          motivo: "Compra Avulsa",
                          qtd: "1",
                          custoUnitario: String(item.custoMedioUnitario || ""),
                          nfCompra: "",
                          licitacaoId: "",
                          observacao: "",
                        })
                      }
                      className="px-2 py-2 rounded-lg bg-emerald-600 text-white text-[11px] font-bold text-center"
                    >
                      + Entrada
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExitModal({
                          item,
                          motivo: "Atendimento de Empenho / Entrega ao Órgão",
                          qtd: "1",
                          licitacaoId: item.reservas[0]?.licitacaoId || "",
                          consumirReserva: true,
                          observacao: "",
                          possuiGarantia: false,
                          garantiaFornecedor: item.fornecedorNome || "",
                          garantiaPrazoValor: "12",
                          garantiaPrazoUnidade: "Meses",
                          garantiaDataInicio: todayLocalISO(),
                        })
                      }
                      className="px-2 py-2 rounded-lg bg-rose-600 text-white text-[11px] font-bold text-center"
                    >
                      - Saída
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReserveModal({
                          item,
                          licitacaoId: tenders[0]?.id || "",
                          qtd: "1",
                          observacao: "",
                        })
                      }
                      className="px-2 py-2 rounded-lg bg-[#041128] text-white text-[11px] font-bold text-center"
                    >
                      Reservar
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5 text-xs pt-1">
                    {sanitizeHttpUrl(item.linkCompra) && (
                      <a
                        href={sanitizeHttpUrl(item.linkCompra) || undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#041128] text-white font-bold text-[11px]"
                      >
                        Abrir Link de Compra <ExternalLink className="w-3 h-3 text-[#00D4AA]" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setCrossAuditItem(item)}
                      className="inline-flex items-center gap-1 text-indigo-700 font-bold"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" /> Cruzamento
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryItem(item)}
                      className="inline-flex items-center gap-1 text-slate-600 font-semibold"
                    >
                      <History className="w-3.5 h-3.5" /> Histórico
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
                      className="inline-flex items-center gap-1 text-[#0062D6] font-semibold"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setPendingDeleteItem(item);
                      }}
                      className="inline-flex items-center gap-1 text-rose-600 font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Excluir
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE (lg+) */}
          <div className="hidden lg:block bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[1060px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                    <th className="p-3.5 font-bold">SKU / Material</th>
                    <th className="p-3.5 font-bold">Localização & Vínculo</th>
                    <th className="p-3.5 font-bold text-right">Físico</th>
                    <th className="p-3.5 font-bold text-right">Reservado</th>
                    <th className="p-3.5 font-bold text-right">Disponível</th>
                    <th className="p-3.5 font-bold text-right">Custo Médio</th>
                    <th className="p-3.5 font-bold text-center">Status</th>
                    <th className="p-3.5 font-bold text-right">Movimentação Rápida</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredInventory.map((item) => {
                    const reserved = getReservedTotal(item);
                    const available = getAvailableQty(item);
                    const isOut = available <= 0;
                    const isLow = available <= (Number(item.estoqueMinimo) || 0);

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                        <td className="p-3.5 max-w-[300px]">
                          <div className="text-[11px] font-mono font-bold text-[#0062D6]">
                            {item.sku} {item.ncm ? `· NCM ${item.ncm}` : ""} · {item.categoria}
                          </div>
                          <div className="font-bold text-slate-900 text-[13px] mt-0.5">
                            {item.nome}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5">
                            {item.fornecedorNome && (
                              <span className="text-[11px] text-slate-500">
                                Forn.: {item.fornecedorNome}
                              </span>
                            )}
                            {sanitizeHttpUrl(item.linkCompra) && (
                              <a
                                href={sanitizeHttpUrl(item.linkCompra) || undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#041128] text-white text-[10px] font-bold"
                              >
                                Abrir Link de Compra <ExternalLink className="w-2.5 h-2.5 text-[#00D4AA]" />
                              </a>
                            )}
                          </div>
                        </td>

                        <td className="p-3.5">
                          <div className="font-medium text-slate-800 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{item.localizacao || "Depósito Geral"}</span>
                          </div>
                          {(item.nfCompra || item.numeroPregao) && (
                            <div className="text-[11px] text-slate-500 mt-1">
                              {[item.nfCompra, item.numeroPregao].filter(Boolean).join(" · ")}
                            </div>
                          )}
                          {(item.reservas || []).length > 0 && (
                            <div className="mt-1.5 space-y-1">
                              {item.reservas.map((r) => (
                                <div
                                  key={r.id}
                                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-950 mr-1"
                                >
                                  <span>
                                    <strong>
                                      {r.qtd} {item.unidade}
                                    </strong>{" "}
                                    • {r.numeroPregao}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onReleaseReservation(item.id, r.id)}
                                    title="Liberar reserva para estoque disponível"
                                    className="text-rose-600 hover:text-rose-800 font-bold cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        <td className="p-3.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {item.quantidadeAtual} <span className="text-slate-400">{item.unidade}</span>
                          <div className="text-[10px] font-normal text-slate-500">
                            Mín: {item.estoqueMinimo} {item.unidade}
                          </div>
                        </td>

                        <td className="p-3.5 text-right font-bold text-indigo-700 tabular-nums whitespace-nowrap">
                          {reserved} <span className="text-indigo-400">{item.unidade}</span>
                        </td>

                        <td className="p-3.5 text-right font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                          {available} <span className="text-emerald-500">{item.unidade}</span>
                        </td>

                        <td className="p-3.5 text-right tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {formatCurrency(item.custoMedioUnitario)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Total: {formatCurrency(item.quantidadeAtual * item.custoMedioUnitario)}
                          </div>
                        </td>

                        <td className="p-3.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                              isOut
                                ? "bg-rose-100 text-rose-800"
                                : isLow
                                  ? "bg-amber-100 text-amber-900"
                                  : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {isLow && <AlertTriangle className="w-3 h-3" />}
                            {isOut ? "Sem Saldo" : isLow ? "Estoque Baixo" : "Normal"}
                          </span>
                        </td>

                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEntryModal({
                                  item,
                                  motivo: "Compra Avulsa",
                                  qtd: "1",
                                  custoUnitario: String(item.custoMedioUnitario || ""),
                                  nfCompra: "",
                                  licitacaoId: "",
                                  observacao: "",
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <ArrowUpCircle className="w-3.5 h-3.5" /> Entrada
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExitModal({
                                  item,
                                  motivo: "Atendimento de Empenho / Entrega ao Órgão",
                                  qtd: "1",
                                  licitacaoId: item.reservas[0]?.licitacaoId || "",
                                  consumirReserva: true,
                                  observacao: "",
                                  possuiGarantia: false,
                                  garantiaFornecedor: item.fornecedorNome || "",
                                  garantiaPrazoValor: "12",
                                  garantiaPrazoUnidade: "Meses",
                                  garantiaDataInicio: todayLocalISO(),
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <ArrowDownCircle className="w-3.5 h-3.5" /> Saída
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setReserveModal({
                                  item,
                                  licitacaoId: tenders[0]?.id || "",
                                  qtd: "1",
                                  observacao: "",
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#041128] hover:bg-[#0A2048] text-white text-[11px] font-bold cursor-pointer"
                            >
                              <BookmarkCheck className="w-3.5 h-3.5 text-[#00D4AA]" /> Reservar
                            </button>
                            <button
                              type="button"
                              onClick={() => setCrossAuditItem(item)}
                              title="Extrato / Cruzamento (Entradas x Saídas)"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 text-[11px] font-bold cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" /> Cruzamento
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryItem(item)}
                              title="Histórico de movimentações"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              title="Editar item"
                              className="p-1.5 rounded-lg border border-slate-200 text-[#0062D6] hover:bg-blue-50 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setPendingDeleteItem(item);
                              }}
                              title="Excluir item"
                              className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* MODAL: + ENTRADA DE ESTOQUE */}
      {entryModal.item && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!entryModal.item) return;
              const qtd = Number(entryModal.qtd) || 0;
              if (qtd <= 0) return;
              onStockEntry({
                itemId: entryModal.item.id,
                motivo: entryModal.motivo,
                qtd,
                custoUnitario: entryModal.custoUnitario
                  ? Number(entryModal.custoUnitario)
                  : undefined,
                nfCompra: entryModal.nfCompra.trim() || undefined,
                licitacaoId: entryModal.licitacaoId || undefined,
                observacao: entryModal.observacao.trim() || undefined,
              });
              setEntryModal((prev) => ({ ...prev, item: null }));
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase text-emerald-700">
                  + Entrada de Estoque
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  {entryModal.item.nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEntryModal((prev) => ({ ...prev, item: null }))}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Origem da Entrada</label>
                <select
                  value={entryModal.motivo}
                  onChange={(e) => setEntryModal({ ...entryModal, motivo: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="Compra Avulsa">Compra Avulsa / Reposição</option>
                  <option value="Sobra de Licitação">Sobra de Licitação (Lote Fechado)</option>
                  <option value="Devolução">Devolução / Retorno de Remessa</option>
                  <option value="Ajuste de Inventário">Ajuste Positivo de Inventário</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Quantidade ({entryModal.item.unidade}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={entryModal.qtd}
                    onChange={(e) => setEntryModal({ ...entryModal, qtd: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Custo Unit. Entrada (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Recalcula custo médio"
                    value={entryModal.custoUnitario}
                    onChange={(e) =>
                      setEntryModal({ ...entryModal, custoUnitario: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">NF de Compra</label>
                  <input
                    type="text"
                    placeholder="Ex: NF-005120"
                    value={entryModal.nfCompra}
                    onChange={(e) => setEntryModal({ ...entryModal, nfCompra: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Edital Vinculado</label>
                  <select
                    value={entryModal.licitacaoId}
                    onChange={(e) =>
                      setEntryModal({ ...entryModal, licitacaoId: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="">Opcional</option>
                    {tenders.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.numeroPregao}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observação</label>
                <input
                  type="text"
                  placeholder="Detalhes para a trilha de auditoria..."
                  value={entryModal.observacao}
                  onChange={(e) => setEntryModal({ ...entryModal, observacao: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEntryModal((prev) => ({ ...prev, item: null }))}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar Entrada
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: - SAÍDA / BAIXA DE ESTOQUE */}
      {exitModal.item && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!exitModal.item) return;
              const qtd = Number(exitModal.qtd) || 0;
              if (qtd <= 0) return;
              onStockExit({
                itemId: exitModal.item.id,
                motivo: exitModal.motivo,
                qtd,
                licitacaoId: exitModal.licitacaoId || undefined,
                consumirReserva: exitModal.consumirReserva,
                observacao: exitModal.observacao.trim() || undefined,
              });
              if (exitModal.possuiGarantia && onRegisterWarranty) {
                const linkedTender = tenders.find((t) => t.id === exitModal.licitacaoId);
                const prazoNum = Math.max(1, Number(exitModal.garantiaPrazoValor) || 12);
                const start = exitModal.garantiaDataInicio || todayLocalISO();
                onRegisterWarranty({
                  itemDescricao: `${qtd}x ${exitModal.item.nome}`,
                  fornecedor:
                    exitModal.garantiaFornecedor.trim() ||
                    exitModal.item.fornecedorNome ||
                    "Fornecedor do Estoque",
                  numeroNf: exitModal.item.nfCompra,
                  orgao: linkedTender?.orgao || "Saída de Estoque",
                  numeroPregao: linkedTender?.numeroPregao,
                  origemTipo: "estoque",
                  origemId: exitModal.item.id,
                  dataInicio: start,
                  prazoValor: prazoNum,
                  prazoUnidade: exitModal.garantiaPrazoUnidade,
                  dataFim: computeWarrantyEndDate(start, prazoNum, exitModal.garantiaPrazoUnidade),
                  observacao: exitModal.observacao.trim() || undefined,
                });
              }
              setExitModal((prev) => ({ ...prev, item: null }));
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase text-rose-700">
                  - Saída / Baixa de Estoque
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  {exitModal.item.nome}
                </h3>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Saldo físico atual: {exitModal.item.quantidadeAtual} {exitModal.item.unidade}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExitModal((prev) => ({ ...prev, item: null }))}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Motivo da Baixa</label>
                <select
                  value={exitModal.motivo}
                  onChange={(e) => setExitModal({ ...exitModal, motivo: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="Atendimento de Empenho / Entrega ao Órgão">
                    Atendimento de Empenho / Entrega ao Órgão
                  </option>
                  <option value="Amostra para Licitação">Amostra para Licitação</option>
                  <option value="Perda / Avaria / Vencimento">Perda / Avaria / Vencimento</option>
                  <option value="Uso Interno">Uso Interno</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Quantidade ({exitModal.item.unidade}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, exitModal.item.quantidadeAtual)}
                    step="1"
                    required
                    value={exitModal.qtd}
                    onChange={(e) => setExitModal({ ...exitModal, qtd: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Edital / Empenho</label>
                  <select
                    value={exitModal.licitacaoId}
                    onChange={(e) => setExitModal({ ...exitModal, licitacaoId: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="">Sem vínculo</option>
                    {tenders.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.numeroPregao}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {exitModal.licitacaoId &&
                exitModal.item.reservas.some((r) => r.licitacaoId === exitModal.licitacaoId) && (
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exitModal.consumirReserva}
                      onChange={(e) =>
                        setExitModal({ ...exitModal, consumirReserva: e.target.checked })
                      }
                    />
                    <span>Abater automaticamente da reserva deste edital</span>
                  </label>
                )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observação</label>
                <input
                  type="text"
                  placeholder="Ex: Entrega realizada com NF-e #000105..."
                  value={exitModal.observacao}
                  onChange={(e) => setExitModal({ ...exitModal, observacao: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exitModal.possuiGarantia}
                    onChange={(e) =>
                      setExitModal({ ...exitModal, possuiGarantia: e.target.checked })
                    }
                    className="accent-[#0077FF]"
                  />
                  <span>Possui garantia do fornecedor nesta saída?</span>
                </label>
                {exitModal.possuiGarantia && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Fornecedor"
                      value={exitModal.garantiaFornecedor}
                      onChange={(e) =>
                        setExitModal({ ...exitModal, garantiaFornecedor: e.target.value })
                      }
                      className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="number"
                      min="1"
                      value={exitModal.garantiaPrazoValor}
                      onChange={(e) =>
                        setExitModal({ ...exitModal, garantiaPrazoValor: e.target.value })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                    />
                    <select
                      value={exitModal.garantiaPrazoUnidade}
                      onChange={(e) =>
                        setExitModal({
                          ...exitModal,
                          garantiaPrazoUnidade: e.target.value as WarrantyUnit,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="Meses">Meses</option>
                      <option value="Dias">Dias</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExitModal((prev) => ({ ...prev, item: null }))}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={exitModal.item.quantidadeAtual <= 0}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar Baixa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RESERVAR PARA LICITAÇÃO */}
      {reserveModal.item && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reserveModal.item || !reserveModal.licitacaoId) return;
              const qtd = Number(reserveModal.qtd) || 0;
              if (qtd <= 0) return;
              onReserveStock({
                itemId: reserveModal.item.id,
                licitacaoId: reserveModal.licitacaoId,
                qtd,
                observacao: reserveModal.observacao.trim() || undefined,
              });
              setReserveModal((prev) => ({ ...prev, item: null }));
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase text-indigo-700">
                  Reservar para Licitação
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  {reserveModal.item.nome}
                </h3>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Saldo disponível para reserva:{" "}
                  <strong className="text-emerald-700">
                    {getAvailableQty(reserveModal.item)} {reserveModal.item.unidade}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReserveModal((prev) => ({ ...prev, item: null }))}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Licitação / Disputa Destino *
                </label>
                <select
                  required
                  value={reserveModal.licitacaoId}
                  onChange={(e) =>
                    setReserveModal({ ...reserveModal, licitacaoId: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {tenders.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.numeroPregao} — {t.orgao}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Quantidade a Reservar ({reserveModal.item.unidade}) *
                </label>
                <input
                  type="number"
                  min="1"
                  max={Math.max(1, getAvailableQty(reserveModal.item))}
                  step="1"
                  required
                  value={reserveModal.qtd}
                  onChange={(e) => setReserveModal({ ...reserveModal, qtd: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observação</label>
                <input
                  type="text"
                  placeholder="Ex: Garantia de pronta entrega para a sessão pública..."
                  value={reserveModal.observacao}
                  onChange={(e) =>
                    setReserveModal({ ...reserveModal, observacao: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReserveModal((prev) => ({ ...prev, item: null }))}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={getAvailableQty(reserveModal.item) <= 0 || tenders.length === 0}
                className="px-5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar Reserva
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: HISTÓRICO DE MOVIMENTAÇÕES */}
      {historyItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div>
                <span className="text-[11px] font-mono font-bold text-[#0062D6]">
                  {historyItem.sku}
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  Histórico de Movimentações — {historyItem.nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {(historyItem.movimentacoes || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Nenhuma movimentação registrada ainda.
                </p>
              ) : (
                historyItem.movimentacoes.map((m) => {
                  const badgeClass =
                    m.tipo === "entrada"
                      ? "bg-emerald-100 text-emerald-800"
                      : m.tipo === "saida"
                        ? "bg-rose-100 text-rose-800"
                        : m.tipo === "reserva"
                          ? "bg-indigo-100 text-indigo-800"
                          : "bg-slate-100 text-slate-700";
                  const sign = m.tipo === "entrada" ? "+" : m.tipo === "saida" ? "-" : "";

                  return (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${badgeClass}`}>
                            {m.tipo}
                          </span>
                          <strong className="text-slate-900">{m.motivo}</strong>
                          {m.numeroPregao && (
                            <span className="text-[#0062D6] font-semibold">· {m.numeroPregao}</span>
                          )}
                          {m.nfCompra && (
                            <span className="text-slate-600">· {m.nfCompra}</span>
                          )}
                        </div>
                        {m.observacao && (
                          <p className="text-slate-600">{m.observacao}</p>
                        )}
                        <p className="text-[11px] text-slate-400">
                          {formatDate(m.data)} · Por {m.usuario}
                        </p>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <span className="text-sm font-extrabold text-slate-900 block">
                          {sign}
                          {m.qtd} {historyItem.unidade}
                        </span>
                        {m.custoUnitario !== undefined && m.custoUnitario > 0 && (
                          <span className="text-[11px] text-slate-500">
                            {formatCurrency(m.custoUnitario)} / un.
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EXTRATO / CRUZAMENTO DE ESTOQUE (ENTRADAS X SAÍDAS) */}
      {crossAuditItem && (() => {
        const itemNormName = crossAuditItem.nome.toLowerCase().trim();
        const itemNormSku = (crossAuditItem.sku || "").toLowerCase().trim();

        const nfEntradas: Array<{
          id: string;
          nf: string;
          data: string;
          fornecedor: string;
          qtd: number;
          valorUnitario: number;
        }> = [];
        for (const rec of financialRecords) {
          for (const line of rec.itensEntrada || []) {
            const match =
              line.inventoryItemId === crossAuditItem.id ||
              (itemNormSku && (line.sku || "").toLowerCase().trim() === itemNormSku) ||
              line.descricao.toLowerCase().trim() === itemNormName;
            if (match) {
              nfEntradas.push({
                id: `${rec.id}-${line.id}`,
                nf: rec.numeroNfCompra || "S/N",
                data: rec.dataEmissao || rec.dataRegistro,
                fornecedor: rec.fornecedor || "Fornecedor",
                qtd: Number(line.qtd) || 0,
                valorUnitario: Number(line.valorUnitario) || 0,
              });
            }
          }
        }

        const nfSaidas: Array<{
          id: string;
          nf: string;
          data: string;
          destinatario: string;
          qtd: number;
          valorUnitario: number;
        }> = [];
        for (const nfe of issuedNfes) {
          if (nfe.status === "Cancelada") continue;
          for (const line of nfe.itens || []) {
            const match =
              line.inventoryItemId === crossAuditItem.id ||
              (itemNormSku && (line.codigo || "").toLowerCase().trim() === itemNormSku) ||
              line.descricao.toLowerCase().trim() === itemNormName;
            if (match) {
              nfSaidas.push({
                id: `${nfe.id}-${line.id}`,
                nf: nfe.numero,
                data: nfe.dataEmissao,
                destinatario: nfe.destinatarioNome,
                qtd: Number(line.qtd) || 0,
                valorUnitario: Number(line.valorUnitario) || 0,
              });
            }
          }
        }

        const movEntradas = (crossAuditItem.movimentacoes || []).filter((m) => m.tipo === "entrada");
        const movSaidas = (crossAuditItem.movimentacoes || []).filter((m) => m.tipo === "saida");
        const totalEntradasMov = movEntradas.reduce((acc, m) => acc + (Number(m.qtd) || 0), 0);
        const totalSaidasMov = movSaidas.reduce((acc, m) => acc + (Number(m.qtd) || 0), 0);
        const totalEntradasNf = nfEntradas.reduce((acc, x) => acc + x.qtd, 0);
        const totalSaidasNf = nfSaidas.reduce((acc, x) => acc + x.qtd, 0);

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full p-6 space-y-4 max-h-[88vh] flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
                <div>
                  <span className="text-[11px] font-bold uppercase text-indigo-700">
                    Extrato / Cruzamento de Estoque (Entradas x Saídas)
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {crossAuditItem.nome} ({crossAuditItem.sku})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCrossAuditItem(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums shrink-0">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase block">
                    Entradas (NFs)
                  </span>
                  <strong className="text-base text-emerald-900">
                    +{totalEntradasNf} {crossAuditItem.unidade}
                  </strong>
                  <span className="block text-[10px] text-emerald-700">
                    Movs. totais: +{totalEntradasMov}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <span className="text-[10px] font-bold text-rose-700 uppercase block">
                    Saídas (NFs)
                  </span>
                  <strong className="text-base text-rose-900">
                    -{totalSaidasNf} {crossAuditItem.unidade}
                  </strong>
                  <span className="block text-[10px] text-rose-700">
                    Movs. totais: -{totalSaidasMov}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[10px] font-bold text-blue-700 uppercase block">
                    Saldo Físico Atual
                  </span>
                  <strong className="text-base text-blue-950">
                    {crossAuditItem.quantidadeAtual} {crossAuditItem.unidade}
                  </strong>
                  <span className="block text-[10px] text-blue-700">
                    Disponível: {getAvailableQty(crossAuditItem)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">
                    Custo Médio / Venda
                  </span>
                  <strong className="text-sm text-slate-900 block">
                    {formatCurrency(crossAuditItem.custoMedioUnitario)}
                  </strong>
                  <span className="block text-[10px] text-slate-600">
                    Base: {crossAuditItem.precoBaseVenda ? formatCurrency(crossAuditItem.precoBaseVenda) : "—"}
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 pr-1 text-xs">
                <div className="space-y-2">
                  <h4 className="font-extrabold text-emerald-800 uppercase text-[11px]">
                    Notas Fiscais de Entrada ({nfEntradas.length})
                  </h4>
                  {nfEntradas.length === 0 ? (
                    <p className="text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      Nenhuma NF de Entrada vinculada diretamente a este item ainda.
                    </p>
                  ) : (
                    nfEntradas.map((en) => (
                      <div
                        key={en.id}
                        className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="min-w-0">
                          <strong className="text-slate-900 block">NF #{en.nf} · {en.fornecedor}</strong>
                          <span className="text-[11px] text-slate-500">{formatShortDate(en.data)}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <strong className="text-emerald-700 block">+{en.qtd} {crossAuditItem.unidade}</strong>
                          <span className="text-[11px] text-slate-600">{formatCurrency(en.valorUnitario)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-extrabold text-rose-800 uppercase text-[11px]">
                    Notas Fiscais de Saída Emitidas ({nfSaidas.length})
                  </h4>
                  {nfSaidas.length === 0 ? (
                    <p className="text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      Nenhuma NF-e de Saída emitida para este item ainda.
                    </p>
                  ) : (
                    nfSaidas.map((sa) => (
                      <div
                        key={sa.id}
                        className="p-2.5 rounded-xl bg-rose-50/50 border border-rose-200 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="min-w-0">
                          <strong className="text-slate-900 block">NF-e #{sa.nf} · {sa.destinatario}</strong>
                          <span className="text-[11px] text-slate-500">{formatShortDate(sa.data)}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <strong className="text-rose-700 block">-{sa.qtd} {crossAuditItem.unidade}</strong>
                          <span className="text-[11px] text-slate-600">{formatCurrency(sa.valorUnitario)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DE ITEM DE ESTOQUE */}
      {pendingDeleteItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteItem(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-rose-950 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-300" />
                <h3 className="text-sm font-bold">Confirmar Exclusão no Estoque</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="p-1 rounded-lg text-rose-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 font-semibold leading-relaxed">
                Tem certeza que deseja excluir este registro?
              </p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <strong className="text-slate-900 block">{pendingDeleteItem.nome}</strong>
                <span className="text-slate-500">
                  SKU: {pendingDeleteItem.sku || "S/N"} · Saldo atual: {pendingDeleteItem.quantidadeAtual}{" "}
                  {pendingDeleteItem.unidade}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeleteItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteItem(pendingDeleteItem.id);
                    setPendingDeleteItem(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Excluir Definitivamente
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
