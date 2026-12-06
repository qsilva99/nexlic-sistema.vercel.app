import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Database,
  Edit3,
  ExternalLink,
  Eye,
  Layers,
  Loader2,
  Package,
  Phone,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from "lucide-react";
import {
  CATALOG_CATEGORIES,
  CATALOG_UNITS,
  formatCurrency,
  formatShortDate,
  sanitizeHttpUrl,
} from "../data/seed";
import type {
  FinancialRecord,
  InventoryItem,
  ReceitaCnpjData,
  Supplier,
  SupplierProduct,
  Tender,
} from "../types";
import { SupplyIntelligencePanel } from "./SupplyIntelligencePanel";
import {
  SpreadsheetImportModal,
  type ConfirmedSpreadsheetImportPayload,
} from "./SpreadsheetImportModal";

export interface SupplierDraftProduct {
  nome: string;
  sku?: string;
  unidade: string;
  categoria?: string;
  prazoEntrega?: string;
  preco: number;
  link?: string;
}

export interface CatalogMaterialSavePayload {
  originalMaterialKey?: string;
  nome: string;
  sku?: string;
  categoria: string;
  unidade: string;
  preco: number;
  prazoEntrega: string;
  link?: string;
  supplierIds: string[];
  perSupplierPrices?: Record<string, number>;
}

interface SuppliersViewProps {
  suppliers: Supplier[];
  inventory: InventoryItem[];
  financialRecords?: FinancialRecord[];
  onAddSupplier: (
    supplier: Omit<Supplier, "id" | "produtos" | "ocorrencias">,
    initialProducts?: SupplierDraftProduct[]
  ) => void;
  onUpdateSupplier: (supplierId: string, patch: Partial<Supplier>) => void;
  onDeleteSupplier: (supplierId: string) => void;
  onLookupCnpj: (cnpj: string) => Promise<ReceitaCnpjData | null>;
  onAddProduct: (supplierId: string, product: SupplierDraftProduct) => void;
  onDeleteProduct: (supplierId: string, productId: string) => void;
  onSaveCatalogMaterial: (payload: CatalogMaterialSavePayload) => void;
  onAddIncident: (supplierId: string, tipo: string, obs: string) => void;
  tenders?: Tender[];
  onConfirmSpreadsheetImport?: (
    payload: ConfirmedSpreadsheetImportPayload,
    tenderId?: string
  ) => void;
  onOpenPriceBankLookup?: (initialQuery?: string) => void;
  onNotifyToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

const NICHE_TAGS: Array<{
  label: string;
  categoria: string;
  prazoSugerido: string;
  unidadeSugerida: string;
}> = [
  {
    label: "Papelaria & A4",
    categoria: "Material de Escritório",
    prazoSugerido: "3 dias úteis",
    unidadeSugerida: "CX",
  },
  {
    label: "Informática & Periféricos",
    categoria: "Eletrônicos / Informática",
    prazoSugerido: "4 dias úteis",
    unidadeSugerida: "UN",
  },
  {
    label: "Saneantes & Limpeza",
    categoria: "Material de Limpeza",
    prazoSugerido: "2 dias úteis",
    unidadeSugerida: "FD",
  },
  {
    label: "Descartáveis & Copa",
    categoria: "Material de Limpeza",
    prazoSugerido: "3 dias úteis",
    unidadeSugerida: "PCT",
  },
  {
    label: "Suprimentos Corporativos",
    categoria: "Outros",
    prazoSugerido: "5 dias úteis",
    unidadeSugerida: "UN",
  },
  {
    label: "Embalagens & Bobinas",
    categoria: "Outros",
    prazoSugerido: "3 dias úteis",
    unidadeSugerida: "RL",
  },
];

interface AggregatedMaterial {
  key: string;
  nome: string;
  sku: string;
  categoria: string;
  unidade: string;
  bestPrice: number;
  lastDate: string;
  prazoEntrega: string;
  link: string;
  offers: Array<{
    supplierId: string;
    supplierName: string;
    productId: string;
    preco: number;
    prazoEntrega: string;
    dataCotacao: string;
    link?: string;
    hasIncidents: boolean;
  }>;
}

function findStockMatchForName(
  name: string,
  inventory: InventoryItem[]
): { item: InventoryItem; disponivel: number; lowStock: boolean } | null {
  const words = name
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);
  if (words.length === 0) return null;

  for (const item of inventory) {
    const iLower = item.nome.toLowerCase();
    const matches = words.filter((w) => iLower.includes(w));
    if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
      const reserved = (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
      const disponivel = Math.max(0, (Number(item.quantidadeAtual) || 0) - reserved);
      return {
        item,
        disponivel,
        lowStock: disponivel <= (Number(item.estoqueMinimo) || 0),
      };
    }
  }
  return null;
}

