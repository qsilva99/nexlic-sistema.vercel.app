import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Download,
  GitCompare,
  Layers,
  Package,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { formatCurrency } from "../data/seed";
import { todayLocalISO } from "../lib/dates";
import { buildConsolidatedCatalog } from "../lib/enterpriseSuite";
import type { PriceBankDataset } from "../lib/priceBank";
import { safeParseApiResponse } from "../lib/safeApiFetch";
import type {
  ActiveRole,
  CatalogEquivalentSpec,
  CatalogProduct,
  CatalogProductStatus,
  InventoryItem,
  Supplier,
  Tender,
} from "../types";

interface ProductCatalogViewProps {
  activeRole: ActiveRole;
  currentActorName: string;
  customProducts: CatalogProduct[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  priceBank: PriceBankDataset;
  tenders: Tender[];
  onSaveProduct: (product: CatalogProduct) => void;
  onDeleteProduct: (id: string) => void;
  onImportProducts: (products: CatalogProduct[]) => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

interface AiMatchRow {
  productId: string;
  veredito: "Equivalente Técnico" | "Compatível com Ressalvas" | "Incompatível";
  especificacoesComparadas: string;
  diferencasCriticas: string[];
  justificativa: string;
}

export function ProductCatalogView({
  activeRole,
  currentActorName,
  customProducts,
  inventory,
  suppliers,
  priceBank,
  tenders,
  onSaveProduct,
  onDeleteProduct,
  onImportProducts,
  apiFetch,
}: ProductCatalogViewProps) {
  const canSeePricing = activeRole === "admin" || activeRole === "financeiro";

  const catalog = useMemo(
    () =>
      buildConsolidatedCatalog({
        customProducts,
        inventory,
        suppliers,
        priceBank,
        tenders,
      }),
    [customProducts, inventory, suppliers, priceBank, tenders]
  );

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [selectedId, setSelectedId] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);

  // AI Spec Match state
  const [editalItemDesc, setEditalItemDesc] = useState("");
  const [matchingAi, setMatchingAi] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResults, setMatchResults] = useState<AiMatchRow[]>([]);

  // Form create/edit
  const [form, setForm] = useState<Partial<CatalogProduct>>({
    tipoItem: "Produto",
    codigoInterno: "",
    sku: "",
    nome: "",
    descricaoTecnica: "",
    marca: "",
    modelo: "",
    fabricante: "",
    unidade: "UN",
    categoria: "Equipamentos",
    ncm: "",
    catmat: "",
    catser: "",
    status: "Disponível",
    custoAquisicaoReferencia: 0,
    precoVendaSugerido: 0,
  });

  // Quick equivalent add
  const [eqForm, setEqForm] = useState({
    nomeEquivalente: "",
    marcaModelo: "",
    especificacoesComparadas: "",
    diferencasDestacadas: "",
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((p) => {
      if (statusFilter !== "Todos" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.nome.toLowerCase().includes(q) ||
        p.descricaoTecnica.toLowerCase().includes(q) ||
        p.codigoInterno.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.ncm || "").toLowerCase().includes(q) ||
        (p.catmat || "").toLowerCase().includes(q) ||
        (p.catser || "").toLowerCase().includes(q) ||
        p.marca.toLowerCase().includes(q) ||
        p.modelo.toLowerCase().includes(q) ||
        p.palavrasChave.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [catalog, search, statusFilter]);

  const activeProduct = useMemo(
    () => filtered.find((p) => p.id === selectedId) || filtered[0] || null,
    [filtered, selectedId]
  );

  const topSold = useMemo(
    () =>
      [...catalog]
        .filter((p) => p.vendasEmLicitacoesCount > 0)
        .sort((a, b) => b.vendasEmLicitacoesCount - a.vendasEmLicitacoesCount)
        .slice(0, 4),
    [catalog]
  );

  const handleSaveProductForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nome?.trim()) return;
    const nowIso = new Date().toISOString();
    const existing = customProducts.find((c) => c.id === form.id);
    const saved: CatalogProduct = {
      id: existing?.id || `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tipoItem: form.tipoItem || "Produto",
      codigoInterno: form.codigoInterno?.trim() || `INT-${Date.now().toString().slice(-5)}`,
      sku: form.sku?.trim() || "",
      nome: form.nome.trim(),
      descricaoTecnica: form.descricaoTecnica?.trim() || form.nome.trim(),
      marca: form.marca?.trim() || "",
      modelo: form.modelo?.trim() || "",
      fabricante: form.fabricante?.trim() || "",
      unidade: form.unidade?.trim() || "UN",
      categoria: form.categoria?.trim() || "Geral",
      ncm: form.ncm?.trim() || undefined,
      catmat: form.catmat?.trim() || undefined,
      catser: form.catser?.trim() || undefined,
      palavrasChave: [form.categoria || "", form.marca || "", form.modelo || ""].filter(Boolean),
      status: form.status || "Disponível",
      custoAquisicaoReferencia: Number(form.custoAquisicaoReferencia) || 0,
      precoVendaSugerido: Number(form.precoVendaSugerido) || 0,
      fornecedoresVinculados: existing?.fornecedoresVinculados || [],
      historicoCustosVendas: existing?.historicoCustosVendas || [],
      anexos: existing?.anexos || [],
      equivalentes: existing?.equivalentes || [],
      observacoes: form.observacoes?.trim() || undefined,
      criadoEm: existing?.criadoEm || nowIso,
      atualizadoEm: nowIso,
    };
    onSaveProduct(saved);
    setSelectedId(saved.id);
    setShowCreateModal(false);
  };

  const handleAddEquivalent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProduct || !eqForm.nomeEquivalente.trim()) return;
    const newEq: CatalogEquivalentSpec = {
      id: `eq-${Date.now()}`,
      nomeEquivalente: eqForm.nomeEquivalente.trim(),
      marcaModelo: eqForm.marcaModelo.trim() || "Não especificado",
      especificacoesComparadas: eqForm.especificacoesComparadas.trim() || "Conferir ficha técnica",
      diferencasDestacadas: eqForm.diferencasDestacadas.trim() || "Nenhuma divergência declarada",
      validadoPorHumano: true,
      validadoPor: currentActorName,
      validadoEm: new Date().toISOString(),
    };
    onSaveProduct({
      ...activeProduct,
      equivalentes: [newEq, ...activeProduct.equivalentes],
      atualizadoEm: new Date().toISOString(),
    });
    setEqForm({
      nomeEquivalente: "",
      marcaModelo: "",
      especificacoesComparadas: "",
      diferencasDestacadas: "",
    });
  };

  const handleExportXlsx = () => {
    const rows = catalog.map((p) => ({
      Codigo: p.codigoInterno,
      SKU: p.sku,
      Tipo: p.tipoItem,
      Nome: p.nome,
      DescricaoTecnica: p.descricaoTecnica,
      Marca: p.marca,
      Modelo: p.modelo,
      Fabricante: p.fabricante,
      Unidade: p.unidade,
      Categoria: p.categoria,
      NCM: p.ncm || "",
      CATMAT: p.catmat || "",
      CATSER: p.catser || "",
      Status: p.status,
      ...(canSeePricing
        ? {
            CustoRef: p.custoAquisicaoReferencia,
            VendaSugerida: p.precoVendaSugerido,
          }
        : {}),
      VendasEmLicitacoes: p.vendasEmLicitacoesCount,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Catalogo_NEXLIC");
    XLSX.writeFile(wb, `catalogo_nexlic_${todayLocalISO()}.xlsx`);
  };

  const handleImportSpreadsheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      const nowIso = new Date().toISOString();
      const imported: CatalogProduct[] = rows
        .filter((r) => Boolean(r.Nome || r.nome || r.DESCRICAO))
        .slice(0, 200)
        .map((r, idx) => ({
          id: `cat-imp-${Date.now()}-${idx}`,
          tipoItem: String(r.Tipo || "").toLowerCase().includes("serv") ? "Serviço" : "Produto",
          codigoInterno: String(r.Codigo || r.SKU || `IMP-${idx + 1}`),
          sku: String(r.SKU || ""),
          nome: String(r.Nome || r.nome || r.DESCRICAO),
          descricaoTecnica: String(r.DescricaoTecnica || r.Nome || r.DESCRICAO),
          marca: String(r.Marca || ""),
          modelo: String(r.Modelo || ""),
          fabricante: String(r.Fabricante || ""),
          unidade: String(r.Unidade || "UN"),
          categoria: String(r.Categoria || "Importado"),
          ncm: r.NCM ? String(r.NCM) : undefined,
          catmat: r.CATMAT ? String(r.CATMAT) : undefined,
          catser: r.CATSER ? String(r.CATSER) : undefined,
          palavrasChave: [],
          status: "Disponível",
          custoAquisicaoReferencia: Number(r.CustoRef || r.Custo || 0) || 0,
          precoVendaSugerido: Number(r.VendaSugerida || r.Preco || 0) || 0,
          fornecedoresVinculados: [],
          historicoCustosVendas: [],
          anexos: [],
          equivalentes: [],
          criadoEm: nowIso,
          atualizadoEm: nowIso,
        }));
      if (imported.length > 0) {
        onImportProducts(imported);
      }
    } finally {
      e.target.value = "";
    }
  };

  const handleRunAiMatch = async () => {
    if (!editalItemDesc.trim() || catalog.length === 0) return;
    setMatchingAi(true);
    setMatchError(null);
    setMatchResults([]);
    try {
      // Pré-seleciona candidatos relevantes por palavras ou primeiros 15 itens
      const tokens = editalItemDesc
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const scored = [...catalog]
        .map((p) => {
          const text = `${p.nome} ${p.descricaoTecnica} ${p.categoria} ${p.catmat || ""}`.toLowerCase();
          const hits = tokens.filter((t) => text.includes(t)).length;
          return { p, hits };
        })
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 12)
        .map((x) => x.p);

      const res = await apiFetch("/api/ai/catalog-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editalItemDescription: editalItemDesc,
          candidates: scored,
        }),
      });
      const data = await safeParseApiResponse<{ analises: AiMatchRow[] }>(res);
      setMatchResults(data.analises || []);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : "Erro na comparação técnica.");
    } finally {
      setMatchingAi(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#0077FF]" />
            Catálogo Inteligente de Produtos & Serviços
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Base unificada e deduplicada integrando Estoque, Fornecedores, Banco de Preços e histórico de pregões vencidos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowAiModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#041128] hover:bg-[#0A2048] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#00D4AA]" />
            Comparar Item de Edital (IA)
          </button>
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Importar XLSX/CSV
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => void handleImportSpreadsheet(e)}
            />
          </label>
          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Exportar XLSX
          </button>
          <button
            type="button"
            onClick={() => {
              setForm({
                tipoItem: "Produto",
                unidade: "UN",
                status: "Disponível",
                categoria: "Geral",
              });
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0077FF] hover:bg-[#0062D6] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Novo Item
          </button>
        </div>
      </div>

      {/* TOP SOLD + KPI */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Itens Consolidados</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{catalog.length}</p>
          <p className="text-[11px] text-slate-500">Catálogo + Estoque + Fornecedores</p>
        </div>
        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
            <Award className="w-3.5 h-3.5 text-[#0077FF]" /> Itens Mais Vendidos em Licitações Ganhas
          </p>
          {topSold.length === 0 ? (
            <p className="text-xs text-slate-500">
              Os itens com maior recorrência aparecerão automaticamente conforme pregões forem homologados.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {topSold.map((p) => (
                <div key={p.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="font-bold text-slate-900 truncate">{p.nome}</p>
                  <p className="text-[11px] text-slate-600 tabular-nums mt-0.5">
                    {p.vendasEmLicitacoesCount} vitória(s) · {p.quantidadeVendidaTotal} {p.unidade}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* FILTER + MASTER-DETAIL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-100 flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar código, SKU, NCM, CATMAT, marca..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="Todos">Todos</option>
              <option value="Disponível">Disponível</option>
              <option value="Sob Encomenda">Sob Encomenda</option>
              <option value="Descontinuado">Descontinuado</option>
            </select>
          </div>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhum produto ou serviço encontrado.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filtered.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left p-4 transition cursor-pointer ${
                    activeProduct?.id === p.id ? "bg-blue-50/70" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-extrabold text-slate-900">{p.nome}</p>
                    <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                      {p.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {p.tipoItem} · Cód. {p.codigoInterno}
                    {p.sku ? ` · SKU ${p.sku}` : ""}
                    {p.catmat ? ` · CATMAT ${p.catmat}` : ""}
                  </p>
                  {canSeePricing && (p.custoAquisicaoReferencia > 0 || p.precoVendaSugerido > 0) && (
                    <p className="text-[11px] text-slate-700 mt-1 tabular-nums">
                      Custo ref.: {formatCurrency(p.custoAquisicaoReferencia)} · Venda:{" "}
                      {formatCurrency(p.precoVendaSugerido)}
                    </p>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-xs">
          {!activeProduct ? (
            <div className="py-12 text-center text-slate-500">Selecione um item do catálogo.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#0077FF]" /> {activeProduct.nome}
                  </h3>
                  <p className="text-slate-500 mt-0.5 tabular-nums">
                    {activeProduct.tipoItem} · Cód. {activeProduct.codigoInterno} · Unidade{" "}
                    {activeProduct.unidade} · {activeProduct.categoria}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ ...activeProduct });
                      setShowCreateModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Editar / Enriquecer
                  </button>
                  {customProducts.some((c) => c.id === activeProduct.id) && activeRole === "admin" && (
                    <button
                      type="button"
                      onClick={() => onDeleteProduct(activeProduct.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Marca / Modelo</span>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {[activeProduct.marca, activeProduct.modelo].filter(Boolean).join(" ") || "N/I"}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase text-slate-500">NCM / CATMAT</span>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                    {activeProduct.ncm || activeProduct.catmat || activeProduct.catser || "—"}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Fornecedores</span>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                    {activeProduct.fornecedoresVinculados.length} vinculado(s)
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Vendas em Pregões</span>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                    {activeProduct.vendasEmLicitacoesCount} ({activeProduct.quantidadeVendidaTotal}{" "}
                    {activeProduct.unidade})
                  </p>
                </div>
              </div>

              <div>
                <h4 className="font-extrabold text-slate-900 mb-1">Descrição Técnica Completa</h4>
                <p className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 whitespace-pre-line">
                  {activeProduct.descricaoTecnica}
                </p>
              </div>

              {activeProduct.fornecedoresVinculados.length > 0 && (
                <div>
                  <h4 className="font-extrabold text-slate-900 mb-1.5">Fornecedores Vinculados</h4>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {activeProduct.fornecedoresVinculados.map((f) => (
                      <div key={f.id} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900">{f.fornecedorNome}</p>
                          <p className="text-[11px] text-slate-500">Prazo: {f.prazoEntrega}</p>
                        </div>
                        {canSeePricing && (
                          <span className="font-bold tabular-nums text-slate-900">
                            {formatCurrency(f.custoAquisicao)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* EQUIVALENTES COM CONFERÊNCIA DE ESPECIFICAÇÕES */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <GitCompare className="w-4 h-4 text-[#0077FF]" /> Produtos Equivalentes / Substitutos Validados
                </h4>
                <form onSubmit={handleAddEquivalent} className="p-3 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={eqForm.nomeEquivalente}
                    onChange={(e) => setEqForm((p) => ({ ...p, nomeEquivalente: e.target.value }))}
                    placeholder="Produto equivalente / substituto..."
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                  <input
                    type="text"
                    value={eqForm.marcaModelo}
                    onChange={(e) => setEqForm((p) => ({ ...p, marcaModelo: e.target.value }))}
                    placeholder="Marca / Modelo"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                  <input
                    type="text"
                    value={eqForm.especificacoesComparadas}
                    onChange={(e) =>
                      setEqForm((p) => ({ ...p, especificacoesComparadas: e.target.value }))
                    }
                    placeholder="Especificações técnicas conferidas..."
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={eqForm.diferencasDestacadas}
                      onChange={(e) =>
                        setEqForm((p) => ({ ...p, diferencasDestacadas: e.target.value }))
                      }
                      placeholder="Diferenças técnicas / ressalvas"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-[#041128] text-white font-bold whitespace-nowrap cursor-pointer"
                    >
                      Vincular
                    </button>
                  </div>
                </form>
                {activeProduct.equivalentes.length > 0 && (
                  <div className="space-y-1.5">
                    {activeProduct.equivalentes.map((eq) => (
                      <div key={eq.id} className="p-2.5 rounded-lg border border-slate-200 flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900">
                            {eq.nomeEquivalente} ({eq.marcaModelo})
                          </p>
                          <p className="text-slate-600">Specs: {eq.especificacoesComparadas}</p>
                          <p className="text-amber-800">Diferenças: {eq.diferencasDestacadas}</p>
                        </div>
                        <span className="text-[10px] font-bold text-emerald-700 shrink-0 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Validado ({eq.validadoPor})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL ITEM */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProductForm}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Cadastro no Catálogo</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tipo</label>
                <select
                  value={form.tipoItem || "Produto"}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, tipoItem: e.target.value as "Produto" | "Serviço" }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Produto">Produto</option>
                  <option value="Serviço">Serviço</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Código Interno</label>
                <input
                  type="text"
                  value={form.codigoInterno || ""}
                  onChange={(e) => setForm((p) => ({ ...p, codigoInterno: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">SKU</label>
                <input
                  type="text"
                  value={form.sku || ""}
                  onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Nome do Item *</label>
                <input
                  type="text"
                  required
                  value={form.nome || ""}
                  onChange={(e) => setForm((p) => ({ ...p, nome: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Status</label>
                <select
                  value={form.status || "Disponível"}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as CatalogProductStatus }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Disponível">Disponível</option>
                  <option value="Sob Encomenda">Sob Encomenda</option>
                  <option value="Descontinuado">Descontinuado</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block font-bold text-slate-700 mb-1">Descrição Técnica Detalhada</label>
                <textarea
                  rows={3}
                  value={form.descricaoTecnica || ""}
                  onChange={(e) => setForm((p) => ({ ...p, descricaoTecnica: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Marca</label>
                <input
                  type="text"
                  value={form.marca || ""}
                  onChange={(e) => setForm((p) => ({ ...p, marca: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Modelo</label>
                <input
                  type="text"
                  value={form.modelo || ""}
                  onChange={(e) => setForm((p) => ({ ...p, modelo: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Unidade</label>
                <input
                  type="text"
                  value={form.unidade || "UN"}
                  onChange={(e) => setForm((p) => ({ ...p, unidade: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">NCM</label>
                <input
                  type="text"
                  value={form.ncm || ""}
                  onChange={(e) => setForm((p) => ({ ...p, ncm: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CATMAT</label>
                <input
                  type="text"
                  value={form.catmat || ""}
                  onChange={(e) => setForm((p) => ({ ...p, catmat: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">CATSER</label>
                <input
                  type="text"
                  value={form.catser || ""}
                  onChange={(e) => setForm((p) => ({ ...p, catser: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              {canSeePricing && (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Custo Ref. (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.custoAquisicaoReferencia || 0}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, custoAquisicaoReferencia: Number(e.target.value) || 0 }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Venda Sugerida (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.precoVendaSugerido || 0}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, precoVendaSugerido: Number(e.target.value) || 0 }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0077FF] text-white font-bold cursor-pointer"
              >
                Salvar no Catálogo
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL IA CORRESPONDÊNCIA TÉCNICA */}
      {showAiModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#0077FF]" />
                Comparador Técnico de Item de Edital (IA)
              </h3>
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                className="font-bold text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <p className="text-slate-600">
              A IA compara especificações técnicas reais do edital contra o catálogo, destacando todas as divergências críticas e sem considerar equivalência apenas por nome semelhante.
            </p>
            <textarea
              rows={4}
              value={editalItemDesc}
              onChange={(e) => setEditalItemDesc(e.target.value)}
              placeholder="Cole aqui a descrição técnica completa exigida no Termo de Referência / Edital..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={matchingAi || !editalItemDesc.trim()}
                onClick={() => void handleRunAiMatch()}
                className="px-4 py-2 rounded-xl bg-[#041128] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {matchingAi ? "Comparando Especificações..." : "Comparar Especificações"}
              </button>
            </div>
            {matchError && (
              <p className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">{matchError}</p>
            )}
            {matchResults.length > 0 && (
              <div className="space-y-3">
                {matchResults.map((r) => {
                  const prod = catalog.find((p) => p.id === r.productId);
                  return (
                    <div key={r.productId} className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-slate-900">{prod?.nome || r.productId}</strong>
                        <span
                          className={`font-extrabold ${
                            r.veredito === "Equivalente Técnico"
                              ? "text-emerald-700"
                              : r.veredito === "Compatível com Ressalvas"
                                ? "text-amber-700"
                                : "text-rose-700"
                          }`}
                        >
                          {r.veredito}
                        </span>
                      </div>
                      <p className="text-slate-700">{r.justificativa}</p>
                      <p className="text-slate-500">Comparação: {r.especificacoesComparadas}</p>
                      {r.diferencasCriticas.length > 0 && (
                        <div className="p-2 rounded bg-amber-50 border border-amber-200 text-amber-900">
                          <span className="font-bold flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" /> Diferenças / Pontos não comprovados:
                          </span>
                          <ul className="list-disc pl-4 mt-1">
                            {r.diferencasCriticas.map((d, i) => (
                              <li key={i}>{d}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