export function SuppliersView({
  suppliers,
  inventory,
  financialRecords = [],
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onLookupCnpj,
  onAddProduct,
  onDeleteProduct,
  onSaveCatalogMaterial,
  onAddIncident,
  tenders = [],
  onConfirmSpreadsheetImport,
  onOpenPriceBankLookup,
  onNotifyToast,
}: SuppliersViewProps) {
  const [activeSubView, setActiveSubView] = useState<"fornecedores" | "materiais">("fornecedores");
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [selectedImportTenderId, setSelectedImportTenderId] = useState<string>("");
  const [xraySupplier, setXraySupplier] = useState<Supplier | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("TODOS");
  const [onlyReliable, setOnlyReliable] = useState(false);

  // Guided multi-block supplier wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [lookingUpCnpj, setLookingUpCnpj] = useState(false);
  const [selectedNicheTags, setSelectedNicheTags] = useState<string[]>([]);
  const [newSupplier, setNewSupplier] = useState({
    razaoSocial: "",
    nomeFantasia: "",
    cnpj: "",
    categoria: "Material de Escritório",
    whatsapp: "",
    cidadeUf: "",
    prazoEntrega: "3 dias úteis",
    avaliacao: 5,
  });
  const [draftProducts, setDraftProducts] = useState<SupplierDraftProduct[]>([]);
  const [draftProdForm, setDraftProdForm] = useState({
    nome: "",
    sku: "",
    unidade: "UN",
    preco: "",
    prazoEntrega: "3 dias úteis",
    link: "",
  });

  // Inline quick product add per supplier card
  const [newProductBySupplier, setNewProductBySupplier] = useState<
    Record<
      string,
      { nome: string; preco: string; unidade: string; prazoEntrega: string; link: string }
    >
  >({});

  // Inline incident per supplier card
  const [newIncidentBySupplier, setNewIncidentBySupplier] = useState<
    Record<string, { tipo: string; obs: string }>
  >({});

  // Edit Supplier Modal
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<
    | { kind: "supplier"; supplier: Supplier }
    | { kind: "product"; supplierId: string; product: SupplierProduct }
    | null
  >(null);

  // Bidirectional Material Modal (Cadastrar / Editar Material & Vincular Fornecedores)
  const [materialModal, setMaterialModal] = useState<{
    open: boolean;
    originalMaterialKey?: string;
    nome: string;
    sku: string;
    categoria: string;
    unidade: string;
    preco: string;
    prazoEntrega: string;
    link: string;
    supplierIds: string[];
    perSupplierPrices: Record<string, string>;
  }>({
    open: false,
    nome: "",
    sku: "",
    categoria: "Material de Escritório",
    unidade: "UN",
    preco: "",
    prazoEntrega: "3 dias úteis",
    link: "",
    supplierIds: [],
    perSupplierPrices: {},
  });

  const lowStockInventoryCount = useMemo(
    () =>
      inventory.filter((item) => {
        const reserved = (item.reservas || []).reduce((acc, r) => acc + (Number(r.qtd) || 0), 0);
        const disp = Math.max(0, (Number(item.quantidadeAtual) || 0) - reserved);
        return disp <= (Number(item.estoqueMinimo) || 0);
      }).length,
    [inventory]
  );

  // Aggregated catalog materials across all suppliers
  const aggregatedMaterials = useMemo<AggregatedMaterial[]>(() => {
    const map = new Map<string, AggregatedMaterial>();

    for (const sup of suppliers) {
      const supIncidents = (sup.ocorrencias || []).length > 0;
      for (const prod of sup.produtos || []) {
        const cleanName = prod.nome.trim();
        if (!cleanName) continue;
        const key = cleanName.toLowerCase();
        const existing = map.get(key);
        const offer = {
          supplierId: sup.id,
          supplierName: sup.nomeFantasia || sup.razaoSocial,
          productId: prod.id,
          preco: Number(prod.preco) || 0,
          prazoEntrega: prod.prazoEntrega || sup.prazoEntrega || "A combinar",
          dataCotacao: prod.dataCotacao,
          link: prod.link,
          hasIncidents: supIncidents,
        };

        if (!existing) {
          map.set(key, {
            key,
            nome: cleanName,
            sku: prod.sku || "",
            categoria: prod.categoria || sup.categoria || "Outros",
            unidade: prod.unidade || "UN",
            bestPrice: offer.preco,
            lastDate: prod.dataCotacao,
            prazoEntrega: offer.prazoEntrega,
            link: prod.link || "",
            offers: [offer],
          });
        } else {
          existing.offers.push(offer);
          if (offer.preco > 0 && (existing.bestPrice <= 0 || offer.preco < existing.bestPrice)) {
            existing.bestPrice = offer.preco;
          }
          if (!existing.sku && prod.sku) existing.sku = prod.sku;
          if (!existing.link && prod.link) existing.link = prod.link;
          if ((prod.dataCotacao || "") > (existing.lastDate || "")) {
            existing.lastDate = prod.dataCotacao;
          }
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    return suppliers.filter((sup) => {
      const matchCat =
        categoryFilter === "TODOS" ||
        (sup.categoria || "Outros") === categoryFilter ||
        (categoryFilter === "Outros" &&
          !CATALOG_CATEGORIES.slice(0, 3).includes(
            sup.categoria as (typeof CATALOG_CATEGORIES)[number]
          ));
      if (!matchCat) return false;
      if (onlyReliable && (sup.ocorrencias || []).length > 0) return false;

      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      const prodNames = (sup.produtos || []).map((p) => `${p.nome} ${p.sku || ""}`).join(" ");
      return `${sup.nomeFantasia} ${sup.razaoSocial} ${sup.cnpj} ${sup.cidadeUf} ${sup.categoria} ${prodNames}`
        .toLowerCase()
        .includes(q);
    });
  }, [suppliers, categoryFilter, onlyReliable, searchTerm]);

  const filteredMaterials = useMemo(() => {
    return aggregatedMaterials.filter((mat) => {
      const matchCat =
        categoryFilter === "TODOS" ||
        mat.categoria === categoryFilter ||
        (categoryFilter === "Outros" &&
          !CATALOG_CATEGORIES.slice(0, 3).includes(
            mat.categoria as (typeof CATALOG_CATEGORIES)[number]
          ));
      if (!matchCat) return false;

      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      const supNames = mat.offers.map((o) => o.supplierName).join(" ");
      return `${mat.nome} ${mat.sku} ${mat.categoria} ${supNames}`.toLowerCase().includes(q);
    });
  }, [aggregatedMaterials, categoryFilter, searchTerm]);

  const handleLookup = async () => {
    const clean = newSupplier.cnpj.replace(/\D/g, "");
    if (clean.length !== 14) return;
    setLookingUpCnpj(true);
    try {
      const data = await onLookupCnpj(clean);
      if (data) {
        const cnaeLower = (data.cnaePrincipal || "").toLowerCase();
        let suggestedCat = newSupplier.categoria;
        if (cnaeLower.includes("inform") || cnaeLower.includes("eletr") || cnaeLower.includes("comput")) {
          suggestedCat = "Eletrônicos / Informática";
        } else if (cnaeLower.includes("limp") || cnaeLower.includes("higien") || cnaeLower.includes("sanean")) {
          suggestedCat = "Material de Limpeza";
        } else if (cnaeLower.includes("papel") || cnaeLower.includes("escrit")) {
          suggestedCat = "Material de Escritório";
        }

        setNewSupplier((prev) => ({
          ...prev,
          cnpj: data.cnpj || prev.cnpj,
          razaoSocial: data.razaoSocial || prev.razaoSocial,
          nomeFantasia: data.nomeFantasia || data.razaoSocial || prev.nomeFantasia,
          cidadeUf: data.municipio && data.uf ? `${data.municipio}/${data.uf}` : prev.cidadeUf,
          whatsapp: data.telefone ? data.telefone.replace(/\D/g, "") : prev.whatsapp,
          categoria: suggestedCat,
        }));
      }
    } finally {
      setLookingUpCnpj(false);
    }
  };

  const handleSelectNicheTag = (tag: (typeof NICHE_TAGS)[number]) => {
    setSelectedNicheTags((prev) =>
      prev.includes(tag.label) ? prev.filter((t) => t !== tag.label) : [...prev, tag.label]
    );
    setNewSupplier((prev) => ({
      ...prev,
      categoria: tag.categoria,
      prazoEntrega: tag.prazoSugerido,
    }));
    setDraftProdForm((prev) => ({
      ...prev,
      unidade: tag.unidadeSugerida,
      prazoEntrega: tag.prazoSugerido,
    }));
  };

  const handleAddDraftProduct = () => {
    if (!draftProdForm.nome.trim() || !draftProdForm.preco) return;
    setDraftProducts((prev) => [
      ...prev,
      {
        nome: draftProdForm.nome.trim(),
        sku: draftProdForm.sku.trim().toUpperCase() || undefined,
        unidade: draftProdForm.unidade || "UN",
        categoria: newSupplier.categoria,
        prazoEntrega: draftProdForm.prazoEntrega || newSupplier.prazoEntrega,
        preco: Number(draftProdForm.preco) || 0,
        link: draftProdForm.link.trim() || undefined,
      },
    ]);
    setDraftProdForm({
      nome: "",
      sku: "",
      unidade: draftProdForm.unidade,
      preco: "",
      prazoEntrega: newSupplier.prazoEntrega,
      link: "",
    });
  };

  const handleSubmitWizard = (e: FormEvent) => {
    e.preventDefault();
    const displayName = newSupplier.nomeFantasia.trim() || newSupplier.razaoSocial.trim();
    if (!displayName) {
      setWizardStep(1);
      return;
    }

    // Include unsaved draft line if user filled name & price in step 3
    const finalProducts = [...draftProducts];
    if (draftProdForm.nome.trim() && Number(draftProdForm.preco) > 0) {
      finalProducts.push({
        nome: draftProdForm.nome.trim(),
        sku: draftProdForm.sku.trim().toUpperCase() || undefined,
        unidade: draftProdForm.unidade || "UN",
        categoria: newSupplier.categoria,
        prazoEntrega: draftProdForm.prazoEntrega || newSupplier.prazoEntrega,
        preco: Number(draftProdForm.preco) || 0,
        link: draftProdForm.link.trim() || undefined,
      });
    }

    onAddSupplier(
      {
        ...newSupplier,
        nomeFantasia: displayName,
        razaoSocial: newSupplier.razaoSocial.trim() || displayName,
      },
      finalProducts
    );

    setNewSupplier({
      razaoSocial: "",
      nomeFantasia: "",
      cnpj: "",
      categoria: "Material de Escritório",
      whatsapp: "",
      cidadeUf: "",
      prazoEntrega: "3 dias úteis",
      avaliacao: 5,
    });
    setSelectedNicheTags([]);
    setDraftProducts([]);
    setDraftProdForm({
      nome: "",
      sku: "",
      unidade: "UN",
      preco: "",
      prazoEntrega: "3 dias úteis",
      link: "",
    });
    setWizardStep(1);
    setWizardOpen(false);
  };

  const openMaterialModal = (existing?: AggregatedMaterial) => {
    if (existing) {
      const priceMap: Record<string, string> = {};
      for (const o of existing.offers) {
        priceMap[o.supplierId] = String(o.preco);
      }
      setMaterialModal({
        open: true,
        originalMaterialKey: existing.key,
        nome: existing.nome,
        sku: existing.sku,
        categoria: existing.categoria || "Material de Escritório",
        unidade: existing.unidade || "UN",
        preco: String(existing.bestPrice || ""),
        prazoEntrega: existing.prazoEntrega || "3 dias úteis",
        link: existing.link || "",
        supplierIds: existing.offers.map((o) => o.supplierId),
        perSupplierPrices: priceMap,
      });
    } else {
      setMaterialModal({
        open: true,
        originalMaterialKey: undefined,
        nome: "",
        sku: "",
        categoria: "Material de Escritório",
        unidade: "UN",
        preco: "",
        prazoEntrega: "3 dias úteis",
        link: "",
        supplierIds: suppliers.length === 1 ? [suppliers[0].id] : [],
        perSupplierPrices: {},
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER + TOP ACTION */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-50 text-[#0062D6] border border-blue-200">
            Operacional • Cadeia de Suprimentos
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
            Fornecedores, Catálogo de Materiais & Confiabilidade
          </h1>
          <p className="text-sm text-slate-600">
            Cadastro guiado com consulta RFB, vinculação bidirecional de materiais e puxada com 1
            clique diretamente na Cotação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPriceBankLookup && (
            <button
              type="button"
              onClick={() => onOpenPriceBankLookup(searchTerm || "")}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs cursor-pointer transition"
            >
              <Database className="w-4 h-4 text-[#0077FF]" /> Consultar Banco de Preços
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportSheetOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold shadow-xs cursor-pointer transition"
          >
            <Upload className="w-4 h-4 text-emerald-600" /> Importar planilha de preços
          </button>
          <button
            type="button"
            onClick={() => openMaterialModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold shadow-xs cursor-pointer transition"
          >
            <Layers className="w-4 h-4 text-[#0077FF]" /> + Cadastrar Material
          </button>
          <button
            type="button"
            onClick={() => {
              setWizardOpen((prev) => !prev);
              setWizardStep(1);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold shadow-xs cursor-pointer transition"
          >
            <Plus className="w-4 h-4" />
            {wizardOpen ? "Fechar Cadastro Guiado" : "Novo Fornecedor (Guiado)"}
          </button>
        </div>
      </div>

      {/* INTELIGÊNCIA DE COMPRAS & BUSCA REVERSA */}
      <SupplyIntelligencePanel
        inventory={inventory}
        suppliers={suppliers}
        financialRecords={financialRecords}
        mode="fornecedores"
        onOpenSupplierXRay={(sup) => setXraySupplier(sup)}
      />

      {/* SWITCHER FORNECEDORES <-> MATERIAIS / CATÁLOGO + INDICADORES */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setActiveSubView("fornecedores")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeSubView === "fornecedores"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Fornecedores
              <span className="px-1.5 py-0.2 rounded bg-white/15 text-[11px] tabular-nums">
                {suppliers.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView("materiais")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeSubView === "materiais"
                  ? "bg-[#041128] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Materiais / Catálogo
              <span className="px-1.5 py-0.2 rounded bg-white/15 text-[11px] tabular-nums">
                {aggregatedMaterials.length}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold tabular-nums">
              {suppliers.filter((s) => (s.ocorrencias || []).length === 0).length} 100% Confiáveis
            </span>
            <span
              className={`px-3 py-1.5 rounded-xl border font-bold tabular-nums ${
                lowStockInventoryCount > 0
                  ? "bg-amber-50 border-amber-300 text-amber-900"
                  : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              {lowStockInventoryCount} alerta(s) estoque mínimo
            </span>
          </div>
        </div>

        {/* BUSCA INSTANTÂNEA + FILTROS POR CATEGORIA */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                activeSubView === "fornecedores"
                  ? "Busca instantânea por fornecedor, CNPJ, cidade ou produto..."
                  : "Busca instantânea por material, SKU, categoria ou fornecedor..."
              }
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
                    ? "bg-[#0077FF] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {cat === "TODOS"
                  ? "Todos"
                  : cat === "Material de Escritório"
                    ? "Escritório"
                    : cat === "Material de Limpeza"
                      ? "Limpeza"
                      : cat === "Eletrônicos / Informática"
                        ? "Eletrônicos"
                        : "Outros"}
              </button>
            ))}

            {activeSubView === "fornecedores" && (
              <button
                type="button"
                onClick={() => setOnlyReliable((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  onlyReliable
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                ✓ Sem ocorrências
              </button>
            )}
          </div>
        </div>
      </div>

      {/* FORMULÁRIO INTERATIVO PASSO A PASSO / POR BLOCOS (FORNECEDOR) */}
      {wizardOpen && (
        <form
          onSubmit={handleSubmitWizard}
          className="bg-white rounded-2xl border border-blue-200 shadow-sm p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Cadastro Guiado de Fornecedor
              </h2>
              <p className="text-xs text-slate-500">
                Preencha por blocos com consulta automática à Receita Federal, tags de nicho e
                materiais iniciais.
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {[
                { step: 1 as const, label: "1. Dados Básicos" },
                { step: 2 as const, label: "2. Contato & Nicho" },
                { step: 3 as const, label: "3. Itens & Preços" },
              ].map((s) => (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setWizardStep(s.step)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                    wizardStep === s.step
                      ? "bg-[#041128] text-white"
                      : wizardStep > s.step
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* BLOCO 1: DADOS BÁSICOS */}
          {wizardStep === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="lg:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    CNPJ (Auto-preenchimento Receita Federal)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="00.000.000/0001-00"
                      value={newSupplier.cnpj}
                      onChange={(e) => setNewSupplier({ ...newSupplier, cnpj: e.target.value })}
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono"
                    />
                    <button
                      type="button"
                      disabled={lookingUpCnpj}
                      onClick={() => void handleLookup()}
                      className="px-3.5 py-2.5 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {lookingUpCnpj ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5 text-[#00D4AA]" />
                      )}
                      Consultar RFB
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome Fantasia *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Papelaria Central B2B"
                    value={newSupplier.nomeFantasia}
                    onChange={(e) =>
                      setNewSupplier({ ...newSupplier, nomeFantasia: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Razão Social</label>
                  <input
                    type="text"
                    placeholder="Preenchido pela RFB ou manual"
                    value={newSupplier.razaoSocial}
                    onChange={(e) =>
                      setNewSupplier({ ...newSupplier, razaoSocial: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Cidade / UF</label>
                  <input
                    type="text"
                    placeholder="Ex: Feira de Santana/BA"
                    value={newSupplier.cidadeUf}
                    onChange={(e) => setNewSupplier({ ...newSupplier, cidadeUf: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Categoria Principal
                  </label>
                  <select
                    value={newSupplier.categoria}
                    onChange={(e) =>
                      setNewSupplier({ ...newSupplier, categoria: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
                  >
                    {CATALOG_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                >
                  Próximo: Contato & Nicho <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* BLOCO 2: CONTATO / WHATSAPP, NICHOS CLICÁVEIS & CONDIÇÕES */}
          {wizardStep === 2 && (
            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-2">
                  Tags de Nicho Clicáveis (Preenchem categoria, prazo e unidade automaticamente)
                </label>
                <div className="flex flex-wrap gap-2">
                  {NICHE_TAGS.map((tag) => {
                    const active = selectedNicheTags.includes(tag.label);
                    return (
                      <button
                        key={tag.label}
                        type="button"
                        onClick={() => handleSelectNicheTag(tag)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                          active
                            ? "bg-[#041128] text-white border-[#041128]"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300"
                        }`}
                      >
                        <Tag className="w-3 h-3 text-[#00D4AA]" />
                        {tag.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    WhatsApp Comercial (DDD + Número)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 5575999998888"
                    value={newSupplier.whatsapp}
                    onChange={(e) => setNewSupplier({ ...newSupplier, whatsapp: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Prazo Médio de Entrega
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 3 dias úteis"
                    value={newSupplier.prazoEntrega}
                    onChange={(e) =>
                      setNewSupplier({ ...newSupplier, prazoEntrega: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Avaliação Inicial (1 a 5)
                  </label>
                  <select
                    value={newSupplier.avaliacao}
                    onChange={(e) =>
                      setNewSupplier({ ...newSupplier, avaliacao: Number(e.target.value) })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-bold"
                  >
                    <option value={5}>5 ★ — Excelente / Prioritário</option>
                    <option value={4}>4 ★ — Confiável</option>
                    <option value={3}>3 ★ — Regular</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setWizardStep(1)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold"
                >
                  Voltar
                </button>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl border border-emerald-600 text-emerald-700 font-bold hover:bg-emerald-50 cursor-pointer"
                  >
                    Salvar Sem Itens
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizardStep(3)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white font-bold cursor-pointer"
                  >
                    Próximo: Itens & Preços <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* BLOCO 3: ITENS / PREÇOS & PRAZO */}
          {wizardStep === 3 && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    Adicionar Materiais Fornecidos (Já ficam disponíveis na Cotação)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {draftProducts.length} item(ns) na lista
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">
                      Nome do Material
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Papel Sulfite A4 75g Caixa c/ 10 Resmas"
                      value={draftProdForm.nome}
                      onChange={(e) =>
                        setDraftProdForm({ ...draftProdForm, nome: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">
                      Último Custo Unit. (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0,00"
                      value={draftProdForm.preco}
                      onChange={(e) =>
                        setDraftProdForm({ ...draftProdForm, preco: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">
                      Prazo Específico
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 3 dias úteis"
                      value={draftProdForm.prazoEntrega}
                      onChange={(e) =>
                        setDraftProdForm({ ...draftProdForm, prazoEntrega: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">
                      Unidade Rápida
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {["UN", "CX", "PCT", "RL", "FD", "KG"].map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setDraftProdForm({ ...draftProdForm, unidade: u })}
                          className={`px-2.5 py-1 rounded-lg font-bold border transition cursor-pointer ${
                            draftProdForm.unidade === u
                              ? "bg-[#041128] text-white border-[#041128]"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sm:col-span-2 flex gap-2 items-end">
                    <div className="flex-1">
                      <label className="block font-semibold text-slate-600 mb-1">
                        Link / Referência (Opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="https://... ou cód. catálogo"
                        value={draftProdForm.link}
                        onChange={(e) =>
                          setDraftProdForm({ ...draftProdForm, link: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddDraftProduct}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold shrink-0 cursor-pointer"
                    >
                      + Incluir Item
                    </button>
                  </div>
                </div>

                {draftProducts.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                    {draftProducts.map((dp, idx) => (
                      <div
                        key={`${dp.nome}-${idx}`}
                        className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 block truncate">
                            {dp.nome}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {dp.unidade} · Prazo: {dp.prazoEntrega || newSupplier.prazoEntrega}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-extrabold text-emerald-700 tabular-nums">
                            {formatCurrency(dp.preco)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftProducts((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-rose-600 hover:text-rose-800 font-bold"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> Salvar Fornecedor & Catálogo
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* VISÃO 1: FORNECEDORES */}
      {activeSubView === "fornecedores" && (
        <>
          {filteredSuppliers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
              <p className="text-sm font-bold text-slate-800">
                {suppliers.length === 0
                  ? "Nenhum fornecedor cadastrado no momento."
                  : "Nenhum fornecedor encontrado com esses filtros."}
              </p>
              <p className="text-xs text-slate-500 max-w-xl mx-auto">
                Use o botão <strong>Novo Fornecedor (Guiado)</strong> acima ou importe uma Nota
                Fiscal de Compra em <strong>Compras, Custos & NFs</strong> para cadastrar
                automaticamente.
              </p>
              {suppliers.length === 0 && (
                <button
                  type="button"
                  onClick={() => setWizardOpen(true)}
                  className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
                >
                  + Cadastrar Primeiro Fornecedor
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredSuppliers.map((sup) => {
                const hasIncidents = (sup.ocorrencias || []).length > 0;
                const prodDraft = newProductBySupplier[sup.id] || {
                  nome: "",
                  preco: "",
                  unidade: "UN",
                  prazoEntrega: sup.prazoEntrega || "3 dias úteis",
                  link: "",
                };

                return (
                  <div
                    key={sup.id}
                    className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setXraySupplier(sup)}
                            className="font-bold text-slate-900 hover:text-[#0077FF] text-base text-left cursor-pointer underline decoration-slate-300"
                          >
                            {sup.nomeFantasia}
                          </button>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                            {sup.categoria}
                          </span>
                          {hasIncidents ? (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-bold">
                              ⚠ {sup.ocorrencias.length} ocorrência(s)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-bold">
                              ✓ 100% Confiável
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          CNPJ: {sup.cnpj || "Não informado"} · {sup.cidadeUf || "Brasil"} · Prazo:{" "}
                          {sup.prazoEntrega || "A combinar"}
                          {sup.whatsapp ? ` · WhatsApp: ${sup.whatsapp}` : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setXraySupplier(sup)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#041128] text-white text-xs font-bold hover:bg-[#0A2048] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#00D4AA]" /> Ficha Raio-X
                        </button>
                        {sup.whatsapp && (
                          <a
                            href={`https://wa.me/${sup.whatsapp.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100"
                          >
                            <Phone className="w-3.5 h-3.5" /> WhatsApp
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingSupplier(sup)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#0062D6] hover:bg-blue-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteTarget({ kind: "supplier", supplier: sup })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Excluir
                        </button>
                      </div>
                    </div>

                    {/* PRODUTOS DO FORNECEDOR */}
                    <div className="space-y-2.5">
                      <span className="text-[11px] font-bold uppercase text-slate-400">
                        Catálogo de Materiais & Últimos Custos (Disponíveis com 1 Clique na Cotação)
                      </span>
                      {sup.produtos.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {sup.produtos.map((p: SupplierProduct) => {
                            const stockMatch = findStockMatchForName(p.nome, inventory);
                            return (
                              <div
                                key={p.id}
                                className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <span className="font-bold text-slate-900 block truncate">
                                    {p.nome}
                                  </span>
                                  <span className="text-[11px] text-slate-500 block">
                                    {p.unidade || "UN"} · Cotado em{" "}
                                    {formatShortDate(p.dataCotacao)}
                                    {p.prazoEntrega ? ` · Prazo: ${p.prazoEntrega}` : ""}
                                  </span>
                                  {stockMatch && (
                                    <span
                                      className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                                        stockMatch.lowStock ? "text-amber-700" : "text-emerald-700"
                                      }`}
                                    >
                                      {stockMatch.lowStock && (
                                        <AlertTriangle className="w-3 h-3" />
                                      )}
                                      Estoque: {stockMatch.disponivel} {stockMatch.item.unidade}{" "}
                                      (Mín: {stockMatch.item.estoqueMinimo})
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {p.link && (
                                    <a
                                      href={p.link.startsWith("http") ? p.link : undefined}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={p.link}
                                      className="p-1 rounded text-[#0077FF] hover:bg-blue-100"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <span className="font-extrabold text-emerald-700 tabular-nums">
                                    {formatCurrency(p.preco)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingDeleteTarget({
                                        kind: "product",
                                        supplierId: sup.id,
                                        product: p,
                                      })
                                    }
                                    title="Remover item"
                                    className="text-slate-400 hover:text-rose-600 font-bold cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* ADIÇÃO RÁPIDA INTERATIVA DE ITEM NO FORNECEDOR */}
                      <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            placeholder="Adicionar material ao catálogo deste fornecedor..."
                            value={prodDraft.nome}
                            onChange={(e) =>
                              setNewProductBySupplier((prev) => ({
                                ...prev,
                                [sup.id]: { ...prodDraft, nome: e.target.value },
                              }))
                            }
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Custo Unit. (R$)"
                            value={prodDraft.preco}
                            onChange={(e) =>
                              setNewProductBySupplier((prev) => ({
                                ...prev,
                                [sup.id]: { ...prodDraft, preco: e.target.value },
                              }))
                            }
                            className="w-32 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold tabular-nums"
                          />
                          <input
                            type="text"
                            placeholder="Prazo entrega"
                            value={prodDraft.prazoEntrega}
                            onChange={(e) =>
                              setNewProductBySupplier((prev) => ({
                                ...prev,
                                [sup.id]: { ...prodDraft, prazoEntrega: e.target.value },
                              }))
                            }
                            className="w-32 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Link / Ref."
                            value={prodDraft.link}
                            onChange={(e) =>
                              setNewProductBySupplier((prev) => ({
                                ...prev,
                                [sup.id]: { ...prodDraft, link: e.target.value },
                              }))
                            }
                            className="w-36 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[11px] font-bold text-slate-500 mr-1">
                              Unidade:
                            </span>
                            {["UN", "CX", "PCT", "RL", "FD", "KG"].map((u) => (
                              <button
                                key={u}
                                type="button"
                                onClick={() =>
                                  setNewProductBySupplier((prev) => ({
                                    ...prev,
                                    [sup.id]: { ...prodDraft, unidade: u },
                                  }))
                                }
                                className={`px-2 py-0.5 rounded text-[11px] font-bold border cursor-pointer ${
                                  prodDraft.unidade === u
                                    ? "bg-[#041128] text-white border-[#041128]"
                                    : "bg-white text-slate-700 border-slate-200"
                                }`}
                              >
                                {u}
                              </button>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (!prodDraft.nome.trim() || !prodDraft.preco) return;
                              onAddProduct(sup.id, {
                                nome: prodDraft.nome.trim(),
                                preco: Number(prodDraft.preco),
                                unidade: prodDraft.unidade || "UN",
                                categoria: sup.categoria,
                                prazoEntrega: prodDraft.prazoEntrega || sup.prazoEntrega,
                                link: prodDraft.link.trim() || undefined,
                              });
                              setNewProductBySupplier((prev) => ({
                                ...prev,
                                [sup.id]: {
                                  nome: "",
                                  preco: "",
                                  unidade: prodDraft.unidade,
                                  prazoEntrega: sup.prazoEntrega || "3 dias úteis",
                                  link: "",
                                },
                              }));
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold cursor-pointer"
                          >
                            + Salvar no Catálogo
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* REGISTRO DE OCORRÊNCIAS DO FORNECEDOR */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <span className="text-[11px] font-bold uppercase text-slate-400">
                        Ocorrências & Histórico de Entrega
                      </span>
                      {(sup.ocorrencias || []).map((oc) => (
                        <div
                          key={oc.id}
                          className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950"
                        >
                          <strong>{oc.tipo}</strong> ({formatShortDate(oc.data)} · {oc.edital}):{" "}
                          {oc.observacao}
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={newIncidentBySupplier[sup.id]?.tipo || "Atraso na entrega"}
                          onChange={(e) =>
                            setNewIncidentBySupplier((prev) => ({
                              ...prev,
                              [sup.id]: {
                                tipo: e.target.value,
                                obs: prev[sup.id]?.obs || "",
                              },
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        >
                          <option value="Atraso na entrega">Atraso na entrega</option>
                          <option value="Produto divergente/avariado">
                            Produto divergente/avariado
                          </option>
                          <option value="Erro na Nota Fiscal">Erro na Nota Fiscal</option>
                        </select>
                        <input
                          type="text"
                          placeholder="Descreva a ocorrência..."
                          value={newIncidentBySupplier[sup.id]?.obs || ""}
                          onChange={(e) =>
                            setNewIncidentBySupplier((prev) => ({
                              ...prev,
                              [sup.id]: {
                                tipo: prev[sup.id]?.tipo || "Atraso na entrega",
                                obs: e.target.value,
                              },
                            }))
                          }
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const inc = newIncidentBySupplier[sup.id];
                            if (!inc?.obs?.trim()) return;
                            onAddIncident(sup.id, inc.tipo || "Atraso na entrega", inc.obs);
                            setNewIncidentBySupplier((prev) => ({
                              ...prev,
                              [sup.id]: { tipo: "Atraso na entrega", obs: "" },
                            }));
                          }}
                          className="px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 text-xs font-bold cursor-pointer"
                        >
                          + Registrar Ocorrência
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* VISÃO 2: MATERIAIS / CATÁLOGO (VINCULAÇÃO BIDIRECIONAL) */}
      {activeSubView === "materiais" && (
        <div className="space-y-4">
          {filteredMaterials.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-[#0077FF] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800">
                  Nenhum material no catálogo ainda.
                </p>
                <p className="text-xs text-slate-500 max-w-lg mx-auto">
                  Cadastre um material selecionando diretamente quais fornecedores o entregam,
                  custo unitário e prazo — ele ficará disponível com 1 clique na Cotação.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openMaterialModal()}
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white text-xs font-bold cursor-pointer"
              >
                + Cadastrar Primeiro Material
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredMaterials.map((mat) => {
                const stockMatch = findStockMatchForName(mat.nome, inventory);
                return (
                  <div
                    key={mat.key}
                    className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-[#0062D6]">
                          {mat.sku ? `${mat.sku} · ` : ""}
                          {mat.categoria} · Unidade: {mat.unidade}
                        </div>
                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5">
                          {mat.nome}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => openMaterialModal(mat)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-800 hover:text-[#0062D6] text-xs font-bold shrink-0 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Editar / Vincular
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="tabular-nums">
                        <span className="text-slate-500">Melhor Custo: </span>
                        <strong className="text-emerald-700 text-sm">
                          {formatCurrency(mat.bestPrice)}
                        </strong>
                        <span className="text-slate-400"> / {mat.unidade}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1">
                          <Truck className="w-3.5 h-3.5" /> {mat.prazoEntrega}
                        </span>
                        {stockMatch && (
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                              stockMatch.lowStock
                                ? "bg-amber-100 text-amber-900"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            Estoque: {stockMatch.disponivel} {stockMatch.item.unidade} disp.
                          </span>
                        )}
                      </div>
                    </div>

                    {/* FORNECEDORES VINCULADOS */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold uppercase text-slate-400">
                        Fornecedores Vinculados ({mat.offers.length})
                      </span>
                      <div className="space-y-1.5">
                        {mat.offers.map((o) => (
                          <div
                            key={`${o.supplierId}-${o.productId}`}
                            className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-slate-900 block truncate">
                                {o.supplierName}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                Prazo: {o.prazoEntrega} · {formatShortDate(o.dataCotacao)}
                                {o.hasIncidents ? " · ⚠ Possui ocorrência" : " · ✓ Confiável"}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {o.link && (
                                <a
                                  href={o.link.startsWith("http") ? o.link : undefined}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#0077FF] hover:underline text-[11px] font-semibold"
                                >
                                  Ref.
                                </a>
                              )}
                              <span className="font-extrabold text-emerald-700 tabular-nums">
                                {formatCurrency(o.preco)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL: VINCULAÇÃO BIDIRECIONAL DE MATERIAL ↔ FORNECEDORES */}
      {materialModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!materialModal.nome.trim() || materialModal.supplierIds.length === 0) return;
              const perPrices: Record<string, number> = {};
              for (const sid of materialModal.supplierIds) {
                const raw = materialModal.perSupplierPrices[sid];
                perPrices[sid] = raw ? Number(raw) : Number(materialModal.preco) || 0;
              }
              onSaveCatalogMaterial({
                originalMaterialKey: materialModal.originalMaterialKey,
                nome: materialModal.nome.trim(),
                sku: materialModal.sku.trim().toUpperCase() || undefined,
                categoria: materialModal.categoria,
                unidade: materialModal.unidade || "UN",
                preco: Number(materialModal.preco) || 0,
                prazoEntrega: materialModal.prazoEntrega.trim() || "3 dias úteis",
                link: materialModal.link.trim() || undefined,
                supplierIds: materialModal.supplierIds,
                perSupplierPrices: perPrices,
              });
              setMaterialModal((prev) => ({ ...prev, open: false }));
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div>
                <span className="text-[11px] font-bold uppercase text-[#0062D6]">
                  Vinculação Bidirecional Catálogo ↔ Fornecedores
                </span>
                <h3 className="text-base font-extrabold text-slate-900">
                  {materialModal.originalMaterialKey
                    ? "Editar Material & Fornecedores"
                    : "Cadastrar Material no Catálogo"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMaterialModal((prev) => ({ ...prev, open: false }))}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Nome do Material *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Papel Sulfite A4 75g Caixa c/ 10 Resmas"
                    value={materialModal.nome}
                    onChange={(e) => setMaterialModal({ ...materialModal, nome: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">SKU / Código</label>
                  <input
                    type="text"
                    placeholder="Ex: ESC-A4-75G"
                    value={materialModal.sku}
                    onChange={(e) => setMaterialModal({ ...materialModal, sku: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono uppercase"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Categoria *</label>
                  <select
                    value={materialModal.categoria}
                    onChange={(e) =>
                      setMaterialModal({ ...materialModal, categoria: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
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
                    Unidade de Medida
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {CATALOG_UNITS.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setMaterialModal({ ...materialModal, unidade: u })}
                        className={`px-2.5 py-1.5 rounded-lg font-bold border transition cursor-pointer ${
                          materialModal.unidade === u
                            ? "bg-[#041128] text-white border-[#041128]"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Último Custo Unitário Padrão (R$) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    placeholder="0,00"
                    value={materialModal.preco}
                    onChange={(e) => setMaterialModal({ ...materialModal, preco: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Prazo de Entrega
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 3 dias úteis"
                    value={materialModal.prazoEntrega}
                    onChange={(e) =>
                      setMaterialModal({ ...materialModal, prazoEntrega: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Link / Referência de Catálogo (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="https://... ou referência do fabricante"
                    value={materialModal.link}
                    onChange={(e) => setMaterialModal({ ...materialModal, link: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              {/* SELECIONAR FORNECEDORES */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800">
                    Selecione os Fornecedores que fornecem este item *
                  </label>
                  <span className="text-[11px] text-[#0062D6] font-bold">
                    {materialModal.supplierIds.length} selecionado(s)
                  </span>
                </div>

                {suppliers.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    Cadastre pelo menos 1 fornecedor primeiro para vincular este material.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {suppliers.map((sup) => {
                      const checked = materialModal.supplierIds.includes(sup.id);
                      return (
                        <div
                          key={sup.id}
                          className={`p-3 rounded-xl border transition space-y-2 ${
                            checked
                              ? "bg-blue-50/70 border-[#0077FF]"
                              : "bg-slate-50 border-slate-200"
                          }`}
                        >
                          <label className="flex items-center justify-between gap-2 cursor-pointer">
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const isChecked = e.target.checked;
                                  setMaterialModal((prev) => ({
                                    ...prev,
                                    supplierIds: isChecked
                                      ? [...prev.supplierIds, sup.id]
                                      : prev.supplierIds.filter((id) => id !== sup.id),
                                  }));
                                }}
                              />
                              <span className="font-bold text-slate-900 truncate">
                                {sup.nomeFantasia}
                              </span>
                            </span>
                            {checked && <Check className="w-3.5 h-3.5 text-[#0077FF] shrink-0" />}
                          </label>

                          {checked && (
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-600 shrink-0">
                                Custo neste forn.:
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                placeholder={materialModal.preco || "0,00"}
                                value={
                                  materialModal.perSupplierPrices[sup.id] ?? materialModal.preco
                                }
                                onChange={(e) =>
                                  setMaterialModal((prev) => ({
                                    ...prev,
                                    perSupplierPrices: {
                                      ...prev.perSupplierPrices,
                                      [sup.id]: e.target.value,
                                    },
                                  }))
                                }
                                className="w-24 px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 shrink-0">
              <button
                type="button"
                onClick={() => setMaterialModal((prev) => ({ ...prev, open: false }))}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={suppliers.length === 0 || materialModal.supplierIds.length === 0}
                className="px-5 py-2.5 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Salvar & Disponibilizar na Cotação
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDITAR FORNECEDOR */}
      {editingSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateSupplier(editingSupplier.id, {
                nomeFantasia: editingSupplier.nomeFantasia,
                razaoSocial: editingSupplier.razaoSocial,
                cnpj: editingSupplier.cnpj,
                categoria: editingSupplier.categoria,
                whatsapp: editingSupplier.whatsapp,
                cidadeUf: editingSupplier.cidadeUf,
                prazoEntrega: editingSupplier.prazoEntrega,
                avaliacao: editingSupplier.avaliacao,
              });
              setEditingSupplier(null);
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Editar Fornecedor
              </h3>
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nome Fantasia *</label>
                <input
                  type="text"
                  required
                  value={editingSupplier.nomeFantasia}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, nomeFantasia: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Razão Social</label>
                <input
                  type="text"
                  value={editingSupplier.razaoSocial}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, razaoSocial: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CNPJ</label>
                <input
                  type="text"
                  value={editingSupplier.cnpj}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, cnpj: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Categoria</label>
                <select
                  value={editingSupplier.categoria}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, categoria: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  {CATALOG_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">WhatsApp</label>
                <input
                  type="text"
                  value={editingSupplier.whatsapp}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, whatsapp: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cidade/UF</label>
                <input
                  type="text"
                  value={editingSupplier.cidadeUf}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, cidadeUf: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Prazo de Entrega</label>
                <input
                  type="text"
                  value={editingSupplier.prazoEntrega}
                  onChange={(e) =>
                    setEditingSupplier({ ...editingSupplier, prazoEntrega: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar Alterações
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: FICHA RAIO-X DO FORNECEDOR */}
      {xraySupplier && (() => {
        const supNameNorm = (xraySupplier.nomeFantasia || "").toLowerCase().trim();
        const supRazaoNorm = (xraySupplier.razaoSocial || "").toLowerCase().trim();
        const supCnpjDigits = (xraySupplier.cnpj || "").replace(/\D/g, "");

        const linkedInvoices = financialRecords.filter((rec) => {
          const recName = (rec.fornecedor || "").toLowerCase().trim();
          const recCnpj = (rec.fornecedorCnpj || "").replace(/\D/g, "");
          const matchName =
            recName &&
            (recName === supNameNorm ||
              (supRazaoNorm && recName === supRazaoNorm) ||
              (supNameNorm && recName.includes(supNameNorm)));
          const matchCnpj = Boolean(supCnpjDigits && recCnpj && recCnpj === supCnpjDigits);
          return (matchName || matchCnpj) && (Number(rec.valorCompra) || 0) > 0;
        });

        const totalComprado = linkedInvoices.reduce(
          (acc, r) => acc + (Number(r.valorCompra) || 0),
          0
        );

        const catalogProducts = inventory.filter((item) => {
          const fn = (item.fornecedorNome || "").toLowerCase().trim();
          return fn && (fn === supNameNorm || (supRazaoNorm && fn === supRazaoNorm));
        });

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full p-6 space-y-4 max-h-[88vh] flex flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 shrink-0">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase text-[#0062D6]">
                    Ficha Raio-X do Fornecedor
                  </span>
                  <h3 className="text-lg font-extrabold text-slate-900 truncate">
                    {xraySupplier.nomeFantasia}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {xraySupplier.razaoSocial} · CNPJ: {xraySupplier.cnpj || "Não informado"} ·{" "}
                    {xraySupplier.cidadeUf || "Brasil"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setXraySupplier(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums shrink-0">
                <div className="p-3.5 rounded-xl bg-[#041128] text-white">
                  <span className="text-[10px] text-slate-300 uppercase font-bold block">
                    Total Comprado (NFs Entrada)
                  </span>
                  <strong className="text-lg text-[#00D4AA]">{formatCurrency(totalComprado)}</strong>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">
                    NFs de Compra Registradas
                  </span>
                  <strong className="text-lg text-slate-900">{linkedInvoices.length} NF(s)</strong>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">
                    Produtos Vinculados
                  </span>
                  <strong className="text-lg text-slate-900">
                    {xraySupplier.produtos.length + catalogProducts.length} item(ns)
                  </strong>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
                <div className="space-y-2">
                  <h4 className="font-extrabold text-slate-800 uppercase text-[11px]">
                    Produtos Fornecidos, Último Preço & Links de Compra
                  </h4>
                  {xraySupplier.produtos.length === 0 && catalogProducts.length === 0 ? (
                    <p className="text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      Nenhum produto vinculado diretamente ao catálogo deste fornecedor.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {xraySupplier.produtos.map((p) => {
                        const safeLink = sanitizeHttpUrl(p.link);
                        return (
                          <div
                            key={p.id}
                            className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <strong className="text-slate-900 block truncate">{p.nome}</strong>
                              <span className="text-[11px] text-slate-500">
                                {p.unidade || "UN"} · Cotado em {formatShortDate(p.dataCotacao)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              <strong className="text-emerald-700">{formatCurrency(p.preco)}</strong>
                              {safeLink && (
                                <a
                                  href={safeLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#041128] text-white text-[10px] font-bold"
                                >
                                  Abrir Link <ExternalLink className="w-3 h-3 text-[#00D4AA]" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {catalogProducts.map((item) => {
                        const safeLink = sanitizeHttpUrl(item.linkCompra);
                        return (
                          <div
                            key={item.id}
                            className="p-2.5 rounded-xl bg-blue-50/50 border border-blue-200 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <strong className="text-slate-900 block truncate">
                                {item.nome} (Estoque: {item.sku})
                              </strong>
                              <span className="text-[11px] text-slate-500">
                                Saldo: {item.quantidadeAtual} {item.unidade} · NCM {item.ncm || "-"}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              <strong className="text-emerald-700">
                                {formatCurrency(item.custoMedioUnitario)}
                              </strong>
                              {safeLink && (
                                <a
                                  href={safeLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#041128] text-white text-[10px] font-bold"
                                >
                                  Abrir Link <ExternalLink className="w-3 h-3 text-[#00D4AA]" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-extrabold text-slate-800 uppercase text-[11px]">
                    Notas Fiscais de Entrada Vinculadas ({linkedInvoices.length})
                  </h4>
                  {linkedInvoices.length === 0 ? (
                    <p className="text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      Nenhuma NF de Entrada registrada para este fornecedor.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                          <tr>
                            <th className="p-2.5">NF #</th>
                            <th className="p-2.5">Data</th>
                            <th className="p-2.5">Itens / Objeto</th>
                            <th className="p-2.5 text-right">Valor Compra</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {linkedInvoices.map((rec) => (
                            <tr key={rec.id}>
                              <td className="p-2.5 font-bold text-slate-900">
                                #{rec.numeroNfCompra || "S/N"}
                              </td>
                              <td className="p-2.5 text-slate-600">
                                {formatShortDate(rec.dataEmissao || rec.dataRegistro)}
                              </td>
                              <td className="p-2.5 text-slate-700 max-w-[280px] truncate">
                                {rec.itensCobertos}
                              </td>
                              <td className="p-2.5 text-right font-extrabold text-emerald-700">
                                {formatCurrency(rec.valorCompra)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {pendingDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {pendingDeleteTarget.kind === "supplier"
                ? "Confirmar exclusão de fornecedor"
                : "Confirmar remoção de item do catálogo"}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {pendingDeleteTarget.kind === "supplier" ? (
                <>
                  Deseja remover o fornecedor{" "}
                  <strong className="text-slate-900">
                    {pendingDeleteTarget.supplier.nomeFantasia ||
                      pendingDeleteTarget.supplier.razaoSocial}
                  </strong>{" "}
                  e seu histórico? Esta ação será registrada na auditoria.
                </>
              ) : (
                <>
                  Deseja remover o item{" "}
                  <strong className="text-slate-900">{pendingDeleteTarget.product.nome}</strong> do
                  catálogo deste fornecedor?
                </>
              )}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingDeleteTarget.kind === "supplier") {
                    onDeleteSupplier(pendingDeleteTarget.supplier.id);
                  } else {
                    onDeleteProduct(
                      pendingDeleteTarget.supplierId,
                      pendingDeleteTarget.product.id
                    );
                  }
                  setPendingDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {importSheetOpen && (
        <div className="relative">
          {tenders.length > 0 && (
            <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] bg-white border border-slate-300 shadow-lg rounded-xl px-3 py-1.5 flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-700">Vincular à licitação (opcional):</span>
              <select
                value={selectedImportTenderId}
                onChange={(e) => setSelectedImportTenderId(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="">Somente catálogo do fornecedor</option>
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numeroPregao} — {t.orgao}
                  </option>
                ))}
              </select>
            </div>
          )}
          <SpreadsheetImportModal
            suppliers={suppliers}
            tender={tenders.find((t) => t.id === selectedImportTenderId) || null}
            onClose={() => setImportSheetOpen(false)}
            onConfirmImport={(payload) => {
              if (onConfirmSpreadsheetImport) {
                onConfirmSpreadsheetImport(payload, selectedImportTenderId || undefined);
              } else {
                for (const item of payload.catalogEntries) {
                  onAddProduct(payload.supplier.id, {
                    nome: item.nome,
                    sku: item.sku,
                    unidade: item.unidade,
                    preco: item.preco,
                    prazoEntrega: item.prazoEntrega,
                  });
                }
              }
            }}
            onNotifyToast={(msg, type) => onNotifyToast?.(msg, type)}
          />
        </div>
      )}
    </div>
  );
}
